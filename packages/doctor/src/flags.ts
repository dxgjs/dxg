/**
 * Flag validation and parsing for dxg doctor command.
 * Handles CLI flags, global options merging, and validation.
 */

import type { DoctorCliOptions, DoctorCategory, DoctorExitCode } from "./types";
import type { RuntimeCliOptions } from "./runtime-checks/types";
import { ValidationError } from "@dxgjs/errors";

/** Category aliases (lowercase) mapped to their canonical category. */
const CATEGORY_ALIASES: Record<string, DoctorCategory> = {
  env: "env",
  project: "project",
  proj: "project",
  database: "database",
  db: "database",
  scripts: "scripts",
  scrpt: "scripts",
};

/** Valid doctor flags (including runtime check flags). */
const DOCTOR_FLAGS = [
  "category",
  "json",
  "fix",
  "yes",
  "dryRun",
  "checkOnly",
  "strict",
  "runtimeOnly",
  "runtime", // Commander.js normalizes --no-runtime to runtime: false
  "doctorTimeout",
  "verbose",
] as const;

/**
 * Validate and normalize doctor CLI options.
 * Merges global options (--non-interactive, --dry-run, --force) with doctor-specific flags.
 * Returns RuntimeCliOptions which includes both static and runtime check options.
 */
export function validateDoctorOptions(
  rawOptions: Record<string, unknown>,
  globalOptions: {
    nonInteractive?: boolean;
    dryRun?: boolean;
    force?: boolean;
  }
): RuntimeCliOptions {
  const options: RuntimeCliOptions = {
    ...globalOptions,
  };

  // Parse --category (can be comma-separated or repeated)
  if (rawOptions.category !== undefined) {
    const categories = parseCategories(rawOptions.category);
    options.category = categories;
  }

  // Parse boolean flags
  if (rawOptions.json !== undefined) {
    options.json = parseBoolean(rawOptions.json, "--json");
  }

  if (rawOptions.fix !== undefined) {
    options.fix = parseBoolean(rawOptions.fix, "--fix");
  }

  if (rawOptions.yes !== undefined) {
    options.yes = parseBoolean(rawOptions.yes, "--yes");
  }

  if (rawOptions.dryRun !== undefined) {
    options.dryRun = parseBoolean(rawOptions.dryRun, "--dry-run");
  }

  if (rawOptions.checkOnly !== undefined) {
    options.checkOnly = parseBoolean(rawOptions.checkOnly, "--check-only");
  }

  if (rawOptions.strict !== undefined) {
    options.strict = parseBoolean(rawOptions.strict, "--strict");
  }

  // Parse runtime check flags
  if (rawOptions.runtimeOnly !== undefined) {
    options.runtimeOnly = parseBoolean(rawOptions.runtimeOnly, "--runtime-only");
  }

  // Commander.js normalizes --no-runtime to runtime: false
  if (rawOptions.runtime !== undefined) {
    options.noRuntime = rawOptions.runtime === false;
  } else if (rawOptions.noRuntime !== undefined) {
    options.noRuntime = parseBoolean(rawOptions.noRuntime, "--no-runtime");
  }

  if (rawOptions.doctorTimeout !== undefined) {
    const timeout = parseNumber(rawOptions.doctorTimeout, "--doctor-timeout");
    if (timeout < 1000 || timeout > 300000) {
      throw new ValidationError("--doctor-timeout must be between 1000 and 300000 milliseconds");
    }
    options.doctorTimeout = timeout;
  }

  if (rawOptions.verbose !== undefined) {
    options.verbose = parseBoolean(rawOptions.verbose, "--verbose");
  }

  // Validate flag combinations
  validateFlagCombinations(options);

  return options;
}

/**
 * Parse a value as number.
 */
function parseNumber(value: unknown, flagName: string): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  throw new ValidationError(`${flagName} must be a number, got ${JSON.stringify(value)}`);
}

/**
 * Parse category value(s) into array of DoctorCategory.
 * Exported for testing.
 */
export function parseCategories(value: unknown): DoctorCategory[] {
  if (typeof value === "string") {
    return value
      .split(",")
      .map((c) => c.trim())
      .filter((c) => c.length > 0)
      .map(validateCategory);
  }
  if (Array.isArray(value)) {
    return value.map((v) => validateCategory(String(v)));
  }
  throw new ValidationError(
    `--category must be a string or array, got ${typeof value}`
  );
}

/**
 * Validate a single category string.
 * Accepts full names (env, project, database, scripts) and aliases (proj, db, scrpt), case-insensitive.
 * Exported for testing.
 */
export function validateCategory(category: string): DoctorCategory {
  const normalized = category.toLowerCase();
  const canonical = CATEGORY_ALIASES[normalized];
  if (!canonical) {
    // Build list of valid values including aliases for error message
    const validWithAliases = Object.entries(CATEGORY_ALIASES)
      .reduce((acc, [alias, canonical]) => {
        if (!acc[canonical]) acc[canonical] = [];
        acc[canonical].push(alias);
        return acc;
      }, {} as Record<DoctorCategory, string[]>);
    const validList = Object.entries(validWithAliases)
      .map(([canonical, aliases]) =>
        aliases.length > 1 ? `${canonical} (${aliases.filter(a => a !== canonical).join(", ")})` : canonical
      )
      .join(", ");
    throw new ValidationError(
      `Invalid category: "${category}". Valid categories: ${validList}`
    );
  }
  return canonical;
}

/**
 * Parse a value as boolean, accepting various truthy/falsy forms.
 */
function parseBoolean(value: unknown, flagName: string): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const lower = value.toLowerCase();
    if (lower === "true" || lower === "1" || lower === "yes" || lower === "") {
      return true;
    }
    if (lower === "false" || lower === "0" || lower === "no") {
      return false;
    }
  }
  throw new ValidationError(
    `${flagName} must be a boolean, got ${JSON.stringify(value)}`
  );
}

/**
 * Validate flag combinations for logical consistency.
 */
function validateFlagCombinations(options: DoctorCliOptions): void {
  // --fix requires at least one check to run
  if (options.fix && options.category && options.category.length === 0) {
    throw new ValidationError(
      "--fix requires at least one category to check"
    );
  }

  // --dry-run with --fix is allowed (shows what would be fixed)
  // --yes with --fix skips confirmation prompt

  // --check-only with --fix is conflicting
  if (options.checkOnly && options.fix) {
    throw new ValidationError(
      "--check-only and --fix cannot be used together"
    );
  }

  // --strict requires --check-only
  if (options.strict && !options.checkOnly) {
    throw new ValidationError(
      "--strict requires --check-only"
    );
  }

  // --check-only with --dry-run is redundant but allowed
}

/**
 * Validate that only known flags are used.
 */
export function validateKnownFlags(
  flags: Record<string, unknown>
): void {
  const knownFlags = [
    ...DOCTOR_FLAGS,
    "nonInteractive",
    "dryRun",
    "force",
    "help",
    "version",
  ];

  for (const flag of Object.keys(flags)) {
    if (!knownFlags.includes(flag)) {
      throw new ValidationError(
        `Unknown flag: --${flag}. Run "dxg doctor --help" for usage.`
      );
    }
  }
}

/**
 * Map exit code to process exit.
 */
export function mapExitCode(code: DoctorExitCode): number {
  return code;
}