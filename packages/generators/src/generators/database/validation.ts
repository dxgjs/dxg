
import { createRelativeTsPathValidator } from "@dxgjs/prompts";

/**
 * Validates a relative TypeScript file path.
 * Must be a relative path (no leading /, no ..), and must end with .ts
 */
export const validateRelativeTsPath = createRelativeTsPathValidator(
  "lib/prisma.ts or src/lib/prisma.ts"
);