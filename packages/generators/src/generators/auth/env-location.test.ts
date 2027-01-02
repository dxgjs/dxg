import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from '@dxgjs/fs';
import * as path from 'path';
import * as os from 'os';
import { render as realRender } from '@dxgjs/templates';
import { createDependencyInstaller } from '../../install';
import type { FSInterface, GeneratorContext } from '../../types';
import { emptyAuthInspection, type AuthInspection } from './auth-meta';
import {
  executeAuth,
  inspectAuth,
  planAuth,
  verifyAuth,
  type AuthAnswers,
  type AuthPlan,
} from './index';

// ---------------------------------------------------------------------------
// Mock infrastructure: every @dxgjs/fs write is captured in an in-memory
// store keyed by the exact path passed by the generator. `writeSecureFile`
// goes through fs.open(), so `open` is mocked to record that path too. No
// real file is ever created on disk (hermetic test).
// ---------------------------------------------------------------------------

const store = {
  _files: new Map<string, string>(),
  _directories: new Set<string>(),
};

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
  return {
    ...actual,
    writeFile: vi.fn(async (filePath: string, data: unknown) => {
      store._files.set(String(filePath), typeof data === 'string' ? data : String(data));
    }),
    readFile: vi.fn(async (filePath: string, options?: any) => {
      const value = store._files.get(String(filePath));
      if (value !== undefined) return value;
      // Fallback to real fs for template files and other files not in mock store
      return actual.readFile(filePath, options);
    }),
    readJson: vi.fn(async (filePath: string) => {
      const value = store._files.get(String(filePath));
      if (value === undefined) {
        throw new Error(`ENOENT: no such file '${String(filePath)}'`);
      }
      return JSON.parse(value);
    }),
    writeJson: vi.fn(async (filePath: string, data: unknown) => {
      store._files.set(String(filePath), JSON.stringify(data));
    }),
    pathExists: vi.fn(async (filePath: string) => store._files.has(String(filePath))),
    stat: vi.fn(async (filePath: string) => {
      const key = String(filePath);
      if (!store._files.has(key)) {
        throw new Error(`ENOENT: no such file or directory, stat '${key}'`);
      }
      return { isDirectory: () => false } as any;
    }),
    mkdir: vi.fn(),
    open: vi.fn(async (filePath: string) => {
      const key = String(filePath);
      return {
        writeFile: vi.fn(async (content: string) => {
          store._files.set(key, typeof content === 'string' ? content : String(content));
        }),
        close: vi.fn(async () => undefined),
      };
    }),
    executeCommand: vi.fn(async () => ({ all: '', stdout: '', stderr: '' })),
  } as unknown as typeof import('@dxgjs/fs');
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const answers: AuthAnswers = {
  enableEmailPassword: true,
  enableEmailVerification: false,
  socialProviders: ['github'],
  plugins: [],
  emailProvider: 'gmail',
  addMiddleware: false,
  authHelperPath: 'lib/auth.ts',
  authClientPath: 'lib/auth-client.ts',
  emailDir: 'emails',
  authScripts: 'skip',
  installAuthSkills: false,
};

function basePlan(): AuthPlan {
  return {
    dependencyPlan: {
      dependencies: [],
      devDependencies: [],
      buildApprovals: [],
    },
    filePlan: [],
    schemaPlan: {
      action: 'skipped',
      addedModels: [],
      updatedModels: [],
      preservedModels: [],
      warnings: [],
    },
    envPlan: {
      action: 'written',
      varsToAdd: {
        BETTER_AUTH_SECRET: 'test-secret-123',
        BETTER_AUTH_URL: 'http://localhost:3000',
        SITE_URL: 'http://localhost:3000',
      },
      varsToUpdate: {},
      warnings: [],
    },
    scriptPlan: { scriptsToAdd: {} },
    verificationPlan: { filesToVerify: [], commandsToRun: [] },
  };
}

function makeContext(projectRoot: string): GeneratorContext {
  const fsMock = fs as unknown as FSInterface;
  return {
    fs: fsMock,
    templates: { render: vi.fn(realRender) },
    installer: createDependencyInstaller({ agent: 'npm', fs: fsMock }),
    awareness: {
      projectRoot,
      workspaceRoot: projectRoot,
      framework: { name: 'next-app' as const, detected: true },
      packageManager: 'npm',
      packageJson: { name: 'test-project', version: '1.0.0', private: true },
    },
    dryRun: false,
    force: true,
    nonInteractive: true,
  };
}

// ---------------------------------------------------------------------------
// Hermeticity: each test runs with cwd in a fresh temp dir.
// ---------------------------------------------------------------------------

let originalCwd: string;
let tempDir: string;

beforeEach(async () => {
  originalCwd = process.cwd();
  tempDir = path.join(
    os.tmpdir(),
    `dxg-env-location-${Date.now()}-${Math.random().toString(36).slice(2, 15)}`
  );
  fs.mkdirSync(tempDir, { recursive: true });
  process.chdir(tempDir);
  store._files.clear();
  store._directories.clear();
});

afterEach(() => {
  process.chdir(originalCwd);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('auth .env location', () => {
  test('writes .env at project root, not relative to process.cwd()', async () => {
    const projectRoot = path.join(os.tmpdir(), `dxg-env-project-${Date.now()}`);
    const ctx = makeContext(projectRoot);
    expect(projectRoot).not.toBe(process.cwd());

    // assertDatabaseExists requires a schema file to exist.
    store._files.set('prisma/schema.prisma', 'datasource db { provider = "postgresql" }\n');

    const result = await executeAuth(answers, ctx, basePlan(), emptyAuthInspection());

    const envKey = path.join(projectRoot, '.env');
    expect(store._files.has(envKey)).toBe(true);
    const env = store._files.get(envKey)!;
    expect(env).toContain('# DXG Auth Environment Variables');
    expect(env).toContain('BETTER_AUTH_SECRET=test-secret-123');
    expect(env).toContain('BETTER_AUTH_URL=http://localhost:3000');
    expect(env).toContain('SITE_URL=http://localhost:3000');
    // Nothing was written relative to the current working directory.
    expect(store._files.has('.env')).toBe(false);
    expect(result.envAction).toBe('written');
    expect(result.errors).toEqual([]);
  });

  test('appends to .env at project root without duplicating existing secrets', async () => {
    const projectRoot = path.join(os.tmpdir(), `dxg-env-project-${Date.now()}`);
    const ctx = makeContext(projectRoot);
    store._files.set('prisma/schema.prisma', 'datasource db { provider = "postgresql" }\n');
    store._files.set(
      path.join(projectRoot, '.env'),
      'DATABASE_URL="postgresql://user:pass@host:5432/db"\n' +
        'BETTER_AUTH_SECRET="existing-real-secret"\n' +
        'BETTER_AUTH_URL="http://localhost:3000"\n' +
        'SITE_URL="http://localhost:3000"\n'
    );

    const inspection: AuthInspection = {
      ...emptyAuthInspection(),
      envExists: true,
    };

    // planAuth reads .env to compute which vars are still missing: it must
    // read from the project root, not from process.cwd().
    const plan = await planAuth(answers, ctx, inspection);
    expect(plan.envPlan.action).toBe('appended');
    expect(plan.envPlan.varsToAdd).not.toHaveProperty('BETTER_AUTH_SECRET');
    expect(plan.envPlan.varsToAdd).toHaveProperty('GITHUB_CLIENT_ID');

    const result = await executeAuth(answers, ctx, plan, inspection);

    const envKey = path.join(projectRoot, '.env');
    const env = store._files.get(envKey)!;
    expect(env).toContain('DATABASE_URL="postgresql://user:pass@host:5432/db"');
    expect(env).toContain('BETTER_AUTH_SECRET="existing-real-secret"');
    expect(env.split('BETTER_AUTH_SECRET').length - 1).toBe(1);
    expect(env).toContain('GITHUB_CLIENT_ID=your-github-client-id');
    expect(env).toContain('GITHUB_CLIENT_SECRET=your-github-client-secret');
    // Nothing written relative to cwd.
    expect(store._files.has('.env')).toBe(false);
    expect(result.errors).toEqual([]);
  });

  test('inspectAuth reads .env from the project root, not process.cwd()', async () => {
    const projectRoot = path.join(os.tmpdir(), `dxg-env-inspect-${Date.now()}`);
    const ctx = makeContext(projectRoot);
    expect(projectRoot).not.toBe(process.cwd());

    store._files.set('prisma/schema.prisma', 'datasource db { provider = "postgresql" }\n');
    store._files.set(
      'package.json',
      JSON.stringify({ name: 'test-project', version: '1.0.0', private: true })
    );
    // .env exists ONLY at the project root, never at the current working dir.
    store._files.set(path.join(projectRoot, '.env'), 'BETTER_AUTH_SECRET=real-secret-value\n');

    const inspection = await inspectAuth(ctx, {});
    expect(inspection.envExists).toBe(true);
    expect(inspection.envHasAuthSecrets).toContain('BETTER_AUTH_SECRET');
    expect(inspection.envMissingAuthSecrets).not.toContain('BETTER_AUTH_SECRET');
    // Nothing was observed relative to the current working directory.
  });

  test('verifyAuth checks .env at the project root, not process.cwd()', async () => {
    const projectRoot = path.join(os.tmpdir(), `dxg-env-verify-${Date.now()}`);
    const ctx = makeContext(projectRoot);
    expect(projectRoot).not.toBe(process.cwd());

    // Every other check verifyAuth performs is satisfied in-memory; only the
    // .env placeholder check should remain, and it must read from the project root.
    store._files.set('prisma/schema.prisma', 'datasource db { provider = "postgresql" }\n');
    store._files.set('node_modules/@prisma/client/index.js', '');
    store._files.set('lib/generated-routes.ts', '');
    store._files.set('data/disposable-domains.json', '[]');
    // .env with a placeholder secret exists ONLY at the project root.
    store._files.set(
      path.join(projectRoot, '.env'),
      'BETTER_AUTH_SECRET=generate-with-auth-secret-command\n'
    );

    const result = await verifyAuth(answers, ctx, basePlan());
    expect(result.passed).toBe(false);
    expect(result.failures).toContain(
      '.env variable BETTER_AUTH_SECRET still has placeholder value'
    );
    // Nothing was observed relative to the current working directory.
    expect(store._files.has('.env')).toBe(false);
  });
});
