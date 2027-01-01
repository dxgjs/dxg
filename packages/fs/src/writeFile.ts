import { promises as fs } from 'fs';
import * as fsSync from 'fs';
import { join, dirname, basename } from 'node:path';
import { randomBytes } from 'node:crypto';

export type WriteFileOptions = Parameters<typeof fs.writeFile>[2];
export type WriteFileSyncOptions = Parameters<typeof fsSync.writeFileSync>[2];

export function writeFile(
  filePath: Parameters<typeof fs.writeFile>[0],
  data: Parameters<typeof fs.writeFile>[1],
  options?: WriteFileOptions
): ReturnType<typeof fs.writeFile> {
  return fs.writeFile(filePath, data, options);
}

export function writeFileSync(
  filePath: Parameters<typeof fsSync.writeFileSync>[0],
  data: Parameters<typeof fsSync.writeFileSync>[1],
  options?: Parameters<typeof fsSync.writeFileSync>[2]
): ReturnType<typeof fsSync.writeFileSync> {
  return fsSync.writeFileSync(filePath, data, options);
}

/**
 * Generates a temporary file path in the same directory as the target file.
 * Uses a random suffix to avoid collisions.
 */
function getTempFilePath(filePath: string): string {
  const dir = dirname(filePath);
  const base = basename(filePath);
  const random = randomBytes(8).toString('hex');
  return join(dir, `${base}.tmp.${random}`);
}

/**
 * Writes a file atomically by writing to a temporary file first,
 * then renaming it to the target path. This prevents partial writes
 * and ensures the target file is either fully written or unchanged.
 *
 * @param filePath - Absolute path to the file to write.
 * @param data - Data to write.
 * @param options - Optional write options (encoding, flag, etc.)
 * @returns Promise that resolves when the file is written atomically.
 */
export async function writeFileAtomic(
  filePath: string,
  data: string | Uint8Array,
  options?: WriteFileOptions
): Promise<void> {
  const tempPath = getTempFilePath(filePath);

  try {
    // Write to temporary file
    await fs.writeFile(tempPath, data, options);

    // Atomically rename temp file to target (POSIX rename is atomic)
    await fs.rename(tempPath, filePath);
  } catch (error) {
    // Clean up temp file on error
    try {
      await fs.unlink(tempPath);
    } catch {
      // Ignore cleanup errors
    }
    throw error;
  }
}

/**
 * Synchronous version of writeFileAtomic.
 * Note: On Windows, rename is not fully atomic for existing files.
 * Use the async version for stronger guarantees.
 */
export function writeFileAtomicSync(
  filePath: string,
  data: string | Uint8Array,
  options?: WriteFileSyncOptions
): void {
  const tempPath = getTempFilePath(filePath);

  try {
    fsSync.writeFileSync(tempPath, data, options);
    fsSync.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      fsSync.unlinkSync(tempPath);
    } catch {
      // Ignore cleanup errors
    }
    throw error;
  }
}

/**
 * Writes a file atomically with restricted permissions (0o600).
 * Combines atomic write with secure file permissions for sensitive files.
 *
 * @param filePath - Absolute path to the file to write.
 * @param content - Content to write to the file.
 * @returns Promise that resolves when the file is written atomically with 0o600 permissions.
 */
export async function writeSecureFileAtomic(
  filePath: string,
  content: string,
): Promise<void> {
  const tempPath = getTempFilePath(filePath);

  try {
    // Write to temporary file with restricted permissions
    const fd = await fs.open(tempPath, "w", 0o600);
    try {
      await fd.writeFile(content, "utf8");
    } finally {
      await fd.close();
    }

    // Atomically rename temp file to target
    await fs.rename(tempPath, filePath);

    // Ensure permissions on the final file (rename preserves permissions on POSIX)
    if (process.platform !== "win32") {
      await fs.chmod(filePath, 0o600);
    }
  } catch (error) {
    // Clean up temp file on error
    try {
      await fs.unlink(tempPath);
    } catch {
      // Ignore cleanup errors
    }
    throw error;
  }
}