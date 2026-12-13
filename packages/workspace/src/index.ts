import { stat } from "@dxgjs/fs";
  import { detectPackageManager as detectPackageManagerFs } from "@dxgjs/fs";
  import {
    getPackageInfo,
    readProjectPackageJson,
    type PackageJsonReadResult,
  } from "./package-info";
  import {
    detectWorkspace,
  } from "./workspace";
  import {
    detectLanguage,
  } from "./language";
  import {
    detectFramework,
  } from "./framework";
  import {
    detectStyling,
  } from "./styling";
  import {
    detectCapabilities,
  } from "./capabilities";
  import type { ProjectAwareness } from "./types";

  /**
   * Detect project awareness for a given project path.
   * Requires package.json to exist - throws if not found.
   * @param projectPath - Absolute path to the project directory.
   * @returns Promise resolving to project awareness information.
   * @throws Error if package.json doesn't exist.
   */
  export async function detectProjectAwareness(projectPath: string): Promise<ProjectAwareness> {
    // Normalize the project path
    const projectRoot = await stat(projectPath).then(() => projectPath).catch(() => {
      throw new Error(`Project path does not exist: ${projectPath}`);
    });

    // Detect workspace root
    let workspaceRoot: string;
    try {
      const workspaceResult = await detectWorkspace(projectRoot);
      workspaceRoot = workspaceResult.root;
    } catch {
      // If no workspace found, treat the project root as the workspace root
      workspaceRoot = projectRoot;
    }

    // Read package.json - throws if not found (required for real runs)
    const packageJson = await getPackageInfo(projectRoot);

    // Detect package manager (using the fs package's function, but preserving old behavior)
    // Bounded to the workspace root: a stray package.json above the workspace
    // (e.g. in the user's home directory) must not leak into the result.
    let packageManager: string;
    try {
      const pm = await detectPackageManagerFs(projectRoot, {
        stopDir: workspaceRoot,
      });
      packageManager = pm;
    } catch {
      // If detection fails (e.g., no lockfile and no fallback), return unknown to match old behavior
      packageManager = "unknown";
    }

    // Detect language
    const language = await detectLanguage(projectRoot);

    // Detect framework
    const framework = await detectFramework(projectRoot, packageJson);

    // Detect styling (Tailwind)
    const styling = await detectStyling(projectRoot, packageJson);

    // Detect capabilities
    const capabilities = await detectCapabilities(projectRoot, packageJson);

    return {
      projectRoot,
      workspaceRoot,
      framework,
      language,
      packageManager,
      styling,
      capabilities,
      packageJson,
    };
  }

  /**
   * Detect project awareness for a given project path, handling missing package.json gracefully.
   * Used for dry-run mode where we want to continue with "unknown" values.
   * @param projectPath - Absolute path to the project directory.
   * @returns Promise resolving to project awareness information with possibly empty packageJson.
   */
  export async function detectProjectAwarenessForDryRun(projectPath: string): Promise<ProjectAwareness> {
    // Normalize the project path
    const projectRoot = await stat(projectPath).then(() => projectPath).catch(() => {
      throw new Error(`Project path does not exist: ${projectPath}`);
    });

    // Detect workspace root
    let workspaceRoot: string;
    try {
      const workspaceResult = await detectWorkspace(projectRoot);
      workspaceRoot = workspaceResult.root;
    } catch {
      // If no workspace found, treat the project root as the workspace root
      workspaceRoot = projectRoot;
    }

    // Read package.json - returns null if not found (for dry-run)
    const pkgResult: PackageJsonReadResult = await readProjectPackageJson(projectRoot);
    const packageJson = pkgResult.packageJson ?? {
      name: "",
      version: undefined,
      private: true,
      workspaces: undefined,
      dependencies: undefined,
      devDependencies: undefined,
      peerDependencies: undefined,
      scripts: undefined,
    };

    // Detect package manager (using the fs package's function, but preserving old behavior)
    // Bounded to the workspace root: a stray package.json above the workspace
    // (e.g. in the user's home directory) must not leak into the result.
    let packageManager: string;
    try {
      const pm = await detectPackageManagerFs(projectRoot, {
        stopDir: workspaceRoot,
      });
      packageManager = pm;
    } catch {
      // If detection fails (e.g., no lockfile and no fallback), return unknown to match old behavior
      packageManager = "unknown";
    }

    // Detect language
    const language = await detectLanguage(projectRoot);

    // Detect framework - pass empty packageJson if not found
    const framework = await detectFramework(projectRoot, packageJson);

    // Detect styling (Tailwind)
    const styling = await detectStyling(projectRoot, packageJson);

    // Detect capabilities
    const capabilities = await detectCapabilities(projectRoot, packageJson);

    return {
      projectRoot,
      workspaceRoot,
      framework,
      language,
      packageManager,
      styling,
      capabilities,
      packageJson,
    };
  }

  // Re-export detectWorkspace to maintain the existing API
  export { detectWorkspace } from "./workspace";

  // Re-export package-info functions
  export {
    getPackageInfo,
    readProjectPackageJson,
    type PackageJsonReadResult,
  } from "./package-info";

  // Re-export types to maintain the existing API
  export type {
    WorkspaceProject,
    WorkspaceResult,
    FrameworkInfo,
    LanguageInfo,
    StylingInfo,
    CapabilityInfo,
    ProjectAwareness,
    PackageJson,
  } from "./types";