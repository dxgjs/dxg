## @dxgjs/fs

Filesystem abstraction layer for DXG. Provides a consistent API for file operations, globbing, JSON handling, command execution, and package manager detection.

> Internal package of the [DXG](https://github.com/dxgjs/dxg) monorepo. If you want to use DXG, install the CLI instead: `npx @dxgjs/cli`.

### Installation

```bash
npm i @dxgjs/fs
# or
pnpm add @dxgjs/fs
```

### Requirements

- Node.js >= 22.18
- ESM only

### Entry Points

- `@dxgjs/fs` — Main filesystem abstraction
- `@dxgjs/fs/testing` — In-memory filesystem for tests (`createMemoryFS`)

### Exports

#### File Operations

```typescript
import {
  readFile,
  writeFile,
  appendFile,
  copyFile,
  mkdir,
  rm,
  readdir,
  stat,
  pathExists,
} from '@dxgjs/fs';

// Async
await writeFile('file.txt', 'content');
const content = await readFile('file.txt', 'utf-8');
await mkdir('dir', { recursive: true });
await rm('file.txt');
const entries = await readdir('.');

// Sync variants
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  readdirSync,
  statSync,
  pathExistsSync,
} from '@dxgjs/fs';
```

#### Path Utilities

```typescript
import { sep, join, dirname, relative, resolve } from '@dxgjs/fs';

join('a', 'b', 'c'); // "a/b/c" (POSIX) or "a\\b\\c" (Windows)
relative('/a/b', '/a/c'); // "../c"
resolve('..', 'file.txt'); // Absolute path
```

#### Globbing

```typescript
import { glob, globSync } from '@dxgjs/fs';

const files = await glob('**/*.ts');
const filesSync = globSync('**/*.ts');
```

#### JSON Helpers

```typescript
import { readJson, writeJson } from '@dxgjs/fs';

const pkg = await readJson<PackageJson>('package.json');
await writeJson('package.json', pkg, { spaces: 2 });
```

#### Package.json Script Management

```typescript
import { addPackageScripts } from '@dxgjs/fs';

const result = await addPackageScripts(
  packageJson,
  projectRoot,
  dryRun,
  force,
  fsUtils,
  scriptsToAdd
);
// result: { added: string[], skipped: string[], conflicts: string[] }
```

#### Command Execution

```typescript
import { executeCommand } from '@dxgjs/fs';

const result = await executeCommand('pnpm', ['add', 'prisma'], { timeout: 600_000 });
// result: { stdout, stderr, exitCode }
```

#### Package Manager Detection

```typescript
import { detectPackageManager, resolvePackageManagerCommand } from '@dxgjs/fs';

const pm = await detectPackageManager(); // "pnpm" | "npm" | "yarn" | "bun"

const { command, args } = resolvePackageManagerCommand('pnpm', 'add', ['prisma']);
// { command: "pnpm", args: ["add", "prisma"] }
```

#### Testing: In-Memory Filesystem

```typescript
import { createMemoryFS } from '@dxgjs/fs/testing';

const fs = createMemoryFS({
  'package.json': '{"name": "test"}',
  'src/index.ts': 'export const x = 1;',
});

// Use fs like the real one
await fs.writeFile('new.txt', 'hello');
const content = await fs.readFile('new.txt', 'utf-8');
const files = await fs.glob('**/*');
```

### Relationship to @dxgjs/terminal

`@dxgjs/fs` is a dependency of `@dxgjs/generators`, which uses `@dxgjs/terminal` for unified terminal rendering and interactive prompts. The filesystem abstraction is used by generators for file operations during code generation.

### Links

- Repository: https://github.com/dxgjs/dxg
- Issues: https://github.com/dxgjs/dxg/issues

### License

MIT
