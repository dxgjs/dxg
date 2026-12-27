---
"@dxgjs/ast": patch
"@dxgjs/cli": patch
"@dxgjs/database-meta": patch
"@dxgjs/doctor": patch
"@dxgjs/errors": patch
"@dxgjs/eslint-config": patch
"@dxgjs/fs": patch
"@dxgjs/generators": patch
"@dxgjs/prompts": patch
"@dxgjs/scripts": patch
"@dxgjs/templates": patch
"@dxgjs/terminal": patch
"@dxgjs/typescript-config": patch
"@dxgjs/workspace": patch
"create-dxg-app": patch
---

chore(deps): upgrade tsup from 8.5.1 to 9.0.0

Upgrade tsup across all 15 packages. Note: tsup 9.0.0 works with TypeScript 6.0.3 (current on main) but is incompatible with TypeScript 7.1.2 (useCaseSensitiveFileNames error from rollup-plugin-dts).
