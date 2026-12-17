# Execute-Phase Characterization Test Harness Design

## Overview

This document describes the design for characterization tests that lock the execute-phase behavior of the database and auth generators by capturing all side effects as normalized snapshots.

## Test Fixtures

### Database Generator Fixtures (7 total)

| Fixture ID | Scenario | Key Characteristics |
|------------|----------|---------------------|
| `db-sqlite-fresh` | SQLite, fresh project | Creates schema, .env with file: URL, runs prisma db push, generates client, writes helper, adds scripts |
| `db-postgres-fresh` | PostgreSQL, fresh project | Creates schema, .env with placeholder, skips db push, generates client, writes helper, adds scripts |
| `db-sqlite-existing-env` | SQLite, existing .env | Appends to existing .env, replaces placeholder if present, preserves user DATABASE_URL |
| `db-postgres-existing-env` | PostgreSQL, existing .env | Appends placeholder to existing .env, preserves user DATABASE_URL |
| `db-sqlite-existing-schema` | SQLite, existing schema.prisma | Skips prisma init, runs db push, generates client, merges scripts |
| `db-postgres-existing-schema` | PostgreSQL, existing schema.prisma | Skips prisma init, generates client, merges scripts |
| `db-sqlite-rerun-noop` | SQLite, fully reconciled | No installs, no file writes, no commands (true no-op) |

### Auth Generator Fixtures (7 total)

| Fixture ID | Scenario | Key Characteristics |
|------------|----------|---------------------|
| `auth-email-none` | Email/password only, no provider | Creates 60+ files, merges schema, writes .env with core vars, runs routes:generate, update:blocklist |
| `auth-email-resend` | Email/password + Resend | Same as above + RESEND_API_KEY, EMAIL_FROM |
| `auth-social-github-google` | Social OAuth (GitHub, Google) | OAuth env vars for both providers |
| `auth-social-all` | All social providers | OAuth env vars for github,google,discord,microsoft,apple,gitlab,twitter |
| `auth-existing-user-model` | Existing User model in schema | Merges auth models, preserves existing User, warns on conflicts |
| `auth-existing-scripts` | Existing auth scripts in package.json | Skips existing scripts, adds missing |
| `auth-rerun-noop` | Fully reconciled | No installs, no file writes, no commands (true no-op) |

## Context Neutralization Strategy

### GeneratorContext Flags Used

| Flag | Purpose | Value in Tests |
|------|---------|----------------|
| `dryRun` | Skip all writes/spawns, record `wouldRun` | `false` (live execution for snapshots) |
| `force` | Overwrite conflicts without prompting | `true` (deterministic) |
| `nonInteractive` | Skip all prompts, use provided answers | `true` |
| `installer` | Mocked dependency installer seam | Custom mock recording calls |
| `fs` | Mocked filesystem | In-memory Map store |
| `templates` | Real renderer (not mocked) | `@dxgjs/templates` real |
| `awareness` | Project awareness snapshot | Fixed values per fixture |

### Mock Infrastructure (Reused from existing tests)

- **Filesystem**: `fsMockStore` with `_files: Map<string, string>` and `_directories: Set<string>`
- **executeCommand**: Hoisted fake that simulates installs, prisma init/generate/db push, routes:generate, update:blocklist
- **getCliCommand**: Hoisted mock resolving package manager commands
- **UnifiedPrompts**: Hoisted mocks for ask/confirm (pre-resolved per fixture)
- **installer**: Real `createDependencyInstaller` bound to mocked fs + npm agent

## Snapshot Structure

Each characterization test produces a JSON snapshot with:

```typescript
interface CharacterizationSnapshot {
  // Filesystem side effects
  createdFiles: string[];           // Paths created (relative to project root)
  updatedFiles: string[];           // Paths updated (content changed)
  skippedFiles: string[];           // Paths skipped (identical content)
  conflictFiles: string[];          // Paths with conflicts (would need --force)
  
  // File contents (normalized: LF endings, trimmed trailing whitespace)
  fileContents: Record<string, string>;
  
  // Package.json changes
  packageJson: {
    scripts: Record<string, string>;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    allowScripts?: Record<string, boolean>;
  };
  
  // .env changes
  envFile: {
    content: string;
    action: "created" | "appended" | "preserved" | "skipped";
  };
  
  // Prisma schema changes
  prismaSchema: {
    content: string;
    action: "created" | "merged" | "skipped";
    generatorOutput: string;
  };
  
  // Spawned commands (in execution order)
  commandsRun: Array<{
    command: string;
    args: string[];
    cwd: string;
    type: "install" | "prisma-init" | "prisma-generate" | "prisma-db-push" | "routes-generate" | "update-blocklist" | "other";
  }>;
  
  // Installer calls
  installerCalls: Array<{
    plan: DependencyPlan;
    result: DependencyInstallResult;
  }>;
  
  // Generator-specific results
  generatorResult: DatabaseExecResult | AuthExecResult;
  
  // Verification results
  verification: {
    passed: boolean;
    failures: string[];
  };
  
  // Metadata
  metadata: {
    fixtureId: string;
    generator: "database" | "auth";
    timestamp: string;  // ISO 8601
    gitCommit: string;
  };
}
```

## Running Against Both Worktrees

### Baseline Worktree
- Location: `/d/temp/dxg-old` (commit 727055f)
- Generators: Monolithic (pre-split)
- Command: `cd /d/temp/dxg-old && pnpm --filter=@dxgjs/generators test --reporter=verbose <test-file> -u`

### HEAD Worktree  
- Location: `/d/Programmation/NEXT JS 2026/dxg`
- Generators: Split (prisma-flow, drizzle-flow, auth-flow, etc.)
- Command: `cd /d/Programmation/NEXT JS 2026/dxg && pnpm --filter=@dxgjs/generators test --reporter=verbose <test-file>`

### Snapshot Comparison Process
1. Run tests on baseline with `-u` to generate baseline snapshots
2. Copy snapshots to HEAD worktree
3. Run tests on HEAD without `-u` — they must pass (snapshots match)
4. If snapshots differ, investigate behavioral regression

## Test File Organization

```
packages/generators/src/generators/
├── database/
│   ├── index.test.ts              # Existing unit tests (keep)
│   ├── idempotence.test.ts        # Existing idempotence tests (keep)
│   ├── characterization.test.ts   # NEW: 7 database fixtures
│   └── characterization-snapshots/
│       ├── db-sqlite-fresh.snap.json
│       ├── db-postgres-fresh.snap.json
│       ├── ...
├── auth/
│   ├── index.ts                   # Auth generator
│   ├── characterization.test.ts   # NEW: 7 auth fixtures
│   └── characterization-snapshots/
│       ├── auth-email-none.snap.json
│       ├── auth-email-resend.snap.json
│       ├── ...
```

## Normalization Rules

### File Content Normalization
- Line endings: `\r\n` → `\n`
- Trailing whitespace: removed per line
- Trailing newlines: exactly one at EOF
- JSON: parsed and re-stringified with 2-space indent (for package.json)

### Command Normalization
- Package manager prefix stripped for comparison (npx/pnpm/yarn/bunx → normalized)
- Working directory: made relative to project root
- Environment variables: filtered out (only command + args matter)

### Snapshot Equality
- Deep equality on all fields except `metadata.timestamp` and `metadata.gitCommit`
- Order of arrays matters (execution order is significant)
- File paths: sorted for deterministic comparison

## Mutation Check (Step 5)

In a scratch worktree, introduce deliberate mutations:
1. Remove a file write in executeDatabase
2. Change a template rendering
3. Skip a prisma generate call
4. Alter .env reconciliation logic
5. Remove a script addition

Run characterization tests — they must fail with clear diffs showing what changed.

## Prisma 7 Datasource URL Issue (Step 6)

Both generators produce Prisma 7 compatible schema with `datasource db { url = env("DATABASE_URL") }` (Prisma 7 config form using the `env()` function). This is correct behavior for Prisma 7+ (currently pinned at 7.10.1 in `@dxgjs/database-meta`).

**Auth generator** (from `auth-meta.ts` / `merge-schema.ts`): produces expanded multi-block form with separate `generator client` and `datasource db` blocks, using `provider = "prisma-client-js"` and `output = "../node_modules/.prisma/client"`.

**Database generator** (from `database-meta.ts`): produces compact single-line form `generator client { provider = "prisma-client" output = "../lib/generated/prisma" } datasource db { provider = "postgresql" url = env("DATABASE_URL") }`.

Both use the `env("DATABASE_URL")` function — **not** a hardcoded URL string — which allows Prisma to read the connection string from the environment at runtime. This is the Prisma 7+ standard and must remain unchanged.

The snapshots capture this correctly; any future change to hardcoded URLs would be a regression detected by these tests.

## Gates (Step 7)

```bash
pnpm typecheck          # TypeScript strict mode
pnpm test               # All tests pass
pnpm check:ci           # CI mode (CI=true)
pnpm build --force      # All packages build
```

## Implementation Order

1. Create `characterization.test.ts` for database generator with 7 fixtures
2. Create `characterization.test.ts` for auth generator with 7 fixtures
3. Run on baseline worktree with `-u` → generate baseline snapshots
4. Copy snapshots to HEAD
5. Run on HEAD → verify pass
6. Mutation check in scratch worktree
7. Document Prisma 7 schema issue
8. Run gates, commit