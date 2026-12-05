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
    resolvePackageManagerCommands: vi.fn().mockImplementation(
        (agent: import("@dxgjs/fs").PackageManagerAgent) => {
          const commands: Record<
            import("@dxgjs/fs").PackageManagerAgent,
            { run: string; exec: string }
          > = {
            npm: { run: "npm run", exec: "npx" },
            pnpm: { run: "pnpm", exec: "pnpm dlx" },
            yarn: { run: "yarn", exec: "yarn dlx" },
            bun: { run: "bun run", exec: "bunx" },
          };
          return commands[agent] ?? commands.npm;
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
}

function makeContext(
  manifest: unknown = MY_APP_PACKAGE_JSON,
  overrides: Record<string, unknown> = {},
) {
  return {
    logger: {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    },
    fs,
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
    installer: createDependencyInstaller({ agent: "npm", fs: fs as FSInterface }),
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
  function makeFreshInspection(overrides: Record<string, unknown> = {}) {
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
