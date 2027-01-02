/**
 * @dxgjs/templates/resolve-template-path — Caller-based template path resolution
 *
 * This module provides a caller-based approach to template path resolution.
 * The caller provides its own import.meta.url, and the helper computes the
 * templates directory relative to that location. This works identically in
 * both source (development) and bundled (dist) contexts.
 */

import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { realpathSync } from "node:fs";

/**
 * Validates that a resolved path is within the base directory to prevent path traversal.
 * Normalizes backslashes to forward slashes for cross-platform compatibility.
 * Uses realpathSync on the base path to prevent symlink bypass.
 */
function validateTemplatePath(basePath: string, templateName: string): string {
  // Normalize path separators for cross-platform path traversal detection
  const normalizedTemplateName = templateName.replace(/\\/g, "/");
  const fullPath = normalizedTemplateName.startsWith("/")
    ? normalizedTemplateName
    : resolve(basePath, normalizedTemplateName);

  // Check for path traversal using resolved paths
  // Use realpathSync on basePath to prevent symlink bypass
  // For fullPath, use resolve() since the file may not exist yet;
  // compileFile() provides a second layer of defense with realpath() on both paths
  const resolvedBasePath = realpathSync(resolve(basePath));
  const resolvedFullPath = resolve(fullPath);

  if (!resolvedFullPath.startsWith(resolvedBasePath + sep) && resolvedFullPath !== resolvedBasePath) {
    throw new Error("Template path traversal detected");
  }

  return fullPath;
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolves the base path for a generator's templates directory.
 *
 * The templates are expected to be in a `templates/` directory adjacent to
 * the caller's file (the file that calls this function). This matches the
 * output layout produced by tsup + esbuild-plugin-copy which copies templates
 * next to the generator's entry point.
 *
 * @param importMetaUrl - The `import.meta.url` of the caller module
 * @returns Absolute path to the generator's templates directory
 *
 * @example
 * ```ts
 * // In packages/generators/src/generators/auth/auth-meta.ts
 * const templateBasePath = getTemplateBasePath(import.meta.url);
 * // Source: .../packages/generators/src/generators/auth/templates/
 * // Dist:   .../packages/generators/dist/generators/auth/templates/
 * ```
 */
export function getTemplateBasePath(importMetaUrl: string): string {
  const callerDir = dirname(fileURLToPath(importMetaUrl));
  return join(callerDir, "templates");
}

/**
 * Creates a template path resolver function bound to a specific base path.
 * Useful when resolving multiple templates from the same generator.
 *
 * @param basePath - Base directory for templates (from getTemplateBasePath)
 * @returns Function that resolves template names to absolute paths
 */
export function createTemplateResolver(basePath: string) {
  return (templateName: string): string => validateTemplatePath(basePath, templateName);
}

/**
 * Convenience function that combines getTemplateBasePath and createTemplateResolver.
 * Resolves a template file path directly from the caller's import.meta.url.
 *
 * @param importMetaUrl - The `import.meta.url` of the caller module
 * @param templateName - Name of the template file (e.g., "schema.prisma.tmpl")
 * @returns Absolute path to the template file
 */
export function resolveTemplatePath(importMetaUrl: string, templateName: string): string {
  const basePath = getTemplateBasePath(importMetaUrl);
  return validateTemplatePath(basePath, templateName);
}
