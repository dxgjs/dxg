---
"@dxgjs/cli": patch
"@dxgjs/database-meta": patch
"@dxgjs/doctor": minor
"@dxgjs/generators": minor
---

Deterministic .env writing with comprehensive test coverage:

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