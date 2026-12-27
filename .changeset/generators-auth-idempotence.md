---
"@dxgjs/generators": patch
---

Improve the auth generator execute phase and idempotence so re-running
`dxg add auth` is a no-op when already configured, and route provider
selection through the shared auth meta module.
