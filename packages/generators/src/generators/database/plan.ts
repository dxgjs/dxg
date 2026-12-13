// packages/generators/src/generators/database/plan.ts
// Planning logic for database generator
// Importers/callers: index.ts (planDatabase), prisma-flow.ts (uses planDatabase), execute.ts (uses plan result)
// Affected API: planDatabase function, PlanDatabaseResult type
// Data schemas: PlanDatabaseResult (see return type), DependencyPlan, DependencySpec from "../../install/types"
// User instruction: Mechanical split of database/index.ts

import type { GeneratorContext } from "../../types";
import { fileURLToPath } from "url";
import { dirname, join, sep, posix } from "path";
import type {
  DependencyPlan,
  DependencySpec,
} from "../../install/types";

// DXG Error types
import {
  ProviderUnsupportedError,
  ValidationError,
} from "@dxgjs/errors";

// Shared database meta (single source of truth for Prisma version, providers, scripts, paths)
import {
  providerData,
  providerPlaceholders,
  SEED_SCRIPT_NAME,
  SEED_FILE_PATH,
  DEFAULT_GENERATOR_OUTPUT,
  DEFAULT_HELPER_PATH,
  resolveDatabaseScripts,
  computeRelativeImport,
  computeFileImport,
  normalizeHelperPath,
  validateHelperPath,
  specName,
  decideEnvDatabaseUrl,
  type EnvDecisionOutput,
} from "@dxgjs/database-meta";

import { computeDefaultGeneratorOutput } from "./helpers";

// Get the directory where this module is located
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Determine if we're in a bundled context (where __dirname points to dist/)
// In bundled context, we need to adjust the path to point to generators/database/templates/
const isBundled =
  __dirname.endsWith(`${sep}dist`) || __dirname.endsWith("/dist");
let templateBasePath: string;
if (isBundled) {
  // In bundle, templates are under generators/<generator-name>/templates/
  templateBasePath = join(__dirname, "generators", "database", "templates");
} else {
  // In source, templates are under the generator's directory
  templateBasePath = join(__dirname, "templates");
}

// Provider data and script catalog are now imported from @dxgjs/database-meta
// Re-export for backward compatibility with tests
export { providerData } from "@dxgjs/database-meta";

// Re-export validation helper
export { validateRelativeTsPath } from "./validation";

// Re-export from database-meta
export {
  databaseScriptCatalog,
  SEED_SCRIPT_NAME,
  SEED_FILE_PATH,
  SEED_CONFIG_COMMAND,
  PRISMA_CONFIG_PATH,
  PRISMA_PINNED_VERSION,
  DEFAULT_GENERATOR_OUTPUT,
  DEFAULT_HELPER_PATH,
  normalizePrismaProvider,
  providersMatch,
} from "@dxgjs/database-meta";
export {
  providerScripts,
  recommendedScripts,
  resolveDatabaseScripts,
} from "@dxgjs/database-meta";
export { buildPrismaInitArgs } from "@dxgjs/database-meta";
export { detectPrismaState } from "./detect-prisma-state";
export { inspectDatabase } from "./inspect";

// Patch providerData with correct template paths for this package
// The database-meta package calculates paths relative to itself, but templates
// live in this package (generators/database/templates)
const patchedProviderData = { ...providerData };
for (const key of Object.keys(patchedProviderData)) {
  const provider = patchedProviderData[key];
  if (provider.templatePath) {
    const templateName =
      provider.templatePath.split(sep).pop() || provider.templatePath;
    patchedProviderData[key] = {
      ...provider,
      templatePath: join(templateBasePath, templateName),
    };
  }
}

// Use patched provider data for the rest of this module
const providerDataLocal = patchedProviderData;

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
export function planDatabase(
  answers: Record<string, unknown>,
  inspection?: import("./inspect").DatabaseInspection,
) {
  const providerKey = answers.provider as string;
  const provider =
    providerDataLocal[providerKey as keyof typeof providerDataLocal];

  if (!provider) {
    const supportedProviders = Object.keys(providerDataLocal);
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
  // `prisma generate` will actually write the client); every other state —
  // no generator block, unparseable output, root-escaping output, or no
  // inspection at all — falls back to the helper-derived co-location rule.
  const generatorOutput =
    inspection !== undefined &&
    inspection.schemaHasGenerator &&
    !inspection.generatorOutputEscapesRoot &&
    inspection.generatorOutput !== DEFAULT_GENERATOR_OUTPUT
      ? inspection.generatorOutput
      : computeDefaultGeneratorOutput(helperPath);

  // Dynamic imports (decision document, section 7): computed here, in the
  // planning layer, from the helper path and the generator output — never
  // hardcoded in the templates. The seed imports the helper with a relative
  // specifier from its own directory (prisma/).
  const generatedClientImport = computeRelativeImport(
    helperPath,
    generatorOutput,
  );
  const helperImportFromSeed = computeFileImport(
    "prisma/seed.ts",
    helperPath.replace(/\.ts$/, ""),
  );

  const data = {
    provider: provider.key,
    providerName: provider.displayName,
    year: new Date().getFullYear(),
    generatedClientImport,
    helperImportFromSeed,
    ...provider, // Spread provider data for template use
  };

  // Determine packages to install - separate dev and regular dependencies.
  // State-aware (idempotence): when the inspection reports the Prisma
  // declarations already satisfied, the pinned prisma/@prisma/client specs
  // are dropped from the install batches — the second run must not
  // reinstall what the project already declares at the verified pin.
  // Non-Prisma provider deps (adapters, drivers, dotenv, tsx) follow the
  // same declared rule: declared → dropped (an install with nothing to do
  // still rewrites package-lock.json on npm — never assume a cheap no-op;
  // live-proven by the e2e rerun-noop lockfile mutation), missing → they
  // stay in the batch and self-heal. Every omission is reported through
  // the summary (skipped).
  const devPackages = [...provider.devDependencies];
  const regularPackages = [...provider.dependencies];

  const prismaSatisfied =
    inspection !== undefined && inspection.prismaVersion === "satisfied";
  const clientSatisfied =
    inspection !== undefined && inspection.clientVersion === "satisfied";

  // Drop each Prisma package independently based on its own satisfaction status.
  // A declared "7.0.0" or "^7.0.0" satisfies the 7.x branch policy and should
  // not be reinstalled. The version gate is per-package; both don't need to
  // be satisfied together.
  if (prismaSatisfied || clientSatisfied) {
    for (const list of [devPackages, regularPackages]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const name = specName(list[i]);
        if ((name === "prisma" && prismaSatisfied) || (name === "@prisma/client" && clientSatisfied)) {
          list.splice(i, 1);
        }
      }
    }
  }

  // Idempotence, non-Prisma side: every provider dependency the manifest
  // already declares is dropped from the batches too. The historical
  // assumption — "the manager makes their reinstall a cheap no-op" — was
  // refuted live on npm (e2e rerun-noop 2026-10-10, kept project
  // dxg-e2e-rerun-noop-npm-ZR61CI): a residual `npm install <declared
  // specs>` rewrites package-lock.json even when nothing changes, so the
  // rerun was not a byte-stable no-op. Missing entries self-heal: they
  // stay in the batch. Legacy callers without an inspection keep the
  // historical full-batch behavior.
  const declaredProviderDepsDropped: string[] = [];
  if (inspection !== undefined) {
    const missing = inspection.providerDependenciesMissing;
    for (const list of [devPackages, regularPackages]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const name = specName(list[i]);
        if (
          name !== "prisma" &&
          name !== "@prisma/client" &&
          !missing.includes(name)
        ) {
          list.splice(i, 1);
          declaredProviderDepsDropped.push(name);
        }
      }
    }
  }

  // The seed script only works end-to-end when its three parts travel
  // together: the runner (tsx, devDependency), the seed file, and the
  // `prisma.seed` config Prisma reads. Selected here, materialized below.
  // A rerun of a seeded project must not reinstall a declared tsx (same
  // lockfile-mutation defect as the declared batches above).
  const seedSelected = resolveDatabaseScripts(
    answers.databaseScripts,
    provider.key,
  ).includes(SEED_SCRIPT_NAME);
  if (
    seedSelected &&
    !devPackages.includes("tsx") &&
    inspection?.seedRunnerDeclared !== true
  ) {
    devPackages.push("tsx");
  }

  // Domain-owned build knowledge (data-driven, provider-local): which
  // packages in this provider's plan run install lifecycle scripts that
  // build native artifacts. prisma's preinstall is a Node-version guard;
  // @prisma/engines' postinstall downloads the schema engine binary
  // (required for migrate/db push); better-sqlite3@12 compiles/links the
  // .node binding. tsx pulls esbuild transitively, whose postinstall
  // verifies/downloads the platform binary — an install script pnpm 11
  // blocks (strictDepBuilds on default) unless pre-approved.
  // @types/*, dotenv, pg and the adapters have none.
  const requiresBuild = (spec: string): boolean =>
    /^prisma@/.test(spec) ||
    spec === "@prisma/engines" ||
    spec === "esbuild" ||
    /^better-sqlite3@/.test(spec);
  // The adapter pulls @prisma/engines transitively — its build approval is
  // needed even though it never appears as a direct spec. Same for esbuild
  // under the seed runner (tsx).
  const buildApprovalNames = ["prisma", "@prisma/engines"];
  if (provider.key === "sqlite") {
    buildApprovalNames.push("better-sqlite3");
  }
  if (seedSelected) {
    buildApprovalNames.push("esbuild");
  }

  // Build dependency plan with spec objects for the installer.
  const devPackageSpecs: DependencySpec[] = [
    ...devPackages.map((spec) => ({
      spec,
      requiresBuild: requiresBuild(spec),
    })),
    // tsx pulls esbuild transitively — esbuild's postinstall needs build
    // approval even though it is never installed as a direct spec.
    ...(seedSelected
      ? [{ spec: "esbuild", requiresBuild: true, approvalOnly: true }]
      : []),
  ];
  const regularPackageSpecs: DependencySpec[] = [
    ...regularPackages.map((spec) => ({
      spec,
      requiresBuild: requiresBuild(spec),
    })),
    // @prisma/engines is a transitive dependency of the adapter that requires
    // build approval but is never installed directly.
    {
      spec: "@prisma/engines",
      requiresBuild: true,
      approvalOnly: true,
    },
  ];
  const dependencyPlan: DependencyPlan = {
    devDependencies: devPackageSpecs,
    dependencies: regularPackageSpecs,
  };

  // Determine files to create - only DXG-owned application templates.
  // The helper lands at the RESOLVED helper path (user answer, discovered
  // candidate, or default) — never hardcoded lib/prisma.ts.
  const filesToCreate = [
    {
      path: helperPath,
      templatePath: provider.templatePath,
      data,
    },
  ];
  if (seedSelected) {
    filesToCreate.push({
      path: SEED_FILE_PATH,
      templatePath: join(templateBasePath, "prisma-seed.tmpl"),
      data,
    });
  }

  // State-aware decision markers (idempotence). Derived from the inspection
  // when present; a missing inspection (legacy callers, unit tests) keeps the
  // historical fresh-run behavior so nothing changes for existing callers.
  // initRequired=true when schema.prisma is missing. If schema exists, prisma/
  // folder exists and `prisma init` would fail (exits 1). If schema doesn't
  // exist but config does, init runs to create the schema (clobbers config -
  // known limitation), otherwise `prisma generate` fails loading the config.
  const initRequired =
    inspection === undefined
      ? true // fresh-run default: run init unconditionally (historical behavior)
      : !inspection.schemaExists;
  // prismaDeclarationsSatisfied is true if EITHER prisma OR @prisma/client
  // is satisfied (version gate is per-package; both don't need to
  // be satisfied together).
  const prismaDeclarationsSatisfied =
    inspection === undefined ? false : (prismaSatisfied || clientSatisfied);

  // Use the centralized decideEnvDatabaseUrl function from database-meta
  // for deterministic .env writing decisions (Task 2).
  // Detect if existing DATABASE_URL is a placeholder (written by DXG previously)
  // so that user-provided URLs can override placeholders but not real URLs.
  let envHasPlaceholder = false;
  if (inspection?.envExists && inspection?.envHasDatabaseUrl && inspection?.envContent) {
    const providerPlaceholder = providerPlaceholders[provider.key];
    if (providerPlaceholder) {
      const placeholderLine = `DATABASE_URL="${providerPlaceholder}"`;
      // Check if the .env content contains the exact placeholder line
      envHasPlaceholder = inspection.envContent.includes(placeholderLine);
    }
  }

  // DEBUG: Log the values for troubleshooting
  // console.log('[planDatabase] envExists:', inspection?.envExists, 'envHasDatabaseUrl:', inspection?.envHasDatabaseUrl, 'envContent:', inspection?.envContent?.substring(0, 100), 'envHasPlaceholder:', envHasPlaceholder);

  const envDecision: EnvDecisionOutput = decideEnvDatabaseUrl({
    providerKey: provider.key,
    userDatabaseUrl: answers.databaseUrl as string | undefined,
    envExists: inspection?.envExists ?? false,
    envHasDatabaseUrl: inspection?.envHasDatabaseUrl ?? false,
    envHasPlaceholder,
  });

  // Derive envNeedsDatabaseUrl for backward compatibility with executeDatabase's dry-run logic.
  // We need to write DATABASE_URL when the decision returns a non-null line.
  const envNeedsDatabaseUrl = envDecision.databaseUrlLine !== null;

  return {
    ...data,
    provider: provider.key, // Return just the provider key string for tests
    providerName: provider.displayName,
    // DXG-owned Prisma agent skills decision (from the confirm prompt).
    // Defaults to false (skip) — see buildPrismaInitArgs.
    installPrismaSkills: answers.installPrismaSkills === true,
    seedSelected,
    devPackages,
    regularPackages,
    dependencyPlan,
    buildApprovalNames,
    filesToCreate,
    // Idempotence markers consumed by executeDatabase's gates and the
    // operation summary. initRequired=false means schema.prisma already exists:
    // `prisma init` would fail (prisma/ folder exists). If schema is missing,
    // init runs to create it (clobbers config if present - known limitation),
    // otherwise `prisma generate` fails loading the config.
    initRequired,
    prismaDeclarationsSatisfied,
    generatorOutput,
    // Prisma init output path relative to the prisma directory (where schema.prisma lives).
    // This is the argument passed to `prisma init --output`.
    prismaInitOutput: posix.join("..", generatorOutput),
    envExists: inspection?.envExists ?? false,
    envHasDatabaseUrl: inspection?.envHasDatabaseUrl ?? false,
    envContent: inspection?.envContent,
    envNeedsDatabaseUrl,
    // Non-Prisma provider dependencies dropped from the install batches
    // because the manifest already declares them (name-only check,
    // inspection-driven). Surfaced in the summary so a rerun reads as a
    // no-op for them too, not as a silent omission.
    declaredProviderDepsDropped,
    // The .env declaration line from the centralized decision function.
    // SQLite gets the conventional file URL so the recommended chain works
    // out-of-the-box — an empty URL fails `prisma db push` with
    // `Connection url is empty` (live-proven, e2e sqlite-native 2026-10-10).
    // Server providers only get a DATABASE_URL line when the user explicitly
    // provides one (interactive opt-in or CLI), or a placeholder when they
    // don't (so users can "replace the placeholder" as instructed in next steps).
    envDatabaseUrlLine: envDecision.databaseUrlLine,
    // Whether the plan wrote a placeholder (as opposed to a user-provided URL).
    // Used for telemetry/next-steps messaging.
    envWrotePlaceholder: envDecision.wrotePlaceholder,
    helperPath,
    generatedClientImport,
    helperImportFromSeed,
    // Individual params env lines for providers using individualParams pattern (mysql, sqlserver).
    // These are written to .env alongside DATABASE_URL so the adapter works out-of-the-box.
    // null means "no write needed" (existing .env already has DATABASE_URL).
    envIndividualLines: envDecision.individualLines,
  };
}

// Type for the plan returned by planDatabase
export type PlanDatabaseResult = ReturnType<typeof planDatabase>;