
import {
  createRelativeTsPathValidator,
  createRelativeDirPathValidator,
} from "@dxgjs/prompts";

/**
 * Validates a relative TypeScript file path.
 * Must be a relative path (no leading /, no ..), and must end with .ts
 */
export const validateRelativeTsPath = createRelativeTsPathValidator(
  "lib/auth.ts or src/lib/auth.ts"
);

/**
 * Validates a relative directory path.
 * Must be a relative path (no leading /, no ..)
 */
export const validateRelativeDirPath = createRelativeDirPathValidator(
  "lib/email"
);