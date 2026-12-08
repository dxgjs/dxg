// packages/generators/src/generators/database/prisma-flow.ts
// This module contains ALL Prisma-specific logic extracted from index.ts
// It exports a single setupPrismaFlow function that runs the complete Prisma setup

import type { GeneratorContext } from "../../types";
import { outro, isCancel, cancel, prompt, note } from "@dxgjs/prompts";
import pc from "picocolors";
import {
  resolvePackageManagerCommands,
  type PackageManagerAgent,
} from "@dxgjs/fs";

// Import from database-meta (single source of truth for Prisma version, providers, scripts, paths)
import {
  providerData,
  databaseScriptCatalog,
  recommendedScripts,
  validateDatabase,
  PRISMA_PACKAGE_VERSION,
  getDocsUrl,
} from "@dxgjs/database-meta";

// Import from local modules
import { detectPrismaState } from "./detect-prisma-state";
import { inspectDatabase } from "./inspect";
import {
  databasePrompts,
  DEFAULT_HELPER_PATH,
  normalizePrismaProvider,
  providersMatch,
  checkPreconditions,
  promptCustomScripts,
  planDatabase,
  executeDatabase,
  verifyDatabase,
  summarizeDatabase,
  resolveDatabaseScripts,
} from "./index";

// Import error types
import {
  PrismaVersionConflictError,
  ProviderUnsupportedError,
  ProviderMismatchError,
  ValidationError,
} from "@dxgjs/errors";

// Re-export all the public functions from index.ts for backward compatibility
export {
  planDatabase,
  executeDatabase,
  verifyDatabase,
  summarizeDatabase,
  databasePrompts,
  providerData,
  detectPrismaState,
  inspectDatabase,
  buildPrismaInitArgs,
  providerScripts,
  recommendedScripts,
  resolveDatabaseScripts,
  normalizePrismaProvider,
  providersMatch,
  PRISMA_PINNED_VERSION,
  PRISMA_CONFIG_PATH,
  SEED_SCRIPT_NAME,
  SEED_FILE_PATH,
  SEED_CONFIG_COMMAND,
  DEFAULT_GENERATOR_OUTPUT,
  DEFAULT_HELPER_PATH,
  checkPreconditions,
  promptCustomScripts,
  insertSeedIntoPrismaConfig,
  readSeedFromPrismaConfig,
  applySeedConfigToPrismaFile,
  writeSecureFile,
  computeDefaultGeneratorOutput,
  buildIndividualEnvLines,
  parseDatabaseUrl,
} from "./index";

/**
 * Runs the complete Prisma database setup flow.
 * This is the main entry point for Prisma ORM setup, called by databaseGenerator.run()
 * when orm === 'prisma'.
 */
export async function setupPrismaFlow(
  answers: Record<string, unknown>,
  ctx: GeneratorContext,
): Promise<void> {
  // ============================================================
  // STEP 1: Validate provider BEFORE any prompts or side effects
  // ============================================================
  // Normalize provider (postgres -> postgresql) and validate it's supported
  const rawProvider = answers.provider as string | undefined;
  let normalizedProvider: string | undefined;
  if (rawProvider !== undefined) {
    normalizedProvider = normalizePrismaProvider(rawProvider);
    answers.provider = normalizedProvider;
  }

  // Check if provider is supported (fail fast with dedicated error code)
  const supportedProviders = Object.keys(providerData);
  if (
    normalizedProvider !== undefined &&
    !providerData[normalizedProvider as keyof typeof providerData]
  ) {
    throw new ProviderUnsupportedError(normalizedProvider, supportedProviders);
  }

  // ============================================================
  // STEP 2: Detect existing Prisma state (read-only)
  // ============================================================
  const prismaState = await detectPrismaState(ctx);

  // ============================================================
  // STEP 3: Compare providers (mismatch -> error, before prompts)
  // ============================================================
  if (
    prismaState.installed &&
    prismaState.provider &&
    normalizedProvider !== undefined &&
    !providersMatch(prismaState.provider, normalizedProvider)
  ) {
    throw new ProviderMismatchError(prismaState.provider, normalizedProvider);
  }

  // ============================================================
  // STEP 3: Inspect project state BEFORE prompts (for idempotence)
  // ============================================================
  // We need the provider to inspect correctly (provider-specific deps, env handling)
  const providerForInspection = (answers.provider as string) ?? "postgresql";
  const inspection = await inspectDatabase(ctx, providerForInspection);

  // ============================================================
  // GATE 1 (fail early, before ANY installation): `prisma init` exits 1
  // when any prisma/ folder exists — even an empty one (verified
  // empirically). A prisma/ directory without schema.prisma is therefore
  // unrecoverable for this generator: it must neither install (the user
  // decides the resolution) nor init (it would fail anyway).
  // ============================================================
  if (inspection.prismaDirEmpty) {
    throw new ValidationError(
      [
        "The prisma/ directory exists but contains no schema.prisma.",
        "Prisma init refuses to run when a prisma/ folder already exists,",
        "so DXG cannot reconcile this state automatically.",
        "Either create prisma/schema.prisma yourself or remove the prisma/",
        "directory, then run dxg add database again.",
      ].join("\n"),
    );
  }

  // ============================================================
  // GATE 2 (fail early, before ANY installation): an incompatible Prisma
  // declaration (6.x, 8.x, another 7.x, a prerelease range) is a user
  // decision DXG must not overturn silently — npm flips a declared
  // 6.20.0 to ^7.10.1 without any warning (verified empirically). The
  // user resolves the version conflict explicitly; nothing is touched.
  // ============================================================
  if (
    inspection.prismaVersion === "incompatible" ||
    inspection.clientVersion === "incompatible"
  ) {
    const declared = [
      inspection.prismaDeclaredSpec !== undefined
        ? `prisma: ${inspection.prismaDeclaredSpec}`
        : null,
      inspection.clientDeclaredSpec !== undefined
        ? `@prisma/client: ${inspection.clientDeclaredSpec}`
        : null,
    ]
      .filter(Boolean)
      .join(", ");
    throw new PrismaVersionConflictError(
      [
        `Prisma version conflict: this project declares ${declared},`,
        `but DXG verifies against prisma@${PRISMA_PACKAGE_VERSION} (exact pin).`,
        "DXG will not silently upgrade or downgrade an existing Prisma",
        `declaration. Align the declared version to ${PRISMA_PACKAGE_VERSION} (or a range that`,
        `contains exactly it, e.g. ${PRISMA_PACKAGE_VERSION}) and run dxg add database again.`,
      ].join("\n"),
    );
  }

  // ============================================================
  // STEP 4: Now handle prompts (only if validation passed)
  // ============================================================
  // Intro already shown during ORM selection if interactive
  const needsProvider = answers.provider === undefined;
  const needsSkillsAnswer = answers.installPrismaSkills === undefined;
  // Check if scripts are already configured in package.json
  const packageJsonForScripts = await ctx.fs
    .readJson<
      Record<string, unknown> & { scripts?: Record<string, string> }
    >("package.json")
    .catch(() => undefined);
  const existingScripts = packageJsonForScripts?.scripts ?? {};
  const recommendedScriptNames = recommendedScripts(providerForInspection);
  const hasAllRecommendedScripts = recommendedScriptNames.every(
    (name) => existingScripts[name] === databaseScriptCatalog[name].command,
  );
  const needsScriptsAnswer =
    answers.databaseScripts === undefined && !hasAllRecommendedScripts;

  // Only prompt in interactive mode (not non-interactive and TTY)
  // Note: dry-run does NOT disable prompts — it only prevents disk writes and command execution.
  // This matches dxg add auth behavior where --dry-run still shows interactive prompts.
  const shouldPrompt = !ctx.nonInteractive && process.stdout.isTTY && !process.env.CI;

  // First: prompt for provider if needed (provider is now at index 1)
  if (shouldPrompt && needsProvider) {
    // Use existing Prisma provider as default if detected, otherwise postgresql
    const providerDefault = prismaState.provider ?? "postgresql";
    const providerPrompt = {
      ...databasePrompts[1], // provider prompt is at index 1 (index 0 is ORM)
      default: providerDefault,
    };
    const promptQuestions = [providerPrompt];
    let promptAnswers: Record<string, unknown>;
    try {
      promptAnswers = await prompt(
        promptQuestions as Parameters<typeof prompt>[0],
      );
    } catch (error) {
      if (isCancel(error)) {
        throw error;
      }
      throw error;
    }
    answers = { ...answers, ...promptAnswers };
    // Re-inspect with the now-known provider
    const newProvider = answers.provider as string;
    if (newProvider !== providerForInspection) {
      // Provider changed, re-inspect for accurate provider-specific checks
      Object.assign(inspection, await inspectDatabase(ctx, newProvider));
    }
    // Provider mismatch check for interactive mode: if project already has Prisma
    // with a different provider, error out immediately (same as CLI mode)
    if (
      prismaState.installed &&
      prismaState.provider &&
      !providersMatch(prismaState.provider, newProvider)
    ) {
      throw new ProviderMismatchError(prismaState.provider, newProvider);
    }
  } else if (needsProvider && !shouldPrompt) {
    // In non-interactive mode, throw error for missing required values
    throw new ValidationError(
      "Missing required values in non-interactive mode: provider",
    );
  }

  // After provider is known (either from CLI or prompt), check if databaseUrl is needed
  // databaseUrl prompt is needed for ALL providers when not provided AND no existing DATABASE_URL in .env
  const needsDatabaseUrl =
    answers.databaseUrl === undefined && !inspection.envHasDatabaseUrl;

  // Second: prompt for configureDatabaseUrl (for ALL providers, not just server)
  // This matches the test expectations: configureDatabaseUrl is always prompted separately
  if (shouldPrompt && needsDatabaseUrl) {
    const { providerPlaceholders } = await import("@dxgjs/database-meta");
    const placeholder = providerPlaceholders[answers.provider as string] ?? "";
    const configureUrlPrompt = {
      type: "confirm" as const,
      name: "configureDatabaseUrl",
      message: "Configure database connection URL now?",
      default: false,
    };
    const configureAnswer = await prompt([configureUrlPrompt]);
    answers = { ...answers, ...configureAnswer };

    // Third: if user wants to configure URL, prompt for databaseUrl
    if (configureAnswer.configureDatabaseUrl) {
      const databaseUrlPrompt = { ...databasePrompts[2] }; // databaseUrl is at index 2
      databaseUrlPrompt.initialValue = placeholder;
      databaseUrlPrompt.default = placeholder;
      databaseUrlPrompt.message +=
        " (format: see template — replace USER/PASSWORD/HOST/DATABASE)";
      const databaseUrlAnswer = await prompt([databaseUrlPrompt]);
      answers = { ...answers, ...databaseUrlAnswer };
    }
    // If user says No, skip databaseUrl prompt — they'll set it in .env later
  }

  // Fourth: prompt for skills and databaseScripts (combined)
  if (shouldPrompt && (needsSkillsAnswer || needsScriptsAnswer)) {
    const promptQuestions = [];
    if (needsSkillsAnswer) {
      promptQuestions.push(databasePrompts[3]); // skills prompt at index 3
    }
    if (needsScriptsAnswer) {
      promptQuestions.push(databasePrompts[4]); // database scripts prompt at index 4
    }
    if (promptQuestions.length > 0) {
      let promptAnswers: Record<string, unknown>;
      try {
        promptAnswers = await prompt(
          promptQuestions as Parameters<typeof prompt>[0],
        );
      } catch (error) {
        if (isCancel(error)) {
          throw error;
        }
        throw error;
      }
      answers = { ...answers, ...promptAnswers };
    }
  }

  // Non-interactive / dry-run / CLI: provide default databaseUrl ONLY for SQLite
  // For server providers, leave undefined — user configures in .env later
  if (answers.databaseUrl === undefined && !inspection.envHasDatabaseUrl) {
    if (answers.provider === "sqlite") {
      const { providerPlaceholders } = await import("@dxgjs/database-meta");
      answers.databaseUrl = providerPlaceholders.sqlite ?? "file:./dev.db";
    }
    // For server providers: no default, they'll set DATABASE_URL in .env manually
  }

  // Non-interactive / dry-run / CLI: provide default databaseUrl ONLY for SQLite
  // For server providers, leave undefined — user configures in .env later
  if (answers.databaseUrl === undefined && !inspection.envHasDatabaseUrl) {
    if (answers.provider === "sqlite") {
      const { providerPlaceholders } = await import("@dxgjs/database-meta");
      answers.databaseUrl = providerPlaceholders.sqlite ?? "file:./dev.db";
    }
    // For server providers: no default, they'll set DATABASE_URL in .env manually
  }

  if (answers.installPrismaSkills === undefined) {
    // Non-interactive / dry-run / CLI-only default: do NOT install Prisma
    // agent skills. The conservative choice keeps the user's project free
    // of .claude/skills/, .windsurf/skills/, .agents/skills/ and
    // skills-lock.json unless explicitly requested (see buildPrismaInitArgs).
    answers.installPrismaSkills = false;
  }

  // Database scripts phase — interactive customize branch. The user chose
  // "Customize": show the provider-appropriate script catalogue (each
  // option carries its hint) with the recommended set preselected. Clack
  // primitives resolve with the cancel symbol; throw it so the existing
  // cancellation boundary (run's isCancel catch → the CLI's clean exit)
  // handles it. Asked AFTER database setup answers, BEFORE execution —
  // cancelling here leaves package.json completely untouched.
  if (answers.databaseScripts === "customize") {
    try {
      answers.databaseScripts = await promptCustomScripts(
        answers.provider as string,
      );
    } catch (error) {
      if (isCancel(error)) {
        throw error;
      }
      throw error;
    }
  }

  // Validate (interface compliance)
  if (!validateDatabase()) {
    // Use Clack cancel for validation failure
    cancel("Invalid responses for database generator");
    throw new ValidationError("Invalid responses for database generator");
  }

  try {
    // Validate preconditions (inside the try so precondition failures close
    // the Clack frame via the catch's outro, like execution failures do)
    await checkPreconditions(ctx);

    // Re-inspect with the final provider (after any prompts) for provider-dependent
    // logic: helper path resolution, planDatabase, etc.
    // Note: GATE 1 and GATE 2 already ran earlier with provider-independent checks.
    const inspection = await inspectDatabase(ctx, answers.provider as string);

    // GATE 3b: Provider installed but undetermined (unreadable schema).
    // Warn but continue — don't block, just inform.
    if (prismaState.installed && prismaState.provider === null) {
      note(
        [
          "Existing Prisma provider not detected, verification impossible.",
          "DXG will continue by filling in what is missing.",
        ].join("\n"),
        "Warning",
      );
    }

    // ============================================================
    // Helper path resolution: detect valid existing helpers BEFORE prompting
    // ============================================================
    // The inspection now returns only content-validated helpers in helperCandidates.
    // - 0 valid helpers -> show prompt with default
    // - 1 valid helper -> auto-reuse it, skip prompt
    // - Multiple valid helpers -> prompt for disambiguation
    const needsHelperPathNow = answers.helperPath === undefined;
    const validHelpers = inspection.helperCandidates ?? [];
    const validHelperCount = validHelpers.length;

    if (needsHelperPathNow && validHelperCount === 1) {
      // Exactly one valid helper found: auto-reuse it, no prompt
      answers.helperPath = validHelpers[0];
    } else if (shouldPrompt && needsHelperPathNow && validHelperCount > 1) {
      // Multiple valid helpers: prompt for disambiguation
      const helperPrompt = databasePrompts[5]; // helper path prompt (index 5, shifted by ORM)
      // Show all valid helpers as hint
      helperPrompt.message += ` (found ${validHelperCount} existing: ${validHelpers.join(", ")})`;
      try {
        const helperAnswer = await prompt([helperPrompt] as Parameters<
          typeof prompt
        >[0]);
        answers = { ...answers, ...helperAnswer };
      } catch (error) {
        if (isCancel(error)) {
          throw error;
        }
        throw error;
      }
    } else if (needsHelperPathNow && !shouldPrompt && validHelperCount > 0) {
      // Non-interactive mode: auto-select first valid helper
      answers.helperPath = validHelpers[0];
    }
    // If no valid helpers found, show the normal prompt with default
    if (shouldPrompt && needsHelperPathNow && validHelperCount === 0) {
      const helperPrompt = databasePrompts[5]; // helper path prompt (index 5, shifted by ORM)
      try {
        const helperAnswer = await prompt([helperPrompt] as Parameters<
          typeof prompt
        >[0]);
        answers = { ...answers, ...helperAnswer };
      } catch (error) {
        if (isCancel(error)) {
          throw error;
        }
        throw error;
      }
    } else if (needsHelperPathNow && !shouldPrompt && validHelperCount === 0) {
      // Non-interactive mode with no valid helpers: use default
      answers.helperPath = DEFAULT_HELPER_PATH;
    }

    // Plan (state-aware: the inspection drives init/install gating and
    // the dynamic imports for the template files)
    const plan = planDatabase(answers, inspection);

    // Execute
    const execResult = await executeDatabase(answers, ctx, plan);

    // Verify (skip in dry-run mode)
    if (!ctx.dryRun) {
      await verifyDatabase(answers, ctx, plan);
    }

    // Build scripts added list
    const scriptsAdded = plan.seedSelected
      ? [...resolveDatabaseScripts(answers.databaseScripts, plan.provider), "db:seed"]
      : resolveDatabaseScripts(answers.databaseScripts, plan.provider);

    // ============================================================
    // SUMMARIZE — Operation Summary (matches dxg add auth exactly)
    // ============================================================

    // Build the commands list dynamically from plan.dependencies/devDependencies
    // This creates REAL CLI commands with the detected package manager
    const cmds = resolvePackageManagerCommands(ctx.awareness.packageManager as PackageManagerAgent);
    const pmAdd = cmds.run.replace(" run", " add");
    const pmAddDev = `${pmAdd} -D`;

    // Split dependencies into regular and dev based on the plan
    // Use the actual plan packages which already have the correct split
    // Remove version constraints (e.g., @^7.10.1) for display
    const stripVersion = (spec: string) => spec.replace(/@[\^~].*$/, "");
    const depCmds: string[] = [];
    if (plan.regularPackages.length > 0) {
      depCmds.push(
        `$ ${pmAdd} ${plan.regularPackages.map(stripVersion).join(" ")}`,
      );
    }
    if (plan.devPackages.length > 0) {
      depCmds.push(
        `$ ${pmAddDev} ${plan.devPackages.map(stripVersion).join(" ")}`,
      );
    }

    // Prisma init command (with --no-skills unless installPrismaSkills=true)
    // Include the datasource provider flag as specified
    const prismaInitCmdFull = `prisma init --datasource-provider ${plan.provider}${plan.installPrismaSkills ? "" : " --no-skills"}`;

    // Build commands list in logical execution order:
    // 1. Dependencies installation
    // 2. Prisma init (only if init required)
    // 3. prisma db push (SQLite only)
    // 4. prisma generate
    // NOTE: .env write and package.json scripts are internal actions,
    // already covered by Environment: and Scripts Added: sections
    const commandsList: string[] = [];
    // 1. Dependencies
    commandsList.push(...depCmds);
    // 2. Prisma init (only if init required)
    if (plan.initRequired) {
      commandsList.push(`$ ${prismaInitCmdFull}`);
    }
    // 3. prisma db push (SQLite only)
    if (plan.provider === "sqlite") {
      commandsList.push("$ prisma db push");
    }
    // 4. prisma generate
    commandsList.push("$ prisma generate --no-hints");

    // Build created files list for summary - include all generated files
    // In dry-run, also show prisma-owned files that would be created
    const allCreatedFiles = [
      ...execResult.created,
      // Also include prisma-owned files if init required (both dry-run and real)
      ...(plan.initRequired ? ["prisma/schema.prisma", "prisma7.config.ts"] : []),
    ];

    // Build environment action description
    // Check if existing .env has a placeholder DATABASE_URL (written by DXG previously)
    let envHasPlaceholder = false;
    if (plan.envExists && plan.envHasDatabaseUrl && plan.envContent) {
      const { providerPlaceholders } = await import("@dxgjs/database-meta");
      const providerPlaceholder = providerPlaceholders[plan.provider];
      if (providerPlaceholder) {
        const placeholderLine = `DATABASE_URL="${providerPlaceholder}"`;
        envHasPlaceholder = plan.envContent.includes(placeholderLine);
      }
    }

    let envActionDesc: "created" | "appended" | "preserved" | "skipped" = "skipped";
    if (plan.envNeedsDatabaseUrl) {
      if (!plan.envExists) {
        envActionDesc = "created";
      } else if (envHasPlaceholder) {
        envActionDesc = "preserved"; // placeholder replaced with user URL
      } else {
        envActionDesc = "appended";
      }
    }

    // Existing Prisma setup description
    const existingPrismaSetup = prismaState.installed
      ? `Prisma ${prismaState.provider ?? "unknown"}`
      : "none";

    summarizeDatabase({
      createdFiles: allCreatedFiles,
      updatedFiles: execResult.updated,
      skippedFiles: execResult.skipped,
      conflictFiles: execResult.conflicts.map((c) => c.path),
      schemaAction: plan.initRequired ? "created" : "skipped", // Don't show "merged" - just "created" or "skipped"
      envAction: envActionDesc,
      scriptsAdded,
      commandsRun: commandsList,
      errors: execResult.warnings,
      warnings: execResult.warnings,
      detectedProvider: existingPrismaSetup,
      requestedProvider: answers.provider as string,
      dryRun: ctx.dryRun,
      packageManager: ctx.awareness.packageManager,
      helperPath: plan.helperPath,
    });

    // ============================================================
    // NEXT STEPS — Clean numbered format matching dxg add auth
    // ============================================================
    const { providerPlaceholders } = await import("@dxgjs/database-meta");
    const placeholder = providerPlaceholders[answers.provider as string] ?? "";
    const isSqlite = answers.provider === "sqlite";

    // Extract actual DATABASE_URL from the planned .env line (envDatabaseUrlLine)
    // This contains the user-provided URL if provided, or the placeholder if not.
    let displayUrl = placeholder;
    if (plan.envDatabaseUrlLine) {
      const dbUrlMatch = plan.envDatabaseUrlLine.match(/^DATABASE_URL=["']?([^"'\s]+)["']?/);
      if (dbUrlMatch) {
        displayUrl = dbUrlMatch[1];
      }
    }

    const steps: string[] = [];

    if (isSqlite) {
      // SQLite: no external connection needed, dev.db created on first db:push
      steps.push(
        pc.bold("1. Push schema to database (creates dev.db):") +
          `\n   ${pc.cyan(`${pmAdd.replace(" add", "")} db:push`)}`,
      );
      steps.push(
        pc.bold("2. Generate Prisma Client:") +
          `\n   ${pc.cyan(`${pmAdd.replace(" add", "")} db:generate`)}`,
      );
      steps.push(
        pc.bold("3. Open Prisma Studio:") +
          `\n   ${pc.cyan(`${pmAdd.replace(" add", "")} db:studio`)}`,
      );
    } else {
      // Server providers: configure connection based on envWrotePlaceholder
      const wrotePlaceholder = plan.envWrotePlaceholder === true;
      const stepTitle = wrotePlaceholder
        ? "Configure your connection in .env:"
        : "Verify your connection in .env";
      const instruction = wrotePlaceholder
        ? `Edit ${pc.cyan(".env")} and replace the placeholder:`
        : `Ensure ${pc.cyan(".env")} has your connection string:`;

      steps.push(
        pc.bold(`1. ${stepTitle}`) +
          `\n   ${instruction}` +
          `\n   ${pc.cyan(`DATABASE_URL="${displayUrl}"`)}`,
      );

      // Step 2: Push schema to database
      steps.push(
        pc.bold("2. Push schema to database:") +
          `\n   ${pc.cyan(`${pmAdd.replace(" add", "")} db:push`)}`,
      );

      // Step 3: Generate Prisma Client
      steps.push(
        pc.bold("3. Generate Prisma Client:") +
          `\n   ${pc.cyan(`${pmAdd.replace(" add", "")} db:generate`)}`,
      );

      // Step 4: Open Prisma Studio
      steps.push(
        pc.bold("4. Open Prisma Studio:") +
          `\n   ${pc.cyan(`${pmAdd.replace(" add", "")} db:studio`)}`,
      );
    }

    // Provider-specific tips (as dimmed notes after the numbered steps)
    const tips: string[] = [];
    if (answers.provider === "postgresql") {
      tips.push(
        pc.dim(
          "Tip: For Neon/Supabase: use pooled URL (port 6543) for runtime via DATABASE_URL, direct URL (port 5432) for CLI via DIRECT_URL",
        ),
      );
    } else if (answers.provider === "planetscale") {
      tips.push(
        pc.dim(
          'Warning: PlanetScale requires `relationMode = "prisma"` in schema.prisma (MySQL protocol).',
        ),
      );
      tips.push(
        pc.dim(
          "   Schema changes use PlanetScale's deploy request workflow, not prisma migrate.",
        ),
      );
    } else if (answers.provider === "prismapostgres") {
      tips.push(
        pc.dim(
          "Tip: Prisma Postgres uses pooled connection: pooled.db.prisma.io (PgBouncer).",
        ),
      );
      tips.push(pc.dim("   Migrations use direct host: db.prisma.io."));
    } else if (answers.provider === "cockroachdb") {
      tips.push(pc.dim("Tip: CockroachDB uses port 26257 with sslmode=require."));
    } else if (answers.provider === "mysql") {
      tips.push(
        pc.dim(
          "Tip: For SSL: add ?sslcert=./cert.pem&sslaccept=strict to the URL.",
        ),
      );
    } else if (answers.provider === "sqlserver") {
      tips.push(
        pc.dim(
          "Tip: SQL Server uses semicolon syntax: sqlserver://host:1433;database=db;user=user;password=pass;encrypt=true",
        ),
      );
    }

    // Add docs link
    tips.push(pc.dim(`Docs: ${getDocsUrl(answers.provider as string)}`));

    // Combine steps and tips
    const nextStepsContent = steps.join("\n\n") + (tips.length > 0 ? "\n\n" + tips.join("\n") : "");

    // Render Next steps in a separate note box
    note(nextStepsContent, "Next Steps");

    // ============================================================
    // OUTRO — Single line format matching dxg add auth
    // ============================================================
    const providerInfo = providerData[answers.provider as keyof typeof providerData];
    const providerName = providerInfo?.displayName ?? answers.provider;
    const adapterName = providerInfo?.adapterPackage ?? "unknown";
    const clientPath = plan.helperPath;
    if (ctx.dryRun) {
      outro(
        `└  ${pc.green("✓")} Dry run complete! No changes were made. Provider: ${pc.cyan(providerName)} | Adapter: ${pc.cyan(adapterName)}`,
      );
    } else {
      outro(
        `└  ${pc.green("✓")} Database setup complete! Provider: ${pc.cyan(providerName)} | Adapter: ${pc.cyan(adapterName)} | Client: ${pc.cyan(clientPath)}`,
      );
    }
  } catch (error) {
    // Handle cancellation - propagate to CLI for consistent rendering
    if (isCancel(error)) {
      throw error;
    }

    // Handle other errors — the CLI's error formatter prints the message;
    // the outro marks the Clack boundary without duplicating it (red for error).
    outro(pc.red(`Failed to setup database for ${answers.provider}`));
    throw error;
  }
}

// Type for the plan returned by planDatabase
export type PlanDatabaseResult = ReturnType<
  typeof import("./index").planDatabase
>;
