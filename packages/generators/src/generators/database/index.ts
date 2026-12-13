// packages/generators/src/generators/database/index.ts
// Main entry point for database generator - re-exports from split modules
// Importers/callers: CLI (apps/cli/src/commands/), prisma-flow.ts, tests
// Affected API: databaseGenerator export, all public functions re-exported
// Data schemas: Generator interface from "../../types"
// User instruction: Mechanical split of database/index.ts - index.ts becomes thin re-export layer

import { databaseGenerator as _databaseGenerator } from "./database-generator";

// Re-export all public API from split modules
export * from "./validation";
export * from "./prompts";
export * from "./seed-config";
export * from "./env-helpers";
export * from "./helpers";
export * from "./plan";
export * from "./execute";
export * from "./verify";
export * from "./summarize";

// Re-export from database-meta for backward compatibility
export {
  providerData,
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
  providerScripts,
  recommendedScripts,
  resolveDatabaseScripts,
  buildPrismaInitArgs,
} from "@dxgjs/database-meta";

export { detectPrismaState } from "./detect-prisma-state";
export { inspectDatabase } from "./inspect";

// Re-export the main generator
export const databaseGenerator = _databaseGenerator;
export default _databaseGenerator;

// Re-export types
export type { PlanDatabaseResult } from "./plan";
export type { SummarizeDatabaseOptions } from "./summarize";