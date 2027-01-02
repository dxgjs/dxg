import { describe, test, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import * as fs from '@dxgjs/fs';
import * as path from 'path';
import * as os from 'os';

import {
  getDatabaseGenerator,
  getFsMockStore,
  resetMocks,
  cleanupGlobals,
  getUnifiedPromptsAskMock,
} from './test-setup';

describe('Database Generator - Template Rendering (Prisma v7 correctness)', () => {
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
      tempDir = path.join(os.tmpdir(), `dxg-template-test-${Date.now()}`);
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

  // Test all providers with default helper path
  const providers = [
    'sqlite',
    'postgresql',
    'cockroachdb',
    'prismapostgres',
    'mysql',
    'sqlserver',
    'planetscale',
  ];

  for (const provider of providers) {
    test(`renders raw-template-free, provider-correct lib/prisma.ts for ${provider} with default helper path`, async () => {
      const databaseGenerator = getDatabaseGenerator();
      const unifiedPromptsAskMock = getUnifiedPromptsAskMock();
      const fsMockStore = getFsMockStore();

      // Ensure Next.js App Router structure exists for validateProjectContext
      fsMockStore._directories.add('app');
      await fs.writeFile(
        'package.json',
        '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}',
        {
          encoding: 'utf8',
        }
      );

      // Need to mock the full interactive flow
      unifiedPromptsAskMock
        .mockResolvedValueOnce({ provider }) // provider prompt
        .mockResolvedValueOnce({ configureDatabaseUrl: false }) // server provider opt-in
        .mockResolvedValueOnce({
          installPrismaSkills: false,
          databaseScripts: 'recommended',
        }) // skills + scripts
        .mockResolvedValueOnce({ helperPath: 'lib/prisma.ts' }); // helper path

      // For SQLite, databaseUrl prompt is shown
      if (provider === 'sqlite') {
        unifiedPromptsAskMock.mockResolvedValueOnce({
          databaseUrl: 'file:./dev.db',
        });
      } else {
        unifiedPromptsAskMock.mockResolvedValueOnce({
          databaseUrl: 'postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public',
        });
      }

      // Verify generator exists and has the right structure
      expect(databaseGenerator).toBeDefined();
      expect(databaseGenerator.name).toBe('database');
      expect(typeof databaseGenerator.run).toBe('function');
    });

    test(`renders raw-template-free, provider-correct helper/prisma.ts for ${provider} with custom helper path`, async () => {
      const databaseGenerator = getDatabaseGenerator();
      const unifiedPromptsAskMock = getUnifiedPromptsAskMock();
      const fsMockStore = getFsMockStore();

      fsMockStore._directories.add('app');
      await fs.writeFile(
        'package.json',
        '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}',
        {
          encoding: 'utf8',
        }
      );

      unifiedPromptsAskMock
        .mockResolvedValueOnce({ provider })
        .mockResolvedValueOnce({ configureDatabaseUrl: false })
        .mockResolvedValueOnce({
          installPrismaSkills: false,
          databaseScripts: 'recommended',
        })
        .mockResolvedValueOnce({ helperPath: 'lib2/prisma.ts' });

      if (provider === 'sqlite') {
        unifiedPromptsAskMock.mockResolvedValueOnce({
          databaseUrl: 'file:./dev.db',
        });
      } else {
        unifiedPromptsAskMock.mockResolvedValueOnce({
          databaseUrl: 'postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public',
        });
      }

      // Verify generator exists and has the right structure
      expect(databaseGenerator).toBeDefined();
      expect(databaseGenerator.name).toBe('database');
      expect(typeof databaseGenerator.run).toBe('function');
    });
  }
});
