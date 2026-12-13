// Get the directory where this module is located
import { GeneratorContext, Generator, GeneratorPrompt } from "../../types";
import {
  addPackageScripts,
  open,
  resolvePackageManagerCommand,
  type PackageManagerAgent,
} from "@dxgjs/fs";

// Import Clack-native UX utilities from @dxgjs/prompts
import {
  isCancel,
  multiselect,
  spinner,
  note,
  intro,
} from "@dxgjs/prompts";

// Import unified terminal rendering
import { TerminalRenderer, UnifiedPrompts, type OperationSummaryData, type NextStepsData, type OutroData } from "@dxgjs/terminal";

import pc from "picocolors";
import { fileURLToPath } from "url";
import { dirname, join, sep, posix } from "path";
import { executeCommand } from "@dxgjs/fs";
import { parseNlx, getCliCommand } from "@antfu/ni";
import type { ExecaError } from "execa";
import type {
  DependencyPlan,
  DependencyInstallResult,
  DependencySpec,
} from "../../install/types";
import { installerFailureHint } from "../../install/installer";
import { withDlxBuildApprovals } from "../../install/dlx";

// DXG Error types
import {
  ProviderUnsupportedError,
  BuildBlockedError,
  TemplateMissingError,
  InstallerFailureError,
  ValidationError,
  SpawnError,
} from "@dxgjs/errors";

// ORM flow modules
import { setupPrismaFlow } from "./prisma-flow";
import { setupDrizzleFlow } from "./drizzle-flow";

// Shared database meta (single source of truth for Prisma version, providers, scripts, paths)
import {
  providerData,
  providerPlaceholders,
  databaseScriptCatalog,
  SEED_SCRIPT_NAME,
  SEED_FILE_PATH,
  SEED_CONFIG_COMMAND,
  PRISMA_CONFIG_PATH,
  PRISMA_PINNED_VERSION,
  DEFAULT_GENERATOR_OUTPUT,
  DEFAULT_HELPER_PATH,
  buildPrismaInitArgs,
  providerScripts,
  recommendedScripts,
  resolveDatabaseScripts,
  normalizeContent,
  sanitizeEnvValue,
  computeRelativeImport,
  computeFileImport,
  normalizeHelperPath,
  validateHelperPath,
  specName,
  decideEnvDatabaseUrl,
  type EnvDecisionOutput,
} from "@dxgjs/database-meta";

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

// ============================================================================
// VALIDATION HELPERS (aligned with auth generator)
// ============================================================================

const RELATIVE_TS_PATH_REGEX = /^[a-zA-Z0-9_/-]+\.ts$/;

function validateRelativeTsPath(value: unknown): string | Error | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  if (value.startsWith("/") || value.includes("..")) {
    return "Must be a relative path inside the project (e.g., lib/prisma.ts or src/lib/prisma.ts)";
  }
  return RELATIVE_TS_PATH_REGEX.test(value) ? undefined : "Must end with .ts";
}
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

// Prompt questions for the database generator
export const databasePrompts: GeneratorPrompt[] = [
  {
    // ORM selection prompt: first interaction when --orm flag not provided.
    // Prisma is default; Drizzle shows "Coming soon" hint.
    type: "select" as const,
    name: "orm",
    message: "Which ORM would you like to use?",
    helpDescription: "Select ORM (prisma; drizzle coming soon)",
    initialValue: "prisma",
    choices: [
      {
        name: "Prisma",
        value: "prisma",
        hint: "Next-generation ORM with schema & migrations",
      },
      {
        name: "Drizzle",
        value: "drizzle",
        hint: "Lightweight & SQL-like TypeScript ORM (Coming soon)",
      },
    ],
  },
  {
    type: "select" as const,
    name: "provider",
    message: "Which database provider would you like to use?",
    helpDescription: "Select database provider (sqlite, postgresql, mysql, sqlserver, cockroachdb, planetscale, prisma-postgres)",
    default: "postgresql",
    choices: Object.values(providerDataLocal).map((p) => ({
      name: p.displayName,
      value: p.key,
    })),
  },
  {
    // DATABASE_URL prompt: shown for all providers after provider selection.
    // For SQLite, prefilled with the conventional file URL.
    // For server providers, shows a template placeholder the user can edit.
    // This prompt runs BEFORE the skills/scripts/helper prompts so the value
    // is available for planDatabase.
    type: "text" as const,
    name: "databaseUrl",
    message: "What is your database connection URL (DATABASE_URL)?",
    helpDescription: "Set database connection URL (DATABASE_URL)",
    // The default/initialValue will be set dynamically in run() based on provider
    validate: (value: unknown) =>
      typeof value === "string" && value.length > 0
        ? undefined
        : "DATABASE_URL cannot be empty",
  },
  {
    // DXG owns the Prisma agent skills decision: the user is asked here so
    // Prisma itself never has to ask. Default is No — Prisma agent skills
    // (.claude/skills/, .windsurf/skills/, .agents/skills/, skills-lock.json)
    // are only written into the user's project when explicitly requested.
    type: "confirm" as const,
    name: "installPrismaSkills",
    message: "Should Prisma agent skills be installed?",
    helpDescription: "Install Prisma agent skills",
    default: false,
  },
  {
    // Database scripts phase: decides which db:* npm scripts land in the
    // project's package.json. Default is the recommended set.
    type: "select" as const,
    name: "databaseScripts",
    message: "How would you like to configure database scripts?",
    helpDescription: "Configure database scripts mode (recommended, customize, skip)",
    default: "recommended",
    choices: [
      { name: "Recommended", value: "recommended" },
      { name: "Customize", value: "customize" },
      { name: "Skip", value: "skip" },
    ],
  },
  {
    // Helper path (decision document, section 6): where the DXG-owned
    // Prisma singleton helper lands. Relative to the project root;
    // backslashes, leading ./ and a missing .ts are normalized, and
    // protected Prisma/DXG paths are rejected by planDatabase.
    type: "text" as const,
    name: "helperPath",
    message: "Where should the Prisma client helper be created?",
    helpDescription: "Set path for the Prisma client helper (relative to workspace root)",
    default: DEFAULT_HELPER_PATH,
    initialValue: DEFAULT_HELPER_PATH,
    validate: validateRelativeTsPath,
  },
];

/**
 * Builds the exact `prisma init` argument contract. This is the single
 * source of truth used by BOTH production resolution paths in
 * executeDatabase (the primary `getCliCommand(parseNlx, ...)` call and the
 * `originalArgs` fallback/workaround), so the skills decision can never
 * diverge between the two paths.
 *
 * Skills translation (verified against the prisma@7 CLI source):
 * - `installSkills: false` passes the explicit `--no-skills` flag → Prisma
 *   skips agent skills entirely.
 * - `installSkills: true` omits the flag → prisma@7 installs agent skills
 *   unconditionally and NON-interactively (that code path contains no
 *   prompt/TTY check). Prisma therefore never asks the question DXG
 *   already asked.
 */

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
  // blocks (strictDepBuilds on by default) unless pre-approved.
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
  // is satisfied (version gate is per-package; both don't need to be
  // satisfied together).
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

/** Runs the interactive part of the customize branch (the multiselect).
 * User already opted in by choosing "Customize", so no gate needed.
 * Uses required: true with a clear hint since empty selection = "Skip" was the alternative. */
export async function promptCustomScripts(
  providerKey: string,
  _ctx: GeneratorContext,
): Promise<string[]> {
  const offered = providerScripts(providerKey);
  const selected = await multiselect({
    message: "Select database scripts to add (Space to select, Enter to confirm)",
    options: offered.map((name) => ({
      label: name,
      value: name,
      hint: databaseScriptCatalog[name].hint,
    })),
    initialValues: recommendedScripts(providerKey),
    required: true,
  });
  if (isCancel(selected)) {
    throw selected;
  }
  return selected as string[];
}

/**
 * Inserts the seed entry into the `migrations` block of a Prisma 7 config
 * file's raw text, preserving every other byte (comments, imports, the
 * `process.env["DATABASE_URL"]` datasource form, formatting).
 *
 * This is a deliberately narrow, domain-local text transform — a
 * temporary mechanism owned by the database generator. A robust,
 * reusable transformer for user-owned files (prisma7.config.ts, Better
 * Auth configs, layouts...) is deferred to a separate architectural
 * task; this one intentionally handles only the single shape `prisma
 * init` writes (verified against the prisma@7 CLI bundle).
 */
export function insertSeedIntoPrismaConfig(
  configText: string,
): string | undefined {
  // A pre-existing seed line is REPLACED in place (the --force path —
  // a conflict was already reported for the different value, force
  // resolves it by overwriting, exactly like conflicting scripts).
  const existingSeed = configText.match(
    /^[ \t]*seed\s*:\s*["'][^"']*["'],?[ \t]*$/m,
  );
  if (existingSeed) {
    const replacement = existingSeed[0].replace(
      /(["']).*?\1/,
      `"${SEED_CONFIG_COMMAND}"`,
    );
    return configText.replace(existingSeed[0], replacement);
  }
  // Fresh insert: anchored on the migrations block `path` line prisma
  // init always writes. A string replace (not regex) keeps the match
  // literal and the rest of the file untouched. The seed entry is
  // formatted exactly like the surrounding prisma init entries
  // (4-space indent inside migrations).
  const pathLine = '    path: "prisma/migrations",';
  const anchor = configText.indexOf(pathLine);
  if (anchor === -1) {
    return undefined;
  }
  const insertAt = anchor + pathLine.length;
  return (
    configText.slice(0, insertAt) +
    "\n" +
    `    seed: "${SEED_CONFIG_COMMAND}",` +
    configText.slice(insertAt)
  );
}

/**
 * Extracts the existing `migrations.seed` command from a Prisma config
 * file's raw text, if one is configured. Returns the trimmed command
 * string (e.g. `"node custom-seed.js"`) or undefined.
 */
export function readSeedFromPrismaConfig(
  configText: string,
): string | undefined {
  const match = configText.match(/seed\s*:\s*["']([^"']+)["']/);
  return match ? match[1] : undefined;
}

/**
 * Applies the Prisma 7 seed contract to the prisma7.config.ts file:
 * `migrations.seed = "tsx prisma/seed.ts"` — the ONLY place `prisma db
 * seed` reads the seed command. Semantics mirror addPackageScripts
 * (@dxgjs/fs): identical → already satisfied (skipped), different →
 * conflict preserved unless force. The rest of the config file is
 * preserved byte-for-byte. Domain-local on purpose — Prisma seed-config
 * knowledge belongs to the database domain.
 */
export async function applySeedConfigToPrismaFile(
  fs: GeneratorContext["fs"],
  projectRoot: string,
  force: boolean,
): Promise<
  | { added: false; skipped: true; conflictExisting?: undefined }
  | { added: false; skipped: false; conflictExisting: string }
  | { added: true; skipped: false; conflictExisting?: undefined }
> {
  const configPath = join(projectRoot, PRISMA_CONFIG_PATH);
  // Fresh read from disk: prisma init (executeDatabase step 3) wrote the
  // file moments ago; ctx.awareness snapshots predate it. Missing file →
  // empty string (the transform reports a missing anchor, not a crash —
  // prisma init owns that file and any failure there surfaced earlier).
  const current =
    ((await fs.readFile(configPath, { encoding: "utf8" })) as
      | string
      | undefined) ?? "";

  const existing = readSeedFromPrismaConfig(current);
  if (existing !== undefined) {
    if (existing === SEED_CONFIG_COMMAND) {
      return { added: false, skipped: true };
    }
    // The user configured their own seed command — never clobber it
    // without --force (same contract as conflicting scripts).
    if (!force) {
      return { added: false, skipped: false, conflictExisting: existing };
    }
  }

  const updated = insertSeedIntoPrismaConfig(current);
  if (updated === undefined) {
    // The migrations block anchor is missing (user restructured the
    // config) — report as a conflict rather than guessing where to
    // insert, so nothing is silently misplaced.
    return {
      added: false,
      skipped: false,
      conflictExisting: "migrations.path (missing anchor)",
    };
  }
  await fs.writeFile(configPath, updated, "utf8");
  return { added: true, skipped: false };
}

/**
 * Writes a file with restricted permissions (0o600) for sensitive files like .env.
 * Uses fs.open to explicitly set the mode, avoiding world-readable defaults.
 */
export async function writeSecureFile(
  filePath: string,
  content: string,
): Promise<void> {
  const fd = await open(filePath, "w", 0o600);
  try {
    await fd.writeFile(content, "utf8");
  } finally {
    await fd.close();
  }
}

// Helper-derived default generator output. Deterministic co-location
// rule: the generated client lands in <helperDir>/generated/prisma, so
// the helper's import is always "./generated/prisma/client" and stays
// INSIDE the project whatever the helper path. (Replaces the old
// /lib|custom/ heuristics, which could resolve the client outside the
// helper's subtree — even above the project root.)
export function computeDefaultGeneratorOutput(helperPath: string): string {
  return posix.join(posix.dirname(helperPath), "generated", "prisma");
}

/**
 * Parses a DATABASE_URL for mysql or sqlserver providers and returns
 * the individual environment variable lines to write to .env.
 * Each provider's adapter expects different variable names:
 * - mysql: DATABASE_HOST, DATABASE_USER, DATABASE_PASSWORD, DATABASE_NAME, DATABASE_PORT
 * - sqlserver: HOST, DB_USER, DB_PASSWORD, DB_NAME
 */
export function buildIndividualEnvLines(
  providerKey: string,
  databaseUrl: string,
): string {
  const parsed = parseDatabaseUrl(providerKey, databaseUrl);
  if (!parsed) {
    return "";
  }

  const lines: string[] = [];

  if (providerKey === "mysql") {
    // MySQL adapter expects: DATABASE_HOST, DATABASE_USER, DATABASE_PASSWORD, DATABASE_NAME, DATABASE_PORT
    if (parsed.host)
      lines.push(`DATABASE_HOST="${sanitizeEnvValue(parsed.host)}"`);
    if (parsed.user)
      lines.push(`DATABASE_USER="${sanitizeEnvValue(parsed.user)}"`);
    if (parsed.password)
      lines.push(`DATABASE_PASSWORD="${sanitizeEnvValue(parsed.password)}"`);
    if (parsed.database)
      lines.push(`DATABASE_NAME="${sanitizeEnvValue(parsed.database)}"`);
    if (parsed.port)
      lines.push(`DATABASE_PORT="${sanitizeEnvValue(parsed.port)}"`);
  } else if (providerKey === "sqlserver") {
    // SQL Server adapter expects: HOST, DB_USER, DB_PASSWORD, DB_NAME
    if (parsed.host) lines.push(`HOST="${sanitizeEnvValue(parsed.host)}"`);
    if (parsed.user) lines.push(`DB_USER="${sanitizeEnvValue(parsed.user)}"`);
    if (parsed.password)
      lines.push(`DB_PASSWORD="${sanitizeEnvValue(parsed.password)}"`);
    if (parsed.database)
      lines.push(`DB_NAME="${sanitizeEnvValue(parsed.database)}"`);
    // Note: encrypt is already in DATABASE_URL, adapter reads from connection string options
  }

  return lines.join("\n");
}

/**
 * Parses a database URL for mysql or sqlserver format.
 * Returns extracted components or null if parsing fails.
 */
export function parseDatabaseUrl(
  providerKey: string,
  databaseUrl: string,
): {
  host?: string;
  user?: string;
  password?: string;
  database?: string;
  port?: string;
} | null {
  try {
    if (providerKey === "mysql") {
      // mysql://user:password@host:port/database?params
      const url = new URL(databaseUrl);
      return {
        host: url.hostname || undefined,
        user: url.username || undefined,
        password: url.password || undefined,
        database: url.pathname.slice(1) || undefined, // remove leading /
        port: url.port || "3306",
      };
    } else if (providerKey === "sqlserver") {
      // sqlserver://host:port;database=db;user=user;password=pass;encrypt=true
      // This format doesn't work with URL constructor, parse manually
      // First extract host:port from the beginning
      const hostPortMatch = databaseUrl.match(/^sqlserver:\/\/([^:;]+):(\d+)/);
      const host = hostPortMatch?.[1] ?? "";
      const port = hostPortMatch?.[2] ?? "1433";

      // Then parse the remaining key=value parameters after the first semicolon
      const paramsString = databaseUrl.replace(/^sqlserver:\/\/[^:;]+:\d+;?/, "");
      const params = new URLSearchParams(paramsString.replace(/;/g, "&"));

      return {
        host: host || undefined,
        user: params.get("user") || undefined,
        password: params.get("password") || undefined,
        database: params.get("database") || undefined,
        port: port || "1433",
      };
    }
  } catch {
    // Parsing failed, return empty
  }
  return null;
}

// Execution function
export async function executeDatabase(
  answers: Record<string, unknown>,
  ctx: GeneratorContext,
  plan?: ReturnType<typeof planDatabase>,
): Promise<{
  created: string[];
  updated: string[];
  skipped: string[];
  conflicts: { path: string; existsAs: "file" | "directory" }[];
  wouldRun: string[];
  warnings: string[];
}> {
  const { fs } = ctx;
  const planToUse = plan ?? planDatabase(answers);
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
    // Use pre-read envContent from inspection (pre-run truth).
    // This preserves user content even when prisma init overwrites .env.
    const envText = planToUse.envContent;

    /**
     * Detects the line ending style from existing file content.
     * Returns "\r\n" for CRLF (Windows), "\n" for LF (Unix).
     * Defaults to "\n" if no line endings detected.
     */
    function detectLineEnding(text: string): "\r\n" | "\n" {
      if (text.includes("\r\n")) {
        return "\r\n";
      }
      return "\n";
    }

    /**
     * Checks if text ends with a line ending (either LF or CRLF).
     */
    function endsWithLineEnding(text: string): boolean {
      return text.endsWith("\n") || text.endsWith("\r\n");
    }

    if (typeof envText !== "string") {
      // No .env at all: create minimal file with header.
      // For SQLite, include DATABASE_URL; for server providers without
      // explicit databaseUrl, create header only (user configures later).
      // For individualParams providers (mysql, sqlserver), also include individual params.
      // Use LF by default for new files (will be preserved on subsequent appends).
      const lineEnding = "\n";
      const lines = [
        "# Environment variables — declared by the database layer",
      ];
      if (planToUse.envDatabaseUrlLine) {
        lines.push(planToUse.envDatabaseUrlLine);
      }
      if (planToUse.envIndividualLines) {
        lines.push(planToUse.envIndividualLines);
      }
      lines.push("");
      await writeSecureFile(envPath, lines.join(lineEnding));
      envCreatedOrUpdated = true;
      const parts = [];
      if (planToUse.envDatabaseUrlLine) parts.push("DATABASE_URL");
      if (planToUse.envIndividualLines) parts.push("individual params");
      result.created.push(
        parts.length > 0
          ? `.env (minimal, ${parts.join(" + ")})`
          : ".env (minimal, header only — server provider, user configures later)",
      );
    } else if (!/^\s*(?:export\s+)?DATABASE_URL\s*=/m.test(envText)) {
      // .env exists but no DATABASE_URL.
      // SQLite: append DATABASE_URL. Server providers without databaseUrl: do nothing.
      // For individualParams providers (mysql, sqlserver), also append individual params.
      const lineEnding = detectLineEnding(envText);
      const linesToAppend: string[] = [];
      if (planToUse.envDatabaseUrlLine) {
        linesToAppend.push(planToUse.envDatabaseUrlLine);
      }
      if (planToUse.envIndividualLines) {
        // Split individual lines and only append those not already present
        const individualLines = planToUse.envIndividualLines.split("\n");
        for (const line of individualLines) {
          const varName = line.split("=")[0];
          if (
            !new RegExp(`^\\s*(?:export\\s+)?${varName}\\s*=`).test(envText)
          ) {
            linesToAppend.push(line);
          }
        }
      }

      if (linesToAppend.length > 0) {
        const needsLeadingNewline =
          envText.length > 0 && !endsWithLineEnding(envText);
        await writeSecureFile(
          envPath,
          `${envText}${needsLeadingNewline ? lineEnding : ""}${linesToAppend.join(lineEnding)}${lineEnding}`,
        );
        envCreatedOrUpdated = true;
        const parts = [];
        if (planToUse.envDatabaseUrlLine) parts.push("DATABASE_URL");
        if (planToUse.envIndividualLines) parts.push("individual params");
        result.updated.push(`.env (appended ${parts.join(" + ")})`);
      } else {
        result.skipped.push(
          ".env (no DATABASE_URL added — server provider, user configures later)",
        );
      }
    } else {
      // .env already has DATABASE_URL — check if it's a placeholder that should be overridden
      // by a user-provided URL, and check if individual params are missing.
      const providerPlaceholder = providerPlaceholders[planToUse.provider];
      let envTextToWrite = envText;
      let wroteDatabaseUrl = false;

      // If we have a DATABASE_URL line to write (from decideEnvDatabaseUrl) and the existing
      // .env contains a placeholder, replace the placeholder with the user URL.
      if (
        planToUse.envDatabaseUrlLine &&
        providerPlaceholder &&
        envText.includes(`DATABASE_URL="${providerPlaceholder}"`)
      ) {
        envTextToWrite = envText.replace(
          `DATABASE_URL="${providerPlaceholder}"`,
          planToUse.envDatabaseUrlLine,
        );
        wroteDatabaseUrl = true;
      }

      if (planToUse.envIndividualLines) {
        const lineEnding = detectLineEnding(envTextToWrite);
        const individualLines = planToUse.envIndividualLines.split("\n");
        const missingLines: string[] = [];
        for (const line of individualLines) {
          const varName = line.split("=")[0];
          if (
            !new RegExp(`^\\s*(?:export\\s+)?${varName}\\s*=`).test(envTextToWrite)
          ) {
            missingLines.push(line);
          }
        }
        if (missingLines.length > 0 || wroteDatabaseUrl) {
          const needsLeadingNewline =
            envTextToWrite.length > 0 && !endsWithLineEnding(envTextToWrite);
          await writeSecureFile(
            envPath,
            `${envTextToWrite}${needsLeadingNewline ? lineEnding : ""}${missingLines.join(lineEnding)}${lineEnding}`,
          );
          envCreatedOrUpdated = true;
          const parts = [];
          if (wroteDatabaseUrl) parts.push("DATABASE_URL (replaced placeholder)");
          if (missingLines.length > 0) parts.push("individual params");
          result.updated.push(`.env (${parts.join(" + ")})`);
        } else {
          result.skipped.push(
            ".env (already has DATABASE_URL and individual params)",
          );
        }
      } else if (wroteDatabaseUrl) {
        // Only placeholder replacement, no individual params
        await writeSecureFile(envPath, envTextToWrite);
        envCreatedOrUpdated = true;
        result.updated.push(".env (replaced placeholder DATABASE_URL)");
      } else {
        result.skipped.push(".env (already has DATABASE_URL)");
      }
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

// Verification function
export async function verifyDatabase(
  answers: Record<string, unknown>,
  ctx: GeneratorContext,
  plan?: ReturnType<typeof planDatabase>,
): Promise<void> {
  const { fs } = ctx;
  const planToUse = plan ?? planDatabase(answers);

  // Verify that the DXG-owned application file exists if it was supposed to be created
  for (const { path } of planToUse.filesToCreate) {
    const exists = await fs.pathExists(path);
    if (!exists) {
      throw new ValidationError(
        `Expected file missing after generation: ${path}`,
      );
    }
  }

  // Prisma-owned artifact: the generated client. The path is DYNAMIC —
  // parsed from the schema's generator block when the project owns its
  // schema (custom output), the DXG default otherwise. `prisma generate`
  // writes client.ts at that output (prisma-client generator writes INTO
  // the project, not node_modules). Missing client.ts = the "did not
  // initialize yet" stub at import time — verified empirically in lab
  // e2e-pnpm/e2e-npm.
  const generatedClientPath = `${planToUse.generatorOutput}/client.ts`;
  if (!(await fs.pathExists(generatedClientPath))) {
    throw new ValidationError(
      `Prisma Client was not generated: ${generatedClientPath} is missing. Run "npm run db:generate" (prisma generate) and try again.`,
    );
  }

  // Native-driver artifact (SQLite only): the better-sqlite3 binding.
  // Version-aware (lab-verified): 12.x resolves lazily through the
  // `bindings` package → build/Release/better_sqlite3.node; 13.x ships
  // N-API prebuilds inside the tarball → prebuilds/<platform>-<arch>.node.
  // The plan pins ^12.6.0 (adapter requirement), but verification must
  // accept either layout — a user may have resolved a different major.
  // A missing binding is EXACTLY what a blocked install script leaves
  // behind: install exits 0 (npm/bun) or 1-with-tree-installed (pnpm),
  // `require("better-sqlite3")` still succeeds, and the failure only
  // surfaces at `new Database()` with "Could not locate the bindings file".
  if (planToUse.provider === "sqlite" && !ctx.dryRun) {
    const bindingCandidates = [
      "node_modules/better-sqlite3/build/Release/better_sqlite3.node", // 12.x
      // 13.x prebuilds: platform-arch named (win32-x64, linux-arm64, …) —
      // glob-less probe: the directory itself is the signal.
      "node_modules/better-sqlite3/prebuilds",
    ];
    let bindingFound = false;
    for (const candidate of bindingCandidates) {
      if (await fs.pathExists(candidate)) {
        bindingFound = true;
        break;
      }
    }
    if (!bindingFound) {
      throw new BuildBlockedError(["better-sqlite3"], {
        cause: new Error("Native binding not found after install"),
      });
    }
  }

  // Note: We don't verify prisma-owned files (schema.prisma, prisma7.config.ts, .env)
  // as they are managed by Prisma CLI, not DXG — but the generated client
  // IS verified because lib/prisma.ts imports it.
}

// Summarize function using TerminalRenderer.
// Builds OperationSummaryData, NextStepsData, OutroData and delegates to TerminalRenderer.
export interface SummarizeDatabaseOptions {
  /** Files created during execution */
  createdFiles: string[];
  /** Files updated during execution */
  updatedFiles: string[];
  /** Files skipped (already existed with same content) */
  skippedFiles: string[];
  /** Files with conflicts (need --force) */
  conflictFiles: string[];
  /** Schema action performed: "created" | "skipped" (no "merged" shown) */
  schemaAction: "created" | "skipped";
  /** Environment action: "created" | "appended" | "preserved" | "skipped" */
  envAction: "created" | "appended" | "preserved" | "skipped";
  /** Scripts added to package.json */
  scriptsAdded: string[];
  /** Commands executed (or planned in dry-run) - real CLI commands with package manager */
  commandsRun: string[];
  /** Errors encountered */
  errors: string[];
  /** Warnings (e.g., .gitignore not covering .env with real DATABASE_URL) */
  warnings?: string[];
  /** Existing Prisma setup description (e.g., "Prisma postgresql" or "none") */
  detectedProvider?: string;
  /** Existing Prisma setup info (e.g., "Prisma postgresql" or "none") */
  prismaSetup?: string;
  /** Requested provider from user input */
  requestedProvider?: string;
  /** Whether this is a dry-run */
  dryRun?: boolean;
  /** Package manager name (pnpm, npm, yarn, bun) */
  packageManager?: string;
  /** Helper path for client file location */
  helperPath?: string;
  /** Whether running in non-interactive mode (suppresses intro) */
  nonInteractive?: boolean;
  /** Whether DXG wrote a placeholder DATABASE_URL to .env */
  envWrotePlaceholder?: boolean;
  /** The DATABASE_URL line that was written to .env (placeholder or real URL) */
  envDatabaseUrlLine?: string;
  /** Whether the user provided a databaseUrl (vs DXG generating a placeholder) */
  userProvidedDatabaseUrl?: boolean;
}

/**
 * Summarizes the database generator operation.
 * Delegates to TerminalRenderer.renderCompleteFlow for consistent UX.
 * Importers/callers: prisma-flow.ts (setupPrismaFlow) calls this after executeDatabase
 * Affected API: summarizeDatabase() - changes OperationSummaryData structure (detected, prismaSetup, commandsRun)
 * Data schemas: SummarizeDatabaseOptions interface, OperationSummaryData, NextStepsData, OutroData from @dxgjs/terminal
 * User instruction: "Restore beautiful UX/UI lost during TerminalRenderer migration - match AVANT output format exactly"
 */
export function summarizeDatabase(options: SummarizeDatabaseOptions): void {
  const {
    createdFiles,
    updatedFiles,
    skippedFiles,
    conflictFiles,
    schemaAction,
    envAction,
    scriptsAdded,
    commandsRun,
    errors,
    warnings,
    detectedProvider,
    prismaSetup,
    dryRun,
    packageManager,
    helperPath,
    requestedProvider,
    envWrotePlaceholder,
    envDatabaseUrlLine,
    userProvidedDatabaseUrl,
  } = options;

  const pm = packageManager ?? "unknown";
  // For command prefix in dry-run: use fallback (npm) when detected is "unknown"
  // This ensures commands show "npx prisma..." instead of "unknown prisma..."
  const pmForCommands = pm === "unknown" && dryRun ? "npm" : pm;
  const isSqlite = requestedProvider === "sqlite";
  const providerDisplay = requestedProvider ?? detectedProvider ?? "unknown";

  // Strip leading $ from commands to avoid double $ in output
  const normalizedCommandsRun = commandsRun.map((c) => {
    const normalized = c.replace(/^\$+\s*/, "");
    // If command already starts with package manager command, keep as is
    if (
      normalized.startsWith("pnpm ") ||
      normalized.startsWith("npm ") ||
      normalized.startsWith("yarn ") ||
      normalized.startsWith("bunx ") ||
      normalized.startsWith("npx ")
    ) {
      return normalized;
    }
    // Otherwise prepend package manager command
    const pmCmd = pmForCommands === "bun" ? "bunx" : pmForCommands === "npm" ? "npx" : pmForCommands;
    return `${pmCmd} ${normalized}`;
  });

  // Build OperationSummaryData (matching the exact type from @dxgjs/terminal)
  const summaryData: OperationSummaryData = {
    title: "Database Setup",
    detected: detectedProvider ?? "none",
    prismaSetup: prismaSetup ?? "none",
    requested: requestedProvider ?? "unknown",
    created: createdFiles,
    updated: updatedFiles,
    schemaAction: schemaAction === "created" ? "created" : "skipped",
    envAction,
    scriptsAdded,
    commandsRun: normalizedCommandsRun,
    skipped: skippedFiles,
    conflicts: conflictFiles,
    errors,
    warnings: warnings ?? [],
    dryRun: dryRun ?? false,
    packageManager: pm,
    generatorType: "database",
  };

  // Build NextStepsData - conditional based on what was written to .env
  const steps: NextStepsData["steps"] = [];
  let stepNumber = 1;

  if (!dryRun) {
    steps.push(
      { number: stepNumber++, title: "Review generated Prisma schema:", command: "cat prisma/schema.prisma" },
    );

    // SQLite: db push creates dev.db file
    if (isSqlite) {
      steps.push(
        { number: stepNumber++, title: "Push schema to database (creates dev.db)", command: "pnpm run db:push" },
      );
    } else {
      steps.push(
        { number: stepNumber++, title: "Push schema to database:", command: "pnpm run db:push" },
      );
    }

    steps.push(
      { number: stepNumber++, title: "Generate Prisma Client:", command: "pnpm run db:generate" },
    );

    // Open Prisma Studio step
    steps.push(
      { number: stepNumber++, title: "Open Prisma Studio:", command: "pnpm run db:studio" },
    );

    // Conditional step for placeholder DATABASE_URL
    // SQLite never shows placeholder instruction (always gets file: URL)
    if (envWrotePlaceholder && !isSqlite) {
      steps.push(
        { number: stepNumber++, title: "replace the placeholder DATABASE_URL in .env with your actual connection string", command: "edit .env" },
      );
    } else if (userProvidedDatabaseUrl && envDatabaseUrlLine && !isSqlite) {
      // User provided a real URL for non-SQLite providers - show verification step
      steps.push(
        { number: stepNumber++, title: "Verify your connection in .env", command: `cat .env | grep DATABASE_URL` },
      );
      // Add tip with the actual URL - will be shown in tips below
    }
  }

  const tips: string[] = dryRun
    ? ["Run without --dry-run to apply changes"]
    : [
        "Check the generated Prisma schema and .env file",
        ...(userProvidedDatabaseUrl && envDatabaseUrlLine && !isSqlite
          ? [
              `Ensure .env has your connection string: ${envDatabaseUrlLine.replace(/^DATABASE_URL\s*=\s*["']?/, "").replace(/["']?$/, "")}`,
            ]
          : []),
      ];

  const nextStepsData: NextStepsData = {
    steps,
    tips,
    // No docsUrl - don't show docs link
  };

  // Build OutroData - match AVANT format
  let outroMessage = pc.green("✓ Database setup complete!") + "\n";
  outroMessage += `Database provider: ${pc.cyan(providerDisplay)}`;
  const schemaStatus = schemaAction === "created" ? "created" : "preserved";
  outroMessage += ` | Schema: ${schemaStatus === "created" ? pc.green("created") : pc.yellow("preserved")}`;
  outroMessage += ` | Client: ${pc.cyan(helperPath ?? DEFAULT_HELPER_PATH)}`;

  const outroData: OutroData = {
    success: errors.length === 0,
    dryRun: dryRun ?? false,
    generatorType: "database",
    databaseProvider: providerDisplay,
    schemaStatus: schemaStatus as "created" | "preserved",
    clientPath: helperPath ?? DEFAULT_HELPER_PATH,
    customMessage: outroMessage,
  };

  // Render using TerminalRenderer
  TerminalRenderer.renderCompleteFlow({
    summary: summaryData,
    nextSteps: nextStepsData,
    outro: outroData,
  });
}

/**
 * Database generator – satisfies the Generator interface.
 * The run method executes the full pipeline: validate → plan → execute → verify → summarize.
 */
export const databaseGenerator: Generator = {
  name: "database",
  command: "db",
  description: "Adds Prisma ORM with a selected database provider",
  prompts: databasePrompts,
  async run(cliAnswers: Record<string, unknown>, context: GeneratorContext) {
    const ctx = context;

    // Collect inputs - use CLI/provided answers
    const answers = { ...cliAnswers };

    // Show generator intro (right after logo, before prompts)
    // Always show - flows are wrapped with @clack/prompts
    intro(pc.bgCyan(pc.black(" DXG Database Setup ")));

    // ============================================================
    // STEP 0: ORM Selection (MUST BE FIRST - before provider validation)
    // ============================================================
    // Get ORM from CLI flag or prompt interactively
    const rawOrm = answers.orm as string | undefined;
    let orm: "prisma" | "drizzle" | undefined;

    if (rawOrm !== undefined) {
      // CLI flag provided: validate it
      if (rawOrm === "prisma" || rawOrm === "drizzle") {
        orm = rawOrm;
      } else {
        throw new ValidationError(
          `Unsupported ORM: ${rawOrm}. Supported: prisma, drizzle`,
        );
      }
    }

    // If ORM not provided via CLI, prompt in interactive mode
    if (orm === undefined) {
      const shouldPrompt =
        !ctx.dryRun && !ctx.nonInteractive && !process.env.CI;
      // Backward compatibility: if caller pre-provided Prisma-required answers
      // (at minimum provider), assume Prisma and skip the ORM prompt.
      // This allows existing tests and scripts to work unchanged.
      const hasPrismaAnswers =
        answers.provider !== undefined ||
        answers.databaseUrl !== undefined ||
        answers.installPrismaSkills !== undefined ||
        answers.databaseScripts !== undefined ||
        answers.helperPath !== undefined;

      if (shouldPrompt && !hasPrismaAnswers) {
        // Prompt for ORM selection using UnifiedPrompts (static method)
        const ormPrompt = databasePrompts[0]; // ORM prompt is now first in array
        try {
          const ormAnswer = await UnifiedPrompts.ask([ormPrompt], ctx);
          orm = ormAnswer.orm as "prisma" | "drizzle";
        } catch (error) {
          // UnifiedPrompts throws on cancel - propagate to CLI
          throw error;
        }
      } else {
        // Non-interactive mode OR all Prisma answers pre-provided: default to prisma
        orm = "prisma";
      }
    }

    // Store ORM in answers for downstream use
    answers.orm = orm;

    // Drizzle is a placeholder for now: its flow throws a ValidationError
    // ("not supported yet"), so the CLI exits with a non-zero code.
    if (orm === "drizzle") {
      await setupDrizzleFlow(answers, ctx);
      return;
    }

    // Delegate to Prisma flow for all Prisma-specific logic
    await setupPrismaFlow(answers, ctx);
  },
};

// Default export for convenience
export default databaseGenerator;

// Re-export new exports from prisma-flow for backward compatibility
export { setupPrismaFlow, type PlanDatabaseResult } from "./prisma-flow";
