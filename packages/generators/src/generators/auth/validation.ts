// packages/generators/src/generators/auth/validation.ts
// Validation helpers for auth generator
// Importers/callers: prompts.ts (uses validateRelativeTsPath, validateRelativeDirPath), index.ts (re-exports)
// Affected API: validateRelativeTsPath, validateRelativeDirPath functions
// Data schemas: none (pure validation functions)
// User instruction: Mechanical split of auth/index.ts

const RELATIVE_TS_PATH_REGEX = /^[a-zA-Z0-9_/-]+\.ts$/;
const RELATIVE_DIR_PATH_REGEX = /^[a-zA-Z0-9_/-]+$/;

/**
 * Validates a relative TypeScript file path.
 * Must be a relative path (no leading /, no ..), and must end with .ts
 */
export function validateRelativeTsPath(value: unknown): string | Error | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  if (value.startsWith("/") || value.includes("..")) {
    return "Must be a relative path inside the project (e.g., lib/auth.ts or src/lib/auth.ts)";
  }
  return RELATIVE_TS_PATH_REGEX.test(value) ? undefined : "Must end with .ts";
}

/**
 * Validates a relative directory path.
 * Must be a relative path (no leading /, no ..)
 */
export function validateRelativeDirPath(value: unknown): string | Error | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  if (value.startsWith("/") || value.includes("..")) {
    return "Must be a relative directory path inside the project (e.g., lib/email)";
  }
  return RELATIVE_DIR_PATH_REGEX.test(value)
    ? undefined
    : "Must be a valid relative directory path";
}