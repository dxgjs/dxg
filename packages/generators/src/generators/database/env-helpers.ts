// packages/generators/src/generators/database/env-helpers.ts
// Environment variable helpers for database providers (mysql, sqlserver)
// Importers/callers: index.ts (buildIndividualEnvLines, parseDatabaseUrl), plan.ts (uses buildIndividualEnvLines)
// Affected API: buildIndividualEnvLines, parseDatabaseUrl
// Data schemas: none (pure parsing/construction functions)
// User instruction: Mechanical split of database/index.ts

import { sanitizeEnvValue } from "@dxgjs/database-meta";

/**
 * Parses a database URL for mysql or sqlserver format.
 * Returns extracted components or null if parsing fails.
 */
export function parseDatabaseUrl(
  providerKey: string,
  databaseUrl: string,
): {
  host?: string;
  user?: string;
  password?: string;
  database?: string;
  port?: string;
} | null {
  try {
    if (providerKey === "mysql") {
      // mysql://user:password@host:port/database?params
      const url = new URL(databaseUrl);
      return {
        host: url.hostname || undefined,
        user: url.username || undefined,
        password: url.password || undefined,
        database: url.pathname.slice(1) || undefined, // remove leading /
        port: url.port || "3306",
      };
    } else if (providerKey === "sqlserver") {
      // sqlserver://host:port;database=db;user=user;password=pass;encrypt=true
      // This format doesn't work with URL constructor, parse manually
      // First extract host:port from the beginning
      const hostPortMatch = databaseUrl.match(/^sqlserver:\/\/([^:;]+):(\d+)/);
      const host = hostPortMatch?.[1] ?? "";
      const port = hostPortMatch?.[2] ?? "1433";

      // Then parse the remaining key=value parameters after the first semicolon
      const paramsString = databaseUrl.replace(/^sqlserver:\/\/[^:;]+:\d+;?/, "");
      const params = new URLSearchParams(paramsString.replace(/;/g, "&"));

      return {
        host: host || undefined,
        user: params.get("user") || undefined,
        password: params.get("password") || undefined,
        database: params.get("database") || undefined,
        port: port || "1433",
      };
    }
  } catch {
    // Parsing failed, return empty
  }
  return null;
}

/**
 * Parses a DATABASE_URL for mysql or sqlserver providers and returns
 * the individual environment variable lines to write to .env.
 * Each provider's adapter expects different variable names:
 * - mysql: DATABASE_HOST, DATABASE_USER, DATABASE_PASSWORD, DATABASE_NAME, DATABASE_PORT
 * - sqlserver: HOST, DB_USER, DB_PASSWORD, DB_NAME
 */
export function buildIndividualEnvLines(
  providerKey: string,
  databaseUrl: string,
): string {
  const parsed = parseDatabaseUrl(providerKey, databaseUrl);
  if (!parsed) {
    return "";
  }

  const lines: string[] = [];

  if (providerKey === "mysql") {
    // MySQL adapter expects: DATABASE_HOST, DATABASE_USER, DATABASE_PASSWORD, DATABASE_NAME, DATABASE_PORT
    if (parsed.host)
      lines.push(`DATABASE_HOST="${sanitizeEnvValue(parsed.host)}"`);
    if (parsed.user)
      lines.push(`DATABASE_USER="${sanitizeEnvValue(parsed.user)}"`);
    if (parsed.password)
      lines.push(`DATABASE_PASSWORD="${sanitizeEnvValue(parsed.password)}"`);
    if (parsed.database)
      lines.push(`DATABASE_NAME="${sanitizeEnvValue(parsed.database)}"`);
    if (parsed.port)
      lines.push(`DATABASE_PORT="${sanitizeEnvValue(parsed.port)}"`);
  } else if (providerKey === "sqlserver") {
    // SQL Server adapter expects: HOST, DB_USER, DB_PASSWORD, DB_NAME
    if (parsed.host) lines.push(`HOST="${sanitizeEnvValue(parsed.host)}"`);
    if (parsed.user) lines.push(`DB_USER="${sanitizeEnvValue(parsed.user)}"`);
    if (parsed.password)
      lines.push(`DB_PASSWORD="${sanitizeEnvValue(parsed.password)}"`);
    if (parsed.database)
      lines.push(`DB_NAME="${sanitizeEnvValue(parsed.database)}"`);
    // Note: encrypt is already in DATABASE_URL, adapter reads from connection string options
  }

  return lines.join("\n");
}