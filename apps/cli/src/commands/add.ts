import type { Command } from "commander";
import { intro, isCancel, cancel, note, outro } from "@dxgjs/prompts";
import { databaseGenerator, type Generator } from "@dxgjs/generators";
import { authGenerator } from "@dxgjs/generators/auth";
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
  prepareContext,
  runInTargetDirectory,
  findProjectRoot,
  validateFrameworkSupport,
} from "../generator-run";
import pc from "picocolors";
import pkg from "../../package.json" with { type: "json" };

/**
 * Registers the `add` command — runs a specific generator on the project.
 */
export function registerAddCommand(program: Command): void {
  program
    .command("add <generator>")
    .description("Add a generator to the Next.js App Router project")
    .option(
      "--provider <value>",
      "Provider to use (for database: sqlite, postgresql, mysql, sqlserver, cockroachdb, planetscale, prisma-postgres)",
    )
    .option(
      "--orm <type>",
      "ORM to use: prisma (drizzle is coming soon)",
      "prisma",
    )
    .option(
      "--database-url <url>",
      "Database connection URL (DATABASE_URL) for non-interactive mode",
    )
    // Auth-specific options
    .option(
      "--enable-email-password",
      "Enable email & password authentication (default: true)",
    )
    .option(
      "--no-enable-email-password",
      "Disable email & password authentication",
    )
    .option(
      "--enable-email-verification",
      "Enable email verification flows (sign-up, email change & verification callbacks) (default: true)",
    )
    .option(
      "--no-enable-email-verification",
      "Disable email verification flows",
    )
    .option(
      "--social-providers <providers>",
      "Comma-separated social OAuth providers to enable (github,google,discord,microsoft,apple,gitlab,twitter)",
    )
    .option(
      "--plugins <plugins>",
      "Comma-separated Better Auth plugins to enable (twoFactor,organization,multiSession,lastLoginMethod,magicLink,passkey,admin)",
    )
    .option(
      "--email-provider <provider>",
      "Email provider preset: gmail, sendgrid, mailgun, resend, custom",
    )
    .option(
      "--add-middleware",
      "Add Next.js middleware & route scanner ((public)/(protected) groups) (default: true)",
    )
    .option(
      "--no-add-middleware",
      "Disable Next.js middleware & route scanner",
    )
    .option(
      "--auth-helper-path <path>",
      "Where should the Better Auth server instance be created? (default: lib/auth.ts)",
    )
    .option(
      "--auth-client-path <path>",
      "Where should the Better Auth React client be created? (default: lib/auth-client.ts)",
    )
    .option(
      "--email-dir <path>",
      "Where should the email templates & senders be created? (default: lib/email)",
    )
    .option(
      "--auth-scripts <mode>",
      "Configure auth scripts: recommended, customize, skip (default: recommended)",
    )
    .option(
      "--install-auth-skills",
      "Install Better Auth agent skills & docs (default: false)",
    )
    .option(
      "--no-install-auth-skills",
      "Do not install Better Auth agent skills & docs",
    )
    .option(
      "--non-interactive",
      "Do not prompt for input; fail if required values are missing",
    )
    .option("--dry-run", "Perform a dry run without making any changes")
    .option("--force", "Force overwrite of conflicting files")
    .action(async (generatorName, _options, cmd) => {
      // Merge local options with the root's global options so flags given
      // before the subcommand (e.g. `dxg --dry-run add db`) are honored
      // too. Commander's root parser consumes the flag wherever it appears;
      // without this merge the action would only see options declared
      // locally on this command, and root-level flags would be silently
      // dropped (the classic `dxg add db --dry-run` prompt bug).
      const options = cmd.optsWithGlobals() as CommanderOptions;

      const targetDir = process.cwd();
      const projectRoot = await findProjectRoot(targetDir);

      // Shared setup - declare outside try so it's accessible in catch
      const awareness = await detectProjectAwarenessSilently(projectRoot);

      try {

        // Validate framework support (App Router only)
        await validateFrameworkSupport(awareness);

        // Get generator instance - support both "db" (primary) and "database" (alias)
        // Also support "auth" for Better Auth generator
        const generatorMap: Record<string, Generator> = {
          db: databaseGenerator,
          database: databaseGenerator,
          auth: authGenerator,
        };

        const generator = generatorMap[generatorName];
        if (!generator) {
          throw new ValidationError(`Unknown generator: ${generatorName}`);
        }

        // Build initial answers from CLI options and package.json
        const configAnswers = {
          name: awareness.packageJson.name,
          version: awareness.packageJson.version,
        };
        const cliAnswers = { ...options, ...configAnswers };

        // Show generator-specific intro for interactive terminals
        // (matches the logo visibility: skipped in CI, when piped, or with --json)
        const isDatabaseGenerator =
          generatorName === "db" || generatorName === "database";
        const isAuthGenerator = generatorName === "auth";
        const isInteractive =
          process.stdout.isTTY &&
          !process.env.CI &&
          !options.json &&
          !options.nonInteractive;
        if (isDatabaseGenerator && isInteractive) {
          intro(pc.bgCyan(pc.black(" DXG Database Setup ")));
        }
        if (isAuthGenerator && isInteractive) {
          intro(pc.bgMagenta(pc.white(" DXG Auth Setup ")));
        }

        // Run generator in project root directory
        await runInTargetDirectory(projectRoot, async () => {
          const context = await prepareContext(options, awareness);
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
    });
}