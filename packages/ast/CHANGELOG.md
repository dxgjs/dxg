# @dxgjs/ast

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