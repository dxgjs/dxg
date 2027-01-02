import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from '@dxgjs/fs';
import * as path from 'path';
import * as os from 'os';

describe('@dxgjs/fs addPackageScripts', () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = path.join(
      os.tmpdir(),
      `dxg-fs-test-${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
    await fs.mkdir(tempDir, { recursive: true });
    process.chdir(tempDir);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('force overwrite replaces existing script command (M3)', async () => {
    const packageJson = {
      name: 'test',
      version: '1.0.0',
      scripts: { build: 'old-command' },
    };

    const result = await fs.addPackageScripts(
      packageJson,
      '.',
      false, // dryRun
      true, // force
      { readJson: fs.readJson, writeJson: fs.writeJson },
      { build: 'new-command' }
    );

    expect(result.added).toContain('build');
    expect(packageJson.scripts.build).toBe('new-command');
    expect(packageJson.scripts.build).not.toBe('old-command');
  });

  it('non-force keeps existing command without overwrite (M3 non-force)', async () => {
    const packageJson = {
      name: 'test',
      version: '1.0.0',
      scripts: { build: 'old-command' },
    };

    const result = await fs.addPackageScripts(
      packageJson,
      '.',
      false, // dryRun
      false, // force
      { readJson: fs.readJson, writeJson: fs.writeJson },
      { build: 'new-command' }
    );

    expect(result.conflicted[0].script).toBe('build');
    expect(packageJson.scripts.build).toBe('old-command');
    expect(packageJson.scripts.build).not.toBe('new-command');
  });
});
