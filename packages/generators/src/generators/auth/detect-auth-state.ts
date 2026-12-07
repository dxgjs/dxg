/**
 * @dxgjs/detect-auth-state — Read-only detection of existing Better Auth installation.
 *
 * Mirrors detect-prisma-state.ts pattern for dxg add db.
 * Pure inspection — no side effects, no writes.
 */

import type { GeneratorContext } from "../../types";
import {
  AUTH_CONFIG_PATH,
  AUTH_CLIENT_PATH,
  AUTH_ROUTES_PATH,
  GENERATED_ROUTES_PATH,
  EMAIL_DIR,
  LIB_EMAIL_DIR,
  PRISMA_SCHEMA_PATH,
  BETTER_AUTH_CORE_MODELS,
} from "./auth-meta";

export interface AuthState {
  installed: boolean;
  provider: string | null;
  hasEmailModule: boolean;
  has2FA: boolean;
  oauthProviders: string[];
  schemaModels: string[];
  configPath: string | null;
  clientPath: string | null;
  routesPath: string | null;
  generatedRoutesPath: string | null;
  emailDirExists: boolean;
  libEmailExists: boolean;
}

/**
 * Convert readFile result (string | NonSharedBuffer) to string.
 */
function readFileAsString(content: string | NonSharedBuffer): string {
  return typeof content === "string" ? content : content.toString();
}

export async function detectAuthState(ctx: GeneratorContext): Promise<AuthState> {
  const fs = ctx.fs;

  // Check auth config
  const authConfigExists = await fs.pathExists(AUTH_CONFIG_PATH);
  const authClientExists = await fs.pathExists(AUTH_CLIENT_PATH);
  const authRoutesExists = await fs.pathExists(AUTH_ROUTES_PATH);
  const generatedRoutesExists = await fs.pathExists(GENERATED_ROUTES_PATH);

  // Check email module
  const emailDirExists = await fs.pathExists(EMAIL_DIR);
  const libEmailExists = await fs.pathExists(LIB_EMAIL_DIR);

  // Check Prisma schema for Better Auth models
  let schemaModels: string[] = [];
  const schemaExists = await fs.pathExists(PRISMA_SCHEMA_PATH);
  if (schemaExists) {
    const schemaContent = await fs.readFile(PRISMA_SCHEMA_PATH);
    schemaModels = extractModelsFromSchema(readFileAsString(schemaContent));
  }

  // Check installed packages
  const pkgJsonExists = await fs.pathExists("package.json");
  let hasBetterAuth = false;
  let hasPrismaAdapterPg = false;
  let hasNodemailer = false;
  let hasReactEmail = false;
  if (pkgJsonExists) {
    const pkg = await fs.readJson<Record<string, unknown>>("package.json");
    const allDeps = {
      ...(pkg.dependencies as Record<string, string> ?? {}),
      ...(pkg.devDependencies as Record<string, string> ?? {}),
    };
    hasBetterAuth = "better-auth" in allDeps;
    hasPrismaAdapterPg = "@prisma/adapter-pg" in allDeps;
    hasNodemailer = "nodemailer" in allDeps;
    hasReactEmail = "@react-email/components" in allDeps || "react-email" in allDeps;
  }

  const installed =
    authConfigExists &&
    hasBetterAuth &&
    hasPrismaAdapterPg &&
    BETTER_AUTH_CORE_MODELS.every((m) => schemaModels.includes(m));

  // Detect OAuth providers from auth config if exists
  let oauthProviders: string[] = [];
  let has2FA = false;
  if (authConfigExists) {
    const configContent = await fs.readFile(AUTH_CONFIG_PATH);
    oauthProviders = detectOAuthProviders(readFileAsString(configContent));
    has2FA = detectTwoFactor(readFileAsString(configContent));
  }

  const hasEmailModule = emailDirExists && libEmailExists && hasNodemailer && hasReactEmail;

  return {
    installed,
    provider: installed ? "better-auth" : null,
    hasEmailModule,
    has2FA,
    oauthProviders,
    schemaModels,
    configPath: authConfigExists ? AUTH_CONFIG_PATH : null,
    clientPath: authClientExists ? AUTH_CLIENT_PATH : null,
    routesPath: authRoutesExists ? AUTH_ROUTES_PATH : null,
    generatedRoutesPath: generatedRoutesExists ? GENERATED_ROUTES_PATH : null,
    emailDirExists,
    libEmailExists,
  };
}

function extractModelsFromSchema(schemaContent: string): string[] {
  const models: string[] = [];
  const modelRegex = /model\s+(\w+)\s*{/g;
  let match;
  while ((match = modelRegex.exec(schemaContent)) !== null) {
    models.push(match[1]);
  }
  return models;
}

function detectOAuthProviders(configContent: string): string[] {
  const providers: string[] = [];
  const providerKeys = [
    "github",
    "google",
    "gitlab",
    "discord",
    "twitter",
    "microsoft",
    "apple",
  ];

  for (const provider of providerKeys) {
    // Check for provider() call or provider: { ... }
    const patterns = [
      new RegExp(`${provider}\\(`),
      new RegExp(`${provider}:\\s*{`),
      new RegExp(`"${provider}"`),
      new RegExp(`'${provider}'`),
    ];
    if (patterns.some((p) => p.test(configContent))) {
      providers.push(provider);
    }
  }
  return providers;
}

function detectTwoFactor(configContent: string): boolean {
  const patterns = [
    /twoFactor\s*\(/,
    /twoFactor:\s*{/,
    /"twoFactor"/,
    /'twoFactor'/,
    /twoFactorPlugin/,
  ];
  return patterns.some((p) => p.test(configContent));
}

export async function hasExistingAuthConfig(ctx: GeneratorContext): Promise<boolean> {
  const state = await detectAuthState(ctx);
  return state.installed;
}

export async function getAuthConflictInfo(
  ctx: GeneratorContext,
  requestedOAuthProviders: string[],
): Promise<{
  hasConflict: boolean;
  existingProviders: string[];
  conflictingProviders: string[];
  message: string;
}> {
  const state = await detectAuthState(ctx);
  if (!state.installed) {
    return { hasConflict: false, existingProviders: [], conflictingProviders: [], message: "" };
  }

  const conflictingProviders = requestedOAuthProviders.filter((p) =>
    state.oauthProviders.includes(p),
  );

  if (conflictingProviders.length > 0) {
    return {
      hasConflict: true,
      existingProviders: state.oauthProviders,
      conflictingProviders,
      message:
        `Better Auth already configured with providers: ${state.oauthProviders.join(", ")}. ` +
        `Requested providers already configured: ${conflictingProviders.join(", ")}. ` +
        `Use --force to overwrite or choose different providers.`,
    };
  }

  return {
    hasConflict: false,
    existingProviders: state.oauthProviders,
    conflictingProviders: [],
    message: "",
  };
}