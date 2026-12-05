/**
 * Main entry point for @dxgjs/doctor package.
 * Exports all public APIs for the doctor command.
 */

// Types
export * from "./types";
export * from "./runtime-checks/types";

// Registry
export {
  registerCheck,
  getCheck,
  getChecksByCategory,
  getAllChecks,
  getDefaultChecks,
  clearRegistry,
  runCheck,
} from "./registry";

export {
  registerRuntimeCheck,
  getRuntimeCheck,
  getRuntimeChecksByCategory,
  getAllRuntimeChecks,
  getDefaultRuntimeChecks,
  getRuntimeChecksByDbRequirement,
  clearRuntimeRegistry,
  runRuntimeCheck,
  runRuntimeChecks,
} from "./runtime-checks/registry";

// Runner
export {
  runDoctor,
  runRuntimeDoctor,
  runFullDoctor,
  combineReports,
  applyFixes,
  determineExitCode,
  runCategoryChecks,
} from "./runner";

// Renderers
export {
  showIntro,
  showOutro,
  renderCheckResult,
  renderReport,
  renderJson,
  withSpinner,
  showFixPreview,
  confirmFixes,
  formatCheckId,
} from "./renderers";

// Flags
export {
  validateDoctorOptions,
  validateKnownFlags,
  mapExitCode,
} from "./flags";

// Check registration functions (called by CLI to register checks)
export { registerEnvChecks } from "./checks/env";
export { registerProjectChecks } from "./checks/project";
export { registerDatabaseChecks, findPrismaSchema } from "./checks/database";
export { registerScriptsChecks } from "./checks/scripts";

// Runtime check registration functions
export { registerAllRuntimeChecks } from "./runtime-checks";

/**
 * Register all default checks.
 * Call this once at CLI startup to populate the registry.
 */
export async function registerAllChecks(): Promise<void> {
  const { clearRegistry } = await import("./registry");
  clearRegistry();

  // Import and call registration functions for each check category
  const { registerEnvChecks } = await import("./checks/env");
  const { registerProjectChecks } = await import("./checks/project");
  const { registerDatabaseChecks } = await import("./checks/database");
  const { registerScriptsChecks } = await import("./checks/scripts");

  await registerEnvChecks();
  await registerProjectChecks();
  await registerDatabaseChecks();
  await registerScriptsChecks();
}

/**
 * Register all runtime checks.
 * Call this to populate the runtime check registry.
 */
export async function registerAllRuntimeChecksForDoctor(): Promise<void> {
  const { clearRuntimeRegistry } = await import("./runtime-checks/registry");
  clearRuntimeRegistry();

  const { registerAllRuntimeChecks } = await import("./runtime-checks");
  await registerAllRuntimeChecks();
}