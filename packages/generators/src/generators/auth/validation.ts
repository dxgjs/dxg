// packages/generators/src/generators/auth/validation.ts
// Validation helpers for auth generator - re-exports from @dxgjs/prompts
// Importers/callers: prompts.ts (uses validateRelativeTsPath, validateRelativeDirPath), index.ts (re-exports)
// Affected API: validateRelativeTsPath, validateRelativeDirPath functions
// Data schemas: none (pure validation functions)
// User instruction: Task 6 - Extract shared prompt validators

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