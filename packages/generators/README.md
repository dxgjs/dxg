## @dxgjs/generators

Generator system for DXG.

> Internal package of the [DXG](https://github.com/dxgjs/dxg) monorepo. If you want to use DXG, install the CLI instead: `npx @dxgjs/cli`.

### Installation

```bash
npm i @dxgjs/generators
# or
pnpm add @dxgjs/generators
```

### Requirements

- Node.js >= 22.18
- ESM only

### Exports

#### `databaseGenerator`

The database generator that sets up Prisma ORM with your chosen provider (PostgreSQL, MySQL, SQLite, SQL Server, MongoDB, CockroachDB, Turso, PlanetScale, Neon, Supabase).

```typescript
import { databaseGenerator } from '@dxgjs/generators';
```

**Features:**

- Prisma ORM v7.10.1 with multiple provider support
- Idempotent operations with state detection (fresh runs, reconciliation, reruns)
- Interactive prompts for ORM, provider, DATABASE_URL, scripts, helper path
- Automatic `.env` reconciliation with placeholder detection
- `.gitignore` coverage for `.env` (additive, byte-preserving)
- Prisma initialization (`prisma init`), `prisma db push` (SQLite), `prisma generate`
- Package.json script injection (`db:push`, `db:generate`, `db:studio`, `db:seed`, `prisma:generate`)
- DXG-owned Prisma Client helper generation at configurable path
- Prisma agent skills opt-in (off by default)

#### `authGenerator`

The authentication generator that sets up Better Auth v1.6.28 with React Email in Next.js App Router.

```typescript
import { authGenerator } from '@dxgjs/generators';
```

**Features:**

- Better Auth v1.6.28 with email/password, social OAuth, 2FA, organizations, magic links, passkeys, admin
- React Email templates (verification, reset password, 2FA OTP, existing user signup)
- Next.js App Router pages & components ((auth) group: sign-in, sign-up, forgot-password, reset-password, verify-email, 2FA)
- Zod validation schemas for auth forms
- Middleware & route scanner (`lib/auth-routes.ts`, `lib/generate-routes.ts`, `proxy.ts`)
- Prisma schema merging (adds Better Auth models to existing schema)
- Email provider presets (Resend, SendGrid, Mailgun, Postmark, Nodemailer, Custom SMTP)
- Secure `.env` handling with placeholder secrets and `.gitignore` warnings
- Package.json script injection (`auth:generate`, `routes:generate`, `email:dev`, `email:test`, `update:blocklist`)
- Disposable email blocklist download (`scripts/update-blocklist.mjs`)
- AI agent skills/docs opt-in (off by default)

#### `Generator` Interface

Both generators implement the `Generator` interface defined in `src/types.ts`:

```typescript
import type { Generator, GeneratorContext, GeneratorPrompt } from '@dxgjs/generators';

interface Generator {
  name: string; // Generator identifier (e.g., "database", "auth")
  description: string; // Human-readable description
  prompts: GeneratorPrompt[]; // Clack prompt definitions
  run(answers: Record<string, unknown>, context: GeneratorContext): Promise<void>;
}
```

#### `GeneratorContext`

The `GeneratorContext` provides filesystem access, template rendering, project awareness, and optional dependency installation:

```typescript
import type { GeneratorContext } from '@dxgjs/generators';

interface GeneratorContext {
  /** Filesystem utilities from @dxgjs/fs */
  fs: {
    pathExists: (path: string) => Promise<boolean>;
    readFile: (path: string, options?: { encoding?: string }) => Promise<string | Buffer>;
    writeFile: (path: string, data: string | Buffer, encoding?: string) => Promise<void>;
    writeSecureFile: (path: string, data: string) => Promise<void>; // 0o600 permissions
    stat: (path: string) => Promise<fs.Stats>;
    mkdir: (path: string, options?: { recursive?: boolean }) => Promise<void>;
    readdir: (path: string) => Promise<string[]>;
    readJson: <T>(path: string) => Promise<T>;
    writeJson: (path: string, data: unknown, options?: { spaces?: number }) => Promise<void>;
    exists: (path: string) => Promise<boolean>;
    glob: (pattern: string, options?: { cwd?: string }) => Promise<string[]>;
  };
  /** Template renderer from @dxgjs/templates */
  templates: {
    render: (template: string, data: Record<string, unknown>) => string;
  };
  /** Project awareness from @dxgjs/workspace */
  awareness: {
    packageManager: string; // "pnpm" | "npm" | "yarn" | "bun"
    projectRoot: string; // Absolute path to project root
    packageJson: Record<string, unknown>; // Parsed package.json
    framework?: { name: string; detected: boolean; version?: string };
  };
  /** Run in dry-run mode (no filesystem changes) */
  dryRun?: boolean;
  /** Force overwrite conflicting files */
  force?: boolean;
  /** Run in non-interactive mode (no prompts) */
  nonInteractive?: boolean;
  /** Optional dependency installer seam */
  installer?: DependencyInstaller;
}
```

#### `GeneratorPrompt`

Prompt definitions for the `prompts` array:

```typescript
type PromptType = 'text' | 'confirm' | 'select' | 'multiselect';

interface GeneratorPrompt {
  type: PromptType;
  name: string;
  message: string;
  default?: string | (() => string) | boolean;
  initialValue?: unknown;
  choices?: Array<{ name: string; value: string; hint?: string }>;
  validate?: (input: unknown) => string | Error | undefined;
}
```

### Generator Execution Pattern

All generators follow the **validate → plan → execute → verify → summarize** pattern:

#### 1. Validate

Check prerequisites and project compatibility (e.g., `package.json` exists, Prisma schema detection).

#### 2. Plan

Collect answers (interactive via `UnifiedPrompts` or from CLI flags), compute what will change, build dependency plan, file plan, schema plan, env plan, script plan.

#### 3. Execute

Write files, update configs, install dependencies via the installer seam, run Prisma commands (`init`, `db push`, `generate`), download blocklists.

#### 4. Verify

Check that expected files exist, Prisma Client was generated, native bindings are present, placeholder secrets replaced.

#### 5. Summarize

Render operation summary, next steps, and outro via `TerminalRenderer.renderCompleteFlow()`.

### TerminalRenderer & UnifiedPrompts

Generators use `@dxgjs/terminal` for consistent UX:

#### TerminalRenderer

Used in the `summarize` phase to render the complete output flow:

```typescript
import {
  TerminalRenderer,
  type OperationSummaryData,
  type NextStepsData,
  type OutroData,
} from '@dxgjs/terminal';

// Build structured data objects
const summary: OperationSummaryData = {
  title: 'Database Setup',
  detected: 'postgresql',
  prismaSetup: 'Prisma postgresql',
  requested: 'postgresql',
  created: ['prisma/schema.prisma', '.env'],
  updated: ['package.json'],
  schemaAction: 'created',
  envAction: 'created',
  scriptsAdded: ['db:push', 'db:generate', 'db:studio', 'db:seed'],
  commandsRun: [
    '$ pnpm add prisma@7.10.1 @prisma/client@7.10.1',
    '$ prisma init --datasource-provider postgresql --no-skills',
  ],
  skipped: [],
  conflicts: [],
  errors: [],
  warnings: [],
  dryRun: false,
  packageManager: 'pnpm',
  generatorType: 'database',
};

const nextSteps: NextStepsData = {
  steps: [
    {
      number: 1,
      title: 'Configure your connection',
      instruction: 'Edit .env and set DATABASE_URL...',
    },
    { number: 2, title: 'Generate client', command: 'pnpm db:generate' },
  ],
  tips: ['Tip: Use pooled URL for Neon/Supabase'],
};

const outro: OutroData = {
  success: true,
  dryRun: false,
  providerName: 'PostgreSQL',
  adapterName: '@prisma/adapter-pg',
  clientPath: 'lib/prisma.ts',
  customMessage:
    'Database setup complete! Provider: PostgreSQL | Adapter: @prisma/adapter-pg | Client: lib/prisma.ts',
};

// Render complete flow (summary → next steps → outro)
TerminalRenderer.renderCompleteFlow(summary, nextSteps, outro);
```

**Output sections:**

- **Operation Summary** — Box-drawing table with detected/requested providers, created/updated/skipped files, schema/env actions, scripts added, commands run
- **Next Steps** — Numbered actionable steps with commands or env var lines (cyan), plus tips
- **Outro** — Success/failure message with provider, adapter, client path

#### UnifiedPrompts

Single entry point for all interactive prompting:

```typescript
import { UnifiedPrompts, type PromptDefinition } from '@dxgjs/terminal';

// Batch prompting (recommended)
const definitions: PromptDefinition[] = [
  { type: 'text', name: 'name', message: 'Project name:', required: true },
  {
    type: 'select',
    name: 'provider',
    message: 'Provider:',
    options: [
      { label: 'PostgreSQL', value: 'postgresql' },
      { label: 'MySQL', value: 'mysql' },
    ],
  },
  { type: 'confirm', name: 'advanced', message: 'Advanced options?', initialValue: false },
];

const answers = await UnifiedPrompts.ask(definitions, ctx);
// In non-interactive mode: returns {}
// On cancel: throws Clack's cancel symbol

// Convenience methods
const enabled = await UnifiedPrompts.confirm('Enable feature?', true);
const provider = await UnifiedPrompts.select(
  'Database:',
  [
    { label: 'PostgreSQL', value: 'postgresql' },
    { label: 'MySQL', value: 'mysql' },
  ],
  'postgresql'
);
const features = await UnifiedPrompts.multiselect(
  'Features:',
  [
    { label: 'Auth', value: 'auth' },
    { label: 'Database', value: 'database' },
  ],
  ['database']
);
const name = await UnifiedPrompts.text('Project name:', 'my-app', 'default-app');
```

**Non-interactive mode:** `UnifiedPrompts.ask()` returns `{}` when:

- `ctx.nonInteractive === true`
- `process.stdout.isTTY === false`
- `process.env.CI` is set

Generators should provide defaults for non-interactive runs.

**Cancellation:** All prompt methods throw Clack's cancel symbol on Ctrl+C/ESC. The CLI catches this and exits gracefully.

### Error Handling

Use `@dxgjs/errors` hierarchy for structured errors:

```typescript
import {
  ValidationError,
  ProviderUnsupportedError,
  BuildBlockedError,
  TemplateMissingError,
  InstallerFailureError,
  SpawnError,
} from '@dxgjs/errors';

// Expected errors (handled gracefully)
throw new ValidationError('Invalid helper path');
throw new ProviderUnsupportedError('mongo', ['postgresql', 'mysql']);

// Unexpected errors (bubble up, trigger bug report URL)
```

### Writing a New Generator

See the [Generator Authoring Guide](../architecture/GENERATOR-AUTHORING.md) for complete instructions.

#### Quick Start

1. Create package in `packages/generators/src/generators/<name>/`
2. Export `Generator` interface implementation
3. Use `TerminalRenderer.renderCompleteFlow()` for output
4. Use `UnifiedPrompts.ask()` for interactive prompts
5. Follow validate → plan → execute → verify → summarize pattern
6. Register in CLI (`apps/cli/src/commands/`)

#### Reference Implementations

- **Database Generator**: `packages/generators/src/generators/database/index.ts`
  - Prisma ORM with multiple providers
  - Idempotent operations with state detection
  - Uses `schemaAction: "created" | "merged" | "skipped"`

- **Auth Generator**: `packages/generators/src/generators/auth/index.ts`
  - Better Auth v1.6.28 with React Email
  - Schema merging with `schemaAction: "merged"`
  - Shows both auth and Prisma setup in detected section

Both generators follow the pattern: **validate → plan → execute → verify → summarize**

### Links

- Repository: <https://github.com/dxgjs/dxg>
- Issues: <https://github.com/dxgjs/dxg/issues>
- Generator Authoring Guide: [../architecture/GENERATOR-AUTHORING.md](../architecture/GENERATOR-AUTHORING.md)

### License

MIT
