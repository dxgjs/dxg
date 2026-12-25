import { note, outro } from "@dxgjs/prompts";
import type {
  OperationSummaryData,
  NextStepsData,
  OutroData,
} from "../types";
import { OperationSummaryRenderer } from "./operation-summary";
import { NextStepsRenderer } from "./next-steps";
import { OutroRenderer } from "./outro";

export class TerminalRenderer {
  static renderCompleteFlow(data: {
    summary: OperationSummaryData;
    nextSteps: NextStepsData;
    outro: OutroData;
  }): void {
    this.renderOperationSummary(data.summary);
    this.renderNextSteps(data.nextSteps);
    this.renderOutro(data.outro);
  }

  static renderOperationSummary(data: OperationSummaryData): void {
    const lines = OperationSummaryRenderer.format(data);
    note(lines.join("\n"), "Operation Summary");
  }

  static renderNextSteps(data: NextStepsData): void {
    const lines = NextStepsRenderer.format(data);
    // Skip rendering if no steps (only tips would create empty box)
    if (data.steps.length === 0) {
      return;
    }
    note(lines.join("\n"), "Next Steps");
  }

  static renderOutro(data: OutroData): void {
    const message = OutroRenderer.format(data);
    // No outro surface for dry-runs without a custom message
    if (!message) {
      return;
    }
    outro(message);
  }

  // Pure formatting methods for testability
  static formatOperationSummary(data: OperationSummaryData): string[] {
    return OperationSummaryRenderer.format(data);
  }

  static formatNextSteps(data: NextStepsData): string[] {
    return NextStepsRenderer.format(data);
  }

  static formatOutro(data: OutroData): string {
    return OutroRenderer.format(data);
  }
}