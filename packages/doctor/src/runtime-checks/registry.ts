/**
 * Runtime check registry for dxg doctor.
 * Central place to register and retrieve runtime diagnostic checks.
 */

import type {
  RuntimeDoctorCategory,
  RuntimeCheck,
  RuntimeCheckRegistryEntry,
  RuntimeCheckContext,
  RuntimeCheckResult,
} from './types';

/** Internal registry of all runtime checks. */
const runtimeCheckRegistry = new Map<string, RuntimeCheckRegistryEntry>();

/**
 * Register a runtime diagnostic check.
 * @param id Unique identifier for the check (e.g., "database:connectivity")
 * @param check The check function
 * @param category Category this check belongs to
 * @param options Additional options (defaultRun, requiresLiveDatabase, timeout)
 */
export function registerRuntimeCheck(
  id: string,
  check: RuntimeCheck,
  category: RuntimeDoctorCategory,
  options: {
    defaultRun?: boolean;
    requiresLiveDatabase?: boolean;
    timeout?: number;
  } = {}
): void {
  if (runtimeCheckRegistry.has(id)) {
    throw new Error(`Runtime doctor check "${id}" is already registered`);
  }
  runtimeCheckRegistry.set(id, {
    id,
    name: options.defaultRun ? id : id, // Will be overridden by name in check if needed
    check,
    category,
    default: options.defaultRun ?? true,
    requiresLiveDatabase: options.requiresLiveDatabase ?? true,
    timeout: options.timeout,
  });
}

/**
 * Get a runtime check by its ID.
 */
export function getRuntimeCheck(id: string): RuntimeCheckRegistryEntry | undefined {
  return runtimeCheckRegistry.get(id);
}

/**
 * Get all runtime checks for a specific category.
 */
export function getRuntimeChecksByCategory(
  category: RuntimeDoctorCategory
): RuntimeCheckRegistryEntry[] {
  const results: RuntimeCheckRegistryEntry[] = [];
  for (const [, entry] of runtimeCheckRegistry) {
    if (entry.category === category) {
      results.push(entry);
    }
  }
  return results;
}

/**
 * Get all registered runtime checks.
 */
export function getAllRuntimeChecks(): RuntimeCheckRegistryEntry[] {
  return Array.from(runtimeCheckRegistry.values());
}

/**
 * Get all runtime checks that should run by default for the given categories.
 * If categories is empty, returns all default checks from all categories.
 */
export function getDefaultRuntimeChecks(
  categories?: RuntimeDoctorCategory[]
): RuntimeCheckRegistryEntry[] {
  const results: RuntimeCheckRegistryEntry[] = [];
  for (const [, entry] of runtimeCheckRegistry) {
    if (entry.default) {
      if (!categories || categories.length === 0 || categories.includes(entry.category)) {
        results.push(entry);
      }
    }
  }
  return results;
}

/**
 * Get runtime checks filtered by whether they require a live database.
 */
export function getRuntimeChecksByDbRequirement(
  requireLiveDb: boolean
): RuntimeCheckRegistryEntry[] {
  const results: RuntimeCheckRegistryEntry[] = [];
  for (const [, entry] of runtimeCheckRegistry) {
    if (entry.requiresLiveDatabase === requireLiveDb) {
      results.push(entry);
    }
  }
  return results;
}

/**
 * Clear the registry (mainly for testing).
 */
export function clearRuntimeRegistry(): void {
  runtimeCheckRegistry.clear();
}

/**
 * Run a specific runtime check by ID with the given context.
 */
export async function runRuntimeCheck(
  id: string,
  ctx: RuntimeCheckContext
): Promise<Awaited<ReturnType<RuntimeCheck>>> {
  const entry = runtimeCheckRegistry.get(id);
  if (!entry) {
    throw new Error(`Runtime doctor check "${id}" not found`);
  }
  return entry.check(ctx);
}

/**
 * Run multiple runtime checks with timeout support.
 */
export async function runRuntimeChecks(
  entries: RuntimeCheckRegistryEntry[],
  ctx: RuntimeCheckContext
): Promise<Awaited<ReturnType<RuntimeCheck>>[]> {
  const results: Awaited<ReturnType<RuntimeCheck>>[] = [];

  for (const entry of entries) {
    const timeout = entry.timeout ?? ctx.options.doctorTimeout ?? 30000;

    try {
      // Create a promise that rejects after timeout
      const checkPromise = runRuntimeCheck(entry.id, ctx);
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error(`Check "${entry.id}" timed out after ${timeout}ms`)),
          timeout
        );
      });

      const result = await Promise.race([checkPromise, timeoutPromise]);
      // Clear the timeout so it doesn't keep the event loop alive
      if (timeoutId) clearTimeout(timeoutId);
      results.push(result);
    } catch (error) {
      // Check execution failed - add an error result
      results.push({
        id: entry.id,
        name: entry.name,
        category: entry.category,
        severity: 'error',
        message: `Check execution failed: ${error instanceof Error ? error.message : String(error)}`,
        fixable: false,
        requiresLiveDatabase: entry.requiresLiveDatabase,
      } as RuntimeCheckResult);
    }
  }

  return results;
}
