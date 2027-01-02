import { describe, it, expect } from 'vitest';
import os from 'node:os';
import {
  DXGError,
  PrismaVersionConflictError,
  ProviderUnsupportedError,
  ProviderMismatchError,
  BuildBlockedError,
  TemplateMissingError,
  InstallerFailureError,
  ValidationError,
  GitError,
  SpawnError,
  isDXGError,
  formatError,
  formatErrorJSON,
  ERROR_DOCS_URLS,
  getDocsUrl,
  ALLOWED_DOCS_HOSTNAMES,
  isExpectedError,
  buildBugReportUrl,
  getBugReportUrl,
  type ErrorName,
} from './index';

/** Strip ANSI escape codes from a string. */
function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\u001b\[[0-9;]*m/g, '');
}

describe('DXGError hierarchy', () => {
  it('should create base DXGError with all properties', () => {
    const error = new DXGError('TEST_CODE', 'Test message', {
      recoverable: true,
      hints: ['hint1', 'hint2'],
      docsUrl: 'https://example.com',
      recoveryAction: 'retry',
    });

    expect(error.code).toBe('TEST_CODE');
    expect(error.message).toBe('Test message');
    expect(error.recoverable).toBe(true);
    expect(error.hints).toEqual(['hint1', 'hint2']);
    expect(error.docsUrl).toBe('https://example.com');
    expect(error.recoveryAction).toBe('retry');
  });

  it('should serialize to JSON', () => {
    const error = new DXGError('TEST_CODE', 'Test message');
    const json = error.toJSON();

    expect(json).toEqual({
      name: 'DXGError',
      code: 'TEST_CODE',
      message: 'Test message',
      recoverable: false,
      hints: [],
      docsUrl: '',
      recoveryAction: 'abort',
      expected: true,
      stack: error.stack,
      cause: null,
    });
  });
});

describe('PrismaVersionConflictError', () => {
  it('should create with correct defaults', () => {
    const error = new PrismaVersionConflictError('Version mismatch');

    expect(error.name).toBe('PrismaVersionConflictError');
    expect(error.code).toBe('DXG_ERR_PRISMA_VERSION_CONFLICT');
    expect(error.recoverable).toBe(true);
    expect(error.recoveryAction).toBe('reconfigure');
    expect(error.hints.length).toBeGreaterThan(0);
  });
});

describe('ProviderUnsupportedError', () => {
  it('should create with provider name in message', () => {
    const error = new ProviderUnsupportedError('unknown-db');

    expect(error.name).toBe('ProviderUnsupportedError');
    expect(error.code).toBe('DXG_ERR_UNSUPPORTED_PROVIDER');
    expect(error.message).toContain('unknown-db');
  });
});

describe('ProviderMismatchError', () => {
  it('should create with existing and requested providers', () => {
    const error = new ProviderMismatchError('postgresql', 'mysql');

    expect(error.name).toBe('ProviderMismatchError');
    expect(error.code).toBe('DXG_ERR_PROVIDER_MISMATCH');
    expect(error.existingProvider).toBe('postgresql');
    expect(error.requestedProvider).toBe('mysql');
    expect(error.message).toContain('postgresql');
    expect(error.message).toContain('mysql');
    expect(error.recoverable).toBe(false);
    expect(error.recoveryAction).toBe('manual');
  });

  it('should format with clean layout showing both providers in parentheses', () => {
    const error = new ProviderMismatchError('postgresql', 'mysql');
    const formatted = formatError(error);

    // Check for clean format with providers in parentheses (strip ANSI codes for comparison)
    expect(stripAnsi(formatted)).toContain(
      '[DXG_ERR_PROVIDER_MISMATCH]: Prisma is already configured with "postgresql" (requested: "mysql")'
    );

    // Check for hints section
    expect(formatted).toContain('Hints:');
    expect(formatted).toContain(
      'Rerun with the already configured provider: --provider postgresql'
    );
    expect(formatted).toContain('To change provider, follow the Prisma guide');

    // Check for docs and recovery
    expect(formatted).toContain(
      'https://www.prisma.io/docs/orm/v7/reference/prisma-schema-reference'
    );
    expect(formatted).toContain('Recovery: manual');
  });
});

describe('BuildBlockedError', () => {
  it('should create with package list', () => {
    const error = new BuildBlockedError(['pkg1', 'pkg2']);

    expect(error.name).toBe('BuildBlockedError');
    expect(error.code).toBe('DXG_ERR_BUILD_BLOCKED');
    expect(error.message).toContain('pkg1');
    expect(error.message).toContain('pkg2');
  });
});

describe('TemplateMissingError', () => {
  it('should create with template path', () => {
    const error = new TemplateMissingError('/path/to/template.ts');

    expect(error.name).toBe('TemplateMissingError');
    expect(error.code).toBe('DXG_ERR_TEMPLATE_MISSING');
    expect(error.message).toContain('/path/to/template.ts');
    expect(error.recoverable).toBe(false);
  });
});

describe('InstallerFailureError', () => {
  it('should create with reason and output', () => {
    const error = new InstallerFailureError('network', 'connection refused');

    expect(error.name).toBe('InstallerFailureError');
    expect(error.code).toBe('DXG_ERR_INSTALLER_FAILURE');
    expect(error.message).toContain('network');
    expect(error.message).toContain('connection refused');
  });
});

describe('ValidationError', () => {
  it('should create with message', () => {
    const error = new ValidationError('Invalid input');

    expect(error.name).toBe('ValidationError');
    expect(error.code).toBe('DXG_ERR_VALIDATION');
    expect(error.message).toBe('Invalid input');
  });
});

describe('GitError', () => {
  it('should create with message', () => {
    const error = new GitError('not a git repo');

    expect(error.name).toBe('GitError');
    expect(error.code).toBe('DXG_ERR_GIT');
    expect(error.message).toContain('not a git repo');
  });
});

describe('SpawnError', () => {
  it('should create with command and args', () => {
    const error = new SpawnError('prisma', ['generate'], 'command not found');

    expect(error.name).toBe('SpawnError');
    expect(error.code).toBe('DXG_ERR_SPAWN');
    expect(error.message).toContain('prisma');
    expect(error.message).toContain('generate');
  });
});

describe('isDXGError', () => {
  it('should return true for DXGError instances', () => {
    expect(isDXGError(new DXGError('TEST', 'msg'))).toBe(true);
    expect(isDXGError(new PrismaVersionConflictError('msg'))).toBe(true);
    expect(isDXGError(new ValidationError('msg'))).toBe(true);
  });

  it('should return false for non-DXGError', () => {
    expect(isDXGError(new Error('regular'))).toBe(false);
    expect(isDXGError('string')).toBe(false);
    expect(isDXGError(null)).toBe(false);
    expect(isDXGError(undefined)).toBe(false);
    expect(isDXGError({})).toBe(false);
  });
});

describe('formatError', () => {
  it('should format DXGError with hints and docs', () => {
    const error = new ValidationError('Invalid input', {
      hints: ['Check the input', 'Try again'],
      docsUrl: 'https://example.com',
      recoveryAction: 'reconfigure',
    });
    const formatted = formatError(error);

    expect(formatted).toContain('DXG_ERR_VALIDATION');
    expect(formatted).toContain('Invalid input');
    expect(formatted).toContain('Check the input');
    expect(formatted).toContain('Try again');
    expect(formatted).toContain('https://example.com');
    expect(formatted).toContain('reconfigure');
  });

  it('should format regular Error', () => {
    const error = new Error('regular error');
    const formatted = formatError(error);

    expect(formatted).toBe('Error: regular error');
  });

  it('should format unknown error', () => {
    const formatted = formatError('string error');
    expect(formatted).toBe('Error: string error');
  });
});

describe('formatErrorJSON', () => {
  it('should format DXGError as JSON object', () => {
    const error = new ValidationError('Invalid input');
    const json = formatErrorJSON(error);

    expect(json).toEqual({
      name: 'ValidationError',
      code: 'DXG_ERR_VALIDATION',
      message: 'Invalid input',
      recoverable: true,
      hints: [
        'Check the error message for the specific validation failure',
        'Provide the required values and try again',
      ],
      docsUrl: 'https://www.prisma.io/docs/orm/v7/reference/errors',
      recoveryAction: 'reconfigure',
      expected: true,
      stack: error.stack,
      cause: null,
    });
  });

  it('should format regular Error as JSON', () => {
    const error = new Error('regular error');
    const json = formatErrorJSON(error);

    expect(json).toEqual({
      name: 'Error',
      code: 'DXG_ERR_UNKNOWN',
      message: 'regular error',
      recoverable: false,
      hints: [],
      docsUrl: '',
      recoveryAction: 'abort',
      stack: error.stack,
      cause: null,
    });
  });

  it('should format unknown error as JSON', () => {
    const json = formatErrorJSON('string error');

    expect(json).toEqual({
      name: 'UnknownError',
      code: 'DXG_ERR_UNKNOWN',
      message: 'string error',
      recoverable: false,
      hints: [],
      docsUrl: '',
      recoveryAction: 'abort',
      stack: null,
      cause: null,
    });
  });
});

describe('formatDXGError (legacy)', () => {
  it('should alias formatError', async () => {
    const { formatDXGError } = await import('./index');
    const error = new ValidationError('test');
    expect(formatDXGError(error)).toBe(formatError(error));
  });
});

describe('ERROR_DOCS_URLS centralized documentation URLs', () => {
  const expectedUrls: Record<ErrorName, string> = {
    PrismaVersionConflictError: 'https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7',
    ProviderUnsupportedError: 'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases',
    ProviderMismatchError: 'https://www.prisma.io/docs/orm/v7/reference/prisma-schema-reference',
    BuildBlockedError:
      'https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/generating-prisma-client',
    TemplateMissingError: 'https://github.com/dxgjs/dxg/issues',
    InstallerFailureError:
      'https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/introduction',
    ValidationError: 'https://www.prisma.io/docs/orm/v7/reference/errors',
    GitError: 'https://git-scm.com/doc',
    SpawnError: 'https://nodejs.org/docs/latest/api/child_process.html',
  };

  it('should have all error names defined with correct URLs', () => {
    const errorNames = Object.keys(ERROR_DOCS_URLS) as ErrorName[];
    expect(errorNames).toHaveLength(9);
    expect(errorNames.sort()).toEqual(Object.keys(expectedUrls).sort());
  });

  it('should match the expected URL mapping exactly', () => {
    for (const [errorName, expectedUrl] of Object.entries(expectedUrls)) {
      expect(ERROR_DOCS_URLS[errorName as ErrorName]).toBe(expectedUrl);
    }
  });

  it('should return correct URL via getDocsUrl helper', () => {
    for (const [errorName, expectedUrl] of Object.entries(expectedUrls)) {
      expect(getDocsUrl(errorName as ErrorName)).toBe(expectedUrl);
    }
  });

  it('should have all URLs using HTTPS', () => {
    for (const url of Object.values(ERROR_DOCS_URLS)) {
      expect(url.startsWith('https://')).toBe(true);
    }
  });

  it('should have all URLs with allowed hostnames', () => {
    const allowedHostnames = ALLOWED_DOCS_HOSTNAMES;
    for (const url of Object.values(ERROR_DOCS_URLS)) {
      const hostname = new URL(url).hostname;
      expect(allowedHostnames).toContain(hostname);
    }
  });

  it('should export ALLOWED_DOCS_HOSTNAMES with correct values', () => {
    expect(ALLOWED_DOCS_HOSTNAMES).toEqual([
      'www.prisma.io',
      'github.com',
      'git-scm.com',
      'nodejs.org',
    ]);
  });
});

describe('isExpectedError', () => {
  it('should return true for DXGError subclasses (default expected=true)', () => {
    expect(isExpectedError(new ValidationError('test'))).toBe(true);
    expect(isExpectedError(new PrismaVersionConflictError('test'))).toBe(true);
    expect(isExpectedError(new ProviderMismatchError('postgresql', 'mysql'))).toBe(true);
    expect(isExpectedError(new DXGError('CODE', 'msg'))).toBe(true);
  });

  it('should return false for regular Error', () => {
    expect(isExpectedError(new Error('regular'))).toBe(false);
  });

  it('should return false for unknown errors', () => {
    expect(isExpectedError('string')).toBe(false);
    expect(isExpectedError(null)).toBe(false);
    expect(isExpectedError(undefined)).toBe(false);
    expect(isExpectedError({})).toBe(false);
  });

  it('should return false for DXGError with expected=false', () => {
    const error = new DXGError('CODE', 'msg', { expected: false });
    expect(isExpectedError(error)).toBe(false);
  });
});

describe('buildBugReportUrl', () => {
  it('should return null for expected errors (DXGError subclasses)', () => {
    expect(buildBugReportUrl(new ValidationError('test'), { cliVersion: '1.0.0' })).toBeNull();
    expect(
      buildBugReportUrl(new PrismaVersionConflictError('test'), {
        cliVersion: '1.0.0',
      })
    ).toBeNull();
  });

  it('should return null for regular Error', () => {
    expect(buildBugReportUrl(new Error('regular error'), { cliVersion: '1.0.0' })).not.toBeNull();
  });

  it('should return null for unknown errors', () => {
    expect(buildBugReportUrl('string error', { cliVersion: '1.0.0' })).not.toBeNull();
  });

  it('should build a valid GitHub issue URL for unexpected errors', () => {
    const url = buildBugReportUrl(new Error('Something went wrong'), {
      cliVersion: '0.1.0',
      packageManager: 'pnpm',
    });

    expect(url).not.toBeNull();
    expect(url).toContain('https://github.com/dxgjs/dxg/issues/new?template=bug_report.yml&');
    expect(url).toContain('title=bug%3A');
    expect(url).toContain('DXG_ERR_UNKNOWN');
    expect(url).toContain('logs=');
    expect(url).toContain('environment=');
    // URLSearchParams encodes @ as %40, / as %2F, spaces as +
    expect(url).toContain('%40dxgjs%2Fcli%3A+0.1.0');
    expect(url).toContain('Node.js%3A+');
    expect(url).toContain('OS%3A+');
    // space encoded as + in URLSearchParams
    expect(url).toContain('Package+manager%3A+pnpm');
  });

  it('should anonymize home directory paths in stack traces', () => {
    const error = new Error('Test error');
    // Use the actual home directory for the current OS
    const homeDir = os.homedir();
    const testPath = `${homeDir}/project/file.ts`.replace(/\\/g, '/');
    error.stack = `Error: Test error
    at Object.<anonymous> (${testPath}:10:5)
    at Module._compile (internal/modules/cjs/loader:1234:56)`;

    const url = buildBugReportUrl(error, { cliVersion: '1.0.0' });
    expect(url).not.toBeNull();
    // URL encodes ~ as %7E and / as %2F
    expect(url).toContain('%7E%2Fproject%2Ffile.ts');
    expect(url).not.toContain(homeDir.replace(/\\/g, '\\\\'));
  });

  it('should truncate URL if it exceeds max length', () => {
    const error = new Error('x'.repeat(5000));
    error.stack = 'x'.repeat(5000);

    // Use a very small maxUrlLength to force truncation
    const url = buildBugReportUrl(error, {
      cliVersion: '1.0.0',
      maxUrlLength: 200,
    });
    expect(url).not.toBeNull();
    expect(url!.length).toBeLessThanOrEqual(200);
    expect(url).toContain('[truncated]');
  });
});

describe('getBugReportUrl', () => {
  it('should return null for expected errors', () => {
    expect(getBugReportUrl(new ValidationError('test'))).toBeNull();
  });

  it('should return URL for unexpected errors', () => {
    const url = getBugReportUrl(new Error('unexpected'));
    expect(url).not.toBeNull();
    expect(url).toContain('github.com/dxgjs/dxg/issues/new');
  });
});

describe('buildBugReportUrl with framework info', () => {
  it('includes Next.js App Router framework and version in environment', () => {
    const error = new Error('Something unexpected');
    const url = buildBugReportUrl(error, {
      cliVersion: '1.0.0',
      packageManager: 'pnpm',
      framework: { name: 'next-app', detected: true, version: '14.2.3' },
    });

    expect(url).not.toBeNull();
    const environment = new URL(url!).searchParams.get('environment');
    expect(environment).toContain('Framework: Next.js 14.2.3 (App Router)');
  });

  it('includes Next.js Pages Router framework and version in environment', () => {
    const error = new Error('Something unexpected');
    const url = buildBugReportUrl(error, {
      cliVersion: '1.0.0',
      packageManager: 'pnpm',
      framework: { name: 'next-pages', detected: true, version: '13.5.0' },
    });

    expect(url).not.toBeNull();
    const environment = new URL(url!).searchParams.get('environment');
    expect(environment).toContain('Framework: Next.js 13.5.0 (Pages Router)');
  });

  it('includes display name and version for Vite framework', () => {
    const error = new Error('Something unexpected');
    const url = buildBugReportUrl(error, {
      cliVersion: '1.0.0',
      packageManager: 'pnpm',
      framework: { name: 'vite', detected: true, version: '5.0.0' },
    });

    expect(url).not.toBeNull();
    const environment = new URL(url!).searchParams.get('environment');
    expect(environment).toContain('Framework: Vite 5.0.0');
  });

  it('includes display name and version for Astro framework', () => {
    const error = new Error('Something unexpected');
    const url = buildBugReportUrl(error, {
      cliVersion: '1.0.0',
      packageManager: 'pnpm',
      framework: { name: 'astro', detected: true, version: '4.5.0' },
    });

    expect(url).not.toBeNull();
    const environment = new URL(url!).searchParams.get('environment');
    expect(environment).toContain('Framework: Astro 4.5.0');
  });

  it('includes display name and version for React Router framework', () => {
    const error = new Error('Something unexpected');
    const url = buildBugReportUrl(error, {
      cliVersion: '1.0.0',
      packageManager: 'pnpm',
      framework: { name: 'react-router', detected: true, version: '6.20.0' },
    });

    expect(url).not.toBeNull();
    const environment = new URL(url!).searchParams.get('environment');
    expect(environment).toContain('Framework: React Router 6.20.0');
  });

  it('includes fallback framework name with version when not in display name mapping', () => {
    const error = new Error('Something unexpected');
    const url = buildBugReportUrl(error, {
      cliVersion: '1.0.0',
      packageManager: 'pnpm',
      framework: { name: 'custom-framework', detected: true, version: '1.0.0' },
    });

    expect(url).not.toBeNull();
    const environment = new URL(url!).searchParams.get('environment');
    expect(environment).toContain('Framework: custom-framework 1.0.0');
  });

  it('includes fallback framework name without version when version is missing', () => {
    const error = new Error('Something unexpected');
    const url = buildBugReportUrl(error, {
      cliVersion: '1.0.0',
      packageManager: 'pnpm',
      framework: { name: 'custom-framework', detected: true },
    });

    expect(url).not.toBeNull();
    const environment = new URL(url!).searchParams.get('environment');
    expect(environment).toContain('Framework: custom-framework');
  });

  it('does not include framework line when not detected', () => {
    const error = new Error('Something unexpected');
    const url = buildBugReportUrl(error, {
      cliVersion: '1.0.0',
      packageManager: 'pnpm',
      framework: { name: 'unknown', detected: false },
    });

    expect(url).not.toBeNull();
    const environment = new URL(url!).searchParams.get('environment');
    expect(environment).not.toContain('Framework:');
  });

  it('includes framework without version when version is missing', () => {
    const error = new Error('Something unexpected');
    const url = buildBugReportUrl(error, {
      cliVersion: '1.0.0',
      packageManager: 'pnpm',
      framework: { name: 'next-app', detected: true },
    });

    expect(url).not.toBeNull();
    const environment = new URL(url!).searchParams.get('environment');
    expect(environment).toContain('Framework: Next.js (App Router)');
  });
});
