/**
 * Characterization tests for generator mechanical splits (commits 41e3ab1, 225e1aa).
 * These tests import ONLY the public entry points of each generator folder
 * (the same import path works on both baseline and HEAD).
 *
 * Fixtures covered:
 * - fresh project
 * - partially configured project
 * - already configured project (noop)
 * - conflict cases
 * - each provider/option branch that is cheap to cover
 * - dry-run output of `dxg add db --dry-run` and `dxg add auth --dry-run` (flags only, no prompts)
 * - rerun = noop for database (auth already has idempotence.test.ts: add only what is missing)
 *
 * Normalizes non-deterministic values (temp dirs, versions, dates, ANSI codes) before snapshotting.
 */

import { describe, test, expect, vi, beforeEach } from 'vitest';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type { GeneratorContext } from '../types';
import type { ProjectAwareness } from '@dxgjs/workspace';
import { planDatabase } from './database';
import type { AuthAnswers, AuthExecResult, AuthSummaryData } from './auth';
import type { AuthInspection } from './auth/auth-meta';
import { emptyAuthInspection } from './auth/auth-meta';
import { note } from '@dxgjs/prompts';
import type { DatabaseInspection } from '@dxgjs/database-meta';

// Mock the note function to capture output
vi.mock('@dxgjs/prompts', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...(actual as object),
    note: vi.fn(),
    outro: vi.fn(),
    intro: vi.fn(),
  };
});

// ─────────────────────────────────────────────────────────────────────────────
// Test Utilities
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Creates a mock GeneratorContext with an in-memory filesystem.
 */
function createMockContext(overrides: Partial<GeneratorContext> = {}): GeneratorContext {
  const fs = {
    readFile: vi.fn(),
    writeFile: vi.fn(),
    writeSecureFile: vi.fn(),
    readJson: vi.fn(),
    writeJson: vi.fn(),
    exists: vi.fn(),
    mkdir: vi.fn(async () => undefined),
    readdir: vi.fn(),
    stat: vi.fn(),
    rm: vi.fn(),
    copyFile: vi.fn(),
    pathExists: vi.fn(),
    glob: vi.fn(),
    ...overrides.fs,
  };

  return {
    fs,
    templates: {
      render: vi.fn(async () => ''),
    },
    awareness: {
      projectRoot: '/tmp',
      workspaceRoot: '/tmp',
      framework: { name: 'next-app' as const, detected: true },
      packageManager: 'pnpm',
      packageJson: { name: 'test-project', version: '1.0.0', private: true },
    } as unknown as ProjectAwareness,
    ...overrides,
  };
}

/**
 * Creates a mock in-memory filesystem state for a fixture.
 */
function createFilesystemFixture(files: Record<string, string>) {
  const pathToString = (p: unknown): string => {
    if (typeof p === 'string') return p;
    if (Buffer.isBuffer(p)) return p.toString();
    if (p && typeof p === 'object' && 'href' in p) return (p as { href: string }).href;
    return String(p);
  };

  const createStats = (p: string) => ({
    isDirectory: () => p.endsWith('/') || Object.keys(files).some(f => f.startsWith(p + '/')),
    isFile: () => files[p] !== undefined,
    isBlockDevice: () => false,
    isCharacterDevice: () => false,
    isSymbolicLink: () => false,
    isFIFO: () => false,
    isSocket: () => false,
    dev: 0,
    ino: 0,
    mode: 0,
    nlink: 0,
    uid: 0,
    gid: 0,
    rdev: 0,
    size: files[p] ? Buffer.byteLength(files[p], 'utf8') : 0,
    blksize: 0,
    blocks: 0,
    atimeMs: 0,
    mtimeMs: 0,
    ctimeMs: 0,
    birthtimeMs: 0,
    atime: new Date(0),
    mtime: new Date(0),
    ctime: new Date(0),
    birthtime: new Date(0),
    atimeInstant: 0,
    mtimeInstant: 0,
    ctimeInstant: 0,
    birthtimeInstant: 0,
  });

  return {
    readFile: vi.fn(async (path: unknown) => {
      const p = pathToString(path);
      if (files[p] !== undefined) return files[p];
      throw new Error(`ENOENT: no such file or directory, open '${p}'`);
    }),
    writeFile: vi.fn(async () => {}),
    writeSecureFile: vi.fn(async () => {}),
    readJson: vi.fn(async (path: unknown) => {
      const p = pathToString(path);
      if (files[p] !== undefined) return JSON.parse(files[p]);
      throw new Error(`ENOENT: no such file or directory, open '${p}'`);
    }),
    writeJson: vi.fn(async () => {}),
    exists: vi.fn(async (path: unknown) => files[pathToString(path)] !== undefined),
    pathExists: vi.fn(async (path: unknown) => files[pathToString(path)] !== undefined),
    mkdir: vi.fn(async () => undefined),
    readdir: vi.fn(async (path: unknown) => {
      const p = pathToString(path);
      const entries = Object.keys(files).filter(f => f.startsWith(p + '/') || f === p);
      return [...new Set(entries.map(e => e.replace(p + '/', '').split('/')[0]))];
    }),
    stat: vi.fn(async (path: unknown) => {
      const p = pathToString(path);
      return createStats(p);
    }),
    rm: vi.fn(async () => {}),
    copyFile: vi.fn(async () => {}),
    glob: vi.fn(async (pattern: string | string[]) => {
      // Simple glob implementation for testing
      const patterns = Array.isArray(pattern) ? pattern : [pattern];
      const regexes = patterns.map(p => new RegExp('^' + p.replace(/\*/g, '.*') + '$'));
      return Object.keys(files).filter(f => regexes.some(r => r.test(f)));
    }),
  };
}

/**
 * Normalizes snapshot output by removing non-deterministic values.
 */
function normalizeSnapshot(output: string): string {
  const worktreePath = fileURLToPath(new URL('../../../../', import.meta.url)).replace(
    /[\\/]+$/,
    ''
  );
  const escapedWorktreePath = JSON.stringify(worktreePath).slice(1, -1);

  return (
    output
      // Remove ANSI escape codes
      // eslint-disable-next-line no-control-regex -- ANSI stripping for snapshot normalization only
      .replace(/\u001b\[[0-9;]*m/g, '')
      // Normalize temp directories
      .replace(/[A-Za-z]:\\(?:[^\\]+\\)*AppData\\Local\\Temp\\[^\\]+/g, '<TEMP_DIR>')
      .replace(/\/tmp\/[^/\s]+/g, '<TEMP_DIR>')
      // Normalize dates
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, '<ISO_DATE>')
      .replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g, '<DATE>')
      // Normalize versions (e.g., 7.10.1 -> <VERSION>)
      .replace(/\b\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?\b/g, '<VERSION>')
      // Normalize generated secrets (e.g., generate-secret-1797222383823)
      .replace(/generate-secret-\d+/g, 'generate-secret-<RANDOM>')
      // Normalize BETTER_AUTH_SECRET (base64url format: 43-44 chars, URL-safe base64)
      .replace(
        /"BETTER_AUTH_SECRET"\s*:\s*"[A-Za-z0-9_-]{43,44}"/g,
        '"BETTER_AUTH_SECRET": "<SECRET>"'
      )
      .replace(/BETTER_AUTH_SECRET=([A-Za-z0-9_-]{43,44})/g, 'BETTER_AUTH_SECRET=<SECRET>')
      // Normalize any other base64url-like secrets in JSON values
      .replace(/"[A-Za-z0-9_-]{43,44}"/g, '"<SECRET>"')
      // Normalize worktree-specific paths (baseline vs HEAD), including JSON-escaped paths.
      .replaceAll(escapedWorktreePath, '<WORKTREE>')
      .replaceAll(worktreePath, '<WORKTREE>')
      // Normalize full paths after worktree placeholders (including all path components)
      // Matches <WORKTREE> followed by path components separated by \\ or /
      .replace(/<WORKTREE>(?:\\\\|\/)[^\\/\s]+(?:(?:\\\\|\/)[^\\/\s]+)*/g, '<WORKTREE><PATH>')
      // Normalize file paths that include temp dirs
      .replace(/[A-Za-z]:[\\/][^\\/\s]+(?:[\\/][^\\/\s]+)*/g, '<PATH>')
      .replace(/\/[^/\s]+(?:[/][^/\s]+)*/g, '<PATH>')
      // Normalize memory/time values
      .replace(/\d+ms/g, '<TIME>')
      .replace(/\d+\.\d+s/g, '<TIME>')
      // Normalize line endings, including values serialized inside JSON.
      .replace(/\\r\\n/g, '\\n')
      .replace(/\r\n/g, '\n')
  );
}

/**
 * Creates a fresh project fixture (no existing files).
 */
function createFreshFixture() {
  return createFilesystemFixture({});
}

/**
 * Creates a partially configured project fixture (has some files but not all).
 */
function createPartialFixture() {
  return createFilesystemFixture({
    'package.json': JSON.stringify({ name: 'test-project', dependencies: {} }, null, 2),
    'prisma/schema.prisma': 'generator client {\n  provider = "prisma-client-js"\n}\n',
  });
}

/**
 * Creates an already configured project fixture (noop on rerun).
 */
function createConfiguredFixture() {
  return createFilesystemFixture({
    'package.json': JSON.stringify(
      {
        name: 'test-project',
        dependencies: {
          '@prisma/client': '^7.10.1',
          'better-auth': '^1.6.28',
        },
        devDependencies: {
          prisma: '^7.10.1',
          tsx: '^4.19.0',
        },
      },
      null,
      2
    ),
    'prisma/schema.prisma': 'generator client {\n  provider = "prisma-client-js"\n}\n',
    'lib/prisma.ts':
      "import { PrismaClient } from '@prisma/client';\nexport const prisma = new PrismaClient();\n",
    [join('/tmp', '.env')]:
      'DATABASE_URL=postgresql://user:pass@localhost:5432/db\nBETTER_AUTH_SECRET=secret\n',
  });
}

/**
 * Creates a conflict fixture (files exist with different content).
 */
function createConflictFixture() {
  return createFilesystemFixture({
    'package.json': JSON.stringify({ name: 'test-project', dependencies: {} }, null, 2),
    'lib/prisma.ts': '// Custom prisma file - different content\n',
    'lib/auth.ts': '// Custom auth file - different content\n',
  });
}

/**
 * Creates a complete AuthInspection for a fresh project.
 */
function createFreshAuthInspection(): AuthInspection {
  return emptyAuthInspection();
}

/**
 * Creates a complete AuthInspection for a partially configured project.
 */
function createPartialAuthInspection(): AuthInspection {
  const base = emptyAuthInspection();
  return {
    ...base,
    packageJsonExists: true,
    authDepsDeclared: ['better-auth'],
    authDevDepsDeclared: ['prisma'],
    schemaExists: true,
    schemaHasAuthModels: ['User'],
    schemaMissingAuthModels: [
      'Session',
      'Account',
      'Verification',
      'TwoFactor',
      'VerificationContext',
      'User',
    ],
  };
}

/**
 * Creates a complete AuthInspection for an already configured project.
 */
function createConfiguredAuthInspection(): AuthInspection {
  const base = emptyAuthInspection();
  return {
    ...base,
    packageJsonExists: true,
    authDepsDeclared: ['better-auth', '@prisma/client'],
    authDevDepsDeclared: ['prisma', 'tsx'],
    authDepsMissing: [],
    authDevDepsMissing: [],
    authDepsSatisfied: ['better-auth', '@prisma/client'],
    authDevDepsSatisfied: ['prisma', 'tsx'],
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
    envExists: true,
    envHasAuthSecrets: ['BETTER_AUTH_SECRET'],
  };
}

/**
 * Creates a complete AuthInspection for a conflict case.
 */
function createConflictAuthInspection(): AuthInspection {
  const base = emptyAuthInspection();
  return {
    ...base,
    packageJsonExists: true,
    authConfigExists: true,
    authClientExists: true,
  };
}

/**
 * Creates a complete DatabaseInspection for a fresh project.
 */
function createFreshDatabaseInspection(): DatabaseInspection {
  return {
    schemaExists: false,
    configExists: false,
    prismaDirExists: false,
    prismaDirEmpty: false,
    schemaHasGenerator: false,
    generatorOutput: 'lib/prisma.ts',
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
}

/**
 * Creates a complete DatabaseInspection for a partially configured project.
 */
function createPartialDatabaseInspection(): DatabaseInspection {
  return {
    schemaExists: true,
    configExists: false,
    prismaDirExists: true,
    prismaDirEmpty: false,
    schemaHasGenerator: true,
    generatorOutput: 'lib/prisma.ts',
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
}

/**
 * Creates a complete DatabaseInspection for an already configured project.
 */
function createConfiguredDatabaseInspection(): DatabaseInspection {
  return {
    schemaExists: true,
    configExists: true,
    prismaDirExists: true,
    prismaDirEmpty: false,
    schemaHasGenerator: true,
    generatorOutput: 'lib/prisma.ts',
    generatorOutputEscapesRoot: false,
    datasourceLegacyForm: false,
    prismaVersion: 'satisfied',
    prismaDeclaredSpec: '^7.10.1',
    clientVersion: 'satisfied',
    clientDeclaredSpec: '^7.10.1',
    providerDependenciesMissing: [],
    seedRunnerDeclared: true,
    prismaInstalled: true,
    clientInstalled: true,
    envExists: true,
    envHasDatabaseUrl: true,
    envContent: 'DATABASE_URL=postgresql://user:pass@localhost:5432/db\n',
    helperCandidates: ['lib/prisma.ts'],
    defaultHelperPath: 'lib/prisma.ts',
  };
}

/**
 * Creates a complete DatabaseInspection for a conflict case.
 */
function createConflictDatabaseInspection(): DatabaseInspection {
  return {
    schemaExists: true,
    configExists: false,
    prismaDirExists: true,
    prismaDirEmpty: false,
    schemaHasGenerator: true,
    generatorOutput: 'lib/prisma.ts',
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
    helperCandidates: ['lib/prisma.ts'],
    defaultHelperPath: 'lib/prisma.ts',
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Auth Generator Characterization Tests
// ─────────────────────────────────────────────────────────────────────────────

describe('Auth Generator — Characterization (public entry point)', () => {
  let ctx: GeneratorContext;

  beforeEach(() => {
    vi.resetAllMocks();
  });

  // ── Fixtures ──

  describe('planAuth', () => {
    const freshAnswers: AuthAnswers = {
      enableEmailPassword: true,
      enableEmailVerification: true,
      socialProviders: ['github', 'google'],
      plugins: ['twoFactor', 'organization'],
      emailProvider: 'nodemailer',
      addMiddleware: true,
      authHelperPath: 'lib/auth.ts',
      authClientPath: 'lib/auth-client.ts',
      emailDir: 'lib/email',
      authScripts: 'recommended',
      installAuthSkills: false,
    };

    // Create inspection objects for different fixtures
    const freshInspection = createFreshAuthInspection();
    const partialInspection = createPartialAuthInspection();
    const configuredInspection = createConfiguredAuthInspection();
    const conflictInspection = createConflictAuthInspection();

    test('fresh project — plan output', async () => {
      ctx = createMockContext({ fs: createFreshFixture() });
      const { planAuth } = await import('./auth');
      const plan = await planAuth(freshAnswers, ctx, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('partially configured project — plan output', async () => {
      ctx = createMockContext({ fs: createPartialFixture() });
      const { planAuth } = await import('./auth');
      const plan = await planAuth(freshAnswers, ctx, partialInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('already configured project (noop) — plan output', async () => {
      ctx = createMockContext({ fs: createConfiguredFixture() });
      const { planAuth } = await import('./auth');
      const plan = await planAuth(freshAnswers, ctx, configuredInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('conflict case — plan output', async () => {
      ctx = createMockContext({ fs: createConflictFixture() });
      const { planAuth } = await import('./auth');
      const plan = await planAuth(freshAnswers, ctx, conflictInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    // Provider/option branches
    test('minimal config (email/password only) — plan output', async () => {
      const minimalAnswers: AuthAnswers = {
        ...freshAnswers,
        socialProviders: [],
        plugins: [],
        emailProvider: 'nodemailer',
        addMiddleware: false,
        authScripts: 'skip',
      };
      ctx = createMockContext({ fs: createFreshFixture() });
      const { planAuth } = await import('./auth');
      const plan = await planAuth(minimalAnswers, ctx, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('all social providers — plan output', async () => {
      const allProvidersAnswers: AuthAnswers = {
        ...freshAnswers,
        socialProviders: ['github', 'google', 'discord', 'github', 'google', 'discord'],
        plugins: ['twoFactor', 'organization', 'passkey', 'admin', 'device'],
      };
      ctx = createMockContext({ fs: createFreshFixture() });
      const { planAuth } = await import('./auth');
      const plan = await planAuth(allProvidersAnswers, ctx, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('resend email provider — plan output', async () => {
      const resendAnswers: AuthAnswers = {
        ...freshAnswers,
        emailProvider: 'resend',
      };
      ctx = createMockContext({ fs: createFreshFixture() });
      const { planAuth } = await import('./auth');
      const plan = await planAuth(resendAnswers, ctx, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('without middleware — plan output', async () => {
      const noMiddlewareAnswers: AuthAnswers = {
        ...freshAnswers,
        addMiddleware: false,
      };
      ctx = createMockContext({ fs: createFreshFixture() });
      const { planAuth } = await import('./auth');
      const plan = await planAuth(noMiddlewareAnswers, ctx, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });
  });

  describe('summarizeAuth (dry-run output)', () => {
    const freshAnswers: AuthAnswers = {
      enableEmailPassword: true,
      enableEmailVerification: true,
      socialProviders: ['github'],
      plugins: ['twoFactor'],
      emailProvider: 'nodemailer',
      addMiddleware: true,
      authHelperPath: 'lib/auth.ts',
      authClientPath: 'lib/auth-client.ts',
      emailDir: 'lib/email',
      authScripts: 'recommended',
      installAuthSkills: false,
    };

    const freshInspection = createFreshAuthInspection();
    const configuredInspection = createConfiguredAuthInspection();

    // Create a mock AuthPlan for summarizeAuth
    const mockAuthPlan = {
      dependencyPlan: {
        dependencies: [],
        devDependencies: [],
        buildApprovals: [],
      },
      filePlan: [],
      schemaPlan: {
        action: 'merged' as const,
        addedModels: [],
        updatedModels: [],
        preservedModels: [],
        warnings: [],
      },
      envPlan: {
        action: 'created' as const,
        varsToAdd: {},
        varsToUpdate: {},
        warnings: [],
      },
      scriptPlan: { scriptsToAdd: {} },
      verificationPlan: { filesToVerify: [], commandsToRun: [] },
    };

    // Create a mock AuthExecResult
    const mockExecResult: AuthExecResult = {
      installedDeps: [],
      skippedDeps: [],
      createdFiles: [],
      updatedFiles: [],
      skippedFiles: [],
      conflictFiles: [],
      schemaAction: 'merged',
      envAction: 'created',
      scriptsAdded: [],
      commandsRun: [],
      errors: [],
    };

    test('dry-run output with default options', async () => {
      const { summarizeAuth } = await import('./auth');
      const summaryData: AuthSummaryData = {
        detectedProvider: 'postgresql',
        requestedProviders: ['github'],
        with2FA: true,
        withEmailVerification: true,
        emailProvider: 'nodemailer',
        withOrganization: false,
        execResult: mockExecResult,
        inspection: freshInspection,
        dryRun: true,
        schemaPlan: mockAuthPlan.schemaPlan,
        envPlan: mockAuthPlan.envPlan,
        nonInteractive: true,
        executionAnswers: freshAnswers,
      };
      summarizeAuth(summaryData);
      const calls = (note as unknown as ReturnType<typeof vi.fn>).mock.calls;
      const output = calls.map(c => c[0]).join('\n');
      expect(normalizeSnapshot(output)).toMatchSnapshot();
    });

    test('dry-run output with custom paths', async () => {
      const { summarizeAuth } = await import('./auth');
      const customAnswers: AuthAnswers = {
        ...freshAnswers,
        authHelperPath: 'src/auth.ts',
        authClientPath: 'src/auth-client.ts',
        emailDir: 'src/emails',
      };
      const summaryData: AuthSummaryData = {
        detectedProvider: 'postgresql',
        requestedProviders: ['github'],
        with2FA: true,
        withEmailVerification: true,
        emailProvider: 'nodemailer',
        withOrganization: false,
        execResult: mockExecResult,
        inspection: freshInspection,
        dryRun: true,
        schemaPlan: mockAuthPlan.schemaPlan,
        envPlan: mockAuthPlan.envPlan,
        nonInteractive: true,
        executionAnswers: customAnswers,
      };
      summarizeAuth(summaryData);
      const calls = (note as unknown as ReturnType<typeof vi.fn>).mock.calls;
      const output = calls.map(c => c[0]).join('\n');
      expect(normalizeSnapshot(output)).toMatchSnapshot();
    });

    test('dry-run output with organization plugin', async () => {
      const { summarizeAuth } = await import('./auth');
      const orgAnswers: AuthAnswers = {
        ...freshAnswers,
        plugins: ['organization'],
      };
      const summaryData: AuthSummaryData = {
        detectedProvider: 'postgresql',
        requestedProviders: ['github'],
        with2FA: true,
        withEmailVerification: true,
        emailProvider: 'nodemailer',
        withOrganization: true,
        execResult: mockExecResult,
        inspection: freshInspection,
        dryRun: true,
        schemaPlan: mockAuthPlan.schemaPlan,
        envPlan: mockAuthPlan.envPlan,
        nonInteractive: true,
        executionAnswers: orgAnswers,
      };
      summarizeAuth(summaryData);
      const calls = (note as unknown as ReturnType<typeof vi.fn>).mock.calls;
      const output = calls.map(c => c[0]).join('\n');
      expect(normalizeSnapshot(output)).toMatchSnapshot();
    });

    test('dry-run with auth-scripts: skip reports no scripts', async () => {
      const { summarizeAuth } = await import('./auth');
      const skipScriptsAnswers: AuthAnswers = {
        ...freshAnswers,
        authScripts: 'skip',
      };
      const summaryData: AuthSummaryData = {
        detectedProvider: 'postgresql',
        requestedProviders: ['github'],
        with2FA: true,
        withEmailVerification: true,
        emailProvider: 'nodemailer',
        withOrganization: false,
        execResult: mockExecResult,
        inspection: freshInspection,
        dryRun: true,
        schemaPlan: mockAuthPlan.schemaPlan,
        envPlan: mockAuthPlan.envPlan,
        nonInteractive: true,
        executionAnswers: skipScriptsAnswers,
      };
      summarizeAuth(summaryData);
      const calls = (note as unknown as ReturnType<typeof vi.fn>).mock.calls;
      const output = calls.map(c => c[0]).join('\n');
      expect(normalizeSnapshot(output)).toMatchSnapshot();
    });

    test('dry-run with custom paths reports correct output', async () => {
      const { summarizeAuth } = await import('./auth');
      const customPathsAnswers: AuthAnswers = {
        ...freshAnswers,
        authHelperPath: 'src/lib/auth.ts',
        authClientPath: 'src/lib/auth-client.ts',
        emailDir: 'src/emails',
      };
      const summaryData: AuthSummaryData = {
        detectedProvider: 'postgresql',
        requestedProviders: ['github'],
        with2FA: true,
        withEmailVerification: true,
        emailProvider: 'nodemailer',
        withOrganization: false,
        execResult: mockExecResult,
        inspection: freshInspection,
        dryRun: true,
        schemaPlan: mockAuthPlan.schemaPlan,
        envPlan: mockAuthPlan.envPlan,
        nonInteractive: true,
        executionAnswers: customPathsAnswers,
      };
      summarizeAuth(summaryData);
      const calls = (note as unknown as ReturnType<typeof vi.fn>).mock.calls;
      const output = calls.map(c => c[0]).join('\n');
      expect(normalizeSnapshot(output)).toMatchSnapshot();
    });

    test('noop reconciliation — dry-run with fully configured project', async () => {
      const { summarizeAuth } = await import('./auth');
      const configuredExecResult: AuthExecResult = {
        ...mockExecResult,
        createdFiles: ['lib/auth.ts', 'lib/auth-client.ts'],
        installedDeps: ['better-auth'],
      };
      const summaryData: AuthSummaryData = {
        detectedProvider: 'postgresql',
        requestedProviders: ['github'],
        with2FA: true,
        withEmailVerification: true,
        emailProvider: 'nodemailer',
        withOrganization: false,
        execResult: configuredExecResult,
        inspection: configuredInspection,
        dryRun: true,
        schemaPlan: mockAuthPlan.schemaPlan,
        envPlan: mockAuthPlan.envPlan,
        nonInteractive: true,
        executionAnswers: freshAnswers,
      };
      summarizeAuth(summaryData);
      const calls = (note as unknown as ReturnType<typeof vi.fn>).mock.calls;
      const output = calls.map(c => c[0]).join('\n');
      expect(normalizeSnapshot(output)).toMatchSnapshot();
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Database Generator Characterization Tests
// ─────────────────────────────────────────────────────────────────────────────

describe('Database Generator — Characterization (public entry point)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('planDatabase', () => {
    const freshAnswers = {
      provider: 'postgresql',
      installPrisma: true,
      schemaPath: 'prisma/schema.prisma',
      clientPath: 'lib/prisma.ts',
      helperPath: 'lib/prisma.ts',
      databaseScripts: ['generate', 'migrate', 'seed', 'studio'],
      prismaVersion: '7.10.1',
      addDotEnv: true,
    };

    const freshInspection = createFreshDatabaseInspection();
    const partialInspection = createPartialDatabaseInspection();
    const configuredInspection = createConfiguredDatabaseInspection();
    const conflictInspection = createConflictDatabaseInspection();

    test('fresh project — plan output', async () => {
      const plan = await planDatabase(freshAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('partially configured project — plan output', async () => {
      const plan = await planDatabase(freshAnswers, partialInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('already configured project (noop) — plan output', async () => {
      const plan = await planDatabase(freshAnswers, configuredInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('conflict case — plan output', async () => {
      const plan = await planDatabase(freshAnswers, conflictInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    // Provider branches
    test('provider: sqlite — plan output', async () => {
      const sqliteAnswers = {
        ...freshAnswers,
        provider: 'sqlite',
        addDotEnv: false,
      };
      const plan = await planDatabase(sqliteAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('provider: mysql — plan output', async () => {
      const mysqlAnswers = { ...freshAnswers, provider: 'mysql' };
      const plan = await planDatabase(mysqlAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('provider: sqlserver — plan output', async () => {
      const sqlserverAnswers = { ...freshAnswers, provider: 'sqlserver' };
      const plan = await planDatabase(sqlserverAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('provider: cockroachdb — plan output', async () => {
      const cockroachAnswers = { ...freshAnswers, provider: 'cockroachdb' };
      const plan = await planDatabase(cockroachAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('provider: planetscale — plan output', async () => {
      const planetscaleAnswers = { ...freshAnswers, provider: 'planetscale' };
      const plan = await planDatabase(planetscaleAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('provider: prismapostgres — plan output', async () => {
      const prismapostgresAnswers = {
        ...freshAnswers,
        provider: 'prismapostgres',
      };
      const plan = await planDatabase(prismapostgresAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    // Option branches
    test('with seed script — plan output', async () => {
      const withSeedAnswers = {
        ...freshAnswers,
        databaseScripts: ['generate', 'migrate', 'seed', 'studio'],
      };
      const plan = await planDatabase(withSeedAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('custom helper path — plan output', async () => {
      const customHelperAnswers = {
        ...freshAnswers,
        helperPath: 'src/lib/prisma.ts',
      };
      const plan = await planDatabase(customHelperAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });

    test('custom scripts (skip seed) — plan output', async () => {
      const customScriptsAnswers = {
        ...freshAnswers,
        databaseScripts: ['generate', 'migrate', 'studio'],
      };
      const plan = await planDatabase(customScriptsAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan, null, 2))).toMatchSnapshot();
    });
  });

  describe('summarizeDatabase (dry-run output)', () => {
    const freshAnswers = {
      provider: 'postgresql',
      installPrisma: true,
      schemaPath: 'prisma/schema.prisma',
      clientPath: 'lib/prisma.ts',
      helperPath: 'lib/prisma.ts',
      databaseScripts: ['generate', 'migrate', 'seed', 'studio'],
      prismaVersion: '7.10.1',
      addDotEnv: true,
    };

    // Create a mock exec result matching SummarizeDatabaseOptions
    const mockExecResult = {
      createdFiles: [] as string[],
      updatedFiles: [] as string[],
      skippedFiles: [] as string[],
      conflictFiles: [] as string[],
      schemaAction: 'created' as const,
      envAction: 'created' as const,
      scriptsAdded: [] as string[],
      commandsRun: [] as string[],
      errors: [] as string[],
      warnings: [] as string[],
      detectedProvider: 'none',
      prismaSetup: 'none',
      requestedProvider: 'postgresql',
      dryRun: true,
      packageManager: 'pnpm',
      helperPath: 'lib/prisma.ts',
      envWrotePlaceholder: true,
      envDatabaseUrlLine: 'DATABASE_URL="postgresql://user:pass@localhost:5432/db"',
      userProvidedDatabaseUrl: false,
    };

    test('dry-run output with default options', async () => {
      const { summarizeDatabase } = await import('./database');
      summarizeDatabase({
        ...mockExecResult,
        requestedProvider: freshAnswers.provider,
        helperPath: freshAnswers.helperPath,
      });
      const calls = (note as unknown as ReturnType<typeof vi.fn>).mock.calls;
      const output = calls.map(c => c[0]).join('\n');
      expect(normalizeSnapshot(output)).toMatchSnapshot();
    });

    test('dry-run output with custom paths', async () => {
      const { summarizeDatabase } = await import('./database');
      const customAnswers = {
        ...freshAnswers,
        helperPath: 'src/lib/prisma.ts',
      };
      summarizeDatabase({
        ...mockExecResult,
        requestedProvider: customAnswers.provider,
        helperPath: customAnswers.helperPath,
      });
      const calls = (note as unknown as ReturnType<typeof vi.fn>).mock.calls;
      const output = calls.map(c => c[0]).join('\n');
      expect(normalizeSnapshot(output)).toMatchSnapshot();
    });

    test('noop reconciliation — dry-run with fully satisfied project', async () => {
      const { summarizeDatabase } = await import('./database');
      summarizeDatabase({
        ...mockExecResult,
        createdFiles: ['lib/prisma.ts'],
        updatedFiles: [],
        skippedFiles: [],
        conflictFiles: [],
        schemaAction: 'skipped',
        envAction: 'preserved',
        scriptsAdded: ['generate', 'migrate', 'seed', 'studio'],
        commandsRun: ['pnpm prisma generate'],
        errors: [],
        warnings: [],
        detectedProvider: 'postgresql',
        prismaSetup: 'Prisma postgresql',
        requestedProvider: freshAnswers.provider,
        dryRun: true,
        packageManager: 'pnpm',
        helperPath: freshAnswers.helperPath,
        envWrotePlaceholder: false,
        envDatabaseUrlLine: 'DATABASE_URL="postgresql://user:pass@localhost:5432/db"',
        userProvidedDatabaseUrl: false,
      });
      const calls = (note as unknown as ReturnType<typeof vi.fn>).mock.calls;
      const output = calls.map(c => c[0]).join('\n');
      expect(normalizeSnapshot(output)).toMatchSnapshot();
    });
  });

  describe('rerun idempotence (planDatabase)', () => {
    const freshAnswers = {
      provider: 'postgresql',
      installPrisma: true,
      schemaPath: 'prisma/schema.prisma',
      clientPath: 'lib/prisma.ts',
      helperPath: 'lib/prisma.ts',
      databaseScripts: ['generate', 'migrate', 'seed', 'studio'],
      prismaVersion: '7.10.1',
      addDotEnv: true,
    };

    const freshInspection = createFreshDatabaseInspection();
    const configuredInspection = createConfiguredDatabaseInspection();

    test('two consecutive runs produce identical plans', async () => {
      const plan1 = await planDatabase(freshAnswers, freshInspection);
      const plan2 = await planDatabase(freshAnswers, freshInspection);
      expect(normalizeSnapshot(JSON.stringify(plan1, null, 2))).toEqual(
        normalizeSnapshot(JSON.stringify(plan2, null, 2))
      );
    });

    test('configured project produces identical plans on rerun', async () => {
      const plan1 = await planDatabase(freshAnswers, configuredInspection);
      const plan2 = await planDatabase(freshAnswers, configuredInspection);
      expect(normalizeSnapshot(JSON.stringify(plan1, null, 2))).toEqual(
        normalizeSnapshot(JSON.stringify(plan2, null, 2))
      );
    });
  });
});
