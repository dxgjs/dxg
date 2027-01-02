import { providerPlaceholders } from './placeholders';
import { providerData } from './providers';
import { sanitizeEnvValue } from './utils';
import { buildIndividualEnvLines } from './individual-env-lines';

export interface EnvDecisionInput {
  providerKey: string;
  userDatabaseUrl?: string;
  envExists: boolean;
  envHasDatabaseUrl: boolean;
  /** If true, the existing DATABASE_URL in .env is a placeholder (written by DXG previously) */
  envHasPlaceholder?: boolean;
}

export interface EnvDecisionOutput {
  databaseUrlLine: string | null;
  individualLines: string | null;
  wrotePlaceholder: boolean;
}

export function decideEnvDatabaseUrl(input: EnvDecisionInput): EnvDecisionOutput {
  const { providerKey, userDatabaseUrl, envExists, envHasDatabaseUrl, envHasPlaceholder } = input;
  const provider = providerData[providerKey as keyof typeof providerData];

  // If .env already has a real DATABASE_URL (not a placeholder), don't write anything
  if (envExists && envHasDatabaseUrl && !envHasPlaceholder) {
    return {
      databaseUrlLine: null,
      individualLines: null,
      wrotePlaceholder: false,
    };
  }

  // If .env has a placeholder and user provides explicit URL, override the placeholder
  const hasUserDatabaseUrl = typeof userDatabaseUrl === 'string' && userDatabaseUrl.trim() !== '';
  if (envExists && envHasPlaceholder && hasUserDatabaseUrl) {
    // Fall through to write the user URL
  } else if (envExists && envHasDatabaseUrl && envHasPlaceholder && !hasUserDatabaseUrl) {
    // Placeholder exists but no user URL - keep placeholder (idempotent)
    return {
      databaseUrlLine: null,
      individualLines: null,
      wrotePlaceholder: true,
    };
  }

  let databaseUrlLine: string | null;
  let individualLines: string | null = null;
  let wrotePlaceholder: boolean;

  if (providerKey === 'sqlite') {
    // SQLite always gets a DATABASE_URL
    const url = hasUserDatabaseUrl ? userDatabaseUrl! : 'file:./dev.db';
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
  if (
    provider?.instantiationPattern === 'individualParams' &&
    (hasUserDatabaseUrl || providerKey !== 'sqlite')
  ) {
    const urlToParse = hasUserDatabaseUrl ? userDatabaseUrl! : providerPlaceholders[providerKey];
    const lines = buildIndividualEnvLines(providerKey, urlToParse);
    if (lines) {
      individualLines = lines;
    }
  }

  return { databaseUrlLine, individualLines, wrotePlaceholder };
}
