import { detectProjectAwareness, detectProjectAwarenessForDryRun, type ProjectAwareness } from "@dxgjs/workspace";
import { join, dirname } from "path";
import {
  readFile,
  readFileSync,
  writeFile,
  writeFileSync,
  writeSecureFile,
  pathExists,
  pathExistsSync,
  stat,
  statSync,
  readdir,
  readdirSync,
  mkdir,
  mkdirSync,
  readJson,
  writeJson,
  glob,
  globSync,
} from "@dxgjs/fs";
import { render as templatesRender } from "@dxgjs/templates";
import {
  createDependencyInstaller,
  detectPackageManagerAgent,
} from "@dxgjs/generators";
import type { PackageManagerAgent } from "@dxgjs/generators";
import { ValidationError } from "@dxgjs/errors";
import pc from "picocolors";

/**
 * Options shared by the root command and the `add` command.
 * The index signature keeps room for generator-specific flags.
 */
export interface CommanderOptions {
  dryRun: boolean;
  force: boolean;
  nonInteractive: boolean;
  [key: string]: unknown;
}

/**
 * Validates that the project uses Next.js App Router.
 * Throws ValidationError if Pages Router detected.
 * Warns for other frameworks (vite, astro, react-router) but allows them.
 */
export async function validateFrameworkSupport(awareness: ProjectAwareness): Promise<void> {
  const { name, detected } = awareness.framework;
  const projectRoot = awareness.projectRoot;

  // Helper: does the project actually have an App Router directory?
  const hasAppRouter =
    (await pathExistsSync(join(projectRoot, "app"))) ||
    (await pathExistsSync(join(projectRoot, "src", "app")));

  if (!detected) {
    // Unknown framework - allow without warning (existing behavior)
    return;
  }

  if (name === "next-pages") {
    // Determine which Pages Router directory was found for a more helpful message
    let detectedPath = "pages/ directory";
    const pagesPath = join(projectRoot, "pages");
    const srcPagesPath = join(projectRoot, "src", "pages");
    try {
      if ((await statSync(pagesPath)).isDirectory()) {
        detectedPath = "pages/ directory";
      }
    } catch {
      // Ignore
    }
    try {
      if ((await statSync(srcPagesPath)).isDirectory()) {
        detectedPath = "src/pages/ directory";
      }
    } catch {
      // Ignore
    }

    throw new ValidationError(
      "dxg requires the Next.js App Router (app/ or src/app/ directory). " +
        `Found ${detectedPath} with no app/ directory. ` +
        "Create or migrate to the App Router to use dxg."
    );
  }

  if (name === "next-app" || name === "next") {
    // Next.js detected - verify app/ or src/app/ actually exists.
    // detectFramework may report next-app/next based on dependencies alone;
    // double-check here for safety so a bare Next.js dependency without an
    // App Router directory cannot slip through.
    if (!hasAppRouter) {
      throw new ValidationError(
        "dxg requires the Next.js App Router (app/ or src/app/ directory). " +
          "No app/ or src/app/ directory found in the project. " +
          "Create or migrate to the App Router to use dxg."
      );
    }
    return;
  }

  // Other frameworks (vite, astro, react-router) - warn but allow
  const frameworkLabel =
    name === "vite"
      ? "Vite"
      : name === "astro"
        ? "Astro"
        : name === "react-router"
          ? "React Router"
          : name;
  console.warn(
    pc.yellow("[WARN] ") +
      `DXG targets Next.js App Router projects. ${frameworkLabel} was detected: DXG may not behave as expected.`
  );
}

/**
 * Attempts to detect project awareness for dry-run mode.
 * Uses the dry-run aware detection that handles missing package.json gracefully.
 * Returns a minimal awareness object on complete failure.
 */
export async function detectProjectAwarenessSilently(targetDir: string): Promise<ProjectAwareness> {
  try {
    return await detectProjectAwarenessForDryRun(targetDir);
  } catch {
    // Return a minimal awareness object to allow continuation
    return {
      projectRoot: targetDir,
      workspaceRoot: targetDir,
      framework: { name: "unknown", detected: false },
      packageManager: "unknown",
      packageJson: {
        name: "",
        version: undefined,
        private: true,
        workspaces: undefined,
        dependencies: undefined,
        devDependencies: undefined,
        peerDependencies: undefined,
        scripts: undefined,
      },
    };
  }
}

/**
 * Validates that a real project exists (has package.json) for actual execution.
 * Throws ValidationError with clear message if no package.json found.
 * Does NOT show bug report link - this is an expected user error.
 */
export async function validateProjectExists(targetDir: string): Promise<ProjectAwareness> {
  try {
    return await detectProjectAwareness(targetDir);
  } catch (err) {
    // Check if it's the "package.json not found" error from getPackageInfo
    if (err instanceof Error && err.message.includes("package.json not found")) {
      throw new ValidationError(
        `No package.json found in ${targetDir}. Run this command from the root of your project.`
      );
    }
    // Re-throw other errors (e.g., project path doesn't exist)
    throw err;
  }
}

/**
 * Coarse package-manager display name for a detected agent — the value
 * `ProjectAwareness.packageManager` carries. The agent is the single
 * detection that drives installs, so the awareness must report the SAME
 * manager, never a second, diverging detection. "yarn@berry" collapses to
 * "yarn": the awareness field is a display name; the classic/berry
 * distinction stays installer-internal.
 */
function agentDisplayName(agent: PackageManagerAgent): string {
  return agent === "yarn@berry" ? "yarn" : agent;
}

/**
 * Prepares the generator context with fs and templates
 */
export async function prepareContext(options: CommanderOptions, awareness: ProjectAwareness) {
  // Provide FS functions from @dxgjs/fs (matching generators' FSInterface)
  // Note: executeCommand is intentionally omitted for security — it's only
  // added to the doctor context where it's needed, not exposed to generators.
  const fs = {
    readFile,
    readFileSync,
    writeFile,
    writeFileSync,
    writeSecureFile,
    pathExists,
    pathExistsSync,
    // exists is an alias for pathExists (required by FSInterface)
    exists: pathExists,
    readJson,
    writeJson,
    glob,
    globSync,
    stat,
    statSync,
    readdir,
    readdirSync,
    mkdir,
    mkdirSync,
  };

  // Dependency-installer seam — ONE detection feeding everything. The
  // fine-grained agent (yarn classic vs berry), resolved via the same
  // @antfu/ni detector the install commands run through, drives BOTH the
  // installer and the awareness's coarse packageManager name: the manager
  // reported and the manager that installs can never diverge. The
  // awareness's own lockfile-based value only survives as the fallback
  // when no agent is detectable (generators then surface their own error
  // — nothing here blocks scaffolding).
  // In dry-run mode, we run agent detection for consistent display (fine-grained
  // agent like yarn@berry) but do NOT create the installer. We only update the
  // awareness if an agent is actually detected (not null), preserving "unknown"
  // from lockfile-based detection when no lockfile exists.
  let agent: PackageManagerAgent | null;
  let installer;
  if (options.dryRun) {
    // Dry-run: detect agent for display consistency, but don't create installer
    agent = await detectPackageManagerAgent(awareness.projectRoot).catch(
      () => null,
    );
  } else {
    // Real run: detect agent and create installer if detected
    agent = await detectPackageManagerAgent(awareness.projectRoot).catch(
      () => null,
    );
    if (agent) {
      installer = createDependencyInstaller({ agent, fs });
    }
  }

  return {
    fs,
    templates: { render: templatesRender },
    awareness: agent
      ? { ...awareness, packageManager: agentDisplayName(agent) }
      : awareness,
    dryRun: options.dryRun ?? false,
    force: options.force ?? false,
    nonInteractive: options.nonInteractive ?? false,
    ...(installer ? { installer } : {}),
  };
}

/**
 * Runs a function in the target directory and returns to original directory
 */
export async function runInTargetDirectory<T>(
  targetDir: string,
  fn: () => Promise<T>,
): Promise<T> {
  const originalDir = process.cwd();
  try {
    process.chdir(targetDir);
    return await fn();
  } finally {
    process.chdir(originalDir);
  }
}

/**
 * Finds the nearest directory containing a package.json by walking upward from the start directory.
 * @param startDir - The directory to start searching from.
 * @returns The absolute path to the directory containing a package.json, or the startDir if none found.
 */
export async function findProjectRoot(startDir: string): Promise<string> {
  let current = startDir;
  while (true) {
    const packageJsonPath = join(current, "package.json");
    try {
      await stat(packageJsonPath);
      // If we get here, the file exists.
      return current;
    } catch {
      // File does not exist or we cannot access it, continue upward.
    }
    const parent = dirname(current);
    if (parent === current) {
      // We've reached the filesystem root.
      break;
    }
    current = parent;
  }
  // If we didn't find any package.json, return the startDir.
  return startDir;
}