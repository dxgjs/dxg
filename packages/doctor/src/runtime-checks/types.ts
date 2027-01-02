/**
 * Runtime check types for dxg doctor.
 * Extends the base check system with database connectivity and runtime validation.
 */

import type { DoctorCategory, DoctorCheckResult, FSInterface } from '../types';

/** Runtime check category - extends base categories */
export type RuntimeDoctorCategory = DoctorCategory | 'database';

/** Result of a runtime check */
export interface RuntimeCheckResult extends DoctorCheckResult {
  /** Whether this check requires a live database connection */
  requiresLiveDatabase: boolean;
  /** Timeout in milliseconds for this check (default: 30000) */
  timeout?: number;
}

/** Context specific to runtime checks */
export interface RuntimeCheckContext {
  /** Current working directory (project root) */
  cwd: string;
  /** Resolved DATABASE_URL from .env or environment */
  databaseUrl: string;
  /** Path to prisma/schema.prisma */
  prismaSchemaPath: string;
  /** Path to generated Prisma Client */
  prismaClientPath: string;
  /** Detected package manager */
  packageManager: 'npm' | 'pnpm' | 'yarn' | 'bun';
  /** FS abstraction for file operations */
  fs: FSInterface;
  /** CLI options */
  options: RuntimeCliOptions;
  /** Whether this is a dry run */
  dryRun: boolean;
  /** Whether running in non-interactive mode */
  nonInteractive: boolean;
}

/** Extended CLI options for runtime checks */
export interface RuntimeCliOptions {
  /** Categories to run (default: all) */
  category?: RuntimeDoctorCategory[];
  /** Output as JSON */
  json?: boolean;
  /** Attempt to fix issues automatically */
  fix?: boolean;
  /** Skip confirmation prompts for fixes */
  yes?: boolean;
  /** Dry run — show what would be fixed without applying */
  dryRun?: boolean;
  /** Exit with code 1 if any check fails (for CI) */
  checkOnly?: boolean;
  /** With --check-only, also exit with code 1 on warnings */
  strict?: boolean;
  /** Non-interactive mode */
  nonInteractive?: boolean;
  /** Force mode */
  force?: boolean;
  /** Run only runtime checks (skip static checks) */
  runtimeOnly?: boolean;
  /** Skip runtime checks (run only static checks) */
  noRuntime?: boolean;
  /** Global timeout for runtime checks in milliseconds */
  doctorTimeout?: number;
  /** Verbose output for debugging */
  verbose?: boolean;
}

/** Function signature for a runtime check */
export type RuntimeCheck = (
  ctx: RuntimeCheckContext
) => Promise<RuntimeCheckResult | RuntimeCheckResult[]>;

/** Registry entry for a runtime check */
export interface RuntimeCheckRegistryEntry {
  /** Unique identifier for this check (e.g., "database:connectivity") */
  id: string;
  /** Human-readable name */
  name: string;
  /** The check function */
  check: RuntimeCheck;
  /** Category this check belongs to */
  category: RuntimeDoctorCategory;
  /** Whether this check runs by default (can be overridden by --category) */
  default?: boolean;
  /** Whether this check requires a live database */
  requiresLiveDatabase: boolean;
  /** Default timeout in milliseconds */
  timeout?: number;
}

/** Aggregated results from runtime checks */
export interface RuntimeDoctorReport {
  /** All check results, grouped by category */
  results: Record<RuntimeDoctorCategory, RuntimeCheckResult[]>;
  /** Summary counts */
  summary: {
    ok: number;
    info: number;
    warn: number;
    error: number;
    fixable: number;
    skipped: number;
  };
  /** Whether any errors were found */
  hasErrors: boolean;
  /** Whether any warnings were found */
  hasWarnings: boolean;
  /** Whether any fixes are available */
  hasFixes: boolean;
  /** Whether any checks were skipped */
  hasSkipped: boolean;
}

/** Exit codes for runtime checks */
export const RuntimeDoctorExitCode = {
  OK: 0,
  ISSUES_FOUND: 1,
  INVALID_USAGE: 2,
  RUNTIME_ERROR: 3,
} as const;

export type RuntimeDoctorExitCode =
  (typeof RuntimeDoctorExitCode)[keyof typeof RuntimeDoctorExitCode];
