## Project State

_Last reviewed against the code: 2026-12-10 · Version: 0.1.0 (first npm release pending)_

DXG is a command-line interface for Next.js App Router projects. It sets up a database with Prisma ORM (`dxg add db`), adds authentication with Better Auth (`dxg add auth`), and diagnoses and repairs the result (`dxg doctor`).

### Scope

**dxg targets Next.js projects using the App Router.**

- **Supported**: Next.js App Router (app/ or src/app/ directory)
- **Not supported**: Next.js Pages Router (pages/ directory), other frameworks (Vite, Astro, React Router, etc.)

The Pages Router and other frameworks are not supported at this time. There is no roadmap or promise for adding support.

### Prerequisites (detected from code)

The following are required and detected by the CLI:

- **Next.js**: >= 14 (App Router introduced in v13, stable in v14)
- **TypeScript**: Required (JS projects not tested)
- **Project structure**: `app/` or `src/app/` directory must exist for App Router detection

### Commands

| Command                                 | What it does                                                            |
| --------------------------------------- | ----------------------------------------------------------------------- |
| `dxg add db` (alias `dxg add database`) | Sets up Prisma ORM in an existing project (`--orm prisma`, the default) |
| `dxg add auth`                          | Sets up Better Auth v1.6.28 with React Email in an existing project     |
| `dxg doctor`                            | Diagnoses a DXG project and, with `--fix`, repairs its configuration    |

Global options: `--non-interactive`, `--dry-run`, `--force`. See the [CLI README](../apps/cli/README.md) for the full option list.

Running `dxg` alone in an interactive terminal shows a welcome banner; elsewhere (pipes, CI) it prints the usual help. The DXG logo (`apps/cli/src/logo.ts`) is printed before commands only in an interactive terminal, never in CI, when piped, or with `--json`.

#### `dxg add db`

- **Providers:** `sqlite`, `postgresql`, `mysql`, `sqlserver`, `cockroachdb`, `planetscale`, `prismapostgres`.
- **ORM:** `--orm prisma` (the default). `--orm drizzle` is a placeholder: it exits with an error ("not supported yet") until Drizzle support is implemented.
- **Prisma version:** pinned in `@dxgjs/database-meta` (CLI: @7, package.json: ^7.10.1).
- **Project awareness:** detects the framework (Next.js app/pages, Vite, Astro, React Router), the language (TypeScript or JavaScript), the package manager and Tailwind (detection only).
- **Dependency installation:** goes through an installer that tells "the install exited 0" apart from "the project is operational", and pre-approves native build scripts (for example `better-sqlite3`) for pnpm, npm and Yarn Berry.
- **Database setup:** for SQLite, `prisma db push` is run for you; for server providers DXG does not touch the database and migrations are left to you.
- **Safe by default:** idempotent (a second run changes nothing), supports `--dry-run`, and refuses to overwrite conflicting files unless `--force` is given.

#### `dxg add auth`

- **Email providers:** `resend` (default), `nodemailer`, `none` (skip email)
- **OAuth providers:** `google`, `github`, `azure-ad`, `discord`, `twitter`, `gitlab`, `bitbucket`, `slack`, `linear`, `notion`, `dropbox`, `facebook`, `apple`, `microsoft`, `atlassian`, `spotify`, `twitch`, `tiktok`, `reddit`, `linkedin`, `box`, `dribbble`, `figma`, `strava`, `zoom`, `webex`, `zoho`, `salesforce`, `hubspot`, `okta`, `auth0`, `keycloak`, `generic-oidc`
- **Better Auth version:** v1.6.28 (pinned in generator)
- **React Email:** Templates for verification, password reset, 2FA OTP, existing user signup
- **Database prerequisite:** Verifies Prisma setup exists before adding auth models (can skip with `--skip-db-check`)
- **Prisma schema merging:** Adds Better Auth models (`user`, `session`, `account`, `verification`, `twoFactor`, `verificationContext`) to existing schema
- **Generated files:** `lib/auth.ts`, `lib/auth-client.ts`, `app/api/auth/[...all]/route.ts`, `components/auth/*`, `emails/*`, `scripts/update-blocklist.mjs`
- **Package.json scripts:** `auth:generate`, `routes:generate`, `email:dev`, `email:test`, `update:blocklist`
- **Safe by default:** idempotent, supports `--dry-run`, refuses to overwrite unless `--force`

#### `dxg doctor`

Sixteen checks in four categories (select them with `--category`):

| Category   | Checks                                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `env`      | `database-url`, `database-url-format`, `dotenv-exists`, `no-secrets-in-git`                                                   |
| `project`  | `gitignore`, `package-json`                                                                                                   |
| `database` | `connectivity`, `helper-file`, `prisma-client`, `prisma-config`, `prisma-schema`, `provider`, `seed-config`, `sqlite-db-file` |
| `scripts`  | `package-json-scripts`, `prisma-scripts`                                                                                      |

Exit codes: `0` ok, `1` issues found, `2` invalid usage.

### Packages

Ten public libraries and one CLI, all under the `@dxgjs` scope: `ast`, `database-meta`, `doctor`, `errors`, `fs`, `generators`, `prompts`, `templates`, `terminal`, `workspace`, plus `@dxgjs/cli`. Two private packages (`tooling/eslint-config`, `tooling/typescript-config`) hold shared configuration. See [`architecture/PACKAGES.md`](architecture/PACKAGES.md).

### Quality gates

- `pnpm check` runs lint, typecheck and unit tests for every package through Turborepo. `pnpm check:ci` does the same with `CI=true`, like GitHub Actions.
- The end-to-end suite (`pnpm --filter @dxgjs/cli test:e2e`) performs real installs with npm, pnpm, Yarn classic, Yarn Berry and Bun. It needs network access and is not part of `pnpm check` or of CI.
- CI (`.github/workflows/ci.yml`) runs `pnpm build` then `pnpm check` on Ubuntu, Windows and macOS with Node 22 and 26.

### Releases

Versions and changelogs are managed with changesets, one version per package (independent versioning). All libraries are published as public packages. The first release (`0.1.0` for every package) has not been published yet.

### Error Handling and Bug Reporting

DXG uses a structured error hierarchy (`@dxgjs/errors`) with typed error classes that carry recovery hints, documentation URLs, and recovery actions. All DXG errors inherit from `DXGError`.

#### Error Classification

- **Expected errors (user errors):** DXGError subclasses with `expected: true` (default). These represent known failure conditions like invalid input, missing configuration, or doctor-detected issues. They don't trigger bug reports.
- **Unexpected errors (potential bugs):** Regular `Error` instances, unknown errors, or DXGError with `expected: false`. These may indicate bugs in DXG.

#### Automatic Bug Reporting

When an unexpected error occurs in `dxg add` or `dxg doctor`, the CLI:

1. Formats the error with `formatError()` for user-friendly console output
2. Builds a GitHub issue URL via `getBugReportUrl()` with:
   - **Title:** Error code and message (truncated to 100 chars)
   - **Logs:** Formatted error message + stack trace (anonymized, home directory → `~`)
   - **Environment:** `@dxgjs/cli` version, Node.js version, OS/arch, package manager
3. Displays the bug report link in the console (dimmed and underlined)
4. Does **not** auto-open the browser — user decides whether to report

The URL is constructed as a pure function (testable, no side effects), truncated to ~7000 characters to stay within GitHub's URL limits, and pre-fills the [bug report template](https://github.com/dxgjs/dxg/issues/new?template=bug_report.yml).

#### Documentation URLs

Error documentation URLs currently point to Prisma ORM v7 docs (`https://www.prisma.io/docs/orm/v7/...`). When a `dxg.dev` documentation site exists, these will migrate to `dxg.dev/errors/*` URLs. See `ERROR_DOCS_URLS` in `@dxgjs/errors`.

### Known environment constraints

- **Yarn Berry on Node 24.15.0.** An upstream Node.js bug ([yarnpkg/berry#7065](https://github.com/yarnpkg/berry/issues/7065)) causes `EBADF` errors. Use Node 22 or 26, as the CI matrix does.
- **TLS certificate mismatches** on `registry.npmjs.org` and `registry.yarnpkg.com` happen on some runners. The CI workflow points npm at `https://registry.npmmirror.com` as a workaround. Make sure `npm config get registry` returns the official registry before publishing.
- **`better-sqlite3` on Windows** needs the Visual Studio C++ build tools when no prebuilt binary matches.
