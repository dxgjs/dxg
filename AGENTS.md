# DXG Monorepo — AGENTS.md

Portable instructions for any AI agent working on this repository.

## Project Overview

**DXG** (Developer Experience Generator) is a pnpm monorepo for Next.js App Router project scaffolding. CLI commands: `dxg add db`, `dxg add auth`, `dxg doctor`.

## Monorepo Structure

```
dxg/
├── apps/
│   └── cli/                 # @dxgjs/cli — Main CLI entry point (published, bin: dxg)
├── packages/
│   ├── generators/          # @dxgjs/generators — Core generators (auth, database)
│   ├── terminal/            # @dxgjs/terminal — TerminalRenderer, UnifiedPrompts
│   ├── prompts/             # @dxgjs/prompts — Clack prompt wrapper
│   ├── errors/              # @dxgjs/errors — Error hierarchy
│   ├── fs/                  # @dxgjs/fs — Filesystem utilities
│   ├── templates/           # @dxgjs/templates — Template engine
│   ├── workspace/           # @dxgjs/workspace — Project awareness
│   ├── database-meta/       # @dxgjs/database-meta — DB metadata (providers, scripts, versions)
│   ├── ast/                 # @dxgjs/ast — AST manipulation via Magicast for config editing
│   ├── doctor/              # @dxgjs/doctor — Diagnostic and repair tool
├── scripts/                 # @dxgjs/scripts — Internal automation (docs-sync, create-package)
└── tooling/                 # Shared tooling configs (eslint-config, typescript-config)
```

pnpm workspaces: `packages/*`, `apps/*`, `tooling/*`, `scripts`

## Key Commands

```bash
# Install
pnpm install

# Build all packages
pnpm build

# Run tests
pnpm test                    # All packages
pnpm --filter=<pkg> test     # Single package

# Type check
pnpm typecheck

# Lint
pnpm lint

# Full check (lint + typecheck + test)
pnpm check

# CI check (with CI=true env)
pnpm check:ci

# CLI development
cd apps/cli && pnpm dev
```

## Documentation Sync

The `@dxgjs/scripts` package contains `docs-sync.ts` which synchronizes generator documentation between the source registry (`@dxgjs/generators`) and README files.

**Run `pnpm docs:sync` after:**
- Adding a new generator to `@dxgjs/generators`
- Changing generator name, command, or description
- Adding/removing/modifying prompt options (database, auth)
- Updating prompt help text, defaults, or validation

**Commands:**
```bash
pnpm docs:sync               # Update READMEs from generator registry
pnpm docs:sync:check         # Validate docs are in sync (CI gate)
pnpm docs:sync:dry-run       # Preview changes without writing
```

**CI Integration:** GitHub Actions runs `pnpm docs:sync:check` on every PR. Fails if documentation drifts from generator code.

**Source of truth:** Generator code in `@dxgjs/generators`. READMEs are derived artifacts — never edit marker content manually.

## Package Creation

To create a new package `@dxgjs/<name>`:

```bash
./scripts/create-package.sh <name> "Description"
```

Required files (auto-generated from `.claude/templates/package/`):
- `packages/<name>/tsup.config.ts`
- `packages/<name>/tsconfig.json`
- `packages/<name>/eslint.config.mjs`
- `packages/<name>/CHANGELOG.md`
- `packages/<name>/package.json`

## Adding a New Generator

1. Create package in `packages/generators/src/generators/<name>/`
2. Export `Generator` interface implementation
3. Use `TerminalRenderer.renderCompleteFlow()` for output
4. Use `UnifiedPrompts.ask()` for interactive prompts
5. Follow validate → plan → execute → verify → summarize pattern
6. Register in CLI (`apps/cli/src/commands/`)
7. Run `pnpm docs:sync` to update READMEs with the new generator

## Code Style

- **Language**: English for code, comments, commits, docs
- **Formatting**: ESLint + Prettier (via shared config `@dxgjs/eslint-config`)
- **Types**: TypeScript strict mode
- **Tests**: Vitest, snapshot testing for terminal output
- **Module system**: ESM only (`"type": "module"`)

## Testing

- Every behavior change or bug fix adds or updates a test that fails without the change; check neighboring `*.test.ts` first; docs/format/type-only changes need no test.
- Tests are colocated as `*.test.ts`; CLI e2e lives in `apps/cli/e2e` (`pnpm test:e2e` from `apps/cli`), is NOT run in CI yet, and should be run locally before PRs touching generators or CLI wiring.
- Keep the existing characterization and idempotence suites for generators (rerun = no-op).
- Prefer in-process tests over spawning the CLI; spawn only for wiring (flags, exit codes, terminal snapshots).
- Assert observable behavior (generated files, exit codes, error codes), not internals; import real production code, never copy helpers into tests.
- Isolation: fresh temp dir per test, restore env and mocks, must pass in random order (`--sequence.shuffle` was verified on generators and database-meta only; do not claim more).
- Commands: `pnpm --filter=@dxgjs/generators test <relative/path> -t "<name>"` for single test.
- No shared vitest config; each package uses defaults.

## Error Handling

Use `@dxgjs/errors` hierarchy:
- Expected, user-facing failures (invalid input, unsupported provider, missing template, installer/spawn failure, file conflicts) throw a typed `@dxgjs/errors` class and preserve `cause` when wrapping.
- Violated internal invariants may stay a plain `Error` and bubble up (they trigger the bug-report flow).
- Handle errors with `instanceof`, never by comparing `error.code` strings; `DXG_ERR_*` codes are permanent (exposed in `--json` and bug-report URLs).

## Architecture

- Provider/ORM-specific branching (`provider.key === ...`) belongs in the meta modules (`@dxgjs/database-meta`, `auth-meta`), generators consume metadata. One known exception: sqlite build approval in `packages/generators/src/generators/database/plan.ts` (tracked, not accepted).
- Caller-based template resolution: generators use `getTemplateBasePath(import.meta.url)` from `@dxgjs/templates` to resolve template paths relative to the calling module.
- Installer seam: generators receive `ctx.installer` built in `prepareContext`; zero package-manager logic inside generators.

## Version Management

- Prisma version pinned in `@dxgjs/database-meta` (currently 7.10.1)
- Better Auth version in auth generator (`@dxgjs/generators/src/generators/auth/auth-meta.ts`)
- Changesets for versioning (configured)

## Git Workflow

- Main branch: `main`
- Conventional commits
- Co-author: `Claude Opus 5.5 <noreply@anthropic.com>`
- **Git & changesets workflow**: follow the rules in `.claude/git-workflow.md`.
- Atomic commits (one logical change per commit), minimal PRs, run `pnpm check` and self-review the diff before a PR.
- Stop hook blocks agent when more than 8 files are uncommitted (`git status --porcelain | wc -l > 8`); split into atomic commits, stage by path, commit locally, never push.

## Important Notes

- Never commit `.env` files (handled by generators)
- `pnpm-lock.yaml` is committed
- Node >= 22.18 required
- All packages use ESM (`"type": "module"`)

## Generator Pattern

All generators follow: `validate → plan → execute → verify → summarize`

## Terminal Rendering (Unified)

- `TerminalRenderer` — Box-drawing output with sections: Operation Summary, Next Steps, Outro
- `UnifiedPrompts` — Single entry point for all interactive prompts (confirm, select, multiselect, text)
- Both generators use `@dxgjs/terminal` for consistent UX