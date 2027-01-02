## @dxgjs/templates

Minimal template rendering engine for DXG. Replaces `{{key}}` placeholders with values from a data object.

> Internal package of the [DXG](https://github.com/dxgjs/dxg) monorepo. If you want to use DXG, install the CLI instead: `npx @dxgjs/cli`.

### Installation

```bash
npm i @dxgjs/templates
# or
pnpm add @dxgjs/templates
```

### Requirements

- Node.js >= 22.18
- ESM only

### Exports

#### `render(template, data)`

Replaces `{{key}}` placeholders with values from `data`.

```typescript
import { render } from '@dxgjs/templates';

const template = 'Hello {{name}}! Your provider is {{provider}}.';
const data = { name: 'DXG', provider: 'PostgreSQL' };

const result = render(template, data);
// "Hello DXG! Your provider is PostgreSQL."
```

#### Behavior

- **Missing keys are left unchanged** — `{{unknown}}` stays as `{{unknown}}`
- **No helpers, partials, or conditionals** — Intentionally minimal
- **No escaping** — Values are inserted as-is (caller handles escaping if needed)
- **Keys are case-sensitive** — `{{Name}}` ≠ `{{name}}`

#### Usage in Generators

```typescript
import { render } from '@dxgjs/templates';

const template = await fs.readFile('templates/prisma.ts.hbs', 'utf-8');
const output = render(template, {
  helperPath: 'lib/prisma.ts',
  generatorOutput: 'lib/generated/prisma',
});

await fs.writeFile('lib/prisma.ts', output);
```

### Relationship to @dxgjs/terminal

`@dxgjs/templates` is a dependency of `@dxgjs/generators`, which uses `@dxgjs/terminal` for unified terminal rendering and interactive prompts. The template engine is used by generators to render template files during code generation.

### Links

- Repository: https://github.com/dxgjs/dxg
- Issues: https://github.com/dxgjs/dxg/issues

### License

MIT
