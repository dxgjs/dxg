// packages/generators/src/generators/auth/types.ts
// Type definitions for auth generator
// Importers/callers: plan.ts (uses AuthPlan, SchemaPlan, EnvPlan, ScriptPlan, VerificationPlan), execute.ts (uses AuthExecResult), verify.ts (uses AuthPlan), summarize.ts (uses AuthSummaryData), auth-generator.ts (uses AuthAnswers, AuthPlan)
// Affected API: AuthAnswers, AuthPlan, FilePlanEntry, SchemaPlan, EnvPlan, ScriptPlan, VerificationPlan, AuthExecResult, AuthSummaryData
// Data schemas: All type definitions for auth generator
// User instruction: Mechanical split of auth/index.ts

import type { AuthInspection } from "./auth-meta";
import type { PrismaState } from "@dxgjs/database-meta";

// AuthAnswers: User-provided answers from prompts
export interface AuthAnswers {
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