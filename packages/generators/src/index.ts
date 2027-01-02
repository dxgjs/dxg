// Import the database generator
import databaseGenerator from './generators/database';
// Import the auth generator
import authGenerator from './generators/auth';
// Import the Generator type
import type { Generator, GeneratorContext, GeneratorExecutionResult } from './types';
// Import the defineGenerator factory
import { defineGenerator } from './define-generator';

// Dependency-installation engine (internal module, re-exported for the CLI
// which builds the installer seam in prepareContext)
export * from './install';

export {
  databaseGenerator,
  authGenerator,
  Generator,
  GeneratorContext,
  GeneratorExecutionResult,
  defineGenerator,
};

/** All available generators — add new generators here. */
export const generators = [databaseGenerator, authGenerator] as const;

// Default export for convenience (database generator is the primary one)
export default databaseGenerator;
