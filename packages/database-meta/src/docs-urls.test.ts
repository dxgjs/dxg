import { describe, test, expect } from 'vitest';
import { getDocsUrl } from './docs-urls';

describe('getDocsUrl', () => {
  test.each([
    ['sqlite', 'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sqlite'],
    [
      'postgresql',
      'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql',
    ],
    ['mysql', 'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/mysql'],
    [
      'planetscale',
      'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/mysql#planetscale',
    ],
    [
      'cockroachdb',
      'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/cockroachdb',
    ],
    [
      'prismapostgres',
      'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql',
    ],
    ['sqlserver', 'https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sqlserver'],
  ])('%s returns correct URL', (provider, expected) => {
    expect(getDocsUrl(provider)).toBe(expected);
  });

  test('all URLs are https and allowed domain', () => {
    const providers = [
      'sqlite',
      'postgresql',
      'mysql',
      'planetscale',
      'cockroachdb',
      'prismapostgres',
      'sqlserver',
    ];
    for (const provider of providers) {
      const url = getDocsUrl(provider);
      expect(url).toMatch(/^https:\/\/www\.prisma\.io\//);
    }
  });
});
