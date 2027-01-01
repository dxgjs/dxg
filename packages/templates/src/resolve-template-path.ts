/**
 * @dxgjs/templates/resolve-template-path — Caller-based template path resolution
 *
 * This module provides a caller-based approach to template path resolution.
 * The caller provides its own import.meta.url, and the helper computes the
 * templates directory relative to that location. This works identically in
 * both source (development) and bundled (dist) contexts.
 */

import { dirname, join, normalize, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { realpathSync } from "node:fs";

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
 * Prevents path traversal attacks (e.g., "../../etc/passwd") and symlink bypasses.
 * Uses realpathSync to resolve symlinks before comparison.
 *
 * @param basePath - The base templates directory (must exist)
 * @param resolvedPath - The resolved absolute path to validate
 * @returns The validated resolved path
 * @throws Error if the resolved path escapes the base directory or paths don't exist
 */
function validateTemplatePath(basePath: string, resolvedPath: string): string {
  // Resolve symlinks for base path (must exist)
  let realBase: string;
  try {
    realBase = realpathSync(basePath);
  } catch {
    throw new Error(`Base templates directory does not exist: "${basePath}"`);
  }

  // First, check for path traversal using normalized paths (before realpathSync)
  // This catches traversal attempts even for non-existent files
  const normalizedBase = normalize(resolve(basePath));
  const normalizedResolved = normalize(resolve(resolvedPath));

  // Quick traversal check using relative path logic
  const baseParts = normalizedBase.split(/[\\/]/).filter((p) => p.length > 0);
  const resolvedParts = normalizedResolved.split(/[\\/]/).filter((p) => p.length > 0);

  let commonLength = 0;
  const minLength = Math.min(baseParts.length, resolvedParts.length);
  for (let i = 0; i < minLength; i++) {
    if (baseParts[i].toLowerCase() === resolvedParts[i].toLowerCase()) {
      commonLength++;
    } else {
      break;
    }
  }

  // If the resolved path goes above the base path (has .. components after common prefix)
  if (commonLength < baseParts.length) {
    // The resolved path diverges before the base path ends - traversal attempt
    throw new Error(
      `Template path traversal detected: "${resolvedPath}" escapes base directory "${basePath}"`
    );
  }

  // Now verify the template file actually exists (resolves symlinks)
  let realResolved: string;
  try {
    realResolved = realpathSync(resolvedPath);
  } catch {
    throw new Error(`Template file does not exist: "${resolvedPath}"`);
  }

  // Final symlink-safe check: ensure real resolved path is within real base path
  const sep = require("node:path").sep;
  if (!realResolved.startsWith(realBase + sep) && realResolved !== realBase) {
    throw new Error(
      `Template path traversal detected (symlink): "${resolvedPath}" escapes base directory "${basePath}"`
    );
  }

  return resolvedPath;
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
