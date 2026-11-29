---
"@dxgjs/errors": minor
"@dxgjs/generators": minor
---

Centralize error documentation URLs and add parseDatabaseUrl utility:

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