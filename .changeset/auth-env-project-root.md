---
"@dxgjs/generators": patch
---

fix(auth): write and read the auth `.env` at the project root instead of relative to `process.cwd()`, so the generated file always lands next to the project regardless of the caller's working directory.
