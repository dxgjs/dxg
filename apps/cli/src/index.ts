import { Command } from "commander";
import { registerAddCommand } from "./commands/add";
import { registerDoctorCommand } from "./commands/doctor";
import { shouldShowLogo, showBanner, showLogo } from "./logo";
import pkg from "../package.json" with { type: "json" };

/**
 * Custom help configuration for consistent, readable output.
 * Plain text only - no colors, no ANSI escape sequences.
 */
function configureHelp(program: Command): void {
  // Configure help rendering - only use supported options
  program.configureHelp({
    // Sort options alphabetically
    sortOptions: true,
    // Custom help width for 80-column terminals
    helpWidth: 80,
    // Custom command usage format - Commander adds "Usage:" prefix automatically
    commandUsage: (cmd: Command) => {
      const parent = cmd.parent;
      const parentNames = parent ? parent.name() : "";
      const fullName = parentNames ? `${parentNames} ${cmd.name()}` : cmd.name();
      return `${fullName} ${cmd.usage()}`;
    },
  });

  // Sort subcommands alphabetically (runtime only, not in types)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (program as any).sortSubcommands = true;

  // Capitalize standard Commander option/command descriptions
  program.helpOption("-h, --help", "Display help for command");
  program.version(pkg.version, "-v, --version", "Output the version number");
  program.helpCommand("help [command]", "Display help for command");

  // Helper to format a two-column section (like Commands)
  const formatTwoColumnSection = (title: string, items: [string, string][]): string => {
    if (items.length === 0) return "";
    const maxCmdWidth = Math.max(...items.map(([cmd]) => cmd.length));
    const lines = items.map(([cmd, desc]) => `  ${cmd.padEnd(maxCmdWidth)}  ${desc}`);
    return `\n${title}\n${lines.join("\n")}`;
  };

  // Build Examples section (two columns, no $ prefix, no # comments)
  const examples: [string, string][] = [
    ["npx @dxgjs/cli", "Run DXG without installing"],
    ["dxg add auth", "Add Better Auth with React Email (interactive)"],
    ["dxg add db", "Add Prisma ORM with database provider (interactive)"],
    ["dxg add auth --help", "Show auth generator options and examples"],
    ["dxg add db --help", "Show database generator options and examples"],
    ["dxg doctor", "Diagnose project configuration"],
    ["dxg doctor --fix", "Diagnose and repair issues"],
  ];

  // Build Links section (two columns)
  const links: [string, string][] = [
    ["Repository:", "https://github.com/dxgjs/dxg"],
    ["Issues:", "https://github.com/dxgjs/dxg/issues"],
    ["Discussions:", "https://github.com/dxgjs/dxg/discussions"],
  ];

  // Add help text after the root command help
  // Ensure blank line before each section (Examples, Links)
  program.addHelpText(
    "after",
    `${formatTwoColumnSection("Examples:", examples)}\n${formatTwoColumnSection("Links:", links)}`,
  );
}

/**
 * Adds help text to subcommands after they are registered.
 */
function addSubcommandHelpText(program: Command): void {
  // Helper to format a two-column section (like Commands)
  const formatTwoColumnSection = (title: string, items: [string, string][]): string => {
    if (items.length === 0) return "";
    const maxCmdWidth = Math.max(...items.map(([cmd]) => cmd.length));
    const lines = items.map(([cmd, desc]) => `  ${cmd.padEnd(maxCmdWidth)}  ${desc}`);
    return `\n${title}\n${lines.join("\n")}`;
  };

  program.commands.forEach((cmd) => {
    if (cmd.name() === "doctor") {
      const examples: [string, string][] = [
        ["dxg doctor", "Run all checks"],
        ["dxg doctor --category env,project", "Run only env and project checks"],
        ["dxg doctor --fix", "Diagnose and repair issues"],
        ["dxg doctor --check-only", "CI-friendly: exit 1 on any issue"],
        ["dxg doctor --json", "Machine-readable output"],
      ];
      cmd.addHelpText("after", formatTwoColumnSection("Examples:", examples));
    }
    // Note: add command examples are now defined on the auth/db subcommands in registerAddCommand
  });
}

/**
 * Builds the DXG CLI program: root metadata and subcommands.
 * No default action - root command without subcommand shows help/error.
 */
export function createProgram(): Command {
  const program = new Command();

  program
    .name("dxg")
    .description("CLI that sets up a database with Prisma ORM and adds Better Auth with React Email to Next.js App Router projects, and diagnoses and repairs the result.")
    .option(
      "--non-interactive",
      "Do not prompt for input; fail if required values are missing",
    )
    .option("--dry-run", "Perform a dry run without making any changes")
    .option("--force", "Force overwrite of conflicting files");

  // Configure custom help
  configureHelp(program);

  // Show the logo before a command runs, in interactive terminals only
  // (skipped when piped, in CI and for machine-readable output such as --json).
  program.hook("preAction", (_thisCommand, actionCommand) => {
    const { json } = actionCommand.opts<{ json?: boolean }>();
    if (shouldShowLogo({ json })) showLogo();
  });

  // Add command - adds a specific generator
  registerAddCommand(program);

  // Doctor command - diagnose and repair project configuration
  registerDoctorCommand(program);

  // Add help text to subcommands (must be after registration)
  addSubcommandHelpText(program);

  return program;
}

// Entry point: the bin imports dist/index.js for its side effect only, so
// parsing must happen at module load — except under Vitest, where tests
// import createProgram() and drive parsing with their own argv.
if (!process.env.VITEST) {
  // `dxg` alone: show the welcome banner in an interactive terminal. Otherwise
  // fall back to commander's help, which keeps scripts' output and exit code.
  if (process.argv.length <= 2 && shouldShowLogo()) {
    showBanner(pkg.version);
  } else {
    createProgram().parse();
  }
}