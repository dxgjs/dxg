import { join } from "node:path";
import type { GeneratorContext } from "../../types";
import { executeCommand, addPackageScripts } from "@dxgjs/fs";
import type { DependencyPlan, DependencySpec } from "../../install/types";
import type { AuthPlan, AuthExecResult } from "./types";
import type { AuthInspection } from "./auth-meta";
import { PRISMA_SCHEMA_PATH, GENERATE_ROUTES_PATH } from "./auth-meta";
import { writeSecureFile } from "./merge-schema";
import { spinner } from "@dxgjs/prompts";

// DXG Error types — errors thrown here are caught by the CLI in add.ts
// and rendered via formatError() / note() / renderOutro(), never as raw
// stack traces or duplicated "setup failed" messages.
import { InstallerFailureError, SpawnError, ValidationError } from "@dxgjs/errors";

/**
 * Fail-fast guard: `dxg add auth` requires an existing database
 * (`prisma/schema.prisma`, produced by `dxg add db`). No database,
 * no auth — throw before any action (install, file writes) runs.
 * Applies to both real runs and dry-runs.
 */
export async function assertDatabaseExists(ctx: GeneratorContext): Promise<void> {
  if (!(await ctx.fs.pathExists(PRISMA_SCHEMA_PATH))) {
    throw new ValidationError(
      "No database found. Run `dxg add db` first to initialize Prisma, then rerun `dxg add auth`.",
      {
        hints: [
          "Run `dxg add db` to create prisma/schema.prisma",
          "Then rerun `dxg add auth`",
        ],
        recoveryAction: "reconfigure",
      },
    );
  }
}

export async function executeAuth(
  answers: import("./types").AuthAnswers,
  ctx: GeneratorContext,
  plan: AuthPlan,
  inspection: AuthInspection,
): Promise<AuthExecResult> {
  // Fail-fast guard: `dxg add auth` requires an existing database
  // (prisma/schema.prisma, produced by `dxg add db`). No database,
  // no auth — throw before any action (install, file writes) runs.
  // Applies to both real runs and dry-runs.
  await assertDatabaseExists(ctx);

  const fs = ctx.fs;
  const installedDeps: string[] = [];
  const skippedDeps: string[] = [];
  const createdFiles: string[] = [];
  const updatedFiles: string[] = [];
  const skippedFiles: string[] = [];
  const conflictFiles: string[] = [];
  const scriptsAdded: string[] = [];
  const commandsRun: string[] = [];
  let schemaAction: AuthExecResult["schemaAction"] = "skipped";
  let envAction: AuthExecResult["envAction"] = "skipped";
  const errors: string[] = [];

  // 1. Install dependencies — one spinner, start/stop around the install.
  //    Mirrors database/execute.ts: the spinner stays scoped to the single
  //    long-running operation and is always stopped, on success or failure.
  if (
    plan.dependencyPlan.dependencies.length > 0 ||
    plan.dependencyPlan.devDependencies.length > 0
  ) {
    if (ctx.installer) {
      const devLabel =
        plan.dependencyPlan.devDependencies.length > 0
          ? `dev: ${plan.dependencyPlan.devDependencies.join(", ")}`
          : null;
      const depLabel =
        plan.dependencyPlan.dependencies.length > 0
          ? `deps: ${plan.dependencyPlan.dependencies.join(", ")}`
          : null;
      const installLabel = [devLabel, depLabel]
        .filter(Boolean)
        .join(" | ");

      const s = spinner();
      s.start(`Installing dependencies (${installLabel})`);
      try {
        const depPlan: DependencyPlan = {
          dependencies: plan.dependencyPlan.dependencies.map(
            (spec): DependencySpec => ({
              spec,
              requiresBuild: [
                "prisma",
                "@prisma/engines",
                "argon2",
                "esbuild",
                "better-sqlite3",
              ].some((b) => spec.includes(b)),
            }),
          ),
          devDependencies: plan.dependencyPlan.devDependencies.map(
            (spec): DependencySpec => ({
              spec,
              requiresBuild: false,
            }),
          ),
        };
        await ctx.installer.install(depPlan, {
          cwd: ctx.awareness.projectRoot,
        });
      } catch (error) {
        s.stop("Failed to install dependencies");
        throw new InstallerFailureError(
          "unknown",
          error instanceof Error ? error.message : String(error),
          { cause: error instanceof Error ? error : undefined },
        );
      }
      s.stop(`Successfully installed dependencies (${installLabel})`);
    }
    installedDeps.push(
      ...plan.dependencyPlan.dependencies,
      ...plan.dependencyPlan.devDependencies,
    );
  } else {
    skippedDeps.push(
      ...plan.dependencyPlan.dependencies,
      ...plan.dependencyPlan.devDependencies,
    );
  }

  // 2. Write .env — fast local write, no spinner.
  await writeEnvFile(ctx, plan.envPlan);
  envAction = plan.envPlan.action;

  // 3. Write Prisma schema — fast local write, no spinner.
  if (plan.schemaPlan.mergedSchema) {
    await fs.writeFile(PRISMA_SCHEMA_PATH, plan.schemaPlan.mergedSchema);
  }
  schemaAction = plan.schemaPlan.action;

  // 4. Run prisma generate — one spinner, start/stop around the command.
  {
    const s = spinner();
    s.start("Generating Prisma client...");
    const agent = ctx.installer?.agent ?? "npm";
    const execCmd = agent === "bun" ? "bunx" : agent === "npm" ? "npx" : agent;
    try {
      await executeCommand(execCmd, ["prisma", "generate", "--no-hints"], {
        cwd: ctx.awareness.projectRoot,
        stdio: "pipe",
      });
      commandsRun.push("prisma generate");
    } catch (error) {
      s.stop("Failed to generate Prisma client");
      throw new SpawnError(
        execCmd,
        ["prisma", "generate", "--no-hints"],
        error instanceof Error ? error.message : String(error),
        { cause: error instanceof Error ? error : undefined },
      );
    }
    s.stop("Prisma client generated");
  }

  // 5. Write all template files — fast local writes, no spinner.
  //    Per-file write failures are recorded in errors[] (best effort) so the
  //    run can continue and surface them in the Operation Summary.
  const { computeAuthTemplateData } = await import("./auth-meta");
  const templateData = computeAuthTemplateData(
    answers as unknown as Record<string, unknown>,
    inspection,
  );

  // Read package.json FRESH from disk. Previous steps may have mutated it
  // (e.g., the package manager persisting installed deps). Handing a stale
  // snapshot to addPackageScripts would erase those changes.
  const packageJsonPath = join(ctx.awareness.projectRoot, "package.json");
  let currentPackageJson: Record<string, unknown>;
  try {
    currentPackageJson = await ctx.fs.readJson(packageJsonPath);
  } catch {
    // package.json doesn't exist (e.g., dry-run in empty dir) - use empty object
    currentPackageJson = { scripts: {} };
  }

  for (const fileEntry of plan.filePlan) {
    if (fileEntry.action === "skip" || fileEntry.action === "conflict") {
      if (fileEntry.action === "conflict") {
        conflictFiles.push(fileEntry.path);
      } else {
        skippedFiles.push(fileEntry.path);
      }
      continue;
    }

    try {
      if (fileEntry.path === PRISMA_SCHEMA_PATH) {
        updatedFiles.push(fileEntry.path);
        continue;
      }

      const rendered = await ctx.templates.render(
        fileEntry.template,
        templateData,
      );
      const exists = await fs.pathExists(fileEntry.path);

      const dir = fileEntry.path.substring(
        0,
        fileEntry.path.lastIndexOf("/"),
      );
      if (dir && !(await fs.pathExists(dir))) {
        await fs.mkdir(dir, { recursive: true });
      }

      await fs.writeFile(fileEntry.path, rendered);

      if (exists) {
        updatedFiles.push(fileEntry.path);
      } else {
        createdFiles.push(fileEntry.path);
      }
    } catch (e) {
      errors.push(`Failed to write ${fileEntry.path}: ${e}`);
    }
  }

  // 6. Add package.json scripts — no spinner.
  const scriptResult = await addPackageScripts(
    currentPackageJson,
    ctx.awareness.projectRoot,
    ctx.dryRun ?? false,
    ctx.force ?? false,
    {
      readJson: ctx.fs.readJson.bind(ctx.fs),
      writeJson: ctx.fs.writeJson.bind(ctx.fs),
    },
    plan.scriptPlan.scriptsToAdd,
  );
  scriptsAdded.push(...scriptResult.added);

  // 7. Run routes:generate — one spinner, start/stop around the command.
  {
    const s = spinner();
    s.start("Generating auth routes...");
    try {
      await executeCommand("tsx", [GENERATE_ROUTES_PATH], {
        cwd: ctx.awareness.projectRoot,
        stdio: "pipe",
      });
      commandsRun.push("routes:generate");
    } catch (error) {
      s.stop("Failed to generate auth routes");
      throw new SpawnError(
        "tsx",
        [GENERATE_ROUTES_PATH],
        error instanceof Error ? error.message : String(error),
        { cause: error instanceof Error ? error : undefined },
      );
    }
    s.stop("Auth routes generated");
  }

  // 8. Download disposable domains blocklist — one spinner, start/stop around the command.
  {
    const s = spinner();
    s.start("Downloading disposable email blocklist...");
    try {
      await executeCommand("node", ["scripts/update-blocklist.mjs"], {
        cwd: ctx.awareness.projectRoot,
        stdio: "pipe",
      });
      commandsRun.push("update:blocklist");
    } catch (error) {
      s.stop("Failed to download blocklist");
      throw new SpawnError(
        "node",
        ["scripts/update-blocklist.mjs"],
        error instanceof Error ? error.message : String(error),
        { cause: error instanceof Error ? error : undefined },
      );
    }
    s.stop("Blocklist downloaded");
  }

  return {
    installedDeps,
    skippedDeps,
    createdFiles,
    updatedFiles,
    skippedFiles,
    conflictFiles,
    schemaAction,
    envAction,
    scriptsAdded,
    commandsRun,
    errors,
    packageManager: ctx.awareness.packageManager,
  };
}

async function writeEnvFile(
  ctx: GeneratorContext,
  envPlan: AuthPlan["envPlan"],
): Promise<void> {
  const fs = ctx.fs;
  const envPath = join(ctx.awareness.projectRoot, ".env");

  let content: string;
  if (envPlan.action === "appended" && (await fs.pathExists(envPath))) {
    const fileContent = await fs.readFile(envPath);
    content =
      typeof fileContent === "string" ? fileContent : fileContent.toString();
    if (!content.endsWith("\n")) content += "\n";
  } else {
    content =
      "# DXG Auth Environment Variables\n# Generated by dxg add auth\n\n";
  }

  for (const [key, value] of Object.entries(envPlan.varsToAdd)) {
    content += `${key}=${value}\n`;
  }

  for (const [key, value] of Object.entries(envPlan.varsToUpdate)) {
    const regex = new RegExp(`^${key}=.*$`, "m");
    if (regex.test(content)) {
      content = content.replace(regex, `${key}=${value}`);
    } else {
      content += `${key}=${value}\n`;
    }
  }

  await writeSecureFile(envPath, content);
}
