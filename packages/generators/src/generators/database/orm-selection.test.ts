import { describe, test, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import * as fs from '@dxgjs/fs';
import * as fsNode from 'fs';
import * as path from 'path';
import * as os from 'os';

import {
  getGetPrompts,
  getDatabasePrompts,
  getFsMockStore,
  resetMocks,
  cleanupGlobals,
  makeContext,
} from './test-setup';
import type { DatabaseInspection } from './inspect';

describe('Database Generator - ORM Selection (getPrompts)', () => {
  let originalCwd: string;
  let tempDir: string;
  let originalIsTTY: boolean;
  let mockContext: ReturnType<typeof makeContext>;
  let mockInspection: DatabaseInspection;
  let fsMockStore: ReturnType<typeof getFsMockStore>;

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
      tempDir = path.join(os.tmpdir(), `dxg-orm-test-${Date.now()}`);
      fs.mkdirSync(tempDir, { recursive: true });
      process.chdir(tempDir);
      resetMocks();
      await fs.writeFile('package.json', '{"devDependencies":{}}', {
        encoding: 'utf8',
      });

      fsMockStore = getFsMockStore();
      fsMockStore._directories.add('app');
      await fs.writeFile(
        'package.json',
        '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}',
        {
          encoding: 'utf8',
        }
      );

      mockContext = makeContext({ dryRun: true });
      mockInspection = {
        schemaExists: false,
        configExists: false,
        prismaDirExists: false,
        prismaDirEmpty: false,
        schemaHasGenerator: false,
        generatorOutput: 'lib/generated/prisma',
        generatorOutputEscapesRoot: false,
        datasourceLegacyForm: false,
        prismaVersion: 'missing',
        prismaDeclaredSpec: undefined,
        clientVersion: 'missing',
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
    } catch (e) {
      try {
        Object.defineProperty(process.stdout, 'isTTY', {
          value: originalIsTTY,
          writable: true,
          configurable: true,
        });
      } catch {
        // Ignore cleanup errors
      }
      process.chdir(originalCwd);
      if (tempDir) fsNode.rmSync(tempDir, { recursive: true, force: true });
      throw e;
    }
  });

  afterEach(async () => {
    try {
      Object.defineProperty(process.stdout, 'isTTY', {
        value: originalIsTTY,
        writable: true,
        configurable: true,
      });
      process.chdir(originalCwd);
      if (tempDir) {
        fsNode.rmSync(tempDir, { recursive: true, force: true });
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  afterAll(() => {
    cleanupGlobals();
  });

  test('databasePrompts static array has correct structure', () => {
    const databasePrompts = getDatabasePrompts();
    // Verify the static prompts array has all 6 prompts in correct order
    expect(databasePrompts).toHaveLength(6);
    expect(databasePrompts[0].name).toBe('orm');
    expect(databasePrompts[0].type).toBe('select');
    expect(databasePrompts[0].message).toBe('Which ORM would you like to use?');
    expect(databasePrompts[0].initialValue).toBe('prisma');
    expect(databasePrompts[0].choices).toHaveLength(2);
    const choices = databasePrompts[0].choices!;
    expect(choices[0]).toEqual({
      name: 'Prisma',
      value: 'prisma',
      hint: 'Next-generation ORM with schema & migrations',
    });
    expect(choices[1]).toEqual({
      name: 'Drizzle',
      value: 'drizzle',
      hint: 'Lightweight & SQL-like TypeScript ORM (Coming soon)',
    });

    expect(databasePrompts[1].name).toBe('provider');
    expect(databasePrompts[1].type).toBe('select');
    expect(databasePrompts[1].message).toBe('Which database provider would you like to use?');

    expect(databasePrompts[2].name).toBe('databaseUrl');
    expect(databasePrompts[2].type).toBe('text');

    expect(databasePrompts[3].name).toBe('installPrismaSkills');
    expect(databasePrompts[3].type).toBe('confirm');

    expect(databasePrompts[4].name).toBe('databaseScripts');
    expect(databasePrompts[4].type).toBe('select');

    expect(databasePrompts[5].name).toBe('helperPath');
    expect(databasePrompts[5].type).toBe('text');
  });

  test('getPrompts includes ORM prompt when --orm not provided and interactive', async () => {
    const getPrompts = getGetPrompts();
    // Use dryRun: false for interactive mode (dryRun: true suppresses ORM prompt)
    const interactiveContext = makeContext({ dryRun: false });
    const prompts = await getPrompts({
      ctx: interactiveContext,
      answers: {},
      detection: {
        inspection: mockInspection,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    // First prompt should be ORM selection
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts[0].name).toBe('orm');
    expect(prompts[0].message).toBe('Which ORM would you like to use?');
    expect(prompts[0].type).toBe('select');
  });

  test('getPrompts skips ORM prompt when --orm prisma provided', async () => {
    const getPrompts = getGetPrompts();
    const prompts = await getPrompts({
      ctx: mockContext,
      answers: { orm: 'prisma' },
      detection: {
        inspection: mockInspection,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    // First prompt should be provider, not orm
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts[0].name).toBe('provider');
    expect(prompts[0].name).not.toBe('orm');
  });

  test('getPrompts skips ORM prompt when --orm drizzle provided', async () => {
    const getPrompts = getGetPrompts();
    const prompts = await getPrompts({
      ctx: mockContext,
      answers: { orm: 'drizzle' },
      detection: {
        inspection: mockInspection,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    // First prompt should be provider, not orm
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts[0].name).toBe('provider');
  });

  test('getPrompts includes provider prompt when provider not provided', async () => {
    const getPrompts = getGetPrompts();
    const prompts = await getPrompts({
      ctx: mockContext,
      answers: { orm: 'prisma' },
      detection: {
        inspection: mockInspection,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    // Should have provider prompt (index 0 since ORM is skipped)
    expect(prompts.some(p => p.name === 'provider')).toBe(true);
  });

  test('getPrompts includes databaseUrl prompt when not provided and no existing DATABASE_URL', async () => {
    const getPrompts = getGetPrompts();
    const prompts = await getPrompts({
      ctx: mockContext,
      answers: { orm: 'prisma', provider: 'postgresql' },
      detection: {
        inspection: mockInspection,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    expect(prompts.some(p => p.name === 'databaseUrl')).toBe(true);
  });

  test('getPrompts skips databaseUrl prompt when DATABASE_URL exists in .env', async () => {
    const getPrompts = getGetPrompts();
    const inspectionWithEnvUrl: DatabaseInspection = {
      ...mockInspection,
      envExists: true,
      envHasDatabaseUrl: true,
      envContent: 'DATABASE_URL="postgresql://user:pass@localhost/db"',
    };

    const prompts = await getPrompts({
      ctx: mockContext,
      answers: { orm: 'prisma', provider: 'postgresql' },
      detection: {
        inspection: inspectionWithEnvUrl,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    expect(prompts.some(p => p.name === 'databaseUrl')).toBe(false);
  });

  test('getPrompts includes installPrismaSkills prompt when not provided', async () => {
    const getPrompts = getGetPrompts();
    const prompts = await getPrompts({
      ctx: mockContext,
      answers: {
        orm: 'prisma',
        provider: 'postgresql',
        databaseUrl: 'postgresql://user:pass@localhost/db',
      },
      detection: {
        inspection: mockInspection,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    expect(prompts.some(p => p.name === 'installPrismaSkills')).toBe(true);
  });

  test('getPrompts includes databaseScripts prompt when not provided', async () => {
    const getPrompts = getGetPrompts();
    const prompts = await getPrompts({
      ctx: mockContext,
      answers: {
        orm: 'prisma',
        provider: 'postgresql',
        databaseUrl: 'postgresql://user:pass@localhost/db',
        installPrismaSkills: false,
      },
      detection: {
        inspection: mockInspection,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    expect(prompts.some(p => p.name === 'databaseScripts')).toBe(true);
  });

  test('getPrompts auto-resolves helperPath when single valid candidate exists', async () => {
    const getPrompts = getGetPrompts();
    const inspectionWithHelper: DatabaseInspection = {
      ...mockInspection,
      helperCandidates: ['lib/prisma.ts'],
    };

    const prompts = await getPrompts({
      ctx: mockContext,
      answers: {
        orm: 'prisma',
        provider: 'postgresql',
        databaseUrl: 'postgresql://user:pass@localhost/db',
        installPrismaSkills: false,
        databaseScripts: 'recommended',
      },
      detection: {
        inspection: inspectionWithHelper,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    // Should NOT have helperPath prompt since it's auto-resolved
    expect(prompts.some(p => p.name === 'helperPath')).toBe(false);
  });

  test('getPrompts includes helperPath prompt when multiple valid candidates exist', async () => {
    const getPrompts = getGetPrompts();
    const inspectionWithHelpers: DatabaseInspection = {
      ...mockInspection,
      helperCandidates: ['lib/prisma.ts', 'src/lib/prisma.ts'],
    };

    const prompts = await getPrompts({
      ctx: mockContext,
      answers: {
        orm: 'prisma',
        provider: 'postgresql',
        databaseUrl: 'postgresql://user:pass@localhost/db',
        installPrismaSkills: false,
        databaseScripts: 'recommended',
      },
      detection: {
        inspection: inspectionWithHelpers,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    expect(prompts.some(p => p.name === 'helperPath')).toBe(true);
  });

  test('getPrompts includes helperPath prompt when no valid candidates exist', async () => {
    const getPrompts = getGetPrompts();
    const prompts = await getPrompts({
      ctx: mockContext,
      answers: {
        orm: 'prisma',
        provider: 'postgresql',
        databaseUrl: 'postgresql://user:pass@localhost/db',
        installPrismaSkills: false,
        databaseScripts: 'recommended',
      },
      detection: {
        inspection: mockInspection,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    expect(prompts.some(p => p.name === 'helperPath')).toBe(true);
  });

  test('getPrompts respects nonInteractive mode - skips ORM prompt but shows others', async () => {
    const getPrompts = getGetPrompts();
    const nonInteractiveContext = makeContext({
      dryRun: true,
      nonInteractive: true,
    });

    const prompts = await getPrompts({
      ctx: nonInteractiveContext,
      answers: {},
      detection: {
        inspection: mockInspection,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    // In non-interactive mode, ORM prompt is skipped (defaults to prisma in validate)
    // but other prompts (provider, databaseUrl, skills, scripts, helperPath) should still show
    expect(prompts.some(p => p.name === 'orm')).toBe(false);
    expect(prompts.some(p => p.name === 'provider')).toBe(true);
    expect(prompts.some(p => p.name === 'databaseUrl')).toBe(true);
    expect(prompts.some(p => p.name === 'installPrismaSkills')).toBe(true);
    expect(prompts.some(p => p.name === 'databaseScripts')).toBe(true);
    expect(prompts.some(p => p.name === 'helperPath')).toBe(true);
  });

  test('getPrompts respects CI env - no ORM prompt', async () => {
    const getPrompts = getGetPrompts();
    vi.stubEnv('CI', 'true');

    const prompts = await getPrompts({
      ctx: mockContext,
      answers: {},
      detection: {
        inspection: mockInspection,
        hasPrereqs: true,
        data: {
          prismaState: { installed: false, provider: null, schemaPath: null },
          orm: 'prisma' as const,
        },
      },
    });

    // In CI, should not prompt for ORM (defaults to prisma in validate)
    expect(prompts.some(p => p.name === 'orm')).toBe(false);
    // But should still prompt for provider if not provided
    expect(prompts.some(p => p.name === 'provider')).toBe(true);
  });
});
