/**
 * Regression tests for the package.json manifest invariant for auth generator:
 *
 *   package.json == the dependencies DXG actually installed
 *
 * The auth generator uses @dxgjs/fs.addPackageScripts for script injection.
 * This must respect:
 * - Identical scripts: skipped (noop on rerun)
 * - Conflicting scripts: reported, existing command preserved without --force
 * - --force: overwrites conflicting scripts
 * - dryRun: does not mutate package.json
 * - Dependencies installed by package manager survive script injection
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
import type { FSInterface, Generator } from "../../types";
import type { ProjectAwareness } from "@dxgjs/workspace";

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

vi.mock("@dxgjs/fs", async () => {
  const actual = await vi.importActual<typeof import("@dxgjs/fs")>("@dxgjs/fs");
  const _files = new Map<string, string>();
  const _directories = new Set<string>();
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
    stat: vi.fn().mockImplementation(async (filePath: string) => {
      if (_files.has(filePath)) {
        return { isDirectory: () => false };
      }
      if (_directories.has(filePath)) {
        return { isDirectory: () => true };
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
        // Return empty array for mocked directories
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
    render: vi.fn(actual.render),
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

let authGenerator: Generator;

beforeAll(async () => {
  const indexModule = await import("./index");
  authGenerator = indexModule.default;
});

const fsMockStore = fs as unknown as {
  _files: Map<string, string>;
  _directories: Set<string>;
};

/** Package.json manifest shape as read from disk. */
interface PackageJsonManifest {
  name: string;
  version: string;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
  [key: string]: unknown;
}

/** A fresh Next.js app manifest. */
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
  devDependencies: {
    "@tailwindcss/postcss": "^4",
    "@types/node": "^20",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    eslint: "^9",
    "eslint-config-next": "16.2.12",
    tailwindcss: "^4",
    typescript: "^5",
  },
};

async function seedProject(manifest: unknown = MY_APP_PACKAGE_JSON) {
  await fs.writeFile("package.json", JSON.stringify(manifest, null, 2), "utf8");
  // Ensure Next.js App Router structure exists for validateProjectContext
  fsMockStore._directories.add("app");
  // Ensure emails directory exists for inspectEmailModule
  fsMockStore._directories.add("emails");
  fsMockStore._directories.add("lib/email");
  fsMockStore._directories.add("data");
  // Prisma schema required by the auth database-existence guard
  fsMockStore._directories.add("prisma");
  fsMockStore._files.set(
    "prisma/schema.prisma",
    [
      'generator client {',
      '  provider = "prisma-client"',
      '  output = "../lib/generated/prisma"',
      "}",
      '',
      'datasource db {',
      '  provider = "postgresql"',
      '  url = env("DATABASE_URL")',
      "}",
      '',
      "model User {",
      '  id    String  @id @default(cuid())',
      '  email String  @unique',
      "}",
    ].join("\n"),
  );
}

/** The manifest exactly as pnpm/the outside world would read it from disk. */
function readManifestFromDisk(): PackageJsonManifest {
  const raw = fsMockStore._files.get("package.json");
  expect(raw).toBeDefined();
  return JSON.parse(raw!);
}

/** A GeneratorContext holding a STALE awareness snapshot, like the CLI. */
function makeContext(
  manifest: unknown = MY_APP_PACKAGE_JSON,
  overrides: Record<string, unknown> = {},
) {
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
      framework: { name: "next-app" as const, detected: true },
      language: { name: "typescript" as const, detected: true },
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
      packageJson: JSON.parse(JSON.stringify(manifest)),
    },
    installer: createDependencyInstaller({ agent: "npm", fs: fsMock }),
    dryRun: false,
    force: false,
    ...overrides,
  };
}

function notes(): string[] {
  return (noteMock as Mock).mock.calls.map((call) => String(call[0]));
}

function noteTitles(): string[] {
  return (noteMock as Mock).mock.calls.map((call) => String(call[1]));
}

/**
 * Find the Operation Summary note for a specific run.
 * The TerminalRenderer.renderCompleteFlow calls noteMock with title "Operation Summary".
 * We find the note where the title (second argument) is "Operation Summary".
 */
function operationSummary(runIndex = 0): string {
  const titles = noteTitles();
  const opSummaryIndices = titles
    .map((title, idx) => (title === "Operation Summary" ? idx : -1))
    .filter((idx) => idx !== -1);
  expect(opSummaryIndices.length).toBeGreaterThan(runIndex);
  const noteIndex = opSummaryIndices[runIndex];
  return notes()[noteIndex];
}

describe("auth package manifest invariant (dependencies survive script injection)", () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    tempDir = path.join(
      os.tmpdir(),
      `dxg-auth-manifest-test-${Date.now()}-${Math.random()
        .toString(36)
        .substring(2, 15)}`,
    );
    fs.mkdirSync(tempDir, { recursive: true });
    process.chdir(tempDir);
    vi.clearAllMocks();
    fsMockStore._files.clear();
    fsMockStore._directories.clear();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  test("auth dependencies installed by package manager survive script injection", async () => {
    await seedProject();

    const cliAnswers = {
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

    await authGenerator.run(cliAnswers, makeContext());

    const final = readManifestFromDisk();

    // Auth dependencies must be declared after script injection (from authDependencies in auth-meta.ts)
    expect(final.dependencies).toMatchObject({
      "better-auth": expect.any(String),
      argon2: expect.any(String),
      nodemailer: expect.any(String),
      "@react-email/components": expect.any(String),
      zod: expect.any(String),
      "react-hook-form": expect.any(String),
      "@hookform/resolvers": expect.any(String),
      sonner: expect.any(String),
      "lucide-react": expect.any(String),
    });
    // Auth dev dependencies (from authDevDependencies in auth-meta.ts)
    expect(final.devDependencies).toMatchObject({
      "@types/node": expect.any(String),
      tsx: expect.any(String),
      "@react-email/ui": expect.any(String),
      "react-email": expect.any(String),
    });

    // Pre-existing project content is untouched
    expect(final.name).toBe("my-app");
    expect(final.version).toBe("0.1.0");
    expect(final.private).toBe(true);
    expect(final.dependencies.next).toBe("16.2.12");
    expect(final.dependencies.react).toBe("19.2.4");
    expect(final.dependencies["react-dom"]).toBe("19.2.4");

    // Recommended auth scripts are added alongside existing scripts (from authScriptCatalog in auth-meta.ts)
    expect(final.scripts).toMatchObject({
      dev: "next dev",
      build: "next build",
      start: "next start",
      lint: "eslint",
      "auth:generate": "pnpm dlx auth@latest generate --config ./lib/auth.ts --output ./prisma/new-schema.prisma --yes",
      "auth:migrate": "pnpm dlx auth@latest migrate",
      "auth:secret": "pnpm dlx auth@latest secret",
      "routes:generate": "tsx lib/generate-routes.ts",
      "update:blocklist": "node scripts/update-blocklist.mjs",
      // email:dev and email:test are only added if emailModuleExists is false
    });
  });

  test("identical scripts are treated as unchanged and trigger no second write (rerun = noop)", async () => {
    await seedProject();
    const context = makeContext();

    const cliAnswers = {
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

    await authGenerator.run(cliAnswers, context);
    const writeCallsAfterFirstRun = (fs.writeJson as Mock).mock.calls.length;
    expect(writeCallsAfterFirstRun).toBeGreaterThan(0);

    await authGenerator.run(cliAnswers, context);

    // Idempotent re-run: identical scripts -> skipped, nothing rewritten
    const pkgJsonWritesAfterFirst = (fs.writeJson as Mock).mock.calls
      .slice(0, writeCallsAfterFirstRun)
      .filter((c) => c[0] === "package.json").length;
    const pkgJsonWritesAfterSecond = (fs.writeJson as Mock).mock.calls
      .filter((c) => c[0] === "package.json").length;
    expect(pkgJsonWritesAfterSecond).toBe(pkgJsonWritesAfterFirst);

    // Manifest still holds both dependencies and scripts
    const final = readManifestFromDisk();
    expect(final.dependencies["better-auth"]).toBeDefined();
    expect(final.scripts["auth:generate"]).toBe(
      "pnpm dlx auth@latest generate --config ./lib/auth.ts --output ./prisma/new-schema.prisma --yes",
    );
  }, 15000);

  test("conflicting scripts are preserved and the existing command is kept without force", async () => {
    const manifest = {
      ...MY_APP_PACKAGE_JSON,
      scripts: {
        ...MY_APP_PACKAGE_JSON.scripts,
        "auth:generate": "custom-auth-generate-command",
      },
    };
    await seedProject(manifest);

    const cliAnswers = {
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

    await authGenerator.run(cliAnswers, makeContext(manifest));

    // The Operation Summary shows added scripts (conflicted scripts are not added to scriptsAdded)
    const conflictSummary = operationSummary();
    // Verify the summary contains the scripts that were successfully added
    expect(conflictSummary).toContain("auth:migrate");
    expect(conflictSummary).toContain("routes:generate");

    const final = readManifestFromDisk();
    // User's own script command is never clobbered without --force
    expect(final.scripts["auth:generate"]).toBe("custom-auth-generate-command");
    // Remaining scripts are still added
    expect(final.scripts["auth:migrate"]).toBe(
      "pnpm dlx auth@latest migrate",
    );
    expect(final.scripts["routes:generate"]).toBe("tsx lib/generate-routes.ts");
    // Dependencies survive the write-back
    expect(final.dependencies["better-auth"]).toBeDefined();
    expect(final.devDependencies["@types/node"]).toBeDefined();
  });

  test("force follows existing DXG semantics: overwrites conflicting scripts and keeps dependencies", async () => {
    const manifest = {
      ...MY_APP_PACKAGE_JSON,
      scripts: {
        ...MY_APP_PACKAGE_JSON.scripts,
        "auth:generate": "custom-auth-generate-command",
      },
    };
    await seedProject(manifest);

    const cliAnswers = {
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
    };

    await authGenerator.run(cliAnswers, makeContext(manifest));

    const final = readManifestFromDisk();
    // --force overwrites the conflicting script with the DXG command
    expect(final.scripts["auth:generate"]).toBe(
      "pnpm dlx auth@latest generate --config ./lib/auth.ts --output ./prisma/new-schema.prisma --yes",
    );
    expect(final.scripts["auth:migrate"]).toBe("pnpm dlx auth@latest migrate");
    // No conflict reported when forcing
    expect(notes().some((n) => n.toLowerCase().includes("conflict"))).toBe(false);
    // Dependencies still survive the force write-back
    expect(final.dependencies["better-auth"]).toBeDefined();
    expect(final.devDependencies["@types/node"]).toBeDefined();
    // Existing project content is still untouched
    expect(final.dependencies.next).toBe("16.2.12");
    expect(final.scripts.dev).toBe("next dev");
  });

  test("dryRun does not mutate package.json", async () => {
    await seedProject();
    const before = fsMockStore._files.get("package.json");

    const cliAnswers = {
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
    };

    await authGenerator.run(cliAnswers, makeContext(MY_APP_PACKAGE_JSON));

    // Byte-identical manifest, no installs, no writes
    expect(fsMockStore._files.get("package.json")).toBe(before);
    expect(fs.executeCommand).not.toHaveBeenCalled();
    expect(fs.writeJson).not.toHaveBeenCalled();
  });

  test("a manifest without a scripts section still receives the auth scripts and keeps its dependencies", async () => {
    const manifest = {
      name: "bare-app",
      version: "1.0.0",
      private: true,
      dependencies: { next: "16.2.12", react: "19.2.4" },
    };
    await seedProject(manifest);

    const cliAnswers = {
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

    await authGenerator.run(cliAnswers, makeContext(manifest));

    const final = readManifestFromDisk();
    expect(final.scripts["auth:generate"]).toBe(
      "pnpm dlx auth@latest generate --config ./lib/auth.ts --output ./prisma/new-schema.prisma --yes",
    );
    expect(final.scripts["auth:migrate"]).toBe("pnpm dlx auth@latest migrate");
    expect(final.dependencies.react).toBe("19.2.4");
    expect(final.dependencies["better-auth"]).toBeDefined();
    expect(final.devDependencies["@types/node"]).toBeDefined();
  });

  test("ProjectAwareness stays read-only (its snapshot is never written back)", async () => {
    await seedProject();
    const context = makeContext();

    const cliAnswers = {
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

    await authGenerator.run(cliAnswers, context);

    // The awareness snapshot must remain exactly the t0 state
    expect(context.awareness.packageJson.scripts).toEqual(
      MY_APP_PACKAGE_JSON.scripts,
    );
    expect(context.awareness.packageJson.dependencies).toEqual(
      MY_APP_PACKAGE_JSON.dependencies,
    );
  });
});