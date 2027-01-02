import { promises as fs } from 'fs';
import * as fsSync from 'fs';

export type ReadFileOptions = Parameters<typeof fs.readFile>[1];
export type ReadFileSyncOptions = Parameters<typeof fsSync.readFileSync>[1];

export function readFile(
  filePath: Parameters<typeof fs.readFile>[0],
  options?: ReadFileOptions | string | null
): Promise<string | Uint8Array> {
  return fs.readFile(filePath, (options ?? null) as Parameters<typeof fs.readFile>[1]) as Promise<
    string | Uint8Array
  >;
}

export function readFileSync(
  filePath: Parameters<typeof fsSync.readFileSync>[0],
  options?: ReadFileSyncOptions | string | null
): string | Uint8Array {
  return fsSync.readFileSync(
    filePath,
    (options ?? null) as Parameters<typeof fsSync.readFileSync>[1]
  ) as string | Uint8Array;
}
