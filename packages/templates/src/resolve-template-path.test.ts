/**
 * @dxgjs/templates/resolve-template-path — Unit tests for template path resolver
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { resolve, normalize, join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';

import {
  getTemplateBasePath,
  createTemplateResolver,
  resolveTemplatePath,
} from './resolve-template-path';

// Get the repo root for absolute paths in tests
const repoRoot = resolve(__dirname, '..', '..', '..');

// Test fixtures directory
const testTemplatesDir = resolve(repoRoot, 'packages', 'templates', 'test-templates');

// Create test fixtures before running tests
beforeAll(() => {
  mkdirSync(testTemplatesDir, { recursive: true });
  mkdirSync(join(testTemplatesDir, 'nested'), { recursive: true });
  mkdirSync(join(testTemplatesDir, 'subdir'), { recursive: true });
  writeFileSync(join(testTemplatesDir, 'schema.prisma.tmpl'), 'test');
  writeFileSync(join(testTemplatesDir, 'nested', 'template.ts.tmpl'), 'test');
  writeFileSync(join(testTemplatesDir, 'subdir', 'template.ts.tmpl'), 'test');
});

// Helper to create a file:// URL from an absolute path (cross-platform)
function pathToFileUrl(path: string): string {
  // On Windows, file:// URLs use forward slashes and drive letter
  const normalized = path.replace(/\\/g, '/');
  if (normalized.match(/^[A-Za-z]:/)) {
    return `file:///${normalized}`;
  }
  return `file://${normalized}`;
}

// Normalize path for cross-platform comparison
function norm(path: string): string {
  return normalize(path);
}

describe('getTemplateBasePath', () => {
  it('resolves templates directory relative to caller in source-like path', () => {
    // Simulate a generator file at packages/generators/src/generators/auth/auth-meta.ts
    const callerUrl = pathToFileUrl(
      resolve(repoRoot, 'packages', 'generators', 'src', 'generators', 'auth', 'auth-meta.ts')
    );
    const result = getTemplateBasePath(callerUrl);

    // Should resolve to packages/generators/src/generators/auth/templates/
    expect(norm(result)).toBe(
      norm(resolve(repoRoot, 'packages', 'generators', 'src', 'generators', 'auth', 'templates'))
    );
  });

  it('resolves templates directory relative to caller in dist-like path', () => {
    // Simulate a bundled file at packages/generators/dist/generators/auth/index.js
    const callerUrl = pathToFileUrl(
      resolve(repoRoot, 'packages', 'generators', 'dist', 'generators', 'auth', 'index.js')
    );
    const result = getTemplateBasePath(callerUrl);

    // Should resolve to packages/generators/dist/generators/auth/templates/
    expect(norm(result)).toBe(
      norm(resolve(repoRoot, 'packages', 'generators', 'dist', 'generators', 'auth', 'templates'))
    );
  });

  it('handles Windows-style file:// URLs with drive letter', () => {
    // Simulate Windows path: D:\Programmation\NEXT JS 2026\dxg\packages\generators\src\generators\database\execute.ts
    const callerUrl = pathToFileUrl(
      resolve(repoRoot, 'packages', 'generators', 'src', 'generators', 'database', 'execute.ts')
    );
    const result = getTemplateBasePath(callerUrl);

    // Should resolve to templates directory next to execute.ts
    expect(norm(result)).toBe(
      norm(
        resolve(repoRoot, 'packages', 'generators', 'src', 'generators', 'database', 'templates')
      )
    );
  });

  it('handles trailing separators in URL', () => {
    const callerUrl =
      pathToFileUrl(
        resolve(repoRoot, 'packages', 'generators', 'src', 'generators', 'auth', 'auth-meta.ts')
      ) + '/';
    const result = getTemplateBasePath(callerUrl);

    expect(norm(result)).toBe(
      norm(resolve(repoRoot, 'packages', 'generators', 'src', 'generators', 'auth', 'templates'))
    );
  });

  it('returns absolute path', () => {
    const callerUrl = pathToFileUrl(
      resolve(repoRoot, 'packages', 'generators', 'src', 'generators', 'auth', 'auth-meta.ts')
    );
    const result = getTemplateBasePath(callerUrl);

    // Match Windows (C:\...) or Unix (/...) absolute paths
    expect(result).toMatch(/^[A-Za-z]:[\\/]|^\//);
  });
});

describe('createTemplateResolver', () => {
  it('creates a resolver function bound to base path', () => {
    // Use a real absolute path for cross-platform compatibility
    const basePath = resolve(repoRoot, 'packages', 'templates', 'test-templates');
    const resolver = createTemplateResolver(basePath);

    expect(typeof resolver).toBe('function');
    expect(norm(resolver('schema.prisma.tmpl'))).toBe(norm(join(basePath, 'schema.prisma.tmpl')));
    expect(norm(resolver('nested/template.ts.tmpl'))).toBe(
      norm(join(basePath, 'nested/template.ts.tmpl'))
    );
  });

  it('handles template names with path separators', () => {
    const basePath = resolve(repoRoot, 'packages', 'templates', 'test-templates');
    const resolver = createTemplateResolver(basePath);

    expect(norm(resolver('subdir/template.ts.tmpl'))).toBe(
      norm(join(basePath, 'subdir/template.ts.tmpl'))
    );
  });

  it('rejects path traversal attempts', () => {
    const basePath = resolve(repoRoot, 'packages', 'templates', 'test-templates');
    const resolver = createTemplateResolver(basePath);

    expect(() => resolver('../../etc/passwd')).toThrow('Template path traversal detected');
    expect(() => resolver('..\\..\\windows\\system32')).toThrow('Template path traversal detected');
  });
});

describe('resolveTemplatePath', () => {
  it('resolves template path from caller URL and template name', () => {
    const callerUrl = pathToFileUrl(
      resolve(repoRoot, 'packages', 'generators', 'src', 'generators', 'database', 'execute.ts')
    );
    // Use an existing template file
    const result = resolveTemplatePath(callerUrl, 'prisma-client-lib.tmpl');

    expect(norm(result)).toBe(
      norm(
        resolve(
          repoRoot,
          'packages',
          'generators',
          'src',
          'generators',
          'database',
          'templates',
          'prisma-client-lib.tmpl'
        )
      )
    );
  });

  it('works with dist-like caller URL', () => {
    const callerUrl = pathToFileUrl(
      resolve(repoRoot, 'packages', 'generators', 'dist', 'generators', 'database', 'index.js')
    );
    const result = resolveTemplatePath(callerUrl, 'prisma-client-lib.tmpl');

    expect(norm(result)).toBe(
      norm(
        resolve(
          repoRoot,
          'packages',
          'generators',
          'dist',
          'generators',
          'database',
          'templates',
          'prisma-client-lib.tmpl'
        )
      )
    );
  });
});
