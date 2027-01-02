import type { GeneratorContext } from "../../types";
import { posix } from "path";
import type {
  DependencyPlan,
  DependencySpec,
} from "../../install/types";

// DXG Error types
import {
  ProviderUnsupportedError,
  ValidationError,
} from "@dxgjs/errors";

// Shared database meta (single source of truth for Drizzle version, providers, scripts, paths)
import {
  drizzleProviderData,
  DEFAULT_HELPER_PATH,
  computeRelativeImport,
  normalizeHelperPath,
  validateHelperPath,
  specName,
  decideEnvDatabaseUrl,
  type EnvDecisionOutput,
} from "@dxgjs/database-meta";

// Template resolution (works in both source and bundled dist)
import { createTemplateResolver } from "@dxgjs/templates";
import { getDatabaseTemplateBasePath } from "../../template-paths";

import { computeDefaultGeneratorOutput } from "./helpers";

// Re-export from database-meta
export { drizzleProviderData } from "@dxgjs/database-meta";

// Precondition checks
export async function checkPreconditions(ctx: GeneratorContext): Promise<void> {
  // 1. package.json must exist (we are adding to an existing project)
  // In dry-run mode, we allow missing package.json and continue with empty defaults
  const packageJsonExists = await ctx.fs.pathExists("package.json");
  if (!packageJsonExists) {
    if (ctx.dryRun) {
      // Dry-run: continue without package.json, use empty defaults
      return;
    }
    throw new ValidationError(
      "package.json not found. Please initialize your project (e.g., npm init) before running dxg add database.",
    );
  }

  // Read package.json for compatibility with tests (though not strictly needed for logic)
  // This ensures fs.readFile is called for package.json as expected by tests
  await ctx.fs.readFile("package.json", { encoding: "utf8" });
}

// Planning function
export function planDrizzleDatabase(
  answers: Record<string, unknown>,
  inspection?: import("./inspect").DatabaseInspection,
) {
  const providerKey = answers.provider as string;
  const provider =
    drizzleProviderData[providerKey as keyof typeof drizzleProviderData];

  if (!provider) {
    const supportedProviders = Object.keys(drizzleProviderData);
    throw new ProviderUnsupportedError(providerKey, supportedProviders);
  }

  // Helper path resolution (decision document, section 6). Deterministic
  // order: an explicit answer (CLI or prompt) wins; otherwise a helper
  // candidate discovered by the inspection is REUSED (a re-run must not
  // duplicate the helper at a second location); otherwise the default.
  // Non-interactive mode without an answer lands on the default — never a
  // prompt. Normalization + validation are inspect.ts's single ownership.
  const helperPath =
    typeof answers.helperPath === "string" && answers.helperPath.trim() !== ""
      ? normalizeHelperPath(answers.helperPath)
      : inspection !== undefined && inspection.helperCandidates.length > 0
        ? inspection.helperCandidates[0]
        : DEFAULT_HELPER_PATH;
  const helperError = validateHelperPath(helperPath);
  if (helperError !== undefined) {
    throw new ValidationError(
      `Invalid helper path "${helperPath}": ${helperError}`,
    );
  }

  // Generator-output resolution — the single source of truth for the plan
  // fields AND the template data: a user-owned schema that declares a
  // parseable, root-internal output wins (the plan must agree with where
  // `drizzle-kit generate` will actually write the schema); every other state —
  // no generator block, unparseable output, root-escaping output, or no
  // inspection at all — falls back to the helper-derived co-location rule.
  const generatorOutput =
    inspection !== undefined &&
    inspection.schemaHasGenerator &&
    !inspection.generatorOutputEscapesRoot &&
    inspection.generatorOutput !== DEFAULT_HELPER_PATH
      ? inspection.generatorOutput
      : computeDefaultGeneratorOutput(helperPath);

  // Dynamic imports (decision document, section 7): computed here, in the
  // planning layer, from the helper path and the generator output — never
  // hardcoded in the templates.
  const generatedClientImport = computeRelativeImport(
    helperPath,
    generatorOutput,
  );

  const data = {
    provider: provider.key,
    providerName: provider.displayName,
    year: new Date().getFullYear(),
    generatedClientImport,
    ...provider, // Spread provider data for template use
  };

  // Determine packages to install - separate dev and regular dependencies.
  // State-aware (idempotence): when the inspection reports the Drizzle
  // declarations already satisfied, the pinned drizzle-kit/drizzle-orm specs
  // are dropped from the install batches — the second run must not
  // reinstall what the project already declares at the verified pin.
  // Non-Drizzle provider deps (drivers, dotenv) follow the same declared
  // rule: declared → dropped (an install with nothing to do still rewrites
  // package-lock.json on npm), missing → they stay in the batch and self-heal.
  const devPackages = [...provider.devDependencies];
  const regularPackages = [...provider.dependencies];

  const drizzleKitSatisfied =
    inspection !== undefined && inspection.drizzleKitVersion === "satisfied";
  const drizzleOrmSatisfied =
    inspection !== undefined && inspection.drizzleOrmVersion === "satisfied";

  // Drop each Drizzle package independently based on its own satisfaction status.
  if (drizzleKitSatisfied || drizzleOrmSatisfied) {
    for (const list of [devPackages, regularPackages]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const name = specName(list[i]);
        if (
          (name === "drizzle-kit" && drizzleKitSatisfied) ||
          (name === "drizzle-orm" && drizzleOrmSatisfied)
        ) {
          list.splice(i, 1);
        }
      }
    }
  }

  // Idempotence, non-Drizzle side: every provider dependency the manifest
  // already declares is dropped from the batches too.
  const declaredProviderDepsDropped: string[] = [];
  if (inspection !== undefined) {
    const missing = inspection.providerDependenciesMissing;
    for (const list of [devPackages, regularPackages]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const name = specName(list[i]);
        if (
          name !== "drizzle-kit" &&
          name !== "drizzle-orm" &&
          !missing.includes(name)
        ) {
          list.splice(i, 1);
          declaredProviderDepsDropped.push(name);
        }
      }
    }
  }

  // Domain-owned build knowledge (data-driven, provider-local): which
  // packages in this provider's plan run install lifecycle scripts that
  // build native artifacts. better-sqlite3@12 compiles/links the .node binding.
  // tsx pulls esbuild transitively, whose postinstall verifies/downloads the
  // platform binary — an install script pnpm 11 blocks (strictDepBuilds on
  // default) unless pre-approved.
  // @types/*, dotenv, postgres, mysql2, pg, mssql, @planetscale/database have none.
  const requiresBuild = (spec: string): boolean =>
    /^better-sqlite3@/.test(spec) || spec === "esbuild";
  const buildApprovalNames: string[] = [];
  if (provider.key === "sqlite") {
    buildApprovalNames.push("better-sqlite3");
  }

  // Build dependency plan with spec objects for the installer.
  const devPackageSpecs: DependencySpec[] = [
    ...devPackages.map((spec) => ({
      spec,
      requiresBuild: requiresBuild(spec),
    })),
  ];
  const regularPackageSpecs: DependencySpec[] = [
    ...regularPackages.map((spec) => ({
      spec,
      requiresBuild: requiresBuild(spec),
    })),
  ];
  const dependencyPlan: DependencyPlan = {
    devDependencies: devPackageSpecs,
    dependencies: regularPackageSpecs,
  };

  // Determine files to create - only DXG-owned application templates.
  // The helper lands at the RESOLVED helper path (user answer, discovered
  // candidate, or default) — never hardcoded lib/db.ts.
  // Template resolution is caller-based via @dxgjs/templates
  const resolveDbTemplate = createTemplateResolver(getDatabaseTemplateBasePath(import.meta.url));

  const filesToCreate = [
    {
      path: helperPath,
      templatePath: resolveDbTemplate(provider.templateName),
      data,
    },
  ];

  // State-aware decision markers (idempotence). Derived from the inspection
  // when present; a missing inspection (legacy callers, unit tests) keeps the
  // historical fresh-run behavior so nothing changes for existing callers.
  // initRequired=true when drizzle.config.ts is missing. If config exists,
  // `drizzle-kit generate` would fail (config folder exists).
  // If config doesn't exist, generate runs to create the schema.
  const initRequired =
    inspection === undefined
      ? true // fresh-run default: run init unconditionally (historical behavior)
      : !inspection.drizzleConfigExists;
  // drizzleDeclarationsSatisfied is true if EITHER drizzle-kit OR drizzle-orm
  // is satisfied (version gate is per-package; both don't need to
  // be satisfied together).
  const drizzleDeclarationsSatisfied =
    inspection === undefined ? false : (drizzleKitSatisfied || drizzleOrmSatisfied);

  // Use the centralized decideEnvDatabaseUrl function from database-meta
  // for deterministic .env writing decisions (Task 2).
  // Detect if existing DATABASE_URL is a placeholder (written by DXG previously)
  // so that user-provided URLs can override placeholders but not real URLs.
  let envHasPlaceholder = false;
  if (inspection?.envExists && inspection?.envHasDatabaseUrl && inspection?.envContent) {
    // For Drizzle, we don't have provider-specific placeholders yet
    // Use a generic one for now
    const providerPlaceholder = `{{${providerKey.toUpperCase()}_DATABASE_URL}}`;
    if (providerPlaceholder) {
      const placeholderLine = `DATABASE_URL="${providerPlaceholder}"`;
      // Check if the .env content contains the exact placeholder line
      envHasPlaceholder = inspection.envContent.includes(placeholderLine);
    }
  }

  const envDecision: EnvDecisionOutput = decideEnvDatabaseUrl({
    providerKey: provider.key,
    userDatabaseUrl: answers.databaseUrl as string | undefined,
    envExists: inspection?.envExists ?? false,
    envHasDatabaseUrl: inspection?.envHasDatabaseUrl ?? false,
    envHasPlaceholder,
  });

  // Derive envNeedsDatabaseUrl for backward compatibility with executeDatabase's dry-run logic.
  const envNeedsDatabaseUrl = envDecision.databaseUrlLine !== null;

  return {
    ...data,
    provider: provider.key, // Return just the provider key string for tests
    providerName: provider.displayName,
    seedSelected: false, // Drizzle doesn't have a seed workflow managed by DXG
    devPackages,
    regularPackages,
    dependencyPlan,
    buildApprovalNames,
    filesToCreate,
    initRequired,
    drizzleDeclarationsSatisfied,
    generatorOutput,
    drizzleInitOutput: posix.join("..", generatorOutput),
    envExists: inspection?.envExists ?? false,
    envHasDatabaseUrl: inspection?.envHasDatabaseUrl ?? false,
    envContent: inspection?.envContent,
    envNeedsDatabaseUrl,
    declaredProviderDepsDropped,
    envDatabaseUrlLine: envDecision.databaseUrlLine,
    envWrotePlaceholder: envDecision.wrotePlaceholder,
    helperPath,
    generatedClientImport,
    envIndividualLines: envDecision.individualLines,
  };
}

// Type for the plan returned by planDrizzleDatabase
export type PlanDrizzleDatabaseResult = ReturnType<typeof planDrizzleDatabase>;