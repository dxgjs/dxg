---
"@dxgjs/errors": patch
---

Bug report environment now includes framework information:

- The `buildBugReportUrl()` function in `@dxgjs/errors` adds a "Framework:" line to the environment section of GitHub bug reports
- For Next.js App Router: `Framework: Next.js <version> (App Router)`
- For Next.js Pages Router: `Framework: Next.js <version> (Pages Router)`
- For Vite: `Framework: Vite <version>`
- For Astro: `Framework: Astro <version>`
- For React Router: `Framework: React Router <version>`
- For other frameworks: `Framework: <name> <version>` (fallback with version if available)
- No framework line is added when framework detection returns `detected: false`
- Uses user-friendly display names instead of internal identifiers