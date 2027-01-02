import type { DrizzleProviderData } from "./types";
import { DRIZZLE_PACKAGE_VERSION, DRIZZLE_ORM_VERSION } from "./version";

export type { DrizzleProviderData };

// Provider data — explicit and data-driven as required
// templateName: file name only (e.g., "drizzle-client-lib-postgresql.tmpl").
// Resolution is caller-based via @dxgjs/templates (getTemplateBasePath + resolveTemplatePath).
export const drizzleProviderData: Record<string, DrizzleProviderData> = {
  postgresql: {
    key: "postgresql",
    name: "PostgreSQL",
    displayName: "PostgreSQL",
    drizzleDialect: "postgresql",
    driverPackage: "postgres",
    drizzleImport: "drizzle-orm/postgres-js",
    devDependencies: [
      `drizzle-kit@${DRIZZLE_PACKAGE_VERSION}`,
      "@types/node",
      "@types/pg",
    ],
    dependencies: [
      `drizzle-orm@${DRIZZLE_ORM_VERSION}`,
      "postgres",
      "dotenv",
    ],
    templateName: "drizzle-client-lib-postgresql.tmpl",
    templateOutputPath: "lib/db.ts",
    instantiationPattern: "connectionString",
    notes:
      "PostgreSQL is a powerful, open source object-relational database system. Uses postgres.js driver.",
    recommendedScripts: ["db:generate", "db:push", "db:studio", "db:pull"],
  },
  mysql: {
    key: "mysql",
    name: "MySQL",
    displayName: "MySQL",
    drizzleDialect: "mysql",
    driverPackage: "mysql2",
    drizzleImport: "drizzle-orm/mysql2",
    devDependencies: [
      `drizzle-kit@${DRIZZLE_PACKAGE_VERSION}`,
      "@types/node",
    ],
    dependencies: [
      `drizzle-orm@${DRIZZLE_ORM_VERSION}`,
      "mysql2",
      "dotenv",
    ],
    templateName: "drizzle-client-lib-mysql.tmpl",
    templateOutputPath: "lib/db.ts",
    instantiationPattern: "individualParams",
    notes:
      "MySQL is a widely-used open source relational database management system. Uses mysql2 driver.",
    recommendedScripts: ["db:generate", "db:push", "db:studio", "db:pull"],
  },
  sqlite: {
    key: "sqlite",
    name: "SQLite",
    displayName: "SQLite",
    drizzleDialect: "sqlite",
    driverPackage: "better-sqlite3",
    drizzleImport: "drizzle-orm/better-sqlite3",
    devDependencies: [
      `drizzle-kit@${DRIZZLE_PACKAGE_VERSION}`,
      "@types/node",
      "@types/better-sqlite3",
    ],
    dependencies: [
      `drizzle-orm@${DRIZZLE_ORM_VERSION}`,
      "better-sqlite3@^12.6.0",
      "dotenv",
    ],
    templateName: "drizzle-client-lib-sqlite.tmpl",
    templateOutputPath: "lib/db.ts",
    instantiationPattern: "connectionString",
    notes:
      "SQLite is a file-based database suited for development and prototyping. Uses better-sqlite3 driver (pinned to ^12.6.0 for compatibility).",
    recommendedScripts: ["db:generate", "db:push", "db:studio", "db:pull"],
  },
  sqlserver: {
    key: "sqlserver",
    name: "SQL Server",
    displayName: "SQL Server",
    drizzleDialect: "mssql",
    driverPackage: "mssql",
    drizzleImport: "drizzle-orm/mssql",
    devDependencies: [
      `drizzle-kit@${DRIZZLE_PACKAGE_VERSION}`,
      "@types/node",
      "@types/mssql",
    ],
    dependencies: [
      `drizzle-orm@${DRIZZLE_ORM_VERSION}`,
      "mssql",
      "dotenv",
    ],
    templateName: "drizzle-client-lib-sqlserver.tmpl",
    templateOutputPath: "lib/db.ts",
    instantiationPattern: "individualParams",
    notes:
      "Microsoft SQL Server is a relational database management system developed by Microsoft. Uses node-mssql driver.",
    recommendedScripts: ["db:generate", "db:push", "db:studio", "db:pull"],
  },
  cockroachdb: {
    key: "cockroachdb",
    name: "CockroachDB",
    displayName: "CockroachDB",
    drizzleDialect: "cockroachdb",
    driverPackage: "pg",
    drizzleImport: "drizzle-orm/cockroach",
    devDependencies: [
      `drizzle-kit@${DRIZZLE_PACKAGE_VERSION}`,
      "@types/node",
      "@types/pg",
    ],
    dependencies: [
      `drizzle-orm@${DRIZZLE_ORM_VERSION}`,
      "pg",
      "dotenv",
    ],
    templateName: "drizzle-client-lib-cockroachdb.tmpl",
    templateOutputPath: "lib/db.ts",
    instantiationPattern: "connectionString",
    notes:
      "CockroachDB is a distributed SQL database built on a transactional and strongly-consistent key-value store. Uses pg driver with CockroachDB dialect.",
    recommendedScripts: ["db:generate", "db:push", "db:studio", "db:pull"],
  },
  planetscale: {
    key: "planetscale",
    name: "PlanetScale",
    displayName: "PlanetScale (MySQL)",
    drizzleDialect: "mysql",
    driverPackage: "@planetscale/database",
    drizzleImport: "drizzle-orm/planetscale",
    devDependencies: [
      `drizzle-kit@${DRIZZLE_PACKAGE_VERSION}`,
      "@types/node",
    ],
    dependencies: [
      `drizzle-orm@${DRIZZLE_ORM_VERSION}`,
      "@planetscale/database",
      "dotenv",
    ],
    templateName: "drizzle-client-lib-planetscale.tmpl",
    templateOutputPath: "lib/db.ts",
    instantiationPattern: "connectionString",
    notes:
      "PlanetScale is a serverless database platform built on Vitess. Uses @planetscale/database HTTP driver with MySQL dialect.",
    recommendedScripts: ["db:generate", "db:push", "db:studio", "db:pull"],
  },
};

/** All supported Drizzle provider keys. */
export const SUPPORTED_DRIZZLE_PROVIDERS = Object.keys(drizzleProviderData) as Array<
  keyof typeof drizzleProviderData
>;

/** Get Drizzle provider data by key, or undefined if not supported. */
export function getDrizzleProviderData(key: string): DrizzleProviderData | undefined {
  return drizzleProviderData[key as keyof typeof drizzleProviderData];
}

/** Check if a Drizzle provider key is supported. */
export function isSupportedDrizzleProvider(key: string): boolean {
  return key in drizzleProviderData;
}