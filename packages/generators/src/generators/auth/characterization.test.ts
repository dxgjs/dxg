import { describe, test, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import * as fs from '@dxgjs/fs';
import { ValidationError } from '@dxgjs/errors';
import type { ReadFileOptions, WriteFileOptions, MkdirOptions } from '@dxgjs/fs';
import { render as realRender } from '@dxgjs/templates';
import * as path from 'path';
import * as os from 'os';
import { createHash } from 'node:crypto';
import { createDependencyInstaller } from '../../install';
import type { FSInterface } from '../../types';
import type { AuthInspection } from './auth-meta';
import * as authMeta from './auth-meta';
import { planAuth, verifyAuth, executeAuth, type AuthAnswers, type AuthExecResult } from './index';

// Mock generateAuthSecret for deterministic BETTER_AUTH_SECRET in tests
// Using vi.spyOn in beforeEach/afterEach to avoid hoisting issues with vi.mock
let generateAuthSecretSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  generateAuthSecretSpy = vi
    .spyOn(authMeta, 'generateAuthSecret')
    .mockReturnValue('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
});

afterEach(() => {
  generateAuthSecretSpy.mockRestore();
});

// ============================================================================
// MOCK INFRASTRUCTURE (mirrors database/characterization.test.ts)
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
      return { all: 'added packages', stdout: '', stderr: '' };
    }
    if (command === 'npx' && args[0] === 'prisma' && args[1] === 'generate') {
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
        `${outputPathRelativeToProjectRoot}/index.js`,
        '// generated prisma client\n'
      );
      return { all: 'prisma generate ok', stdout: '', stderr: '' };
    }
    if (command === 'tsx' && args[0] === 'lib/generate-routes.ts') {
      fsMockStore._files.set('lib/generated-routes.ts', '// generated routes\n');
      return { all: 'routes generated', stdout: '', stderr: '' };
    }
    if (command === 'node' && args[0] === 'scripts/update-blocklist.mjs') {
      fsMockStore._directories.add('data');
      fsMockStore._files.set('data/disposable-domains.json', '["example.com"]');
      return { all: 'blocklist updated', stdout: '', stderr: '' };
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
          // The passthrough writes to the real disk (temp dir per test). Ensure the
          // parent directory exists there too, otherwise actual.writeFile throws
          // ENOENT for the very first file written into a new subdirectory (e.g.
          // prisma/schema.prisma before any fixture created prisma/ on disk).
          if (dir) await actual.mkdir(dir, { recursive: true });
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

const sharedGetCliCommandMock = vi.hoisted(() => {
  return vi.fn().mockImplementation((_parseFn: unknown, args: string[]) => {
    const parseFnName =
      _parseFn === parseNiMock ? 'parseNi' : _parseFn === parseNlxMock ? 'parseNlx' : 'unknown';
    getCliCommandCalls.push({ parseFn: parseFnName, args: args ?? [] });
    if (!args || args.length === 0) return { command: 'npm-mock', args: [] };
    if (args[0] === 'prisma' && args[1] === 'generate') return { command: 'npx', args: [...args] };
    if (args.includes('-D') && !args.includes('add'))
      return { command: 'npm-mock', args: ['install', '-D', ...args.slice(1)] };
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
    execCommandCalls.push({ command: _cmd, args: _args ?? [] });
    return undefined;
  }),
}));

// ============================================================================
// SNAPSHOT HELPERS
// ============================================================================

interface CharacterizationSnapshot {
  createdFiles: string[];
  updatedFiles: string[];
  skippedFiles: string[];
  conflictFiles: string[];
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
    cwd: string;
    type:
      | 'install'
      | 'prisma-init'
      | 'prisma-generate'
      | 'prisma-db-push'
      | 'routes-generate'
      | 'update-blocklist'
      | 'other';
  }>;
  installerCalls: Array<{ plan: unknown; result: unknown }>;
  generatorResult: AuthExecResult;
  verification: { passed: boolean; failures: string[] };
  metadata: { fixtureId: string; generator: 'auth' };
  resolvedCommands: Array<{
    getCliCommand: { parseFn: string; args: string[] } | null;
    executeCommand: { command: string; args: string[] } | null;
  }>;
  writtenFiles: Record<string, { bytes: number; sha256: string }>;
}

function normalizeContent(content: string): string {
  return (
    content
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+$/gm, '')
      .replace(/\n+$/, '\n')
      // Non-deterministic secret timestamp (computeEnvPlan / computeAuthTemplateData)
      .replace(/generate-secret-\d+/g, 'generate-secret-<RANDOM>')
      // Normalize temp directory paths (dxg-char-auth-<timestamp>-<random>)
      .replace(/dxg-char-auth-\d+-[a-z0-9]+/g, 'dxg-char-auth-<TEMP_DIR>')
  );
}

function normalizeErrors(errors: string[]): string[] {
  return errors.map(e => e.replace(/dxg-char-auth-\d+-[a-z0-9]+/g, 'dxg-char-auth-<TEMP_DIR>'));
}

function normalizePackageJson(json: unknown): Record<string, unknown> {
  if (!json || typeof json !== 'object') return {};
  const pkg = json as Record<string, Record<string, unknown>>;
  const sortEntries = (obj: Record<string, unknown> | undefined) =>
    obj ? Object.fromEntries(Object.entries(obj).sort()) : {};
  const result: Record<string, unknown> = {
    scripts: sortEntries(pkg.scripts),
    dependencies: sortEntries(pkg.dependencies),
    devDependencies: sortEntries(pkg.devDependencies),
  };
  if (pkg.allowScripts) result.allowScripts = sortEntries(pkg.allowScripts);
  return result;
}

function captureSnapshot(
  fixtureId: string,
  context: { awareness: { projectRoot: string } },
  execResult: AuthExecResult,
  verification: { passed: boolean; failures: string[] }
): CharacterizationSnapshot {
  const pkgPath = path.join(context.awareness.projectRoot, 'package.json');
  const pkgContent =
    fsMockStore._files.get(pkgPath) ?? fsMockStore._files.get('package.json') ?? '{}';
  const pkg = JSON.parse(pkgContent);

  const envPath = path.join(context.awareness.projectRoot, '.env');
  const envContent = fsMockStore._files.get(envPath) ?? fsMockStore._files.get('.env') ?? '';
  const envAction = envContent
    ? execResult.createdFiles.some(f => f.includes('.env'))
      ? 'created'
      : 'appended'
    : 'skipped';

  const schemaPath = path.join(context.awareness.projectRoot, 'prisma/schema.prisma');
  const schemaContent =
    fsMockStore._files.get(schemaPath) ?? fsMockStore._files.get('prisma/schema.prisma') ?? '';
  const schemaAction = schemaContent
    ? execResult.createdFiles.some(f => f.includes('schema.prisma'))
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

  const commandsRun =
    execResult.commandsRun?.map((cmd: string) => {
      const normalized = cmd.replace(/^\$+\s*/, '');
      let type: CharacterizationSnapshot['commandsRun'][number]['type'] = 'other';
      if (normalized.includes('prisma') && normalized.includes('init')) type = 'prisma-init';
      else if (normalized.includes('prisma') && normalized.includes('generate'))
        type = 'prisma-generate';
      else if (normalized.includes('prisma') && normalized.includes('db push'))
        type = 'prisma-db-push';
      else if (normalized.includes('install')) type = 'install';
      else if (normalized.includes('routes:generate') || normalized.includes('generate-routes'))
        type = 'routes-generate';
      else if (normalized.includes('update:blocklist')) type = 'update-blocklist';
      return {
        command: normalized.split(' ')[0],
        args: normalized.split(' ').slice(1),
        cwd: '.',
        type,
      };
    }) || [];

  // Normalize generatorResult errors to remove non-deterministic temp paths
  const normalizedExecResult = {
    ...execResult,
    errors: normalizeErrors(execResult.errors ?? []),
  };

  return {
    createdFiles: [...execResult.createdFiles].sort(),
    updatedFiles: [...execResult.updatedFiles].sort(),
    skippedFiles: [...execResult.skippedFiles].sort(),
    conflictFiles: [...execResult.conflictFiles].sort(),
    fileContents,
    packageJson: normalizePackageJson(pkg) as CharacterizationSnapshot['packageJson'],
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
    installerCalls: [],
    generatorResult: normalizedExecResult,
    verification,
    metadata: { fixtureId, generator: 'auth' },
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

function makeInspection(overrides: Partial<AuthInspection> = {}): AuthInspection {
  return {
    packageJsonExists: false,
    authDepsDeclared: [],
    authDevDepsDeclared: [],
    authDepsMissing: [],
    authDevDepsMissing: [],
    authDepsSatisfied: [],
    authDevDepsSatisfied: [],
    schemaExists: false,
    schemaHasAuthModels: [],
    schemaMissingAuthModels: [
      'User',
      'Session',
      'Account',
      'Verification',
      'TwoFactor',
      'VerificationContext',
    ],
    schemaHasOrgModels: false,
    authConfigExists: false,
    authClientExists: false,
    emailModuleExists: false,
    emailTemplatesExist: [],
    authRoutesExist: false,
    generatedRoutesExist: false,
    actionsExist: false,
    hooksExist: false,
    componentsAuthExist: [],
    pagesAuthExist: [],
    envExists: false,
    envHasAuthSecrets: [],
    envMissingAuthSecrets: [],
    hasShadcnUi: false,
    hasTailwindV4: false,
    componentsJsonExists: false,
    blocklistExists: false,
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
// TEST SETUP — HERMETICITY: run each test in a fresh temp dir so real fs writes
// (via mocked @dxgjs/fs pass-throughs) never land inside the repo working tree.
// This prevents leaks like the 2026-12-17 incident where a generated .env
// was written into packages/generators/.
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
    `dxg-char-auth-${Date.now()}-${Math.random().toString(36).substring(2, 15)}`
  );
  fs.mkdirSync(tempDir, { recursive: true });
  process.chdir(tempDir);
  fsMockStore._files.clear();
  fsMockStore._directories.clear();
  (fs.executeCommand as Mock).mockClear();
  (fs.executeCommand as Mock).mockImplementation(defaultExecuteFake);
  (fs.writeFile as Mock).mockClear();
  (fs.readFile as Mock).mockClear();
  (fs.pathExists as Mock).mockClear();
  (fs.stat as Mock).mockClear();
  (fs.mkdir as Mock).mockClear();
  (fs.readJson as Mock).mockClear();
  (fs.writeJson as Mock).mockClear();
  (sharedGetCliCommandMock as Mock).mockClear();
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
// FIXTURE DEFINITIONS (7 fixtures per CHARACTERIZATION_TEST_HARNESS_DESIGN.md)
// ============================================================================

interface Fixture {
  id: string;
  description: string;
  setup: () => Promise<void>;
  answers: AuthAnswers;
  inspection: AuthInspection;
}

const defaultAuthAnswers: AuthAnswers = {
  enableEmailPassword: true,
  enableEmailVerification: true,
  socialProviders: [],
  plugins: [],
  emailProvider: 'gmail',
  addMiddleware: true,
  authHelperPath: 'lib/auth.ts',
  authClientPath: 'lib/auth-client.ts',
  emailDir: 'emails',
  authScripts: 'recommended',
  installAuthSkills: false,
};

// A minimal existing schema used by merge fixtures
const existingSchemaWithUser = [
  'generator client {',
  '  provider = "prisma-client"',
  '  output = "../lib/generated/prisma"',
  '}',
  '',
  'datasource db {',
  '  provider = "postgresql"',
  '  url = env("DATABASE_URL")',
  '}',
  '',
  'model User {',
  '  id    String  @id @default(cuid())',
  '  email String  @unique',
  '  name  String?',
  '}',
  '',
].join('\n');

const fixtures: Fixture[] = [
  {
    id: 'auth-email-none',
    description: 'Email/password only, no social providers, custom SMTP (empty fields)',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
      await fs.mkdir('prisma', { recursive: true });
      await fs.writeFile('prisma/schema.prisma', existingSchemaWithUser, 'utf8');
    },
    answers: {
      ...defaultAuthAnswers,
      socialProviders: [],
      plugins: [],
      emailProvider: 'custom',
      addMiddleware: false,
      authScripts: 'skip',
    },
    inspection: makeInspection(),
  },
  {
    id: 'auth-email-resend',
    description: 'Email/password + Resend email provider',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
      await fs.mkdir('prisma', { recursive: true });
      await fs.writeFile('prisma/schema.prisma', existingSchemaWithUser, 'utf8');
    },
    answers: {
      ...defaultAuthAnswers,
      socialProviders: [],
      plugins: ['twoFactor'],
      emailProvider: 'resend',
      addMiddleware: true,
      authScripts: 'recommended',
    },
    inspection: makeInspection(),
  },
  {
    id: 'auth-social-github-google',
    description: 'GitHub + Google OAuth providers',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
      await fs.mkdir('prisma', { recursive: true });
      await fs.writeFile('prisma/schema.prisma', existingSchemaWithUser, 'utf8');
    },
    answers: {
      ...defaultAuthAnswers,
      socialProviders: ['github', 'google'],
      plugins: ['twoFactor', 'organization'],
      emailProvider: 'gmail',
      addMiddleware: true,
      authScripts: 'recommended',
    },
    inspection: makeInspection(),
  },
  {
    id: 'auth-social-all',
    description: 'All 7 social providers and all plugins',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
      await fs.mkdir('prisma', { recursive: true });
      await fs.writeFile('prisma/schema.prisma', existingSchemaWithUser, 'utf8');
    },
    answers: {
      ...defaultAuthAnswers,
      socialProviders: ['github', 'google', 'discord', 'gitlab', 'twitter', 'microsoft', 'apple'],
      plugins: [
        'twoFactor',
        'organization',
        'multiSession',
        'lastLoginMethod',
        'magicLink',
        'passkey',
        'admin',
      ],
      emailProvider: 'gmail',
      addMiddleware: true,
      authScripts: 'recommended',
    },
    inspection: makeInspection(),
  },
  {
    id: 'auth-existing-user-model',
    description: 'Existing Prisma schema with a User model — merge path',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
        'utf8'
      );
      await fs.mkdir('prisma', { recursive: true });
      await fs.writeFile('prisma/schema.prisma', existingSchemaWithUser, 'utf8');
      await fs.writeFile(
        '.env',
        'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"\n',
        'utf8'
      );
    },
    answers: defaultAuthAnswers,
    inspection: makeInspection({
      packageJsonExists: true,
      schemaExists: true,
      schemaHasAuthModels: ['User'],
      schemaMissingAuthModels: [
        'Session',
        'Account',
        'Verification',
        'TwoFactor',
        'VerificationContext',
      ],
      envExists: true,
      envHasAuthSecrets: [],
    }),
  },
  {
    id: 'auth-existing-scripts',
    description: 'Existing package.json with some auth scripts already present',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify(
          {
            devDependencies: { prisma: '^7.10.1', tsx: '^4.0.0' },
            dependencies: {
              '@prisma/client': '^7.10.1',
              'better-auth': '^1.6.28',
            },
            scripts: {
              'auth:generate':
                'pnpm dlx auth@latest generate --config ./lib/auth.ts --output ./prisma/new-schema.prisma --yes',
              'auth:migrate': 'pnpm dlx auth@latest migrate',
              'routes:generate': 'tsx lib/generate-routes.ts',
            },
          },
          null,
          2
        ),
        'utf8'
      );
      await fs.mkdir('prisma', { recursive: true });
      await fs.writeFile('prisma/schema.prisma', existingSchemaWithUser, 'utf8');
      await fs.writeFile(
        '.env',
        'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"\nBETTER_AUTH_SECRET="existing-real-secret"\n',
        'utf8'
      );
    },
    answers: defaultAuthAnswers,
    inspection: makeInspection({
      packageJsonExists: true,
      authDepsDeclared: ['better-auth@^1.6.28', '@prisma/client@^7.10.1'],
      authDevDepsDeclared: ['prisma@^7.10.1', 'tsx@^4.0.0'],
      authDepsMissing: [],
      authDevDepsMissing: [],
      authDepsSatisfied: ['better-auth@^1.6.28', '@prisma/client@^7.10.1'],
      authDevDepsSatisfied: ['prisma@^7.10.1', 'tsx@^4.0.0'],
      schemaExists: true,
      schemaHasAuthModels: [],
      schemaMissingAuthModels: [
        'User',
        'Session',
        'Account',
        'Verification',
        'TwoFactor',
        'VerificationContext',
      ],
      envExists: true,
      envHasAuthSecrets: ['BETTER_AUTH_SECRET'],
    }),
  },
  {
    id: 'auth-rerun-noop',
    description: 'Fully reconciled rerun (true no-op)',
    setup: async () => {
      await fs.writeFile(
        'package.json',
        JSON.stringify(
          {
            devDependencies: {
              prisma: '^7.10.1',
              tsx: '^4.0.0',
              '@types/node': '^20.0.0',
              '@react-email/ui': '^6.9.2',
              'react-email': '^6.9.2',
            },
            dependencies: {
              '@prisma/client': '^7.10.1',
              'better-auth': '^1.6.28',
              argon2: '^0.45.2',
              nodemailer: '^9.1.0',
              '@react-email/components': '^1.0.12',
              zod: '^4.4.3',
              'react-hook-form': '^7.53.0',
              '@hookform/resolvers': '^3.9.0',
              sonner: '^2.0.0',
              'lucide-react': '^0.460.0',
            },
            scripts: {
              'auth:generate':
                'pnpm dlx auth@latest generate --config ./lib/auth.ts --output ./prisma/new-schema.prisma --yes',
              'auth:migrate': 'pnpm dlx auth@latest migrate',
              'auth:secret': 'pnpm dlx auth@latest secret',
              'routes:generate': 'tsx lib/generate-routes.ts',
              'update:blocklist': 'node scripts/update-blocklist.mjs',
              'email:dev': 'email dev --dir emails',
              'email:test': 'tsx scripts/test-email.ts',
              'db:generate': 'prisma generate --no-hints',
              'db:push': 'prisma db push',
              'db:studio': 'prisma studio',
            },
            allowScripts: { prisma: true, argon2: true, esbuild: true },
          },
          null,
          2
        ),
        'utf8'
      );
      await fs.mkdir('prisma', { recursive: true });
      await fs.writeFile('prisma/schema.prisma', existingSchemaWithUser, 'utf8');
      await fs.writeFile(
        '.env',
        'DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"\nBETTER_AUTH_SECRET="existing-real-secret"\nBETTER_AUTH_URL="http://localhost:3000"\nSITE_URL="http://localhost:3000"\nGITHUB_CLIENT_ID="real-github-id"\nGITHUB_CLIENT_SECRET="real-github-secret"\nGOOGLE_CLIENT_ID="real-google-id"\nGOOGLE_CLIENT_SECRET="real-google-secret"\nSMTP_HOST="smtp.example.com"\nSMTP_PORT="587"\nSMTP_SECURE="false"\nSMTP_USER="real-user"\nSMTP_PASSWORD="real-password"\nEMAIL_FROM="noreply@example.com"\n',
        'utf8'
      );
      await fs.mkdir('lib', { recursive: true });
      await fs.writeFile('lib/auth.ts', '// Auth config', 'utf8');
      await fs.writeFile('lib/auth-client.ts', '// Auth client', 'utf8');
      await fs.writeFile('lib/auth-routes.ts', '// Auth routes', 'utf8');
      await fs.writeFile('lib/generate-routes.ts', '// Generate routes', 'utf8');
      await fs.writeFile('lib/generated-routes.ts', '// Generated routes', 'utf8');
      await fs.mkdir('lib/email', { recursive: true });
      await fs.writeFile('lib/email/config.ts', '// Email config', 'utf8');
      await fs.writeFile('lib/email/send.ts', '// Email send', 'utf8');
      await fs.writeFile('lib/email/senders.tsx', '// Email senders', 'utf8');
      await fs.mkdir('data', { recursive: true });
      await fs.writeFile('data/disposable-domains.json', '["example.com"]', 'utf8');
      await fs.writeFile('.gitignore', '.env\n', 'utf8');
    },
    answers: defaultAuthAnswers,
    inspection: makeInspection({
      packageJsonExists: true,
      authDepsDeclared: ['better-auth@^1.6.28', '@prisma/client@^7.10.1'],
      authDevDepsDeclared: ['prisma@^7.10.1', 'tsx@^4.0.0'],
      authDepsMissing: [],
      authDevDepsMissing: [],
      authDepsSatisfied: ['better-auth@^1.6.28', '@prisma/client@^7.10.1'],
      authDevDepsSatisfied: ['prisma@^7.10.1', 'tsx@^4.0.0'],
      schemaExists: true,
      schemaHasAuthModels: [
        'User',
        'Session',
        'Account',
        'Verification',
        'TwoFactor',
        'VerificationContext',
      ],
      schemaMissingAuthModels: [],
      authConfigExists: true,
      authClientExists: true,
      emailModuleExists: true,
      authRoutesExist: true,
      generatedRoutesExist: true,
      envExists: true,
      envHasAuthSecrets: [
        'BETTER_AUTH_SECRET',
        'BETTER_AUTH_URL',
        'SITE_URL',
        'GITHUB_CLIENT_ID',
        'GITHUB_CLIENT_SECRET',
        'GOOGLE_CLIENT_ID',
        'GOOGLE_CLIENT_SECRET',
      ],
      blocklistExists: true,
    }),
  },
];

// ============================================================================
// CHARACTERIZATION TESTS
// ============================================================================

describe('Auth Generator - Execute Phase Characterization', () => {
  for (const fixture of fixtures) {
    test(fixture.id, async () => {
      await fixture.setup();

      const context = makeContext();
      context.dryRun = false;
      context.force = true;
      context.nonInteractive = true;

      const plan = await planAuth(fixture.answers, context, fixture.inspection);
      const execResult = await executeAuth(fixture.answers, context, plan, fixture.inspection);

      const verification = await verifyAuth(fixture.answers, context, plan).then(
        () => ({ passed: true, failures: [] as string[] }),
        (e: Error) => ({ passed: false, failures: [e.message] })
      );

      const snapshot = captureSnapshot(fixture.id, context, execResult, verification);

      expect(snapshot).toMatchSnapshot();
    });
  }
});

describe('Auth Generator - Dry-run Characterization', () => {
  for (const fixture of fixtures) {
    test(`${fixture.id}-dryrun`, async () => {
      await fixture.setup();

      const context = makeContext();
      context.dryRun = true;
      context.force = true;
      context.nonInteractive = true;

      const plan = await planAuth(fixture.answers, context, fixture.inspection);
      const execResult = await executeAuth(fixture.answers, context, plan, fixture.inspection);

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

describe('Auth Generator - Guard & Schema Assertions', () => {
  test('assertDatabaseExists throws ValidationError when prisma/schema.prisma is missing', async () => {
    // Ne pas créer prisma/schema.prisma : le guard doit lever avant toute écriture.
    await fs.writeFile(
      'package.json',
      JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
      'utf8'
    );

    const context = makeContext();
    const plan = await planAuth(defaultAuthAnswers, context, makeInspection());

    await expect(executeAuth(defaultAuthAnswers, context, plan, makeInspection())).rejects.toThrow(
      ValidationError
    );
  });

  test('mergeAuthSchema emits @@map("user") string form, not array form', async () => {
    await fs.writeFile(
      'package.json',
      JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
      'utf8'
    );
    await fs.mkdir('prisma', { recursive: true });
    await fs.writeFile('prisma/schema.prisma', existingSchemaWithUser, 'utf8');

    const context = makeContext();
    const plan = await planAuth(defaultAuthAnswers, context, makeInspection());

    expect(plan.schemaPlan.mergedSchema).toContain('@@map("user")');
    expect(plan.schemaPlan.mergedSchema).not.toContain('@@map(["user"])');
  });

  test('writeEnvFile writes .env via writeSecureFile', async () => {
    await fs.writeFile(
      'package.json',
      JSON.stringify({ devDependencies: {}, dependencies: {} }, null, 2),
      'utf8'
    );
    await fs.mkdir('prisma', { recursive: true });
    await fs.writeFile('prisma/schema.prisma', existingSchemaWithUser, 'utf8');

    const context = makeContext();
    const plan = await planAuth(defaultAuthAnswers, context, makeInspection());
    await executeAuth(defaultAuthAnswers, context, plan, makeInspection());

    // Le .env doit avoir été écrit dans le mock store (writeSecureFile atteint)
    expect(fsMockStore._files.has('.env')).toBe(true);
    const envContent = fsMockStore._files.get('.env');
    expect(envContent).toContain('# DXG Auth Environment Variables');
  });

  test('lib-auth.ts.tmpl first line is the betterAuth import', () => {
    const template = String(
      fs.readFileSync(path.join(__dirname, 'templates/lib-auth.ts.tmpl'), 'utf8')
    );
    const firstLine = template.split(/\r?\n/)[0].replace(/\r$/, '');
    expect(firstLine).toBe('import { betterAuth } from "better-auth"');
  });

  test('prisma-schema-auth.prisma.tmpl is not the executed schema source', () => {
    // Le schema exécuté est construit par merge-schema.ts, pas lu depuis ce template.
    // Muter @@map dans ce template ne doit PAS changer le comportement.
    const template = fs.readFileSync(
      path.join(__dirname, 'templates/prisma-schema-auth.prisma.tmpl'),
      'utf8'
    );
    expect(template).toContain('@@map("user")');
  });
});
