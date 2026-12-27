import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  TerminalRenderer,
  UnifiedPrompts,
  promptOptionalMultiselect,
  type OperationSummaryData,
  type NextStepsData,
  type OutroData,
  type GeneratorContext,
} from "../src/index";

// Mock @dxgjs/prompts to capture calls and return controlled values
const mockCancelSymbol = Symbol("cancel");

vi.mock("@dxgjs/prompts", () => ({
  prompt: vi.fn(),
  confirm: vi.fn(),
  select: vi.fn(),
  multiselect: vi.fn(),
  text: vi.fn(),
  isCancel: vi.fn((e) => e === mockCancelSymbol),
  note: vi.fn(),
  outro: vi.fn(),
  spinner: vi.fn(() => ({
    start: vi.fn(),
    stop: vi.fn(),
  })),
}));

import * as prompts from "@dxgjs/prompts";

describe("TerminalRenderer - snapshot tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const baseSummary: OperationSummaryData = {
    title: "Database Setup",
    detected: "none",
    requested: "postgresql",
    created: ["prisma/schema.prisma", ".env"],
    updated: ["package.json"],
    schemaAction: "created",
    envAction: "created",
    scriptsAdded: ["db:push", "db:generate", "db:studio", "db:seed"],
    commandsRun: [
      "$ pnpm add prisma@7.10.1 @prisma/client@7.10.1",
      "$ pnpm add -D prisma@7.10.1",
      "$ prisma init --datasource-provider postgresql --no-skills",
      "$ prisma generate --no-hints",
    ],
    skipped: [],
    conflicts: [],
    errors: [],
    warnings: [],
    dryRun: false,
    packageManager: "pnpm",
    helperPath: "lib/prisma.ts",
  };

  const baseNextSteps: NextStepsData = {
    steps: [
      {
        number: 1,
        title: "Configure your connection in .env",
        instruction:
          'Edit .env and replace the placeholder:\n   DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE"',
      },
      {
        number: 2,
        title: "Push schema to database",
        command: "pnpm db:push",
      },
      {
        number: 3,
        title: "Generate Prisma Client",
        command: "pnpm db:generate",
      },
      {
        number: 4,
        title: "Open Prisma Studio",
        command: "pnpm db:studio",
      },
    ],
    tips: [
      "Tip: For Neon/Supabase: use pooled URL (port 6543) for runtime via DATABASE_URL, direct URL (port 5432) for CLI via DIRECT_URL",
      "Docs: https://www.prisma.io/docs/orm/overview/databases/postgresql",
    ],
  };

  const baseOutro: OutroData = {
    success: true,
    dryRun: false,
    generatorType: "database",
    databaseProvider: "PostgreSQL",
    schemaStatus: "created",
    clientPath: "lib/prisma.ts",
    customMessage:
      "Database setup complete! Provider: PostgreSQL | Adapter: @prisma/adapter-pg | Client: lib/prisma.ts",
  };

  describe("formatOperationSummary", () => {
    it("renders a complete operation summary correctly", () => {
      const lines = TerminalRenderer.formatOperationSummary(baseSummary);
      expect(lines).toMatchSnapshot();
    });

    it("renders summary with warnings", () => {
      const summaryWithWarnings = {
        ...baseSummary,
        warnings: [
          "Existing Prisma provider not detected, verification impossible.",
        ],
      };
      const lines =
        TerminalRenderer.formatOperationSummary(summaryWithWarnings);
      expect(lines).toMatchSnapshot();
    });

    it("renders summary in dry-run mode", () => {
      const dryRunSummary = { ...baseSummary, dryRun: true };
      const lines = TerminalRenderer.formatOperationSummary(dryRunSummary);
      expect(lines).toMatchSnapshot();
    });

    it("renders summary with conflicts and errors", () => {
      const summaryWithIssues = {
        ...baseSummary,
        conflicts: [".env (modified externally)"],
        errors: ["Failed to write prisma/schema.prisma"],
      };
      const lines = TerminalRenderer.formatOperationSummary(summaryWithIssues);
      expect(lines).toMatchSnapshot();
    });
  });

  describe("formatNextSteps", () => {
    it("renders next steps correctly", () => {
      const lines = TerminalRenderer.formatNextSteps(baseNextSteps);
      expect(lines).toMatchSnapshot();
    });

    it("renders next steps with empty tips", () => {
      const nextStepsNoTips = { ...baseNextSteps, tips: [] };
      const lines = TerminalRenderer.formatNextSteps(nextStepsNoTips);
      expect(lines).toMatchSnapshot();
    });
  });

  describe("formatOutro", () => {
    it("renders success outro correctly", () => {
      const message = TerminalRenderer.formatOutro(baseOutro);
      expect(message).toMatchSnapshot();
    });

    it("renders dry-run outro correctly", () => {
      const dryRunOutro = { ...baseOutro, dryRun: true };
      const message = TerminalRenderer.formatOutro(dryRunOutro);
      expect(message).toMatchSnapshot();
    });

    it("renders failure outro correctly", () => {
      const failureOutro = { ...baseOutro, success: false };
      const message = TerminalRenderer.formatOutro(failureOutro);
      expect(message).toMatchSnapshot();
    });
  });
});

describe("UnifiedPrompts - snapshot tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockContext: GeneratorContext = {
    nonInteractive: false,
    dryRun: false,
    force: false,
    awareness: {
      packageManager: "pnpm",
    },
    fs: {
      readJson: vi.fn(),
      writeJson: vi.fn(),
      writeFile: vi.fn(),
      readFile: vi.fn(),
      exists: vi.fn(),
      glob: vi.fn(),
    },
  };

  it("ask returns empty object in non-interactive mode", async () => {
    const nonInteractiveCtx = { ...mockContext, nonInteractive: true };
    const result = await UnifiedPrompts.ask(
      [{ type: "text", name: "test", message: "Test?" }],
      nonInteractiveCtx,
    );
    expect(result).toEqual({});
    expect(prompts.prompt).not.toHaveBeenCalled();
  });

  it("ask returns empty object when not TTY", async () => {
    const nonTtyCtx = { ...mockContext };
    // Simulate non-TTY by mocking process.stdout.isTTY
    const originalIsTTY = process.stdout.isTTY;
    Object.defineProperty(process.stdout, "isTTY", {
      value: false,
      configurable: true,
    });

    const result = await UnifiedPrompts.ask(
      [{ type: "text", name: "test", message: "Test?" }],
      nonTtyCtx,
    );

    Object.defineProperty(process.stdout, "isTTY", {
      value: originalIsTTY,
      configurable: true,
    });
    expect(result).toEqual({});
    expect(prompts.prompt).not.toHaveBeenCalled();
  });

  it("ask throws on cancel", async () => {
    // Ensure we're in interactive mode
    const originalIsTTY = process.stdout.isTTY;
    const originalCI = process.env.CI;
    Object.defineProperty(process.stdout, "isTTY", {
      value: true,
      configurable: true,
    });
    delete process.env.CI;

    (prompts.prompt as vi.Mock).mockRejectedValue(mockCancelSymbol);

    await expect(
      UnifiedPrompts.ask(
        [{ type: "text", name: "test", message: "Test?" }],
        mockContext,
      ),
    ).rejects.toBe(mockCancelSymbol);

    Object.defineProperty(process.stdout, "isTTY", {
      value: originalIsTTY,
      configurable: true,
    });
    if (originalCI) process.env.CI = originalCI;
  });

  it("confirm calls prompts.confirm with correct args", async () => {
    (prompts.confirm as vi.Mock).mockResolvedValue(true);
    const result = await UnifiedPrompts.confirm("Enable feature?", true);
    expect(result).toBe(true);
    expect(prompts.confirm).toHaveBeenCalledWith({
      message: "Enable feature?",
      initialValue: true,
    });
  });

  it("confirm throws on cancel", async () => {
    (prompts.confirm as vi.Mock).mockResolvedValue(mockCancelSymbol);
    await expect(UnifiedPrompts.confirm("Enable feature?")).rejects.toBe(
      mockCancelSymbol,
    );
  });

  it("select calls prompts.select with correct args", async () => {
    (prompts.select as vi.Mock).mockResolvedValue("option1");
    const result = await UnifiedPrompts.select("Choose:", [
      { label: "Option 1", value: "option1" },
      { label: "Option 2", value: "option2" },
    ]);
    expect(result).toBe("option1");
    expect(prompts.select).toHaveBeenCalledWith({
      message: "Choose:",
      options: [
        { label: "Option 1", value: "option1" },
        { label: "Option 2", value: "option2" },
      ],
      initialValue: undefined,
    });
  });

  it("select throws on cancel", async () => {
    (prompts.select as vi.Mock).mockResolvedValue(mockCancelSymbol);
    await expect(
      UnifiedPrompts.select("Choose:", [
        { label: "Option 1", value: "option1" },
      ]),
    ).rejects.toBe(mockCancelSymbol);
  });

  it("multiselect calls prompts.multiselect with correct args", async () => {
    (prompts.multiselect as vi.Mock).mockResolvedValue(["option1", "option2"]);
    const result = await UnifiedPrompts.multiselect("Choose:", [
      { label: "Option 1", value: "option1" },
      { label: "Option 2", value: "option2" },
      { label: "Option 3", value: "option3" },
    ]);
    expect(result).toEqual(["option1", "option2"]);
    expect(prompts.multiselect).toHaveBeenCalledWith({
      message: "Choose:",
      options: [
        { label: "Option 1", value: "option1" },
        { label: "Option 2", value: "option2" },
        { label: "Option 3", value: "option3" },
      ],
      initialValues: undefined,
    });
  });

  it("multiselect throws on cancel", async () => {
    (prompts.multiselect as vi.Mock).mockResolvedValue(mockCancelSymbol);
    await expect(
      UnifiedPrompts.multiselect("Choose:", [
        { label: "Option 1", value: "option1" },
      ]),
    ).rejects.toBe(mockCancelSymbol);
  });

  it("text calls prompts.text with correct args", async () => {
    (prompts.text as vi.Mock).mockResolvedValue("input value");
    const result = await UnifiedPrompts.text(
      "Enter value:",
      "placeholder",
      "default",
    );
    expect(result).toBe("input value");
    expect(prompts.text).toHaveBeenCalledWith({
      message: "Enter value:",
      placeholder: "placeholder",
      initialValue: "default",
      validate: undefined,
    });
  });

  it("text throws on cancel", async () => {
    (prompts.text as vi.Mock).mockResolvedValue(mockCancelSymbol);
    await expect(UnifiedPrompts.text("Enter value:")).rejects.toBe(
      mockCancelSymbol,
    );
  });
});

describe("promptOptionalMultiselect - optional multiselect with gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Ensure TTY mode for interactive tests
    Object.defineProperty(process.stdout, "isTTY", {
      value: true,
      configurable: true,
    });
    delete process.env.CI;
  });

  afterEach(() => {
    // Restore original values
    Object.defineProperty(process.stdout, "isTTY", {
      value: false,
      configurable: true,
    });
  });

  const mockContext: GeneratorContext = {
    nonInteractive: false,
    dryRun: false,
    force: false,
    awareness: {
      packageManager: "pnpm",
    },
    fs: {
      readJson: vi.fn(),
      writeJson: vi.fn(),
      writeFile: vi.fn(),
      readFile: vi.fn(),
      exists: vi.fn(),
      glob: vi.fn(),
    },
  };

  const testOptions = [
    { label: "Option 1", value: "option1", hint: "Hint 1" },
    { label: "Option 2", value: "option2", hint: "Hint 2" },
    { label: "Option 3", value: "option3", hint: "Hint 3" },
  ];

  it("returns flagValue immediately when provided (CLI flag mode)", async () => {
    const result = await promptOptionalMultiselect(
      {
        gateMessage: "Gate?",
        message: "Select:",
        options: testOptions,
        initialValues: ["option1"],
        flagValue: ["option2", "option3"],
      },
      mockContext,
    );
    expect(result).toEqual(["option2", "option3"]);
    expect(prompts.confirm).not.toHaveBeenCalled();
    expect(prompts.multiselect).not.toHaveBeenCalled();
  });

  it("returns empty array in non-interactive mode", async () => {
    const nonInteractiveCtx = { ...mockContext, nonInteractive: true };
    const result = await promptOptionalMultiselect(
      {
        gateMessage: "Gate?",
        message: "Select:",
        options: testOptions,
        initialValues: ["option1"],
      },
      nonInteractiveCtx,
    );
    expect(result).toEqual([]);
    expect(prompts.confirm).not.toHaveBeenCalled();
    expect(prompts.multiselect).not.toHaveBeenCalled();
  });

  it("returns empty array when gate confirm is No", async () => {
    (prompts.confirm as vi.Mock).mockResolvedValue(false);

    const result = await promptOptionalMultiselect(
      {
        gateMessage: "Do you want to configure?",
        message: "Select:",
        options: testOptions,
        initialValues: ["option1"],
      },
      mockContext,
    );

    expect(result).toEqual([]);
    expect(prompts.confirm).toHaveBeenCalledWith({
      message: "Do you want to configure?",
      initialValue: false,
    });
    expect(prompts.multiselect).not.toHaveBeenCalled();
  });

  it("shows multiselect with required: true when gate confirm is Yes", async () => {
    (prompts.confirm as vi.Mock).mockResolvedValue(true);
    (prompts.multiselect as vi.Mock).mockResolvedValue(["option1", "option3"]);

    const result = await promptOptionalMultiselect(
      {
        gateMessage: "Do you want to configure?",
        message: "Select options:",
        options: testOptions,
        initialValues: ["option1"],
      },
      mockContext,
    );

    expect(result).toEqual(["option1", "option3"]);
    expect(prompts.confirm).toHaveBeenCalledWith({
      message: "Do you want to configure?",
      initialValue: false,
    });
    expect(prompts.multiselect).toHaveBeenCalledWith({
      message: "Select options:",
      options: testOptions,
      initialValues: ["option1"],
      required: true,
    });
  });

  it("throws on cancel at gate", async () => {
    (prompts.confirm as vi.Mock).mockResolvedValue(mockCancelSymbol);

    await expect(
      promptOptionalMultiselect(
        {
          gateMessage: "Do you want to configure?",
          message: "Select:",
          options: testOptions,
        },
        mockContext,
      ),
    ).rejects.toBe(mockCancelSymbol);
  });

  it("throws on cancel at multiselect", async () => {
    (prompts.confirm as vi.Mock).mockResolvedValue(true);
    (prompts.multiselect as vi.Mock).mockResolvedValue(mockCancelSymbol);

    await expect(
      promptOptionalMultiselect(
        {
          gateMessage: "Do you want to configure?",
          message: "Select:",
          options: testOptions,
        },
        mockContext,
      ),
    ).rejects.toBe(mockCancelSymbol);
  });

  it("uses UnifiedPrompts.optionalMultiselect alias correctly", async () => {
    (prompts.confirm as vi.Mock).mockResolvedValue(true);
    (prompts.multiselect as vi.Mock).mockResolvedValue(["option2"]);

    const result = await UnifiedPrompts.optionalMultiselect(
      {
        gateMessage: "Do you want to configure?",
        message: "Select:",
        options: testOptions,
      },
      mockContext,
    );

    expect(result).toEqual(["option2"]);
  });
});
