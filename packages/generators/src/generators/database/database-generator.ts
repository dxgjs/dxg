import { defineGenerator, type PipelineState, type DetectionResult } from '../../define-generator';
import type { GeneratorPrompt } from '../../types';
import {
  ValidationError,
  ProviderUnsupportedError,
  ProviderMismatchError,
  PrismaVersionConflictError,
} from '@dxgjs/errors';
import { detectPrismaState } from './detect-prisma-state';
import { inspectDatabase, type DatabaseInspection } from './inspect';
import { checkPreconditions } from './plan';
import { planDatabase, type PlanDatabaseResult } from './plan';
import { executeDatabase } from './execute';
import { verifyDatabase } from './verify';
import { summarizeDatabase } from './summarize';
import { databasePrompts } from './prompts';
import {
  normalizePrismaProvider,
  providersMatch,
  providerData,
  providerPlaceholders,
} from '@dxgjs/database-meta';
import { PRISMA_PACKAGE_VERSION } from '@dxgjs/database-meta';
import { resolveDatabaseScripts } from '@dxgjs/database-meta';
import { resolvePackageManagerCommand, type PackageManagerAgent } from '@dxgjs/fs';
import { buildPrismaInitArgs } from '@dxgjs/database-meta';

// Import types from ./types
import type { DatabaseAnswers, DatabaseDetectionData, DatabaseExecResult } from './types';

// ============================================================
// DETECT PHASE
// ============================================================
// Runs BEFORE prompts. Only performs read-only project inspection.
// ORM selection is deferred to getPrompts/validate since defineGenerator
// only passes `ctx` to detect (not `answers`).

async function detectPhase(
  state: Pick<
    PipelineState<DatabaseAnswers, PlanDatabaseResult, DatabaseExecResult, DatabaseDetectionData>,
    'ctx'
  >
): Promise<DetectionResult<DatabaseDetectionData> | undefined> {
  const { ctx } = state;

  // Read-only Prisma state detection (works regardless of ORM choice)
  const prismaState = await detectPrismaState(ctx);

  // Initial inspection with default provider for GATE 1 & 2 (provider-independent)
  // These gates check for structural issues that block ANY Prisma setup
  const inspection = await inspectDatabase(ctx, 'postgresql');

  // GATE 1: prisma/ directory exists but no schema.prisma
  // This is a structural blocker regardless of provider/ORM choice
  if (inspection.prismaDirEmpty) {
    throw new ValidationError(
      [
        'The prisma/ directory exists but contains no schema.prisma.',
        'Prisma init refuses to run when a prisma/ folder already exists,',
        'so DXG cannot reconcile this state automatically.',
        'Either create prisma/schema.prisma yourself or remove the prisma/',
        'directory, then run dxg add database again.',
      ].join('\n')
    );
  }

  // GATE 2: Incompatible Prisma version (provider-independent check)
  if (inspection.prismaVersion === 'incompatible' || inspection.clientVersion === 'incompatible') {
    const declared = [
      inspection.prismaDeclaredSpec !== undefined
        ? `prisma: ${inspection.prismaDeclaredSpec}`
        : null,
      inspection.clientDeclaredSpec !== undefined
        ? `@prisma/client: ${inspection.clientDeclaredSpec}`
        : null,
    ]
      .filter(Boolean)
      .join(', ');
    throw new PrismaVersionConflictError(
      [
        `Prisma version conflict: this project declares ${declared},`,
        `but DXG verifies against prisma@${PRISMA_PACKAGE_VERSION} (exact pin).`,
        'DXG will not silently upgrade or downgrade an existing Prisma',
        `declaration. Align the declared version to ${PRISMA_PACKAGE_VERSION} (or a range that`,
        `contains exactly it, e.g. ${PRISMA_PACKAGE_VERSION}) and run dxg add database again.`,
      ].join('\n')
    );
  }

  // Return detection data with provisional orm="prisma" (actual ORM resolved in validate)
  return {
    inspection,
    hasPrereqs: true,
    data: { prismaState, orm: 'prisma' as const },
  };
}

// ============================================================
// PROMPT RESOLUTION (getPrompts)
// ============================================================
// Dynamically determines which prompts to show based on CLI answers
// and detection results. Handles ORM selection as the first prompt.
// Exported for testing.

export function getPrompts(
  state: Pick<
    PipelineState<DatabaseAnswers, PlanDatabaseResult, DatabaseExecResult, DatabaseDetectionData>,
    'ctx' | 'answers' | 'detection'
  >
): GeneratorPrompt[] {
  const { answers, detection, ctx } = state;
  const inspection = detection?.inspection as DatabaseInspection | undefined;
  const prompts: GeneratorPrompt[] = [];

  // ORM prompt (index 0) - show if ORM not provided via CLI
  const ormProvided = answers.orm !== undefined;
  if (!ormProvided) {
    const shouldPromptOrm = !ctx.dryRun && !ctx.nonInteractive && !process.env.CI;
    if (shouldPromptOrm) {
      prompts.push(databasePrompts[0]); // ORM select prompt
    }
    // If not prompting (non-interactive), ORM defaults to prisma in validatePhase
  }

  // Provider prompt (index 1) - show if provider not provided
  const needsProvider = answers.provider === undefined;
  if (needsProvider) {
    const providerDefault = detection?.data?.prismaState?.provider ?? 'postgresql';
    prompts.push({
      ...databasePrompts[1],
      default: providerDefault,
    });
  }

  // Database URL prompt (index 2) - needed for all providers when not provided
  // and no existing DATABASE_URL in .env
  const needsDatabaseUrl = answers.databaseUrl === undefined && !inspection?.envHasDatabaseUrl;
  if (needsDatabaseUrl) {
    prompts.push(databasePrompts[2]);
  }

  // Skills prompt (index 3)
  const needsSkillsAnswer = answers.installPrismaSkills === undefined;
  if (needsSkillsAnswer) {
    prompts.push(databasePrompts[3]);
  }

  // Database scripts prompt (index 4)
  const needsScriptsAnswer = answers.databaseScripts === undefined;
  if (needsScriptsAnswer) {
    prompts.push(databasePrompts[4]);
  }

  // Helper path prompt (index 5)
  const needsHelperPathNow = answers.helperPath === undefined;
  const validHelpers = inspection?.helperCandidates ?? [];
  const validHelperCount = validHelpers.length;

  // Auto-reuse single valid helper (no prompt needed)
  if (needsHelperPathNow && validHelperCount === 1) {
    // Will be set in validate phase
  } else if (needsHelperPathNow && validHelperCount > 1) {
    prompts.push(databasePrompts[5]);
  } else if (needsHelperPathNow && validHelperCount === 0) {
    prompts.push(databasePrompts[5]);
  }

  return prompts;
}

// ============================================================
// VALIDATE PHASE
// ============================================================
// Validates answers, resolves ORM if needed, runs provider validation,
// inspection, and gates. This is where ORM selection is finalized.

async function validatePhase(
  state: PipelineState<
    DatabaseAnswers,
    PlanDatabaseResult,
    DatabaseExecResult,
    DatabaseDetectionData
  >
): Promise<Partial<
  PipelineState<DatabaseAnswers, PlanDatabaseResult, DatabaseExecResult, DatabaseDetectionData>
> | void> {
  const { answers, detection, ctx } = state;

  // --- ORM Selection (moved from detect since detect doesn't receive answers) ---
  const rawOrm = answers.orm as string | undefined;
  let orm: 'prisma' | 'drizzle' | undefined;

  if (rawOrm !== undefined) {
    if (rawOrm === 'prisma' || rawOrm === 'drizzle') {
      orm = rawOrm;
    } else {
      throw new ValidationError(`Unsupported ORM: ${rawOrm}. Supported: prisma, drizzle`);
    }
  }

  // If ORM not provided via CLI, determine it
  if (orm === undefined) {
    const shouldPrompt = !ctx.dryRun && !ctx.nonInteractive && !process.env.CI;
    const hasPrismaAnswers =
      answers.provider !== undefined ||
      answers.databaseUrl !== undefined ||
      answers.installPrismaSkills !== undefined ||
      answers.databaseScripts !== undefined ||
      answers.helperPath !== undefined;

    if (shouldPrompt && !hasPrismaAnswers) {
      // ORM should have been prompted via getPrompts; answer should be in answers now
      orm = answers.orm as 'prisma' | 'drizzle' | undefined;
      if (!orm) {
        throw new ValidationError('ORM selection required but no answer provided');
      }
    } else {
      // Non-interactive mode OR all Prisma answers pre-provided: default to prisma
      orm = 'prisma';
    }
  }

  // Store ORM in answers for downstream use
  answers.orm = orm;

  // Update detection data with resolved ORM
  if (detection?.data) {
    detection.data.orm = orm;
  }

  // Drizzle is a placeholder: its flow throws a ValidationError
  if (orm === 'drizzle') {
    throw new ValidationError('Drizzle is not supported yet');
  }

  // --- Prisma Provider Validation ---
  const rawProvider = answers.provider as string | undefined;
  let normalizedProvider: string | undefined;
  if (rawProvider !== undefined) {
    normalizedProvider = normalizePrismaProvider(rawProvider);
    answers.provider = normalizedProvider;
  }

  const supportedProviders = Object.keys(providerData);
  if (
    normalizedProvider !== undefined &&
    !providerData[normalizedProvider as keyof typeof providerData]
  ) {
    throw new ProviderUnsupportedError(normalizedProvider, supportedProviders);
  }

  // Provider mismatch check (before prompts would have run)
  const prismaState = detection?.data?.prismaState;
  if (
    prismaState?.installed &&
    prismaState?.provider &&
    normalizedProvider !== undefined &&
    !providersMatch(prismaState.provider, normalizedProvider)
  ) {
    throw new ProviderMismatchError(prismaState.provider, normalizedProvider);
  }

  // --- Helper Path Auto-Resolution ---
  const inspection = detection?.inspection as DatabaseInspection | undefined;
  const needsHelperPathNow = answers.helperPath === undefined;
  const validHelpers = inspection?.helperCandidates ?? [];
  const validHelperCount = validHelpers.length;

  if (needsHelperPathNow && validHelperCount === 1) {
    // Exactly one valid helper found: auto-reuse it
    answers.helperPath = validHelpers[0];
  } else if (needsHelperPathNow && !ctx.nonInteractive && validHelperCount > 1) {
    // Multiple valid helpers in non-interactive: auto-select first
    answers.helperPath = validHelpers[0];
  } else if (needsHelperPathNow && !ctx.nonInteractive && validHelperCount === 0) {
    // Non-interactive with no valid helpers: use default
    const { DEFAULT_HELPER_PATH } = await import('@dxgjs/database-meta');
    answers.helperPath = DEFAULT_HELPER_PATH;
  }

  // Validate preconditions (package.json exists, etc.)
  await checkPreconditions(ctx);

  // Re-inspect with final provider for provider-dependent logic
  const finalProvider = answers.provider as string;
  if (finalProvider && inspection) {
    const newInspection = await inspectDatabase(ctx, finalProvider);
    // Merge new inspection into detection
    detection!.inspection = newInspection;
  }
}

// ============================================================
// PLAN PHASE
// ============================================================

async function planPhase(
  state: PipelineState<
    DatabaseAnswers,
    PlanDatabaseResult,
    DatabaseExecResult,
    DatabaseDetectionData
  >
): Promise<Partial<
  PipelineState<DatabaseAnswers, PlanDatabaseResult, DatabaseExecResult, DatabaseDetectionData>
> | void> {
  const { answers, detection } = state;
  const inspection = detection?.inspection as DatabaseInspection | undefined;

  const plan = planDatabase(answers, inspection);
  return { plan: plan as PlanDatabaseResult };
}

// ============================================================
// EXECUTE PHASE
// ============================================================

async function executePhase(
  state: PipelineState<
    DatabaseAnswers,
    PlanDatabaseResult,
    DatabaseExecResult,
    DatabaseDetectionData
  >
): Promise<Partial<
  PipelineState<DatabaseAnswers, PlanDatabaseResult, DatabaseExecResult, DatabaseDetectionData>
> | void> {
  const { answers, ctx, plan } = state;

  const execResult = await executeDatabase(answers, ctx, plan!);
  return { execResult };
}

// ============================================================
// VERIFY PHASE
// ============================================================

async function verifyPhase(
  state: PipelineState<
    DatabaseAnswers,
    PlanDatabaseResult,
    DatabaseExecResult,
    DatabaseDetectionData
  >
): Promise<Partial<
  PipelineState<DatabaseAnswers, PlanDatabaseResult, DatabaseExecResult, DatabaseDetectionData>
> | void> {
  const { answers, ctx, plan } = state;

  if (!ctx.dryRun) {
    await verifyDatabase(answers, ctx, plan!);
  }
  return { verification: { passed: true, failures: [] } };
}

// ============================================================
// SUMMARIZE PHASE
// ============================================================

async function summarizePhase(
  state: PipelineState<
    DatabaseAnswers,
    PlanDatabaseResult,
    DatabaseExecResult,
    DatabaseDetectionData
  >
): Promise<void> {
  const { answers, ctx, plan, execResult, detection } = state;
  const planData = plan!;
  const execData = execResult!;
  const prismaState = detection?.data?.prismaState;

  // Build scripts added list
  const scriptsAdded = resolveDatabaseScripts(
    answers.databaseScripts as string | undefined,
    planData.provider
  );

  // Build commands list in logical execution order
  const rawAgent = ctx.awareness.packageManager;
  const agent = rawAgent && rawAgent !== 'unknown' ? (rawAgent as PackageManagerAgent) : 'npm';
  const addResult = resolvePackageManagerCommand(agent, 'add', planData.regularPackages);
  const addDevResult = resolvePackageManagerCommand(agent, 'addDev', planData.devPackages);

  const depCmds: string[] = [];
  if (planData.regularPackages.length > 0) {
    depCmds.push(`$ ${addResult.display}`);
  }
  if (planData.devPackages.length > 0) {
    depCmds.push(`$ ${addDevResult.display}`);
  }

  const prismaInitCmdFull = `prisma init --datasource-provider ${planData.provider}${planData.installPrismaSkills ? '' : ' --no-skills'}`;

  const commandsList: string[] = [];
  commandsList.push(...depCmds);
  if (planData.initRequired) {
    commandsList.push(`$ ${prismaInitCmdFull}`);
  }
  if (planData.provider === 'sqlite') {
    commandsList.push('$ prisma db push');
  }
  commandsList.push('$ prisma generate --no-hints');

  // Build created files list
  const allCreatedFiles = [
    ...execData.created,
    ...(planData.initRequired ? ['prisma/schema.prisma', 'prisma7.config.ts'] : []),
  ];

  // Build environment action description
  let envHasPlaceholder = false;
  if (planData.envExists && planData.envHasDatabaseUrl && planData.envContent) {
    const providerPlaceholder = providerPlaceholders[planData.provider];
    if (providerPlaceholder) {
      const placeholderLine = `DATABASE_URL="${providerPlaceholder}"`;
      envHasPlaceholder = planData.envContent.includes(placeholderLine);
    }
  }

  let envActionDesc: 'created' | 'appended' | 'preserved' | 'skipped' = 'skipped';
  if (planData.envNeedsDatabaseUrl) {
    if (!planData.envExists) {
      envActionDesc = 'created';
    } else if (envHasPlaceholder) {
      envActionDesc = 'preserved';
    } else {
      envActionDesc = 'appended';
    }
  }

  const existingPrismaSetup = prismaState?.installed
    ? `Prisma ${prismaState.provider ?? 'unknown'}`
    : 'none';

  const warnings: string[] = [
    ...execData.warnings,
    ...(prismaState?.installed && prismaState?.provider === null
      ? [
          'Existing Prisma provider not detected, verification impossible. DXG will continue by filling in what is missing.',
        ]
      : []),
  ];

  summarizeDatabase({
    createdFiles: allCreatedFiles,
    updatedFiles: execData.updated,
    skippedFiles: execData.skipped,
    conflictFiles: execData.conflicts.map(
      (c: { path: string; existsAs: 'file' | 'directory' }) => c.path
    ),
    schemaAction: planData.initRequired ? 'created' : 'skipped',
    envAction: envActionDesc,
    scriptsAdded,
    commandsRun: commandsList,
    errors: execData.warnings,
    warnings,
    detectedProvider: existingPrismaSetup,
    prismaSetup: existingPrismaSetup,
    dryRun: ctx.dryRun ?? false,
    packageManager: rawAgent,
    helperPath: planData.helperPath,
    requestedProvider: answers.provider as string,
    nonInteractive: ctx.nonInteractive ?? false,
    envWrotePlaceholder: planData.envWrotePlaceholder,
    envDatabaseUrlLine: planData.envDatabaseUrlLine ?? undefined,
    userProvidedDatabaseUrl: !!answers.databaseUrl,
    installPrismaSkills: !!answers.installPrismaSkills,
    databaseScripts: answers.databaseScripts as string | undefined,
    hasDatabaseUrl: !!answers.databaseUrl,
  });
}

// ============================================================
// SIMULATE EXECUTION (dry-run)
// ============================================================
// Builds the wouldRun array in logical execution order WITHOUT executing.
// This replicates the dry-run logic from executeDatabase.

async function simulateExecution(
  state: PipelineState<
    DatabaseAnswers,
    PlanDatabaseResult,
    DatabaseExecResult,
    DatabaseDetectionData
  >
): Promise<Partial<
  PipelineState<DatabaseAnswers, PlanDatabaseResult, DatabaseExecResult, DatabaseDetectionData>
> | void> {
  const { answers, ctx, plan } = state;
  const planData = plan!;

  const result: DatabaseExecResult = {
    created: [],
    updated: [],
    skipped: [],
    conflicts: [],
    wouldRun: [],
    warnings: [],
  };

  // 1. Dependencies installation (dry-run)
  const agent = (ctx.awareness.packageManager as PackageManagerAgent) ?? 'npm';
  let addCmd: string;
  let addDevCmd: string;
  try {
    const addResult = resolvePackageManagerCommand(agent, 'add', planData.regularPackages);
    const addDevResult = resolvePackageManagerCommand(agent, 'addDev', planData.devPackages);
    addCmd = addResult.display;
    addDevCmd = addDevResult.display;
  } catch {
    addCmd = `npm install ${planData.regularPackages.join(' ')}`;
    addDevCmd = `npm install -D ${planData.devPackages.join(' ')}`;
  }

  if (planData.regularPackages.length > 0) {
    result.wouldRun.push(`$ ${addCmd}`);
  }
  if (planData.devPackages.length > 0) {
    result.wouldRun.push(`$ ${addDevCmd}`);
  }
  if (planData.buildApprovalNames.length > 0) {
    result.wouldRun.push(`pre-approve build scripts (${planData.buildApprovalNames.join(', ')})`);
  }

  // 2. Prisma initialization & files
  if (!planData.initRequired) {
    result.skipped.push('Prisma initialization (schema.prisma already exists)');
  } else {
    const providerObj = providerData[planData.provider as keyof typeof providerData];
    const plannedArgs = buildPrismaInitArgs(
      providerObj.prismaProvider,
      planData.installPrismaSkills === true,
      planData.prismaInitOutput
    )
      .slice(1) // drop the "prisma@7" package spec for display
      .join(' ');
    result.wouldRun.push(`prisma ${plannedArgs}`);
    result.wouldRun.push('create prisma/schema.prisma, prisma7.config.ts, .env (Prisma-owned)');
  }

  // 3. Environment Configuration (.env reconciliation)
  const hasIndividualLines = Boolean(planData.envIndividualLines);
  if (!planData.envExists) {
    const parts = ['create minimal .env (header only'];
    if (planData.envDatabaseUrlLine) parts.push('DATABASE_URL');
    if (hasIndividualLines) parts.push('individual params');
    result.wouldRun.push(parts.join(' + ') + ')');
  } else if (!planData.envHasDatabaseUrl) {
    const isServerProvider = planData.provider !== 'sqlite';
    const hasDatabaseUrlLine = Boolean(planData.envDatabaseUrlLine);
    if (isServerProvider && !hasDatabaseUrlLine && !hasIndividualLines) {
      result.wouldRun.push('skip .env DATABASE_URL (server provider, user configures later)');
    } else {
      const parts = ['append'];
      if (hasDatabaseUrlLine) parts.push('DATABASE_URL');
      if (hasIndividualLines) parts.push('individual params');
      result.wouldRun.push(parts.join(' + ') + ' to .env');
    }
  } else {
    if (hasIndividualLines) {
      result.wouldRun.push('check .env for missing individual params (mysql/sqlserver)');
    } else {
      result.wouldRun.push('skip .env (already has DATABASE_URL)');
    }
  }

  // 4. Schema Synchronization (SQLite only)
  if (planData.provider === 'sqlite') {
    result.wouldRun.push('prisma db push');
  }

  // 5. Client Generation
  result.wouldRun.push('prisma generate --no-hints');

  // 6. .gitignore coverage for .env (if this run would create/update .env)
  const envWouldChange =
    !planData.envExists ||
    (!planData.envHasDatabaseUrl && (planData.envDatabaseUrlLine || hasIndividualLines));
  if (envWouldChange) {
    result.wouldRun.push('ensure .gitignore covers .env');
  }

  // 7. Database scripts
  const selectedScripts = resolveDatabaseScripts(
    answers.databaseScripts as string | undefined,
    planData.provider
  );
  if (selectedScripts.length > 0) {
    result.wouldRun.push(`add database scripts to package.json (${selectedScripts.join(', ')})`);
  } else {
    result.skipped.push('database scripts (skipped)');
  }

  // 8. DXG-owned application templates (helper, seed)
  for (const { path } of planData.filesToCreate) {
    // In dry-run, we can't know if file exists with different content
    // so we report it as would-create
    result.wouldRun.push(`create ${path}`);
  }

  return { execResult: result };
}

// ============================================================
// TEST EXPORTS
// ============================================================

/** Returns the executeDatabase function for testing purposes. */
export function getExecuteDatabase() {
  return executeDatabase;
}

// ============================================================
// DEFINE GENERATOR
// ============================================================

export const databaseGenerator = defineGenerator<
  DatabaseAnswers,
  PlanDatabaseResult,
  DatabaseExecResult,
  DatabaseDetectionData
>({
  name: 'database',
  command: 'db',
  description: 'Adds Prisma ORM with a selected database provider',
  generatorType: 'database',
  prompts: databasePrompts, // Static prompts for CLI help
  getPrompts,
  phases: {
    detect: detectPhase,
    validate: validatePhase,
    plan: planPhase,
    execute: executePhase,
    verify: verifyPhase,
    summarize: summarizePhase,
  },
  simulateExecution,
});
