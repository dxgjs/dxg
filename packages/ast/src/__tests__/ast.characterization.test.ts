import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';

// Import AST modules
import {
  createAstHandle,
  addNpmScript,
  addNpmScripts,
  ensureGitignoreEntry,
  ensureGitignoreEntries,
} from '../json';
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
} from '../ts-injection';

// Access global mock from setup file (unused in this test file)

// Test fixtures for JSON manipulation
interface JsonOperation {
  op: 'addNpmScript';
  args: [string, string];
}

const jsonFixtures: Array<{
  id: string;
  name: string;
  initialContent: string;
  operations: JsonOperation[];
}> = [
  {
    id: 'empty-package-json',
    name: 'Empty package.json',
    initialContent: '{\n}\n',
    operations: [
      { op: 'addNpmScript', args: ['dev', 'next dev'] },
      { op: 'addNpmScript', args: ['build', 'next build'] },
    ],
  },
  {
    id: 'package-json-with-scripts',
    name: 'package.json with existing scripts',
    initialContent: `{
  "name": "test",
  "scripts": {
    "test": "vitest"
  }
}
`,
    operations: [{ op: 'addNpmScript', args: ['dev', 'next dev'] }],
  },
  {
    id: 'package-json-with-dependencies',
    name: 'package.json with dependencies',
    initialContent: `{
  "name": "test",
  "dependencies": {
    "react": "^18.0.0"
  },
  "devDependencies": {
    "typescript": "^5.0.0"
  }
}
`,
    operations: [{ op: 'addNpmScript', args: ['lint', 'eslint .'] }],
  },
];

// Test fixtures for TS/JS injection
type TsOperation =
  | { op: 'ensureImport'; args: [string, string] }
  | { op: 'ensureDefaultImport'; args: [string, string] }
  | { op: 'ensureNamespaceImport'; args: [string, string] }
  | { op: 'ensureExport'; args: [string, string] }
  | { op: 'ensureDefaultExport'; args: [string] }
  | {
      op: 'addPropertyToObject';
      args: [string[], string, { type: string; value: string | number }];
    }
  | { op: 'removePropertyFromObject'; args: [string[], string] }
  | { op: 'findNode'; args: [string] }
  | { op: 'findNodes'; args: [string] }
  | { op: 'insertStatement'; args: [string, number] }
  | { op: 'appendStatement'; args: [string] };

const tsFixtures: Array<{
  id: string;
  name: string;
  initialContent: string;
  operations: TsOperation[];
}> = [
  {
    id: 'simple-ts-file',
    name: 'Simple TypeScript file',
    initialContent: `import { foo } from "bar";

export function hello() {
  return "world";
}
`,
    operations: [
      { op: 'ensureImport', args: ['baz', 'qux'] },
      { op: 'ensureDefaultImport', args: ['defaultExport', 'module'] },
    ],
  },
  {
    id: 'ts-file-with-class',
    name: 'TypeScript file with class',
    initialContent: `export class MyClass {
  method() {
    return 42;
  }
}
`,
    operations: [
      {
        op: 'addPropertyToObject',
        args: [['MyClass'], 'newProp', { type: 'StringLiteral', value: 'value' }],
      },
      {
        op: 'insertStatement',
        args: ['const x = 1;', 0],
      },
    ],
  },
];

// Normalize snapshots for deterministic comparison
function normalizeSnapshot(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') {
    return obj
      .replace(/\\/g, '/')
      .replace(/[A-Za-z]:\\/g, '')
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, '<TIMESTAMP>')
      .replace(/[\d.]+ms/g, '<DURATION>ms')
      .replace(/\d+/g, '<NUM>');
  }
  if (Array.isArray(obj)) {
    return obj.map(normalizeSnapshot);
  }
  if (typeof obj === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      result[key] = normalizeSnapshot(value);
    }
    return result;
  }
  return obj;
}

describe('AST - JSON Manipulation Characterization', () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dxg-ast-char-'));
    process.chdir(tempDir);
    vi.clearAllMocks();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  for (const fixture of jsonFixtures) {
    describe(fixture.name, () => {
      let testFile: string;

      beforeEach(async () => {
        testFile = path.join(tempDir, 'package.json');
        await fs.writeFile(testFile, fixture.initialContent, 'utf-8');
      });

      it('should create AST handle correctly', async () => {
        const handle = await createAstHandle(testFile);
        expect(handle).toBeDefined();
        expect(handle.ast).toBeDefined();
        expect(typeof handle.write).toBe('function');
        expect(typeof handle.modify).toBe('function');
      });

      it('should apply operations correctly', async () => {
        // Use production API: addNpmScript(name, command, cwd?)
        for (const operation of fixture.operations) {
          if (operation.op === 'addNpmScript') {
            await addNpmScript(operation.args[0], operation.args[1], tempDir);
          }
        }

        const finalContent = await fs.readFile(testFile, 'utf-8');
        const normalized = normalizeSnapshot(finalContent);
        expect(normalized).toMatchSnapshot(`json-${fixture.id}-final`);
      });

      it('should be idempotent on re-run', async () => {
        // First run
        for (const operation of fixture.operations) {
          if (operation.op === 'addNpmScript') {
            await addNpmScript(operation.args[0], operation.args[1], tempDir);
          }
        }

        // Second run (should not change content)
        for (const operation of fixture.operations) {
          if (operation.op === 'addNpmScript') {
            await addNpmScript(operation.args[0], operation.args[1], tempDir);
          }
        }

        const finalContent = await fs.readFile(testFile, 'utf-8');
        const normalized = normalizeSnapshot(finalContent);
        expect(normalized).toMatchSnapshot(`json-${fixture.id}-idempotent`);
      });
    });
  }

  describe('addNpmScripts', () => {
    it('should add multiple scripts at once', async () => {
      const testFile = path.join(tempDir, 'package.json');
      await fs.writeFile(testFile, '{\n}\n', 'utf-8');

      await addNpmScripts(
        {
          dev: 'next dev',
          build: 'next build',
          start: 'next start',
        },
        tempDir as any
      );

      const finalContent = await fs.readFile(testFile, 'utf-8');
      const normalized = normalizeSnapshot(finalContent);
      expect(normalized).toMatchSnapshot('json-addNpmScripts');
    });

    it('should not overwrite existing scripts', async () => {
      const testFile = path.join(tempDir, 'package.json');
      await fs.writeFile(
        testFile,
        `{
  "scripts": {
    "existing": "echo hello"
  }
}
`,
        'utf-8'
      );

      await addNpmScripts(
        {
          existing: 'should not overwrite',
          new: 'new script',
        },
        tempDir as any
      );

      const finalContent = await fs.readFile(testFile, 'utf-8');
      expect(finalContent).toContain('"existing": "echo hello"');
      expect(finalContent).toContain('"new": "new script"');
    });
  });

  describe('ensureGitignoreEntry', () => {
    it('should add entry to .gitignore', async () => {
      const gitignoreFile = path.join(tempDir, '.gitignore');
      await fs.writeFile(gitignoreFile, '# Gitignore\nnode_modules\n', 'utf-8');

      await ensureGitignoreEntry('.env', undefined, tempDir);

      const finalContent = await fs.readFile(gitignoreFile, 'utf-8');
      expect(finalContent).toContain('.env');
    });

    it('should not duplicate entries', async () => {
      const gitignoreFile = path.join(tempDir, '.gitignore');
      await fs.writeFile(gitignoreFile, '.env\nnode_modules\n', 'utf-8');

      await ensureGitignoreEntry('.env', undefined, tempDir);

      const finalContent = await fs.readFile(gitignoreFile, 'utf-8');
      const lines = finalContent.split('\n').filter(l => l.trim() === '.env');
      expect(lines).toHaveLength(1);
    });
  });

  describe('ensureGitignoreEntries', () => {
    it('should add multiple entries', async () => {
      const gitignoreFile = path.join(tempDir, '.gitignore');
      await fs.writeFile(gitignoreFile, '# Gitignore\n', 'utf-8');

      await ensureGitignoreEntries(['.env', '.env.local', '*.log'], tempDir as any);

      const finalContent = await fs.readFile(gitignoreFile, 'utf-8');
      expect(finalContent).toContain('.env');
      expect(finalContent).toContain('.env.local');
      expect(finalContent).toContain('*.log');
    });
  });
});

describe('AST - TS/JS Injection Characterization', () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dxg-ast-ts-char-'));
    process.chdir(tempDir);
    vi.clearAllMocks();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  for (const fixture of tsFixtures) {
    describe(fixture.name, () => {
      let testFile: string;

      beforeEach(async () => {
        testFile = path.join(tempDir, 'test.ts');
        await fs.writeFile(testFile, fixture.initialContent, 'utf-8');
      });

      it('should parse source file correctly', async () => {
        const sourceFile = await parseSourceFile(testFile, tempDir);
        expect(sourceFile).toBeDefined();
        // Magicast ProxifiedModule doesn't have getFilePath(), just verify it's a valid module
        expect(typeof sourceFile).toBe('object');
      });

      it('should apply operations correctly', async () => {
        const sourceFile = await parseSourceFile(testFile, tempDir);

        for (const operation of fixture.operations) {
          switch (operation.op) {
            case 'ensureImport': {
              const args = operation.args as [string, string];
              ensureImport(sourceFile, args[0], args[1]);
              break;
            }
            case 'ensureDefaultImport': {
              const args = operation.args as [string, string];
              ensureDefaultImport(sourceFile, args[0], args[1]);
              break;
            }
            case 'ensureNamespaceImport': {
              const args = operation.args as [string, string];
              ensureNamespaceImport(sourceFile, args[0], args[1]);
              break;
            }
            case 'ensureExport': {
              const args = operation.args as [string, string];
              ensureExport(sourceFile, args[0], args[1]);
              break;
            }
            case 'ensureDefaultExport': {
              const args = operation.args as [string];
              ensureDefaultExport(sourceFile, args[0]);
              break;
            }
            case 'addPropertyToObject': {
              const args = operation.args as [
                string[],
                string,
                { type: string; value: string | number },
              ];
              addPropertyToObject(sourceFile, args[0], args[1], args[2]);
              break;
            }
            case 'removePropertyFromObject': {
              const args = operation.args as [string[], string];
              removePropertyFromObject(sourceFile, args[0], args[1]);
              break;
            }
            case 'findNode': {
              const args = operation.args as [string];
              findNode(sourceFile, args[0]);
              break;
            }
            case 'findNodes': {
              const args = operation.args as [string];
              findNodes(sourceFile, args[0]);
              break;
            }
            case 'insertStatement': {
              const args = operation.args as [string, number];
              insertStatement(sourceFile, args[0], args[1]);
              break;
            }
            case 'appendStatement': {
              const args = operation.args as [string];
              appendStatement(sourceFile, args[0]);
              break;
            }
          }
        }

        await writeSourceFile(sourceFile, testFile, tempDir);

        const finalContent = await fs.readFile(testFile, 'utf-8');
        const normalized = normalizeSnapshot(finalContent);
        expect(normalized).toMatchSnapshot(`ts-${fixture.id}-final`);
      });

      it('should be idempotent on re-run', async () => {
        // First run
        let sourceFile = await parseSourceFile(testFile, tempDir);
        for (const operation of fixture.operations) {
          if (operation.op === 'ensureImport') {
            ensureImport(sourceFile, operation.args[0], operation.args[1]);
          }
        }
        await writeSourceFile(sourceFile, testFile, tempDir);

        // Second run
        sourceFile = await parseSourceFile(testFile, tempDir);
        for (const operation of fixture.operations) {
          if (operation.op === 'ensureImport') {
            ensureImport(sourceFile, operation.args[0], operation.args[1]);
          }
        }
        await writeSourceFile(sourceFile, testFile, tempDir);

        const finalContent = await fs.readFile(testFile, 'utf-8');
        const normalized = normalizeSnapshot(finalContent);
        expect(normalized).toMatchSnapshot(`ts-${fixture.id}-idempotent`);
      });
    });
  }

  describe('ensureImport variations', () => {
    it('should add named import', async () => {
      const testFile = path.join(tempDir, 'test.ts');
      await fs.writeFile(testFile, `export function foo() {}\n`, 'utf-8');

      const sourceFile = await parseSourceFile(testFile, tempDir);
      ensureImport(sourceFile, 'bar', 'baz');
      await writeSourceFile(sourceFile, testFile, tempDir);

      const finalContent = await fs.readFile(testFile, 'utf-8');
      expect(finalContent).toContain('import { bar } from "baz"');
    });

    it('should add default import', async () => {
      const testFile = path.join(tempDir, 'test.ts');
      await fs.writeFile(testFile, `export function foo() {}\n`, 'utf-8');

      const sourceFile = await parseSourceFile(testFile, tempDir);
      ensureDefaultImport(sourceFile, 'bar', 'baz');
      await writeSourceFile(sourceFile, testFile, tempDir);

      const finalContent = await fs.readFile(testFile, 'utf-8');
      expect(finalContent).toContain('import bar from "baz"');
    });

    it('should add namespace import', async () => {
      const testFile = path.join(tempDir, 'test.ts');
      await fs.writeFile(testFile, `export function foo() {}\n`, 'utf-8');

      const sourceFile = await parseSourceFile(testFile, tempDir);
      ensureNamespaceImport(sourceFile, 'bar', 'baz');
      await writeSourceFile(sourceFile, testFile, tempDir);

      const finalContent = await fs.readFile(testFile, 'utf-8');
      expect(finalContent).toContain('import * as bar from "baz"');
    });
  });

  describe('ensureExport variations', () => {
    it('should add named export', async () => {
      const testFile = path.join(tempDir, 'test.ts');
      await fs.writeFile(testFile, `import { foo } from "bar";\n`, 'utf-8');

      const sourceFile = await parseSourceFile(testFile, tempDir);
      ensureExport(sourceFile, 'foo', 'bar');
      await writeSourceFile(sourceFile, testFile, tempDir);

      const finalContent = await fs.readFile(testFile, 'utf-8');
      expect(finalContent).toContain('export { foo } from "bar"');
    });

    it('should add default export', async () => {
      const testFile = path.join(tempDir, 'test.ts');
      await fs.writeFile(testFile, `const foo = () => {};\n`, 'utf-8');

      const sourceFile = await parseSourceFile(testFile, tempDir);
      ensureDefaultExport(sourceFile, 'foo');
      await writeSourceFile(sourceFile, testFile, tempDir);

      const finalContent = await fs.readFile(testFile, 'utf-8');
      expect(finalContent).toContain('export default foo');
    });
  });

  describe('findNode and findNodes', () => {
    it('should find nodes by kind', async () => {
      const testFile = path.join(tempDir, 'test.ts');
      await fs.writeFile(
        testFile,
        `import { foo } from "bar";
import { baz } from "qux";
export function hello() {}
`,
        'utf-8'
      );

      const sourceFile = await parseSourceFile(testFile, tempDir);
      const importDecls = findNodes(sourceFile, 'ImportDeclaration');
      expect(importDecls.length).toBe(2);

      const funcDecl = findNode(sourceFile, 'FunctionDeclaration');
      expect(funcDecl).toBeDefined();
    });
  });

  describe('insertStatement and appendStatement', () => {
    it('should insert statement after a node', async () => {
      const testFile = path.join(tempDir, 'test.ts');
      await fs.writeFile(testFile, `export function hello() {}\n`, 'utf-8');

      const sourceFile = await parseSourceFile(testFile, tempDir);
      // insertStatement takes (ast, statement, index) - insert at index 1 (after first statement)
      insertStatement(sourceFile, 'const x = 1;', 1);
      await writeSourceFile(sourceFile, testFile, tempDir);

      const finalContent = await fs.readFile(testFile, 'utf-8');
      expect(finalContent).toContain('const x = 1;');
    });

    it('should append statement to end of file', async () => {
      const testFile = path.join(tempDir, 'test.ts');
      await fs.writeFile(testFile, `export function hello() {}\n`, 'utf-8');

      const sourceFile = await parseSourceFile(testFile, tempDir);
      appendStatement(sourceFile, 'const y = 2;');
      await writeSourceFile(sourceFile, testFile, tempDir);

      const finalContent = await fs.readFile(testFile, 'utf-8');
      expect(finalContent.trimEnd()).toMatch(/const y = 2;$/);
    });
  });

  describe('addPropertyToObject and removePropertyFromObject', () => {
    it('should add property to object literal', async () => {
      const testFile = path.join(tempDir, 'test.ts');
      await fs.writeFile(testFile, `const config = { a: 1 };\n`, 'utf-8');

      const sourceFile = await parseSourceFile(testFile, tempDir);
      // Pass a proper Babel AST node for the value; objectPath must be an array
      addPropertyToObject(sourceFile, ['config'], 'b', {
        type: 'NumericLiteral',
        value: 2,
      });
      await writeSourceFile(sourceFile, testFile, tempDir);

      const finalContent = await fs.readFile(testFile, 'utf-8');
      expect(finalContent).toContain('b: 2');
    });

    it('should remove property from object literal', async () => {
      const testFile = path.join(tempDir, 'test.ts');
      await fs.writeFile(testFile, `const config = { a: 1, b: 2 };\n`, 'utf-8');

      const sourceFile = await parseSourceFile(testFile, tempDir);
      removePropertyFromObject(sourceFile, ['config'], 'b');
      await writeSourceFile(sourceFile, testFile, tempDir);

      const finalContent = await fs.readFile(testFile, 'utf-8');
      expect(finalContent).not.toContain('b: 2');
      expect(finalContent).toContain('a: 1');
    });
  });
});

describe('AST - Rerun Idempotence', () => {
  let originalCwd: string;
  let tempDir: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dxg-ast-idempotent-'));
    process.chdir(tempDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('should produce identical results on multiple JSON handle creations', async () => {
    const testFile = path.join(tempDir, 'package.json');
    await fs.writeFile(testFile, '{"scripts": {}}\n', 'utf-8');

    // Use production API
    await addNpmScript('test', 'vitest', tempDir);
    await addNpmScript('test', 'vitest', tempDir);
    await addNpmScript('test', 'vitest', tempDir);

    const content1 = await fs.readFile(testFile, 'utf-8');

    await addNpmScript('test', 'vitest', tempDir);
    await addNpmScript('test', 'vitest', tempDir);

    const content2 = await fs.readFile(testFile, 'utf-8');

    expect(normalizeSnapshot(content1)).toEqual(normalizeSnapshot(content2));
  });

  it('should produce identical results on multiple TS parse/write cycles', async () => {
    const testFile = path.join(tempDir, 'test.ts');
    await fs.writeFile(testFile, `export function foo() {}\n`, 'utf-8');

    let sourceFile = await parseSourceFile(testFile, tempDir);
    ensureImport(sourceFile, 'bar', 'baz');
    await writeSourceFile(sourceFile, testFile, tempDir);

    sourceFile = await parseSourceFile(testFile, tempDir);
    ensureImport(sourceFile, 'bar', 'baz');
    await writeSourceFile(sourceFile, testFile, tempDir);

    const content1 = await fs.readFile(testFile, 'utf-8');

    sourceFile = await parseSourceFile(testFile, tempDir);
    ensureImport(sourceFile, 'bar', 'baz');
    await writeSourceFile(sourceFile, testFile, tempDir);

    const content2 = await fs.readFile(testFile, 'utf-8');

    expect(normalizeSnapshot(content1)).toEqual(normalizeSnapshot(content2));
  });
});
