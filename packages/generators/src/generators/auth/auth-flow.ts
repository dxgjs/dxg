/**
 * @dxgjs/auth-flow — Main auth setup flow orchestrator.
 *
 * Mirrors prisma-flow.ts pattern for dxg add db.
 * Orchestrates: detect → inspect → prompt → plan → execute → verify → summarize
 */

import type { GeneratorContext } from "../../types";
import pc from "picocolors";
import { outro, note, spinner, isCancel, multiselect, confirm, select, text } from "@dxgjs/prompts";
import {
  detectAuthState,
  getAuthConflictInfo,
  type AuthState,
} from "./detect-auth-state";
import { inspectAuth } from "./inspect";
import type { AuthInspection } from "./auth-meta";
import {
  planAuth,
  executeAuth,
  verifyAuth,
  summarizeAuth,
  type AuthAnswers,
} from "./index";
import {
  DEFAULT_OAUTH_PROVIDERS,
  emailProviderPresets,
  DEFAULT_EMAIL_PROVIDER,
  isSupportedOAuthProvider,
  AUTH_CONFIG_PATH,
  AUTH_CLIENT_PATH,
  EMAIL_DIR,
} from "./auth-meta";
import { detectPrismaState } from "../database/detect-prisma-state";

const RELATIVE_TS_PATH_REGEX = /^[a-zA-Z0-9_/-]+\.ts$/;
const RELATIVE_DIR_PATH_REGEX = /^[a-zA-Z0-9_/-]+$/;

function validateRelativeTsPath(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  if (value.startsWith("/") || value.includes("..")) {
    return "Must be a relative path inside the project (e.g., lib/auth.ts or src/lib/auth.ts)";
  }
  return RELATIVE_TS_PATH_REGEX.test(value) ? undefined : "Must end with .ts";
}

function validateRelativeDirPath(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  if (value.startsWith("/") || value.includes("..")) {
    return "Must be a relative directory path inside the project (e.g., lib/email)";
  }
  return RELATIVE_DIR_PATH_REGEX.test(value) ? undefined : "Must be a valid relative directory path";
}

/**
 * Interactive prompting for auth configuration.
 * Returns AuthAnswers with all user choices (11 prompts).
 */
export async function promptAuthAnswers(
  _ctx: GeneratorContext,
  authState: AuthState,
  _inspection: AuthInspection,
): Promise<AuthAnswers> {
  // Show detected state if existing auth found
  if (authState.installed) {
    note(
      `Existing Better Auth detected:\n` +
      `  OAuth Providers: ${authState.oauthProviders.length > 0 ? authState.oauthProviders.join(", ") : "none"}\n` +
      `  2FA: ${authState.has2FA ? "enabled" : "disabled"}\n` +
      `  Email Module: ${authState.hasEmailModule ? "yes" : "no"}`,
      "Current Configuration"
    );
  }

  // 1. Enable Email & Password (confirm)
  const enableEmailPasswordResult = await confirm({
    message: "Enable email & password authentication?",
    initialValue: true,
  });

  if (isCancel(enableEmailPasswordResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 2. Enable Email Verification (confirm) - only shown if enableEmailPassword is true
  let enableEmailVerificationResult = true;
  if (enableEmailPasswordResult) {
    const result = await confirm({
      message: "Enable email verification flows (sign-up, email change & verification callbacks)?",
      initialValue: true,
    });

    if (isCancel(result)) {
      outro(pc.red("Cancelled"));
      process.exit(0);
    }
    enableEmailVerificationResult = result;
  }

  // 3. Social OAuth Providers (multiselect)
  const socialProvidersResult = await multiselect({
    message: "Select social OAuth providers to configure (optional):",
    options: [
      { value: "github", label: "GitHub", hint: "Adds GITHUB_CLIENT_ID & SECRET to .env" },
      { value: "google", label: "Google", hint: "Adds GOOGLE_CLIENT_ID & SECRET to .env" },
      { value: "discord", label: "Discord", hint: "Adds DISCORD_CLIENT_ID & SECRET to .env" },
      { value: "microsoft", label: "Microsoft", hint: "Adds MICROSOFT_CLIENT_ID & SECRET to .env" },
      { value: "apple", label: "Apple", hint: "Adds APPLE_CLIENT_ID & SECRET to .env" },
      { value: "gitlab", label: "GitLab", hint: "Adds GITLAB_CLIENT_ID & SECRET to .env" },
      { value: "twitter", label: "X (Twitter)", hint: "Adds TWITTER_CLIENT_ID & SECRET to .env" },
    ],
    initialValues: DEFAULT_OAUTH_PROVIDERS,
    required: false,
  });

  if (isCancel(socialProvidersResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 4. Better Auth Plugins (multiselect)
  const pluginsResult = await multiselect({
    message: "Select Better Auth plugins to enable (optional):",
    options: [
      { value: "twoFactor", label: "Two-Factor (2FA)", hint: "TOTP + Email OTP & backup codes" },
      { value: "organization", label: "Organizations", hint: "Multi-tenant teams, roles & invites" },
      { value: "multiSession", label: "Multi-Session", hint: "Switch between multiple active accounts" },
      { value: "lastLoginMethod", label: "Last Login Method", hint: "Remember user's last sign-in provider" },
      { value: "magicLink", label: "Magic Link", hint: "Passwordless email sign-in" },
      { value: "passkey", label: "Passkeys", hint: "WebAuthn / biometric authentication" },
      { value: "admin", label: "Admin", hint: "User management, banning & impersonation" },
    ],
    initialValues: ["twoFactor", "lastLoginMethod", "multiSession"],
    required: false,
  });

  if (isCancel(pluginsResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 5. Email Provider (select)
  const emailProviderResult = await select({
    message: "Choose email provider preset:",
    initialValue: DEFAULT_EMAIL_PROVIDER,
    options: emailProviderPresets.map((p) => ({
      label: p.displayName,
      value: p.key,
      hint: p.hint,
    })),
  });

  if (isCancel(emailProviderResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 6. Next.js Middleware & Route Scanner (confirm)
  const addMiddlewareResult = await confirm({
    message: "Add Next.js middleware & route scanner ((public)/(protected) groups)?",
    initialValue: true,
  });

  if (isCancel(addMiddlewareResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 7. Server Auth Instance Path (text)
  const authHelperPathResult = await text({
    message: "Where should the Better Auth server instance be created?",
    placeholder: AUTH_CONFIG_PATH,
    initialValue: AUTH_CONFIG_PATH,
    validate: validateRelativeTsPath,
  });

  if (isCancel(authHelperPathResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 8. Client Auth Instance Path (text)
  const authClientPathResult = await text({
    message: "Where should the Better Auth React client be created?",
    placeholder: AUTH_CLIENT_PATH,
    initialValue: AUTH_CLIENT_PATH,
    validate: validateRelativeTsPath,
  });

  if (isCancel(authClientPathResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 9. Email Templates Directory (text)
  const emailDirResult = await text({
    message: "Where should the email templates & senders be created?",
    placeholder: EMAIL_DIR,
    initialValue: EMAIL_DIR,
    validate: validateRelativeDirPath,
  });

  if (isCancel(emailDirResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 10. Auth Scripts (select)
  const authScriptsResult = await select({
    message: "Configure auth scripts?",
    initialValue: "recommended",
    options: [
      { label: "Recommended", value: "recommended" },
      { label: "Customize", value: "customize" },
      { label: "Skip", value: "skip" },
    ],
  });

  if (isCancel(authScriptsResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 11. Install AI Agent Skills (confirm)
  const installAuthSkillsResult = await confirm({
    message: "Install Better Auth agent skills & docs?",
    initialValue: false,
  });

  if (isCancel(installAuthSkillsResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  return {
    enableEmailPassword: enableEmailPasswordResult as boolean,
    enableEmailVerification: enableEmailVerificationResult as boolean,
    socialProviders: socialProvidersResult as string[],
    plugins: pluginsResult as string[],
    emailProvider: emailProviderResult as string,
    addMiddleware: addMiddlewareResult as boolean,
    authHelperPath: authHelperPathResult as string,
    authClientPath: authClientPathResult as string,
    emailDir: emailDirResult as string,
    authScripts: authScriptsResult as "recommended" | "customize" | "skip",
    installAuthSkills: installAuthSkillsResult as boolean,
  };
}

/**
 * Validate OAuth providers against supported list.
 */
export function validateOAuthProviders(providers: string[]): {
  valid: string[];
  invalid: string[];
} {
  const valid: string[] = [];
  const invalid: string[] = [];

  for (const provider of providers) {
    if (isSupportedOAuthProvider(provider)) {
      valid.push(provider);
    } else {
      invalid.push(provider);
    }
  }

  return { valid, invalid };
}

/**
 * Main auth setup flow orchestrator.
 * Called from index.ts run() method.
 */
export async function setupAuthFlow(
  answers: AuthAnswers,
  ctx: GeneratorContext,
): Promise<void> {
  const s = spinner();

  // Step 1: Validate OAuth providers
  s.start("Validating OAuth providers...");
  const { valid, invalid } = validateOAuthProviders(answers.socialProviders);
  if (invalid.length > 0) {
    s.stop("Invalid providers found");
    outro(pc.red(`Unsupported OAuth providers: ${invalid.join(", ")}`));
    return;
  }
  s.stop(`Valid providers: ${valid.join(", ") || "none"}`);

  // Step 2: Detect existing database (Prisma) — prerequisite for auth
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

  // Step 3: Detect existing auth state
  s.start("Detecting existing auth configuration...");
  const authState = await detectAuthState(ctx);
  s.stop(authState.installed ? "Found existing Better Auth" : "No existing auth found");

  // Step 3: Conflict check
  if (authState.installed && !ctx.force) {
    const conflict = await getAuthConflictInfo(ctx, answers.socialProviders);
    if (conflict.hasConflict) {
      outro(pc.red("Conflict detected: ") + conflict.message);
      return;
    }
  }

  // Step 4: Deep inspection for idempotence
  s.start("Inspecting project...");
  const inspection = await inspectAuth(ctx);
  s.stop("Inspection complete");

  // Step 5: Plan
  s.start("Planning...");
  const plan = await planAuth(answers, ctx, inspection);
  s.stop("Plan ready");

  // Step 6: Execute (skip in dry-run)
  if (ctx.dryRun) {
    // Dry-run summary handled in index.ts
    return;
  }

  const execResult = await executeAuth(answers, ctx, plan, inspection);

  // Step 7: Verify
  s.start("Verifying...");
  const verification = await verifyAuth(answers, ctx, plan);
  s.stop(verification.passed ? "Verification passed" : "Verification failed");

  if (!verification.passed) {
    execResult.errors.push(...verification.failures);
  }

  // Step 8: Summarize
  const { getOAuthProviders, getWith2FA, getWithEmailVerification, getWithOrganization } = await import("./index");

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
}

/**
 * Non-interactive answers builder (for --non-interactive mode).
 */
export function buildNonInteractiveAnswers(options: {
  "social-providers"?: string;
  plugins?: string;
  "enable-email-password"?: boolean;
  "enable-email-verification"?: boolean;
  "email-provider"?: string;
  "add-middleware"?: boolean;
  "auth-helper-path"?: string;
  "auth-client-path"?: string;
  "email-dir"?: string;
  "auth-scripts"?: "recommended" | "customize" | "skip";
  "install-auth-skills"?: boolean;
}): AuthAnswers {
  // Validate CLI-provided paths to prevent path traversal
  const rawHelperPath = options["auth-helper-path"] ?? AUTH_CONFIG_PATH;
  const rawClientPath = options["auth-client-path"] ?? AUTH_CLIENT_PATH;
  const rawEmailDir = options["email-dir"] ?? EMAIL_DIR;

  const validatedHelperPath = validateRelativeTsPath(rawHelperPath) === undefined ? rawHelperPath : AUTH_CONFIG_PATH;
  const validatedClientPath = validateRelativeTsPath(rawClientPath) === undefined ? rawClientPath : AUTH_CLIENT_PATH;
  const validatedEmailDir = validateRelativeDirPath(rawEmailDir) === undefined ? rawEmailDir : EMAIL_DIR;

  return {
    enableEmailPassword: options["enable-email-password"] ?? true,
    enableEmailVerification: options["enable-email-verification"] ?? true,
    socialProviders: options["social-providers"]?.split(",").filter(Boolean) ?? DEFAULT_OAUTH_PROVIDERS,
    plugins: options.plugins?.split(",").filter(Boolean) ?? ["twoFactor", "lastLoginMethod", "multiSession"],
    emailProvider: options["email-provider"] ?? DEFAULT_EMAIL_PROVIDER,
    addMiddleware: options["add-middleware"] ?? true,
    authHelperPath: validatedHelperPath,
    authClientPath: validatedClientPath,
    emailDir: validatedEmailDir,
    authScripts: options["auth-scripts"] ?? "recommended",
    installAuthSkills: options["install-auth-skills"] ?? false,
  };
}