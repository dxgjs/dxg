## @dxgjs/terminal

Unified terminal output rendering and structured prompting for DXG generators.

> Internal package of the [DXG](https://github.com/dxgjs/dxg) monorepo. If you want to use DXG, install the CLI instead: `npx @dxgjs/cli`.

### Installation

```bash
npm i @dxgjs/terminal
# or
pnpm add @dxgjs/terminal
```

### Requirements

- Node.js >= 22.18
- ESM only (`"type": "module"` in package.json)

### Exports

#### `TerminalRenderer`

Static class for rendering beautiful terminal output with box-drawing characters. Used by generators in the **summarize** phase to display:

- **Operation Summary** — What was detected, requested, created, updated, schema/env actions, scripts added, commands run
- **Next Steps** — Numbered actionable steps with commands and instructions
- **Outro** — Final success message with provider/adapter/client details

```typescript
import {
  TerminalRenderer,
  type OperationSummaryData,
  type NextStepsData,
  type OutroData,
} from '@dxgjs/terminal';

// Render complete flow (summary → next steps → outro)
TerminalRenderer.renderCompleteFlow(summary, nextSteps, outro);

// Or render individual sections
TerminalRenderer.renderOperationSummary(summary);
TerminalRenderer.renderNextSteps(nextSteps);
TerminalRenderer.renderOutro(outro);

// Pure formatting methods for testability
const summaryLines = TerminalRenderer.formatOperationSummary(summary);
const nextStepLines = TerminalRenderer.formatNextSteps(nextSteps);
const outroMessage = TerminalRenderer.formatOutro(outro);
```

#### `UnifiedPrompts`

Static class for structured prompting with backward compatibility for legacy prompt definitions.

```typescript
import { UnifiedPrompts, type GeneratorContext, type PromptDefinition } from '@dxgjs/terminal';

// Batch prompting (main method used by generators)
const answers = await UnifiedPrompts.ask(definitions, ctx);

// Convenience methods
const confirmed = await UnifiedPrompts.confirm('Continue?', true);
const selected = await UnifiedPrompts.select('Choose:', [{ label: 'A', value: 'a' }], 'a');
const multiSelected = await UnifiedPrompts.multiselect(
  'Choose:',
  [{ label: 'A', value: 'a' }],
  ['a']
);
const textInput = await UnifiedPrompts.text('Enter:', 'placeholder', 'default');
```

#### Types

```typescript
// TerminalRenderer types
type OperationSummaryData = {
  title: string;
  detected: string;
  prismaSetup?: string;
  requested: string | string[];
  created: string[];
  updated: string[];
  schemaAction: 'created' | 'merged' | 'skipped';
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
  generatorType?: 'database' | 'auth';
};

type NextStep = {
  number: number;
  title: string;
  command?: string;
  envLine?: string;
  envLines?: string[];
  instruction?: string;
};

type NextStepsData = {
  steps: NextStep[];
  tips: string[];
  docsUrl?: string;
};

type OutroData = {
  success: boolean;
  dryRun: boolean;
  providerName: string;
  adapterName?: string;
  clientPath?: string;
  customMessage?: string;
};

// UnifiedPrompts types
type PromptDefinition = {
  type: 'confirm' | 'select' | 'multiselect' | 'text';
  name: string;
  message: string;
  initialValue?: unknown;
  options?: Array<{ value: string; label: string; hint?: string }>;
  required?: boolean;
  validate?: (value: string | undefined) => string | Error | undefined;
};

type GeneratorContext = {
  nonInteractive?: boolean;
  dryRun?: boolean;
  force?: boolean;
  awareness: {
    packageManager: string;
    framework?: { name: string; detected: boolean; version?: string };
  };
  fs?: Record<string, unknown>;
};
```

### Backward Compatibility

`UnifiedPrompts.ask()` handles legacy prompt definitions that use:

- `default` instead of `initialValue`
- `choices` (array of `{name, value, hint}`) instead of `options` (array of `{label, value, hint}`)

Both old and new formats work seamlessly.

### Usage in Generators

Generators use `TerminalRenderer` and `UnifiedPrompts` from `@dxgjs/terminal`:

```typescript
import { TerminalRenderer, UnifiedPrompts, type OperationSummaryData, type NextStepsData, type OutroData, type PromptDefinition, type GeneratorContext } from "@dxgjs/terminal";

// In generator's summarize phase
const summary: OperationSummaryData = { ... };
const nextSteps: NextStepsData = { ... };
const outro: OutroData = { ... };
TerminalRenderer.renderCompleteFlow(summary, nextSteps, outro);

// In generator's plan phase
const definitions: PromptDefinition[] = [
  { type: "select", name: "provider", message: "Database provider?", options: [...] },
  { type: "confirm", name: "addSeed", message: "Add seed script?", initialValue: false },
];
const answers = await UnifiedPrompts.ask(definitions, ctx);
```

### Generator Authoring Guide

For complete documentation on writing generators using `@dxgjs/terminal`, see the [Generator Authoring Guide](../docs/architecture/GENERATOR-AUTHORING.md). It covers:

- Generator structure and lifecycle (`validate → plan → execute → verify → summarize`)
- Prompting with `UnifiedPrompts` (batch and convenience methods)
- Non-interactive mode handling
- Cancellation handling
- TerminalRenderer output sections (Operation Summary, Next Steps, Outro)
- Data types reference
- Best practices
- Migration from old API
- Reference implementations (Database and Auth generators)

### Formatters

Utility functions for consistent terminal formatting:

```typescript
import {
  formatCommand,
  formatEnvLine,
  formatStepNumber,
  formatTip,
  formatDocsLink,
} from '@dxgjs/terminal';

formatCommand('pnpm', 'db:push'); // "$ pnpm db:push"
formatEnvLine('DATABASE_URL', '...'); // cyan "DATABASE_URL=..."
formatStepNumber(1); // bold "1."
formatTip('Tip: use pooled URL'); // dim "Tip: use pooled URL"
formatDocsLink('https://...'); // dim "Docs: https://..."
```

### Links

- Repository: https://github.com/dxgjs/dxg
- Issues: https://github.com/dxgjs/dxg/issues
- Generator Authoring Guide: <https://github.com/dxgjs/dxg/tree/main/docs/architecture/GENERATOR-AUTHORING.md>

### License

MIT
