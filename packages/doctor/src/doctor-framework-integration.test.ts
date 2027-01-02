import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { runDoctor, registerAllChecks } from './index';
import type {
  DoctorContext,
  DoctorCliOptions,
  FSInterface,
  TemplateRenderer,
  DoctorCategory,
  DoctorCheckResult,
  DoctorReport,
} from './types';
import type { FrameworkInfo } from '@dxgjs/workspace';

type DoctorJsonOutput = Pick<DoctorReport, 'summary' | 'hasErrors' | 'hasWarnings'> & {
  results: Partial<Record<DoctorCategory, DoctorCheckResult[]>>;
};

import * as fs from 'fs/promises';
import * as fsSync from 'fs';
import * as path from 'path';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { glob } from 'fast-glob';

function makeContext(
  cwd: string,
  framework: FrameworkInfo,
  overrides: Partial<DoctorCliOptions> = {}
): DoctorContext {
  const fsInterface: FSInterface = {
    readFile: fs.readFile,
    readFileSync: fsSync.readFileSync,
    writeFile: fs.writeFile,
    writeFileSync: fsSync.writeFileSync,
    readJson: async (p: string) => JSON.parse(await fs.readFile(p, 'utf-8')),
    writeJson: async (p: string, data: unknown) => fs.writeFile(p, JSON.stringify(data, null, 2)),
    writeSecureFile: async (p: string, data: string) => {
      const { open } = await import('fs/promises');
      const fd = await open(p, 'w', 0o600);
      try {
        await fd.writeFile(data, 'utf8');
      } finally {
        await fd.close();
      }
    },
    pathExists: async (p: string) => {
      try {
        await fs.access(p);
        return true;
      } catch {
        return false;
      }
    },
    pathExistsSync: (p: string) => {
      try {
        fsSync.accessSync(p);
        return true;
      } catch {
        return false;
      }
    },
    stat: fs.stat,
    statSync: fsSync.statSync,
    mkdir: fs.mkdir,
    mkdirSync: fsSync.mkdirSync,
    readdir: fs.readdir,
    readdirSync: (filePath: string) => fsSync.readdirSync(filePath),
    glob: async (pattern: string) => glob(pattern, { cwd, absolute: false }),
    globSync: (pattern: string) => glob.sync(pattern, { cwd, absolute: false }),
    executeCommand: async (command: string, args?: string[]) => {
      const { spawn } = await import('node:child_process');
      return new Promise<{ stdout: string; stderr: string; exitCode: number }>(resolve => {
        const child = spawn(command, args ?? [], {
          cwd,
          stdio: ['ignore', 'pipe', 'pipe'] as const,
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
        child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
        child.on('close', (code: number | null) =>
          resolve({ stdout, stderr, exitCode: code ?? 0 })
        );
      });
    },
  };

  const templateRenderer: TemplateRenderer = {
    render: async (template: string, data: Record<string, unknown>) => {
      let result = template;
      for (const [key, value] of Object.entries(data)) {
        result = result.replace(new RegExp(`{{${key}}}`, 'g'), String(value));
      }
      return result;
    },
  };

  return {
    cwd,
    packageJson: { name: 'test', private: true },
    packageJsonMissing: false,
    awareness: {
      projectRoot: cwd,
      workspaceRoot: cwd,
      framework,
      packageManager: 'npm',
      packageJson: { name: 'test', private: true },
    },
    fs: fsInterface,
    templates: templateRenderer,
    options: {
      nonInteractive: false,
      dryRun: false,
      force: false,
      category: undefined,
      fix: false,
      yes: false,
      checkOnly: false,
      strict: false,
      json: false,
      ...overrides,
    },
  };
}

async function createTempDir(
  dirs: string[] = [],
  files: Record<string, string> = {}
): Promise<string> {
  const tmpDir = await fs.mkdtemp(path.join(tmpdir(), 'dxg-doctor-test-'));
  for (const d of dirs) {
    await fs.mkdir(path.join(tmpDir, d), { recursive: true });
  }
  for (const [file, content] of Object.entries(files)) {
    await fs.writeFile(path.join(tmpDir, file), content);
  }
  return tmpDir;
}

describe('doctor framework support integration', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await registerAllChecks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('dxg doctor --json with Vite project outputs valid JSON with warning', async () => {
    const tmpDir = await createTempDir([], {
      'vite.config.ts': 'export default {};',
      'package.json': JSON.stringify(
        { name: 'test', private: true, dependencies: { vite: '^5.0.0' } },
        null,
        2
      ),
      '.gitignore': '.env\n',
    });

    const ctx = makeContext(tmpDir, { name: 'vite', detected: true }, { json: true });
    const report = await runDoctor(ctx);

    // Verify JSON structure
    expect(report.results).toBeDefined();
    expect(report.summary).toBeDefined();
    expect(report.hasWarnings).toBe(true);

    // Find framework check in project results
    const frameworkCheck = report.results.project?.find(r => r.id === 'project:framework');
    expect(frameworkCheck).toBeDefined();
    expect(frameworkCheck!.severity).toBe('warn');
    expect(frameworkCheck!.message).toContain('Vite was detected');
  });

  test('dxg doctor --json with Pages Router project outputs valid JSON with error', async () => {
    const tmpDir = await createTempDir(['pages'], {
      'pages/index.tsx': 'export default function() { return <div>Hi</div>; }',
      'package.json': JSON.stringify(
        { name: 'test', private: true, dependencies: { next: '^15.0.0' } },
        null,
        2
      ),
      '.gitignore': '.env\n',
    });

    const ctx = makeContext(
      tmpDir,
      { name: 'next-pages', detected: true, version: '15.0.0' },
      { json: true }
    );
    const report = await runDoctor(ctx);

    expect(report.results).toBeDefined();
    expect(report.hasErrors).toBe(true);

    const frameworkCheck = report.results.project?.find(r => r.id === 'project:framework');
    expect(frameworkCheck).toBeDefined();
    expect(frameworkCheck!.severity).toBe('error');
    expect(frameworkCheck!.message).toContain('Found pages/ directory with no app/ directory');
  });

  test('dxg doctor --check-only with Vite project does not fail on warnings', async () => {
    const tmpDir = await createTempDir([], {
      'vite.config.ts': 'export default {};',
      'package.json': JSON.stringify(
        { name: 'test', private: true, dependencies: { vite: '^5.0.0' } },
        null,
        2
      ),
      '.gitignore': '.env\n',
    });

    const ctx = makeContext(
      tmpDir,
      { name: 'vite', detected: true },
      { checkOnly: true, strict: false }
    );
    const report = await runDoctor(ctx);

    expect(report.hasWarnings).toBe(true);
    expect(report.hasErrors).toBe(false);
  });

  test('dxg doctor --check-only --strict with Vite project fails on warnings', async () => {
    const tmpDir = await createTempDir([], {
      'vite.config.ts': 'export default {};',
      'package.json': JSON.stringify(
        { name: 'test', private: true, dependencies: { vite: '^5.0.0' } },
        null,
        2
      ),
      '.gitignore': '.env\n',
    });

    const ctx = makeContext(
      tmpDir,
      { name: 'vite', detected: true },
      { checkOnly: true, strict: true }
    );
    const report = await runDoctor(ctx);

    expect(report.hasWarnings).toBe(true);
    expect(report.hasErrors).toBe(false);
  });

  test('dxg doctor --check-only --strict with Next.js App Router passes', async () => {
    const tmpDir = await createTempDir(['app'], {
      'app/page.tsx': 'export default function() { return <div>Hi</div>; }',
      'package.json': JSON.stringify(
        {
          name: 'test',
          private: true,
          dependencies: { next: '^15.0.0' },
          scripts: {
            'db:generate': 'prisma generate',
            'db:push': 'prisma db push',
            'db:studio': 'prisma studio',
            'db:pull': 'prisma db pull',
          },
        },
        null,
        2
      ),
      '.gitignore': '.env\n',
    });

    const ctx = makeContext(
      tmpDir,
      { name: 'next-app', detected: true, version: '15.0.0' },
      { checkOnly: true, strict: true }
    );
    const report = await runDoctor(ctx);

    expect(report.hasWarnings).toBe(false);
    expect(report.hasErrors).toBe(false);
  });

  test('dxg doctor --check-only with Pages Router project fails on error', async () => {
    const tmpDir = await createTempDir(['pages'], {
      'pages/index.tsx': 'export default function() { return <div>Hi</div>; }',
      'package.json': JSON.stringify(
        {
          name: 'test',
          private: true,
          dependencies: { next: '^15.0.0' },
          scripts: {
            'db:generate': 'prisma generate',
            'db:push': 'prisma db push',
            'db:studio': 'prisma studio',
            'db:pull': 'prisma db pull',
          },
        },
        null,
        2
      ),
      '.gitignore': '.env\n',
    });

    const ctx = makeContext(
      tmpDir,
      { name: 'next-pages', detected: true, version: '15.0.0' },
      { checkOnly: true, strict: false }
    );
    const report = await runDoctor(ctx);

    expect(report.hasErrors).toBe(true);
    expect(report.hasWarnings).toBe(false);
  });
});

/**
 * CLI integration tests for doctor command (converted from root test-doctor-*.mjs).
 * These test the actual CLI binary with different framework project structures.
 */
describe('doctor CLI integration', () => {
  // Helper to run the CLI binary
  // import.meta.dirname = packages/doctor/src
  // dirname = packages/doctor
  // dirname = packages
  // dirname = dxg (monorepo root)
  const cliPath = join(
    dirname(dirname(dirname(import.meta.dirname))),
    'apps',
    'cli',
    'dist',
    'index.js'
  );

  async function runCliCommand(
    args: string[],
    cwd: string
  ): Promise<{ code: number; stdout: string; stderr: string }> {
    const { spawn } = await import('node:child_process');
    return new Promise(resolve => {
      const child = spawn('node', [cliPath, ...args], {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, VITEST: undefined },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', data => {
        stdout += data.toString();
      });
      child.stderr.on('data', data => {
        stderr += data.toString();
      });
      child.on('close', code => resolve({ code: code ?? 0, stdout, stderr }));
    });
  }

  test(
    'dxg doctor --json with Vite project outputs valid JSON with warning',
    { timeout: 15000 },
    async () => {
      const tmpDir = await fs.mkdtemp(path.join(tmpdir(), 'dxg-doctor-cli-vite-'));
      try {
        await fs.mkdir(tmpDir, { recursive: true });
        await fs.writeFile(
          path.join(tmpDir, 'package.json'),
          JSON.stringify({ name: 'test', private: true, dependencies: { vite: '^5.0.0' } }, null, 2)
        );
        await fs.writeFile(path.join(tmpDir, 'vite.config.ts'), 'export default {};');
        await fs.writeFile(path.join(tmpDir, '.gitignore'), '.env\n');

        const result = await runCliCommand(['doctor', '--json'], tmpDir);

        // Exit code may be non-zero due to warnings, but JSON should be valid
        expect(result.stdout).toBeTruthy();
        const parsed = JSON.parse(result.stdout.trim()) as DoctorJsonOutput;
        expect(parsed.results).toBeDefined();
        expect(parsed.summary).toBeDefined();
        expect(parsed.hasWarnings).toBe(true);

        // Find framework check
        const frameworkCheck = parsed.results.project?.find(r => r.id === 'project:framework');
        expect(frameworkCheck).toBeDefined();
        expect(frameworkCheck?.severity).toBe('warn');
        expect(frameworkCheck?.message).toContain('Vite was detected');
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    }
  );

  test('dxg doctor with Pages Router project shows error', { timeout: 15000 }, async () => {
    const tmpDir = await fs.mkdtemp(path.join(tmpdir(), 'dxg-doctor-cli-pages-'));
    try {
      await fs.mkdir(path.join(tmpDir, 'pages'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify(
          {
            name: 'test',
            private: true,
            dependencies: { next: '^15.0.0' },
            scripts: {
              'db:generate': 'prisma generate',
              'db:push': 'prisma db push',
              'db:studio': 'prisma studio',
              'db:pull': 'prisma db pull',
            },
          },
          null,
          2
        )
      );

      const result = await runCliCommand(['doctor'], tmpDir);

      expect(result.code).toBe(1);
      expect(result.stdout).toContain('dxg requires the Next.js App Router');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test(
    'dxg doctor --json with Pages Router project outputs valid JSON with error',
    { timeout: 15000 },
    async () => {
      const tmpDir = await fs.mkdtemp(path.join(tmpdir(), 'dxg-doctor-cli-pages-json-'));
      try {
        await fs.mkdir(path.join(tmpDir, 'pages'), { recursive: true });
        await fs.writeFile(
          path.join(tmpDir, 'package.json'),
          JSON.stringify(
            {
              name: 'test',
              private: true,
              dependencies: { next: '^15.0.0' },
              scripts: {
                'db:generate': 'prisma generate',
                'db:push': 'prisma db push',
                'db:studio': 'prisma studio',
                'db:pull': 'prisma db pull',
              },
            },
            null,
            2
          )
        );

        const result = await runCliCommand(['doctor', '--json'], tmpDir);

        // Exit code may be non-zero due to error, but JSON should be valid
        expect(result.stdout).toBeTruthy();
        const parsed = JSON.parse(result.stdout.trim()) as DoctorJsonOutput;
        expect(parsed.results).toBeDefined();
        expect(parsed.hasErrors).toBe(true);

        const frameworkCheck = parsed.results.project?.find(r => r.id === 'project:framework');
        expect(frameworkCheck).toBeDefined();
        expect(frameworkCheck?.severity).toBe('error');
        expect(frameworkCheck?.message).toContain('Found pages/ directory with no app/ directory');
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    }
  );

  test(
    'dxg doctor with Vite project shows warning in JSON output',
    { timeout: 15000 },
    async () => {
      const tmpDir = await fs.mkdtemp(path.join(tmpdir(), 'dxg-doctor-cli-vite-'));
      try {
        await fs.writeFile(
          path.join(tmpDir, 'package.json'),
          JSON.stringify({ name: 'test', private: true, dependencies: { vite: '^5.0.0' } }, null, 2)
        );
        await fs.writeFile(path.join(tmpDir, 'vite.config.ts'), 'export default {};');
        await fs.writeFile(path.join(tmpDir, '.gitignore'), '.env\n');

        const result = await runCliCommand(['doctor', '--json'], tmpDir);

        // JSON output is robust and doesn't depend on terminal width or box drawing
        expect(result.stdout).toBeTruthy();
        const parsed = JSON.parse(result.stdout.trim()) as DoctorJsonOutput;
        expect(parsed.results).toBeDefined();
        expect(parsed.hasWarnings).toBe(true);

        // Find framework check in project results
        const frameworkCheck = parsed.results.project?.find(r => r.id === 'project:framework');
        expect(frameworkCheck).toBeDefined();
        expect(frameworkCheck?.severity).toBe('warn');
        expect(frameworkCheck?.message).toContain('Vite was detected');
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    }
  );
});
