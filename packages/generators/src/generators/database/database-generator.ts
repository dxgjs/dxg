// packages/generators/src/generators/database/database-generator.ts
// Main database generator implementation - composes split modules
// Importers/callers: index.ts (re-exports as databaseGenerator)
// Affected API: databaseGenerator export (Generator interface)
// Data schemas: Generator, GeneratorContext from "../../types"
// User instruction: Mechanical split of database/index.ts

import type { GeneratorContext, Generator } from "../../types";
import { intro } from "@dxgjs/prompts";
import pc from "picocolors";
import { ValidationError } from "@dxgjs/errors";
import { setupPrismaFlow } from "./prisma-flow";
import { setupDrizzleFlow } from "./drizzle-flow";
import { databasePrompts } from "./prompts";

// Database generator – satisfies the Generator interface.
// The run method executes the full pipeline: validate → plan → execute → verify → summarize.
export const databaseGenerator: Generator = {
  name: "database",
  command: "db",
  description: "Adds Prisma ORM with a selected database provider",
  prompts: databasePrompts,
  async run(cliAnswers: Record<string, unknown>, context: GeneratorContext) {
    const ctx = context;

    // Collect inputs - use CLI/provided answers
    const answers = { ...cliAnswers };

    // Show generator intro (right after logo, before prompts)
    // Always show - flows are wrapped with @clack/prompts
    intro(pc.bgCyan(pc.black(" DXG Database Setup ")));

    // ============================================================
    // STEP 0: ORM Selection (MUST BE FIRST - before provider validation)
    // ============================================================
    // Get ORM from CLI flag or prompt interactively
    const rawOrm = answers.orm as string | undefined;
    let orm: "prisma" | "drizzle" | undefined;

    if (rawOrm !== undefined) {
      // CLI flag provided: validate it
      if (rawOrm === "prisma" || rawOrm === "drizzle") {
        orm = rawOrm;
      } else {
        throw new ValidationError(
          `Unsupported ORM: ${rawOrm}. Supported: prisma, drizzle`,
        );
      }
    }

    // If ORM not provided via CLI, prompt in interactive mode
    if (orm === undefined) {
      const shouldPrompt =
        !ctx.dryRun && !ctx.nonInteractive && !process.env.CI;
      // Backward compatibility: if caller pre-provided Prisma-required answers
      // (at minimum provider), assume Prisma and skip the ORM prompt.
      // This allows existing tests and scripts to work unchanged.
      const hasPrismaAnswers =
        answers.provider !== undefined ||
        answers.databaseUrl !== undefined ||
        answers.installPrismaSkills !== undefined ||
        answers.databaseScripts !== undefined ||
        answers.helperPath !== undefined;

      if (shouldPrompt && !hasPrismaAnswers) {
        // Prompt for ORM selection using UnifiedPrompts (static method)
        const ormPrompt = databasePrompts[0]; // ORM prompt is now first in array
        try {
          const { UnifiedPrompts } = await import("@dxgjs/terminal");
          const ormAnswer = await UnifiedPrompts.ask([ormPrompt], ctx);
          orm = ormAnswer.orm as "prisma" | "drizzle";
        } catch (error) {
          // UnifiedPrompts throws on cancel - propagate to CLI
          throw error;
        }
      } else {
        // Non-interactive mode OR all Prisma answers pre-provided: default to prisma
        orm = "prisma";
      }
    }

    // Store ORM in answers for downstream use
    answers.orm = orm;

    // Drizzle is a placeholder for now: its flow throws a ValidationError
    // ("not supported yet"), so the CLI exits with a non-zero code.
    if (orm === "drizzle") {
      await setupDrizzleFlow(answers, ctx);
      return;
    }

    // Delegate to Prisma flow for all Prisma-specific logic
    await setupPrismaFlow(answers, ctx);
  },
};