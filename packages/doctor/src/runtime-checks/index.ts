/**
 * Runtime checks for dxg doctor.
 * Main entry point for registering and running runtime diagnostic checks.
 */

export * from './types';
export * from './registry';
export { checkConnectivity } from './checks/connectivity.js';
export { checkPrismaValidate } from './checks/prisma-validate.js';
export { checkClientGenerated } from './checks/client-generated.js';
export { checkMigrationStatus } from './checks/migration-status.js';
export { checkDriftDetection } from './checks/drift-detection.js';
export { checkShadowDb } from './checks/shadow-db.js';
export { checkSeedExecutable } from './checks/seed-executable.js';
export { checkQueryRoundtrip } from './checks/query-roundtrip.js';
export { checkRelationIntegrity } from './checks/relation-integrity.js';

/** Register all runtime checks */
export async function registerAllRuntimeChecks(): Promise<void> {
  const { registerConnectivityCheck } = await import('./checks/connectivity.js');
  const { registerPrismaValidateCheck } = await import('./checks/prisma-validate.js');
  const { registerClientGeneratedCheck } = await import('./checks/client-generated.js');
  const { registerMigrationStatusCheck } = await import('./checks/migration-status.js');
  const { registerDriftDetectionCheck } = await import('./checks/drift-detection.js');
  const { registerShadowDbCheck } = await import('./checks/shadow-db.js');
  const { registerSeedExecutableCheck } = await import('./checks/seed-executable.js');
  const { registerQueryRoundtripCheck } = await import('./checks/query-roundtrip.js');
  const { registerRelationIntegrityCheck } = await import('./checks/relation-integrity.js');

  await registerConnectivityCheck();
  await registerPrismaValidateCheck();
  await registerClientGeneratedCheck();
  await registerMigrationStatusCheck();
  await registerDriftDetectionCheck();
  await registerShadowDbCheck();
  await registerSeedExecutableCheck();
  await registerQueryRoundtripCheck();
  await registerRelationIntegrityCheck();
}
