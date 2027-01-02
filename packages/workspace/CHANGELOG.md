## @dxgjs/workspace

### 0.2.2

#### Patch Changes

- [`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0

  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).

- Updated dependencies [[`68a6a52`](https://github.com/dxgjs/dxg/commit/68a6a5223c065450ba8499b2aa1c9b2dfbbae8f8)]:
  - @dxgjs/fs@0.1.4

### 0.2.1

#### Patch Changes

- [`062093b`](https://github.com/dxgjs/dxg/commit/062093b34cdcb11941f30b8870ad4239267e9af4) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - chore(deps): upgrade tsup from 8.5.1 to 9.0.0

  Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).

- Updated dependencies [[`062093b`](https://github.com/dxgjs/dxg/commit/062093b34cdcb11941f30b8870ad4239267e9af4)]:
  - @dxgjs/fs@0.1.3

### 0.2.0

#### Minor Changes

- [#6](https://github.com/dxgjs/dxg/pull/6) [`9333f4e`](https://github.com/dxgjs/dxg/commit/9333f4e18c61c06df3d4ff689016b4272a4daa5c) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Remove unused language, styling, and capabilities detection from project awareness. The DXG CLI targets TypeScript Next.js App Router projects only, so `detectLanguage`, `detectStyling`, `detectCapabilities` and the corresponding `LanguageInfo`, `StylingInfo`, `CapabilityInfo` types have been removed from `@dxgjs/workspace`. Project awareness now reports `framework`, `packageManager`, and `packageJson` only. No migration needed — these detectors were not consumed by any generator or the CLI.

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

### 0.1.1

#### Patch Changes

- [`2abf1b3`](https://github.com/dxgjs/dxg/commit/2abf1b31d3c2135e37fa7db91f27c24bcc7c91bc) Thanks [@thewhite2255dev](https://github.com/thewhite2255dev)! - Fix framework detection and add tests:

  - Improve Next.js App Router detection logic in `framework.ts`
  - Add test coverage for framework detection edge cases

- Updated dependencies [[`fe86d5c`](https://github.com/dxgjs/dxg/commit/fe86d5c68c87007983fe7461f9f82e61e3060e8b)]:
  - @dxgjs/fs@0.1.1

### 0.1.0

#### Minor Changes

- Initial release of DXG monorepo.

#### Patch Changes

- Updated dependencies []:
  - @dxgjs/fs@0.1.0
