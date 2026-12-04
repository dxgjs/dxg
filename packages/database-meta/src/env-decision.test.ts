import { describe, test, expect } from "vitest";
import { decideEnvDatabaseUrl } from "./env-decision";
import { providerPlaceholders } from "./placeholders";

describe("decideEnvDatabaseUrl", () => {
  test("sqlite without user URL writes file:./dev.db", () => {
    const result = decideEnvDatabaseUrl({
      providerKey: "sqlite",
      userDatabaseUrl: undefined,
      envExists: false,
      envHasDatabaseUrl: false,
    });
    expect(result.databaseUrlLine).toBe('DATABASE_URL="file:./dev.db"');
    expect(result.wrotePlaceholder).toBe(true);
  });

  test("sqlite with user URL writes user URL", () => {
    const result = decideEnvDatabaseUrl({
      providerKey: "sqlite",
      userDatabaseUrl: "file:./custom.db",
      envExists: false,
      envHasDatabaseUrl: false,
    });
    expect(result.databaseUrlLine).toBe('DATABASE_URL="file:./custom.db"');
    expect(result.wrotePlaceholder).toBe(false);
  });

  test("postgresql without user URL writes placeholder", () => {
    const result = decideEnvDatabaseUrl({
      providerKey: "postgresql",
      userDatabaseUrl: undefined,
      envExists: false,
      envHasDatabaseUrl: false,
    });
    expect(result.databaseUrlLine).toBe(
      `DATABASE_URL="${providerPlaceholders.postgresql}"`
    );
    expect(result.wrotePlaceholder).toBe(true);
  });

  test("postgresql with user URL writes user URL", () => {
    const result = decideEnvDatabaseUrl({
      providerKey: "postgresql",
      userDatabaseUrl: "postgresql://user:pass@localhost/db",
      envExists: false,
      envHasDatabaseUrl: false,
    });
    expect(result.databaseUrlLine).toBe(
      'DATABASE_URL="postgresql://user:pass@localhost/db"'
    );
    expect(result.wrotePlaceholder).toBe(false);
  });

  test("existing .env with DATABASE_URL returns null (no write)", () => {
    const result = decideEnvDatabaseUrl({
      providerKey: "postgresql",
      userDatabaseUrl: undefined,
      envExists: true,
      envHasDatabaseUrl: true,
    });
    expect(result.databaseUrlLine).toBeNull();
    expect(result.wrotePlaceholder).toBe(false);
  });

  test("mysql individual params included when no user URL", () => {
    const result = decideEnvDatabaseUrl({
      providerKey: "mysql",
      userDatabaseUrl: undefined,
      envExists: false,
      envHasDatabaseUrl: false,
    });
    expect(result.individualLines).toContain("DATABASE_HOST");
    expect(result.individualLines).toContain("DATABASE_USER");
    expect(result.wrotePlaceholder).toBe(true);
  });
});