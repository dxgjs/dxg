---
"@dxgjs/cli": patch
"@dxgjs/ast": patch
"@dxgjs/doctor": patch
"@dxgjs/errors": patch
"@dxgjs/fs": patch
---

Resolve lint and typecheck warnings for npm publication:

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