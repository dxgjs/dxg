// packages/templates/src/index.ts
// AST-based template engine with Handlebars-inspired syntax
// Importers/callers: generators/auth/execute.ts (compileFile), generators/database/execute.ts (compileFile), generators/auth/auth-meta.ts (template path resolution)
// Affected API: render, renderSync, compile, compileFile, TemplateData, getGeneratorTemplateBasePath, resolveGeneratorTemplatePath
// Data schemas: TemplateData interface, EngineOptions, FilterFn, PartialFn, Node
// User instruction: Task 7 - Extract shared template path resolution

/**
 * @dxgjs/templates — AST-based template engine
 * Handlebars-inspired syntax with {{#each}}, {{#if}}, {{#unless}}, {{>partial}},
 * filters (|), and nested property access ({{this.prop}}).
 * No eval / new Function — safe for untrusted templates.
 */

import { readFile, realpath } from "node:fs/promises";
import { resolve, dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ─────────────────────────────────────────────────────────────────────────────
// Generator Template Path Resolution
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Determines if the current module is running in a bundled (dist) context.
 */
function isBundledContext(): boolean {
  return __dirname.endsWith(`${sep}dist`) || __dirname.endsWith("/dist");
}

/**
 * Returns the base path for a generator's templates directory.
 * Works in both source (development) and bundled (dist) contexts.
 *
 * @param generatorName - Name of the generator (e.g., "database", "auth")
 * @returns Absolute path to the generator's templates directory
 */
export function getGeneratorTemplateBasePath(generatorName: string): string {
  if (isBundledContext()) {
    // In bundle, templates are under generators/<generator-name>/templates/
    return join(__dirname, "generators", generatorName, "templates");
  }
  // In source, templates are under the generator's directory
  // We need to go up from packages/templates to the monorepo root, then down to generators
  const repoRoot = resolve(__dirname, "..", "..", "..");
  return join(repoRoot, "packages", "generators", "src", "generators", generatorName, "templates");
}

/**
 * Resolves a template file path for a specific generator.
 * Uses getGeneratorTemplateBasePath internally.
 *
 * @param generatorName - Name of the generator (e.g., "database", "auth")
 * @param templateName - Name of the template file (e.g., "schema.prisma.tmpl")
 * @returns Absolute path to the template file
 */
export function resolveGeneratorTemplatePath(
  generatorName: string,
  templateName: string
): string {
  const basePath = getGeneratorTemplateBasePath(generatorName);
  return join(basePath, templateName);
}

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

// Accept unknown for flexibility with generator data (Record<string, unknown>)
interface TemplateData {
  [key: string]: unknown;
}

interface FilterFn {
  (value: unknown, ...args: unknown[]): unknown;
}

interface PartialFn {
  (name: string, data: TemplateData): string | Promise<string>;
}

interface EngineOptions {
  filters?: Record<string, FilterFn>;
  partials?: Record<string, string>;
  partialResolver?: PartialFn;
  strict?: boolean;
}

type Node =
  | { type: "Text"; value: string }
  | { type: "Expression"; path: string; filters: FilterApplication[] }
  | { type: "If"; condition: string; consequent: Node[]; alternate: Node[] }
  | { type: "Unless"; condition: string; consequent: Node[]; alternate: Node[] }
  | { type: "Each"; iterable: string; alias: string; indexAlias?: string; body: Node[]; elseBody?: Node[] }
  | { type: "Partial"; name: string; context?: string };

interface FilterApplication {
  name: string;
  args: unknown[];
}

interface ParseResult {
  nodes: Node[];
  partials: Set<string>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Built-in filters
// ─────────────────────────────────────────────────────────────────────────────

const BUILTIN_FILTERS: Record<string, FilterFn> = {
  uppercase: (v: unknown) => String(v).toUpperCase(),
  lowercase: (v: unknown) => String(v).toLowerCase(),
  trim: (v: unknown) => String(v).trim(),
  json: (v: unknown) => JSON.stringify(v, null, 2),
  default: (v: unknown, fallback: unknown) => (v === undefined || v === null || v === "" ? fallback : v),
  eq: (v: unknown, expected: unknown) => v === expected,
  ne: (v: unknown, expected: unknown) => v !== expected,
  gt: (v: unknown, expected: unknown) => Number(v) > Number(expected),
  lt: (v: unknown, expected: unknown) => Number(v) < Number(expected),
  gte: (v: unknown, expected: unknown) => Number(v) >= Number(expected),
  lte: (v: unknown, expected: unknown) => Number(v) <= Number(expected),
  includes: (v: unknown, needle: unknown) => String(v).includes(String(needle)),
  startsWith: (v: unknown, prefix: unknown) => String(v).startsWith(String(prefix)),
  endsWith: (v: unknown, suffix: unknown) => String(v).endsWith(String(suffix)),
  length: (v: unknown) => (Array.isArray(v) ? v.length : String(v).length),
  join: (v: unknown, sep: unknown = ",") => (Array.isArray(v) ? v.join(String(sep)) : String(v)),
  first: (v: unknown) => (Array.isArray(v) && v.length > 0 ? v[0] : ""),
  last: (v: unknown) => (Array.isArray(v) && v.length > 0 ? v[v.length - 1] : ""),
};

// ─────────────────────────────────────────────────────────────────────────────
// Lexer / Tokenizer — State machine based
// ─────────────────────────────────────────────────────────────────────────────

type TokenType =
  | "TEXT"
  | "EXPR_OPEN"      // {{
  | "EXPR_CLOSE"     // }}
  | "BLOCK_OPEN"     // {{# or {{>
  | "BLOCK_CLOSE"    // {{/
  | "IDENT"
  | "STRING"
  | "NUMBER"
  | "PIPE"           // |
  | "COMMA"          // ,
  | "DOT"            // .
  | "AS"             // 'as' keyword
  | "ELSE"           // 'else' keyword
  | "ELSIF"          // 'elsif' keyword
  | "EOF";

interface Token {
  type: TokenType;
  value: string;
  start: number;
  end: number;
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let inExpression = false; // true when inside {{...}} or {{#...}} or {{>...}}

  const push = (type: TokenType, value: string, start: number) => {
    tokens.push({ type, value, start, end: i });
  };

  while (i < input.length) {
    // Check for template delimiters first (highest priority)
    if (!inExpression) {
      // Outside any expression: look for {{, {{#, {{>, {{/
      if (input.startsWith("{{/", i)) {
        push("BLOCK_CLOSE", "{{/", i);
        i += 3;
        inExpression = true;
        continue;
      }
      if (input.startsWith("{{#", i)) {
        push("BLOCK_OPEN", "{{#", i);
        i += 3;
        inExpression = true;
        continue;
      }
      if (input.startsWith("{{>", i)) {
        push("BLOCK_OPEN", "{{>", i);
        i += 3;
        inExpression = true;
        continue;
      }
      if (input.startsWith("{{", i)) {
        push("EXPR_OPEN", "{{", i);
        i += 2;
        inExpression = true;
        continue;
      }
    } else {
      // Inside expression: look for }}
      if (input.startsWith("}}", i)) {
        push("EXPR_CLOSE", "}}", i);
        i += 2;
        inExpression = false;
        continue;
      }
    }

    if (inExpression) {
      const ch = input[i];

      // Skip whitespace
      if (/\s/.test(ch)) {
        i++;
        continue;
      }

      // Operators / punctuation
      if (ch === "|") { push("PIPE", "|", i++); continue; }
      if (ch === ",") { push("COMMA", ",", i++); continue; }
      if (ch === ".") { push("DOT", ".", i++); continue; }

      // Keywords (must check before identifiers)
      if (input.startsWith("as ", i) || input.startsWith("as}", i) || input.startsWith("as|", i) || input.startsWith("as,", i)) {
        push("AS", "as", i);
        i += 2;
        continue;
      }
      if (input.startsWith("else", i)) {
        push("ELSE", "else", i);
        i += 4;
        continue;
      }
      if (input.startsWith("elsif", i)) {
        push("ELSIF", "elsif", i);
        i += 5;
        continue;
      }

      // Strings
      if (ch === '"' || ch === "'") {
        const quote = ch;
        const start = i++;
        let str = "";
        while (i < input.length && input[i] !== quote) {
          if (input[i] === "\\" && i + 1 < input.length) {
            str += input[i + 1];
            i += 2;
          } else {
            str += input[i++];
          }
        }
        if (i < input.length && input[i] === quote) i++;
        push("STRING", str, start);
        continue;
      }

      // Numbers
      if (/\d/.test(ch)) {
        const start = i;
        let num = "";
        while (i < input.length && /[\d.]/.test(input[i])) {
          num += input[i++];
        }
        push("NUMBER", num, start);
        continue;
      }

      // Identifiers (including paths like user.name)
      if (/[a-zA-Z_$@]/.test(ch)) {
        const start = i;
        let ident = "";
        while (i < input.length && /[a-zA-Z0-9_$.@]/.test(input[i])) {
          ident += input[i++];
        }
        push("IDENT", ident, start);
        continue;
      }

      // Unknown char inside expression - skip
      i++;
      continue;
    }

    // Outside expression: plain text
    const start = i;
    let text = "";
    while (i < input.length) {
      if (input.startsWith("{{", i)) break;
      text += input[i++];
    }
    push("TEXT", text, start);
  }

  push("EOF", "", i);
  return tokens;
}

// ─────────────────────────────────────────────────────────────────────────────
// Parser
// ─────────────────────────────────────────────────────────────────────────────

class Parser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  parse(): ParseResult {
    const nodes: Node[] = [];
    const partials = new Set<string>();

    while (!this.atEnd()) {
      nodes.push(this.parseNode(partials));
    }

    return { nodes, partials };
  }

  private atEnd(): boolean {
    return this.peek().type === "EOF";
  }

  private peek(offset = 0): Token {
    const idx = Math.min(this.pos + offset, this.tokens.length - 1);
    return this.tokens[idx];
  }

  private advance(): Token {
    return this.tokens[this.pos++];
  }

  private parseNode(partials: Set<string>): Node {
    const token = this.peek();

    if (token.type === "TEXT") {
      this.advance();
      return { type: "Text", value: token.value };
    }

    if (token.type === "EXPR_OPEN") {
      this.advance(); // consume {{
      const expr = this.parseExpression();
      this.consume("EXPR_CLOSE", "Expected }}");
      return { type: "Expression", ...expr };
    }

    if (token.type === "BLOCK_OPEN") {
      this.advance(); // consume {{# or {{>
      const prevToken = this.tokens[this.pos - 1];

      // Partial: {{>name}} or {{>name context}}
      if (prevToken.value === "{{>") {
        const nameToken = this.consume("IDENT", "Expected partial name");
        let context: string | undefined;
        // Optional context argument
        if (!this.atEnd() && this.peek().type === "IDENT") {
          context = this.advance().value;
        }
        this.consume("EXPR_CLOSE", "Expected }}");
        partials.add(nameToken.value);
        return { type: "Partial", name: nameToken.value, context };
      }

      // Block: {{#each}}, {{#if}}, {{#unless}}
      const keywordToken = this.consume("IDENT", "Expected block keyword");
      const keyword = keywordToken.value;

      if (keyword === "each") return this.parseEach(partials);
      if (keyword === "if") return this.parseIf(partials);
      if (keyword === "unless") return this.parseUnless(partials);

      throw new Error(`Unknown block keyword: ${keyword} at position ${keywordToken.start}`);
    }

    if (token.type === "BLOCK_CLOSE") {
      // This shouldn't happen in normal parsing (handled by block parsers)
      this.advance();
      return { type: "Text", value: "" };
    }

    // Fallback
    this.advance();
    return { type: "Text", value: token.value };
  }

  private parseExpression(): { path: string; filters: FilterApplication[] } {
    // Parse path (e.g., this.user.name or user.name)
    let path = "";
    while (!this.atEnd() && (this.peek().type === "IDENT" || this.peek().type === "DOT")) {
      const t = this.advance();
      if (t.type === "DOT") path += ".";
      else path += t.value;
    }

    // Parse filters: | filterName arg1, arg2 | filter2 ...
    const filters: FilterApplication[] = [];
    while (!this.atEnd() && this.peek().type === "PIPE") {
      this.advance(); // consume |
      const filterNameToken = this.consume("IDENT", "Expected filter name");
      const filterName = filterNameToken.value;

      const args: unknown[] = [];
      // First argument (no leading comma)
      if (!this.atEnd() && this.peek().type !== "PIPE" && this.peek().type !== "EXPR_CLOSE") {
        args.push(this.parseFilterArg());
      }
      // Additional arguments (comma-separated)
      while (!this.atEnd() && this.peek().type === "COMMA") {
        this.advance(); // consume ,
        args.push(this.parseFilterArg());
      }

      filters.push({ name: filterName, args });
    }

    return { path, filters };
  }

  private parseFilterArg(): unknown {
    const token = this.peek();
    if (token.type === "STRING") { this.advance(); return token.value; }
    if (token.type === "NUMBER") { this.advance(); return Number(token.value); }
    if (token.type === "IDENT") {
      this.advance();
      if (token.value === "true") return true;
      if (token.value === "false") return false;
      if (token.value === "null") return null;
      return token.value; // treat as string literal
    }
    return "";
  }

  private parseEach(partials: Set<string>): Node {
    // {{#each items as |item, index|}} or {{#each items as |item|}} or {{#each items}}
    const iterableToken = this.consume("IDENT", "Expected iterable expression");
    const iterable = iterableToken.value;

    let alias = "this";
    let indexAlias: string | undefined;

    if (!this.atEnd() && this.peek().type === "AS") {
      this.advance(); // consume "as"
      this.consume("PIPE", "Expected |");
      const aliasToken = this.consume("IDENT", "Expected alias");
      alias = aliasToken.value;

      // Optional index alias (comma or space separated)
      if (!this.atEnd() && (this.peek().type === "COMMA" || this.peek().type === "IDENT")) {
        if (this.peek().type === "COMMA") this.advance(); // consume ,
        const indexToken = this.consume("IDENT", "Expected index alias");
        indexAlias = indexToken.value;
      }
      this.consume("PIPE", "Expected |");
    }

    this.consume("EXPR_CLOSE", "Expected }}");

    const body: Node[] = [];
    const elseBody: Node[] = [];
    let inElse = false;

    while (!this.atEnd()) {
      const token = this.peek();
      if (token.type === "BLOCK_CLOSE") {
        this.advance(); // consume {{/
        const endKeyword = this.consume("IDENT", "Expected end keyword");
        if (endKeyword.value !== "each") {
          throw new Error(`Expected {{/each}}, got {{/${endKeyword.value}}`);
        }
        this.consume("EXPR_CLOSE", "Expected }}");
        break;
      }
      if (token.type === "EXPR_OPEN") {
        // Check for {{else}}
        const savedPos = this.pos;
        this.advance(); // consume {{
        if (this.peek().type === "ELSE") {
          this.advance(); // consume else
          this.consume("EXPR_CLOSE", "Expected }}");
          inElse = true;
          continue;
        }
        this.pos = savedPos;
      }
      const node = this.parseNode(partials);
      if (inElse) elseBody.push(node);
      else body.push(node);
    }

    return { type: "Each", iterable, alias, indexAlias, body, elseBody: elseBody.length > 0 ? elseBody : undefined };
  }

  private parseIf(partials: Set<string>): Node {
    const conditionToken = this.consume("IDENT", "Expected condition");
    const condition = conditionToken.value;
    this.consume("EXPR_CLOSE", "Expected }}");

    const consequent: Node[] = [];
    const alternate: Node[] = [];
    let inElse = false;

    while (!this.atEnd()) {
      const token = this.peek();
      if (token.type === "BLOCK_CLOSE") {
        this.advance(); // consume {{/
        const endKeyword = this.consume("IDENT", "Expected end keyword");
        if (endKeyword.value !== "if") {
          throw new Error(`Expected {{/if}}, got {{/${endKeyword.value}}`);
        }
        this.consume("EXPR_CLOSE", "Expected }}");
        break;
      }
      if (token.type === "EXPR_OPEN") {
        const savedPos = this.pos;
        this.advance(); // consume {{
        if (this.peek().type === "ELSE") {
          this.advance(); // consume else
          this.consume("EXPR_CLOSE", "Expected }}");
          inElse = true;
          continue;
        }
        if (this.peek().type === "ELSIF") {
          this.advance(); // consume elsif
          this.consume("IDENT", "Expected condition"); // condition parsed by recursive parseIf
          this.consume("EXPR_CLOSE", "Expected }}");
          const elsifNode = this.parseIf(partials);
          alternate.push(elsifNode);
          inElse = true;
          continue;
        }
        this.pos = savedPos;
      }
      const node = this.parseNode(partials);
      if (inElse) alternate.push(node);
      else consequent.push(node);
    }

    return { type: "If", condition, consequent, alternate };
  }

  private parseUnless(partials: Set<string>): Node {
    const conditionToken = this.consume("IDENT", "Expected condition");
    const condition = conditionToken.value;
    this.consume("EXPR_CLOSE", "Expected }}");

    const consequent: Node[] = [];
    const alternate: Node[] = [];
    let inElse = false;

    while (!this.atEnd()) {
      const token = this.peek();
      if (token.type === "BLOCK_CLOSE") {
        this.advance(); // consume {{/
        const endKeyword = this.consume("IDENT", "Expected end keyword");
        if (endKeyword.value !== "unless") {
          throw new Error(`Expected {{/unless}}, got {{/${endKeyword.value}}`);
        }
        this.consume("EXPR_CLOSE", "Expected }}");
        break;
      }
      if (token.type === "EXPR_OPEN") {
        const savedPos = this.pos;
        this.advance(); // consume {{
        if (this.peek().type === "ELSE") {
          this.advance(); // consume else
          this.consume("EXPR_CLOSE", "Expected }}");
          inElse = true;
          continue;
        }
        this.pos = savedPos;
      }
      const node = this.parseNode(partials);
      if (inElse) alternate.push(node);
      else consequent.push(node);
    }

    return { type: "Unless", condition, consequent, alternate };
  }

  private consume(type: TokenType, msg: string): Token {
    const token = this.peek();
    if (token.type !== type) {
      throw new Error(`${msg} at position ${token.start} (got ${token.type}: "${token.value}")`);
    }
    return this.advance();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Interpreter / Evaluator
// ─────────────────────────────────────────────────────────────────────────────

class Interpreter {
  private data: TemplateData;
  private filters: Record<string, FilterFn>;
  private partials: Record<string, string>;
  private partialResolver?: PartialFn;
  private strict: boolean;
  private partialCache = new Map<string, Node[]>();

  constructor(
    data: TemplateData,
    options: EngineOptions = {}
  ) {
    this.data = data;
    this.filters = { ...BUILTIN_FILTERS, ...options.filters };
    this.partials = options.partials || {};
    this.partialResolver = options.partialResolver;
    this.strict = options.strict ?? true;
  }

  async interpret(nodes: Node[], ctx?: TemplateData): Promise<string> {
    const context = ctx ?? this.data;
    let output = "";
    for (const node of nodes) {
      output += await this.evalNode(node, context);
    }
    return output;
  }

  private async evalNode(node: Node, ctx: TemplateData): Promise<string> {
    switch (node.type) {
      case "Text":
        return node.value;
      case "Expression":
        return this.evalExpression(node, ctx);
      case "If":
        return this.evalIf(node, ctx);
      case "Unless":
        return this.evalUnless(node, ctx);
      case "Each":
        return this.evalEach(node, ctx);
      case "Partial":
        return this.evalPartial(node, ctx);
      default:
        return "";
    }
  }

  private evalExpression(node: Node & { type: "Expression" }, ctx: TemplateData): string {
    let value = this.resolvePath(node.path, ctx);

    for (const filter of node.filters) {
      const fn = this.filters[filter.name];
      if (!fn) {
        if (this.strict) throw new Error(`Unknown filter: ${filter.name}`);
        continue;
      }
      try {
        value = fn(value, ...filter.args);
      } catch (e) {
        if (this.strict) throw e;
        value = "";
      }
    }

    return value === undefined || value === null ? "" : String(value);
  }

  private resolvePath(path: string, ctx: TemplateData): unknown {
    // "this" or "." returns the special 'this' binding if set, otherwise the whole context
    if (path === "this" || path === ".") {
      return Object.prototype.hasOwnProperty.call(ctx, "this") ? (ctx as Record<string, unknown>)["this"] : ctx;
    }

    const parts = path.replace(/^this\./, "").split(".");

    // Block dangerous property names that could lead to prototype pollution
    const DANGEROUS_PROPS = new Set(["__proto__", "constructor", "prototype"]);
    for (const part of parts) {
      if (DANGEROUS_PROPS.has(part)) {
        if (this.strict) {
          throw new Error(`Access to dangerous property '${part}' is blocked`);
        }
        return undefined;
      }
    }

    let current: unknown = ctx;

    for (const part of parts) {
      if (current === null || current === undefined) return undefined;
      if (typeof current === "object" && !Array.isArray(current)) {
        // Use Object.hasOwn to avoid prototype chain traversal
        if (!Object.hasOwn(current, part)) return undefined;
        current = (current as Record<string, unknown>)[part];
      } else if (Array.isArray(current)) {
        const idx = parseInt(part, 10);
        if (!isNaN(idx)) current = current[idx];
        else return undefined;
      } else {
        return undefined;
      }
    }
    return current;
  }

  private async evalIf(node: Node & { type: "If" }, ctx: TemplateData): Promise<string> {
    const condition = this.resolvePath(node.condition, ctx);
    const isTruthy = this.isTruthy(condition);
    const branch = isTruthy ? node.consequent : node.alternate;
    let output = "";
    for (const n of branch) output += await this.evalNode(n, ctx);
    return output;
  }

  private async evalUnless(node: Node & { type: "Unless" }, ctx: TemplateData): Promise<string> {
    const condition = this.resolvePath(node.condition, ctx);
    const isTruthy = this.isTruthy(condition);
    const branch = isTruthy ? node.alternate : node.consequent;
    let output = "";
    for (const n of branch) output += await this.evalNode(n, ctx);
    return output;
  }

  private isTruthy(value: unknown): boolean {
    if (value === undefined || value === null) return false;
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    if (typeof value === "string") return value !== "" && value !== "false";
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object") return Object.keys(value).length > 0;
    return true;
  }

  private async evalEach(node: Node & { type: "Each" }, ctx: TemplateData): Promise<string> {
    const iterable = this.resolvePath(node.iterable, ctx);

    if (!Array.isArray(iterable)) {
      if (this.strict) throw new Error(`#each expects an array, got ${typeof iterable}`);
      if (node.elseBody) {
        let output = "";
        for (const n of node.elseBody) output += await this.evalNode(n, ctx);
        return output;
      }
      return "";
    }

    if (iterable.length === 0) {
      if (node.elseBody) {
        let output = "";
        for (const n of node.elseBody) output += await this.evalNode(n, ctx);
        return output;
      }
      return "";
    }

    let output = "";
    for (let i = 0; i < iterable.length; i++) {
      const item = iterable[i];
      const childCtx: TemplateData = { ...ctx };
      // Set both alias and 'this' to the current item for {{this}} support
      childCtx[node.alias] = item;
      childCtx["this"] = item;
      if (node.indexAlias) childCtx[node.indexAlias] = i;
      childCtx["@index"] = i;
      childCtx["@first"] = i === 0;
      childCtx["@last"] = i === iterable.length - 1;

      for (const n of node.body) output += await this.evalNode(n, childCtx);
    }
    return output;
  }

  private async evalPartial(node: Node & { type: "Partial" }, ctx: TemplateData): Promise<string> {
    const partialName = node.name;
    let partialTemplate: string;

    if (this.partials[partialName]) {
      partialTemplate = this.partials[partialName];
    } else if (this.partialResolver) {
      const resolved = await this.partialResolver(partialName, ctx);
      if (resolved === undefined || resolved === null) {
        if (this.strict) throw new Error(`Partial not found: ${partialName}`);
        return "";
      }
      partialTemplate = resolved;
    } else {
      if (this.strict) throw new Error(`Partial not found: ${partialName}`);
      return "";
    }

    let ast = this.partialCache.get(partialName);
    if (!ast) {
      const tokens = tokenize(partialTemplate);
      const parser = new Parser(tokens);
      const result = parser.parse();
      ast = result.nodes;
      this.partialCache.set(partialName, ast);
    }

    let partialCtx = ctx;
    if (node.context) {
      const contextValue = this.resolvePath(node.context, ctx);
      if (contextValue && typeof contextValue === "object") {
        partialCtx = { ...ctx, ...(contextValue as TemplateData) };
      }
    }

    return this.interpret(ast, partialCtx);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Render a template string with data.
 * @param template - Template source (Handlebars-inspired syntax)
 * @param data - Data object for interpolation
 * @param options - Engine options (filters, partials, strict mode)
 * @returns Rendered string
 */
export async function render(
  template: string,
  data: TemplateData,
  options: EngineOptions = {}
): Promise<string> {
  const tokens = tokenize(template);
  const parser = new Parser(tokens);
  const { nodes } = parser.parse();

  const interpreter = new Interpreter(data, options);
  return interpreter.interpret(nodes);
}

/**
 * Synchronous render (throws if partials are async).
 * Use only when you know no async partials are needed.
 */
export function renderSync(
  template: string,
  data: TemplateData,
  options: EngineOptions = {}
): string {
  const tokens = tokenize(template);
  const parser = new Parser(tokens);
  const { nodes } = parser.parse();

  const interpreter = new Interpreter(data, { ...options, partialResolver: undefined });

  const syncInterpret = (ns: Node[], ctx: TemplateData): string => {
    let out = "";
    for (const node of ns) out += syncEvalNode(node, ctx);
    return out;
  };

  const syncEvalNode = (node: Node, ctx: TemplateData): string => {
    switch (node.type) {
      case "Text": return node.value;
      case "Expression": {
        let value = interpreter["resolvePath"](node.path, ctx);
        for (const filter of node.filters) {
          const fn = interpreter["filters"][filter.name];
          if (fn) value = fn(value, ...filter.args);
        }
        return value === undefined || value === null ? "" : String(value);
      }
      case "If": {
        const cond = interpreter["resolvePath"](node.condition, ctx);
        const truthy = interpreter["isTruthy"](cond);
        const branch = truthy ? node.consequent : node.alternate;
        return syncInterpret(branch, ctx);
      }
      case "Unless": {
        const cond = interpreter["resolvePath"](node.condition, ctx);
        const truthy = interpreter["isTruthy"](cond);
        const branch = truthy ? node.alternate : node.consequent;
        return syncInterpret(branch, ctx);
      }
      case "Each": {
        const iterable = interpreter["resolvePath"](node.iterable, ctx);
        if (!Array.isArray(iterable)) return node.elseBody ? syncInterpret(node.elseBody, ctx) : "";
        if (iterable.length === 0) return node.elseBody ? syncInterpret(node.elseBody, ctx) : "";
        let out = "";
        for (let i = 0; i < iterable.length; i++) {
          const childCtx = { ...ctx, [node.alias]: iterable[i], "this": iterable[i], "@index": i, "@first": i === 0, "@last": i === iterable.length - 1 };
          if (node.indexAlias) childCtx[node.indexAlias] = i;
          out += syncInterpret(node.body, childCtx);
        }
        return out;
      }
      case "Partial": {
        const name = node.name;
        const partialTmpl = interpreter["partials"][name];
        if (!partialTmpl) return "";
        let ast = interpreter["partialCache"].get(name);
        if (!ast) {
          const t = tokenize(partialTmpl);
          const p = new Parser(t);
          ast = p.parse().nodes;
          interpreter["partialCache"].set(name, ast);
        }
        let partialCtx = ctx;
        if (node.context) {
          const cv = interpreter["resolvePath"](node.context, ctx);
          if (cv && typeof cv === "object") partialCtx = { ...ctx, ...(cv as TemplateData) };
        }
        return syncInterpret(ast, partialCtx);
      }
    }
    return "";
  };

  return syncInterpret(nodes, data);
}

/**
 * Compile a template to a reusable render function.
 */
export function compile(
  template: string,
  options: EngineOptions = {}
): (data: TemplateData) => Promise<string> {
  const tokens = tokenize(template);
  const parser = new Parser(tokens);
  const { nodes, partials } = parser.parse();

  const partialTemplates: Record<string, string> = {};
  for (const p of partials) {
    if (options.partials?.[p]) partialTemplates[p] = options.partials[p];
  }

  return async (data: TemplateData) => {
    const interpreter = new Interpreter(data, {
      ...options,
      partials: { ...partialTemplates, ...options.partials },
    });
    return interpreter.interpret(nodes);
  };
}

/**
 * Load and compile a template from the filesystem.
 */
export async function compileFile(
  filePath: string,
  options: EngineOptions = {}
): Promise<(data: TemplateData) => Promise<string>> {
  // Prevent path traversal by resolving to real paths and validating they're within the templates directory
  const baseDir = resolve(__dirname, "..", "templates");
  const fullPath = filePath.startsWith("/") ? filePath : resolve(baseDir, filePath);

  const realBaseDir = await realpath(baseDir);
  const realFullPath = await realpath(fullPath);

  if (!realFullPath.startsWith(realBaseDir + sep) && realFullPath !== realBaseDir) {
    throw new Error("Path traversal attempt detected: file path must be within templates directory");
  }

  const template = await readFile(fullPath, "utf-8");
  return compile(template, options);
}

// ─────────────────────────────────────────────────────────────────────────────
// Re-export types for consumers
// ─────────────────────────────────────────────────────────────────────────────

export type { TemplateData, EngineOptions, FilterFn, PartialFn, Node };