---
"@dxgjs/generators": patch
---

Fix `.env` secret handling in the auth generator: when an existing `.env` already defines a real secret value (e.g. `BETTER_AUTH_SECRET`), a rerun of `dxg add auth` no longer appends a duplicate placeholder line after it. The real value stays effective, with no duplicated key and no placeholder added after it. The shared `env-scripts` module now owns all `.env` writing (additive, idempotent, never overwriting an existing value); each generator declares only its own environment variables and scripts.
