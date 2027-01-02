/**
 * Environment checks for dxg doctor.
 * Validates .env files, DATABASE_URL, and environment configuration.
 * Aligned with the database generator's actual behavior.
 */

import type {
  DoctorContext,
  DoctorCheckResult,
  DoctorCategory,
} from "../types";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { ensureGitignoreEntry } from "@dxgjs/ast";
import {
  providerPlaceholders,
  getProviderData,
  isSupportedProvider,
  extractProviderFromSchema,
  extractProviderFromConfig,
  normalizePrismaProvider,
} from "@dxgjs/database-meta";

/**
 * Check if a DATABASE_URL value is a placeholder (template) that needs user input.
 * Placeholders contain exact uppercase template tokens: USER, PASSWORD, HOST, DATABASE
 * as they appear in the DXG generator's providerPlaceholders (e.g.,
 * "postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public").
 * This checks for the tokens as standalone URL components, not substrings of real values.
 */
function isPlaceholderUrl(value: string): boolean {
  // The DXG placeholders use uppercase tokens as complete URL path/query segments:
  // - USER appears as "USER:" or "user=USER"
  // - PASSWORD appears as ":PASSWORD@" or "password=PASSWORD"
  // - HOST appears as "@HOST:" or "host=HOST"
  // - DATABASE appears as "/DATABASE" or "/DATABASE?" or "database=DATABASE"
  //
  // Real URLs have lowercase or mixed-case values (user, pass, localhost, mydb).
  // We check for the exact uppercase token patterns used in providerPlaceholders.
  const placeholderPatterns = [
    /USER:/, // USER:PASSWORD
    /:PASSWORD@/, // USER:PASSWORD@
    /@HOST:/, // @HOST:port
    /@HOST;/, // sqlserver: @HOST;database
    /@HOST:[0-9]+/, // @HOST:26257 etc. (using [0-9]+ instead of \d+)
    /@HOST\?/, // @HOST?...
    /\/DATABASE(\?|$)/, // /DATABASE? or /DATABASE at end
    /database=DATABASE(&|$)/, // database=DATABASE& or database=DATABASE at end
    /user=USER(&|$)/, // user=USER&
    /password=PASSWORD(&|$)/, // password=PASSWORD&
    /host=HOST(&|$)/, // host=HOST&
  ];

  return placeholderPatterns.some((pattern) => pattern.test(value));
}
import { SCHEMA_PATH, PRISMA_CONFIG_PATH } from "@dxgjs/database-meta";
import { SUGGESTED_ADD_DB_COMMAND } from "../constants";

const ENV_CHECKS = {
  "env:dotenv-exists": {
    name: "Dotenv file exists",
    category: "env" as DoctorCategory,
  },
  "env:database-url": {
    name: "DATABASE_URL configured",
    category: "env" as DoctorCategory,
  },
  "env:database-url-format": {
    name: "DATABASE_URL format valid",
    category: "env" as DoctorCategory,
  },
  "env:no-secrets-in-git": {
    name: "No secrets committed to git",
    category: "env" as DoctorCategory,
  },
  "env:dotenv-local": {
    name: ".env.local not recommended",
    category: "env" as DoctorCategory,
  },
} as const;

/**
 * Find Prisma schema file.
 */
function findPrismaSchema(cwd: string): string | null {
  const possiblePaths = [
    join(cwd, SCHEMA_PATH),
    join(cwd, "packages", "database", SCHEMA_PATH),
    join(cwd, "apps", "api", SCHEMA_PATH),
  ];

  for (const path of possiblePaths) {
    if (existsSync(path)) return path;
  }
  return null;
}

/**
 * Find Prisma config file (prisma7.config.ts).
 */
function findPrismaConfig(cwd: string): string | null {
  const possiblePaths = [
    join(cwd, PRISMA_CONFIG_PATH),
    join(cwd, "prisma", PRISMA_CONFIG_PATH),
  ];

  for (const path of possiblePaths) {
    if (existsSync(path)) return path;
  }
  return null;
}

/**
 * Extract provider from schema or config using database-meta utilities.
 */
function extractProvider(cwd: string): string | null {
  // Try schema first
  const schemaPath = findPrismaSchema(cwd);
  if (schemaPath) {
    try {
      const content = readFileSync(schemaPath, "utf-8");
      const provider = extractProviderFromSchema(content);
      if (provider) return normalizePrismaProvider(provider);
    } catch {
      // fall through
    }
  }

  // Try config
  const configPath = findPrismaConfig(cwd);
  if (configPath) {
    try {
      const content = readFileSync(configPath, "utf-8");
      const provider = extractProviderFromConfig(content);
      if (provider) return normalizePrismaProvider(provider);
    } catch {
      // fall through
    }
  }

  return null;
}

/**
 * Check if .env file exists when needed (Prisma schema exists or DATABASE_URL referenced).
 * The database generator creates .env only when DATABASE_URL is needed.
 */
async function checkDotenvExists(
  ctx: DoctorContext,
): Promise<DoctorCheckResult> {
  const envPath = join(ctx.cwd, ".env");

  // Check if Prisma schema exists (generator would need .env)
  const { existsSync: existsSyncFs } = await import("fs");
  const { join: joinPath } = await import("path");
  const possibleSchemaPaths = [
    joinPath(ctx.cwd, "prisma", "schema.prisma"),
    joinPath(ctx.cwd, "packages", "database", "prisma", "schema.prisma"),
    joinPath(ctx.cwd, "apps", "api", "prisma", "schema.prisma"),
  ];
  const hasPrismaSchema = possibleSchemaPaths.some((p) => existsSyncFs(p));

  // Check if .env.example exists (user may have their own config)
  const examplePath = join(ctx.cwd, ".env.example");
  const hasExample = existsSyncFs(examplePath);

  if (!existsSync(envPath)) {
    if (hasPrismaSchema || hasExample) {
      return {
        id: "env:dotenv-exists",
        name: ENV_CHECKS["env:dotenv-exists"].name,
        category: "env",
        severity: "warn",
        message: "No .env file found",
        detail: hasExample
          ? "Create .env from .env.example to configure environment variables"
          : "Database generator will create .env when needed",
        fixable: true,
        fix: async () => {
          if (existsSync(examplePath)) {
            const content = readFileSync(examplePath, "utf-8");
            await ctx.fs.writeSecureFile(envPath, content);
          } else {
            // Generator creates minimal .env with DATABASE_URL placeholder
            await ctx.fs.writeSecureFile(
              envPath,
              '# Environment variables\nDATABASE_URL=""\n',
            );
          }
        },
      };
    }

    // No Prisma schema and no .env.example - .env is optional
    return {
      id: "env:dotenv-exists",
      name: ENV_CHECKS["env:dotenv-exists"].name,
      category: "env",
      severity: "info",
      message: ".env file not found (optional)",
      detail: "Create .env if you need environment variables",
      fixable: false,
    };
  }

  return {
    id: "env:dotenv-exists",
    name: ENV_CHECKS["env:dotenv-exists"].name,
    category: "env",
    severity: "ok",
    message: ".env file exists",
    fixable: false,
  };
}

/**
 * Check if DATABASE_URL is configured in .env.
 * Generator behavior: SQLite gets valid file URL (file:./dev.db), server providers get empty placeholder.
 * Detects placeholder URLs (with USER/PASSWORD/HOST/DATABASE tokens) from DXG generator or prisma init.
 */
async function checkDatabaseUrl(
  ctx: DoctorContext,
): Promise<DoctorCheckResult> {
  const envPath = join(ctx.cwd, ".env");

  if (!existsSync(envPath)) {
    return {
      id: "env:database-url",
      name: ENV_CHECKS["env:database-url"].name,
      category: "env",
      severity: "info",
      message: "Cannot check DATABASE_URL — no .env file",
      detail: `Run ${SUGGESTED_ADD_DB_COMMAND} to create .env with appropriate DATABASE_URL`,
      fixable: false,
    };
  }

  const content = readFileSync(envPath, "utf-8");
  const lines = content.split("\n");
  const databaseUrlLine = lines.find((line) =>
    line.trim().startsWith("DATABASE_URL"),
  );

  if (!databaseUrlLine) {
    return {
      id: "env:database-url",
      name: ENV_CHECKS["env:database-url"].name,
      category: "env",
      severity: "warn",
      message: "DATABASE_URL not set in .env",
      detail: `Run ${SUGGESTED_ADD_DB_COMMAND} to configure DATABASE_URL for your provider`,
      fixable: false, // Generator handles this, not doctor
    };
  }

  const value = databaseUrlLine
    .split("=")[1]
    ?.trim()
    .replace(/^["']|["']$/g, "");

  if (!value || value === '""' || value === "''") {
    // Empty DATABASE_URL - check if SQLite provider (would have file: URL)
    // For server providers, empty is expected until user fills it in
    return {
      id: "env:database-url",
      name: ENV_CHECKS["env:database-url"].name,
      category: "env",
      severity: "warn",
      message: "DATABASE_URL is empty in .env",
      detail:
        "For SQLite: use file:./dev.db. For server providers: add your connection string",
      fixable: false, // User must provide real connection string
    };
  }

  // Detect placeholder URLs (template values with USER/PASSWORD/HOST/DATABASE tokens)
  if (isPlaceholderUrl(value)) {
    return {
      id: "env:database-url",
      name: ENV_CHECKS["env:database-url"].name,
      category: "env",
      severity: "warn",
      message: "DATABASE_URL appears to be a placeholder",
      detail:
        "Replace USER, PASSWORD, HOST, DATABASE with your actual connection details",
      fixable: false,
    };
  }

  return {
    id: "env:database-url",
    name: ENV_CHECKS["env:database-url"].name,
    category: "env",
    severity: "ok",
    message: "DATABASE_URL is configured",
    fixable: false,
  };
}

/**
 * Check DATABASE_URL format validity using provider-specific validation.
 */
async function checkDatabaseUrlFormat(
  ctx: DoctorContext,
): Promise<DoctorCheckResult> {
  const envPath = join(ctx.cwd, ".env");

  if (!existsSync(envPath)) {
    return {
      id: "env:database-url-format",
      name: ENV_CHECKS["env:database-url-format"].name,
      category: "env",
      severity: "info",
      message: "Skipped — no .env file",
      fixable: false,
    };
  }

  const content = readFileSync(envPath, "utf-8");
  const lines = content.split("\n");
  const databaseUrlLine = lines.find((line) =>
    line.trim().startsWith("DATABASE_URL"),
  );

  if (!databaseUrlLine) {
    return {
      id: "env:database-url-format",
      name: ENV_CHECKS["env:database-url-format"].name,
      category: "env",
      severity: "info",
      message: "Skipped — DATABASE_URL not set",
      fixable: false,
    };
  }

  const value = databaseUrlLine
    .split("=")[1]
    ?.trim()
    .replace(/^["']|["']$/g, "");

  if (!value) {
    return {
      id: "env:database-url-format",
      name: ENV_CHECKS["env:database-url-format"].name,
      category: "env",
      severity: "info",
      message: "Skipped — DATABASE_URL is empty",
      fixable: false,
    };
  }

  // Skip format validation for placeholder URLs (they're templates, not real URLs)
  if (isPlaceholderUrl(value)) {
    return {
      id: "env:database-url-format",
      name: ENV_CHECKS["env:database-url-format"].name,
      category: "env",
      severity: "info",
      message: "Skipped — DATABASE_URL is a placeholder",
      detail: "Format validation skipped for placeholder URL",
      fixable: false,
    };
  }

  // Detect provider from Prisma schema/config for provider-specific validation
  const provider = extractProvider(ctx.cwd);
  const providerData =
    provider && isSupportedProvider(provider)
      ? getProviderData(provider)
      : null;

  // Validate URL format
  try {
    const url = new URL(value);

    // Provider-specific protocol validation
    if (providerData) {
      const expectedProtocol =
        providerData.instantiationPattern === "connectionString"
          ? providerData.prismaProvider === "postgresql"
            ? "postgresql:"
            : providerData.prismaProvider === "mysql"
              ? "mysql:"
              : providerData.prismaProvider === "sqlite"
                ? "file:"
                : "postgresql:"
          : null;

      // For SQLite, both file: and sqlite: are valid
      if (providerData.key === "sqlite") {
        if (url.protocol !== "file:" && url.protocol !== "sqlite:") {
          return {
            id: "env:database-url-format",
            name: ENV_CHECKS["env:database-url-format"].name,
            category: "env",
            severity: "warn",
            message: `DATABASE_URL protocol "${url.protocol}" does not match SQLite provider`,
            detail: `Expected file: or sqlite: for SQLite provider. Placeholder: ${providerPlaceholders.sqlite}`,
            fixable: false,
          };
        }
      } else if (expectedProtocol && url.protocol !== expectedProtocol) {
        // For server providers, check protocol matches
        // Allow both postgresql: and postgres: for PostgreSQL
        const isPostgres = providerData.prismaProvider === "postgresql";
        const protocolMatches = isPostgres
          ? url.protocol === "postgresql:" || url.protocol === "postgres:"
          : url.protocol === expectedProtocol;

        if (!protocolMatches) {
          return {
            id: "env:database-url-format",
            name: ENV_CHECKS["env:database-url-format"].name,
            category: "env",
            severity: "warn",
            message: `DATABASE_URL protocol "${url.protocol}" may not match ${providerData.displayName} provider`,
            detail: `Expected ${expectedProtocol} for ${providerData.displayName}. Placeholder: ${providerPlaceholders[providerData.key]}`,
            fixable: false,
          };
        }
      }
    } else {
      // Fallback to generic validation when provider unknown
      const validProtocols = [
        "postgresql:",
        "postgres:",
        "mysql:",
        "sqlite:",
        "file:",
      ];
      if (!validProtocols.includes(url.protocol)) {
        return {
          id: "env:database-url-format",
          name: ENV_CHECKS["env:database-url-format"].name,
          category: "env",
          severity: "warn",
          message: `DATABASE_URL protocol "${url.protocol}" may not be supported`,
          detail:
            "Supported: postgresql://, postgres://, mysql://, sqlite://, file://",
          fixable: false,
        };
      }

      if (url.protocol === "sqlite:" || url.protocol === "file:") {
        // SQLite file path validation
        const dbPath = url.pathname;
        if (!dbPath || dbPath === "/") {
          return {
            id: "env:database-url-format",
            name: ENV_CHECKS["env:database-url-format"].name,
            category: "env",
            severity: "error",
            message: "SQLite DATABASE_URL missing file path",
            detail: "Use file:./dev.db or sqlite:./dev.db",
            fixable: false,
          };
        }
      }
    }

    return {
      id: "env:database-url-format",
      name: ENV_CHECKS["env:database-url-format"].name,
      category: "env",
      severity: "ok",
      message: "DATABASE_URL format is valid",
      fixable: false,
    };
  } catch {
    return {
      id: "env:database-url-format",
      name: ENV_CHECKS["env:database-url-format"].name,
      category: "env",
      severity: "error",
      message: "DATABASE_URL is not a valid URL",
      detail: "Expected format: postgresql://user:pass@host:port/db",
      fixable: false,
    };
  }
}

/**
 * Check if .env.local exists.
 * .env.local is not recommended because it can contain secrets that might be committed.
 * The generator uses .env (which is gitignored) for environment variables.
 */
async function checkDotenvLocal(
  ctx: DoctorContext,
): Promise<DoctorCheckResult> {
  const envLocalPath = join(ctx.cwd, ".env.local");

  if (existsSync(envLocalPath)) {
    return {
      id: "env:dotenv-local",
      name: ENV_CHECKS["env:dotenv-local"].name,
      category: "env",
      severity: "warn",
      message: ".env.local file found",
      detail:
        "Use .env instead (gitignored by generator). .env.local may not be gitignored and could leak secrets.",
      fixable: false,
    };
  }

  return {
    id: "env:dotenv-local",
    name: ENV_CHECKS["env:dotenv-local"].name,
    category: "env",
    severity: "ok",
    message: "No .env.local file (recommended)",
    fixable: false,
  };
}

/**
 * Check for secrets committed to git.
 * Uses glob patterns to check all .env* files, entropy-based detection,
 * and includes timeout protection for git commands.
 */
async function checkNoSecretsInGit(
  ctx: DoctorContext,
): Promise<DoctorCheckResult> {
  const { executeCommand } = await import("@dxgjs/fs");
  const { glob } = await import("@dxgjs/fs");

  // Find all .env* files that could contain secrets
  const envFiles = await glob("**/.env*", { cwd: ctx.cwd });
  const trackedEnvFiles: string[] = [];

  // Check each .env* file if tracked by git (with timeout protection)
  for (const file of envFiles) {
    try {
      const result = await executeCommand("git", ["ls-files", file], {
        cwd: ctx.cwd,
        // Timeout after 5 seconds to prevent hanging
        timeout: 5000,
      });
      const stdout = String(result.stdout ?? "");
      if (stdout.trim() === file) {
        trackedEnvFiles.push(file);
      }
    } catch {
      // Not a git repo, git not available, or timeout - skip this file
      continue;
    }
  }

  if (trackedEnvFiles.length === 0) {
    return {
      id: "env:no-secrets-in-git",
      name: ENV_CHECKS["env:no-secrets-in-git"].name,
      category: "env",
      severity: "ok",
      message: "No .env* files tracked by git",
      fixable: false,
    };
  }

  // Check tracked files for secrets using multiple detection strategies
  const filesWithSecrets: Array<{ file: string; secrets: string[] }> = [];
  const filesWithoutSecrets: string[] = [];

  for (const file of trackedEnvFiles) {
    const filePath = join(ctx.cwd, file);
    if (!existsSync(filePath)) continue;

    const content = readFileSync(filePath, "utf-8");
    const detectedSecrets = detectSecrets(content);

    if (detectedSecrets.length > 0) {
      filesWithSecrets.push({ file, secrets: detectedSecrets });
    } else {
      filesWithoutSecrets.push(file);
    }
  }

  if (filesWithSecrets.length > 0) {
    const details = filesWithSecrets
      .map(({ file, secrets }) => `${file}: ${secrets.join(", ")}`)
      .join("; ");
    return {
      id: "env:no-secrets-in-git",
      name: ENV_CHECKS["env:no-secrets-in-git"].name,
      category: "env",
      severity: "error",
      message: `${filesWithSecrets.length} .env* file(s) tracked by git contain secrets`,
      detail: `${details}. Add to .gitignore and rotate exposed credentials.`,
      fixable: true,
      fix: async () => {
        for (const file of trackedEnvFiles) {
          await ensureGitignoreEntry(ctx.fs, file);
        }
      },
    };
  }

  if (filesWithoutSecrets.length > 0) {
    return {
      id: "env:no-secrets-in-git",
      name: ENV_CHECKS["env:no-secrets-in-git"].name,
      category: "env",
      severity: "warn",
      message: `${filesWithoutSecrets.length} .env* file(s) tracked by git (no secrets detected)`,
      detail: `Tracked files: ${filesWithoutSecrets.join(", ")}. Add to .gitignore to prevent future commits.`,
      fixable: true,
      fix: async () => {
        for (const file of filesWithoutSecrets) {
          await ensureGitignoreEntry(ctx.fs, file);
        }
      },
    };
  }

  return {
    id: "env:no-secrets-in-git",
    name: ENV_CHECKS["env:no-secrets-in-git"].name,
    category: "env",
    severity: "ok",
    message: "No secrets found in git-tracked files",
    fixable: false,
  };
}

/**
 * Detect potential secrets in file content using multiple strategies:
 * 1. Known secret patterns (API keys, tokens, passwords, connection strings)
 * 2. High-entropy strings (base64, hex, random-looking strings)
 * 3. Database URL patterns
 */
function detectSecrets(content: string): string[] {
  const secrets: string[] = [];
  const lines = content.split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    // Strategy 1: Known secret key patterns
    const secretKeyPatterns = [
      /^(?:SECRET|TOKEN|KEY|PASSWORD|PASSWD|PWD|API_KEY|ACCESS_TOKEN|AUTH_TOKEN)\b/i,
      /^(?:DATABASE_URL|DB_URL|CONNECTION_STRING)\b/i,
      /^(?:PRIVATE_KEY|CLIENT_SECRET|OAUTH_SECRET|JWT_SECRET)\b/i,
    ];

    for (const pattern of secretKeyPatterns) {
      if (pattern.test(trimmed)) {
        const value = trimmed
          .split("=")[1]
          ?.trim()
          .replace(/^["']|["']$/g, "");
        if (value && value.length > 8 && !isPlaceholderValue(value)) {
          secrets.push(`${trimmed.split("=")[0]}=<REDACTED>`);
          break;
        }
      }
    }

    // Strategy 2: Database URL patterns (postgresql://, mysql://, etc.)
    const dbUrlPatterns = [
      /postgresql:\/\/[^"'\s]+/i,
      /postgres:\/\/[^"'\s]+/i,
      /mysql:\/\/[^"'\s]+/i,
      /mongodb(?:\+srv)?:\/\/[^"'\s]+/i,
      /redis:\/\/[^"'\s]+/i,
    ];

    for (const pattern of dbUrlPatterns) {
      if (pattern.test(trimmed)) {
        const match = trimmed.match(pattern);
        if (match && !isPlaceholderValue(match[0])) {
          secrets.push(`DATABASE_URL=<REDACTED>`);
          break;
        }
      }
    }

    // Strategy 3: High-entropy strings (base64, hex, random strings > 20 chars)
    const value = trimmed
      .split("=")[1]
      ?.trim()
      .replace(/^["']|["']$/g, "");
    if (value && value.length >= 20) {
      const entropy = calculateEntropy(value);
      // Entropy > 3.5 bits/char suggests random/generated secret
      if (entropy > 3.5 && !isPlaceholderValue(value)) {
        // Additional check: looks like base64, hex, or alphanumeric random
        if (/^[A-Za-z0-9+/=_-]+$/.test(value) || /^[a-fA-F0-9]+$/.test(value)) {
          const key = trimmed.split("=")[0];
          secrets.push(`${key}=<HIGH_ENTROPY>`);
        }
      }
    }
  }

  return [...new Set(secrets)]; // Deduplicate
}

/**
 * Calculate Shannon entropy of a string (bits per character).
 * Higher entropy = more random = more likely to be a secret.
 */
function calculateEntropy(str: string): number {
  const freq = new Map<string, number>();
  for (const char of str) {
    freq.set(char, (freq.get(char) ?? 0) + 1);
  }

  let entropy = 0;
  const len = str.length;
  for (const count of freq.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/**
 * Check if a value is a placeholder/template (not a real secret).
 */
function isPlaceholderValue(value: string): boolean {
  const placeholders = [
    "your-",
    "change-me",
    "replace-me",
    "xxx",
    "TODO",
    "FIXME",
    "example",
    "placeholder",
    "generate-",
    "REPLACE_WITH_",
    "<",
    ">",
    "",
  ];
  const lower = value.toLowerCase();
  return placeholders.some((p) => lower.includes(p));
}

/**
 * Register all environment checks.
 */
export async function registerEnvChecks(): Promise<void> {
  const { registerCheck } = await import("../registry");

  registerCheck("env:dotenv-exists", checkDotenvExists, "env");
  registerCheck("env:database-url", checkDatabaseUrl, "env");
  registerCheck("env:database-url-format", checkDatabaseUrlFormat, "env");
  registerCheck("env:no-secrets-in-git", checkNoSecretsInGit, "env");
  registerCheck("env:dotenv-local", checkDotenvLocal, "env");
}
