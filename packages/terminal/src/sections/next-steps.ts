import pc from "picocolors";
import type { NextStepsData } from "../types";
import { formatStepNumber, formatTip, formatDocsLink } from "../formatters";

export class NextStepsRenderer {
  static format(data: NextStepsData): string[] {
    const lines: string[] = [];

    // Render each step
    for (const step of data.steps) {
      const stepLines: string[] = [];

      // Step title with number
      stepLines.push(`${formatStepNumber(step.number)} ${pc.bold(step.title)}`);

      // Env lines (if present) - wrapped in cyan, support both single envLine and array envLines
      const envLines = step.envLines?.length ? step.envLines : (step.envLine ? [step.envLine] : []);
      for (const envLine of envLines) {
        stepLines.push(`   ${pc.cyan(envLine)}`);
      }

      // Command (if present) - wrapped in cyan
      if (step.command) {
        // If there's also an instruction, put it on the same line after the command
        if (step.instruction) {
          stepLines.push(`   ${pc.cyan(step.command)}  ${step.instruction}`);
        } else {
          stepLines.push(`   ${pc.cyan(step.command)}`);
        }
      } else if (step.instruction) {
        // Instruction without command
        stepLines.push(`   ${step.instruction}`);
      }

      lines.push(stepLines.join("\n"));
    }

    // Tips (dimmed)
    if (data.tips.length > 0) {
      lines.push(""); // blank line before tips
      for (const tip of data.tips) {
        lines.push(formatTip(tip));
      }
    }

    // Docs link (dimmed) - only show if explicitly provided and not empty
    if (data.docsUrl && data.docsUrl.length > 0) {
      lines.push("");
      lines.push(formatDocsLink(data.docsUrl));
    }

    return lines;
  }
}