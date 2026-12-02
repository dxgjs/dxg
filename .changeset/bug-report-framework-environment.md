---
"@dxgjs/errors": patch
---

Bug report environment now includes framework information:

- The `buildBugReportUrl()` function in `@dxgjs/errors` adds a "Framework:" line to the environment section of GitHub bug reports
- For Next.js App Router: `Framework: Next.js <version> (App Router)` — version is read from package.json declared range with prefix (^, ~) stripped
- For Next.js Pages Router: `Framework: Next.js <version> (Pages Router)` — version is read from package.json declared range with prefix (^, ~) stripped
- For Vite: `Framework: Vite` (version not available from detection)
- For Astro: `Framework: Astro` (version not available from detection)
- For React Router: `Framework: React Router` (version not available from detection)
- For other frameworks: `Framework: <name>` (fallback without version)
- No framework line is added when framework detection returns `detected: false`
- Uses user-friendly display names instead of internal identifiers
- Framework version is read from package.json declared range; installed version from node_modules is not read