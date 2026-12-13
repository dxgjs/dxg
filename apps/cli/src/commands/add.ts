import type { Command } from "commander";
import { isCancel, cancel, note, outro } from "@dxgjs/prompts";
import { generators, type Generator } from "@dxgjs/generators";
import { authPrompts } from "@dxgjs/generators/auth";
import { databasePrompts } from "@dxgjs/generators/database";
import {
  formatError,
  ValidationError,
  ProviderMismatchError,
  isExpectedError,
  getBugReportUrl,
} from "@dxgjs/errors";
import type { GeneratorContext } from "@dxgjs/generators";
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
 */
function getHelpDescription(prompt: typeof authPrompts[number]): string {
  return prompt.helpDescription ?? prompt.message;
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
      `${getHelpDescription(authPrompts.find((p) => p.name === "emailDir")!)} (default: "lib/email")`,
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
      "--install-auth-skills",
      `${getHelpDescription(authPrompts.find((p) => p.name === "installAuthSkills")!)} (default: false)`,
    )
    .option(
      "--plugins <plugins>",
      `${getHelpDescription(authPrompts.find((p) => p.name === "plugins")!)}`,
    )
    .option(
      "--social-providers <providers>",
      `${getHelpDescription(authPrompts.find((p) => p.name === "socialProviders")!)}`,
    )
    .addHelpText(
      "after",
      `
Examples:
  # Interactive setup
  $ dxg add auth

  # Setup with social providers and plugins
  $ dxg add auth --social-providers github,google --plugins twoFactor,organization

  # Full non-interactive setup (CI / scripts)
  $ dxg add auth --non-interactive --email-provider resend --social-providers github --no-add-middleware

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

    // Use silent detection for dry-run (handles missing package.json gracefully)
    // Use strict validation for real runs (throws clear error if no package.json)
    const awareness = isDryRun
      ? await detectProjectAwarenessSilently(projectRoot)
      : await validateProjectExists(projectRoot);

    try {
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

      // Run generator in project root directory
      await runInTargetDirectory(projectRoot, async () => {
        const context = await prepareContext(mergedOptions, awareness);
        // Cast context to match GeneratorContext expected by generators
        // The context has all required properties (fs, logger, templates, awareness, etc.)
        await generator.run(cliAnswers, context as GeneratorContext);
      });

      // Natural exit (code 0)
    } catch (err) {
      // A Clack cancellation (Ctrl+C during a prompt) is a clean user exit,
      // not an error. Render the cancellation message once at the top level
      // for consistent styling, then exit cleanly.
      if (isCancel(err)) {
        cancel("Operation cancelled");
        return;
      }

      // Special handling for ProviderMismatchError: use Clack's note() for
      // a nicely boxed display matching the success output style (single note
      // with multiple sections, like summarizeDatabase's Operation Summary).
      if (err instanceof ProviderMismatchError) {
        const { existingProvider, requestedProvider } = err;

        const sections = [
          `${pc.red(`[${err.code}]`)}: Prisma is already configured with "${existingProvider}", but you requested "${requestedProvider}"`,
          `Hints:\n${err.hints.map((h) => `  • ${h}`).join("\n")}`,
          `Info:\n  • Docs: ${err.docsUrl}\n  • Recovery: ${err.recoveryAction}`,
        ];

        note(sections.join("\n\n"), pc.red("Error"));

        // Outro: clear final message (red for error)
        outro(pc.red(`Failed to setup database for ${requestedProvider}`));

        process.exitCode = 1;
        return;
      }

      // Default formatting for other errors
      console.error(formatError(err));

      // Show bug report link for unexpected errors (potential bugs)
      if (!isExpectedError(err)) {
        const bugReportUrl = getBugReportUrl(err, {
          cliVersion: pkg.version,
          framework: awareness.framework,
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