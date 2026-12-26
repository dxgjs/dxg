---
'@dxgjs/generators': patch
---

The auth generator now emits Prisma 7-compatible Prisma schemas:

- The datasource declares the `postgresql` provider without a `url`. Prisma 7 rejects `url = env(...)` in schema files (error P1012); the connection URL lives only in `prisma.config.ts` and `.env`. Existing user-owned schemas are preserved untouched (`forceReplace` defaults to false).
- Model `@@map` block attributes use a string argument (`@@map("user")`) instead of the array form (`@@map([user])`), which Prisma 7 rejects (error P1012).
- The orphan `user`/`userId` relation on the generated `Verification` model (and the inverse `verifications` field on `User`) is removed. Better Auth writes no `userId` into its verification table, so the relation was unbalanced and triggered Prisma 7 error P1012 ("missing opposite relation field"). No `userId` column or foreign key is added to `verifications`.
