import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';

// Mock @antfu/ni FIRST - must be before any imports that use it (like createDependencyInstaller)
const parseNlxMock = vi.hoisted(() => vi.fn());
const parseNiMock = vi.hoisted(() => vi.fn());
const getCliCommandCalls = vi.hoisted(() => [] as Array<{ parseFn: string; args: string[] }>);
const sharedGetCliCommandMock = vi.hoisted(() => {
  return vi.fn().mockImplementation((_parseFn: unknown, args: string[], _options?: unknown) => {
    const parseFnName =
      _parseFn === parseNiMock ? 'parseNi' : _parseFn === parseNlxMock ? 'parseNlx' : 'unknown';
    getCliCommandCalls.push({ parseFn: parseFnName, args: args ?? [] });
    if (!args || args.length === 0) return { command: 'npm-mock', args: [] };
    if (args[0] === 'prisma@7' && args[1] === 'init') return { command: 'npx', args: [...args] };
    if (args[0] === 'prisma' && args[1] === 'generate') return { command: 'npx', args: [...args] };
    if (args[0] === 'prisma@7' && args[1] === 'generate')
      return { command: 'npx', args: [...args] };
    if (args.includes('-D') && !args.includes('add'))
      return {
        command: 'npm-mock',
        args: ['install', '-D', ...args.slice(1)],
      };
    if (!args.includes('-D') && !args.includes('add'))
      return { command: 'npm-mock', args: ['install', ...args] };
    return { command: 'npm-mock', args: [...args] };
  });
});

vi.mock('@antfu/ni', () => ({
  parseNlx: parseNlxMock.mockReturnValue({ command: 'npx', args: [] }),
  parseNi: parseNiMock.mockReturnValue({ command: 'npm-mock', args: [] }),
  getCliCommand: sharedGetCliCommandMock,
  executeCommand: vi.fn().mockImplementation(async (_cmd: string, _args: string[]) => {
    return undefined;
  }),
}));

// Import mocked modules (vi.mock is hoisted, so these imports get the mocked versions)
import * as dxgFs from '@dxgjs/fs';
import { render as realRender } from '@dxgjs/templates';

// Import generators
import { authGenerator } from '../generators/auth';
import { databaseGenerator } from '../generators/database';
import type { GeneratorContext } from '../types';
import type { AuthAnswers } from '../generators/auth/types';
import type { DatabaseAnswers } from '../generators/database/types';
import { createDependencyInstaller } from '../install';
import type { FSInterface } from '../types';

// Mock infrastructure similar to existing characterization tests
// All hoisted state in a single vi.hoisted() call to allow cross-references
const hoisted = vi.hoisted(() => {
  const fsMockStore = {
    _files: new Map<string, string>(),
    _directories: new Set<string>(),
  } as unknown as {
    _files: Map<string, string>;
    _directories: Set<string>;
  };

  const execCommandCalls: Array<{ command: string; args: string[] }> = [];

  const defaultExecuteFake = async (
    command: string,
    args: string[]
  ): Promise<{ all: string; stdout: string; stderr: string }> => {
    execCommandCalls.push({ command, args: args ?? [] });
    const specs = args.filter(
      (a: string) => !['install', 'add', '-D'].includes(a) && !a.startsWith('-')
    );
    if (command === 'npm-mock' && (args[0] === 'install' || args[0] === 'add')) {
      const isDev = args.includes('-D');
      const section = isDev ? 'devDependencies' : 'dependencies';
      const pkg = JSON.parse(fsMockStore._files.get('package.json') ?? '{}');
      pkg[section] = {
        ...(pkg[section] ?? {}),
        ...Object.fromEntries(specs.map((s: string) => [s, 'latest'])),
      };
      fsMockStore._files.set('package.json', JSON.stringify(pkg));
      if (specs.some((s: string) => s.startsWith('better-sqlite3'))) {
        fsMockStore._files.set(
          'node_modules/better-sqlite3/build/Release/better_sqlite3.node',
          '<binary>'
        );
      }
      return { all: 'added packages', stdout: '', stderr: '' };
    }
    // Handle prisma generate (matches both "prisma generate" and "prisma db:generate")
    if (args.some((a: string) => a === 'generate' || a === 'db:generate')) {
      let outputPathRelativeToProjectRoot = 'lib/generated/prisma';
      const schemaContent = fsMockStore._files.get('prisma/schema.prisma');
      if (schemaContent) {
        const match = schemaContent.match(/output\s*=\s*"([^"]+)"/);
        if (match) {
          const relativeToPrismaDir = match[1];
          if (relativeToPrismaDir.startsWith('../')) {
            outputPathRelativeToProjectRoot = relativeToPrismaDir.slice(3);
          } else {
            outputPathRelativeToProjectRoot = relativeToPrismaDir;
          }
        }
      }
      fsMockStore._directories.add(outputPathRelativeToProjectRoot);
      fsMockStore._files.set(
        `${outputPathRelativeToProjectRoot}/client.ts`,
        '// generated prisma client\n'
      );
      return { all: 'prisma generate ok', stdout: '', stderr: '' };
    }
    // Handle prisma db push
    if (
      (command === 'npx' || command === 'pnpm' || command === 'yarn' || command === 'bunx') &&
      args[0] === 'prisma' &&
      args[1] === 'db' &&
      args[2] === 'push'
    ) {
      return { all: 'prisma db push ok', stdout: '', stderr: '' };
    }
    // Handle tsx lib/generate-routes.ts (auth generator)
    if (command === 'tsx' && args[0] === 'lib/generate-routes.ts') {
      fsMockStore._files.set('lib/generated-routes.ts', '// generated routes\n');
      return { all: 'routes generated', stdout: '', stderr: '' };
    }
    // Handle node scripts/update-blocklist.mjs (auth generator)
    if (command === 'node' && args[0] === 'scripts/update-blocklist.mjs') {
      fsMockStore._directories.add('data');
      fsMockStore._files.set('data/disposable-domains.json', '["example.com"]');
      return { all: 'blocklist updated', stdout: '', stderr: '' };
    }
    if (command === 'npx' && args[0] === 'prisma@7' && args[1] === 'init') {
      const outputIndex = args.indexOf('--output');
      let outputPath = '../lib/generated/prisma';
      if (outputIndex !== -1 && outputIndex + 1 < args.length) {
        outputPath = args[outputIndex + 1];
      }
      let provider = 'postgresql';
      const providerIndex = args.indexOf('--datasource-provider');
      if (providerIndex !== -1 && args[providerIndex + 1]) {
        provider = args[providerIndex + 1];
      }
      const normalizedProvider = provider === 'postgres' ? 'postgresql' : provider;
      fsMockStore._files.set(
        'prisma/schema.prisma',
        `generator client {\n  provider = "prisma-client"\n  output = "${outputPath}"\n}\ndatasource db {\n  provider = "${normalizedProvider}"\n}`
      );
      fsMockStore._files.set(
        'prisma7.config.ts',
        'import { defineConfig } from "prisma/config";\nexport default defineConfig({\n  migrations: {\n    path: "prisma/migrations",\n  },\n});\n'
      );
      const dbUrl =
        normalizedProvider === 'sqlite' ? 'DATABASE_URL="file:./dev.db"\n' : 'DATABASE_URL=\n';
      fsMockStore._files.set('.env', dbUrl);
      return { all: 'prisma init ok', stdout: '', stderr: '' };
    }
    return { all: '', stdout: '', stderr: '' };
  };

  return {
    fsMockStore,
    execCommandCalls,
    defaultExecuteFake,
  };
});

// Getters for hoisted values
const fsMockStore = hoisted.fsMockStore;
const execCommandCalls = hoisted.execCommandCalls;

// Real installer bound to mocked fs (same pattern as characterization tests)
function makeInstaller() {
  const fsMock = dxgFs as unknown as FSInterface;
  return createDependencyInstaller({ agent: 'npm', fs: fsMock });
}

function makeContext(overrides: Record<string, unknown> = {}): GeneratorContext {
  const fsMock = dxgFs as unknown as FSInterface;
  return {
    fs: fsMock,
    templates: { render: vi.fn(realRender) },
    installer: makeInstaller(),
    awareness: {
      projectRoot: '.',
      workspaceRoot: '.',
      framework: { name: 'next-app' as const, detected: true },
      packageManager: 'npm',
      packageJson: { name: 'test-project', version: '1.0.0', private: true },
    },
    dryRun: false,
    force: true,
    nonInteractive: true,
    ...overrides,
  };
}

// Mock @dxgjs/prompts
vi.mock('@dxgjs/prompts', async () => {
  const actual = await vi.importActual('@dxgjs/prompts');
  return {
    ...actual,
    intro: vi.fn(),
    outro: vi.fn(),
    isCancel: vi.fn(),
    cancel: vi.fn(),
    spinner: vi.fn().mockReturnValue({ start: vi.fn(), stop: vi.fn() }),
    note: vi.fn(),
  };
});

// Mock @dxgjs/templates - use real implementation for template path resolution
vi.mock('@dxgjs/templates', async () => {
  const actual = await vi.importActual<typeof import('@dxgjs/templates')>('@dxgjs/templates');
  return { ...actual, render: actual.render };
});

// Mock @dxgjs/fs
vi.mock('@dxgjs/fs', async () => {
  const actual = await vi.importActual<typeof import('@dxgjs/fs')>('@dxgjs/fs');
  const _mock = {
    ...actual,
    pathExists: vi.fn().mockImplementation(async (p: string) => {
      if (fsMockStore._files.has(p)) return true;
      if (fsMockStore._directories.has(p)) return true;
      return actual.pathExists(p);
    }),
    exists: vi.fn().mockImplementation(async (p: string) => {
      if (fsMockStore._files.has(p)) return true;
      if (fsMockStore._directories.has(p)) return true;
      return actual.pathExists(p);
    }),
    readFile: vi.fn().mockImplementation(async (p: string, options?: any) => {
      if (fsMockStore._files.has(p)) return fsMockStore._files.get(p);
      const result = await actual.readFile(p, options);
      return result;
    }),
    writeFile: vi.fn().mockImplementation(async (p: string, data: string | Buffer) => {
      fsMockStore._files.set(p, data.toString());
      const dir = p.split('/').slice(0, -1).join('/');
      if (dir) fsMockStore._directories.add(dir);
      // Do NOT passthrough to real fs - mock store is sufficient for testing
      // Real fs passthrough causes ENOENT on Windows for nested directories
    }),
    stat: vi.fn().mockImplementation(async (p: string) => {
      if (fsMockStore._files.has(p)) return { isDirectory: () => false };
      if (fsMockStore._directories.has(p)) return { isDirectory: () => true };
      return actual.stat(p);
    }),
    mkdir: vi.fn().mockImplementation(async (p: string, _options?: { recursive?: boolean }) => {
      fsMockStore._directories.add(p);
      const parentDir = p.split('/').slice(0, -1).join('/');
      if (parentDir) fsMockStore._directories.add(parentDir);
      // Do NOT passthrough to real fs - mock store is sufficient for testing
    }),
    readdir: vi.fn().mockImplementation(async (p: string) => {
      // Return files/directories under the given path from mock store
      const prefix = p === '.' ? '' : p.replace(/\/$/, '') + '/';
      const entries = new Set<string>();
      for (const filePath of fsMockStore._files.keys()) {
        if (filePath.startsWith(prefix)) {
          const remainder = filePath.slice(prefix.length);
          const firstSegment = remainder.split('/')[0];
          if (firstSegment) entries.add(firstSegment);
        }
      }
      for (const dirPath of fsMockStore._directories.keys()) {
        if (dirPath.startsWith(prefix)) {
          const remainder = dirPath.slice(prefix.length);
          const firstSegment = remainder.split('/')[0];
          if (firstSegment) entries.add(firstSegment);
        }
      }
      return Array.from(entries);
    }),
    glob: vi.fn().mockImplementation(async (pattern: string | string[]) => {
      const patterns = Array.isArray(pattern) ? pattern : [pattern];
      const regexes = patterns.map(p => new RegExp('^' + p.replace(/\*/g, '.*') + '$'));
      return Array.from(fsMockStore._files.keys()).filter(f => regexes.some(r => r.test(f)));
    }),
    readJson: vi.fn().mockImplementation(async (p: string) => {
      const raw = fsMockStore._files.get(p);
      return raw ? JSON.parse(raw) : undefined;
    }),
    writeJson: vi.fn().mockImplementation(async (p: string, data: unknown) => {
      fsMockStore._files.set(p, JSON.stringify(data, null, 2));
      const dir = p.split('/').slice(0, -1).join('/');
      if (dir) fsMockStore._directories.add(dir);
      // Do NOT passthrough to real fs
    }),
    open: vi.fn().mockImplementation(async (filePath: string) => {
      return {
        writeFile: vi.fn().mockImplementation(async (data: string | Buffer) => {
          fsMockStore._files.set(filePath, data.toString());
          const dir = filePath.split('/').slice(0, -1).join('/');
          if (dir) fsMockStore._directories.add(dir);
        }),
        close: vi.fn().mockResolvedValue(undefined),
      };
    }),
    resolvePackageManagerCommand: vi
      .fn()
      .mockImplementation(
        (
          agent: import('@dxgjs/fs').PackageManagerAgent,
          action: import('@dxgjs/fs').PackageManagerAction,
          args: string[] = []
        ) => {
          if (agent === 'npm' && action === 'execute-local') {
            return { command: 'npx', args, display: `npx ${args.join(' ')}` };
          }
          const baseCommands: Record<
            import('@dxgjs/fs').PackageManagerAgent,
            { command: string; args: string[] }
          > = {
            npm: { command: 'npm', args: ['install', ...args] },
            pnpm: { command: 'pnpm', args: ['install', ...args] },
            yarn: { command: 'yarn', args: ['install', ...args] },
            bun: { command: 'bun', args: ['install', ...args] },
            'yarn@berry': { command: 'yarn', args: ['install', ...args] },
            'pnpm@6': { command: 'pnpm', args: ['install', ...args] },
            'pnpm-rush': { command: 'pnpm', args: ['install', ...args] },
            deno: { command: 'deno', args: ['run', ...args] },
            nub: { command: 'nub', args: ['run', ...args] },
            aube: { command: 'aube', args: ['run', ...args] },
            upm: { command: 'upm', args: ['install', ...args] },
          };
          const cmd = baseCommands[agent] ?? baseCommands.npm;
          return {
            command: cmd.command,
            args: cmd.args,
            display: `${cmd.command} ${cmd.args.join(' ')}`,
          };
        }
      ),
    executeCommand: vi.fn().mockImplementation(async (...args: unknown[]) => {
      const fn = hoisted.defaultExecuteFake;
      return fn(...(args as Parameters<typeof fn>));
    }),
  };
  return _mock;
});

// Test fixtures for cross-generator integration
const crossGeneratorFixtures = [
  {
    id: 'postgresql-full',
    name: 'PostgreSQL database + full auth',
    databaseAnswers: {
      provider: 'postgresql',
      orm: 'prisma',
      databaseScripts: 'recommended',
    } as DatabaseAnswers,
    authAnswers: {
      enableEmailPassword: true,
      enableEmailVerification: true,
      emailProvider: 'resend',
      socialProviders: ['github', 'google'],
      plugins: ['twoFactor', 'organization'],
      addMiddleware: true,
      authScripts: 'recommended',
      authHelperPath: 'lib/auth.ts',
      authClientPath: 'lib/auth-client.ts',
      emailDir: 'emails',
      installAuthSkills: false,
    } as AuthAnswers,
  },
  {
    id: 'sqlite-minimal',
    name: 'SQLite database + minimal auth',
    databaseAnswers: {
      provider: 'sqlite',
      orm: 'prisma',
      databaseScripts: 'skip',
    } as DatabaseAnswers,
    authAnswers: {
      enableEmailPassword: true,
      enableEmailVerification: false,
      emailProvider: 'nodemailer',
      socialProviders: [],
      plugins: [],
      addMiddleware: false,
      authScripts: 'skip',
      authHelperPath: 'lib/auth.ts',
      authClientPath: 'lib/auth-client.ts',
      emailDir: 'emails',
      installAuthSkills: false,
    } as AuthAnswers,
  },
  {
    id: 'mysql-social-only',
    name: 'MySQL database + social auth only',
    databaseAnswers: {
      provider: 'mysql',
      orm: 'prisma',
      databaseScripts: 'recommended',
    } as DatabaseAnswers,
    authAnswers: {
      enableEmailPassword: false,
      enableEmailVerification: false,
      emailProvider: 'nodemailer',
      socialProviders: ['github'],
      plugins: [],
      addMiddleware: true,
      authScripts: 'recommended',
      authHelperPath: 'lib/auth.ts',
      authClientPath: 'lib/auth-client.ts',
      emailDir: 'emails',
      installAuthSkills: false,
    } as AuthAnswers,
  },
];

describe('Cross-Generator Integration - Database → Auth Flow', () => {
  let originalCwd: string;
  let tempDir: string;
  let sharedContext: GeneratorContext;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dxg-cross-gen-'));
    process.chdir(tempDir);

    // Clear mock store
    fsMockStore._files.clear();
    fsMockStore._directories.clear();
    execCommandCalls.length = 0;

    // Create minimal package.json
    await fs.writeFile(
      path.join(tempDir, 'package.json'),
      JSON.stringify(
        {
          name: 'test-project',
          version: '1.0.0',
          private: true,
          dependencies: {},
          devDependencies: {},
        },
        null,
        2
      ),
      'utf-8'
    );
    fsMockStore._files.set(
      'package.json',
      JSON.stringify(
        {
          name: 'test-project',
          version: '1.0.0',
          private: true,
          dependencies: {},
          devDependencies: {},
        },
        null,
        2
      )
    );

    // Create shared context for both generators
    sharedContext = makeContext();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  for (const fixture of crossGeneratorFixtures) {
    describe(fixture.name, () => {
      it('should run database generator then auth generator sequentially', async () => {
        // Step 1: Run database generator
        console.log('Running database generator...');
        // Debug: Check what templates are being read
        console.log('Mock store files:', Array.from(fsMockStore._files.keys()).slice(0, 20));
        try {
          await databaseGenerator.run(fixture.databaseAnswers, sharedContext);
        } catch (err) {
          console.error('Database generator error:', err);
          console.error('Stack:', err instanceof Error ? err.stack : 'no stack');
          throw err;
        }

        // Step 2: Run auth generator (should find existing database from step 1)
        console.log('Running auth generator...');
        try {
          await authGenerator.run(fixture.authAnswers, sharedContext);
        } catch (err) {
          console.error('Auth generator error:', err);
          console.error('Stack:', err instanceof Error ? err.stack : 'no stack');
          throw err;
        }

        // Verify both generators produced output by checking mock store
        const files = Array.from(fsMockStore._files.keys());
        console.log('Files created:', files);

        // Database generator files
        expect(files).toContain('prisma/schema.prisma');
        expect(files).toContain('.env');
        expect(files.some(f => f.startsWith('lib/prisma'))).toBe(true);

        // Auth generator files
        expect(files).toContain('lib/auth.ts');
        expect(files).toContain('lib/auth-client.ts');
        expect(files).toContain('app/api/auth/[...all]/route.ts');
      });

      it('should produce idempotent results on re-run', async () => {
        // First run
        await databaseGenerator.run(fixture.databaseAnswers, sharedContext);
        await authGenerator.run(fixture.authAnswers, sharedContext);
        const filesAfterFirstRun = new Set(fsMockStore._files.keys());

        // Second run (should not change output)
        await databaseGenerator.run(fixture.databaseAnswers, sharedContext);
        await authGenerator.run(fixture.authAnswers, sharedContext);
        const filesAfterSecondRun = new Set(fsMockStore._files.keys());

        // Files should be identical (idempotent)
        expect(filesAfterFirstRun).toEqual(filesAfterSecondRun);
      });

      it('should create correct file structure', async () => {
        await databaseGenerator.run(fixture.databaseAnswers, sharedContext);
        await authGenerator.run(fixture.authAnswers, sharedContext);

        // Check key files exist in mock fs
        const files = Array.from(fsMockStore._files.keys());
        const writtenFiles = new Set(files);

        // Database generator files
        expect(writtenFiles.has('prisma/schema.prisma')).toBe(true);
        expect(writtenFiles.has('.env')).toBe(true);
        expect(files.some(f => f.startsWith('lib/prisma'))).toBe(true);

        // Auth generator files
        expect(writtenFiles.has('lib/auth.ts')).toBe(true);
        expect(writtenFiles.has('lib/auth-client.ts')).toBe(true);
        expect(writtenFiles.has('app/api/auth/[...all]/route.ts')).toBe(true);
      });
    });
  }
});

describe('Cross-Generator Integration - Provider Combinations', () => {
  let originalCwd: string;
  let tempDir: string;
  let sharedContext: GeneratorContext;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dxg-cross-gen-provider-'));
    process.chdir(tempDir);

    fsMockStore._files.clear();
    fsMockStore._directories.clear();
    execCommandCalls.length = 0;

    await fs.writeFile(
      path.join(tempDir, 'package.json'),
      JSON.stringify(
        {
          name: 'test-project',
          version: '1.0.0',
          private: true,
          dependencies: {},
          devDependencies: {},
        },
        null,
        2
      ),
      'utf-8'
    );
    fsMockStore._files.set(
      'package.json',
      JSON.stringify(
        {
          name: 'test-project',
          version: '1.0.0',
          private: true,
          dependencies: {},
          devDependencies: {},
        },
        null,
        2
      )
    );

    sharedContext = makeContext();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  // Only include providers supported by the database generator
  const providers = ['postgresql', 'mysql', 'sqlite', 'sqlserver', 'cockroachdb'];

  for (const provider of providers) {
    it(`should work with ${provider} provider`, async () => {
      await databaseGenerator.run(
        {
          provider: provider as any,
          orm: 'prisma',
          databaseScripts: 'recommended',
        },
        sharedContext
      );

      await authGenerator.run(
        {
          enableEmailPassword: true,
          enableEmailVerification: true,
          emailProvider: 'resend',
          socialProviders: [],
          plugins: ['twoFactor'],
          addMiddleware: true,
          authScripts: 'recommended',
          authHelperPath: 'lib/auth.ts',
          authClientPath: 'lib/auth-client.ts',
        },
        sharedContext
      );
    });
  }
});

describe('Cross-Generator Integration - Dry Run', () => {
  let originalCwd: string;
  let tempDir: string;
  let sharedContext: GeneratorContext;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dxg-cross-gen-dryrun-'));
    process.chdir(tempDir);

    fsMockStore._files.clear();
    fsMockStore._directories.clear();
    execCommandCalls.length = 0;

    await fs.writeFile(
      path.join(tempDir, 'package.json'),
      JSON.stringify(
        {
          name: 'test-project',
          version: '1.0.0',
          private: true,
          dependencies: {},
          devDependencies: {},
        },
        null,
        2
      ),
      'utf-8'
    );
    fsMockStore._files.set(
      'package.json',
      JSON.stringify(
        {
          name: 'test-project',
          version: '1.0.0',
          private: true,
          dependencies: {},
          devDependencies: {},
        },
        null,
        2
      )
    );

    // Pre-create the database files so auth dry-run passes hasPrereqs
    fsMockStore._directories.add('prisma');
    fsMockStore._files.set(
      'prisma/schema.prisma',
      'generator client {\n  provider = "prisma-client"\n  output = "../lib/generated/prisma"\n}\ndatasource db {\n  provider = "postgresql"\n}'
    );

    sharedContext = makeContext({ dryRun: true });
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('should work in dry-run mode', async () => {
    await databaseGenerator.run(
      {
        provider: 'postgresql',
        orm: 'prisma',
        databaseScripts: 'recommended',
      },
      sharedContext
    );

    await authGenerator.run(
      {
        enableEmailPassword: true,
        enableEmailVerification: true,
        emailProvider: 'resend',
        socialProviders: ['github'],
        plugins: ['twoFactor'],
        addMiddleware: true,
        authScripts: 'recommended',
        authHelperPath: 'lib/auth.ts',
        authClientPath: 'lib/auth-client.ts',
      },
      sharedContext
    );
  });
});
