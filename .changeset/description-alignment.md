---
"@dxgjs/cli": patch
---

Align project descriptions across monorepo to verified formulations:

- Update root README.md intro to: "DXG is a command-line interface for Next.js App Router projects. It sets up a database with Prisma ORM (`dxg add db`) and diagnoses and repairs the result (`dxg doctor`)."
- Update apps/cli/README.md with same intro version
- Update apps/cli/package.json description to short version: "CLI that sets up a database with Prisma ORM in Next.js App Router projects, and diagnoses and repairs the result."
- Replace "scaffolding" keyword with "database-setup" in apps/cli/package.json
- Update CLI help description in apps/cli/src/index.ts to match short version
- Update welcome banner tagline in apps/cli/src/logo.ts to "Database setup with Prisma ORM for Next.js App Router"
- Update tests and snapshots to match new descriptions
- Update docs/PROJECT-STATE.md first paragraph to match intro version