---
"@dxgjs/cli": minor
---

Add framework validation to enforce Next.js App Router only:

- New `validateFrameworkSupport()` function in `generator-run.ts` validates project framework
- CLI refuses to continue (`dxg add` and `dxg doctor`) when Next.js Pages Router (`pages/`) is detected
- Throws `ValidationError` with clear message: "dxg requires the Next.js App Router (app/ or src/app/ directory). The Pages Router (pages/ directory) is not supported."
- Exit code 1 for `dxg add`, exit code 2 for `dxg doctor`
- Unknown frameworks and other frameworks (Vite, Astro, React Router) are allowed with a warning
- `ValidationError` is classified as an expected error (`isExpectedError() === true`), so no automatic bug report link is shown
- Added 5 tests covering all framework validation cases