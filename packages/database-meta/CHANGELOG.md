# @dxgjs/database-meta

## 0.1.1

### Patch Changes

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
- Updated dependencies [[`ff417ea`](https://github.com/dxgjs/dxg/commit/ff417ea52d37f2b1139c64230944b4ec1e9b8c83), [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b), [`2bf0634`](https://github.com/dxgjs/dxg/commit/2bf0634ebfb93cdb9d7a96d43da52d703fd26fb7), [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b)]:
  - @dxgjs/errors@0.2.0
  - @dxgjs/fs@0.1.1

## 0.1.0

### Minor Changes

- Initial release of DXG monorepo.