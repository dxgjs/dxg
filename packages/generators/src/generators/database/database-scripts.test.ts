/**
 * Database scripts phase — prompt contract tests.
 *
 * These tests verify the databaseScripts prompt behavior without running
 * the full generator pipeline (which uses the real template renderer and
 * causes OOM). We test getPrompts directly and verify prompt structure.
 */

import {
  describe,
  test,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
} from "vitest";
import type { GeneratorPrompt } from "../../types";

import {
  getGetPrompts,
  getDatabasePrompts,
  resetMocks,
  cleanupGlobals,
} from "./test-setup";

describe("Database Generator - Database Scripts Prompts", () => {
  beforeEach(() => {
    resetMocks();
  });

  afterEach(() => {
    cleanupGlobals();
  });

  test("databaseScripts prompt exists in prompts array", () => {
    const databasePrompts = getDatabasePrompts();
    const scriptsPrompt = databasePrompts.find((p) => p.name === "databaseScripts");
    expect(scriptsPrompt).toBeDefined();
    expect(scriptsPrompt!.type).toBe("select");
    expect(scriptsPrompt!.message).toMatch(/database scripts/i);
  });

  test("databaseScripts prompt has correct choices", () => {
    const databasePrompts = getDatabasePrompts();
    const scriptsPrompt = databasePrompts.find((p) => p.name === "databaseScripts");
    expect(scriptsPrompt).toBeDefined();
    const choices = scriptsPrompt!.choices as Array<{ name: string; value: string }>;
    const values = choices.map((c) => c.value);
    expect(values).toContain("recommended");
    expect(values).toContain("customize");
    expect(values).toContain("skip");
  });

  test("databaseScripts prompt default is recommended", () => {
    const databasePrompts = getDatabasePrompts();
    const scriptsPrompt = databasePrompts.find((p) => p.name === "databaseScripts");
    expect(scriptsPrompt).toBeDefined();
    expect(scriptsPrompt!.default).toBe("recommended");
  });

  test("getPrompts includes databaseScripts when not provided via CLI", () => {
    const getPrompts = getGetPrompts();
    const prompts = getPrompts({
      answers: {},
      ctx: {
        dryRun: false,
        nonInteractive: false,
      } as any,
      detection: {
        inspection: {
          envHasDatabaseUrl: false,
          helperCandidates: [],
        },
      } as any,
    });

    const scriptsPrompt = prompts.find((p: GeneratorPrompt) => p.name === "databaseScripts");
    expect(scriptsPrompt).toBeDefined();
    expect(scriptsPrompt!.type).toBe("select");
  });

  test("getPrompts excludes databaseScripts when provided via CLI", () => {
    const getPrompts = getGetPrompts();
    const prompts = getPrompts({
      answers: { databaseScripts: "recommended" },
      ctx: {
        dryRun: false,
        nonInteractive: false,
      } as any,
      detection: {
        inspection: {
          envHasDatabaseUrl: false,
          helperCandidates: [],
        },
      } as any,
    });

    const scriptsPrompt = prompts.find((p: GeneratorPrompt) => p.name === "databaseScripts");
    expect(scriptsPrompt).toBeUndefined();
  });

  test("getPrompts includes databaseScripts when not provided (even in non-interactive)", () => {
    // Note: getPrompts only filters based on answers, not ctx flags.
    // The ctx filtering (dryRun, nonInteractive, CI) happens in validatePhase.
    const getPrompts = getGetPrompts();
    const prompts = getPrompts({
      answers: {},
      ctx: {
        dryRun: false,
        nonInteractive: true,
      } as any,
      detection: {
        inspection: {
          envHasDatabaseUrl: false,
          helperCandidates: [],
        },
      } as any,
    });

    const scriptsPrompt = prompts.find((p: GeneratorPrompt) => p.name === "databaseScripts");
    expect(scriptsPrompt).toBeDefined();
  });

  test("databaseScripts prompt message is correct", () => {
    const databasePrompts = getDatabasePrompts();
    const scriptsPrompt = databasePrompts.find((p) => p.name === "databaseScripts");
    expect(scriptsPrompt).toBeDefined();
    expect(scriptsPrompt!.message).toBe("How would you like to configure database scripts?");
  });

  test("databaseScripts choices have correct structure", () => {
    const databasePrompts = getDatabasePrompts();
    const scriptsPrompt = databasePrompts.find((p) => p.name === "databaseScripts");
    expect(scriptsPrompt).toBeDefined();
    const choices = scriptsPrompt!.choices as Array<{ name: string; value: string }>;

    const recommendedChoice = choices.find((c) => c.value === "recommended");
    expect(recommendedChoice).toBeDefined();
    expect(recommendedChoice!.name).toMatch(/recommended/i);

    const customizeChoice = choices.find((c) => c.value === "customize");
    expect(customizeChoice).toBeDefined();
    expect(customizeChoice!.name).toMatch(/custom/i);

    const skipChoice = choices.find((c) => c.value === "skip");
    expect(skipChoice).toBeDefined();
    expect(skipChoice!.name).toMatch(/skip/i);
  });

  test("databaseScripts prompt is at correct index (4)", () => {
    const databasePrompts = getDatabasePrompts();
    // Index 0: ORM, 1: provider, 2: databaseUrl, 3: installPrismaSkills, 4: databaseScripts
    const scriptsPrompt = databasePrompts[4];
    expect(scriptsPrompt).toBeDefined();
    expect(scriptsPrompt!.name).toBe("databaseScripts");
  });
});

describe("Database Generator - Database Scripts Integration (smoke tests)", () => {
  beforeEach(() => {
    resetMocks();
  });

  afterEach(() => {
    cleanupGlobals();
  });

  // Import resolveDatabaseScripts from the database-meta module
  // We use a dynamic import to avoid issues with package resolution
  let resolveDatabaseScripts: (mode: string | string[], provider: string) => string[];

  beforeAll(async () => {
    const dbMeta = await import("@dxgjs/database-meta");
    resolveDatabaseScripts = dbMeta.resolveDatabaseScripts;
  });

  test("recommended scripts list for SQLite includes db:generate, db:push", () => {
    const scripts = resolveDatabaseScripts("recommended", "sqlite");
    expect(scripts).toContain("db:generate");
    expect(scripts).toContain("db:push");
    expect(scripts).not.toContain("db:migrate");
  });

  test("recommended scripts list for PostgreSQL includes db:generate, db:push, db:pull, db:studio", () => {
    const scripts = resolveDatabaseScripts("recommended", "postgresql");
    expect(scripts).toContain("db:generate");
    expect(scripts).toContain("db:push");
    expect(scripts).toContain("db:pull");
    expect(scripts).toContain("db:studio");
    expect(scripts).not.toContain("db:migrate");
  });

  test("skip option returns empty array", () => {
    const scripts = resolveDatabaseScripts("skip", "sqlite");
    expect(scripts).toEqual([]);
  });

  test("customize returns the provided scripts", () => {
    const scripts = resolveDatabaseScripts(["db:generate", "db:studio"], "sqlite");
    expect(scripts).toEqual(["db:generate", "db:studio"]);
  });

  test("unknown script option defaults to recommended", () => {
    const scripts = resolveDatabaseScripts("unknown" as any, "sqlite");
    expect(scripts).toContain("db:generate");
    expect(scripts).toContain("db:push");
  });
});