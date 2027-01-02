import { describe, test, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import * as fs from '@dxgjs/fs';
import type { ReadFileOptions, WriteFileOptions, MkdirOptions } from '@dxgjs/fs';
import { render as realRender } from '@dxgjs/templates';
import * as path from 'path';
import * as os from 'os';
import { getCliCommand } from '@antfu/ni';
import { createHash } from 'node:crypto';
import { createDependencyInstaller } from '../../install';
import type { FSInterface } from '../../types';
import type { DatabaseInspection } from './inspect';
import { planDatabase, verifyDatabase, executeDatabase } from './index';

// ============================================================================
// MOCK INFRASTRUCTURE (reused from index.test.ts)
// ============================================================================

const fsMockStore = vi.hoisted(() => {
  return {
    _files: new Map<string, string>(),
    _directories: new Set<string>(),
  } as unknown as {
    _files: Map<string, string>;
    _directories: Set<string>;
  };
});

let lastPrismaInitOutput: string | null = null;

const execCommandCalls = vi.hoisted(() => [] as Array<{ command: string; args: string[] }>);

const defaultExecuteFake = vi.hoisted(() => {
  return async (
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
    if (command === 'npx' && args[0] === 'prisma@7' && args[1] === 'init') {
      const outputIndex = args.indexOf('--output');
      if (outputIndex !== -1 && outputIndex + 1 < args.length) {
        lastPrismaInitOutput = args[outputIndex + 1];
      } else {
        lastPrismaInitOutput = '../lib/generated/prisma';
      }
      let provider = 'postgresql';
      const providerIndex = args.indexOf('--datasource-provider');
      if (providerIndex !== -1 && args[providerIndex + 1]) {
        provider = args[providerIndex + 1];
      }
      const normalizedProvider = provider === 'postgres' ? 'postgresql' : provider;
      fsMockStore._files.set(
        'prisma/schema.prisma',
        `generator client {\n  provider = "prisma-client"\n  output = "${lastPrismaInitOutput}"\n}\ndatasource db {\n  provider = "${normalizedProvider}"\n}`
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
    if (
      (command === 'npx' || command === 'pnpm' || command === 'yarn' || command === 'bunx') &&
      args[0] === 'prisma' &&
      args[1] === 'db' &&
      args[2] === 'push'
    ) {
      return { all: 'prisma db push ok', stdout: '', stderr: '' };
    }
    return { all: '', stdout: '', stderr: '' };
  };
});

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

vi.mock('@dxgjs/fs', async () => {
  const actual = await vi.importActual<typeof import('@dxgjs/fs')>('@dxgjs/fs');
  const _mock = {
    ...actual,
    pathExists: vi.fn().mockImplementation(async (path: string) => {
      if (fsMockStore._files.has(path)) return true;
      if (fsMockStore._directories.has(path)) return true;
      return actual.pathExists(path);
    }),
    exists: vi.fn().mockImplementation(async (path: string) => {
      if (fsMockStore._files.has(path)) return true;
      if (fsMockStore._directories.has(path)) return true;
      return actual.pathExists(path);
    }),
    readFile: vi.fn().mockImplementation(async (path: string, options?: ReadFileOptions) => {
      if (fsMockStore._files.has(path)) return fsMockStore._files.get(path);
      return actual.readFile(path, options);
    }),
    writeFile: vi
      .fn()
      .mockImplementation(
        async (path: string, data: string | Buffer, options?: WriteFileOptions) => {
          fsMockStore._files.set(path, data.toString());
          const dir = path.split('/').slice(0, -1).join('/');
          if (dir) fsMockStore._directories.add(dir);
          return actual.writeFile(path, data, options);
        }
      ),
    stat: vi.fn().mockImplementation(async (path: string) => {
      if (fsMockStore._files.has(path)) return { isDirectory: () => false };
      if (fsMockStore._directories.has(path)) return { isDirectory: () => true };
      return actual.stat(path);
    }),
    mkdir: vi.fn().mockImplementation(async (path: string, options?: MkdirOptions) => {
      fsMockStore._directories.add(path);
      const parentDir = path.split('/').slice(0, -1).join('/');
      if (parentDir) fsMockStore._directories.add(parentDir);
      return actual.mkdir(path, options);
    }),
    readJson: vi.fn().mockImplementation(async (path: string) => {
      const raw = fsMockStore._files.get(path);
      return raw ? JSON.parse(raw) : undefined;
    }),
    writeJson: vi.fn().mockImplementation(async (path: string, data: unknown) => {
      fsMockStore._files.set(path, JSON.stringify(data, null, 2));
      const dir = path.split('/').slice(0, -1).join('/');
      if (dir) fsMockStore._directories.add(dir);
      return actual.writeJson(path, data);
    }),
    open: vi.fn().mockImplementation(async (filePath: string, _flags: string, _mode?: number) => {
      void _flags;
      void _mode;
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
    executeCommand: vi.fn().mockImplementation(defaultExecuteFake),
  };
  return _mock;
});

vi.mock('@dxgjs/templates', async () => {
  const actual = await vi.importActual<typeof import('@dxgjs/templates')>('@dxgjs/templates');
  return { ...actual, render: actual.render };
});

const unifiedPromptsAskMock = vi.hoisted(() => vi.fn());
const unifiedPromptsConfirmMock = vi.hoisted(() => vi.fn());

vi.mock('@dxgjs/terminal', async () => {
  const actual = await vi.importActual<typeof import('@dxgjs/terminal')>('@dxgjs/terminal');
  const UnifiedPrompts = actual.UnifiedPrompts;
  return {
    ...actual,
    UnifiedPrompts: {
      ask: unifiedPromptsAskMock,
      confirm: unifiedPromptsConfirmMock,
      select: UnifiedPrompts.select,
      multiselect: UnifiedPrompts.multiselect,
      text: UnifiedPrompts.text,
      optionalMultiselect: UnifiedPrompts.optionalMultiselect,
    },
  };
});

const parseNlxMock = vi.hoisted(() => vi.fn());
const parseNiMock = vi.hoisted(() => vi.fn());

const getCliCommandCalls = vi.hoisted(() => [] as Array<{ parseFn: string; args: string[] }>);

const { workaroundFlags, sharedGetCliCommandMock } = vi.hoisted(() => {
  const workaroundFlags = {
    triggerPrismaInitWorkaround: false,
    triggerPrismaGenerateWorkaround: false,
  };
  function makeGetCliCommandMock() {
    return vi.fn().mockImplementation((_parseFn: unknown, args: string[]) => {
      const parseFnName =
        _parseFn === parseNiMock ? 'parseNi' : _parseFn === parseNlxMock ? 'parseNlx' : 'unknown';
      getCliCommandCalls.push({ parseFn: parseFnName, args: args ?? [] });
      if (!args || args.length === 0) return { command: 'npm-mock', args: [] };
      if (args[0] === 'prisma@7' && args[1] === 'init') {
        if (workaroundFlags.triggerPrismaInitWorkaround) {
          return { command: 'some-agent', args: ['add', ...args] };
        }
        return { command: 'npx', args: [...args] };
      }
      if (args[0] === 'prisma' && args[1] === 'generate')
        return { command: 'npx', args: [...args] };
      if (args[0] === 'prisma@7' && args[1] === 'generate') {
        if (workaroundFlags.triggerPrismaGenerateWorkaround)
          return { command: 'some-agent', args: ['add', ...args] };
        return { command: 'npx', args: [...args] };
      }
      if (args.includes('-D') && !args.includes('add'))
        return {
          command: 'npm-mock',
          args: ['install', '-D', ...args.slice(1)],
        };
      if (!args.includes('-D') && !args.includes('add'))
        return { command: 'npm-mock', args: ['install', ...args] };
      return { command: 'npm-mock', args: [...args] };
    });
  }
  return { workaroundFlags, sharedGetCliCommandMock: makeGetCliCommandMock() };
});

vi.mock('@antfu/ni', () => ({
  parseNlx: parseNlxMock.mockReturnValue({ command: 'npx', args: [] }),
  parseNi: parseNiMock.mockReturnValue({ command: 'npm-mock', args: [] }),
  getCliCommand: sharedGetCliCommandMock,
  executeCommand: vi.fn().mockImplementation(async (_cmd: string, _args: string[]) => {
    execCommandCalls.push({ command: _cmd, args: _args ?? [] });
    return undefined;
  }),
}));

// ============================================================================
// SNAPSHOT HELPERS
// ============================================================================

interface DatabaseExecResultShape {
  created: string[];
  updated: string[];
  skipped: string[];
  conflicts: Array<{ path: string; existsAs: 'file' | 'directory' }>;
  wouldRun: string[];
  warnings: string[];
}

interface CharacterizationSnapshot {
  created: string[];
  updated: string[];
  skipped: string[];
  conflicts: Array<{ path: string; existsAs: 'file' | 'directory' }>;
  wouldRun: string[];
  warnings: string[];
  fileContents: Record<string, string>;
  packageJson: {
    scripts: Record<string, string>;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    allowScripts?: Record<string, boolean>;
  };
  envFile: {
    content: string;
    action: 'created' | 'appended' | 'preserved' | 'skipped';
  };
  prismaSchema: {
    content: string;
    action: 'created' | 'merged' | 'skipped';
    generatorOutput: string;
  };
  commandsRun: Array<{
    command: string;
    args: string[];
    type: 'install' | 'prisma-init' | 'prisma-generate' | 'prisma-db-push' | 'other';
  }>;
  generatorResult: DatabaseExecResultShape;
  verification: { passed: boolean; failures: string[] };
  metadata: { fixtureId: string; generator: 'database' };
  resolvedCommands: Array<{
    getCliCommand: { parseFn: string; args: string[] } | null;
    executeCommand: { command: string; args: string[] } | null;
  }>;
  writtenFiles: Record<string, { bytes: number; sha256: string }>;
}

function classifyCommand(
  command: string,
  args: string[]
): CharacterizationSnapshot['commandsRun'][number]['type'] {
  const joined = `${command} ${args.join(' ')}`;
  if (joined.includes('prisma') && joined.includes('init')) return 'prisma-init';
  if (joined.includes('prisma') && joined.includes('generate')) return 'prisma-generate';
  if (joined.includes('prisma') && joined.includes('db') && joined.includes('push'))
    return 'prisma-db-push';
  if (args[0] === 'install' || args[0] === 'add') return 'install';
  return 'other';
}

function normalizeContent(content: string): string {
  return content
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n+$/, '\n');
}

type PackageJsonManifest = {
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  allowScripts?: Record<string, boolean>;
  [key: string]: unknown;
};

function normalizePackageJson(json: PackageJsonManifest): PackageJsonManifest {
  if (!json) return json;
  return {
    ...json,
    scripts: json.scripts ? Object.fromEntries(Object.entries(json.scripts).sort()) : {},
    dependencies: json.dependencies
      ? Object.fromEntries(Object.entries(json.dependencies).sort())
      : {},
    devDependencies: json.devDependencies
      ? Object.fromEntries(Object.entries(json.devDependencies).sort())
      : {},
    allowScripts: json.allowScripts
      ? Object.fromEntries(Object.entries(json.allowScripts).sort())
      : undefined,
  };
}

function captureSnapshot(
  fixtureId: string,
  context: { awareness: { projectRoot: string } },
  execResult: DatabaseExecResultShape,
  verification: { passed: boolean; failures: string[] }
): CharacterizationSnapshot {
  const pkgPath = path.join(context.awareness.projectRoot, 'package.json');
  const pkgContent =
    fsMockStore._files.get(pkgPath) ?? fsMockStore._files.get('package.json') ?? '{}';
  const pkg = JSON.parse(pkgContent);

  const envPath = path.join(context.awareness.projectRoot, '.env');
  const envContent = fsMockStore._files.get(envPath) ?? fsMockStore._files.get('.env') ?? '';
  const envAction = envContent
    ? execResult.created.some(f => f.includes('.env'))
      ? 'created'
      : 'appended'
    : 'skipped';

  const schemaPath = path.join(context.awareness.projectRoot, 'prisma/schema.prisma');
  const schemaContent =
    fsMockStore._files.get(schemaPath) ?? fsMockStore._files.get('prisma/schema.prisma') ?? '';
  const schemaAction = schemaContent
    ? execResult.created.some(f => f.includes('schema.prisma'))
      ? 'created'
      : 'merged'
    : 'skipped';

  let generatorOutput = 'lib/generated/prisma';
  if (schemaContent) {
    const match = schemaContent.match(/output\s*=\s*"([^"]+)"/);
    if (match) {
      const relativeToPrismaDir = match[1];
      generatorOutput = relativeToPrismaDir.startsWith('../')
        ? relativeToPrismaDir.slice(3)
        : relativeToPrismaDir;
    }
  }

  const fileContents: Record<string, string> = {};
  for (const [filePath, content] of fsMockStore._files) {
    if (
      !filePath.startsWith('node_modules/') &&
      filePath !== 'package.json' &&
      filePath !== '.env' &&
      filePath !== 'prisma/schema.prisma'
    ) {
      fileContents[filePath] = normalizeContent(content);
    }
  }
  fileContents['.env'] = normalizeContent(envContent);
  fileContents['prisma/schema.prisma'] = normalizeContent(schemaContent);
  fileContents['package.json'] = JSON.stringify(normalizePackageJson(pkg), null, 2);

  // Record actual spawn calls captured by the executeCommand mock, in order.
  const commandsRun = ((fs.executeCommand as Mock).mock.calls as Array<[string, string[]]>).map(
    ([command, args]) => ({
      command,
      args,
      type: classifyCommand(command, args),
    })
  );

  return {
    created: [...execResult.created].sort(),
    updated: [...execResult.updated].sort(),
    skipped: [...execResult.skipped].sort(),
    conflicts: [...execResult.conflicts].sort((a, b) => a.path.localeCompare(b.path)),
    wouldRun: [...execResult.wouldRun],
    warnings: [...execResult.warnings],
    fileContents,
    packageJson: normalizePackageJson(pkg),
    envFile: {
      content: normalizeContent(envContent),
      action: envAction as 'created' | 'appended' | 'preserved' | 'skipped',
    },
    prismaSchema: {
      content: normalizeContent(schemaContent),
      action: schemaAction as 'created' | 'merged' | 'skipped',
      generatorOutput,
    },
    commandsRun,
    generatorResult: execResult,
    verification,
    metadata: { fixtureId, generator: 'database' },
    resolvedCommands: (() => {
      const max = Math.max(getCliCommandCalls.length, execCommandCalls.length);
      const out: Array<{
        getCliCommand: { parseFn: string; args: string[] } | null;
        executeCommand: { command: string; args: string[] } | null;
      }> = [];
      for (let i = 0; i < max; i++) {
        out.push({
          getCliCommand: getCliCommandCalls[i] ?? null,
          executeCommand: execCommandCalls[i] ?? null,
        });
      }
      return out;
    })(),
    writtenFiles: (() => {
      const out: Record<string, { bytes: number; sha256: string }> = {};
      for (const [filePath, content] of [...fsMockStore._files].sort((a, b) =>
        a[0].localeCompare(b[0])
      )) {
        if (filePath.startsWith('node_modules/')) continue;
        const normalized = normalizeContent(content);
        out[filePath] = {
          bytes: Buffer.byteLength(normalized, 'utf8'),
          sha256: createHash('sha256').update(normalized, 'utf8').digest('hex'),
        };
      }
      return out;
    })(),
  };
}

function makeInspection(overrides: Partial<DatabaseInspection> = {}): DatabaseInspection {
  return {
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
    helperCandidates: [],
    defaultHelperPath: 'lib/prisma.ts',
    ...overrides,
  };
}

function makeInstaller() {
  const fsMock = fs as unknown as FSInterface;
  return createDependencyInstaller({ agent: 'npm', fs: fsMock });
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const fsMock = fs as unknown as FSInterface;
  return {
    logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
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

// ============================================================================
// TEST SETUP
// ============================================================================

let originalCwd: string;
let tempDir: string;
let originalIsTTY: boolean;

beforeEach(async () => {
  originalCwd = process.cwd();
  originalIsTTY = process.stdout.isTTY;
  vi.stubEnv('CI', '');
  Object.defineProperty(process.stdout, 'isTTY', {
    value: true,
    writable: true,
    configurable: true,
  });
  tempDir = path.join(
    os.tmpdir(),
    `dxg-char-db-${Date.now()}-${Math.random().toString(36).substring(2, 15)}`
  );
  fs.mkdirSync(tempDir, { recursive: true });
  process.chdir(tempDir);
  workaroundFlags.triggerPrismaInitWorkaround = false;
  workaroundFlags.triggerPrismaGenerateWorkaround = false;
  fsMockStore._files.clear();
  fsMockStore._directories.clear();
  lastPrismaInitOutput = null;
  (fs.executeCommand as Mock).mockClear();
  (fs.executeCommand as Mock).mockImplementation(defaultExecuteFake);
  (fs.writeFile as Mock).mockClear();
  (fs.readFile as Mock).mockClear();
  (fs.pathExists as Mock).mockClear();
  (fs.stat as Mock).mockClear();
  (fs.mkdir as Mock).mockClear();
  (fs.readJson as Mock).mockClear();
  (fs.writeJson as Mock).mockClear();
  (getCliCommand as Mock).mockClear();
  getCliCommandCalls.length = 0;
  execCommandCalls.length = 0;
  unifiedPromptsAskMock.mockReset();
  unifiedPromptsConfirmMock.mockReset();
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

// ============================================================================
// FIXTURE DEFINITIONS
// ============================================================================

interface Fixture {
  id: string;
  description: string;
  setup: (context: any) => Promise<void>;
  answers: Record<string, unknown>;
  inspection: DatabaseInspection;
}

const fixtures: Fixture[] = [
  {
    id: 'db-sqlite-fresh',
    description: 'SQLite, fresh project',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
    },
    answers: {
      provider: 'sqlite',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'file:./dev.db',
    },
    inspection: makeInspection(),
  },
  {
    id: 'db-postgres-fresh',
    description: 'PostgreSQL, fresh project',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
    },
    answers: {
      provider: 'postgresql',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public',
    },
    inspection: makeInspection(),
  },
  {
    id: 'db-sqlite-existing-env',
    description: 'SQLite, existing .env with placeholder',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
      await fs.writeFile('.env', '# Existing env\nDATABASE_URL="file:./dev.db"\n', 'utf8');
    },
    answers: {
      provider: 'sqlite',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'file:./dev.db',
    },
    inspection: makeInspection({
      envExists: true,
      envHasDatabaseUrl: true,
      envContent: '# Existing env\nDATABASE_URL="file:./dev.db"\n',
    }),
  },
  {
    id: 'db-postgres-existing-env',
    description: 'PostgreSQL, existing .env without DATABASE_URL',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
      await fs.writeFile('.env', '# Existing env\nOTHER_VAR=value\n', 'utf8');
    },
    answers: {
      provider: 'postgresql',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public',
    },
    inspection: makeInspection({
      envExists: true,
      envHasDatabaseUrl: false,
      envContent: '# Existing env\nOTHER_VAR=value\n',
    }),
  },
  {
    id: 'db-sqlite-existing-schema',
    description: 'SQLite, existing schema.prisma',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
      await fs.mkdir('prisma', { recursive: true });
      await fs.writeFile(
        'prisma/schema.prisma',
        'generator client { provider = "prisma-client" output = "../lib/generated/prisma" }\ndatasource db { provider = "sqlite" url = "file:./dev.db" }',
        'utf8'
      );
      await fs.writeFile(
        'prisma7.config.ts',
        'import { defineConfig } from "prisma/config";\nexport default defineConfig({ migrations: { path: "prisma/migrations" } });',
        'utf8'
      );
    },
    answers: {
      provider: 'sqlite',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'file:./dev.db',
    },
    inspection: makeInspection({
      schemaExists: true,
      configExists: true,
      prismaDirExists: true,
      schemaHasGenerator: true,
      generatorOutput: 'lib/generated/prisma',
      envExists: true,
      envHasDatabaseUrl: true,
      envContent: 'DATABASE_URL="file:./dev.db"\n',
    }),
  },
  {
    id: 'db-postgres-existing-schema',
    description: 'PostgreSQL, existing schema.prisma',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
      await fs.mkdir('prisma', { recursive: true });
      await fs.writeFile(
        'prisma/schema.prisma',
        'generator client { provider = "prisma-client" output = "../lib/generated/prisma" }\ndatasource db { provider = "postgresql" url = env("DATABASE_URL") }',
        'utf8'
      );
      await fs.writeFile(
        'prisma7.config.ts',
        'import { defineConfig } from "prisma/config";\nexport default defineConfig({ migrations: { path: "prisma/migrations" } });',
        'utf8'
      );
      await fs.writeFile(
        '.env',
        'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"\n',
        'utf8'
      );
    },
    answers: {
      provider: 'postgresql',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public',
    },
    inspection: makeInspection({
      schemaExists: true,
      configExists: true,
      prismaDirExists: true,
      schemaHasGenerator: true,
      generatorOutput: 'lib/generated/prisma',
      envExists: true,
      envHasDatabaseUrl: true,
      envContent: 'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"\n',
    }),
  },
  {
    id: 'db-sqlite-rerun-noop',
    description: 'SQLite, fully reconciled rerun (true no-op)',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify(
          {
            devDependencies: {
              prisma: '^7.10.1',
              '@types/node': '^20.0.0',
              '@types/better-sqlite3': '^7.6.0',
              tsx: '^4.0.0',
            },
            dependencies: {
              '@prisma/client': '^7.10.1',
              '@prisma/adapter-better-sqlite3': '^7.10.1',
              dotenv: '^16.0.0',
            },
            scripts: {
              'db:generate': 'prisma generate --no-hints',
              'db:push': 'prisma db push',
              'db:seed': 'tsx prisma/seed.ts',
              'db:studio': 'prisma studio',
            },
            allowScripts: {
              prisma: true,
              'better-sqlite3': true,
              '@prisma/engines': true,
            },
          },
          null,
          2
        ),
        'utf8'
      );
      await fs.mkdir('prisma', { recursive: true });
      await fs.writeFile(
        'prisma/schema.prisma',
        'generator client { provider = "prisma-client" output = "../lib/generated/prisma" }\ndatasource db { provider = "sqlite" url = "file:./dev.db" }',
        'utf8'
      );
      await fs.writeFile(
        'prisma7.config.ts',
        'import { defineConfig } from "prisma/config";\nexport default defineConfig({ migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" } });',
        'utf8'
      );
      await fs.writeFile('.env', 'DATABASE_URL="file:./dev.db"\n', 'utf8');
      await fs.mkdir('lib', { recursive: true });
      await fs.writeFile('lib/prisma.ts', '// Prisma client helper', 'utf8');
      await fs.mkdir('lib/generated/prisma', { recursive: true });
      await fs.writeFile('lib/generated/prisma/client.ts', '// generated client', 'utf8');
      await fs.writeFile('prisma/seed.ts', '// seed', 'utf8');
      await fs.writeFile('.gitignore', '.env\n', 'utf8');
    },
    answers: {
      provider: 'sqlite',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'file:./dev.db',
    },
    inspection: makeInspection({
      schemaExists: true,
      configExists: true,
      prismaDirExists: true,
      schemaHasGenerator: true,
      generatorOutput: 'lib/generated/prisma',
      prismaVersion: 'satisfied',
      clientVersion: 'satisfied',
      prismaDeclaredSpec: 'prisma@^7.10.1',
      clientDeclaredSpec: '@prisma/client@^7.10.1',
      providerDependenciesMissing: [],
      seedRunnerDeclared: true,
      prismaInstalled: true,
      clientInstalled: true,
      envExists: true,
      envHasDatabaseUrl: true,
      envContent: 'DATABASE_URL="file:./dev.db"\n',
      helperCandidates: ['lib/prisma.ts'],
    }),
  },
];

// ============================================================================
// CHARACTERIZATION TESTS
// ============================================================================

describe('Database Generator - Execute Phase Characterization', () => {
  for (const fixture of fixtures) {
    test(fixture.id, async () => {
      await fixture.setup(makeContext());

      const context = makeContext();
      context.dryRun = false;
      context.force = true;
      context.nonInteractive = true;

      const execResult = await executeDatabase(
        fixture.answers,
        context,
        planDatabase(fixture.answers, fixture.inspection)
      );

      const verification = await verifyDatabase(
        fixture.answers,
        context,
        planDatabase(fixture.answers, fixture.inspection)
      ).then(
        () => ({ passed: true, failures: [] as string[] }),
        e => ({ passed: false, failures: [e.message] })
      );

      const snapshot = captureSnapshot(fixture.id, context, execResult, verification);

      expect(snapshot).toMatchSnapshot();
    });
  }
});

describe('Database Generator - Dry-run Characterization', () => {
  for (const fixture of fixtures) {
    test(`${fixture.id}-dryrun`, async () => {
      await fixture.setup(makeContext());

      const context = makeContext();
      context.dryRun = true;
      context.force = true;
      context.nonInteractive = true;

      const execResult = await executeDatabase(
        fixture.answers,
        context,
        planDatabase(fixture.answers, fixture.inspection)
      );

      const snapshot = captureSnapshot(`${fixture.id}-dryrun`, context, execResult, {
        passed: true,
        failures: [],
      });

      expect(snapshot).toMatchSnapshot();
    });
  }
});

// ============================================================================
// HOLE-FILLING TESTS — target lines not reached by characterization fixtures
// ============================================================================

describe('Database Generator - Hole-Filling Tests', () => {
  test('writes .env when no existing .env', async () => {
    // Aucun .env créé dans le setup
    await fs.writeFile(
      'package.json',
      JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
      'utf8'
    );

    const context = makeContext();
    const answers = {
      provider: 'postgresql',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public',
    };
    const plan = planDatabase(answers, makeInspection());
    await executeDatabase(answers, context, plan);

    expect(fsMockStore._files.has('.env')).toBe(true);
  });

  test('writes lib/prisma.ts helper', async () => {
    await fs.writeFile(
      'package.json',
      JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
      'utf8'
    );

    const context = makeContext();
    const answers = {
      provider: 'sqlite',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'file:./dev.db',
    };
    const plan = planDatabase(answers, makeInspection());
    await executeDatabase(answers, context, plan);

    expect(fsMockStore._files.has('lib/prisma.ts')).toBe(true);
  });

  test('uses prisma@7 for init', async () => {
    await fs.writeFile(
      'package.json',
      JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
      'utf8'
    );

    const context = makeContext();
    const answers = {
      provider: 'sqlite',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'file:./dev.db',
    };
    const plan = planDatabase(answers, makeInspection());
    await executeDatabase(answers, context, plan);

    // prisma@7 doit apparaître dans les commandes exécutées
    const prismaInitCmd = execCommandCalls.find(
      c => c.command === 'npx' && c.args.includes('prisma@7')
    );
    expect(prismaInitCmd).toBeDefined();
  });

  test('writes .env replacing placeholder DATABASE_URL', async () => {
    // .env existant avec un placeholder DATABASE_URL à remplacer
    await fs.writeFile(
      'package.json',
      JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
      'utf8'
    );
    await fs.writeFile('.env', '# Existing\nDATABASE_URL="placeholder"\n', 'utf8');

    const context = makeContext();
    const answers = {
      provider: 'postgresql',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public',
    };
    const inspection = makeInspection({
      envExists: true,
      envHasDatabaseUrl: true,
      envContent: '# Existing\nDATABASE_URL="placeholder"\n',
    });
    const plan = planDatabase(answers, inspection);
    await executeDatabase(answers, context, plan);

    expect(fsMockStore._files.has('.env')).toBe(true);
    const envContent = fsMockStore._files.get('.env');
    expect(envContent).not.toContain('placeholder');
  });

  test('appends DATABASE_URL to .env without it', async () => {
    // .env existant mais sans DATABASE_URL, provider sqlite qui a une DATABASE_URL line
    await fs.writeFile(
      'package.json',
      JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
      'utf8'
    );
    await fs.writeFile('.env', '# Existing\nOTHER_VAR=value\n', 'utf8');

    const context = makeContext();
    const answers = {
      provider: 'sqlite',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'file:./dev.db',
    };
    const inspection = makeInspection({
      envExists: true,
      envHasDatabaseUrl: false,
      envContent: '# Existing\nOTHER_VAR=value\n',
    });
    const plan = planDatabase(answers, inspection);
    await executeDatabase(answers, context, plan);

    expect(fsMockStore._files.has('.env')).toBe(true);
    const envContent = fsMockStore._files.get('.env');
    expect(envContent).toContain('DATABASE_URL');
    expect(envContent).toContain('file:./dev.db');
  });

  test('prisma-seed.tmpl third line is the prisma import', () => {
    const template = String(
      fs.readFileSync(path.join(__dirname, 'templates/prisma-seed.tmpl'), 'utf8')
    );
    const thirdLine = template.split(/\r?\n/)[2].replace(/\r$/, '');
    expect(thirdLine).toBe('import { prisma } from "{{helperImportFromSeed}}";');
  });

  test('appends missing individual lines to .env when placeholder replaced', async () => {
    // Provider mysql avec placeholder DATABASE_URL + user URL : placeholder remplacé,
    // puis individual lines manquantes ajoutées (branche missingLines.join).
    await fs.writeFile(
      'package.json',
      JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
      'utf8'
    );
    await fs.writeFile(
      '.env',
      '# Existing\nDATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE"\n',
      'utf8'
    );

    const context = makeContext();
    const answers = {
      provider: 'mysql',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'mysql://user:pass@host:3306/db',
    };
    // mysql a des individual lines, placeholder présent → remplacement + individual lines
    const inspection = makeInspection({
      schemaExists: true,
      envExists: true,
      envHasDatabaseUrl: true,
      envContent: '# Existing\nDATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE"\n',
    });
    const plan = planDatabase(answers, inspection);
    await executeDatabase(answers, context, plan);

    expect(fsMockStore._files.has('.env')).toBe(true);
    const envContent = fsMockStore._files.get('.env');
    // Le placeholder DATABASE_URL a été remplacé par l'URL user
    expect(envContent).toContain('DATABASE_URL="mysql://user:pass@host:3306/db"');
    // Les individual lines ont été ajoutées (branche missingLines.join), chacune sur sa ligne
    expect(envContent).toContain('DATABASE_HOST="host"\n');
    expect(envContent).toContain('DATABASE_USER="user"\n');
    expect(envContent).toContain('DATABASE_PASSWORD="pass"\n');
    expect(envContent).toContain('DATABASE_NAME="db"\n');
    expect(envContent).toContain('DATABASE_PORT="3306"\n');
  });

  test('creates .env with trailing empty line when none exists', async () => {
    // Aucun .env existant, provider sqlite
    await fs.writeFile(
      'package.json',
      JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
      'utf8'
    );

    const context = makeContext();
    const answers = {
      provider: 'sqlite',
      orm: 'prisma',
      installPrismaSkills: false,
      databaseScripts: 'recommended',
      helperPath: 'lib/prisma.ts',
      databaseUrl: 'file:./dev.db',
    };
    const plan = planDatabase(answers, makeInspection());
    await executeDatabase(answers, context, plan);

    expect(fsMockStore._files.has('.env')).toBe(true);
    const envContent = fsMockStore._files.get('.env')!;
    // Le .env créé doit se terminer par une ligne vide (lines.push(""))
    expect(envContent.endsWith('\n')).toBe(true);
  });
});
