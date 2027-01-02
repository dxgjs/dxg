## DXG CLI

DXG is a command-line interface for Next.js App Router projects. It sets up a database with Prisma ORM (`dxg add db`), adds authentication with Better Auth (`dxg add auth`), and diagnoses and repairs the result (`dxg doctor`).

### Installation

You can use DXG directly via npx or pnpm without installing:

```bash
npx @dxgjs/cli
pnpm dlx @dxgjs/cli
```

To install globally:

```bash
npm i -g @dxgjs/cli
# or
pnpm add -g @dxgjs/cli
```

### Quickstart

<!-- generators:start:cli-readme-quickstart -->

# Add SQLite (local file database, zero-config)

dxg add db --provider sqlite

# Add PostgreSQL (requires running server)

dxg add db --provider postgresql --database-url "postgresql://user:password@localhost:5432/mydb" --non-interactive

# Add Better Auth with email/password (default)

dxg add auth

# Add Better Auth with social providers

dxg add auth --social-providers github,google --non-interactive
<!-- generators:end:cli-readme-quickstart -->

#### SQLite vs Server Databases

| Aspect                | SQLite                                                 | PostgreSQL / MySQL / SQL Server / CockroachDB / PlanetScale / Prisma Postgres |
| --------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------- |
| **DATABASE_URL**      | Auto-filled (`file:./dev.db`)                          | Must be provided via `--database-url` or added to `.env` manually             |
| **Database creation** | `prisma db push` runs automatically (creates `dev.db`) | **Not automatic** — you run `prisma migrate dev` or `db:push` yourself        |
| **Migrations**        | Not used (schema pushed directly)                      | **Not created automatically** — you manage migrations via Prisma CLI          |

**Security reminder**: Never commit a `.env` file containing real credentials. DXG adds `.env` to `.gitignore` when it creates or updates the file, but verify your `.gitignore` before pushing.

### Usage

```bash
dxg add db           # Add database setup with Prisma ORM
# or
dxg add database     # Alias, works identically

dxg add auth         # Add Better Auth authentication

dxg doctor           # Diagnose your DXG project configuration
dxg doctor --fix     # ...and repair what can be repaired
```

Running `dxg` without arguments in an interactive terminal shows a welcome banner with the available commands. The DXG logo is printed before commands only in an interactive terminal: it is skipped when the output is piped or redirected, when the `CI` environment variable is set, and with `--json`, so scripted output stays clean. Set `NO_COLOR` to get the logo without colors.

### Available Generators

<!-- generators:start:cli-readme-generators -->

- `db` – Adds Prisma ORM with a selected database provider
- `auth` – Add Better Auth with React Email to Next.js App Router

<!-- generators:end:cli-readme-generators -->

### Options

#### `dxg add db` (also works with `dxg add database`)

<!-- generators:start:cli-readme-db-options -->

| Option                  | Description                                                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| --orm                   | Select ORM (prisma; drizzle coming soon)                                                                                           |
| --provider              | Select database provider (sqlite, postgresql, mysql, sqlserver, cockroachdb, planetscale, prisma-postgres) (default: "postgresql") |
| --database-url          | Set database connection URL (DATABASE_URL)                                                                                         |
| --install-prisma-skills | Install Prisma agent skills (default: false)                                                                                       |
| --database-scripts      | Configure database scripts mode (recommended, customize, skip) (default: "recommended")                                            |
| --helper-path           | Set path for the Prisma client helper (relative to workspace root) (default: "lib/prisma.ts")                                      |

<!-- generators:end:cli-readme-db-options -->

#### `dxg add auth`

<!-- generators:start:cli-readme-auth-options -->

| Option                      | Description                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------ |
| --enable-email-password     | Enable email & password authentication (default: true)                                                 |
| --enable-email-verification | Enable email verification flows (default: true)                                                        |
| --email-provider            | Select email provider preset (gmail, sendgrid, mailgun, resend, custom) (default: "gmail")             |
| --add-middleware            | Add Next.js middleware & route scanner (default: true)                                                 |
| --auth-helper-path          | Set path for the Better Auth server instance (relative to workspace root) (default: "lib/auth.ts")     |
| --auth-client-path          | Set path for the Better Auth React client (relative to workspace root) (default: "lib/auth-client.ts") |
| --email-dir                 | Set directory for email templates & senders (relative to workspace root) (default: "emails")           |
| --auth-scripts              | Configure auth scripts mode (recommended, customize, skip) (default: "recommended")                    |
| --install-auth-skills       | Install Better Auth agent skills & docs (default: false)                                               |

<!-- generators:end:cli-readme-auth-options -->

#### `dxg doctor`

Runs health checks on your project and, with `--fix`, repairs what can be repaired. Checks are grouped in four categories: `env`, `project`, `database` and `scripts`.

| Option                        | Description                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-c, --category <categories>` | Comma-separated list of categories to check (env, project, database, scripts). Accepts full names or aliases (proj, db, scrpt), case-insensitive. |
| `--json`                      | Output results as JSON (machine-readable).                                                                                                        |
| `--fix`                       | Attempt to automatically fix issues that can be repaired.                                                                                         |
| `-y, --yes`                   | Skip confirmation prompts for fixes.                                                                                                              |
| `--dry-run`                   | Show what would be fixed without applying changes.                                                                                                |
| `--check-only`                | Exit with code 1 if any check fails (CI-friendly).                                                                                                |
| `--strict`                    | With `--check-only`, also exit with code 1 on warnings.                                                                                           |

**Exit codes**: `0` = all checks passed (or only informational/warning results), `1` = issues found, `2` = invalid usage.

##### `dxg doctor --fix`

Automatically repairs issues where possible, such as:

- Adding missing `DATABASE_URL` to `.env` (SQLite only; server providers require manual configuration)
- Adding missing database scripts to `package.json`
- Adding `.env` to `.gitignore`
- Installing missing dependencies

Use `--dry-run` first to preview changes, and `--yes` to skip confirmations.

##### `dxg doctor --check-only`

Exits with code `1` if any check fails. Use this in CI pipelines to fail the build on configuration issues.

##### `dxg doctor --check-only --strict`

Like `--check-only`, but also exits with code `1` on warnings (not just errors).

##### `dxg doctor --json`

Outputs machine-readable JSON with all check results, including:

- Check name, category, severity (error/warning/info)
- Message and remediation hint
- Whether the check can be auto-fixed

```bash
dxg doctor                              # Run all checks
dxg doctor --category env,project       # Run only some categories
dxg doctor --category db,scrpt          # Using aliases (case-insensitive)
dxg doctor --fix                        # Run all checks and fix what can be fixed
dxg doctor --fix --yes                  # Fix without confirmation prompts
dxg doctor --dry-run                    # Preview what would be fixed
dxg doctor --check-only                 # CI-friendly: exit 1 on failed checks
dxg doctor --check-only --strict        # CI-friendly: exit 1 on failed checks or warnings
dxg doctor --json                       # Machine-readable output
```

#### Global Options (available on `dxg`, `dxg add` and `dxg doctor`)

- `--non-interactive` – Do not prompt for input; fail if required values are missing
- `--dry-run` – Perform a dry run without making any changes
- `--force` – Force overwrite of conflicting files

### What DXG Creates

#### When you run `dxg add db`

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

#### When you run `dxg add auth`

| File / Change                                  | Description                                                                                                                                  |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/auth.ts` (default)                        | Better Auth server instance. Path configurable via `--auth-helper-path`.                                                                     |
| `lib/auth-client.ts` (default)                 | Better Auth React client. Path configurable via `--auth-client-path`.                                                                        |
| `lib/email/` (optional)                        | Email templates & senders — created when email verification or magic link is enabled. Path configurable via `--email-dir`.                   |
| `package.json` scripts                         | Adds `auth:generate`, `auth:generate:types` (recommended set).                                                                               |
| `.env`                                         | Created or updated with Better Auth secrets (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, email provider credentials, OAuth client IDs/secrets). |
| `.gitignore`                                   | `.env` added if DXG created/updated `.env` (additive, preserves existing content).                                                           |
| `middleware.ts` (optional)                     | Next.js middleware for route protection — created when `--add-middleware` (default).                                                         |
| `(public)/(protected)` route groups (optional) | Route scanner groups for middleware — created when `--add-middleware` (default).                                                             |

**Note**: DXG installs `better-auth` and its database adapter, runs the generator, and sets up the project structure. Social providers and email providers require additional configuration in `.env` after generation.

### Requirements

- Node.js >= 22.18
- Works with npm, pnpm, Yarn (classic and Berry) or Bun (detected automatically)

### Documentation

For detailed documentation, see the [docs](https://github.com/dxgjs/dxg/tree/main/docs) directory on GitHub.

### License

MIT
