## DXG

DXG is a command-line interface for Next.js App Router projects. It sets up a database with Prisma ORM (`dxg add db`), adds authentication with Better Auth and React Email (`dxg add auth`), and diagnoses and repairs the result (`dxg doctor`).

### Quickstart

The fastest way to try DXG is in a fresh Next.js App Router project:

<!-- generators:start:readme-quickstart-commands -->

# Add database (SQLite - zero config)

npx @dxgjs/cli add db --provider sqlite

# Add authentication (Better Auth + React Email)

npx @dxgjs/cli add auth
<!-- generators:end:readme-quickstart-commands -->

#### SQLite vs Server Databases

| Aspect           | SQLite (`--provider sqlite`)          | PostgreSQL / MySQL / SQL Server / CockroachDB / PlanetScale / Prisma Postgres      |
| ---------------- | ------------------------------------- | ---------------------------------------------------------------------------------- |
| **Setup**        | Zero-config: creates `dev.db` locally | Requires a running database server and valid `DATABASE_URL`                        |
| **DATABASE_URL** | Auto-filled (`file:./dev.db`)         | Must be provided via `--database-url` or added to `.env` manually                  |
| **Migrations**   | `prisma db push` runs automatically   | **Not created automatically** — you run `prisma migrate dev` or `db:push` yourself |
| **Use case**     | Local development, prototypes, tests  | Production, team development, CI/CD                                                |

**Security reminder**: Never commit a `.env` file containing real credentials. DXG adds `.env` to `.gitignore` when it creates or updates the file, but verify your `.gitignore` before pushing.

### Available Generators

<!-- generators:start:readme-generators-table -->

| Generator    | Command        | Description                                            |
| ------------ | -------------- | ------------------------------------------------------ |
| **Database** | `dxg add db`   | Adds Prisma ORM with a selected database provider      |
| **Auth**     | `dxg add auth` | Add Better Auth with React Email to Next.js App Router |

<!-- generators:end:readme-generators-table -->

### What DXG Adds

Running `dxg add db` creates or modifies the following in your project:

| File / Change               | Description                                                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `lib/prisma.ts` (default)   | Prisma Client singleton helper. Path configurable via `--helper-path`.                                                           |
| `prisma/seed.ts` (optional) | Seed script skeleton — created only when you select the `db:seed` script.                                                        |
| `package.json` scripts      | Adds `db:generate`, `db:push`, `db:studio`, `db:pull` (recommended set). `db:seed` is opt-in via `--database-scripts customize`. |
| `.env`                      | Created or updated with `DATABASE_URL` (SQLite gets the file URL; server providers get a placeholder you must replace).          |
| `.gitignore`                | `.env` added if DXG created/updated `.env` (additive, preserves existing content).                                               |
| `prisma/schema.prisma`      | Created by `prisma init` (Prisma-owned).                                                                                         |
| `prisma7.config.ts`         | Created by `prisma init` (Prisma-owned).                                                                                         |
| Generated Prisma Client     | Written to the generator output path (default: `lib/generated/prisma`).                                                          |

**Note**: Files marked "Prisma-owned" are managed by the Prisma CLI, not DXG. DXG runs `prisma init`, `prisma db push` (SQLite only), and `prisma generate` on your behalf.

Running `dxg add auth` creates or modifies the following:

| File / Change                    | Description                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------- |
| `lib/auth.ts` (default)          | Better Auth server configuration. Path configurable via `--helper-path`.                           |
| `lib/auth-client.ts` (default)   | Better Auth client helper with type-safe hooks.                                                    |
| `components/auth/`               | React components: `SignInForm`, `SignUpForm`, `UserMenu`, `ProtectedRoute`.                        |
| `app/api/auth/[...all]/route.ts` | Better Auth API route handler (catch-all).                                                         |
| `middleware.ts`                  | Auth protection middleware for route guarding.                                                     |
| `emails/`                        | React Email templates: `Welcome`, `ResetPassword`, `VerifyEmail`, `MagicLink`.                     |
| `package.json` scripts           | Adds `email:dev` (React Email dev server), `email:build`.                                          |
| `.env`                           | Updated with `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and OAuth provider credentials placeholders. |

### Using DXG

You do not need to clone this repository to use DXG:

```bash
npx @dxgjs/cli
# or
pnpm dlx @dxgjs/cli
```

DXG sets up a database with Prisma ORM via `dxg add db`, adds authentication with Better Auth via `dxg add auth`, and diagnoses and repairs the result (`dxg doctor`). Usage and options are documented in the [CLI README](./apps/cli/README.md).

### Scope

**dxg targets Next.js projects using the App Router.**

- **Supported**: Next.js App Router (app/ or src/app/ directory)
- **Not supported**: Next.js Pages Router (pages/ directory), other frameworks (Vite, Astro, React Router, etc.)

The Pages Router and other frameworks are not supported at this time. There is no roadmap or promise for adding support.

### Repository layout

| Path                     | Package                                            | Description                                                                |
| ------------------------ | -------------------------------------------------- | -------------------------------------------------------------------------- |
| `apps/cli`               | `@dxgjs/cli`                                       | The `dxg` command-line interface                                           |
| `packages/ast`           | `@dxgjs/ast`                                       | AST manipulation utilities (Magicast) preserving formatting and comments   |
| `packages/database-meta` | `@dxgjs/database-meta`                             | Shared database metadata: providers, recommended scripts, path conventions |
| `packages/doctor`        | `@dxgjs/doctor`                                    | Diagnostic and repair tool for DXG projects                                |
| `packages/errors`        | `@dxgjs/errors`                                    | Error hierarchy and formatting utilities                                   |
| `packages/fs`            | `@dxgjs/fs`                                        | Filesystem abstraction layer                                               |
| `packages/generators`    | `@dxgjs/generators`                                | Generator system and templates                                             |
| `packages/prompts`       | `@dxgjs/prompts`                                   | Interactive prompt system (Clack wrapper)                                  |
| `packages/templates`     | `@dxgjs/templates`                                 | Template engine                                                            |
| `packages/terminal`      | `@dxgjs/terminal`                                  | Unified terminal rendering (TerminalRenderer, UnifiedPrompts)              |
| `packages/workspace`     | `@dxgjs/workspace`                                 | Workspace detection utilities                                              |
| `tooling/*`              | `@dxgjs/eslint-config`, `@dxgjs/typescript-config` | Shared lint and TypeScript configuration                                   |

The packages are built with [tsup](https://tsup.egoist.dev), orchestrated by [Turborepo](https://turborepo.dev) and tested with [Vitest](https://vitest.dev).

### Getting started

Requirements:

- Node.js >= 22.18
- pnpm 12.29.0 (see the `packageManager` field in [`package.json`](./package.json))

```bash
pnpm install
pnpm build
pnpm check
```

`pnpm check` runs lint, typecheck and unit tests for every package.

### Testing

Unit tests are fully offline and run with `pnpm test` (or as part of `pnpm check`).

The end-to-end suite performs real installs with real package managers, so it needs network access and the package managers installed locally. It is deliberately separate and never runs as part of `pnpm test`:

```bash
pnpm --filter @dxgjs/cli test:e2e
```

#### Reproducing CI locally

CI runs `pnpm build` then `pnpm check` on Ubuntu, Windows and macOS with Node 22 and 26 (see [`ci.yml`](./.github/workflows/ci.yml)).

GitHub Actions always sets `CI=true`, which changes the behavior of some code paths (for example, the database generator skips interactive prompts). To catch CI-only failures before pushing, run:

```bash
pnpm check:ci
```

### Versioning and releases

Versions and changelogs are managed with [changesets](https://github.com/changesets/changesets). If your change affects a published package, add a changeset:

```bash
pnpm changeset
```

See [`.changeset/README.md`](./.changeset/README.md) for details.

### Documentation

- [`docs/PROJECT-STATE.md`](./docs/PROJECT-STATE.md) – what DXG does today, quality gates and known constraints
- [`docs/architecture/ARCHITECTURE.md`](./docs/architecture/ARCHITECTURE.md) – layers, principles and how commands run
- [`docs/architecture/MONOREPO.md`](./docs/architecture/MONOREPO.md) – repository layout, tooling and scripts
- [`docs/architecture/DEPENDENCIES.md`](./docs/architecture/DEPENDENCIES.md) – the dependency graph
- [`docs/architecture/PACKAGES.md`](./docs/architecture/PACKAGES.md) – what each package is for
- [`docs/architecture/PUBLIC-API.md`](./docs/architecture/PUBLIC-API.md) – the exported API of each library

### Contributing

Please read [CONTRIBUTING.md](./CONTRIBUTING.md) for our development workflow, coding standards, and how to submit changes.

Security issues should be reported via [GitHub Private Vulnerability Reporting](https://github.com/dxgjs/dxg/security/advisories/new) — see [SECURITY.md](./SECURITY.md) for details.

### License

MIT
