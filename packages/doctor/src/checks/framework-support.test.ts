import { describe, test, expect, vi, beforeEach } from "vitest";
import { checkFrameworkSupport } from "./project";
import type { DoctorContext } from "../index";
import type { FrameworkInfo } from "@dxgjs/workspace";
import type { TemplateRenderer } from "../types";
import * as fs from "fs/promises";
import * as path from "path";
import { tmpdir } from "os";

function makeContext(
  cwd: string,
  framework: FrameworkInfo
): DoctorContext {
  return {
    cwd,
    packageJson: { name: "test", private: true },
    packageJsonMissing: false,
    awareness: {
      projectRoot: cwd,
      workspaceRoot: cwd,
      framework,
      language: { name: "typescript", detected: false },
      packageManager: "npm",
      styling: { name: "", detected: false, version: null, configFile: null },
      capabilities: {
        hasTests: false,
        hasLinting: false,
        hasFormatter: false,
        hasCI: false,
        hasDocker: false,
      },
      packageJson: { name: "test", private: true },
    },
    fs: {
      readFile: vi.fn(),
      readFileSync: vi.fn(),
      writeFile: vi.fn(),
      writeFileSync: vi.fn(),
      readJson: vi.fn(),
      writeJson: vi.fn(),
      writeSecureFile: vi.fn(),
      pathExists: vi.fn(),
      pathExistsSync: vi.fn(),
      stat: vi.fn(),
      statSync: vi.fn(),
      mkdir: vi.fn(),
      mkdirSync: vi.fn(),
      readdir: vi.fn(),
      readdirSync: vi.fn(),
      glob: vi.fn(),
      globSync: vi.fn(),
      executeCommand: vi.fn(),
    },
    templates: {
      render: async (template: string, data: Record<string, unknown>) => {
        let result = template;
        for (const [key, value] of Object.entries(data)) {
          result = result.replace(new RegExp(`{{${key}}}`, "g"), String(value));
        }
        return result;
      },
    } as TemplateRenderer,
    options: {
      nonInteractive: false,
      dryRun: false,
      force: false,
      category: undefined,
      fix: false,
      yes: false,
      checkOnly: false,
      strict: false,
      json: false,
    },
  };
}

async function createTempDir(dirs: string[] = [], files: Record<string, string> = {}): Promise<string> {
  const tmpDir = await fs.mkdtemp(path.join(tmpdir(), "dxg-framework-test-"));
  for (const d of dirs) {
    await fs.mkdir(path.join(tmpDir, d), { recursive: true });
  }
  for (const [file, content] of Object.entries(files)) {
    await fs.writeFile(path.join(tmpDir, file), content);
  }
  return tmpDir;
}

describe("checkFrameworkSupport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns ok for unknown framework (detected: false)", async () => {
    const tmpDir = await createTempDir();
    const ctx = makeContext(tmpDir, { name: "unknown", detected: false });
    const result = await checkFrameworkSupport(ctx);

    expect(result.severity).toBe("ok");
    expect(result.message).toBe("Framework detection: unknown (allowed)");
    expect(result.id).toBe("project:framework");
    expect(result.fixable).toBe(false);
  });

  test("returns ok for Next.js App Router (next-app)", async () => {
    const tmpDir = await createTempDir(["app"], { "app/page.tsx": "export default function() { return <div>Hi</div>; }" });
    const ctx = makeContext(tmpDir, { name: "next-app", detected: true, version: "15.0.0" });
    const result = await checkFrameworkSupport(ctx);

    expect(result.severity).toBe("ok");
    expect(result.message).toBe("Framework: Next.js App Router (supported)");
    expect(result.id).toBe("project:framework");
    expect(result.fixable).toBe(false);
  });

  test("returns error for Next.js Pages Router with pages/ directory", async () => {
    const tmpDir = await createTempDir(["pages"], { "pages/index.tsx": "export default function() { return <div>Hi</div>; }" });
    const ctx = makeContext(tmpDir, { name: "next-pages", detected: true, version: "15.0.0" });
    const result = await checkFrameworkSupport(ctx);

    expect(result.severity).toBe("error");
    expect(result.message).toContain("Found pages/ directory with no app/ directory");
    expect(result.detail).toBe("Next.js Pages Router is not supported. Migrate to App Router to use dxg.");
    expect(result.id).toBe("project:framework");
    expect(result.fixable).toBe(false);
  });

  test("returns error for Next.js Pages Router with src/pages/ directory", async () => {
    const tmpDir = await createTempDir(["src/pages"], { "src/pages/index.tsx": "export default function() { return <div>Hi</div>; }" });
    const ctx = makeContext(tmpDir, { name: "next-pages", detected: true, version: "15.0.0" });
    const result = await checkFrameworkSupport(ctx);

    expect(result.severity).toBe("error");
    expect(result.message).toContain("Found src/pages/ directory with no app/ directory");
    expect(result.detail).toBe("Next.js Pages Router is not supported. Migrate to App Router to use dxg.");
  });

  test("returns warn for Vite", async () => {
    const tmpDir = await createTempDir([], { "vite.config.ts": "export default {};" });
    const ctx = makeContext(tmpDir, { name: "vite", detected: true });
    const result = await checkFrameworkSupport(ctx);

    expect(result.severity).toBe("warn");
    expect(result.message).toContain("Vite was detected: DXG may not behave as expected");
    expect(result.detail).toContain("non-Next.js framework");
  });

  test("returns warn for Astro", async () => {
    const tmpDir = await createTempDir([], { "astro.config.mjs": "export default {};" });
    const ctx = makeContext(tmpDir, { name: "astro", detected: true });
    const result = await checkFrameworkSupport(ctx);

    expect(result.severity).toBe("warn");
    expect(result.message).toContain("Astro was detected: DXG may not behave as expected");
  });

  test("returns warn for React Router", async () => {
    const tmpDir = await createTempDir([], { "react-router.config.ts": "export default {};" });
    const ctx = makeContext(tmpDir, { name: "react-router", detected: true });
    const result = await checkFrameworkSupport(ctx);

    expect(result.severity).toBe("warn");
    expect(result.message).toContain("React Router was detected: DXG may not behave as expected");
  });
});