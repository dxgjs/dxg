## Contributing to DXG

Thank you for your interest in contributing to DXG! This guide will help you get started.

**Scope reminder**: dxg targets Next.js projects using the App Router only. The Pages Router and other frameworks are not supported.

### Prerequisites

- **Node.js**: >= 22.18 (see [package.json](package.json) `engines` field)
- **pnpm**: 12.29.0 (see [package.json](package.json) `packageManager` field)

These versions match the CI matrix in [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

### Setup

```bash
# Clone the repository
git clone https://github.com/dxgjs/dxg.git
cd dxg

# Install dependencies
pnpm install

# Build all packages
pnpm build

# Run the full check suite (lint + typecheck + tests)
pnpm check
```

#### Running the CLI locally

The CLI is in `apps/cli`. After building, you can run it directly:

```bash
# From the repo root
pnpm --filter @dxgjs/cli build
node apps/cli/dist/index.js --help

# Or run a specific command
node apps/cli/dist/index.js add db --dry-run
```

### Repository Structure

This is a **pnpm monorepo** managed with **Turborepo**.

#### Apps

| Path       | Package      | Description                      |
| ---------- | ------------ | -------------------------------- |
| `apps/cli` | `@dxgjs/cli` | The `dxg` command-line interface |

#### Packages

| Path                     | Package                | Description                                                                |
| ------------------------ | ---------------------- | -------------------------------------------------------------------------- |
| `packages/ast`           | `@dxgjs/ast`           | AST manipulation utilities (Magicast) preserving formatting and comments   |
| `packages/database-meta` | `@dxgjs/database-meta` | Shared database metadata: providers, recommended scripts, path conventions |
| `packages/doctor`        | `@dxgjs/doctor`        | Diagnostic and repair tool for DXG projects                                |
| `packages/errors`        | `@dxgjs/errors`        | Error hierarchy and formatting utilities                                   |
| `packages/fs`            | `@dxgjs/fs`            | Filesystem abstraction layer                                               |
| `packages/generators`    | `@dxgjs/generators`    | Generator system and templates                                             |
| `packages/prompts`       | `@dxgjs/prompts`       | Interactive prompt system (Clack-based)                                    |
| `packages/templates`     | `@dxgjs/templates`     | Template engine                                                            |
| `packages/terminal`      | `@dxgjs/terminal`      | Unified terminal rendering (TerminalRenderer, UnifiedPrompts)              |
| `packages/workspace`     | `@dxgjs/workspace`     | Workspace detection utilities                                              |

#### Tooling

| Path                        | Package                    | Description                     |
| --------------------------- | -------------------------- | ------------------------------- |
| `tooling/eslint-config`     | `@dxgjs/eslint-config`     | Shared ESLint configuration     |
| `tooling/typescript-config` | `@dxgjs/typescript-config` | Shared TypeScript configuration |

### Development Workflow

#### Useful Scripts

Run from the repository root:

| Command          | Description                                         |
| ---------------- | --------------------------------------------------- |
| `pnpm build`     | Build all packages (tsup)                           |
| `pnpm test`      | Run unit tests (Vitest)                             |
| `pnpm lint`      | Run ESLint on all packages                          |
| `pnpm typecheck` | Run TypeScript type checking                        |
| `pnpm check`     | **Run all of the above** (lint + typecheck + tests) |
| `pnpm check:ci`  | CI-equivalent check (sets `CI=true`)                |
| `pnpm changeset` | Create a changeset for versioning                   |

#### Testing

- **Unit tests**: `pnpm test` (fully offline, runs in CI)
- **End-to-end tests**: `pnpm --filter @dxgjs/cli test:e2e` (requires network, package managers installed locally)

The e2e suite performs real installs with real package managers and is deliberately separate from `pnpm test`.

#### Reproducing CI Locally

CI runs `pnpm build` then `pnpm check` on Ubuntu, Windows, and macOS with Node 22 and 26 (see [`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

GitHub Actions always sets `CI=true`, which changes some code paths (e.g., database generator skips interactive prompts). To catch CI-only failures before pushing:

```bash
pnpm check:ci
```

### Changesets

DXG uses [Changesets](https://github.com/changesets/changesets) for versioning and changelogs.

#### When to Create a Changeset

Create a changeset **when your change affects a published package** (packages with `"publishConfig": { "access": "public" }` in their `package.json`).

Currently published packages:

- `@dxgjs/cli`
- `@dxgjs/ast`
- `@dxgjs/database-meta`
- `@dxgjs/doctor`
- `@dxgjs/errors`
- `@dxgjs/fs`
- `@dxgjs/generators`
- `@dxgjs/prompts`
- `@dxgjs/templates`
- `@dxgjs/workspace`

Internal packages (not published):

- `@dxgjs/eslint-config`
- `@dxgjs/typescript-config`

#### Creating a Changeset

```bash
pnpm changeset
```

This will prompt you to:

1. Select which packages are affected
2. Choose the change type:
   - **patch**: Bug fixes, small improvements
   - **minor**: New features, non-breaking enhancements
   - **major**: Breaking changes
3. Write a summary (becomes the changelog entry)

#### Changeset Guidelines

- One changeset per logical change (can cover multiple packages)
- Write clear, user-facing summaries
- Reference issues/PRs when applicable (e.g., "Fixes #123")
- The `version` script runs `pnpm changeset version` during release

See [`.changeset/README.md`](.changeset/README.md) for more details.

### Conventions

#### Commit Style

Based on the existing git history, commits follow a conventional format:

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

Examples:

- `feat(errors): centralize error docs URLs`
- `fix(generators): resolve idempotence issue with SQL Server`
- `chore: pin actions v2.1.2`
- `perf(generators): use local Prisma binary for db push`

Common types: `feat`, `fix`, `chore`, `perf`, `refactor`, `style`, `docs`, `test`

#### Branch Naming

No strict branch naming convention is enforced in the current history. Use descriptive names:

- `feat/add-auth-generator`
- `fix/sqlserver-url-parsing`
- `chore/update-dependencies`

#### Code Style

- **ESLint**: `pnpm lint` (shared config in `tooling/eslint-config`)
- **Prettier**: Integrated via `eslint-config-prettier` (no separate config)
- **TypeScript**: Strict mode, `moduleResolution: "bundler"`, ESM only
- Run `pnpm check` before committing

### Reporting Issues

#### Bug Reports

Use the [Bug Report template](https://github.com/dxgjs/dxg/issues/new?template=bug_report.yml) which requires:

- Command executed
- Description of expected vs actual behavior
- Full error output and `dxg doctor` logs
- Environment details (@dxgjs/cli version, Node.js, OS, package manager)

#### Feature Requests

Use the [Feature Request template](https://github.com/dxgjs/dxg/issues/new?template=feature_request.yml) for:

- New generators
- Improvements to existing generators
- New CLI features

#### Questions & Ideas

For questions about usage, configuration, or troubleshooting, use [GitHub Discussions - Q&A](https://github.com/dxgjs/dxg/discussions/categories/q-a).

For open-ended ideas, proposals, or architecture discussions, use [GitHub Discussions - Ideas](https://github.com/dxgjs/dxg/discussions/categories/ideas).

### Opening a Pull Request

1. Fork the repository and create a branch
2. Make your changes
3. Run `pnpm check` to ensure everything passes
4. If you modified a published package, run `pnpm changeset`
5. Open a PR against `main`
6. Ensure CI passes (build + check on Ubuntu/Windows/macOS, Node 22/26)
7. Follow the [PR template](.github/PULL_REQUEST_TEMPLATE.md)

See [SECURITY.md](SECURITY.md) for reporting security vulnerabilities.

### Adding a Generator or Template

Generators live in `packages/generators/src/generators/`. Each generator:

1. Implements the `Generator` interface (see `@dxgjs/generators`)
2. Registers itself in the generator map (see `apps/cli/src/commands/add.ts`)
3. Has its own directory with:
   - `index.ts` - Main generator logic
   - `templates/` - Template files (if any)
   - `*.test.ts` - Unit tests
4. Uses `TerminalRenderer.renderCompleteFlow()` for consistent terminal output (see `@dxgjs/terminal`)
5. Uses `UnifiedPrompts.ask()` for all interactive prompts (see `@dxgjs/terminal`)
6. Follows the validate → plan → execute → verify → summarize pattern

See the [database generator](packages/generators/src/generators/database/) and [auth generator](packages/generators/src/generators/auth/) as reference implementations.

### Security

See [SECURITY.md](SECURITY.md) for our security policy and how to report vulnerabilities.
