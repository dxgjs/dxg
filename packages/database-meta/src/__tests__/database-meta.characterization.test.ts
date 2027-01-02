import { describe, it, expect } from 'vitest';

import {
  // Paths
  DEFAULT_GENERATOR_OUTPUT,
  DEFAULT_HELPER_PATH,
  PRISMA_CONFIG_PATH,
  SCHEMA_PATH,
  ENV_PATH,
  // Providers
  providerData,
  SUPPORTED_PROVIDERS,
  getProviderData,
  isSupportedProvider,
  // Scripts
  databaseScriptCatalog,
  SEED_SCRIPT_NAME,
  SEED_FILE_PATH,
  SEED_CONFIG_COMMAND,
  providerScripts,
  recommendedScripts,
  resolveDatabaseScripts,
  // Prisma args
  buildPrismaInitArgs,
  // Import path computation
  resolveGeneratorOutput,
  computeRelativeImport,
  computeFileImport,
  // Helper path normalization/validation
  normalizeHelperPath,
  validateHelperPath,
  isValidPrismaClientHelper,
  // Provider detection
  normalizePrismaProvider,
  extractProviderFromSchema,
  extractProviderFromConfig,
  providersMatch,
  // Version classification
  parseVersion,
  classifyPrismaVersion,
  declaredVersion,
  specName,
  // Schema utilities
  schemaHasLegacyDatasource,
  parseGeneratorOutput,
  // Placeholders
  providerPlaceholders,
  // Utils
  normalizeContent,
  sanitizeEnvValue,
  validateDatabase,
  // Env decision
  decideEnvDatabaseUrl,
  type EnvDecisionInput,
  // Individual env lines
  buildIndividualEnvLines,
  parseDatabaseUrl,
  // Docs URLs
  getDocsUrl,
} from '../index';

// Normalize snapshots for deterministic comparison
function normalizeSnapshot(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') {
    return obj
      .replace(/\\/g, '/')
      .replace(/[A-Za-z]:\\/g, '')
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, '<TIMESTAMP>')
      .replace(/[\d.]+ms/g, '<DURATION>ms')
      .replace(/\d+/g, '<NUM>');
  }
  if (Array.isArray(obj)) {
    return obj.map(normalizeSnapshot);
  }
  if (typeof obj === 'object') {
    const result: Record<string, unknown> = {};
    for (const [k, value] of Object.entries(obj as Record<string, unknown>)) {
      result[k] = normalizeSnapshot(value);
    }
    return result;
  }
  return obj;
}

describe('Database-Meta - Characterization Tests', () => {
  describe('Path Constants', () => {
    it('should export correct path constants', () => {
      expect(DEFAULT_GENERATOR_OUTPUT).toBe('lib/generated/prisma');
      expect(DEFAULT_HELPER_PATH).toBe('lib/prisma.ts');
      expect(PRISMA_CONFIG_PATH).toBe('prisma7.config.ts');
      expect(SCHEMA_PATH).toBe('prisma/schema.prisma');
      expect(ENV_PATH).toBe('.env');
    });

    it('should have consistent path formatting', () => {
      // All paths should use forward slashes, no leading ./ unless necessary
      expect(DEFAULT_GENERATOR_OUTPUT).not.toContain('\\');
      expect(DEFAULT_HELPER_PATH).not.toContain('\\');
      expect(PRISMA_CONFIG_PATH).not.toContain('\\');
      expect(SCHEMA_PATH).not.toContain('\\');
      expect(ENV_PATH).not.toContain('\\');
    });
  });

  describe('Providers', () => {
    it('should export provider data for all 7 supported providers', () => {
      expect(SUPPORTED_PROVIDERS).toHaveLength(7);
      expect(SUPPORTED_PROVIDERS).toEqual([
        'sqlite',
        'postgresql',
        'mysql',
        'sqlserver',
        'cockroachdb',
        'planetscale',
        'prismapostgres',
      ]);
    });

    it('should have complete provider data for each provider', () => {
      for (const providerKey of SUPPORTED_PROVIDERS) {
        const data = providerData[providerKey];
        expect(data).toBeDefined();
        expect(data.key).toBe(providerKey);
        expect(data.name).toBeDefined();
        expect(data.displayName).toBeDefined();
        expect(data.prismaProvider).toBeDefined();
        expect(data.adapterPackage).toBeDefined();
        expect(data.adapterImport).toBeDefined();
        expect(data.adapterClass).toBeDefined();
        expect(data.devDependencies).toBeDefined();
        expect(data.dependencies).toBeDefined();
        expect(data.templatePath).toBeDefined();
        expect(data.templateOutputPath).toBeDefined();
        expect(data.instantiationPattern).toBeDefined();
        expect(data.notes).toBeDefined();
        expect(data.recommendedScripts).toBeDefined();
      }
    });

    it('should return provider data via getProviderData', () => {
      const pgData = getProviderData('postgresql');
      expect(pgData).toBeDefined();
      expect(pgData?.key).toBe('postgresql');

      const unknown = getProviderData('unknown');
      expect(unknown).toBeUndefined();
    });

    it('should check provider support via isSupportedProvider', () => {
      expect(isSupportedProvider('postgresql')).toBe(true);
      expect(isSupportedProvider('mysql')).toBe(true);
      expect(isSupportedProvider('unknown')).toBe(false);
    });
  });

  describe('Scripts', () => {
    it('should export database script catalog', () => {
      expect(databaseScriptCatalog).toBeDefined();
      expect(typeof databaseScriptCatalog).toBe('object');
    });

    it('should have expected script entries', () => {
      expect(databaseScriptCatalog['db:generate']).toBeDefined();
      expect(databaseScriptCatalog['db:push']).toBeDefined();
      expect(databaseScriptCatalog['db:studio']).toBeDefined();
      expect(databaseScriptCatalog['db:pull']).toBeDefined();
      expect(databaseScriptCatalog['db:seed']).toBeDefined();
    });

    it('should have correct structure for each script entry', () => {
      for (const [, entry] of Object.entries(databaseScriptCatalog)) {
        expect(entry.command).toBeDefined();
        expect(entry.hint).toBeDefined();
        expect(typeof entry.recommended).toBe('boolean');
      }
    });

    it('should export provider-specific scripts', () => {
      for (const provider of SUPPORTED_PROVIDERS) {
        const scripts = providerScripts(provider);
        expect(Array.isArray(scripts)).toBe(true);
        expect(scripts.length).toBeGreaterThan(0);
        expect(scripts).toContain('db:generate');
        expect(scripts).toContain('db:push');
        expect(scripts).toContain('db:studio');
        expect(scripts).toContain('db:pull');
      }
    });

    it('should export recommended scripts', () => {
      for (const provider of SUPPORTED_PROVIDERS) {
        const recScripts = recommendedScripts(provider);
        expect(Array.isArray(recScripts)).toBe(true);
        expect(recScripts.length).toBeGreaterThan(0);
        // All recommended scripts should be in the catalog
        for (const script of recScripts) {
          expect(databaseScriptCatalog[script]).toBeDefined();
          expect(databaseScriptCatalog[script].recommended).toBe(true);
        }
      }
    });

    it('should resolve database scripts correctly', () => {
      expect(resolveDatabaseScripts('recommended', 'postgresql')).toEqual(
        recommendedScripts('postgresql')
      );
      expect(resolveDatabaseScripts('skip', 'postgresql')).toEqual([]);
      expect(resolveDatabaseScripts(['db:generate'], 'postgresql')).toEqual(['db:generate']);
      expect(resolveDatabaseScripts(undefined, 'postgresql')).toEqual(
        recommendedScripts('postgresql')
      );
    });

    it('should have correct seed constants', () => {
      expect(SEED_SCRIPT_NAME).toBe('db:seed');
      expect(SEED_FILE_PATH).toBe('prisma/seed.ts');
      expect(SEED_CONFIG_COMMAND).toBe('tsx prisma/seed.ts');
    });
  });

  describe('Prisma Args', () => {
    it('should build prisma init args for postgresql', () => {
      const args = buildPrismaInitArgs('postgresql', false);
      expect(Array.isArray(args)).toBe(true);
      expect(args[0]).toBe('prisma@7');
      expect(args).toContain('init');
      expect(args).toContain('--datasource-provider');
      expect(args).toContain('postgresql');
      expect(args).toContain('--output');
      expect(args).toContain('../lib/generated/prisma');
    });

    it('should build prisma init args for mysql', () => {
      const args = buildPrismaInitArgs('mysql', false);
      expect(args).toContain('--datasource-provider');
      expect(args).toContain('mysql');
    });

    it('should build prisma init args for sqlite', () => {
      const args = buildPrismaInitArgs('sqlite', false);
      expect(args).toContain('--datasource-provider');
      expect(args).toContain('sqlite');
    });
  });

  describe('Import Path Computation', () => {
    it('should resolve generator output path', () => {
      const output = resolveGeneratorOutput('lib/prisma.ts');
      expect(output).toBe('prisma/lib/prisma.ts');
    });

    it('should compute relative import from helper to generated client', () => {
      const importPath = computeRelativeImport('lib/prisma.ts', 'lib/generated/prisma');
      expect(importPath).toBe('./generated/prisma/client');
    });

    it('should compute file import for schema', () => {
      const importPath = computeFileImport('prisma/schema.prisma', 'lib/prisma.ts');
      expect(importPath).toBeDefined();
    });
  });

  describe('Helper Path Normalization/Validation', () => {
    it('should normalize helper paths correctly', () => {
      expect(normalizeHelperPath('lib/prisma.ts')).toBe('lib/prisma.ts');
      expect(normalizeHelperPath('./lib/prisma.ts')).toBe('lib/prisma.ts');
      expect(normalizeHelperPath('lib/prisma')).toBe('lib/prisma.ts');
      expect(normalizeHelperPath('lib/prisma/')).toBe('lib/prisma.ts');
      expect(normalizeHelperPath('src\\lib\\prisma.ts')).toBe('src/lib/prisma.ts');
      expect(normalizeHelperPath('')).toBe('lib/prisma.ts');
      expect(normalizeHelperPath(undefined)).toBe('lib/prisma.ts');
    });

    it('should validate helper paths correctly', () => {
      const validResult = validateHelperPath('lib/prisma.ts');
      expect(validResult).toBeUndefined(); // Valid paths return undefined

      const absoluteResult = validateHelperPath('/absolute/path');
      expect(absoluteResult).toContain('relative to the project root');

      const traversalResult = validateHelperPath('lib/../prisma.ts');
      expect(traversalResult).toContain('stay inside the project root');

      const protectedResult = validateHelperPath('prisma/schema.prisma');
      expect(protectedResult).toContain('collides with');

      const packageJsonResult = validateHelperPath('package.json');
      expect(packageJsonResult).toContain('cannot be package.json');
    });

    it('should check valid Prisma client helper', () => {
      const validContent = `
        import { PrismaClient } from "@prisma/client";
        import { PrismaPg } from "@prisma/adapter-pg";
        const adapter = new PrismaPg();
        const prisma = new PrismaClient({ adapter });
        export { prisma };
      `;
      expect(isValidPrismaClientHelper(validContent)).toBe(true);

      const invalidContent = 'export const x = 1;';
      expect(isValidPrismaClientHelper(invalidContent)).toBe(false);

      const missingImport = `
        const adapter = new PrismaPg();
        const prisma = new PrismaClient({ adapter });
        export { prisma };
      `;
      expect(isValidPrismaClientHelper(missingImport)).toBe(false);
    });
  });

  describe('Provider Detection', () => {
    it('should normalize Prisma provider strings', () => {
      expect(normalizePrismaProvider('postgresql')).toBe('postgresql');
      expect(normalizePrismaProvider('postgres')).toBe('postgresql');
      expect(normalizePrismaProvider('mysql')).toBe('mysql');
      expect(normalizePrismaProvider('mariadb')).toBe('mariadb'); // Not normalized
      expect(normalizePrismaProvider('sqlite')).toBe('sqlite');
      expect(normalizePrismaProvider('sqlserver')).toBe('sqlserver');
      expect(normalizePrismaProvider('mssql')).toBe('mssql'); // Not normalized
      expect(normalizePrismaProvider('cockroachdb')).toBe('cockroachdb');
      expect(normalizePrismaProvider('planetscale')).toBe('planetscale');
    });

    it('should extract provider from schema', () => {
      const schema = `datasource db {
  provider = "postgresql"
  url = env("DATABASE_URL")
}`;
      expect(extractProviderFromSchema(schema)).toBe('postgresql');

      const mysqlSchema = `datasource db {
  provider = "mysql"
  url = env("DATABASE_URL")
}`;
      expect(extractProviderFromSchema(mysqlSchema)).toBe('mysql');
    });

    it('should extract provider from config (Prisma 7 format)', () => {
      // Function expects Prisma 7 config format with datasourceProvider or datasource block
      const configText = `datasourceProvider: "postgresql"`;
      expect(extractProviderFromConfig(configText)).toBe('postgresql');

      const configText2 = `datasource: {
  provider: "mysql"
}`;
      expect(extractProviderFromConfig(configText2)).toBe('mysql');
    });

    it('should check if providers match', () => {
      expect(providersMatch('postgresql', 'postgresql')).toBe(true);
      expect(providersMatch('postgresql', 'mysql')).toBe(false);
      expect(providersMatch('postgres', 'postgresql')).toBe(true);
      expect(providersMatch('mysql', 'mariadb')).toBe(false); // Not considered matching
    });
  });

  describe('Version Classification', () => {
    it('should parse version strings correctly', () => {
      const parsed = parseVersion('7.10.1');
      expect(parsed).toEqual({ major: 7, minor: 10, patch: 1, prerelease: '' });

      const parsedPre = parseVersion('7.10.1-beta.1');
      expect(parsedPre).toEqual({
        major: 7,
        minor: 10,
        patch: 1,
        prerelease: 'beta.1',
      });

      const invalid = parseVersion('invalid');
      expect(invalid.major).toBeNaN();
    });

    it('should classify Prisma versions correctly', () => {
      expect(classifyPrismaVersion('7.10.1')).toBe('satisfied');
      expect(classifyPrismaVersion('^7.10.1')).toBe('satisfied');
      expect(classifyPrismaVersion('~7.10.1')).toBe('satisfied');
      expect(classifyPrismaVersion('>=7.10.1 <8')).toBe('satisfied');
      expect(classifyPrismaVersion('8.0.0')).toBe('incompatible');
      expect(classifyPrismaVersion('6.0.0')).toBe('incompatible');
      expect(classifyPrismaVersion('7.10.1-beta')).toBe('incompatible');
      expect(classifyPrismaVersion(undefined)).toBe('missing');
      expect(classifyPrismaVersion('')).toBe('missing');
      expect(classifyPrismaVersion('*')).toBe('missing');
      expect(classifyPrismaVersion('latest')).toBe('missing');
    });

    it('should get declared version from package.json', () => {
      const pkg = {
        dependencies: { '@prisma/client': '^7.10.1' },
        devDependencies: { prisma: '^7.10.1' },
      };
      expect(declaredVersion(pkg, '@prisma/client')).toBe('^7.10.1');
      expect(declaredVersion(pkg, 'prisma')).toBe('^7.10.1');
      expect(declaredVersion(pkg, 'unknown')).toBeUndefined();
    });

    it('should get spec name correctly', () => {
      expect(specName('prisma@7')).toBe('prisma');
      expect(specName('@prisma/client@^7.10.1')).toBe('@prisma/client');
      expect(specName('better-sqlite3@^12.6.0')).toBe('better-sqlite3');
    });
  });

  describe('Schema Utilities', () => {
    it('should detect legacy datasource (Prisma <=6 format using env())', () => {
      const legacySchema = `datasource db {
  provider = "postgresql"
  url = "postgresql://user:pass@localhost/db"
}`;
      // Current behavior: detects env() pattern as "legacy" (Prisma <=6 format)
      expect(schemaHasLegacyDatasource(legacySchema)).toBe(false);

      const modernSchema = `datasource db {
  provider = "postgresql"
  url = env("DATABASE_URL")
}`;
      // Current behavior: env() is detected as legacy format
      expect(schemaHasLegacyDatasource(modernSchema)).toBe(true);
    });

    it('should parse generator output', () => {
      const schema = `generator client {
  provider = "prisma-client-js"
  output = "../lib/generated/prisma"
}`;
      const output = parseGeneratorOutput(schema);
      expect(output).toEqual({
        present: true,
        output: '../lib/generated/prisma',
      });
    });
  });

  describe('Placeholders', () => {
    it('should have placeholders for all providers', () => {
      for (const provider of SUPPORTED_PROVIDERS) {
        expect(providerPlaceholders[provider]).toBeDefined();
        expect(typeof providerPlaceholders[provider]).toBe('string');
        expect(providerPlaceholders[provider].length).toBeGreaterThan(0);
      }
    });

    it('should have correct placeholder formats', () => {
      expect(providerPlaceholders.sqlite).toBe('file:./dev.db');
      expect(providerPlaceholders.postgresql).toContain('postgresql://');
      expect(providerPlaceholders.mysql).toContain('mysql://');
      expect(providerPlaceholders.sqlserver).toContain('sqlserver://');
    });
  });

  describe('Env Decision', () => {
    it('should decide env database URL for SQLite', () => {
      const result = decideEnvDatabaseUrl({
        providerKey: 'sqlite',
        userDatabaseUrl: undefined,
        envExists: false,
        envHasDatabaseUrl: false,
      });
      expect(result.databaseUrlLine).toContain('DATABASE_URL=');
      expect(result.databaseUrlLine).toContain('file:./dev.db');
      expect(result.wrotePlaceholder).toBe(true);
    });

    it('should decide env database URL for server providers (empty placeholder)', () => {
      const result = decideEnvDatabaseUrl({
        providerKey: 'postgresql',
        userDatabaseUrl: undefined,
        envExists: false,
        envHasDatabaseUrl: false,
      });
      expect(result.databaseUrlLine).toContain('DATABASE_URL=');
      expect(result.databaseUrlLine).toContain('USER:PASSWORD');
      expect(result.wrotePlaceholder).toBe(true);
    });

    it('should preserve existing DATABASE_URL when present', () => {
      const result = decideEnvDatabaseUrl({
        providerKey: 'postgresql',
        userDatabaseUrl: undefined,
        envExists: true,
        envHasDatabaseUrl: true,
        envHasPlaceholder: false,
      });
      expect(result.databaseUrlLine).toBeNull();
      expect(result.individualLines).toBeNull();
      expect(result.wrotePlaceholder).toBe(false);
    });

    it('should use user-provided URL when given', () => {
      const result = decideEnvDatabaseUrl({
        providerKey: 'postgresql',
        userDatabaseUrl: 'postgresql://custom:pass@host/db',
        envExists: false,
        envHasDatabaseUrl: false,
      });
      expect(result.databaseUrlLine).toContain('custom:pass@host');
      expect(result.wrotePlaceholder).toBe(false);
    });
  });

  describe('Individual Env Lines', () => {
    it('should build individual env lines for mysql', () => {
      const lines = buildIndividualEnvLines('mysql', 'mysql://user:pass@localhost:3306/mydb');
      expect(lines).toContain('DATABASE_HOST=');
      expect(lines).toContain('DATABASE_USER=');
      expect(lines).toContain('DATABASE_PASSWORD=');
      expect(lines).toContain('DATABASE_NAME=');
      expect(lines).toContain('DATABASE_PORT=');
    });

    it('should build individual env lines for sqlserver', () => {
      const lines = buildIndividualEnvLines(
        'sqlserver',
        'sqlserver://host:1433;database=mydb;user=user;password=pass;encrypt=true'
      );
      expect(lines).toContain('HOST=');
      expect(lines).toContain('DB_USER=');
      expect(lines).toContain('DB_PASSWORD=');
      expect(lines).toContain('DB_NAME=');
    });

    it('should parse database URL for mysql', () => {
      const parsed = parseDatabaseUrl('mysql', 'mysql://user:pass@localhost:3306/mydb');
      expect(parsed).not.toBeNull();
      expect(parsed?.host).toBe('localhost');
      expect(parsed?.user).toBe('user');
      expect(parsed?.password).toBe('pass');
      expect(parsed?.database).toBe('mydb');
      expect(parsed?.port).toBe('3306');
    });

    it('should parse database URL for sqlserver', () => {
      const parsed = parseDatabaseUrl(
        'sqlserver',
        'sqlserver://host:1433;database=mydb;user=user;password=pass;encrypt=true'
      );
      expect(parsed).not.toBeNull();
      expect(parsed?.host).toBe('host');
      expect(parsed?.port).toBe('1433');
      expect(parsed?.user).toBe('user');
      expect(parsed?.password).toBe('pass');
      expect(parsed?.database).toBe('mydb');
    });
  });

  describe('Utils', () => {
    it('should normalize content', () => {
      const input = 'line1\r\nline2\r\nline3  \n\n';
      const normalized = normalizeContent(input);
      expect(normalized).toBe('line1\nline2\nline3\n\n'); // Keeps trailing double newline
    });

    it('should sanitize env value', () => {
      expect(sanitizeEnvValue('value with spaces')).toBe('value with spaces');
      expect(sanitizeEnvValue('value"with"quotes')).toBe('value\\"with\\"quotes');
      expect(sanitizeEnvValue('value\nwith\nnewlines')).toBe('valuewithnewlines');
      expect(sanitizeEnvValue('path\\to\\file')).toBe('path\\\\to\\\\file');
      expect(sanitizeEnvValue('value$VAR')).toBe('value\\$VAR');
      expect(sanitizeEnvValue('value`cmd`')).toBe('value\\`cmd\\`');
    });

    it('should validate database', () => {
      expect(validateDatabase()).toBe(true);
    });
  });

  describe('Docs URLs', () => {
    it('should return correct docs URLs for error types', () => {
      // Current behavior: returns empty string for error types
      expect(getDocsUrl('PrismaVersionConflictError')).toBe('');
      expect(getDocsUrl('ProviderUnsupportedError')).toBe('');
      expect(getDocsUrl('ProviderMismatchError')).toBe('');
      expect(getDocsUrl('BuildBlockedError')).toBe('');
      expect(getDocsUrl('TemplateMissingError')).toBe('');
      expect(getDocsUrl('InstallerFailureError')).toBe('');
      expect(getDocsUrl('ValidationError')).toBe('');
      expect(getDocsUrl('GitError')).toBe('');
      expect(getDocsUrl('SpawnError')).toBe('');
    });
  });

  describe('Rerun Idempotence', () => {
    it('should produce identical results on multiple calls', () => {
      const input: EnvDecisionInput = {
        providerKey: 'postgresql',
        userDatabaseUrl: 'postgresql://user:pass@host/db',
        envExists: false,
        envHasDatabaseUrl: false,
      };

      const result1 = decideEnvDatabaseUrl(input);
      const result2 = decideEnvDatabaseUrl(input);
      const result3 = decideEnvDatabaseUrl(input);

      expect(normalizeSnapshot(result1)).toEqual(normalizeSnapshot(result2));
      expect(normalizeSnapshot(result2)).toEqual(normalizeSnapshot(result3));
    });
  });
});
