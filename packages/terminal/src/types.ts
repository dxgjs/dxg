export interface OperationSummaryData {
  title: string;
  detected: string;
  prismaSetup?: string;
  requested: string | string[];
  created: string[];
  updated: string[];
  schemaAction: "created" | "merged" | "skipped";
  addedModels?: string[];
  updatedModels?: string[];
  preservedModels?: string[];
  envAction: "created" | "appended" | "preserved" | "skipped";
  scriptsAdded: string[];
  commandsRun: string[];
  skipped: string[];
  conflicts: string[];
  errors: string[];
  warnings: string[];
  dryRun: boolean;
  packageManager: string;
  helperPath?: string;
  /** Generator type - can be "database", "auth", or custom generator names */
  generatorType?: string;
  // Auth-specific fields for detailed summary
  socialProviders?: string[];
  plugins?: string[];
  emailProvider?: string;
  hasMiddleware?: boolean;
  hasEmailPassword?: boolean;
  hasEmailVerification?: boolean;
  // Database-specific fields for detailed summary
  installPrismaSkills?: boolean;
  databaseScripts?: string;
  hasDatabaseUrl?: boolean;
}

export interface NextStep {
  number: number;
  title: string;
  command?: string;
  envLine?: string;
  envLines?: string[];
  instruction?: string;
}

export interface NextStepsData {
  steps: NextStep[];
  tips: string[];
  docsUrl?: string;
}

export interface OutroData {
  success: boolean;
  dryRun: boolean;
  // Generator type - can be "database", "auth", or custom generator names
  // Used to determine which fields to display in the outro
  generatorType: string;
  // Common fields
  customMessage?: string;
  // Database-specific fields
  databaseProvider?: string;
  schemaStatus?: "created" | "preserved";
  clientPath?: string;
  // Auth-specific fields
  socialProviders?: string[];
  plugins?: string[];
  emailProvider?: string;
  hasMiddleware?: boolean;
  hasEmailPassword?: boolean;
  hasEmailVerification?: boolean;
}

export interface PromptDefinition {
  type: "confirm" | "select" | "multiselect" | "text";
  name: string;
  message: string;
  initialValue?: unknown;
  placeholder?: string;
  options?: Array<{ value: string; label: string; hint?: string }>;
  required?: boolean;
  validate?: (value: string | undefined) => string | Error | undefined;
}

// Minimal GeneratorContext for terminal package (avoids cross-package dependency)
export interface GeneratorContext {
  nonInteractive?: boolean;
  dryRun?: boolean;
  force?: boolean;
  awareness: {
    packageManager: string;
    framework?: { name: string; detected: boolean; version?: string };
  };
  // fs is not used by UnifiedPrompts or TerminalRenderer currently,
  // but included for forward compatibility. Use a permissive type
  // to avoid cross-package dependency issues.
  fs?: Record<string, unknown>;
}