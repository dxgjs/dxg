# @dxgjs/fs

## 0.1.4

### Patch Changes

- [`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0
  
  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).

## 0.1.3

### Patch Changes

- [`062093b`](https://github.com/dxgjs/dxg/commit/062093b34cdcb11941f30b8870ad4239267e9af4) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0
  
  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).

## 0.1.2

### Patch Changes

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

## 0.1.1

### Patch Changes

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

## 0.1.0

### Minor Changes

- Initial release of DXG monorepo.
