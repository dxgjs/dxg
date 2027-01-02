/**
 * Auth checks for dxg doctor.
 * Validates Better Auth configuration, secrets, provider consistency, and VerificationContext model.
 * Aligned with the auth generator's actual behavior.
 */

import type { DoctorContext, DoctorCheckResult, DoctorCategory } from '../types';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { toDisplayPath } from '../utils/paths';
import { SUGGESTED_ADD_AUTH_COMMAND } from '../constants';

const AUTH_CHECKS = {
  'auth:better-auth-config': {
    name: 'Better Auth config exists',
    category: 'auth' as DoctorCategory,
  },
  'auth:better-auth-secret': {
    name: 'BETTER_AUTH_SECRET configured',
    category: 'auth' as DoctorCategory,
  },
  'auth:better-auth-url': {
    name: 'BETTER_AUTH_URL configured',
    category: 'auth' as DoctorCategory,
  },
  'auth:provider-consistency': {
    name: 'OAuth provider env vars present',
    category: 'auth' as DoctorCategory,
  },
  'auth:verification-context-model': {
    name: 'VerificationContext model in Prisma schema',
    category: 'auth' as DoctorCategory,
  },
  'auth:email-config': {
    name: 'Email configuration present',
    category: 'auth' as DoctorCategory,
  },
  'auth:generated-routes': {
    name: 'Generated routes file exists',
    category: 'auth' as DoctorCategory,
  },
} as const;

/**
 * Generate a cryptographically secure random secret for BETTER_AUTH_SECRET.
 * Uses 32 bytes (256 bits) of entropy, encoded as base64url.
 */
function generateSecureSecret(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Find Better Auth config file (lib/auth.ts or src/lib/auth.ts).
 */
function findAuthConfig(cwd: string): string | null {
  const possiblePaths = [join(cwd, 'lib', 'auth.ts'), join(cwd, 'src', 'lib', 'auth.ts')];

  for (const path of possiblePaths) {
    if (existsSync(path)) return path;
  }
  return null;
}

/**
 * Find Prisma schema file.
 */
function findPrismaSchema(cwd: string): string | null {
  const possiblePaths = [
    join(cwd, 'prisma', 'schema.prisma'),
    join(cwd, 'packages', 'database', 'prisma', 'schema.prisma'),
    join(cwd, 'apps', 'api', 'prisma', 'schema.prisma'),
  ];

  for (const path of possiblePaths) {
    if (existsSync(path)) return path;
  }
  return null;
}

/**
 * Check if Better Auth config exists.
 */
async function checkBetterAuthConfig(ctx: DoctorContext): Promise<DoctorCheckResult[]> {
  const authConfigPath = findAuthConfig(ctx.cwd);

  if (!authConfigPath) {
    return [
      {
        id: 'auth:better-auth-config',
        name: AUTH_CHECKS['auth:better-auth-config'].name,
        category: 'auth',
        severity: 'warn',
        message: 'Better Auth config not found',
        detail: `Run \`${SUGGESTED_ADD_AUTH_COMMAND}\` to set up Better Auth`,
        fixable: false,
      },
    ];
  }

  return [
    {
      id: 'auth:better-auth-config',
      name: AUTH_CHECKS['auth:better-auth-config'].name,
      category: 'auth',
      severity: 'ok',
      message: `Better Auth config found at ${toDisplayPath(authConfigPath, ctx.cwd)}`,
      fixable: false,
    },
  ];
}

/**
 * Check if BETTER_AUTH_SECRET is configured in .env.
 */
async function checkBetterAuthSecret(ctx: DoctorContext): Promise<DoctorCheckResult[]> {
  const authConfigPath = findAuthConfig(ctx.cwd);

  if (!authConfigPath) {
    return [
      {
        id: 'auth:better-auth-secret',
        name: AUTH_CHECKS['auth:better-auth-secret'].name,
        category: 'auth',
        severity: 'info',
        message: 'Skipped — Better Auth not configured',
        fixable: false,
      },
    ];
  }

  const envPath = join(ctx.cwd, '.env');
  if (!existsSync(envPath)) {
    return [
      {
        id: 'auth:better-auth-secret',
        name: AUTH_CHECKS['auth:better-auth-secret'].name,
        category: 'auth',
        severity: 'error',
        message: '.env file not found',
        detail: 'Create .env file and add BETTER_AUTH_SECRET',
        fixable: false,
      },
    ];
  }

  const content = readFileSync(envPath, 'utf-8');
  const lines = content.split('\n');
  const secretLine = lines.find(line => line.trim().startsWith('BETTER_AUTH_SECRET'));

  if (!secretLine) {
    return [
      {
        id: 'auth:better-auth-secret',
        name: AUTH_CHECKS['auth:better-auth-secret'].name,
        category: 'auth',
        severity: 'error',
        message: 'BETTER_AUTH_SECRET not set in .env',
        detail: 'Add BETTER_AUTH_SECRET=your-generated-secret to .env',
        fixable: true,
        fix: async () => {
          const { writeSecureFile } = await import('@dxgjs/fs');
          const newSecret = generateSecureSecret();
          const updatedContent =
            content + (content.endsWith('\n') ? '' : '\n') + `BETTER_AUTH_SECRET=${newSecret}\n`;
          await writeSecureFile(envPath, updatedContent);
        },
      },
    ];
  }

  const secretValue =
    secretLine
      .split('=')[1]
      ?.trim()
      .replace(/^["']|["']$/g, '') || '';
  const isPlaceholder =
    secretValue.includes('your-') || secretValue.includes('generate-') || secretValue === '';

  if (isPlaceholder) {
    return [
      {
        id: 'auth:better-auth-secret',
        name: AUTH_CHECKS['auth:better-auth-secret'].name,
        category: 'auth',
        severity: 'warn',
        message: 'BETTER_AUTH_SECRET has placeholder value',
        detail: 'Generate a secure secret and update .env',
        fixable: true,
        fix: async () => {
          const { writeSecureFile } = await import('@dxgjs/fs');
          const newSecret = generateSecureSecret();
          const regex = /^BETTER_AUTH_SECRET\s*=.*$/m;
          const updatedContent = content.replace(regex, `BETTER_AUTH_SECRET=${newSecret}`);
          await writeSecureFile(envPath, updatedContent);
        },
      },
    ];
  }

  return [
    {
      id: 'auth:better-auth-secret',
      name: AUTH_CHECKS['auth:better-auth-secret'].name,
      category: 'auth',
      severity: 'ok',
      message: 'BETTER_AUTH_SECRET is configured',
      fixable: false,
    },
  ];
}

/**
 * Check if BETTER_AUTH_URL is configured in .env.
 */
async function checkBetterAuthUrl(ctx: DoctorContext): Promise<DoctorCheckResult[]> {
  const authConfigPath = findAuthConfig(ctx.cwd);

  if (!authConfigPath) {
    return [
      {
        id: 'auth:better-auth-url',
        name: AUTH_CHECKS['auth:better-auth-url'].name,
        category: 'auth',
        severity: 'info',
        message: 'Skipped — Better Auth not configured',
        fixable: false,
      },
    ];
  }

  const envPath = join(ctx.cwd, '.env');
  if (!existsSync(envPath)) {
    return [
      {
        id: 'auth:better-auth-url',
        name: AUTH_CHECKS['auth:better-auth-url'].name,
        category: 'auth',
        severity: 'error',
        message: '.env file not found',
        detail: 'Create .env file and add BETTER_AUTH_URL',
        fixable: false,
      },
    ];
  }

  const content = readFileSync(envPath, 'utf-8');
  const lines = content.split('\n');
  const urlLine = lines.find(line => line.trim().startsWith('BETTER_AUTH_URL'));

  if (!urlLine) {
    return [
      {
        id: 'auth:better-auth-url',
        name: AUTH_CHECKS['auth:better-auth-url'].name,
        category: 'auth',
        severity: 'error',
        message: 'BETTER_AUTH_URL not set in .env',
        detail: 'Add BETTER_AUTH_URL=http://localhost:3000 to .env',
        fixable: true,
        fix: async () => {
          const { writeSecureFile } = await import('@dxgjs/fs');
          const updatedContent =
            content +
            (content.endsWith('\n') ? '' : '\n') +
            `BETTER_AUTH_URL=http://localhost:3000\n`;
          await writeSecureFile(envPath, updatedContent);
        },
      },
    ];
  }

  const urlValue =
    urlLine
      .split('=')[1]
      ?.trim()
      .replace(/^["']|["']$/g, '') || '';
  const isPlaceholder = urlValue.includes('your-') || urlValue === '';

  if (isPlaceholder) {
    return [
      {
        id: 'auth:better-auth-url',
        name: AUTH_CHECKS['auth:better-auth-url'].name,
        category: 'auth',
        severity: 'warn',
        message: 'BETTER_AUTH_URL has placeholder value',
        detail: 'Update with your actual auth URL (e.g., http://localhost:3000)',
        fixable: true,
        fix: async () => {
          const { writeSecureFile } = await import('@dxgjs/fs');
          const regex = /^BETTER_AUTH_URL\s*=.*$/m;
          const updatedContent = content.replace(regex, `BETTER_AUTH_URL=http://localhost:3000`);
          await writeSecureFile(envPath, updatedContent);
        },
      },
    ];
  }

  return [
    {
      id: 'auth:better-auth-url',
      name: AUTH_CHECKS['auth:better-auth-url'].name,
      category: 'auth',
      severity: 'ok',
      message: 'BETTER_AUTH_URL is configured',
      fixable: false,
    },
  ];
}

/**
 * Check if OAuth provider env vars are present (consistency check).
 * Verifies that providers configured in Better Auth have corresponding env vars.
 */
async function checkProviderConsistency(ctx: DoctorContext): Promise<DoctorCheckResult[]> {
  const authConfigPath = findAuthConfig(ctx.cwd);

  if (!authConfigPath) {
    return [
      {
        id: 'auth:provider-consistency',
        name: AUTH_CHECKS['auth:provider-consistency'].name,
        category: 'auth',
        severity: 'info',
        message: 'Skipped — Better Auth not configured',
        fixable: false,
      },
    ];
  }

  // Read auth config to find configured providers
  let configuredProviders: string[] = [];
  try {
    const content = readFileSync(authConfigPath, 'utf-8');
    // Look for provider configurations in the Better Auth config
    const providerMatches = content.match(/github|google|discord|microsoft|apple|gitlab|twitter/gi);
    if (providerMatches) {
      configuredProviders = [...new Set(providerMatches.map(p => p.toLowerCase()))];
    }
  } catch {
    // Ignore read errors
  }

  if (configuredProviders.length === 0) {
    return [
      {
        id: 'auth:provider-consistency',
        name: AUTH_CHECKS['auth:provider-consistency'].name,
        category: 'auth',
        severity: 'info',
        message: 'No OAuth providers configured in Better Auth config',
        detail: 'Add providers in lib/auth.ts to enable social login',
        fixable: false,
      },
    ];
  }

  const envPath = join(ctx.cwd, '.env');
  if (!existsSync(envPath)) {
    return [
      {
        id: 'auth:provider-consistency',
        name: AUTH_CHECKS['auth:provider-consistency'].name,
        category: 'auth',
        severity: 'error',
        message: '.env file not found — cannot verify provider credentials',
        fixable: false,
      },
    ];
  }

  const envContent = readFileSync(envPath, 'utf-8');
  const missingProviders: string[] = [];
  const incompleteProviders: string[] = [];

  const providerEnvMap: Record<string, { clientId: string; clientSecret: string }> = {
    github: {
      clientId: 'GITHUB_CLIENT_ID',
      clientSecret: 'GITHUB_CLIENT_SECRET',
    },
    google: {
      clientId: 'GOOGLE_CLIENT_ID',
      clientSecret: 'GOOGLE_CLIENT_SECRET',
    },
    discord: {
      clientId: 'DISCORD_CLIENT_ID',
      clientSecret: 'DISCORD_CLIENT_SECRET',
    },
    microsoft: {
      clientId: 'MICROSOFT_CLIENT_ID',
      clientSecret: 'MICROSOFT_CLIENT_SECRET',
    },
    apple: { clientId: 'APPLE_CLIENT_ID', clientSecret: 'APPLE_CLIENT_SECRET' },
    gitlab: {
      clientId: 'GITLAB_CLIENT_ID',
      clientSecret: 'GITLAB_CLIENT_SECRET',
    },
    twitter: {
      clientId: 'TWITTER_CLIENT_ID',
      clientSecret: 'TWITTER_CLIENT_SECRET',
    },
  };

  for (const provider of configuredProviders) {
    const envVars = providerEnvMap[provider];
    if (!envVars) continue;

    const hasClientId = envContent.includes(`${envVars.clientId}=`);
    const hasClientSecret = envContent.includes(`${envVars.clientSecret}=`);

    if (!hasClientId && !hasClientSecret) {
      missingProviders.push(provider);
    } else if (!hasClientId || !hasClientSecret) {
      incompleteProviders.push(provider);
    }
  }

  if (missingProviders.length > 0) {
    return [
      {
        id: 'auth:provider-consistency',
        name: AUTH_CHECKS['auth:provider-consistency'].name,
        category: 'auth',
        severity: 'error',
        message: `Missing OAuth credentials for: ${missingProviders.join(', ')}`,
        detail: `Add ${missingProviders.map(p => `${providerEnvMap[p].clientId}=... ${providerEnvMap[p].clientSecret}=...`).join(', ')} to .env`,
        fixable: false,
      },
    ];
  }

  if (incompleteProviders.length > 0) {
    return [
      {
        id: 'auth:provider-consistency',
        name: AUTH_CHECKS['auth:provider-consistency'].name,
        category: 'auth',
        severity: 'warn',
        message: `Incomplete OAuth credentials for: ${incompleteProviders.join(', ')}`,
        detail: 'Both client ID and secret are required for each provider',
        fixable: false,
      },
    ];
  }

  return [
    {
      id: 'auth:provider-consistency',
      name: AUTH_CHECKS['auth:provider-consistency'].name,
      category: 'auth',
      severity: 'ok',
      message: `OAuth provider credentials present for: ${configuredProviders.join(', ')}`,
      fixable: false,
    },
  ];
}

/**
 * Check if VerificationContext model exists in Prisma schema (required for email verification).
 */
async function checkVerificationContextModel(ctx: DoctorContext): Promise<DoctorCheckResult[]> {
  const authConfigPath = findAuthConfig(ctx.cwd);

  if (!authConfigPath) {
    return [
      {
        id: 'auth:verification-context-model',
        name: AUTH_CHECKS['auth:verification-context-model'].name,
        category: 'auth',
        severity: 'info',
        message: 'Skipped — Better Auth not configured',
        fixable: false,
      },
    ];
  }

  const schemaPath = findPrismaSchema(ctx.cwd);
  if (!schemaPath) {
    return [
      {
        id: 'auth:verification-context-model',
        name: AUTH_CHECKS['auth:verification-context-model'].name,
        category: 'auth',
        severity: 'warn',
        message: 'Prisma schema not found — cannot verify VerificationContext model',
        fixable: false,
      },
    ];
  }

  try {
    const content = readFileSync(schemaPath, 'utf-8');
    const hasVerificationContext = /model\s+VerificationContext\s*\{/.test(content);

    if (!hasVerificationContext) {
      return [
        {
          id: 'auth:verification-context-model',
          name: AUTH_CHECKS['auth:verification-context-model'].name,
          category: 'auth',
          severity: 'warn',
          message: 'VerificationContext model not found in Prisma schema',
          detail:
            'Required for email verification flows. Run `dxg add auth` with email verification enabled to add it.',
          fixable: false,
        },
      ];
    }

    return [
      {
        id: 'auth:verification-context-model',
        name: AUTH_CHECKS['auth:verification-context-model'].name,
        category: 'auth',
        severity: 'ok',
        message: 'VerificationContext model present in Prisma schema',
        fixable: false,
      },
    ];
  } catch {
    return [
      {
        id: 'auth:verification-context-model',
        name: AUTH_CHECKS['auth:verification-context-model'].name,
        category: 'auth',
        severity: 'error',
        message: 'Failed to read Prisma schema',
        fixable: false,
      },
    ];
  }
}

/**
 * Check if email configuration is present.
 */
async function checkEmailConfig(ctx: DoctorContext): Promise<DoctorCheckResult[]> {
  const authConfigPath = findAuthConfig(ctx.cwd);

  if (!authConfigPath) {
    return [
      {
        id: 'auth:email-config',
        name: AUTH_CHECKS['auth:email-config'].name,
        category: 'auth',
        severity: 'info',
        message: 'Skipped — Better Auth not configured',
        fixable: false,
      },
    ];
  }

  const envPath = join(ctx.cwd, '.env');
  if (!existsSync(envPath)) {
    return [
      {
        id: 'auth:email-config',
        name: AUTH_CHECKS['auth:email-config'].name,
        category: 'auth',
        severity: 'error',
        message: '.env file not found — cannot verify email config',
        fixable: false,
      },
    ];
  }

  const content = readFileSync(envPath, 'utf-8');

  // Check for either Resend or SMTP configuration
  const hasResend = content.includes('RESEND_API_KEY=');
  const hasSmtp = content.includes('SMTP_HOST=') && content.includes('SMTP_PORT=');

  if (!hasResend && !hasSmtp) {
    return [
      {
        id: 'auth:email-config',
        name: AUTH_CHECKS['auth:email-config'].name,
        category: 'auth',
        severity: 'warn',
        message: 'Email provider not configured',
        detail: 'Add RESEND_API_KEY or SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASSWORD to .env',
        fixable: false,
      },
    ];
  }

  if (hasResend) {
    const apiKeyLine = content.split('\n').find(l => l.trim().startsWith('RESEND_API_KEY='));
    const apiKeyValue =
      apiKeyLine
        ?.split('=')[1]
        ?.trim()
        .replace(/^["']|["']$/g, '') || '';
    const isPlaceholder = apiKeyValue.includes('your-') || apiKeyValue === '';

    if (isPlaceholder) {
      return [
        {
          id: 'auth:email-config',
          name: AUTH_CHECKS['auth:email-config'].name,
          category: 'auth',
          severity: 'warn',
          message: 'RESEND_API_KEY has placeholder value',
          fixable: false,
        },
      ];
    }
  }

  if (hasSmtp) {
    const hasUser = content.includes('SMTP_USER=');
    const hasPass = content.includes('SMTP_PASSWORD=');
    if (!hasUser || !hasPass) {
      return [
        {
          id: 'auth:email-config',
          name: AUTH_CHECKS['auth:email-config'].name,
          category: 'auth',
          severity: 'warn',
          message: 'SMTP credentials incomplete',
          detail: 'Add SMTP_USER and SMTP_PASSWORD to .env',
          fixable: false,
        },
      ];
    }
  }

  return [
    {
      id: 'auth:email-config',
      name: AUTH_CHECKS['auth:email-config'].name,
      category: 'auth',
      severity: 'ok',
      message: 'Email configuration present',
      fixable: false,
    },
  ];
}

/**
 * Check if generated routes file exists (from routes:generate script).
 */
async function checkGeneratedRoutes(ctx: DoctorContext): Promise<DoctorCheckResult[]> {
  const authConfigPath = findAuthConfig(ctx.cwd);

  if (!authConfigPath) {
    return [
      {
        id: 'auth:generated-routes',
        name: AUTH_CHECKS['auth:generated-routes'].name,
        category: 'auth',
        severity: 'info',
        message: 'Skipped — Better Auth not configured',
        fixable: false,
      },
    ];
  }

  const possiblePaths = [
    join(ctx.cwd, 'lib', 'generated-routes.ts'),
    join(ctx.cwd, 'src', 'lib', 'generated-routes.ts'),
    join(ctx.cwd, 'lib', 'generated-routes.js'),
    join(ctx.cwd, 'src', 'lib', 'generated-routes.js'),
  ];

  let found = false;
  let foundPath = '';

  for (const path of possiblePaths) {
    if (existsSync(path)) {
      found = true;
      foundPath = path;
      break;
    }
  }

  if (!found) {
    return [
      {
        id: 'auth:generated-routes',
        name: AUTH_CHECKS['auth:generated-routes'].name,
        category: 'auth',
        severity: 'warn',
        message: 'Generated routes file not found',
        detail: 'Run `pnpm routes:generate` to create type-safe auth routes',
        fixable: true,
        fix: async () => {
          const { executeCommand } = await import('@dxgjs/fs');
          await executeCommand('pnpm', ['routes:generate'], { cwd: ctx.cwd });
        },
      },
    ];
  }

  return [
    {
      id: 'auth:generated-routes',
      name: AUTH_CHECKS['auth:generated-routes'].name,
      category: 'auth',
      severity: 'ok',
      message: `Generated routes found at ${toDisplayPath(foundPath, ctx.cwd)}`,
      fixable: false,
    },
  ];
}

/**
 * Register all auth checks.
 */
export async function registerAuthChecks(): Promise<void> {
  const { registerCheck } = await import('../registry');

  registerCheck('auth:better-auth-config', checkBetterAuthConfig, 'auth');
  registerCheck('auth:better-auth-secret', checkBetterAuthSecret, 'auth');
  registerCheck('auth:better-auth-url', checkBetterAuthUrl, 'auth');
  registerCheck('auth:provider-consistency', checkProviderConsistency, 'auth');
  registerCheck('auth:verification-context-model', checkVerificationContextModel, 'auth');
  registerCheck('auth:email-config', checkEmailConfig, 'auth');
  registerCheck('auth:generated-routes', checkGeneratedRoutes, 'auth');
}
