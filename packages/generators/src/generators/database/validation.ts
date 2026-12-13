// packages/generators/src/generators/database/validation.ts
// Validation helpers for database generator
// Importers/callers: index.ts (validateRelativeTsPath used in databasePrompts helperPath validation)
// Affected API: validateRelativeTsPath function
// Data schemas: none (pure validation function)
// User instruction: Mechanical split of database/index.ts

const RELATIVE_TS_PATH_REGEX = /^[a-zA-Z0-9_/-]+\.ts$/;

/**
 * Validates a relative TypeScript file path.
 * Must be a relative path (no leading /, no ..), and must end with .ts
 */
export function validateRelativeTsPath(value: unknown): string | Error | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  if (value.startsWith("/") || value.includes("..")) {
    return "Must be a relative path inside the project (e.g., lib/prisma.ts or src/lib/prisma.ts)";
  }
  return RELATIVE_TS_PATH_REGEX.test(value) ? undefined : "Must end with .ts";
}