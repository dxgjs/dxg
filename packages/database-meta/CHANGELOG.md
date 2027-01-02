## @dxgjs/database-meta

### 0.1.5

#### Patch Changes

- [`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0

  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).

- Updated dependencies [[`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8)]:
  - @dxgjs/errors@0.2.4
  - @dxgjs/fs@0.1.4

### 0.1.4

#### Patch Changes

- [`062093b`](https://github.com/dxgjs/dxg/commit/062093b34cdcb11941f30b8870ad4239267e9af4) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0

  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).

- Updated dependencies [[`062093b`](https://github.com/dxgjs/dxg/commit/062093b34cdcb11941f30b8870ad4239267e9af4)]:
  - @dxgjs/errors@0.2.3
  - @dxgjs/fs@0.1.3

### 0.1.3

#### Patch Changes

- Updated dependencies [[`d67c8f9`](https://github.com/dxgjs/dxg/commit/d67c8f96e84f5e965778f0901feeca6c49ead20f)]:
  - @dxgjs/errors@0.2.2

### 0.1.2

#### Patch Changes

- [#3](https://github.com/dxgjs/dxg/pull/3) [`2e00a1c`](https://github.com/dxgjs/dxg/commit/2e00a1c0d932b5283e9fc9efac9d5b8056367a19) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Implement DX improvements per DXG_DB_AUTH_SPEC.md

  - **@dxgjs/cli**: Add `dxg add auth` generator with Better Auth v1.6.28, database prerequisite verification, improved help rendering
  - **@dxgjs/generators**: Harmonized summary & next-steps between auth and database generators; idempotence improvements for database generator (guard DATABASE_URL templates, .env gitignore, lockfile resync)
  - **@dxgjs/terminal** (NEW): TerminalRenderer and UnifiedPrompts for consistent box-drawing output across generators (Operation Summary, Next Steps, Outro sections)
  - **@dxgjs/database-meta**: Provider metadata updates
  - **@dxgjs/doctor**: Runtime checks improvements
  - **@dxgjs/workspace**: Framework detection and package info updates
  - **@dxgjs/fs**: Filesystem utilities enhancements
  - **@dxgjs/errors**: Error hierarchy improvements
  - **@dxgjs/prompts**: Clack prompt wrapper updates
  - **@dxgjs/templates**: Template engine updates
  - **@dxgjs/ast**: TypeScript AST utilities updates

  Documentation sync: generator READMEs updated via docs-sync

- Updated dependencies [[`b4b24b3`](https://github.com/dxgjs/dxg/commit/b4b24b314eacac98bbceb1bbbb61bcb7bcfca621), [`2e00a1c`](https://github.com/dxgjs/dxg/commit/2e00a1c0d932b5283e9fc9efac9d5b8056367a19)]:
  - @dxgjs/fs@0.1.2
  - @dxgjs/errors@0.2.1

### 0.1.1

#### Patch Changes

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

### 0.1.0

#### Minor Changes

- Initial release of DXG monorepo.
