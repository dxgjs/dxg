// packages/generators/src/generators/auth/summarize.ts
// Summarization logic for auth generator using TerminalRenderer
// Importers/callers: auth-generator.ts (uses summarizeAuth), index.ts (re-exports)
// Affected API: summarizeAuth function
// Data schemas: AuthSummaryData from "./types"
// User instruction: Mechanical split of auth/index.ts

import type { AuthSummaryData } from "./types";
import {
  TerminalRenderer,
  type OperationSummaryData,
  type NextStepsData,
  type OutroData,
} from "@dxgjs/terminal";
import pc from "picocolors";
import { oauthProviders, emailProviderPresets } from "./auth-meta";

export async function summarizeAuth(data: AuthSummaryData): Promise<void> {
  const {
    execResult,
    dryRun,
    detectedProvider,
    requestedProviders,
    emailProvider,
    prismaState,
    schemaPlan,
  } = data;

  // Build OperationSummaryData
  const pm = execResult.packageManager ?? "unknown";
  // For command prefix in dry-run: use fallback (npm) when detected is "unknown"
  // This ensures commands show "npx ..." instead of "unknown ..."
  const pmForCommands = pm === "unknown" && dryRun ? "npm" : pm;
  const existingAuthSetup = detectedProvider ? "detected" : "none";
  const existingPrismaSetup = prismaState?.installed
    ? `Prisma ${prismaState.provider ?? "unknown"}`
    : "none";

  // Filter out prisma/schema.prisma if Prisma already existed (schemaAction = appended)
  const createdFilesToShow = execResult.createdFiles.filter(
    (f) =>
      !(f === "prisma/schema.prisma" && execResult.schemaAction === "appended"),
  );

  const schemaAction =
    execResult.schemaAction !== "skipped"
      ? execResult.schemaAction === "generated"
        ? "generated"
        : "appended"
      : "skipped";

  const envAction =
    execResult.envAction !== "skipped"
      ? execResult.envAction === "created"
        ? "created"
        : execResult.envAction === "appended"
          ? "appended"
          : "preserved"
      : "skipped";

  const commandsRun =
    execResult.commandsRun.length > 0
      ? execResult.commandsRun.map((c) => {
          const normalized = c.replace(/^\$\s*/, "");
          if (
            normalized.startsWith("pnpm ") ||
            normalized.startsWith("npm ") ||
            normalized.startsWith("yarn ") ||
            normalized.startsWith("bunx ") ||
            normalized.startsWith("npx ")
          ) {
            return normalized;
          }
          const pmCmd = pmForCommands === "bun" ? "bunx" : pmForCommands === "npm" ? "npx" : pmForCommands;
          return `${pmCmd} ${normalized}`;
        })
      : [];

  const summaryData: OperationSummaryData = {
    title: dryRun ? "Operation Summary" : "Operation Summary",
    detected: existingAuthSetup,
    prismaSetup: existingPrismaSetup,
    requested: requestedProviders,
    created: createdFilesToShow,
    updated: execResult.updatedFiles,
    schemaAction: schemaAction as "created" | "merged" | "skipped",
    addedModels: schemaPlan?.addedModels ?? [],
    updatedModels: schemaPlan?.updatedModels ?? [],
    preservedModels: schemaPlan?.preservedModels ?? [],
    envAction: envAction as "created" | "appended" | "preserved" | "skipped",
    scriptsAdded: execResult.scriptsAdded,
    commandsRun: commandsRun,
    skipped: execResult.skippedFiles,
    conflicts: execResult.conflictFiles,
    errors: execResult.errors,
    warnings: [],
    dryRun,
    packageManager: pm,
    generatorType: "auth",
    // Auth-specific fields for detailed summary
    socialProviders: data.executionAnswers?.socialProviders ?? [],
    plugins: data.executionAnswers?.plugins ?? [],
    emailProvider: data.executionAnswers?.emailProvider ?? "none",
    hasMiddleware: data.executionAnswers?.addMiddleware ?? false,
    hasEmailPassword: data.executionAnswers?.enableEmailPassword ?? false,
    hasEmailVerification: data.executionAnswers?.enableEmailVerification ?? false,
  };

  // Build NextStepsData
  const steps: NextStepsData["steps"] = [];
  let stepNumber = 1;

  if (requestedProviders.length > 0) {
    // Group ALL OAuth providers under ONE step (step 1)
    const envLines: string[] = [];
    for (const p of requestedProviders) {
      const prov = oauthProviders.find((op) => op.key === p);
      if (prov) {
        envLines.push(`${prov.clientIdEnv}=your-client-id`);
        envLines.push(`${prov.clientSecretEnv}=your-client-secret`);
      }
    }
    steps.push({
      number: stepNumber++,
      title: "Configure OAuth credentials in .env:",
      envLines,
    });
  }

  if (emailProvider !== "resend") {
    steps.push({
      number: stepNumber++,
      title: "Configure email credentials in .env:",
      envLines: [
        "SMTP_HOST=your-smtp-host",
        "SMTP_PORT=587",
        "SMTP_USER=your-user",
        "SMTP_PASSWORD=your-password",
        "EMAIL_FROM=noreply@yourdomain.com",
      ],
    });
  } else {
    steps.push({
      number: stepNumber++,
      title: "Configure Resend in .env:",
      envLines: [
        "RESEND_API_KEY=your-api-key",
        "EMAIL_FROM=noreply@yourdomain.com",
      ],
    });
  }

  steps.push(
    {
      number: stepNumber++,
      title: "Generate Better Auth Prisma schema:",
      command: "pnpm auth:generate",
    },
    {
      number: stepNumber++,
      title: "Apply schema to database:",
      command: "pnpm db:push",
    },
    {
      number: stepNumber++,
      title: "Generate Prisma Client:",
      command: "pnpm db:generate",
    },
    {
      number: stepNumber++,
      title: "Generate type-safe auth routes:",
      command: "pnpm routes:generate",
    },
    {
      number: stepNumber++,
      title: "Start dev server and test:",
      command: "pnpm dev",
      instruction: `Then visit ${pc.underline("http://localhost:3000/sign-in")}`,
    },
  );

  const tips: string[] = [];
  // Add any provider-specific tips

  const nextStepsData: NextStepsData = {
    steps,
    tips,
    // No docsUrl - don't show docs link
  };

  // Build OutroData - match AVANT format
  const socialProvidersList = data.executionAnswers?.socialProviders ?? [];
  const pluginsList = data.executionAnswers?.plugins ?? [];
  const emailProviderValue = data.executionAnswers?.emailProvider ?? "none";
  const hasMiddleware = data.executionAnswers?.addMiddleware ?? false;
  const hasEmailPassword = data.executionAnswers?.enableEmailPassword ?? false;
  const hasEmailVerification = data.executionAnswers?.enableEmailVerification ?? false;

  // Get display name for email provider
  const emailPreset = emailProviderPresets.find((p) => p.key === emailProviderValue);
  const emailProviderDisplay = emailPreset?.displayName ?? emailProviderValue;

  let outroMessage = pc.green("✓ Auth setup complete!") + "\n";
  outroMessage += `Social providers: ${socialProvidersList.length > 0 ? pc.cyan(socialProvidersList.join(", ")) : pc.dim("none")}`;
  outroMessage += ` | Plugins: ${pluginsList.length > 0 ? pc.cyan(pluginsList.join(", ")) : pc.dim("none")}`;
  outroMessage += ` | Email: ${pc.cyan(emailProviderDisplay)}`;
  outroMessage += ` | Middleware: ${hasMiddleware ? pc.green("yes") : pc.dim("no")}`;
  outroMessage += ` | Email/Password: ${hasEmailPassword ? pc.green("yes") : pc.dim("no")}`;
  outroMessage += ` | Email verification: ${hasEmailVerification ? pc.green("yes") : pc.dim("no")}`;

  const outroData: OutroData = {
    success: execResult.errors.length === 0,
    dryRun,
    generatorType: "auth",
    socialProviders: socialProvidersList,
    plugins: pluginsList,
    emailProvider: emailProviderDisplay,
    hasMiddleware,
    hasEmailPassword,
    hasEmailVerification,
    customMessage: outroMessage,
  };

  // Render complete flow
  TerminalRenderer.renderCompleteFlow({
    summary: summaryData,
    nextSteps: nextStepsData,
    outro: outroData,
  });
}