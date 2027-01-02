## @dxgjs/prompts

Interactive prompt system for DXG, built on `@clack/prompts` with DXG styling.

> Internal package of the [DXG](https://github.com/dxgjs/dxg) monorepo. If you want to use DXG, install the CLI instead: `npx @dxgjs/cli`.

### Installation

```bash
npm i @dxgjs/prompts
# or
pnpm add @dxgjs/prompts
```

### Requirements

- Node.js >= 22.18
- ESM only

### Exports

#### `prompt(questions)`

Main function to ask a list of questions. Supports:

- `input` — text input
- `confirm` — yes/no
- `select` — single selection
- `multiselect` — multiple selections
- `text` — alias for `input`

```typescript
import { prompt, type PromptQuestion } from '@dxgjs/prompts';

const answers = await prompt<Record<string, unknown>>([
  { type: 'input', name: 'name', message: 'Project name?' },
  { type: 'confirm', name: 'proceed', message: 'Continue?', initialValue: true },
  {
    type: 'select',
    name: 'provider',
    message: 'Provider?',
    choices: [{ name: 'PostgreSQL', value: 'postgresql' }],
  },
  {
    type: 'multiselect',
    name: 'features',
    message: 'Features?',
    choices: [
      { name: 'Auth', value: 'auth' },
      { name: 'Database', value: 'db' },
    ],
  },
]);
```

#### `PromptQuestion` type

The `PromptQuestion` interface defines the shape of each question passed to `prompt()`:

```typescript
interface PromptQuestion {
  type: 'input' | 'confirm' | 'select' | 'multiselect' | 'text';
  name: string;
  message: string;
  default?: unknown; // Legacy: default value (function or static)
  initialValue?: unknown; // Preferred: initial value (function or static)
  choices?: Array<{ name: string; value: string; hint?: string }>;
  validate?: (input: unknown) => boolean | string;
}
```

| Property       | Required               | Description                                                    |
| -------------- | ---------------------- | -------------------------------------------------------------- |
| `type`         | Yes                    | One of: `input`, `confirm`, `select`, `multiselect`, `text`    |
| `name`         | Yes                    | Key used in the returned answers object                        |
| `message`      | Yes                    | Prompt message shown to user                                   |
| `default`      | No                     | Legacy default value (function or static)                      |
| `initialValue` | No                     | Preferred initial value (function or static)                   |
| `choices`      | For select/multiselect | Array of `{ name, value, hint? }` objects                      |
| `validate`     | No                     | Validation function returning `true`, error string, or `false` |

#### `spinner(options?)`

Progress spinner (headless-safe: uses Clack spinner on TTY, plain text on non-TTY).

```typescript
import { spinner } from '@dxgjs/prompts';

const s = spinner({ message: 'Installing...' });
s.start();
// ... do work ...
s.stop('Done!');
```

#### Re-exported from `@clack/prompts`

- `text` — single-line text input
- `confirm` — yes/no confirmation
- `select` — single select from options
- `multiselect` — multiple select from options
- `intro` — print intro banner
- `outro` — print outro message
- `note` — print note box
- `cancel` — cancellation token
- `isCancel` — check if error is cancellation

### Multiselect Support

The `multiselect` type allows selecting multiple options:

```typescript
const { features } = await prompt([
  {
    type: 'multiselect',
    name: 'features',
    message: 'Which features to enable?',
    choices: [
      { name: 'Authentication', value: 'auth', hint: 'Better Auth' },
      { name: 'Database', value: 'db', hint: 'Prisma ORM' },
      { name: 'Email', value: 'email', hint: 'React Email' },
    ],
    // initialValue can be an array for pre-selection
  },
]);
// features is string[] e.g. ["auth", "db"]
```

### Integration with @dxgjs/terminal

Generators should use `UnifiedPrompts` from `@dxgjs/terminal` instead of calling `@dxgjs/prompts` directly. `UnifiedPrompts` provides:

- Backward compatibility for legacy prompt definitions (`default` → `initialValue`, `choices` → `options`)
- Non-interactive mode handling (returns `{}` in CI/non-TTY)
- Consistent cancellation handling
- Convenience methods (`confirm`, `select`, `multiselect`, `text`)

```typescript
// In generator code
import { UnifiedPrompts, type PromptDefinition, type GeneratorContext } from "@dxgjs/terminal";

const definitions: PromptDefinition[] = [
  { type: "multiselect", name: "oauth", message: "OAuth providers?", options: [...] },
];

const answers = await UnifiedPrompts.ask(definitions, ctx);
```

### Links

- Repository: https://github.com/dxgjs/dxg
- Issues: https://github.com/dxgjs/dxg/issues

### License

MIT
