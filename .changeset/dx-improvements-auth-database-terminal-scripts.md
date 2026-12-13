---
"@dxgjs/cli": minor
"@dxgjs/generators": minor
"@dxgjs/terminal": minor
"@dxgjs/scripts": minor
"@dxgjs/database-meta": patch
"@dxgjs/doctor": patch
"@dxgjs/workspace": patch
"@dxgjs/fs": patch
"@dxgjs/errors": patch
"@dxgjs/prompts": patch
"@dxgjs/templates": patch
"@dxgjs/ast": patch
---

Implement DX improvements per DXG_DB_AUTH_SPEC.md

- **@dxgjs/cli**: Add `dxg add auth` generator with Better Auth v1.6.28, database prerequisite verification, improved help rendering
- **@dxgjs/generators**: Harmonized summary & next-steps between auth and database generators; idempotence improvements for database generator (guard DATABASE_URL templates, .env gitignore, lockfile resync)
- **@dxgjs/terminal** (NEW): TerminalRenderer and UnifiedPrompts for consistent box-drawing output across generators (Operation Summary, Next Steps, Outro sections)
- **@dxgjs/scripts** (NEW): Internal automation scripts including docs-sync for generator documentation synchronization
- **@dxgjs/database-meta**: Provider metadata updates
- **@dxgjs/doctor**: Runtime checks improvements
- **@dxgjs/workspace**: Framework detection and package info updates
- **@dxgjs/fs**: Filesystem utilities enhancements
- **@dxgjs/errors**: Error hierarchy improvements
- **@dxgjs/prompts**: Clack prompt wrapper updates
- **@dxgjs/templates**: Template engine updates
- **@dxgjs/ast**: TypeScript AST utilities updates

Documentation sync: generator READMEs updated via docs-sync