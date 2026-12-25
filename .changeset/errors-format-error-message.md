---
"@dxgjs/errors": patch
---

Simplify `formatError` output by dropping the redundant `Error [` prefix so
error codes render consistently as `[DXG_ERR_*]: <message>`.
