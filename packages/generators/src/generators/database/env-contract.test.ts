/**
 * Environment contract regression tests (audit families H):
 *
 *   H-1: the generated lib/prisma.ts helper must fail LOUDLY at import
 *        time when DATABASE_URL is missing. The historical template
 *        interpolated it — `` `${process.env.DATABASE_URL}` `` — so a
 *        missing variable became the literal string "undefined", which
 *        driver adapters accept silently (live-proven 2026-10-11: the
 *        better-sqlite3 adapter constructs without error on
 *        url="undefined") and only surfaces, confusingly, at first use.
 *        The guard tests ABSENCE (undefined), not emptiness.
 *
 *   H-2: a .env that DXG itself created or appended must be gitignored.
 *        `prisma init` warns about it ("Don't forget to add .env in it
 *        to not commit any private information" — live-captured in the
 *        audit reference run) but never acts. DXG owns the DATABASE_URL
 *        declaration, so DXG closes the loop — additively, byte-
 *        preserving, and ONLY when it actually wrote the line: a
 *        user-owned .env that already had DATABASE_URL is left alone,
 *        and so is a .gitignore that already covers .env (including an
 *        explicit `!.env` negation — a deliberate user choice).
 *
 *   H-3: in non-interactive mode, server providers do not write a default
 *        DATABASE_URL to .env (user configures manually). In interactive
 *        mode, an opt-in confirm prompt asks if they want to configure
 *        the connection URL now (default: No). If yes, a template is
 *        pre-filled; if no, DATABASE_URL is left for manual .env setup.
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
import type { DatabaseInspection, PrismaVersionClass } from "@dxgjs/database-meta";
import { planDatabase } from "./index";

type PackageJson = ProjectAwareness["packageJson"];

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

vi.mock("@dxgjs/fs", async () => {
  const actual = await vi.importActual<typeof import("@dxgjs/fs")>("@dxgjs/fs");
  // Same in-memory store contract as package-manifest.test.ts: the store is
  // captured in closures because several call sites invoke the fakes bare.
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
    open: vi.fn().mockImplementation(
      async (filePath: string, _flags: string, _mode?: number) => {
        void _flags;
        void _mode;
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
          if (
            packages.some(
              (spec: string) =>
                spec === "better-sqlite3" || spec.startsWith("better-sqlite3@"),
            )
          ) {
            _files.set(
              "node_modules/better-sqlite3/build/Release/better_sqlite3.node",
              "<binary>",
            );
          }
        }
        if (
          command === "npx" &&
          args[0]?.startsWith("prisma") &&
          args[1] === "init" &&
          !_files.has("prisma/schema.prisma")
        ) {
          _files.set(
            "prisma/schema.prisma",
            "generator client {\n  output = \"../lib/generated/prisma\"\n}\n",
          );
          _directories.add("prisma");
        }
        if (
          command === "npx" &&
          args[0]?.startsWith("prisma") &&
          args[1] === "generate"
        ) {
          _files.set(
            "lib/generated/prisma/client.ts",
            "// generated prisma client\n",
          );
          _directories.add("lib/generated/prisma");
          return { all: "prisma generate ok", stdout: "", stderr: "" };
        }
        // Simulate `prisma db push` (creates database tables from schema)
        if (
          command === "npx" &&
          args[0]?.startsWith("prisma") &&
          args[1] === "db" &&
          args[2] === "push"
        ) {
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

let databaseGenerator: Generator;

beforeAll(async () => {
  const indexModule = await import("./index");
  databaseGenerator = indexModule.default;
});

const fsMockStore = fs as unknown as {
  _files: Map<string, string>;
  _directories: Set<string>;
};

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
    typescript: "^5",
  },
};

async function seedProject(manifest: unknown = MY_APP_PACKAGE_JSON) {
  await fs.writeFile("package.json", JSON.stringify(manifest, null, 2), "utf8");
  // Ensure Next.js App Router structure exists for validateProjectContext
  fsMockStore._directories.add("app");
}

function makeContext(
  manifest: unknown = MY_APP_PACKAGE_JSON,
  overrides: Record<string, unknown> = {},
) {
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
      framework: { name: "next-app" as const, detected: true },
      language: { name: "typescript" as const, detected: true },
      packageManager: "pnpm",
      styling: {
        name: "tailwindcss" as const,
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

/** The single Operation Summary of the latest run (see package-manifest.test.ts). */
function operationSummary(runs = 1): string {
  const summaryNotes = notes();
  // Each run now produces 2 notes: Operation Summary + Next Steps
  expect(summaryNotes.length).toBe(runs * 2);
  // The Operation Summary is the first note of each pair (index 0, 2, 4...)
  return summaryNotes[(runs - 1) * 2];
}

const ANSWERS = {
  installPrismaSkills: false,
  databaseScripts: "recommended",
  helperPath: "lib/prisma.ts",
};

describe("environment contract (DATABASE_URL guard + .env gitignore)", () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = path.join(
      os.tmpdir(),
      `dxg-env-contract-${Date.now()}-${Math.random()
        .toString(36)
        .substring(2, 15)}`,
    );
    fs.mkdirSync(tempDir, { recursive: true });
    process.chdir(tempDir);
    vi.clearAllMocks();
    fsMockStore._files.clear();
    fsMockStore._directories.clear();
    await seedProject();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  describe("H-1: the helper fails loudly when DATABASE_URL is missing", () => {
    // Every provider on the "connectionString" instantiation pattern
    // (providerData.instantiationPattern) reads DATABASE_URL — the
    // individualParams providers (mysql, sqlserver) use other vars and
    // are out of scope for this contract.
    test.each(["sqlite", "postgresql", "cockroachdb", "planetscale", "prismapostgres"])(
      "%s helper guards instead of coercing the literal string \"undefined\"",
      async (provider) => {
        await databaseGenerator.run({ ...ANSWERS, provider }, makeContext());

        const helper = fsMockStore._files.get("lib/prisma.ts");
        expect(helper).toBeDefined();
        // The silent coercion is gone: no template-literal interpolation
        // of a possibly-undefined env var into the connection string.
        expect(helper).not.toMatch(/\$\{process\.env\.DATABASE_URL\}/);
        expect(helper).not.toMatch(/url: process\.env\.DATABASE_URL/);
        // Direct, guarded read instead...
        expect(helper).toContain(
          "const connectionString = process.env.DATABASE_URL;",
        );
        expect(helper).toMatch(/if \(connectionString === undefined\)\s*\{/);
        expect(helper).not.toMatch(/if \(!connectionString\)/);
        // ...that throws a message naming the missing variable.
        expect(helper).toMatch(/throw new Error\(/);
        expect(helper).toContain("DATABASE_URL is not set");
      },
    );
  });

  describe("H-2: a .env DXG writes is gitignored", () => {
    test("DXG-created .env gets .gitignore coverage (created when absent)", async () => {
      // Fresh project: neither .env nor .gitignore exists.
      expect(fsMockStore._files.has(".env")).toBe(false);

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const gitignore = fsMockStore._files.get(".gitignore");
      expect(gitignore).toBeDefined();
      expect(gitignore).toMatch(/(^|\n)\.env(\r?\n|$)/);
      expect(operationSummary()).toContain(".gitignore");
    });

    test("an existing .gitignore is appended byte-preservingly", async () => {
      const existing = "node_modules/\n\n# custom section\n";
      await fs.writeFile(".gitignore", existing, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const gitignore = fsMockStore._files.get(".gitignore");
      // Original bytes first, untouched; the .env line appended after.
      expect(gitignore).toBe(`${existing}.env\n`);
    });

    test.each([".env", ".env*", "*.env"])(
      "a .gitignore already covering .env (%s) is left untouched",
      async (spelling) => {
        const existing = `node_modules/\n${spelling}\n`;
        await fs.writeFile(".gitignore", existing, "utf8");

        await databaseGenerator.run(
          { ...ANSWERS, provider: "postgresql" },
          makeContext(),
        );

        expect(fsMockStore._files.get(".gitignore")).toBe(existing);
      },
    );

    test('".env.*" should provoke an append (".env" added after the line)', async () => {
      const existing = "node_modules/\n.env.*\n";
      await fs.writeFile(".gitignore", existing, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      expect(fsMockStore._files.get(".gitignore")).toBe("node_modules/\n.env.*\n.env\n");
    });

    test('"  .env" (leading space) should provoke an append (".env" added after the line)', async () => {
      const existing = "node_modules/\n  .env\n";
      await fs.writeFile(".gitignore", existing, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      expect(fsMockStore._files.get(".gitignore")).toBe("node_modules/\n  .env\n.env\n");
    });

    test('".env " (trailing space) should be left intact (already covered)', async () => {
      const existing = "node_modules/\n.env \n";
      await fs.writeFile(".gitignore", existing, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      expect(fsMockStore._files.get(".gitignore")).toBe(existing);
    });

    test("an explicit !.env negation is respected (user tracks .env deliberately)", async () => {
      const existing = "node_modules/\n!.env\n";
      await fs.writeFile(".gitignore", existing, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      expect(fsMockStore._files.get(".gitignore")).toBe(existing);
    });

    test("rerun after DATABASE_URL landed: .gitignore is not touched again", async () => {
      const context = makeContext();
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        context,
      );
      const afterFirstRun = fsMockStore._files.get(".gitignore");

      await databaseGenerator.run({ ...ANSWERS, provider: "postgresql" }, context);

      // Byte-stable across reruns: the second run finds DATABASE_URL
      // already declared and never re-enters the .env/.gitignore path.
      expect(fsMockStore._files.get(".gitignore")).toBe(afterFirstRun);
      const lines = (fsMockStore._files.get(".gitignore") ?? "").split("\n");
      expect(lines.filter((l) => l.trim() === ".env")).toHaveLength(1);
    });

    test("a user-owned .env that already declares DATABASE_URL touches neither file", async () => {
      const userEnv = "# my secrets\nDATABASE_URL=postgresql://user:pw@localhost:5432/db\n";
      await fs.writeFile(".env", userEnv, "utf8");
      expect(fsMockStore._files.has(".gitignore")).toBe(false);

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      // DXG did not write .env this run → .gitignore is none of its
      // business either (the user owns the hygiene decision here).
      expect(fsMockStore._files.get(".env")).toBe(userEnv);
      expect(fsMockStore._files.has(".gitignore")).toBe(false);
    });
  });
});

describe("security/secret leakage prevention", () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = path.join(
      os.tmpdir(),
      `dxg-secret-leakage-${Date.now()}-${Math.random()
        .toString(36)
        .substring(2, 15)}`,
    );
    fs.mkdirSync(tempDir, { recursive: true });
    process.chdir(tempDir);
    vi.clearAllMocks();
    fsMockStore._files.clear();
    fsMockStore._directories.clear();
    await seedProject();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  describe(".gitignore coverage and git status", () => {
    test("fresh run creates .gitignore with .env entry when neither exists", async () => {
      // Precondition: neither .env nor .gitignore exists
      expect(fsMockStore._files.has(".env")).toBe(false);
      expect(fsMockStore._files.has(".gitignore")).toBe(false);

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      // Verify .gitignore was created and contains .env
      const gitignore = fsMockStore._files.get(".gitignore");
      expect(gitignore).toBeDefined();
      expect(gitignore).toMatch(/(^|\n)\.env(\r?\n|$)/);
    });

    test("fresh run appends .env to existing .gitignore", async () => {
      const existingGitignore = "node_modules/\ndist/\n";
      await fs.writeFile(".gitignore", existingGitignore, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const gitignore = fsMockStore._files.get(".gitignore");
      expect(gitignore).toBe(`${existingGitignore}.env\n`);
    });

    test("git status would show .env as ignored (simulated via .gitignore content)", async () => {
      // Provide explicit databaseUrl so .env gets a DATABASE_URL line
      await databaseGenerator.run(
        {
          ...ANSWERS,
          provider: "postgresql",
          databaseUrl: "postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public",
        },
        makeContext(),
      );

      const gitignore = fsMockStore._files.get(".gitignore") ?? "";
      const lines = gitignore.split(/\r?\n/).map((l) => l.trimEnd());
      const hasEnvIgnore = lines.some((line) =>
        [".env", ".env*", "*.env"].includes(line),
      );
      expect(hasEnvIgnore).toBe(true);

      // The .env file should exist (written by DXG) with DATABASE_URL
      const envContent = fsMockStore._files.get(".env");
      expect(envContent).toBeDefined();
      expect(envContent).toContain("DATABASE_URL");
    });
  });

  describe("DATABASE_URL placeholders contain no real credentials", () => {
    test("server providers in non-interactive mode write placeholder DATABASE_URL to .env", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const envContent = fsMockStore._files.get(".env") ?? "";
      // In non-interactive mode, server providers now get a placeholder DATABASE_URL
      // so users can "replace the placeholder" as instructed in next steps
      expect(envContent).toContain("DATABASE_URL");
      expect(envContent).toContain('DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"');
    });

    test("sqlite gets file: URL placeholder (not real credentials)", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "sqlite" },
        makeContext(),
      );

      const envContent = fsMockStore._files.get(".env") ?? "";
      // SQLite gets a local file URL
      expect(envContent).toContain('DATABASE_URL="file:./dev.db"');
      // Should not contain remote URLs or credentials
      expect(envContent).not.toMatch(/DATABASE_URL=postgresql:\/\//);
      expect(envContent).not.toMatch(/DATABASE_URL=.*:\/\/.*:.*@/);
    });

    test("server providers with explicit databaseUrl write template to .env", async () => {
      await databaseGenerator.run(
        {
          ...ANSWERS,
          provider: "postgresql",
          databaseUrl: "postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public",
        },
        makeContext(),
      );

      const envContent = fsMockStore._files.get(".env") ?? "";
      expect(envContent).toContain(
        'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"',
      );
      // Template is a connection-string-like format (intentional — shows users the format)
      // Real credentials would have actual values, not USER/PASSWORD/HOST/DATABASE placeholders
    });

    test("planetscale with explicit databaseUrl writes template to .env", async () => {
      await databaseGenerator.run(
        {
          ...ANSWERS,
          provider: "planetscale",
          databaseUrl: "mysql://USER:PASSWORD@HOST:3306/DATABASE?sslaccept=strict",
        },
        makeContext(),
      );

      const envContent = fsMockStore._files.get(".env") ?? "";
      expect(envContent).toContain(
        'DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE?sslaccept=strict"',
      );
    });

    test("prismapostgres with explicit databaseUrl writes template to .env", async () => {
      await databaseGenerator.run(
        {
          ...ANSWERS,
          provider: "prismapostgres",
          databaseUrl: "postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require",
        },
        makeContext(),
      );

      const envContent = fsMockStore._files.get(".env") ?? "";
      expect(envContent).toContain(
        'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require"',
      );
    });

    test("cockroachdb with explicit databaseUrl writes template to .env", async () => {
      await databaseGenerator.run(
        {
          ...ANSWERS,
          provider: "cockroachdb",
          databaseUrl: "postgresql://USER:PASSWORD@HOST:26257/DATABASE?sslmode=require",
        },
        makeContext(),
      );

      const envContent = fsMockStore._files.get(".env") ?? "";
      expect(envContent).toContain(
        'DATABASE_URL="postgresql://USER:PASSWORD@HOST:26257/DATABASE?sslmode=require"',
      );
    });

    test("user-owned .env with real DATABASE_URL is never modified", async () => {
      // User already has a .env with real credentials
      const userEnv = "DATABASE_URL=postgresql://realuser:realpass@prod.db:5432/proddb\n";
      await fs.writeFile(".env", userEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      // DXG must NOT touch user's .env when it already has DATABASE_URL
      const envContent = fsMockStore._files.get(".env");
      expect(envContent).toBe(userEnv);
    });
  });

  describe("generated prisma client lib does not leak secrets", () => {
    test("helper template has no hardcoded credentials", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const helper = fsMockStore._files.get("lib/prisma.ts");
      expect(helper).toBeDefined();

      // Must read from process.env.DATABASE_URL, not hardcode anything
      expect(helper).toContain("const connectionString = process.env.DATABASE_URL;");
      // No literal connection strings
      expect(helper).not.toMatch(/postgresql:\/\//);
      expect(helper).not.toMatch(/mysql:\/\//);
      expect(helper).not.toMatch(/mongodb:\/\//);
      expect(helper).not.toMatch(/redis:\/\//);
      // No credentials in any form - more specific patterns to avoid false positives
      // AWS access key: AKIA followed by 16 alphanumerics
      expect(helper).not.toMatch(/AKIA[0-9A-Z]{16}/);
      // AWS secret: 40 chars base64
      expect(helper).not.toMatch(/[A-Za-z0-9/+=]{40}/);
      // Generic long base64 strings (likely secrets) - 32+ chars with padding
      expect(helper).not.toMatch(/[A-Za-z0-9+/]{32,}={0,2}/);
      // Hex secrets (32+ chars = 128+ bits)
      expect(helper).not.toMatch(/[a-f0-9]{32,}/);
    });

    test("helper has no template literal interpolation of DATABASE_URL", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const helper = fsMockStore._files.get("lib/prisma.ts");
      expect(helper).toBeDefined();

      // The old bug: template literal `${process.env.DATABASE_URL}` which
      // becomes the literal string "undefined" when missing
      expect(helper).not.toMatch(/\$\{process\.env\.DATABASE_URL\}/);
      expect(helper).not.toMatch(/url:\s*process\.env\.DATABASE_URL/);
      // Must use direct guarded read
      expect(helper).toContain("const connectionString = process.env.DATABASE_URL;");
      expect(helper).toMatch(/if \(connectionString === undefined\)\s*\{/);
    });

    test("helper throws descriptive error on missing DATABASE_URL", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const helper = fsMockStore._files.get("lib/prisma.ts");
      expect(helper).toBeDefined();

      expect(helper).toMatch(/throw new Error\(/);
      expect(helper).toContain("DATABASE_URL is not set");
    });

    test("all provider templates use the same guard pattern", async () => {
      const connectionStringProviders = [
        "postgresql",
        "sqlite",
        "cockroachdb",
        "planetscale",
        "prismapostgres",
      ];

      for (const provider of connectionStringProviders) {
        vi.clearAllMocks();
        fsMockStore._files.clear();
        fsMockStore._directories.clear();
        await seedProject(); // Re-seed package.json for each iteration

        await databaseGenerator.run(
          { ...ANSWERS, provider },
          makeContext(),
        );

        const helper = fsMockStore._files.get("lib/prisma.ts");
        expect(helper).toBeDefined();
        expect(helper).toContain("const connectionString = process.env.DATABASE_URL;");
        expect(helper).toMatch(/if \(connectionString === undefined\)\s*\{/);
        expect(helper).toContain("DATABASE_URL is not set");
      }
    });
  });

  describe("secret scanning patterns", () => {
    test("no AWS keys in generated files", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const helper = fsMockStore._files.get("lib/prisma.ts") ?? "";
      const envContent = fsMockStore._files.get(".env") ?? "";
      const allContent = helper + envContent;

      // AWS access key pattern
      expect(allContent).not.toMatch(/AKIA[0-9A-Z]{16}/);
      // AWS secret key pattern
      expect(allContent).not.toMatch(/[A-Za-z0-9/+=]{40}/);
    });

    test("no GitHub tokens in generated files", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const helper = fsMockStore._files.get("lib/prisma.ts") ?? "";
      const envContent = fsMockStore._files.get(".env") ?? "";
      const allContent = helper + envContent;

      // GitHub token patterns
      expect(allContent).not.toMatch(/gh[pousr]_[A-Za-z0-9_]{36,}/);
      expect(allContent).not.toMatch(/github_pat_[A-Za-z0-9_]{82,}/);
    });

    test("no generic API keys in generated files", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const helper = fsMockStore._files.get("lib/prisma.ts") ?? "";
      const envContent = fsMockStore._files.get(".env") ?? "";
      const allContent = helper + envContent;

      // Generic API key patterns (common prefixes)
      expect(allContent).not.toMatch(/api[_-]?key["\s:=]+[A-Za-z0-9_-]{20,}/i);
      expect(allContent).not.toMatch(/secret[_-]?key["\s:=]+[A-Za-z0-9_-]{20,}/i);
      expect(allContent).not.toMatch(/access[_-]?token["\s:=]+[A-Za-z0-9_-]{20,}/i);
    });

    test("no private keys in generated files", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const helper = fsMockStore._files.get("lib/prisma.ts") ?? "";
      const envContent = fsMockStore._files.get(".env") ?? "";
      const allContent = helper + envContent;

      // Private key patterns
      expect(allContent).not.toMatch(/-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/);
      expect(allContent).not.toMatch(/-----BEGIN CERTIFICATE-----/);
    });

    test("no database connection strings with embedded credentials in generated files", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const helper = fsMockStore._files.get("lib/prisma.ts") ?? "";
      const envContent = fsMockStore._files.get(".env") ?? "";
      const allContent = helper + envContent;

      // Connection strings with user:pass@host pattern
      // Exclude known placeholder patterns which are templates, not real credentials
      // The regex captures up to the @ (e.g., "postgresql://USER:PASSWORD@")
      const connectionStringPattern = /[a-zA-Z]+:\/\/[^:]+:[^@]+@/;
      const matches = allContent.match(connectionStringPattern);
      if (matches) {
        // Only allow known placeholder patterns (the regex captures up to @)
        const placeholderPatterns = [
          "USER:PASSWORD@",
          "user:pass@",
        ];
        const isPlaceholder = placeholderPatterns.some((p) => matches[0].includes(p));
        expect(isPlaceholder).toBe(true);
      }
      // MongoDB connection strings
      expect(allContent).not.toMatch(/mongodb\+srv:\/\/[^:]+:[^@]+@/);
      // Redis connection strings
      expect(allContent).not.toMatch(/redis:\/\/[^:]+:[^@]+@/);
    });
  });
});

/**
 * Tests for deterministic .env writing via decideEnvDatabaseUrl (Task 2)
 * These tests verify that planDatabase uses the new decideEnvDatabaseUrl function
 * from @dxgjs/database-meta and populates the correct fields in the plan.
 */
describe("planDatabase uses decideEnvDatabaseUrl for deterministic .env writing", () => {
  // Helper to create a minimal inspection for fresh project state
  function makeFreshInspection(overrides: Partial<DatabaseInspection> = {}): DatabaseInspection {
    return {
      schemaExists: false,
      configExists: false,
      prismaDirExists: false,
      prismaDirEmpty: false,
      schemaHasGenerator: false,
      generatorOutput: "lib/generated/prisma",
      generatorOutputEscapesRoot: false,
      datasourceLegacyForm: false,
      prismaVersion: "missing" as PrismaVersionClass,
      prismaDeclaredSpec: undefined,
      clientVersion: "missing" as PrismaVersionClass,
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

  describe("sqlite provider", () => {
    test("without user URL returns file:./dev.db and wrotePlaceholder=true", () => {
      const answers = { provider: "sqlite" };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBe('DATABASE_URL="file:./dev.db"');
      // sqlite doesn't use individualParams, so individualLines is null
      expect(plan.envIndividualLines).toBeNull();
      expect(plan.envWrotePlaceholder).toBe(true);
    });

    test("with user URL returns user URL and wrotePlaceholder=false", () => {
      const answers = { provider: "sqlite", databaseUrl: "file:./custom.db" };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBe('DATABASE_URL="file:./custom.db"');
      // sqlite doesn't use individualParams, so individualLines is null
      expect(plan.envIndividualLines).toBeNull();
      expect(plan.envWrotePlaceholder).toBe(false);
    });

    test("existing .env with DATABASE_URL returns null (no write)", () => {
      const answers = { provider: "sqlite" };
      const inspection = makeFreshInspection({ envExists: true, envHasDatabaseUrl: true });
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBeNull();
      expect(plan.envIndividualLines).toBeNull();
      expect(plan.envWrotePlaceholder).toBe(false);
    });
  });

  describe("server providers (postgresql)", () => {
    test("without user URL returns placeholder and wrotePlaceholder=true", () => {
      const answers = { provider: "postgresql" };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      // Should get the placeholder from providerPlaceholders
      expect(plan.envDatabaseUrlLine).toBe('DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"');
      // postgresql doesn't use individualParams, so individualLines is null
      expect(plan.envIndividualLines).toBeNull();
      expect(plan.envWrotePlaceholder).toBe(true);
    });

    test("with user URL returns user URL and wrotePlaceholder=false", () => {
      const answers = {
        provider: "postgresql",
        databaseUrl: "postgresql://user:pass@localhost:5432/mydb",
      };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBe(
        'DATABASE_URL="postgresql://user:pass@localhost:5432/mydb"'
      );
      // postgresql doesn't use individualParams, so individualLines is null
      expect(plan.envIndividualLines).toBeNull();
      expect(plan.envWrotePlaceholder).toBe(false);
    });

    test("existing .env with DATABASE_URL returns null (no write)", () => {
      const answers = { provider: "postgresql" };
      const inspection = makeFreshInspection({ envExists: true, envHasDatabaseUrl: true });
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBeNull();
      expect(plan.envIndividualLines).toBeNull();
      expect(plan.envWrotePlaceholder).toBe(false);
    });
  });

  describe("individualParams providers (mysql, sqlserver)", () => {
    test("mysql without user URL includes individual params and wrotePlaceholder=true", () => {
      const answers = { provider: "mysql" };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBe(
        'DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE"'
      );
      expect(plan.envIndividualLines).toContain("DATABASE_HOST");
      expect(plan.envIndividualLines).toContain("DATABASE_USER");
      expect(plan.envIndividualLines).toContain("DATABASE_PASSWORD");
      expect(plan.envIndividualLines).toContain("DATABASE_NAME");
      expect(plan.envIndividualLines).toContain("DATABASE_PORT");
      expect(plan.envWrotePlaceholder).toBe(true);
    });

    test("mysql with user URL includes individual params and wrotePlaceholder=false", () => {
      const answers = {
        provider: "mysql",
        databaseUrl: "mysql://user:pass@localhost:3306/mydb",
      };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBe(
        'DATABASE_URL="mysql://user:pass@localhost:3306/mydb"'
      );
      expect(plan.envIndividualLines).toContain("DATABASE_HOST");
      expect(plan.envIndividualLines).toContain("DATABASE_USER");
      expect(plan.envIndividualLines).toContain("DATABASE_PASSWORD");
      expect(plan.envIndividualLines).toContain("DATABASE_NAME");
      expect(plan.envIndividualLines).toContain("DATABASE_PORT");
      expect(plan.envWrotePlaceholder).toBe(false);
    });

    test("sqlserver without user URL includes individual params and wrotePlaceholder=true", () => {
      const answers = { provider: "sqlserver" };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBe(
        'DATABASE_URL="sqlserver://HOST:1433;database=DATABASE;user=USER;password=PASSWORD;encrypt=true"'
      );
      expect(plan.envIndividualLines).toContain("HOST");
      expect(plan.envIndividualLines).toContain("DB_USER");
      expect(plan.envIndividualLines).toContain("DB_PASSWORD");
      expect(plan.envIndividualLines).toContain("DB_NAME");
      expect(plan.envWrotePlaceholder).toBe(true);
    });

    test("sqlserver with user URL includes individual params and wrotePlaceholder=false", () => {
      const answers = {
        provider: "sqlserver",
        databaseUrl: "sqlserver://localhost:1433;database=mydb;user=SA;password=secret;encrypt=true",
      };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBe(
        'DATABASE_URL="sqlserver://localhost:1433;database=mydb;user=SA;password=secret;encrypt=true"'
      );
      expect(plan.envIndividualLines).toContain("HOST");
      expect(plan.envIndividualLines).toContain("DB_USER");
      expect(plan.envIndividualLines).toContain("DB_PASSWORD");
      expect(plan.envIndividualLines).toContain("DB_NAME");
      expect(plan.envWrotePlaceholder).toBe(false);
    });
  });

  describe("other server providers", () => {
    test("cockroachdb without user URL returns placeholder and wrotePlaceholder=true", () => {
      const answers = { provider: "cockroachdb" };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBe(
        'DATABASE_URL="postgresql://USER:PASSWORD@HOST:26257/DATABASE?sslmode=require"'
      );
      // cockroachdb doesn't use individualParams, so individualLines is null
      expect(plan.envIndividualLines).toBeNull();
      expect(plan.envWrotePlaceholder).toBe(true);
    });

    test("planetscale without user URL returns placeholder and wrotePlaceholder=true", () => {
      const answers = { provider: "planetscale" };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBe(
        'DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE?sslaccept=strict"'
      );
      // planetscale doesn't use individualParams, so individualLines is null
      expect(plan.envIndividualLines).toBeNull();
      expect(plan.envWrotePlaceholder).toBe(true);
    });

    test("prismapostgres without user URL returns placeholder and wrotePlaceholder=true", () => {
      const answers = { provider: "prismapostgres" };
      const inspection = makeFreshInspection();
      const plan = planDatabase(answers, inspection);

      expect(plan.envDatabaseUrlLine).toBe(
        'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require"'
      );
      // prismapostgres doesn't use individualParams, so individualLines is null
      expect(plan.envIndividualLines).toBeNull();
      expect(plan.envWrotePlaceholder).toBe(true);
    });
  });
});

/**
 * Task 7: .gitignore WARN for non-placeholder .env not covered
 * When DXG writes a real DATABASE_URL (not a placeholder) and .gitignore doesn't cover .env,
 * a warning should be added to the Operation Summary.
 */
describe("Task 7: .gitignore WARN for non-placeholder .env not covered", () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = path.join(
      os.tmpdir(),
      `dxg-gitignore-warn-${Date.now()}-${Math.random()
        .toString(36)
        .substring(2, 15)}`,
    );
    fs.mkdirSync(tempDir, { recursive: true });
    process.chdir(tempDir);
    vi.clearAllMocks();
    fsMockStore._files.clear();
    fsMockStore._directories.clear();
    await seedProject();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  test("WARN in summary when DXG writes real DATABASE_URL and .gitignore missing", async () => {
    // Fresh project with explicit databaseUrl (real URL, not placeholder)
    // No .gitignore exists
    await databaseGenerator.run(
      {
        ...ANSWERS,
        provider: "postgresql",
        databaseUrl: "postgresql://user:pass@localhost:5432/mydb",
      },
      makeContext(),
    );

    const summary = operationSummary();
    // Should contain a warning about .gitignore not covering .env
    expect(summary).toContain("WARN");
    expect(summary.toLowerCase()).toContain(".gitignore");
    expect(summary.toLowerCase()).toContain(".env");
  });

  test("no WARN when DXG writes placeholder DATABASE_URL (user hasn't provided real credentials)", async () => {
    // Fresh project without databaseUrl - gets placeholder
    // No .gitignore exists
    await databaseGenerator.run(
      { ...ANSWERS, provider: "postgresql" },
      makeContext(),
    );

    const summary = operationSummary();
    // Should NOT contain a warning - placeholder is not a real secret
    expect(summary).not.toContain("WARN");
  });

  test("no WARN when .gitignore already covers .env", async () => {
    // Fresh project with explicit databaseUrl (real URL)
    // .gitignore already covers .env
    await fs.writeFile(".gitignore", "node_modules/\n.env\n", "utf8");

    await databaseGenerator.run(
      {
        ...ANSWERS,
        provider: "postgresql",
        databaseUrl: "postgresql://user:pass@localhost:5432/mydb",
      },
      makeContext(),
    );

    const summary = operationSummary();
    // Should NOT contain a warning - .gitignore already covers .env
    expect(summary).not.toContain("WARN");
    expect(summary).toContain(".gitignore (already covers .env)");
  });

  test("no WARN when .env already existed with DATABASE_URL (user-owned)", async () => {
    // User already has .env with real DATABASE_URL
    const userEnv = "DATABASE_URL=postgresql://realuser:realpass@prod.db:5432/proddb\n";
    await fs.writeFile(".env", userEnv, "utf8");
    // No .gitignore

    await databaseGenerator.run(
      { ...ANSWERS, provider: "postgresql" },
      makeContext(),
    );

    const summary = operationSummary();
    // Should NOT contain a warning - DXG didn't write .env this run
    expect(summary).not.toContain("WARN");
    expect(summary).toContain(".env (already has DATABASE_URL)");
  });
});

/**
 * Task 8: Update Next Steps to mention placeholder only when DXG wrote it this run
 * Only show "replace the placeholder" instruction when plan.envWrotePlaceholder === true
 */
describe("Task 8: Next Steps conditional placeholder mention", () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = path.join(
      os.tmpdir(),
      `dxg-next-steps-placeholder-${Date.now()}-${Math.random()
        .toString(36)
        .substring(2, 15)}`,
    );
    fs.mkdirSync(tempDir, { recursive: true });
    process.chdir(tempDir);
    vi.clearAllMocks();
    fsMockStore._files.clear();
    fsMockStore._directories.clear();
    await seedProject();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  test("Next Steps shows placeholder instruction when DXG wrote placeholder", async () => {
    // Fresh project without databaseUrl - gets placeholder
    await databaseGenerator.run(
      { ...ANSWERS, provider: "postgresql" },
      makeContext(),
    );

    const notes = (noteMock as Mock).mock.calls.map((call) => String(call[0]));
    // Each run produces 2 notes: Operation Summary + Next Steps
    // Next Steps is the second note (index 1)
    expect(notes.length).toBe(2);
    const nextSteps = notes[1];
    // Should contain "Configure your connection" (new placeholder instruction text)
    expect(nextSteps).toContain("Configure your connection");
  });

  test("Next Steps does NOT show placeholder instruction when DXG wrote real URL", async () => {
    // Fresh project WITH databaseUrl - gets real URL, not placeholder
    await databaseGenerator.run(
      {
        ...ANSWERS,
        provider: "postgresql",
        databaseUrl: "postgresql://user:pass@localhost:5432/mydb",
      },
      makeContext(),
    );

    const notes = (noteMock as Mock).mock.calls.map((call) => String(call[0]));
    expect(notes.length).toBe(2);
    const nextSteps = notes[1];
    // Should NOT contain "Configure your connection" as a step title (placeholder instruction)
    // The placeholder instruction has step title "Configure your connection"
    // The real URL instruction has step title "Configure your connection string"
    // eslint-disable-next-line no-control-regex -- ANSI stripping for assertions only
    const cleanNextSteps = nextSteps.replace(/\u001b\[[0-9;]*m/g, "");
    expect(cleanNextSteps).not.toContain("1. Configure your connection\n");
    // Should show "Configure your connection string" with the actual URL
    expect(cleanNextSteps).toContain("Configure your connection string");
    expect(cleanNextSteps).toContain("Ensure .env has your connection string");
    expect(cleanNextSteps).toContain("postgresql://user:pass@localhost:5432/mydb");
  });

  test("Next Steps does NOT show placeholder instruction for user-owned .env", async () => {
    // User already has .env with real DATABASE_URL
    const userEnv = "DATABASE_URL=postgresql://realuser:realpass@prod.db:5432/proddb\n";
    await fs.writeFile(".env", userEnv, "utf8");

    await databaseGenerator.run(
      { ...ANSWERS, provider: "postgresql" },
      makeContext(),
    );

    const notes = (noteMock as Mock).mock.calls.map((call) => String(call[0]));
    expect(notes.length).toBe(2);
    const nextSteps = notes[1];
    // Should NOT contain "replace the placeholder"
    expect(nextSteps).not.toContain("replace the placeholder");
  });

  test("SQLite Next Steps never shows placeholder instruction", async () => {
    // SQLite always gets file: URL, not a placeholder
    await databaseGenerator.run(
      { ...ANSWERS, provider: "sqlite" },
      makeContext(),
    );

    const notes = (noteMock as Mock).mock.calls.map((call) => String(call[0]));
    expect(notes.length).toBe(2);
    const nextSteps = notes[1];
    // Should NOT contain "replace the placeholder"
    expect(nextSteps).not.toContain("replace the placeholder");
    // Should show numbered steps for SQLite (strip ANSI color codes for assertion)
    // eslint-disable-next-line no-control-regex -- ANSI stripping for assertions only
    const cleanNextSteps = nextSteps.replace(/\u001b\[[0-9;]*m/g, "");
    expect(cleanNextSteps).toContain("Push schema to database (creates dev.db)");
    expect(cleanNextSteps).toContain("pnpm run db:push");
    expect(cleanNextSteps).toContain("Generate Prisma Client");
    expect(cleanNextSteps).toContain("pnpm run db:generate");
    expect(cleanNextSteps).toContain("Open Prisma Studio");
    expect(cleanNextSteps).toContain("pnpm run db:studio");
  });
});

/**
 * Task 9: Comprehensive env-contract tests (full matrix)
 * Covers all combinations of:
 * - Provider: sqlite, postgresql, mysql, planetscale
 * - User URL: provided, not provided
 * - .env state: absent, without DATABASE_URL, with real URL, with placeholder
 * - Rerun (idempotence)
 * - .env without trailing newline
 * - .env with CRLF line endings
 * Each test verifies: final .env content, user variables preserved, line endings preserved, placeholder only when DXG wrote it
 */
describe("Task 9: Comprehensive env-contract tests (full matrix)", () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = path.join(
      os.tmpdir(),
      `dxg-env-contract-full-matrix-${Date.now()}-${Math.random()
        .toString(36)
        .substring(2, 15)}`,
    );
    fs.mkdirSync(tempDir, { recursive: true });
    process.chdir(tempDir);
    vi.clearAllMocks();
    fsMockStore._files.clear();
    fsMockStore._directories.clear();
    await seedProject();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  /**
   * Helper to get .env content and verify line endings
   */
  function getEnvContent(): string | undefined {
    return fsMockStore._files.get(".env");
  }

  /**
   * Helper to verify user variables are preserved in .env
   */
  function expectUserVarsPreserved(envContent: string, userVars: string[]) {
    for (const userVar of userVars) {
      expect(envContent).toContain(userVar);
    }
  }

  /**
   * Helper to verify line endings are preserved
   */
  function expectLineEndingsPreserved(envContent: string, expectedEnding: "lf" | "crlf") {
    if (expectedEnding === "crlf") {
      expect(envContent).toMatch(/\r\n/);
    } else {
      // LF-only should not have CRLF
      expect(envContent).not.toMatch(/\r\n/);
    }
  }

  // ============================================================
  // Provider: postgresql
  // ============================================================

  describe("postgresql provider", () => {
    // Fresh .env (absent) - no user URL
    test("fresh .env, no user URL → writes placeholder DATABASE_URL", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain('DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"');
      // Verify placeholder was written (not real credentials)
      expect(envContent).not.toMatch(/DATABASE_URL=postgresql:\/\/[^:]+:[^@]+@/);
    });

    // Fresh .env (absent) - with user URL
    test("fresh .env, with user URL → writes user URL", async () => {
      const userUrl = "postgresql://myuser:mypass@mydb:5432/mydatabase";
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql", databaseUrl: userUrl },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain(`DATABASE_URL="${userUrl}"`);
      expect(envContent).not.toContain("USER:PASSWORD@HOST");
    });

    // Existing .env without DATABASE_URL - no user URL
    test("existing .env without DATABASE_URL, no user URL → adds placeholder DATABASE_URL", async () => {
      const existingEnv = "ANOTHER_VAR=value\n";
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain("ANOTHER_VAR=value");
      expect(envContent).toContain('DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"');
      // Verify user vars preserved
      expectUserVarsPreserved(envContent!, ["ANOTHER_VAR=value"]);
    });

    // Existing .env without DATABASE_URL - with user URL
    test("existing .env without DATABASE_URL, with user URL → adds user URL", async () => {
      const existingEnv = "ANOTHER_VAR=value\n";
      const userUrl = "postgresql://myuser:mypass@mydb:5432/mydatabase";
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql", databaseUrl: userUrl },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain("ANOTHER_VAR=value");
      expect(envContent).toContain(`DATABASE_URL="${userUrl}"`);
      expectUserVarsPreserved(envContent!, ["ANOTHER_VAR=value"]);
    });

    // Existing .env with real DATABASE_URL - no user URL (user-owned)
    test("existing .env with real DATABASE_URL, no user URL → leaves .env untouched", async () => {
      const userEnv = "DATABASE_URL=postgresql://realuser:realpass@prod.db:5432/proddb\n";
      await fs.writeFile(".env", userEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBe(userEnv);
    });

    // Existing .env with real DATABASE_URL - with user URL (user-owned, DXG shouldn't override)
    test("existing .env with real DATABASE_URL, with user URL → leaves .env untouched", async () => {
      const userEnv = "DATABASE_URL=postgresql://realuser:realpass@prod.db:5432/proddb\n";
      const userUrl = "postgresql://myuser:mypass@mydb:5432/mydatabase";
      await fs.writeFile(".env", userEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql", databaseUrl: userUrl },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBe(userEnv);
      expect(envContent).not.toContain(userUrl);
    });

    // Existing .env with placeholder DATABASE_URL - no user URL (rerun scenario)
    test("existing .env with placeholder DATABASE_URL, no user URL → replaces placeholder with new placeholder (idempotent)", async () => {
      const placeholderEnv = 'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"\n';
      await fs.writeFile(".env", placeholderEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBe(placeholderEnv);
    });

    // Existing .env with placeholder DATABASE_URL - with user URL
    test("existing .env with placeholder DATABASE_URL, with user URL → replaces placeholder with user URL", async () => {
      const placeholderEnv = 'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"\n';
      const userUrl = "postgresql://myuser:mypass@mydb:5432/mydatabase";
      await fs.writeFile(".env", placeholderEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql", databaseUrl: userUrl },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain(`DATABASE_URL="${userUrl}"`);
      expect(envContent).not.toContain("USER:PASSWORD@HOST");
    });

    // Rerun test: first run writes placeholder, second run should be idempotent
    test("rerun idempotence: first run writes placeholder, second run leaves .env unchanged", async () => {
      const context = makeContext();
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        context,
      );

      const afterFirstRun = getEnvContent();
      expect(afterFirstRun).toContain('DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"');

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        context,
      );

      const afterSecondRun = getEnvContent();
      expect(afterSecondRun).toBe(afterFirstRun);
    });

    // Rerun test: first run writes user URL, second run should be idempotent
    test("rerun idempotence: first run writes user URL, second run leaves .env unchanged", async () => {
      const userUrl = "postgresql://myuser:mypass@mydb:5432/mydatabase";
      const context = makeContext();
      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql", databaseUrl: userUrl },
        context,
      );

      const afterFirstRun = getEnvContent();
      expect(afterFirstRun).toContain(`DATABASE_URL="${userUrl}"`);

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql", databaseUrl: userUrl },
        context,
      );

      const afterSecondRun = getEnvContent();
      expect(afterSecondRun).toBe(afterFirstRun);
    });

    // .env without trailing newline
    test("existing .env without trailing newline → preserves no trailing newline, adds DATABASE_URL with newline", async () => {
      const existingEnv = "ANOTHER_VAR=value"; // No trailing newline
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain("ANOTHER_VAR=value");
      expect(envContent).toContain('DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"');
      // Should end with newline after adding DATABASE_URL
      expect(envContent!.endsWith("\n")).toBe(true);
    });

    // .env with CRLF line endings
    test("existing .env with CRLF line endings → preserves CRLF line endings", async () => {
      const existingEnv = "ANOTHER_VAR=value\r\nSECOND_VAR=value2\r\n";
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain("ANOTHER_VAR=value");
      expect(envContent).toContain("SECOND_VAR=value2");
      expect(envContent).toContain('DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"');
      expectLineEndingsPreserved(envContent!, "crlf");
    });

    // .env with CRLF line endings and user URL
    test("existing .env with CRLF, with user URL → preserves CRLF, writes user URL", async () => {
      const existingEnv = "ANOTHER_VAR=value\r\n";
      const userUrl = "postgresql://myuser:mypass@mydb:5432/mydatabase";
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "postgresql", databaseUrl: userUrl },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain("ANOTHER_VAR=value");
      expect(envContent).toContain(`DATABASE_URL="${userUrl}"`);
      expectLineEndingsPreserved(envContent!, "crlf");
    });
  });

  // ============================================================
  // Provider: mysql (individualParams pattern)
  // ============================================================

  describe("mysql provider (individualParams)", () => {
    // Fresh .env (absent) - no user URL
    test("fresh .env, no user URL → writes placeholder DATABASE_URL + individual params", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "mysql" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain('DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE"');
      expect(envContent).toContain('DATABASE_HOST="HOST"');
      expect(envContent).toContain('DATABASE_USER="USER"');
      expect(envContent).toContain('DATABASE_PASSWORD="PASSWORD"');
      expect(envContent).toContain('DATABASE_NAME="DATABASE"');
      expect(envContent).toContain('DATABASE_PORT="3306"');
    });

    // Fresh .env (absent) - with user URL
    test("fresh .env, with user URL → writes user URL + individual params from URL", async () => {
      const userUrl = "mysql://myuser:mypass@mydb:3306/mydatabase";
      await databaseGenerator.run(
        { ...ANSWERS, provider: "mysql", databaseUrl: userUrl },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain(`DATABASE_URL="${userUrl}"`);
      // Individual params should be derived from the URL
      expect(envContent).toContain('DATABASE_HOST="mydb"');
      expect(envContent).toContain('DATABASE_USER="myuser"');
      expect(envContent).toContain('DATABASE_PASSWORD="mypass"');
      expect(envContent).toContain('DATABASE_NAME="mydatabase"');
      expect(envContent).toContain('DATABASE_PORT="3306"');
    });

    // Existing .env without DATABASE_URL - no user URL
    test("existing .env without DATABASE_URL, no user URL → adds placeholder DATABASE_URL + individual params", async () => {
      const existingEnv = "ANOTHER_VAR=value\n";
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "mysql" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain("ANOTHER_VAR=value");
      expect(envContent).toContain('DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE"');
      expectUserVarsPreserved(envContent!, ["ANOTHER_VAR=value"]);
    });

    // Existing .env with real DATABASE_URL - user-owned
    test("existing .env with real DATABASE_URL, no user URL → leaves .env untouched", async () => {
      const userEnv = "DATABASE_URL=mysql://realuser:realpass@prod.db:3306/proddb\n";
      await fs.writeFile(".env", userEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "mysql" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBe(userEnv);
    });

    // Rerun idempotence
    test("rerun idempotence: first run writes placeholder, second run leaves .env unchanged", async () => {
      const context = makeContext();
      await databaseGenerator.run(
        { ...ANSWERS, provider: "mysql" },
        context,
      );

      const afterFirstRun = getEnvContent();
      expect(afterFirstRun).toContain('DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE"');

      await databaseGenerator.run(
        { ...ANSWERS, provider: "mysql" },
        context,
      );

      const afterSecondRun = getEnvContent();
      expect(afterSecondRun).toBe(afterFirstRun);
    });

    // .env with CRLF line endings
    test("existing .env with CRLF line endings → preserves CRLF line endings", async () => {
      const existingEnv = "ANOTHER_VAR=value\r\n";
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "mysql" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain("ANOTHER_VAR=value");
      expectLineEndingsPreserved(envContent!, "crlf");
    });
  });

  // ============================================================
  // Provider: planetscale
  // ============================================================

  describe("planetscale provider", () => {
    // Fresh .env (absent) - no user URL
    test("fresh .env, no user URL → writes placeholder DATABASE_URL", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "planetscale" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain('DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE?sslaccept=strict"');
    });

    // Fresh .env (absent) - with user URL
    test("fresh .env, with user URL → writes user URL", async () => {
      const userUrl = "mysql://myuser:mypass@mydb:3306/mydatabase?sslaccept=strict";
      await databaseGenerator.run(
        { ...ANSWERS, provider: "planetscale", databaseUrl: userUrl },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain(`DATABASE_URL="${userUrl}"`);
    });

    // Existing .env with real DATABASE_URL - user-owned
    test("existing .env with real DATABASE_URL, no user URL → leaves .env untouched", async () => {
      const userEnv = "DATABASE_URL=mysql://realuser:realpass@prod.db:3306/proddb?sslaccept=strict\n";
      await fs.writeFile(".env", userEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "planetscale" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBe(userEnv);
    });

    // Rerun idempotence
    test("rerun idempotence: first run writes placeholder, second run leaves .env unchanged", async () => {
      const context = makeContext();
      await databaseGenerator.run(
        { ...ANSWERS, provider: "planetscale" },
        context,
      );

      const afterFirstRun = getEnvContent();
      expect(afterFirstRun).toContain('DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE?sslaccept=strict"');

      await databaseGenerator.run(
        { ...ANSWERS, provider: "planetscale" },
        context,
      );

      const afterSecondRun = getEnvContent();
      expect(afterSecondRun).toBe(afterFirstRun);
    });

    // .env with CRLF line endings
    test("existing .env with CRLF line endings → preserves CRLF line endings", async () => {
      const existingEnv = "ANOTHER_VAR=value\r\n";
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "planetscale" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expectLineEndingsPreserved(envContent!, "crlf");
    });
  });

  // ============================================================
  // Provider: sqlite
  // ============================================================

  describe("sqlite provider", () => {
    // Fresh .env (absent) - no user URL
    test("fresh .env, no user URL → writes file: URL", async () => {
      await databaseGenerator.run(
        { ...ANSWERS, provider: "sqlite" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain('DATABASE_URL="file:./dev.db"');
    });

    // M1 guard: the fresh .env DXG creates must end with a trailing newline.
    // The mocked `prisma init` (in this suite's @dxgjs/fs mock) rewrites .env
    // when prisma/schema.prisma is absent, so pre-create it to assert exactly
    // what executeDatabase writes.
    test("fresh .env (sqlite) ends with a trailing newline", async () => {
      fsMockStore._files.set("prisma/schema.prisma", "# schema\n");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "sqlite" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent!.endsWith("\n")).toBe(true);
    });

    // Fresh .env (absent) - with user URL
    test("fresh .env, with user URL → writes user URL", async () => {
      const userUrl = "file:./custom.db";
      await databaseGenerator.run(
        { ...ANSWERS, provider: "sqlite", databaseUrl: userUrl },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain(`DATABASE_URL="${userUrl}"`);
    });

    // Existing .env without DATABASE_URL - no user URL
    test("existing .env without DATABASE_URL, no user URL → adds file: URL", async () => {
      const existingEnv = "ANOTHER_VAR=value\n";
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "sqlite" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain("ANOTHER_VAR=value");
      expect(envContent).toContain('DATABASE_URL="file:./dev.db"');
      expectUserVarsPreserved(envContent!, ["ANOTHER_VAR=value"]);
    });

    // Existing .env with real DATABASE_URL - user-owned
    test("existing .env with real DATABASE_URL, no user URL → leaves .env untouched", async () => {
      const userEnv = "DATABASE_URL=file:./my.db\n";
      await fs.writeFile(".env", userEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "sqlite" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBe(userEnv);
    });

    // Rerun idempotence
    test("rerun idempotence: first run writes file: URL, second run leaves .env unchanged", async () => {
      const context = makeContext();
      await databaseGenerator.run(
        { ...ANSWERS, provider: "sqlite" },
        context,
      );

      const afterFirstRun = getEnvContent();
      expect(afterFirstRun).toContain('DATABASE_URL="file:./dev.db"');

      await databaseGenerator.run(
        { ...ANSWERS, provider: "sqlite" },
        context,
      );

      const afterSecondRun = getEnvContent();
      expect(afterSecondRun).toBe(afterFirstRun);
    });

    // .env without trailing newline
    test("existing .env without trailing newline → preserves no trailing newline, adds DATABASE_URL with newline", async () => {
      const existingEnv = "ANOTHER_VAR=value"; // No trailing newline
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "sqlite" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expect(envContent).toContain("ANOTHER_VAR=value");
      expect(envContent).toContain('DATABASE_URL="file:./dev.db"');
      expect(envContent!.endsWith("\n")).toBe(true);
    });

    // .env with CRLF line endings
    test("existing .env with CRLF line endings → preserves CRLF line endings", async () => {
      const existingEnv = "ANOTHER_VAR=value\r\n";
      await fs.writeFile(".env", existingEnv, "utf8");

      await databaseGenerator.run(
        { ...ANSWERS, provider: "sqlite" },
        makeContext(),
      );

      const envContent = getEnvContent();
      expect(envContent).toBeDefined();
      expectLineEndingsPreserved(envContent!, "crlf");
    });
  });
});
