import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { realpathSync } from "node:fs";

// The generators package is mocked: these tests exercise prepareContext's
// package-manager reconciliation — the ONE detection that feeds BOTH the
// installer and the awareness — not the install engine itself.
const mocks = vi.hoisted(() => ({
  createDependencyInstaller: vi.fn(
    () => ({ agent: "yarn@berry", install: vi.fn() }),
  ),
  detectPackageManagerAgent: vi.fn(),
}));

vi.mock("@dxgjs/generators", () => ({
  createDependencyInstaller: mocks.createDependencyInstaller,
  detectPackageManagerAgent: mocks.detectPackageManagerAgent,
}));

import { prepareContext, validateFrameworkSupport, runInTargetDirectory } from "../src/generator-run";
import type { FrameworkInfo, ProjectAwareness } from "@dxgjs/workspace";
import type { CommanderOptions } from "../src/generator-run";
import { ValidationError } from "@dxgjs/errors";

/** Minimal awareness — prepareContext only consumes projectRoot. */
function makeAwareness(packageManager: string): ProjectAwareness {
  return {
    projectRoot: process.cwd(),
    workspaceRoot: process.cwd(),
    framework: { name: "unknown", detected: false },
    language: { name: "typescript", detected: false },
    packageManager,
    styling: { name: "", detected: false, version: null, configFile: null },
    capabilities: {
      hasTests: false,
      hasLinting: false,
      hasFormatter: false,
      hasCI: false,
      hasDocker: false,
    },
    packageJson: { name: "test", private: true },
  };
}

const baseOptions: CommanderOptions = {
  dryRun: false,
  force: false,
  nonInteractive: false,
};

describe("prepareContext — package-manager single source of truth", () => {
  beforeEach(() => {
    // Each test asserts on its OWN invocation counts: clear the shared
    // mocks' call history between tests (implementations survive
    // mockClear; every test re-sets its detectPackageManagerAgent value) —
    // the same reset convention as the database test suites.
    vi.clearAllMocks();
  });

  test("the detected agent drives BOTH the installer and awareness.packageManager", async () => {
    mocks.detectPackageManagerAgent.mockResolvedValue("yarn@berry");
    const awareness = makeAwareness("yarn"); // the fs-based lockfile guess

    const context = await prepareContext({ ...baseOptions }, awareness);

    // Same manager reported and installed through — they can never diverge.
    expect(context.awareness.packageManager).toBe("yarn");
    expect(mocks.createDependencyInstaller).toHaveBeenCalledWith(
      expect.objectContaining({ agent: "yarn@berry" }),
    );
    expect(context.installer).toBeDefined();
  });

  test("yarn@berry collapses to the coarse yarn display name", async () => {
    mocks.detectPackageManagerAgent.mockResolvedValue("yarn@berry");
    const context = await prepareContext(
      { ...baseOptions },
      makeAwareness("unknown"),
    );
    expect(context.awareness.packageManager).toBe("yarn");
  });

  test("coarse agents pass through unchanged (npm, pnpm, bun, yarn)", async () => {
    for (const agent of ["npm", "pnpm", "bun", "yarn"] as const) {
      mocks.detectPackageManagerAgent.mockResolvedValue(agent);
      const context = await prepareContext(
        { ...baseOptions },
        makeAwareness("unknown"),
      );
      expect(context.awareness.packageManager).toBe(agent);
    }
  });

  test("dry-run detects the agent (consistent display) but builds no installer", async () => {
    mocks.detectPackageManagerAgent.mockResolvedValue("pnpm");
    const context = await prepareContext(
      { ...baseOptions, dryRun: true },
      makeAwareness("unknown"),
    );

    // The planned run reports the manager a real run would use…
    expect(context.awareness.packageManager).toBe("pnpm");
    // …but nothing installs in dry-run mode.
    expect(mocks.createDependencyInstaller).not.toHaveBeenCalled();
    expect(context.installer).toBeUndefined();
  });

  test("no detectable agent keeps the awareness fallback and no installer", async () => {
    mocks.detectPackageManagerAgent.mockResolvedValue(null);
    const awareness = makeAwareness("npm");

    const context = await prepareContext({ ...baseOptions }, awareness);

    // The input awareness object survives unchanged (no agent to win).
    expect(context.awareness.packageManager).toBe("npm");
    expect(mocks.createDependencyInstaller).not.toHaveBeenCalled();
    expect(context.installer).toBeUndefined();
  });
});

describe("validateFrameworkSupport — Next.js App Router only", () => {
  function makeFrameworkAwareness(frameworkName: FrameworkInfo["name"], detected: boolean, projectRoot = process.cwd()): ProjectAwareness {
    return {
      projectRoot,
      workspaceRoot: projectRoot,
      framework: { name: frameworkName, detected },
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
    };
  }

  async function createTempPagesDir(): Promise<string> {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const tmpDir = await mkdtemp(`${tmpdir()}/dxg-test-`);
    const { mkdir } = await import("node:fs/promises");
    await mkdir(`${tmpDir}/pages`, { recursive: true });
    return tmpDir;
  }

  async function createTempAppDir(): Promise<string> {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const tmpDir = await mkdtemp(`${tmpdir()}/dxg-test-`);
    const { mkdir } = await import("node:fs/promises");
    await mkdir(`${tmpDir}/app`, { recursive: true });
    return tmpDir;
  }

  test("allows unknown framework (detected: false)", async () => {
    const awareness = makeFrameworkAwareness("unknown", false);
    await expect(validateFrameworkSupport(awareness)).resolves.not.toThrow();
  });

  test("allows Next.js App Router (next-app)", async () => {
    const tmpDir = await createTempAppDir();
    const awareness = makeFrameworkAwareness("next-app", true, tmpDir);
    await expect(validateFrameworkSupport(awareness)).resolves.not.toThrow();
  });

  test("throws ValidationError for Next.js Pages Router (next-pages)", async () => {
    // Create a temp directory with pages/ but no app/ to test the error message
    const tmpDir = await createTempPagesDir();
    const awareness = makeFrameworkAwareness("next-pages", true, tmpDir);
    await expect(validateFrameworkSupport(awareness)).rejects.toThrow(ValidationError);
    await expect(validateFrameworkSupport(awareness)).rejects.toThrow(
      "dxg requires the Next.js App Router (app/ or src/app/ directory). Found pages/ directory with no app/ directory. Create or migrate to the App Router to use dxg."
    );
  });

  test("allows other frameworks (vite, astro, react-router) with warning", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const name of ["vite", "astro", "react-router"] as const) {
      const awareness = makeFrameworkAwareness(name, true);
      await expect(validateFrameworkSupport(awareness)).resolves.not.toThrow();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining(`DXG targets Next.js App Router projects. ${name === "vite" ? "Vite" : name === "astro" ? "Astro" : "React Router"} was detected: DXG may not behave as expected.`)
      );
      warnSpy.mockClear();
    }
    warnSpy.mockRestore();
  });

  test("no warning for Next.js App Router", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const tmpDir = await createTempAppDir();
    const awareness = makeFrameworkAwareness("next-app", true, tmpDir);
    await expect(validateFrameworkSupport(awareness)).resolves.not.toThrow();
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  test("no warning for unknown framework (detected: false)", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const awareness = makeFrameworkAwareness("unknown", false);
    await expect(validateFrameworkSupport(awareness)).resolves.not.toThrow();
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  test("ValidationError is an expected error (no bug report link)", async () => {
    const tmpDir = await createTempPagesDir();
    const awareness = makeFrameworkAwareness("next-pages", true, tmpDir);
    let caughtError: Error | null = null;
    try {
      await validateFrameworkSupport(awareness);
    } catch (err) {
      caughtError = err as Error;
    }
    expect(caughtError).toBeInstanceOf(ValidationError);
    // ValidationError extends DXGError with expected=true by default
    // This ensures no automatic bug report link is shown
    const { isExpectedError } = await import("@dxgjs/errors");
    expect(isExpectedError(caughtError)).toBe(true);
  });
});

describe("runInTargetDirectory — cwd isolation (garantie de production)", () => {
  const originalDir = process.cwd();

  afterEach(() => {
    // Sécurité : ne jamais quitter le repo avec un cwd modifié.
    expect(process.cwd()).toBe(originalDir);
  });

  // Sur macOS, /var est un symlink vers /private/var. process.chdir résout le
  // symlink, donc process.cwd() retourne le chemin résolu (/private/var/...)
  // alors que targetDir porte le chemin non résolu (/var/folders/...). On
  // normalise avec realpathSync.native avant toute comparaison de chemins.
  function norm(p: string): string {
    return realpathSync.native(p);
  }

  async function makeTargetDir(): Promise<string> {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    return mkdtemp(`${tmpdir()}/dxg-target-`);
  }

  test("définit process.cwd() sur le répertoire cible pendant l'exécution, puis le restaure, même si le callback échoue", async () => {
    const { rm } = await import("node:fs/promises");
    const originalDir = process.cwd();
    const targetDir = await makeTargetDir();

    let cwdDuring: string | undefined;
    let threw = false;
    try {
      await runInTargetDirectory(targetDir, async () => {
        cwdDuring = process.cwd();
        throw new Error("boom");
      });
    } catch {
      threw = true;
    }

    expect(threw).toBe(true);
    expect(norm(cwdDuring ?? "")).toBe(norm(targetDir));
    expect(norm(cwdDuring ?? "")).not.toBe(norm(originalDir));
    // cwd pendant l'exécution == targetDir (résolu), et différent de l'original
    expect(process.cwd()).toBe(originalDir);
    // restauration effective après l'exécution (même en cas d'erreur)
    await rm(targetDir, { recursive: true, force: true });
  });

  test("un fichier écrit en relatif pendant l'exécution atterrit dans le répertoire cible (projectRoot), pas dans le cwd d'origine", async () => {
    const { rm, writeFile } = await import("node:fs/promises");
    const { existsSync } = await import("node:fs");
    const { join } = await import("node:path");

    // cwd d'origine ≠ répertoire cible (simule dxg add db lancé depuis une autre racine)
    const targetDir = await makeTargetDir();
    await runInTargetDirectory(targetDir, async () => {
      // Écriture relative, comme le fait le générateur auth (prisma/schema.prisma, .env, …)
      await writeFile("relative-file.txt", "hello", "utf8");
    });
    const resolvedTarget = norm(targetDir);
    expect(existsSync(join(resolvedTarget, "relative-file.txt"))).toBe(true);
    expect(existsSync(join(originalDir, "relative-file.txt"))).toBe(false);
    await rm(targetDir, { recursive: true, force: true });
  });
});
