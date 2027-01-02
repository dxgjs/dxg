---
"@dxgjs/database-meta": minor
"@dxgjs/generators": minor
"@dxgjs/terminal": patch
---

feat: add Drizzle ORM support to database generator

- @dxgjs/database-meta: Add Drizzle provider metadata, scripts, and version pinning (drizzle-orm@0.44.2, drizzle-kit@0.31.1)
- @dxgjs/generators: Implement Drizzle generator flow (plan, execute, verify, summarize) with templates for all supported providers (PostgreSQL, MySQL, SQLite, SQL Server, CockroachDB, PlanetScale)
- @dxgjs/terminal: Allow custom generatorType string in OperationSummaryData and OutroData (was "database" | "auth") to support Drizzle and future generators
- Add template-paths.ts for caller-based template resolution in both source and dist contexts
- Update CLI tests for Drizzle command (link-regression.test.ts)

Breaking: None - fully backward compatible with Prisma generator.