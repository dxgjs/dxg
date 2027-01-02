
import type { AuthInspection } from "./auth-meta";
import type { PrismaState } from "@dxgjs/database-meta";
import type { AuthState } from "./detect-auth-state";

export type { AuthInspection } from "./auth-meta";

/**
 * Detection data returned by the detect phase.
 * Carries auth state, Prisma state, inspection, and conflict info.
 */
export interface AuthDetectionData {
  authState: AuthState;
  prismaState: PrismaState;
  inspection: AuthInspection;
}

// AuthAnswers: User-provided answers from prompts
export interface AuthAnswers extends Record<string, unknown> {
  enableEmailPassword: boolean;
  enableEmailVerification: boolean;
  socialProviders: string[];
  plugins: string[];
  emailProvider: string;
  addMiddleware: boolean;
  authHelperPath: string;
  authClientPath: string;
  emailDir: string;
  authScripts: "recommended" | "customize" | "skip";
  installAuthSkills: boolean;
}

// Backwards-compatible accessors for code that still uses old field names
export function getOAuthProviders(answers: AuthAnswers): string[] {
  return answers.socialProviders;
}

export function getWith2FA(answers: AuthAnswers): boolean {
  return answers.plugins.includes("twoFactor");
}

export function getWithEmailVerification(answers: AuthAnswers): boolean {
  return answers.enableEmailVerification;
}

export function getWithOrganization(answers: AuthAnswers): boolean {
  return answers.plugins.includes("organization");
}

// AuthPlan: Complete plan returned by planAuth
export interface AuthPlan {
  dependencyPlan: {
    dependencies: string[];
    devDependencies: string[];
    buildApprovals: string[];
  };
  filePlan: FilePlanEntry[];
  schemaPlan: SchemaPlan;
  envPlan: EnvPlan;
  scriptPlan: ScriptPlan;
  verificationPlan: VerificationPlan;
}

export interface FilePlanEntry {
  path: string;
  template: string;
  action: "create" | "update" | "skip" | "conflict";
  reason: string;
}

export interface SchemaPlan {
  action: "merged" | "generated" | "appended" | "skipped";
  mergedSchema?: string;
  addedModels: string[];
  updatedModels: string[];
  preservedModels: string[];
  warnings: string[];
}

export interface EnvPlan {
  action: "created" | "written" | "appended" | "preserved" | "skipped";
  varsToAdd: Record<string, string>;
  varsToUpdate: Record<string, string>;
  warnings: string[];
}

export interface ScriptPlan {
  scriptsToAdd: Record<string, string>;
}

export interface VerificationPlan {
  filesToVerify: string[];
  commandsToRun: string[];
}

// AuthExecResult: Result returned by executeAuth
export interface AuthExecResult {
  installedDeps: string[];
  skippedDeps: string[];
  createdFiles: string[];
  updatedFiles: string[];
  skippedFiles: string[];
  conflictFiles: string[];
  schemaAction: "merged" | "generated" | "appended" | "skipped";
  envAction: "created" | "written" | "appended" | "preserved" | "skipped";
  scriptsAdded: string[];
  commandsRun: string[];
  errors: string[];
  packageManager?: string;
  /** Dry-run only: describes what would be executed without actually running */
  wouldRun?: string[];
}

// AuthSummaryData: Data passed to summarizeAuth
export interface AuthSummaryData {
  detectedProvider: string | null;
  requestedProviders: string[];
  with2FA: boolean;
  withEmailVerification: boolean;
  emailProvider: string;
  withOrganization: boolean;
  execResult: AuthExecResult;
  inspection: AuthInspection;
  dryRun: boolean;
  schemaPlan: AuthPlan["schemaPlan"];
  envPlan: AuthPlan["envPlan"];
  /** Prisma database state (for showing database prerequisite in summary) */
  prismaState?: PrismaState;
  /** Whether running in non-interactive mode (suppresses intro) */
  nonInteractive?: boolean;
  /** CLI answers passed to the generator (for dry-run summary details) */
  executionAnswers?: AuthAnswers;
}