/**
 * Template path resolution for generators package.
 *
 * This module provides the correct template base paths for both source (development)
 * and dist (bundled) contexts. In the bundled context, each generator has its own
 * entry point (dist/generators/<name>/index.js), and templates are at
 * dist/generators/<name>/templates/.
 */

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Returns the absolute path to the templates directory for a given generator.
 * Works in both source and dist contexts.
 */
function getGeneratorTemplatesPath(importMetaUrl: string, generatorName: "database" | "auth"): string {
  const currentFile = fileURLToPath(importMetaUrl);
  const dir = dirname(currentFile);

  // In dist: entry point is at packages/generators/dist/generators/<name>/index.js
  // Templates are at packages/generators/dist/generators/<name>/templates/
  // The dir will be .../dist/generators/<name>
  if (dir.includes("/dist/") || dir.includes("\\dist\\")) {
    // We're already in the generator's dist directory, just add templates/
    return join(dir, "templates");
  }

  // In source: files are at packages/generators/src/generators/<name>/...
  // Templates are at packages/generators/src/generators/<name>/templates/
  if (dir.includes("/src/") || dir.includes("\\src\\")) {
    // Go up from src/generators/<name>/ to src/generators/ then to package root
    // dir = packages/generators/src/generators/<name>
    // dirname(dir) = packages/generators/src/generators
    // dirname(dirname(dir)) = packages/generators/src
    // dirname(dirname(dirname(dir))) = packages/generators (package root)
    const packageRoot = dirname(dirname(dirname(dir)));
    return join(packageRoot, "src", "generators", generatorName, "templates");
  }

  // Fallback: assume we're in the package root
  return join(dir, "generators", generatorName, "templates");
}

/**
 * Gets the database generator templates directory path.
 */
export function getDatabaseTemplateBasePath(importMetaUrl: string): string {
  return getGeneratorTemplatesPath(importMetaUrl, "database");
}

/**
 * Gets the auth generator templates directory path.
 */
export function getAuthTemplateBasePath(importMetaUrl: string): string {
  return getGeneratorTemplatesPath(importMetaUrl, "auth");
}
