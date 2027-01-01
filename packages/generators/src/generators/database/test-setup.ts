/**
 * Shared test setup for database generator tests.
 * This file contains all the hoisted mocks, vi.mock factories, and common
 * utilities used across the split test files.
 */

import {
  vi,
  beforeAll,
  type Mock,
  type MockInstance,
} from "vitest";
import * as fs from "@dxgjs/fs";
import type { ReadFileOptions, WriteFileOptions, MkdirOptions } from "@dxgjs/fs";
import { render as realRender } from "@dxgjs/templates";
import { note as noteMock, outro as outroMock } from "@dxgjs/prompts";
import { getCliCommand } from "@antfu/ni";
import { createDependencyInstaller } from "../../install";
import type { Generator } from "../../types";
import type { FSInterface } from "../../types";
import { providerData as providerDataValue, planDatabase as planDatabaseFn, verifyDatabase as verifyDatabaseFn, executeDatabase as executeDatabaseFn } from "./index";

// The vi.mock replaces `fs` with our mock that includes `exists` (alias for `pathExists`).
// TypeScript doesn't know this, so we create a properly typed reference via unknown.
const fsMock = fs as unknown as FSInterface;

// All hoisted state in a single vi.hoisted() call to allow cross-references
const hoisted = vi.hoisted(() => {
  const fsMockStore = {
    _files: new Map<string, string>(),
    _directories: new Set<string>(),
  };

  let lastPrismaInitOutput: string | null = null;

  const defaultExecuteFake = async (command: string, args: string[]): Promise<{ all: string; stdout: string; stderr: string }> => {
    const specs = args.filter(
      (a: string) =>
        !["install", "add", "-D"].includes(a) && !a.startsWith("-"),
    );
    if (
      command === "npm-mock" &&
      (args[0] === "install" || args[0] === "add")
    ) {
      const isDev = args.includes("-D");
      const section = isDev ? "devDependencies" : "dependencies";
      const pkg = JSON.parse(fsMockStore._files.get("package.json") ?? "{}");
      pkg[section] = {
        ...(pkg[section] ?? {}),
        ...Object.fromEntries(specs.map((s: string) => [s, "latest"])),
      };
      fsMockStore._files.set("package.json", JSON.stringify(pkg));
      if (specs.some((s: string) => s.startsWith("better-sqlite3"))) {
        fsMockStore._files.set(
          "node_modules/better-sqlite3/build/Release/better_sqlite3.node",
          "<binary>",
        );
      }
      return { all: "added packages", stdout: "", stderr: "" };
    }
    if (command === "npx" && args[0] === "prisma@7" && args[1] === "init") {
      const outputIndex = args.indexOf("--output");
      if (outputIndex !== -1 && outputIndex + 1 < args.length) {
        lastPrismaInitOutput = args[outputIndex + 1];
      } else {
        lastPrismaInitOutput = "../lib/generated/prisma";
      }
      let provider = "postgresql";
      const providerIndex = args.indexOf("--datasource-provider");
      if (providerIndex !== -1 && args[providerIndex + 1]) {
        provider = args[providerIndex + 1];
      }
      const normalizedProvider = provider === "postgres" ? "postgresql" : provider;
      fsMockStore._files.set(
        "prisma/schema.prisma",
        `generator client {\n  provider = "prisma-client"\n  output = "${lastPrismaInitOutput}"\n}\ndatasource db {\n  provider = "${normalizedProvider}"\n}`,
      );
      fsMockStore._files.set(
        "prisma7.config.ts",
        'import { defineConfig } from "prisma/config";\nexport default defineConfig({\n  migrations: {\n    path: "prisma/migrations",\n  },\n});\n',
      );
      const dbUrl = normalizedProvider === "sqlite"
        ? 'DATABASE_URL="file:./dev.db"\n'
        : "DATABASE_URL=\n";
      fsMockStore._files.set(".env", dbUrl);
      return { all: "prisma init ok", stdout: "", stderr: "" };
    }
    if (args.some((a: string) => a === "generate" || a === "db:generate")) {
      let outputPathRelativeToProjectRoot = "lib/generated/prisma";
      const schemaContent = fsMockStore._files.get("prisma/schema.prisma");
      if (schemaContent) {
        const match = schemaContent.match(/output\s*=\s*"([^"]+)"/);
        if (match) {
          const relativeToPrismaDir = match[1];
          if (relativeToPrismaDir.startsWith("../")) {
            outputPathRelativeToProjectRoot = relativeToPrismaDir.slice(3);
          } else {
            outputPathRelativeToProjectRoot = relativeToPrismaDir;
          }
        }
      }
      fsMockStore._directories.add(outputPathRelativeToProjectRoot);
      fsMockStore._files.set(
        `${outputPathRelativeToProjectRoot}/client.ts`,
        "// generated prisma client\n",
      );
      return { all: "prisma generate ok", stdout: "", stderr: "" };
    }
    if (
      (command === "npx" || command === "pnpm" || command === "yarn" || command === "bunx") &&
      args[0] === "prisma" &&
      args[1] === "db" &&
      args[2] === "push"
    ) {
      return { all: "prisma db push ok", stdout: "", stderr: "" };
    }
    return { all: "", stdout: "", stderr: "" };
  };

  const unifiedPromptsAskMock = vi.fn();
  const unifiedPromptsConfirmMock = vi.fn();

  const workaroundFlags = {
    triggerPrismaInitWorkaround: false,
    triggerPrismaGenerateWorkaround: false,
  };

  function makeGetCliCommandMock() {
    return vi.fn().mockImplementation((_parseFn: unknown, args: string[]) => {
      if (!args || args.length === 0) {
        return { command: "npm-mock", args: [] };
      }
      if (args[0] === "prisma@7" && args[1] === "init") {
        if (workaroundFlags.triggerPrismaInitWorkaround) {
          return {
            command: "some-agent",
            args: ["add", ...args],
          };
        }
        return { command: "npx", args: [...args] };
      }
      if (args[0] === "prisma" && args[1] === "generate") {
        return { command: "npx", args: [...args] };
      }
      if (args[0] === "prisma@7" && args[1] === "generate") {
        if (workaroundFlags.triggerPrismaGenerateWorkaround) {
          return {
            command: "some-agent",
            args: ["add", ...args],
          };
        }
        return { command: "npx", args: [...args] };
      }
      if (args.includes("-D") && !args.includes("add")) {
        return {
          command: "npm-mock",
          args: ["install", "-D", ...args.slice(1)],
        };
      }
      if (!args.includes("-D") && !args.includes("add")) {
        return { command: "npm-mock", args: ["install", ...args] };
      }
      return { command: "npm-mock", args: [...args] };
    });
  }

  const sharedGetCliCommandMock = makeGetCliCommandMock();

  return {
    fsMockStore,
    lastPrismaInitOutput: { get: () => lastPrismaInitOutput, set: (v: string | null) => { lastPrismaInitOutput = v; } },
    defaultExecuteFake,
    unifiedPromptsAskMock,
    unifiedPromptsConfirmMock,
    workaroundFlags,
    sharedGetCliCommandMock,
  };
});

// Getters for hoisted values
const fsMockStore = hoisted.fsMockStore;
function getLastPrismaInitOutput() { return hoisted.lastPrismaInitOutput.get(); }
function setLastPrismaInitOutput(val: string | null) { hoisted.lastPrismaInitOutput.set(val); }
const defaultExecuteFake = hoisted.defaultExecuteFake;
const unifiedPromptsAskMock = hoisted.unifiedPromptsAskMock;
const unifiedPromptsConfirmMock = hoisted.unifiedPromptsConfirmMock;
const workaroundFlags = hoisted.workaroundFlags;
const sharedGetCliCommandMock = hoisted.sharedGetCliCommandMock;

// We need to mock the modules before importing the databaseGenerator
vi.mock("@dxgjs/prompts", async () => {
  const actual = await vi.importActual("@dxgjs/prompts");
  type PromptQuestion = {
    name: string;
    default?: unknown;
    [key: string]: unknown;
  };
  return {
    ...actual,
    prompt: vi.fn().mockImplementation(async (questions: PromptQuestion[]) => {
      const ormPrompt = questions.find((q) => q.name === "orm");
      if (ormPrompt) {
        return { orm: "prisma" };
      }
      const configureUrlPrompt = questions.find(
        (q) => q.name === "configureDatabaseUrl",
      );
      if (configureUrlPrompt) {
        return { configureDatabaseUrl: false };
      }
      const databaseUrlPrompt = questions.find(
        (q) => q.name === "databaseUrl",
      );
      if (databaseUrlPrompt) {
        return { databaseUrl: databaseUrlPrompt.default ?? "" };
      }
      const skillsPrompt = questions.find(
        (q) => q.name === "installPrismaSkills",
      );
      if (skillsPrompt) {
        return { installPrismaSkills: false };
      }
      const scriptsPrompt = questions.find(
        (q) => q.name === "databaseScripts",
      );
      if (scriptsPrompt) {
        return { databaseScripts: "recommended" };
      }
      const helperPrompt = questions.find((q) => q.name === "helperPath");
      if (helperPrompt) {
        return { helperPath: "lib/prisma.ts" };
      }
      return {};
    }),
    intro: vi.fn(),
    outro: vi.fn(),
    isCancel: vi.fn(),
    cancel: vi.fn(),
    spinner: vi.fn().mockReturnValue({
      start: vi.fn(),
      stop: vi.fn(),
    }),
    note: vi.fn(),
  };
});

vi.mock("@dxgjs/fs", async () => {
  const actual = await vi.importActual<typeof import("@dxgjs/fs")>("@dxgjs/fs");
  const _mock = {
    ...actual,
    pathExists: vi.fn().mockImplementation(async (path: string) => {
      if (fsMockStore._files.has(path)) {
        return true;
      }
      if (fsMockStore._directories.has(path)) {
        return true;
      }
      return actual.pathExists(path);
    }),
    exists: vi.fn().mockImplementation(async (path: string) => {
      if (fsMockStore._files.has(path)) {
        return true;
      }
      if (fsMockStore._directories.has(path)) {
        return true;
      }
      return actual.pathExists(path);
    }),
    readFile: vi.fn().mockImplementation(async (path: string, options?: ReadFileOptions) => {
      if (fsMockStore._files.has(path)) {
        return fsMockStore._files.get(path);
      }
      return actual.readFile(path, options);
    }),
    writeFile: vi.fn().mockImplementation(async (
      path: string,
      data: string | Buffer,
      options?: WriteFileOptions,
    ) => {
      fsMockStore._files.set(path, data.toString());
      const dir = path.split("/").slice(0, -1).join("/");
      if (dir) {
        fsMockStore._directories.add(dir);
      }
      return actual.writeFile(path, data, options);
    }),
    stat: vi.fn().mockImplementation(async (path: string) => {
      if (fsMockStore._files.has(path)) {
        return { isDirectory: () => false };
      }
      if (fsMockStore._directories.has(path)) {
        return { isDirectory: () => true };
      }
      return actual.stat(path);
    }),
    mkdir: vi.fn().mockImplementation(async (path: string, options?: MkdirOptions) => {
      fsMockStore._directories.add(path);
      const parentDir = path.split("/").slice(0, -1).join("/");
      if (parentDir) {
        fsMockStore._directories.add(parentDir);
      }
      return actual.mkdir(path, options);
    }),
    readJson: vi.fn().mockImplementation(async (path: string) => {
      const raw = fsMockStore._files.get(path);
      return raw ? JSON.parse(raw) : undefined;
    }),
    writeJson: vi.fn().mockImplementation(async (
      path: string,
      data: unknown,
    ) => {
      fsMockStore._files.set(path, JSON.stringify(data, null, 2));
      const dir = path.split("/").slice(0, -1).join("/");
      if (dir) {
        fsMockStore._directories.add(dir);
      }
      return actual.writeJson(path, data);
    }),
    open: vi.fn().mockImplementation(
      async (filePath: string, _flags: string, _mode?: number) => {
        void _flags;
        void _mode;
        return {
          writeFile: vi.fn().mockImplementation(async (data: string | Buffer) => {
            fsMockStore._files.set(filePath, data.toString());
            const dir = filePath.split("/").slice(0, -1).join("/");
            if (dir) {
              fsMockStore._directories.add(dir);
            }
          }),
          close: vi.fn().mockResolvedValue(undefined),
        };
      },
    ),
    resolvePackageManagerCommand: vi.fn().mockImplementation(
        (
          agent: import("@dxgjs/fs").PackageManagerAgent,
          action: import("@dxgjs/fs").PackageManagerAction,
          args: string[] = [],
        ) => {
          if (agent === "npm" && action === "execute-local") {
            return {
              command: "npx",
              args,
              display: `npx ${args.join(" ")}`,
            };
          }
          const baseCommands: Record<
            import("@dxgjs/fs").PackageManagerAgent,
            { command: string; args: string[] }
          > = {
            npm: { command: "npm", args: ["install", ...args] },
            pnpm: { command: "pnpm", args: ["install", ...args] },
            yarn: { command: "yarn", args: ["install", ...args] },
            bun: { command: "bun", args: ["install", ...args] },
            "yarn@berry": { command: "yarn", args: ["install", ...args] },
            "pnpm@6": { command: "pnpm", args: ["install", ...args] },
            "pnpm-rush": { command: "pnpm", args: ["install", ...args] },
            deno: { command: "deno", args: ["run", ...args] },
            nub: { command: "nub", args: ["run", ...args] },
            aube: { command: "aube", args: ["run", ...args] },
            upm: { command: "upm", args: ["install", ...args] },
          };
          const cmd = baseCommands[agent] ?? baseCommands.npm;
          return {
            command: cmd.command,
            args: cmd.args,
            display: `${cmd.command} ${cmd.args.join(" ")}`,
          };
        },
      ),
    executeCommand: vi.fn().mockImplementation(async (...args: unknown[]) => {
      const fn = hoisted.defaultExecuteFake;
      return fn(...args as Parameters<typeof fn>);
    }),
  };
  return _mock;
});

vi.mock("@dxgjs/templates", async () => {
  const actual =
    await vi.importActual<typeof import("@dxgjs/templates")>(
      "@dxgjs/templates",
    );
  return {
    ...actual,
    render: actual.render,
  };
});

vi.mock("@dxgjs/terminal", async () => {
  const actual = await vi.importActual<typeof import("@dxgjs/terminal")>(
    "@dxgjs/terminal",
  );
  const UnifiedPrompts = actual.UnifiedPrompts;
  return {
    ...actual,
    UnifiedPrompts: {
      ask: unifiedPromptsAskMock,
      confirm: unifiedPromptsConfirmMock,
      select: UnifiedPrompts.select,
      multiselect: UnifiedPrompts.multiselect,
      text: UnifiedPrompts.text,
      optionalMultiselect: UnifiedPrompts.optionalMultiselect,
    },
  };
});

vi.mock("@antfu/ni", () => {
  return {
    parseNlx: vi.fn().mockReturnValue({ command: "npx", args: [] }),
    parseNi: vi.fn().mockReturnValue({ command: "npm-mock", args: [] }),
    getCliCommand: vi.fn().mockImplementation(async (...args: unknown[]) => {
      const fn = hoisted.sharedGetCliCommandMock;
      return fn(...args as Parameters<typeof fn>);
    }),
    executeCommand: vi.fn().mockResolvedValue(undefined),
  };
});

// Import the database generator and provider data for testing
let databaseGenerator: Generator;
let providerData: typeof providerDataValue;
let planDatabase: typeof planDatabaseFn;
let verifyDatabase: typeof verifyDatabaseFn;
let executeDatabase: typeof executeDatabaseFn;

beforeAll(async () => {
  const indexModule = await import("./index");
  databaseGenerator = indexModule.default;
  providerData = indexModule.providerData;
  planDatabase = indexModule.planDatabase;
  verifyDatabase = indexModule.verifyDatabase;
  executeDatabase = indexModule.executeDatabase;
});

// Import getPrompts and databasePrompts for testing
let getPromptsFn: typeof import("./index").getPrompts;
let databasePromptsArray: typeof import("./prompts").databasePrompts;

beforeAll(async () => {
  const indexModule = await import("./index");
  const promptsModule = await import("./prompts");
  getPromptsFn = indexModule.getPrompts;
  databasePromptsArray = promptsModule.databasePrompts;
});

export function getGetPrompts() { return getPromptsFn; }
export function getDatabasePrompts() { return databasePromptsArray; }

/**
 * The installer seam as production builds it (prepareContext): a real
 * createDependencyInstaller bound to the npm agent and the mocked fs. The
 * generator flow under test then runs through the SAME seam users get —
 * its batches hit the faked executeCommand, its npm approval write hits
 * the in-memory store.
 */
export function makeInstaller() {
  const fsMock = fs as unknown as FSInterface;
  return createDependencyInstaller({ agent: "npm", fs: fsMock });
}

export function makeContext(overrides: Record<string, unknown> = {}): {
  logger: { info: Mock; error: Mock; warn: Mock; debug: Mock };
  fs: FSInterface;
  templates: { render: Mock };
  installer: ReturnType<typeof makeInstaller>;
  awareness: {
    projectRoot: string;
    workspaceRoot: string;
    framework: { name: "next-app"; detected: boolean };
    language: { name: "javascript"; detected: boolean };
    packageManager: string;
    styling: { name: string; detected: boolean; version: string | null; configFile: string | null };
    capabilities: { hasTests: boolean; hasLinting: boolean; hasFormatter: boolean; hasCI: boolean; hasDocker: boolean };
    packageJson: { name: string; version: string; private: boolean };
  };
  dryRun: boolean;
  force: boolean;
  nonInteractive?: boolean;
} {
  const fsMock = fs as unknown as FSInterface;
  return {
    logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    fs: fsMock,
    templates: { render: vi.fn(realRender) },
    installer: makeInstaller(),
    awareness: {
      projectRoot: ".",
      workspaceRoot: ".",
      framework: { name: "next-app" as const, detected: true },
      language: { name: "javascript" as const, detected: true },
      packageManager: "npm",
      styling: { name: "none", detected: false, version: null, configFile: null },
      capabilities: { hasTests: false, hasLinting: false, hasFormatter: false, hasCI: false, hasDocker: false },
      packageJson: { name: "test-project", version: "1.0.0", private: true },
    },
    dryRun: false,
    force: false,
    ...overrides,
  };
}

// Shared test utilities
export function resetMocks() {
  workaroundFlags.triggerPrismaInitWorkaround = false;
  workaroundFlags.triggerPrismaGenerateWorkaround = false;
  fsMockStore._files.clear();
  fsMockStore._directories.clear();
  setLastPrismaInitOutput(null);
  (fs.executeCommand as Mock).mockClear();
  (fs.executeCommand as Mock).mockImplementation(defaultExecuteFake);
  (fs.writeFile as Mock).mockClear();
  (fs.readFile as Mock).mockClear();
  (fs.pathExists as Mock).mockClear();
  (fs.stat as Mock).mockClear();
  (fs.mkdir as Mock).mockClear();
  (fs.readJson as Mock).mockClear();
  (fs.writeJson as Mock).mockClear();
  (getCliCommand as Mock).mockClear();
  unifiedPromptsAskMock.mockReset();
  unifiedPromptsConfirmMock.mockReset();
  (noteMock as Mock).mockClear();
  (outroMock as Mock).mockClear();
}

export function cleanupGlobals() {
  fsMockStore._files.clear();
  fsMockStore._directories.clear();
  workaroundFlags.triggerPrismaInitWorkaround = false;
  workaroundFlags.triggerPrismaGenerateWorkaround = false;
  setLastPrismaInitOutput(null);
  unifiedPromptsAskMock.mockReset();
  unifiedPromptsConfirmMock.mockReset();
  (noteMock as Mock).mockClear();
  (outroMock as Mock).mockClear();
}

// Export getters for hoisted values
export function getFsMock() { return fsMock; }
export function getFsMockStore() { return fsMockStore; }
export function getDefaultExecuteFake() { return defaultExecuteFake; }
export function getLastPrismaInitOutputGetter() { return getLastPrismaInitOutput; }
export function getDatabaseGenerator() { return databaseGenerator; }
export function getProviderData() { return providerData; }
export function getPlanDatabase() { return planDatabase; }
export function getVerifyDatabase() { return verifyDatabase; }
export function getExecuteDatabase() { return executeDatabase; }
export function getUnifiedPromptsAskMock(): MockInstance { return unifiedPromptsAskMock; }
export function getUnifiedPromptsConfirmMock(): MockInstance { return unifiedPromptsConfirmMock; }
export function getWorkaroundFlags() { return workaroundFlags; }
export function getSharedGetCliCommandMock(): MockInstance { return sharedGetCliCommandMock; }
export function getNoteMock() { return noteMock; }
export function getOutroMock() { return outroMock; }