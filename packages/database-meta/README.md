# @dxgjs/database-meta

Shared database metadata for DXG: supported providers, recommended scripts, path conventions, and pinned Prisma version.

> Internal package of the [DXG](https://github.com/dxgjs/dxg) monorepo. If you want to use DXG, install the CLI instead: `npx @dxgjs/cli`.

## Installation

```bash
npm i @dxgjs/database-meta
# or
pnpm add @dxgjs/database-meta
```

## Requirements

- Node.js >= 22.13
- ESM only

## Exports

### Prisma Version (Pinned)

```typescript
import { PRISMA_PINNED_VERSION, PRISMA_CLI_VERSION, PRISMA_PACKAGE_VERSION } from "@dxgjs/database-meta";

// "7.10.1" — used by all generators for consistency
```

### Paths & Conventions

```typescript
import {
  DEFAULT_GENERATOR_OUTPUT,  // "lib/generated/prisma"
  DEFAULT_HELPER_PATH,       // "lib/prisma.ts"
  PRISMA_CONFIG_PATH,        // "prisma/schema.prisma"
  SCHEMA_PATH,               // "prisma/schema.prisma"
  CONFIG_PATH,               // "prisma7.config.ts"
  ENV_PATH,                  // ".env"
} from "@dxgjs/database-meta";
```

### Providers

```typescript
import {
  SUPPORTED_PROVIDERS,       // ["sqlite", "postgresql", "mysql", "sqlserver", "cockroachdb", "planetscale", "prismapostgres"]
  providerData,              // Map of provider -> ProviderData
  getProviderData,           // (provider) => ProviderData
  isSupportedProvider,       // (provider) => boolean
  normalizePrismaProvider,   // (input) => canonical provider name
  extractProviderFromSchema, // (schemaContent) => provider
  extractProviderFromConfig, // (configContent) => provider
  providersMatch,            // (a, b) => boolean
  providerPlaceholders,      // (provider) => placeholder strings
} from "@dxgjs/database-meta";

type ProviderData = {
  name: string;
  prismaProvider: string;        // Prisma datasource provider
  adapterPackage?: string;       // @prisma/adapter-xxx
  driverPackage: string;         // e.g., "pg", "mysql2"
  defaultPort?: number;
  envVar: string;                // e.g., "DATABASE_URL"
  placeholderUrl: string;        // Placeholder for .env
  supportsPrismaMigrate: boolean;
  supportsPrismaDbPush: boolean;
  supportsShadowDatabase: boolean;
};
```

### Scripts

```typescript
import {
  databaseScriptCatalog,       // All known database scripts
  SEED_SCRIPT_NAME,            // "db:seed"
  SEED_FILE_PATH,              // "prisma/seed.ts"
  SEED_CONFIG_COMMAND,         // "prisma db seed"
  providerScripts,             // (provider) => scripts for that provider
  recommendedScripts,          // Default recommended scripts
  resolveDatabaseScripts,      // (provider, custom?) => final script list
} from "@dxgjs/database-meta";

type DatabaseScriptCatalogEntry = {
  name: string;
  command: string;
  description: string;
  recommended: boolean;
  provider?: string[];         // Only for specific providers
};
```

### Prisma Args

```typescript
import { buildPrismaInitArgs } from "@dxgjs/database-meta";

const args = buildPrismaInitArgs({ provider: "postgresql", noSkills: true });
// ["init", "--datasource-provider", "postgresql", "--no-skills"]
```

### Import Path Computation

```typescript
import {
  resolveGeneratorOutput,    // (schema) => output path
  computeRelativeImport,     // (from, to) => relative import
  computeFileImport,         // (from, to) => file import
  parseGeneratorOutput,      // (schema) => { output, client }
} from "@dxgjs/database-meta";
```

### Helper Path Normalization/Validation

```typescript
import {
  normalizeHelperPath,       // (path) => normalized
  validateHelperPath,        // (path) => boolean
  isValidPrismaClientHelper, // (path) => boolean
} from "@dxgjs/database-meta";
```

### Version Classification

```typescript
import {
  parseVersion,              // "7.10.1" => { major: 7, minor: 10, patch: 1 }
  classifyPrismaVersion,     // (version) => PrismaVersionClass
  declaredVersion,           // (packageJson) => version
  specName,                  // (version) => "prisma@7"
} from "@dxgjs/database-meta";

type PrismaVersionClass = "legacy" | "current" | "preview" | "unknown";
```

### Schema Utilities

```typescript
import { schemaHasLegacyDatasource, parseGeneratorOutput } from "@dxgjs/database-meta";
```

### Utils

```typescript
import {
  normalizeContent,      // Normalize line endings, trim
  sanitizeEnvValue,      // Sanitize for .env (escape special chars)
  validateDatabase,      // Validate database configuration
} from "@dxgjs/database-meta";
```

### Types

```typescript
type DatabaseInspection = {
  provider: string;
  models: string[];
  enums: string[];
  relations: string[];
};

type PrismaState = {
  generated: boolean;
  clientPath: string;
  version: string;
  schemaHash: string;
};
```

## Usage in Generators

```typescript
import {
  getProviderData,
  recommendedScripts,
  PRISMA_PINNED_VERSION,
  buildPrismaInitArgs,
} from "@dxgjs/database-meta";

const providerData = getProviderData("postgresql");
const scripts = recommendedScripts("postgresql");
const initArgs = buildPrismaInitArgs({ provider: "postgresql" });
```

## Relationship to @dxgjs/terminal

`@dxgjs/database-meta` is a dependency of `@dxgjs/generators`, which uses `@dxgjs/terminal` for unified terminal rendering and interactive prompts. Database metadata (providers, scripts, versions) is used by generators when setting up database configurations.

## Links

- Repository: https://github.com/dxgjs/dxg
- Issues: https://github.com/dxgjs/dxg/issues

## License

MIT