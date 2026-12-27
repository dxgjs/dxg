---
"@dxgjs/workspace": minor
---

Remove unused language, styling, and capabilities detection from project awareness. The DXG CLI targets TypeScript Next.js App Router projects only, so `detectLanguage`, `detectStyling`, `detectCapabilities` and the corresponding `LanguageInfo`, `StylingInfo`, `CapabilityInfo` types have been removed from `@dxgjs/workspace`. Project awareness now reports `framework`, `packageManager`, and `packageJson` only. No migration needed — these detectors were not consumed by any generator or the CLI.
