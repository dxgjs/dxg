/**
 * Schema drift detection runtime check.
 * Detects drift between database schema and Prisma schema using prisma db pull.
 */

import type { RuntimeCheckContext, RuntimeCheckResult } from '../types';
import { existsSync, readFileSync } from 'fs';
import { executeCommand, resolvePackageManagerCommand } from '@dxgjs/fs';

/** Main drift detection check function */
export async function checkDriftDetection(
  ctx: RuntimeCheckContext
): Promise<RuntimeCheckResult | RuntimeCheckResult[]> {
  // Check if Prisma schema exists
  const schemaPath = ctx.prismaSchemaPath;
  if (!schemaPath || !existsSync(schemaPath)) {
    return {
      id: 'database:drift-detection',
      name: 'Schema drift detection',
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
      id: 'database:drift-detection',
      name: 'Schema drift detection',
      category: 'database',
      severity: 'info',
      message: 'Skipped — DATABASE_URL not configured',
      detail: 'Set DATABASE_URL in .env or environment to enable drift detection',
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Skip file-based databases (SQLite)
  if (ctx.databaseUrl.startsWith('file:') || ctx.databaseUrl.startsWith('sqlite:')) {
    return {
      id: 'database:drift-detection',
      name: 'Schema drift detection',
      category: 'database',
      severity: 'info',
      message: 'Skipped — file-based database (SQLite)',
      detail: 'Drift detection only for server databases (PostgreSQL, MySQL, SQL Server, etc.)',
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  const timeout = ctx.options.doctorTimeout ?? 30000;
  const execResult = resolvePackageManagerCommand(ctx.packageManager, 'execute', [
    'prisma',
    'db',
    'pull',
    '--print',
  ]);

  try {
    // Use prisma db pull --print to detect drift without modifying schema
    const result = await executeCommand(execResult.command, execResult.args, {
      cwd: ctx.cwd,
      timeout,
      stdio: ['ignore', 'pipe', 'pipe'],
      killDescendants: true,
    });

    const output = typeof result.stdout === 'string' ? result.stdout : '';
    const stderr = typeof result.stderr === 'string' ? result.stderr : '';

    // If db pull succeeds and shows changes, there's drift
    if (result.exitCode === 0) {
      // Check if output contains schema changes (indicating drift)
      const hasDrift =
        output.trim().length > 0 &&
        (output.includes('model ') || output.includes('enum ') || output.includes('datasource'));

      if (hasDrift) {
        // Compare with current schema to confirm drift
        const currentSchema = readFileSync(schemaPath, 'utf-8');
        const normalizedCurrent = normalizeSchema(currentSchema);
        const normalizedPulled = normalizeSchema(output);

        if (normalizedCurrent !== normalizedPulled) {
          return {
            id: 'database:drift-detection',
            name: 'Schema drift detection',
            category: 'database',
            severity: 'warn',
            message: 'Schema drift detected',
            detail:
              "Database schema differs from Prisma schema. Run 'pnpm prisma db pull' to update schema or 'pnpm prisma migrate dev' to create migration.",
            fixable: true,
            requiresLiveDatabase: true,
            fix: async () => {
              const execResultFix = resolvePackageManagerCommand(ctx.packageManager, 'execute', [
                'prisma',
                'db',
                'pull',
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
      }

      return {
        id: 'database:drift-detection',
        name: 'Schema drift detection',
        category: 'database',
        severity: 'ok',
        message: 'No schema drift detected',
        detail: 'Database schema matches Prisma schema',
        fixable: false,
        requiresLiveDatabase: true,
      };
    }

    // If command failed, check error
    return {
      id: 'database:drift-detection',
      name: 'Schema drift detection',
      category: 'database',
      severity: 'error',
      message: 'Drift detection failed',
      detail: stderr.trim() || output.trim() || 'Could not connect to database',
      fixable: false,
      requiresLiveDatabase: true,
    };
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
      return {
        id: 'database:drift-detection',
        name: 'Schema drift detection',
        category: 'database',
        severity: 'error',
        message: 'Drift detection timed out',
        detail: `Prisma db pull did not complete within ${timeout}ms`,
        fixable: false,
        requiresLiveDatabase: true,
      };
    }

    // Handle other execution failures
    return {
      id: 'database:drift-detection',
      name: 'Schema drift detection',
      category: 'database',
      severity: 'error',
      message: 'Drift detection failed',
      detail: execaError.message || 'An unknown error occurred during drift detection.',
      fixable: false,
      requiresLiveDatabase: true,
    };
  }
}

/** Normalize schema for comparison (remove whitespace, comments) */
function normalizeSchema(schema: string): string {
  return schema
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('//') && !line.startsWith('/*'))
    .join('\n');
}

/** Register the drift detection check */
export async function registerDriftDetectionCheck(): Promise<void> {
  const { registerRuntimeCheck } = await import('../registry');

  registerRuntimeCheck('database:drift-detection', checkDriftDetection, 'database', {
    defaultRun: true,
    requiresLiveDatabase: true,
    timeout: 30000,
  });
}
