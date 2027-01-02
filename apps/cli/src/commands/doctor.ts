import type { Command } from 'commander';
import { join } from 'path';
import {
  registerAllChecks,
  registerAllRuntimeChecksForDoctor,
  runDoctor,
  runRuntimeDoctor,
  runFullDoctor,
  combineReports,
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
  type RuntimeCheckContext,
} from '@dxgjs/doctor';
import {
  detectProjectAwarenessSilently,
  prepareContext,
  runInTargetDirectory,
  type CommanderOptions,
} from '../generator-run';
import type { FSInterface } from '@dxgjs/doctor';
import { executeCommand, type Options } from '@dxgjs/fs';
import { formatError, isExpectedError, getBugReportUrl } from '@dxgjs/errors';
import pkg from '../../package.json' with { type: 'json' };
import pc from 'picocolors';

/**
 * Registers the `doctor` command — runs diagnostic checks on the project.
 */
export function registerDoctorCommand(program: Command): void {
  program
    .command('doctor')
    .description('Diagnose and repair DXG project configuration')
    .option(
      '-c, --category <categories>',
      'Comma-separated list of categories to check (env, project, database, scripts)'
    )
    .option('--json', 'Output results as JSON')
    .option('--fix', 'Attempt to automatically fix issues')
    .option('-y, --yes', 'Skip confirmation prompts for fixes')
    .option('--dry-run', 'Show what would be fixed without applying')
    .option('--check-only', 'Exit with code 1 on errors; with --strict, also on warnings (for CI)')
    .option('--strict', 'With --check-only, also exit with code 1 on warnings')
    .option('--non-interactive', 'Do not prompt for input; fail if required values are missing')
    .option('--force', 'Force overwrite of conflicting files')
    // Runtime check options
    .option('--runtime-only', 'Run only runtime checks (requires live database)')
    .option('--no-runtime', 'Skip runtime checks (run only static checks)')
    .option('--doctor-timeout <ms>', 'Timeout for runtime checks in milliseconds (default: 30000)')
    .option('--verbose', 'Verbose output for debugging runtime checks')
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
        runtimeOnly?: boolean;
        noRuntime?: boolean;
        doctorTimeout?: string;
        verbose?: boolean;
      };

      const targetDir = process.cwd();

      // Detect project awareness first to get workspace root
      // The generator uses this to properly detect monorepo root
      // Declare outside try so it's accessible in catch
      const awareness = await detectProjectAwarenessSilently(targetDir);

      const projectRoot = awareness.workspaceRoot;

      try {
        // Register all checks (static and runtime)
        await registerAllChecks();
        await registerAllRuntimeChecksForDoctor();

        // Validate and normalize CLI options
        const doctorOptions = validateDoctorOptions(mergedOptions, {
          nonInteractive: mergedOptions.nonInteractive,
          dryRun: mergedOptions.dryRun,
          force: mergedOptions.force,
        });

        // Parse category string if provided
        if (mergedOptions.category) {
          doctorOptions.category = mergedOptions.category
            .split(',')
            .map(c => c.trim())
            .filter(c => c.length > 0) as DoctorCliOptions['category'];
        }

        // Build context
        const context = await prepareContext(mergedOptions, awareness);
        // Check if package.json exists to suppress cascading errors
        const pkgPath = join(projectRoot, 'package.json');
        const packageJsonMissing = !(await context.fs.pathExists(pkgPath));
        // Add executeCommand only for doctor context (not exposed to generators)
        // Explicitly construct FSInterface to avoid type inference issues from spreading
        const doctorFs: FSInterface = {
          readFile: context.fs.readFile,
          readFileSync: context.fs.readFileSync,
          writeFile: context.fs.writeFile,
          writeFileSync: context.fs.writeFileSync,
          readJson: context.fs.readJson,
          writeJson: context.fs.writeJson,
          writeSecureFile: context.fs.writeSecureFile,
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
            return {
              stdout: String(result.stdout ?? ''),
              stderr: String(result.stderr ?? ''),
              exitCode: result.exitCode ?? 0,
            };
          },
        };
        const doctorContext: DoctorContext = {
          cwd: projectRoot,
          packageJson: awareness.packageJson,
          packageJsonMissing,
          awareness,
          fs: doctorFs,
          templates: context.templates,
          options: doctorOptions,
        };

        // Build runtime check context
        // Extract DATABASE_URL from .env or environment
        let databaseUrl = '';
        const envPath = join(projectRoot, '.env');
        if (await context.fs.pathExists(envPath)) {
          const envContent = await context.fs.readFile(envPath, 'utf-8');
          const lines = String(envContent).split('\n');
          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.startsWith('DATABASE_URL') && trimmed.includes('=')) {
              databaseUrl =
                trimmed
                  .split('=')[1]
                  ?.trim()
                  .replace(/^["']|["']$/g, '') || '';
              break;
            }
          }
        }
        // Fallback to environment variable
        if (!databaseUrl) {
          databaseUrl = process.env.DATABASE_URL ?? '';
        }

        // Find prisma schema path
        const { findPrismaSchema } = await import('@dxgjs/doctor/checks/database');
        const prismaSchemaPath =
          findPrismaSchema(projectRoot) ?? join(projectRoot, 'prisma', 'schema.prisma');

        // Find prisma client path (default)
        const prismaClientPath = join(projectRoot, 'lib', 'generated', 'prisma');

        // Detect package manager
        let packageManager: 'npm' | 'pnpm' | 'yarn' | 'bun' = 'pnpm';
        if (await context.fs.pathExists(join(projectRoot, 'pnpm-lock.yaml')))
          packageManager = 'pnpm';
        else if (await context.fs.pathExists(join(projectRoot, 'yarn.lock')))
          packageManager = 'yarn';
        else if (await context.fs.pathExists(join(projectRoot, 'package-lock.json')))
          packageManager = 'npm';
        else if (
          (await context.fs.pathExists(join(projectRoot, 'bun.lockb'))) ||
          (await context.fs.pathExists(join(projectRoot, 'bun.lock')))
        )
          packageManager = 'bun';

        const runtimeContext: RuntimeCheckContext = {
          cwd: projectRoot,
          databaseUrl,
          prismaSchemaPath,
          prismaClientPath,
          packageManager,
          fs: doctorFs,
          options: doctorOptions,
          dryRun: doctorOptions.dryRun ?? false,
          nonInteractive: doctorOptions.nonInteractive ?? false,
        };

        // Run doctor
        if (!doctorOptions.json) {
          showIntro();
        }

        // Determine which checks to run based on flags
        const runtimeOnly = doctorOptions.runtimeOnly ?? false;
        const noRuntime = doctorOptions.noRuntime ?? false;

        let staticReport;
        let runtimeReport;

        if (runtimeOnly) {
          // Run only runtime checks
          runtimeReport = await runInTargetDirectory(projectRoot, async () => {
            return runRuntimeDoctor(runtimeContext);
          });
          staticReport = null;
        } else if (noRuntime) {
          // Run only static checks
          staticReport = await runInTargetDirectory(projectRoot, async () => {
            return runDoctor(doctorContext);
          });
          runtimeReport = null;
        } else {
          // Run both static and runtime checks
          const { static: sReport, runtime: rReport } = await runInTargetDirectory(
            projectRoot,
            async () => {
              return runFullDoctor(doctorContext, runtimeContext);
            }
          );
          staticReport = sReport;
          runtimeReport = rReport;
        }

        // Combine reports for rendering
        const combinedReport = combineReports(staticReport, runtimeReport);

        // Render results
        if (doctorOptions.json) {
          renderJson(combinedReport);
        } else {
          renderReport(combinedReport);
        }

        // Apply fixes if requested (only for static checks for now)
        if (doctorOptions.fix && staticReport && staticReport.hasFixes) {
          if (!doctorOptions.dryRun) {
            if (!doctorOptions.yes && !doctorOptions.nonInteractive) {
              const { confirm } = await import('@dxgjs/prompts');
              const confirmed = await confirm({
                message: `Apply ${staticReport.summary.fixable} fix${staticReport.summary.fixable === 1 ? '' : 'es'}?`,
                initialValue: true,
              });
              if (!confirmed) {
                if (!doctorOptions.json) {
                  showOutro(combinedReport, { fix: true, dryRun: false });
                }
                process.exitCode = determineExitCode(combinedReport, {
                  checkOnly: doctorOptions.checkOnly,
                  strict: doctorOptions.strict,
                  json: doctorOptions.json,
                });
                return;
              }
            }
          }

          const applied = await runInTargetDirectory(projectRoot, async () => {
            return applyFixes(staticReport, doctorContext);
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
          showOutro(combinedReport, {
            fix: doctorOptions.fix,
            dryRun: doctorOptions.dryRun,
            checkOnly: doctorOptions.checkOnly,
          });
        }

        // Determine exit code (consider both static and runtime reports)
        const hasErrors = (staticReport?.hasErrors ?? false) || (runtimeReport?.hasErrors ?? false);
        const hasWarnings =
          (staticReport?.hasWarnings ?? false) || (runtimeReport?.hasWarnings ?? false);
        process.exitCode = determineExitCode(
          { ...combinedReport, hasErrors, hasWarnings },
          {
            checkOnly: doctorOptions.checkOnly,
            strict: doctorOptions.strict,
            json: doctorOptions.json,
          }
        );
      } catch (err) {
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

        process.exitCode = 2; // INVALID_USAGE
      }
    });
}
