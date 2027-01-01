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
  getFsMockStore,
  resetMocks,
  cleanupGlobals,
  makeContext,
  getUnifiedPromptsAskMock,
} from "./test-setup";

describe("Database Generator - ORM Selection", () => {
  let originalCwd: string;
  let tempDir: string;
  let originalIsTTY: boolean;

  beforeEach(async () => {
    originalCwd = process.cwd();
    originalIsTTY = process.stdout.isTTY;
    try {
      vi.stubEnv("CI", "");
      Object.defineProperty(process.stdout, "isTTY", {
        value: true,
        writable: true,
        configurable: true,
      });
      tempDir = path.join(os.tmpdir(), `dxg-orm-test-${Date.now()}`);
      fs.mkdirSync(tempDir, { recursive: true });
      process.chdir(tempDir);
      resetMocks();
      await fs.writeFile("package.json", '{"devDependencies":{}}', { encoding: "utf8" });
    } catch (e) {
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
    Object.defineProperty(process.stdout, "isTTY", {
      value: originalIsTTY,
      writable: true,
      configurable: true,
    });
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  afterAll(() => {
    cleanupGlobals();
  });

  test("prompts for ORM selection when --orm flag not provided (interactive)", async () => {
    const mockContext = makeContext();
    const databaseGenerator = getDatabaseGenerator();
    const unifiedPromptsAskMock = getUnifiedPromptsAskMock();
    const fsMockStore = getFsMockStore();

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
    const databaseGenerator = getDatabaseGenerator();
    const unifiedPromptsAskMock = getUnifiedPromptsAskMock();
    const fsMockStore = getFsMockStore();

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
    const databaseGenerator = getDatabaseGenerator();
    const unifiedPromptsAskMock = getUnifiedPromptsAskMock();
    const fsMockStore = getFsMockStore();

    // Ensure Next.js App Router structure exists for validateProjectContext
    fsMockStore._directories.add("app");
    await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
      encoding: "utf8",
    });

    // Drizzle is a placeholder: the run fails with a clear error
    unifiedPromptsAskMock
      .mockResolvedValueOnce({ provider: "sqlite" })
      .mockResolvedValueOnce({ configureDatabaseUrl: false })
      .mockResolvedValueOnce({ installPrismaSkills: false, databaseScripts: "recommended" })
      .mockResolvedValueOnce({ helperPath: "lib/prisma.ts" });

    await expect(
      databaseGenerator.run({ orm: "drizzle" }, mockContext),
    ).rejects.toThrow("Drizzle ORM is not yet supported");
  });

  test("handles ORM selection: user picks drizzle interactively", async () => {
    const mockContext = makeContext();
    const databaseGenerator = getDatabaseGenerator();
    const unifiedPromptsAskMock = getUnifiedPromptsAskMock();
    const fsMockStore = getFsMockStore();

    // Ensure Next.js App Router structure exists for validateProjectContext
    fsMockStore._directories.add("app");
    await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
      encoding: "utf8",
    });

    // User picks drizzle in ORM prompt
    unifiedPromptsAskMock
      .mockResolvedValueOnce({ orm: "drizzle" })
      .mockResolvedValueOnce({ provider: "sqlite" })
      .mockResolvedValueOnce({ configureDatabaseUrl: false })
      .mockResolvedValueOnce({ installPrismaSkills: false, databaseScripts: "recommended" })
      .mockResolvedValueOnce({ helperPath: "lib/prisma.ts" });

    await expect(
      databaseGenerator.run({}, mockContext),
    ).rejects.toThrow("Drizzle ORM is not yet supported");
  });

  test("handles ORM selection: user picks prisma interactively", async () => {
    const mockContext = makeContext();
    const databaseGenerator = getDatabaseGenerator();
    const unifiedPromptsAskMock = getUnifiedPromptsAskMock();
    const fsMockStore = getFsMockStore();

    // Ensure Next.js App Router structure exists for validateProjectContext
    fsMockStore._directories.add("app");
    await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
      encoding: "utf8",
    });

    unifiedPromptsAskMock
      .mockResolvedValueOnce({ orm: "prisma" })
      .mockResolvedValueOnce({ provider: "sqlite" })
      .mockResolvedValueOnce({ configureDatabaseUrl: false })
      .mockResolvedValueOnce({ installPrismaSkills: false, databaseScripts: "recommended" })
      .mockResolvedValueOnce({ helperPath: "lib/prisma.ts" });

    await databaseGenerator.run({}, mockContext);

    // Should proceed normally
    expect(unifiedPromptsAskMock).toHaveBeenCalled();
  });

  test("cancellation on ORM prompt exits cleanly", async () => {
    const mockContext = makeContext();
    const databaseGenerator = getDatabaseGenerator();
    const unifiedPromptsAskMock = getUnifiedPromptsAskMock();
    const fsMockStore = getFsMockStore();

    fsMockStore._directories.add("app");
    await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
      encoding: "utf8",
    });

    // Simulate cancellation on ORM prompt
    unifiedPromptsAskMock.mockResolvedValueOnce(Symbol.for("clack:cancel"));

    await expect(databaseGenerator.run({}, mockContext)).rejects.toThrow();
  });

  test("invalid --orm value throws ValidationError", async () => {
    const mockContext = makeContext();
    const databaseGenerator = getDatabaseGenerator();
    const fsMockStore = getFsMockStore();

    fsMockStore._directories.add("app");
    await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
      encoding: "utf8",
    });

    await expect(
      databaseGenerator.run({ orm: "invalid-orm" }, mockContext),
    ).rejects.toThrow("Invalid ORM: invalid-orm");
  });

  test("non-interactive mode with --orm drizzle fails instead of exiting gracefully", async () => {
    const mockContext = makeContext({ nonInteractive: true });
    const databaseGenerator = getDatabaseGenerator();
    const fsMockStore = getFsMockStore();

    fsMockStore._directories.add("app");
    await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
      encoding: "utf8",
    });

    await expect(
      databaseGenerator.run({ orm: "drizzle" }, mockContext),
    ).rejects.toThrow("Drizzle ORM is not yet supported");
  });
});