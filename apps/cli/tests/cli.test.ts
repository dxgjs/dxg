import { describe, test, expect, vi, afterEach } from 'vitest';
import type { Command } from 'commander';

/** Strip ANSI escape codes from a string. */
function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\u001b\[[0-9;]*m/g, '');
}

// Use vi.hoisted to define mock objects before vi.mock is hoisted
const { mockDatabaseGenerator, mockAuthGenerator } = vi.hoisted(() => ({
  mockDatabaseGenerator: {
    name: 'Database',
    command: 'db',
    description: 'Add database setup with Prisma ORM',
    run: vi.fn(),
    prompts: [], // for renderOptionsForGenerator
  },
  mockAuthGenerator: {
    name: 'Auth',
    command: 'auth',
    description: 'Add Better Auth authentication',
    run: vi.fn(),
    prompts: [],
  },
}));

// Generator implementations are mocked: these tests exercise Commander
// parsing — how argv flags reach the action, the generator context and the
// answer mappings — not the generators themselves (covered by their own
// suites). The mocks must provide every runtime export the CLI imports.
// The CLI builds a generatorMap from the generators array and calls generator.run().
vi.mock('@dxgjs/generators', () => ({
  // generators array is used by the CLI for help text AND for generator lookup
  generators: [mockDatabaseGenerator, mockAuthGenerator] as const,
  databaseGenerator: mockDatabaseGenerator,
  authGenerator: mockAuthGenerator,
  // prepareContext calls this before building the generator context; the
  // mocked return nulls the installer (no PM detected) so contexts stay
  // lightweight — matches the real CLI's "cannot detect" path.
  detectPackageManagerAgent: vi.fn().mockResolvedValue(null),
}));

// A stand-in for Clack's internal cancel symbol. vi.mock factories are
// hoisted above imports, so the symbol must live at module scope for the
// isCancel override below to see it.
const CANCEL_STANDIN = Symbol('clack:cancel');

// In the cancellation test the CLI's isCancel(error) branch must run
// exactly as it does for a genuine Clack Ctrl+C; the rest of
// @dxgjs/prompts keeps its real implementation.
vi.mock('@dxgjs/prompts', async importOriginal => {
  const actual = await importOriginal<typeof import('@dxgjs/prompts')>();
  return {
    ...actual,
    isCancel: (value: unknown) => value === CANCEL_STANDIN,
  };
});

import { databaseGenerator } from '@dxgjs/generators';
import { createProgram } from '../src/index';

/**
 * Builds the program with process.exit disabled: exitOverride() converts
 * Commander's exits into thrown errors, so parse failures surface as
 * rejections instead of killing the vitest worker. The override must be set
 * on every subcommand too — Commander stores the callback per instance, so
 * an error raised inside `add` would otherwise fall through to the real
 * process.exit. Recursively applies to all nested subcommands.
 */
function makeProgram(): Command {
  const program = createProgram();
  function applyExitOverride(cmd: Command) {
    cmd.exitOverride();
    for (const sub of cmd.commands) {
      applyExitOverride(sub);
    }
  }
  applyExitOverride(program);
  return program;
}

/**
 * Parses argv against the real program and waits for the action to settle.
 * parseAsync (unlike parse) awaits async action handlers, which is what the
 * dxg commands use.
 */
async function runCli(argv: string[]): Promise<Command> {
  const program = makeProgram();
  await program.parseAsync(['node', 'dxg', ...argv]);
  return program;
}

/**
 * Expects Commander to reject argv with an error whose message contains the
 * given fragment.
 */
async function expectCommanderError(argv: string[], fragment: string) {
  const program = makeProgram();
  await expect(program.parseAsync(['node', 'dxg', ...argv])).rejects.toThrow(
    expect.objectContaining({ message: expect.stringContaining(fragment) })
  );
}

afterEach(() => {
  // Restore the console spies, then reset generator mock call history so
  // each test asserts on its own invocation only.
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('root command (dxg without subcommand shows help/error)', () => {
  test('dxg without arguments shows help (no default action)', async () => {
    const program = makeProgram();
    const helpOutput = program.helpInformation();
    expect(helpOutput).toContain('dxg');
    expect(helpOutput).toContain('add');
  });

  test('unknown global option is rejected', async () => {
    await expectCommanderError(['--unknown-option'], "unknown option '--unknown-option'");
  });
});

describe('add command (dxg add <generator>)', () => {
  test('--dry-run AFTER the subcommand activates dry run', async () => {
    await runCli(['add', 'db', '--dry-run']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [answers, context] = calls[0];
    expect(answers.dryRun).toBe(true);
    expect(context.dryRun).toBe(true);
  });

  test('--dry-run BEFORE the subcommand activates dry run too', async () => {
    await runCli(['--dry-run', 'add', 'db']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [answers, context] = calls[0];
    expect(answers.dryRun).toBe(true);
    expect(context.dryRun).toBe(true);
  });

  test('--non-interactive AFTER the subcommand reaches the generator context', async () => {
    await runCli(['add', 'db', '--non-interactive']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [, context] = calls[0];
    expect(context.nonInteractive).toBe(true);
  });

  test('--non-interactive BEFORE the subcommand reaches the generator context too', async () => {
    await runCli(['--non-interactive', 'add', 'db']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [, context] = calls[0];
    expect(context.nonInteractive).toBe(true);
  });

  test('--force AFTER the subcommand reaches the generator context', async () => {
    await runCli(['add', 'db', '--force']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [, context] = calls[0];
    expect(context.force).toBe(true);
  });

  test('--provider is forwarded as a plain answer', async () => {
    await runCli(['add', 'db', '--provider', 'postgresql']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [answers] = calls[0];
    expect(answers.provider).toBe('postgresql');
  });

  test('add db dispatches to the database generator', async () => {
    await runCli(['add', 'db', '--provider', 'sqlite']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [answers] = calls[0];
    expect(answers.provider).toBe('sqlite');
  });

  test('add database (alias) dispatches to the same database generator', async () => {
    await runCli(['add', 'database', '--provider', 'sqlite']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [answers] = calls[0];
    expect(answers.provider).toBe('sqlite');
  });

  test('both db and database trigger the exact same action', async () => {
    // Run with "db"
    await runCli(['add', 'db', '--provider', 'postgresql', '--dry-run']);
    const callsDb = vi.mocked(databaseGenerator.run).mock.calls;
    expect(callsDb).toHaveLength(1);
    const [answersDb] = callsDb[0];

    // Reset mock
    vi.clearAllMocks();

    // Run with "database" (alias)
    await runCli(['add', 'database', '--provider', 'postgresql', '--dry-run']);
    const callsDatabase = vi.mocked(databaseGenerator.run).mock.calls;
    expect(callsDatabase).toHaveLength(1);
    const [answersDatabase] = callsDatabase[0];

    // Both should produce identical answers
    expect(answersDatabase.provider).toBe(answersDb.provider);
    expect(answersDatabase.dryRun).toBe(answersDb.dryRun);
  });

  test('a positional directory argument after the subcommand is rejected', async () => {
    // With subcommands, extra arguments go to the subcommand, not the parent
    await expectCommanderError(['add', 'db', 'some-project'], "too many arguments for 'db'");
  });

  test('unknown generator falls back to parent action with ValidationError', async () => {
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => {});
    const before = process.exitCode;
    try {
      // Unknown "generator" falls back to parent add command action
      // which throws ValidationError "Unknown generator: nope"
      await runCli(['add', 'nope']);

      const output = stdoutSpy.mock.calls.map(c => c[0] as string).join('');
      const stripped = stripAnsi(output);

      // Le corps du panneau ne doit PAS répéter le préfixe "Error " (le titre du panneau suffit)
      expect(stripped).not.toContain('Error [DXG_ERR_VALIDATION]:');
      // Le code d'erreur et le message doivent être présents
      expect(stripped).toContain('[DXG_ERR_VALIDATION]: Unknown generator: nope');
      // L'outro doit résumer l'opération, pas répéter le message d'erreur
      // (générateur inconnu → message générique, pas "Auth" par défaut)
      expect(stripped).toContain('setup failed');

      // The failed run must not dispatch to any generator
      expect(vi.mocked(databaseGenerator.run).mock.calls).toHaveLength(0);
    } finally {
      process.exitCode = before;
    }
  });

  test('unknown generator sets the process exit code', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const before = process.exitCode;
    try {
      await runCli(['add', 'nope']);
    } finally {
      expect(process.exitCode).toBe(1);
      process.exitCode = before;
    }
  });

  test('cancellation (Clack cancel symbol) exits cleanly without error output', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // mockImplementationOnce (not mockImplementation): clearAllMocks resets
    // call history, not implementations — once keeps the override scoped to
    // this test's single invocation.
    vi.mocked(databaseGenerator.run).mockImplementationOnce(async () => {
      throw CANCEL_STANDIN;
    });

    const before = process.exitCode;
    try {
      await runCli(['add', 'db']);

      // isCancel(CANCEL_STANDIN) is true (see the module-level mock): the
      // CLI must treat it as a clean user exit — no error print, no failure
      // exit code.
      expect(errorSpy).not.toHaveBeenCalled();
      expect(process.exitCode).not.toBe(1);
    } finally {
      process.exitCode = before;
    }
  });

  test('--orm flag is forwarded as a plain answer', async () => {
    await runCli(['add', 'db', '--orm', 'prisma']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [answers] = calls[0];
    expect(answers.orm).toBe('prisma');
  });

  test('--orm flag with drizzle value is forwarded', async () => {
    await runCli(['add', 'db', '--orm', 'drizzle']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [answers] = calls[0];
    expect(answers.orm).toBe('drizzle');
  });

  test('--orm flag works with database alias too', async () => {
    await runCli(['add', 'database', '--orm', 'prisma']);

    const calls = vi.mocked(databaseGenerator.run).mock.calls;
    expect(calls).toHaveLength(1);
    const [answers] = calls[0];
    expect(answers.orm).toBe('prisma');
  });
});

describe('add command — framework validation', () => {
  const originalCwd = process.cwd();
  let tmpDir: string;

  async function createTempDir(
    dirs: string[] = [],
    files: Record<string, string> = {}
  ): Promise<string> {
    const { mkdtemp } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { mkdir, writeFile } = await import('node:fs/promises');
    const dir = await mkdtemp(`${tmpdir()}/dxg-cli-test-`);
    for (const d of dirs) {
      await mkdir(`${dir}/${d}`, { recursive: true });
    }
    for (const [file, content] of Object.entries(files)) {
      await writeFile(`${dir}/${file}`, content);
    }
    return dir;
  }

  afterEach(async () => {
    process.chdir(originalCwd);
    if (tmpDir) {
      const { rm } = await import('node:fs/promises');
      await rm(tmpDir, { recursive: true, force: true });
    }
    vi.restoreAllMocks();
  });

  test('blocks Pages Router (pages/) with ValidationError and no bug report link', async () => {
    tmpDir = await createTempDir(['pages'], {
      'pages/index.tsx': 'export default function() { return <div>Hi</div>; }',
      'package.json': JSON.stringify(
        { name: 'test', private: true, dependencies: { next: '^15.0.0' } },
        null,
        2
      ),
    });
    process.chdir(tmpDir);

    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => {});

    const before = process.exitCode;
    try {
      await runCli([
        'add',
        'db',
        '--dry-run',
        '--non-interactive',
        '--orm',
        'prisma',
        '--provider',
        'sqlite',
      ]);
      expect(process.exitCode).toBe(1);
    } catch {
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = before;
    }

    const output = stdoutSpy.mock.calls.map(c => c[0] as string).join('');
    // Strip box-drawing characters and collapse whitespace so multi-line panel
    // text can be matched as a single substring
    const stripped = stripAnsi(output)
      .replace(/[│├└┌─╮╯┘]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    expect(stripped).toContain('DXG_ERR_VALIDATION');
    expect(stripped).toContain('Found pages/ directory with no app/ directory');
    expect(stripped).toContain('Create or migrate to the App Router to use dxg');
    expect(stripped).not.toContain('github.com/dxgjs/dxg/issues');
  });

  test('blocks Pages Router (src/pages/) with ValidationError', async () => {
    tmpDir = await createTempDir(['src/pages'], {
      'src/pages/index.tsx': 'export default function() { return <div>Hi</div>; }',
      'package.json': JSON.stringify(
        { name: 'test', private: true, dependencies: { next: '^15.0.0' } },
        null,
        2
      ),
    });
    process.chdir(tmpDir);

    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => {});

    const before = process.exitCode;
    try {
      await runCli([
        'add',
        'db',
        '--dry-run',
        '--non-interactive',
        '--orm',
        'prisma',
        '--provider',
        'sqlite',
      ]);
      expect(process.exitCode).toBe(1);
    } catch {
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = before;
    }

    const output = stdoutSpy.mock.calls.map(c => c[0] as string).join('');
    const stripped = stripAnsi(output);
    expect(stripped).toContain('DXG_ERR_VALIDATION');
    expect(stripped).toContain('Found src/pages/ directory with no app/ directory');
  });

  test('warns for Vite but allows execution', async () => {
    tmpDir = await createTempDir([], {
      'vite.config.ts': 'export default {};',
      'package.json': JSON.stringify(
        { name: 'test', private: true, dependencies: { vite: '^5.0.0' } },
        null,
        2
      ),
    });
    process.chdir(tmpDir);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const before = process.exitCode;
    try {
      await runCli([
        'add',
        'db',
        '--dry-run',
        '--non-interactive',
        '--orm',
        'prisma',
        '--provider',
        'sqlite',
      ]);
    } catch {
      // May throw due to missing dependencies in test env, but framework validation should pass
    } finally {
      process.exitCode = before;
    }

    expect(warnSpy).toHaveBeenCalled();
    const warnOutput = warnSpy.mock.calls.join('\n');
    expect(warnOutput).toContain(
      'DXG targets Next.js App Router projects. Vite was detected: DXG may not behave as expected.'
    );
  });

  test('warns for Astro but allows execution', async () => {
    tmpDir = await createTempDir([], {
      'astro.config.mjs': 'export default {};',
      'package.json': JSON.stringify(
        { name: 'test', private: true, dependencies: { astro: '^5.0.0' } },
        null,
        2
      ),
    });
    process.chdir(tmpDir);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const before = process.exitCode;
    try {
      await runCli([
        'add',
        'db',
        '--dry-run',
        '--non-interactive',
        '--orm',
        'prisma',
        '--provider',
        'sqlite',
      ]);
    } catch {
      // Ignore
    } finally {
      process.exitCode = before;
    }

    expect(warnSpy).toHaveBeenCalled();
    const warnOutput = warnSpy.mock.calls.join('\n');
    expect(warnOutput).toContain('Astro was detected');
  });

  test('no warning for Next.js App Router', async () => {
    tmpDir = await createTempDir(['app'], {
      'app/page.tsx': 'export default function() { return <div>Hi</div>; }',
      'package.json': JSON.stringify(
        { name: 'test', private: true, dependencies: { next: '^15.0.0' } },
        null,
        2
      ),
    });
    process.chdir(tmpDir);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const before = process.exitCode;
    try {
      await runCli([
        'add',
        'db',
        '--dry-run',
        '--non-interactive',
        '--orm',
        'prisma',
        '--provider',
        'sqlite',
      ]);
    } catch {
      // Ignore
    } finally {
      process.exitCode = before;
    }

    expect(warnSpy).not.toHaveBeenCalled();
  });

  test('no warning for unknown framework (no framework detected)', async () => {
    tmpDir = await createTempDir([], {
      'package.json': JSON.stringify({ name: 'test', private: true, dependencies: {} }, null, 2),
    });
    process.chdir(tmpDir);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const before = process.exitCode;
    try {
      await runCli([
        'add',
        'db',
        '--dry-run',
        '--non-interactive',
        '--orm',
        'prisma',
        '--provider',
        'sqlite',
      ]);
    } catch {
      // Ignore
    } finally {
      process.exitCode = before;
    }

    expect(warnSpy).not.toHaveBeenCalled();
  });
});
