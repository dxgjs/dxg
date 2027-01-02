import type { GeneratorContext } from "../../types";
import { resolvePackageManagerCommand, type PackageManagerAgent } from "@dxgjs/fs";
import { executeCommand } from "@dxgjs/fs";
import type { ExecaError } from "execa";
import type { DependencyInstallResult } from "../../install/types";
import { installerFailureHint } from "../../install/installer";
import { join } from "path";

// DXG Error types
import {
  BuildBlockedError,
  TemplateMissingError,
  InstallerFailureError,
  SpawnError,
} from "@dxgjs/errors";

// Shared database meta
import {
  drizzleProviderData,
  drizzleScriptCatalog,
  resolveDrizzleDatabaseScripts,
  normalizeContent,
} from "@dxgjs/database-meta";

// Template path resolution (works in both source and bundled dist)
import { createTemplateResolver } from "@dxgjs/templates";
import { getDatabaseTemplateBasePath } from "../../template-paths";

import { writeEnvFile } from "../../lib/env-scripts";
import { addPackageScripts } from "@dxgjs/fs";
import type { PlanDrizzleDatabaseResult } from "./drizzle-plan";

import { spinner, note } from "@dxgjs/prompts";

// Template base path resolution (works in both source and bundled dist)
// In source: packages/generators/src/generators/database/templates/
// In dist: packages/generators/dist/generators/database/templates/
const databaseTemplateBasePath = getDatabaseTemplateBasePath(import.meta.url);
const resolveDbTemplate = createTemplateResolver(databaseTemplateBasePath);

// Patch drizzleProviderData with correct template paths using caller-based resolution
const patchedDrizzleProviderData = { ...drizzleProviderData };
for (const key of Object.keys(patchedDrizzleProviderData)) {
  const provider = patchedDrizzleProviderData[key];
  if (provider.templateName) {
    patchedDrizzleProviderData[key] = {
      ...provider,
      templateName: resolveDbTemplate(provider.templateName),
    };
  }
}
const drizzleProviderDataLocal = patchedDrizzleProviderData;

// Execution function
export async function executeDrizzleDatabase(
  answers: Record<string, unknown>,
  ctx: GeneratorContext,
  plan?: PlanDrizzleDatabaseResult,
): Promise<{
  created: string[];
  updated: string[];
  skipped: string[];
  conflicts: { path: string; existsAs: "file" | "directory" }[];
  wouldRun: string[];
  warnings: string[];
}> {
  const { fs } = ctx;
  const planToUse = plan ?? (await import("./drizzle-plan")).planDrizzleDatabase(answers);
  const result: {
    created: string[];
    updated: string[];
    skipped: string[];
    conflicts: { path: string; existsAs: "file" | "directory" }[];
    wouldRun: string[];
    warnings: string[];
  } = {
    created: [],
    updated: [],
    skipped: [],
    conflicts: [],
    wouldRun: [],
    warnings: [],
  };

  // Steps 1-2: Install dependencies through the installer seam.
  if (!ctx.dryRun) {
    if (!ctx.installer) {
      throw new InstallerFailureError(
        "installer-unavailable",
        "Dependency installer unavailable: the generator context was built without one (package manager could not be detected).",
      );
    }
    // Reconciliation visibility: the Drizzle packages were intentionally
    // left out of the install batches (already declared at the verified
    // pin) — surfaced in the summary so a second run reads as a no-op for
    // them, not as a silent omission.
    if (planToUse.drizzleDeclarationsSatisfied) {
      const providerObj =
        drizzleProviderDataLocal[planToUse.provider as keyof typeof drizzleProviderDataLocal];
      const skippedDrizzle = [];
      if (
        planToUse.devPackages.some((p) => p.startsWith("drizzle-kit@")) === false &&
        planToUse.regularPackages.some((p) => p.startsWith("drizzle-kit@")) === false
      ) {
        if (providerObj.devDependencies.some((p) => p.startsWith("drizzle-kit@"))) {
          skippedDrizzle.push("drizzle-kit");
        }
      }
      if (
        planToUse.devPackages.some((p) => p.startsWith("drizzle-orm@")) === false &&
        planToUse.regularPackages.some((p) => p.startsWith("drizzle-orm@")) === false
      ) {
        if (providerObj.dependencies.some((p) => p.startsWith("drizzle-orm@"))) {
          skippedDrizzle.push("drizzle-orm");
        }
      }
      if (skippedDrizzle.length > 0) {
        result.skipped.push(
          `${skippedDrizzle.join(" and ")} reinstall (already declared at the verified pin)`,
        );
      }
    }
    // Same visibility for the non-Drizzle provider dependencies dropped by
    // the plan (declared in the manifest → not reinstalled).
    if (planToUse.declaredProviderDepsDropped.length > 0) {
      result.skipped.push(
        `${planToUse.declaredProviderDepsDropped.join(", ")} reinstall (already declared)`,
      );
    }
    if (
      planToUse.devPackages.length > 0 ||
      planToUse.regularPackages.length > 0
    ) {
      const installLabel = [
        planToUse.devPackages.length > 0
          ? `dev: ${planToUse.devPackages.join(", ")}`
          : null,
        planToUse.regularPackages.length > 0
          ? `deps: ${planToUse.regularPackages.join(", ")}`
          : null,
      ]
        .filter(Boolean)
        .join(" | ");

      const s = spinner();
      s.start(`Installing dependencies (${installLabel})`);
      let installResult: DependencyInstallResult;
      try {
        installResult = await ctx.installer.install(planToUse.dependencyPlan, {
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

      if (!installResult.success) {
        s.stop("Failed to install dependencies");
        const hint = installerFailureHint(installResult);
        if (installResult.reason === "build-script-blocked") {
          const blockedMatch = installResult.output.match(
            /build scripts for ([\w@/,-]+) \(blocked/,
          );
          const blockedPackages = blockedMatch
            ? blockedMatch[1].split(", ")
            : ["unknown"];
          throw new BuildBlockedError(blockedPackages, {
            cause: new Error(hint),
          });
        }
        throw new InstallerFailureError(
          installResult.reason,
          installResult.output.trim().split("\n").slice(-8).join("\n"),
          { cause: new Error(hint) },
        );
      }

      s.stop(`Successfully installed dependencies (${installLabel})`);

      // Even on success, silently-blocked builds are surfaced
      if (installResult.blockedBuilds.length > 0) {
        note(
          [
            "Some dependency build scripts were blocked by your package manager:",
            ...installResult.blockedBuilds.map((name) => `  • ${name}`),
            "  Native artifacts (e.g. .node bindings) may be missing until the builds are approved.",
          ].join("\n"),
          "Install scripts blocked",
        );
        result.skipped.push(
          `build scripts for ${installResult.blockedBuilds.join(", ")} (blocked by package manager)`,
        );
      }
      if (installResult.approvedBuilds.length > 0) {
        result.updated.push(
          `pre-approved build scripts for ${installResult.approvedBuilds.join(", ")}`,
        );
      }
    }
  } else {
    // Dry-run: record the planned installs for the summary in package-manager-aware format
    const agent = (ctx.awareness.packageManager as PackageManagerAgent) ?? "npm";
    let addCmd: string;
    let addDevCmd: string;
    try {
      const addResult = resolvePackageManagerCommand(agent, "add", planToUse.regularPackages);
      const addDevResult = resolvePackageManagerCommand(agent, "addDev", planToUse.devPackages);
      addCmd = addResult.display;
      addDevCmd = addDevResult.display;
    } catch {
      // Fallback to npm
      addCmd = `npm install ${planToUse.regularPackages.join(" ")}`;
      addDevCmd = `npm install -D ${planToUse.devPackages.join(" ")}`;
    }

    // Regular dependencies (production)
    if (planToUse.regularPackages.length > 0) {
      result.wouldRun.push(`$ ${addCmd}`);
    }
    // Dev dependencies
    if (planToUse.devPackages.length > 0) {
      result.wouldRun.push(`$ ${addDevCmd}`);
    }
    // Build approval names
    if (planToUse.buildApprovalNames.length > 0) {
      result.wouldRun.push(
        `pre-approve build scripts (${planToUse.buildApprovalNames.join(", ")})`,
      );
    }
  }

  // Step 3: .env additive reconciliation
  // MOVED BEFORE Drizzle initialization so that when `drizzle-kit generate` runs,
  // .env already has the correct DATABASE_URL.
  let envCreatedOrUpdated = false;
  const hasIndividualLines = Boolean(planToUse.envIndividualLines);
  if (ctx.dryRun) {
    if (!planToUse.envExists) {
      const parts = ["create minimal .env (header only"];
      if (planToUse.envDatabaseUrlLine) parts.push("DATABASE_URL");
      if (hasIndividualLines) parts.push("individual params");
      result.wouldRun.push(parts.join(" + ") + ")");
    } else if (!planToUse.envHasDatabaseUrl) {
      const isServerProvider = planToUse.provider !== "sqlite";
      const hasDatabaseUrlLine = Boolean(planToUse.envDatabaseUrlLine);
      if (isServerProvider && !hasDatabaseUrlLine && !hasIndividualLines) {
        result.wouldRun.push(
          "skip .env DATABASE_URL (server provider, user configures later)",
        );
      } else {
        const parts = ["append"];
        if (hasDatabaseUrlLine) parts.push("DATABASE_URL");
        if (hasIndividualLines) parts.push("individual params");
        result.wouldRun.push(parts.join(" + ") + " to .env");
      }
    } else {
      // Check if individual params are missing even when DATABASE_URL exists
      if (hasIndividualLines) {
        result.wouldRun.push(
          "check .env for missing individual params (mysql/sqlserver)",
        );
      } else {
        result.wouldRun.push("skip .env (already has DATABASE_URL)");
      }
    }
  } else {
    const envPath = join(ctx.awareness.projectRoot, ".env");
    const databaseUrlLine = planToUse.envDatabaseUrlLine;
    const databaseUrlValue = databaseUrlLine
      ? databaseUrlLine.slice("DATABASE_URL=".length)
      : undefined;
    const individualLines = planToUse.envIndividualLines;
    const individualEntries: [string, string][] = [];
    if (individualLines) {
      for (const line of individualLines.split("\n")) {
        const [varName, ...valueParts] = line.split("=");
        if (!varName) continue;
        individualEntries.push([varName, valueParts.join("=")]);
      }
    }
    // For Drizzle, we don't have provider-specific placeholders yet
    const providerPlaceholder = `{{${planToUse.provider.toUpperCase()}_DATABASE_URL}}`;

    try {
      const envText = planToUse.envContent;
      const envExists = typeof envText === "string";
      const header: string[] = [];
      const replace: Record<string, string> = {};
      const addIfMissing: Record<string, string> = {};
      let hasDatabaseUrl = false;

      if (!envExists) {
        header.push("# Environment variables — declared by the database layer");
        if (databaseUrlValue) replace.DATABASE_URL = databaseUrlValue;
        for (const [key, value] of individualEntries) addIfMissing[key] = value;
      } else {
        hasDatabaseUrl = /^\s*(?:export\s+)?DATABASE_URL\s*=/m.test(envText!);
        if (
          databaseUrlValue &&
          providerPlaceholder &&
          envText!.includes(`DATABASE_URL="${providerPlaceholder}"`)
        ) {
          replace.DATABASE_URL = databaseUrlValue;
        } else if (databaseUrlValue && !hasDatabaseUrl) {
          addIfMissing.DATABASE_URL = databaseUrlValue;
        }
        for (const [key, value] of individualEntries) addIfMissing[key] = value;
      }

      const result2 = await writeEnvFile(envPath, {
        header,
        addIfMissing,
        replace,
      }, envExists ? envText : undefined);
      envCreatedOrUpdated = result2.changed;

      if (result2.action === "created") {
        const parts: string[] = [];
        if (databaseUrlValue) parts.push("DATABASE_URL");
        if (individualEntries.length > 0) parts.push("individual params");
        result.created.push(
          parts.length > 0
            ? `.env (minimal, ${parts.join(" + ")})`
            : ".env (minimal, header only — server provider, user configures later)",
        );
      } else if (result2.action === "updated") {
        const replacedPlaceholder = result2.replaced.includes("DATABASE_URL");
        const appendedDatabaseUrl = result2.added.includes("DATABASE_URL");
        const addedIndividual = individualEntries.filter(
          ([key]) => result2.added.includes(key),
        );
        if (replacedPlaceholder && addedIndividual.length > 0) {
          result.updated.push(
            ".env (DATABASE_URL (replaced placeholder) + individual params)",
          );
        } else if (replacedPlaceholder) {
          result.updated.push(".env (replaced placeholder DATABASE_URL)");
        } else if (appendedDatabaseUrl && addedIndividual.length > 0) {
          result.updated.push(".env (appended DATABASE_URL + individual params)");
        } else if (appendedDatabaseUrl) {
          result.updated.push(".env (appended DATABASE_URL)");
        } else if (addedIndividual.length > 0) {
          result.updated.push(".env (individual params)");
        } else {
          result.updated.push(".env (already has DATABASE_URL)");
        }
      } else {
        // skipped: nothing changed on disk.
        if (individualEntries.length > 0) {
          result.skipped.push(
            ".env (already has DATABASE_URL and individual params)",
          );
        } else if (hasDatabaseUrl) {
          result.skipped.push(".env (already has DATABASE_URL)");
        } else {
          result.skipped.push(
            ".env (no DATABASE_URL added — server provider, user configures later)",
          );
        }
      }
    } catch (writeError) {
      throw new SpawnError(
        ".env",
        ["write"],
        writeError instanceof Error ? writeError.message : String(writeError),
        { cause: writeError instanceof Error ? writeError : undefined },
      );
    }
  }

  // Step 3b: .gitignore coverage for the .env this run wrote.
  if (envCreatedOrUpdated) {
    if (ctx.dryRun) {
      result.wouldRun.push("ensure .gitignore covers .env");
    } else {
      const gitignorePath = join(ctx.awareness.projectRoot, ".gitignore");
      const gitignoreText = (await fs.pathExists(gitignorePath))
        ? ((await fs.readFile(gitignorePath, {
            encoding: "utf8",
          })) as string)
        : undefined;
      const lines =
        typeof gitignoreText === "string" ? gitignoreText.split(/\r?\n/) : [];
      const coversEnv = lines.some((line) =>
        [".env", ".env*", "*.env"].includes(line.trimEnd()),
      );
      const negatesEnv = lines.some((line) => line.trimEnd() === "!.env");
      if (!coversEnv && !negatesEnv) {
        if (typeof gitignoreText !== "string") {
          await fs.writeFile(gitignorePath, ".env\n", "utf8");
          result.created.push(".gitignore (covers .env)");
        } else {
          const needsLeadingNewline =
            gitignoreText.length > 0 && !gitignoreText.endsWith("\n");
          await fs.writeFile(
            gitignorePath,
            `${gitignoreText}${needsLeadingNewline ? "\n" : ""}.env\n`,
            "utf8",
          );
          result.updated.push(".gitignore (appended .env)");
        }
      } else if (coversEnv && !negatesEnv) {
        result.skipped.push(".gitignore (already covers .env)");
      }

      // Warn when DXG writes real DATABASE_URL and .gitignore doesn't cover .env
      if (!planToUse.envWrotePlaceholder && !coversEnv && !negatesEnv) {
        result.warnings.push(
          "WARN: .env contains a real DATABASE_URL but .gitignore does not cover .env. Consider adding .env to .gitignore to avoid committing secrets.",
        );
      }
    }
  } else if (planToUse.envExists && planToUse.envHasDatabaseUrl) {
    const gitignorePath = join(ctx.awareness.projectRoot, ".gitignore");
    const gitignoreText = (await fs.pathExists(gitignorePath))
      ? ((await fs.readFile(gitignorePath, {
          encoding: "utf8",
        })) as string)
      : undefined;
    const lines =
      typeof gitignoreText === "string" ? gitignoreText.split(/\r?\n/) : [];
    const coversEnv = lines.some((line) =>
      [".env", ".env*", "*.env"].includes(line.trimEnd()),
    );
    if (coversEnv) {
      result.skipped.push(".gitignore (already covers .env)");
    }
  }

  // Step 3c: Generate Drizzle schema (drizzle-kit generate) — ALWAYS
  // drizzle-kit generate is byte-stable on an unchanged schema.
  if (!ctx.dryRun) {
    try {
      const s = spinner();
      s.start("Generating Drizzle schema (drizzle-kit generate)");

      const agent = (ctx.installer?.agent ?? "npm") as PackageManagerAgent;
      const execResult = resolvePackageManagerCommand(agent, "execute-local", [
        "drizzle-kit",
        "generate",
      ]);

      try {
        const generateResult = await executeCommand(execResult.command, execResult.args, {
          cwd: process.cwd(),
          stdio: "pipe",
        });
        s.stop("Drizzle schema generated");
        void generateResult;
        result.created.push("Drizzle schema generated (drizzle/ folder)");
      } catch (executeError) {
        s.stop(`Failed to generate Drizzle schema`);
        const errorOutput =
          executeError instanceof Error && "stdout" in executeError
            ? ((executeError as ExecaError).stdout ??
              (executeError as ExecaError).stderr ??
              "")
            : "";
        const errorMessage =
          executeError instanceof Error
            ? executeError.message
            : String(executeError);
        const fullMessage = errorOutput
          ? `${errorMessage}\n\nCaptured output:\n${errorOutput}`
          : errorMessage;
        throw new SpawnError(execResult.command, execResult.args, fullMessage, {
          cause: executeError instanceof Error ? executeError : undefined,
        });
      }
    } catch (error) {
      throw new SpawnError(
        "drizzle-kit",
        ["generate"],
        error instanceof Error ? error.message : String(error),
        { cause: error instanceof Error ? error : undefined },
      );
    }
  } else {
    // Dry-run: record planned operations in LOGICAL EXECUTION ORDER
    if (!planToUse.initRequired) {
      result.skipped.push("Drizzle initialization (drizzle.config.ts already exists)");
    } else {
      result.wouldRun.push("drizzle-kit generate");
    }
  }

  // Step 3d: Push schema to database (drizzle-kit push) — only for SQLite
  // For server providers, users who need migrations run Drizzle Kit CLI directly.
  if (!ctx.dryRun && planToUse.provider === "sqlite") {
    try {
      const s = spinner();
      s.start("Pushing schema to database (drizzle-kit push)");

      const agent = (ctx.installer?.agent ?? "npm") as PackageManagerAgent;
      const execResult = resolvePackageManagerCommand(agent, "execute-local", [
        "drizzle-kit",
        "push",
      ]);

      try {
        const result = await executeCommand(execResult.command, execResult.args, {
          cwd: process.cwd(),
          stdio: "pipe",
        });
        s.stop("Schema pushed to database (drizzle-kit push)");
        void result;
      } catch (executeError) {
        s.stop(`Failed to push schema to database`);
        const errorOutput =
          executeError instanceof Error && "stdout" in executeError
            ? ((executeError as ExecaError).stdout ??
              (executeError as ExecaError).stderr ??
              "")
            : "";
        const errorMessage =
          executeError instanceof Error
            ? executeError.message
            : String(executeError);
        const fullMessage = errorOutput
          ? `${errorMessage}\n\nCaptured output:\n${errorOutput}`
          : errorMessage;
        throw new SpawnError(execResult.command, execResult.args, fullMessage, {
          cause: executeError instanceof Error ? executeError : undefined,
        });
      }
    } catch (error) {
      throw new SpawnError(
        "drizzle-kit",
        ["push"],
        error instanceof Error ? error.message : String(error),
        { cause: error instanceof Error ? error : undefined },
      );
    }
  }

  // Step 4: Add the selected database scripts to package.json
  const selectedScripts = resolveDrizzleDatabaseScripts(
    answers.databaseScripts,
    planToUse.provider,
  );
  if (selectedScripts.length === 0) {
    result.skipped.push("database scripts (skipped)");
  } else if (!ctx.dryRun) {
    let scriptResult: {
      added: string[];
      skipped: string[];
      conflicted: { script: string; existingCommand: string }[];
    };
    try {
      const scriptsToAdd: Record<string, string> = {};
      for (const name of selectedScripts) {
        scriptsToAdd[name] = drizzleScriptCatalog[name].command;
      }

      const packageJsonPath = join(ctx.awareness.projectRoot, "package.json");
      let currentPackageJson: Record<string, unknown> & { scripts?: Record<string, string> };
      try {
        currentPackageJson = await ctx.fs.readJson<
          Record<string, unknown> & { scripts?: Record<string, string> }
        >(packageJsonPath);
      } catch {
        currentPackageJson = { scripts: {} };
      }

      scriptResult = await addPackageScripts(
        currentPackageJson,
        ctx.awareness.projectRoot,
        ctx.dryRun ?? false,
        ctx.force ?? false,
        {
          readJson: ctx.fs.readJson,
          writeJson: ctx.fs.writeJson,
        },
        scriptsToAdd,
      );

      if (scriptResult.added.length > 0) {
        result.updated.push("package.json");
        result.updated.push(
          ...scriptResult.added.map(
            (script) => `package.json scripts (${script})`,
          ),
        );
      }
      if (scriptResult.skipped.length > 0) {
        result.skipped.push(
          ...scriptResult.skipped.map(
            (script) => `package.json script ${script} (already exists)`,
          ),
        );
      }
      if (scriptResult.conflicted.length > 0) {
        const conflictDetails = scriptResult.conflicted
          .map((c) => `${c.script} (existing: ${c.existingCommand})`)
          .join(", ");
        result.conflicts.push({
          path: `package.json scripts (${conflictDetails})`,
          existsAs: "file",
        });
      }
    } catch (error) {
      note(
        `Failed to add database scripts: ${error instanceof Error ? error.message : String(error)}`,
        "Warning",
      );
    }
  } else {
    result.wouldRun.push(
      `add database scripts to package.json (${selectedScripts.join(", ")})`,
    );
  }

  // Step 5: Handle DXG-owned application template (Drizzle Client integration)
  for (const { path, templatePath, data } of planToUse.filesToCreate) {
    let template: string;
    try {
      template = (await fs.readFile(templatePath, {
        encoding: "utf8",
      })) as string;
    } catch (error) {
      throw new TemplateMissingError(templatePath, {
        cause: error instanceof Error ? error : undefined,
      });
    }

    const rendered = await ctx.templates.render(template, data);
    const exists = await fs.pathExists(path);

    if (exists) {
      const stats = await fs.stat(path);
      const isDirectory = stats.isDirectory();

      if (isDirectory) {
        result.conflicts.push({ path, existsAs: "directory" });
        continue;
      }

      const current = (await fs.readFile(path, { encoding: "utf8" })) as string;
      if (normalizeContent(current) === normalizeContent(rendered)) {
        result.skipped.push(path);
        continue;
      }

      if (ctx.dryRun) {
        result.conflicts.push({ path, existsAs: "file" });
        continue;
      }

      if (ctx.force) {
        await fs.writeFile(path, rendered, "utf8");
        result.updated.push(path);
        continue;
      }

      result.conflicts.push({ path, existsAs: "file" });
      continue;
    } else {
      const dir = path.split("/").slice(0, -1).join("/");
      if (dir) {
        const dirExists = await fs.pathExists(dir);
        if (dirExists) {
          const dirStats = await fs.stat(dir);
          if (dirStats.isFile()) {
            result.conflicts.push({ path: dir, existsAs: "file" });
            continue;
          }
        }
      }

      if (!ctx.dryRun) {
        if (dir && !(await fs.pathExists(dir))) {
          await fs.mkdir(dir, { recursive: true });
        }
        await fs.writeFile(path, rendered, "utf8");
      }
      result.created.push(path);
    }
  }

  return result;
}