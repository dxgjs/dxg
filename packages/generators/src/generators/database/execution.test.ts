import { describe, test, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import * as fs from 'fs';
import type { ProjectAwareness } from '@dxgjs/workspace';
import * as path from 'path';
import * as os from 'os';

import {
  getExecuteDatabase,
  getFsMockStore,
  resetMocks,
  cleanupGlobals,
  makeInstaller,
  getFsMock,
} from './test-setup';

describe('Database Generator - Execution (executeDatabase)', () => {
  let originalCwd: string;
  let tempDir: string;
  let originalIsTTY: boolean;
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
      tempDir = path.join(
        os.tmpdir(),
        `dxg-exec-test-${Date.now()}-${Math.random().toString(36).substring(2, 15)}`
      );
      fs.mkdirSync(tempDir, { recursive: true });
      process.chdir(tempDir);
      resetMocks();
      fsMockStore = getFsMockStore();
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
      if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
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

  function makeSqlitePlan(overrides: Record<string, unknown> = {}) {
    const base = {
      provider: 'sqlite',
      providerName: 'SQLite',
      year: new Date().getFullYear(),
      generatedClientImport: '../generated/prisma/client',
      helperImportFromSeed: '../../lib/prisma',
      // Provider properties (spread from providerData in plan.ts)
      key: 'sqlite',
      name: 'SQLite',
      displayName: 'SQLite',
      prismaProvider: 'sqlite',
      adapterPackage: '@prisma/adapter-better-sqlite3',
      adapterImport: 'PrismaBetterSqlite3',
      adapterClass: 'PrismaBetterSqlite3',
      driverPackage: 'better-sqlite3',
      devDependencies: ['prisma@7.10.1', '@types/node', '@types/better-sqlite3'],
      dependencies: [
        '@prisma/client@7.10.1',
        '@prisma/adapter-better-sqlite3',
        'better-sqlite3@^12.6.0',
        'dotenv',
      ],
      templatePath: 'prisma-client-lib-sqlite.tmpl',
      templateOutputPath: 'lib/prisma.ts',
      instantiationPattern: 'connectionString' as const,
      notes: 'SQLite is a file-based database suited for development and prototyping.',
      recommendedScripts: ['db:generate', 'db:push', 'db:studio', 'db:pull'],
      installPrismaSkills: false,
      seedSelected: false,
      devPackages: ['prisma@7.10.1', '@types/node', '@types/better-sqlite3'],
      regularPackages: [
        '@prisma/client@7.10.1',
        '@prisma/adapter-better-sqlite3',
        'better-sqlite3@^12.6.0',
        'dotenv',
      ],
      dependencyPlan: {
        devDependencies: [
          { spec: 'prisma@7.10.1', requiresBuild: true },
          { spec: '@types/node', requiresBuild: false },
          { spec: '@types/better-sqlite3', requiresBuild: false },
        ],
        dependencies: [
          { spec: '@prisma/client@7.10.1', requiresBuild: false },
          { spec: '@prisma/adapter-better-sqlite3', requiresBuild: false },
          { spec: 'better-sqlite3@^12.6.0', requiresBuild: true },
          { spec: 'dotenv', requiresBuild: false },
          { spec: '@prisma/engines', requiresBuild: true, approvalOnly: true },
          { spec: 'esbuild', requiresBuild: true, approvalOnly: true },
        ],
      },
      buildApprovalNames: ['prisma', '@prisma/engines', 'better-sqlite3', 'esbuild'],
      filesToCreate: [
        {
          path: 'lib/prisma.ts',
          templatePath: 'prisma-client-lib-sqlite.tmpl',
          data: {
            generatedClientImport: '../generated/prisma/client',
            helperImportFromSeed: '../../lib/prisma',
            key: 'sqlite',
            name: 'SQLite',
            displayName: 'SQLite',
            prismaProvider: 'sqlite',
            adapterPackage: '@prisma/adapter-better-sqlite3',
            adapterImport: 'PrismaBetterSqlite3',
            adapterClass: 'PrismaBetterSqlite3',
            driverPackage: 'better-sqlite3',
            devDependencies: ['prisma@7.10.1', '@types/node', '@types/better-sqlite3'],
            dependencies: [
              '@prisma/client@7.10.1',
              '@prisma/adapter-better-sqlite3',
              'better-sqlite3@^12.6.0',
              'dotenv',
            ],
            templatePath: 'prisma-client-lib-sqlite.tmpl',
            templateOutputPath: 'lib/prisma.ts',
            instantiationPattern: 'connectionString' as const,
            notes: 'SQLite is a file-based database suited for development and prototyping.',
            recommendedScripts: ['db:generate', 'db:push', 'db:studio', 'db:pull'],
            provider: 'sqlite',
            providerName: 'SQLite',
            year: new Date().getFullYear(),
          },
        },
      ],
      initRequired: true,
      prismaDeclarationsSatisfied: false,
      generatorOutput: 'lib/generated/prisma',
      prismaInitOutput: '../lib/generated/prisma',
      envExists: false,
      envHasDatabaseUrl: false,
      envContent: undefined,
      envNeedsDatabaseUrl: true,
      declaredProviderDepsDropped: [],
      envDatabaseUrlLine: 'DATABASE_URL="file:./dev.db"',
      envWrotePlaceholder: true,
      helperPath: 'lib/prisma.ts',
      envIndividualLines: null,
    };
    return { ...base, ...overrides };
  }

  function makeContext(overrides: Record<string, unknown> = {}) {
    const mockLogger = {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    };

    const fsMock = getFsMock();
    const mockRender = vi.fn().mockResolvedValue('// mocked prisma client helper\n');

    return {
      logger: mockLogger,
      fs: fsMock,
      templates: { render: mockRender },
      installer: makeInstaller(),
      awareness: {
        projectRoot: '.',
        workspaceRoot: '.',
        framework: { name: 'next-app' as const, detected: true },
        language: { name: 'javascript' as const, detected: true },
        packageManager: 'npm',
        styling: {
          name: 'none',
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
        packageJson: { name: 'test-project', version: '1.0.0', private: true },
      } as ProjectAwareness,
      dryRun: true,
      force: false,
      ...overrides,
    };
  }

  test('should execute successfully with CLI answers for SQLite (dry-run)', async () => {
    const executeDatabase = getExecuteDatabase();

    const context = makeContext();
    const mockLogger = context.logger;

    // Pre-seed package.json for the test
    await context.fs.writeFile(
      'package.json',
      '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}',
      { encoding: 'utf8' }
    );
    fsMockStore._directories.add('app');

    // Pre-seed the template file (mocked fs.readFile will find it in _files)
    const templateContent =
      "// Prisma Client Helper Template\nimport { PrismaClient } from '@prisma/client';\nexport const prisma = new PrismaClient({ log: ['query'] });\n";
    fsMockStore._files.set('prisma-client-lib-sqlite.tmpl', templateContent);

    const answers = {
      provider: 'sqlite',
    };

    const plan = makeSqlitePlan({
      helperPath: 'lib/prisma.ts',
      generatorOutput: 'lib/generated/prisma',
      prismaInitOutput: '../lib/generated/prisma',
      filesToCreate: [
        {
          path: 'lib/prisma.ts',
          templatePath: 'prisma-client-lib-sqlite.tmpl',
          data: {
            generatedClientImport: '../generated/prisma/client',
            helperImportFromSeed: '../../lib/prisma',
            key: 'sqlite',
            name: 'SQLite',
            displayName: 'SQLite',
            prismaProvider: 'sqlite',
            adapterPackage: '@prisma/adapter-better-sqlite3',
            adapterImport: 'PrismaBetterSqlite3',
            adapterClass: 'PrismaBetterSqlite3',
            driverPackage: 'better-sqlite3',
            devDependencies: ['prisma@7.10.1', '@types/node', '@types/better-sqlite3'],
            dependencies: [
              '@prisma/client@7.10.1',
              '@prisma/adapter-better-sqlite3',
              'better-sqlite3@^12.6.0',
              'dotenv',
            ],
            templatePath: 'prisma-client-lib-sqlite.tmpl',
            templateOutputPath: 'lib/prisma.ts',
            instantiationPattern: 'connectionString' as const,
            notes: 'SQLite is a file-based database suited for development and prototyping.',
            recommendedScripts: ['db:generate', 'db:push', 'db:studio', 'db:pull'],
            provider: 'sqlite',
            providerName: 'SQLite',
            year: new Date().getFullYear(),
          },
        },
      ],
      helperImportFromSeed: '../../lib/prisma',
    });

    const result = await executeDatabase(answers, context, plan);

    // Verify result structure
    expect(result).toHaveProperty('created');
    expect(result).toHaveProperty('updated');
    expect(result).toHaveProperty('skipped');
    expect(result).toHaveProperty('conflicts');
    expect(result).toHaveProperty('wouldRun');
    expect(result).toHaveProperty('warnings');

    // In dry-run mode, created files report what *would* be created (no actual write)
    expect(result.created).toContain('lib/prisma.ts');

    // Verify that wouldRun contains expected commands
    expect(result.wouldRun.length).toBeGreaterThan(0);

    // The summary is fully Clack-native: the generator flow must not emit
    // logger output into the interactive UX (no logger.debug from summary).
    expect(mockLogger.debug).not.toHaveBeenCalled();
  });

  test('should execute successfully with CLI answers for SQLite and custom helper path (dry-run)', async () => {
    const executeDatabase = getExecuteDatabase();

    const context = makeContext();
    const mockLogger = context.logger;

    // Pre-seed package.json for the test
    await context.fs.writeFile(
      'package.json',
      '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}',
      { encoding: 'utf8' }
    );
    fsMockStore._directories.add('app');

    // Pre-seed the template file (mocked fs.readFile will find it in _files)
    const templateContent =
      "// Prisma Client Helper Template\nimport { PrismaClient } from '@prisma/client';\nexport const prisma = new PrismaClient({ log: ['query'] });\n";
    fsMockStore._files.set('prisma-client-lib-sqlite.tmpl', templateContent);

    const answers = {
      provider: 'sqlite',
      helperPath: 'lib2/prisma.ts',
    };

    const plan = makeSqlitePlan({
      helperPath: 'lib2/prisma.ts',
      generatorOutput: 'lib2/generated/prisma',
      prismaInitOutput: '../lib2/generated/prisma',
      filesToCreate: [
        {
          path: 'lib2/prisma.ts',
          templatePath: 'prisma-client-lib-sqlite.tmpl',
          data: {
            generatedClientImport: '../generated/prisma/client',
            helperImportFromSeed: '../../lib2/prisma',
            key: 'sqlite',
            name: 'SQLite',
            displayName: 'SQLite',
            prismaProvider: 'sqlite',
            adapterPackage: '@prisma/adapter-better-sqlite3',
            adapterImport: 'PrismaBetterSqlite3',
            adapterClass: 'PrismaBetterSqlite3',
            driverPackage: 'better-sqlite3',
            devDependencies: ['prisma@7.10.1', '@types/node', '@types/better-sqlite3'],
            dependencies: [
              '@prisma/client@7.10.1',
              '@prisma/adapter-better-sqlite3',
              'better-sqlite3@^12.6.0',
              'dotenv',
            ],
            templatePath: 'prisma-client-lib-sqlite.tmpl',
            templateOutputPath: 'lib/prisma.ts',
            instantiationPattern: 'connectionString' as const,
            notes: 'SQLite is a file-based database suited for development and prototyping.',
            recommendedScripts: ['db:generate', 'db:push', 'db:studio', 'db:pull'],
            provider: 'sqlite',
            providerName: 'SQLite',
            year: new Date().getFullYear(),
          },
        },
      ],
      generatedClientImport: '../generated/prisma/client',
      helperImportFromSeed: '../../lib2/prisma',
    });

    const result = await executeDatabase(answers, context, plan);

    // Verify result structure
    expect(result).toHaveProperty('created');
    expect(result).toHaveProperty('updated');
    expect(result).toHaveProperty('skipped');
    expect(result).toHaveProperty('conflicts');
    expect(result).toHaveProperty('wouldRun');
    expect(result).toHaveProperty('warnings');

    // In dry-run mode, created files report what *would* be created (no actual write)
    expect(result.created).toContain('lib2/prisma.ts');

    // Verify that wouldRun contains expected commands
    expect(result.wouldRun.length).toBeGreaterThan(0);

    // The summary is fully Clack-native: the generator flow must not emit
    // logger output into the interactive UX (no logger.debug from summary).
    expect(mockLogger.debug).not.toHaveBeenCalled();
  });

  test('should skip Prisma init when schema.prisma already exists', async () => {
    const executeDatabase = getExecuteDatabase();
    const fsMock = getFsMock();

    const mockRender = vi.fn().mockResolvedValue('// mocked prisma client helper\n');

    const context = {
      logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      fs: fsMock,
      templates: { render: mockRender },
      installer: makeInstaller(),
      awareness: {
        projectRoot: '.',
        workspaceRoot: '.',
        framework: { name: 'next-app' as const, detected: false },
        language: { name: 'javascript' as const, detected: true },
        packageManager: 'npm',
        styling: {
          name: 'none',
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
        packageJson: { name: 'test-project', version: '1.0.0', private: true },
      } as ProjectAwareness,
      dryRun: true,
      force: false,
    };

    // Pre-seed package.json and existing schema.prisma
    await fsMock.writeFile(
      'package.json',
      '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}',
      { encoding: 'utf8' }
    );
    fsMockStore._directories.add('app');
    fsMockStore._files.set(
      'prisma/schema.prisma',
      'generator client { provider = "prisma-client" output = "../lib/generated/prisma" }\ndatasource db { provider = "sqlite" }'
    );
    fsMockStore._directories.add('prisma');

    // Pre-seed the template file (mocked fs.readFile will find it in _files)
    const templateContent =
      "// Prisma Client Helper Template\nimport { PrismaClient } from '@prisma/client';\nexport const prisma = new PrismaClient({ log: ['query'] });\n";
    fsMockStore._files.set('prisma-client-lib-sqlite.tmpl', templateContent);

    const plan = makeSqlitePlan({
      initRequired: false, // Schema already exists
      helperPath: 'lib/prisma.ts',
      generatorOutput: 'lib/generated/prisma',
      prismaInitOutput: '../lib/generated/prisma',
      filesToCreate: [
        {
          path: 'lib/prisma.ts',
          templatePath: 'prisma-client-lib-sqlite.tmpl',
          data: { generatedClientImport: '../generated/prisma/client' },
        },
      ],
      helperImportFromSeed: '../../lib/prisma',
    });

    const result = await executeDatabase({}, context, plan);

    // Should skip Prisma initialization
    expect(result.skipped).toContain('Prisma initialization (schema.prisma already exists)');
  });
});
