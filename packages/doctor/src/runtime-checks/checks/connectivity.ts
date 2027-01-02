/**
 * Database connectivity runtime check.
 * Tests actual database connection using Prisma CLI.
 */

import type { RuntimeCheckContext, RuntimeCheckResult } from '../types';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { executeCommand, resolvePackageManagerCommand } from '@dxgjs/fs';

/** Mask sensitive parts of a database URL for logging */
function maskDatabaseUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) {
      u.password = '***';
    }
    return u.toString();
  } catch {
    // If URL parsing fails, mask everything after the scheme
    const colonIndex = url.indexOf('://');
    if (colonIndex !== -1) {
      return url.slice(0, colonIndex + 3) + '***';
    }
    return '***';
  }
}

/** Check if a database URL is file-based (SQLite) */
function isFileBasedDatabase(url: string): boolean {
  return url.startsWith('file:') || url.startsWith('sqlite:');
}

/** Extract DATABASE_URL from .env file */
function extractDatabaseUrlFromEnv(envPath: string): string | null {
  if (!existsSync(envPath)) return null;

  const content = readFileSync(envPath, 'utf-8');
  const lines = content.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('DATABASE_URL') && trimmed.includes('=')) {
      const value = trimmed.split('=')[1]?.trim();
      if (value) {
        // Remove surrounding quotes if present
        return value.replace(/^["']|["']$/g, '');
      }
    }
  }

  return null;
}

/** Extract DATABASE_URL from environment variables */
function extractDatabaseUrlFromEnvVars(): string | null {
  return process.env.DATABASE_URL ?? null;
}

/** Main connectivity check function */
export async function checkConnectivity(
  ctx: RuntimeCheckContext
): Promise<RuntimeCheckResult | RuntimeCheckResult[]> {
  // Check if DATABASE_URL is available
  let databaseUrl: string | null = ctx.databaseUrl || null;

  // Fallback: try to read from .env if not provided in context
  if (!databaseUrl) {
    const envPath = join(ctx.cwd, '.env');
    databaseUrl = extractDatabaseUrlFromEnv(envPath);
  }

  // Fallback: try environment variable
  if (!databaseUrl) {
    databaseUrl = extractDatabaseUrlFromEnvVars();
  }

  if (!databaseUrl) {
    return {
      id: 'database:connectivity',
      name: 'Database connectivity',
      category: 'database',
      severity: 'info',
      message: 'Skipped — DATABASE_URL not configured',
      detail: 'Set DATABASE_URL in .env or environment to enable connectivity check',
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Skip file-based databases (SQLite)
  if (isFileBasedDatabase(databaseUrl)) {
    return {
      id: 'database:connectivity',
      name: 'Database connectivity',
      category: 'database',
      severity: 'info',
      message: 'Skipped — file-based database (SQLite)',
      detail: 'Connectivity check only for server databases (PostgreSQL, MySQL, SQL Server, etc.)',
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Use timeout from context or default
  const timeout = ctx.options.doctorTimeout ?? 30000;

  // Resolve the correct package manager command for executing Prisma
  const execResult = resolvePackageManagerCommand(ctx.packageManager, 'execute', [
    'prisma',
    'db',
    'execute',
    '--stdin',
  ]);

  try {
    // Use Prisma CLI to test connectivity with a simple query
    // We use `prisma db execute --stdin` with a simple SELECT 1
    const result = await executeCommand(execResult.command, execResult.args, {
      cwd: ctx.cwd,
      timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
      input: 'SELECT 1;',
      killDescendants: true,
    });

    if (result.exitCode === 0) {
      return {
        id: 'database:connectivity',
        name: 'Database connectivity',
        category: 'database',
        severity: 'ok',
        message: 'Database connection established successfully',
        detail: `Connected to ${maskDatabaseUrl(databaseUrl)}`,
        fixable: false,
        requiresLiveDatabase: true,
      };
    }

    return {
      id: 'database:connectivity',
      name: 'Database connectivity',
      category: 'database',
      severity: 'error',
      message: 'Database connection failed',
      detail:
        typeof result.stderr === 'string'
          ? result.stderr.trim()
          : 'An unknown database connection error occurred.',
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
        id: 'database:connectivity',
        name: 'Database connectivity',
        category: 'database',
        severity: 'error',
        message: 'Connection failed: timeout',
        detail: `The database did not respond within ${timeout}ms. Ensure your instance is running and reachable.`,
        fixable: false,
        requiresLiveDatabase: true,
      };
    }

    // Handle other execution failures (wrong credentials, network down, etc.)
    return {
      id: 'database:connectivity',
      name: 'Database connectivity',
      category: 'database',
      severity: 'error',
      message: 'Database connection failed',
      detail: execaError.message || 'An unknown database connection error occurred.',
      fixable: false,
      requiresLiveDatabase: true,
    };
  }
}

/** Register the connectivity check */
export async function registerConnectivityCheck(): Promise<void> {
  const { registerRuntimeCheck } = await import('../registry');

  registerRuntimeCheck('database:connectivity', checkConnectivity, 'database', {
    defaultRun: true,
    requiresLiveDatabase: true,
    timeout: 30000,
  });
}
