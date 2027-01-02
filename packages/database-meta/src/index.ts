/**
 * @dxgjs/database-meta — Shared database constants and utilities.
 *
 * Single source of truth for:
 * - Prisma version pin
 * - Provider data (7 providers)
 * - Script catalog and recommended scripts
 * - Path constants (generator output, helper, config file)
 * - Import path computation
 * - Helper path normalization/validation
 * - Provider detection (pure functions)
 * - Version classification
 * - DATABASE_URL placeholders
 * - Schema utilities
 */

// Version
export { PRISMA_PINNED_VERSION, PRISMA_CLI_VERSION, PRISMA_PACKAGE_VERSION, DRIZZLE_PINNED_VERSION, DRIZZLE_PACKAGE_VERSION, DRIZZLE_ORM_VERSION } from "./version";

// Paths
export {
  DEFAULT_GENERATOR_OUTPUT,
  DEFAULT_HELPER_PATH,
  PRISMA_CONFIG_PATH,
  SCHEMA_PATH,
  ENV_PATH,
  DRIZZLE_CONFIG_PATH,
  DRIZZLE_SCHEMA_PATH,
  DRIZZLE_GENERATOR_OUTPUT,
} from "./paths";

// Providers
export {
  providerData,
  SUPPORTED_PROVIDERS,
  getProviderData,
  isSupportedProvider,
  type ProviderData,
} from "./providers";

// Scripts (Prisma)
export {
  databaseScriptCatalog,
  SEED_SCRIPT_NAME,
  SEED_FILE_PATH,
  SEED_CONFIG_COMMAND,
  providerScripts,
  recommendedScripts,
  resolveDatabaseScripts,
  type DatabaseScriptCatalog,
  type DatabaseScriptCatalogEntry,
} from "./scripts";

// Scripts (Drizzle)
export {
  drizzleScriptCatalog,
  drizzleProviderScripts,
  drizzleRecommendedScripts,
  resolveDrizzleDatabaseScripts,
} from "./drizzle-scripts";
export type {
  DrizzleScriptCatalog,
  DrizzleScriptCatalogEntry,
} from "./drizzle-scripts";

// Drizzle Providers
export {
  drizzleProviderData,
  SUPPORTED_DRIZZLE_PROVIDERS,
  getDrizzleProviderData,
  isSupportedDrizzleProvider,
  type DrizzleProviderData,
} from "./drizzle-providers";

// Prisma args
export { buildPrismaInitArgs } from "./prisma-args";

// Import path computation
export {
  resolveGeneratorOutput,
  computeRelativeImport,
  computeFileImport,
} from "./imports";

// Helper path normalization/validation
export {
  normalizeHelperPath,
  validateHelperPath,
  isValidPrismaClientHelper,
} from "./helper";

// Provider detection (pure functions)
export {
  normalizePrismaProvider,
  extractProviderFromSchema,
  extractProviderFromConfig,
  providersMatch,
  type PrismaState,
} from "./provider-detection";

// Version classification
export {
  parseVersion,
  classifyPrismaVersion,
  classifyDrizzleVersion,
  declaredVersion,
  specName,
  type PrismaVersionClass,
  type DrizzleVersionClass,
} from "./version-classify";

// Schema utilities
export {
  schemaHasLegacyDatasource,
  parseGeneratorOutput,
} from "./schema-utils";

// Placeholders
export { providerPlaceholders } from "./placeholders";

// Utils
export {
  normalizeContent,
  sanitizeEnvValue,
  validateDatabase,
} from "./utils";

// Env decision (deterministic .env content for dxg add db)
export {
  decideEnvDatabaseUrl,
  type EnvDecisionInput,
  type EnvDecisionOutput,
} from "./env-decision";

export {
  buildIndividualEnvLines,
  parseDatabaseUrl,
} from "./individual-env-lines";

// Types - DatabaseInspection is only defined in types.ts, re-export from there
export type {
  DatabaseInspection,
} from "./types";

// Docs URLs
export {
  getDocsUrl,
} from "./docs-urls";