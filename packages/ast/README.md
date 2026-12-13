# @dxgjs/ast

AST manipulation utilities powered by Magicast for preserving formatting, comments, and structure when modifying config files and source code.

> Internal package of the [DXG](https://github.com/dxgjs/dxg) monorepo. If you want to use DXG, install the CLI instead: `npx @dxgjs/cli`.

## Installation

```bash
npm i @dxgjs/ast
# or
pnpm add @dxgjs/ast
```

## Requirements

- Node.js >= 22.13
- ESM only

## Entry Points

- `@dxgjs/ast` — Main entry point (re-exports all)
- `@dxgjs/ast/json` — JSON/JS/TS config file manipulation (preserves formatting, comments, key order)
- `@dxgjs/ast/ts-injection` — TypeScript/JavaScript source injection helpers (imports, config files)

## Exports

### JSON & `.gitignore` (`@dxgjs/ast/json`)

```typescript
import { createAstHandle, addNpmScript, addNpmScripts, ensureGitignoreEntry, ensureGitignoreEntries } from "@dxgjs/ast/json";

// Create AST handle for a file (JSON, package.json, .gitignore, etc.)
const ast = await createAstHandle("package.json");

// Add npm script
addNpmScript(ast, "db:generate", "prisma generate");
addNpmScripts(ast, { "db:push": "prisma db push", "db:studio": "prisma studio" });

// Ensure .gitignore entry (additive, preserves existing)
ensureGitignoreEntry(ast, ".env");
ensureGitignoreEntries(ast, [".env", "node_modules"]);

// Write back (preserves formatting, comments, key order)
await ast.write();
```

### TypeScript/JavaScript Source Injection (`@dxgjs/ast/ts-injection`)

```typescript
import {
  ensureImport,
  ensureDefaultImport,
  ensureNamespaceImport,
  ensureExport,
  ensureDefaultExport,
  addPropertyToObject,
  removePropertyFromObject,
  findNode,
  findNodes,
  insertStatement,
  appendStatement,
  parseSourceFile,
  writeSourceFile,
} from "@dxgjs/ast/ts-injection";

const source = await parseSourceFile("lib/auth.ts");

// Ensure import exists
ensureImport(source, "better-auth", ["createAuth"]);           // import { createAuth } from "better-auth"
ensureDefaultImport(source, "better-auth", "createAuth");       // import createAuth from "better-auth"
ensureNamespaceImport(source, "better-auth", "auth");           // import * as auth from "better-auth"

// Ensure export
ensureExport(source, "User", "./user");                         // export { User } from "./user"
ensureDefaultExport(source, "createAuth", "./auth");            // export { default as createAuth } from "./auth"

// Modify object literals
addPropertyToObject(source, "config", "secret", '"my-secret"');
removePropertyFromObject(source, "config", "deprecatedOption");

// Find nodes
const importDecl = findNode(source, ts.SyntaxKind.ImportDeclaration);
const allImports = findNodes(source, ts.SyntaxKind.ImportDeclaration);

// Insert/append statements
insertStatement(source, 0, `import "dotenv/config";`);
appendStatement(source, `export const VERSION = "1.0.0";`);

// Write back
await writeSourceFile("lib/auth.ts", source);
```

## Usage in Generators & Doctor

```typescript
// In database generator - modify package.json
import { createAstHandle, addNpmScripts } from "@dxgjs/ast/json";

const ast = await createAstHandle("package.json");
addNpmScripts(ast, { "db:generate": "prisma generate", "db:push": "prisma db push" });
await ast.write();

// In doctor - check/modify Prisma schema
import { parseSourceFile, findNode, ensureImport } from "@dxgjs/ast/ts-injection";

const schema = await parseSourceFile("prisma/schema.prisma");
ensureImport(schema, "@prisma/adapter-pg", ["PrismaPg"]);
await writeSourceFile("prisma/schema.prisma", schema);
```

## Key Features

- **Preserves formatting** — Original indentation, line breaks, spacing
- **Preserves comments** — All comments stay in place
- **Preserves key order** — Object property order unchanged
- **Built on Magicast** — Reliable AST manipulation with TypeScript compiler API
- **JSON5 support** — Handles trailing commas, comments in JSON-like files

## Relationship to @dxgjs/terminal

`@dxgjs/ast` is a dependency of `@dxgjs/generators`, which uses `@dxgjs/terminal` for unified terminal rendering and interactive prompts. AST manipulation utilities are used by generators to modify configuration files (package.json, Prisma schema, etc.) while preserving formatting and comments.

## Links

- Repository: https://github.com/dxgjs/dxg
- Issues: https://github.com/dxgjs/dxg/issues

## License

MIT