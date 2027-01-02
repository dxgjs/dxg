import type { ProjectAwareness } from '@dxgjs/workspace';
import type { DependencyInstaller } from './install/types';
import type { TemplateData } from '@dxgjs/templates';
type FS = typeof import('@dxgjs/fs');

export interface FSInterface {
  pathExists: FS['pathExists'];
  readFile: FS['readFile'];
  writeFile: FS['writeFile'];
  writeSecureFile: FS['writeSecureFile'];
  stat: FS['stat'];
  mkdir: FS['mkdir'];
  readdir: FS['readdir'];
  readJson: FS['readJson'];
  writeJson: FS['writeJson'];
  exists: FS['pathExists'];
  glob: FS['glob'];
  [key: string]: unknown;
}

export interface GeneratorContext {
  fs: FSInterface;
  templates: {
    render: (template: string, data: TemplateData) => Promise<string>;
  };
  awareness: ProjectAwareness;
  /** Whether to run in dry-run mode (no filesystem changes) */
  dryRun?: boolean;
  /** Whether to force overwrite conflicting files */
  force?: boolean;
  /** Whether to run in non-interactive mode (no prompts) */
  nonInteractive?: boolean;
  /**
   * Dependency-installation seam (optional — additive, existing generators
   * keep working without it). Built by the CLI in prepareContext: resolves
   * the package-manager command via @antfu/ni, pre-writes build approvals
   * for exactly the packages a generator's plan marks requiresBuild, and
   * normalizes the outcome so "install exited 0" can be told apart from
   * "the project is operational". Generators describe WHAT they need; this
   * owns the per-manager HOW.
   */
  installer?: DependencyInstaller;
}

export interface GeneratorPrompt {
  type: 'text' | 'confirm' | 'select' | 'multiselect';
  name: string;
  message: string;
  /** Optional imperative description for CLI --help (e.g., "Enable email & password authentication"). If omitted, falls back to message. */
  helpDescription?: string;
  default?: string | (() => string) | boolean;
  initialValue?: unknown;
  choices?: Array<{ name: string; value: string; hint?: string }>;
  validate?: (input: unknown) => string | Error | undefined;
}

export interface Generator {
  name: string;
  /** CLI command name (e.g., "db", "auth") — distinct from name. Used by CLI generatorMap and docs-sync. */
  command: string;
  description: string;
  prompts: GeneratorPrompt[];
  run(
    answers: Record<string, unknown>,
    context: GeneratorContext
  ): Promise<void | GeneratorExecutionResult>;
}

/**
 * Execution result returned by generators for machine-readable output (e.g., --json flag).
 * Contains detailed information about what was created, updated, skipped, and any errors.
 */
export interface GeneratorExecutionResult {
  /** Whether the generator completed successfully */
  success: boolean;
  /** Whether this was a dry-run (no filesystem changes) */
  dryRun: boolean;
  /** Files created during execution */
  createdFiles: string[];
  /** Files updated during execution */
  updatedFiles: string[];
  /** Files skipped (already existed, no changes needed) */
  skippedFiles: string[];
  /** File conflicts that need manual resolution */
  conflicts: string[];
  /** Commands that were run (for real runs) */
  commandsRun: string[];
  /** Commands that would run (for dry-runs) */
  wouldRun: string[];
  /** Warnings generated during execution */
  warnings: string[];
  /** Errors encountered during execution */
  errors: Array<{ code: string; message: string }>;
  /** Generator type (e.g., "database", "auth") */
  generatorType: string;
}
