/**
 * @dxgjs/auth-meta — Shared auth constants and utilities.
 *
 * Single source of truth for:
 * - OAuth providers (7 providers)
 * - Email provider presets (4 presets)
 * - Auth script catalog
 * - Path constants
 * - Placeholder secrets
 * - Better Auth config defaults (rate limiting, plugins order)
 * - Template path resolution
 */

import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { TemplateData } from "@dxgjs/templates";

// Paths
export const AUTH_CONFIG_PATH = "lib/auth.ts";
export const AUTH_CLIENT_PATH = "lib/auth-client.ts";
export const AUTH_ROUTES_PATH = "lib/auth-routes.ts";
export const GENERATE_ROUTES_PATH = "lib/generate-routes.ts";
export const GENERATED_ROUTES_PATH = "lib/generated-routes.ts";
export const EMAIL_DIR = "emails";
export const EMAIL_COMPONENTS_DIR = "emails/_components";
export const LIB_EMAIL_DIR = "lib/email";
export const PRISMA_SCHEMA_PATH = "prisma/schema.prisma";
export const ACTIONS_DIR = "actions";
export const HOOKS_DIR = "hooks";
export const COMPONENTS_AUTH_DIR = "components/auth";
export const COMPONENTS_AUTH_FORMS_DIR = "components/auth/forms";
export const COMPONENTS_AUTH_BUTTONS_DIR = "components/auth/buttons";
export const COMPONENTS_AUTH_CARDS_DIR = "components/auth/cards";
export const APP_AUTH_DIR = "app/(auth)";
export const APP_API_AUTH_DIR = "app/api/auth/[...all]";
export const DATA_DIR = "data";
export const SCRIPTS_DIR = "scripts";

// Better Auth version
export const BETTER_AUTH_VERSION = "^1.6.28";

// OAuth Providers
export interface OAuthProvider {
  key: string;
  displayName: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  hint: string;
}

export const oauthProviders: OAuthProvider[] = [
  {
    key: "github",
    displayName: "GitHub",
    clientIdEnv: "GITHUB_CLIENT_ID",
    clientSecretEnv: "GITHUB_CLIENT_SECRET",
    hint: "GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET",
  },
  {
    key: "google",
    displayName: "Google",
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    hint: "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET",
  },
  {
    key: "gitlab",
    displayName: "GitLab",
    clientIdEnv: "GITLAB_CLIENT_ID",
    clientSecretEnv: "GITLAB_CLIENT_SECRET",
    hint: "GITLAB_CLIENT_ID, GITLAB_CLIENT_SECRET",
  },
  {
    key: "discord",
    displayName: "Discord",
    clientIdEnv: "DISCORD_CLIENT_ID",
    clientSecretEnv: "DISCORD_CLIENT_SECRET",
    hint: "DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET",
  },
  {
    key: "twitter",
    displayName: "Twitter/X",
    clientIdEnv: "TWITTER_CLIENT_ID",
    clientSecretEnv: "TWITTER_CLIENT_SECRET",
    hint: "TWITTER_CLIENT_ID, TWITTER_CLIENT_SECRET",
  },
  {
    key: "microsoft",
    displayName: "Microsoft",
    clientIdEnv: "MICROSOFT_CLIENT_ID",
    clientSecretEnv: "MICROSOFT_CLIENT_SECRET",
    hint: "MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET",
  },
  {
    key: "apple",
    displayName: "Apple",
    clientIdEnv: "APPLE_CLIENT_ID",
    clientSecretEnv: "APPLE_CLIENT_SECRET",
    hint: "APPLE_CLIENT_ID, APPLE_CLIENT_SECRET",
  },
];

export const DEFAULT_OAUTH_PROVIDERS = ["github", "google"];

export function getOAuthProvider(key: string): OAuthProvider | undefined {
  return oauthProviders.find((p) => p.key === key);
}

export function isSupportedOAuthProvider(key: string): boolean {
  return oauthProviders.some((p) => p.key === key);
}

// Email Provider Presets
export interface EmailProviderPreset {
  key: string;
  displayName: string;
  host: string;
  port: string;
  secure: string;
  hint: string;
}

export const emailProviderPresets: EmailProviderPreset[] = [
  {
    key: "gmail",
    displayName: "Gmail (SMTP)",
    host: "smtp.gmail.com",
    port: "465",
    secure: "true",
    hint: "SMTP_HOST=smtp.gmail.com, PORT=465, SSL=true — requires Google App Password",
  },
  {
    key: "sendgrid",
    displayName: "SendGrid",
    host: "smtp.sendgrid.net",
    port: "587",
    secure: "false",
    hint: "SMTP_HOST=smtp.sendgrid.net, PORT=587, SSL=false — use API key as password",
  },
  {
    key: "mailgun",
    displayName: "Mailgun",
    host: "smtp.mailgun.org",
    port: "587",
    secure: "false",
    hint: "SMTP_HOST=smtp.mailgun.org, PORT=587, SSL=false — use SMTP credentials",
  },
  {
    key: "resend",
    displayName: "Resend (API)",
    host: "",
    port: "",
    secure: "",
    hint: "Uses RESEND_API_KEY — no SMTP config needed",
  },
  {
    key: "custom",
    displayName: "Custom SMTP",
    host: "",
    port: "",
    secure: "",
    hint: "Manual SMTP configuration — all fields required",
  },
];

export const DEFAULT_EMAIL_PROVIDER = "gmail";

export function getEmailProviderPreset(key: string): EmailProviderPreset | undefined {
  return emailProviderPresets.find((p) => p.key === key);
}

// Auth Scripts Catalog
export interface AuthScriptCatalogEntry {
  command: string;
  hint: string;
}

export const authScriptCatalog: Record<string, AuthScriptCatalogEntry> = {
  "auth:generate": {
    command: "pnpm dlx auth@latest generate --config ./lib/auth.ts --output ./prisma/new-schema.prisma --yes",
    hint: "Generate Better Auth Prisma schema from config",
  },
  "auth:migrate": {
    command: "pnpm dlx auth@latest migrate",
    hint: "Run Better Auth database migrations",
  },
  "auth:secret": {
    command: "pnpm dlx auth@latest secret",
    hint: "Generate secure BETTER_AUTH_SECRET",
  },
  "auth:info": {
    command: "pnpm dlx auth@latest info",
    hint: "Show Better Auth configuration info",
  },
  "routes:generate": {
    command: "tsx lib/generate-routes.ts",
    hint: "Generate type-safe auth route manifest (lib/generated-routes.ts)",
  },
  "update:blocklist": {
    command: "node scripts/update-blocklist.mjs",
    hint: "Update disposable email domains blocklist (data/disposable-domains.json)",
  },
  "email:dev": {
    command: "email dev --dir emails",
    hint: "Start React Email development server for template preview",
  },
  "email:test": {
    command: "tsx scripts/test-email.ts",
    hint: "Send test email to verify email configuration",
  },
};

export const RECOMMENDED_AUTH_SCRIPTS = [
  "auth:generate",
  "auth:migrate",
  "auth:secret",
  "routes:generate",
  "update:blocklist",
];

export function resolveAuthScripts(
  selection: string | string[],
): string[] {
  if (selection === "skip" || (Array.isArray(selection) && selection.length === 0)) {
    return [];
  }
  if (selection === "recommended") {
    return RECOMMENDED_AUTH_SCRIPTS;
  }
  if (Array.isArray(selection)) {
    return selection;
  }
  return selection.split(",").map((s) => s.trim()).filter(Boolean);
}

// Placeholder Secrets
export const placeholderSecrets: Record<string, string> = {
  BETTER_AUTH_SECRET: "REPLACE_WITH_AUTH_SECRET_COMMAND_OUTPUT",
  BETTER_AUTH_URL: "http://localhost:3000",
  SITE_URL: "http://localhost:3000",
  GITHUB_CLIENT_ID: "your-github-client-id",
  GITHUB_CLIENT_SECRET: "your-github-client-secret",
  GOOGLE_CLIENT_ID: "your-google-client-id",
  GOOGLE_CLIENT_SECRET: "your-google-client-secret",
  GITLAB_CLIENT_ID: "your-gitlab-client-id",
  GITLAB_CLIENT_SECRET: "your-gitlab-client-secret",
  DISCORD_CLIENT_ID: "your-discord-client-id",
  DISCORD_CLIENT_SECRET: "your-discord-client-secret",
  TWITTER_CLIENT_ID: "your-twitter-client-id",
  TWITTER_CLIENT_SECRET: "your-twitter-client-secret",
  MICROSOFT_CLIENT_ID: "your-microsoft-client-id",
  MICROSOFT_CLIENT_SECRET: "your-microsoft-client-secret",
  APPLE_CLIENT_ID: "your-apple-client-id",
  APPLE_CLIENT_SECRET: "your-apple-client-secret",
  SMTP_HOST: "smtp.example.com",
  SMTP_PORT: "587",
  SMTP_SECURE: "false",
  SMTP_USER: "your-smtp-user",
  SMTP_PASSWORD: "your-smtp-password",
  EMAIL_FROM: "",
  RESEND_API_KEY: "your-resend-api-key",
};

// Disposable Email Blocklist
export const DISPOSABLE_DOMAINS_URL =
  "https://raw.githubusercontent.com/VegaStack/disposable-email-domains/main/domains.json";
export const DISPOSABLE_DOMAINS_FILE = join(DATA_DIR, "disposable-domains.json");

/**
 * Generates a cryptographically secure random secret for BETTER_AUTH_SECRET.
 * Uses 32 bytes (256 bits) encoded as base64url (no padding).
 */
export function generateAuthSecret(): string {
  return randomBytes(32).toString("base64url");
}

// Argon2 Config
export const ARGON2_CONFIG = {
  type: "argon2id",
  memoryCost: 2 ** 16,
  timeCost: 3,
  parallelism: 1,
};

// Rate Limiting (OWASP Compliant)
export const rateLimitDefaults = {
  enabled: true,
  window: 60,
  max: 100,
  customRules: {
    "/sign-in/email": { window: 900, max: 5 },
    "/sign-in/social": { window: 900, max: 10 },
    "/sign-up/email": { window: 3600, max: 5 },
    "/sign-up/social": { window: 3600, max: 10 },
    "/request-password-reset": { window: 900, max: 1 },
    "/reset-password": { window: 900, max: 3 },
    "/verify-email": { window: 3600, max: 3 },
    "/send-verification-email": { window: 3600, max: 3 },
    "/two-factor/sign-in": { window: 900, max: 5 },
    "/two-factor/enable": { window: 900, max: 3 },
    "/two-factor/disable": { window: 900, max: 3 },
    "/revoke-session": { window: 60, max: 10 },
    "/revoke-sessions": { window: 3600, max: 5 },
    "/delete-user": { window: 3600, max: 3 },
    "/update-user": { window: 300, max: 10 },
    "/organization/*": { window: 3600, max: 3 },
  },
};

// Plugin Order (CRITICAL: nextCookies MUST be last)
export const authPluginOrder = [
  "lastLoginMethod",
  "twoFactor",
  "organization",
  "multiSession",
  "nextCookies",
] as const;

export const DEFAULT_SESSION_CONFIG = {
  cookieCache: { enabled: true, maxAge: 60 },
  multiSession: { maximumSessions: 3 },
};

// Template Path Resolution - robust approach that works even when inlined
import { sep, dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { existsSync } from "fs";

/**
 * Robust template base path resolution for auth templates.
 * Works in both source and dist contexts, even when inlined into main bundle.
 */
function resolveAuthTemplateBasePath(): string {
  const currentFileUrl = import.meta.url;
  let currentDir = dirname(fileURLToPath(currentFileUrl));

  // Traverse up to find the package root (where package.json has name @dxgjs/generators)
  while (currentDir !== resolve(currentDir, "..")) {
    const packageJsonPath = join(currentDir, "package.json");
    if (existsSync(packageJsonPath)) {
      try {
        const packageJson = JSON.parse(require("fs").readFileSync(packageJsonPath, "utf8"));
        if (packageJson.name === "@dxgjs/generators") {
          // Found the generators package root
          const isDist = currentDir.endsWith("dist") || currentDir.endsWith(`${sep}dist`);
          const templatesDir = isDist
            ? join(currentDir, "generators", "auth", "templates")
            : join(currentDir, "src", "generators", "auth", "templates");
          if (existsSync(templatesDir)) {
            return templatesDir;
          }
        }
      } catch {
        // Ignore parse errors, continue traversing
      }
    }
    currentDir = resolve(currentDir, "..");
  }

  // Fallback: use caller-based resolution (works when not inlined)
  const callerDir = dirname(fileURLToPath(import.meta.url));
  return join(callerDir, "templates");
}

const authTemplateBasePath = resolveAuthTemplateBasePath();

export const templateBasePath = authTemplateBasePath;

// Simple template resolver without validation (validation happens at use site)
export const getTemplatePath = (templateName: string): string => {
  return join(authTemplateBasePath, templateName);
};

// Better Auth Core Models (must exist in Prisma schema)
export const BETTER_AUTH_CORE_MODELS = [
  "User",
  "Session",
  "Account",
  "Verification",
  "TwoFactor",
  "VerificationContext",
] as const;

export const BETTER_AUTH_ORG_MODELS = [
  "Organization",
  "Member",
  "Invitation",
] as const;

export type BetterAuthCoreModel = (typeof BETTER_AUTH_CORE_MODELS)[number];
export type BetterAuthOrgModel = (typeof BETTER_AUTH_ORG_MODELS)[number];

// Dependency Specs
export const authDevDependencies = [
  "@types/node@^22.0.0",
  "tsx@^4.19.0",
  "@react-email/ui@^6.9.2",
  "react-email@^6.9.2",
] as const;

export const authDependencies = [
  "better-auth@^1.6.28",
  "argon2@^0.45.2",
  "nodemailer@^9.1.0",
  "@react-email/components@^1.0.12",
  "zod@^4.4.3",
  "react-hook-form@^7.53.0",
  "@hookform/resolvers@^3.9.0",
  "sonner@^2.0.0",
  "lucide-react@^0.460.0",
] as const;

export const authBuildApprovalNames = [
  "argon2",
  "esbuild",
] as const;

// Helper functions
export function computeAuthTemplateData(
  answers: Record<string, unknown>,
  _inspection?: AuthInspection,
): TemplateData {
  void _inspection;
  const plugins = (answers.plugins as string[]) ?? ["twoFactor", "lastLoginMethod"];
  const oauthProvidersSelected = (answers.socialProviders as string[]) ?? DEFAULT_OAUTH_PROVIDERS;
  const enableEmailPassword = answers.enableEmailPassword ?? true;
  const enableEmailVerification = answers.enableEmailVerification ?? true;
  const emailProvider = (answers.emailProvider as string) ?? DEFAULT_EMAIL_PROVIDER;
  const emailPreset = getEmailProviderPreset(emailProvider);
  const withOrganization = plugins.includes("organization");
  const with2FA = plugins.includes("twoFactor");
  const withMagicLink = plugins.includes("magicLink");
  const withPasskey = plugins.includes("passkey");
  const withAdmin = plugins.includes("admin");
  const authConfigPath = (answers.authHelperPath as string) ?? AUTH_CONFIG_PATH;
  const authClientPath = (answers.authClientPath as string) ?? AUTH_CLIENT_PATH;
  const emailDir = (answers.emailDir as string) ?? EMAIL_DIR;

  const year = new Date().getFullYear();
  const betterAuthSecret = generateAuthSecret();
  const siteUrl = "http://localhost:3000";
  const betterAuthUrl = "http://localhost:3000";

  return {
    year,
    betterAuthSecret,
    siteUrl,
    betterAuthUrl,
    enableEmailPassword,
    enableEmailVerification,
    with2FA,
    withEmailVerification: enableEmailVerification,
    withOrganization,
    withMagicLink,
    withPasskey,
    withAdmin,
    oauthProviders: oauthProvidersSelected,
    emailProvider,
    emailPreset,
    smtpHost: emailPreset?.host ?? "",
    smtpPort: emailPreset?.port ?? "",
    smtpSecure: emailPreset?.secure ?? "",
    usesResend: emailProvider === "resend",
    ...placeholderSecrets,
    rateLimit: rateLimitDefaults,
    pluginOrder: authPluginOrder,
    sessionConfig: DEFAULT_SESSION_CONFIG,
    authConfigPath,
    authClientPath,
    authRoutesPath: AUTH_ROUTES_PATH,
    generatedRoutesPath: GENERATED_ROUTES_PATH,
    emailDir,
    prismaSchemaPath: PRISMA_SCHEMA_PATH,
  };
}

// Types
export interface AuthInspection {
  packageJsonExists: boolean;
  authDepsDeclared: string[];
  authDevDepsDeclared: string[];
  authDepsMissing: string[];
  authDevDepsMissing: string[];
  authDepsSatisfied: string[];
  authDevDepsSatisfied: string[];
  schemaExists: boolean;
  schemaHasAuthModels: string[];
  schemaMissingAuthModels: string[];
  schemaHasOrgModels: boolean;
  authConfigExists: boolean;
  authClientExists: boolean;
  emailModuleExists: boolean;
  emailTemplatesExist: string[];
  authRoutesExist: boolean;
  generatedRoutesExist: boolean;
  actionsExist: boolean;
  hooksExist: boolean;
  componentsAuthExist: string[];
  pagesAuthExist: string[];
  envExists: boolean;
  envHasAuthSecrets: string[];
  envMissingAuthSecrets: string[];
  hasShadcnUi: boolean;
  hasTailwindV4: boolean;
  componentsJsonExists: boolean;
  blocklistExists: boolean;
}

export function emptyAuthInspection(): AuthInspection {
  return {
    packageJsonExists: false,
    authDepsDeclared: [],
    authDevDepsDeclared: [],
    authDepsMissing: [],
    authDevDepsMissing: [],
    authDepsSatisfied: [],
    authDevDepsSatisfied: [],
    schemaExists: false,
    schemaHasAuthModels: [],
    schemaMissingAuthModels: [...BETTER_AUTH_CORE_MODELS],
    schemaHasOrgModels: false,
    authConfigExists: false,
    authClientExists: false,
    emailModuleExists: false,
    emailTemplatesExist: [],
    authRoutesExist: false,
    generatedRoutesExist: false,
    actionsExist: false,
    hooksExist: false,
    componentsAuthExist: [],
    pagesAuthExist: [],
    envExists: false,
    envHasAuthSecrets: [],
    envMissingAuthSecrets: [],
    hasShadcnUi: false,
    hasTailwindV4: false,
    componentsJsonExists: false,
    blocklistExists: false,
  };
}