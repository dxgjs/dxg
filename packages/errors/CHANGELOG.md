# @dxgjs/errors

## 0.2.4

### Patch Changes

- [`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0
  
  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).

## 0.2.3

### Patch Changes

- [`062093b`](https://github.com/dxgjs/dxg/commit/062093b34cdcb11941f30b8870ad4239267e9af4) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0
  
  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).

## 0.2.2

### Patch Changes

- [#6](https://github.com/dxgjs/dxg/pull/6) [`d67c8f9`](https://github.com/dxgjs/dxg/commit/d67c8f96e84f5e965778f0901feeca6c49ead20f) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Simplify `formatError` output by dropping the redundant `Error [` prefix so
  error codes render consistently as `[DXG_ERR_*]: <message>`.

## 0.2.1

### Patch Changes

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

- [`2bf0634`](https://github.com/dxgjs/dxg/commit/2bf0634ebfb93cdb9d7a96d43da52d703fd26fb7) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Add expected error classification and automatic bug reporting URL generation:
  
  - Add `expected` property to `DXGErrorOptions` and `DXGError` class (default: true for DXGError subclasses, false for unknown errors)
  - Add `isExpectedError(error)` type guard to distinguish expected user errors from unexpected bugs
  - Add `buildBugReportUrl(error, options)` pure function to generate GitHub issue URL with:
    - Title: error code and message (truncated to 100 chars)
    - Logs: formatted error + stack trace (anonymized: home directory → `~`)
    - Environment: @dxgjs/cli version, Node.js, OS/arch, package manager
    - URL truncation to ~7000 chars to stay within GitHub limits
  - Add `getBugReportUrl(error, cliVersion?)` convenience function
  - Add `anonymizePaths(input)` utility to replace home directory paths with `~` (handles Windows backslashes and forward slashes in stack traces)
  - Add `truncateString(input, maxLength)` utility with `[truncated]` marker
  - Add `ErrorJSON` interface for typed `formatErrorJSON()` return type
  - Add 39 tests covering new functionality (isExpectedError, buildBugReportUrl, getBugReportUrl, anonymizePaths, truncateString)

### Patch Changes

- [`ff417ea`](https://github.com/dxgjs/dxg/commit/ff417ea52d37f2b1139c64230944b4ec1e9b8c83) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Bug report environment now includes framework information:
  
  - The `buildBugReportUrl()` function in `@dxgjs/errors` adds a "Framework:" line to the environment section of GitHub bug reports
  - For Next.js App Router: `Framework: Next.js <version> (App Router)` — version is read from package.json declared range with prefix (^, ~) stripped
  - For Next.js Pages Router: `Framework: Next.js <version> (Pages Router)` — version is read from package.json declared range with prefix (^, ~) stripped
  - For Vite: `Framework: Vite` (version not available from detection)
  - For Astro: `Framework: Astro` (version not available from detection)
  - For React Router: `Framework: React Router` (version not available from detection)
  - For other frameworks: `Framework: <name>` (fallback without version)
  - No framework line is added when framework detection returns `detected: false`
  - Uses user-friendly display names instead of internal identifiers
  - Framework version is read from package.json declared range; installed version from node_modules is not read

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