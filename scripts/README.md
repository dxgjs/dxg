## @dxgjs/scripts

Internal utility scripts for the DXG monorepo. This package is **not published to npm** — it contains automation and maintenance scripts used during development and CI.

### Purpose

- `docs-sync.ts` — Synchronizes generator documentation between the source registry and README files
- `create-package.sh` — Bootstraps new `@dxgjs/*` packages from the standard template

### Structure

```
scripts/
├── docs-sync.ts          # Main script: marker-based README synchronization
├── create-package.sh     # Bash script: creates new packages from template
├── __tests__/            # Vitest tests for docs-sync.ts
├── package.json          # Package configuration (scripts, dependencies)
├── tsconfig.json         # TypeScript config (typecheck only, no emit)
├── eslint.config.mjs     # ESLint config (extends shared @dxgjs/eslint-config)
└── node_modules/         # Installed dependencies
```

### Running Scripts

Execute from the monorepo root:

```bash
# Documentation sync
pnpm --filter @dxgjs/scripts docs:sync
pnpm --filter @dxgjs/scripts docs:sync --check
pnpm --filter @dxgjs/scripts docs:sync --dry-run

# Quality checks
pnpm --filter @dxgjs/scripts test
pnpm --filter @dxgjs/scripts typecheck
pnpm --filter @dxgjs/scripts lint
pnpm --filter @dxgjs/scripts check
```

Scripts run **directly with Node.js** — no build step required. Uses `node --experimental-strip-types` (Node 26+) for native TypeScript execution.

---

## docs-sync.ts — Documentation Synchronization

### Overview

`docs-sync.ts` keeps the **generator registry** (source of truth in `@dxgjs/generators`) in sync with **Markdown documentation** (README files).

It reads generators from `@dxgjs/generators` and updates marked sections in:

- `README.md` (repository root)
- `apps/cli/README.md` (CLI documentation)

### Markers

Sections are delimited by HTML comments:

```markdown
<!-- generators:start:readme-generators-table -->

| Generator    | Command      | Description |
| ------------ | ------------ | ----------- |
| **Database** | `dxg add db` | ...         |

<!-- generators:end:readme-generators-table -->
```

#### Markers by File

| File                 | Expected Markers                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| `README.md`          | `readme-generators-table`, `readme-quickstart-commands`                                              |
| `apps/cli/README.md` | `cli-readme-generators`, `cli-readme-quickstart`, `cli-readme-db-options`, `cli-readme-auth-options` |

### Execution Modes

| Command               | Behavior                            | Exit Code                          |
| --------------------- | ----------------------------------- | ---------------------------------- |
| `docs:sync`           | Updates files in place (idempotent) | `0`                                |
| `docs:sync --check`   | Validates only, fails on diff       | `0` if in sync, `1` if out of sync |
| `docs:sync --dry-run` | Prints unified diff, no write       | `0`                                |

### Pipeline

```
1. LOAD
   ├─ Read @dxgjs/generators registry
   ├─ Read target README files
   └─ Parse existing markers (regex)

2. VALIDATE (per file)
   ├─ Duplicate markers in same file
   ├─ Unclosed markers (start without end)
   ├─ Mismatched start/end IDs
   ├─ Unknown markers (not in file's expected list)
   └─ Missing expected markers

3. GENERATE CONTENT
   ├─ Generators table (name, command, description)
   ├─ Quickstart commands (SQLite, PostgreSQL, Auth)
   ├─ CLI generator list (bullet format)
   ├─ `dxg add db` options (from databasePrompts)
   └─ `dxg add auth` options (from authPrompts)

4. REPLACE (bottom-up to preserve line numbers)
   ├─ Replace content BETWEEN start+1 and end-1
   ├─ Preserve marker comments themselves
   └─ Retain original line endings (LF/CRLF)

5. WRITE / DIFF
   ├─ Normal mode: write updated file
   ├─ --check mode: exit 1 if diff detected
   └─ --dry-run mode: print unified diff
```

### Idempotence

The script is **idempotent** — running twice with identical input produces identical output. Verified by tests (CRLF, multi-line, bottom-up order).

### CI Integration

```yaml
# .github/workflows/ci.yml
- name: Check documentation sync
  run: pnpm --filter @dxgjs/scripts docs:sync --check
```

Fails (exit 1) if documentation drifts from generator code.

### Dependencies

- **`@dxgjs/generators`** (workspace) — source of truth for generators, prompts, descriptions
- **Node.js built-ins** — `fs/promises`, `path`, `url`, `module` (no heavy external deps)

### Key Implementation Details

1. **No build** — `.ts` runs directly via `--experimental-strip-types`
2. **Per-file validation** — each README validated against its own expected markers only
3. **Bottom-up replacement** — processes markers from end to start to preserve line numbers
4. **EOL preservation** — detects LF vs CRLF and writes back with same format
