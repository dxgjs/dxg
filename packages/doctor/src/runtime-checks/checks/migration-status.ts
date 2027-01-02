/**
 * Migration status runtime check.
 * Checks if Prisma migrations are up to date with the database.
 */

import type { RuntimeCheckContext, RuntimeCheckResult } from '../types';
import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { executeCommand, resolvePackageManagerCommand } from '@dxgjs/fs';

/** Find Prisma migrations directory */
function findMigrationsDir(schemaPath: string): string | null {
  const schemaDir = dirname(schemaPath);
  const migrationsDir = join(schemaDir, 'migrations');
  if (existsSync(migrationsDir)) return migrationsDir;
  return null;
}

/** Get migration status from prisma migrate status */
async function getMigrationStatus(
  ctx: RuntimeCheckContext,
  execResult: { command: string; args: string[] }
): Promise<{ hasPending: boolean; pendingCount: number; output: string }> {
  const timeout = ctx.options.doctorTimeout ?? 30000;

  try {
    const result = await executeCommand(execResult.command, execResult.args, {
      cwd: ctx.cwd,
      timeout,
      stdio: ['ignore', 'pipe', 'pipe'],
      killDescendants: true,
    });

    const output = typeof result.stdout === 'string' ? result.stdout : '';
    const hasPending = output.includes('Pending') || output.includes('pending');

    // Count pending migrations
    const pendingMatch = output.match(/(\d+)\s+pending/i);
    const pendingCount = pendingMatch ? parseInt(pendingMatch[1], 10) : hasPending ? 1 : 0;

    return { hasPending, pendingCount, output };
  } catch (error) {
    const execaError = error as Error & {
      code?: string;
      timedOut?: boolean;
      exitCode?: number;
      stdout?: string;
      stderr?: string;
    };

    // Handle explicit timeout
    if (execaError.code === 'ETIMEDOUT' || execaError.timedOut) {
      throw new Error(`Migration status check timed out after ${timeout}ms`, {
        cause: error,
      });
    }

    // If command fails (e.g., no database), treat as unknown
    throw new Error(execaError.message || 'Migration status check failed', {
      cause: error,
    });
  }
}

/** Main migration status check function */
export async function checkMigrationStatus(
  ctx: RuntimeCheckContext
): Promise<RuntimeCheckResult | RuntimeCheckResult[]> {
  // Check if Prisma schema exists
  const schemaPath = ctx.prismaSchemaPath;
  if (!schemaPath || !existsSync(schemaPath)) {
    return {
      id: 'database:migration-status',
      name: 'Migration status',
      category: 'database',
      severity: 'info',
      message: 'Skipped — no Prisma schema found',
      detail: 'Run dxg add db to set up Prisma',
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Check if DATABASE_URL is configured
  if (!ctx.databaseUrl) {
    return {
      id: 'database:migration-status',
      name: 'Migration status',
      category: 'database',
      severity: 'info',
      message: 'Skipped — DATABASE_URL not configured',
      detail: 'Set DATABASE_URL in .env or environment to enable migration status check',
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Skip file-based databases (SQLite)
  if (ctx.databaseUrl.startsWith('file:') || ctx.databaseUrl.startsWith('sqlite:')) {
    return {
      id: 'database:migration-status',
      name: 'Migration status',
      category: 'database',
      severity: 'info',
      message: 'Skipped — file-based database (SQLite)',
      detail:
        'Migration status check only for server databases (PostgreSQL, MySQL, SQL Server, etc.)',
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Check if migrations directory exists
  const migrationsDir = findMigrationsDir(schemaPath);
  if (!migrationsDir) {
    return {
      id: 'database:migration-status',
      name: 'Migration status',
      category: 'database',
      severity: 'warn',
      message: 'No migrations directory found',
      detail: "Run 'pnpm prisma migrate dev' to create initial migration",
      fixable: true,
      requiresLiveDatabase: true,
      fix: async () => {
        const execResult = resolvePackageManagerCommand(ctx.packageManager, 'execute', [
          'prisma',
          'migrate',
          'dev',
          '--name',
          'init',
        ]);
        await executeCommand(execResult.command, execResult.args, {
          cwd: ctx.cwd,
          timeout: ctx.options.doctorTimeout ?? 60000,
          stdio: ['ignore', 'pipe', 'pipe'],
          killDescendants: true,
        });
      },
    };
  }

  // Check migration status
  const execResult = resolvePackageManagerCommand(ctx.packageManager, 'execute', [
    'prisma',
    'migrate',
    'status',
  ]);

  try {
    const { hasPending, pendingCount, output } = await getMigrationStatus(ctx, execResult);

    if (hasPending) {
      return {
        id: 'database:migration-status',
        name: 'Migration status',
        category: 'database',
        severity: 'error',
        message: `${pendingCount} pending migration${pendingCount === 1 ? '' : 's'}`,
        detail: output.trim() || "Run 'pnpm prisma migrate deploy' to apply pending migrations",
        fixable: true,
        requiresLiveDatabase: true,
        fix: async () => {
          const execResultFix = resolvePackageManagerCommand(ctx.packageManager, 'execute', [
            'prisma',
            'migrate',
            'deploy',
          ]);
          await executeCommand(execResultFix.command, execResultFix.args, {
            cwd: ctx.cwd,
            timeout: ctx.options.doctorTimeout ?? 60000,
            stdio: ['ignore', 'pipe', 'pipe'],
            killDescendants: true,
          });
        },
      };
    }

    return {
      id: 'database:migration-status',
      name: 'Migration status',
      category: 'database',
      severity: 'ok',
      message: 'Database migrations are up to date',
      detail: 'No pending migrations',
      fixable: false,
      requiresLiveDatabase: true,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    // If we can't connect to database, return info
    if (errorMessage.includes('timeout') || errorMessage.includes('connection')) {
      return {
        id: 'database:migration-status',
        name: 'Migration status',
        category: 'database',
        severity: 'error',
        message: 'Could not check migration status',
        detail: errorMessage,
        fixable: false,
        requiresLiveDatabase: true,
      };
    }

    // If migrate status fails for other reasons (e.g., no database yet)
    return {
      id: 'database:migration-status',
      name: 'Migration status',
      category: 'database',
      severity: 'warn',
      message: 'Could not determine migration status',
      detail: errorMessage + '. Ensure database exists and is accessible.',
      fixable: false,
      requiresLiveDatabase: true,
    };
  }
}

/** Register the migration status check */
export async function registerMigrationStatusCheck(): Promise<void> {
  const { registerRuntimeCheck } = await import('../registry');

  registerRuntimeCheck('database:migration-status', checkMigrationStatus, 'database', {
    defaultRun: true,
    requiresLiveDatabase: true,
    timeout: 30000,
  });
}
