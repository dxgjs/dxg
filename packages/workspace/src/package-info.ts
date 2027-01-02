import { readFile, pathExists } from '@dxgjs/fs';
import { join } from 'path';
import { PackageJson } from './types';

/**
 * Result of reading a package.json file.
 * - If the file exists and is valid, returns the parsed PackageJson.
 * - If the file doesn't exist, returns null.
 * - If the file exists but is invalid JSON, throws a ValidationError.
 */
export interface PackageJsonReadResult {
  packageJson: PackageJson | null;
  exists: boolean;
  path: string;
}

/**
 * Reads and parses the package.json file at the given directory.
 * Handles missing file gracefully by returning null instead of throwing.
 * @param projectRoot - Absolute path to the project directory.
 * @returns Promise resolving to the read result with packageJson (or null) and existence flag.
 */
export async function readProjectPackageJson(projectRoot: string): Promise<PackageJsonReadResult> {
  const packageJsonPath = join(projectRoot, 'package.json');
  const exists = await pathExists(packageJsonPath);

  if (!exists) {
    return {
      packageJson: null,
      exists: false,
      path: packageJsonPath,
    };
  }

  const packageJsonContentBuffer = await readFile(packageJsonPath, {
    encoding: 'utf8',
  });
  const packageJsonContent =
    typeof packageJsonContentBuffer === 'string'
      ? packageJsonContentBuffer
      : packageJsonContentBuffer.toString();

  let packageJson: PackageJson;
  try {
    packageJson = JSON.parse(packageJsonContent);
  } catch (e) {
    throw new Error(`Invalid JSON in package.json at ${packageJsonPath}: ${e}`, {
      cause: e,
    });
  }

  return {
    packageJson,
    exists: true,
    path: packageJsonPath,
  };
}

/**
 * Reads and parses the package.json file at the given directory.
 * Legacy function that throws on missing file - kept for backward compatibility
 * with callers that expect the old behavior.
 * @deprecated Use readProjectPackageJson instead for explicit missing-file handling.
 * @param projectRoot - Absolute path to the project directory.
 * @returns Promise resolving to the parsed package.json object.
 * @throws Error if package.json doesn't exist or is invalid JSON.
 */
export async function getPackageInfo(projectRoot: string): Promise<PackageJson> {
  const result = await readProjectPackageJson(projectRoot);
  if (!result.exists || result.packageJson === null) {
    throw new Error(`package.json not found at ${result.path}`);
  }
  return result.packageJson;
}
