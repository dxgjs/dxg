# @dxgjs/cli

## 0.3.5

### Patch Changes

- Updated dependencies [[`5876498`](https://github.com/dxgjs/dxg/commit/587649837cd8cf2965bff340a60dfd44b682a6f3)]:
  - @dxgjs/generators@0.3.5

## 0.3.4

### Patch Changes

- Updated dependencies [[`f2c3242`](https://github.com/dxgjs/dxg/commit/f2c32429879fd005fa3588f109ecc94a4c1d50aa)]:
  - @dxgjs/generators@0.3.4

## 0.3.3

### Patch Changes

- [`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - fix(cli): prevent crash when a generator prompt is missing
  
  `getHelpDescription` now tolerates an undefined prompt definition (stale build or renamed prompt) and returns a neutral fallback label instead of throwing, so `dxg --version` and command loading no longer crash.

- [`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0
  
  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).
- Updated dependencies [[`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8)]:
  - @dxgjs/doctor@0.2.4
  - @dxgjs/errors@0.2.4
  - @dxgjs/fs@0.1.4
  - @dxgjs/generators@0.3.3
  - @dxgjs/prompts@0.2.2
  - @dxgjs/templates@0.1.4
  - @dxgjs/terminal@0.2.3
  - @dxgjs/workspace@0.2.2

## 0.3.2

### Patch Changes

- [#50](https://github.com/dxgjs/dxg/pull/50) [`11d5ab5`](https://github.com/dxgjs/dxg/commit/11d5ab51145f2c887e6457105c6d6e919bff914e) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - fix(cli): prevent crash when a generator prompt is missing
  
  `getHelpDescription` now tolerates an undefined prompt definition (stale build or renamed prompt) and returns a neutral fallback label instead of throwing, so `dxg --version` and command loading no longer crash.

- [`062093b`](https://github.com/dxgjs/dxg/commit/062093b34cdcb11941f30b8870ad4239267e9af4) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0
  
  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).
- Updated dependencies [[`062093b`](https://github.com/dxgjs/dxg/commit/062093b34cdcb11941f30b8870ad4239267e9af4)]:
  - @dxgjs/doctor@0.2.3
  - @dxgjs/errors@0.2.3
  - @dxgjs/fs@0.1.3
  - @dxgjs/generators@0.3.2
  - @dxgjs/prompts@0.2.1
  - @dxgjs/templates@0.1.3
  - @dxgjs/terminal@0.2.2
  - @dxgjs/workspace@0.2.1

## 0.3.1

### Patch Changes

- [#6](https://github.com/dxgjs/dxg/pull/6) [`d3ebb86`](https://github.com/dxgjs/dxg/commit/d3ebb86c96939d807fc7e7597b498b9572e0d260) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Require a Next.js App Router directory (`app/` or `src/app/`) when the Next.js framework is detected, so a bare Next.js dependency without an App Router cannot slip through `dxg add`. Also drop the `--social-providers` and `--plugins` flags from the `dxg add auth` help output, which were not wired into the generator.

- [#6](https://github.com/dxgjs/dxg/pull/6) [`651d894`](https://github.com/dxgjs/dxg/commit/651d894e421f843f339874740e59a25c66814ae5) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Route all `outro` rendering in the `dxg add` flow through `TerminalRenderer`/`OutroRenderer` (failure, dry-run and success) instead of raw `outro()` calls, so every outro is formatted consistently. Unknown generators now display a neutral "DXG Setup" intro and a generic "setup failed" outro instead of being mislabeled as "Auth".
- Updated dependencies [[`d67c8f9`](https://github.com/dxgjs/dxg/commit/d67c8f96e84f5e965778f0901feeca6c49ead20f), [`c769f56`](https://github.com/dxgjs/dxg/commit/c769f56a90a527293ebc98e77095f0d3a692c2ab), [`c72e815`](https://github.com/dxgjs/dxg/commit/c72e8151783a7682ab46793f265151787b5fa281), [`ebf49d8`](https://github.com/dxgjs/dxg/commit/ebf49d8821c8c3a6aa477e2469ad03a30245de6b), [`651d894`](https://github.com/dxgjs/dxg/commit/651d894e421f843f339874740e59a25c66814ae5), [`832fcc1`](https://github.com/dxgjs/dxg/commit/832fcc12dec9b5f10f76ab290ad03def33b8f63a), [`9333f4e`](https://github.com/dxgjs/dxg/commit/9333f4e18c61c06df3d4ff689016b4272a4daa5c)]:
  - @dxgjs/errors@0.2.2
  - @dxgjs/generators@0.3.1
  - @dxgjs/prompts@0.2.0
  - @dxgjs/workspace@0.2.0
  - @dxgjs/doctor@0.2.2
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
  - @dxgjs/doctor@0.2.1
  - @dxgjs/generators@0.3.0
  - @dxgjs/fs@0.1.2
  - @dxgjs/workspace@0.1.2
  - @dxgjs/errors@0.2.1
  - @dxgjs/prompts@0.1.1
  - @dxgjs/templates@0.1.2

## 0.2.0

### Minor Changes

- [`48c93ae`](https://github.com/dxgjs/dxg/commit/48c93ae75c7a42798914e19a0234840fe0c3461a) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Integrate automatic bug reporting in CLI commands:
  
  - `dxg add` command: catch unexpected errors and display GitHub bug report link via `getBugReportUrl()`
  - `dxg doctor` command: catch unexpected errors and display GitHub bug report link via `getBugReportUrl()`
  - Use `isExpectedError()` to suppress bug report link for expected user errors (validation errors, doctor-detected issues, prompt cancellations)
  - Show dimmed, underlined bug report URL in console output for unexpected errors only

- [`2ba2a24`](https://github.com/dxgjs/dxg/commit/2ba2a248c1bb5bf4add019f6e6529f757cb4e9c0) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Update `dxg doctor` behavior for `--check-only` and `--category`:
  
  ## `--check-only` behavior change (BREAKING)
  - **Before**: `--check-only` exited with code 1 on both errors AND warnings
  - **After**: `--check-only` now exits with code 1 **only on errors** (warnings are ignored)
  - **New `--strict` flag**: Use `--check-only --strict` to also exit with code 1 on warnings
  
  Updated descriptions:
  - `--check-only`: "Exit with code 1 if any check fails (for CI)"
  - `--strict`: "With --check-only, also exit with code 1 on warnings"
  
  ## `--category` improvements
  - Now accepts **case-insensitive** full names: `env`, `project`, `database`, `scripts`
  - Now accepts **aliases** (displayed in output): `proj`, `db`, `scrpt`
  - Mixed lists work: `--category env,proj,db,SCRPT`
  - Invalid values show descriptive error listing all valid options with aliases
  
  ## Tests
  - Added 23 new tests covering `--check-only`, `--strict`, `--category` with aliases, case-insensitivity, invalid values, and flag combinations
  - Updated help text snapshots
  
  ## Documentation
  - Updated `apps/cli/README.md` with new `--strict` option and updated `--check-only` behavior
  - Updated `--category` description to mention aliases

- [`661d489`](https://github.com/dxgjs/dxg/commit/661d4897370d620394977382759d4eb6d50009df) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Refine framework validation for Next.js App Router only:
  
  - `dxg add` blocks Pages Router (`pages/` or `src/pages/` without `app/`): exits with code 1, shows expected error "dxg requires the Next.js App Router (app/ or src/app/ directory). Found pages/ directory with no app/ directory. Create or migrate to the App Router to use dxg." — no bug report link
  - `dxg doctor` reports `[ERR] Framework support` for Pages Router and continues (exit code 1)
  - Vite, Astro, React Router are allowed with a warning: "DXG targets Next.js App Router projects. [Framework] was detected: DXG may not behave as expected."
  - In `dxg doctor`, this appears as a warning in the report and in the `--json` output. Because it is a warning, `dxg doctor --check-only --strict` exits with code 1 on these projects even when every other check passes. Without `--strict`, exit codes are unchanged.
  - Hybrid projects (both `app/` and `pages/`) are treated as App Router (existing behavior)

### Patch Changes

- [`afba442`](https://github.com/dxgjs/dxg/commit/afba442c8111349fae023181e1adda3573451c0e) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Align project descriptions across monorepo to verified formulations:
  
  - Update root README.md intro to: "DXG is a command-line interface for Next.js App Router projects. It sets up a database with Prisma ORM (`dxg add db`) and diagnoses and repairs the result (`dxg doctor`)."
  - Update apps/cli/README.md with same intro version
  - Update apps/cli/package.json description to short version: "CLI that sets up a database with Prisma ORM in Next.js App Router projects, and diagnoses and repairs the result."
  - Replace "scaffolding" keyword with "database-setup" in apps/cli/package.json
  - Update CLI help description in apps/cli/src/index.ts to match short version
  - Update welcome banner tagline in apps/cli/src/logo.ts to "Database setup with Prisma ORM for Next.js App Router"
  - Update tests and snapshots to match new descriptions
  - Update docs/PROJECT-STATE.md first paragraph to match intro version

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

- [`323136e`](https://github.com/dxgjs/dxg/commit/323136ec46eebc64fd74bd46e3de6d915f6434c3) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Fix `dxg --help` and subcommand help rendering to match Commander's native output:
  
  - Remove all colors/ANSI escape sequences from help text (plain text only, respects NO_COLOR/FORCE_COLOR)
  - Format Examples sections as two aligned columns (like Commands section), no `$ ` prefix, no `# ` comments
  - Use plural "Examples:" consistently for all commands
  - Align Links section as two columns (Repository, Issues, Discussions)
  - Add blank line before each section (Options, Commands, Examples, Links) — fixed missing blank line before Links
  - Capitalize Commander-provided descriptions via Commander APIs:
    - `-h, --help` → "Display help for command" (was "display help for command")
    - `-v, --version` → "Output the version number" (was "output the version number")
    - `help [command]` → "Display help for command" (was "display help for command")
  - Change `--provider` description from `|` separators to `, ` for proper line wrapping in 80-column terminals
  - Update snapshots to match new output format
  - Add test verifying no ANSI escape sequences in any `--help` output (including with FORCE_COLOR=1)

- [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Resolve lint and typecheck warnings for npm publication:
  
  ## @dxgjs/cli
  - Increase link-regression test timeout from 30s to 120s for Windows compatibility
  
  ## @dxgjs/ast
  - Fix unused `_encoding` params in test files with eslint-disable
  - Add eslint-disable for explicit any in `json.ts`, `json.test.ts`, `ts-injection.ts`, `ts-injection.test.ts`
  - Fix misplaced eslint-disable directives (move to correct lines)
  
  ## @dxgjs/doctor
  - Fix control char warnings in `renderers.ts` and `runner.ts`
  
  ## @dxgjs/errors
  - Fix control char warning in `index.test.ts`
  
  ## @dxgjs/fs
  - Fix unused `_encoding` param in `testing.ts` with eslint-disable
- Updated dependencies [[`ff417ea`](https://github.com/dxgjs/dxg/commit/ff417ea52d37f2b1139c64230944b4ec1e9b8c83), [`c648608`](https://github.com/dxgjs/dxg/commit/c64860877fd295a3d6a332b0f964ec29bf571d57), [`2ba2a24`](https://github.com/dxgjs/dxg/commit/2ba2a248c1bb5bf4add019f6e6529f757cb4e9c0), [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b), [`2bf0634`](https://github.com/dxgjs/dxg/commit/2bf0634ebfb93cdb9d7a96d43da52d703fd26fb7), [`661d489`](https://github.com/dxgjs/dxg/commit/661d4897370d620394977382759d4eb6d50009df), [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b), [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b), [`2abf1b3`](https://github.com/dxgjs/dxg/commit/2abf1b31d3c2135e37fa7db91f27c24bcc7c91bc)]:
  - @dxgjs/errors@0.2.0
  - @dxgjs/doctor@0.2.0
  - @dxgjs/generators@0.2.0
  - @dxgjs/fs@0.1.1
  - @dxgjs/workspace@0.1.1
  - @dxgjs/templates@0.1.1

## 0.1.0

### Minor Changes

- Initial release of DXG monorepo.

### Patch Changes

- Updated dependencies []:
  - @dxgjs/fs@0.1.0
  - @dxgjs/generators@0.1.0
  - @dxgjs/prompts@0.1.0
  - @dxgjs/templates@0.1.0
  - @dxgjs/workspace@0.1.0
