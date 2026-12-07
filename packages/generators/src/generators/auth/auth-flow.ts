/**
 * @dxgjs/auth-flow — Main auth setup flow orchestrator.
 *
 * Mirrors prisma-flow.ts pattern for dxg add db.
 * Orchestrates: detect → inspect → prompt → plan → execute → verify → summarize
 */

import type { GeneratorContext } from "../../types";
import pc from "picocolors";
import { intro, outro, note, spinner, isCancel, multiselect, confirm, select } from "@dxgjs/prompts";
import {
  detectAuthState,
  getAuthConflictInfo,
  type AuthState,
} from "./detect-auth-state";
import { inspectAuth, type AuthInspection } from "./inspect";
import {
  planAuth,
  executeAuth,
  verifyAuth,
  summarizeAuth,
  type AuthAnswers,
  type AuthPlan,
  type AuthExecResult,
} from "./index";
import {
  oauthProviders,
  DEFAULT_OAUTH_PROVIDERS,
  emailProviderPresets,
  DEFAULT_EMAIL_PROVIDER,
  isSupportedOAuthProvider,
} from "./auth-meta";

/**
 * Interactive prompting for auth configuration.
 * Returns AuthAnswers with all user choices.
 */
export async function promptAuthAnswers(
  ctx: GeneratorContext,
  authState: AuthState,
  inspection: AuthInspection,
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

  // 1. OAuth Providers (multiselect)
  const oauthProvidersResult = await multiselect({
    message: "Select OAuth providers to enable:",
    hint: "Space to select, Enter to confirm. Requires client ID/secret in .env",
    options: oauthProviders.map((p) => ({
      name: p.displayName,
      value: p.key,
      hint: p.hint,
    })),
    initialValues: authState.oauthProviders.length > 0 ? authState.oauthProviders : DEFAULT_OAUTH_PROVIDERS,
    required: false,
  });

  if (isCancel(oauthProvidersResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 2. Two-Factor Authentication (confirm)
  const with2FAResult = await confirm({
    message: "Enable Two-Factor Authentication (TOTP + Email OTP)?",
    default: authState.has2FA ?? true,
  });

  if (isCancel(with2FAResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 3. Email Verification (confirm)
  const withEmailVerificationResult = await confirm({
    message: "Require email verification for all accounts?",
    default: true,
  });

  if (isCancel(withEmailVerificationResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  // 4. Email Provider (select)
  const emailProviderResult = await select({
    message: "Choose email provider preset:",
    default: DEFAULT_EMAIL_PROVIDER,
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

  // 5. Organization support (confirm) - out of scope for v1 but keeping for future
  const withOrganizationResult = await confirm({
    message: "Include Organization/Team support?",
    default: false,
  });

  if (isCancel(withOrganizationResult)) {
    outro(pc.red("Cancelled"));
    process.exit(0);
  }

  return {
    oauthProviders: oauthProvidersResult as string[],
    with2FA: with2FAResult as boolean,
    withEmailVerification: withEmailVerificationResult as boolean,
    emailProvider: emailProviderResult as string,
    withOrganization: withOrganizationResult as boolean,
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
  const { valid, invalid } = validateOAuthProviders(answers.oauthProviders);
  if (invalid.length > 0) {
    s.stop("Invalid providers found");
    outro(pc.red(`Unsupported OAuth providers: ${invalid.join(", ")}`));
    return;
  }
  s.stop(`Valid providers: ${valid.join(", ") || "none"}`);

  // Step 2: Detect existing auth state
  s.start("Detecting existing auth configuration...");
  const authState = await detectAuthState(ctx);
  s.stop(authState.installed ? "Found existing Better Auth" : "No existing auth found");

  // Step 3: Conflict check
  if (authState.installed && !ctx.force) {
    const conflict = await getAuthConflictInfo(ctx, answers.oauthProviders);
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

  const execResult = await executeAuth(answers, ctx, plan);

  // Step 7: Verify
  s.start("Verifying...");
  const verification = await verifyAuth(answers, ctx, plan);
  s.stop(verification.passed ? "Verification passed" : "Verification failed");

  if (!verification.passed) {
    execResult.errors.push(...verification.failures);
  }

  // Step 8: Summarize
  await summarizeAuth({
    detectedProvider: authState.provider,
    requestedProviders: answers.oauthProviders,
    with2FA: answers.with2FA,
    withEmailVerification: answers.withEmailVerification,
    emailProvider: answers.emailProvider,
    withOrganization: answers.withOrganization,
    execResult,
    inspection,
    dryRun: false,
  });
}

/**
 * Non-interactive answers builder (for --non-interactive mode).
 */
export function buildNonInteractiveAnswers(options: {
  oauth?: string;
  "with-2fa"?: boolean;
  "with-email-verification"?: boolean;
  "email-provider"?: string;
  "with-org"?: boolean;
}): AuthAnswers {
  return {
    oauthProviders: options.oauth?.split(",").filter(Boolean) ?? DEFAULT_OAUTH_PROVIDERS,
    with2FA: options["with-2fa"] ?? true,
    withEmailVerification: options["with-email-verification"] ?? true,
    emailProvider: options["email-provider"] ?? DEFAULT_EMAIL_PROVIDER,
    withOrganization: options["with-org"] ?? false,
  };
}