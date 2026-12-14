/**
 * @dxgjs/templates/resolve-template-path — Caller-based template path resolution
 *
 * This module provides a caller-based approach to template path resolution.
 * Instead of auto-detecting bundled vs source context, the caller provides
 * the base path explicitly. This makes the behavior predictable and testable.
 */

import { resolve, dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ─────────────────────────────────────────────────────────────────────────────
// Caller-based API (Recommended)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolves a template file path given a base path and template name.
 *
 * @param basePath - Base directory for templates (provided by caller)
 * @param templateName - Name of the template file (e.g., "schema.prisma.tmpl")
 * @returns Absolute path to the template file
 */
export function resolveTemplatePath(
  basePath: string,
  templateName: string
): string {
  return join(basePath, templateName);
}

/**
 * Creates a template path resolver function bound to a specific base path.
 * Useful when resolving multiple templates from the same generator.
 *
 * @param basePath - Base directory for templates (provided by caller)
 * @returns Function that resolves template names to absolute paths
 */
export function createTemplateResolver(basePath: string) {
  return (templateName: string): string => resolveTemplatePath(basePath, templateName);
}

// ─────────────────────────────────────────────────────────────────────────────
// Legacy API (Auto-detection based - Deprecated)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Determines if the current module is running in a bundled (dist) context.
 * @internal - Used by legacy API
 */
export function isBundledContext(): boolean {
  return __dirname.endsWith(`${sep}dist`) || __dirname.endsWith("/dist");
}

/**
 * Returns the base path for a generator's templates directory using legacy auto-detection.
 * Works in both source (development) and bundled (dist) contexts.
 *
 * @param generatorName - Name of the generator (e.g., "database", "auth")
 * @returns Absolute path to the generator's templates directory
 * @deprecated Use caller-based approach with explicit base path instead
 */
export function getGeneratorTemplateBasePathLegacy(generatorName: string): string {
  if (isBundledContext()) {
    // In bundle, templates are under generators/<generator-name>/templates/
    return join(__dirname, "generators", generatorName, "templates");
  }
  // In source, templates are under the generator's directory
  // We need to go up from packages/templates to the monorepo root, then down to generators
  const repoRoot = resolve(__dirname, "..", "..", "..");
  return join(repoRoot, "packages", "generators", "src", "generators", generatorName, "templates");
}

/**
 * Resolves a template file path for a specific generator using legacy auto-detection.
 * Uses getGeneratorTemplateBasePathLegacy internally.
 *
 * @param generatorName - Name of the generator (e.g., "database", "auth")
 * @param templateName - Name of the template file (e.g., "schema.prisma.tmpl")
 * @returns Absolute path to the template file
 * @deprecated Use caller-based approach from resolve-template-path.ts instead
 */
export function resolveGeneratorTemplatePathLegacy(
  generatorName: string,
  templateName: string
): string {
  const basePath = getGeneratorTemplateBasePathLegacy(generatorName);
  return join(basePath, templateName);
}