import type { Command } from "commander";
import { join } from "path";
import { pathExists } from "@dxgjs/fs";
import { isCancel, cancel, intro, note } from "@dxgjs/prompts";
import { generators, type Generator, type GeneratorExecutionResult } from "@dxgjs/generators";
import { authPrompts } from "@dxgjs/generators/auth";
import { databasePrompts } from "@dxgjs/generators/database";
import {
  formatError,
  DXGError,
  ValidationError,
  isExpectedError,
  getBugReportUrl,
} from "@dxgjs/errors";
import { TerminalRenderer } from "@dxgjs/terminal";
import type { GeneratorContext } from "@dxgjs/generators";
import type { ProjectAwareness } from "@dxgjs/workspace";
import {
  type CommanderOptions,
  detectProjectAwarenessSilently,
  validateProjectExists,
  prepareContext,
  runInTargetDirectory,
  findProjectRoot,
  validateFrameworkSupport,
} from "../generator-run";
import pc from "picocolors";
import pkg from "../../package.json" with { type: "json" };

/**
 * Builds imperative CLI help description from GeneratorPrompt.
 * Falls back to prompt.message if helpDescription is not provided.
 * Defensive: if the prompt definition is missing (e.g. stale build or renamed
 * prompt), returns a neutral label instead of crashing the whole CLI at load
 * time (which would break even `dxg --version`).
 */
function getHelpDescription(prompt: typeof authPrompts[number] | undefined): string {
  return prompt?.helpDescription ?? prompt?.message ?? "Configure this option";
}

/**
 * Returns the intro banner label for a generator. Unknown generators get a
 * neutral label so a failure is never attributed to the wrong generator type.
 */
function setupIntroLabel(generatorName: string): string {
  switch (generatorName) {
    case "db":
    case "database":
      return " DXG Database Setup ";
    case "auth":
      return " DXG Auth Setup ";
    default:
      return " DXG Setup ";
  }
}

/**
 * Formats generator execution result for JSON output.
 */
function formatGeneratorOutputJSON(generatorName: string, result: GeneratorExecutionResult): object {
  return {
    generator: generatorName,
    success: result.success,
    dryRun: result.dryRun,
    generatorType: result.generatorType,
    createdFiles: result.createdFiles ?? [],
    updatedFiles: result.updatedFiles ?? [],
    skippedFiles: result.skippedFiles ?? [],
    conflicts: result.conflicts ?? [],
    commandsRun: result.commandsRun ?? [],
    wouldRun: result.wouldRun ?? [],
    warnings: result.warnings ?? [],
    errors: result.errors ?? [],
    timestamp: new Date().toISOString(),
  };
}

/**
 * Registers the `add` command with isolated subcommands for each generator.
 */
export function registerAddCommand(program: Command): void {
  const addCmd = program
    .command("add [generator]")
    .description("Add a generator to the Next.js App Router project")
    .option("--dry-run", "Run a simulation without modifying files")
    .option("--force", "Overwrite existing conflicting files")
    .option(
      "--non-interactive",
      "Disable prompts and fail if required flags are missing",
    )
    .option(
      "--json",
      "Output machine-readable JSON instead of human-readable output",
    )
    .addHelpText(
      "after",
      `
Available generators:
${generators
  .map((g) => `  ${g.command}${g.name !== g.command ? `, ${g.name}` : ""}     ${g.description}`)
  .join("\n")}

Run "dxg add <generator> --help" for generator-specific options and examples.
`,
    );

  // ========================================================================
  // AUTH SUBCOMMAND
  // ========================================================================
  const authCmd = addCmd
    .command("auth")
    .alias("authentication")
    .description("Add Better Auth with React Email to Next.js App Router")
    // Auth-specific options (imperative descriptions from helpDescription)
    .option(
      "--auth-client-path <path>",
      `${getHelpDescription(authPrompts.find((p) => p.name === "authClientPath")!)} (default: "lib/auth-client.ts")`,
    )
    .option(
      "--auth-helper-path <path>",
      `${getHelpDescription(authPrompts.find((p) => p.name === "authHelperPath")!)} (default: "lib/auth.ts")`,
    )
    .option(
      "--auth-scripts <mode>",
      `${getHelpDescription(authPrompts.find((p) => p.name === "authScripts")!)} (default: "recommended")`,
    )
    .option(
      "--email-dir <path>",
      `${getHelpDescription(authPrompts.find((p) => p.name === "emailDir")!)} (default: "emails")`,
    )
    .option(
      "--email-provider <provider>",
      `${getHelpDescription(authPrompts.find((p) => p.name === "emailProvider")!)}`,
    )
    .option(
      "--enable-email-password",
      `${getHelpDescription(authPrompts.find((p) => p.name === "enableEmailPassword")!)} (default: true)`,
    )
    .option(
      "--enable-email-verification",
      `${getHelpDescription(authPrompts.find((p) => p.name === "enableEmailVerification")!)} (default: true)`,
    )
    .option(
      "--add-middleware",
      `${getHelpDescription(authPrompts.find((p) => p.name === "addMiddleware")!)} (default: true)`,
    )
    .option(
      "--social-providers <providers>",
      `${getHelpDescription(authPrompts.find((p) => p.name === "socialProviders")!)} (comma-separated, e.g., "github,google")`,
    )
    .option(
      "--plugins <plugins>",
      `${getHelpDescription(authPrompts.find((p) => p.name === "plugins")!)} (comma-separated, e.g., "twoFactor,organization")`,
    )
    .option(
      "--install-auth-skills",
      `${getHelpDescription(authPrompts.find((p) => p.name === "installAuthSkills")!)} (default: false)`,
    )
    .option(
      "--json",
      "Output machine-readable JSON instead of human-readable output",
    )
    .addHelpText(
      "after",
      `
Examples:
  # Interactive setup
  $ dxg add auth

  # Full non-interactive setup (CI / scripts)
  $ dxg add auth --non-interactive --email-provider resend --no-add-middleware

  # Preview changes without writing files
  $ dxg add auth --dry-run
`,
    );

  // ========================================================================
  // DATABASE SUBCOMMAND
  // ========================================================================
  const dbCmd = addCmd
    .command("db")
    .alias("database")
    .description("Add Prisma ORM with a selected database provider")
    // Database-specific options
    .option(
      "--orm <type>",
      `${getHelpDescription(databasePrompts.find((p) => p.name === "orm")!)} (default: "prisma")`,
    )
    .option(
      "--provider <value>",
      `${getHelpDescription(databasePrompts.find((p) => p.name === "provider")!)}`,
    )
    .option(
      "--database-url <url>",
      `${getHelpDescription(databasePrompts.find((p) => p.name === "databaseUrl")!)}`,
    )
    .option(
      "--helper-path <path>",
      `${getHelpDescription(databasePrompts.find((p) => p.name === "helperPath")!)} (default: "lib/prisma.ts")`,
    )
    .option(
      "--database-scripts <mode>",
      `${getHelpDescription(databasePrompts.find((p) => p.name === "databaseScripts")!)} (default: "recommended")`,
    )
    .option(
      "--install-prisma-skills",
      `${getHelpDescription(databasePrompts.find((p) => p.name === "installPrismaSkills")!)} (default: false)`,
    )
    .option(
      "--json",
      "Output machine-readable JSON instead of human-readable output",
    )
    .addHelpText(
      "after",
      `
Examples:
  # Interactive setup
  $ dxg add db

  # Quick PostgreSQL setup
  $ dxg add db --provider postgresql

  # Non-interactive setup with connection URL
  $ dxg add db --non-interactive --provider postgresql --database-url "postgresql://user:pass@localhost:5432/mydb"

  # Preview changes without writing files
  $ dxg add db --dry-run
`,
    );

  // ========================================================================
  // ACTION HANDLERS
  // ========================================================================
  const runGenerator = async (
    generatorName: string,
    _options: CommanderOptions,
    cmd: Command,
  ) => {
    // Merge local options with the root's global options so flags given
    // before the subcommand (e.g. `dxg --dry-run add db`) are honored
    // too. Commander's root parser consumes the flag wherever it appears;
    // without this merge the action would only see options declared
    // locally on this command, and root-level flags would be silently
    // dropped (the classic `dxg add db --dry-run` prompt bug).
    const mergedOptions = cmd.optsWithGlobals() as CommanderOptions;

    const targetDir = process.cwd();
    const projectRoot = await findProjectRoot(targetDir);
    const isDryRun = mergedOptions.dryRun === true;

    let awareness: ProjectAwareness | undefined;
    let introShown = false;
    const isJson = mergedOptions.json === true;

    try {
      // Use silent detection for dry-run (handles missing package.json gracefully)
      // Use strict validation for real runs (throws clear error if no package.json)
      awareness = isDryRun
        ? await detectProjectAwarenessSilently(projectRoot)
        : await validateProjectExists(projectRoot);

      // Ensure a real project exists (package.json) even in dry-run mode.
      // detectProjectAwarenessSilently swallows the "package.json not found"
      // error and returns a minimal awareness, which would let validateFrameworkSupport
      // pass silently on detected: false. Guard here so an empty directory cannot
      // slip through without a project.
      if (!(await pathExists(join(projectRoot, "package.json")))) {
        throw new ValidationError(
          `No package.json found in ${projectRoot}. Run this command from the root of your project.`
        );
      }

      // Validate framework support (App Router only)
      await validateFrameworkSupport(awareness);

      // Build generatorMap dynamically from the generators registry
      // Supports both command (primary) and name as aliases
      const generatorMap: Record<string, Generator> = {};
      for (const g of generators) {
        generatorMap[g.command] = g;
        // Also support name as alias (e.g., "database" for "db")
        if (g.name !== g.command) {
          generatorMap[g.name] = g;
        }
      }

      const generator = generatorMap[generatorName];
      if (!generator) {
        throw new ValidationError(`Unknown generator: ${generatorName}`);
      }

      // Build initial answers from CLI options and package.json
      const configAnswers = {
        name: awareness.packageJson.name,
        version: awareness.packageJson.version,
      };
      const cliAnswers = { ...mergedOptions, ...configAnswers };

      // Show the generator intro once (centralized here so validation errors
      // thrown before the generator runs still get a consistent intro).
      // Skip intro in JSON mode
      if (!isJson) {
        intro(pc.bgCyan(pc.black(setupIntroLabel(generatorName))));
      }
      introShown = true;

      let executionResult: GeneratorExecutionResult | undefined;

      // Run generator in project root directory
      await runInTargetDirectory(projectRoot, async () => {
        const context = await prepareContext(mergedOptions, awareness!);
        // Cast context to match GeneratorContext expected by generators
        // The context has all required properties (fs, logger, templates, awareness, etc.)
        const result = await generator.run(cliAnswers, context as GeneratorContext);
        // generator.run() returns void | GeneratorExecutionResult; handle void case
        executionResult = result ?? {
          success: true,
          dryRun: isDryRun,
          createdFiles: [],
          updatedFiles: [],
          skippedFiles: [],
          conflicts: [],
          commandsRun: [],
          wouldRun: [],
          warnings: [],
          errors: [],
          generatorType: generatorName,
        };
      });

      // Output JSON if requested
      if (isJson && executionResult) {
        console.log(JSON.stringify(formatGeneratorOutputJSON(generatorName, executionResult), null, 2));
      }

      // Natural exit (code 0)
    } catch (err) {
      // A Clack cancellation (Ctrl+C during a prompt) is a clean user exit,
      // not an error. Render the cancellation message once at the top level
      // for consistent styling, then exit cleanly.
      if (isCancel(err)) {
        cancel("Operation cancelled");
        return;
      }

      // All DXG errors (validation, unsupported provider, etc.) are rendered
      // in a styled box via note() + outro(), consistent with the success
      // output style. This avoids raw Node.js stack traces leaking to the user.
      if (err instanceof DXGError) {
        // Show intro only if the generator hasn't already displayed it
        // (errors thrown before generator.run(), e.g. missing package.json).
        if (!introShown) {
          intro(pc.bgCyan(pc.black(setupIntroLabel(generatorName))));
        }

        note(formatError(err), pc.red("Error"));

        // Route the failure outro through TerminalRenderer so every outro in the
        // CLI is formatted by OutroRenderer instead of raw outro() calls.
        // generatorType does not influence outro rendering
        // (OutroRenderer.format never reads it); for an unknown generator there
        // is no type to attribute, so the message stays neutral: "setup failed".
        let setupType: string | undefined;
        if (generatorName === "db" || generatorName === "database") {
          setupType = "Database";
        } else if (generatorName === "auth") {
          setupType = "Auth";
        }

        TerminalRenderer.renderOutro({
          success: false,
          dryRun: isDryRun,
          generatorType: setupType === "Database" ? "database" : "auth",
          customMessage: setupType ? `${setupType} setup failed` : "setup failed",
        });

        // Output JSON if requested
        if (isJson) {
          console.log(
            JSON.stringify(
              formatGeneratorOutputJSON(generatorName, {
                success: false,
                dryRun: isDryRun,
                createdFiles: [],
                updatedFiles: [],
                skippedFiles: [],
                conflicts: [],
                commandsRun: [],
                wouldRun: [],
                warnings: [],
                errors: [{ code: err.code, message: err.message }],
                generatorType: generatorName,
              }),
              null,
              2
            )
          );
        }

        process.exitCode = 1;
        return;
      }

      // Non-DXG errors (unexpected bugs): raw formatError output + bug report link.
      console.error(formatError(err));

      if (!isExpectedError(err)) {
        const bugReportUrl = getBugReportUrl(err, {
          cliVersion: pkg.version,
          framework: awareness!.framework,
        });
        if (bugReportUrl) {
          console.error(pc.dim(`\nIf this is unexpected, please report it:`));
          console.error(pc.underline(bugReportUrl));
        }
      }

      process.exitCode = 1;
    }
  };

  // Auth subcommand action
  // Commander passes (options, command) to subcommand actions
  authCmd.action(async (options, cmd) => {
    await runGenerator("auth", options, cmd);
  });

  // Database subcommand action
  dbCmd.action(async (options, cmd) => {
    await runGenerator("db", options, cmd);
  });

  // Parent add command action (when no subcommand specified)
  addCmd.action(async (generatorName, _options, cmd) => {
    if (!generatorName) {
      // Show help when no generator specified
      cmd.help();
      return;
    }
    // Support legacy direct generator name (e.g., `dxg add auth` without subcommand)
    // This maintains backward compatibility
    await runGenerator(generatorName, _options, cmd);
  });
}