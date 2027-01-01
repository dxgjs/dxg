# @dxgjs/generators

## 0.3.5

### Patch Changes

- [`5876498`](https://github.com/dxgjs/dxg/commit/587649837cd8cf2965bff340a60dfd44b682a6f3) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - fix(generators): resolve TypeScript errors in database generator tests
  
  - Fix imports in test files to use getter functions from test-setup.ts
  - Remove unused imports (beforeAll, afterAll, makeContext, getUnifiedPromptsAskMock, etc.)
  - Fix property name: generatorOutputPath -> generatorOutput in planning tests
  - Add explicit return type annotations to test-setup.ts functions to resolve TS2883 errors
  - Update vitest.config.ts with isolate: false to prevent worker crashes
  - Refactor index.test.ts to use shared test-setup.ts utilities
  
  Fixes CI typecheck failures.

## 0.3.4

### Patch Changes

- [#53](https://github.com/dxgjs/dxg/pull/53) [`f2c3242`](https://github.com/dxgjs/dxg/commit/f2c32429879fd005fa3588f109ecc94a4c1d50aa) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Fix `.env` secret handling in the auth generator: when an existing `.env` already defines a real secret value (e.g. `BETTER_AUTH_SECRET`), a rerun of `dxg add auth` no longer appends a duplicate placeholder line after it. The real value stays effective, with no duplicated key and no placeholder added after it. The shared `env-scripts` module now owns all `.env` writing (additive, idempotent, never overwriting an existing value); each generator declares only its own environment variables and scripts.

## 0.3.3

### Patch Changes

- [`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0
  
  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).
- Updated dependencies [[`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8)]:
  - @dxgjs/database-meta@0.1.5
  - @dxgjs/errors@0.2.4
  - @dxgjs/fs@0.1.4
  - @dxgjs/prompts@0.2.2
  - @dxgjs/templates@0.1.4
  - @dxgjs/terminal@0.2.3
  - @dxgjs/workspace@0.2.2

## 0.3.2

### Patch Changes

- [`062093b`](https://github.com/dxgjs/dxg/commit/062093b34cdcb11941f30b8870ad4239267e9af4) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0
  
  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).
- Updated dependencies [[`062093b`](https://github.com/dxgjs/dxg/commit/062093b34cdcb11941f30b8870ad4239267e9af4)]:
  - @dxgjs/database-meta@0.1.4
  - @dxgjs/errors@0.2.3
  - @dxgjs/fs@0.1.3
  - @dxgjs/prompts@0.2.1
  - @dxgjs/templates@0.1.3
  - @dxgjs/terminal@0.2.2
  - @dxgjs/workspace@0.2.1

## 0.3.1

### Patch Changes

- [#6](https://github.com/dxgjs/dxg/pull/6) [`c769f56`](https://github.com/dxgjs/dxg/commit/c769f56a90a527293ebc98e77095f0d3a692c2ab) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - The auth generator now emits Prisma 7-compatible Prisma schemas:
  
  - The datasource declares the `postgresql` provider without a `url`. Prisma 7 rejects `url = env(...)` in schema files (error P1012); the connection URL lives only in `prisma.config.ts` and `.env`. Existing user-owned schemas are preserved untouched (`forceReplace` defaults to false).
  - Model `@@map` block attributes use a string argument (`@@map("user")`) instead of the array form (`@@map([user])`), which Prisma 7 rejects (error P1012).
  - The orphan `user`/`userId` relation on the generated `Verification` model (and the inverse `verifications` field on `User`) is removed. Better Auth writes no `userId` into its verification table, so the relation was unbalanced and triggered Prisma 7 error P1012 ("missing opposite relation field"). No `userId` column or foreign key is added to `verifications`.

- [#6](https://github.com/dxgjs/dxg/pull/6) [`c72e815`](https://github.com/dxgjs/dxg/commit/c72e8151783a7682ab46793f265151787b5fa281) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Improve the auth generator execute phase and idempotence so re-running
  `dxg add auth` is a no-op when already configured, and route provider
  selection through the shared auth meta module.

- [#6](https://github.com/dxgjs/dxg/pull/6) [`ebf49d8`](https://github.com/dxgjs/dxg/commit/ebf49d8821c8c3a6aa477e2469ad03a30245de6b) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Refine the database generator flow and prompts, tightening prisma-flow
  build approval and datasource env() handling.

- [#6](https://github.com/dxgjs/dxg/pull/6) [`651d894`](https://github.com/dxgjs/dxg/commit/651d894e421f843f339874740e59a25c66814ae5) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Route all `outro` rendering in the `dxg add` flow through `TerminalRenderer`/`OutroRenderer` (failure, dry-run and success) instead of raw `outro()` calls, so every outro is formatted consistently. Unknown generators now display a neutral "DXG Setup" intro and a generic "setup failed" outro instead of being mislabeled as "Auth".
- Updated dependencies [[`d67c8f9`](https://github.com/dxgjs/dxg/commit/d67c8f96e84f5e965778f0901feeca6c49ead20f), [`832fcc1`](https://github.com/dxgjs/dxg/commit/832fcc12dec9b5f10f76ab290ad03def33b8f63a), [`9333f4e`](https://github.com/dxgjs/dxg/commit/9333f4e18c61c06df3d4ff689016b4272a4daa5c)]:
  - @dxgjs/errors@0.2.2
  - @dxgjs/prompts@0.2.0
  - @dxgjs/workspace@0.2.0
  - @dxgjs/database-meta@0.1.3
  - @dxgjs/terminal@0.2.1

## 0.3.0

### Minor Changes

- [#3](https://github.com/dxgjs/dxg/pull/3) [`b4b24b3`](https://github.com/dxgjs/dxg/commit/b4b24b314eacac98bbceb1bbbb61bcb7bcfca621) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - ## feat: implement `dxg add auth` generator with Better Auth v1.6.28
  
  Adds a comprehensive authentication generator following the same patterns as `dxg add db`:
  
  - **Interactive prompting**: OAuth provider multi-select (GitHub, Google, GitLab, Discord, Twitter), 2FA (TOTP + Email OTP) confirmation, email verification confirmation, email provider preset selection (Gmail, SendGrid, Mailgun, Resend, Custom)
  - **State-aware planning**: Inspects existing project for Better Auth config, Prisma schema, email module, dependencies
  - **Intelligent Prisma schema merge**: Adds Better Auth models (`User`, `Session`, `Account`, `Verification`, `TwoFactor`, `VerificationContext`) to existing schema while preserving user models and custom fields
  - **Package-manager-agnostic installs**: Uses installer seam for dependencies including `better-auth@^1.6.28`, `@prisma/adapter-pg`, `argon2`, `nodemailer`, `@react-email/components`, `zod`, `react-hook-form`, `sonner`, `lucide-react`
  - **20+ generated files**: Auth config (lib/auth.ts), client (lib/auth-client.ts), email module (config, transporter, senders, 4 React Email templates), type-safe route generation (lib/generate-routes.ts → lib/generated-routes.ts), API route handler, 6 form components, 7 auth pages, server actions, hooks
  - **Security features**: OWASP-compliant rate limiting (15-20 custom rules), Argon2 password hashing, disposable email blocklist (120k+ VegaStack domains), secure .env handling (0o600 permissions)
  - **Dry-run & non-interactive modes**: Full support matching `dxg add db` patterns
  - **CLI integration**: Added `auth` to generator map with auth-specific options (`--oauth`, `--with-2fa`, `--with-email-verification`, `--email-provider`, `--auth-client-path`, `--auth-helper-path`, `--auth-scripts`, `--social-providers`, `--plugins`)
  
  ## fix: use cryptographically secure secret generation in doctor auth checks
  
  Replaced `generate-secret-${Date.now()}` with `crypto.randomBytes(32).toString('base64url')` in `@dxgjs/doctor` auth checks for generating `BETTER_AUTH_SECRET` values. This provides 256 bits of entropy instead of predictable timestamp-based secrets.
  
  ## chore: update CLI help snapshot for new auth generator options
  
  Updated snapshot test to reflect new `dxg add auth` command options.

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

### Patch Changes

- Updated dependencies [[`b4b24b3`](https://github.com/dxgjs/dxg/commit/b4b24b314eacac98bbceb1bbbb61bcb7bcfca621), [`2e00a1c`](https://github.com/dxgjs/dxg/commit/2e00a1c0d932b5283e9fc9efac9d5b8056367a19)]:
  - @dxgjs/fs@0.1.2
  - @dxgjs/terminal@0.2.0
  - @dxgjs/database-meta@0.1.2
  - @dxgjs/workspace@0.1.2
  - @dxgjs/errors@0.2.1
  - @dxgjs/prompts@0.1.1
  - @dxgjs/templates@0.1.2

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
