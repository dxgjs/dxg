## @dxgjs/doctor

Diagnostic and repair tool for DXG projects. Powers the `dxg doctor` command.

> Internal package of the [DXG](https://github.com/dxgjs/dxg) monorepo. If you want to use DXG, install the CLI instead: `npx @dxgjs/cli`.

### Installation

```bash
npm i @dxgjs/doctor
# or
pnpm add @dxgjs/doctor
```

### Requirements

- Node.js >= 22.18
- ESM only

### Exports

#### Check Registry & Runner

```typescript
import { runDoctor, registerAllChecks, getDefaultChecks } from '@dxgjs/doctor';

// Run all default checks
const report = await runDoctor(ctx);

// Register all built-in checks
registerAllChecks();

// Get default check IDs
const checks = getDefaultChecks();
```

#### Check Categories

Checks are organized in four categories:

- **env** — Environment file validation (`.env` exists, has required keys)
- **project** — Project structure (package.json, Prisma schema, Next.js config)
- **database** — Database connectivity, Prisma Client generation, migrations
- **scripts** — package.json scripts (db:generate, db:push, etc.)

#### Fix Helpers

```typescript
import { showFixPreview, confirmFixes, applyFixes } from '@dxgjs/doctor';

// Preview what would be fixed
showFixPreview(report);

// Confirm with user
const confirmed = await confirmFixes(report);

// Apply fixes
await applyFixes(report, confirmed);
```

#### Rendering

```typescript
import { renderReport, renderJson, renderCheckResult, showIntro, showOutro } from '@dxgjs/doctor';

// Human-readable report
renderReport(report);

// Machine-readable JSON
renderJson(report);
```

#### Exit Codes

```typescript
import { DoctorExitCode, mapExitCode } from '@dxgjs/doctor';

// OK = 0, ISSUES_FOUND = 1, INVALID_USAGE = 2
process.exit(mapExitCode(report));
```

### Built-in Checks

#### Environment Checks (`env`)

- `env:file-exists` — `.env` file exists
- `env:required-keys` — Required keys present (DATABASE_URL, BETTER_AUTH_SECRET, etc.)

#### Project Checks (`project`)

- `project:package-json` — package.json exists and is valid
- `project:prisma-schema` — prisma/schema.prisma exists
- `project:next-config` — Next.js config exists

#### Database Checks (`database`)

- `database:prisma-generated` — Prisma Client generated
- `database:connectivity` — Can connect to database
- `database:migration-status` — Migrations applied
- `database:drift-detection` — Schema drift detection
- `database:shadow-db` — Shadow database for migrations
- `database:client-generated` — Prisma Client in expected location
- `database:query-roundtrip` — Test query executes
- `database:relation-integrity` — Foreign key integrity
- `database:seed-executable` — Seed script runs

#### Script Checks (`scripts`)

- `scripts:recommended` — Recommended scripts in package.json

### Relationship to @dxgjs/terminal

`@dxgjs/doctor` is a dependency of `@dxgjs/generators`, which uses `@dxgjs/terminal` for unified terminal rendering (Operation Summary, Next Steps, Outro sections) and interactive prompts via `UnifiedPrompts`.

### Links

- Repository: https://github.com/dxgjs/dxg
- Issues: https://github.com/dxgjs/dxg/issues

### License

MIT
