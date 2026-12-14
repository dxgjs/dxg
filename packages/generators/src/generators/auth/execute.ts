// packages/generators/src/generators/auth/execute.ts
// Execution logic for auth generator
// Importers/callers: auth-generator.ts (uses executeAuth), index.ts (re-exports)
// Affected API: executeAuth function
// Data schemas: AuthExecResult from "./types"
// User instruction: Mechanical split of auth/index.ts

import type { GeneratorContext } from "../../types";
import { join } from "@dxgjs/fs";
import { executeCommand, addPackageScripts } from "@dxgjs/fs";
import type { DependencyPlan, DependencySpec } from "../../install/types";
import type { AuthPlan, AuthExecResult } from "./types";
import type { AuthInspection } from "./auth-meta";
import { PRISMA_SCHEMA_PATH, GENERATE_ROUTES_PATH } from "./auth-meta";
import { writeSecureFile } from "./merge-schema";
import { spinner } from "@dxgjs/prompts";

export async function executeAuth(
  answers: import("./types").AuthAnswers,
  ctx: GeneratorContext,
  plan: AuthPlan,
  inspection: AuthInspection,
): Promise<AuthExecResult> {
  const fs = ctx.fs;
  const errors: string[] = [];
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

  const s = spinner();

  try {
    // 1. Install dependencies
    s.start("Installing dependencies...");
    if (
      plan.dependencyPlan.dependencies.length > 0 ||
      plan.dependencyPlan.devDependencies.length > 0
    ) {
      if (ctx.installer) {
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
      }
      installedDeps.push(
        ...plan.dependencyPlan.dependencies,
        ...plan.dependencyPlan.devDependencies,
      );
    } else {
      s.stop("All dependencies already installed");
      skippedDeps.push(
        ...plan.dependencyPlan.dependencies,
        ...plan.dependencyPlan.devDependencies,
      );
    }

    // 2. Write .env
    s.start("Writing environment variables...");
    await writeEnvFile(ctx, plan.envPlan);
    envAction = plan.envPlan.action;

    // 3. Write Prisma schema
    s.start("Writing Prisma schema...");
    if (plan.schemaPlan.mergedSchema) {
      await fs.writeFile(PRISMA_SCHEMA_PATH, plan.schemaPlan.mergedSchema);
    }
    schemaAction = plan.schemaPlan.action;

    // 4. Run prisma generate
    s.start("Generating Prisma client...");
    const agent = ctx.installer?.agent ?? "npm";
    const execCmd = agent === "bun" ? "bunx" : agent === "npm" ? "npx" : agent;
    await executeCommand(execCmd, ["prisma", "generate", "--no-hints"], {
      cwd: ctx.awareness.projectRoot,
      stdio: "pipe",
    });
    commandsRun.push("prisma generate");

    // 5. Write all template files
    s.start("Writing auth files...");
    const { computeAuthTemplateData } = await import("./auth-meta");
    const templateData = computeAuthTemplateData(
      answers as unknown as Record<string, unknown>,
      inspection,
    );

    // Read package.json FRESH from disk. Previous steps may have mutated it
    // (e.g., the package manager persisting installed deps). Handing a stale
    // snapshot to addPackageScripts would erase those changes (same bug as
    // database generator fixed in Family F). ProjectAwareness stays read-only.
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

    // 6. Add package.json scripts
    s.start("Adding package.json scripts...");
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

    // 7. Run routes:generate
    s.start("Generating auth routes...");
    await executeCommand("tsx", [GENERATE_ROUTES_PATH], {
      cwd: ctx.awareness.projectRoot,
      stdio: "pipe",
    });
    commandsRun.push("routes:generate");

    // 8. Download disposable domains blocklist
    s.start("Downloading disposable email blocklist...");
    await executeCommand("node", ["scripts/update-blocklist.mjs"], {
      cwd: ctx.awareness.projectRoot,
      stdio: "pipe",
    });
    commandsRun.push("update:blocklist");

    s.stop("Auth setup complete!");
  } catch (e) {
    s.stop("Auth setup failed");
    errors.push(String(e));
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
  const envPath = ".env";

  let content = "";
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