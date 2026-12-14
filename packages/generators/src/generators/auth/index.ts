// packages/generators/src/generators/auth/index.ts
// Main entry point for auth generator - re-exports from split modules
// Importers/callers: CLI (apps/cli/src/commands/), auth-flow.ts, tests
// Affected API: authGenerator export, all public functions re-exported
// Data schemas: Generator interface from "../../types"
// User instruction: Mechanical split of auth/index.ts - index.ts becomes thin re-export layer

import { authGenerator as _authGenerator } from "./auth-generator";

// Re-export all public API from split modules
export * from "./validation";
export * from "./prompts";
export * from "./types";
export * from "./plan";
export * from "./execute";
export * from "./verify";
export * from "./summarize";

// Re-export from auth-meta for backward compatibility
export {
  PRISMA_SCHEMA_PATH,
  GENERATE_ROUTES_PATH,
  GENERATED_ROUTES_PATH,
  DATA_DIR,
  AUTH_CONFIG_PATH,
  AUTH_CLIENT_PATH,
  EMAIL_DIR,
  oauthProviders,
  emailProviderPresets,
  DEFAULT_OAUTH_PROVIDERS,
  DEFAULT_EMAIL_PROVIDER,
  authScriptCatalog,
  RECOMMENDED_AUTH_SCRIPTS,
  placeholderSecrets,
  computeAuthTemplateData,
  BETTER_AUTH_CORE_MODELS,
  BETTER_AUTH_ORG_MODELS,
} from "./auth-meta";

export { mergeAuthSchema, generateFullAuthSchema } from "./merge-schema";

export { detectAuthState, getAuthConflictInfo } from "./detect-auth-state";
export { inspectAuth } from "./inspect";

// Re-export the main generator
export const authGenerator = _authGenerator;
export default _authGenerator;

// Re-export types
export type { AuthAnswers, AuthPlan, SchemaPlan, EnvPlan, ScriptPlan, VerificationPlan, AuthExecResult, AuthSummaryData } from "./types";