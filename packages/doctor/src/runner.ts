/**
 * Runner for dxg doctor checks.
 * Executes registered checks, aggregates results, and handles fixes.
 */

import type {
  DoctorCategory,
  DoctorCheckResult,
  DoctorContext,
  DoctorReport,
  DoctorExitCode,
} from "./types";
import type {
  RuntimeCheckContext,
  RuntimeCheckResult,
  RuntimeDoctorCategory,
  RuntimeDoctorReport,
} from "./runtime-checks/types";
import { getDefaultChecks, runCheck } from "./registry";
import {
  getDefaultRuntimeChecks,
  runRuntimeChecks,
} from "./runtime-checks/registry";

/**
 * Run all default checks (or filtered by category) and return an aggregated report.
 */
export async function runDoctor(
  ctx: DoctorContext
): Promise<DoctorReport> {
  const categories = ctx.options.category;
  const checks = getDefaultChecks(categories);

  const allResults: DoctorCheckResult[] = [];

  // Run all checks in parallel
  const checkPromises = checks.map(async (entry) => {
    try {
      const result = await runCheck(entry.id, ctx);
      // Handle both single result and array of results
      const results = Array.isArray(result) ? result : [result];
      allResults.push(...results);
    } catch (error) {
      // Check execution failed - add an error result
      allResults.push({
        id: entry.id,
        name: `Check failed: ${entry.category}`,
        category: entry.category,
        severity: "error",
        message: `Check execution failed: ${error instanceof Error ? error.message : String(error)}`,
        fixable: false,
      });
    }
  });

  await Promise.all(checkPromises);

  // Group results by category
  const resultsByCategory: Record<DoctorCategory, DoctorCheckResult[]> = {
    env: [],
    project: [],
    database: [],
    scripts: [],
    auth: [],
  };

  for (const result of allResults) {
    resultsByCategory[result.category].push(result);
  }

  // Compute summary
  const summary = {
    ok: 0,
    info: 0,
    warn: 0,
    error: 0,
    fixable: 0,
  };

  for (const result of allResults) {
    summary[result.severity]++;
    if (result.fixable) summary.fixable++;
  }

  const report: DoctorReport = {
    results: resultsByCategory,
    summary,
    hasErrors: summary.error > 0,
    hasWarnings: summary.warn > 0,
    hasFixes: summary.fixable > 0,
  };

  return report;
}

/**
 * Run runtime checks and return an aggregated report.
 * Only runs checks that don't require a live database if noRuntime is false and runtimeOnly is false.
 */
export async function runRuntimeDoctor(
  ctx: RuntimeCheckContext
): Promise<RuntimeDoctorReport> {
  const categories = ctx.options.category as RuntimeDoctorCategory[];
  const runtimeOnly = ctx.options.runtimeOnly ?? false;
  const noRuntime = ctx.options.noRuntime ?? false;

  // If noRuntime is true, return empty report
  if (noRuntime) {
    return createEmptyRuntimeReport();
  }

  // Get all runtime checks (default ones for the specified categories)
  let checks = getDefaultRuntimeChecks(categories);

  // If runtimeOnly is true, skip checks that don't require live DB
  // Otherwise, run all checks but mark those requiring live DB as skipped if no DB URL
  if (runtimeOnly) {
    checks = checks.filter((c) => c.requiresLiveDatabase);
  }

  // Run checks with timeout support
  const results = await runRuntimeChecks(checks, ctx);

  // Flatten results
  const allResults: RuntimeCheckResult[] = [];
  for (const result of results) {
    const resultArray = Array.isArray(result) ? result : [result];
    allResults.push(...resultArray);
  }

  // Group results by category
  const resultsByCategory: Record<RuntimeDoctorCategory, RuntimeCheckResult[]> = {
    env: [],
    project: [],
    database: [],
    scripts: [],
    auth: [],
  };

  for (const result of allResults) {
    if (resultsByCategory[result.category]) {
      resultsByCategory[result.category].push(result);
    }
  }

  // Compute summary
  const summary = {
    ok: 0,
    info: 0,
    warn: 0,
    error: 0,
    fixable: 0,
    skipped: 0,
  };

  for (const result of allResults) {
    if (result.severity === "info" && result.message.startsWith("Skipped")) {
      summary.skipped++;
    } else {
      summary[result.severity]++;
    }
    if (result.fixable) summary.fixable++;
  }

  const report: RuntimeDoctorReport = {
    results: resultsByCategory,
    summary,
    hasErrors: summary.error > 0,
    hasWarnings: summary.warn > 0,
    hasFixes: summary.fixable > 0,
    hasSkipped: summary.skipped > 0,
  };

  return report;
}

/**
 * Run both static and runtime checks, returning a combined report.
 */
export async function runFullDoctor(
  staticCtx: DoctorContext,
  runtimeCtx: RuntimeCheckContext
): Promise<{ static: DoctorReport; runtime: RuntimeDoctorReport }> {
  // Run static checks first
  const staticReport = await runDoctor(staticCtx);

  // If static checks found errors and we're in check-only mode, we might want to skip runtime
  // For now, always run both
  const runtimeReport = await runRuntimeDoctor(runtimeCtx);

  return { static: staticReport, runtime: runtimeReport };
}

/**
 * Create an empty runtime report (for --no-runtime mode).
 */
function createEmptyRuntimeReport(): RuntimeDoctorReport {
  return {
    results: {
      env: [],
      project: [],
      database: [],
      scripts: [],
      auth: [],
    },
    summary: { ok: 0, info: 0, warn: 0, error: 0, fixable: 0, skipped: 0 },
    hasErrors: false,
    hasWarnings: false,
    hasFixes: false,
    hasSkipped: false,
  };
}

/**
 * Combine static and runtime reports into a single report for rendering.
 * The combined report has the same structure as DoctorReport but includes runtime results.
 */
export function combineReports(
  staticReport: DoctorReport | null,
  runtimeReport: RuntimeDoctorReport | null
): DoctorReport & { runtime?: RuntimeDoctorReport } {
  // If only runtime report exists, convert it to static-like structure
  if (!staticReport && runtimeReport) {
    return {
      results: runtimeReport.results,
      summary: runtimeReport.summary,
      hasErrors: runtimeReport.hasErrors,
      hasWarnings: runtimeReport.hasWarnings,
      hasFixes: runtimeReport.hasFixes,
      runtime: runtimeReport,
    };
  }

  // If only static report exists, return it with undefined runtime
  if (staticReport && !runtimeReport) {
    return {
      ...staticReport,
      runtime: undefined,
    };
  }

  // If neither exists, return empty report
  if (!staticReport && !runtimeReport) {
    return {
      results: { env: [], project: [], database: [], scripts: [], auth: [] },
      summary: { ok: 0, info: 0, warn: 0, error: 0, fixable: 0 },
      hasErrors: false,
      hasWarnings: false,
      hasFixes: false,
      runtime: undefined,
    };
  }

  // Both exist - merge them (TypeScript knows they're not null here)
  const s = staticReport!;
  const r = runtimeReport!;

  const mergedResults: Record<DoctorCategory, DoctorCheckResult[]> = {
    env: [...(s.results.env || []), ...(r.results.env || [])],
    project: [...(s.results.project || []), ...(r.results.project || [])],
    database: [...(s.results.database || []), ...(r.results.database || [])],
    scripts: [...(s.results.scripts || []), ...(r.results.scripts || [])],
    auth: [...(s.results.auth || []), ...(r.results.auth || [])],
  };

  const mergedSummary = {
    ok: (s.summary.ok || 0) + (r.summary.ok || 0),
    info: (s.summary.info || 0) + (r.summary.info || 0),
    warn: (s.summary.warn || 0) + (r.summary.warn || 0),
    error: (s.summary.error || 0) + (r.summary.error || 0),
    fixable: (s.summary.fixable || 0) + (r.summary.fixable || 0),
  };

  return {
    results: mergedResults,
    summary: mergedSummary,
    hasErrors: s.hasErrors || r.hasErrors,
    hasWarnings: s.hasWarnings || r.hasWarnings,
    hasFixes: s.hasFixes || r.hasFixes,
    runtime: r,
  };
}

/**
 * Apply fixes for all fixable checks in the report.
 * Returns the number of fixes applied.
 */
export async function applyFixes(
  report: DoctorReport,
  ctx: DoctorContext
): Promise<number> {
  let applied = 0;

  for (const [, results] of Object.entries(report.results)) {
    for (const result of results) {
      if (result.fixable && result.fix) {
        try {
          if (!ctx.options.dryRun) {
            await result.fix();
          }
          applied++;
        } catch (error) {
          console.error(
            `Failed to apply fix for ${result.id}: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    }
  }

  return applied;
}

/**
 * Determine exit code based on report and CLI options.
 */
export function determineExitCode(
  report: DoctorReport,
  options: { checkOnly?: boolean; strict?: boolean; json?: boolean }
): DoctorExitCode {
  // Invalid usage is handled at CLI level
  if (options.checkOnly) {
    // In check-only mode, exit with 1 if any errors
    // With --strict, also exit with 1 on warnings
    if (report.hasErrors || (options.strict && report.hasWarnings)) {
      return 1; // ISSUES_FOUND
    }
    return 0; // OK
  }

  // Normal mode: exit with 1 only if errors found
  if (report.hasErrors) {
    return 1; // ISSUES_FOUND
  }

  return 0; // OK
}

/**
 * Run checks for a specific category only.
 */
export async function runCategoryChecks(
  category: DoctorCategory,
  ctx: DoctorContext
): Promise<DoctorCheckResult[]> {
  // Import check modules dynamically to register their checks
  await import(`./checks/${category}`);

  const checks = getDefaultChecks([category]);
  const results: DoctorCheckResult[] = [];

  for (const entry of checks) {
    try {
      const result = await runCheck(entry.id, ctx);
      const resultArray = Array.isArray(result) ? result : [result];
      results.push(...resultArray);
    } catch (error) {
      results.push({
        id: entry.id,
        name: `Check failed: ${category}`,
        category,
        severity: "error",
        message: `Check execution failed: ${error instanceof Error ? error.message : String(error)}`,
        fixable: false,
      });
    }
  }

  return results;
}