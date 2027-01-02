import { describe, test, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import * as fs from '@dxgjs/fs';
import * as path from 'path';
import * as os from 'os';

import { getPlanDatabase, getFsMockStore, resetMocks, cleanupGlobals } from './test-setup';

describe('Database Generator - Planning', () => {
  let originalCwd: string;
  let tempDir: string;
  let originalIsTTY: boolean;

  beforeEach(async () => {
    originalCwd = process.cwd();
    originalIsTTY = process.stdout.isTTY;
    try {
      vi.stubEnv('CI', '');
      Object.defineProperty(process.stdout, 'isTTY', {
        value: true,
        writable: true,
        configurable: true,
      });
      tempDir = path.join(os.tmpdir(), `dxg-plan-test-${Date.now()}`);
      fs.mkdirSync(tempDir, { recursive: true });
      process.chdir(tempDir);
      resetMocks();
      await fs.writeFile('package.json', '{"devDependencies":{}}', {
        encoding: 'utf8',
      });
    } catch (e) {
      try {
        Object.defineProperty(process.stdout, 'isTTY', {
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
    Object.defineProperty(process.stdout, 'isTTY', {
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

  test('should plan correctly for SQLite provider with default helper path', async () => {
    const planDatabase = getPlanDatabase();
    const plan = await planDatabase({ provider: 'sqlite' });
    expect(plan.provider).toBe('sqlite');
    expect(plan.helperPath).toBe('lib/prisma.ts');
    expect(plan.generatorOutput).toBe('lib/generated/prisma');
    expect(plan.devPackages.some(p => p.startsWith('prisma@'))).toBe(true);
    expect(plan.regularPackages.some(p => p.startsWith('@prisma/client@'))).toBe(true);
  });

  test('should plan correctly for SQLite provider with custom helper path', async () => {
    const planDatabase = getPlanDatabase();
    const plan = await planDatabase({
      provider: 'sqlite',
      helperPath: 'lib2/prisma.ts',
    });
    expect(plan.provider).toBe('sqlite');
    expect(plan.helperPath).toBe('lib2/prisma.ts');
    expect(plan.generatorOutput).toBe('lib2/generated/prisma');
  });

  test('should plan correctly for PostgreSQL provider with default helper path', async () => {
    const planDatabase = getPlanDatabase();
    const plan = await planDatabase({ provider: 'postgresql' });
    expect(plan.provider).toBe('postgresql');
    expect(plan.helperPath).toBe('lib/prisma.ts');
    expect(plan.generatorOutput).toBe('lib/generated/prisma');
  });

  test('should plan correctly for PostgreSQL provider with custom helper path', async () => {
    const planDatabase = getPlanDatabase();
    const plan = await planDatabase({
      provider: 'postgresql',
      helperPath: 'lib2/prisma.ts',
    });
    expect(plan.provider).toBe('postgresql');
    expect(plan.helperPath).toBe('lib2/prisma.ts');
    expect(plan.generatorOutput).toBe('lib2/generated/prisma');
  });

  test('should plan correctly for MySQL provider with default helper path', async () => {
    const planDatabase = getPlanDatabase();
    const plan = await planDatabase({ provider: 'mysql' });
    expect(plan.provider).toBe('mysql');
    expect(plan.helperPath).toBe('lib/prisma.ts');
  });

  test('should plan correctly for SQL Server provider with default helper path', async () => {
    const planDatabase = getPlanDatabase();
    const plan = await planDatabase({ provider: 'sqlserver' });
    expect(plan.provider).toBe('sqlserver');
    expect(plan.helperPath).toBe('lib/prisma.ts');
  });

  test('should plan correctly for CockroachDB provider with default helper path', async () => {
    const planDatabase = getPlanDatabase();
    const plan = await planDatabase({ provider: 'cockroachdb' });
    expect(plan.provider).toBe('cockroachdb');
    expect(plan.helperPath).toBe('lib/prisma.ts');
  });

  test('should plan correctly for PlanetScale provider with default helper path', async () => {
    const planDatabase = getPlanDatabase();
    const plan = await planDatabase({ provider: 'planetscale' });
    expect(plan.provider).toBe('planetscale');
    expect(plan.helperPath).toBe('lib/prisma.ts');
  });

  test('should plan correctly for Prisma Postgres provider with default helper path', async () => {
    const planDatabase = getPlanDatabase();
    const plan = await planDatabase({ provider: 'prismapostgres' });
    expect(plan.provider).toBe('prismapostgres');
    expect(plan.helperPath).toBe('lib/prisma.ts');
  });

  test("uses the user schema's declared generator output when the schema owns one", async () => {
    const planDatabase = getPlanDatabase();

    // Create a mock inspection with a custom generator output
    const mockInspection = {
      schemaExists: true,
      schemaHasGenerator: true,
      generatorOutput: 'custom/output/path',
      generatorOutputEscapesRoot: false,
      // Other required fields with defaults
      configExists: false,
      prismaDirExists: true,
      prismaDirEmpty: false,
      datasourceLegacyForm: false,
      prismaVersion: 'missing' as const,
      prismaDeclaredSpec: undefined,
      clientVersion: 'missing' as const,
      clientDeclaredSpec: undefined,
      providerDependenciesMissing: [],
      seedRunnerDeclared: false,
      prismaInstalled: false,
      clientInstalled: false,
      envExists: false,
      envHasDatabaseUrl: false,
      envContent: undefined,
      helperCandidates: [],
      defaultHelperPath: 'lib/prisma.ts',
    };

    const plan = await planDatabase({ provider: 'postgresql' }, mockInspection);
    expect(plan.generatorOutput).toBe('custom/output/path');
  });

  test("falls back to the helper-derived default when the schema's output escapes the root", async () => {
    const planDatabase = getPlanDatabase();
    const fsMockStore = getFsMockStore();

    // Schema output that would escape project root
    fsMockStore._files.set(
      'prisma/schema.prisma',
      `generator client {
  provider = "prisma-client"
  output = "../../outside/root"
}
datasource db {
  provider = "postgresql"
}`
    );
    fsMockStore._directories.add('prisma');

    const plan = await planDatabase({ provider: 'postgresql' });
    // Should fall back to default helper-derived path
    expect(plan.generatorOutput).toBe('lib/generated/prisma');
  });

  test('falls back to the helper-derived default when the schema has no generator block', async () => {
    const planDatabase = getPlanDatabase();
    const fsMockStore = getFsMockStore();

    // Schema without generator block
    fsMockStore._files.set(
      'prisma/schema.prisma',
      `datasource db {
  provider = "postgresql"
}`
    );
    fsMockStore._directories.add('prisma');

    const plan = await planDatabase({ provider: 'postgresql' });
    expect(plan.generatorOutput).toBe('lib/generated/prisma');
  });

  test('falls back to the helper-derived default on a fresh project (no schema)', async () => {
    const planDatabase = getPlanDatabase();

    // No schema.prisma at all
    const plan = await planDatabase({ provider: 'postgresql' });
    expect(plan.generatorOutput).toBe('lib/generated/prisma');
  });
});
