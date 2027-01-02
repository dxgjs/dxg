import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as os from "node:os";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";
import { execFileSync } from "node:child_process";

// Test script execution
const SCRIPT_PATH = path.join(__dirname, "../../scripts/create-package.sh");
const TEMPLATE_DIR = path.join(__dirname, "../../.claude/templates/package");

describe("create-package.sh", () => {
  let originalCwd: string;
  let tempDir: string;
  let scriptPath: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "dxg-create-pkg-"));
    process.chdir(tempDir);

    // Copy template directory to temp location
    await fs.cp(TEMPLATE_DIR, path.join(tempDir, ".claude/templates/package"), {
      recursive: true,
    });

    // Copy script to temp location
    scriptPath = path.join(tempDir, "create-package.sh");
    await fs.cp(SCRIPT_PATH, scriptPath);
    await fs.chmod(scriptPath, 0o755);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  function runScript(args: string[]): {
    stdout: string;
    stderr: string;
    exitCode: number;
  } {
    try {
      const stdout = execFileSync("bash", [scriptPath, ...args], {
        cwd: tempDir,
        encoding: "utf-8",
        stdio: "pipe",
      });
      return { stdout, stderr: "", exitCode: 0 };
    } catch (error: any) {
      return {
        stdout: error.stdout?.toString() || "",
        stderr: error.stderr?.toString() || error.message,
        exitCode: error.status || 1,
      };
    }
  }

  describe("Basic functionality", () => {
    it("should create a new package with valid name and description", () => {
      const result = runScript(["my-package", "My awesome package"]);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(
        "Package @dxgjs/my-package created successfully!",
      );
    });

    it("should create package directory structure", () => {
      runScript(["test-pkg", "Test package"]);

      const pkgDir = path.join(tempDir, "packages/test-pkg");
      expect(fsSync.existsSync(pkgDir)).toBe(true);
      expect(fsSync.existsSync(path.join(pkgDir, "src"))).toBe(true);
    });

    it("should create all template files with placeholders replaced", () => {
      runScript(["demo-pkg", "Demo package description"]);

      const pkgDir = path.join(tempDir, "packages/demo-pkg");
      const files = [
        "package.json",
        "tsconfig.json",
        "tsup.config.ts",
        "eslint.config.mjs",
        "CHANGELOG.md",
      ];

      for (const file of files) {
        const filePath = path.join(pkgDir, file);
        expect(fsSync.existsSync(filePath)).toBe(true);

        const content = fsSync.readFileSync(filePath, "utf-8");
        expect(content).not.toContain("{{name}}");
        expect(content).not.toContain("{{description}}");
        expect(content).toContain("demo-pkg");
        expect(content).toContain("Demo package description");
      }
    });

    it("should create src/index.ts with correct exports", () => {
      runScript(["index-pkg", "Index package"]);

      const indexPath = path.join(tempDir, "packages/index-pkg/src/index.ts");
      expect(fsSync.existsSync(indexPath)).toBe(true);

      const content = fsSync.readFileSync(indexPath, "utf-8");
      expect(content).toContain("@dxgjs/index-pkg");
      expect(content).toContain("Index package");
      expect(content).toContain("export { } from './main';");
    });
  });

  describe("Error handling", () => {
    it("should fail when package name is missing", () => {
      const result = runScript([""]);

      expect(result.exitCode).not.toBe(0);
      expect(result.stderr + result.stdout).toContain("Usage:");
    });

    it("should fail when description is missing", () => {
      const result = runScript(["pkg-name"]);

      expect(result.exitCode).not.toBe(0);
      expect(result.stderr + result.stdout).toContain("Usage:");
    });

    it("should fail when package already exists", () => {
      runScript(["existing-pkg", "First creation"]);
      const result = runScript(["existing-pkg", "Second creation"]);

      expect(result.exitCode).not.toBe(0);
      expect(result.stderr + result.stdout).toContain("already exists");
    });

    it("should fail when template directory is missing", async () => {
      // Remove template dir
      await fs.rm(path.join(tempDir, ".claude/templates/package"), {
        recursive: true,
      });

      const result = runScript(["new-pkg", "New package"]);

      expect(result.exitCode).not.toBe(0);
      expect(result.stderr + result.stdout).toContain("Template directory");
      expect(result.stderr + result.stdout).toContain("not found");
    });
  });

  describe("Package content validation", () => {
    it("should generate valid package.json with correct fields", () => {
      runScript(["valid-pkg", "Valid package"]);

      const pkgPath = path.join(tempDir, "packages/valid-pkg/package.json");
      const pkg = JSON.parse(fsSync.readFileSync(pkgPath, "utf-8"));

      expect(pkg.name).toBe("@dxgjs/valid-pkg");
      expect(pkg.description).toBe("Valid package");
      expect(pkg.type).toBe("module");
      expect(pkg.main).toBe("./dist/index.js");
      expect(pkg.types).toBe("./dist/index.d.ts");
      expect(pkg.exports).toBeDefined();
      expect(pkg.exports["."].types).toBe("./dist/index.d.ts");
      expect(pkg.exports["."].import).toBe("./dist/index.js");
      expect(pkg.engines.node).toBe(">=22.18");
      expect(pkg.publishConfig.access).toBe("public");
    });

    it("should include required dependencies in package.json", () => {
      runScript(["deps-pkg", "Deps package"]);

      const pkgPath = path.join(tempDir, "packages/deps-pkg/package.json");
      const pkg = JSON.parse(fsSync.readFileSync(pkgPath, "utf-8"));

      expect(pkg.devDependencies).toBeDefined();
      expect(pkg.devDependencies["@dxgjs/eslint-config"]).toBe("workspace:*");
      expect(pkg.devDependencies["@dxgjs/typescript-config"]).toBe(
        "workspace:*",
      );
      expect(pkg.devDependencies.typescript).toBeDefined();
      expect(pkg.devDependencies.vitest).toBeDefined();
      expect(pkg.devDependencies.tsup).toBeDefined();
      expect(pkg.devDependencies.eslint).toBeDefined();

      expect(pkg.dependencies).toBeDefined();
      expect(pkg.dependencies["@dxgjs/prompts"]).toBe("workspace:*");
      expect(pkg.dependencies["@dxgjs/errors"]).toBe("workspace:*");
    });

    it("should generate valid tsconfig.json", () => {
      runScript(["tsconfig-pkg", "Tsconfig package"]);

      const tsconfigPath = path.join(
        tempDir,
        "packages/tsconfig-pkg/tsconfig.json",
      );
      const tsconfig = JSON.parse(fsSync.readFileSync(tsconfigPath, "utf-8"));

      expect(tsconfig.extends).toBe("@dxgjs/typescript-config/base.json");
      expect(tsconfig.compilerOptions).toBeDefined();
      expect(tsconfig.compilerOptions.outDir).toBe("dist");
      expect(tsconfig.compilerOptions.rootDir).toBe("src");
      expect(tsconfig.include).toContain("src/**/*");
    });

    it("should generate valid tsup.config.ts", () => {
      runScript(["tsup-pkg", "Tsup package"]);

      const tsupPath = path.join(tempDir, "packages/tsup-pkg/tsup.config.ts");
      const content = fsSync.readFileSync(tsupPath, "utf-8");

      expect(content).toContain("defineConfig");
      expect(content).toContain("entry: ['src/index.ts']");
      expect(content).toContain("format: ['esm']");
      expect(content).toContain("dts: true");
      expect(content).toContain("clean: true");
    });

    it("should generate valid eslint.config.mjs", () => {
      runScript(["eslint-pkg", "Eslint package"]);

      const eslintPath = path.join(
        tempDir,
        "packages/eslint-pkg/eslint.config.mjs",
      );
      const content = fsSync.readFileSync(eslintPath, "utf-8");

      expect(content).toContain("@dxgjs/eslint-config");
      expect(content).toContain("export default");
    });

    it("should generate valid CHANGELOG.md", () => {
      runScript(["changelog-pkg", "Changelog package"]);

      const changelogPath = path.join(
        tempDir,
        "packages/changelog-pkg/CHANGELOG.md",
      );
      const content = fsSync.readFileSync(changelogPath, "utf-8");

      expect(content).toContain("# Changelog");
      expect(content).toContain("## [Unreleased]");
    });
  });

  describe("Script execution details", () => {
    it("should output creation steps", () => {
      const result = runScript(["verbose-pkg", "Verbose package"]);

      expect(result.stdout).toContain("Creating package: @dxgjs/verbose-pkg");
      expect(result.stdout).toContain("Description: Verbose package");
      expect(result.stdout).toContain(
        "Created: packages/verbose-pkg/package.json",
      );
      expect(result.stdout).toContain(
        "Created: packages/verbose-pkg/tsconfig.json",
      );
      expect(result.stdout).toContain(
        "Created: packages/verbose-pkg/src/index.ts",
      );
      expect(result.stdout).toContain("Next steps:");
    });

    it("should handle special characters in description", () => {
      const result = runScript([
        "special-pkg",
        "Package with 'quotes' and \"double quotes\"",
      ]);

      expect(result.exitCode).toBe(0);

      const pkgPath = path.join(tempDir, "packages/special-pkg/package.json");
      const pkg = JSON.parse(fsSync.readFileSync(pkgPath, "utf-8"));

      expect(pkg.description).toBe(
        "Package with 'quotes' and \"double quotes\"",
      );
    });

    it("should handle package names with hyphens", () => {
      const result = runScript(["my-awesome-package", "My awesome package"]);

      expect(result.exitCode).toBe(0);

      const pkgDir = path.join(tempDir, "packages/my-awesome-package");
      expect(fsSync.existsSync(pkgDir)).toBe(true);

      const pkgPath = path.join(pkgDir, "package.json");
      const pkg = JSON.parse(fsSync.readFileSync(pkgPath, "utf-8"));
      expect(pkg.name).toBe("@dxgjs/my-awesome-package");
    });

    it("should handle package names with numbers", () => {
      const result = runScript(["package123", "Package 123"]);

      expect(result.exitCode).toBe(0);

      const pkgDir = path.join(tempDir, "packages/package123");
      expect(fsSync.existsSync(pkgDir)).toBe(true);
    });
  });

  describe("Idempotence and cleanup", () => {
    it("should not leave partial files on failure", () => {
      // Create a package first
      runScript(["partial-pkg", "Partial package"]);

      // Remove template dir to cause failure on second run
      fsSync.rmSync(path.join(tempDir, ".claude/templates/package"), {
        recursive: true,
      });

      // Try to create another package (should fail)
      const result = runScript(["another-pkg", "Another package"]);

      expect(result.exitCode).not.toBe(0);

      // First package should still exist intact
      const firstPkgPath = path.join(
        tempDir,
        "packages/partial-pkg/package.json",
      );
      expect(fsSync.existsSync(firstPkgPath)).toBe(true);

      const pkg = JSON.parse(fsSync.readFileSync(firstPkgPath, "utf-8"));
      expect(pkg.name).toBe("@dxgjs/partial-pkg");
    });
  });
});
