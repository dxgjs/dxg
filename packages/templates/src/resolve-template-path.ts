/**
 * @dxgjs/templates/resolve-template-path — Caller-based template path resolution
 *
 * This module provides a caller-based approach to template path resolution.
 * The caller provides its own import.meta.url, and the helper computes the
 * templates directory relative to that location. This works identically in
 * both source (development) and bundled (dist) contexts.
 */

import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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
 * Validates that a resolved template path stays within the base directory.
 * Prevents path traversal attacks (e.g., "../../etc/passwd").
 * Handles both Windows and Unix path separators.
 *
 * @param basePath - The base templates directory
 * @param resolvedPath - The resolved absolute path to validate
 * @returns The validated resolved path
 * @throws Error if the resolved path escapes the base directory
 */
function validateTemplatePath(basePath: string, resolvedPath: string): string {
  const normalizedBase = normalize(resolve(basePath));
  const normalizedResolved = normalize(resolve(resolvedPath));

  // Use path.relative to check if resolved path is within base path
  // If relative path starts with ".." or is empty (same dir), it's outside or equal
  const relative = relativePath(normalizedBase, normalizedResolved);

  if (relative.startsWith("..") && relative !== "") {
    throw new Error(
      `Template path traversal detected: "${resolvedPath}" escapes base directory "${basePath}"`
    );
  }

  return normalizedResolved;
}

/**
 * Cross-platform relative path calculation.
 * Returns the relative path from base to target, using the platform separator.
 */
function relativePath(base: string, target: string): string {
  // Normalize both paths to use the platform separator
  const baseParts = base.split(/[\\/]/).filter((p) => p.length > 0);
  const targetParts = target.split(/[\\/]/).filter((p) => p.length > 0);

  // Find common prefix
  let commonLength = 0;
  const minLength = Math.min(baseParts.length, targetParts.length);
  for (let i = 0; i < minLength; i++) {
    if (baseParts[i].toLowerCase() === targetParts[i].toLowerCase()) {
      commonLength++;
    } else {
      break;
    }
  }

  // If no common prefix (different drives on Windows), paths are unrelated
  if (commonLength === 0) {
    return ".."; // Treat as outside
  }

  // Build relative path: ../ for each remaining base part, then target parts
  const upParts = baseParts.length - commonLength;
  const downParts = targetParts.slice(commonLength);

  const relativeParts = [...Array(upParts).fill(".."), ...downParts];
  return relativeParts.join("/"); // Use forward slash for consistency
}

/**
 * Creates a template path resolver function bound to a specific base path.
 * Useful when resolving multiple templates from the same generator.
 * Validates template names to prevent path traversal.
 *
 * @param basePath - Base directory for templates (from getTemplateBasePath)
 * @returns Function that resolves template names to absolute paths
 * @throws Error if templateName attempts path traversal
 */
export function createTemplateResolver(basePath: string) {
  return (templateName: string): string => {
    const resolvedPath = join(basePath, templateName);
    return validateTemplatePath(basePath, resolvedPath);
  };
}

/**
 * Convenience function that combines getTemplateBasePath and createTemplateResolver.
 * Resolves a template file path directly from the caller's import.meta.url.
 * Validates template name to prevent path traversal.
 *
 * @param importMetaUrl - The `import.meta.url` of the caller module
 * @param templateName - Name of the template file (e.g., "schema.prisma.tmpl")
 * @returns Absolute path to the template file
 * @throws Error if templateName attempts path traversal
 */
export function resolveTemplatePath(importMetaUrl: string, templateName: string): string {
  const basePath = getTemplateBasePath(importMetaUrl);
  const resolvedPath = join(basePath, templateName);
  return validateTemplatePath(basePath, resolvedPath);
}
