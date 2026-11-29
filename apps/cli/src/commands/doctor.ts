import type { Command } from "commander";
import {
  registerAllChecks,
  runDoctor,
  applyFixes,
  determineExitCode,
  showIntro,
  showOutro,
  renderReport,
  renderJson,
  validateDoctorOptions,
  showFixPreview,
  type DoctorCliOptions,
  type DoctorContext,
} from "@dxgjs/doctor";
import { detectProjectAwarenessSilently, prepareContext, runInTargetDirectory, type CommanderOptions, validateFrameworkSupport } from "../generator-run";
import type { FSInterface } from "@dxgjs/doctor";
import { executeCommand, type Options } from "@dxgjs/fs";
import { formatError, isExpectedError, getBugReportUrl } from "@dxgjs/errors";
import pkg from "../../package.json" with { type: "json" };
import pc from "picocolors";

/**
 * Registers the `doctor` command — runs diagnostic checks on the project.
 */
export function registerDoctorCommand(program: Command): void {
  program
    .command("doctor")
    .description("Diagnose and repair DXG project configuration")
    .option(
      "-c, --category <categories>",
      "Comma-separated list of categories to check (env, project, database, scripts)",
    )
    .option("--json", "Output results as JSON")
    .option("--fix", "Attempt to automatically fix issues")
    .option("-y, --yes", "Skip confirmation prompts for fixes")
    .option("--dry-run", "Show what would be fixed without applying")
    .option("--check-only", "Exit with code 1 if any check fails (for CI)")
    .option("--strict", "With --check-only, also exit with code 1 on warnings")
    .option("--non-interactive", "Do not prompt for input; fail if required values are missing")
    .option("--force", "Force overwrite of conflicting files")
        .action(async (_options, cmd) => {
      // Merge local options with root's global options
      const mergedOptions = cmd.optsWithGlobals() as CommanderOptions & {
        category?: string;
        json?: boolean;
        fix?: boolean;
        yes?: boolean;
        dryRun?: boolean;
        checkOnly?: boolean;
        strict?: boolean;
      };

      try {
        const targetDir = process.cwd();

        // Detect project awareness first to get workspace root
        // The generator uses this to properly detect monorepo root
        const awareness = await detectProjectAwarenessSilently(targetDir);

        // Validate framework support (App Router only)
        await validateFrameworkSupport(awareness);

        const projectRoot = awareness.workspaceRoot;

        // Register all checks
        await registerAllChecks();

        // Validate and normalize CLI options
        const doctorOptions = validateDoctorOptions(mergedOptions, {
          nonInteractive: mergedOptions.nonInteractive,
          dryRun: mergedOptions.dryRun,
          force: mergedOptions.force,
        });

        // Parse category string if provided
        if (mergedOptions.category) {
          doctorOptions.category = mergedOptions.category
            .split(",")
            .map((c) => c.trim())
            .filter((c) => c.length > 0) as DoctorCliOptions["category"];
        }

        // Build context
        const context = await prepareContext(mergedOptions, awareness);
        // Add executeCommand only for doctor context (not exposed to generators)
        // Explicitly construct FSInterface to avoid type inference issues from spreading
        const doctorFs: FSInterface = {
          readFile: context.fs.readFile,
          readFileSync: context.fs.readFileSync,
          writeFile: context.fs.writeFile,
          writeFileSync: context.fs.writeFileSync,
          readJson: context.fs.readJson,
          writeJson: context.fs.writeJson,
          pathExists: context.fs.pathExists,
          pathExistsSync: context.fs.pathExistsSync,
          stat: context.fs.stat,
          statSync: context.fs.statSync,
          mkdir: context.fs.mkdir,
          mkdirSync: context.fs.mkdirSync,
          readdir: context.fs.readdir,
          readdirSync: context.fs.readdirSync,
          glob: context.fs.glob,
          globSync: context.fs.globSync,
          executeCommand: async (command: string, args?: string[], options?: Options) => {
            const result = await executeCommand(command, args, options);
            return { stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? ""), exitCode: result.exitCode ?? 0 };
          },
        };
        const doctorContext: DoctorContext = {
          cwd: projectRoot,
          packageJson: awareness.packageJson,
          awareness,
          fs: doctorFs,
          templates: context.templates,
          options: doctorOptions,
        };

        // Run doctor
        if (!doctorOptions.json) {
          showIntro();
        }

        const report = await runInTargetDirectory(projectRoot, async () => {
          return runDoctor(doctorContext);
        });

        // Render results
        if (doctorOptions.json) {
          renderJson(report);
        } else {
          renderReport(report);
        }

        // Apply fixes if requested
        if (doctorOptions.fix && report.hasFixes) {
          if (!doctorOptions.dryRun) {
            if (!doctorOptions.yes && !doctorOptions.nonInteractive) {
              const { confirm } = await import("@dxgjs/prompts");
              const confirmed = await confirm({
                message: `Apply ${report.summary.fixable} fix${report.summary.fixable === 1 ? "" : "es"}?`,
                initialValue: true,
              });
              if (!confirmed) {
                if (!doctorOptions.json) {
                  showOutro(report, { fix: true, dryRun: false });
                }
                process.exitCode = determineExitCode(report, { checkOnly: doctorOptions.checkOnly, strict: doctorOptions.strict, json: doctorOptions.json });
                return;
              }
            }
          }

          const applied = await runInTargetDirectory(projectRoot, async () => {
            return applyFixes(report, doctorContext);
          });

          if (!doctorOptions.json) {
            // Dry-run shows "Would apply", actual fix shows "applied"
            const fixMessages = Array.from({ length: applied }, (_, i) =>
              doctorOptions.dryRun ? `Would apply fix ${i + 1}` : `Fix ${i + 1} applied`
            );
            showFixPreview(fixMessages);
          }
        }

        // Show outro
        if (!doctorOptions.json) {
          showOutro(report, {
            fix: doctorOptions.fix,
            dryRun: doctorOptions.dryRun,
            checkOnly: doctorOptions.checkOnly,
          });
        }

        // Determine exit code
        process.exitCode = determineExitCode(report, {
          checkOnly: doctorOptions.checkOnly,
          strict: doctorOptions.strict,
          json: doctorOptions.json,
        });
      } catch (err) {
        console.error(formatError(err));

        // Show bug report link for unexpected errors (potential bugs)
        if (!isExpectedError(err)) {
          const bugReportUrl = getBugReportUrl(err, pkg.version);
          if (bugReportUrl) {
            console.error(pc.dim(`\nIf this is unexpected, please report it:`));
            console.error(pc.underline(bugReportUrl));
          }
        }

        process.exitCode = 2; // INVALID_USAGE
      }
    });
}