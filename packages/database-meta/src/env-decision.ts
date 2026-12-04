import { providerPlaceholders } from "./placeholders";
import { providerData } from "./providers";
import { sanitizeEnvValue } from "./utils";
import { buildIndividualEnvLines } from "./individual-env-lines";

export interface EnvDecisionInput {
  providerKey: string;
  userDatabaseUrl?: string;
  envExists: boolean;
  envHasDatabaseUrl: boolean;
}

export interface EnvDecisionOutput {
  databaseUrlLine: string | null;
  individualLines: string | null;
  wrotePlaceholder: boolean;
}

export function decideEnvDatabaseUrl(input: EnvDecisionInput): EnvDecisionOutput {
  const { providerKey, userDatabaseUrl, envExists, envHasDatabaseUrl } = input;
  const provider = providerData[providerKey as keyof typeof providerData];

  // If .env already has DATABASE_URL, don't write anything
  if (envExists && envHasDatabaseUrl) {
    return {
      databaseUrlLine: null,
      individualLines: null,
      wrotePlaceholder: false,
    };
  }

  const hasUserDatabaseUrl = typeof userDatabaseUrl === "string" && userDatabaseUrl.trim() !== "";
  let databaseUrlLine: string | null;
  let individualLines: string | null = null;
  let wrotePlaceholder: boolean;

  if (providerKey === "sqlite") {
    // SQLite always gets a DATABASE_URL
    const url = hasUserDatabaseUrl ? userDatabaseUrl! : "file:./dev.db";
    databaseUrlLine = `DATABASE_URL="${sanitizeEnvValue(url)}"`;
    wrotePlaceholder = !hasUserDatabaseUrl;
  } else if (hasUserDatabaseUrl) {
    // Server provider with user URL
    databaseUrlLine = `DATABASE_URL="${sanitizeEnvValue(userDatabaseUrl)}"`;
    wrotePlaceholder = false;
  } else {
    // Server provider without user URL - write placeholder
    databaseUrlLine = `DATABASE_URL="${sanitizeEnvValue(providerPlaceholders[providerKey])}"`;
    wrotePlaceholder = true;
  }

  // Individual params for mysql, sqlserver
  if (provider?.instantiationPattern === "individualParams" && (hasUserDatabaseUrl || providerKey !== "sqlite")) {
    const urlToParse = hasUserDatabaseUrl ? userDatabaseUrl! : providerPlaceholders[providerKey];
    const lines = buildIndividualEnvLines(providerKey, urlToParse);
    if (lines) {
      individualLines = lines;
    }
  }

  return { databaseUrlLine, individualLines, wrotePlaceholder };
}