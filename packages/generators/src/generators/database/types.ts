import type { PlanDatabaseResult } from './plan';

/**
 * DatabaseAnswers: User-provided answers from prompts or CLI flags.
 */
export interface DatabaseAnswers {
  orm?: 'prisma' | 'drizzle';
  provider?: string;
  databaseUrl?: string;
  configureDatabaseUrl?: boolean;
  installPrismaSkills?: boolean;
  databaseScripts?: 'recommended' | 'customize' | 'skip' | string[];
  helperPath?: string;
  [key: string]: unknown;
}

/**
 * DatabasePlan: Complete plan returned by planDatabase.
 * This is an alias for PlanDatabaseResult for clarity in the generator config.
 */
export type DatabasePlan = PlanDatabaseResult;

/**
 * DatabaseExecResult: Result returned by executeDatabase.
 */
export interface DatabaseExecResult {
  created: string[];
  updated: string[];
  skipped: string[];
  conflicts: { path: string; existsAs: 'file' | 'directory' }[];
  wouldRun: string[];
  warnings: string[];
}

/**
 * DatabaseDetectionData: Data returned by the detect phase.
 */
export interface DatabaseDetectionData {
  prismaState: Awaited<ReturnType<typeof import('./detect-prisma-state').detectPrismaState>>;
  orm: 'prisma' | 'drizzle';
}

/**
 * Type helper to extract the exec result type from executeDatabase.
 */
export type DatabaseExecResultType = Awaited<
  ReturnType<typeof import('./execute').executeDatabase>
>;
