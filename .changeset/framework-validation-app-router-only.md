---
"@dxgjs/cli": minor
"@dxgjs/doctor": minor
---

Refine framework validation for Next.js App Router only:

- `dxg add` blocks Pages Router (`pages/` or `src/pages/` without `app/`): exits with code 1, shows expected error "dxg requires the Next.js App Router (app/ or src/app/ directory). Found pages/ directory with no app/ directory. Create or migrate to the App Router to use dxg." — no bug report link
- `dxg doctor` reports `[ERR] Framework support` for Pages Router and continues (exit code 1)
- Vite, Astro, React Router are allowed with a warning: "DXG targets Next.js App Router projects. [Framework] was detected: DXG may not behave as expected."
- In `dxg doctor`, this appears as a warning in the report and in the `--json` output. Because it is a warning, `dxg doctor --check-only --strict` exits with code 1 on these projects even when every other check passes. Without `--strict`, exit codes are unchanged.
- Hybrid projects (both `app/` and `pages/`) are treated as App Router (existing behavior)