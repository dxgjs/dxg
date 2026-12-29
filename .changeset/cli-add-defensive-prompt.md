---
"@dxgjs/cli": patch
---

fix(cli): prevent crash when a generator prompt is missing

`getHelpDescription` now tolerates an undefined prompt definition (stale build or renamed prompt) and returns a neutral fallback label instead of throwing, so `dxg --version` and command loading no longer crash.
