---
"@dxgjs/cli": minor
---

Refine framework validation for Next.js App Router only:

- `validateFrameworkSupport()` is now async and validates project framework in `dxg add` and `dxg doctor`
- Next.js Pages Router (`pages/` or `src/pages/`) throws `ValidationError` with specific path: "dxg requires the Next.js App Router (app/ or src/app/ directory). Found pages/ directory with no app/ directory. Create or migrate to the App Router to use dxg."
- Other frameworks (Vite, Astro, React Router) show a warning but are allowed: "DXG targets Next.js App Router projects. [Framework] was detected: DXG may not behave as expected."
- No warning for Next.js App Router or unknown frameworks (detected: false)
- Hybrid projects (both app/ and pages/) are treated as App Router (existing behavior)
- `ValidationError` is an expected error (`isExpectedError() === true`), no automatic bug report link
- Added 7 tests covering all framework validation cases including warning behavior
- Exit code 1 for both `dxg add` and `dxg doctor` on Pages Router detection (doctor shows [ERR] in report)