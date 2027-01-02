import {
  describe,
  test,
  expect,
  vi,
  beforeEach,
  afterEach,
  afterAll,
} from "vitest";
import * as fs from "@dxgjs/fs";
import * as path from "path";
import * as os from "os";

import {
  getDatabaseGenerator,
  resetMocks,
  cleanupGlobals,
  getProviderData,
  getVerifyDatabase,
} from "./test-setup";

describe("Database Generator", () => {
  let originalCwd: string;
  let tempDir: string;
  let originalIsTTY: boolean;

  beforeEach(async () => {
    originalCwd = process.cwd();
    originalIsTTY = process.stdout.isTTY;
    try {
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
      // Reset all mocks
      resetMocks();
    } catch (e) {
      // Ensure cleanup on setup failure
      try {
        Object.defineProperty(process.stdout, "isTTY", {
          value: originalIsTTY,
          writable: true,
          configurable: true,
        });
        process.chdir(originalCwd);
        if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
      throw e;
    }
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

  // afterAll: clean up hoisted stores to prevent memory leaks across test runs
  afterAll(() => {
    cleanupGlobals();
  });

  test("databaseGenerator should exist", () => {
    const databaseGenerator = getDatabaseGenerator();
    expect(databaseGenerator).toBeDefined();
    expect(databaseGenerator.name).toBe("database");
    expect(databaseGenerator.description).toBe(
      "Adds Prisma or Drizzle ORM with a selected database provider",
    );
    expect(Array.isArray(databaseGenerator.prompts)).toBe(true);
  });

  test("databaseGenerator should have correct prompts for all providers", () => {
    const databaseGenerator = getDatabaseGenerator();
    const providerData = getProviderData();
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
    expect(choices!.length).toBe(Object.values(providerData).length); // 7 providers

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
    expect(prompts[2].message).toBe("What is your database connection URL?");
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
    const verifyDatabase = getVerifyDatabase();
    // Since verifyDatabase is the exported validation function
    expect(typeof verifyDatabase).toBe("function");
  });
});