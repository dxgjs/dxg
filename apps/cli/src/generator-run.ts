import { detectProjectAwareness, type ProjectAwareness } from "@dxgjs/workspace";
import { join, dirname } from "path";
import {
  readFile,
  readFileSync,
  writeFile,
  writeFileSync,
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
 * Throws ValidationError if Pages Router or unsupported framework detected.
 */
export function validateFrameworkSupport(awareness: ProjectAwareness): void {
  const { name, detected } = awareness.framework;

  if (!detected) {
    // Unknown framework - allow but warn (existing behavior)
    return;
  }

  if (name === "next-pages") {
    throw new ValidationError(
      "dxg requires the Next.js App Router (app/ or src/app/ directory). " +
        "The Pages Router (pages/ directory) is not supported."
    );
  }

  if (name === "next-app") {
    // Next.js App Router detected - verify app/ or src/app/ exists
    // This is already checked in detectFramework, but double-check for safety
    return;
  }

  // Other frameworks (vite, astro, react-router) - allow but they may not be fully tested
  // The generator will handle compatibility
}

/**
 * Attempts to detect project awareness, returns a default awareness on failure but continues
 */
export async function detectProjectAwarenessSilently(targetDir: string): Promise<ProjectAwareness> {
  try {
    return await detectProjectAwareness(targetDir);
  } catch {
    // Return a minimal awareness object to allow continuation
    return {
      projectRoot: targetDir,
      workspaceRoot: targetDir,
      framework: { name: "unknown", detected: false },
      language: { name: "typescript", detected: false },
      packageManager: "unknown",
      styling: { name: "", detected: false, version: null, configFile: null },
      capabilities: { hasTests: false, hasLinting: false, hasFormatter: false, hasCI: false, hasDocker: false },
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
    pathExists,
    pathExistsSync,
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
  // — nothing here blocks scaffolding). Detection is read-only and also
  // runs in dry-run mode, so a planned run reports the same manager a
  // real run would use.
  const agent = await detectPackageManagerAgent(awareness.projectRoot).catch(
    () => null,
  );
  let installer;
  if (agent && !options.dryRun) {
    installer = createDependencyInstaller({ agent, fs });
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