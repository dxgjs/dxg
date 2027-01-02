/**
 * Prisma documentation URLs for each supported database provider.
 * All URLs point to the official Prisma v7 documentation.
 */

export type ProviderKey =
  | 'sqlite'
  | 'postgresql'
  | 'mysql'
  | 'planetscale'
  | 'cockroachdb'
  | 'prismapostgres'
  | 'sqlserver';

const DOCS_URLS: Record<ProviderKey, string> = {
  sqlite: 'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sqlite',
  postgresql: 'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql',
  mysql: 'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/mysql',
  planetscale:
    'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/mysql#planetscale',
  cockroachdb: 'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/cockroachdb',
  prismapostgres: 'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql',
  sqlserver: 'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sqlserver',
};

/**
 * Get the Prisma documentation URL for a given database provider.
 * @param provider - The provider key (e.g., "sqlite", "postgresql", "mysql", etc.)
 * @returns The documentation URL string
 */
export function getDocsUrl(provider: string): string {
  return DOCS_URLS[provider as ProviderKey] ?? '';
}
