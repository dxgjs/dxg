---
"@dxgjs/ast": patch
"@dxgjs/doctor": patch
---

Fix lint warnings and remove unnecessary .js extension:

## @dxgjs/ast
- Fix `@typescript-eslint/no-explicit-any` warnings in `ts-injection.ts` by adding targeted eslint-disable comments on exact lines with legitimate any usage (Babel AST callbacks, flexible API parameters)
- Fix `@typescript-eslint/no-unused-vars` warning for unused `_kind` parameter in `ensureImport`

## @dxgjs/doctor
- Remove unnecessary `.js` extension from dynamic import in `runner.ts` (moduleResolution: bundler handles this automatically)