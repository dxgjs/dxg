import {
  describe,
  test,
  expect,
  vi,
  beforeEach,
  afterEach,
  afterAll,
} from "vitest";
import * as fs from "@dxgjs/fs";
import type { ProjectAwareness } from "@dxgjs/workspace";
import * as path from "path";
import * as os from "os";

import {
  getDatabaseGenerator,
  getFsMockStore,
  resetMocks,
  cleanupGlobals,
  makeInstaller,
  getFsMock,
  getSharedGetCliCommandMock,
} from "./test-setup";
import { render as realRender } from "@dxgjs/templates";

describe("Database Generator - Execution", () => {
  let originalCwd: string;
  let tempDir: string;
  let originalIsTTY: boolean;

  beforeEach(async () => {
    originalCwd = process.cwd();
    originalIsTTY = process.stdout.isTTY;
    try {
      vi.stubEnv("CI", "");
      Object.defineProperty(process.stdout, "isTTY", {
        value: true,
        writable: true,
        configurable: true,
      });
      tempDir = path.join(
        os.tmpdir(),
        `dxg-exec-test-${Date.now()}-${Math.random().toString(36).substring(2, 15)}`,
      );
      fs.mkdirSync(tempDir, { recursive: true });
      process.chdir(tempDir);
      resetMocks();
    } catch (e) {
      try {
        Object.defineProperty(process.stdout, "isTTY", {
          value: originalIsTTY,
          writable: true,
          configurable: true,
        });
        process.chdir(originalCwd);
        if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
      throw e;
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Object.defineProperty(process.stdout, "isTTY", {
      value: originalIsTTY,
      writable: true,
      configurable: true,
    });
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  afterAll(() => {
    cleanupGlobals();
  });

  test("should execute successfully with CLI answers for SQLite", async () => {
    // Create a package.json so that validation passes
    await fs.writeFile("package.json", '{"devDependencies":{}}', {
      encoding: "utf8",
    });

    const mockLogger = {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    };

    const templatesMock = {
      // Use the real renderer directly to avoid vi.fn wrapper overhead
      render: realRender,
    };

    const fsMock = getFsMock();
    const fsMockStore = getFsMockStore();
    const databaseGenerator = getDatabaseGenerator();
    const getCliCommand = getSharedGetCliCommandMock();

    // Ensure Next.js App Router structure exists for validateProjectContext
    fsMockStore._directories.add("app");
    // Add next dependency to package.json for validation
    await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
      encoding: "utf8",
    });

    const answers = {
      provider: "sqlite",
    };

    const context = {
      logger: mockLogger,
      fs: fsMock,
      templates: templatesMock,
      installer: makeInstaller(),
      awareness: {
        projectRoot: '.',
        workspaceRoot: '.',
        framework: {
          name: 'unknown' as const,
          detected: false
        },
        language: {
          name: 'javascript' as const,
          detected: true
        },
        packageManager: 'npm',
        styling: {
          name: 'none',
          detected: false,
          version: null,
          configFile: null
        },
        capabilities: {
          hasTests: false,
          hasLinting: false,
          hasFormatter: false,
          hasCI: false,
          hasDocker: false
        },
        packageJson: {
          name: 'test-project',
          version: '1.0.0',
          private: true
        }
      } as ProjectAwareness,
      dryRun: false,
      force: false,
    };

    await expect(
      databaseGenerator.run(answers, context),
    ).resolves.not.toThrow();

    // Verify that fs.pathExists was called for package.json
    expect(fs.pathExists).toHaveBeenCalledWith("package.json");

    // Verify that fs.readFile was called for package.json and the lib/prisma.ts template
    expect(fs.readFile).toHaveBeenCalledWith("package.json", {
      encoding: "utf8",
    });
    expect(fs.readFile).toHaveBeenCalledWith(
      expect.stringContaining("prisma-client-lib-sqlite.tmpl"),
      { encoding: "utf8" },
    );

    // Verify that fs.writeFile was called for the lib/prisma.ts file (DXG-owned)
    expect(fs.writeFile).toHaveBeenCalledWith(
      expect.stringContaining("lib/prisma.ts"),
      expect.any(String),
      "utf8",
    );

    // Verify that getCliCommand was called for dependency installation
    expect(getCliCommand).toHaveBeenCalled();

    // Verify that executeCommand was called for: dev dependencies install,
    // regular dependencies install, prisma init, prisma generate, and prisma db push —
    // 5 commands total through the installer seam + Prisma steps.
    expect(fs.executeCommand).toHaveBeenCalledTimes(5);

    // The summary is fully Clack-native: the generator flow must not emit
    // logger output into the interactive UX (no logger.debug from summary).
    expect(mockLogger.debug).not.toHaveBeenCalled();
  });

  test("should execute successfully with CLI answers for SQLite and custom helper path", async () => {
    // Create a package.json so that validation passes
    await fs.writeFile("package.json", '{"devDependencies":{}}', {
      encoding: "utf8",
    });

    const mockLogger = {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    };

    const templatesMock = {
      render: realRender,
    };

    const fsMock = getFsMock();
    const fsMockStore = getFsMockStore();
    const databaseGenerator = getDatabaseGenerator();
    const getCliCommand = getSharedGetCliCommandMock();

    const context = {
      logger: mockLogger,
      fs: fsMock,
      templates: templatesMock,
      installer: makeInstaller(),
      awareness: {
        projectRoot: '.',
        workspaceRoot: '.',
        framework: {
          name: 'unknown' as const,
          detected: false
        },
        language: {
          name: 'javascript' as const,
          detected: true
        },
        packageManager: 'npm',
        styling: {
          name: 'none',
          detected: false,
          version: null,
          configFile: null
        },
        capabilities: {
          hasTests: false,
          hasLinting: false,
          hasFormatter: false,
          hasCI: false,
          hasDocker: false
        },
        packageJson: {
          name: 'test-project',
          version: '1.0.0',
          private: true
        }
      } as ProjectAwareness,
      dryRun: false,
      force: false,
    };

    // Ensure Next.js App Router structure exists for validateProjectContext
    fsMockStore._directories.add("app");
    // Add next dependency to package.json for validation
    await fs.writeFile("package.json", '{"dependencies":{"next":"16.2.12"},"devDependencies":{}}', {
      encoding: "utf8",
    });

    const answers = {
      provider: "sqlite",
      helperPath: "lib2/prisma.ts",
    };

    await expect(
      databaseGenerator.run(answers, context),
    ).resolves.not.toThrow();

    // Verify that fs.pathExists was called for package.json
    expect(fs.pathExists).toHaveBeenCalledWith("package.json");

    // Verify that fs.readFile was called for package.json and the lib2/prisma.ts template
    expect(fs.readFile).toHaveBeenCalledWith("package.json", {
      encoding: "utf8",
    });
    expect(fs.readFile).toHaveBeenCalledWith(
      expect.stringContaining("prisma-client-lib-sqlite.tmpl"),
      { encoding: "utf8" },
    );

    // Verify that fs.writeFile was called for the lib2/prisma.ts file (DXG-owned)
    expect(fs.writeFile).toHaveBeenCalledWith(
      expect.stringContaining("lib2/prisma.ts"),
      expect.any(String),
      "utf8",
    );

    // Verify that getCliCommand was called for dependency installation
    expect(getCliCommand).toHaveBeenCalled();

    // Verify that executeCommand was called for: dev dependencies install,
    // regular dependencies install, prisma init, prisma generate, and prisma db push —
    // 5 commands total through the installer seam + Prisma steps.
    expect(fs.executeCommand).toHaveBeenCalledTimes(5);

    // The summary is fully Clack-native: the generator flow must not emit
    // logger output into the interactive UX (no logger.debug from summary).
    expect(mockLogger.debug).not.toHaveBeenCalled();
  });
});