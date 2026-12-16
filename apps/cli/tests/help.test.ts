import { describe, test, expect, vi, beforeEach } from "vitest";
import type { Command } from "commander";

/** Strip ANSI escape codes from a string for snapshot testing. */
function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\u001b\[[0-9;]*m/g, "");
}

/** Check if a string contains any ANSI escape sequences. */
function hasAnsiEscapeCodes(str: string): boolean {
  // eslint-disable-next-line no-control-regex
  return /\u001b\[[0-9;]*m/.test(str);
}

vi.mock("@dxgjs/generators", () => ({
  // generators array is used by the CLI for help text (Available generators)
  generators: [
    { name: "Database", command: "db", description: "Add database setup with Prisma ORM" },
    { name: "Auth", command: "auth", description: "Add Better Auth authentication" },
  ],
  databaseGenerator: { run: vi.fn() },
  authGenerator: { run: vi.fn() },
  detectPackageManagerAgent: vi.fn().mockResolvedValue(null),
}));

const CANCEL_STANDIN = Symbol("clack:cancel");

vi.mock("@dxgjs/prompts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dxgjs/prompts")>();
  return {
    ...actual,
    isCancel: (value: unknown) => value === CANCEL_STANDIN,
  };
});

import { createProgram } from "../src/index";

/**
 * Builds the program with process.exit disabled.
 */
function makeProgram(): Command {
  const program = createProgram();
  program.exitOverride();
  for (const sub of program.commands) {
    sub.exitOverride();
  }
  return program;
}

/**
 * Captures stdout from running the program with given argv.
 */
async function captureHelpOutput(argv: string[]): Promise<string> {
  const program = makeProgram();
  const originalWrite = process.stdout.write;
  let output = "";
  process.stdout.write = (chunk: string) => {
    output += chunk;
    return true;
  };
  try {
    await program.parseAsync(["node", "dxg", ...argv]);
  } catch {
    // Ignore errors - we just want the help output
  } finally {
    process.stdout.write = originalWrite;
  }
  return output;
}

describe("help output snapshots (ANSI-stripped)", () => {
  test("root help (dxg --help) matches snapshot", async () => {
    const helpOutput = await captureHelpOutput(["--help"]);
    const stripped = stripAnsi(helpOutput);
    expect(stripped).toMatchSnapshot();
  });

  test("add command help (dxg add --help) matches snapshot", async () => {
    const helpOutput = await captureHelpOutput(["add", "--help"]);
    const stripped = stripAnsi(helpOutput);
    expect(stripped).toMatchSnapshot();
  });

  test("doctor command help (dxg doctor --help) matches snapshot", async () => {
    const helpOutput = await captureHelpOutput(["doctor", "--help"]);
    const stripped = stripAnsi(helpOutput);
    expect(stripped).toMatchSnapshot();
  });
});

describe("help output contains no ANSI escape sequences", () => {
  const helpCommands = [
    ["--help"],
    ["add", "--help"],
    ["doctor", "--help"],
  ] as const;

  for (const argv of helpCommands) {
    const label = argv.join(" ");

    test(`${label} has no ANSI escape codes`, async () => {
      const helpOutput = await captureHelpOutput(argv);
      expect(hasAnsiEscapeCodes(helpOutput)).toBe(false);
    });

    test(`${label} has no ANSI escape codes with FORCE_COLOR=1`, async () => {
      const originalForceColor = process.env.FORCE_COLOR;
      process.env.FORCE_COLOR = "1";
      try {
        const helpOutput = await captureHelpOutput(argv);
        expect(hasAnsiEscapeCodes(helpOutput)).toBe(false);
      } finally {
        if (originalForceColor === undefined) {
          delete process.env.FORCE_COLOR;
        } else {
          process.env.FORCE_COLOR = originalForceColor;
        }
      }
    });
  }
});