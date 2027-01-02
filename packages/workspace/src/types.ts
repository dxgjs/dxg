export interface WorkspaceProject {
  name: string;
  version?: string;
  location: string; // absolute path to the project directory
  workspaceDependencies: string[]; // list of workspace project names
}

export interface WorkspaceResult {
  root: string; // absolute path to the workspace root
  projects: WorkspaceProject[];
}

export interface FrameworkInfo {
  name: 'next-app' | 'next-pages' | 'next' | 'vite' | 'astro' | 'react-router' | 'unknown';
  detected: boolean;
  version?: string;
}

export interface PackageJson {
  name: string;
  version?: string;
  private: boolean;
  workspaces?: string[] | { packages?: string[] };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
  [key: string]: unknown;
}

export interface ProjectAwareness {
  projectRoot: string;
  workspaceRoot: string;
  framework: FrameworkInfo;
  packageManager: string;
  packageJson: PackageJson;
}
