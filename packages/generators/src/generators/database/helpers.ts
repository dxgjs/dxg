// packages/generators/src/generators/database/helpers.ts
// Helper utilities for database generator
// Importers/callers: index.ts (writeSecureFile, computeDefaultGeneratorOutput), execute.ts (uses writeSecureFile), plan.ts (uses computeDefaultGeneratorOutput)
// Affected API: writeSecureFile, computeDefaultGeneratorOutput
// Data schemas: none (utility functions)
// User instruction: Mechanical split of database/index.ts

import { open } from "@dxgjs/fs";
import { posix } from "path";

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

/**
 * Helper-derived default generator output. Deterministic co-location
 * rule: the generated client lands in <helperDir>/generated/prisma, so
 * the helper's import is always "./generated/prisma/client" and stays
 * INSIDE the project whatever the helper path. (Replaces the old
 * /lib|custom/ heuristics, which could resolve the client outside the
 * helper's subtree — even above the project root.)
 */
export function computeDefaultGeneratorOutput(helperPath: string): string {
  return posix.join(posix.dirname(helperPath), "generated", "prisma");
}