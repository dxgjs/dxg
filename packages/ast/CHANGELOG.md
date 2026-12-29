# @dxgjs/ast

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

- [`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Fix lint warnings and remove unnecessary .js extension:
  
  ## @dxgjs/ast
  - Fix `@typescript-eslint/no-explicit-any` warnings in `ts-injection.ts` by adding targeted eslint-disable comments on exact lines with legitimate any usage (Babel AST callbacks, flexible API parameters)
  - Fix `@typescript-eslint/no-unused-vars` warning for unused `_kind` parameter in `ensureImport`
  
  ## @dxgjs/doctor
  - Remove unnecessary `.js` extension from dynamic import in `runner.ts` (moduleResolution: bundler handles this automatically)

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