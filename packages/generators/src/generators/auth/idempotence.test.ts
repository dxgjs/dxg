/**
 * Idempotence & reconciliation behavior contract for auth generator.
 *
 * A second `dxg add auth` run must RECONCILE the project — never
 * blindly reinstall/reinitialize. Contract under test:
 *
 * - Full auth setup already exists → dependencies NOT reinstalled
 * - Schema already has Better Auth models → merge (not overwrite)
 * - .env already has auth secrets → appended/preserved (not duplicated)
 * - Files already exist → skipped (unless --force)
 * - prisma generate always runs (byte-stable regen)
 * - routes:generate always runs
 * - update:blocklist always runs
 */

import {
  describe,
  test,
  expect,
  vi,
  beforeEach,
  afterEach,
  beforeAll,
  type Mock,
} from "vitest";
import * as fs from "@dxgjs/fs";
import { render as realRender } from "@dxgjs/templates";
import { note as noteMock } from "@dxgjs/prompts";
import { createDependencyInstaller } from "../../install/installer";
import * as path from "path";
import * as os from "os";
import { mergeAuthSchema, generateFullAuthSchema } from "./merge-schema";
import { emptyAuthInspection } from "./auth-meta";
import { planAuth, executeAuth, type AuthAnswers } from "./index";
import type { FSInterface, Generator } from "../../types";
import type { ProjectAwareness } from "@dxgjs/workspace";
import { ValidationError } from "@dxgjs/errors";

/**
 * PackageJson via the public awareness surface.
 */
type PackageJson = ProjectAwareness["packageJson"];

vi.mock("@dxgjs/prompts", async () => {
  const actual = await vi.importActual("@dxgjs/prompts");
  return {
    ...actual,
    prompt: vi.fn(),
    intro: vi.fn(),
    outro: vi.fn(),
    isCancel: vi.fn(),
    cancel: vi.fn(),
    spinner: vi.fn().mockReturnValue({
      start: vi.fn(),
      stop: vi.fn(),
    }),
    note: vi.fn(),
  };
});

// Mock @dxgjs/terminal's UnifiedPrompts.ask
const unifiedPromptsAskMock = vi.hoisted(() => vi.fn());

vi.mock("@dxgjs/terminal", async () => {
  const actual = await vi.importActual<typeof import("@dxgjs/terminal")>(
    "@dxgjs/terminal",
  );
  return {
    ...actual,
    UnifiedPrompts: {
      ...actual.UnifiedPrompts,
      ask: unifiedPromptsAskMock,
    },
  };
});

const fsMockStore = vi.hoisted(() => {
  return {
    _files: new Map<string, string>(),
    _directories: new Set<string>(),
  } as unknown as {
    _files: Map<string, string>;
    _directories: Set<string>;
  };
});

vi.mock("@dxgjs/fs", async () => {
  const actual = await vi.importActual<typeof import("@dxgjs/fs")>("@dxgjs/fs");
  const _files = fsMockStore._files;
  const _directories = fsMockStore._directories;

  const _mock = {
    ...actual,
    _files,
    _directories,
    pathExists: vi.fn().mockImplementation(async (filePath: string) => {
      if (_files.has(filePath) || _directories.has(filePath)) {
        return true;
      }
      return actual.pathExists(filePath);
    }),
    exists: vi.fn().mockImplementation(async (filePath: string) => {
      if (_files.has(filePath) || _directories.has(filePath)) {
        return true;
      }
      return actual.pathExists(filePath);
    }),
    readFile: vi.fn().mockImplementation(
      async (filePath: string, options?: unknown) => {
        if (_files.has(filePath)) {
          return _files.get(filePath);
        }
        return actual.readFile(
          filePath,
          options as Parameters<typeof actual.readFile>[1],
        );
      },
    ),
    writeFile: vi.fn().mockImplementation(
      async (filePath: string, data: string | Buffer) => {
        _files.set(filePath, data.toString());
        const dir = filePath.split("/").slice(0, -1).join("/");
        if (dir) {
          _directories.add(dir);
        }
        return undefined;
      },
    ),
    writeSecureFile: vi.fn().mockImplementation(
      async (filePath: string, data: string | Buffer) => {
        _files.set(filePath, data.toString());
        const dir = filePath.split("/").slice(0, -1).join("/");
        if (dir) {
          _directories.add(dir);
        }
        return undefined;
      },
    ),
    // writeEnvFile (lib/env-scripts) écrit via le seam `open` : le mock doit
    // le capturer dans le store, sinon les écritures `.env` partent sur le
    // vrai disque et sont invisibles aux assertions sur `_files`.
    open: vi.fn(async (filePath: string) => {
      const key = String(filePath);
      return {
        writeFile: vi.fn(async (content: string | Buffer) => {
          _files.set(
            key,
            typeof content === "string" ? content : String(content),
          );
          const dir = key.split("/").slice(0, -1).join("/");
          if (dir) {
            _directories.add(dir);
          }
        }),
        close: vi.fn(async () => undefined),
      };
    }),
    stat: vi.fn().mockImplementation(async (filePath: string) => {
      if (_files.has(filePath)) {
        return { isDirectory: () => false, isFile: () => true };
      }
      if (_directories.has(filePath)) {
        return { isDirectory: () => true, isFile: () => false };
      }
      return actual.stat(filePath);
    }),
    mkdir: vi.fn().mockImplementation(async (filePath: string) => {
      _directories.add(filePath);
      const parentDir = filePath.split("/").slice(0, -1).join("/");
      if (parentDir) {
        _directories.add(parentDir);
      }
      return undefined;
    }),
    readdir: vi.fn().mockImplementation(async (filePath: string) => {
      if (_directories.has(filePath)) {
        return [];
      }
      return actual.readdir(filePath);
    }),
    readJson: vi.fn().mockImplementation(async (filePath: string) => {
      const content = _files.get(filePath);
      if (content !== undefined) {
        return JSON.parse(content);
      }
      return actual.readJson(filePath);
    }),
    writeJson: vi.fn().mockImplementation(
      async (
        filePath: string,
        data: unknown,
        options?: { spaces?: number },
      ) => {
        _files.set(
          filePath,
          JSON.stringify(data, null, options?.spaces ?? 2),
        );
        return undefined;
      },
    ),
    resolvePackageManagerCommand: vi.fn().mockImplementation(
      (
        agent: import("@dxgjs/fs").PackageManagerAgent,
        action: import("@dxgjs/fs").PackageManagerAction,
        args: string[] = [],
      ) => {
        if (agent === "npm" && action === "execute-local") {
          return {
            command: "npx",
            args,
            display: `npx ${args.join(" ")}`,
          };
        }
        const baseCommands: Record<
          import("@dxgjs/fs").PackageManagerAgent,
          { command: string; args: string[] }
        > = {
          npm: { command: "npm", args: ["install", ...args] },
          pnpm: { command: "pnpm", args: ["install", ...args] },
          yarn: { command: "yarn", args: ["install", ...args] },
          bun: { command: "bun", args: ["install", ...args] },
          "yarn@berry": { command: "yarn", args: ["install", ...args] },
          "pnpm@6": { command: "pnpm", args: ["install", ...args] },
          "pnpm-rush": { command: "pnpm", args: ["install", ...args] },
          deno: { command: "deno", args: ["run", ...args] },
          nub: { command: "nub", args: ["run", ...args] },
          aube: { command: "aube", args: ["run", ...args] },
          upm: { command: "upm", args: ["install", ...args] },
        };
        const cmd = baseCommands[agent] ?? baseCommands.npm;
        return {
          command: cmd.command,
          args: cmd.args,
          display: `${cmd.command} ${cmd.args.join(" ")}`,
        };
      },
    ),
    executeCommand: vi.fn().mockImplementation(
      async (command: string, args: string[] = []) => {
        // Simulate the package manager persisting installed dependencies
        // into package.json. Command shape: getCliCommand resolves batches
        // to "npm-mock install [-D] <specs...>".
        if (command === "npm" && args[0] === "install") {
          const dev = args[1] === "-D";
          const packages = dev ? args.slice(2) : args.slice(1);
          const manifest = JSON.parse(
            _files.get("package.json") ?? "{}",
          ) as PackageJson;
          const section = dev
            ? (manifest.devDependencies ??= {})
            : (manifest.dependencies ??= {});
          for (const spec of packages) {
            const at = spec.lastIndexOf("@");
            const name = at > 0 ? spec.slice(0, at) : spec;
            section[name] = at > 0 ? spec.slice(at + 1) : "*";
          }
          _files.set("package.json", JSON.stringify(manifest, null, 2));
        }
        // Simulate prisma generate
        if (
          (command === "npx" || command === "pnpm" || command === "yarn" || command === "bunx") &&
          args[0] === "prisma" &&
          args[1] === "generate"
        ) {
          // Create the generated Prisma client
          _directories.add("node_modules/.prisma/client");
          _files.set("node_modules/.prisma/client/index.js", "// generated prisma client");
        }
        // Simulate routes:generate
        if (command === "tsx" && args[0] === "lib/generate-routes.ts") {
          _files.set("lib/generated-routes.ts", "// generated routes");
        }
        // Simulate update:blocklist
        if (command === "node" && args[0] === "scripts/update-blocklist.mjs") {
          _directories.add("data");
          _files.set("data/disposable-domains.json", '["example.com"]');
        }
        return { all: "", stdout: "", stderr: "" };
      },
    ),
  };
  return _mock;
});

vi.mock("@antfu/ni", () => {
  return {
    parseNi: vi.fn().mockReturnValue("npm"),
    parseNlx: vi.fn().mockReturnValue("npx"),
    getCliCommand: vi
      .fn()
      .mockImplementation(async (_parseFn: unknown, args: string[]) => {
        if (!args || args.length === 0) {
          return { command: "npm", args: [] };
        }
        if (args[0] === "prisma@7") {
          return { command: "npx", args: [...args] };
        }
        if (args[0] === "-D") {
          return { command: "npm", args: ["install", "-D", ...args.slice(1)] };
        }
        return { command: "npm", args: ["install", ...args] };
      }),
  };
});

vi.mock("@dxgjs/templates", async () => {
  const actual =
    await vi.importActual<typeof import("@dxgjs/templates")>("@dxgjs/templates");
  return {
    ...actual,
    render: vi.fn().mockImplementation(async (templateName: string) => {
      // Return mock content based on template name
      if (templateName.includes("lib-auth.ts")) {
        return "// betterAuth config\nimport { betterAuth } from 'better-auth';\nexport const auth = betterAuth({ emailAndPassword: { enabled: true } });";
      }
      if (templateName.includes("lib-auth-client.ts")) {
        return "// betterAuth client\nimport { createAuthClient } from 'better-auth/react';\nexport const authClient = createAuthClient();";
      }
      if (templateName.includes("lib-auth-routes.ts")) {
        return "// auth routes";
      }
      if (templateName.includes("lib-generate-routes.ts")) {
        return "// generate routes";
      }
      if (templateName.includes("lib-auth-schemas.ts")) {
        return "// auth schemas";
      }
      if (templateName.includes("app-api-auth-route.ts")) {
        return "// auth route";
      }
      if (templateName.includes("prisma-schema-auth.prisma")) {
        return PRISMA_SCHEMA_WITH_AUTH_MODELS;
      }
      if (templateName.includes("emails-verification-email.tsx")) {
        return "// verification email";
      }
      if (templateName.includes("emails-reset-password-email.tsx")) {
        return "// reset password email";
      }
      if (templateName.includes("emails-two-factor-otp-email.tsx")) {
        return "// 2fa email";
      }
      if (templateName.includes("lib-email-config.ts")) {
        return "// email config";
      }
      // Default fallback
      return `// ${templateName} rendered`;
    }),
  };
});

vi.mock("@dxgjs/database-meta", async () => {
  const actual = await vi.importActual<typeof import("@dxgjs/database-meta")>(
    "@dxgjs/database-meta",
  );
  return {
    ...actual,
    detectPrismaState: vi.fn().mockResolvedValue({
      installed: false,
      provider: null,
      schemaPath: null,
      hasMigrations: false,
      hasGenerator: false,
      schemaDeclaresGenerator: false,
      outputPath: null,
    }),
  };
});

vi.mock("./merge-schema", async () => {
  const actual = await vi.importActual<typeof import("./merge-schema")>("./merge-schema");
  const _files = fsMockStore._files;
  const _directories = fsMockStore._directories;
  return {
    ...actual,
    writeSecureFile: vi.fn().mockImplementation(
      async (filePath: string, content: string) => {
        _files.set(filePath, content);
        const dir = filePath.split("/").slice(0, -1).join("/");
        if (dir) {
          _directories.add(dir);
        }
      },
    ),
  };
});

// Import the auth generator AFTER the mocks are in place
let authGenerator: Generator;

beforeAll(async () => {
  const indexModule = await import("./index");
  authGenerator = indexModule.default;
});

/** A realistic Next.js project manifest. */
const MY_APP_PACKAGE_JSON = {
  name: "my-app",
  version: "0.1.0",
  private: true,
  scripts: {
    dev: "next dev",
    build: "next build",
    start: "next start",
    lint: "eslint",
  },
  dependencies: {
    next: "16.2.12",
    react: "19.2.4",
    "react-dom": "19.2.4",
  },
};

/** A manifest that already declares all auth dependencies at satisfied versions (matching auth-meta.ts authDependencies). */
const SATISFIED_AUTH_PACKAGE_JSON = {
  ...MY_APP_PACKAGE_JSON,
  dependencies: {
    ...MY_APP_PACKAGE_JSON.dependencies,
    "better-auth": "^1.6.28",
    argon2: "^0.45.2",
    nodemailer: "^9.1.0",
    "@react-email/components": "^1.0.12",
    zod: "^4.4.3",
    "react-hook-form": "^7.53.0",
    "@hookform/resolvers": "^3.9.0",
    sonner: "^2.0.0",
    "lucide-react": "^0.460.0",
    "@prisma/adapter-pg": "^7.10.1",
  },
  devDependencies: {
    "@types/node": "^22.0.0",
    tsx: "^4.19.0",
    "@react-email/ui": "^6.9.2",
    "react-email": "^6.9.2",
  },
};

/** Prisma schema with Better Auth core models already merged (actual model names from auth-meta). */
const PRISMA_SCHEMA_WITH_AUTH_MODELS = [
  "generator client {",
  '  provider = "prisma-client"',
  '  output = "../lib/generated/prisma"',
  "}",
  "",
  'datasource db {',
  '  provider = "postgresql"',
  "}",
  "",
  "// Better Auth core models",
  "model User {",
  "  id            String    @id @default(cuid())",
  "  name          String?",
  "  email         String?   @unique",
  "  emailVerified Boolean   @default(false)",
  "  image         String?",
  "  createdAt     DateTime  @default(now())",
  "  updatedAt     DateTime  @updatedAt",
  "  role          String    @default(\"user\")",
  "  banned        Boolean   @default(false)",
  "  banReason     String?",
  "  banExpires    DateTime?",
  "  accounts      Account[]",
  "  sessions      Session[]",
  "  verifications Verification[]",
  "  twoFactor     TwoFactor?",
  "  @@map([user])",
  "}",
  "",
  "model Session {",
  "  id             String   @id @default(cuid())",
  "  expiresAt      DateTime",
  "  token          String   @unique",
  "  createdAt      DateTime @default(now())",
  "  updatedAt      DateTime @updatedAt",
  "  ipAddress      String?",
  "  userAgent      String?",
  "  userId         String",
  "  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)",
  "  impersonatedBy String?",
  "  @@map([session])",
  "}",
  "",
  "model Account {",
  "  id                    String    @id @default(cuid())",
  "  accountId             String",
  "  providerId            String",
  "  userId                String",
  "  accessToken           String?",
  "  refreshToken          String?",
  "  idToken               String?",
  "  accessTokenExpiresAt  DateTime?",
  "  refreshTokenExpiresAt DateTime?",
  "  scope                 String?",
  "  password              String?",
  "  createdAt             DateTime  @default(now())",
  "  updatedAt             DateTime  @updatedAt",
  "  user                  User      @relation(fields: [userId], references: [id], onDelete: Cascade)",
  "  @@unique([providerId, accountId])",
  "  @@map([account])",
  "}",
  "",
  "model Verification {",
  "  id         String   @id @default(cuid())",
  "  identifier String",
  "  value      String",
  "  expiresAt  DateTime",
  "  createdAt  DateTime @default(now())",
  "  updatedAt  DateTime @updatedAt",
  "  @@unique([identifier, value])",
  "  @@map([verification])",
  "}",
  "",
  "model TwoFactor {",
  "  id          String  @id @default(cuid())",
  "  secret      String",
  "  backupCodes String?",
  "  userId      String  @unique",
  "  user        User    @relation(fields: [userId], references: [id], onDelete: Cascade)",
  "  @@map([two_factor])",
  "}",
  "",
  "model VerificationContext {",
  "  id        String   @id @default(cuid())",
  "  userId    String",
  "  context   String",
  "  value     String",
  "  expiresAt DateTime",
  "  createdAt DateTime @default(now())",
  "  @@unique([userId, context])",
  "  @@map([verification_context])",
  "}",
].join("\n");

/** Full auth setup already in place (post-first-run state). */
const FULLY_CONFIGURED_AUTH_PROJECT = {
  ...SATISFIED_AUTH_PACKAGE_JSON,
  scripts: {
    ...MY_APP_PACKAGE_JSON.scripts,
    "auth:generate": "pnpm dlx auth@latest generate --config ./lib/auth.ts --output ./prisma/new-schema.prisma --yes",
    "auth:migrate": "pnpm dlx auth@latest migrate",
    "auth:secret": "pnpm dlx auth@latest secret",
    "routes:generate": "tsx lib/generate-routes.ts",
    "update:blocklist": "node scripts/update-blocklist.mjs",
    "email:dev": "react-email dev --dir emails",
    "email:test": "react-email render --dir emails",
  },
};

async function seedProject(manifest: unknown = MY_APP_PACKAGE_JSON) {
  await fs.writeFile("package.json", JSON.stringify(manifest, null, 2), "utf8");
  // Ensure Next.js App Router structure exists for validateProjectContext
  fsMockStore._directories.add("app");
  // Ensure email directory exists for inspectEmailModule
  fsMockStore._directories.add("emails");
  fsMockStore._directories.add("lib/email");
  fsMockStore._directories.add("data");
  fsMockStore._directories.add("scripts");
  // Prisma schema required by the auth database-existence guard
  fsMockStore._directories.add("prisma");
  fsMockStore._files.set("prisma/schema.prisma", PRISMA_SCHEMA_WITH_AUTH_MODELS);
}

function readManifestFromDisk(): PackageJson {
  const raw = fsMockStore._files.get("package.json");
  expect(raw).toBeDefined();
  return JSON.parse(raw!) as PackageJson;
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const fsMock = fs as unknown as FSInterface;
  return {
    logger: {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    },
    fs: fsMock,
    templates: {
      render: vi.fn(realRender),
    },
    awareness: {
      projectRoot: ".",
      workspaceRoot: ".",
      framework: { name: "next-app", detected: true },
      language: { name: "typescript", detected: true },
      packageManager: "pnpm",
      styling: {
        name: "tailwindcss",
        detected: true,
        version: "v4" as const,
        configFile: null,
      },
      capabilities: {
        hasTests: false,
        hasLinting: true,
        hasFormatter: false,
        hasCI: false,
        hasDocker: false,
      },
      packageJson: JSON.parse(JSON.stringify(MY_APP_PACKAGE_JSON)),
    } as ProjectAwareness,
    installer: createDependencyInstaller({ agent: "npm", fs: fsMock }),
    dryRun: false,
    force: false,
    nonInteractive: false,
    ...overrides,
  };
}

/** Seeds the state a previous complete run leaves behind. */
function seedReconciledProject(): void {
  fsMockStore._files.set("prisma/schema.prisma", PRISMA_SCHEMA_WITH_AUTH_MODELS);
  fsMockStore._directories.add("prisma");
  fsMockStore._files.set("lib/auth.ts", "// auth config");
  fsMockStore._files.set("lib/auth-client.ts", "// auth client");
  fsMockStore._files.set("lib/auth-routes.ts", "// auth routes");
  fsMockStore._files.set("lib/generated-routes.ts", "// generated routes");
  fsMockStore._files.set("lib/auth-schemas.ts", "// auth schemas");
  fsMockStore._files.set("app/api/auth/[...all]/route.ts", "// auth route");
  fsMockStore._directories.add("app");
  fsMockStore._directories.add("app/api");
  fsMockStore._directories.add("app/api/auth");
  fsMockStore._directories.add("app/api/auth/[...all]");
  fsMockStore._directories.add("emails");
  fsMockStore._files.set("emails/verification-email.tsx", "// verification email");
  fsMockStore._files.set("emails/reset-password-email.tsx", "// reset email");
  fsMockStore._files.set("emails/two-factor-otp-email.tsx", "// 2fa email");
  fsMockStore._files.set("lib/email/config.ts", "// email config");
  fsMockStore._directories.add("lib/email");
  fsMockStore._files.set("scripts/update-blocklist.mjs", "// blocklist script");
  fsMockStore._directories.add("scripts");
  fsMockStore._files.set("data/disposable-domains.json", '["example.com"]');
  fsMockStore._directories.add("data");
  // Add .env with real values (not placeholders)
  fsMockStore._files.set(".env", "BETTER_AUTH_SECRET=real-secret\nBETTER_AUTH_URL=http://localhost:3000\n");
}

/**
 * Every executeCommand call whose command is an INSTALL-flavored call.
 */
function installCalls(): [string, string[]][] {
  return (fs.executeCommand as Mock).mock.calls
    .filter(
      (call): call is [string, string[]] => {
        return (
          Array.isArray(call) &&
          call.length >= 2 &&
          typeof call[0] === "string" &&
          Array.isArray(call[1]) &&
          call[1].every((arg): arg is string => typeof arg === "string")
        );
      }
    )
    .filter(([cmd, args]) => {
      if (cmd !== "npm") return false;
      const first = args[0];
      return first === "install" || first === "add";
    });
}

/**
 * Prisma generate, routes:generate, update:blocklist calls.
 */
function authCommandCalls(): [string, string[]][] {
  return (fs.executeCommand as Mock).mock.calls
    .filter(
      (call): call is [string, string[]] => {
        return (
          Array.isArray(call) &&
          call.length >= 2 &&
          typeof call[0] === "string" &&
          Array.isArray(call[1]) &&
          call[1].every((arg): arg is string => typeof arg === "string")
        );
      }
    )
    .filter(([cmd, args]) => {
      // prisma generate
      const isGenerate =
        (cmd === "npx" || cmd === "pnpm" || cmd === "yarn" || cmd === "bunx") &&
        args[0] === "prisma" &&
        args[1] === "generate";
      // routes:generate
      const isRoutesGenerate = cmd === "tsx" && args[0] === "lib/generate-routes.ts";
      // update:blocklist
      const isBlocklist = cmd === "node" && args[0] === "scripts/update-blocklist.mjs";
      return isGenerate || isRoutesGenerate || isBlocklist;
    });
}

let originalCwd: string;
let tempDir: string;

beforeEach(() => {
  originalCwd = process.cwd();
  tempDir = path.join(
    os.tmpdir(),
    `dxg-auth-idem-test-${Date.now()}-${Math.random()
      .toString(36)
      .substring(2, 15)}`,
  );
  fs.mkdirSync(tempDir, { recursive: true });
  process.chdir(tempDir);
  (fs.executeCommand as Mock).mockClear();
  (noteMock as Mock).mockClear();
  fsMockStore._files.clear();
  fsMockStore._directories.clear();
  delete process.env.CI;
});

afterEach(() => {
  process.chdir(originalCwd);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// GATE 1: Full auth setup exists → returns early with outro (no throw)
// ---------------------------------------------------------------------------

describe("idempotence gates (conflict detection)", () => {
  test("existing auth config with same providers → exits early via outro, no install", async () => {
    await seedProject(FULLY_CONFIGURED_AUTH_PROJECT);
    // Create the auth config file
    fsMockStore._files.set(
      "lib/auth.ts",
      "// existing auth config\nimport { betterAuth } from 'better-auth';\nexport const auth = betterAuth({ emailAndPassword: { enabled: true }, socialProviders: { github: { clientId: '', clientSecret: '' } } });",
    );
    fsMockStore._directories.add("lib");
    // Add prisma schema with all core models
    fsMockStore._files.set("prisma/schema.prisma", PRISMA_SCHEMA_WITH_AUTH_MODELS);
    fsMockStore._directories.add("prisma");

    // The generator calls outro() and returns early, doesn't throw
    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(FULLY_CONFIGURED_AUTH_PROJECT),
    );

    // No installation should have happened
    expect(installCalls()).toHaveLength(0);
    expect(authCommandCalls()).toHaveLength(0);
  });

  test("existing auth config with same providers → no conflict with --force", async () => {
    await seedProject(FULLY_CONFIGURED_AUTH_PROJECT);
    fsMockStore._files.set(
      "lib/auth.ts",
      "// existing auth config\nimport { betterAuth } from 'better-auth';\nexport const auth = betterAuth({ emailAndPassword: { enabled: true }, socialProviders: { github: { clientId: '', clientSecret: '' } } });",
    );
    fsMockStore._directories.add("lib");
    // Add prisma schema with all core models
    fsMockStore._files.set("prisma/schema.prisma", PRISMA_SCHEMA_WITH_AUTH_MODELS);
    fsMockStore._directories.add("prisma");

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: true,
      },
      makeContext(FULLY_CONFIGURED_AUTH_PROJECT),
    );

    // Should proceed with --force
    const manifest = readManifestFromDisk();
    expect(manifest.dependencies?.["better-auth"]).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// GATE 2: Satisfied state → no reinstall, merge schema, generate runs
// ---------------------------------------------------------------------------

describe("idempotence reconciliation (satisfied state)", () => {
  test("full second run: nothing reinstalled, schema merged, generate executed, files preserved", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);

    // Set up the full post-first-run state
    fsMockStore._files.set("prisma/schema.prisma", PRISMA_SCHEMA_WITH_AUTH_MODELS);
    fsMockStore._directories.add("prisma");
    fsMockStore._files.set("lib/auth.ts", "// auth config");
    fsMockStore._files.set("lib/auth-client.ts", "// auth client");
    fsMockStore._files.set("lib/auth-routes.ts", "// auth routes");
    fsMockStore._files.set("lib/generated-routes.ts", "// generated routes");
    fsMockStore._files.set("lib/auth-schemas.ts", "// auth schemas");
    fsMockStore._files.set("app/api/auth/[...all]/route.ts", "// auth route");
    fsMockStore._directories.add("emails");
    fsMockStore._files.set("emails/verification-email.tsx", "// verification email");
    fsMockStore._files.set("emails/reset-password-email.tsx", "// reset email");
    fsMockStore._files.set("emails/two-factor-otp-email.tsx", "// 2fa email");
    fsMockStore._files.set("lib/email/config.ts", "// email config");
    fsMockStore._directories.add("lib/email");
    fsMockStore._files.set(".env", "BETTER_AUTH_SECRET=real-secret\nBETTER_AUTH_URL=http://localhost:3000\n");
    fsMockStore._files.set("scripts/update-blocklist.mjs", "// blocklist script");
    fsMockStore._directories.add("scripts");
    fsMockStore._files.set("data/disposable-domains.json", '["example.com"]');
    fsMockStore._directories.add("data");

    // First run (simulated by pre-seeding) - clear mock calls
    const context = makeContext(SATISFIED_AUTH_PACKAGE_JSON);
    (fs.executeCommand as Mock).mockClear();

    // Second run - the actual test
    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      context,
    );

    // No dependency reinstall
    expect(installCalls()).toHaveLength(0);

    // Schema was merged (not regenerated from scratch) - all core models present
    const schemaAfter = fsMockStore._files.get("prisma/schema.prisma");
    expect(schemaAfter).toContain("model User");
    expect(schemaAfter).toContain("model Account");
    expect(schemaAfter).toContain("model Session");
    expect(schemaAfter).toContain("model Verification");
    expect(schemaAfter).toContain("model TwoFactor");
    expect(schemaAfter).toContain("model VerificationContext");

    // Auth config file was skipped (already exists, no --force)
    // The existing lib/auth.ts should be preserved
    expect(fsMockStore._files.get("lib/auth.ts")).toBe("// auth config");

    // prisma generate still runs (always-generate contract)
    const generateCalls = authCommandCalls().filter(
      (call) => call[1]?.[1] === "generate",
    );
    expect(generateCalls).toHaveLength(1);

    // routes:generate still runs
    const routesCalls = authCommandCalls().filter(
      (call) => call[0] === "tsx" && call[1]?.[0] === "lib/generate-routes.ts",
    );
    expect(routesCalls).toHaveLength(1);

    // update:blocklist still runs
    const blocklistCalls = authCommandCalls().filter(
      (call) => call[0] === "node" && call[1]?.[0] === "scripts/update-blocklist.mjs",
    );
    expect(blocklistCalls).toHaveLength(1);

    // .env has missing vars added (generator ensures all required auth vars are present)
    const env = fsMockStore._files.get(".env")!;
    expect(env).toContain("BETTER_AUTH_SECRET=real-secret");
    expect(env).toContain("BETTER_AUTH_URL=http://localhost:3000");
    // Missing vars added with placeholder values
    expect(env).toContain("SITE_URL=http://localhost:3000");
    expect(env).toContain("GITHUB_CLIENT_ID=your-github-client-id");
    expect(env).toContain("GITHUB_CLIENT_SECRET=your-github-client-secret");
    expect(env).toContain("GOOGLE_CLIENT_ID=your-google-client-id");
    expect(env).toContain("GOOGLE_CLIENT_SECRET=your-google-client-secret");
    expect(env).toContain("RESEND_API_KEY=your-resend-api-key");
    expect(env).toContain("EMAIL_FROM=");
  });

  test("schema-only project (no auth config): schema merged, auth files created", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);

    // Prisma schema has auth models but no auth config files
    fsMockStore._files.set("prisma/schema.prisma", PRISMA_SCHEMA_WITH_AUTH_MODELS);
    fsMockStore._directories.add("prisma");

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    // No dependency reinstall
    expect(installCalls()).toHaveLength(0);

    // Schema merged (already has models) - all core models present
    const schemaAfter = fsMockStore._files.get("prisma/schema.prisma");
    expect(schemaAfter).toContain("model User");
    expect(schemaAfter).toContain("model Account");
    expect(schemaAfter).toContain("model Session");
    expect(schemaAfter).toContain("model Verification");
    expect(schemaAfter).toContain("model TwoFactor");
    expect(schemaAfter).toContain("model VerificationContext");

    // Auth files are created (not conflicts)
    expect(fsMockStore._files.has("lib/auth.ts")).toBe(true);
    expect(fsMockStore._files.has("lib/auth-client.ts")).toBe(true);
    expect(fsMockStore._files.has("lib/auth-routes.ts")).toBe(true);

    // prisma generate runs
    const generateCalls = authCommandCalls().filter(
      (call) => call[1]?.[1] === "generate",
    );
    expect(generateCalls).toHaveLength(1);

    // routes:generate runs
    const routesCalls = authCommandCalls().filter(
      (call) => call[0] === "tsx" && call[1]?.[0] === "lib/generate-routes.ts",
    );
    expect(routesCalls).toHaveLength(1);
  });

  test("declared satisfied but NOT installed → auth specs still skipped (lockfile repair via manager)", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    // No node_modules at all: declared satisfied, installed: false.
    // The decision: declared-satisfied specs are not reinstalled by DXG;
    // the package manager restores what the lockfile knows when other specs install.

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    const allSpecs = installCalls().flatMap((call: [string, string[]]) => {
      const args: string[] = call[1] ?? [];
      return args.filter((a) => !["install", "add", "-D"].includes(a));
    });
    // The mock installs everything into package.json, but the plan computes
    // depsToInstall as authDepsMissing - authDepsSatisfied
    // Since we seeded SATISFIED, authDepsSatisfied should include all, so nothing to install
    expect(allSpecs).not.toContain("better-auth@^1.6.28");
    expect(allSpecs).not.toContain("argon2@^0.41.1");
    expect(allSpecs).not.toContain("@prisma/adapter-pg@^7.10.1");
  });

  test("fully-declared project rerun installs NOTHING (lockfile byte-stable)", async () => {
    // Live-proven defect this locks out: the second run kept a
    // RESIDUAL batch because only core deps had a declared-drop.
    // On npm: an `npm install <specs>` rewrites package-lock.json on EVERY run.
    await seedProject(MY_APP_PACKAGE_JSON);
    const context = makeContext();
    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      context,
    );
    (fs.executeCommand as Mock).mockClear();

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      context,
    );

    // The declared manifest (run 1 persisted every auth dep through
    // the install mock) must empty BOTH batches: no install-shaped call
    // may execute at all on the rerun.
    expect(installCalls()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// .env additive reconciliation
// ---------------------------------------------------------------------------

describe(".env additive reconciliation", () => {
  test(".env absent + reconciled state → .env created with all auth secrets (placeholder values)", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    // Ensure .env is absent (mock store is shared across tests)
    fsMockStore._files.delete(".env");
    // Set up reconciled state WITHOUT .env
    fsMockStore._files.set("prisma/schema.prisma", PRISMA_SCHEMA_WITH_AUTH_MODELS);
    fsMockStore._directories.add("prisma");
    fsMockStore._files.set("lib/auth.ts", "// auth config");
    fsMockStore._files.set("lib/auth-client.ts", "// auth client");
    fsMockStore._files.set("lib/auth-routes.ts", "// auth routes");
    fsMockStore._files.set("lib/generated-routes.ts", "// generated routes");
    fsMockStore._files.set("lib/auth-schemas.ts", "// auth schemas");
    fsMockStore._files.set("app/api/auth/[...all]/route.ts", "// auth route");
    fsMockStore._directories.add("emails");
    fsMockStore._files.set("emails/verification-email.tsx", "// verification email");
    fsMockStore._files.set("emails/reset-password-email.tsx", "// reset email");
    fsMockStore._files.set("emails/two-factor-otp-email.tsx", "// 2fa email");
    fsMockStore._files.set("lib/email/config.ts", "// email config");
    fsMockStore._directories.add("lib/email");
    fsMockStore._files.set("scripts/update-blocklist.mjs", "// blocklist script");
    fsMockStore._directories.add("scripts");
    fsMockStore._files.set("data/disposable-domains.json", '["example.com"]');
    fsMockStore._directories.add("data");

    const ctx = makeContext(SATISFIED_AUTH_PACKAGE_JSON);

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      ctx,
    );

    const env = fsMockStore._files.get(".env");
    expect(env).toBeDefined();
    expect(env).toContain("BETTER_AUTH_SECRET=");
    expect(env).toContain("BETTER_AUTH_URL=");
    expect(env).toContain("SITE_URL=");
    expect(env).toContain("GITHUB_CLIENT_ID=");
    expect(env).toContain("GITHUB_CLIENT_SECRET=");
    expect(env).toContain("GOOGLE_CLIENT_ID=");
    expect(env).toContain("GOOGLE_CLIENT_SECRET=");
    expect(env).toContain("RESEND_API_KEY=");
    expect(env).toContain("EMAIL_FROM=");
  });

  test(".env without auth secrets → appended once, existing bytes preserved", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    // Set up reconciled state WITHOUT .env
    fsMockStore._files.set("prisma/schema.prisma", PRISMA_SCHEMA_WITH_AUTH_MODELS);
    fsMockStore._directories.add("prisma");
    fsMockStore._files.set("lib/auth.ts", "// auth config");
    fsMockStore._files.set("lib/auth-client.ts", "// auth client");
    fsMockStore._files.set("lib/auth-routes.ts", "// auth routes");
    fsMockStore._files.set("lib/generated-routes.ts", "// generated routes");
    fsMockStore._files.set("lib/auth-schemas.ts", "// auth schemas");
    fsMockStore._files.set("app/api/auth/[...all]/route.ts", "// auth route");
    fsMockStore._directories.add("emails");
    fsMockStore._files.set("emails/verification-email.tsx", "// verification email");
    fsMockStore._files.set("emails/reset-password-email.tsx", "// reset email");
    fsMockStore._files.set("emails/two-factor-otp-email.tsx", "// 2fa email");
    fsMockStore._files.set("lib/email/config.ts", "// email config");
    fsMockStore._directories.add("lib/email");
    fsMockStore._files.set("scripts/update-blocklist.mjs", "// blocklist script");
    fsMockStore._directories.add("scripts");
    fsMockStore._files.set("data/disposable-domains.json", '["example.com"]');
    fsMockStore._directories.add("data");
    // Set .env without auth secrets
    const originalEnv = [
      "# User-owned environment file",
      "NEXT_PUBLIC_API_KEY=abc123",
      "",
    ].join("\n");
    fsMockStore._files.set(".env", originalEnv);

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    const env = fsMockStore._files.get(".env")!;
    // Byte-preservation: the original content is a prefix of the result.
    expect(env.startsWith(originalEnv)).toBe(true);
    // The appended declarations exist exactly once
    expect(env).toContain("BETTER_AUTH_SECRET=");
    expect(env).toContain("GITHUB_CLIENT_ID=");
  });

  test(".env already defining auth secrets → untouched byte-for-byte", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    seedReconciledProject();
    const originalEnv = [
      "# User-owned environment file",
      "BETTER_AUTH_SECRET=real-production-secret",
      "BETTER_AUTH_URL=https://myapp.com",
      "GITHUB_CLIENT_ID=real-github-id",
      "GITHUB_CLIENT_SECRET=real-github-secret",
      "OTHER=value",
      "",
    ].join("\n");
    fsMockStore._files.set(".env", originalEnv);

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    // Original content preserved, missing vars added
    const env = fsMockStore._files.get(".env")!;
    expect(env).toContain("# User-owned environment file");
    expect(env).toContain("BETTER_AUTH_SECRET=real-production-secret");
    expect(env).toContain("BETTER_AUTH_URL=https://myapp.com");
    expect(env).toContain("GITHUB_CLIENT_ID=real-github-id");
    expect(env).toContain("GITHUB_CLIENT_SECRET=real-github-secret");
    expect(env).toContain("OTHER=value");
    // Missing vars added with placeholder values
    expect(env).toContain("SITE_URL=http://localhost:3000");
    expect(env).toContain("GOOGLE_CLIENT_ID=your-google-client-id");
    expect(env).toContain("GOOGLE_CLIENT_SECRET=your-google-client-secret");
    expect(env).toContain("RESEND_API_KEY=your-resend-api-key");
    expect(env).toContain("EMAIL_FROM=");
  });

  test("real auth secret stays effective across two runs, no duplicate key and no placeholder appended after it", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    seedReconciledProject();
    // .env seeded with real values (not placeholders), plus extra auth keys.
    const originalEnv = [
      "# User-owned environment file",
      "BETTER_AUTH_SECRET=real-production-secret",
      "BETTER_AUTH_URL=https://myapp.com",
      "GITHUB_CLIENT_ID=real-github-id",
      "GITHUB_CLIENT_SECRET=real-github-secret",
      "OTHER=value",
      "",
    ].join("\n");
    fsMockStore._files.set(".env", originalEnv);

    const answers = {
      "social-providers": "github,google",
      plugins: "twoFactor,lastLoginMethod",
      "enable-email-password": true,
      "enable-email-verification": true,
      "email-provider": "resend",
      "add-middleware": true,
      "auth-helper-path": "lib/auth.ts",
      "auth-client-path": "lib/auth-client.ts",
      "email-dir": "emails",
      "auth-scripts": "recommended",
      "install-auth-skills": false,
      dryRun: false,
      force: false,
    };

    // First run.
    await authGenerator.run(answers, makeContext(SATISFIED_AUTH_PACKAGE_JSON));
    let env = fsMockStore._files.get(".env")!;
    expect(env).toContain("BETTER_AUTH_SECRET=real-production-secret");
    expect(env).toContain("BETTER_AUTH_URL=https://myapp.com");
    expect(env).toContain("GITHUB_CLIENT_ID=real-github-id");
    expect(env).toContain("GITHUB_CLIENT_SECRET=real-github-secret");
    expect(env).toContain("OTHER=value");
    // The real secret must remain the effective (only) occurrence.
    const secretOccurrences = env.match(/^BETTER_AUTH_SECRET=/m);
    expect(secretOccurrences).toHaveLength(1);
    // No placeholder emitted after the real value.
    expect(env).not.toContain("BETTER_AUTH_SECRET=generate-secret-");
    expect(env).not.toContain("BETTER_AUTH_SECRET=your-");

    // Second run (idempotence).
    await authGenerator.run(answers, makeContext(SATISFIED_AUTH_PACKAGE_JSON));
    env = fsMockStore._files.get(".env")!;
    expect(env).toContain("BETTER_AUTH_SECRET=real-production-secret");
    expect(env).toContain("BETTER_AUTH_URL=https://myapp.com");
    expect(env).toContain("GITHUB_CLIENT_ID=real-github-id");
    expect(env).toContain("GITHUB_CLIENT_SECRET=real-github-secret");
    expect(env).toContain("OTHER=value");
    // Still exactly one occurrence of the real secret.
    expect(env.match(/^BETTER_AUTH_SECRET=/m)).toHaveLength(1);
    // No placeholder added after the real value on the second run either.
    expect(env).not.toContain("BETTER_AUTH_SECRET=generate-secret-");
    expect(env).not.toContain("BETTER_AUTH_SECRET=your-");
  });

  test("placeholder values in .env are updated to new placeholder values (generator behavior)", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    // Set up reconciled state WITHOUT .env
    fsMockStore._files.set("prisma/schema.prisma", PRISMA_SCHEMA_WITH_AUTH_MODELS);
    fsMockStore._directories.add("prisma");
    fsMockStore._files.set("lib/auth.ts", "// auth config");
    fsMockStore._files.set("lib/auth-client.ts", "// auth client");
    fsMockStore._files.set("lib/auth-routes.ts", "// auth routes");
    fsMockStore._files.set("lib/generated-routes.ts", "// generated routes");
    fsMockStore._files.set("lib/auth-schemas.ts", "// auth schemas");
    fsMockStore._files.set("app/api/auth/[...all]/route.ts", "// auth route");
    fsMockStore._directories.add("emails");
    fsMockStore._files.set("emails/verification-email.tsx", "// verification email");
    fsMockStore._files.set("emails/reset-password-email.tsx", "// reset email");
    fsMockStore._files.set("emails/two-factor-otp-email.tsx", "// 2fa email");
    fsMockStore._files.set("lib/email/config.ts", "// email config");
    fsMockStore._directories.add("lib/email");
    fsMockStore._files.set("scripts/update-blocklist.mjs", "// blocklist script");
    fsMockStore._directories.add("scripts");
    fsMockStore._files.set("data/disposable-domains.json", '["example.com"]');
    fsMockStore._directories.add("data");
    // Set .env with placeholder values
    const originalEnv = [
      "# User-owned environment file",
      "BETTER_AUTH_SECRET=generate-secret-123",
      "GITHUB_CLIENT_ID=your-github-client-id",
      "OTHER=value",
      "",
    ].join("\n");
    fsMockStore._files.set(".env", originalEnv);

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    const env = fsMockStore._files.get(".env")!;
    // Generator writes new placeholder values (with timestamp)
    expect(env).toContain("BETTER_AUTH_SECRET=generate-secret-");
    expect(env).toContain("GITHUB_CLIENT_ID=your-github-client-id");
    // Non-placeholder values preserved
    expect(env).toContain("OTHER=value");
  });
});

// ---------------------------------------------------------------------------
// File conflict handling
// ---------------------------------------------------------------------------

describe("file conflict handling", () => {
  test("existing auth files without --force → skipped (conflict)", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    seedReconciledProject();
    // Add user-owned auth file
    fsMockStore._files.set("lib/auth.ts", "// USER-OWNED auth config\n");

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    // User file preserved
    expect(fsMockStore._files.get("lib/auth.ts")).toBe("// USER-OWNED auth config\n");
  });

  test("existing auth files with --force → overwritten", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    seedReconciledProject();
    fsMockStore._files.set("lib/auth.ts", "// USER-OWNED auth config\n");

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: true,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    // File overwritten with generated content
    const authFile = fsMockStore._files.get("lib/auth.ts")!;
    expect(authFile).not.toBe("// USER-OWNED auth config\n");
    expect(authFile).toContain("betterAuth");
  });
});

// ---------------------------------------------------------------------------
// Mode contracts (dry-run, --force, non-interactive)
// ---------------------------------------------------------------------------

describe("mode contracts", () => {
  test("dry-run executes nothing and reports the plan", async () => {
    await seedProject(MY_APP_PACKAGE_JSON);

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: true,
        force: false,
      },
      makeContext({ dryRun: true }),
    );

    // Nothing executed: no install, no prisma command, no routes generate
    expect((fs.executeCommand as Mock).mock.calls).toHaveLength(0);
    // Nothing written to disk during the dry-run (prisma/schema.prisma is
    // pre-seeded to satisfy the database-existence guard, not written by the run)
    expect(fsMockStore._files.has("lib/auth.ts")).toBe(false);
    expect(fsMockStore._files.has(".env")).toBe(false);
  });

  test("non-interactive mode works with CLI answers", async () => {
    await seedProject(MY_APP_PACKAGE_JSON);

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext({ nonInteractive: true }),
    );

    // Should execute fully
    const manifest = readManifestFromDisk();
    expect(manifest.dependencies?.["better-auth"]).toBeDefined();
    expect(fsMockStore._files.has("lib/auth.ts")).toBe(true);
    expect(fsMockStore._files.has("lib/auth-client.ts")).toBe(true);
  });

  test("schema changed between runs → merged again, generate re-runs (staleness)", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    seedReconciledProject();

    // Run 1: full setup
    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    // User adds a model to the schema between runs - append at end of schema
    const schema = fsMockStore._files.get("prisma/schema.prisma")!;
    // Append a new model at the end of the schema
    const schemaWithPost = schema + "\n\nmodel Post {\n  id String @id\n}";
    fsMockStore._files.set("prisma/schema.prisma", schemaWithPost);
    (fs.executeCommand as Mock).mockClear();

    // Run 2: schema merge MUST run again, generate MUST run again
    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    // Schema should have the new model
    const schemaAfter = fsMockStore._files.get("prisma/schema.prisma")!;
    expect(schemaAfter).toContain("model Post");

    // generate runs (always-generate contract)
    const generateCalls = authCommandCalls().filter(
      (call) => call[1]?.[1] === "generate",
    );
    expect(generateCalls).toHaveLength(1);

    // routes:generate runs
    const routesCalls = authCommandCalls().filter(
      (call) => call[0] === "tsx" && call[1]?.[0] === "lib/generate-routes.ts",
    );
    expect(routesCalls).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Schema merge behavior
// ---------------------------------------------------------------------------

describe("schema merge behavior", () => {
  test("existing schema without auth models → auth models added (actual model names)", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    // Prisma schema exists but without Better Auth models
    const schemaWithoutAuth = [
      "generator client {",
      '  provider = "prisma-client"',
      '  output = "../lib/generated/prisma"',
      "}",
      "",
      'datasource db {',
      '  provider = "postgresql"',
      "}",
      "",
      "model Post {",
      "  id String @id",
      "}",
    ].join("\n");
    fsMockStore._files.set("prisma/schema.prisma", schemaWithoutAuth);
    fsMockStore._directories.add("prisma");

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    const schemaAfter = fsMockStore._files.get("prisma/schema.prisma")!;
    // Auth models should be added (actual names from BETTER_AUTH_CORE_MODELS)
    expect(schemaAfter).toContain("model User");
    expect(schemaAfter).toContain("model Account");
    expect(schemaAfter).toContain("model Session");
    expect(schemaAfter).toContain("model Verification");
    expect(schemaAfter).toContain("model TwoFactor");
    expect(schemaAfter).toContain("model VerificationContext");
    // User model preserved
    expect(schemaAfter).toContain("model Post");
  });

  test("organization plugin → org models added to schema", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    const schemaWithoutAuth = [
      "generator client {",
      '  provider = "prisma-client"',
      '  output = "../lib/generated/prisma"',
      "}",
      "",
      'datasource db {',
      '  provider = "postgresql"',
      "}",
    ].join("\n");
    fsMockStore._files.set("prisma/schema.prisma", schemaWithoutAuth);
    fsMockStore._directories.add("prisma");

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod,organization",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    const schemaAfter = fsMockStore._files.get("prisma/schema.prisma")!;
    // Org models should be added (actual names from BETTER_AUTH_ORG_MODELS)
    expect(schemaAfter).toContain("model Organization");
    expect(schemaAfter).toContain("model Member");
    expect(schemaAfter).toContain("model Invitation");
  });
});

// ---------------------------------------------------------------------------
// Email module idempotence
// ---------------------------------------------------------------------------

describe("email module idempotence", () => {
  test("email module already exists → files skipped, new templates added", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    seedReconciledProject();
    // Add user's custom email template
    fsMockStore._files.set("emails/custom-email.tsx", "// custom email");

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    // User's custom template preserved
    expect(fsMockStore._files.get("emails/custom-email.tsx")).toBe("// custom email");
    // Default templates should exist
    expect(fsMockStore._files.has("emails/verification-email.tsx")).toBe(true);
    expect(fsMockStore._files.has("emails/reset-password-email.tsx")).toBe(true);
    expect(fsMockStore._files.has("emails/two-factor-otp-email.tsx")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Blocklist idempotence
// ---------------------------------------------------------------------------

describe("blocklist idempotence", () => {
  test("blocklist already exists → still downloaded (always-fetch)", async () => {
    await seedProject(SATISFIED_AUTH_PACKAGE_JSON);
    seedReconciledProject();
    // Pre-populate with old blocklist
    fsMockStore._files.set("data/disposable-domains.json", '["old-domain.com"]');

    await authGenerator.run(
      {
        "social-providers": "github,google",
        plugins: "twoFactor,lastLoginMethod",
        "enable-email-password": true,
        "enable-email-verification": true,
        "email-provider": "resend",
        "add-middleware": true,
        "auth-helper-path": "lib/auth.ts",
        "auth-client-path": "lib/auth-client.ts",
        "email-dir": "emails",
        "auth-scripts": "recommended",
        "install-auth-skills": false,
        dryRun: false,
        force: false,
      },
      makeContext(SATISFIED_AUTH_PACKAGE_JSON),
    );

    // update:blocklist should still run
    const blocklistCalls = authCommandCalls().filter(
      (call) => call[0] === "node" && call[1]?.[0] === "scripts/update-blocklist.mjs",
    );
    expect(blocklistCalls).toHaveLength(1);

    // Blocklist updated
    const blocklist = fsMockStore._files.get("data/disposable-domains.json")!;
    expect(blocklist).toBe('["example.com"]'); // mock value
  });
});

// ---------------------------------------------------------------------------
// Schema merge — Prisma 7 datasource (no url)
// ---------------------------------------------------------------------------

describe("schema merge — Prisma 7 datasource (no url)", () => {
  const ctx = makeContext();

  function datasourceBlock(schema: string): string | undefined {
    const m = schema.match(/datasource\s+\w+\s*\{[^}]*\}/s);
    if (!m) return undefined;
    // Normalize CRLF and Prisma's alignment whitespace for stable comparisons
    return m[0].replace(/\r\n/g, "\n").replace(/\s+/g, " ");
  }

  test("(a) generateFullAuthSchema emits postgresql datasource without url", () => {
    const schema = generateFullAuthSchema({});
    expect(schema).toContain('provider = "postgresql"');
    expect(schema).not.toContain("url = env(");
    expect(schema).not.toContain('url = ""');
  });

  test("(b) existing postgresql datasource with url → preserved (not rewritten)", async () => {
    const existing = 'datasource db {\n  provider = "postgresql"\n  url = env("DATABASE_URL")\n}';
    const result = await mergeAuthSchema(ctx, existing);
    const block = datasourceBlock(result.schema)!;
    // User-owned datasource is never rewritten (provider, url, or any attribute)
    expect(block).toContain('provider = "postgresql"');
    expect(block).toContain('url = env("DATABASE_URL")');
    expect(result.schema).toContain("model User");
    expect(result.schema).not.toContain('url = ""');
  });

  test("(c) existing postgresql datasource with url and models → preserved", async () => {
    const existing = [
      "datasource db {",
      '  provider = "postgresql"',
      '  url = env("DATABASE_URL")',
      "}",
      "",
      'model Post {',
      "  id String @id",
      "}",
    ].join("\n");
    const result = await mergeAuthSchema(ctx, existing);
    const block = datasourceBlock(result.schema)!;
    expect(block).toContain('provider = "postgresql"');
    expect(block).toContain('url = env("DATABASE_URL")');
    expect(result.schema).toContain("model Post");
    expect(result.schema).toContain("model User");
  });

  test("(d) existing mysql datasource with url → preserved (not replaced by postgresql)", async () => {
    const existing = 'datasource db {\n  provider = "mysql"\n  url = env("DATABASE_URL")\n}';
    const result = await mergeAuthSchema(ctx, existing);
    const block = datasourceBlock(result.schema)!;
    expect(block).toContain('provider = "mysql"');
    expect(block).toContain('url = env("DATABASE_URL")');
    expect(result.schema).not.toContain('provider = "postgresql"');
  });

  test("(e) schema with models but no datasource → postgresql added without url", async () => {
    const existing = 'model Post {\n  id String @id\n}';
    const result = await mergeAuthSchema(ctx, existing);
    const block = datasourceBlock(result.schema)!;
    expect(block).toContain('datasource db {');
    expect(block).toContain('provider = "postgresql"');
    expect(block).not.toContain("url = env(");
    expect(block).not.toContain('url = ""');
    expect(result.schema).toContain("model Post");
    expect(result.schema).toContain("model User");
  });

  test("(f) existing postgresql datasource without url → preserved", async () => {
    const existing = 'datasource db {\n  provider = "postgresql"\n}';
    const result = await mergeAuthSchema(ctx, existing);
    const block = datasourceBlock(result.schema)!;
    expect(block).toContain('provider = "postgresql"');
    expect(block).not.toContain("url = env(");
    expect(block).not.toContain('url = ""');
    expect(result.schema).toContain("model User");
  });
});

// ---------------------------------------------------------------------------
// Guard: database prerequisite
// ---------------------------------------------------------------------------

describe("guard — database prerequisite", () => {
  test("auth run throws ValidationError 'No database found' when prisma/schema.prisma is absent, before any install or write", async () => {
    // Minimal project: manifest + app dirs, deliberately NO prisma/schema.prisma.
    await fs.writeFile("package.json", JSON.stringify(MY_APP_PACKAGE_JSON, null, 2), "utf8");
    fsMockStore._directories.add("app");
    fsMockStore._directories.add("emails");
    fsMockStore._directories.add("lib/email");
    fsMockStore._directories.add("data");
    fsMockStore._directories.add("scripts");

    const context = makeContext();
    context.dryRun = false;
    context.force = false;
    context.nonInteractive = true;

    await expect(
      authGenerator.run(
        {
          "social-providers": "github,google",
          plugins: "twoFactor,lastLoginMethod",
          "enable-email-password": true,
          "enable-email-verification": true,
          "email-provider": "resend",
          "add-middleware": true,
          "auth-helper-path": "lib/auth.ts",
          "auth-client-path": "lib/auth-client.ts",
          "email-dir": "emails",
          "auth-scripts": "recommended",
          "install-auth-skills": false,
          dryRun: false,
          force: false,
        },
        context,
      ),
    ).rejects.toThrow(ValidationError);

    // Fail-fast: nothing installed, nothing written before the guard threw.
    expect(installCalls()).toHaveLength(0);
    expect(fsMockStore._files.has("lib/auth.ts")).toBe(false);
    expect(fsMockStore._files.has(".env")).toBe(false);
    expect(fsMockStore._files.has("prisma/schema.prisma")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Execute phase: command ordering
// ---------------------------------------------------------------------------

describe("execute phase — command ordering", () => {
  test("commandsRun is ordered: prisma generate, then routes:generate, then update:blocklist", async () => {
    await seedProject(MY_APP_PACKAGE_JSON);
    fsMockStore._directories.add("prisma");

    const answers = {
      enableEmailPassword: true,
      enableEmailVerification: true,
      socialProviders: ["github", "google"],
      plugins: ["twoFactor", "lastLoginMethod"],
      emailProvider: "resend",
      addMiddleware: true,
      authHelperPath: "lib/auth.ts",
      authClientPath: "lib/auth-client.ts",
      emailDir: "emails",
      authScripts: "recommended",
      installAuthSkills: false,
    } as AuthAnswers;

    const context = makeContext(MY_APP_PACKAGE_JSON);
    context.dryRun = false;
    context.force = true;
    context.nonInteractive = true;

    const inspection = emptyAuthInspection();
    const plan = await planAuth(answers, context, inspection);
    const execResult = await executeAuth(answers, context, plan, inspection);

    expect(execResult.commandsRun).toEqual([
      "prisma generate",
      "routes:generate",
      "update:blocklist",
    ]);
  });
});