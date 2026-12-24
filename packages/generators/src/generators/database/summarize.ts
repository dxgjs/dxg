
import { TerminalRenderer, type OperationSummaryData, type NextStepsData, type OutroData } from "@dxgjs/terminal";
import pc from "picocolors";
import { providerPlaceholders } from "@dxgjs/database-meta";

export interface SummarizeDatabaseOptions {
  /** Files created during execution */
  createdFiles: string[];
  /** Files updated during execution */
  updatedFiles: string[];
  /** Files skipped (already existed with same content) */
  skippedFiles: string[];
  /** Files with conflicts (need --force) */
  conflictFiles: string[];
  /** Schema action performed: "created" | "skipped" (no "merged" shown) */
  schemaAction: "created" | "skipped";
  /** Environment action: "created" | "appended" | "preserved" | "skipped" */
  envAction: "created" | "appended" | "preserved" | "skipped";
  /** Scripts added to package.json */
  scriptsAdded: string[];
  /** Commands executed (or planned in dry-run) - real CLI commands with package manager */
  commandsRun: string[];
  /** Errors encountered */
  errors: string[];
  /** Warnings (e.g., .gitignore not covering .env with real DATABASE_URL) */
  warnings?: string[];
  /** Existing Prisma setup description (e.g., "Prisma postgresql" or "none") */
  detectedProvider?: string;
  /** Existing Prisma setup info (e.g., "Prisma postgresql" or "none") */
  prismaSetup?: string;
  /** Requested provider from user input */
  requestedProvider?: string;
  /** Whether this is a dry-run */
  dryRun?: boolean;
  /** Package manager name (pnpm, npm, yarn, bun) */
  packageManager?: string;
  /** Helper path for client file location */
  helperPath?: string;
  /** Whether running in non-interactive mode (suppresses intro) */
  nonInteractive?: boolean;
  /** Whether DXG wrote a placeholder DATABASE_URL to .env */
  envWrotePlaceholder?: boolean;
  /** The DATABASE_URL line that was written to .env (placeholder or real URL) */
  envDatabaseUrlLine?: string;
  /** Whether the user provided a databaseUrl (vs DXG generating a placeholder) */
  userProvidedDatabaseUrl?: boolean;
  /** Whether the user chose to install Prisma agent skills */
  installPrismaSkills?: boolean;
  /** Database scripts selection (recommended, customize, skip) */
  databaseScripts?: string;
  /** Whether user provided a database URL */
  hasDatabaseUrl?: boolean;
}

/**
 * Summarizes the database generator operation.
 * Delegates to TerminalRenderer.renderCompleteFlow for consistent UX.
 * Importers/callers: prisma-flow.ts (setupPrismaFlow) calls this after executeDatabase
 * Affected API: summarizeDatabase() - changes OperationSummaryData structure (detected, prismaSetup, commandsRun)
 * Data schemas: SummarizeDatabaseOptions interface, OperationSummaryData, NextStepsData, OutroData from @dxgjs/terminal
 * User instruction: "Restore beautiful UX/UI lost during TerminalRenderer migration - match AVANT output format exactly"
 */
export function summarizeDatabase(options: SummarizeDatabaseOptions): void {
  const {
    createdFiles,
    updatedFiles,
    skippedFiles,
    conflictFiles,
    schemaAction,
    envAction,
    scriptsAdded,
    commandsRun,
    errors,
    warnings,
    detectedProvider,
    prismaSetup,
    dryRun,
    packageManager,
    helperPath,
    requestedProvider,
    envWrotePlaceholder,
    envDatabaseUrlLine,
    userProvidedDatabaseUrl,
  } = options;

  const pm = packageManager ?? "unknown";
  // For command prefix in dry-run: use fallback (npm) when detected is "unknown"
  // This ensures commands show "npx prisma..." instead of "unknown prisma..."
  const pmForCommands = pm === "unknown" && dryRun ? "npm" : pm;
  const isSqlite = requestedProvider === "sqlite";
  const providerDisplay = requestedProvider ?? detectedProvider ?? "unknown";

  // Strip leading $ from commands to avoid double $ in output
  const normalizedCommandsRun = commandsRun.map((c) => {
    const normalized = c.replace(/^\$+\s*/, "");
    // If command already starts with package manager command, keep as is
    if (
      normalized.startsWith("pnpm ") ||
      normalized.startsWith("npm ") ||
      normalized.startsWith("yarn ") ||
      normalized.startsWith("bunx ") ||
      normalized.startsWith("npx ")
    ) {
      return normalized;
    }
    // Otherwise prepend package manager command
    const pmCmd = pmForCommands === "bun" ? "bunx" : pmForCommands === "npm" ? "npx" : pmForCommands;
    return `${pmCmd} ${normalized}`;
  });

  // Build OperationSummaryData (matching the exact type from @dxgjs/terminal)
  const summaryData: OperationSummaryData = {
    title: "Database Setup",
    detected: detectedProvider ?? "none",
    prismaSetup: prismaSetup ?? "none",
    requested: requestedProvider ?? "unknown",
    created: createdFiles,
    updated: updatedFiles,
    schemaAction: schemaAction === "created" ? "created" : "skipped",
    envAction,
    scriptsAdded,
    commandsRun: normalizedCommandsRun,
    skipped: skippedFiles,
    conflicts: conflictFiles,
    errors,
    warnings: warnings ?? [],
    dryRun: dryRun ?? false,
    packageManager: pm,
    generatorType: "database",
  };

  // Build NextStepsData - conditional based on what was written to .env
  // Show Next Steps in both dry-run and real runs (matching auth generator behavior)
  const steps: NextStepsData["steps"] = [];
  let stepNumber = 1;

  // Get provider-specific placeholder
  const placeholder = providerPlaceholders[requestedProvider ?? ""] ?? "";

  // Determine if we should show placeholder instruction
  // In dry-run, we show the placeholder instruction because that's what would be written
  const showPlaceholderInstruction = dryRun ? true : envWrotePlaceholder === true;
  const configureStepTitle = showPlaceholderInstruction
    ? "Configure your connection"
    : "Configure your connection string";

  // SQLite doesn't need .env configuration (uses file: URL)
  if (!isSqlite) {
    // Provider-specific configuration steps
    if (requestedProvider === "mysql") {
      // MySQL uses individual params pattern: writes DATABASE_URL + individual vars
      steps.push({
        number: stepNumber++,
        title: `${configureStepTitle}`,
        envLines: [
          `DATABASE_HOST="HOST"`,
          `DATABASE_USER="USER"`,
          `DATABASE_PASSWORD="PASSWORD"`,
          `DATABASE_NAME="DATABASE"`,
          `DATABASE_PORT="3306"`,
          `DATABASE_URL="${placeholder}"`,
        ],
      });
    } else if (requestedProvider === "sqlserver") {
      // SQL Server uses individual params pattern
      steps.push({
        number: stepNumber++,
        title: `${configureStepTitle}`,
        envLines: [
          `HOST="HOST"`,
          `DB_USER="USER"`,
          `DB_PASSWORD="PASSWORD"`,
          `DB_NAME="DATABASE"`,
          `DATABASE_URL="${placeholder}"`,
        ],
      });
    } else {
      // Other server providers (postgresql, planetscale, cockroachdb, prismapostgres)
      // use DATABASE_URL only
      steps.push({
        number: stepNumber++,
        title: `${configureStepTitle}`,
        envLines: [`DATABASE_URL="${placeholder}"`],
      });
    }
  }

  // SQLite: db push creates dev.db file
  if (isSqlite) {
    steps.push(
      { number: stepNumber++, title: "Push schema to database (creates dev.db)", command: "pnpm run db:push" },
    );
  } else {
    steps.push(
      { number: stepNumber++, title: "Push schema to database:", command: "pnpm run db:push" },
    );
  }

  steps.push(
    { number: stepNumber++, title: "Generate Prisma Client:", command: "pnpm run db:generate" },
  );

  // Open Prisma Studio step
  steps.push(
    { number: stepNumber, title: "Open Prisma Studio:", command: "pnpm run db:studio" },
  );

  const tips: string[] = dryRun
    ? ["Run without --dry-run to apply changes"]
    : [
        "Check the generated Prisma schema and .env file",
        ...(userProvidedDatabaseUrl && envDatabaseUrlLine && !isSqlite
          ? [
              `Ensure .env has your connection string: ${envDatabaseUrlLine.replace(/^DATABASE_URL\s*=\s*["']?/, "").replace(/["']?$/, "")}`,
            ]
          : []),
      ];

  // Add provider-specific tips (matching old behavior)
  if (requestedProvider === "postgresql") {
    tips.push(
      "Tip: For Neon/Supabase: use pooled URL (port 6543) for runtime via DATABASE_URL, direct URL (port 5432) for CLI via DIRECT_URL",
    );
  } else if (requestedProvider === "planetscale") {
    tips.push(
      'Warning: PlanetScale requires `relationMode = "prisma"` in schema.prisma (MySQL protocol).',
    );
    tips.push(
      "   Schema changes use PlanetScale's deploy request workflow, not prisma migrate.",
    );
  } else if (requestedProvider === "prismapostgres") {
    tips.push(
      "Tip: Prisma Postgres uses pooled connection: pooled.db.prisma.io (PgBouncer).",
    );
    tips.push("   Migrations use direct host: db.prisma.io.");
  } else if (requestedProvider === "cockroachdb") {
    tips.push("Tip: CockroachDB uses port 26257 with sslmode=require.");
  } else if (requestedProvider === "mysql") {
    tips.push("Tip: For SSL: add ?sslcert=./cert.pem&sslaccept=strict to the URL.");
  } else if (requestedProvider === "sqlserver") {
    tips.push("Tip: SQL Server uses semicolon syntax: sqlserver://host:1433;database=db;user=user;password=pass;encrypt=true");
  }

  const nextStepsData: NextStepsData = {
    steps,
    tips,
    // No docsUrl - don't show docs link
  };

  // Build OutroData - match AVANT format
  let outroMessage = pc.green("✓ Database setup complete!") + "\n";
  outroMessage += `Database provider: ${pc.cyan(providerDisplay)}`;
  const schemaStatus = schemaAction === "created" ? "created" : "preserved";
  outroMessage += ` | Schema: ${schemaStatus === "created" ? pc.green("created") : pc.yellow("preserved")}`;
  outroMessage += ` | Client: ${pc.cyan(helperPath ?? "lib/prisma.ts")}`;

  const outroData: OutroData = {
    success: errors.length === 0,
    dryRun: dryRun ?? false,
    generatorType: "database",
    databaseProvider: providerDisplay,
    schemaStatus: schemaStatus as "created" | "preserved",
    clientPath: helperPath ?? "lib/prisma.ts",
    customMessage: outroMessage,
  };

  // Render using TerminalRenderer
  TerminalRenderer.renderCompleteFlow({
    summary: summaryData,
    nextSteps: nextStepsData,
    outro: outroData,
  });
}