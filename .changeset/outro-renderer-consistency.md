---
"@dxgjs/cli": patch
"@dxgjs/generators": patch
---

Route all `outro` rendering in the `dxg add` flow through `TerminalRenderer`/`OutroRenderer` (failure, dry-run and success) instead of raw `outro()` calls, so every outro is formatted consistently. Unknown generators now display a neutral "DXG Setup" intro and a generic "setup failed" outro instead of being mislabeled as "Auth".
