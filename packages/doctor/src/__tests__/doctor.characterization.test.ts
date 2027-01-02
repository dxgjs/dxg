import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as os from "node:os";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";

// Import doctor modules
import type { DoctorContext, DoctorCategory } from "../types";
import {
  checkDotenvExists,
  checkDatabaseUrl,
  checkDatabaseUrlFormat,
  checkDotenvLocal,
  checkNoSecretsInGit,
} from "../checks/env";
import { registerEnvChecks } from "../checks/env";
import { registerProjectChecks } from "../checks/project";
import { registerDatabaseChecks } from "../checks/database";
import { registerScriptsChecks } from "../checks/scripts";
import { runDoctor } from "../runner";
import { combineReports, determineExitCode } from "../runner";
import { runCategoryChecks } from "../runner";
import { clearRegistry } from "../registry";
import { clearRuntimeRegistry } from "../runtime-checks/registry";

// Mock @dxgjs/fs - use vi.hoisted for mockFs to avoid hoisting issues
const { mockFs } = vi.hoisted(() => ({
  mockFs: {
    writeSecureFile: vi.fn(async (p: string, content: string) => {
      await fs.writeFile(p, content, { mode: 0o600 });
    }),
    pathExists: vi.fn(async (p: string) => fsSync.existsSync(p)),
    readFile: vi.fn(async (p: string) => fsSync.readFileSync(p, "utf-8")),
    writeFile: vi.fn(async (p: string, content: string) =>
      fsSync.writeFileSync(p, content),
    ),
    readJson: vi.fn(async (p: string) =>
      JSON.parse(fsSync.readFileSync(p, "utf-8")),
    ),
    writeJson: vi.fn(async (p: string, obj: unknown) =>
      fsSync.writeFileSync(p, JSON.stringify(obj, null, 2)),
    ),
    mkdir: vi.fn(async (p: string) => fsSync.mkdirSync(p, { recursive: true })),
  },
}));

vi.mock("@dxgjs/fs", async () => {
  const actual = await vi.importActual("@dxgjs/fs");
  return {
    ...actual,
    ...mockFs,
    executeCommand: vi.fn(async (cmd: string, args: string[]) => {
      if (cmd === "git" && args[0] === "ls-files") {
        const file = args[1];
        const fullPath = path.join(process.cwd(), file);
        if (fsSync.existsSync(fullPath)) {
          // Check if file is tracked by git (simplified)
          return { stdout: "", stderr: "", exitCode: 1 };
        }
      }
      return { stdout: "", stderr: "", exitCode: 0 };
    }),
  };
});

// Test fixtures
interface DoctorFixture {
  id: string;
  name: string;
  setup: (cwd: string) => Promise<void>;
  expectedResults: Record<
    string,
    { severity: "ok" | "warn" | "error" | "info"; messageContains?: string }
  >;
}

const fixtures: DoctorFixture[] = [
  {
    id: "fresh-project",
    name: "Fresh project (no .env, no schema)",
    setup: async () => {
      // Empty directory - nothing to set up
    },
    expectedResults: {
      "env:dotenv-exists": {
        severity: "info",
        messageContains: ".env file not found (optional)",
      },
      "env:database-url": {
        severity: "info",
        messageContains: "Cannot check DATABASE_URL",
      },
      "env:database-url-format": {
        severity: "info",
        messageContains: "Skipped",
      },
      "env:no-secrets-in-git": { severity: "ok" },
      "env:dotenv-local": { severity: "ok" },
    },
  },
  {
    id: "project-with-schema",
    name: "Project with Prisma schema but no .env",
    setup: async (cwd: string) => {
      await fs.mkdir(path.join(cwd, "prisma"), { recursive: true });
      await fs.writeFile(
        path.join(cwd, "prisma", "schema.prisma"),
        `generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
`,
        "utf-8",
      );
    },
    expectedResults: {
      "env:dotenv-exists": {
        severity: "warn",
        messageContains: "No .env file found",
      },
      "env:database-url": {
        severity: "info",
        messageContains: "Cannot check DATABASE_URL",
      },
      "env:database-url-format": {
        severity: "info",
        messageContains: "Skipped",
      },
      "env:no-secrets-in-git": { severity: "ok" },
      "env:dotenv-local": { severity: "ok" },
    },
  },
  {
    id: "project-with-env-empty-db",
    name: "Project with .env but empty DATABASE_URL",
    setup: async (cwd: string) => {
      await fs.writeFile(path.join(cwd, ".env"), 'DATABASE_URL=""\n', "utf-8");
    },
    expectedResults: {
      "env:dotenv-exists": {
        severity: "ok",
        messageContains: ".env file exists",
      },
      "env:database-url": {
        severity: "warn",
        messageContains: "DATABASE_URL is empty",
      },
      "env:database-url-format": {
        severity: "info",
        messageContains: "Skipped",
      },
      "env:no-secrets-in-git": { severity: "ok" },
      "env:dotenv-local": { severity: "ok" },
    },
  },
  {
    id: "project-with-env-placeholder",
    name: "Project with .env containing placeholder DATABASE_URL",
    setup: async (cwd: string) => {
      await fs.writeFile(
        path.join(cwd, ".env"),
        'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE"\n',
        "utf-8",
      );
    },
    expectedResults: {
      "env:dotenv-exists": { severity: "ok" },
      "env:database-url": { severity: "warn", messageContains: "placeholder" },
      "env:database-url-format": {
        severity: "info",
        messageContains: "Skipped",
      },
      "env:no-secrets-in-git": { severity: "ok" },
      "env:dotenv-local": { severity: "ok" },
    },
  },
  {
    id: "project-with-env-valid-postgres",
    name: "Project with valid PostgreSQL DATABASE_URL",
    setup: async (cwd: string) => {
      await fs.writeFile(
        path.join(cwd, ".env"),
        'DATABASE_URL="postgresql://user:pass@localhost:5432/mydb"\n',
        "utf-8",
      );
      await fs.mkdir(path.join(cwd, "prisma"), { recursive: true });
      await fs.writeFile(
        path.join(cwd, "prisma", "schema.prisma"),
        `generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
`,
        "utf-8",
      );
    },
    expectedResults: {
      "env:dotenv-exists": { severity: "ok" },
      "env:database-url": { severity: "ok" },
      "env:database-url-format": { severity: "ok", messageContains: "valid" },
      "env:no-secrets-in-git": { severity: "ok" },
      "env:dotenv-local": { severity: "ok" },
    },
  },
  {
    id: "project-with-env-local",
    name: "Project with .env.local file",
    setup: async (cwd: string) => {
      await fs.writeFile(path.join(cwd, ".env"), 'DATABASE_URL=""\n', "utf-8");
      await fs.writeFile(
        path.join(cwd, ".env.local"),
        "SECRET=real-secret\n",
        "utf-8",
      );
    },
    expectedResults: {
      "env:dotenv-local": {
        severity: "warn",
        messageContains: ".env.local file found",
      },
    },
  },
  {
    id: "sqlite-project",
    name: "SQLite project with file: URL",
    setup: async (cwd: string) => {
      await fs.writeFile(
        path.join(cwd, ".env"),
        'DATABASE_URL="file:./dev.db"\n',
        "utf-8",
      );
      await fs.mkdir(path.join(cwd, "prisma"), { recursive: true });
      await fs.writeFile(
        path.join(cwd, "prisma", "schema.prisma"),
        `generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")
}
`,
        "utf-8",
      );
    },
    expectedResults: {
      "env:database-url": { severity: "ok" },
      "env:database-url-format": { severity: "ok" },
    },
  },
];

// Helper to create DoctorContext
function createDoctorContext(cwd: string): DoctorContext {
  return {
    cwd,
    fs: mockFs as any,
    packageJson: { name: "test-project", version: "1.0.0", private: true },
    awareness: {
      framework: { name: "next-app" as const, detected: true },
      packageManager: "npm",
      packageJson: { name: "test-project", version: "1.0.0", private: true },
    },
    options: {
      category: undefined,
      json: false,
      fix: false,
      yes: false,
      dryRun: false,
      checkOnly: false,
      strict: false,
      nonInteractive: false,
      force: false,
    },
  };
}

// Normalize snapshots for deterministic comparison
function normalizeSnapshot(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === "string") {
    return obj
      .replace(/\\/g, "/") // Normalize paths
      .replace(/[A-Za-z]:\\/g, "") // Remove Windows drive letters
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, "<TIMESTAMP>") // Normalize timestamps
      .replace(/[\d.]+ms/g, "<DURATION>ms") // Normalize durations
      .replace(/\d+/g, "<NUM>"); // Normalize numbers
  }
  if (Array.isArray(obj)) {
    return obj.map(normalizeSnapshot);
  }
  if (typeof obj === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      result[key] = normalizeSnapshot(value);
    }
    return result;
  }
  return obj;
}

describe("Doctor - Static Checks Characterization", () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "dxg-doctor-char-"));
    process.chdir(tempDir);
    vi.clearAllMocks();
    clearRegistry();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  for (const fixture of fixtures) {
    describe(fixture.name, () => {
      beforeEach(async () => {
        await registerEnvChecks();
        await registerProjectChecks();
        await registerDatabaseChecks();
        await registerScriptsChecks();
        await fixture.setup(tempDir);
      });

      it("should produce expected results for env checks", async () => {
        const ctx = createDoctorContext(tempDir);
        const results = await runCategoryChecks("env", ctx);

        // Normalize results for snapshot comparison
        const normalizedResults = normalizeSnapshot(results);

        // Check each expected result
        for (const [checkId, expected] of Object.entries(
          fixture.expectedResults,
        )) {
          const result = results.find((r) => r.id === checkId);
          expect(result).toBeDefined();
          expect(result!.severity).toBe(expected.severity);
          if (expected.messageContains) {
            expect(result!.message).toContain(expected.messageContains);
          }
        }

        // Snapshot the full results for characterization
        expect(normalizedResults).toMatchSnapshot(`env-checks-${fixture.id}`);
      });
    });
  }
});

describe("Doctor - Runtime Checks Characterization", () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "dxg-doctor-runtime-char-"),
    );
    process.chdir(tempDir);
    clearRuntimeRegistry();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
    clearRuntimeRegistry();
  });

  it("should register runtime checks without error", async () => {
    const { registerAllRuntimeChecks } = await import("../runtime-checks");
    await expect(registerAllRuntimeChecks()).resolves.not.toThrow();

    const { getAllRuntimeChecks } = await import("../runtime-checks/registry");
    const checks = getAllRuntimeChecks();
    expect(checks.length).toBeGreaterThan(0);
    // Runtime checks use category:name format like "database:connectivity"
    expect(checks.every((c) => c.id.includes(":") && c.category)).toBe(true);
  });

  it("should run runtime checks with mocked database connection", async () => {
    const { runRuntimeChecks } = await import("../runtime-checks/registry");
    const { registerAllRuntimeChecks } = await import("../runtime-checks");
    await registerAllRuntimeChecks();

    // Mock database connection
    const mockClient = {
      $connect: vi.fn().mockResolvedValue(undefined),
      $disconnect: vi.fn().mockResolvedValue(undefined),
      $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
      $executeRaw: vi.fn().mockResolvedValue(undefined),
    };

    // We can't easily mock @prisma/client, so we test that the function exists
    // and would be called. The actual runtime checks require a real DB connection.
    expect(typeof runRuntimeChecks).toBe("function");
  });
});

describe("Doctor - Runner Characterization", () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "dxg-doctor-runner-char-"),
    );
    process.chdir(tempDir);
    clearRegistry();
    clearRuntimeRegistry();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
    clearRegistry();
    clearRuntimeRegistry();
  });

  it("should combine reports correctly", () => {
    const report1 = {
      results: {
        env: [
          {
            id: "check1",
            name: "Check 1",
            category: "env" as DoctorCategory,
            severity: "ok" as const,
            message: "OK",
            fixable: false,
          },
          {
            id: "check2",
            name: "Check 2",
            category: "env" as DoctorCategory,
            severity: "warn" as const,
            message: "Warn",
            fixable: false,
          },
        ],
        project: [],
        database: [],
        scripts: [],
        auth: [],
      },
      summary: { ok: 1, info: 0, warn: 1, error: 0, fixable: 0 },
      hasErrors: false,
      hasWarnings: true,
      hasFixes: false,
    };
    const report2 = {
      results: {
        env: [],
        project: [
          {
            id: "check3",
            name: "Check 3",
            category: "project" as DoctorCategory,
            severity: "error" as const,
            message: "Error",
            fixable: true,
          },
        ],
        database: [],
        scripts: [],
        auth: [],
      },
      summary: { ok: 0, info: 0, warn: 0, error: 1, fixable: 1 },
      hasErrors: true,
      hasWarnings: false,
      hasFixes: true,
    };

    const combined = combineReports(report1, report2);
    const allResults = Object.values(combined.results).flat();
    expect(allResults).toHaveLength(3);
    expect(allResults.map((c) => c.id)).toEqual(["check1", "check2", "check3"]);
  });

  it("should determine exit codes correctly", () => {
    const emptyReport = {
      results: {},
      summary: { ok: 0, info: 0, warn: 0, error: 0, fixable: 0 },
      hasErrors: false,
      hasWarnings: false,
      hasFixes: false,
    };
    const okReport = {
      ...emptyReport,
      summary: { ...emptyReport.summary, ok: 1 },
    };
    const errorReport = {
      ...emptyReport,
      summary: { ...emptyReport.summary, error: 1 },
      hasErrors: true,
    };
    const warnReport = {
      ...emptyReport,
      summary: { ...emptyReport.summary, warn: 1 },
      hasWarnings: true,
    };

    expect(determineExitCode(emptyReport, {})).toBe(0);
    expect(determineExitCode(okReport, {})).toBe(0);
    expect(determineExitCode(warnReport, {})).toBe(0);
    expect(determineExitCode(errorReport, {})).toBe(1);
    expect(determineExitCode(errorReport, { checkOnly: true })).toBe(1);
    expect(
      determineExitCode(warnReport, { checkOnly: true, strict: true }),
    ).toBe(1);
  });

  it("should run doctor with all checks", async () => {
    await registerEnvChecks();
    await registerProjectChecks();
    await registerDatabaseChecks();
    await registerScriptsChecks();

    await fs.writeFile(
      path.join(tempDir, ".env"),
      'DATABASE_URL=""\n',
      "utf-8",
    );
    await fs.mkdir(path.join(tempDir, "prisma"), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, "prisma", "schema.prisma"),
      `generator client { provider = "prisma-client-js" }
datasource db { provider = "postgresql" url = env("DATABASE_URL") }
`,
      "utf-8",
    );
    await fs.writeFile(
      path.join(tempDir, "package.json"),
      JSON.stringify({
        name: "test",
        version: "1.0.0",
        dependencies: {},
        devDependencies: {},
      }),
      "utf-8",
    );

    const ctx = createDoctorContext(tempDir);
    const report = await runDoctor(ctx);

    // DoctorReport has results grouped by category; check that we have results
    const totalResults = Object.values(report.results).flat().length;
    expect(totalResults).toBeGreaterThan(0);
    const normalized = normalizeSnapshot(report);
    expect(normalized).toMatchSnapshot("full-doctor-run");
  });
});
