import { TerminalRenderer, type OperationSummaryData, type NextStepsData, type OutroData } from "@dxgjs/terminal";
import pc from "picocolors";

export interface SummarizeDrizzleDatabaseOptions {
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
  /** Existing Drizzle setup description (e.g., "Drizzle postgresql" or "none") */
  detectedProvider?: string;
  /** Existing Drizzle setup info (e.g., "Drizzle postgresql" or "none") */
  drizzleSetup?: string;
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
  /** Whether the user chose to install Drizzle skills (not applicable) */
  installDrizzleSkills?: boolean;
  /** Database scripts selection (recommended, customize, skip) */
  databaseScripts?: string;
  /** Whether user provided a database URL */
  hasDatabaseUrl?: boolean;
}

/**
 * Summarizes the Drizzle database generator operation.
 * Delegates to TerminalRenderer.renderCompleteFlow for consistent UX.
 */
export function summarizeDrizzleDatabase(options: SummarizeDrizzleDatabaseOptions): void {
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
    drizzleSetup,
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

  // Build OperationSummaryData
  const summaryData: OperationSummaryData = {
    title: "Database Setup (Drizzle)",
    detected: detectedProvider ?? "none",
    prismaSetup: drizzleSetup ?? "none", // Reuse prismaSetup field for display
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
  const steps: NextStepsData["steps"] = [];
  let stepNumber = 1;

  // Determine if we should show placeholder instruction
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
          `DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/DATABASE"`,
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
          `DATABASE_URL="sqlserver://HOST:1433;database=DATABASE;user=USER;password=PASSWORD;encrypt=true"`,
        ],
      });
    } else if (requestedProvider === "planetscale") {
      // PlanetScale uses HTTP connection
      steps.push({
        number: stepNumber++,
        title: `${configureStepTitle}`,
        envLines: [
          `DATABASE_URL="mysql://USER:PASSWORD@HOST/DATABASE?sslaccept=strict"`,
        ],
      });
    } else {
      // Other server providers (postgresql, cockroachdb, prismapostgres)
      // use DATABASE_URL only
      steps.push({
        number: stepNumber++,
        title: `${configureStepTitle}`,
        envLines: [`DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require"`],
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
    { number: stepNumber++, title: "Generate Drizzle migrations:", command: "pnpm run db:generate" },
  );

  // Open Drizzle Studio step
  steps.push(
    { number: stepNumber, title: "Open Drizzle Studio:", command: "pnpm run db:studio" },
  );

  const tips: string[] = dryRun
    ? ["Run without --dry-run to apply changes"]
    : [
        "Check the generated Drizzle schema and .env file",
        ...(userProvidedDatabaseUrl && envDatabaseUrlLine && !isSqlite
          ? [
              `Ensure .env has your connection string: ${envDatabaseUrlLine.replace(/^DATABASE_URL\s*=\s*["']?/, "").replace(/["']?$/, "")}`,
            ]
          : []),
      ];

  // Add provider-specific tips
  if (requestedProvider === "postgresql") {
    tips.push(
      "Tip: For Neon/Supabase: use pooled URL (port 6543) for runtime via DATABASE_URL, direct URL (port 5432) for CLI via DIRECT_URL",
    );
  } else if (requestedProvider === "planetscale") {
    tips.push(
      'Warning: PlanetScale requires HTTP connection via @planetscale/database.',
    );
    tips.push(
      "   Schema changes use PlanetScale's deploy request workflow, not drizzle-kit push for production.",
    );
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

  // Build OutroData
  const schemaStatus = schemaAction === "created" ? "created" : "preserved";
  const outroMessage = pc.green("Drizzle database setup complete!");

  const outroData: OutroData = {
    success: errors.length === 0,
    dryRun: dryRun ?? false,
    generatorType: "database",
    databaseProvider: providerDisplay,
    schemaStatus: schemaStatus as "created" | "preserved",
    clientPath: helperPath ?? "lib/db.ts",
    customMessage: outroMessage,
  };

  // Render using TerminalRenderer
  TerminalRenderer.renderCompleteFlow({
    summary: summaryData,
    nextSteps: nextStepsData,
    outro: outroData,
  });
}