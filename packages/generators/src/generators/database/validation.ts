// packages/generators/src/generators/database/validation.ts
// Validation helpers for database generator - re-exports from @dxgjs/prompts
// Importers/callers: prompts.ts (uses validateRelativeTsPath), index.ts (re-exports)
// Affected API: validateRelativeTsPath function
// Data schemas: none (pure validation function)
// User instruction: Task 6 - Extract shared prompt validators

import { createRelativeTsPathValidator } from "@dxgjs/prompts";

/**
 * Validates a relative TypeScript file path.
 * Must be a relative path (no leading /, no ..), and must end with .ts
 */
export const validateRelativeTsPath = createRelativeTsPathValidator(
  "lib/prisma.ts or src/lib/prisma.ts"
);