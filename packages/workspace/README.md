## @dxgjs/workspace

Workspace and project detection utilities for DXG. Detects framework, language, package manager, styling, capabilities, and more.

> Internal package of the [DXG](https://github.com/dxgjs/dxg) monorepo. If you want to use DXG, install the CLI instead: `npx @dxgjs/cli`.

### Installation

```bash
npm i @dxgjs/workspace
# or
pnpm add @dxgjs/workspace
```

### Requirements

- Node.js >= 22.18
- ESM only

### Exports

#### `detectWorkspace(root?)`

Detects the monorepo workspace structure.

```typescript
import { detectWorkspace } from '@dxgjs/workspace';

const { root, projects } = await detectWorkspace();
// root: "/path/to/monorepo"
// projects: [{ name: "pkg1", location: "packages/pkg1", workspaceDependencies: ["pkg2"] }]
```

#### `detectProjectAwareness(projectPath)`

Detects project-specific information for generators.

```typescript
import { detectProjectAwareness } from '@dxgjs/workspace';

const awareness = await detectProjectAwareness('/path/to/project');
// {
//   projectRoot: "/path/to/project",
//   workspaceRoot: "/path/to/monorepo",
//   framework: { name: "next-app", detected: true, version: "15.2.0" },
//   language: "typescript",
//   packageManager: "pnpm",
//   styling: { tailwind: true },
//   capabilities: { tests: true, linting: true, formatter: true, ci: false, docker: false },
//   packageJson: { ... }
// }
```

#### Framework Detection

Supported frameworks:

- `next-app` — Next.js App Router (primary target)
- `next-pages` — Next.js Pages Router
- `next` — Next.js (generic)
- `vite` — Vite + React
- `astro` — Astro
- `react-router` — React Router (Remix)
- `unknown` — Not detected

#### Language Detection

- `typescript` — TypeScript project (tsconfig.json exists)
- `javascript` — JavaScript project

#### Package Manager Detection

- `pnpm` — pnpm (pnpm-lock.yaml)
- `npm` — npm (package-lock.json)
- `yarn` — Yarn (yarn.lock)
- `bun` — Bun (bun.lockb)

#### Styling Detection

- Tailwind CSS (checks for tailwind.config.js, postcss.config.js, tailwindcss in dependencies)

#### Capabilities Detection

- `tests` — Vitest, Jest, Playwright, Cypress configs
- `linting` — ESLint config
- `formatter` — Prettier config
- `ci` — GitHub Actions, GitLab CI, etc.
- `docker` — Dockerfile

### Usage in Generators

```typescript
import { detectProjectAwareness } from '@dxgjs/workspace';

const awareness = await detectProjectAwareness(projectRoot);

if (awareness.framework.name !== 'next-app') {
  throw new ValidationError('DXG only supports Next.js App Router');
}

// Use awareness.packageManager for install commands
// Use awareness.styling.tailwind for CSS decisions
```

### Types

```typescript
type WorkspaceProject = {
  name: string;
  version?: string;
  location: string;
  workspaceDependencies: string[];
};

type WorkspaceResult = {
  root: string;
  projects: WorkspaceProject[];
};

type ProjectAwareness = {
  projectRoot: string;
  workspaceRoot: string;
  framework: { name: string; detected: boolean; version?: string };
  language: 'typescript' | 'javascript';
  packageManager: 'pnpm' | 'npm' | 'yarn' | 'bun';
  styling: { tailwind: boolean };
  capabilities: {
    tests: boolean;
    linting: boolean;
    formatter: boolean;
    ci: boolean;
    docker: boolean;
  };
  packageJson: Record<string, unknown>;
};
```

### Relationship to @dxgjs/terminal

`@dxgjs/workspace` is a dependency of `@dxgjs/generators`, which uses `@dxgjs/terminal` for unified terminal rendering and interactive prompts. Workspace detection is used by generators to understand the project structure before generating code.

### Links

- Repository: https://github.com/dxgjs/dxg
- Issues: https://github.com/dxgjs/dxg/issues

### License

MIT
