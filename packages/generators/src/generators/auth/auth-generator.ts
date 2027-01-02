import type { Generator } from '../../types';
import { detectAuthState, getAuthConflictInfo } from './detect-auth-state';
import { inspectAuth } from './inspect';
import { detectPrismaState } from '../database/detect-prisma-state';
import { planAuth } from './plan';
import { executeAuth, assertDatabaseExists } from './execute';
import { verifyAuth } from './verify';
import { summarizeAuth } from './summarize';
import { authPrompts } from './prompts';
import type { AuthAnswers, AuthPlan, AuthExecResult, AuthInspection } from './types';
import type { PrismaState } from '@dxgjs/database-meta';
import {
  DEFAULT_OAUTH_PROVIDERS,
  DEFAULT_EMAIL_PROVIDER,
  AUTH_CONFIG_PATH,
  AUTH_CLIENT_PATH,
  EMAIL_DIR,
} from './auth-meta';
import { validateRelativeTsPath, validateRelativeDirPath } from './validation';
import {
  getOAuthProviders,
  getWith2FA,
  getWithEmailVerification,
  getWithOrganization,
} from './types';
import { defineGenerator, type DetectionResult } from '../../define-generator';

/**
 * Detection data returned by the detect phase.
 * Carries auth state, Prisma state, inspection, and conflict info.
 */
export interface AuthDetectionData {
  authState: Awaited<ReturnType<typeof detectAuthState>>;
  prismaState: PrismaState;
  inspection: AuthInspection;
}

/**
 * Build non-interactive answers from CLI flags.
 * Extracted from the original auth-generator.ts for use by defineGenerator's getPrompts.
 */
export function buildNonInteractiveAnswers(
  cliAnswers: Record<string, unknown>
): Partial<AuthAnswers> {
  const socialProvidersRaw = cliAnswers['social-providers'];
  const socialProviders = Array.isArray(socialProvidersRaw)
    ? socialProvidersRaw
    : ((socialProvidersRaw as string)?.split(',').filter(Boolean) ?? DEFAULT_OAUTH_PROVIDERS);
  const pluginsRaw = cliAnswers.plugins;
  const plugins = Array.isArray(pluginsRaw)
    ? pluginsRaw
    : ((pluginsRaw as string)?.split(',').filter(Boolean) ?? ['twoFactor', 'lastLoginMethod']);

  // Validate CLI-provided paths to prevent path traversal
  const rawHelperPath = (cliAnswers['auth-helper-path'] as string) ?? AUTH_CONFIG_PATH;
  const rawClientPath = (cliAnswers['auth-client-path'] as string) ?? AUTH_CLIENT_PATH;
  const rawEmailDir = (cliAnswers['email-dir'] as string) ?? EMAIL_DIR;

  const validatedHelperPath =
    validateRelativeTsPath(rawHelperPath) === undefined ? rawHelperPath : AUTH_CONFIG_PATH;
  const validatedClientPath =
    validateRelativeTsPath(rawClientPath) === undefined ? rawClientPath : AUTH_CLIENT_PATH;
  const validatedEmailDir =
    validateRelativeDirPath(rawEmailDir) === undefined ? rawEmailDir : EMAIL_DIR;

  return {
    enableEmailPassword:
      cliAnswers['enable-email-password'] === undefined
        ? true
        : Boolean(cliAnswers['enable-email-password']),
    enableEmailVerification:
      cliAnswers['enable-email-verification'] === undefined
        ? true
        : Boolean(cliAnswers['enable-email-verification']),
    socialProviders,
    plugins,
    emailProvider: (cliAnswers['email-provider'] as string) ?? DEFAULT_EMAIL_PROVIDER,
    addMiddleware:
      cliAnswers['add-middleware'] === undefined ? true : Boolean(cliAnswers['add-middleware']),
    authHelperPath: validatedHelperPath,
    authClientPath: validatedClientPath,
    emailDir: validatedEmailDir,
    authScripts:
      (cliAnswers['auth-scripts'] as 'recommended' | 'customize' | 'skip') ?? 'recommended',
    installAuthSkills:
      cliAnswers['install-auth-skills'] === undefined
        ? false
        : Boolean(cliAnswers['install-auth-skills']),
  };
}

/**
 * Check if CLI-provided answers exist (non-interactive mode).
 * Used by getPrompts to conditionally return prompts.
 */
function hasCliAnswers(cliAnswers: Record<string, unknown>): boolean {
  return (
    cliAnswers['social-providers'] !== undefined ||
    cliAnswers.plugins !== undefined ||
    cliAnswers['enable-email-password'] !== undefined ||
    cliAnswers['enable-email-verification'] !== undefined ||
    cliAnswers['email-provider'] !== undefined ||
    cliAnswers['add-middleware'] !== undefined
  );
}

/**
 * Auth generator — refactored to use defineGenerator pipeline.
 *
 * Pipeline: detect → validate → plan → execute → verify → summarize
 * - detect: runs detectAuthState, detectPrismaState, inspectAuth, conflict check
 * - validate: fail-fast assertDatabaseExists
 * - plan: planAuth from plan.ts
 * - execute: executeAuth from execute.ts
 * - verify: verifyAuth from verify.ts
 * - summarize: summarizeAuth from summarize.ts
 * - simulateExecution: dry-run execResult construction
 * - getPrompts: conditional authPrompts based on CLI answers
 */
export const authGenerator: Generator = defineGenerator<
  AuthAnswers,
  AuthPlan,
  AuthExecResult,
  AuthDetectionData
>({
  name: 'auth',
  command: 'auth',
  description: 'Add Better Auth with React Email to Next.js App Router',
  generatorType: 'auth',
  prompts: authPrompts,

  // Dynamic prompt resolution: return prompts only for interactive mode
  getPrompts: state => {
    const { ctx, answers: cliAnswers } = state;
    const isInteractive = !ctx.nonInteractive && process.stdout.isTTY;

    // If non-interactive or CLI answers provided, no prompts needed
    // (answers will be built from CLI flags in the detect/validate phase)
    if (!isInteractive || hasCliAnswers(cliAnswers)) {
      return [];
    }

    // Interactive mode: return the full authPrompts
    return authPrompts;
  },

  // Pipeline phases
  phases: {
    /**
     * DETECT PHASE
     * Runs BEFORE prompts. Inspects project state and identifies conflicts/prerequisites.
     * Returns DetectionResult with authState, prismaState, inspection, hasPrereqs, conflictInfo.
     */
    detect: async ({ ctx, answers: _cliAnswers }) => {
      // Detect existing auth and database (Prisma) — prerequisite for auth
      const authState = await detectAuthState(ctx);
      const prismaState = await detectPrismaState(ctx);
      const inspection = await inspectAuth(ctx);

      // Check for conflicts with existing auth installation
      let conflictInfo: DetectionResult<AuthDetectionData>['conflictInfo'] = undefined;
      if (authState.installed && !ctx.force) {
        const conflict = await getAuthConflictInfo(ctx, DEFAULT_OAUTH_PROVIDERS);
        if (conflict.hasConflict) {
          conflictInfo = {
            hasConflict: true,
            message: conflict.message,
          };
        }
      }

      // Prerequisites: database must exist for auth (checked in validate phase)
      // But we can do a soft check here for better UX
      const hasPrereqs = await ctx.fs.pathExists('prisma/schema.prisma');

      return {
        inspection,
        hasPrereqs,
        conflictInfo,
        data: {
          authState,
          prismaState,
          inspection,
        },
      };
    },

    /**
     * VALIDATE PHASE
     * Fail-fast: no database → no auth, before any install or file write.
     * Applies to both dry-run and real runs.
     */
    validate: async state => {
      const { ctx, detection } = state;
      if (!detection?.data) {
        throw new Error('Detection data missing in validate phase');
      }

      // Fail-fast guard: database must exist
      await assertDatabaseExists(ctx);

      // Merge non-interactive CLI answers into state.answers
      const nonInteractiveAnswers = buildNonInteractiveAnswers(state.answers);
      state.answers = {
        ...state.answers,
        ...nonInteractiveAnswers,
      } as AuthAnswers;
    },

    /**
     * PLAN PHASE
     * Creates execution plan from validated answers and inspection.
     */
    plan: async state => {
      const { ctx, answers, detection } = state;
      if (!detection?.data) {
        throw new Error('Detection data missing in plan phase');
      }

      const plan = await planAuth(answers, ctx, detection.data.inspection);
      state.plan = plan;
    },

    /**
     * EXECUTE PHASE
     * Executes the plan (or skipped in dry-run when simulateExecution handles it).
     */
    execute: async state => {
      const { ctx, answers, plan, detection } = state;
      if (!plan || !detection?.data) {
        throw new Error('Plan or detection data missing in execute phase');
      }

      const execResult = await executeAuth(answers, ctx, plan, detection.data.inspection);
      state.execResult = execResult;
    },

    /**
     * VERIFY PHASE
     * Verifies execution results.
     */
    verify: async state => {
      const { answers, ctx, plan, execResult } = state;
      if (!plan || !execResult) {
        throw new Error('Plan or execResult missing in verify phase');
      }

      const verification = await verifyAuth(answers, ctx, plan);
      state.verification = verification;

      if (!verification.passed) {
        execResult.errors.push(...verification.failures);
      }
    },

    /**
     * SUMMARIZE PHASE
     * Renders complete output via TerminalRenderer.
     */
    summarize: async state => {
      const { answers, execResult, detection, dryRun, nonInteractive, plan } = state;
      if (!execResult || !detection?.data || !plan) {
        throw new Error('Missing required data in summarize phase');
      }

      await summarizeAuth({
        detectedProvider: detection.data.authState.provider,
        requestedProviders: getOAuthProviders(answers),
        with2FA: getWith2FA(answers),
        withEmailVerification: getWithEmailVerification(answers),
        emailProvider: answers.emailProvider,
        withOrganization: getWithOrganization(answers),
        execResult,
        inspection: detection.data.inspection,
        dryRun,
        schemaPlan: plan.schemaPlan,
        envPlan: plan.envPlan,
        prismaState: detection.data.prismaState,
        nonInteractive,
        executionAnswers: answers,
      });
    },
  },

  /**
   * SIMULATE EXECUTION (DRY-RUN)
   * Replicates the dry-run execResult construction from the original auth-generator.ts.
   * Called instead of execute phase when dryRun is true.
   */
  simulateExecution: async state => {
    const { ctx, plan, detection } = state;
    if (!plan || !detection?.data) {
      throw new Error('Plan or detection data missing in simulateExecution');
    }

    const dryRunExecResult: AuthExecResult = {
      installedDeps: plan.dependencyPlan.dependencies,
      skippedDeps: [],
      createdFiles: plan.filePlan.filter(f => f.action === 'create').map(f => f.path),
      updatedFiles: plan.filePlan.filter(f => f.action === 'update').map(f => f.path),
      skippedFiles: plan.filePlan.filter(f => f.action === 'skip').map(f => f.path),
      conflictFiles: plan.filePlan.filter(f => f.action === 'conflict').map(f => f.path),
      schemaAction: plan.schemaPlan.action,
      envAction: plan.envPlan.action,
      scriptsAdded: Object.keys(plan.scriptPlan.scriptsToAdd),
      commandsRun: plan.verificationPlan.commandsToRun,
      errors: [],
      packageManager: ctx.awareness.packageManager,
    };

    state.execResult = dryRunExecResult;
  },
});
