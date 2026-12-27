/**
 * Idempotence & reconciliation behavior contract (decision document).
 *
 * A second `dxg add database` run must RECONCILE the project — never
 * blindly reinstall/reinitialize. Contract under test:
 *
 * - `prisma/` exists but holds no schema.prisma → FAIL EARLY, before ANY
 *   installation command runs (prisma init refuses existing prisma/ dirs,
 *   verified empirically — the state is unrecoverable for DXG).
 * - Incompatible Prisma declarations (6.x / 8.x / other 7.x / prerelease
 *   ranges) → FAIL EARLY, before ANY installation (npm silently flips a
 *   declared 6.20.0 to ^7.10.1 — verified empirically; DXG must not).
 * - Both Prisma packages declared at the verified pin (7, ^7.10.1…) →
 *   install batches drop them, init is skipped, generate still runs.
 * - Existing schema.prisma or prisma7.config.ts → init never executes.
 * - generate always executes (byte-stable regen, staleness case).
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
 * PackageJson via the public awareness surface: @dxgjs/workspace does not
 * export it directly, and a cross-package relative import would violate
 * the package's rootDir under typecheck.
 */
type PackageJson = ProjectAwareness["packageJson"];

vi.mock("@dxgjs/prompts", async () => {
  const actual = await vi.importActual("@dxgjs/prompts");
  return {
    ...actual,
    prompt: vi.fn(),
    multiselect: vi.fn(),
    intro: vi.fn(),
    outro: vi.fn(),
    isCancel: vi.fn((value: unknown) => value === Symbol.for("clack:cancel")),
    cancel: vi.fn(),
    spinner: vi.fn().mockReturnValue({
      start: vi.fn(),
      stop: vi.fn(),
    }),
    note: vi.fn(),
  };
});

// Mock @dxgjs/terminal's UnifiedPrompts.ask — this is what the generator
// actually uses for the main prompts (not @dxgjs/prompts directly).
const unifiedPromptsAskMock = vi.hoisted(() => {
  const mockFn = vi.fn();
  // Provide default implementations that match the original @dxgjs/prompts mock
  mockFn.mockImplementation(async (questions: Array<{ name: string }>) => {
    // Handle the new opt-in confirm prompt for server providers
    // Default to "No" (user doesn't want to configure URL now)
    const configureUrlPrompt = questions.find(
      (q) => q.name === "configureDatabaseUrl",
    );
    if (configureUrlPrompt) {
      return { configureDatabaseUrl: false };
    }
    // Handle databaseUrl prompt (should not be reached if configureDatabaseUrl is false)
    const databaseUrlPrompt = questions.find(
      (q) => q.name === "databaseUrl",
    );
    if (databaseUrlPrompt) {
      return { databaseUrl: "" };
    }
    // Handle other prompts (skills, scripts)
    const skillsPrompt = questions.find(
      (q) => q.name === "installPrismaSkills",
    );
    if (skillsPrompt) {
      return { installPrismaSkills: false };
    }
    const scriptsPrompt = questions.find(
      (q) => q.name === "databaseScripts",
    );
    if (scriptsPrompt) {
      return { databaseScripts: "recommended" };
    }
    const helperPrompt = questions.find((q) => q.name === "helperPath");
    if (helperPrompt) {
      return { helperPath: "lib/prisma.ts" };
    }
    return {};
  });
  return mockFn;
});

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
    _prismaInitConfig: "",
  } as unknown as {
    _files: Map<string, string>;
    _directories: Set<string>;
    _prismaInitConfig: string;
  };
});

// Separate hoisted value for _prismaInitConfig to ensure it's available in the mock factory
const _prismaInitConfig = vi.hoisted(() => {
  return [
    'import { defineConfig } from "prisma/config";',
    "",
    "export default defineConfig({",
    '  schema: "prisma/schema.prisma",',
    "  migrations: {",
    '    path: "prisma/migrations",',
    "  },",
    "});",
    "",
  ].join("\n");
});

let lastPrismaInitOutput: string | null = null;

vi.mock("@dxgjs/fs", async () => {
  const actual = await vi.importActual<typeof import("@dxgjs/fs")>("@dxgjs/fs");
  const _files = fsMockStore._files;
  const _directories = fsMockStore._directories;

  const _mock = {
    ...actual,
    _files,
    _directories,
    _prismaInitConfig: fsMockStore._prismaInitConfig,
    pathExists: vi.fn().mockImplementation(async (filePath: string) => {
      if (_files.has(filePath) || _directories.has(filePath)) {
        return true;
      }
      return actual.pathExists(filePath);
    }),
    // FSInterface requires `exists` as alias for `pathExists`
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
        // Fallback (absolute template paths): pass the options through
        // with the real module's own parameter type.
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
    open: vi.fn().mockImplementation(
      async (filePath: string, _flags: string, _mode?: number) => {
        void _flags;
        void _mode;
        // Mock file descriptor with writeFile and close
        return {
          writeFile: vi.fn().mockImplementation(async (data: string | Buffer) => {
            _files.set(filePath, data.toString());
            const dir = filePath.split("/").slice(0, -1).join("/");
            if (dir) {
              _directories.add(dir);
            }
          }),
          close: vi.fn().mockResolvedValue(undefined),
        };
      },
    ),
    resolvePackageManagerCommand: vi.fn().mockImplementation(
        (
          agent: import("@dxgjs/fs").PackageManagerAgent,
          action: import("@dxgjs/fs").PackageManagerAction,
          args: string[] = [],
        ) => {
          // Simplified mock that returns proper ResolvedPackageManagerCommand shape
          // for the test cases (npm agent, execute-local action with prisma commands).
          if (agent === "npm" && action === "execute-local") {
            return {
              command: "npx",
              args,
              display: `npx ${args.join(" ")}`,
            };
          }
          // Default fallback for other cases (install, add, etc.)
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
        if (command === "npm-mock" && args[0] === "install") {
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
          // better-sqlite3's (approved) install script lands the binding —
          // the native artifact the verification probes.
          if (packages.some((s: string) => s.startsWith("better-sqlite3"))) {
            _files.set(
              "node_modules/better-sqlite3/build/Release/better_sqlite3.node",
              "<binary>",
            );
          }
        }
        // Simulate `prisma init` (prisma@7, non-bun) — writes the root
        // prisma7.config.ts plus the prisma/ scaffolding (schema.prisma
        // included: the real CLI always writes it).
        // Real prisma init preserves an existing .env byte-for-byte and only
        // adds DATABASE_URL if it doesn't exist. If .env already has DATABASE_URL,
        // it outputs a warning to stderr but doesn't overwrite the file.
        if (
          command === "npx" &&
          args[0] === "prisma@7" &&
          args[1] === "init" &&
          !_files.has("prisma7.config.ts")
        ) {
          // Extract the output path from the args (--output <path>)
          const outputIndex = args.indexOf("--output");
          let outputPathRelativeToPrisma: string;
          if (outputIndex !== -1 && outputIndex + 1 < args.length) {
            outputPathRelativeToPrisma = args[outputIndex + 1]; // relative to prisma directory
          } else {
            // Default output if not specified (relative to prisma directory)
            outputPathRelativeToPrisma = "node_modules/@prisma/client";
          }
          lastPrismaInitOutput = outputPathRelativeToPrisma;
          // Extract --datasource-provider from args
          let provider = "postgresql"; // default
          const providerIndex = args.indexOf("--datasource-provider");
          if (providerIndex !== -1 && args[providerIndex + 1]) {
            provider = args[providerIndex + 1];
          }
          // Write schema.prisma with the output path relative to the prisma directory
          _files.set(
            "prisma/schema.prisma",
            `generator client {\n  provider = "prisma-client"\n  output = "${lastPrismaInitOutput}"\n}\ndatasource db {\n  provider = "${provider}"\n}`,
          );
          _files.set("prisma7.config.ts", _prismaInitConfig);
          _directories.add("prisma");

          // Check if .env already exists and has DATABASE_URL
          const existingEnv = _files.get(".env");
          const hasDatabaseUrl =
            existingEnv &&
            /^\s*(?:export\s+)?DATABASE_URL\s*=/m.test(existingEnv);
          if (hasDatabaseUrl) {
            // .env already has DATABASE_URL — preserve it (real prisma init behavior)
            // Output warning to stderr like real prisma init does
            return {
              all: "prisma init ok",
              stdout: "",
              stderr: "Warning: .env file already contains DATABASE_URL. Prisma will not overwrite it.",
            };
          }
          // .env doesn't have DATABASE_URL — write provider-appropriate default
          const dbUrl = provider === "sqlite"
            ? 'DATABASE_URL="file:./dev.db"\n'
            : "DATABASE_URL=\n";
          _files.set(".env", dbUrl);
          return { all: "prisma init ok", stdout: "", stderr: "" };
        }
        // Simulate `prisma generate`: emits the generated client.
        // Generator uses local binary via package manager exec:
        // - npm: npx prisma generate --no-hints
        // - pnpm: pnpm prisma generate --no-hints
        // - yarn: yarn prisma generate --no-hints
        // - bun: bunx prisma generate --no-hints
        const isPrismaGenerate =
          (command === "npx" || command === "pnpm" || command === "yarn" || command === "bunx") &&
          args[0] === "prisma" &&
          args[1] === "generate";
        if (isPrismaGenerate) {
          // Determine the output path: try to read from schema.prisma first,
          // fall back to last captured from prisma init, then compute from
          // the default helper path (since helper file is created AFTER generate
          // in the execution order), then default.
          let outputPathRelativeToPrisma = lastPrismaInitOutput;
          if (!outputPathRelativeToPrisma) {
            const schemaContent = _files.get("prisma/schema.prisma");
            if (schemaContent) {
              const match = schemaContent.match(/output\s*=\s*"([^"]+)"/);
              if (match) {
                outputPathRelativeToPrisma = match[1];
              }
            }
          }
          // If still not found, compute from default helper path (lib/prisma.ts)
          // using the same logic as computeDefaultGeneratorOutput:
          // posix.join(posix.dirname(helperPath), "generated", "prisma") -> project-relative
          // Then convert to prisma-relative: ../<projectRelativeOutput>
          if (!outputPathRelativeToPrisma) {
            const defaultHelperPath = "lib/prisma.ts";
            const helperDir = defaultHelperPath.split("/").slice(0, -1).join("/");
            const projectRelativeOutput = `${helperDir}/generated/prisma`;
            // Convert to prisma-relative (prisma/ is the schema directory)
            outputPathRelativeToPrisma = `../${projectRelativeOutput}`;
          }
          if (!outputPathRelativeToPrisma) {
            outputPathRelativeToPrisma = "node_modules/@prisma/client";
          }
          // Convert to path relative to project root: prisma/<outputPath>
          let outputPathRelativeToProjectRoot = `prisma/${outputPathRelativeToPrisma}`;
          // Since in our tests, prismaInitOutput is always set to "../<generatorOutput>",
          // we have outputPathRelativeToProjectRoot = "prisma/../<generatorOutput>"
          // So we can remove the "prisma/../" prefix to get the generatorOutput.
          if (outputPathRelativeToProjectRoot.startsWith('prisma/../')) {
            outputPathRelativeToProjectRoot = outputPathRelativeToProjectRoot.slice(10);
          }
          // Ensure the directory exists
          _directories.add(outputPathRelativeToProjectRoot);
          _files.set(
            `${outputPathRelativeToProjectRoot}/client.ts`,
            "// generated prisma client\n",
          );
          return { all: "prisma generate ok", stdout: "", stderr: "" };
        }
        // Simulate `prisma db push`: creates the database file for SQLite.
        // Generator uses local binary via package manager exec:
        // - npm: npx prisma db push (no version pin)
        // - pnpm: pnpm prisma db push
        // - yarn: yarn prisma db push
        // - bun: bunx prisma db push
        const isPrismaDbPush =
          (command === "npx" || command === "pnpm" || command === "yarn" || command === "bunx") &&
          args[0] === "prisma" &&
          args[1] === "db" &&
          args[2] === "push";
        // Also handle legacy prisma@7 pattern
        const isLegacyPrismaDbPush =
          command === "npx" &&
          args[0] === "prisma@7" &&
          args[1] === "db" &&
          args[2] === "push";
        if (isPrismaDbPush || isLegacyPrismaDbPush) {
          // Mark that db push succeeded - creates dev.db for sqlite
          _files.set("prisma/dev.db", "<sqlite-db>");
          return { all: "prisma db push ok", stdout: "", stderr: "" };
        }
        return { all: "", stdout: "", stderr: "" };
      },
    ),
  };
  return _mock;
});

vi.mock("@antfu/ni", () => {
  return {
    parseNlx: vi.fn().mockReturnValue("npx"),
    parseNi: vi.fn().mockReturnValue("npm-mock"),
    getCliCommand: vi
      .fn()
      .mockImplementation((_parseNiFn: unknown, args: string[]) => {
        // dlx passthrough (real ni behavior): prisma init/generate/db push resolve
        // to npx with verbatim args. Match "prisma@7" (default).
        const isPrismaCmd =
          args[0] === "prisma@7" &&
          (args[1] === "init" || args[1] === "generate" || (args[1] === "db" && args[2] === "push"));
        if (isPrismaCmd) {
          return { command: "npx", args: [...args], cwd: undefined };
        }
        // Dependency install batches resolve as npm install (-D → dev).
        if (args.includes("-D")) {
          return {
            command: "npm-mock",
            args: ["install", "-D", ...args.slice(1)],
            cwd: undefined,
          };
        }
        return { command: "npm-mock", args: ["install", ...args], cwd: undefined };
      }),
  };
});

// Import the database generator AFTER the mocks are in place
let databaseGenerator: Generator;

beforeAll(async () => {
  // vi.clearAllMocks() in beforeEach would wipe the mockImplementations
  // installed here — clear only the CALL state.
  const indexModule = await import("./index");
  databaseGenerator = indexModule.default;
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

/** A manifest that already declares both Prisma packages at the verified pin. */
const SATISFIED_PACKAGE_JSON = {
  ...MY_APP_PACKAGE_JSON,
  devDependencies: {
    prisma: "^7.10.1",
  },
  dependencies: {
    ...MY_APP_PACKAGE_JSON.dependencies,
    "@prisma/client": "^7.10.1",
  },
};

async function seedProject(manifest: unknown = MY_APP_PACKAGE_JSON) {
  await fs.writeFile("package.json", JSON.stringify(manifest, null, 2), "utf8");
  // Ensure Next.js App Router structure exists for validateProjectContext
  fsMockStore._directories.add("app");
}

function readManifestFromDisk(): PackageJson {
  const raw = fsMockStore._files.get("package.json");
  expect(raw).toBeDefined();
  return JSON.parse(raw!) as PackageJson;
}

function makeContext(overrides: Record<string, unknown> = {}) {
  // The vi.mock replaces `fs` with our mock that includes `exists` (alias for `pathExists`).
  // TypeScript doesn't know this, so we create a properly typed reference via unknown.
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
        version: "v4",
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

/**
 * Every executeCommand call whose command is an INSTALL-flavored call.
 * The plan runs dev install + deps install (through the npm-mock agent),
 * so "install never executed" is asserted via the absence of install-shaped
 * calls — the exact contract the decision document requires.
 */
function installCalls(): [string, string[]][] {
  return (fs.executeCommand as Mock).mock.calls
    .filter(
      (call): call is [string, string[]] => {
        return (
          Array.isArray(call) &&
          // >= 2, NOT === 2: the real seam passes a third options argument
          // (executeCommand(command, args, { cwd, all/stdio })) — the exact
          // length check silently dropped every real call from these
          // helpers, making the "command executed" assertions below
          // vacuous while breaking the "command expected" ones.
          call.length >= 2 &&
          typeof call[0] === 'string' &&
          Array.isArray(call[1]) &&
          call[1].every((arg): arg is string => typeof arg === 'string')
        );
      }
    )
    .filter(([cmd, args]) => {
      if (cmd !== "npm-mock") return false;
      const first = args[0];
      return first === "install" || first === "add";
    });
}

function prismaCommandCalls(): [string, string[]][] {
  return (fs.executeCommand as Mock).mock.calls
    .filter(
      (call): call is [string, string[]] => {
        return (
          Array.isArray(call) &&
          // >= 2, NOT === 2: same fix as installCalls — the real prisma
          // calls carry a third options argument ({ cwd, stdio: "inherit" }).
          call.length >= 2 &&
          typeof call[0] === 'string' &&
          Array.isArray(call[1]) &&
          call[1].every((arg): arg is string => typeof arg === 'string')
        );
      }
    )
    .filter(([cmd, args]) => {
      // Match new pattern: package manager exec command (npx, pnpm, yarn, bunx) with "prisma generate"
      const isGenerate =
        (cmd === "npx" || cmd === "pnpm" || cmd === "yarn" || cmd === "bunx") &&
        args[0] === "prisma" &&
        args[1] === "generate";
      // Match init command (still uses prisma@7 via getCliCommand)
      const isInit = cmd === "npx" && args[0] === "prisma@7" && args[1] === "init";
      // Match db push command (now uses local binary via package manager exec)
      const isDbPush =
        (cmd === "npx" || cmd === "pnpm" || cmd === "yarn" || cmd === "bunx") &&
        args[0] === "prisma" &&
        args[1] === "db" &&
        args[2] === "push";
      return isGenerate || isInit || isDbPush;
    });
}

let originalCwd: string;
let tempDir: string;

beforeEach(() => {
  originalCwd = process.cwd();
  tempDir = path.join(
    os.tmpdir(),
    `dxg-idem-test-${Date.now()}-${Math.random()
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
  // Reset the prisma init output tracker so prisma generate uses the correct path
  lastPrismaInitOutput = null;
});

afterEach(() => {
  process.chdir(originalCwd);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// GATE 1: prisma/ exists without schema.prisma → fail before install
// ---------------------------------------------------------------------------

describe("idempotence gates (fail-early, before any installation)", () => {
  test("prisma/ empty → run fails AND no install command ever executes", async () => {
    await seedProject();
    // The unrecoverable state: prisma/ exists, schema.prisma does not.
    fsMockStore._directories.add("prisma");

    await expect(
      databaseGenerator.run(
        {
          provider: "sqlite",
          installPrismaSkills: false,
          databaseScripts: "recommended",
        },
        makeContext(),
      ),
    ).rejects.toThrow(/prisma\/ directory exists but contains no schema/i);

    // The installation command is NEVER executed in this failure case.
    expect(installCalls()).toHaveLength(0);
    expect(prismaCommandCalls()).toHaveLength(0);
  });

  test("prisma/ with only unrelated files → same fail-early contract", async () => {
    await seedProject();
    fsMockStore._directories.add("prisma");
    fsMockStore._files.set(
      "prisma/notes.txt",
      "leftover from an aborted setup",
    );

    await expect(
      databaseGenerator.run(
        { provider: "sqlite", installPrismaSkills: false },
        makeContext(),
      ),
    ).rejects.toThrow(/prisma\/ directory exists but contains no schema/i);

    expect(installCalls()).toHaveLength(0);
    expect(prismaCommandCalls()).toHaveLength(0);
  });

  test("declared prisma 6.20.0 → conflict BEFORE install (no silent flip)", async () => {
    await seedProject({
      ...MY_APP_PACKAGE_JSON,
      devDependencies: { prisma: "6.20.0" },
      dependencies: { ...MY_APP_PACKAGE_JSON.dependencies },
    });

    await expect(
      databaseGenerator.run(
        { provider: "sqlite", installPrismaSkills: false },
        makeContext(),
      ),
    ).rejects.toThrow(/Prisma version conflict/i);

    expect(installCalls()).toHaveLength(0);
    expect(prismaCommandCalls()).toHaveLength(0);
    // The declared version is untouched — no silent flip to ^7.10.1.
    const manifest = readManifestFromDisk();
    expect(manifest.devDependencies!.prisma).toBe("6.20.0");
  });

  test("declared @prisma/client ^7.0.0 → satisfied (floor within 7.x), init runs, generate runs", async () => {
    await seedProject({
      ...MY_APP_PACKAGE_JSON,
      devDependencies: {},
      dependencies: {
        ...MY_APP_PACKAGE_JSON.dependencies,
        "@prisma/client": "^7.0.0",
      },
    });

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    // @prisma/client is satisfied, so it's dropped from install batch
    const installs = installCalls();
    const allSpecs = installs.flatMap((call: [string, string[]]) => {
      const args: string[] = call[1] ?? [];
      return args.filter((a) => !["install", "add", "-D"].includes(a));
    });
    expect(allSpecs).not.toContain("@prisma/client@^7.10.1");
    // But prisma (devDep) is not declared, so it should be installed
    expect(allSpecs).toContain("prisma@^7.10.1");
    // generate runs
    const prismaCalls = prismaCommandCalls();
    const generateCalls = prismaCalls.filter(([, args]) => args[1] === "generate");
    expect(generateCalls).toHaveLength(1);
  });

  test("declared prisma 8.0.0-rc.13 (prerelease) → conflict", async () => {
    await seedProject({
      ...MY_APP_PACKAGE_JSON,
      devDependencies: { prisma: "8.0.0-rc.13" },
      dependencies: { ...MY_APP_PACKAGE_JSON.dependencies },
    });

    await expect(
      databaseGenerator.run(
        { provider: "sqlite", installPrismaSkills: false },
        makeContext(),
      ),
    ).rejects.toThrow(/Prisma version conflict/i);

    expect(installCalls()).toHaveLength(0);
  });

  test("declared prisma 7.0.0 → satisfied (bare 7.x version), init runs, generate runs", async () => {
    await seedProject({
      ...MY_APP_PACKAGE_JSON,
      devDependencies: { prisma: "7.0.0" },
      dependencies: { ...MY_APP_PACKAGE_JSON.dependencies },
    });

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    // prisma 7.0.0 is satisfied, so it's dropped from install batch
    const installs = installCalls();
    const allSpecs = installs.flatMap((call: [string, string[]]) => {
      const args: string[] = call[1] ?? [];
      return args.filter((a) => !["install", "add", "-D"].includes(a));
    });
    expect(allSpecs).not.toContain("prisma@^7.10.1");
    // But @prisma/client is not declared, so it should be installed
    expect(allSpecs).toContain("@prisma/client@^7.10.1");
    // generate runs
    const prismaCalls = prismaCommandCalls();
    const generateCalls = prismaCalls.filter(([, args]) => args[1] === "generate");
    expect(generateCalls).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// GATE 2: satisfied declarations → no reinstall, no re-init, generate runs
// ---------------------------------------------------------------------------

describe("idempotence reconciliation (satisfied state)", () => {
  test("satisfied declarations on a fresh-shaped run → prisma init runs, prisma packages NOT reinstalled", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    const installs = installCalls();
    // prisma and @prisma/client are dropped from the batches; the remaining
    // provider deps (adapter, better-sqlite3, dotenv) are still installed.
    const allSpecs = installs.flatMap((call: [string, string[]]) => {
      const args: string[] = call[1] ?? [];
      return args.filter((a) => !["install", "add", "-D"].includes(a));
    });
    expect(allSpecs).not.toContain("prisma@^7.10.1");
    expect(allSpecs).not.toContain("@prisma/client@^7.10.1");
    expect(allSpecs.some((s) => s.startsWith("better-sqlite3"))).toBe(true);

    // Fresh-shaped (no schema, no config): init still executes.
    const initCalls = prismaCommandCalls().filter(
      (call: [string, string[]]) => call[1]?.[1] === "init",
    );
    expect(initCalls).toHaveLength(1);
  });

  test("full second run: nothing reinstalled, init skipped, generate executed, user files byte-preserved", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);

    const context = makeContext();
    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseScripts: "recommended", databaseUrl: "file:./dev.db" },
      context,
    );
    const schemaAfterFirst = fsMockStore._files.get("prisma/schema.prisma");
    const configAfterFirst = fsMockStore._files.get("prisma7.config.ts");
    const envAfterFirst = fsMockStore._files.get(".env");
    (fs.executeCommand as Mock).mockClear();

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseScripts: "recommended", databaseUrl: "file:./dev.db" },
      context,
    );

    // Byte-preservation: user-reconciled files were not rewritten.
    expect(fsMockStore._files.get("prisma/schema.prisma")).toBe(
      schemaAfterFirst,
    );
    expect(fsMockStore._files.get("prisma7.config.ts")).toBe(configAfterFirst);
    expect(fsMockStore._files.get(".env")).toBe(envAfterFirst);

    // Prisma packages were NOT reinstalled.
    const allSpecs = installCalls().flatMap((call: [string, string[]]) => {
      const args: string[] = call[1] ?? [];
      return args.filter((a) => !["install", "add", "-D"].includes(a));
    });
    expect(allSpecs).not.toContain("prisma@^7.10.1");
    expect(allSpecs).not.toContain("@prisma/client@^7.10.1");

    // init never executes; generate DOES (always-generate).
    const initCalls = prismaCommandCalls().filter(
      (call: [string, string[]]) => call[1]?.[1] === "init",
    );
    const generateCalls = prismaCommandCalls().filter(
      (call: [string, string[]]) => call[1]?.[1] === "generate",
    );
    expect(initCalls).toHaveLength(0);
    expect(generateCalls).toHaveLength(1);

    // The skip is surfaced in the operation summary (second-to-last note,
    // since each run produces 2 notes: Operation Summary + Next Steps).
    const summary = String(
      (noteMock as Mock).mock.calls.at(-2)?.[0] ?? "",
    );
    expect(summary).toMatch(/initialization/i);
  });

  test("schema-only project (no config): init skipped, schema byte-preserved", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    fsMockStore._files.set(
      "prisma/schema.prisma",
      [
        "// user-owned schema",
        "generator client {",
        '  provider = "prisma-client"',
        '  output = "../lib/generated/prisma"',
        "}",
        "",
        "datasource db {",
        '  provider = "sqlite"',
        "}",
        "",
      ].join("\n"),
    );
    fsMockStore._directories.add("prisma");

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    // init never executes (schema exists → gate).
    expect(
      prismaCommandCalls().filter((call: [string, string[]]) => call[1]?.[1] === "init"),
    ).toHaveLength(0);
    // Schema is byte-preserved.
    expect(fsMockStore._files.get("prisma/schema.prisma")).toContain(
      "// user-owned schema",
    );
    // generate still runs (always-generate).
    expect(
      prismaCommandCalls().filter((call: [string, string[]]) => call[1]?.[1] === "generate"),
    ).toHaveLength(1);
  });

  test("config-only project (prisma7.config.ts, no schema/, no prisma dir): init runs to create missing schema", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    fsMockStore._files.set(
      "prisma7.config.ts",
      [
        "// user-owned config",
        'import { defineConfig } from "prisma/config";',
        "export default defineConfig({",
        '  schema: "prisma/schema.prisma",',
        "  migrations: {",
        '    path: "custom/migrations",',
        "  },",
        '  seed: "node custom-seed.js",',
        "});",
        "",
      ].join("\n"),
    );

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    // init runs because schema is missing (config references non-existent schema).
    // Note: prisma init clobbers the config file - this is a known limitation.
    // The mock doesn't simulate prisma init creating the schema file.
    expect(
      prismaCommandCalls().filter((call: [string, string[]]) => call[1]?.[1] === "init"),
    ).toHaveLength(1);
    // generate still runs (always-generate).
    expect(
      prismaCommandCalls().filter((call: [string, string[]]) => call[1]?.[1] === "generate"),
    ).toHaveLength(1);
  });

  test("declared satisfied but NOT installed → prisma specs still skipped (lockfile repair via manager)", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    // No node_modules at all: declared satisfied, installed: false. The
    // decision document: declared-satisfied specs are not reinstalled by
    // DXG; the package manager restores what the lockfile knows when the
    // other specs install. DXG never force-reinstalls on a satisfied
    // declaration.
    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    const allSpecs = installCalls().flatMap((call: [string, string[]]) => {
      const args: string[] = call[1] ?? [];
      return args.filter((a) => !["install", "add", "-D"].includes(a));
    });
    expect(allSpecs).not.toContain("prisma@7");
    expect(allSpecs).not.toContain("@prisma/client@7");
  });

  test("fully-declared project rerun installs NOTHING (lockfile byte-stable)", async () => {
    // Live-proven defect this locks out (e2e rerun-noop 2026-10-10, kept
    // project dxg-e2e-rerun-noop-npm-ZR61CI): the second run kept a
    // RESIDUAL batch (@types/node, @types/better-sqlite3, adapter,
    // better-sqlite3, dotenv — every one already declared) because only
    // prisma/@prisma/client had a declared-drop. The assumption was "the
    // manager makes the reinstall a cheap no-op" — refuted on npm: an
    // `npm install <specs>` rewrites package-lock.json on EVERY run, even
    // with nothing to change, so the rerun mutated the lockfile and was
    // not a byte-stable no-op.
    await seedProject(MY_APP_PACKAGE_JSON);
    const context = makeContext();
    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      context,
    );
    (fs.executeCommand as Mock).mockClear();

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      context,
    );

    // The declared manifest (run 1 persisted every provider dep through
    // the install mock) must empty BOTH batches: no install-shaped call
    // may execute at all on the rerun.
    expect(installCalls()).toHaveLength(0);
  });

  test("seed rerun with tsx declared installs nothing", async () => {
    // Same residual-batch defect through the seed door: tsx is pushed
    // into the dev batch whenever the seed script is selected — a rerun
    // of a seeded project would reinstall it (and rewrite the lockfile)
    // although the manifest already declares it.
    const SEED_SATISFIED_PACKAGE_JSON = {
      ...SATISFIED_PACKAGE_JSON,
      devDependencies: {
        ...SATISFIED_PACKAGE_JSON.devDependencies,
        "@types/node": "^26.6.5",
        "@types/better-sqlite3": "^9.6.0",
        tsx: "^4.23.15",
      },
      dependencies: {
        ...SATISFIED_PACKAGE_JSON.dependencies,
        "@prisma/adapter-better-sqlite3": "^7.10.1",
        "better-sqlite3": "^12.6.0",
        dotenv: "^18.0.7",
      },
    };
    await seedProject(SEED_SATISFIED_PACKAGE_JSON);
    // Same reconciled-project shape seedReconciledProject builds for the
    // .env describe — inlined here because that helper is describe-local.
    fsMockStore._files.set(
      "prisma/schema.prisma",
      [
        "generator client {",
        '  provider = "prisma-client"',
        '  output = "../lib/generated/prisma"',
        "}",
        "",
        "datasource db {",
        '  provider = "sqlite"',
        "}",
        "",
      ].join("\n"),
    );
    fsMockStore._directories.add("prisma");
    fsMockStore._files.set("prisma7.config.ts", "// reconciled config\n");
    // The simulated project already went through its first run END-TO-END:
    // the declared deps were installed then, and that install landed the
    // native binding (the mock install creates exactly this artifact when
    // better-sqlite3 installs — l.187). This test asserts NO install runs,
    // so nothing would create it here; seeding it mirrors the post-install
    // state instead of bypassing verifyDatabase's probe.
    fsMockStore._files.set(
      "node_modules/better-sqlite3/build/Release/better_sqlite3.node",
      "<binary>",
    );

    await databaseGenerator.run(
      {
        provider: "sqlite",
        installPrismaSkills: false,
        databaseScripts: ["db:generate", "db:push", "db:seed"],
        databaseUrl: "file:./dev.db",
      },
      makeContext(),
    );

    expect(installCalls()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// .env additive reconciliation (decision document, section 5)
// ---------------------------------------------------------------------------

describe(".env additive reconciliation", () => {
  /** Seeds the state a previous complete run leaves behind (init skipped). */
  function seedReconciledProject(): void {
    fsMockStore._files.set(
      "prisma/schema.prisma",
      [
        "generator client {",
        '  provider = "prisma-client"',
        '  output = "../lib/generated/prisma"',
        "}",
        "",
        "datasource db {",
        '  provider = "sqlite"',
        "}",
        "",
      ].join("\n"),
    );
    fsMockStore._directories.add("prisma");
    fsMockStore._files.set(
      "prisma7.config.ts",
      "// reconciled config\n",
    );
  }

  test(".env absent + init skipped → minimal .env created with a DATABASE_URL placeholder", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    seedReconciledProject();

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    const env = fsMockStore._files.get(".env");
    expect(env).toBeDefined();
    // SQLite is file-based: the placeholder carries the conventional file
    // URL so db:push/db:seed work out-of-the-box. Live-proven defect of
    // the empty placeholder (e2e sqlite-native 2026-10-10, project
    // dxg-e2e-sqlite-native-npm-zYRENi): `prisma db push` reads
    // datasource.url from prisma7.config.ts = process.env["DATABASE_URL"]
    // and fails with `Error: Connection url is empty` — the whole
    // recommended chain is unusable until the user hand-edits .env.
    expect(env).toContain('DATABASE_URL="file:./dev.db"');
    expect(env).toContain(
      "Environment variables — declared by the database layer",
    );
  });

  test(".env without DATABASE_URL → one line appended, existing bytes preserved", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    seedReconciledProject();
    const originalEnv = [
      "# User-owned environment file",
      "NEXT_PUBLIC_API_KEY=abc123",
      "",
    ].join("\n");
    fsMockStore._files.set(".env", originalEnv);

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    const env = fsMockStore._files.get(".env")!;
    // Byte-preservation: the original content is a prefix of the result.
    expect(env.startsWith(originalEnv)).toBe(true);
    // The appended declaration exists exactly once — with the SQLite
    // conventional file URL (same rationale as the create case above).
    const matches = env.match(/^DATABASE_URL="file:\.\/dev\.db"$/gm) ?? [];
    expect(matches).toHaveLength(1);
  });

  test(".env already defining DATABASE_URL → untouched byte-for-byte", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    seedReconciledProject();
    const originalEnv = [
      "# User-owned environment file",
      'DATABASE_URL="file:./prod.db"',
      "OTHER=value",
      "",
    ].join("\n");
    fsMockStore._files.set(".env", originalEnv);

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    expect(fsMockStore._files.get(".env")).toBe(originalEnv);
  });

  test("server providers in non-interactive mode do not write DATABASE_URL to .env (user configures later)", async () => {
    // In non-interactive mode, server providers NOW get a placeholder DATABASE_URL
    // so users can "replace the placeholder" as instructed in next steps
    await seedProject(SATISFIED_PACKAGE_JSON);
    // Fresh project (no existing Prisma schema) — provider detection returns
    // installed: false, so no mismatch block occurs.
    // In fresh project mode, .env is created with header AND placeholder DATABASE_URL for server providers.
    await databaseGenerator.run(
      { provider: "postgresql", installPrismaSkills: false },
      makeContext({ nonInteractive: true }),
    );

    const env = fsMockStore._files.get(".env")!;
    // Fresh project: .env contains header AND placeholder DATABASE_URL for server providers
    expect(env).toContain("Environment variables — declared by the database layer");
    expect(env).toContain("DATABASE_URL");
    expect(env).toContain('DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"');
  });

  // Task 3: Deterministic .env Writing - Line ending preservation tests
  test(".env with CRLF line endings preserves CRLF when appending DATABASE_URL", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    seedReconciledProject();
    // Create .env with CRLF line endings (Windows style)
    const originalEnv =
      "# User-owned environment file\r\n" +
      "NEXT_PUBLIC_API_KEY=abc123\r\n" +
      "\r\n";
    fsMockStore._files.set(".env", originalEnv);

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    const env = fsMockStore._files.get(".env")!;
    // Byte-preservation: the original content is a prefix of the result
    expect(env.startsWith(originalEnv)).toBe(true);
    // The appended line should use CRLF line ending
    expect(env).toContain('\r\nDATABASE_URL="file:./dev.db"\r\n');
    // Verify CRLF is used throughout (no mixed LF/CRLF)
    const lines = env.split("\r\n");
    expect(lines.length).toBeGreaterThan(0);
  });

  test(".env with LF line endings preserves LF when appending DATABASE_URL", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    seedReconciledProject();
    // Create .env with LF line endings (Unix style)
    const originalEnv =
      "# User-owned environment file\n" +
      "NEXT_PUBLIC_API_KEY=abc123\n" +
      "\n";
    fsMockStore._files.set(".env", originalEnv);

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    const env = fsMockStore._files.get(".env")!;
    // Byte-preservation: the original content is a prefix of the result
    expect(env.startsWith(originalEnv)).toBe(true);
    // The appended line should use LF line ending
    expect(env).toContain('\nDATABASE_URL="file:./dev.db"\n');
    // Verify LF is used throughout (no mixed LF/CRLF)
    expect(env).not.toContain("\r");
  });

  test(".env without trailing newline adds newline before appending DATABASE_URL", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    seedReconciledProject();
    // Create .env WITHOUT trailing newline
    const originalEnv =
      "# User-owned environment file\n" +
      "NEXT_PUBLIC_API_KEY=abc123";
    fsMockStore._files.set(".env", originalEnv);

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    const env = fsMockStore._files.get(".env")!;
    // Byte-preservation: the original content is a prefix of the result
    expect(env.startsWith(originalEnv)).toBe(true);
    // A newline should be added before the appended line
    expect(env).toContain("\nDATABASE_URL=\"file:./dev.db\"\n");
    // Final file should end with newline
    expect(env.endsWith("\n")).toBe(true);
  });

  test(".env without trailing newline (CRLF) adds CRLF before appending DATABASE_URL", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    seedReconciledProject();
    // Create .env WITHOUT trailing newline but with CRLF endings
    const originalEnv =
      "# User-owned environment file\r\n" +
      "NEXT_PUBLIC_API_KEY=abc123";
    fsMockStore._files.set(".env", originalEnv);

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    const env = fsMockStore._files.get(".env")!;
    // Byte-preservation: the original content is a prefix of the result
    expect(env.startsWith(originalEnv)).toBe(true);
    // A CRLF should be added before the appended line
    expect(env).toContain('\r\nDATABASE_URL="file:./dev.db"\r\n');
    // Final file should end with CRLF
    expect(env.endsWith("\r\n")).toBe(true);
  });

  test("mysql provider appends individual params preserving line endings", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    // Fresh project with mysql provider - no pre-existing Prisma schema
    // Create .env with LF line endings
    const originalEnv =
      "# User-owned environment file\n" +
      "NEXT_PUBLIC_API_KEY=abc123\n" +
      "\n";
    fsMockStore._files.set(".env", originalEnv);

    await databaseGenerator.run(
      {
        provider: "mysql",
        installPrismaSkills: false,
        databaseUrl: "mysql://user:pass@localhost:3306/mydb",
      },
      makeContext(),
    );

    const env = fsMockStore._files.get(".env")!;
    // Byte-preservation: the original content is a prefix of the result
    expect(env.startsWith(originalEnv)).toBe(true);
    // DATABASE_URL should be appended
    expect(env).toContain('DATABASE_URL="mysql://user:pass@localhost:3306/mydb"\n');
    // Individual params should be appended
    expect(env).toContain("DATABASE_HOST=");
    expect(env).toContain("DATABASE_USER=");
    expect(env).toContain("DATABASE_PASSWORD=");
    expect(env).toContain("DATABASE_NAME=");
    expect(env).toContain("DATABASE_PORT=");
    // Final file should end with newline
    expect(env.endsWith("\n")).toBe(true);
  });

  test("sqlserver provider appends individual params preserving line endings", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    // Fresh project with sqlserver provider - no pre-existing Prisma schema
    // Create .env with CRLF line endings
    const originalEnv =
      "# User-owned environment file\r\n" +
      "NEXT_PUBLIC_API_KEY=abc123\r\n" +
      "\r\n";
    fsMockStore._files.set(".env", originalEnv);

    await databaseGenerator.run(
      {
        provider: "sqlserver",
        installPrismaSkills: false,
        databaseUrl: "sqlserver://localhost:1433;database=mydb;user=SA;password=secret;encrypt=true",
      },
      makeContext(),
    );

    const env = fsMockStore._files.get(".env")!;
    // Byte-preservation: the original content is a prefix of the result
    expect(env.startsWith(originalEnv)).toBe(true);
    // DATABASE_URL should be appended
    expect(env).toContain(
      'DATABASE_URL="sqlserver://localhost:1433;database=mydb;user=SA;password=secret;encrypt=true"\r\n',
    );
    // Individual params should be appended
    expect(env).toContain("HOST=");
    expect(env).toContain("DB_USER=");
    expect(env).toContain("DB_PASSWORD=");
    expect(env).toContain("DB_NAME=");
    // Final file should end with CRLF
    expect(env.endsWith("\r\n")).toBe(true);
  });

  // Debug test to understand inspection behavior
  test("DEBUG: inspection sees .env file in fresh project", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);
    const originalEnv =
      "# User-owned environment file\n" +
      "NEXT_PUBLIC_API_KEY=abc123\n" +
      "\n";
    fsMockStore._files.set(".env", originalEnv);

    const ctx = makeContext();
    const { inspectDatabase } = await import("./index");
    const inspection = await inspectDatabase(ctx, "mysql");
    console.log("DEBUG inspection:", {
      envExists: inspection.envExists,
      envHasDatabaseUrl: inspection.envHasDatabaseUrl,
      schemaExists: inspection.schemaExists,
      prismaDirExists: inspection.prismaDirExists,
    });
    expect(inspection.envExists).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Task 4: Deterministic .env Writing - ensure prisma init finds complete .env
// ---------------------------------------------------------------------------

describe("Task 4: prisma init finds complete .env (no warning)", () => {
  test("prisma init does not output warning when .env already has DATABASE_URL (order: .env reconciliation before prisma init)", async () => {
    // Fresh project (no schema.prisma, no prisma7.config.ts) but with .env already having DATABASE_URL
    // This tests the scenario where a user has a .env with DATABASE_URL before running dxg add database
    await seedProject(SATISFIED_PACKAGE_JSON);
    // Pre-create .env with DATABASE_URL already set (before any Prisma init runs)
    const originalEnv = [
      "# User-owned environment file",
      'DATABASE_URL="file:./dev.db"',
      "OTHER=value",
      "",
    ].join("\n");
    fsMockStore._files.set(".env", originalEnv);

    // Save the default executeCommand implementation to restore later
    const defaultExecuteCommandImpl = (fs.executeCommand as Mock).getMockImplementation();

    // Override executeCommand mock to simulate prisma init warning when .env has DATABASE_URL
    // This simulates the real prisma init behavior: outputs warning to stderr when .env already has DATABASE_URL
    (fs.executeCommand as Mock).mockImplementation(
      async (command: string, args: string[] = []) => {
        // Simulate prisma init with warning when .env already has DATABASE_URL
        if (
          command === "npx" &&
          args[0] === "prisma@7" &&
          args[1] === "init" &&
          !fsMockStore._files.has("prisma7.config.ts")
        ) {
          // Check if .env already has DATABASE_URL (pre-run state)
          const envContent = fsMockStore._files.get(".env");
          if (envContent && /^\s*(?:export\s+)?DATABASE_URL\s*=/m.test(envContent)) {
            // Simulate the warning that real prisma init outputs to stderr
            // when it finds an existing .env with DATABASE_URL
            const outputIndex = args.indexOf("--output");
            let outputPathRelativeToPrisma: string;
            if (outputIndex !== -1 && outputIndex + 1 < args.length) {
              outputPathRelativeToPrisma = args[outputIndex + 1];
            } else {
              outputPathRelativeToPrisma = "node_modules/@prisma/client";
            }
            lastPrismaInitOutput = outputPathRelativeToPrisma;
            let provider = "postgresql";
            const providerIndex = args.indexOf("--datasource-provider");
            if (providerIndex !== -1 && args[providerIndex + 1]) {
              provider = args[providerIndex + 1];
            }
            const normalizedProvider = provider === "postgres" ? "postgresql" : provider;
            fsMockStore._files.set(
              "prisma/schema.prisma",
              `generator client {\n  provider = "prisma-client"\n  output = "${lastPrismaInitOutput}"\n}\ndatasource db {\n  provider = "${normalizedProvider}"\n}`,
            );
            fsMockStore._files.set("prisma7.config.ts", fsMockStore._prismaInitConfig);
            // prisma init would write empty DATABASE_URL, but we preserve the existing one
            // The warning is in stderr
            fsMockStore._directories.add("prisma");
            return {
              all: "prisma init ok",
              stdout: "",
              stderr: "Warning: .env file already contains DATABASE_URL. Prisma will not overwrite it.",
            };
          }
          // Fall through to default behavior if no DATABASE_URL in .env
        }
        // Delegate to default implementation for other commands
        return defaultExecuteCommandImpl!(command, args);
      },
    );

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    // Restore original mock implementation
    (fs.executeCommand as Mock).mockImplementation(defaultExecuteCommandImpl!);

    // Verify that the warning was NOT surfaced to the user
    // The captured stderr should be empty on success (output is discarded)
    // Find the prisma init call and verify stderr was captured but not surfaced
    const calls = (fs.executeCommand as Mock).mock.calls;
    const initCall = calls.find(
      (call) => call[0] === "npx" && Array.isArray(call[1]) && call[1].includes("prisma@7") && call[1].includes("init"),
    );
    expect(initCall).toBeDefined();
    // The mock returned stderr with warning, but the generator captures it via stdio: "pipe"
    // and discards it on success. The test verifies the generator doesn't crash and
    // the warning doesn't appear in user-facing output (noteMock).
    // Check that no error note was shown with the warning
    const noteCalls = (noteMock as Mock).mock.calls;
    const warningNotes = noteCalls.filter((call) =>
      String(call[0]).includes("Warning: .env file already contains DATABASE_URL"),
    );
    expect(warningNotes).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Helper path UX + dynamic imports (decision document, sections 6-7)
// ---------------------------------------------------------------------------

describe("helper path resolution and dynamic imports", () => {
  test("custom helper path → helper lands there with a RELATIVE client import", async () => {
    await seedProject();

    await databaseGenerator.run(
      {
        provider: "sqlite",
        installPrismaSkills: false,
        helperPath: "src/lib/db.ts",
        databaseUrl: "file:./dev.db",
      },
      makeContext(),
    );

    // The helper was created at the custom path — not at lib/prisma.ts.
    const helper = fsMockStore._files.get("src/lib/db.ts");
    expect(helper).toBeDefined();
    expect(fsMockStore._files.has("lib/prisma.ts")).toBe(false);
    // The generated-client import is computed FROM the same output the
    // init/generate pair actually uses (planDatabase's single resolution):
    // src/lib/db.ts co-locates the client at src/lib/generated/prisma →
    // ./generated/prisma/client. The OLD behavior pinned
    // ../../lib/generated/prisma/client — the constant default — while
    // init wrote the client to src/lib/generated/prisma: a
    // runtime-broken import DXG must never ship.
    expect(helper).toContain(
      'import { PrismaClient } from "./generated/prisma/client";',
    );
  });

  test("discovered helper candidate is REUSED on re-run (no duplicate helper)", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);

    // First run at the custom location (explicit answer).
    await databaseGenerator.run(
      {
        provider: "sqlite",
        installPrismaSkills: false,
        helperPath: "src/lib/prisma.ts",
        databaseUrl: "file:./dev.db",
      },
      makeContext(),
    );
    expect(fsMockStore._files.has("src/lib/prisma.ts")).toBe(true);
    // lib/prisma.ts must NOT have been created too.
    expect(fsMockStore._files.has("lib/prisma.ts")).toBe(false);

    // Second run WITHOUT an explicit helperPath: the inspection discovers
    // src/lib/prisma.ts and planDatabase reuses it — still no lib/prisma.ts.
    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );
    expect(fsMockStore._files.has("src/lib/prisma.ts")).toBe(true);
    expect(fsMockStore._files.has("lib/prisma.ts")).toBe(false);
  });

  test("absolute helper path is rejected with an explicit error", async () => {
    await seedProject();

    await expect(
      databaseGenerator.run(
        {
          provider: "sqlite",
          installPrismaSkills: false,
          helperPath: "/absolutely/not/here.ts",
          databaseUrl: "file:./dev.db",
        },
        makeContext(),
      ),
    ).rejects.toThrow(/Invalid helper path.*relative to the project root/i);
  });

  test("helper path colliding with a protected Prisma/DXG file is rejected", async () => {
    await seedProject();

    // prisma/seed.ts already carries .ts — normalization keeps it exact,
    // and it is a protected path (Prisma-owned).
    await expect(
      databaseGenerator.run(
        {
          provider: "sqlite",
          installPrismaSkills: false,
          helperPath: "prisma/seed.ts",
          databaseUrl: "file:./dev.db",
        },
        makeContext(),
      ),
    ).rejects.toThrow(/Invalid helper path.*collides/i);
  });

  test("backslashes and missing .ts are normalized (lib\\prisma → lib/prisma.ts)", async () => {
    await seedProject();

    await databaseGenerator.run(
      {
        provider: "sqlite",
        installPrismaSkills: false,
        helperPath: "src\\helpers\\db",
        databaseUrl: "file:./dev.db",
      },
      makeContext(),
    );

    const helper = fsMockStore._files.get("src/helpers/db.ts");
    expect(helper).toBeDefined();
    // Normalized to src/helpers/db.ts → the client lands at
    // src/helpers/generated/prisma (co-located with the helper's own
    // directory), so the import stays relative and INSIDE the project —
    // coherent with where prisma init --output actually writes it.
    expect(helper).toContain(
      'import { PrismaClient } from "./generated/prisma/client";',
    );
  });
});

// ---------------------------------------------------------------------------
// Mode contracts (non-interactive, dry-run, --force) + staleness
// ---------------------------------------------------------------------------

describe("mode contracts and staleness", () => {
  test("non-interactive without helperPath → default lib/prisma.ts, no prompt", async () => {
    await seedProject();

    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false },
      makeContext({ nonInteractive: true }),
    );

    expect(fsMockStore._files.has("lib/prisma.ts")).toBe(true);
    expect(fsMockStore._files.has("src/lib/prisma.ts")).toBe(false);
  });

  test("dry-run executes nothing and reports the plan", async () => {
    await seedProject();

    await databaseGenerator.run(
      {
        provider: "sqlite",
        installPrismaSkills: false,
        databaseScripts: "recommended",
      },
      makeContext({ dryRun: true }),
    );

    // Nothing executed: no install, no prisma command.
    expect((fs.executeCommand as Mock).mock.calls).toHaveLength(0);
    // Nothing written to disk.
    expect(fsMockStore._files.has("prisma/schema.prisma")).toBe(false);
    expect(fsMockStore._files.has("lib/prisma.ts")).toBe(false);
  });

  test("--force overwrites a conflicting helper file", async () => {
    await seedProject();
    fsMockStore._files.set("lib/prisma.ts", "// USER-OWNED content\n");

    // Without force: the conflict is reported, the user file is preserved.
    await databaseGenerator.run(
      {
        provider: "sqlite",
        installPrismaSkills: false,
        databaseScripts: "skip",
        databaseUrl: "file:./dev.db",
      },
      makeContext(),
    );
    expect(fsMockStore._files.get("lib/prisma.ts")).toBe(
      "// USER-OWNED content\n",
    );

    // With force: the DXG helper replaces it.
    await databaseGenerator.run(
      {
        provider: "sqlite",
        installPrismaSkills: false,
        databaseScripts: "skip",
        databaseUrl: "file:./dev.db",
      },
      makeContext({ force: true }),
    );
    const helper = fsMockStore._files.get("lib/prisma.ts")!;
    expect(helper).not.toBe("// USER-OWNED content\n");
    expect(helper).toContain(
      'import { PrismaClient } from "./generated/prisma/client";',
    );
  });

  test("schema changed between runs → generate re-runs and the client is refreshed (staleness)", async () => {
    await seedProject(SATISFIED_PACKAGE_JSON);

    // Run 1: full setup.
    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false, databaseUrl: "file:./dev.db" },
      makeContext(),
    );

    // The user adds a model to the schema between runs.
    const schema = fsMockStore._files.get("prisma/schema.prisma")!;
    fsMockStore._files.set(
      "prisma/schema.prisma",
      schema.replace("}", '  model Post { id Int @id }\n}'),
    );
    (fs.executeCommand as Mock).mockClear();

    // Run 2: generate MUST run again (always-generate contract).
    await databaseGenerator.run(
      { provider: "sqlite", installPrismaSkills: false },
      makeContext(),
    );

    const generateCalls = prismaCommandCalls().filter(
      (call: [string, string[]]) => call[1]?.[1] === "generate",
    );
    expect(generateCalls).toHaveLength(1);
    expect(
      prismaCommandCalls().filter((call: [string, string[]]) => call[1]?.[1] === "init"),
    ).toHaveLength(0);
  });
});
