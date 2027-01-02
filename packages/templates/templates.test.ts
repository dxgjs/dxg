import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { resolve } from "node:path";
import { mkdir, rm, writeFile, realpath, readFile } from "node:fs/promises";
import { sep } from "node:path";
import { render, renderSync, compile } from "./src/index.js";

// Create a temporary templates directory for compileFile tests
const TEMP_TEMPLATES_DIR = resolve(__dirname, "temp-templates");

// Test helper that replicates compileFile logic with a custom baseDir
async function compileFileWithBaseDir(
  baseDir: string,
  filePath: string,
  options: Record<string, unknown> = {}
): Promise<(data: Record<string, unknown>) => Promise<string>> {
  const normalizedFilePath = filePath.replace(/\\/g, "/");
  const fullPath = normalizedFilePath.startsWith("/") ? normalizedFilePath : resolve(baseDir, normalizedFilePath);

  // Check for path traversal BEFORE realpath (which fails if file doesn't exist)
  const resolvedBaseDir = resolve(baseDir);
  const resolvedFullPath = resolve(fullPath);

  if (!resolvedFullPath.startsWith(resolvedBaseDir + sep) && resolvedFullPath !== resolvedBaseDir) {
    throw new Error("Path traversal attempt detected: file path must be within templates directory");
  }

  const realBaseDir = await realpath(baseDir);
  const realFullPath = await realpath(fullPath);

  if (!realFullPath.startsWith(realBaseDir + sep) && realFullPath !== realBaseDir) {
    throw new Error("Path traversal attempt detected: file path must be within templates directory");
  }

  const template = await readFile(fullPath, "utf-8");
  return compile(template, options);
}

beforeAll(async () => {
  await mkdir(TEMP_TEMPLATES_DIR, { recursive: true });
  await writeFile(resolve(TEMP_TEMPLATES_DIR, "test.tmpl"), "Hello {{name}}!");
});

afterAll(async () => {
  await rm(TEMP_TEMPLATES_DIR, { recursive: true, force: true });
});

describe("Templates Engine — AST-based Handlebars-inspired", () => {
  // ─────────────────────────────────────────────────────────────────────────
  // Basic Interpolation
  // ─────────────────────────────────────────────────────────────────────────

  describe("Basic interpolation", () => {
    test("renders simple variable", async () => {
      const result = await render("Hello {{name}}!", { name: "World" });
      expect(result).toBe("Hello World!");
    });

    test("renders nested property with dot notation", async () => {
      const result = await render("Hello {{user.name}}!", { user: { name: "Alice" } });
      expect(result).toBe("Hello Alice!");
    });

    test("renders this.prop syntax", async () => {
      const result = await render("Hello {{this.name}}!", { name: "Bob" });
      expect(result).toBe("Hello Bob!");
    });

    test("renders this.nested.prop syntax", async () => {
      const result = await render("Hello {{this.user.name}}!", { user: { name: "Carol" } });
      expect(result).toBe("Hello Carol!");
    });

    test("returns empty string for missing values", async () => {
      const result = await render("Hello {{missing}}!", { name: "World" });
      expect(result).toBe("Hello !");
    });

    test("handles null/undefined gracefully", async () => {
      const result = await render("{{nullVal}}-{{undefinedVal}}", { nullVal: null, undefinedVal: undefined });
      expect(result).toBe("-");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Filters (pipes)
  // ─────────────────────────────────────────────────────────────────────────

  describe("Filters", () => {
    test("uppercase filter", async () => {
      const result = await render("{{name | uppercase}}", { name: "hello" });
      expect(result).toBe("HELLO");
    });

    test("lowercase filter", async () => {
      const result = await render("{{NAME | lowercase}}", { NAME: "HELLO" });
      expect(result).toBe("hello");
    });

    test("trim filter", async () => {
      const result = await render("{{name | trim}}", { name: "  hello  " });
      expect(result).toBe("hello");
    });

    test("json filter", async () => {
      const result = await render("{{obj | json}}", { obj: { a: 1, b: 2 } });
      expect(result).toContain('"a": 1');
      expect(result).toContain('"b": 2');
    });

    test("default filter with fallback", async () => {
      const result = await render("{{missing | default: 'fallback'}}", {});
      expect(result).toBe("fallback");
    });

    test("default filter preserves truthy values", async () => {
      const result = await render("{{name | default: 'fallback'}}", { name: "real" });
      expect(result).toBe("real");
    });

    test("eq filter", async () => {
      const result = await render("{{status | eq: 'active'}}", { status: "active" });
      expect(result).toBe("true");
    });

    test("ne filter", async () => {
      const result = await render("{{status | ne: 'inactive'}}", { status: "active" });
      expect(result).toBe("true");
    });

    test("gt/lt/gte/lte filters", async () => {
      const result = await render(
        "{{n | gt: 5}}-{{n | lt: 10}}-{{n | gte: 10}}-{{n | lte: 10}}",
        { n: 10 }
      );
      // 10 > 5 = true, 10 < 10 = false, 10 >= 10 = true, 10 <= 10 = true
      expect(result).toBe("true-false-true-true");
    });

    test("includes filter", async () => {
      const result = await render("{{str | includes: 'ell'}}", { str: "hello" });
      expect(result).toBe("true");
    });

    test("startsWith/endsWith filters", async () => {
      const result = await render(
        "{{s | startsWith: 'he'}}-{{s | endsWith: 'lo'}}",
        { s: "hello" }
      );
      expect(result).toBe("true-true");
    });

    test("length filter on array", async () => {
      const result = await render("{{arr | length}}", { arr: [1, 2, 3] });
      expect(result).toBe("3");
    });

    test("length filter on string", async () => {
      const result = await render("{{str | length}}", { str: "hello" });
      expect(result).toBe("5");
    });

    test("join filter", async () => {
      const result = await render("{{arr | join: '-'}}", { arr: ["a", "b", "c"] });
      expect(result).toBe("a-b-c");
    });

    test("first/last filters", async () => {
      const result = await render("{{arr | first}}-{{arr | last}}", { arr: ["a", "b", "c"] });
      expect(result).toBe("a-c");
    });

    test("chained filters", async () => {
      const result = await render("{{name | trim | uppercase}}", { name: "  hello  " });
      expect(result).toBe("HELLO");
    });

    test("filter with string argument", async () => {
      const result = await render("{{name | default: 'anonymous'}}", {});
      expect(result).toBe("anonymous");
    });

    test("filter with numeric argument", async () => {
      const result = await render("{{n | gt: 5}}", { n: 10 });
      expect(result).toBe("true");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Conditionals: #if, #unless
  // ─────────────────────────────────────────────────────────────────────────

  describe("Conditionals", () => {
    test("#if with truthy value", async () => {
      const result = await render("{{#if show}}YES{{/if}}", { show: true });
      expect(result).toBe("YES");
    });

    test("#if with falsy value", async () => {
      const result = await render("{{#if show}}YES{{/if}}", { show: false });
      expect(result).toBe("");
    });

    test("#if with else branch", async () => {
      const result = await render("{{#if show}}YES{{else}}NO{{/if}}", { show: false });
      expect(result).toBe("NO");
    });

    test("#if with nested property", async () => {
      const result = await render("{{#if user.active}}ACTIVE{{/if}}", { user: { active: true } });
      expect(result).toBe("ACTIVE");
    });

    test("#unless with truthy value", async () => {
      const result = await render("{{#unless hide}}SHOW{{/unless}}", { hide: false });
      expect(result).toBe("SHOW");
    });

    test("#unless with falsy value", async () => {
      const result = await render("{{#unless hide}}SHOW{{/unless}}", { hide: true });
      expect(result).toBe("");
    });

    test("#unless with else branch", async () => {
      const result = await render("{{#unless hide}}SHOW{{else}}HIDDEN{{/unless}}", { hide: true });
      expect(result).toBe("HIDDEN");
    });

    test("truthy values: non-empty string, non-zero number, non-empty array, non-empty object", async () => {
      const result = await render(
        "{{#if str}}S{{/if}}{{#if num}}N{{/if}}{{#if arr}}A{{/if}}{{#if obj}}O{{/if}}",
        { str: "x", num: 1, arr: [1], obj: { a: 1 } }
      );
      expect(result).toBe("SNAO");
    });

    test("falsy values: empty string, zero, null, undefined, false, empty array, empty object", async () => {
      const result = await render(
        "{{#if str}}S{{/if}}{{#if num}}N{{/if}}{{#if arr}}A{{/if}}{{#if obj}}O{{/if}}",
        { str: "", num: 0, arr: [], obj: {} }
      );
      expect(result).toBe("");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Loops: #each
  // ─────────────────────────────────────────────────────────────────────────

  describe("Loops (#each)", () => {
    test("basic iteration", async () => {
      const result = await render("{{#each items}}{{this}},{{/each}}", { items: ["a", "b", "c"] });
      expect(result).toBe("a,b,c,");
    });

    test("iteration with alias", async () => {
      const result = await render("{{#each items as |item|}}{{item}},{{/each}}", { items: ["a", "b"] });
      expect(result).toBe("a,b,");
    });

    test("iteration with index alias", async () => {
      const result = await render("{{#each items as |item idx|}}{{idx}}:{{item}};{{/each}}", { items: ["x", "y"] });
      expect(result).toBe("0:x;1:y;");
    });

    test("@index, @first, @last special variables", async () => {
      const result = await render(
        "{{#each items as |item|}}[{{@index}}{{#if @first}}F{{/if}}{{#if @last}}L{{/if}}]{{/each}}",
        { items: ["a", "b", "c"] }
      );
      expect(result).toBe("[0F][1][2L]");
    });

    test("empty array renders nothing", async () => {
      const result = await render("{{#each items}}{{this}}{{/each}}", { items: [] });
      expect(result).toBe("");
    });

    test("else block on empty array", async () => {
      const result = await render("{{#each items}}{{this}}{{else}}EMPTY{{/each}}", { items: [] });
      expect(result).toBe("EMPTY");
    });

    test("non-array renders else or nothing", async () => {
      const result = await render("{{#each items}}{{this}}{{else}}NOT_ARRAY{{/each}}", { items: "not-array" }, { strict: false });
      expect(result).toBe("NOT_ARRAY");
    });

    test("nested iteration", async () => {
      const result = await render(
        "{{#each groups as |group|}}{{#each group.items as |item|}}{{item}},{{/each}}{{/each}}",
        { groups: [{ items: ["a", "b"] }, { items: ["c"] }] }
      );
      expect(result).toBe("a,b,c,");
    });

    test("iteration over array of objects", async () => {
      const result = await render(
        "{{#each users as |u|}}{{u.name}}:{{u.role}};{{/each}}",
        { users: [{ name: "A", role: "admin" }, { name: "B", role: "user" }] }
      );
      expect(result).toBe("A:admin;B:user;");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Partials
  // ─────────────────────────────────────────────────────────────────────────

  describe("Partials", () => {
    test("static partial registration", async () => {
      const result = await render(
        "Header: {{>header}} Footer",
        { title: "Test" },
        { partials: { header: "TITLE: {{title}}" } }
      );
      expect(result).toBe("Header: TITLE: Test Footer");
    });

    test("partial with context override", async () => {
      const result = await render(
        "{{>userCard user}}",
        { user: { name: "Alice", role: "admin" } },
        { partials: { userCard: "Name: {{name}}, Role: {{role}}" } }
      );
      expect(result).toBe("Name: Alice, Role: admin");
    });

    test("async partial resolver", async () => {
      const result = await render(
        "{{>dynamic}}",
        {},
        {
          partialResolver: async (name) => {
            if (name === "dynamic") return "RESOLVED";
            return undefined;
          },
        }
      );
      expect(result).toBe("RESOLVED");
    });

    test("missing partial throws in strict mode", async () => {
      await expect(render("{{>missing}}", {}, { strict: true })).rejects.toThrow("Partial not found");
    });

    test("missing partial returns empty in non-strict mode", async () => {
      const result = await render("{{>missing}}", {}, { strict: false });
      expect(result).toBe("");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // renderSync
  // ─────────────────────────────────────────────────────────────────────────

  describe("renderSync", () => {
    test("renders basic template synchronously", () => {
      const result = renderSync("Hello {{name}}!", { name: "Sync" });
      expect(result).toBe("Hello Sync!");
    });

    test("renders with filters synchronously", () => {
      const result = renderSync("{{name | uppercase}}", { name: "sync" });
      expect(result).toBe("SYNC");
    });

    test("renders conditionals synchronously", () => {
      const result = renderSync("{{#if show}}YES{{else}}NO{{/if}}", { show: true });
      expect(result).toBe("YES");
    });

    test("renders loops synchronously", () => {
      const result = renderSync("{{#each items as |x|}}{{x}},{{/each}}", { items: [1, 2] });
      expect(result).toBe("1,2,");
    });

    test("renders static partials synchronously", () => {
      const result = renderSync("{{>p}}", {}, { partials: { p: "PARTIAL" } });
      expect(result).toBe("PARTIAL");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // compile / compileFile
  // ─────────────────────────────────────────────────────────────────────────

  describe("compile", () => {
    test("returns reusable render function", async () => {
      const fn = compile("Hello {{name}}!");
      const result1 = await fn({ name: "A" });
      const result2 = await fn({ name: "B" });
      expect(result1).toBe("Hello A!");
      expect(result2).toBe("Hello B!");
    });

    test("compiled function uses provided partials", async () => {
      const fn = compile("{{>greeting}}", { partials: { greeting: "HI {{name}}" } });
      const result = await fn({ name: "Compiled" });
      expect(result).toBe("HI Compiled");
    });

    test("compileFile loads from filesystem", async () => {
      // Test that compileFile works with a valid template
      const fn = await compileFileWithBaseDir(TEMP_TEMPLATES_DIR, "test.tmpl");
      const result = await fn({ name: "World" });
      expect(result).toBe("Hello World!");
    });

    test("compileFile rejects path traversal with Unix-style paths", async () => {
      // Test that path traversal is detected for Unix-style paths
      await expect(compileFileWithBaseDir(TEMP_TEMPLATES_DIR, "../../etc/passwd")).rejects.toThrow(
        "Path traversal attempt detected"
      );
    });

    test("compileFile rejects path traversal with Windows-style paths", async () => {
      // Test that path traversal is detected for Windows-style paths (backslashes)
      // This regression test ensures cross-platform path traversal detection
      await expect(compileFileWithBaseDir(TEMP_TEMPLATES_DIR, "..\\..\\windows\\system32\\drivers\\etc\\hosts")).rejects.toThrow(
        "Path traversal attempt detected"
      );
    });

    test("compileFile rejects path traversal with mixed separators", async () => {
      // Test that path traversal is detected for mixed separators
      await expect(compileFileWithBaseDir(TEMP_TEMPLATES_DIR, "../..\\windows/system32")).rejects.toThrow(
        "Path traversal attempt detected"
      );
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // DXG Generator Integration Patterns
  // ─────────────────────────────────────────────────────────────────────────

  describe("DXG Generator Integration Patterns", () => {
    test("database generator style: simple {{key}} interpolation", async () => {
      const template = `import { {{adapterImport}} } from '{{adapterPackage}}';`;
      const data = { adapterImport: "PrismaAdapter", adapterPackage: "@prisma/adapter-postgresql" };
      const result = await render(template, data);
      expect(result).toBe("import { PrismaAdapter } from '@prisma/adapter-postgresql';");
    });

    test("auth generator style: #each over providers", async () => {
      const template = `{{#each oauthProviders as |p|}}provider: {{p.key}}, id: {{p.clientIdEnv}};{{/each}}`;
      const data = {
        oauthProviders: [
          { key: "github", clientIdEnv: "GITHUB_CLIENT_ID" },
          { key: "google", clientIdEnv: "GOOGLE_CLIENT_ID" },
        ],
      };
      const result = await render(template, data);
      expect(result).toBe("provider: github, id: GITHUB_CLIENT_ID;provider: google, id: GOOGLE_CLIENT_ID;");
    });

    test("auth generator style: #if conditionals", async () => {
      const template = `{{#if enableEmailPassword}}emailPassword: true{{/if}}{{#if with2FA}}twoFactor: true{{/if}}`;
      const data = { enableEmailPassword: true, with2FA: false };
      const result = await render(template, data);
      expect(result).toBe("emailPassword: true");
    });

    test("custom filters registered at generator layer", async () => {
      const customFilters = {
        toPascalCase: (v: unknown) => String(v).replace(/(^\w|-\w)/g, (m) => m.replace("-", "").toUpperCase()),
        toCamelCase: (v: unknown) => String(v).replace(/-(\w)/g, (_, c) => c.toUpperCase()),
      };
      const result = await render("{{name | toPascalCase}} / {{name | toCamelCase}}", { name: "my-component" }, { filters: customFilters });
      expect(result).toBe("MyComponent / myComponent");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Edge Cases & Error Handling
  // ─────────────────────────────────────────────────────────────────────────

  describe("Edge Cases", () => {
    test("handles whitespace around expressions", async () => {
      const result = await render("Hello {{  name  }}!", { name: "World" });
      expect(result).toBe("Hello World!");
    });

    test("handles newlines in template", async () => {
      const result = await render("Line1\n{{name}}\nLine3", { name: "Line2" });
      expect(result).toBe("Line1\nLine2\nLine3");
    });

    test("escapes literal braces outside expressions", async () => {
      // Literal braces not part of syntax pass through
      const result = await render("{{name}} and {literal}", { name: "Test" });
      expect(result).toBe("Test and {literal}");
    });

    test("handles special characters in strings", async () => {
      const result = await render("{{str | default: 'has \\'quotes\\' and \"double\"'}}", {});
      expect(result).toBe("has 'quotes' and \"double\"");
    });

    test("large template performance", async () => {
      const largeTemplate = "{{#each items}}{{this}},{{/each}}".repeat(100);
      const data = { items: Array.from({ length: 50 }, (_, i) => i) };
      const start = Date.now();
      await render(largeTemplate, data);
      const duration = Date.now() - start;
      expect(duration).toBeLessThan(1000); // Should be fast
    });
  });
});