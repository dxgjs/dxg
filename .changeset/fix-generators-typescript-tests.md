---
'@dxgjs/generators': patch
---

fix(generators): resolve TypeScript errors in database generator tests

- Fix imports in test files to use getter functions from test-setup.ts
- Remove unused imports (beforeAll, afterAll, makeContext, getUnifiedPromptsAskMock, etc.)
- Fix property name: generatorOutputPath -> generatorOutput in planning tests
- Add explicit return type annotations to test-setup.ts functions to resolve TS2883 errors
- Update vitest.config.ts with isolate: false to prevent worker crashes
- Refactor index.test.ts to use shared test-setup.ts utilities

Fixes CI typecheck failures.
