## Generator Authoring Guide

This guide explains how to write DXG generators using the `@dxgjs/terminal` package for consistent terminal output and prompting.

### Overview

DXG generators are registered in the CLI and receive a `GeneratorContext` with filesystem access, project awareness, and flags. They use `@dxgjs/terminal` for:

1. **Prompting** - `UnifiedPrompts` for interactive questions
2. **Output** - `TerminalRenderer` for summaries, next steps, and outros

**Importers/Callers**: This guide documents the API used by `@dxgjs/generators` (auth and database generators)
**Affected API**: Documents `TerminalRenderer`, `UnifiedPrompts`, `OperationSummaryData`, `NextStepsData`, `OutroData`, `GeneratorContext`, `PromptDefinition`, `NextStep` from `@dxgjs/terminal`
**Data Schemas**: All types listed above are documented in this guide

### Generator Structure

```typescript
import { Generator, GeneratorContext } from '@dxgjs/generators';
import {
  TerminalRenderer,
  UnifiedPrompts,
  type OperationSummaryData,
  type NextStepsData,
  type OutroData,
} from '@dxgjs/terminal';

export const myGenerator: Generator = {
  name: 'my-feature',
  description: 'Adds my feature to the project',
  prompts: [
    { type: 'text', name: 'option', message: 'Enter option:', required: true },
    { type: 'confirm', name: 'enable', message: 'Enable feature?', initialValue: true },
  ],
  run: async (answers, ctx) => {
    // 1. Do the work
    const result = await doWork(answers, ctx);

    // 2. Build summary data
    const summary: OperationSummaryData = {
      title: 'My Feature Setup',
      detected: 'none',
      requested: 'enabled',
      created: result.createdFiles,
      updated: result.updatedFiles,
      schemaAction: 'created',
      envAction: 'created',
      scriptsAdded: result.scriptsAdded,
      commandsRun: result.commandsRun,
      skipped: [],
      conflicts: [],
      errors: [],
      warnings: [],
      dryRun: ctx.dryRun ?? false,
      packageManager: ctx.awareness.packageManager,
      generatorType: 'database',
    };

    // 3. Build next steps
    const nextSteps: NextStepsData = {
      steps: [
        { number: 1, title: 'Configure', instruction: 'Edit config file...' },
        { number: 2, title: 'Run', command: 'pnpm my:command' },
      ],
      tips: ['Tip: ...', 'Docs: https://...'],
    };

    // 4. Build outro
    const outro: OutroData = {
      success: true,
      dryRun: ctx.dryRun ?? false,
      providerName: 'My Feature',
      adapterName: '@my/adapter',
      clientPath: 'lib/my-feature.ts',
      customMessage: 'My feature setup complete!',
    };

    // 5. Render complete flow
    TerminalRenderer.renderCompleteFlow(summary, nextSteps, outro);
  },
};
```

### Prompting with UnifiedPrompts

#### Batch Prompting (Recommended)

```typescript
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
```

#### Convenience Methods

```typescript
// Confirm
const enabled = await UnifiedPrompts.confirm('Enable feature?', true);

// Select
const provider = await UnifiedPrompts.select(
  'Database:',
  [
    { label: 'PostgreSQL', value: 'postgresql' },
    { label: 'MySQL', value: 'mysql' },
  ],
  'postgresql'
);

// Multi-select
const features = await UnifiedPrompts.multiselect(
  'Features:',
  [
    { label: 'Auth', value: 'auth' },
    { label: 'Database', value: 'database' },
  ],
  ['database']
);

// Text input
const name = await UnifiedPrompts.text('Project name:', 'my-app', 'default-app');
```

#### Non-Interactive Mode

`UnifiedPrompts.ask()` returns `{}` when:

- `ctx.nonInteractive === true`
- `process.stdout.isTTY === false`
- `process.env.CI` is set

Generators should provide defaults for non-interactive runs.

#### Cancellation

All prompt methods throw Clack's cancel symbol on cancellation. The CLI catches this and exits gracefully.

```typescript
try {
  const answers = await UnifiedPrompts.ask(definitions, ctx);
} catch (e) {
  if (isCancel(e)) {
    // User pressed Ctrl+C or ESC
    throw e; // Propagate to CLI
  }
  throw e; // Other errors
}
```

### TerminalRenderer Output

#### Operation Summary

```typescript
const summary: OperationSummaryData = {
  title: 'Database Setup',
  detected: 'postgresql', // "none" | "postgresql" | "mysql" | ...
  requested: 'postgresql', // what user asked for
  created: ['prisma/schema.prisma', '.env'],
  updated: ['package.json'],
  schemaAction: 'created', // "created" | "merged" | "skipped"
  envAction: 'created', // "created" | "appended" | "preserved" | "skipped"
  scriptsAdded: ['db:push', 'db:generate', 'db:studio', 'db:seed'],
  commandsRun: [
    '$ pnpm add prisma@7.10.1 @prisma/client@7.10.1',
    '$ prisma init --datasource-provider postgresql --no-skills',
  ],
  skipped: [], // files skipped (conflicts without --force)
  conflicts: [], // conflicting files
  errors: [], // error messages
  warnings: [], // warning messages
  dryRun: false, // ctx.dryRun
  packageManager: 'pnpm', // ctx.awareness.packageManager
  helperPath: 'lib/prisma.ts', // path to generated helper
  generatorType: 'database', // "database" | "auth" - controls which detections are shown
};
```

#### Next Steps

```typescript
const nextSteps: NextStepsData = {
  steps: [
    {
      number: 1,
      title: 'Configure your connection',
      instruction: 'Edit .env and set DATABASE_URL...',
      // OR use command for runnable steps:
      command: 'pnpm db:push',
      // OR use envLine/envLines for environment variable configuration:
      envLine: 'DATABASE_URL=postgresql://...',
      // OR multiple env lines:
      envLines: ['KEY1=value1', 'KEY2=value2'],
    },
    // Blank line required before next list item
    {
      number: 2,
      title: 'Generate client',
      command: 'pnpm db:generate',
    },
  ],
  tips: ['Tip: Use pooled URL for Neon/Supabase', 'Docs: https://www.prisma.io/docs/...'],
  docsUrl: 'https://example.com/docs', // optional
};
```

#### Outro

```typescript
const outro: OutroData = {
  success: true, // false for failures
  dryRun: false, // ctx.dryRun
  providerName: 'PostgreSQL', // human-readable provider name
  adapterName: '@prisma/adapter-pg', // Prisma adapter package (optional)
  clientPath: 'lib/prisma.ts', // path to generated client (optional)
  customMessage:
    'Database setup complete! Provider: PostgreSQL | Adapter: @prisma/adapter-pg | Client: lib/prisma.ts', // optional
};
```

#### Rendering

```typescript
// All at once (recommended)
TerminalRenderer.renderCompleteFlow(summary, nextSteps, outro);

// Or individually for custom flow
const summaryLines = TerminalRenderer.formatOperationSummary(summary);
const nextStepLines = TerminalRenderer.formatNextSteps(nextSteps);
const outroMessage = TerminalRenderer.formatOutro(outro);

// Print manually
console.log(summaryLines.join('\n'));
console.log(nextStepLines.join('\n'));
console.log(outroMessage);
```

### Data Types Reference

#### PromptDefinition

```typescript
type PromptType = 'text' | 'confirm' | 'select' | 'multiselect';

interface PromptDefinition {
  type: PromptType;
  name: string;
  message: string;
  required?: boolean;
  initialValue?: string | boolean | string[];
  options?: Array<{ label: string; value: string; hint?: string }>;
  validate?: (value: string | undefined) => string | Error | undefined;
  placeholder?: string;
}
```

#### OperationSummaryData

```typescript
interface OperationSummaryData {
  title: string;
  detected: string;
  /** Prisma setup status - shown for database generators */
  prismaSetup?: string;
  requested: string | string[];
  created: string[];
  updated: string[];
  schemaAction: 'created' | 'merged' | 'skipped';
  /** Models added/updated/preserved during schema merge (auth generator) */
  addedModels?: string[];
  updatedModels?: string[];
  preservedModels?: string[];
  envAction: 'created' | 'appended' | 'preserved' | 'skipped';
  scriptsAdded: string[];
  commandsRun: string[];
  skipped: string[];
  conflicts: string[];
  errors: string[];
  warnings: string[];
  dryRun: boolean;
  packageManager: string;
  helperPath?: string;
  /** Generator type: "database" | "auth" - controls which detections are shown in the summary */
  generatorType?: 'database' | 'auth';
}
```

#### NextStepsData

```typescript
interface NextStep {
  number: number;
  title: string;
  instruction?: string; // for manual steps
  command?: string; // for runnable commands
  envLine?: string; // single env var line (rendered in cyan)
  envLines?: string[]; // multiple env var lines (rendered in cyan)
}

interface NextStepsData {
  steps: NextStep[];
  tips: string[];
  docsUrl?: string; // optional docs link (rendered dimmed)
}
```

#### OutroData

```typescript
interface OutroData {
  success: boolean;
  dryRun: boolean;
  providerName: string;
  adapterName?: string;
  clientPath?: string;
  customMessage?: string;
}
```

#### GeneratorContext

```typescript
interface GeneratorContext {
  nonInteractive?: boolean;
  dryRun?: boolean;
  force?: boolean;
  awareness: {
    packageManager: string;
    framework?: { name: string; detected: boolean; version?: string };
  };
  // fs is not used by UnifiedPrompts or TerminalRenderer currently,
  // but included for forward compatibility. Use a permissive type
  // to avoid cross-package dependency issues.
  fs?: Record<string, unknown>;
  templates: { render(template: string, data: Record<string, unknown>): string };
  installer?: DependencyInstaller;
}
```

### Best Practices

1. **Always use TerminalRenderer** - Don't use `console.log` or `pc` directly
2. **Batch prompts with UnifiedPrompts.ask()** - Single call, better UX
3. **Handle non-interactive mode** - Provide sensible defaults
4. **Throw on cancel** - Don't catch and ignore cancellation
5. **Use dryRun** - Check `ctx.dryRun` before writing files
6. **Pure output data** - Build data objects, let TerminalRenderer format
7. **Structured errors** - Use `@dxgjs/errors` for failures

### Example: Complete Generators

See the following reference implementations:

- **Database Generator**: `@dxgjs/generators/src/generators/database/index.ts`
  - Uses Prisma ORM with multiple providers (PostgreSQL, MySQL, SQLite, etc.)
  - Implements idempotent operations with state detection
  - Uses `schemaAction: "created" | "merged" | "skipped"` for schema handling

- **Auth Generator**: `@dxgjs/generators/src/generators/auth/index.ts`
  - Uses Better Auth v1.6.28 with React Email
  - Implements schema merging with `schemaAction: "merged"` when existing schema exists
  - Shows both auth and Prisma setup in detected section

Both generators follow the pattern: `validate → plan → execute → verify → summarize`

### Migration from Old API

| Old                                    | New                                           |
| -------------------------------------- | --------------------------------------------- |
| `pc.cyan(...)`, `pc.green(...)`        | TerminalRenderer methods                      |
| `intro()`, `outro()`, `note()`         | UnifiedPrompts or TerminalRenderer            |
| `prompt()` with object                 | UnifiedPrompts.ask(definitions, ctx)          |
| `isCancel()` check                     | Thrown automatically                          |
| Manual string formatting               | Structured data + TerminalRenderer            |
| `schemaAction: "updated"`              | `schemaAction: "merged"` (for schema merging) |
| `envAction: "updated" \| "user-owned"` | `envAction: "appended" \| "preserved"`        |
