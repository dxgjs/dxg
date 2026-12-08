/**
 * @dxgjs/generator-auth — Main auth generator entry point.
 *
 * Mirrors packages/generators/src/generators/database/index.ts exactly:
 * - Prompts definition
 * - planAuth, executeAuth, verifyAuth, summarizeAuth
 * - Generator interface implementation
 */

import type { Generator, GeneratorContext, GeneratorPrompt } from "../../types";
import pc from "picocolors";
import { outro, note, spinner } from "@dxgjs/prompts";
import { detectAuthState, getAuthConflictInfo } from "./detect-auth-state";
import { inspectAuth } from "./inspect";
import { detectPrismaState } from "../database/detect-prisma-state";
import { mergeAuthSchema, generateFullAuthSchema } from "./merge-schema";
import {
  PRISMA_SCHEMA_PATH,
  GENERATE_ROUTES_PATH,
  GENERATED_ROUTES_PATH,
  DATA_DIR,
  AUTH_CONFIG_PATH,
  AUTH_CLIENT_PATH,
  EMAIL_DIR,
  oauthProviders,
  emailProviderPresets,
  DEFAULT_OAUTH_PROVIDERS,
  DEFAULT_EMAIL_PROVIDER,
  authScriptCatalog,
  RECOMMENDED_AUTH_SCRIPTS,
  placeholderSecrets,
  computeAuthTemplateData,
  BETTER_AUTH_CORE_MODELS,
  BETTER_AUTH_ORG_MODELS,
} from "./auth-meta";
import type { PrismaState } from "@dxgjs/database-meta";
import { executeCommand } from "@dxgjs/fs";
import { writeSecureFile } from "./merge-schema";
import type { DependencyPlan, DependencySpec } from "../../install/types";
import type { AuthInspection } from "./auth-meta";

// ============================================================================
// PROMPTS DEFINITION (mirrors databasePrompts)
// ============================================================================

const RELATIVE_TS_PATH_REGEX = /^[a-zA-Z0-9_/-]+\.ts$/;
const RELATIVE_DIR_PATH_REGEX = /^[a-zA-Z0-9_/-]+$/;

function validateRelativeTsPath(value: unknown): true | string {
  if (typeof value !== "string" || value === "") return true;
  if (value.startsWith("/") || value.includes("..")) {
    return "Must be a relative path inside the project (e.g., lib/auth.ts or src/lib/auth.ts)";
  }
  return RELATIVE_TS_PATH_REGEX.test(value)
    ? true
    : "Must end with .ts";
}

function validateRelativeDirPath(value: unknown): true | string {
  if (typeof value !== "string" || value === "") return true;
  if (value.startsWith("/") || value.includes("..")) {
    return "Must be a relative directory path inside the project (e.g., lib/email)";
  }
  return RELATIVE_DIR_PATH_REGEX.test(value)
    ? true
    : "Must be a valid relative directory path";
}

export const authPrompts: GeneratorPrompt[] = [
  // 1. Email & Password
  {
    type: "confirm" as const,
    name: "enableEmailPassword",
    message: "Enable email & password authentication?",
    default: true,
  },

  // 2. Full Email Verification flow (sign-up, email change, verification callbacks)
  // (only shown in run() when enableEmailPassword === true)
  {
    type: "confirm" as const,
    name: "enableEmailVerification",
    message: "Enable email verification flows (sign-up, email change & verification callbacks)?",
    default: true,
  },

  // 3. Social OAuth providers (handled as multiselect in auth-flow.ts)
  {
    type: "select" as const,
    name: "socialProviders",
    message: "Select social OAuth providers to configure (optional):",
    default: "github,google",
    choices: [
      { name: "GitHub", value: "github" },
      { name: "Google", value: "google" },
      { name: "Discord", value: "discord" },
      { name: "Microsoft", value: "microsoft" },
      { name: "Apple", value: "apple" },
      { name: "GitLab", value: "gitlab" },
      { name: "X (Twitter)", value: "twitter" },
      { name: "None", value: "" },
    ],
  },

  // 4. Better Auth native plugins (handled as multiselect in auth-flow.ts)
  {
    type: "select" as const,
    name: "plugins",
    message: "Select Better Auth plugins to enable (optional):",
    default: "twoFactor,lastLoginMethod,multiSession",
    choices: [
      { name: "Two-Factor (2FA)", value: "twoFactor" },
      { name: "Organizations", value: "organization" },
      { name: "Multi-Session", value: "multiSession" },
      { name: "Last Login Method", value: "lastLoginMethod" },
      { name: "Magic Link", value: "magicLink" },
      { name: "Passkeys", value: "passkey" },
      { name: "Admin", value: "admin" },
      { name: "None", value: "" },
    ],
  },

  // 5. Email Provider preset
  {
    type: "select" as const,
    name: "emailProvider",
    message: "Choose email provider preset:",
    default: DEFAULT_EMAIL_PROVIDER,
    choices: emailProviderPresets.map((p) => ({
      name: p.displayName,
      value: p.key,
    })),
  },

  // 6. Next.js Middleware & Route Scanner (auth-routes.ts + generate-routes.ts)
  {
    type: "confirm" as const,
    name: "addMiddleware",
    message: "Add Next.js middleware & route scanner ((public)/(protected) groups)?",
    default: true,
  },

  // 7. Server auth instance path (mirrors helperPath in databasePrompts)
  {
    type: "input" as const,
    name: "authHelperPath",
    message: "Where should the Better Auth server instance be created?",
    default: AUTH_CONFIG_PATH, // "lib/auth.ts"
    initialValue: AUTH_CONFIG_PATH,
    validate: validateRelativeTsPath,
  },

  // 8. Client auth instance path
  {
    type: "input" as const,
    name: "authClientPath",
    message: "Where should the Better Auth React client be created?",
    default: AUTH_CLIENT_PATH, // "lib/auth-client.ts"
    initialValue: AUTH_CLIENT_PATH,
    validate: validateRelativeTsPath,
  },

  // 9. Email templates & senders directory
  {
    type: "input" as const,
    name: "emailDir",
    message: "Where should the email templates & senders be created?",
    default: EMAIL_DIR, // "lib/email"
    initialValue: EMAIL_DIR,
    validate: validateRelativeDirPath,
  },

  // 10. Auth scripts in package.json
  {
    type: "select" as const,
    name: "authScripts",
    message: "Configure auth scripts?",
    default: "recommended",
    choices: [
      { name: "Recommended", value: "recommended" },
      { name: "Customize", value: "customize" },
      { name: "Skip", value: "skip" },
    ],
  },

  // 11. Install AI agent skills/docs
  {
    type: "confirm" as const,
    name: "installAuthSkills",
    message: "Install Better Auth agent skills & docs?",
    default: false,
  },
];

// ============================================================================
// TYPES
// ============================================================================

export interface AuthAnswers {
  enableEmailPassword: boolean;
  enableEmailVerification: boolean;
  socialProviders: string[];
  plugins: string[];
  emailProvider: string;
  addMiddleware: boolean;
  authHelperPath: string;
  authClientPath: string;
  emailDir: string;
  authScripts: "recommended" | "customize" | "skip";
  installAuthSkills: boolean;
}

// Backwards-compatible accessors for code that still uses old field names
export function getOAuthProviders(answers: AuthAnswers): string[] {
  return answers.socialProviders;
}

export function getWith2FA(answers: AuthAnswers): boolean {
  return answers.plugins.includes("twoFactor");
}

export function getWithEmailVerification(answers: AuthAnswers): boolean {
  return answers.enableEmailVerification;
}

export function getWithOrganization(answers: AuthAnswers): boolean {
  return answers.plugins.includes("organization");
}

export interface AuthPlan {
  dependencyPlan: {
    dependencies: string[];
    devDependencies: string[];
    buildApprovals: string[];
  };
  filePlan: FilePlanEntry[];
  schemaPlan: SchemaPlan;
  envPlan: EnvPlan;
  scriptPlan: ScriptPlan;
  verificationPlan: VerificationPlan;
}

export interface FilePlanEntry {
  path: string;
  template: string;
  action: "create" | "update" | "skip" | "conflict";
  reason: string;
}

export interface SchemaPlan {
  action: "merged" | "generated" | "appended" | "skipped";
  mergedSchema?: string;
  addedModels: string[];
  updatedModels: string[];
  preservedModels: string[];
  warnings: string[];
}

export interface EnvPlan {
  action: "created" | "written" | "appended" | "preserved" | "skipped";
  varsToAdd: Record<string, string>;
  varsToUpdate: Record<string, string>;
  warnings: string[];
}

export interface ScriptPlan {
  scriptsToAdd: Record<string, string>;
}

export interface VerificationPlan {
  filesToVerify: string[];
  commandsToRun: string[];
}

export interface AuthExecResult {
  installedDeps: string[];
  skippedDeps: string[];
  createdFiles: string[];
  updatedFiles: string[];
  skippedFiles: string[];
  conflictFiles: string[];
  schemaAction: "merged" | "generated" | "appended" | "skipped";
  envAction: "created" | "written" | "appended" | "preserved" | "skipped";
  scriptsAdded: string[];
  commandsRun: string[];
  errors: string[];
  packageManager?: string;
}

export interface AuthSummaryData {
  detectedProvider: string | null;
  requestedProviders: string[];
  with2FA: boolean;
  withEmailVerification: boolean;
  emailProvider: string;
  withOrganization: boolean;
  execResult: AuthExecResult;
  inspection: AuthInspection;
  dryRun: boolean;
  schemaPlan: AuthPlan["schemaPlan"];
  envPlan: AuthPlan["envPlan"];
  /** Prisma database state (for showing database prerequisite in summary) */
  prismaState?: PrismaState;
}

// ============================================================================
// PLAN AUTH
// ============================================================================

export async function planAuth(
  answers: AuthAnswers,
  ctx: GeneratorContext,
  inspection: AuthInspection,
): Promise<AuthPlan> {
  // 1. Dependency Plan
  const dependencyPlan = computeDependencyPlan(inspection);

  // 2. File Plan (21 files in dependency order)
  const filePlan = await computeFilePlan(ctx, answers, inspection);

  // 3. Schema Plan
  const schemaPlan = await computeSchemaPlan(ctx, answers, inspection);

  // 4. Env Plan
  const envPlan = await computeEnvPlan(ctx, answers, inspection);

  // 5. Script Plan
  const scriptPlan = computeScriptPlan(inspection);

  // 6. Verification Plan
  const verificationPlan = computeVerificationPlan();

  return {
    dependencyPlan,
    filePlan,
    schemaPlan,
    envPlan,
    scriptPlan,
    verificationPlan,
  };
}

function computeDependencyPlan(inspection: AuthInspection) {
  const depsToInstall = inspection.authDepsMissing.filter(
    (d: string) => !inspection.authDepsSatisfied.includes(d),
  );
  const devDepsToInstall = inspection.authDevDepsMissing.filter(
    (d: string) => !inspection.authDevDepsSatisfied.includes(d),
  );

  return {
    dependencies: depsToInstall,
    devDependencies: devDepsToInstall,
    buildApprovals: [
      "argon2",
      "esbuild",
    ],
  };
}

async function computeFilePlan(
  ctx: GeneratorContext,
  _answers: AuthAnswers,
  inspection: AuthInspection,
): Promise<FilePlanEntry[]> {
  const fs = ctx.fs;
  const files: FilePlanEntry[] = [];

  // Define files in dependency order (from examination report)
  const fileDefs = [
    // 1. Core libs
    { path: "lib/hash.ts", template: "lib-hash.ts.tmpl" },
    { path: "lib/email/errors.ts", template: "lib-email-errors.ts.tmpl" },
    { path: "lib/email/types.ts", template: "lib-email-types.ts.tmpl" },
    {
      path: "lib/email/validate-email.ts",
      template: "lib-email-validate-email.ts.tmpl",
    },
    { path: "lib/email/config.ts", template: "lib-email-config.ts.tmpl" },
    {
      path: "lib/email/transporter.ts",
      template: "lib-email-transporter.ts.tmpl",
    },
    { path: "lib/email/send.ts", template: "lib-email-send.ts.tmpl" },
    { path: "lib/email/senders.tsx", template: "lib-email-senders.tsx.tmpl" },

    // Proxy middleware (route protection) - at project root
    { path: "proxy.ts", template: "proxy.ts.tmpl" },
    // Auth schemas (Zod validation schemas)
    { path: "lib/auth-schemas.ts", template: "lib-auth-schemas.ts.tmpl" },

    // 2. Email templates
    {
      path: "emails/verification-email.tsx",
      template: "emails-verification-email.tsx.tmpl",
    },
    {
      path: "emails/reset-password-email.tsx",
      template: "emails-reset-password-email.tsx.tmpl",
    },
    {
      path: "emails/two-factor-otp-email.tsx",
      template: "emails-two-factor-otp-email.tsx.tmpl",
    },
    {
      path: "emails/existing-user-signup-email.tsx",
      template: "emails-existing-user-signup-email.tsx.tmpl",
    },
    {
      path: "emails/_components/custom-text.tsx",
      template: "emails-components-custom-text.tsx.tmpl",
    },

    // Shared auth components
    {
      path: "components/auth/shared/form-error.tsx",
      template: "components-auth-shared-form-error.tsx.tmpl",
    },
    {
      path: "components/auth/shared/form-success.tsx",
      template: "components-auth-shared-form-success.tsx.tmpl",
    },
    {
      path: "components/auth/shared/provider-icons.tsx",
      template: "components-auth-shared-provider-icons.tsx.tmpl",
    },
    {
      path: "components/auth/shared/email-sent-view.tsx",
      template: "components-auth-shared-email-sent-view.tsx.tmpl",
    },
    {
      path: "components/auth/shared/password-input.tsx",
      template: "components-auth-shared-password-input.tsx.tmpl",
    },

    // 3. Auth routes & generation
    { path: "lib/auth-routes.ts", template: "lib-auth-routes.ts.tmpl" },
    { path: "lib/generate-routes.ts", template: "lib-generate-routes.ts.tmpl" },

    // 4. Core auth config (depends on above)
    { path: "lib/auth.ts", template: "lib-auth.ts.tmpl" },
    { path: "lib/auth-client.ts", template: "lib-auth-client.ts.tmpl" },

    // 5. Prisma schema (merged)
    {
      path: "prisma/schema.prisma",
      template: "prisma-schema-auth.prisma.tmpl",
      special: "schema",
    },

    // 6. API route
    {
      path: "app/api/auth/[...all]/route.ts",
      template: "app-api-auth-route.ts.tmpl",
    },

    // 7. Components - Forms
    {
      path: "components/auth/forms/sign-in-form.tsx",
      template: "components-auth-forms-sign-in-form.tsx.tmpl",
    },
    {
      path: "components/auth/forms/sign-up-form.tsx",
      template: "components-auth-forms-sign-up-form.tsx.tmpl",
    },
    {
      path: "components/auth/forms/forgot-password-form.tsx",
      template: "components-auth-forms-forgot-password-form.tsx.tmpl",
    },
    {
      path: "components/auth/forms/reset-password-form.tsx",
      template: "components-auth-forms-reset-password-form.tsx.tmpl",
    },
    {
      path: "components/auth/forms/verify-email-form.tsx",
      template: "components-auth-forms-verify-email-form.tsx.tmpl",
    },
    {
      path: "components/auth/forms/two-factor-totp-form.tsx",
      template: "components-auth-forms-two-factor-totp-form.tsx.tmpl",
    },
    {
      path: "components/auth/forms/two-factor-email-otp-form.tsx",
      template: "components-auth-forms-two-factor-email-otp-form.tsx.tmpl",
    },

    // 8. Components - Buttons
    {
      path: "components/auth/buttons/social-buttons.tsx",
      template: "components-auth-buttons-social-buttons.tsx.tmpl",
    },

    // 9. Components - Cards
    {
      path: "components/auth/cards/auth-card.tsx",
      template: "components-auth-cards-auth-card.tsx.tmpl",
    },

    // 10. Auth pages
    { path: "app/(auth)/layout.tsx", template: "app-auth-layout.tsx.tmpl" },
    {
      path: "app/(auth)/sign-in/page.tsx",
      template: "app-auth-sign-in-page.tsx.tmpl",
    },
    {
      path: "app/(auth)/sign-up/page.tsx",
      template: "app-auth-sign-up-page.tsx.tmpl",
    },
    {
      path: "app/(auth)/forgot-password/page.tsx",
      template: "app-auth-forgot-password-page.tsx.tmpl",
    },
    {
      path: "app/(auth)/reset-password/page.tsx",
      template: "app-auth-reset-password-page.tsx.tmpl",
    },
    {
      path: "app/(auth)/verify-email/page.tsx",
      template: "app-auth-verify-email-page.tsx.tmpl",
    },
    {
      path: "app/(auth)/two-factor/page.tsx",
      template: "app-auth-two-factor-page.tsx.tmpl",
    },
    {
      path: "app/(auth)/two-factor/otp/page.tsx",
      template: "app-auth-two-factor-otp-page.tsx.tmpl",
    },

    // 11. Actions
    {
      path: "actions/verify-email-actions.ts",
      template: "actions-verify-email-actions.ts.tmpl",
    },
    {
      path: "actions/reset-password-actions.ts",
      template: "actions-reset-password-actions.ts.tmpl",
    },

    // 12. Hooks
    {
      path: "hooks/use-email-verification.ts",
      template: "hooks-use-email-verification.ts.tmpl",
    },
  ];

  for (const def of fileDefs) {
    const exists = await fs.pathExists(def.path);
    let action: FilePlanEntry["action"] = "create";
    let reason = "";

    if (exists) {
      if (ctx.force) {
        action = "update";
        reason = "File exists, will be overwritten (--force)";
      } else {
        action = "conflict";
        reason = "File exists, use --force to overwrite";
      }
    } else {
      action = "create";
      reason = "New file";
    }

    if (def.special === "schema") {
      action = inspection.schemaExists ? "update" : "create";
      reason = inspection.schemaExists
        ? "Merge into existing schema"
        : "Generate new schema";
    }

    files.push({
      path: def.path,
      template: def.template,
      action,
      reason,
    });
  }

  return files;
}

async function computeSchemaPlan(
  ctx: GeneratorContext,
  answers: AuthAnswers,
  inspection: AuthInspection,
): Promise<AuthPlan["schemaPlan"]> {
  const includeOrgModels = getWithOrganization(answers);
  if (!inspection.schemaExists) {
    const schema = generateFullAuthSchema({
      includeOrgModels,
    });
    return {
      action: "generated",
      mergedSchema: schema,
      addedModels: [
        ...BETTER_AUTH_CORE_MODELS,
        ...(includeOrgModels ? BETTER_AUTH_ORG_MODELS : []),
      ],
      updatedModels: [],
      preservedModels: [],
      warnings: [],
    };
  }

  const existingSchemaRaw = await ctx.fs.readFile(PRISMA_SCHEMA_PATH);
  const existingSchema = readFileAsString(existingSchemaRaw);
  const result = await mergeAuthSchema(ctx, existingSchema, {
    includeOrgModels,
    forceReplace: false,
  });

  return {
    action: "merged",
    mergedSchema: result.schema,
    addedModels: result.addedModels,
    updatedModels: result.updatedModels,
    preservedModels: result.preservedModels,
    warnings: result.warnings,
  };
}

async function computeEnvPlan(
  ctx: GeneratorContext,
  answers: AuthAnswers,
  inspection: AuthInspection,
): Promise<AuthPlan["envPlan"]> {
  const fs = ctx.fs;
  const varsToAdd: Record<string, string> = {};
  const varsToUpdate: Record<string, string> = {};
  const warnings: string[] = [];

  const coreVars = {
    BETTER_AUTH_SECRET: `generate-secret-${Date.now()}`,
    BETTER_AUTH_URL: "http://localhost:3000",
    SITE_URL: "http://localhost:3000",
  };

  const oauthVars: Record<string, string> = {};
  for (const provider of getOAuthProviders(answers)) {
    const p = oauthProviders.find((op) => op.key === provider);
    if (p) {
      oauthVars[p.clientIdEnv] = `your-${provider}-client-id`;
      oauthVars[p.clientSecretEnv] = `your-${provider}-client-secret`;
    }
  }

  const emailPreset = emailProviderPresets.find(
    (p) => p.key === answers.emailProvider,
  );
  const emailVars: Record<string, string> = {};
  if (answers.emailProvider === "resend") {
    emailVars.RESEND_API_KEY = "your-resend-api-key";
    emailVars.EMAIL_FROM = "";
  } else if (answers.emailProvider === "custom") {
    emailVars.SMTP_HOST = "";
    emailVars.SMTP_PORT = "";
    emailVars.SMTP_SECURE = "";
    emailVars.SMTP_USER = "";
    emailVars.SMTP_PASSWORD = "";
    emailVars.EMAIL_FROM = "";
  } else if (emailPreset) {
    emailVars.SMTP_HOST = emailPreset.host;
    emailVars.SMTP_PORT = emailPreset.port;
    emailVars.SMTP_SECURE = emailPreset.secure;
    emailVars.SMTP_USER = "your-smtp-user";
    emailVars.SMTP_PASSWORD = "your-smtp-password";
    emailVars.EMAIL_FROM = "";
  }

  const allVars = { ...coreVars, ...oauthVars, ...emailVars };

  if (inspection.envExists) {
    const envContentRaw = await fs.readFile(".env");
    const envContent = readFileAsString(envContentRaw);
    for (const [key, value] of Object.entries(allVars)) {
      const hasKey = envContent.includes(`${key}=`);
      const currentValue = getEnvValue(envContent, key);
      if (!hasKey || (currentValue && isPlaceholderValue(key, currentValue))) {
        varsToAdd[key] = value;
      }
    }
  } else {
    for (const [key, value] of Object.entries(allVars)) {
      varsToAdd[key] = value;
    }
  }

  if (
    Object.keys(varsToAdd).length > 0 ||
    Object.keys(varsToUpdate).length > 0
  ) {
    const gitignoreExists = await fs.pathExists(".gitignore");
    if (gitignoreExists) {
      const gitignoreContentRaw = await fs.readFile(".gitignore");
      const gitignore = readFileAsString(gitignoreContentRaw);
      if (!gitignore.includes(".env")) {
        warnings.push(".env not in .gitignore — secrets may be committed!");
      }
    } else {
      warnings.push("No .gitignore found — create one and add .env");
    }
  }

  return {
    action: inspection.envExists ? "appended" : "written",
    varsToAdd,
    varsToUpdate,
    warnings,
  };
}

function readFileAsString(content: string | NonSharedBuffer): string {
  return typeof content === "string" ? content : content.toString();
}

function getEnvValue(content: string, key: string): string | null {
  const regex = new RegExp(`^${key}\\s*=\\s*(.*)$`, "m");
  const match = content.match(regex);
  return match ? match[1].trim() : null;
}

function isPlaceholderValue(key: string, value: string): boolean {
  const placeholder = placeholderSecrets[key];
  if (!placeholder) return false;
  return (
    value.includes("your-") ||
    value.includes("generate-") ||
    value === placeholder
  );
}

function computeScriptPlan(inspection: AuthInspection): AuthPlan["scriptPlan"] {
  const scriptsToAdd: Record<string, string> = {};

  for (const script of RECOMMENDED_AUTH_SCRIPTS) {
    const entry = authScriptCatalog[script];
    if (entry) {
      scriptsToAdd[script] = entry.command;
    }
  }

  if (!inspection.emailModuleExists) {
    scriptsToAdd["email:dev"] = authScriptCatalog["email:dev"].command;
    scriptsToAdd["email:test"] = authScriptCatalog["email:test"].command;
  }

  return { scriptsToAdd };
}

function computeVerificationPlan(): AuthPlan["verificationPlan"] {
  return {
    filesToVerify: [
      "lib/auth.ts",
      "lib/auth-client.ts",
      "lib/auth-routes.ts",
      "lib/generated-routes.ts",
      "prisma/schema.prisma",
      "app/api/auth/[...all]/route.ts",
    ],
    commandsToRun: ["prisma generate", "routes:generate", "update:blocklist"],
  };
}

// ============================================================================
// EXECUTE AUTH
// ============================================================================

export async function executeAuth(
  answers: AuthAnswers,
  ctx: GeneratorContext,
  plan: AuthPlan,
  inspection: AuthInspection,
): Promise<AuthExecResult> {
  const fs = ctx.fs;
  const errors: string[] = [];
  const installedDeps: string[] = [];
  const skippedDeps: string[] = [];
  const createdFiles: string[] = [];
  const updatedFiles: string[] = [];
  const skippedFiles: string[] = [];
  const conflictFiles: string[] = [];
  const scriptsAdded: string[] = [];
  const commandsRun: string[] = [];
  let schemaAction: AuthExecResult["schemaAction"] = "skipped";
  let envAction: AuthExecResult["envAction"] = "skipped";

  const s = spinner();

  try {
    // 1. Install dependencies
    s.start("Installing dependencies...");
    if (
      plan.dependencyPlan.dependencies.length > 0 ||
      plan.dependencyPlan.devDependencies.length > 0
    ) {
      if (ctx.installer) {
        const depPlan: DependencyPlan = {
          dependencies: plan.dependencyPlan.dependencies.map(
            (spec): DependencySpec => ({
              spec,
              requiresBuild: [
                "prisma",
                "@prisma/engines",
                "argon2",
                "esbuild",
                "better-sqlite3",
              ].some((b) => spec.includes(b)),
            }),
          ),
          devDependencies: plan.dependencyPlan.devDependencies.map(
            (spec): DependencySpec => ({
              spec,
              requiresBuild: false,
            }),
          ),
        };
        await ctx.installer.install(depPlan, {
          cwd: ctx.awareness.projectRoot,
        });
      }
      installedDeps.push(
        ...plan.dependencyPlan.dependencies,
        ...plan.dependencyPlan.devDependencies,
      );
    } else {
      s.stop("All dependencies already installed");
      skippedDeps.push(
        ...plan.dependencyPlan.dependencies,
        ...plan.dependencyPlan.devDependencies,
      );
    }

    // 2. Write .env
    s.start("Writing environment variables...");
    await writeEnvFile(ctx, plan.envPlan);
    envAction = plan.envPlan.action;

    // 3. Write Prisma schema
    s.start("Writing Prisma schema...");
    if (plan.schemaPlan.mergedSchema) {
      await fs.writeFile(PRISMA_SCHEMA_PATH, plan.schemaPlan.mergedSchema);
    }
    schemaAction = plan.schemaPlan.action;

    // 4. Run prisma generate
    s.start("Generating Prisma client...");
    const agent = ctx.installer?.agent ?? "npm";
    const execCmd = agent === "bun" ? "bunx" : agent === "npm" ? "npx" : agent;
    await executeCommand(execCmd, ["prisma", "generate", "--no-hints"], {
      cwd: ctx.awareness.projectRoot,
      stdio: "pipe",
    });
    commandsRun.push("prisma generate");

    // 5. Write all template files
    s.start("Writing auth files...");
    const templateData = computeAuthTemplateData(
      answers as unknown as Record<string, unknown>,
      inspection,
    );
    for (const fileEntry of plan.filePlan) {
      if (fileEntry.action === "skip" || fileEntry.action === "conflict") {
        if (fileEntry.action === "conflict") {
          conflictFiles.push(fileEntry.path);
        } else {
          skippedFiles.push(fileEntry.path);
        }
        continue;
      }

      try {
        if (fileEntry.path === PRISMA_SCHEMA_PATH) {
          updatedFiles.push(fileEntry.path);
          continue;
        }

        const rendered = await ctx.templates.render(
          fileEntry.template,
          templateData,
        );
        const exists = await fs.pathExists(fileEntry.path);

        const dir = fileEntry.path.substring(
          0,
          fileEntry.path.lastIndexOf("/"),
        );
        if (dir && !(await fs.pathExists(dir))) {
          await fs.mkdir(dir, { recursive: true });
        }

        await fs.writeFile(fileEntry.path, rendered);

        if (exists) {
          updatedFiles.push(fileEntry.path);
        } else {
          createdFiles.push(fileEntry.path);
        }
      } catch (e) {
        errors.push(`Failed to write ${fileEntry.path}: ${e}`);
      }
    }

    // 6. Add package.json scripts
    s.start("Adding package.json scripts...");
    await addPackageScriptsToManifest(ctx, plan.scriptPlan.scriptsToAdd);
    scriptsAdded.push(...Object.keys(plan.scriptPlan.scriptsToAdd));

    // 7. Run routes:generate
    s.start("Generating auth routes...");
    await executeCommand("tsx", [GENERATE_ROUTES_PATH], {
      cwd: ctx.awareness.projectRoot,
      stdio: "pipe",
    });
    commandsRun.push("routes:generate");

    // 8. Download disposable domains blocklist
    s.start("Downloading disposable email blocklist...");
    await executeCommand("node", ["scripts/update-blocklist.mjs"], {
      cwd: ctx.awareness.projectRoot,
      stdio: "pipe",
    });
    commandsRun.push("update:blocklist");

    s.stop("Auth setup complete!");
  } catch (e) {
    s.stop("Auth setup failed");
    errors.push(String(e));
  }

  return {
    installedDeps,
    skippedDeps,
    createdFiles,
    updatedFiles,
    skippedFiles,
    conflictFiles,
    schemaAction,
    envAction,
    scriptsAdded,
    commandsRun,
    errors,
    packageManager: ctx.awareness.packageManager,
  };
}

async function writeEnvFile(
  ctx: GeneratorContext,
  envPlan: AuthPlan["envPlan"],
): Promise<void> {
  const fs = ctx.fs;
  const envPath = ".env";

  let content = "";
  if (envPlan.action === "appended" && (await fs.pathExists(envPath))) {
    const fileContent = await fs.readFile(envPath);
    content =
      typeof fileContent === "string" ? fileContent : fileContent.toString();
    if (!content.endsWith("\n")) content += "\n";
  } else {
    content =
      "# DXG Auth Environment Variables\n# Generated by dxg add auth\n\n";
  }

  for (const [key, value] of Object.entries(envPlan.varsToAdd)) {
    content += `${key}=${value}\n`;
  }

  for (const [key, value] of Object.entries(envPlan.varsToUpdate)) {
    const regex = new RegExp(`^${key}=.*$`, "m");
    if (regex.test(content)) {
      content = content.replace(regex, `${key}=${value}`);
    } else {
      content += `${key}=${value}\n`;
    }
  }

  await writeSecureFile(envPath, content);
}

async function addPackageScriptsToManifest(
  ctx: GeneratorContext,
  scripts: Record<string, string>,
): Promise<void> {
  const fs = ctx.fs;
  const pkgPath = "package.json";
  const pkg = (await fs.readJson(pkgPath)) as {
    scripts?: Record<string, string>;
    [key: string]: unknown;
  };
  pkg.scripts = { ...(pkg.scripts ?? {}), ...scripts };
  await fs.writeJson(pkgPath, pkg, { spaces: 2 });
}

// ============================================================================
// VERIFY AUTH
// ============================================================================

export async function verifyAuth(
  _answers: AuthAnswers,
  ctx: GeneratorContext,
  plan: AuthPlan,
): Promise<{ passed: boolean; failures: string[] }> {
  const fs = ctx.fs;
  const failures: string[] = [];

  for (const filePath of plan.verificationPlan.filesToVerify) {
    if (!(await fs.pathExists(filePath))) {
      failures.push(`Missing file: ${filePath}`);
    }
  }

  const clientPath = "node_modules/.prisma/client/index.js";
  if (!(await fs.pathExists(clientPath))) {
    const altPath = "node_modules/@prisma/client/index.js";
    if (!(await fs.pathExists(altPath))) {
      failures.push("Prisma client not generated");
    }
  }

  if (!(await fs.pathExists(GENERATED_ROUTES_PATH))) {
    failures.push("Generated routes not found: lib/generated-routes.ts");
  }

  const blocklistPath = `${DATA_DIR}/disposable-domains.json`;
  if (!(await fs.pathExists(blocklistPath))) {
    failures.push("Disposable domains blocklist not found");
  }

  if (await fs.pathExists(".env")) {
    const fileContent = await fs.readFile(".env");
    const envContent =
      typeof fileContent === "string" ? fileContent : fileContent.toString();
    for (const key of Object.keys(placeholderSecrets)) {
      const value = getEnvValue(envContent, key);
      if (value && isPlaceholderValue(key, value)) {
        failures.push(`.env variable ${key} still has placeholder value`);
      }
    }
  }

  return { passed: failures.length === 0, failures };
}

// ============================================================================
// SUMMARIZE AUTH
// ============================================================================

export async function summarizeAuth(data: AuthSummaryData): Promise<void> {
  const {
    execResult,
    dryRun,
    detectedProvider,
    requestedProviders,
    with2FA,
    withEmailVerification,
    emailProvider,
    schemaPlan,
    prismaState,
  } = data;

  const sections: string[] = [];

  // Package manager detection for Detected section
  const pm = execResult.packageManager ?? "unknown";

  // ============================================================
  // DETECTED — Package manager + Existing auth setup + Existing Prisma setup
  // ============================================================
  const existingAuthSetup = detectedProvider ? "detected" : "none";
  const existingPrismaSetup = prismaState?.installed
    ? `Prisma ${prismaState.provider ?? "unknown"}`
    : "none";

  sections.push(
    pc.bold("Detected:") +
      "\n" +
      `  Package manager: ${pc.cyan(pm)}\n` +
      `  Existing auth setup: ${pc.cyan(existingAuthSetup)}\n` +
      `  Existing Prisma setup: ${pc.cyan(existingPrismaSetup)}`,
  );

  // Database prerequisite section (shown when Prisma is already configured)
  if (prismaState?.installed) {
    sections.push(
      pc.bold("Database:") +
        "\n" +
        `  Prisma schema: ${pc.cyan(prismaState.schemaPath ?? "prisma/schema.prisma")}\n` +
        `  Provider: ${pc.cyan(prismaState.provider ?? "unknown")}\n` +
        `  Status: ${pc.green("will merge Better Auth models into existing schema")}`,
    );
  }

  if (execResult.createdFiles.length > 0) {
    // Filter out prisma/schema.prisma if Prisma already existed (schemaAction = appended)
    const createdFilesToShow = execResult.createdFiles.filter(
      (f) => !(f === "prisma/schema.prisma" && execResult.schemaAction === "appended"),
    );
    if (createdFilesToShow.length > 0) {
      sections.push(
        pc.bold("Created:") +
          "\n" +
          createdFilesToShow.map((f) => `  ${pc.green("+")} ${f}`).join("\n"),
      );
    }
  }

  if (execResult.updatedFiles.length > 0) {
    sections.push(
      pc.bold("Updated:") +
        "\n" +
        execResult.updatedFiles
          .map((f) => `  ${pc.yellow("~")} ${f}`)
          .join("\n"),
    );
  }

  if (execResult.schemaAction !== "skipped") {
    // Determine schema action label: "generated" for new schema, "appended" for existing
    const schemaActionLabel =
      execResult.schemaAction === "generated" ? "generated" : "appended";
    sections.push(
      pc.bold("Schema:") +
        "\n" +
        `  Action: ${pc.cyan(schemaActionLabel)}` +
        (schemaPlan.addedModels.length > 0
          ? `\n  Added: ${pc.green(schemaPlan.addedModels.join(", "))}`
          : "") +
        (schemaPlan.updatedModels.length > 0
          ? `\n  Updated: ${pc.yellow(schemaPlan.updatedModels.join(", "))}`
          : "") +
        (schemaPlan.preservedModels.length > 0
          ? `\n  Preserved: ${pc.dim(schemaPlan.preservedModels.join(", "))}`
          : ""),
    );
  }

  if (execResult.envAction !== "skipped") {
    const actionLabel =
      execResult.envAction === "created"
        ? "created"
        : execResult.envAction === "appended"
          ? "appended"
          : "preserved";
    sections.push(
      pc.bold("Environment:") +
        "\n" +
        `  Action: ${pc.cyan(actionLabel)}`,
    );
  }

  if (execResult.scriptsAdded.length > 0) {
    sections.push(
      pc.bold("Scripts Added:") +
        "\n" +
        execResult.scriptsAdded
          .map((s) => `  ${pc.green("+")} ${s}`)
          .join("\n"),
    );
  }

  if (execResult.commandsRun.length > 0) {
    // Prefix each command with the detected package manager
    const pm = execResult.packageManager ?? "pnpm";
    const pmCmd = pm === "bun" ? "bunx" : pm === "npm" ? "npx" : pm;
    const prefixedCommands = execResult.commandsRun.map((c) => {
      // Normalize: strip any leading "$ " or "$$ "
      const normalized = c.replace(/^\$\s*/, "");
      // If command already starts with a known PM prefix, don't double-prefix
      if (
        normalized.startsWith("pnpm ") ||
        normalized.startsWith("npm ") ||
        normalized.startsWith("yarn ") ||
        normalized.startsWith("bunx ") ||
        normalized.startsWith("npx ")
      ) {
        return normalized;
      }
      return `${pmCmd} ${normalized}`;
    });
    sections.push(
      pc.bold("Commands Run:") +
        "\n" +
        prefixedCommands.map((c) => `  ${pc.dim("$")} ${c}`).join("\n"),
    );
  }

  if (execResult.skippedFiles.length > 0) {
    sections.push(
      pc.bold("Skipped (already exist):") +
        "\n" +
        execResult.skippedFiles.map((f) => `  ${pc.dim("-")} ${f}`).join("\n"),
    );
  }

  if (execResult.conflictFiles.length > 0) {
    sections.push(
      pc.bold("Conflicts (use --force):") +
        "\n" +
        execResult.conflictFiles.map((f) => `  ${pc.red("!")} ${f}`).join("\n"),
    );
  }

  if (execResult.errors.length > 0) {
    sections.push(
      pc.bold("Errors:") +
        "\n" +
        execResult.errors.map((e) => `  ${pc.red("✗")} ${e}`).join("\n"),
    );
  }

  if (dryRun) {
    sections.unshift(pc.yellow("DRY RUN — No changes were made"));
  }

  note(sections.join("\n\n"), "Operation Summary");

  const nextSteps = buildNextSteps(data);
  note(nextSteps, "Next Steps");

  if (execResult.errors.length === 0) {
    const providerList =
      requestedProviders.length > 0
        ? requestedProviders
            .map(
              (p) =>
                oauthProviders.find((op) => op.key === p)?.displayName ?? p,
            )
            .join(", ")
        : "email/password only";
    outro(
      pc.green("✓ Auth setup complete!") +
        "\n" +
        `Providers: ${pc.cyan(providerList)}` +
        (with2FA ? ` | 2FA: ${pc.green("enabled")}` : "") +
        (withEmailVerification
          ? ` | Email verification: ${pc.green("required")}`
          : "") +
        ` | Email: ${pc.cyan(emailProvider)}`,
    );
  } else {
    outro(pc.red("✗ Auth setup completed with errors"));
  }
}

function buildNextSteps(data: AuthSummaryData): string {
  const { requestedProviders, emailProvider } = data;
  const steps: string[] = [];

  if (requestedProviders.length > 0) {
    steps.push(
      pc.bold("1. Configure OAuth credentials in .env:") +
        requestedProviders
          .map((p) => {
            const prov = oauthProviders.find((op) => op.key === p);
            return `\n   ${prov?.clientIdEnv}=your-client-id\n   ${prov?.clientSecretEnv}=your-client-secret`;
          })
          .join(""),
    );
  }

  if (emailProvider !== "resend") {
    steps.push(
      pc.bold("2. Configure email credentials in .env:") +
        `\n   SMTP_HOST=your-smtp-host\n   SMTP_PORT=587\n   SMTP_USER=your-user\n   SMTP_PASSWORD=your-password\n   EMAIL_FROM=noreply@yourdomain.com`,
    );
  } else {
    steps.push(
      pc.bold("2. Configure Resend in .env:") +
        `\n   RESEND_API_KEY=your-api-key\n   EMAIL_FROM=noreply@yourdomain.com`,
    );
  }

  steps.push(
    pc.bold("3. Generate Better Auth Prisma schema:") +
      `\n   ${pc.cyan("pnpm auth:generate")}`,
  );

  steps.push(
    pc.bold("4. Apply schema to database:") + `\n   ${pc.cyan("pnpm db:push")}`,
  );

  steps.push(
    pc.bold("5. Generate Prisma Client:") + `\n   ${pc.cyan("pnpm db:generate")}`,
  );

  steps.push(
    pc.bold("6. Generate type-safe auth routes:") +
      `\n   ${pc.cyan("pnpm routes:generate")}`,
  );

  steps.push(
    pc.bold("7. Start dev server and test:") +
      `\n   ${pc.cyan("pnpm dev")}\n   Then visit ${pc.underline("http://localhost:3000/sign-in")}`,
  );

  return steps.join("\n\n");
}

// ============================================================================
// GENERATOR INTERFACE
// ============================================================================

const authGenerator: Generator = {
  name: "auth",
  description: "Add Better Auth with React Email to Next.js App Router",
  prompts: authPrompts,
  async run(cliAnswers: Record<string, unknown>, context: GeneratorContext) {
    const ctx = context;
    const { dryRun, force, nonInteractive } = cliAnswers;
    ctx.force = force as boolean;
    ctx.dryRun = dryRun as boolean;
    ctx.nonInteractive = nonInteractive as boolean;

    const s = spinner();
    s.start("Detecting existing auth configuration...");
    const authState = await detectAuthState(ctx);
    s.stop(
      authState.installed
        ? "Found existing Better Auth"
        : "No existing auth found",
    );

    // Detect existing database (Prisma) — prerequisite for auth
    s.start("Detecting existing database configuration...");
    const prismaState = await detectPrismaState(ctx);
    s.stop(prismaState.installed
      ? `Found existing Prisma schema (${prismaState.provider ?? "unknown provider"})`
      : "No existing database found — auth will create schema");

    if (prismaState.installed) {
      note(
        `Prisma schema detected at ${pc.cyan(prismaState.schemaPath ?? "prisma/schema.prisma")}.\n` +
        `Provider: ${pc.cyan(prismaState.provider ?? "unknown")}\n` +
        `The auth generator will ${pc.bold("merge")} Better Auth models into your existing schema\n` +
        `instead of creating a new one.`,
        "Database Prerequisite"
      );
    }

    if (authState.installed && !ctx.force) {
      const conflict = await getAuthConflictInfo(ctx, authState.oauthProviders);
      if (conflict.hasConflict) {
        outro(pc.red("Conflict detected: ") + conflict.message);
        return;
      }
    }

    const isInteractive = !ctx.nonInteractive && process.stdout.isTTY;

    s.start("Inspecting project...");
    const inspection = await inspectAuth(ctx);
    s.stop("Inspection complete");

    let answers: AuthAnswers;

    // Check if we have CLI-provided answers (non-interactive mode)
    const hasCliAnswers =
      cliAnswers["social-providers"] !== undefined ||
      cliAnswers.plugins !== undefined ||
      cliAnswers["enable-email-password"] !== undefined ||
      cliAnswers["enable-email-verification"] !== undefined ||
      cliAnswers["email-provider"] !== undefined ||
      cliAnswers["add-middleware"] !== undefined;

    if (isInteractive && !hasCliAnswers) {
      // Fully interactive mode - prompt for all answers
      const { promptAuthAnswers } = await import("./auth-flow");
      answers = await promptAuthAnswers(ctx, authState, inspection);
    } else {
      // Non-interactive mode or CLI answers provided - build from CLI options
      const socialProviders = (cliAnswers["social-providers"] as string)
        ?.split(",")
        .filter(Boolean) ?? DEFAULT_OAUTH_PROVIDERS;
      const plugins = (cliAnswers.plugins as string)
        ?.split(",")
        .filter(Boolean) ?? ["twoFactor", "lastLoginMethod", "multiSession"];

      // Validate CLI-provided paths to prevent path traversal
      const rawHelperPath = (cliAnswers["auth-helper-path"] as string) ?? AUTH_CONFIG_PATH;
      const rawClientPath = (cliAnswers["auth-client-path"] as string) ?? AUTH_CLIENT_PATH;
      const rawEmailDir = (cliAnswers["email-dir"] as string) ?? EMAIL_DIR;

      const validatedHelperPath = validateRelativeTsPath(rawHelperPath) === true ? rawHelperPath : AUTH_CONFIG_PATH;
      const validatedClientPath = validateRelativeTsPath(rawClientPath) === true ? rawClientPath : AUTH_CLIENT_PATH;
      const validatedEmailDir = validateRelativeDirPath(rawEmailDir) === true ? rawEmailDir : EMAIL_DIR;

      answers = {
        enableEmailPassword:
          cliAnswers["enable-email-password"] === undefined
            ? true
            : Boolean(cliAnswers["enable-email-password"]),
        enableEmailVerification:
          cliAnswers["enable-email-verification"] === undefined
            ? true
            : Boolean(cliAnswers["enable-email-verification"]),
        socialProviders,
        plugins,
        emailProvider:
          (cliAnswers["email-provider"] as string) ?? DEFAULT_EMAIL_PROVIDER,
        addMiddleware:
          cliAnswers["add-middleware"] === undefined
            ? true
            : Boolean(cliAnswers["add-middleware"]),
        authHelperPath: validatedHelperPath,
        authClientPath: validatedClientPath,
        emailDir: validatedEmailDir,
        authScripts:
          (cliAnswers["auth-scripts"] as "recommended" | "customize" | "skip") ??
          "recommended",
        installAuthSkills:
          cliAnswers["install-auth-skills"] === undefined
            ? false
            : Boolean(cliAnswers["install-auth-skills"]),
      };
    }

    s.start("Planning...");
    const plan = await planAuth(answers, ctx, inspection);
    s.stop("Plan ready");

    if (ctx.dryRun) {
      const dryRunExecResult: AuthExecResult = {
        installedDeps: plan.dependencyPlan.dependencies,
        skippedDeps: [],
        createdFiles: plan.filePlan
          .filter((f) => f.action === "create")
          .map((f) => f.path),
        updatedFiles: plan.filePlan
          .filter((f) => f.action === "update")
          .map((f) => f.path),
        skippedFiles: plan.filePlan
          .filter((f) => f.action === "skip")
          .map((f) => f.path),
        conflictFiles: plan.filePlan
          .filter((f) => f.action === "conflict")
          .map((f) => f.path),
        schemaAction: plan.schemaPlan.action,
        envAction: plan.envPlan.action,
        scriptsAdded: Object.keys(plan.scriptPlan.scriptsToAdd),
        commandsRun: plan.verificationPlan.commandsToRun,
        errors: [],
        packageManager: ctx.awareness.packageManager,
      };

      await summarizeAuth({
        detectedProvider: authState.provider,
        requestedProviders: getOAuthProviders(answers),
        with2FA: getWith2FA(answers),
        withEmailVerification: getWithEmailVerification(answers),
        emailProvider: answers.emailProvider,
        withOrganization: getWithOrganization(answers),
        execResult: dryRunExecResult,
        inspection,
        dryRun: true,
        schemaPlan: plan.schemaPlan,
        envPlan: plan.envPlan,
        prismaState,
      });
      return;
    }

    const execResult = await executeAuth(answers, ctx, plan, inspection);

    s.start("Verifying...");
    const verification = await verifyAuth(answers, ctx, plan);
    s.stop(verification.passed ? "Verification passed" : "Verification failed");

    if (!verification.passed) {
      execResult.errors.push(...verification.failures);
    }

    await summarizeAuth({
      detectedProvider: authState.provider,
      requestedProviders: getOAuthProviders(answers),
      with2FA: getWith2FA(answers),
      withEmailVerification: getWithEmailVerification(answers),
      emailProvider: answers.emailProvider,
      withOrganization: getWithOrganization(answers),
      execResult,
      inspection,
      dryRun: false,
      schemaPlan: plan.schemaPlan,
      envPlan: plan.envPlan,
      prismaState,
    });
  },
};

export { authGenerator };
export default authGenerator;
