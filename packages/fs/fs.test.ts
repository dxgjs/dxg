import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import {
  readFile,
  writeFile,
  stat,
  readdir,
  readFileSync,
  writeFileSync,
  statSync,
  readdirSync,
  pathExists,
  pathExistsSync,
  mkdir,
  mkdirSync,
  rm,
  rmSync,
  copyFile,
  copyFileSync,
  appendFile,
  appendFileSync,
  glob,
  globSync,
  readJson,
  executeCommand,
  writeFileAtomic,
  writeFileAtomicSync,
  writeSecureFileAtomic
} from './src/index';
import {
  join,
  dirname,
  resolve
} from './src/path';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEST_DIR = path.join(__dirname, '__fs_test__');

describe('FS Abstraction Layer', () => {
  beforeEach(async () => {
    // Clean up and create test directory
    if (fs.existsSync(TEST_DIR)) {
      fs.rmSync(TEST_DIR, { recursive: true, force: true });
    }
    fs.mkdirSync(TEST_DIR, { recursive: true });
  });

  afterEach(() => {
    // Clean up after tests
    if (fs.existsSync(TEST_DIR)) {
      fs.rmSync(TEST_DIR, { recursive: true, force: true });
    }
  });

  test('should write and read a file', async () => {
    const filePath = join(TEST_DIR, 'test.txt');
    const content = 'Hello, DXG FS!';

    await writeFile(filePath, content, { encoding: 'utf8' });
    const result = await readFile(filePath, { encoding: 'utf8' });

    expect(result).toBe(content);
  });

  test('should write and read a file synchronously', () => {
    const filePath = join(TEST_DIR, 'test-sync.txt');
    const content = 'Hello, DXG FS Sync!';

    writeFileSync(filePath, content, { encoding: 'utf8' });
    const result = readFileSync(filePath, { encoding: 'utf8' });

    expect(result).toBe(content);
  });

  test('should stat a file', async () => {
    const filePath = join(TEST_DIR, 'stat-test.txt');
    await writeFile(filePath, 'content', { encoding: 'utf8' });

    const stats = await stat(filePath);
    expect(stats.isFile()).toBe(true);
    expect(stats.size).toBeGreaterThan(0);
  });

  test('should stat a file synchronously', () => {
    const filePath = join(TEST_DIR, 'stat-test-sync.txt');
    writeFileSync(filePath, 'content', { encoding: 'utf8' });

    const stats = statSync(filePath);
    expect(stats.isFile()).toBe(true);
    expect(stats.size).toBeGreaterThan(0);
  });

  test('readJson parses a BOM-prefixed JSON file (Windows PowerShell writes BOMs)', async () => {
    // Node's utf8 decoding keeps the BOM; JSON.parse would throw
    // "Unexpected token". npm tolerates BOM'd package.json — DXG must too
    // (observed live: PowerShell 5.1 Out-File writes UTF-8 BOMs).
    const filePath = join(TEST_DIR, 'bom-package.json');
    fs.writeFileSync(filePath, '﻿{"name":"bom-project","private":true}', 'utf8');

    const parsed = await readJson<{ name: string; private: boolean }>(filePath);
    expect(parsed.name).toBe('bom-project');
    expect(parsed.private).toBe(true);
  });

  test('readJson parses a clean JSON file unchanged', async () => {
    const filePath = join(TEST_DIR, 'clean-package.json');
    fs.writeFileSync(filePath, '{"name":"clean-project"}', 'utf8');

    const parsed = await readJson<{ name: string }>(filePath);
    expect(parsed.name).toBe('clean-project');
  });

  test('should readdir a directory', async () => {
    const dirPath = join(TEST_DIR, 'subdir');
    fs.mkdirSync(dirPath, { recursive: true });

    await writeFile(join(dirPath, 'file1.txt'), 'content1', { encoding: 'utf8' });
    await writeFile(join(dirPath, 'file2.txt'), 'content2', { encoding: 'utf8' });

    const files = await readdir(dirPath);
    expect(files).toContain('file1.txt');
    expect(files).toContain('file2.txt');
    expect(files.length).toBe(2);
  });

  test('should readdir a directory synchronously', () => {
    const dirPath = join(TEST_DIR, 'subdir-sync');
    fs.mkdirSync(dirPath, { recursive: true });

    writeFileSync(join(dirPath, 'file1.txt'), 'content1', { encoding: 'utf8' });
    writeFileSync(join(dirPath, 'file2.txt'), 'content2', { encoding: 'utf8' });

    const files = readdirSync(dirPath);
    expect(files).toContain('file1.txt');
    expect(files).toContain('file2.txt');
    expect(files.length).toBe(2);
  });

  test('should handle path utilities correctly', () => {
    // Use the FS package's path utilities (which are just re-exports of node:path)
    // and compare with Node.js path module's output for the same input.
    expect(join('/a/b', 'c')).toBe(path.join('/a/b', 'c'));
    expect(dirname('/a/b/c')).toBe(path.dirname('/a/b/c'));
    expect(resolve('/a/b', '../c')).toBe(path.resolve('/a/b', '../c'));
  });

  test('should create directory async', async () => {
    const dirPath = join(TEST_DIR, 'new-dir');
    await mkdir(dirPath, { recursive: true });
    const exists = await pathExists(dirPath);
    expect(exists).toBe(true);

    // Verify it's a directory
    const stats = await stat(dirPath);
    expect(stats.isDirectory()).toBe(true);
  });

  test('should create directory sync', () => {
    const dirPath = join(TEST_DIR, 'new-dir-sync');
    mkdirSync(dirPath, { recursive: true });
    const exists = pathExistsSync(dirPath);
    expect(exists).toBe(true);

    // Verify it's a directory
    const stats = statSync(dirPath);
    expect(stats.isDirectory()).toBe(true);
  });

  test('should remove file async', async () => {
    const filePath = join(TEST_DIR, 'to-remove.txt');
    await writeFile(filePath, 'content', { encoding: 'utf8' });
    let exists = await pathExists(filePath);
    expect(exists).toBe(true);

    await rm(filePath);
    exists = await pathExists(filePath);
    expect(exists).toBe(false);
  });

  test('should remove file sync', () => {
    const filePath = join(TEST_DIR, 'to-remove-sync.txt');
    writeFileSync(filePath, 'content', { encoding: 'utf8' });
    let exists = pathExistsSync(filePath);
    expect(exists).toBe(true);

    rmSync(filePath);
    exists = pathExistsSync(filePath);
    expect(exists).toBe(false);
  });

  test('should copy file async', async () => {
    const srcPath = join(TEST_DIR, 'source.txt');
    const destPath = join(TEST_DIR, 'destination.txt');
    const content = 'Hello, copy!';

    await writeFile(srcPath, content, { encoding: 'utf8' });
    await copyFile(srcPath, destPath);

    const srcContent = await readFile(srcPath, { encoding: 'utf8' });
    const destContent = await readFile(destPath, { encoding: 'utf8' });
    expect(srcContent).toBe(content);
    expect(destContent).toBe(content);
  });

  test('should copy file sync', () => {
    const srcPath = join(TEST_DIR, 'source-sync.txt');
    const destPath = join(TEST_DIR, 'destination-sync.txt');
    const content = 'Hello, copy sync!';

    writeFileSync(srcPath, content, { encoding: 'utf8' });
    copyFileSync(srcPath, destPath);

    const srcContent = readFileSync(srcPath, { encoding: 'utf8' });
    const destContent = readFileSync(destPath, { encoding: 'utf8' });
    expect(srcContent).toBe(content);
    expect(destContent).toBe(content);
  });

  test('should append to file async', async () => {
    const filePath = join(TEST_DIR, 'append-test.txt');
    const initialContent = 'Initial content\n';
    const appendedContent = 'Appended content';
    const expectedContent = initialContent + appendedContent;

    await writeFile(filePath, initialContent, { encoding: 'utf8' });
    await appendFile(filePath, appendedContent, { encoding: 'utf8' });

    const result = await readFile(filePath, { encoding: 'utf8' });
    expect(result).toBe(expectedContent);
  });

  test('should append to file sync', () => {
    const filePath = join(TEST_DIR, 'append-test-sync.txt');
    const initialContent = 'Initial content\n';
    const appendedContent = 'Appended content sync';
    const expectedContent = initialContent + appendedContent;

    writeFileSync(filePath, initialContent, { encoding: 'utf8' });
    appendFileSync(filePath, appendedContent, { encoding: 'utf8' });

    const result = readFileSync(filePath, { encoding: 'utf8' });
    expect(result).toBe(expectedContent);
  });

  test('should create nested directories async', async () => {
    const dirPath = join(TEST_DIR, 'nested', 'deep', 'directory');
    await mkdir(dirPath, { recursive: true });
    const exists = await pathExists(dirPath);
    expect(exists).toBe(true);
  });

  test('should create nested directories sync', () => {
    const dirPath = join(TEST_DIR, 'nested-sync', 'deep-sync', 'directory-sync');
    mkdirSync(dirPath, { recursive: true });
    const exists = pathExistsSync(dirPath);
    expect(exists).toBe(true);
  });

  test('should glob files async', async () => {
    // Create test files
    await writeFile(join(TEST_DIR, 'test1.txt'), 'content1', { encoding: 'utf8' });
    await writeFile(join(TEST_DIR, 'test2.txt'), 'content2', { encoding: 'utf8' });
    await writeFile(join(TEST_DIR, 'other.js'), 'console.log("hello");', { encoding: 'utf8' });

    // Create subdirectory with files
    await mkdir(join(TEST_DIR, 'subdir'), { recursive: true });
    await writeFile(join(TEST_DIR, 'subdir', 'test3.txt'), 'content3', { encoding: 'utf8' });

    // Test glob pattern for txt files
    const txtFiles = await glob('*.txt', { cwd: TEST_DIR });
    expect(txtFiles).toHaveLength(2);
    expect(txtFiles.map(f => path.basename(f))).toContain('test1.txt');
    expect(txtFiles.map(f => path.basename(f))).toContain('test2.txt');

    // Test glob pattern for all files in subdir
    const subdirFiles = await glob('subdir/*.txt', { cwd: TEST_DIR });
    expect(subdirFiles).toHaveLength(1);
    expect(subdirFiles[0]).toMatch(/subdir[\\/]test3\.txt$/);

    // Test glob with array of patterns
    const jsAndTxtFiles = await glob(['*.txt', '*.js'], { cwd: TEST_DIR });
    expect(jsAndTxtFiles).toHaveLength(3); // 2 txt + 1 js

    // Test glob with no matches
    const noMatches = await glob('*.nonexistent', { cwd: TEST_DIR });
    expect(noMatches).toHaveLength(0);
  });

  test('should glob files synchronously', () => {
    // Create test files
    writeFileSync(join(TEST_DIR, 'test1.txt'), 'content1', { encoding: 'utf8' });
    writeFileSync(join(TEST_DIR, 'test2.txt'), 'content2', { encoding: 'utf8' });
    writeFileSync(join(TEST_DIR, 'other.js'), 'console.log("hello");', { encoding: 'utf8' });

    // Create subdirectory with files
    mkdirSync(join(TEST_DIR, 'subdir'), { recursive: true });
    writeFileSync(join(TEST_DIR, 'subdir', 'test3.txt'), 'content3', { encoding: 'utf8' });

    // Test glob pattern for txt files
    const txtFiles = globSync('*.txt', { cwd: TEST_DIR });
    expect(txtFiles).toHaveLength(2);
    expect(txtFiles.map(f => path.basename(f))).toContain('test1.txt');
    expect(txtFiles.map(f => path.basename(f))).toContain('test2.txt');

    // Test glob pattern for all files in subdir
    const subdirFiles = globSync('subdir/*.txt', { cwd: TEST_DIR });
    expect(subdirFiles).toHaveLength(1);
    expect(subdirFiles[0]).toMatch(/subdir[\\/]test3\.txt$/);

    // Test glob with array of patterns
    const jsAndTxtFiles = globSync(['*.txt', '*.js'], { cwd: TEST_DIR });
    expect(jsAndTxtFiles).toHaveLength(3); // 2 txt + 1 js

    // Test glob with no matches
    const noMatches = globSync('*.nonexistent', { cwd: TEST_DIR });
    expect(noMatches).toHaveLength(0);
  });

  test('should glob with options', async () => {
    // Create test files
    await writeFile(join(TEST_DIR, 'test.txt'), 'content', { encoding: 'utf8' });
    await writeFile(join(TEST_DIR, '.hidden'), 'hidden content', { encoding: 'utf8' });

    // By default, dot files should not be matched
    let files = await glob('*', { cwd: TEST_DIR });
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/test\.txt$/);

    // With dot: true, dot files should be matched
    files = await glob('*', { cwd: TEST_DIR, dot: true });
    expect(files).toHaveLength(2);
    expect(files.map(f => path.basename(f))).toContain('test.txt');
    expect(files.map(f => path.basename(f))).toContain('.hidden');
  });
});

// executeCommand regression coverage (idempotence audit, 2026-10-10,
// %TEMP%\dxg-database-idempotence-audit): the former passthrough had no
// timeout at all, so a wedged child left the CLI pending indefinitely
// (protocol.md R10: readline holding the shared NT stdin handle, 0-CPU
// freeze), and execa's plain kill orphaned the pnpm/prisma grandchildren
// on Windows. The wrapper now enforces a default bound and tree-kills on
// timeout. These tests pin that contract using node itself — fast and
// offline, no dlx involved.
describe('executeCommand', () => {
  test('runs a fast command and resolves with its stdout', async () => {
    const result = await executeCommand(process.execPath, ['-e', "console.log('exec-ok')"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('exec-ok');
  });

  test('rejects with timedOut when an explicit short timeout is hit', async () => {
    const startedAt = Date.now();
    // A child that would stay alive for a minute, bounded to half a second.
    const rejection = executeCommand(
      process.execPath,
      ['-e', 'setTimeout(() => {}, 60_000)'],
      { timeout: 500 }
    );

    const error = await rejection.then(
      () => {
        throw new Error('expected the command to time out, but it resolved');
      },
      (error: unknown) => error as { timedOut?: boolean; message?: string }
    );

    expect(error.timedOut).toBe(true);
    expect(error.message).toMatch(/timed out after 500 milliseconds/i);
    // Rejected at the bound, not after the child's own lifetime.
    expect(Date.now() - startedAt).toBeLessThan(10_000);
  });

  test('timeout: 0 is forwarded as-is (opt-out of the default bound)', async () => {
    // execa treats 0 as "no limit"; the wrapper uses ?? so a legitimate 0
    // is not replaced by the 10-minute default. Lifting the bound for real
    // cannot be asserted without a >10-minute test, so this only proves the
    // option survives the wrapper and the command still runs.
    const result = await executeCommand(process.execPath, ['-e', "console.log('opt-out-ok')"], { timeout: 0 });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('opt-out-ok');
  });
});

describe('Atomic writes', () => {
  beforeEach(async () => {
    if (fs.existsSync(TEST_DIR)) {
      fs.rmSync(TEST_DIR, { recursive: true, force: true });
    }
    fs.mkdirSync(TEST_DIR, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(TEST_DIR)) {
      fs.rmSync(TEST_DIR, { recursive: true, force: true });
    }
  });

  test('writeFileAtomic writes file atomically', async () => {
    const filePath = join(TEST_DIR, 'atomic.txt');
    const content = 'Atomic write test';

    await writeFileAtomic(filePath, content, { encoding: 'utf8' });
    const result = await readFile(filePath, { encoding: 'utf8' });

    expect(result).toBe(content);
  });

  test('writeFileAtomicSync writes file atomically', () => {
    const filePath = join(TEST_DIR, 'atomic-sync.txt');
    const content = 'Atomic sync write test';

    writeFileAtomicSync(filePath, content, { encoding: 'utf8' });
    const result = readFileSync(filePath, { encoding: 'utf8' });

    expect(result).toBe(content);
  });

  test('writeSecureFileAtomic writes file with 0o600 permissions', async () => {
    const filePath = join(TEST_DIR, 'secure-atomic.txt');
    const content = 'Secure atomic write test';

    await writeSecureFileAtomic(filePath, content);
    const result = await readFile(filePath, { encoding: 'utf8' });

    expect(result).toBe(content);

    // Check permissions on non-Windows
    if (process.platform !== 'win32') {
      const stats = await stat(filePath);
      const mode = stats.mode & 0o777;
      expect(mode).toBe(0o600);
    }
  });

  test('writeFileAtomic does not leave partial file on error', async () => {
    const filePath = join(TEST_DIR, 'partial.txt');
    const tempDir = join(TEST_DIR, 'readonly');
    fs.mkdirSync(tempDir, { recursive: true });

    // Make directory read-only to force write error
    if (process.platform !== 'win32') {
      fs.chmodSync(tempDir, 0o444);

      const targetPath = join(tempDir, 'target.txt');
      await expect(writeFileAtomic(targetPath, 'content', { encoding: 'utf8' })).rejects.toThrow();

      // Clean up read-only dir
      fs.chmodSync(tempDir, 0o755);

      // Verify no temp file was left behind
      const files = await readdir(tempDir);
      expect(files.length).toBe(0);
    }
  });
});