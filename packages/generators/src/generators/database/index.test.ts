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
import type { ReadFileOptions, WriteFileOptions, MkdirOptions } from "@dxgjs/fs";
import { render as realRender } from "@dxgjs/templates";
import { note as noteMock, outro as outroMock } from "@dxgjs/prompts";
import * as path from "path";
import * as os from "os";
import { getCliCommand } from "@antfu/ni";
import { createDependencyInstaller } from "../../install";
import type { Generator } from "../../types";
import type { FSInterface } from "../../types";
import type { ProjectAwareness } from "@dxgjs/workspace";
import { providerData as providerDataValue, planDatabase as planDatabaseFn, verifyDatabase as verifyDatabaseFn } from "./index";
import type { DatabaseInspection } from "./inspect";

// The vi.mock replaces `fs` with our mock that includes `exists` (alias for `pathExists`).
// TypeScript doesn't know this, so we create a properly typed reference via unknown.
const fsMock = fs as unknown as FSInterface;

// Hoisted shared mock storage: the @dxgjs/fs mock factory needs it at
// hoisted time (vi.mock factories run before module scope), and the
// side-effecting executeCommand fake must reach the SAME store the fs
// seam serves — called as a bare imported function, it gets no `this`.
const fsMockStore = vi.hoisted(() => {
  return {
    _files: new Map<string, string>(),
    _directories: new Set<string>(),
  } as unknown as {
    _files: Map<string, string>;
    _directories: Set<string>;
  };
});

// The DEFAULT side-effecting subprocess fake, hoisted so the @dxgjs/fs
// factory can install it and beforeEach can REINSTALL it: vi.clearAllMocks
// resets call history but preserves custom implementations, so a scenario
// fake a test installs (e.g. the blocked-install one) would otherwise leak
// into every later test.
let lastPrismaInitOutput: string | null = null;

const defaultExecuteFake = vi.hoisted(() => {
  return async (command: string, args: string[]): Promise<{ all: string; stdout: string; stderr: string }> => {
    const specs = args.filter(
      (a: string) =>
        !["install", "add", "-D"].includes(a) && !a.startsWith("-"),
    );
    if (
      command === "npm-mock" &&
      (args[0] === "install" || args[0] === "add")
    ) {
      const isDev = args.includes("-D");
      const section = isDev ? "devDependencies" : "dependencies";
      const pkg = JSON.parse(fsMockStore._files.get("package.json") ?? "{}");
      pkg[section] = {
        ...(pkg[section] ?? {}),
        ...Object.fromEntries(specs.map((s: string) => [s, "latest"])),
      };
      fsMockStore._files.set("package.json", JSON.stringify(pkg));
      // better-sqlite3's (approved) install script lands the binding —
      // the native artifact the verification probes. Spec-prefix match:
      // the plan pins "better-sqlite3@^12.6.0".
      if (specs.some((s: string) => s.startsWith("better-sqlite3"))) {
        fsMockStore._files.set(
          "node_modules/better-sqlite3/build/Release/better_sqlite3.node",
          "<binary>",
        );
      }
      return { all: "added packages", stdout: "", stderr: "" };
    }
    if (command === "npx" && args[0] === "prisma@7" && args[1] === "init") {
      // Extract the output path from the args (--output <path>)
      const outputIndex = args.indexOf("--output");
      if (outputIndex !== -1 && outputIndex + 1 < args.length) {
        lastPrismaInitOutput = args[outputIndex + 1]; // relative to prisma directory
      } else {
        // Default output if not specified (relative to prisma directory)
        // Matches the generator's default helperPath: lib/prisma.ts -> generatorOutput: lib/generated/prisma
        lastPrismaInitOutput = "../lib/generated/prisma";
      }
      // Extract --datasource-provider from args
      let provider = "postgresql"; // default
      const providerIndex = args.indexOf("--datasource-provider");
      if (providerIndex !== -1 && args[providerIndex + 1]) {
        provider = args[providerIndex + 1];
      }
      // Normalize provider: "postgres" -> "postgresql" for comparison
      const normalizedProvider = provider === "postgres" ? "postgresql" : provider;
      // Write schema.prisma with the output path relative to the prisma directory
      fsMockStore._files.set(
        "prisma/schema.prisma",
        `generator client {\n  provider = "prisma-client"\n  output = "${lastPrismaInitOutput}"\n}\ndatasource db {\n  provider = "${normalizedProvider}"\n}`,
      );
      fsMockStore._files.set(
        "prisma7.config.ts",
        'import { defineConfig } from "prisma/config";\nexport default defineConfig({\n  migrations: {\n    path: "prisma/migrations",\n  },\n});\n',
      );
      // Use provider-appropriate DATABASE_URL
      const dbUrl = normalizedProvider === "sqlite"
        ? 'DATABASE_URL="file:./dev.db"\n'
        : "DATABASE_URL=\n";
      fsMockStore._files.set(".env", dbUrl);
      return { all: "prisma init ok", stdout: "", stderr: "" };
    }
    if (args.some((a: string) => a === "generate" || a === "db:generate")) {
      // Determine the generator output path from schema.prisma if available,
      // otherwise fall back to the default (lib/generated/prisma).
      let outputPathRelativeToProjectRoot = "lib/generated/prisma";
      const schemaContent = fsMockStore._files.get("prisma/schema.prisma");
      if (schemaContent) {
        // Extract output path from generator block: output = "../lib/generated/prisma"
        const match = schemaContent.match(/output\s*=\s*"([^"]+)"/);
        if (match) {
          const relativeToPrismaDir = match[1];
          // Resolve relative to prisma directory to project root
          // e.g., "../lib/generated/prisma" -> "lib/generated/prisma"
          if (relativeToPrismaDir.startsWith("../")) {
            outputPathRelativeToProjectRoot = relativeToPrismaDir.slice(3);
          } else {
            outputPathRelativeToProjectRoot = relativeToPrismaDir;
          }
        }
      }
      fsMockStore._directories.add(outputPathRelativeToProjectRoot);
      fsMockStore._files.set(
        `${outputPathRelativeToProjectRoot}/client.ts`,
        "// generated prisma client\n",
      );
      return { all: "prisma generate ok", stdout: "", stderr: "" };
    }
    if (
      (command === "npx" || command === "pnpm" || command === "yarn" || command === "bunx") &&
      args[0] === "prisma" &&
      args[1] === "db" &&
      args[2] === "push"
    ) {
      // prisma db push: for SQLite, this creates the dev.db file
      // In the test environment, we just need to simulate success
      // The actual database file creation is not needed for the tests
      return { all: "prisma db push ok", stdout: "", stderr: "" };
    }
    return { all: "", stdout: "", stderr: "" };
  };
});

// We need to mock the modules before importing the databaseGenerator
vi.mock("@dxgjs/prompts", async () => {
  const actual = await vi.importActual("@dxgjs/prompts");
  // Define question shape for type safety in mock
  type PromptQuestion = {
    name: string;
    default?: unknown;
    [key: string]: unknown;
  };
  return {
    ...actual,
    prompt: vi.fn().mockImplementation(async (questions: PromptQuestion[]) => {
      // Handle ORM selection prompt (first prompt when --orm not provided)
      const ormPrompt = questions.find((q) => q.name === "orm");
      if (ormPrompt) {
        return { orm: "prisma" };
      }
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
        return { databaseUrl: databaseUrlPrompt.default ?? "" };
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
    }),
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

vi.mock("@dxgjs/fs", async () => {
  const actual = await vi.importActual<typeof import("@dxgjs/fs")>("@dxgjs/fs");
  const _mock = {
    ...actual,
    pathExists: vi.fn().mockImplementation(async (path: string) => {
      // Check if we have this file in our mock storage
      if (fsMockStore._files.has(path)) {
        return true;
      }
      // Check if we have this directory in our mock storage
      if (fsMockStore._directories.has(path)) {
        return true;
      }
      // Fall back to actual implementation for other paths
      return actual.pathExists(path);
    }),
    // FSInterface requires `exists` as alias for `pathExists`
    exists: vi.fn().mockImplementation(async (path: string) => {
      // Check if we have this file in our mock storage
      if (fsMockStore._files.has(path)) {
        return true;
      }
      // Check if we have this directory in our mock storage
      if (fsMockStore._directories.has(path)) {
        return true;
      }
      // Fall back to actual implementation for other paths
      return actual.pathExists(path);
    }),
    readFile: vi.fn().mockImplementation(async (path: string, options?: ReadFileOptions) => {
      // Check if we have this file in our mock storage
      if (fsMockStore._files.has(path)) {
        return fsMockStore._files.get(path);
      }
      // Fall back to actual implementation for other paths
      return actual.readFile(path, options);
    }),
    writeFile: vi.fn().mockImplementation(async (
      path: string,
      data: string | Buffer,
      options?: WriteFileOptions,
    ) => {
      // Store the file in our mock storage
      fsMockStore._files.set(path, data.toString());
      // Also ensure parent directories are tracked
      const dir = path.split("/").slice(0, -1).join("/");
      if (dir) {
        fsMockStore._directories.add(dir);
      }
      // Call actual writeFile (though in test env this might not do anything)
      return actual.writeFile(path, data, options);
    }),
    stat: vi.fn().mockImplementation(async (path: string) => {
      // Check if it's a file we have
      if (fsMockStore._files.has(path)) {
        return {
          isDirectory: () => false,
        };
      }
      // Check if it's a directory we have
      if (fsMockStore._directories.has(path)) {
        return {
          isDirectory: () => true,
        };
      }
      // Fall back to actual implementation
      return actual.stat(path);
    }),
    mkdir: vi.fn().mockImplementation(async (path: string, options?: MkdirOptions) => {
      // Track the directory as created
      fsMockStore._directories.add(path);
      // Also track parent directories
      const parentDir = path.split("/").slice(0, -1).join("/");
      if (parentDir) {
        fsMockStore._directories.add(parentDir);
      }
      // Call actual mkdir (though in test env this might not do anything)
      return actual.mkdir(path, options);
    }),
    // Storage-backed JSON seam (the approval writers and the scripts phase
    // go through readJson/writeJson — backing them by the SAME store as
    // the rest of the mock keeps one coherent project image; the real
    // implementations would write to disk while every other read comes
    // from the store, and the two would diverge mid-run).
    readJson: vi.fn().mockImplementation(async (path: string) => {
      const raw = fsMockStore._files.get(path);
      return raw ? JSON.parse(raw) : undefined;
    }),
    writeJson: vi.fn().mockImplementation(async (
      path: string,
      data: unknown,
    ) => {
      fsMockStore._files.set(path, JSON.stringify(data, null, 2));
      const dir = path.split("/").slice(0, -1).join("/");
      if (dir) {
        fsMockStore._directories.add(dir);
      }
      return actual.writeJson(path, data);
    }),
    open: vi.fn().mockImplementation(
      async (filePath: string, _flags: string, _mode?: number) => {
        void _flags;
        void _mode;
        return {
          writeFile: vi.fn().mockImplementation(async (data: string | Buffer) => {
            fsMockStore._files.set(filePath, data.toString());
            const dir = filePath.split("/").slice(0, -1).join("/");
            if (dir) {
              fsMockStore._directories.add(dir);
            }
          }),
          close: vi.fn().mockResolvedValue(undefined),
        };
      },
    ),
    // Fake side-effecting subprocess (hoisted defaultExecuteFake): installs
    // the default fake; scenario tests override it and beforeEach
    // reinstalls this default so implementations never leak between tests.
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
      executeCommand: vi.fn().mockImplementation(defaultExecuteFake),
  };
  return _mock;
});

vi.mock("@dxgjs/templates", async () => {
  const actual =
    await vi.importActual<typeof import("@dxgjs/templates")>(
      "@dxgjs/templates",
    );
  return {
    ...actual,
    // Delegate to the REAL renderer so tests exercise the exact production
    // semantics: unknown placeholders are left verbatim (never blanked out).
    // Use the real function directly (not wrapped in vi.fn) so async works correctly.
    // Tests that need call tracking create their own mocks via vi.fn(realRender).
    render: actual.render,
  };
});

// Mock @dxgjs/terminal's UnifiedPrompts.ask and UnifiedPrompts.confirm —
// this is what the generator actually uses for prompts (not @dxgjs/prompts
// directly). We hoist mock functions so tests can control their return values
// via mockResolvedValueOnce.
const unifiedPromptsAskMock = vi.hoisted(() => vi.fn());
const unifiedPromptsConfirmMock = vi.hoisted(() => vi.fn());

vi.mock("@dxgjs/terminal", async () => {
  const actual = await vi.importActual<typeof import("@dxgjs/terminal")>(
    "@dxgjs/terminal",
  );
  // UnifiedPrompts is a class with static methods. Spread the class to get
  // static methods, then override ask/confirm with our mocks.
  const UnifiedPrompts = actual.UnifiedPrompts;
  return {
    ...actual,
    UnifiedPrompts: {
      ask: unifiedPromptsAskMock,
      confirm: unifiedPromptsConfirmMock,
      select: UnifiedPrompts.select,
      multiselect: UnifiedPrompts.multiselect,
      text: UnifiedPrompts.text,
      optionalMultiselect: UnifiedPrompts.optionalMultiselect,
    },
  };
});

// Hoisted workaround flags + shared getCliCommand mock
// Everything in ONE vi.hoisted() so they can reference each other
const { workaroundFlags, sharedGetCliCommandMock } = vi.hoisted(() => {
  const workaroundFlags = {
    triggerPrismaInitWorkaround: false,
    triggerPrismaGenerateWorkaround: false,
  };

  function makeGetCliCommandMock() {
    return vi.fn().mockImplementation((_parseFn: unknown, args: string[]) => {
      // The first production argument is the parse FUNCTION (parseNi /
      // parseNlx), not a command spec — the install batches below must
      // resolve to the literal "npm-mock" command the executeCommand
      // fake keys on (same shape as idempotence.test.ts's mock). The
      // previous agentResult.command read resolved to undefined, so
      // installs silently skipped the fake: no binding, no manifest
      // persistence, and verifyDatabase failed every sqlite run.
      if (!args || args.length === 0) {
        return { command: "npm-mock", args: [] };
      }
      // For prisma init — keyed to the EXACT production argument shape
      // (executeDatabase calls getCliCommand(parseNlx, ["prisma@7",
      // "init", ...])). This branch MUST be evaluated before the
      // dependency-install branches, whose "-D"/"add" heuristics would
      // otherwise swallow the prisma args. Real @antfu/ni resolves this
      // command with a verbatim args passthrough (npx / pnpm dlx /
      // yarn dlx / bun x), so the mock must never transform or drop args
      // (especially --no-skills).
      if (args[0] === "prisma@7" && args[1] === "init") {
        // If we want to trigger the workaround, simulate legacy
        // @antfu/ni versions that mis-resolved the dlx command to
        // "<agent> add ..." — the production originalArgs workaround must
        // rewrite this to npx + the original args (still including
        // --no-skills).
        if (workaroundFlags.triggerPrismaInitWorkaround) {
          return {
            command: "some-agent",
            args: ["add", ...args],
          };
        }

        // Real ni behavior: verbatim passthrough after the executable.
        return { command: "npx", args: [...args] };
      }
      // prisma generate — the generator now uses local binary via exec command:
      // ["prisma", "generate", "--no-hints"] (no version pin).
      if (args[0] === "prisma" && args[1] === "generate") {
        // The generate workaround was for the old dlx-based approach.
        // With local binary, there's no workaround needed - it directly uses
        // the package manager's exec command (npx, pnpm, yarn, bunx).
        return { command: "npx", args: [...args] };
      }
      // Legacy: handle old prisma@7 generate pattern for backward compat
      if (args[0] === "prisma@7" && args[1] === "generate") {
        if (workaroundFlags.triggerPrismaGenerateWorkaround) {
          return {
            command: "some-agent",
            args: ["add", ...args],
          };
        }
        return { command: "npx", args: [...args] };
      }
      // prisma db push — now uses local binary via package manager exec (npx/pnpm/yarn/bunx)
      // with args ["prisma", "db", "push"] — no longer goes through getCliCommand/parseNlx.
      // This is handled by the executeCommand mock above.
      // For dependency installation commands
      if (args.includes("-D") && !args.includes("add")) {
        return {
          command: "npm-mock",
          args: ["install", "-D", ...args.slice(1)],
        };
      }
      if (!args.includes("-D") && !args.includes("add")) {
        return { command: "npm-mock", args: ["install", ...args] };
      }
      return { command: "npm-mock", args: [...args] };
    });
  }

  return {
    workaroundFlags,
    sharedGetCliCommandMock: makeGetCliCommandMock(),
  };
});

vi.mock("@antfu/ni", () => {
  return {
    parseNlx: vi.fn().mockReturnValue({ command: "npx", args: [] }),
    parseNi: vi.fn().mockReturnValue({ command: "npm-mock", args: [] }),
    getCliCommand: sharedGetCliCommandMock,
    executeCommand: vi.fn().mockResolvedValue(undefined),
  };
});

// Import the database generator and provider data for testing
let databaseGenerator: Generator;
let providerData: typeof providerDataValue;
let planDatabase: typeof planDatabaseFn;
let verifyDatabase: typeof verifyDatabaseFn;

beforeAll(async () => {
  const indexModule = await import("./index");
  databaseGenerator = indexModule.default;
  providerData = indexModule.providerData;
  planDatabase = indexModule.planDatabase;
  verifyDatabase = indexModule.verifyDatabase;
});

// The @dxgjs/fs mock's storage is the hoisted fsMockStore (above). The fs
// import stays for the seam (context.fs) and the mock-call assertions.

/**
 * The installer seam as production builds it (prepareContext): a real
 * createDependencyInstaller bound to the npm agent and the mocked fs. The
 * generator flow under test then runs through the SAME seam users get —
 * its batches hit the faked executeCommand, its npm approval write hits
 * the in-memory store.
 */
function makeInstaller() {
  // The vi.mock replaces `fs` with our mock that includes `exists` (alias for `pathExists`).
  // TypeScript doesn't know this, so we create a properly typed reference via unknown.
  const fsMock = fs as unknown as FSInterface;
  return createDependencyInstaller({ agent: "npm", fs: fsMock });
}

function makeContext(overrides: Record<string, unknown> = {}) {
  // The vi.mock replaces `fs` with our mock that includes `exists` (alias for `pathExists`).
  // TypeScript doesn't know this, so we create a properly typed reference via unknown.
  const fsMock = fs as unknown as FSInterface;
  return {
    logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    fs: fsMock,
    templates: { render: vi.fn(realRender) },
    installer: makeInstaller(),
    awareness: {
      projectRoot: ".",
      workspaceRoot: ".",
      framework: { name: "next-app" as const, detected: true },
      language: { name: "javascript" as const, detected: true },
      packageManager: "npm",
      styling: { name: "none", detected: false, version: null, configFile: null },
      capabilities: { hasTests: false, hasLinting: false, hasFormatter: false, hasCI: false, hasDocker: false },
      packageJson: { name: "test-project", version: "1.0.0", private: true },
    },
    dryRun: false,
    force: false,
    ...overrides,
  };
}

describe("Database Generator", () => {
  let originalCwd: string;
  let tempDir: string;
  let originalIsTTY: boolean;

  beforeEach(async () => {
    originalCwd = process.cwd();
    originalIsTTY = process.stdout.isTTY;
    // The generator skips prompts when CI is set (GitHub Actions always sets
    // CI=true), which breaks every interactive-flow test below. Force it off.
    vi.stubEnv("CI", "");
    // Mock process.stdout.isTTY = true so interactive prompts work in tests.
    // The generator checks `process.stdout.isTTY && !process.env.CI` to decide
    // whether to prompt. In test environments, isTTY is false by default.
    Object.defineProperty(process.stdout, "isTTY", {
      value: true,
      writable: true,
      configurable: true,
    });
    // Create a temporary directory
    tempDir = path.join(
      os.tmpdir(),
      `dxg-db-test-${Date.now()}-${Math.random()
        .toString(36)
        .substring(2, 15)}`,
    );
    // Ensure the directory exists
    fs.mkdirSync(tempDir, { recursive: true });
    // Change to the temporary directory
    process.chdir(tempDir);
    // Reset workaround flags so they don't leak between tests
    workaroundFlags.triggerPrismaInitWorkaround = false;
    workaroundFlags.triggerPrismaGenerateWorkaround = false;
    // Reset mock storage between tests. The hoisted mock factories already
    // installed the correct implementations (getCliCommand, executeCommand,
    // readJson, writeJson, etc.). vi.clearAllMocks() is intentionally omitted
    // because it was clearing the executeCommand mock implementation that the
    // installer module captured at import time, causing "Maximum call stack
    // size exceeded" when the real executeCommand was accidentally used.
    fsMockStore._files.clear();
    fsMockStore._directories.clear();
    // Reset the prisma init output tracker so prisma generate uses the correct path
    lastPrismaInitOutput = null;
    // Clear mock call histories AND reset executeCommand implementation to the
    // default fake (tests may override it for scenario-specific behavior).
    // mockClear() alone doesn't reset the implementation, so scenario fakes
    // would otherwise leak into subsequent tests (e.g. the "blocked install"
    // fake would suppress better-sqlite3 binding creation for later tests).
    (fs.executeCommand as Mock).mockClear();
    (fs.executeCommand as Mock).mockImplementation(defaultExecuteFake);
    (fs.writeFile as Mock).mockClear();
    (fs.readFile as Mock).mockClear();
    (fs.pathExists as Mock).mockClear();
    (fs.stat as Mock).mockClear();
    (fs.mkdir as Mock).mockClear();
    (fs.readJson as Mock).mockClear();
    (fs.writeJson as Mock).mockClear();
    (getCliCommand as Mock).mockClear();
    // Use mockReset() to clear the mockResolvedValueOnce queue
    unifiedPromptsAskMock.mockReset();
    unifiedPromptsConfirmMock.mockReset();
    (noteMock as Mock).mockClear();
    (outroMock as Mock).mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    // Restore original process.stdout.isTTY
    Object.defineProperty(process.stdout, "isTTY", {
      value: originalIsTTY,
      writable: true,
      configurable: true,
    });
    // Revert to original directory
    process.chdir(originalCwd);
    // Remove the temporary directory
    fs.rmSync(tempDir, { recursive: true, force: true });
    // Note: vi.restoreAllMocks() removed — it doesn't work with vi.mock() module
    // factories and was interfering with hoisted mock persistence across tests.
  });

  test("databaseGenerator should exist", () => {
    expect(databaseGenerator).toBeDefined();
    expect(databaseGenerator.name).toBe("database");
    expect(databaseGenerator.description).toBe(
      "Adds Prisma ORM with a selected database provider",
    );
    expect(Array.isArray(databaseGenerator.prompts)).toBe(true);
  });

  test("databaseGenerator should have correct prompts for all providers", () => {
    const prompts = databaseGenerator.prompts;

    // First prompt: ORM selection
    expect(prompts[0].name).toBe("orm");
    expect(prompts[0].type).toBe("select");
    expect(prompts[0].message).toBe("Which ORM would you like to use?");
    expect(prompts[0].initialValue).toBe("prisma");
    const ormChoices = prompts[0].choices;
    expect(Array.isArray(ormChoices)).toBe(true);
    expect(ormChoices!.length).toBe(2); // prisma and drizzle
    expect(ormChoices!.find((c: { value: string }) => c.value === "prisma")).toBeDefined();
    expect(ormChoices!.find((c: { value: string }) => c.value === "drizzle")).toBeDefined();

    // Second prompt: provider
    expect(prompts[1].name).toBe("provider");
    expect(prompts[1].type).toBe("select");
    expect(prompts[1].message).toBe("Which database provider would you like to use?");
    expect(prompts[1].default).toBe("postgresql");
    const choices = prompts[1].choices;
    expect(Array.isArray(choices)).toBe(true);
    expect(choices!.length).toBe(Object.values(providerDataValue).length); // 7 providers

    // Check choices
    const choiceValues = choices!.map((c: { value: string }) => c.value);
    expect(choiceValues).toContain("sqlite");
    expect(choiceValues).toContain("postgresql");
    expect(choiceValues).toContain("mysql");
    expect(choiceValues).toContain("sqlserver");
    expect(choiceValues).toContain("cockroachdb");
    expect(choiceValues).toContain("planetscale");
    expect(choiceValues).toContain("prismapostgres");

    // Third prompt: DATABASE_URL for SQLite (conditional prompt)
    // This prompt is shown when provider is sqlite and databaseUrl is not provided.
    expect(prompts[2].name).toBe("databaseUrl");
    expect(prompts[2].type).toBe("text");
    expect(prompts[2].message).toBe("What is your database connection URL (DATABASE_URL)?");
    // Fourth prompt: the Prisma agent skills decision — owned by DXG
    // (a Clack confirm), so Prisma itself never asks this question.
    expect(prompts[3].name).toBe("installPrismaSkills");
    expect(prompts[3].type).toBe("confirm");
    expect(prompts[3].message).toBe("Would you like to install Prisma agent skills?");
    // Default is No: skills artifacts (.claude/skills/, .windsurf/skills/,
    // .agents/skills/, skills-lock.json) only land in the project when the
    // user explicitly opts in.
    expect(prompts[3].default).toBe(false);

    // Fifth prompt: databaseScripts
    expect(prompts[4].name).toBe("databaseScripts");
    expect(prompts[4].type).toBe("select");
    expect(prompts[4].message).toBe("How would you like to configure database scripts?");
    expect(prompts[4].default).toBe("recommended");

    // Sixth prompt: helperPath
    expect(prompts[5].name).toBe("helperPath");
    expect(prompts[5].type).toBe("text");
    expect(prompts[5].message).toBe("Where should the Prisma client helper be created?");
  });

  test("databaseGenerator should validate correctly", () => {
    // Since verifyDatabase is the exported validation function
    expect(typeof verifyDatabase).toBe("function");
  });

  describe("ORM selection", () => {
    let originalCwd: string;
    let tempDir: string;

    beforeEach(async () => {
      originalCwd = process.cwd();
      vi.stubEnv("CI", "");
      tempDir = path.join(os.tmpdir(), `dxg-orm-test-${Date.now()}`);
      fs.mkdirSync(tempDir, { recursive: true });
      process.chdir(tempDir);
      workaroundFlags.triggerPrismaInitWorkaround = false;
      workaroundFlags.triggerPrismaGenerateWorkaround = false;
      fsMockStore._files.clear();
      fsMockStore._directories.clear();
      lastPrismaInitOutput = null;
      (fs.executeCommand as Mock).mockClear();
      (fs.executeCommand as Mock).mockImplementation(defaultExecuteFake);
      await fs.writeFile("package.json", '{"devDependencies":{}}', { encoding: "utf8" });
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      process.chdir(originalCwd);
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    test("prompts for ORM selection when --orm flag not provided (interactive)", async () => {
      const mockContext = makeContext();
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      // First prompt: ORM selection
      unifiedPromptsAskMock
        .mockResolvedValueOnce({ orm: "prisma" })  // ORM prompt
        .mockResolvedValueOnce({ provider: "sqlite" })  // provider prompt
        .mockResolvedValueOnce({ configureDatabaseUrl: false })  // server provider opt-in
        .mockResolvedValueOnce({ installPrismaSkills: false, databaseScripts: "recommended" })  // skills + scripts
        .mockResolvedValueOnce({ helperPath: "lib/prisma.ts" });  // helper path

      await databaseGenerator.run({}, mockContext);

      // First prompt call should be ORM selection
      const firstCallQuestions = unifiedPromptsAskMock.mock.calls[0][0] as Array<{
        name: string;
        message: string;
        type: string;
        initialValue: string;
        choices: Array<{ name: string; value: string; hint?: string }>;
      }>;
      expect(firstCallQuestions.map((q) => q.name)).toEqual(["orm"]);
      expect(firstCallQuestions[0].message).toBe("Which ORM would you like to use?");
      expect(firstCallQuestions[0].type).toBe("select");
      expect(firstCallQuestions[0].initialValue).toBe("prisma");
      // Check choices include prisma and drizzle with hints
      const choices = firstCallQuestions[0].choices;
      expect(choices.find(c => c.value === "prisma")?.hint).toBe("Next-generation ORM with schema & migrations");
      expect(choices.find(c => c.value === "drizzle")?.hint).toBe("Lightweight & SQL-like TypeScript ORM (Coming soon)");
    });

    test("skips ORM prompt when --orm prisma provided via CLI", async () => {
      const mockContext = makeContext();
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      // Should NOT have ORM prompt, first prompt should be provider
      unifiedPromptsAskMock
        .mockResolvedValueOnce({ provider: "sqlite" })
        .mockResolvedValueOnce({ configureDatabaseUrl: false })
        .mockResolvedValueOnce({ installPrismaSkills: false, databaseScripts: "recommended" })
        .mockResolvedValueOnce({ helperPath: "lib/prisma.ts" });

      await databaseGenerator.run({ orm: "prisma" }, mockContext);

      // First prompt should be provider, not orm
      const firstCallQuestions = unifiedPromptsAskMock.mock.calls[0][0] as Array<{ name: string }>;
      expect(firstCallQuestions.map((q) => q.name)).toEqual(["provider"]);
    });

    test("skips ORM prompt when --orm drizzle provided via CLI", async () => {
      const mockContext = makeContext();
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      // Drizzle is a placeholder: the run fails with a clear error
      await expect(databaseGenerator.run({ orm: "drizzle" }, mockContext)).rejects.toThrow(
        "Drizzle ORM is not supported yet.",
      );

      // No prompts at all for drizzle, and no success outro
      expect(unifiedPromptsAskMock).not.toHaveBeenCalled();
      expect(outroMock).not.toHaveBeenCalled();
    });

    test("handles ORM selection: user picks drizzle interactively", async () => {
      const mockContext = makeContext();
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      unifiedPromptsAskMock
        .mockResolvedValueOnce({ orm: "drizzle" });  // User picks drizzle

      await expect(databaseGenerator.run({}, mockContext)).rejects.toThrow(
        "Drizzle ORM is not supported yet.",
      );

      // Only the ORM prompt was shown, nothing was executed
      expect(unifiedPromptsAskMock).toHaveBeenCalledTimes(1);
      expect(fs.executeCommand).not.toHaveBeenCalled();
      expect(outroMock).not.toHaveBeenCalled();
    });

    test("handles ORM selection: user picks prisma interactively", async () => {
      const mockContext = makeContext();
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      // ORM prompt (ask)
      unifiedPromptsAskMock.mockResolvedValueOnce({ orm: "prisma" });
      // Provider prompt (ask)
      unifiedPromptsAskMock.mockResolvedValueOnce({ provider: "sqlite" });
      // configureDatabaseUrl (confirm) - uses UnifiedPrompts.confirm()
      unifiedPromptsConfirmMock.mockResolvedValueOnce(false);
      // skills + databaseScripts (ask)
      unifiedPromptsAskMock.mockResolvedValueOnce({ installPrismaSkills: false, databaseScripts: "recommended" });
      // helperPath (ask)
      unifiedPromptsAskMock.mockResolvedValueOnce({ helperPath: "lib/prisma.ts" });

      await databaseGenerator.run({}, mockContext);

      // Should proceed with full Prisma flow
      // 4 calls to ask: ORM, Provider, skills+scripts, helperPath
      // 1 call to confirm: configureDatabaseUrl
      expect(unifiedPromptsAskMock).toHaveBeenCalledTimes(4);
      expect(unifiedPromptsConfirmMock).toHaveBeenCalledTimes(1);
      expect(fs.executeCommand).toHaveBeenCalled(); // Prisma commands executed
    });

    test("cancellation on ORM prompt exits cleanly", async () => {
      const mockContext = makeContext();
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      // Need to import the CANCEL_STANDIN from the test setup
      const CANCEL_STANDIN = Symbol("clack:cancel");
      unifiedPromptsAskMock.mockRejectedValueOnce(CANCEL_STANDIN);

      await expect(databaseGenerator.run({}, mockContext)).rejects.toThrow(CANCEL_STANDIN);

      // No further prompts or execution
      expect(unifiedPromptsAskMock).toHaveBeenCalledTimes(1);
      expect(fs.executeCommand).not.toHaveBeenCalled();
    });

    test("invalid --orm value throws ValidationError", async () => {
      const mockContext = makeContext({ nonInteractive: true });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      await expect(databaseGenerator.run({ orm: "invalid-orm" }, mockContext))
        .rejects.toThrow(/Unsupported ORM: invalid-orm. Supported: prisma, drizzle/);
    });

    test("non-interactive mode with --orm drizzle fails instead of exiting gracefully", async () => {
      const mockContext = makeContext({ nonInteractive: true });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      await expect(databaseGenerator.run({ orm: "drizzle" }, mockContext)).rejects.toThrow(
        "Drizzle ORM is not supported yet.",
      );

      expect(fs.executeCommand).not.toHaveBeenCalled();
    });
  });

  /**
   * Builds a DatabaseInspection for planDatabase's state-aware paths.
   * Defaults describe a FRESH project (no schema, no config, nothing
   * declared); each test overrides only the fields it exercises.
   */
  function makeInspection(
    overrides: Partial<DatabaseInspection> = {},
  ): DatabaseInspection {
    return {
      schemaExists: false,
      configExists: false,
      prismaDirExists: false,
      prismaDirEmpty: false,
      schemaHasGenerator: false,
      generatorOutput: "lib/generated/prisma",
      generatorOutputEscapesRoot: false,
      datasourceLegacyForm: false,
      prismaVersion: "missing",
      prismaDeclaredSpec: undefined,
      clientVersion: "missing",
      clientDeclaredSpec: undefined,
      providerDependenciesMissing: [],
      seedRunnerDeclared: false,
      prismaInstalled: false,
      clientInstalled: false,
      envExists: false,
      envHasDatabaseUrl: false,
      helperCandidates: [],
      defaultHelperPath: "lib/prisma.ts",
      ...overrides,
    };
  }

  describe("planning", () => {
    test("should plan correctly for SQLite provider with default helper path", async () => {
      const answers = { provider: "sqlite" };
      const plan = planDatabase(answers);

      expect(plan.provider).toBe("sqlite");
      expect(plan.providerName).toBe("SQLite");
      expect(plan.prismaProvider).toBe("sqlite");
      expect(plan.devPackages).toContain("prisma@^7.10.1");
      expect(plan.devPackages).toContain("@types/node");
      expect(plan.devPackages).toContain("@types/better-sqlite3");
      expect(plan.regularPackages).toContain("@prisma/client@^7.10.1");
      expect(plan.regularPackages).toContain("@prisma/adapter-better-sqlite3");
      expect(plan.regularPackages).toContain("dotenv");
      expect(plan.filesToCreate.length).toBe(1);
      expect(plan.filesToCreate[0].path).toBe("lib/prisma.ts");
      expect(plan.filesToCreate[0].templatePath).toContain(
        "prisma-client-lib-sqlite.tmpl",
      );
      // Default generator output should be lib/generated/prisma
      expect(plan.generatorOutput).toBe("lib/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../lib/generated/prisma");
    });

    test("should plan correctly for SQLite provider with custom helper path", async () => {
      const answers = { provider: "sqlite", helperPath: "lib2/prisma.ts" };
      const plan = planDatabase(answers);

      expect(plan.provider).toBe("sqlite");
      expect(plan.providerName).toBe("SQLite");
      expect(plan.prismaProvider).toBe("sqlite");
      expect(plan.devPackages).toContain("prisma@^7.10.1");
      expect(plan.devPackages).toContain("@types/node");
      expect(plan.devPackages).toContain("@types/better-sqlite3");
      expect(plan.regularPackages).toContain("@prisma/client@^7.10.1");
      expect(plan.regularPackages).toContain("@prisma/adapter-better-sqlite3");
      expect(plan.regularPackages).toContain("dotenv");
      expect(plan.filesToCreate.length).toBe(1);
      expect(plan.filesToCreate[0].path).toBe("lib2/prisma.ts");
      expect(plan.filesToCreate[0].templatePath).toContain(
        "prisma-client-lib-sqlite.tmpl",
      );
      // Generator output should be lib2/generated/prisma
      expect(plan.generatorOutput).toBe("lib2/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../lib2/generated/prisma");
    });

    test("should plan correctly for PostgreSQL provider with default helper path", async () => {
      const answers = { provider: "postgresql" };
      const plan = planDatabase(answers);

      expect(plan.provider).toBe("postgresql");
      expect(plan.providerName).toBe("PostgreSQL");
      expect(plan.prismaProvider).toBe("postgresql");
      expect(plan.devPackages).toContain("prisma@^7.10.1");
      expect(plan.devPackages).toContain("@types/node");
      expect(plan.devPackages).toContain("@types/pg");
      expect(plan.regularPackages).toContain("@prisma/client@^7.10.1");
      expect(plan.regularPackages).toContain("@prisma/adapter-pg");
      expect(plan.regularPackages).toContain("pg");
      expect(plan.regularPackages).toContain("dotenv");
      expect(plan.filesToCreate.length).toBe(1);
      expect(plan.filesToCreate[0].path).toBe("lib/prisma.ts");
      expect(plan.filesToCreate[0].templatePath).toContain(
        "prisma-client-lib.tmpl",
      );
      // Default generator output should be lib/generated/prisma
      expect(plan.generatorOutput).toBe("lib/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../lib/generated/prisma");
    });

    test("should plan correctly for PostgreSQL provider with custom helper path", async () => {
      const answers = { provider: "postgresql", helperPath: "src/db/prisma.ts" };
      const plan = planDatabase(answers);

      expect(plan.provider).toBe("postgresql");
      expect(plan.providerName).toBe("PostgreSQL");
      expect(plan.prismaProvider).toBe("postgresql");
      expect(plan.devPackages).toContain("prisma@^7.10.1");
      expect(plan.devPackages).toContain("@types/node");
      expect(plan.devPackages).toContain("@types/pg");
      expect(plan.regularPackages).toContain("@prisma/client@^7.10.1");
      expect(plan.regularPackages).toContain("@prisma/adapter-pg");
      expect(plan.regularPackages).toContain("pg");
      expect(plan.regularPackages).toContain("dotenv");
      expect(plan.filesToCreate.length).toBe(1);
      expect(plan.filesToCreate[0].path).toBe("src/db/prisma.ts");
      expect(plan.filesToCreate[0].templatePath).toContain(
        "prisma-client-lib.tmpl",
      );
      // Generator output should be src/db/generated/prisma
      expect(plan.generatorOutput).toBe("src/db/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../src/db/generated/prisma");
    });

    test("should plan correctly for MySQL provider with default helper path", async () => {
      const answers = { provider: "mysql" };
      const plan = planDatabase(answers);

      expect(plan.provider).toBe("mysql");
      expect(plan.providerName).toBe("MySQL");
      expect(plan.prismaProvider).toBe("mysql");
      expect(plan.devPackages).toContain("prisma@^7.10.1");
      expect(plan.devPackages).toContain("@types/node");
      expect(plan.regularPackages).toContain("@prisma/client@^7.10.1");
      expect(plan.regularPackages).toContain("@prisma/adapter-mariadb");
      expect(plan.regularPackages).toContain("dotenv");
      expect(plan.filesToCreate.length).toBe(1);
      expect(plan.filesToCreate[0].path).toBe("lib/prisma.ts");
      expect(plan.filesToCreate[0].templatePath).toContain(
        "prisma-client-lib-mysql.tmpl",
      );
      // Default generator output should be lib/generated/prisma
      expect(plan.generatorOutput).toBe("lib/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../lib/generated/prisma");
    });

    test("should plan correctly for SQL Server provider with default helper path", async () => {
      const answers = { provider: "sqlserver" };
      const plan = planDatabase(answers);

      expect(plan.provider).toBe("sqlserver");
      expect(plan.providerName).toBe("SQL Server");
      expect(plan.prismaProvider).toBe("sqlserver");
      expect(plan.devPackages).toContain("prisma@^7.10.1");
      expect(plan.devPackages).toContain("@types/node");
      expect(plan.devPackages).toContain("@types/mssql");
      expect(plan.regularPackages).toContain("@prisma/client@^7.10.1");
      expect(plan.regularPackages).toContain("@prisma/adapter-mssql");
      expect(plan.regularPackages).toContain("dotenv");
      expect(plan.filesToCreate.length).toBe(1);
      expect(plan.filesToCreate[0].path).toBe("lib/prisma.ts");
      expect(plan.filesToCreate[0].templatePath).toContain(
        "prisma-client-lib-sqlserver.tmpl",
      );
      // Default generator output should be lib/generated/prisma
      expect(plan.generatorOutput).toBe("lib/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../lib/generated/prisma");
    });

    test("should plan correctly for CockroachDB provider with default helper path", async () => {
      const answers = { provider: "cockroachdb" };
      const plan = planDatabase(answers);

      expect(plan.provider).toBe("cockroachdb");
      expect(plan.providerName).toBe("CockroachDB");
      expect(plan.prismaProvider).toBe("cockroachdb");
      expect(plan.devPackages).toContain("prisma@^7.10.1");
      expect(plan.devPackages).toContain("@types/node");
      expect(plan.devPackages).toContain("@types/pg");
      expect(plan.regularPackages).toContain("@prisma/client@^7.10.1");
      expect(plan.regularPackages).toContain("@prisma/adapter-pg");
      expect(plan.regularPackages).toContain("pg");
      expect(plan.regularPackages).toContain("dotenv");
      expect(plan.filesToCreate.length).toBe(1);
      expect(plan.filesToCreate[0].path).toBe("lib/prisma.ts");
      expect(plan.filesToCreate[0].templatePath).toContain(
        "prisma-client-lib.tmpl",
      );
      // Default generator output should be lib/generated/prisma
      expect(plan.generatorOutput).toBe("lib/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../lib/generated/prisma");
    });

    test("should plan correctly for PlanetScale provider with default helper path", async () => {
      const answers = { provider: "planetscale" };
      const plan = planDatabase(answers);

      expect(plan.provider).toBe("planetscale");
      expect(plan.providerName).toBe("PlanetScale (MySQL)");
      expect(plan.prismaProvider).toBe("mysql");
      expect(plan.devPackages).toContain("prisma@^7.10.1");
      expect(plan.devPackages).toContain("@types/node");
      expect(plan.regularPackages).toContain("@prisma/client@^7.10.1");
      expect(plan.regularPackages).toContain("@prisma/adapter-planetscale");
      expect(plan.regularPackages).toContain("undici");
      expect(plan.regularPackages).toContain("dotenv");
      expect(plan.filesToCreate.length).toBe(1);
      expect(plan.filesToCreate[0].path).toBe("lib/prisma.ts");
      expect(plan.filesToCreate[0].templatePath).toContain(
        "prisma-client-lib-planetscale.tmpl",
      );
      // Default generator output should be lib/generated/prisma
      expect(plan.generatorOutput).toBe("lib/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../lib/generated/prisma");
    });

    test("should plan correctly for Prisma Postgres provider with default helper path", async () => {
      const answers = { provider: "prismapostgres" };
      const plan = planDatabase(answers);

      expect(plan.provider).toBe("prismapostgres");
      expect(plan.providerName).toBe("Prisma Postgres");
      expect(plan.prismaProvider).toBe("postgresql");
      expect(plan.devPackages).toContain("prisma@^7.10.1");
      expect(plan.devPackages).toContain("@types/node");
      expect(plan.devPackages).toContain("@types/pg");
      expect(plan.regularPackages).toContain("@prisma/client@^7.10.1");
      expect(plan.regularPackages).toContain("@prisma/adapter-pg");
      expect(plan.regularPackages).toContain("pg");
      expect(plan.regularPackages).toContain("dotenv");
      expect(plan.filesToCreate.length).toBe(1);
      expect(plan.filesToCreate[0].path).toBe("lib/prisma.ts");
      expect(plan.filesToCreate[0].templatePath).toContain(
        "prisma-client-lib.tmpl",
      );
      // Default generator output should be lib/generated/prisma
      expect(plan.generatorOutput).toBe("lib/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../lib/generated/prisma");
    });

    // Generator-output resolution (Phase 1 stabilization): the plan must
    // agree with where prisma generate will actually write the client. A
    // user-owned schema that declares its own output wins over the
    // helper-derived default — the old plan ignored it, so the template
    // import and verifyDatabase probed the wrong path.
    test("uses the user schema's declared generator output when the schema owns one", () => {
      const inspection = makeInspection({
        schemaExists: true,
        configExists: true,
        schemaHasGenerator: true,
        generatorOutput: "src/generated/prisma",
      });
      const plan = planDatabase({ provider: "sqlite" }, inspection);

      expect(plan.generatorOutput).toBe("src/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../src/generated/prisma");
      // The template import is computed FROM the schema's output, and the
      // plan-level field matches the template data (single resolution).
      expect(plan.generatedClientImport).toBe("../src/generated/prisma/client");
      // The project already owns schema + config: init must not run.
      expect(plan.initRequired).toBe(false);
    });

    test("falls back to the helper-derived default when the schema's output escapes the root", () => {
      const inspection = makeInspection({
        schemaExists: true,
        schemaHasGenerator: true,
        generatorOutputEscapesRoot: true,
      });
      const plan = planDatabase(
        { provider: "sqlite", helperPath: "lib2/prisma.ts" },
        inspection,
      );

      expect(plan.generatorOutput).toBe("lib2/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../lib2/generated/prisma");
    });

    test("falls back to the helper-derived default when the schema has no generator block", () => {
      const inspection = makeInspection({
        schemaExists: true,
        schemaHasGenerator: false,
      });
      const plan = planDatabase(
        { provider: "sqlite", helperPath: "src/db/prisma.ts" },
        inspection,
      );

      expect(plan.generatorOutput).toBe("src/db/generated/prisma");
    });

    test("falls back to the helper-derived default on a fresh project (no schema)", () => {
      const inspection = makeInspection();
      const plan = planDatabase({ provider: "sqlite" }, inspection);

      // init will run: the output passed to prisma init is exactly the
      // deterministic default derived from the helper's own directory.
      expect(plan.generatorOutput).toBe("lib/generated/prisma");
      expect(plan.prismaInitOutput).toBe("../lib/generated/prisma");
      expect(plan.initRequired).toBe(true);
    });
  });

  describe("template rendering (Prisma v7 correctness)", () => {
    // Provider-correct adapter construction snippets, taken verbatim from the
    // official Prisma v7 "Add to existing project" reference (lib/prisma.ts).
    const expectedAdapterSnippets: Record<string, string[]> = {
      sqlite: ["new PrismaBetterSqlite3({ url: connectionString })"],
      postgresql: ["new PrismaPg({ connectionString })"],
      cockroachdb: ["new PrismaPg({ connectionString })"],
      prismapostgres: ["new PrismaPg({ connectionString })"],
      mysql: [
        "new PrismaMariaDb({",
        "host: process.env.DATABASE_HOST,",
        "connectionLimit: 5,",
      ],
      sqlserver: ["new PrismaMssql(sqlConfig)"],
      planetscale: [
        // H-1 fix (2026-10-11): url flows through the GUARDED
        // connectionString variable — never raw process.env, which
        // passes undefined silently (live-proven).
        "new PrismaPlanetScale({ url: connectionString, fetch: undiciFetch })",
      ],
    };

    for (const providerKey of Object.keys(expectedAdapterSnippets)) {
      test(`renders raw-template-free, provider-correct lib/prisma.ts for ${providerKey} with default helper path`, async () => {
        // Guard: every registered provider must be covered by this audit.
        expect(Object.keys(providerData).sort()).toEqual(
          Object.keys(expectedAdapterSnippets).sort(),
        );

        const plan = planDatabase({ provider: providerKey });
        const file = plan.filesToCreate[0];
        const template = (await fs.readFile(file.templatePath, {
          encoding: "utf8",
        })) as string;

        // Real @dxgjs/templates semantics (the mocked module delegates to it).
        const rendered = await realRender(template, file.data);

        // 1. No unresolved template syntax may survive rendering.
        expect(rendered).not.toMatch(/\{\{[^}]*\}\}/);

        // 2. PrismaClient must be imported from DXG's generated client output
        // (prisma init --output ../lib/generated/prisma resolves relative to
        // prisma/schema.prisma, i.e. <project>/lib/generated/prisma).
        expect(rendered).toContain(
          'import { PrismaClient } from "./generated/prisma/client";',
        );

        // 3. Provider-correct adapter instantiation per the Prisma v7 reference.
        for (const snippet of expectedAdapterSnippets[providerKey]) {
          expect(rendered).toContain(snippet);
        }

        // 4. Connection info must be read at RUNTIME from the generated
        // project's own environment, never baked in at generation time.
        expect(rendered).toMatch(/process\.env\./);
        expect(rendered).not.toContain("`undefined`");
      });

      test(`renders raw-template-free, provider-correct helper/prisma.ts for ${providerKey} with custom helper path`, async () => {
        // Guard: every registered provider must be covered by this audit.
        expect(Object.keys(providerData).sort()).toEqual(
          Object.keys(expectedAdapterSnippets).sort(),
        );

        const plan = planDatabase({ provider: providerKey, helperPath: "custom/helpers/prisma.ts" });
        const file = plan.filesToCreate[0];
        const template = (await fs.readFile(file.templatePath, {
          encoding: "utf8",
        })) as string;

        // Real @dxgjs/templates semantics (the mocked module delegates to it).
        const rendered = await realRender(template, file.data);

        // 1. No unresolved template syntax may survive rendering.
        expect(rendered).not.toMatch(/\{\{[^}]*\}\}/);

        // 2. PrismaClient must be imported from DXG's generated client
        // output. The deterministic output rule co-locates the client with
        // the helper (custom/helpers/prisma.ts →
        // custom/helpers/generated/prisma), so the import stays INSIDE the
        // project — the old escaping heuristic generated the client at
        // ../../../generated/prisma, one level ABOVE the project root.
        expect(rendered).toContain(
          'import { PrismaClient } from "./generated/prisma/client";',
        );

        // 3. Provider-correct adapter instantiation per the Prisma v7 reference.
        for (const snippet of expectedAdapterSnippets[providerKey]) {
          expect(rendered).toContain(snippet);
        }

        // 4. Connection info must be read at RUNTIME from the generated
        // project's own environment, never baked in at generation time.
        expect(rendered).toMatch(/process\.env\./);
        expect(rendered).not.toContain("`undefined`");
      });
    }
  });

  describe("execution", () => {
    test("should execute successfully with CLI answers for SQLite", async () => {
      // Create a package.json so that validation passes
      await fs.writeFile("package.json", '{"devDependencies":{}}', {
        encoding: "utf8",
      });

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const templatesMock = {
        // Real renderer semantics (delegates to @dxgjs/templates render):
        // unresolved placeholders must stay visible, never be blanked out.
        render: vi.fn(realRender),
      };

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: templatesMock,
        installer: makeInstaller(),
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: {
            name: 'unknown' as const,
            detected: false
          },
          language: {
            name: 'javascript' as const,
            detected: true
          },
          packageManager: 'npm',
          styling: {
            name: 'none',
            detected: false,
            version: null,
            configFile: null
          },
          capabilities: {
            hasTests: false,
            hasLinting: false,
            hasFormatter: false,
            hasCI: false,
            hasDocker: false
          },
          packageJson: {
            name: 'test-project',
            version: '1.0.0',
            private: true
          }
        } as ProjectAwareness,
        dryRun: false,
        force: false,
      };

      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // Add next dependency to package.json for validation
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      const answers = {
        provider: "sqlite",
      };

      await expect(
        databaseGenerator.run(answers, context),
      ).resolves.not.toThrow();

      // Verify that fs.pathExists was called for package.json
      expect(fs.pathExists).toHaveBeenCalledWith("package.json");

      // Verify that fs.readFile was called for package.json and the lib/prisma.ts template
      expect(fs.readFile).toHaveBeenCalledWith("package.json", {
        encoding: "utf8",
      });
      expect(fs.readFile).toHaveBeenCalledWith(
        expect.stringContaining("prisma-client-lib-sqlite.tmpl"),
        { encoding: "utf8" },
      );

      // Verify that fs.writeFile was called for the lib/prisma.ts file (DXG-owned)
      expect(fs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining("lib/prisma.ts"),
        expect.any(String),
        "utf8",
      );

      // Verify that getCliCommand was called for dependency installation
      expect(getCliCommand).toHaveBeenCalled();

      // Verify that executeCommand was called for: dev dependencies install,
      // regular dependencies install, prisma init, prisma generate, and prisma db push —
      // 5 commands total through the installer seam + Prisma steps.
      expect(fs.executeCommand).toHaveBeenCalledTimes(5);

      // The summary is fully Clack-native: the generator flow must not emit
      // logger output into the interactive UX (no logger.debug from summary).
      expect(mockLogger.debug).not.toHaveBeenCalled();
    });

    test("should execute successfully with CLI answers for SQLite and custom helper path", async () => {
      // Create a package.json so that validation passes
      await fs.writeFile("package.json", '{"devDependencies":{}}', {
        encoding: "utf8",
      });

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const templatesMock = {
        // Real renderer semantics (delegates to @dxgjs/templates render):
        // unresolved placeholders must stay visible, never be blanked out.
        render: vi.fn(realRender),
      };

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: templatesMock,
        installer: makeInstaller(),
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: {
            name: 'unknown' as const,
            detected: false
          },
          language: {
            name: 'javascript' as const,
            detected: true
          },
          packageManager: 'npm',
          styling: {
            name: 'none',
            detected: false,
            version: null,
            configFile: null
          },
          capabilities: {
            hasTests: false,
            hasLinting: false,
            hasFormatter: false,
            hasCI: false,
            hasDocker: false
          },
          packageJson: {
            name: 'test-project',
            version: '1.0.0',
            private: true
          }
        } as ProjectAwareness,
        dryRun: false,
        force: false,
      };

      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // Add next dependency to package.json for validation
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      const answers = {
        provider: "sqlite",
        helperPath: "lib2/prisma.ts",
      };

      await expect(
        databaseGenerator.run(answers, context),
      ).resolves.not.toThrow();

      // Verify that fs.pathExists was called for package.json
      expect(fs.pathExists).toHaveBeenCalledWith("package.json");

      // Verify that fs.readFile was called for package.json and the lib2/prisma.ts template
      expect(fs.readFile).toHaveBeenCalledWith("package.json", {
        encoding: "utf8",
      });
      expect(fs.readFile).toHaveBeenCalledWith(
        expect.stringContaining("prisma-client-lib-sqlite.tmpl"),
        { encoding: "utf8" },
      );

      // Verify that fs.writeFile was called for the lib2/prisma.ts file (DXG-owned)
      expect(fs.writeFile).toHaveBeenCalledWith(
        expect.stringContaining("lib2/prisma.ts"),
        expect.any(String),
        "utf8",
      );

      // Verify that getCliCommand was called for dependency installation
      expect(getCliCommand).toHaveBeenCalled();

      // Verify that executeCommand was called for: dev dependencies install,
      // regular dependencies install, prisma init, prisma generate, and prisma db push —
      // 5 commands total through the installer seam + Prisma steps.
      expect(fs.executeCommand).toHaveBeenCalledTimes(5);

      // The summary is fully Clack-native: the generator flow must not emit
      // logger output into the interactive UX (no logger.debug from summary).
      expect(mockLogger.debug).not.toHaveBeenCalled();
    });

    test("should NOT render schema.prisma template (Prisma-owned)", async () => {
      // Create a package.json with next dependency so that validation passes
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const templatesMock = {
        // Real renderer semantics (delegates to @dxgjs/templates render).
        render: vi.fn(realRender),
      };

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: templatesMock,
        installer: makeInstaller(),
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: { name: "next-app" as const, detected: true },
          language: { name: 'javascript' as const, detected: true },
          packageManager: 'npm',
          styling: { name: 'none', detected: false, version: null, configFile: null },
          capabilities: {
            hasTests: false,
            hasLinting: false,
            hasFormatter: false,
            hasCI: false,
            hasDocker: false
          },
          packageJson: {
            name: 'test-project',
            version: '1.0.0',
            private: true
          }
        },
        dryRun: false,
        force: false,
      };

      const answers = {
        provider: "sqlite",
      };

      await databaseGenerator.run(answers, context);

      // Verify that fs.readFile was NOT called for a schema.prisma.tmpl template
      // (since we removed it and Prisma owns it now)
      const schemaTemplateCalls = (fs.readFile as Mock).mock.calls.filter(
        (call: unknown[]) =>
          typeof call[0] === "string" &&
          call[0].includes("schema.prisma.tmpl"),
      );
      expect(schemaTemplateCalls.length).toBe(0);
    });

    test("should trigger workaround for @antfu/ni issue and still pass --no-skills to prisma init", async () => {
      // Create a package.json so that validation passes
      await fs.writeFile("package.json", '{"devDependencies":{}}', {
        encoding: "utf8",
      });

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const templatesMock = {
        render: vi.fn(realRender),
      };

      // Set the flag to trigger the workaround
      workaroundFlags.triggerPrismaInitWorkaround = true;

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: templatesMock,
        installer: makeInstaller(),
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: { name: "next-app" as const, detected: true },
          language: { name: 'javascript' as const, detected: true },
          packageManager: 'npm',
          styling: { name: 'none', detected: false, version: null, configFile: null },
          capabilities: {
            hasTests: false,
            hasLinting: false,
            hasFormatter: false,
            hasCI: false,
            hasDocker: false
          },
          packageJson: {
            name: 'test-project',
            version: '1.0.0',
            private: true
          }
        },
        dryRun: false,
        force: false,
        nonInteractive: false,
      };

      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // Add next dependency to package.json for validation
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      const answers = {
        provider: "sqlite",
      };

      await databaseGenerator.run(answers, context);

      // Reset the flag
      workaroundFlags.triggerPrismaInitWorkaround = false;

      // Expect that the workaround was triggered: command should be "npx" and args should be the original args
      // (which include --no-skills)
      expect(fs.executeCommand).toHaveBeenCalledTimes(5); // deps, deps, prisma init, prisma generate, prisma db push
      // The third call to executeCommand is the prisma init invocation
      const prismaInitCall = (fs.executeCommand as Mock).mock.calls[2];
      expect(prismaInitCall[0]).toBe("npx");
      expect(prismaInitCall[1]).toEqual([
        "prisma@7",
        "init",
        "--datasource-provider",
        "sqlite",
        "--no-skills",
        "--output",
        "../lib/generated/prisma"
      ]);
    });

    test("should trigger workaround for @antfu/ni issue and pass custom output to prisma init", async () => {
      // Create a package.json with next dependency so that validation passes
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const templatesMock = {
        render: vi.fn(realRender),
      };

      // Set the flag to trigger the workaround
      workaroundFlags.triggerPrismaInitWorkaround = true;

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: templatesMock,
        installer: makeInstaller(),
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: { name: "next-app" as const, detected: true },
          language: { name: 'javascript' as const, detected: true },
          packageManager: 'npm',
          styling: { name: 'none', detected: false, version: null, configFile: null },
          capabilities: {
            hasTests: false,
            hasLinting: false,
            hasFormatter: false,
            hasCI: false,
            hasDocker: false
          },
          packageJson: {
            name: 'test-project',
            version: '1.0.0',
            private: true
          }
        },
        dryRun: false,
        force: false,
        nonInteractive: false,
      };

      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // Add next dependency to package.json for validation
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });

      const answers = {
        provider: "sqlite",
        helperPath: "lib2/prisma.ts",
      };

      await databaseGenerator.run(answers, context);

      // Reset the flag
      workaroundFlags.triggerPrismaInitWorkaround = false;

      // Expect that the workaround was triggered: command should be "npx" and args should be the original args
      // (which include --no-skills and custom output)
      expect(fs.executeCommand).toHaveBeenCalledTimes(5); // deps, deps, prisma init, prisma generate, prisma db push
      // The third call to executeCommand is the prisma init invocation
      const prismaInitCall = (fs.executeCommand as Mock).mock.calls[2];
      expect(prismaInitCall[0]).toBe("npx");
      expect(prismaInitCall[1]).toEqual([
        "prisma@7",
        "init",
        "--datasource-provider",
        "sqlite",
        "--no-skills",
        "--output",
        "../lib2/generated/prisma"
      ]);
    });

    test("install failure surfaces the normalized reason and the manager's own remediation", async () => {
      // Create a package.json with next dependency so that validation passes
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      // Simulate pnpm's hard policy error on the FIRST install batch: the
      // tree installs, the build scripts are skipped, exit 1.
      (fs.executeCommand as Mock).mockRejectedValueOnce({
        exitCode: 1,
        all: "ERR_PNPM_IGNORED_BUILDS  Ignored build scripts: @prisma/engines@^7.10.1, prisma@^7.10.1.",
        message: "Command failed with exit code 1",
      });

      const context = {
        logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
        fs: fsMock,
        templates: { render: vi.fn(realRender) },
        installer: makeInstaller(),
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: { name: "next-app" as const, detected: true },
          language: { name: 'javascript' as const, detected: true },
          packageManager: 'pnpm',
          styling: { name: 'none', detected: false, version: null, configFile: null },
          capabilities: { hasTests: false, hasLinting: false, hasFormatter: false, hasCI: false, hasDocker: false },
          packageJson: { name: 'test-project', version: '1.0.0', private: true },
        },
        dryRun: false,
        force: false,
        nonInteractive: true,
      };

      // The generator wraps the normalized failure: reason + output tail +
      // the manager's remediation hint, as ONE error the CLI formatter
      // renders. No silent swallowing, no raw stack dump.
      await expect(
        databaseGenerator.run({ provider: "sqlite" }, context),
      ).rejects.toThrow(/Build scripts blocked for: unknown/);
      // The install aborted before Prisma steps: init never ran.
      const calls = (fs.executeCommand as Mock).mock.calls;
      expect(
        calls.some((c: unknown[]) => Array.isArray(c[1]) && c[1][0] === "prisma@7"),
      ).toBe(false);
    });

    test("silently blocked builds on a successful install surface as a Clack note, then verification catches the missing binding", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      // npm exits 0 but warns: better-sqlite3's script was skipped — the
      // silent-drift hazard this pipeline exists to catch. The default fake
      // is overridden so NO binding lands on disk (the script was blocked),
      // while prisma init/generate still produce their artifacts.
      (fs.executeCommand as Mock).mockImplementation(
        async (command: string, args: string[]) => {
          if (command === "npm-mock" && args[0] === "install") {
            const isDev = args.includes("-D");
            if (isDev) {
              return { all: "added packages", stdout: "", stderr: "" };
            }
            return {
              all: [
                "added 22 packages",
                "npm warn install-scripts 2 packages had install scripts blocked",
                "npm warn install-scripts   better-sqlite3@12.6.0 (install: prebuild-install || node-gyp rebuild)",
              ].join("\n"),
              stdout: "",
              stderr: "",
            };
          }
          if (command === "npx" && args[1] === "init") {
            fsMockStore._files.set("prisma/schema.prisma", "schema");
            fsMockStore._files.set("prisma7.config.ts", "config");
            fsMockStore._files.set(".env", "DATABASE_URL=x");
            return { all: "init ok", stdout: "", stderr: "" };
          }
          if (command === "npx" && args[1] === "generate") {
            fsMockStore._files.set("lib/generated/prisma/client.ts", "// client");
            fsMockStore._directories.add("lib/generated/prisma");
            return { all: "generate ok", stdout: "", stderr: "" };
          }
          return { all: "", stdout: "", stderr: "" };
        },
      );

      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      const context = {
        logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
        fs: fsMock,
        templates: { render: vi.fn(realRender) },
        installer: makeInstaller(),
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: { name: "next-app" as const, detected: true },
          language: { name: 'javascript' as const, detected: true },
          packageManager: 'npm',
          styling: { name: 'none', detected: false, version: null, configFile: null },
          capabilities: { hasTests: false, hasLinting: false, hasFormatter: false, hasCI: false, hasDocker: false },
          packageJson: { name: 'test-project', version: '1.0.0', private: true },
        },
        dryRun: false,
        force: false,
      };

      // Two layers catch the hazard in order: the install surfaces the
      // blocked build as a Clack note (exit-0 scan)…
      const runPromise = databaseGenerator.run({ provider: "sqlite" }, context);
      // …and the run ultimately FAILS: verification detects the missing
      // native binding — "exit 0" never masquerades as "operational".
      await expect(runPromise).rejects.toThrow(
        /Build scripts blocked for: better-sqlite3/,
      );

      const blockedNote = (noteMock as Mock).mock.calls.find(
        (call: unknown[]) => String(call[1]).includes("Install scripts blocked"),
      );
      expect(blockedNote).toBeDefined();
      expect(String(blockedNote![0])).toContain("better-sqlite3");
      // The remediation message carries the per-manager commands.
      const verifyError = await runPromise.catch((e: Error) => e) as Error & { hints?: string[] };
      expect(verifyError.hints).toBeDefined();
      expect(verifyError.hints!.some((h) => h.includes("pnpm approve-builds"))).toBe(true);
    });

    test("prisma generate uses local binary via package manager exec", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // The generator now uses local Prisma binary via package manager exec:
      // npx prisma generate --no-hints (no version pin, no dlx).
      // No workaround needed since we bypass getCliCommand for generate.

      const context = {
        logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
        fs: fsMock,
        templates: { render: vi.fn(realRender) },
        installer: makeInstaller(),
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: { name: "next-app" as const, detected: true },
          language: { name: 'javascript' as const, detected: true },
          packageManager: 'npm',
          styling: { name: 'none', detected: false, version: null, configFile: null },
          capabilities: { hasTests: false, hasLinting: false, hasFormatter: false, hasCI: false, hasDocker: false },
          packageJson: { name: 'test-project', version: '1.0.0', private: true },
        },
        dryRun: false,
        force: false,
        nonInteractive: true,
      };

      await databaseGenerator.run({ provider: "postgresql" }, context);

      // The generate call uses local binary via npx.
      const calls = (fs.executeCommand as Mock).mock.calls;
      const generateCall = calls.find(
        (c: unknown[]) =>
          Array.isArray(c[1]) && c[1][0] === "prisma" && c[1][1] === "generate",
      );
      expect(generateCall).toBeDefined();
      expect(generateCall![0]).toBe("npx");
      expect(generateCall![1]).toEqual(["prisma", "generate", "--no-hints"]);
    });

    test("the plan's approval-only @prisma/engines entry is pre-approved but never installed", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // Clear only executeCommand mock call history (getCliCommand reinstalled in beforeEach)
      (fs.executeCommand as Mock).mockClear();

      const context = {
        logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
        fs: fsMock,
        templates: { render: vi.fn(realRender) },
        installer: makeInstaller(),
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: { name: "next-app" as const, detected: true },
          language: { name: 'javascript' as const, detected: true },
          packageManager: 'npm',
          styling: { name: 'none', detected: false, version: null, configFile: null },
          capabilities: { hasTests: false, hasLinting: false, hasFormatter: false, hasCI: false, hasDocker: false },
          packageJson: { name: 'test-project', version: '1.0.0', private: true }
        },
        dryRun: false,
        force: false
      };

      await databaseGenerator.run({ provider: "postgresql" }, context);

      // Installed specs never contain the bare transitive name…
      const calls = (fs.executeCommand as Mock).mock.calls;
      const installCalls = calls.filter(
        (c: unknown[]) => {
          const args = c[1] as string[];
          // Filter for dependency install calls (not lockfile sync)
          // prisma init/generate use "npx" command, not "npm-mock"
          return (
            c[0] === "npm-mock" &&
            args[0] === "install" &&
            !args.includes("--package-lock-only")
          );
        },
      );
      // The installer runs: dev install, regular install, and lockfile sync after each
      // (lockfile sync uses "npm" command, not "npm-mock", but filter defensively)
      expect(installCalls.length).toBe(2);
      const allSpecs = installCalls.flatMap((c: unknown[]) => c[1] as string[]);
      expect(allSpecs).not.toContain("@prisma/engines");
      // …but its npm approval WAS pre-written (allowScripts in package.json).
      // The npm approval writer goes through readJson/writeJson — real fs
      // functions in this mock (only the storage-backed methods are faked)
      // — so the written manifest lives on disk in the temp dir, not in the
      // mock store.
      const pkg = JSON.parse(
        String(await fs.readFile("package.json", { encoding: "utf8" })),
      );
      expect(pkg.allowScripts).toMatchObject({
        prisma: true,
        "@prisma/engines": true,
      });
    });

    test("seed selection pre-approves tsx's transitive esbuild build script (pnpm 11 strictDepBuilds)", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // Clear only executeCommand mock call history (getCliCommand reinstalled in beforeEach)
      (fs.executeCommand as Mock).mockClear();

      const context = {
        logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
        fs: fsMock,
        templates: { render: vi.fn(realRender) },
        installer: makeInstaller(),
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: { name: "next-app" as const, detected: true },
          language: { name: 'javascript' as const, detected: true },
          packageManager: 'npm',
          styling: { name: 'none' as const, detected: false, version: null, configFile: null },
          capabilities: { hasTests: false, hasLinting: false, hasFormatter: false, hasCI: false, hasDocker: false },
          packageJson: { name: 'test-project', version: '1.0.0', private: true }
        },
        dryRun: false,
        force: false
      };

      await databaseGenerator.run(
        { provider: "postgresql", databaseScripts: ["db:generate", "db:seed"], databaseUrl: "postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public" },
        context,
      );

      // tsx is installed as the seed runner…
      const calls = (fs.executeCommand as Mock).mock.calls;
      const installCalls = calls.filter(
        (c: unknown[]) =>
          c[0] === "npm-mock" && (c[1] as string[])[0] === "install",
      );
      const allSpecs = installCalls.flatMap((c: unknown[]) => c[1] as string[]);
      expect(allSpecs).toContain("tsx");
      // …its transitive esbuild is NEVER a direct spec (approval-only)…
      expect(allSpecs).not.toContain("esbuild");
      // …but esbuild's install script IS pre-approved: pnpm 11 fails the
      // whole install (strictDepBuilds on by default) when tsx pulls
      // esbuild with a blocked postinstall.
      const pkg = JSON.parse(
        String(await fs.readFile("package.json", { encoding: "utf8" })),
      );
      expect(pkg.allowScripts).toMatchObject({
        prisma: true,
        "@prisma/engines": true,
        esbuild: true,
      });
      expect(pkg.allowScripts["better-sqlite3"]).toBeUndefined();
    });
  });

  describe("Prisma agent skills decision (DXG-owned)", () => {
    const makeContext = (overrides: Record<string, unknown> = {}) => ({
      logger: {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      },
      fs: fsMock,
      templates: {
        // Real renderer semantics (delegates to @dxgjs/templates render).
        render: vi.fn(realRender),
      },
      // The seam prepareContext builds in production; tests bind it to the
      // npm agent + the mocked fs (see makeInstaller).
      installer: makeInstaller(),
      awareness: {
        projectRoot: ".",
        workspaceRoot: ".",
        framework: { name: "unknown" as const, detected: false },
        language: { name: "javascript" as const, detected: true },
        packageManager: "npm",
        styling: {
          name: "none",
          detected: false,
          version: null,
          configFile: null,
        },
        capabilities: {
          hasTests: false,
          hasLinting: false,
          hasFormatter: false,
          hasCI: false,
          hasDocker: false,
        },
        packageJson: { name: "test-project", version: "1.0.0", private: true },
      },
      dryRun: false,
      force: false,
      ...overrides,
    });

    /**
     * The prisma init call is now the third-to-last executeCommand call:
     * install (dev), install (deps), prisma init, prisma generate, prisma db push
     * (5 calls total). Find it by looking for the "prisma@7" and "init" args.
     */
    function getPrismaInitArgs(): string[] {
      const calls = (fs.executeCommand as Mock).mock.calls;
      expect(calls.length).toBeGreaterThanOrEqual(4);
      // Find the call that contains "prisma@7" and "init"
      const initCall = calls.find((call) =>
        Array.isArray(call[1]) &&
        call[1].includes("prisma@7") &&
        call[1].includes("init")
      );
      expect(initCall, "prisma init call not found").toBeDefined();
      return initCall![1] as string[];
    }

    test("user selects No → prisma init receives --no-skills", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      await databaseGenerator.run(
        { provider: "postgresql", installPrismaSkills: false },
        makeContext(),
      );

      // Exact contract: --no-skills sits between the provider and --output.
      expect(getPrismaInitArgs()).toEqual([
        "prisma@7",
        "init",
        "--datasource-provider",
        "postgresql",
        "--no-skills",
        "--output",
        "../lib/generated/prisma",
      ]);
    });

    test("user selects Yes → invoked without --no-skills and never interactive", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      await databaseGenerator.run(
        { provider: "sqlite", installPrismaSkills: true },
        makeContext(),
      );

      // prisma@7 installs agent skills UNCONDITIONALLY and
      // non-interactively when --no-skills is omitted (verified in the CLI
      // source: no prompt/TTY check on that path) — so Prisma can never ask
      // the question DXG already asked.
      expect(getPrismaInitArgs()).toEqual([
        "prisma@7",
        "init",
        "--datasource-provider",
        "sqlite",
        "--output",
        "../lib/generated/prisma",
      ]);
    });

    test("defaults to No (non-interactive) without asking Prisma", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      await databaseGenerator.run(
        { provider: "sqlite" },
        makeContext({ nonInteractive: true }),
      );

      // DXG did not ask, and Prisma must not be left to ask either: the
      // explicit --no-skills contract applies.
      expect(unifiedPromptsAskMock).not.toHaveBeenCalled();
      expect(getPrismaInitArgs()).toContain("--no-skills");
    });

    test("dry-run plans the chosen contract and never executes", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      await databaseGenerator.run(
        { provider: "sqlite", installPrismaSkills: false },
        makeContext({ dryRun: true }),
      );

      // In dry-run mode, both Operation Summary and Next Steps are produced (matching auth generator).
      // Outro is rendered via outro().
      const noteCalls = (noteMock as Mock).mock.calls;
      expect(noteCalls.length).toBe(2);
      const summary = String(noteCalls[0][0]);
      expect(summary).toContain("--no-skills");
      expect(fs.executeCommand).not.toHaveBeenCalled();

      (noteMock as Mock).mockClear();

      await databaseGenerator.run(
        { provider: "sqlite", installPrismaSkills: true },
        makeContext({ dryRun: true }),
      );
      const noteCallsYes = (noteMock as Mock).mock.calls;
      expect(noteCallsYes.length).toBe(2);
      const summaryYes = String(noteCallsYes[0][0]);
      expect(summaryYes).toContain("--datasource-provider sqlite");
      expect(summaryYes).not.toContain("--no-skills");
      expect(fs.executeCommand).not.toHaveBeenCalled();
    });

    test("PlanetScale keeps the mysql mapping regardless of the skills choice", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      await databaseGenerator.run(
        { provider: "planetscale", installPrismaSkills: true, databaseUrl: "mysql://USER:PASSWORD@HOST:3306/DATABASE" },
        makeContext(),
      );
      let args = getPrismaInitArgs();
      expect(args[args.indexOf("--datasource-provider") + 1]).toBe("mysql");
      expect(args).not.toContain("--no-skills");

      // State-aware second run: reset the Prisma artifacts the first run
      // created so init executes again (a same-state re-run now SKIPS init —
      // idempotence). The mapping assertion must hold on a FRESH init too.
      for (const p of [
        "prisma/schema.prisma",
        "prisma7.config.ts",
        ".env",
        "lib/generated/prisma/client.ts",
      ]) {
        fsMockStore._files.delete(p);
      }
      fsMockStore._directories.delete("prisma");
      (fs.executeCommand as Mock).mockClear();

      await databaseGenerator.run(
        { provider: "planetscale", installPrismaSkills: false },
        makeContext(),
      );
      args = getPrismaInitArgs();
      expect(args[args.indexOf("--datasource-provider") + 1]).toBe("mysql");
      expect(args).toContain("--no-skills");
    });

    test("asks the DXG skills question right after the provider selection", async () => {
      await fs.writeFile("package.json", '{"devDependencies":{}}', {
        encoding: "utf8",
      });
      // First call: provider (ask)
      // Second call: configureDatabaseUrl (confirm) - uses UnifiedPrompts.confirm()
      // Third call: databaseUrl (ask) - user said yes to configure
      // Fourth call: skills, databaseScripts (ask)
      // Fifth call: helperPath (ask)
      unifiedPromptsAskMock
        .mockResolvedValueOnce({
          provider: "postgresql",
        })
        .mockResolvedValueOnce({
          databaseUrl: "postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public",
        })
        .mockResolvedValueOnce({
          installPrismaSkills: false,
          databaseScripts: "recommended",
        })
        .mockResolvedValueOnce({
          helperPath: "lib/prisma.ts",
        });
      // configureDatabaseUrl (confirm) - uses UnifiedPrompts.confirm()
      unifiedPromptsConfirmMock.mockResolvedValueOnce(true);

      // Ensure package.json and app/ directory exist for validateProjectContext
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', { encoding: "utf8" });
      fsMockStore._directories.add("app");

      await databaseGenerator.run({ orm: "prisma" }, makeContext());

      // First prompt call: provider (ask)
      const firstCallQuestions = unifiedPromptsAskMock.mock.calls[0][0] as Array<{
        name: string;
        type: string;
        message: string;
        default?: unknown;
      }>;
      expect(firstCallQuestions.map((q) => q.name)).toEqual(["provider"]);

      // Second prompt call: configureDatabaseUrl (confirm) - uses confirm mock
      expect(unifiedPromptsConfirmMock).toHaveBeenCalledTimes(1);
      const confirmCall = unifiedPromptsConfirmMock.mock.calls[0];
      expect(confirmCall[0]).toBe("Would you like to configure a database connection URL?");
      expect(confirmCall[1]).toBe(false);

      // Third prompt call: databaseUrl (ask)
      const secondCallQuestions = unifiedPromptsAskMock.mock.calls[1][0] as Array<{
        name: string;
        type: string;
        message: string;
        default?: unknown;
      }>;
      expect(secondCallQuestions.map((q) => q.name)).toEqual(["databaseUrl"]);
      // databaseUrl is now the first question (text type)
      expect(secondCallQuestions[0].type).toBe("text");
      // The generator appends format hint to the message
      expect(secondCallQuestions[0].message).toContain("What is your database connection URL (DATABASE_URL)?");

      // Fourth prompt call: skills, databaseScripts (ask)
      const thirdCallQuestions = unifiedPromptsAskMock.mock.calls[2][0] as Array<{
        name: string;
        type: string;
        message: string;
        default?: unknown;
      }>;
      expect(thirdCallQuestions.map((q) => q.name)).toEqual([
        "installPrismaSkills",
        "databaseScripts",
      ]);
      // installPrismaSkills is the first question (confirm type)
      expect(thirdCallQuestions[0].type).toBe("confirm");
      expect(thirdCallQuestions[0].message).toBe("Would you like to install Prisma agent skills?");
      expect(thirdCallQuestions[0].default).toBe(false);
      // The database scripts phase question follows the skills question.
      expect(thirdCallQuestions[1].type).toBe("select");
      expect(thirdCallQuestions[1].default).toBe("recommended");

      // Fifth prompt call: helperPath (ask) - this is the 4th ask call (index 3)
      const fourthCallQuestions = unifiedPromptsAskMock.mock.calls[3][0] as Array<{
        name: string;
        type: string;
        message: string;
        default?: unknown;
      }>;
      expect(fourthCallQuestions.map((q) => q.name)).toEqual(["helperPath"]);
      expect(fourthCallQuestions[0].type).toBe("text");
      expect(fourthCallQuestions[0].default).toBe("lib/prisma.ts");

      // The "No" answer flows through to the Prisma arguments.
      expect(getPrismaInitArgs()).toContain("--no-skills");
    });

    test("asks only the skills question when the provider comes from the CLI", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // First call: skills, databaseScripts (provider and databaseUrl already provided)
      // Second call: helperPath
      unifiedPromptsAskMock
        .mockResolvedValueOnce({
          installPrismaSkills: true,
          databaseScripts: "recommended",
        })
        .mockResolvedValueOnce({
          helperPath: "lib/prisma.ts",
        });

      await databaseGenerator.run({ orm: "prisma", provider: "sqlite", databaseUrl: "file:./dev.db" }, makeContext());

      // First prompt call: skills, databaseScripts (provider and databaseUrl already provided)
      const firstCallQuestions = unifiedPromptsAskMock.mock.calls[0][0] as Array<{
        name: string;
        type: string;
        message: string;
        default?: unknown;
      }>;
      expect(firstCallQuestions.map((q) => q.name)).toEqual([
        "installPrismaSkills",
        "databaseScripts",
      ]);

      // Second prompt call: helperPath
      const secondCallQuestions = unifiedPromptsAskMock.mock.calls[1][0] as Array<{
        name: string;
        type: string;
        message: string;
        default?: unknown;
      }>;
      expect(secondCallQuestions.map((q) => q.name)).toEqual(["helperPath"]);
      expect(secondCallQuestions[0].type).toBe("text");
      expect(secondCallQuestions[0].default).toBe("lib/prisma.ts");

      // "Yes" → no --no-skills flag (Prisma installs skills non-interactively).
      expect(getPrismaInitArgs()).not.toContain("--no-skills");
    });
  });

  describe("dry-run mode", () => {
    test("should handle dry-run mode correctly", async () => {
      // Create a package.json so that validation passes
      await fs.writeFile("package.json", '{"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Clear mock call histories for setup calls (getCliCommand reinstalled in beforeEach)
      (fs.executeCommand as Mock).mockClear();
      (fs.writeFile as Mock).mockClear();

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const templatesMock = {
        // Real renderer semantics (delegates to @dxgjs/templates render).
        render: vi.fn(realRender),
      };

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: templatesMock,
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: {
            name: 'unknown' as const,
            detected: false
          },
          language: {
            name: 'javascript' as const,
            detected: true
          },
          packageManager: 'npm',
          styling: {
            name: 'none',
            detected: false,
            version: null,
            configFile: null
          },
          capabilities: {
            hasTests: false,
            hasLinting: false,
            hasFormatter: false,
            hasCI: false,
            hasDocker: false
          },
          packageJson: {
            name: 'test-project',
            version: '1.0.0',
            private: true
          }
        } as ProjectAwareness,
        dryRun: true, // Dry run mode
        force: false,
      };

      // Ensure package.json and app/ directory exist for validateProjectContext
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"}}', { encoding: "utf8" });
      fsMockStore._directories.add("app");
      // Clear mock calls from setup
      (fs.writeFile as Mock).mockClear();
      (fs.pathExists as Mock).mockClear();
      (fs.readFile as Mock).mockClear();

      const answers = {
        provider: "sqlite",
      };

      await expect(
        databaseGenerator.run(answers, context),
      ).resolves.not.toThrow();

      // In dry-run mode, fs.writeFile should NOT be called for any files
      expect(fs.writeFile).not.toHaveBeenCalled();

      // But pathExists should still be called to check for package.json
      expect(fs.pathExists).toHaveBeenCalledWith("package.json");

      // And readFile should be called for package.json and template
      expect(fs.readFile).toHaveBeenCalledWith("package.json", {
        encoding: "utf8",
      });
      expect(fs.readFile).toHaveBeenCalledWith(
        expect.stringContaining("prisma-client-lib-sqlite.tmpl"),
        { encoding: "utf8" },
      );

      // Verify that executeCommand was NOT called for prisma init or prisma generate
      expect(fs.executeCommand).not.toHaveBeenCalled();
    });

    test("should handle dry-run mode correctly with custom helper path", async () => {
      // Create a package.json so that validation passes
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // Clear mock call histories for setup calls (getCliCommand reinstalled in beforeEach)
      (fs.executeCommand as Mock).mockClear();
      (fs.writeFile as Mock).mockClear();

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const templatesMock = {
        // Real renderer semantics (delegates to @dxgjs/templates render).
        render: vi.fn(realRender),
      };

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: templatesMock,
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: {
            name: 'unknown' as const,
            detected: false
          },
          language: {
            name: 'javascript' as const,
            detected: true
          },
          packageManager: 'npm',
          styling: {
            name: 'none',
            detected: false,
            version: null,
            configFile: null
          },
          capabilities: {
            hasTests: false,
            hasLinting: false,
            hasFormatter: false,
            hasCI: false,
            hasDocker: false
          },
          packageJson: {
            name: 'test-project',
            version: '1.0.0',
            private: true
          }
        } as ProjectAwareness,
        dryRun: true, // Dry run mode
        force: false,
      };

      const answers = {
        provider: "sqlite",
        helperPath: "lib2/prisma.ts",
      };

      await expect(
        databaseGenerator.run(answers, context),
      ).resolves.not.toThrow();

      // In dry-run mode, fs.writeFile should NOT be called for any files
      expect(fs.writeFile).not.toHaveBeenCalled();

      // But pathExists should still be called to check for package.json
      expect(fs.pathExists).toHaveBeenCalledWith("package.json");

      // And readFile should be called for package.json and template
      expect(fs.readFile).toHaveBeenCalledWith("package.json", {
        encoding: "utf8",
      });
      expect(fs.readFile).toHaveBeenCalledWith(
        expect.stringContaining("prisma-client-lib-sqlite.tmpl"),
        { encoding: "utf8" },
      );

      // Verify that executeCommand was NOT called for prisma init or prisma generate
      expect(fs.executeCommand).not.toHaveBeenCalled();
    });
  });

  describe("non-interactive mode", () => {
    test("should fail in non-interactive mode when provider is missing", async () => {
      // Create a package.json so that validation passes
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const templatesMock = {
        // Real renderer semantics (delegates to @dxgjs/templates render).
        render: vi.fn(realRender),
      };

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: templatesMock,
        awareness: {
          projectRoot: '.',
          workspaceRoot: '.',
          framework: { name: "next-app" as const, detected: true },
          language: { name: 'javascript' as const, detected: false },
          packageManager: 'npm',
          styling: { name: 'none', detected: false, version: null, configFile: null },
          capabilities: { hasTests: false, hasLinting: false, hasFormatter: false, hasCI: false, hasDocker: false },
          packageJson: { name: 'test-project', private: true },
        },
        dryRun: true,
        nonInteractive: true,
        force: false,
      };

      const answers = {}; // No provider specified

      await expect(databaseGenerator.run(answers, context)).rejects.toThrow(
        "Missing required values in non-interactive mode: provider"
      );
    });
  });

  describe("regression: helper path initialValue", () => {
    test("helperPath prompt includes initialValue equal to DEFAULT_HELPER_PATH", () => {
      const prompts = databaseGenerator.prompts;
      const helperPathPrompt = prompts.find((p) => p.name === "helperPath");
      expect(helperPathPrompt).toBeDefined();
      expect(helperPathPrompt!.type).toBe("text");
      expect(helperPathPrompt!.initialValue).toBe("lib/prisma.ts");
      expect(helperPathPrompt!.default).toBe("lib/prisma.ts");
    });
  });

  describe("regression: subprocess output suppression", () => {
    test("successful prisma init does not leak child-process output to terminal", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // Clear only executeCommand mock call history (getCliCommand reinstalled in beforeEach)
      (fs.executeCommand as Mock).mockClear();

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: { render: vi.fn(realRender) },
        installer: makeInstaller(),
        awareness: {
          projectRoot: ".",
          workspaceRoot: ".",
          framework: { name: "next-app" as const, detected: true },
          language: { name: "javascript" as const, detected: true },
          packageManager: "npm",
          styling: { name: "none", detected: false, version: null, configFile: null },
          capabilities: {
            hasTests: false,
            hasLinting: false,
            hasFormatter: false,
            hasCI: false,
            hasDocker: false,
          },
          packageJson: { name: "test-project", version: "1.0.0", private: true },
        },
        dryRun: false,
        force: false,
      };

      // Execute the generator with helperPath and databaseUrl to match the plan's generatorOutput
      await databaseGenerator.run({ provider: "sqlite", helperPath: "lib/prisma.ts", databaseUrl: "file:./dev.db" }, context);

      // Verify that executeCommand was called with stdio: "pipe" for prisma init
      // The third call is prisma init (after two install calls)
      const initCall = (fs.executeCommand as Mock).mock.calls[2];
      expect(initCall).toBeDefined();
      expect(initCall[0]).toBe("npx");
      const initOptions = initCall[2];
      expect(initOptions).toBeDefined();
      expect(initOptions.stdio).toBe("pipe");
    });

    test("successful prisma generate does not leak child-process output to terminal", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: { render: vi.fn(realRender) },
        installer: makeInstaller(),
        awareness: {
          projectRoot: ".",
          workspaceRoot: ".",
          framework: { name: "next-app" as const, detected: true },
          language: { name: "javascript" as const, detected: true },
          packageManager: "npm",
          styling: { name: "none", detected: false, version: null, configFile: null },
          capabilities: {
            hasTests: false,
            hasLinting: false,
            hasFormatter: false,
            hasCI: false,
            hasDocker: false,
          },
          packageJson: { name: "test-project", version: "1.0.0", private: true },
        },
        dryRun: false,
        force: false,
      };

      // Execute the generator with helperPath and databaseUrl to match the plan's generatorOutput
      await databaseGenerator.run({ provider: "sqlite", helperPath: "lib/prisma.ts", databaseUrl: "file:./dev.db" }, context);

      // Verify that executeCommand was called with stdio: "pipe" for prisma generate
      // Find the generate call by args (call order may vary due to lockfile sync)
      const calls = (fs.executeCommand as Mock).mock.calls;
      const generateCall = calls.find(
        (c: unknown[]) => c[0] === "npx" && (c[1] as string[]).includes("generate"),
      );
      expect(generateCall).toBeDefined();
      expect(generateCall![0]).toBe("npx");
      const generateOptions = generateCall![2];
      expect(generateOptions).toBeDefined();
      expect(generateOptions.stdio).toBe("pipe");
    });

    test("failing subprocess produces actionable error with captured diagnostics", async () => {
      await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
        encoding: "utf8",
      });
      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add("app");
      // Clear only executeCommand mock, not getCliCommand (reinstalled in beforeEach)
      (fs.executeCommand as Mock).mockClear();

      // Make prisma init fail with captured output
      (fs.executeCommand as Mock).mockImplementation(
        async (command: string, args: string[]) => {
          if (command === "npm-mock" && args[0] === "install") {
            return { all: "added packages", stdout: "", stderr: "" };
          }
          if (command === "npx" && args.some((a: string) => a === "init")) {
            // Simulate a failed prisma init with output
            const error = new Error("prisma init failed") as Error & {
              stdout: string;
              stderr: string;
            };
            error.stdout = "Error: Prisma schema validation failed\n  → datasource \"db\": URL must not be empty";
            error.stderr = "prisma init error output";
            throw error;
          }
          if (command === "npx" && args.some((a: string) => a === "generate")) {
            // Create the client file so verifyDatabase passes if we reach it
            fsMockStore._directories.add("lib/generated/prisma");
            fsMockStore._files.set(
              "lib/generated/prisma/client.ts",
              "// generated prisma client\n",
            );
            return { all: "prisma generate ok", stdout: "", stderr: "" };
          }
          return { all: "", stdout: "", stderr: "" };
        },
      );

      const mockLogger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
      };

      const context = {
        logger: mockLogger,
        fs: fsMock,
        templates: { render: vi.fn(realRender) },
        installer: makeInstaller(),
        awareness: {
          projectRoot: ".",
          workspaceRoot: ".",
          framework: { name: "next-app" as const, detected: true },
          language: { name: "javascript" as const, detected: true },
          packageManager: "npm",
          styling: { name: "none", detected: false, version: null, configFile: null },
          capabilities: {
            hasTests: false,
            hasLinting: false,
            hasFormatter: false,
            hasCI: false,
            hasDocker: false,
          },
          packageJson: { name: "test-project", version: "1.0.0", private: true },
        },
        dryRun: false,
        force: false,
      };

      // The generator fails at prisma init with captured output.
      // The error should include the captured stdout/stderr from the failed init.
      await expect(
        databaseGenerator.run({ provider: "sqlite", helperPath: "lib/prisma.ts", databaseUrl: "file:./dev.db" }, context),
      ).rejects.toThrow(/Captured output:/);
    });
  });
});

describe("parseDatabaseUrl", () => {
  let parseDatabaseUrl: (providerKey: string, databaseUrl: string) => {
    host?: string;
    user?: string;
    password?: string;
    database?: string;
    port?: string;
  } | null;

  beforeAll(async () => {
    const mod = await import("./index");
    parseDatabaseUrl = mod.parseDatabaseUrl;
  });

  describe("mysql", () => {
    test("parses standard mysql URL with user, password, host, port, database", () => {
      const result = parseDatabaseUrl("mysql", "mysql://user:pass@localhost:3306/mydb");
      expect(result).toEqual({
        host: "localhost",
        user: "user",
        password: "pass",
        database: "mydb",
        port: "3306",
      });
    });

    test("parses mysql URL with default port", () => {
      const result = parseDatabaseUrl("mysql", "mysql://user:pass@localhost/mydb");
      expect(result).toEqual({
        host: "localhost",
        user: "user",
        password: "pass",
        database: "mydb",
        port: "3306",
      });
    });

    test("parses mysql placeholder URL", () => {
      const result = parseDatabaseUrl("mysql", "mysql://USER:PASSWORD@HOST:3306/DATABASE");
      expect(result).toEqual({
        host: "HOST",
        user: "USER",
        password: "PASSWORD",
        database: "DATABASE",
        port: "3306",
      });
    });
  });

  describe("sqlserver", () => {
    test("parses standard sqlserver URL with host, port, database, user, password", () => {
      const result = parseDatabaseUrl("sqlserver", "sqlserver://localhost:1433;database=mydb;user=SA;password=secret;encrypt=true");
      expect(result).toEqual({
        host: "localhost",
        user: "SA",
        password: "secret",
        database: "mydb",
        port: "1433",
      });
    });

    test("parses sqlserver placeholder URL", () => {
      const result = parseDatabaseUrl("sqlserver", "sqlserver://HOST:1433;database=DATABASE;user=USER;password=PASSWORD;encrypt=true");
      expect(result).toEqual({
        host: "HOST",
        user: "USER",
        password: "PASSWORD",
        database: "DATABASE",
        port: "1433",
      });
    });

    test("parses sqlserver URL with custom port", () => {
      const result = parseDatabaseUrl("sqlserver", "sqlserver://myserver:54321;database=testdb;user=admin;password=pwd;encrypt=false");
      expect(result).toEqual({
        host: "myserver",
        user: "admin",
        password: "pwd",
        database: "testdb",
        port: "54321",
      });
    });

    test("parses sqlserver URL with missing optional params", () => {
      const result = parseDatabaseUrl("sqlserver", "sqlserver://localhost:1433;database=mydb");
      expect(result).toEqual({
        host: "localhost",
        user: undefined,
        password: undefined,
        database: "mydb",
        port: "1433",
      });
    });
  });
});
