import { vi } from 'vitest';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';

// Global mock for @dxgjs/fs - must be set up before any modules import it
const mockFs = {
  pathExists: vi.fn(async (p: string) => fsSync.existsSync(p)),
  readFile: vi.fn(async (p: string, options?: { encoding?: string }) => {
    const result = fsSync.readFileSync(p, options?.encoding ?? 'utf-8');
    return typeof result === 'string' ? result : new TextDecoder().decode(result);
  }),
  writeFile: vi.fn(async (p: string, content: string, options?: { encoding?: string }) => {
    fsSync.writeFileSync(p, content, options?.encoding ?? 'utf-8');
  }),
  readJson: vi.fn(async (p: string) => JSON.parse(fsSync.readFileSync(p, 'utf-8'))),
  writeJson: vi.fn(async (p: string, obj: unknown) =>
    fsSync.writeFileSync(p, JSON.stringify(obj, null, 2))
  ),
  mkdir: vi.fn(async (p: string) => fsSync.mkdirSync(p, { recursive: true })),
  defaultReadFile: vi.fn(async (p: string, options?: { encoding?: string }) => {
    const result = fsSync.readFileSync(p, options?.encoding ?? 'utf-8');
    return typeof result === 'string' ? result : new TextDecoder().decode(result);
  }),
  defaultWriteFile: vi.fn(async (p: string, content: string, options?: { encoding?: string }) => {
    fsSync.writeFileSync(p, content, options?.encoding ?? 'utf-8');
  }),
  defaultPathExists: vi.fn(async (p: string) => fsSync.existsSync(p)),
};

vi.mock('@dxgjs/fs', () => ({
  ...mockFs,
  pathExists: mockFs.pathExists,
  readFile: mockFs.readFile,
  writeFile: mockFs.writeFile,
  readJson: mockFs.readJson,
  writeJson: mockFs.writeJson,
  mkdir: mockFs.mkdir,
  defaultReadFile: mockFs.defaultReadFile,
  defaultWriteFile: mockFs.defaultWriteFile,
  defaultPathExists: mockFs.defaultPathExists,
}));

// Make mockFs available globally for tests
globalThis.__MOCK_FS__ = mockFs;
