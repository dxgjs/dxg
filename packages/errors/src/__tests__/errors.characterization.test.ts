import { describe, it, expect } from 'vitest';
import * as os from 'node:os';
import * as path from 'node:path';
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
  formatError,
  formatErrorJSON,
  buildBugReportUrl,
  getBugReportUrl,
  isDXGError,
  isExpectedError,
  ERROR_DOCS_URLS,
  ALLOWED_DOCS_HOSTNAMES,
  type DXGErrorOptions,
} from '../index';

// Normalize snapshots for deterministic comparison
function normalizeSnapshot(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') {
    let normalized = obj
      .replace(/\\/g, '/')
      .replace(/[A-Za-z]:\\/g, '')
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, '<TIMESTAMP>')
      .replace(/[\d.]+ms/g, '<DURATION>ms')
      .replace(/\d+/g, '<NUM>')
      .replace(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/g, '<UUID>')
      .replace(/@[a-z0-9-]+\/cli:[0-9.]+/g, '@dxgjs/cli:<VERSION>')
      // Normalize stack trace paths and function names
      .replace(/at\s+[^\s]+\s+\([^)]+\)/g, 'at <FUNCTION> (<PATH>)')
      .replace(/at\s+[^\s]+\s+/g, 'at <FUNCTION> ')
      .replace(/\([^)]+\.js:[^:]+:[^)]+\)/g, '(<PATH>)')
      .replace(/\([^)]+\.ts:[^:]+:[^)]+\)/g, '(<PATH>)')
      .replace(/file:\/\/[^)\s]+/g, 'file://<PATH>')
      .replace(/node:internal\/[^)\s]+/g, 'node:internal/<PATH>')
      .replace(/vitest[^)\s]*/g, 'vitest/<PATH>')
      // Remove environment-specific test file line from stack traces (with optional leading whitespace)
      .replace(
        /^\s*at\s+<FUNCTION>\s+JS\s+<NUM>\/dxg\/packages\/errors\/src\/__tests__\/errors\.characterization\.test\.ts:<NUM>:<NUM>\n/gm,
        ''
      )
      // Normalize varying numbers of stack frames before Promise - collapse to 4
      // Match sequences of "at <FUNCTION> " repeated 3 or more times before "Promise"
      .replace(
        /(at\s+<FUNCTION>\s+){3,}Promise\s+\(<anonymous>\)/g,
        'at <FUNCTION> at <FUNCTION> at <FUNCTION> at <FUNCTION> Promise (<anonymous>)'
      );
    return normalized;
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

describe('Errors - Base DXGError', () => {
  it('should create DXGError with default options', () => {
    const error = new DXGError('DXG_ERR_TEST', 'Test error');
    expect(error.name).toBe('DXGError');
    expect(error.code).toBe('DXG_ERR_TEST');
    expect(error.message).toBe('Test error');
    expect(error.recoverable).toBe(false);
    expect(error.hints).toEqual([]);
    expect(error.docsUrl).toBe('');
    expect(error.recoveryAction).toBe('abort');
    expect(error.expected).toBe(true);
    expect(error.cause).toBeUndefined();
  });

  it('should create DXGError with custom options', () => {
    const cause = new Error('Cause error');
    const options: DXGErrorOptions = {
      recoverable: true,
      hints: ['Hint 1', 'Hint 2'],
      docsUrl: 'https://example.com/docs',
      recoveryAction: 'retry',
      cause,
      expected: false,
    };
    const error = new DXGError('DXG_ERR_CUSTOM', 'Custom error', options);
    expect(error.recoverable).toBe(true);
    expect(error.hints).toEqual(['Hint 1', 'Hint 2']);
    expect(error.docsUrl).toBe('https://example.com/docs');
    expect(error.recoveryAction).toBe('retry');
    expect(error.cause).toBe(cause);
    expect(error.expected).toBe(false);
  });

  it('should serialize to JSON correctly', () => {
    const error = new DXGError('DXG_ERR_TEST', 'Test error', {
      recoverable: true,
      hints: ['Hint'],
      docsUrl: 'https://example.com',
      recoveryAction: 'retry',
    });
    const json = error.toJSON() as Record<string, unknown>;
    expect(json.name).toBe('DXGError');
    expect(json.code).toBe('DXG_ERR_TEST');
    expect(json.message).toBe('Test error');
    expect(json.recoverable).toBe(true);
    expect(json.hints).toEqual(['Hint']);
    expect(json.docsUrl).toBe('https://example.com');
    expect(json.recoveryAction).toBe('retry');
    expect(json.expected).toBe(true);
    expect(json.cause).toBeNull();

    const normalized = normalizeSnapshot(json) as Record<string, unknown>;
    expect(normalized).toMatchSnapshot('dxgerror-tojson');
  });

  it('should serialize cause correctly in toJSON', () => {
    const cause = new Error('Cause message');
    const error = new DXGError('DXG_ERR_TEST', 'Test error', { cause });
    const json = error.toJSON() as Record<string, unknown>;
    expect(json.cause).toBe('Cause message');
  });

  it('should handle undefined cause in toJSON', () => {
    const error = new DXGError('DXG_ERR_TEST', 'Test error');
    const json = error.toJSON() as Record<string, unknown>;
    expect(json.cause).toBeNull();
  });
});

describe('Errors - Specific Error Classes', () => {
  describe('PrismaVersionConflictError', () => {
    it('should create with correct defaults', () => {
      const error = new PrismaVersionConflictError('Version conflict');
      expect(error.name).toBe('PrismaVersionConflictError');
      expect(error.code).toBe('DXG_ERR_PRISMA_VERSION_CONFLICT');
      expect(error.message).toBe('Version conflict');
      expect(error.recoverable).toBe(true);
      expect(error.recoveryAction).toBe('reconfigure');
      expect(error.docsUrl).toBe(ERROR_DOCS_URLS.PrismaVersionConflictError);
      expect(error.hints.length).toBe(2);
    });

    it('should allow custom options', () => {
      const error = new PrismaVersionConflictError('Custom message', {
        hints: ['Custom hint'],
      });
      expect(error.hints).toContain('Custom hint');
    });
  });

  describe('ProviderUnsupportedError', () => {
    it('should create with provider and supported list', () => {
      const error = new ProviderUnsupportedError('unknown', ['postgresql', 'mysql']);
      expect(error.name).toBe('ProviderUnsupportedError');
      expect(error.code).toBe('DXG_ERR_UNSUPPORTED_PROVIDER');
      expect(error.message).toContain('unknown');
      expect(error.hints).toContain('Supported providers: postgresql, mysql');
      expect(error.hints).toContain('Rerun with a supported provider: --provider <name>');
    });

    it('should handle empty supported providers list', () => {
      const error = new ProviderUnsupportedError('unknown', []);
      expect(error.hints).toEqual(['Rerun with a supported provider: --provider <name>']);
    });
  });

  describe('ProviderMismatchError', () => {
    it('should create with existing and requested providers', () => {
      const error = new ProviderMismatchError('postgresql', 'mysql');
      expect(error.name).toBe('ProviderMismatchError');
      expect(error.code).toBe('DXG_ERR_PROVIDER_MISMATCH');
      expect(error.message).toContain('postgresql');
      expect(error.message).toContain('mysql');
      expect(error.existingProvider).toBe('postgresql');
      expect(error.requestedProvider).toBe('mysql');
      expect(error.recoverable).toBe(false);
      expect(error.recoveryAction).toBe('manual');
    });
  });

  describe('BuildBlockedError', () => {
    it('should create with blocked packages', () => {
      const error = new BuildBlockedError(['argon2', 'esbuild']);
      expect(error.name).toBe('BuildBlockedError');
      expect(error.code).toBe('DXG_ERR_BUILD_BLOCKED');
      expect(error.message).toContain('argon2');
      expect(error.message).toContain('esbuild');
      expect(error.hints.length).toBe(2);
      expect(error.recoveryAction).toBe('retry');
    });
  });

  describe('TemplateMissingError', () => {
    it('should create with template path', () => {
      const error = new TemplateMissingError('/path/to/template.tmpl');
      expect(error.name).toBe('TemplateMissingError');
      expect(error.code).toBe('DXG_ERR_TEMPLATE_MISSING');
      expect(error.message).toContain('/path/to/template.tmpl');
      expect(error.recoverable).toBe(false);
      expect(error.recoveryAction).toBe('manual-intervention');
    });
  });

  describe('InstallerFailureError', () => {
    it('should create with reason and output', () => {
      const error = new InstallerFailureError('network', 'ECONNREFUSED');
      expect(error.name).toBe('InstallerFailureError');
      expect(error.code).toBe('DXG_ERR_INSTALLER_FAILURE');
      expect(error.message).toContain('network');
      expect(error.message).toContain('ECONNREFUSED');
      expect(error.recoveryAction).toBe('retry');
    });
  });

  describe('ValidationError', () => {
    it('should create with message', () => {
      const error = new ValidationError('Invalid input');
      expect(error.name).toBe('ValidationError');
      expect(error.code).toBe('DXG_ERR_VALIDATION');
      expect(error.message).toBe('Invalid input');
      expect(error.recoveryAction).toBe('reconfigure');
    });
  });

  describe('GitError', () => {
    it('should create with message', () => {
      const error = new GitError('Not a git repo');
      expect(error.name).toBe('GitError');
      expect(error.code).toBe('DXG_ERR_GIT');
      expect(error.message).toContain('Not a git repo');
      expect(error.recoveryAction).toBe('manual-intervention');
    });
  });

  describe('SpawnError', () => {
    it('should create with command, args, and message', () => {
      const error = new SpawnError('prisma', ['generate'], 'ENOENT');
      expect(error.name).toBe('SpawnError');
      expect(error.code).toBe('DXG_ERR_SPAWN');
      expect(error.message).toContain('prisma');
      expect(error.message).toContain('generate');
      expect(error.message).toContain('ENOENT');
      expect(error.recoveryAction).toBe('manual-intervention');
    });
  });
});

describe('Errors - Type Guards', () => {
  it('should identify DXGError instances', () => {
    expect(isDXGError(new DXGError('CODE', 'message'))).toBe(true);
    expect(isDXGError(new ValidationError('message'))).toBe(true);
    expect(isDXGError(new Error('regular error'))).toBe(false);
    expect(isDXGError('string')).toBe(false);
    expect(isDXGError(null)).toBe(false);
    expect(isDXGError(undefined)).toBe(false);
  });

  it('should identify expected errors', () => {
    expect(isExpectedError(new DXGError('CODE', 'message'))).toBe(true);
    expect(isExpectedError(new ValidationError('message'))).toBe(true);
    expect(isExpectedError(new DXGError('CODE', 'message', { expected: false }))).toBe(false);
    expect(isExpectedError(new Error('regular error'))).toBe(false);
    expect(isExpectedError('string')).toBe(false);
  });
});

describe('Errors - Formatters', () => {
  describe('formatError', () => {
    it('should format DXGError with hints', () => {
      const error = new ValidationError('Invalid input', {
        hints: ['Check input', 'Try again'],
        docsUrl: 'https://example.com',
        recoveryAction: 'reconfigure',
      });
      const formatted = formatError(error);
      expect(formatted).toContain('[DXG_ERR_VALIDATION]');
      expect(formatted).toContain('Invalid input');
      expect(formatted).toContain('Hints:');
      expect(formatted).toContain('Check input');
      expect(formatted).toContain('Try again');
      expect(formatted).toContain('Docs: https://example.com');
      expect(formatted).toContain('Recovery: reconfigure');
    });

    it('should format ProviderMismatchError specially', () => {
      const error = new ProviderMismatchError('postgresql', 'mysql');
      const formatted = formatError(error);
      expect(formatted).toContain('Prisma is already configured with');
      expect(formatted).toContain('postgresql');
      expect(formatted).toContain('mysql');
    });

    it('should format regular Error', () => {
      const error = new Error('Regular error');
      const formatted = formatError(error);
      expect(formatted).toBe('Error: Regular error');
    });

    it('should format unknown error', () => {
      const formatted = formatError('string error');
      expect(formatted).toBe('Error: string error');
    });

    it('should include cause in formatted output', () => {
      const cause = new Error('Root cause');
      const error = new ValidationError('Invalid input', { cause });
      const formatted = formatError(error);
      expect(formatted).toContain('Caused by: Root cause');
    });
  });

  describe('formatErrorJSON', () => {
    it('should format DXGError as JSON object', () => {
      const error = new ValidationError('Invalid input', {
        hints: ['Check input'],
        docsUrl: 'https://example.com',
        recoveryAction: 'reconfigure',
      });
      const json = formatErrorJSON(error) as Record<string, unknown>;
      expect(json.name).toBe('ValidationError');
      expect(json.code).toBe('DXG_ERR_VALIDATION');
      expect(json.message).toBe('Invalid input');
      expect(json.recoverable).toBe(true);
      expect(json.hints).toEqual(['Check input']);
      expect(json.docsUrl).toBe('https://example.com');
      expect(json.recoveryAction).toBe('reconfigure');
      expect(json.expected).toBe(true);
      expect(json.cause).toBeNull();

      const normalized = normalizeSnapshot(json) as Record<string, unknown>;
      expect(normalized).toMatchSnapshot('formaterrorjson-dxgerror');
    });

    it('should format regular Error as JSON object', () => {
      const error = new Error('Regular error');
      error.stack = 'stack trace';
      const json = formatErrorJSON(error) as Record<string, unknown>;
      expect(json.name).toBe('Error');
      expect(json.code).toBe('DXG_ERR_UNKNOWN');
      expect(json.message).toBe('Regular error');
      expect(json.recoverable).toBe(false);
      expect(json.hints).toEqual([]);
      expect(json.docsUrl).toBe('');
      expect(json.recoveryAction).toBe('abort');
      expect(json.stack).toBe('stack trace');
      expect(json.cause).toBeNull();
    });

    it('should format unknown error as JSON object', () => {
      const json = formatErrorJSON('string error') as Record<string, unknown>;
      expect(json.name).toBe('UnknownError');
      expect(json.code).toBe('DXG_ERR_UNKNOWN');
      expect(json.message).toBe('string error');
    });
  });
});

describe('Errors - Bug Report URL', () => {
  describe('buildBugReportUrl', () => {
    it('should return null for expected errors', () => {
      const error = new ValidationError('Invalid input');
      const url = buildBugReportUrl(error, { cliVersion: '1.0.0' });
      expect(url).toBeNull();
    });

    it('should build URL for unexpected errors', () => {
      const error = new Error('Unexpected error');
      error.stack = 'stack trace';
      const url = buildBugReportUrl(error, { cliVersion: '1.0.0' });
      expect(url).toBeDefined();
      expect(url).toContain('https://github.com/dxgjs/dxg/issues/new');
      expect(url).toContain('template=bug_report.yml');
      // Title is URL-encoded, colon becomes %3A
      expect(url).toContain('title=bug%3A+');
      expect(url).toContain('logs=');
      expect(url).toContain('environment=');
    });

    it('should include CLI version in environment', () => {
      const error = new Error('Unexpected error', { cause: undefined });
      const url = buildBugReportUrl(error, { cliVersion: '2.5.1' });
      expect(url).not.toBeNull();
      if (url) {
        expect(url).toContain('%40dxgjs%2Fcli%3A+2.5.1');
      }
    });

    it('should include framework info when provided', () => {
      const error = new Error('Unexpected error');
      const url = buildBugReportUrl(error, {
        cliVersion: '1.0.0',
        framework: { name: 'next-app', detected: true, version: '15.0.0' },
      });
      expect(url).not.toBeNull();
      if (url) {
        expect(url).toContain('Framework%3A+Next.js+15.0.0+%28App+Router%29');
      }
    });

    it('should include package manager in environment', () => {
      const error = new Error('Unexpected error');
      const url = buildBugReportUrl(error, {
        cliVersion: '1.0.0',
        packageManager: 'pnpm',
      });
      expect(url).not.toBeNull();
      if (url) {
        expect(url).toContain('Package+manager%3A+pnpm');
      }
    });

    it('should anonymize paths in logs', () => {
      const error = new Error('Unexpected error');
      // Use the current process's homedir for the test
      const homeDir = os.homedir();
      const testPath = path.join(homeDir, 'project', 'file.ts');
      error.stack = `Error: Unexpected error
    at Object.<anonymous> (${testPath}:10:5)
    at Module._compile (internal/modules/cjs/loader:1234:5)`;
      const url = buildBugReportUrl(error, { cliVersion: '1.0.0' });
      expect(url).not.toBeNull();
      if (url) {
        expect(url).not.toContain(homeDir);
        // Path should be anonymized - home directory replaced with ~
        // The anonymized path will be URL-encoded in the final URL
        // On Windows: ~\project\file.ts -> %7E%5Cproject%5Cfile.ts
        // On POSIX: ~/project/file.ts -> %7E%2Fproject%2Ffile.ts
        // Just verify the path contains "project" and "file.ts" in some form
        // and that the original homeDir is not present
        expect(url).toContain('project');
        expect(url).toContain('file.ts');
      }
    });

    it('should truncate long URLs', () => {
      const error = new Error('Unexpected error');
      error.stack = 'x'.repeat(10000);
      const url = buildBugReportUrl(error, {
        cliVersion: '1.0.0',
        maxUrlLength: 100,
      });
      expect(url).not.toBeNull();
      if (url) {
        expect(url.length).toBeLessThanOrEqual(100);
      }
    });
  });

  describe('getBugReportUrl', () => {
    it('should call buildBugReportUrl with defaults', () => {
      const error = new Error('Unexpected error');
      const url = getBugReportUrl(error);
      expect(url).not.toBeNull();
      if (url) {
        expect(url).toContain('https://github.com/dxgjs/dxg/issues/new');
      }
    });

    it('should pass cliVersion and framework', () => {
      const error = new Error('Unexpected error');
      const url = getBugReportUrl(error, {
        cliVersion: '1.0.0',
        framework: { name: 'vite', detected: true, version: '5.0.0' },
      });
      expect(url).not.toBeNull();
      if (url) {
        expect(url).toContain('%40dxgjs%2Fcli%3A+1.0.0');
        expect(url).toContain('Framework%3A+Vite+5.0.0');
      }
    });
  });
});

describe('Errors - Constants', () => {
  it('should have ERROR_DOCS_URLS for all error types', () => {
    const errorTypes = [
      'PrismaVersionConflictError',
      'ProviderUnsupportedError',
      'ProviderMismatchError',
      'BuildBlockedError',
      'TemplateMissingError',
      'InstallerFailureError',
      'ValidationError',
      'GitError',
      'SpawnError',
    ] as const;

    for (const type of errorTypes) {
      expect(ERROR_DOCS_URLS[type]).toBeDefined();
      expect(typeof ERROR_DOCS_URLS[type]).toBe('string');
      expect(ERROR_DOCS_URLS[type].startsWith('https://')).toBe(true);
    }
  });

  it('should have ALLOWED_DOCS_HOSTNAMES', () => {
    expect(ALLOWED_DOCS_HOSTNAMES).toContain('www.prisma.io');
    expect(ALLOWED_DOCS_HOSTNAMES).toContain('github.com');
    expect(ALLOWED_DOCS_HOSTNAMES).toContain('git-scm.com');
    expect(ALLOWED_DOCS_HOSTNAMES).toContain('nodejs.org');
  });
});

describe('Errors - Rerun Idempotence', () => {
  it('should produce identical error instances with same inputs', () => {
    const error1 = new ValidationError('Invalid input', { hints: ['Hint'] });
    const error2 = new ValidationError('Invalid input', { hints: ['Hint'] });

    expect(error1.code).toBe(error2.code);
    expect(error1.message).toBe(error2.message);
    expect(error1.hints).toEqual(error2.hints);

    const json1 = normalizeSnapshot(error1.toJSON()) as Record<string, unknown>;
    const json2 = normalizeSnapshot(error2.toJSON()) as Record<string, unknown>;
    expect(json1).toEqual(json2);
  });

  it('should produce identical formatted output', () => {
    const error = new ValidationError('Invalid input', { hints: ['Hint'] });
    const formatted1 = formatError(error);
    const formatted2 = formatError(error);
    expect(formatted1).toBe(formatted2);
  });

  it('should produce identical bug report URLs', () => {
    const error = new Error('Unexpected error');
    const url1 = buildBugReportUrl(error, { cliVersion: '1.0.0' });
    const url2 = buildBugReportUrl(error, { cliVersion: '1.0.0' });
    expect(url1).toBe(url2);
  });
});
