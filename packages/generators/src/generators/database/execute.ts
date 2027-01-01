
import type { GeneratorContext } from "../../types";
import { resolvePackageManagerCommand, type PackageManagerAgent } from "@dxgjs/fs";
import { executeCommand } from "@dxgjs/fs";
import { parseNlx, getCliCommand } from "@antfu/ni";
import type { ExecaError } from "execa";
import type { DependencyInstallResult } from "../../install/types";
import { installerFailureHint } from "../../install/installer";
import { withDlxBuildApprovals } from "../../install/dlx";
import { join, sep, dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { existsSync } from "fs";

// DXG Error types
import {
  BuildBlockedError,
  TemplateMissingError,
  InstallerFailureError,
  SpawnError,
} from "@dxgjs/errors";

// Shared database meta
import {
  providerData,
  providerPlaceholders,
  databaseScriptCatalog,
  SEED_CONFIG_COMMAND,
  PRISMA_CONFIG_PATH,
  PRISMA_PINNED_VERSION,
  buildPrismaInitArgs,
  resolveDatabaseScripts,
  normalizeContent,
} from "@dxgjs/database-meta";

import { writeEnvFile } from "../../lib/env-scripts";
import { applySeedConfigToPrismaFile } from "./seed-config";
import { addPackageScripts } from "@dxgjs/fs";
import type { PlanDatabaseResult } from "./plan";

/** Execution result shape for the database generator. */
export interface DatabaseExecResult {
  created: string[];
  updated: string[];
  skipped: string[];
  conflicts: { path: string; existsAs: "file" | "directory" }[];
  wouldRun: string[];
  warnings: string[];
}
import { spinner, note } from "@dxgjs/prompts";

/**
 * Robust template base path resolution that works in both source and dist contexts,
 * even when the code is inlined into the main bundle.
 *
 * The templates are located at:
 * - Source: packages/generators/src/generators/database/templates/
 * - Dist (separate bundle): packages/generators/dist/generators/database/templates/
 * - Dist (inlined in main bundle): packages/generators/dist/generators/database/templates/
 *
 * This function finds the package root by traversing up from the current file's
 * directory until it finds the @dxgjs/generators package.json, then resolves
 * the templates directory from there.
 */
function resolveDatabaseTemplateBasePath(): string {
  const currentFileUrl = import.meta.url;
  let currentDir = dirname(fileURLToPath(currentFileUrl));

  // Traverse up to find the package root (where package.json has name @dxgjs/generators)
  while (currentDir !== resolve(currentDir, "..")) {
    const packageJsonPath = join(currentDir, "package.json");
    if (existsSync(packageJsonPath)) {
      try {
        const packageJson = JSON.parse(require("fs").readFileSync(packageJsonPath, "utf8"));
        if (packageJson.name === "@dxgjs/generators") {
          // Found the generators package root
          // Templates are at dist/generators/database/templates/ in dist
          // or src/generators/database/templates/ in source
          const isDist = currentDir.endsWith("dist") || currentDir.endsWith(`${sep}dist`);
          const templatesDir = isDist
            ? join(currentDir, "generators", "database", "templates")
            : join(currentDir, "src", "generators", "database", "templates");
          if (existsSync(templatesDir)) {
            return templatesDir;
          }
        }
      } catch {
        // Ignore parse errors, continue traversing
      }
    }
    currentDir = resolve(currentDir, "..");
  }

  // Fallback: use caller-based resolution (works when not inlined)
  const callerDir = dirname(fileURLToPath(import.meta.url));
  return join(callerDir, "templates");
}

const databaseTemplateBasePath = resolveDatabaseTemplateBasePath();

// Simple template resolver without validation (validation happens at use site)
function resolveDbTemplate(templateName: string): string {
  return join(databaseTemplateBasePath, templateName);
}

// Patch providerData with correct template paths
const patchedProviderData = { ...providerData };
for (const key of Object.keys(patchedProviderData)) {
  const provider = patchedProviderData[key];
  if (provider.templatePath) {
    const templateName =
      provider.templatePath.split(sep).pop() || provider.templatePath;
    patchedProviderData[key] = {
      ...provider,
      templatePath: resolveDbTemplate(templateName),
    };
  }
}
const providerDataLocal = patchedProviderData;

// Execution function
export async function executeDatabase(
  answers: Record<string, unknown>,
  ctx: GeneratorContext,
  plan?: PlanDatabaseResult,
): Promise<{
  created: string[];
  updated: string[];
  skipped: string[];
  conflicts: { path: string; existsAs: "file" | "directory" }[];
  wouldRun: string[];
  warnings: string[];
}> {
  const { fs } = ctx;
  const planToUse = plan ?? (await import("./plan")).planDatabase(answers);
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

  // Steps 1-2: Install dependencies through the installer seam. The seam
  // (built in prepareContext from the detected agent) resolves the command,
  // pre-writes the manager's build approvals for exactly the plan's
  // requiresBuild names, runs with buffered output, and classifies. This
  // generator holds ZERO package-manager logic — no if (pm === "pnpm"),
  // ever. The spinner stays Clack-native: it runs above the buffered
  // install and the captured output is echoed on completion.
  if (!ctx.dryRun) {
    if (!ctx.installer) {
      throw new InstallerFailureError(
        "installer-unavailable",
        "Dependency installer unavailable: the generator context was built without one (package manager could not be detected).",
      );
    }
    // Reconciliation visibility: the Prisma packages were intentionally
    // left out of the install batches (already declared at the verified
    // pin) — surfaced in the summary so a second run reads as a no-op for
    // them, not as a silent omission. Unconditional on satisfaction: with
    // the declared provider-deps drop, a fully-reconciled rerun has EMPTY
    // batches, and the omission still deserves its summary line.
    if (planToUse.prismaDeclarationsSatisfied) {
      const providerObj =
        providerDataLocal[planToUse.provider as keyof typeof providerDataLocal];
      const skippedPrisma = [];
      if (planToUse.devPackages.some((p) => p.startsWith("prisma@")) === false &&
          planToUse.regularPackages.some((p) => p.startsWith("prisma@")) === false) {
        // Check if prisma was in the original provider devDependencies
        if (providerObj.devDependencies.some((p) => p.startsWith("prisma@"))) {
          skippedPrisma.push("prisma");
        }
      }
      if (planToUse.devPackages.some((p) => p.startsWith("@prisma/client@")) === false &&
          planToUse.regularPackages.some((p) => p.startsWith("@prisma/client@")) === false) {
        // Check if @prisma/client was in the original provider dependencies
        if (providerObj.dependencies.some((p) => p.startsWith("@prisma/client@"))) {
          skippedPrisma.push("@prisma/client");
        }
      }
      if (skippedPrisma.length > 0) {
        result.skipped.push(
          `${skippedPrisma.join(" and ")} reinstall (already declared at the verified pin)`,
        );
      }
    }
    // Same visibility for the non-Prisma provider dependencies dropped by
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
        // Normalized failure: reason is machine-usable, hint/suggestion
        // carry the manager's own remediation. A build-script-blocked
        // outcome is reported as what it is — an approval gap, not a
        // broken install.
        const hint = installerFailureHint(installResult);
        if (installResult.reason === "build-script-blocked") {
          // Extract blocked package names from the hint/output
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

      // Even on success, silently-blocked builds are surfaced — the
      // silent-drift hazard (npm/bun/yarn-berry exit 0 with scripts
      // skipped). A note (not a spinner line) because the install itself
      // succeeded; the user must still know their native artifacts may be
      // missing until they approve.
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
    // Resolve package manager commands using the new unified API (fallback to npm if unknown)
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

  // Step 3: .env additive reconciliation (decision document, section 5).
  // MOVED BEFORE Prisma initialization so that when `prisma init` runs,
  // .env already has the correct DATABASE_URL. This prevents prisma init
  // from outputting a warning about existing .env with DATABASE_URL.
  // `prisma init` preserves an existing .env byte-for-byte but NEVER adds
  // DATABASE_URL to it (verified empirically) — the historical false
  // success: green run, broken runtime. DXG owns the gap:
  // - .env absent → create a minimal one with header. When init ran, it
  //   created a .env with DATABASE_URL="" (empty) that the write below
  //   REPLACES with the minimal file — envExists holds the PRE-RUN truth,
  //   so the "absent" branch wins over init's empty placeholder.
  // - .env present without DATABASE_URL → SQLite: append DATABASE_URL line;
  //   server providers: do nothing (user configures later via .env or CLI).
  // - .env already defines DATABASE_URL → untouched.
  // The line's VALUE (plan.envDatabaseUrlLine): SQLite gets the conventional
  // file URL (empty fails `prisma db push`). Server providers only get a
  // DATABASE_URL line when user explicitly provides one (interactive opt-in
  // or CLI). In non-interactive mode without explicit databaseUrl, nothing
  // is written — user configures later.
  // Track whether we created/updated .env in this run (for .gitignore gating)
  let envCreatedOrUpdated = false;
  // Check if we have individual env lines to write (for mysql, sqlserver)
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
        // In dry-run we can't check actual .env content, so we note the possibility
        result.wouldRun.push(
          "check .env for missing individual params (mysql/sqlserver)",
        );
      } else {
        result.wouldRun.push("skip .env (already has DATABASE_URL)");
      }
    }
  } else {
    const envPath = join(ctx.awareness.projectRoot, ".env");
    // decideEnvDatabaseUrl returns the full `DATABASE_URL="..."` line;
    // writeEnvFile already emits `${key}=${value}`, so extract the value only (with quotes).
    const databaseUrlLine = planToUse.envDatabaseUrlLine;
    const databaseUrlValue = databaseUrlLine
      ? databaseUrlLine.replace(/^DATABASE_URL\s*=/, "")
      : undefined;
    const individualLines = planToUse.envIndividualLines;
    const individualEntries: [string, string][] = [];
    if (individualLines) {
      for (const line of individualLines.split("\n")) {
        // buildIndividualEnvLines emits `KEY="value"`; writeEnvFile already
        // emits `${key}=${value}`, so pass the value only (everything after
        // the first '=', quotes included) to avoid `KEY=KEY="value"`.
        const [varName, ...valueParts] = line.split("=");
        if (!varName) continue;
        individualEntries.push([varName, valueParts.join("=")]);
      }
    }
    const providerPlaceholder = providerPlaceholders[planToUse.provider];

    try {
      // Use pre-read envContent from inspection (pre-run truth), mirroring the
      // original implementation. This avoids fs-seam path mismatches (e.g.
      // Windows `.\env` vs `.env` in the mock store) that would otherwise make
      // writeEnvFile treat an existing .env as a new file and add a header.
      const envText = planToUse.envContent;
      const envExists = typeof envText === "string";
      const header: string[] = [];
      const replace: Record<string, string> = {};
      const addIfMissing: Record<string, string> = {};
      let hasDatabaseUrl = false;

      if (!envExists) {
        // New file: the header is written only on creation.
        header.push("# Environment variables — declared by the database layer");
        if (databaseUrlValue) replace.DATABASE_URL = databaseUrlValue;
        for (const [key, value] of individualEntries) addIfMissing[key] = value;
      } else {
        hasDatabaseUrl = /^\s*(?:export\s+)?DATABASE_URL\s*=/m.test(envText!);
        // Replace a DXG placeholder with the user URL; never touch an already
        // real DATABASE_URL value.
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

  // Step 3b: Execute Prisma initialization — GATED (idempotence). init runs
  // ONLY when prisma/schema.prisma is missing:
  // `prisma init` exits 1 when any prisma/ folder exists (even empty) and
  // CLOBBERS an existing prisma7.config.ts (both verified empirically).
  // If schema is missing but config exists, init runs to create the schema
  // (clobbers config - known limitation), otherwise `prisma generate` fails.
  // Now runs AFTER .env reconciliation so .env already has correct DATABASE_URL.
  const providerObj =
    providerDataLocal[planToUse.provider as keyof typeof providerDataLocal];
  if (!ctx.dryRun && !planToUse.initRequired) {
    result.skipped.push("Prisma initialization (schema.prisma already exists)");
  } else if (!ctx.dryRun) {
    try {
      const s = spinner();
      s.start(
        `Initializing Prisma with provider ${providerObj.prismaProvider}...`,
      );

      // The skills decision (DXG-owned) is translated here into the exact
      // prisma init argument contract. This array is the single source of
      // truth for BOTH the primary resolution and the originalArgs fallback
      // below, so the two paths can never diverge.
      const prismaInitArguments = buildPrismaInitArgs(
        providerObj.prismaProvider,
        planToUse.installPrismaSkills === true,
        planToUse.prismaInitOutput,
      );

      // Use the existing command execution infrastructure
      const prismaResolved = await getCliCommand(
        parseNlx,
        prismaInitArguments,
        {
          cwd: process.cwd(),
          programmatic: true,
        },
      );

      if (!prismaResolved) {
        throw new SpawnError(
          "prisma",
          ["init"],
          "Failed to resolve prisma command",
        );
      }

      const {
        command: prismaCmdInitial,
        args: prismaArgsInitial,
        cwd: prismaResolvedCwd,
      } = prismaResolved;

      let prismaCmd = prismaCmdInitial;
      let prismaArgs = prismaArgsInitial;

      // Workaround for @antfu/ni issue with dlx commands
      // When args starts with ["prisma@7", "init"], some versions incorrectly resolve to "<agent> add ..."
      // Built from the same contract as the primary path (see prismaInitArguments).
      const originalArgs = [...prismaInitArguments];
      const pinnedPrismaSpec = `prisma@${PRISMA_PINNED_VERSION}`;
      if (
        originalArgs.length >= 2 &&
        originalArgs[0] === pinnedPrismaSpec &&
        originalArgs[1] === "init" &&
        prismaArgs.includes("add")
      ) {
        // Correct the command to use npx (universal)
        prismaCmd = "npx";
        // Use the intended arguments
        prismaArgs = originalArgs;
      }

      // pnpm dlx build approval (install-layer adapter): when the command
      // really is `pnpm dlx`, pass --allow-build for exactly the plan's
      // approvalOnly packages — otherwise pnpm's dlx cache install drops
      // the transitive @prisma/engines postinstall into ignoredBuilds and
      // (TTY) prompts "Choose which packages to build" inside this spinner,
      // or (non-TTY) silently skips the schema-engine binary download.
      prismaArgs = withDlxBuildApprovals(
        prismaCmd,
        prismaArgs,
        planToUse.dependencyPlan,
      );

      const prismaExecuteCwd = prismaResolvedCwd ?? process.cwd();

      try {
        // Use stdio: "pipe" to capture output and prevent leakage into the terminal.
        // Output is only surfaced on failure for diagnostics.
        const result = await executeCommand(prismaCmd, prismaArgs, {
          cwd: prismaExecuteCwd,
          stdio: "pipe",
        });
        s.stop(
          `Prisma initialized successfully with provider ${providerObj.prismaProvider}`,
        );
        // Success: output is intentionally discarded to keep the terminal clean.
        // The Clack spinner provides the user-facing progress indication.
        void result; // Acknowledge captured output is intentionally unused on success.
      } catch (executeError) {
        s.stop(`Failed to initialize Prisma`);
        // Capture stdout/stderr from the error for diagnostics.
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
        // Include captured output in the error message for actionable diagnostics.
        const fullMessage = errorOutput
          ? `${errorMessage}\n\nCaptured output:\n${errorOutput}`
          : errorMessage;
        throw new SpawnError(prismaCmd, prismaArgs, fullMessage, {
          cause: executeError instanceof Error ? executeError : undefined,
        });
      }
    } catch (error) {
      throw new SpawnError(
        "prisma",
        ["init"],
        error instanceof Error ? error.message : String(error),
        { cause: error instanceof Error ? error : undefined },
      );
    }
  }

  // Step 3c: .gitignore coverage for the .env this run wrote. `prisma
  // init` warns about it ("Don't forget to add .env in it to not commit
  // any private information" — live-captured in the audit reference
  // run) but never acts. DXG owns the DATABASE_URL declaration, so DXG
  // closes the hygiene loop — additively and byte-preservingly,
  // mirroring Step 3b's philosophy:
  // - .gitignore absent → create a minimal one covering .env.
  // - present without .env coverage → APPEND the line; every existing
  //   byte is preserved.
  //   - already covering .env (whole-line spellings: .env, .env*,
  //   *.env — the only spellings git actually ignores .env under,
  //   probe-verified 2026-10-11; ".env.*" does NOT cover .env) →
  //   untouched. Trailing spaces are insignificant to git (trimmed
  //   for the comparison); leading spaces are significant — an
  //   indented "  .env" is not coverage and must not count.
  // - an explicit `!.env` negation is a deliberate user choice to track
  //   .env → respected, untouched.
  // Scoped to runs where DXG created or updated .env: a user-owned .env
  // that already declared DATABASE_URL is none of DXG's business, and
  // reruns find DATABASE_URL already declared, never re-entering this
  // path (idempotent by construction).
  if (envCreatedOrUpdated) {
    if (ctx.dryRun) {
      result.wouldRun.push("ensure .gitignore covers .env");
    } else {
      const gitignorePath = join(ctx.awareness.projectRoot, ".gitignore");
      // pathExists BEFORE readFile: readFile throws ENOENT on a missing
      // file (there is no pre-run inspection for .gitignore — unlike
      // .env's envExists marker), so existence is checked here.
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
        // .gitignore already covers .env — nothing to do
        result.skipped.push(".gitignore (already covers .env)");
      }

      // Task 7: Add WARN when DXG writes real DATABASE_URL (not placeholder)
      // and .gitignore doesn't cover .env
      if (!planToUse.envWrotePlaceholder && !coversEnv && !negatesEnv) {
        result.warnings.push(
          "WARN: .env contains a real DATABASE_URL but .gitignore does not cover .env. Consider adding .env to .gitignore to avoid committing secrets.",
        );
      }
    }
  } else if (planToUse.envExists && planToUse.envHasDatabaseUrl) {
    // .env already has DATABASE_URL — check if .gitignore covers it for summary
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

  // Step 3d: Run prisma db push to initialize the database with the schema.
  // This MUST run after .env reconciliation (Step 3b) so that DATABASE_URL
  // is correctly configured. For SQLite, this creates the dev.db file and
  // applies the schema. For server providers, prisma db push is NOT run by
  // DXG — users who need migrations run the Prisma CLI directly (prisma
  // migrate dev) or use external workflows. This step is required on every
  // run (fresh or reconcile) for SQLite because schema changes between runs
  // would leave the database stale. `prisma db push` is idempotent on an
  // unchanged schema (verified empirically).
  if (!ctx.dryRun && planToUse.provider === "sqlite") {
    try {
      const s = spinner();
      s.start("Pushing schema to database (prisma db push)");

      // Use the locally installed Prisma binary via the package manager's
      // exec command (pnpm prisma, npx prisma, yarn prisma, bunx prisma)
      // instead of dlx (which downloads Prisma fresh each time). This is
      // faster since Prisma is already installed as a dev dependency.
      const agent = (ctx.installer?.agent ?? "npm") as PackageManagerAgent;
      const execResult = resolvePackageManagerCommand(agent, "execute-local", ["prisma", "db", "push"]);

      try {
        // Use stdio: "pipe" to capture output and prevent leakage into the terminal.
        // Output is only surfaced on failure for diagnostics.
        const result = await executeCommand(execResult.command, execResult.args, {
          cwd: process.cwd(),
          stdio: "pipe",
        });
        s.stop("Schema pushed to database (prisma db push)");
        // Success: output is intentionally discarded to keep the terminal clean.
        void result;
      } catch (executeError) {
        s.stop(`Failed to push schema to database`);
        // Capture stdout/stderr from the error for diagnostics.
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
        // Include captured output in the error message for actionable diagnostics.
        const fullMessage = errorOutput
          ? `${errorMessage}\n\nCaptured output:\n${errorOutput}`
          : errorMessage;
        throw new SpawnError(execResult.command, execResult.args, fullMessage, {
          cause: executeError instanceof Error ? executeError : undefined,
        });
      }
    } catch (error) {
      throw new SpawnError(
        "prisma",
        ["db", "push"],
        error instanceof Error ? error.message : String(error),
        { cause: error instanceof Error ? error : undefined },
      );
    }
  } else if (planToUse.provider === "sqlite") {
    // Dry-run: record the planned prisma db push (SQLite only).
    // NOTE: This is intentionally NOT added here to avoid duplication.
    // The dry-run block below (step 3e) adds it in the correct logical order.
  }

  // Step 3e: Generate the Prisma Client — ALWAYS (decision document,
  // section "always-generate"): `prisma generate` is byte-stable on an
  // unchanged schema (verified empirically, identical sha256 across runs)
  // and costs 300-700 ms, while skipping on client-existence alone is
  // indefensible (a model added between two runs would leave a stale
  // client — the staleness case). The command therefore runs on every
  // reconcile, fresh OR existing, after a skipped OR executed init.
  // Runs AFTER prisma db push so the generated client reflects the
  // database state.
  if (!ctx.dryRun) {
    // Step 3e: Generate the Prisma Client. Prisma 7 has NO auto-generate —
    // @prisma/client ships a stub that throws "did not initialize yet" at
    // import time until `prisma generate` runs, and no install-lifecycle
    // script triggers it. Without this step the generated lib/prisma.ts
    // would import a path that does not exist yet.
    //
    // Use the locally installed Prisma binary via the package manager's
    // exec command (pnpm prisma, npx prisma, yarn prisma, bunx prisma)
    // instead of dlx (which downloads Prisma fresh each time). This is
    // faster since Prisma is already installed as a dev dependency.
    try {
      const s = spinner();
      s.start("Generating Prisma Client");

      // Map agent to exec command for running local binaries
      const agent = (ctx.installer?.agent ?? "npm") as PackageManagerAgent;
      const execResult = resolvePackageManagerCommand(agent, "execute-local", ["prisma", "generate", "--no-hints"]);

      try {
        // Use stdio: "pipe" to capture output and prevent leakage into the terminal.
        // Output is only surfaced on failure for diagnostics.
        const generateResult = await executeCommand(execResult.command, execResult.args, {
          cwd: process.cwd(),
          stdio: "pipe",
        });
        s.stop("Prisma Client generated");
        // Success: output is intentionally discarded to keep the terminal clean.
        void generateResult; // Acknowledge captured output is intentionally unused on success.
        // Report Prisma Client generation in the operation summary.
        result.created.push("Prisma Client generated");
      } catch (executeError) {
        s.stop(`Failed to generate Prisma Client`);
        // Capture stdout/stderr from the error for diagnostics.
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
        // Include captured output in the error message for actionable diagnostics.
        const fullMessage = errorOutput
          ? `${errorMessage}\n\nCaptured output:\n${errorOutput}`
          : errorMessage;
        throw new SpawnError(execResult.command, execResult.args, fullMessage, {
          cause: executeError instanceof Error ? executeError : undefined,
        });
      }
    } catch (error) {
      throw new SpawnError(
        "prisma",
        ["generate", "--no-hints"],
        error instanceof Error ? error.message : String(error),
        { cause: error instanceof Error ? error : undefined },
      );
    }
  } else {
    // Dry-run: record planned operations in LOGICAL EXECUTION ORDER
    // (matching the real execution flow and dxg add auth's Operation Summary structure):
    // 1. Dependencies (already added above in the dry-run block for steps 1-2)
    // 2. Initialization & Files: prisma init + Prisma-owned files
    // 3. Environment Configuration: .env reconciliation
    // 4. Schema Synchronization: prisma db push (SQLite only)
    // 5. Client Generation: prisma generate --no-hints
    // 6. NPM Scripts (added later in step 4 dry-run block)

    // 2. Initialization & Files
    if (!planToUse.initRequired) {
      result.skipped.push("Prisma initialization (schema.prisma already exists)");
    } else {
      // Reflect the DXG-owned skills decision in the planned command:
      // No (default) → "--no-skills" is part of the planned arguments;
      // Yes → the flag is omitted (prisma@7 then installs skills
      // non-interactively). Nothing is executed in dry-run mode.
      const plannedArgs = buildPrismaInitArgs(
        providerObj.prismaProvider,
        planToUse.installPrismaSkills === true,
        planToUse.prismaInitOutput,
      )
        .slice(1) // drop the "prisma@7" package spec for display
        .join(" ");
      result.wouldRun.push(`prisma ${plannedArgs}`);
      // Prisma-owned files created by prisma init
      result.wouldRun.push(
        "create prisma/schema.prisma, prisma7.config.ts, .env (Prisma-owned)",
      );
    }

    // 3. Environment Configuration (already added above in the dry-run block for step 3b)
    // The .env reconciliation dry-run entries were added earlier in the function.

    // 4. Schema Synchronization (SQLite only)
    if (planToUse.provider === "sqlite") {
      result.wouldRun.push("prisma db push");
    }

    // 5. Client Generation
    result.wouldRun.push("prisma generate --no-hints");
  }

  // Step 4: Add the selected database scripts to package.json
  const selectedScripts = resolveDatabaseScripts(
    answers.databaseScripts,
    planToUse.provider,
  );
  if (selectedScripts.length === 0) {
    // "Skip" (or an empty customize selection): package.json is left
    // untouched; the summary makes the skip visible.
    result.skipped.push("database scripts (skipped)");
  } else if (!ctx.dryRun) {
    // Declared with let (not const) because addPackageScripts is the
    // sole assignment; the initial value documents the empty-result shape
    // for the catch path below.
    let scriptResult: {
      added: string[];
      skipped: string[];
      conflicted: { script: string; existingCommand: string }[];
    };
    try {
      const scriptsToAdd: Record<string, string> = {};
      for (const name of selectedScripts) {
        scriptsToAdd[name] = databaseScriptCatalog[name].command;
      }

      // Read package.json FRESH from disk. Steps 1-2 of this run executed the
      // package manager, which persists the newly installed dependencies into
      // package.json on disk. `ctx.awareness.packageJson` is the pre-install
      // snapshot captured ONCE at CLI bootstrap (detectProjectAwareness) —
      // handing it to addPackageScripts would write that stale snapshot back
      // verbatim (full writeJson overwrite), erasing every dependency the
      // package manager just recorded: node_modules had Prisma, the manifest
      // no longer declared it, and a later `pnpm prisma ...` pruned the
      // "extraneous" packages. ProjectAwareness stays read-only knowledge.
      const packageJsonPath = join(ctx.awareness.projectRoot, "package.json");
      let currentPackageJson: Record<string, unknown> & { scripts?: Record<string, string> };
      try {
        currentPackageJson = await ctx.fs.readJson<
          Record<string, unknown> & { scripts?: Record<string, string> }
        >(packageJsonPath);
      } catch {
        // package.json doesn't exist (e.g., dry-run in empty dir) - use empty object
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

      // Seed support (Prisma 7 contract): `prisma db seed` resolves its
      // command from `migrations.seed` in prisma7.config.ts — never from
      // package.json. Applied as its own file write, separate from the
      // scripts write-back (different file, different semantics): the
      // rest of the Prisma-owned config is preserved byte-for-byte.
      if (planToUse.seedSelected) {
        const seedConfigResult = await applySeedConfigToPrismaFile(
          ctx.fs,
          ctx.awareness.projectRoot,
          ctx.force ?? false,
        );
        if (seedConfigResult.conflictExisting !== undefined) {
          result.conflicts.push({
            path: `${PRISMA_CONFIG_PATH} migrations.seed (existing: ${seedConfigResult.conflictExisting})`,
            existsAs: "file",
          });
        } else if (seedConfigResult.added) {
          result.updated.push(
            `${PRISMA_CONFIG_PATH} migrations.seed (${SEED_CONFIG_COMMAND})`,
          );
        }
        // skipped → already configured identically; the summary reports
        // it through the script result (db:seed already exists).
      }

      // Record script results into the structured operation result —
      // rendered once by summarizeDatabase, never narrated mid-run.
      if (scriptResult.added.length > 0) {
        // If we added scripts, we've updated package.json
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
      // Don't fail the whole generator for script issues — but a missing
      // scripts section is actionable context the user needs to know about,
      // so it earns a single dedicated note (not part of the success summary).
      note(
        `Failed to add database scripts: ${error instanceof Error ? error.message : String(error)}`,
        "Warning",
      );
    }
  } else {
    // Dry-run: record the planned script additions for the summary
    result.wouldRun.push(
      `add database scripts to package.json (${selectedScripts.join(", ")})`,
    );
  }

  // Step 4: Handle DXG-owned application template (Prisma Client integration)
  for (const { path, templatePath, data } of planToUse.filesToCreate) {
    // Read the template file with utf8 encoding to get a string directly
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
      // Check if it's a file or directory
      const stats = await fs.stat(path);
      const isDirectory = stats.isDirectory();

      if (isDirectory) {
        // Directory collision - expected path is occupied by a directory
        result.conflicts.push({ path, existsAs: "directory" });
        continue;
      }

      // It's a file, check content (normalize line endings and trailing spaces for idempotence)
      const current = (await fs.readFile(path, { encoding: "utf8" })) as string;
      if (normalizeContent(current) === normalizeContent(rendered)) {
        result.skipped.push(path);
        continue;
      }

      // File exists with different content - handle based on dryRun and force flags
      if (ctx.dryRun) {
        // In dry-run mode, report as conflict (would need user interaction or force to resolve)
        result.conflicts.push({ path, existsAs: "file" });
        continue;
      }

      if (ctx.force) {
        // Force overwrite
        await fs.writeFile(path, rendered, "utf8");
        result.updated.push(path);
        continue;
      }

      // Without force, treat as conflict
      result.conflicts.push({ path, existsAs: "file" });
      continue;
    } else {
      // Path doesn't exist, check if parent directory would be a file collision
      const dir = path.split("/").slice(0, -1).join("/");
      if (dir) {
        const dirExists = await fs.pathExists(dir);
        if (dirExists) {
          const dirStats = await fs.stat(dir);
          if (dirStats.isFile()) {
            // Parent path is occupied by a file
            result.conflicts.push({ path: dir, existsAs: "file" });
            continue;
          }
        }
      }

      // Safe to create
      if (!ctx.dryRun) {
        // Ensure the directory exists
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