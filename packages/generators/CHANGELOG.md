# @dxgjs/generators

## 0.2.0

### Minor Changes

- [`c648608`](https://github.com/dxgjs/dxg/commit/c64860877fd295a3d6a332b0f964ec29bf571d57) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Deterministic .env writing with comprehensive test coverage:
  
  **@dxgjs/database-meta:**
  - Added centralized `decideEnvDatabaseUrl()` function as single source of truth for DATABASE_URL decisions
  - New `envHasPlaceholder` input to distinguish DXG-written placeholders from user-provided URLs
  - Added `getDocsUrl()` function with Prisma v7 documentation URLs for all supported providers
  - All docs URLs are HTTPS and use the allowed prisma.io domain
  - Added `sanitizeEnvValue()` to prevent environment variable injection (escapes newlines, $, backticks, quotes, backslashes)
  
  **@dxgjs/generators:**
  - Refactored `planDatabase()` to use centralized `decideEnvDatabaseUrl()` for deterministic .env writing
  - Fixed `executeDatabase()` to replace DXG-written placeholders when user provides explicit URL (idempotent override)
  - Preserves line endings (CRLF/LF) and user variables during .env reconciliation
  - Added comprehensive env-contract test matrix (87 tests) covering all providers, user URL states, .env states, rerun idempotence, edge cases
  - Added idempotence tests verifying reruns leave .env unchanged
  - Added .gitignore WARN for non-placeholder .env files not covered by gitignore rules
  
  **@dxgjs/doctor:**
  - Added framework validation check (Next.js App Router required, Pages Router/Vite/Astro/React Router warned)
  - Added `--check-only` and `--strict` flags for CI integration
  - Added `--json` output for machine-readable reports
  - Added `packageJsonMissing` context property to suppress cascading errors
  - Added runtime checks for Prisma connectivity, validation, client generation, migration status, query roundtrip, relation integrity, seed executable, shadow DB, drift detection
  - Fixed type errors in test files (packageJsonMissing, PrismaVersionClass types)
  
  **@dxgjs/cli:**
  - Updated doctor command with new flags and JSON output
  - Fixed help text and command parsing for new options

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

- Updated dependencies [[`ff417ea`](https://github.com/dxgjs/dxg/commit/ff417ea52d37f2b1139c64230944b4ec1e9b8c83), [`c648608`](https://github.com/dxgjs/dxg/commit/c64860877fd295a3d6a332b0f964ec29bf571d57), [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b), [`2bf0634`](https://github.com/dxgjs/dxg/commit/2bf0634ebfb93cdb9d7a96d43da52d703fd26fb7), [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b), [`2abf1b3`](https://github.com/dxgjs/dxg/commit/2abf1b31d3c2135e37fa7db91f27c24bcc7c91bc)]:
  - @dxgjs/errors@0.2.0
  - @dxgjs/database-meta@0.1.1
  - @dxgjs/fs@0.1.1
  - @dxgjs/workspace@0.1.1
  - @dxgjs/templates@0.1.1

## 0.1.0

### Minor Changes

- Initial release of DXG monorepo.

### Patch Changes

- Updated dependencies []:
  - @dxgjs/fs@0.1.0
  - @dxgjs/prompts@0.1.0
  - @dxgjs/templates@0.1.0
