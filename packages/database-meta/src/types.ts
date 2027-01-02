/**
 * Shared types for database generator and doctor.
 * Single source of truth for provider data, scripts, and inspection types.
 */

export interface ProviderData {
  key: string;
  name: string;
  displayName: string;
  prismaProvider: string;
  adapterPackage: string;
  adapterImport: string;
  adapterClass: string;
  driverPackage: string;
  devDependencies: string[];
  dependencies: string[];
  templatePath: string;
  templateOutputPath: string;
  instantiationPattern: "connectionString" | "individualParams";
  notes: string;
  recommendedScripts: string[];
  supportsMigrations?: boolean;
}

export interface DatabaseScriptCatalogEntry {
  command: string;
  hint: string;
  recommended: boolean;
}

export type DatabaseScriptCatalog = Record<string, DatabaseScriptCatalogEntry>;

/** Drizzle ORM provider data — templateName only (caller-based resolution via @dxgjs/templates). */
export interface DrizzleProviderData {
  key: string;
  name: string;
  displayName: string;
  drizzleDialect: string;
  driverPackage: string;
  drizzleImport: string;
  devDependencies: string[];
  dependencies: string[];
  templateName: string;
  templateOutputPath: string;
  instantiationPattern: "connectionString" | "individualParams";
  notes: string;
  recommendedScripts: string[];
}

/** Drizzle script catalog entry. */
export interface DrizzleScriptCatalogEntry {
  command: string;
  hint: string;
  recommended: boolean;
}

/** Drizzle script catalog type. */
export type DrizzleScriptCatalog = Record<string, DrizzleScriptCatalogEntry>;

/** Prisma declaration classification (7.x verification policy). */
export type PrismaVersionClass =
  | "satisfied" // declares a valid 7.x version or range (not prerelease, not 8.x)
  | "incompatible" // any 6.x / 8.x / prerelease — conflict, abort before install
  | "missing"; // not declared at all (fresh project, or repairable install)

/** Drizzle declaration classification (0.x verification policy). */
export type DrizzleVersionClass =
  | "satisfied" // declares a valid 0.x version or range (not prerelease, not 1.x)
  | "incompatible" // any 1.x / prerelease — conflict, abort before install
  | "missing"; // not declared at all (fresh project, or repairable install)

/** Read-only project inspection for the database generator/doctor. */
export interface DatabaseInspection {
  /** prisma/schema.prisma exists on disk. */
  schemaExists: boolean;
  /** prisma7.config.ts exists on disk. */
  configExists: boolean;
  /** prisma/ directory exists. */
  prismaDirExists: boolean;
  /** prisma/ exists but holds no schema.prisma (early-fail gate). */
  prismaDirEmpty: boolean;
  /** Schema has a `generator client` block. */
  schemaHasGenerator: boolean;
  /** Generator output, project-root-relative POSIX; fallback default. */
  generatorOutput: string;
  /** True when the parsed output escapes the project root. */
  generatorOutputEscapesRoot: boolean;
  /** Schema declares the legacy (<=6) datasource url form -> P1012 under 7. */
  datasourceLegacyForm: boolean;
  /** Prisma CLI declaration class (7.x verification policy). */
  prismaVersion: PrismaVersionClass;
  /** Declared prisma spec string, when present. */
  prismaDeclaredSpec: string | undefined;
  /** @prisma/client declaration class. */
  clientVersion: PrismaVersionClass;
  /** Declared @prisma/client spec string, when present. */
  clientDeclaredSpec: string | undefined;
  /** Names of provider non-Prisma dependencies missing from package.json. */
  providerDependenciesMissing: string[];
  /**
   * The seed runner (tsx) is declared in package.json.
   */
  seedRunnerDeclared: boolean;
  /** prisma physically installed (agent-aware probe). */
  prismaInstalled: boolean;
  /** @prisma/client physically installed (agent-aware probe). */
  clientInstalled: boolean;
  /** .env exists. */
  envExists: boolean;
  /** .env exists and defines DATABASE_URL. */
  envHasDatabaseUrl: boolean;
  /** .env file content (read during inspection, before any writes). Used for additive reconciliation. */
  envContent?: string;
  /** Helper file candidates found on disk, normalized. */
  helperCandidates: string[];
  /** The default helper path, already normalized. */
  defaultHelperPath: string;

  // Drizzle-specific fields (optional for backward compatibility with existing inspections)
  /** drizzle.config.ts exists on disk. */
  drizzleConfigExists?: boolean;
  /** drizzle/schema.ts exists on disk. */
  drizzleSchemaExists?: boolean;
  /** drizzle/ directory exists. */
  drizzleDirExists?: boolean;
  /** drizzle-kit declaration class (0.x verification policy). */
  drizzleKitVersion?: DrizzleVersionClass;
  /** Declared drizzle-kit spec string, when present. */
  drizzleKitDeclaredSpec?: string;
  /** drizzle-orm declaration class (0.x verification policy). */
  drizzleOrmVersion?: DrizzleVersionClass;
  /** Declared drizzle-orm spec string, when present. */
  drizzleOrmDeclaredSpec?: string;
  /** drizzle-kit physically installed (agent-aware probe). */
  drizzleKitInstalled?: boolean;
  /** drizzle-orm physically installed (agent-aware probe). */
  drizzleOrmInstalled?: boolean;
}

/** Prisma provider detection state. */
export interface PrismaState {
  /** Whether Prisma is installed (schema.prisma or prisma7.config.ts exists). */
  installed: boolean;
  /** The detected provider key (e.g., "postgresql", "sqlite", "mysql"), or null if undetermined. */
  provider: string | null;
  /** Path to the schema file that was read, or null. */
  schemaPath: string | null;
}