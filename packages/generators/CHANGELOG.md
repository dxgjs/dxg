# @dxgjs/generators

## 0.2.0

### Minor Changes

- [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Centralize error documentation URLs and add parseDatabaseUrl utility:
  
  ## @dxgjs/errors
  - Add `ERROR_DOCS_URLS` mapping all DXG error classes to Prisma ORM v7 documentation URLs
  - Add `getDocsUrl(errorName)` helper to retrieve docs URL by error name
  - Add `ALLOWED_DOCS_HOSTNAMES` array for test validation of external documentation links
  - Replace hardcoded `dxg.dev/errors/*` URLs with centralized mapping
  - Add comprehensive test coverage for URL mapping and hostname validation
  
  ## @dxgjs/generators
  - Add `parseDatabaseUrl()` utility to extract connection parameters from database URLs (PostgreSQL, MySQL, SQL Server)
  - Write placeholder `DATABASE_URL` for server providers in non-interactive mode (previously left empty)
    - Template format: `postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public`
    - Similar templates for MySQL and SQL Server
  - Fix SQL Server URL parsing (host:port extraction + query parameters)
  - Update CLI next-steps output to display placeholder values that users must replace
  - Add tests for `parseDatabaseUrl` with various URL formats

### Patch Changes

- Updated dependencies [[`ff417ea`](https://github.com/dxgjs/dxg/commit/ff417ea52d37f2b1139c64230944b4ec1e9b8c83), [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b), [`2bf0634`](https://github.com/dxgjs/dxg/commit/2bf0634ebfb93cdb9d7a96d43da52d703fd26fb7), [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b), [`2abf1b3`](https://github.com/dxgjs/dxg/commit/2abf1b31d3c2135e37fa7db91f27c24bcc7c91bc)]:
  - @dxgjs/errors@0.2.0
  - @dxgjs/fs@0.1.1
  - @dxgjs/workspace@0.1.1
  - @dxgjs/database-meta@0.1.1
  - @dxgjs/templates@0.1.1

## 0.1.0

### Minor Changes

- Initial release of DXG monorepo.

### Patch Changes

- Updated dependencies []:
  - @dxgjs/fs@0.1.0
  - @dxgjs/prompts@0.1.0
  - @dxgjs/templates@0.1.0
