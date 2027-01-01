import { join } from "node:path";

import type { GeneratorContext } from "../../types";
import {
  BETTER_AUTH_CORE_MODELS,
  BETTER_AUTH_ORG_MODELS,
  PRISMA_SCHEMA_PATH,
  oauthProviders,
  emailProviderPresets,
  placeholderSecrets,
  authScriptCatalog,
  RECOMMENDED_AUTH_SCRIPTS,
  generateAuthSecret,
} from "./auth-meta";
import { mergeAuthSchema, generateFullAuthSchema } from "./merge-schema";
import type { AuthInspection } from "./auth-meta";
import type {
  AuthAnswers,
  AuthPlan,
  SchemaPlan,
  EnvPlan,
  ScriptPlan,
  VerificationPlan,
} from "./types";
import { getOAuthProviders, getWithOrganization } from "./types";

/**
 * Main planning function - computes the full AuthPlan from answers and inspection.
 */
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
    buildApprovals: ["argon2", "esbuild"],
  };
}

async function computeFilePlan(
  ctx: GeneratorContext,
  _answers: AuthAnswers,
  inspection: AuthInspection,
): Promise<AuthPlan["filePlan"]> {
  const fs = ctx.fs;
  const files: AuthPlan["filePlan"] = [];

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
    let action: AuthPlan["filePlan"][0]["action"];
    let reason: string;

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
): Promise<SchemaPlan> {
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
): Promise<EnvPlan> {
  const fs = ctx.fs;
  const varsToAdd: Record<string, string> = {};
  const varsToUpdate: Record<string, string> = {};
  const warnings: string[] = [];

  const coreVars = {
    BETTER_AUTH_SECRET: generateAuthSecret(),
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
    emailVars.EMAIL_FROM = "your-from-email@example.com";
  } else if (answers.emailProvider === "custom") {
    // Custom SMTP: all fields are required, user must provide values
    emailVars.SMTP_HOST = "your-smtp-host";
    emailVars.SMTP_PORT = "587";
    emailVars.SMTP_SECURE = "false";
    emailVars.SMTP_USER = "your-smtp-user";
    emailVars.SMTP_PASSWORD = "your-smtp-password";
    emailVars.EMAIL_FROM = "your-from-email";
  } else if (emailPreset) {
    emailVars.SMTP_HOST = emailPreset.host;
    emailVars.SMTP_PORT = emailPreset.port;
    emailVars.SMTP_SECURE = emailPreset.secure;
    emailVars.SMTP_USER = "your-smtp-user";
    emailVars.SMTP_PASSWORD = "your-smtp-password";
    // EMAIL_FROM is optional; only add if user provides it
  }

  const allVars = { ...coreVars, ...oauthVars, ...emailVars };

  if (inspection.envExists) {
    const envContentRaw = await fs.readFile(join(ctx.awareness.projectRoot, ".env"));
    const envContent = readFileAsString(envContentRaw);
    for (const [key, value] of Object.entries(allVars)) {
      // Use anchored regex to avoid partial key matches (e.g., MY_DATABASE_URL vs DATABASE_URL)
      const hasKey = getEnvValue(envContent, key) !== null;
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
    const gitignoreExists = await fs.pathExists(join(ctx.awareness.projectRoot, ".gitignore"));
    if (gitignoreExists) {
      const gitignoreContentRaw = await fs.readFile(join(ctx.awareness.projectRoot, ".gitignore"));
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

export function readFileAsString(content: string | Uint8Array): string {
  return typeof content === "string" ? content : Buffer.from(content).toString();
}

export function getEnvValue(content: string, key: string): string | null {
  const regex = new RegExp(`^${key}\\s*=\\s*(.*)$`, "m");
  const match = content.match(regex);
  return match ? match[1].trim() : null;
}

export function isPlaceholderValue(key: string, value: string): boolean {
  const placeholder = placeholderSecrets[key];
  if (!placeholder) return false;
  return value.includes("your-") || value === placeholder;
}

function computeScriptPlan(inspection: AuthInspection): ScriptPlan {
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

function computeVerificationPlan(): VerificationPlan {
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

// Re-export accessor functions for backwards compatibility
export { getOAuthProviders, getWith2FA, getWithEmailVerification, getWithOrganization } from "./types";