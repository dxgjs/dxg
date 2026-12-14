// packages/prompts/src/validators.ts
// Shared prompt validators for DXG generators
// Importers/callers: generators/auth/validation.ts, generators/database/validation.ts (re-export)
// Affected API: validateRelativeTsPath, validateRelativeDirPath functions
// Data schemas: none (pure validation functions)
// User instruction: Task 6 - Extract shared prompt validators

const RELATIVE_TS_PATH_REGEX = /^[a-zA-Z0-9_/-]+\.ts$/;
const RELATIVE_DIR_PATH_REGEX = /^[a-zA-Z0-9_/-]+$/;

/**
 * Creates a validator for relative TypeScript file paths.
 * Must be a relative path (no leading /, no ..), and must end with .ts
 *
 * @param examplePath - Example path to show in error message (e.g., "lib/auth.ts")
 */
export function createRelativeTsPathValidator(examplePath: string) {
  return function validateRelativeTsPath(value: unknown): string | undefined {
    if (typeof value !== "string" || value === "") return undefined;
    if (value.startsWith("/") || value.includes("..")) {
      return `Must be a relative path inside the project (e.g., ${examplePath})`;
    }
    return RELATIVE_TS_PATH_REGEX.test(value) ? undefined : "Must end with .ts";
  };
}

/**
 * Creates a validator for relative directory paths.
 * Must be a relative path (no leading /, no ..)
 *
 * @param examplePath - Example path to show in error message (e.g., "lib/email")
 */
export function createRelativeDirPathValidator(examplePath: string) {
  return function validateRelativeDirPath(value: unknown): string | undefined {
    if (typeof value !== "string" || value === "") return undefined;
    if (value.startsWith("/") || value.includes("..")) {
      return `Must be a relative directory path inside the project (e.g., ${examplePath})`;
    }
    return RELATIVE_DIR_PATH_REGEX.test(value)
      ? undefined
      : "Must be a valid relative directory path";
  };
}

/**
 * Pre-configured validators for common DXG generator paths
 */
export const validators = {
  // Auth generator paths
  authHelperPath: createRelativeTsPathValidator("lib/auth.ts"),
  authClientPath: createRelativeTsPathValidator("lib/auth-client.ts"),
  emailDir: createRelativeDirPathValidator("lib/email"),

  // Database generator paths
  prismaHelperPath: createRelativeTsPathValidator("lib/prisma.ts"),
} as const;