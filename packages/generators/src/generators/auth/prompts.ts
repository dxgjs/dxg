// packages/generators/src/generators/auth/prompts.ts
// Prompt definitions for auth generator
// Importers/callers: index.ts (authPrompts), auth-flow.ts (uses authPrompts for interactive flow), auth-generator.ts (uses authPrompts)
// Affected API: authPrompts array
// Data schemas: GeneratorPrompt[] from "../../types"
// User instruction: Mechanical split of auth/index.ts

import { GeneratorPrompt } from "../../types";
import {
  emailProviderPresets,
  DEFAULT_EMAIL_PROVIDER,
  authScriptCatalog,
  RECOMMENDED_AUTH_SCRIPTS,
  AUTH_CONFIG_PATH,
  AUTH_CLIENT_PATH,
  EMAIL_DIR,
} from "./auth-meta";
import { validateRelativeTsPath, validateRelativeDirPath } from "./validation";
import { multiselect, isCancel } from "@dxgjs/prompts";

// Prompt questions for the auth generator
export const authPrompts: GeneratorPrompt[] = [
  // 1. Email & Password
  {
    type: "confirm" as const,
    name: "enableEmailPassword",
    message: "Should email & password authentication be enabled?",
    helpDescription: "Enable email & password authentication",
    default: true,
  },

  // 2. Full Email Verification flow (sign-up, email change, verification callbacks)
  // (only shown in run() when enableEmailPassword === true)
  {
    type: "confirm" as const,
    name: "enableEmailVerification",
    message:
      "Should email verification flows (sign-up, email change & verification callbacks) be enabled?",
    helpDescription: "Enable email verification flows (sign-up, email change, verification callbacks)",
    default: true,
  },

  // 3. Social OAuth providers (handled as multiselect in auth-flow.ts)
  {
    type: "select" as const,
    name: "socialProviders",
    message: "Which social OAuth providers would you like to configure (optional)?",
    helpDescription: "Enable comma-separated social OAuth providers (github,google,discord,microsoft,apple,gitlab,twitter)",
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
    message: "Which Better Auth plugins would you like to enable (optional)?",
    helpDescription: "Enable comma-separated Better Auth plugins (twoFactor,organization,multiSession,lastLoginMethod,magicLink,passkey,admin)",
    default: "twoFactor,lastLoginMethod",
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
    message: "Which email provider preset would you like to use?",
    helpDescription: "Select email provider preset (gmail, sendgrid, mailgun, resend, custom)",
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
    message:
      "Should Next.js middleware & route scanner ((public)/(protected) groups) be added?",
    helpDescription: "Add Next.js middleware & route scanner ((public)/(protected) groups)",
    default: true,
  },

  // 7. Server auth instance path (mirrors helperPath in databasePrompts)
  {
    type: "text" as const,
    name: "authHelperPath",
    message: "Where should the Better Auth server instance be created?",
    helpDescription: "Set path for the Better Auth server instance (relative to workspace root)",
    default: AUTH_CONFIG_PATH, // "lib/auth.ts"
    initialValue: AUTH_CONFIG_PATH,
    validate: validateRelativeTsPath,
  },

  // 8. Client auth instance path
  {
    type: "text" as const,
    name: "authClientPath",
    message: "Where should the Better Auth React client be created?",
    helpDescription: "Set path for the Better Auth React client (relative to workspace root)",
    default: AUTH_CLIENT_PATH, // "lib/auth-client.ts"
    initialValue: AUTH_CLIENT_PATH,
    validate: validateRelativeTsPath,
  },

  // 9. Email templates & senders directory
  {
    type: "text" as const,
    name: "emailDir",
    message: "Where should the email templates & senders be created?",
    helpDescription: "Set directory for email templates & senders (relative to workspace root)",
    default: EMAIL_DIR, // "emails"
    initialValue: EMAIL_DIR,
    validate: validateRelativeDirPath,
  },

  // 10. Auth scripts in package.json
  {
    type: "select" as const,
    name: "authScripts",
    message: "How would you like to configure auth scripts?",
    helpDescription: "Configure auth scripts mode (recommended, customize, skip)",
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
    message: "Should Better Auth agent skills & docs be installed?",
    helpDescription: "Install Better Auth agent skills & docs",
    default: false,
  },
];

/** Runs the interactive part of the customize branch (the multiselect).
 * User already opted in by choosing "Customize", so no gate needed.
 * Uses required: true with a clear hint since empty selection = "Skip" was the alternative. */
export async function promptCustomScripts(
  _providerKey: string,
  _ctx: import("../../types").GeneratorContext,
): Promise<string[]> {
  const offered = Object.keys(authScriptCatalog).filter((k) =>
    RECOMMENDED_AUTH_SCRIPTS.includes(k),
  );
  const selected = await multiselect({
    message: "Select auth scripts to add (Space to select, Enter to confirm)",
    options: offered.map((name) => ({
      label: name,
      value: name,
      hint: authScriptCatalog[name].hint,
    })),
    initialValues: RECOMMENDED_AUTH_SCRIPTS,
    required: true,
  });
  if (isCancel(selected)) {
    throw selected;
  }
  return selected as string[];
}