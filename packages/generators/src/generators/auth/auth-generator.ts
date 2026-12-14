// packages/generators/src/generators/auth/auth-generator.ts
// Main auth generator implementation - composes split modules
// Importers/callers: index.ts (re-exports as authGenerator)
// Affected API: authGenerator export (Generator interface)
// Data schemas: Generator, GeneratorContext from "../../types"
// User instruction: Mechanical split of auth/index.ts

import type { GeneratorContext, Generator } from "../../types";
import { intro, note, spinner, outro } from "@dxgjs/prompts";
import pc from "picocolors";
import { detectAuthState, getAuthConflictInfo } from "./detect-auth-state";
import { inspectAuth } from "./inspect";
import { detectPrismaState } from "../database/detect-prisma-state";
import { planAuth } from "./plan";
import { executeAuth } from "./execute";
import { verifyAuth } from "./verify";
import { summarizeAuth } from "./summarize";
import { authPrompts } from "./prompts";
import type { AuthAnswers } from "./types";
import { DEFAULT_OAUTH_PROVIDERS, DEFAULT_EMAIL_PROVIDER, AUTH_CONFIG_PATH, AUTH_CLIENT_PATH, EMAIL_DIR } from "./auth-meta";
import { validateRelativeTsPath, validateRelativeDirPath } from "./validation";
import { getOAuthProviders, getWith2FA, getWithEmailVerification, getWithOrganization } from "./types";

// Auth generator – satisfies the Generator interface.
// The run method executes the full pipeline: validate → plan → execute → verify → summarize.
export const authGenerator: Generator = {
  name: "auth",
  command: "auth",
  description: "Add Better Auth with React Email to Next.js App Router",
  prompts: authPrompts,
  async run(cliAnswers: Record<string, unknown>, context: GeneratorContext) {
    const ctx = context;
    const { dryRun, force, nonInteractive } = cliAnswers;
    ctx.force = force as boolean;
    ctx.dryRun = dryRun as boolean;
    ctx.nonInteractive = nonInteractive as boolean;

    // Show generator intro (right after logo, before prompts)
    // Always show - flows are wrapped with @clack/prompts
    intro(pc.bgCyan(pc.black(" DXG Auth Setup ")));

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
    s.stop(
      prismaState.installed
        ? `Found existing Prisma schema (${prismaState.provider ?? "unknown provider"})`
        : "No existing database found — auth will create schema",
    );

    if (prismaState.installed) {
      note(
        `Prisma schema detected at ${pc.cyan(prismaState.schemaPath ?? "prisma/schema.prisma")}.\n` +
          `Provider: ${pc.cyan(prismaState.provider ?? "unknown")}\n` +
          `The auth generator will ${pc.bold("merge")} Better Auth models into your existing schema\n` +
          `instead of creating a new one.`,
        "Database Prerequisite",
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
      const socialProviders =
        (cliAnswers["social-providers"] as string)
          ?.split(",")
          .filter(Boolean) ?? DEFAULT_OAUTH_PROVIDERS;
      const plugins = (cliAnswers.plugins as string)
        ?.split(",")
        .filter(Boolean) ?? ["twoFactor", "lastLoginMethod"];

      // Validate CLI-provided paths to prevent path traversal
      const rawHelperPath =
        (cliAnswers["auth-helper-path"] as string) ?? AUTH_CONFIG_PATH;
      const rawClientPath =
        (cliAnswers["auth-client-path"] as string) ?? AUTH_CLIENT_PATH;
      const rawEmailDir = (cliAnswers["email-dir"] as string) ?? EMAIL_DIR;

      const validatedHelperPath =
        validateRelativeTsPath(rawHelperPath) === undefined
          ? rawHelperPath
          : AUTH_CONFIG_PATH;
      const validatedClientPath =
        validateRelativeTsPath(rawClientPath) === undefined
          ? rawClientPath
          : AUTH_CLIENT_PATH;
      const validatedEmailDir =
        validateRelativeDirPath(rawEmailDir) === undefined
          ? rawEmailDir
          : EMAIL_DIR;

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
          (cliAnswers["auth-scripts"] as
            | "recommended"
            | "customize"
            | "skip") ?? "recommended",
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
      const dryRunExecResult: import("./types").AuthExecResult = {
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
        nonInteractive: ctx.nonInteractive ?? false,
        executionAnswers: answers,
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
      nonInteractive: ctx.nonInteractive ?? false,
      executionAnswers: answers,
    });
    return;
  },
};