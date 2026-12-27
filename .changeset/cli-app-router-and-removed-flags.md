---
"@dxgjs/cli": patch
---

Require a Next.js App Router directory (`app/` or `src/app/`) when the Next.js framework is detected, so a bare Next.js dependency without an App Router cannot slip through `dxg add`. Also drop the `--social-providers` and `--plugins` flags from the `dxg add auth` help output, which were not wired into the generator.
