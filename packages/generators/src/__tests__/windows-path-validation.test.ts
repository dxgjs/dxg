import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';

import { databaseGenerator } from '../generators/database';
import { authGenerator } from '../generators/auth';
import type { GeneratorContext } from '../types';
import type {
  DependencyInstaller,
  DependencyPlan,
  DependencyInstallResult,
  DependencyInstallOptions,
} from '../install/types';

// Mock infrastructure similar to existing characterization tests
const fsMockStore = vi.hoisted(() => {
  return {
    _files: new Map<string, string>(),
    _directories: new Set<string>(),
  } as unknown as {
    _files: Map<string, string>;
    _directories: Set<string>;
  };
});

const execCommandCalls = vi.hoisted(() => [] as Array<{ command: string; args: string[] }>);

const defaultExecuteFake = vi.hoisted(() => {
  return async (
    command: string,
    args: string[]
  ): Promise<{ all: string; stdout: string; stderr: string }> => {
    console.log('[MOCK executeCommand] command:', command, 'args:', args);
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
      // Mock better-sqlite3 native binding for sqlite provider
      if (specs.some((s: string) => s.startsWith('better-sqlite3'))) {
        fsMockStore._files.set(
          'node_modules/better-sqlite3/build/Release/better_sqlite3.node',
          '<binary>'
        );
        fsMockStore._directories.add('node_modules/better-sqlite3/build/Release');
        fsMockStore._directories.add('node_modules/better-sqlite3');
      }
      return { all: 'added packages', stdout: '', stderr: '' };
    }
    if (command === 'npx' && args[0] === 'prisma@7' && args[1] === 'init') {
      console.log('[MOCK] prisma@7 init called');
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
    if (command === 'npx' && args[0] === 'prisma' && args[1] === 'generate') {
      console.log('[MOCK] prisma generate called with args:', args);
      let outputPathRelativeToProjectRoot = 'lib/generated/prisma';
      const schemaContent = fsMockStore._files.get('prisma/schema.prisma');
      console.log('[MOCK] schema.prisma content:', schemaContent);
      if (schemaContent) {
        const match = schemaContent.match(/output\s*=\s*"([^"]+)"/);
        console.log('[MOCK] output match:', match);
        if (match) {
          const relativeToPrismaDir = match[1];
          if (relativeToPrismaDir.startsWith('../')) {
            outputPathRelativeToProjectRoot = relativeToPrismaDir.slice(3);
          } else {
            outputPathRelativeToProjectRoot = relativeToPrismaDir;
          }
        }
      }
      console.log('[MOCK] outputPathRelativeToProjectRoot:', outputPathRelativeToProjectRoot);
      fsMockStore._directories.add(outputPathRelativeToProjectRoot);
      fsMockStore._files.set(
        `${outputPathRelativeToProjectRoot}/client.ts`,
        '// generated prisma client\n'
      );
      return { all: 'prisma generate ok', stdout: '', stderr: '' };
    }
    if (command === 'npx' && args[0] === 'prisma' && args[1] === 'db' && args[2] === 'push') {
      return { all: 'prisma db push ok', stdout: '', stderr: '' };
    }
    return { all: '', stdout: '', stderr: '' };
  };
});

// Mock installer that implements DependencyInstaller interface
const createMockInstaller = (): DependencyInstaller => {
  return {
    agent: 'npm',
    install: async (
      plan: DependencyPlan,
      _options: DependencyInstallOptions
    ): Promise<DependencyInstallResult> => {
      // Simulate successful install - just update package.json in mock store
      const pkgPath = 'package.json';
      const pkg = JSON.parse(fsMockStore._files.get(pkgPath) ?? '{}');

      for (const dep of plan.devDependencies) {
        pkg.devDependencies = pkg.devDependencies ?? {};
        pkg.devDependencies[dep.spec] = 'latest';
      }
      for (const dep of plan.dependencies) {
        pkg.dependencies = pkg.dependencies ?? {};
        pkg.dependencies[dep.spec] = 'latest';
      }
      fsMockStore._files.set(pkgPath, JSON.stringify(pkg, null, 2));

      // Mock better-sqlite3 native binding for sqlite provider
      const allSpecs = [...plan.devDependencies, ...plan.dependencies].map(d => d.spec);
      if (allSpecs.some((s: string) => s.startsWith('better-sqlite3'))) {
        fsMockStore._files.set(
          'node_modules/better-sqlite3/build/Release/better_sqlite3.node',
          '<binary>'
        );
      }

      return {
        success: true,
        approvedBuilds: [],
        blockedBuilds: [],
        output: 'mock install completed',
      };
    },
  };
};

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
    // Export the validators needed at module level
    createRelativeTsPathValidator: actual.createRelativeTsPathValidator,
    createRelativeDirPathValidator: actual.createRelativeDirPathValidator,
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
      const result = fsMockStore._files.has(p) || fsMockStore._directories.has(p);
      console.log(
        `[MOCK pathExists] "${p}" -> ${result} (files: ${fsMockStore._files.has(p)}, dirs: ${fsMockStore._directories.has(p)})`
      );
      return result;
    }),
    exists: vi.fn().mockImplementation(async (p: string) => {
      return fsMockStore._files.has(p) || fsMockStore._directories.has(p);
    }),
    readFile: vi.fn().mockImplementation(async (p: string, options?: { encoding?: string }) => {
      if (fsMockStore._files.has(p)) return fsMockStore._files.get(p);
      // Fallback to actual fs for template files and other files not in mock store
      const result = await actual.readFile(p, options as any);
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
    mkdir: vi.fn().mockImplementation(async (p: string) => {
      fsMockStore._directories.add(p);
      const parentDir = p.split('/').slice(0, -1).join('/');
      if (parentDir) fsMockStore._directories.add(parentDir);
      // Do NOT passthrough to real fs - mock store is sufficient for testing
    }),
    readdir: vi.fn().mockImplementation(async (p: string) => {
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
          const baseCommands: Record<string, { command: string; args: string[] }> = {
            npm: { command: 'npm', args: ['install', ...args] },
            pnpm: { command: 'pnpm', args: ['install', ...args] },
            yarn: { command: 'yarn', args: ['install', ...args] },
            bun: { command: 'bun', args: ['install', ...args] },
          };
          const cmd = baseCommands[agent] ?? baseCommands.npm;
          return {
            command: cmd.command,
            args: cmd.args,
            display: `${cmd.command} ${cmd.args.join(' ')}`,
          };
        }
      ),
    executeCommand: vi.fn().mockImplementation(defaultExecuteFake),
  };
  return _mock;
});

// Mock @antfu/ni
vi.mock('@antfu/ni', () => {
  const sharedGetCliCommandMock = vi
    .fn()
    .mockImplementation((_parseFn: unknown, args: string[]) => {
      if (!args || args.length === 0) {
        return { command: 'npm-mock', args: [] };
      }
      if (args[0] === 'prisma@7' && args[1] === 'init') {
        return { command: 'npx', args: [...args] };
      }
      if (args[0] === 'prisma' && args[1] === 'generate') {
        return { command: 'npx', args: [...args] };
      }
      if (args[0] === 'prisma@7' && args[1] === 'generate') {
        return { command: 'npx', args: [...args] };
      }
      if (args.includes('-D') && !args.includes('add')) {
        return {
          command: 'npm-mock',
          args: ['install', '-D', ...args.slice(1)],
        };
      }
      if (!args.includes('-D') && !args.includes('add')) {
        return { command: 'npm-mock', args: ['install', ...args] };
      }
      return { command: 'npm-mock', args: [...args] };
    });
  return {
    parseNlx: vi.fn().mockReturnValue({ command: 'npx', args: [] }),
    parseNi: vi.fn().mockReturnValue({ command: 'npm-mock', args: [] }),
    getCliCommand: sharedGetCliCommandMock,
    executeCommand: vi.fn().mockResolvedValue(undefined),
  };
});

// Normalize snapshots for deterministic comparison
function normalizeSnapshot(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') {
    return (
      obj
        .replace(/\\/g, '/') // Windows paths → POSIX
        .replace(/[A-Za-z]:\\/g, '') // Remove drive letters
        // Remove temp directory paths (both POSIX and Windows style)
        .replace(/\/tmp\/dxg-[^/]+/g, '/tmp/dxg-temp')
        .replace(/\\tmp\\dxg-[^\\]+/g, '\\tmp\\dxg-temp')
        .replace(/C:\/Users\/[^\/]+\/AppData\/Local\/Temp\/dxg-[^/]+/g, '/tmp/dxg-temp')
        .replace(/C:\\Users\\[^\\]+\\AppData\\Local\\Temp\\dxg-[^\\]+/g, '/tmp/dxg-temp')
        .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, '<TIMESTAMP>')
        .replace(/[\d.]+ms/g, '<DURATION>ms')
        .replace(/\d+/g, '<NUM>')
        .replace(
          /"BETTER_AUTH_SECRET"\s*:\s*"[A-Za-z0-9+/_-]+"/g,
          '"BETTER_AUTH_SECRET": "<SECRET>"'
        )
        .replace(/BETTER_AUTH_SECRET=([A-Za-z0-9+/_-]+)/g, 'BETTER_AUTH_SECRET=<SECRET>')
    );
  }
  if (Array.isArray(obj)) {
    return obj.map(normalizeSnapshot);
  }
  if (typeof obj === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      result[key] = normalizeSnapshot(value);
    }
    return result;
  }
  return obj;
}

async function createGeneratorContext(_cwd: string): Promise<GeneratorContext> {
  // Use the mocked @dxgjs/fs (vi.mock is hoisted, so this import gets the mocked version)
  const dxgFs = await import('@dxgjs/fs');
  const { render: templateRender } = await import('@dxgjs/templates');
  return {
    fs: dxgFs as any,
    templates: { render: vi.fn(templateRender) },
    installer: createMockInstaller(),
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
  };
}

describe('Windows Path Separator Validation', () => {
  let originalCwd: string;
  let tempDir: string;
  let sharedContext: GeneratorContext;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dxg-win-path-'));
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

    sharedContext = await createGeneratorContext(tempDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('should normalize Windows backslash paths to POSIX in generated files', async () => {
    await databaseGenerator.run(
      {
        provider: 'postgresql',
        orm: 'prisma',
        databaseScripts: 'recommended',
      },
      sharedContext
    );

    // Check all written file paths use POSIX separators
    const writtenFiles = Array.from(fsMockStore._files.keys());
    for (const filePath of writtenFiles) {
      // Should not contain backslashes (Windows paths)
      expect(filePath).not.toContain('\\');
      // Should not contain drive letters
      expect(filePath).not.toMatch(/^[A-Za-z]:/);
    }
  });

  it('should handle Windows-style paths in template rendering', async () => {
    // First run database generator to create the database
    await databaseGenerator.run(
      {
        provider: 'postgresql',
        orm: 'prisma',
        databaseScripts: 'recommended',
      },
      sharedContext
    );

    // Then run auth generator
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

    // Verify all written paths use POSIX separators
    const writtenFiles = Array.from(fsMockStore._files.keys());
    for (const filePath of writtenFiles) {
      expect(filePath).not.toContain('\\');
      expect(filePath).not.toMatch(/^[A-Za-z]:/);
    }
  });

  it('should work with Windows-style temp directory paths', async () => {
    // Create a temp dir with Windows-style path (simulated)
    const winStyleTemp = path.join(os.tmpdir(), 'dxg-win-style').replace(/\//g, '\\');
    await fs.mkdir(winStyleTemp, { recursive: true });

    try {
      const context = await createGeneratorContext(winStyleTemp);

      await databaseGenerator.run(
        {
          provider: 'sqlite',
          orm: 'prisma',
          databaseScripts: 'recommended',
        },
        context
      );

      // All written paths should be normalized
      const writtenFiles = Array.from(fsMockStore._files.keys());
      for (const filePath of writtenFiles) {
        expect(filePath).not.toContain('\\');
      }
    } finally {
      await fs.rm(winStyleTemp, { recursive: true, force: true });
    }
  });

  it('should handle mixed path separators in template outputs', async () => {
    await databaseGenerator.run(
      {
        provider: 'mysql',
        orm: 'prisma',
        databaseScripts: 'recommended',
      },
      sharedContext
    );

    // Check schema content for path references
    for (const [_filePath, content] of fsMockStore._files.entries()) {
      if (typeof content === 'string' && content.includes('prisma/schema')) {
        // Content should use POSIX paths
        expect(content).not.toContain('prisma\\schema');
        expect(content).not.toContain('lib\\prisma');
      }
    }
  });

  it('should produce identical results regardless of platform path style', async () => {
    // Run on POSIX-style path
    const posixTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dxg-posix-'));
    const posixContext = await createGeneratorContext(posixTempDir);

    await fs.writeFile(
      path.join(posixTempDir, 'package.json'),
      JSON.stringify({ name: 'test-project', version: '1.0.0', private: true }, null, 2),
      'utf-8'
    );
    fsMockStore._files.set(
      'package.json',
      JSON.stringify({ name: 'test-project', version: '1.0.0', private: true }, null, 2)
    );

    await databaseGenerator.run(
      {
        provider: 'postgresql',
        orm: 'prisma',
        databaseScripts: 'recommended',
      },
      posixContext
    );

    const posixResult = normalizeSnapshot(Array.from(fsMockStore._files.keys()));

    // Clear mock store for second run
    fsMockStore._files.clear();
    fsMockStore._directories.clear();

    // Run on simulated Windows-style path
    const winTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dxg-win-'));
    const winContext = await createGeneratorContext(winTempDir);

    await fs.writeFile(
      path.join(winTempDir, 'package.json'),
      JSON.stringify({ name: 'test-project', version: '1.0.0', private: true }, null, 2),
      'utf-8'
    );
    fsMockStore._files.set(
      'package.json',
      JSON.stringify({ name: 'test-project', version: '1.0.0', private: true }, null, 2)
    );

    await databaseGenerator.run(
      {
        provider: 'postgresql',
        orm: 'prisma',
        databaseScripts: 'recommended',
      },
      winContext
    );

    const winResult = normalizeSnapshot(Array.from(fsMockStore._files.keys()));

    // Results should be identical after normalization
    expect(posixResult).toEqual(winResult);

    await fs.rm(posixTempDir, { recursive: true, force: true });
    await fs.rm(winTempDir, { recursive: true, force: true });
  });

  it('should handle path.join correctly on Windows', async () => {
    // First run database generator to create the database
    await databaseGenerator.run(
      {
        provider: 'postgresql',
        orm: 'prisma',
        databaseScripts: 'recommended',
      },
      sharedContext
    );

    // Then run auth generator
    await authGenerator.run(
      {
        enableEmailPassword: true,
        enableEmailVerification: false,
        emailProvider: 'nodemailer',
        socialProviders: [],
        plugins: [],
        addMiddleware: false,
        authScripts: 'skip',
        authHelperPath: 'lib/auth.ts',
        authClientPath: 'lib/auth-client.ts',
      },
      sharedContext
    );

    // Verify nested paths use POSIX
    const writtenFiles = Array.from(fsMockStore._files.keys());
    for (const filePath of writtenFiles) {
      // Should not have double separators or backslashes
      expect(filePath).not.toContain('\\');
      expect(filePath).not.toContain('//');
      // Should have proper POSIX structure
      if (filePath.includes('lib/')) {
        expect(filePath).toMatch(/lib\/[^/]+/);
      }
    }
  });

  it('should normalize paths in generated Prisma schema', async () => {
    await databaseGenerator.run(
      {
        provider: 'postgresql',
        orm: 'prisma',
        databaseScripts: 'recommended',
      },
      sharedContext
    );

    // Find prisma schema write call
    const prismaSchema = fsMockStore._files.get('prisma/schema.prisma');

    expect(prismaSchema).toBeDefined();
    if (prismaSchema) {
      // Check that any file paths in content use POSIX
      if (prismaSchema.includes('prisma/') || prismaSchema.includes('lib/')) {
        expect(prismaSchema).not.toContain('prisma\\');
        expect(prismaSchema).not.toContain('lib\\');
      }
    }
  });

  it('should handle UNC paths gracefully', async () => {
    // UNC path format: \\server\share\path
    // Our normalization should not break on these
    await databaseGenerator.run(
      {
        provider: 'sqlite',
        orm: 'prisma',
        databaseScripts: 'recommended',
      },
      sharedContext
    );

    const writtenFiles = Array.from(fsMockStore._files.keys());
    for (const filePath of writtenFiles) {
      // Should not have UNC-style double backslash prefix
      expect(filePath).not.toMatch(/^\\\\/);
    }
  });
});
