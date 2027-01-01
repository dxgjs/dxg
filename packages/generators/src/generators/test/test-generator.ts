import { defineGenerator, type PipelineState, type DetectionResult } from "../../define-generator";
import type { GeneratorPrompt } from "../../types";
import { ValidationError } from "@dxgjs/errors";

/**
 * Minimal test generator to verify typed stages end-to-end.
 * This generator does nothing real - it's purely for type verification.
 */

// Type definitions for the test generator
export interface TestAnswers extends Record<string, unknown> {
  name: string;
  description?: string;
  dryRun?: boolean;
}

export interface TestPlan {
  steps: string[];
  name: string;
}

export interface TestExecResult {
  completedSteps: string[];
  message: string;
}

export interface TestDetectionData {
  existingConfig: boolean;
}

export interface TestInspection {
  projectRoot: string;
  hasPackageJson: boolean;
}

// Static prompts for CLI help
export const testPrompts: GeneratorPrompt[] = [
  {
    type: "text",
    name: "name",
    message: "Test generator name",
    default: "test-generator",
    helpDescription: "Name for the test generator",
  },
  {
    type: "text",
    name: "description",
    message: "Test generator description",
    helpDescription: "Description for the test generator",
  },
];

// ============================================================
// DETECT PHASE
// ============================================================
async function detectPhase(
  state: Pick<PipelineState<TestAnswers, TestPlan, TestExecResult, TestDetectionData, TestInspection>, "ctx">,
): Promise<DetectionResult<TestDetectionData, TestInspection> | undefined> {
  const { ctx } = state;

  // Simple inspection
  const hasPackageJson = await ctx.fs.pathExists("package.json");

  return {
    inspection: {
      projectRoot: ctx.awareness.projectRoot,
      hasPackageJson,
    },
    hasPrereqs: true,
    data: {
      existingConfig: hasPackageJson,
    },
  };
}

// ============================================================
// VALIDATE PHASE
// ============================================================
async function validatePhase(
  state: PipelineState<TestAnswers, TestPlan, TestExecResult, TestDetectionData, TestInspection>,
): Promise<Partial<PipelineState<TestAnswers, TestPlan, TestExecResult, TestDetectionData, TestInspection>> | void> {
  const { answers } = state;

  if (!answers.name) {
    throw new ValidationError("Name is required for test generator");
  }
}

// ============================================================
// PLAN PHASE
// ============================================================
async function planPhase(
  state: PipelineState<TestAnswers, TestPlan, TestExecResult, TestDetectionData, TestInspection>,
): Promise<Partial<PipelineState<TestAnswers, TestPlan, TestExecResult, TestDetectionData, TestInspection>> | void> {
  const { answers } = state;

  const plan: TestPlan = {
    name: answers.name,
    steps: ["step1", "step2", "step3"],
  };

  return { plan };
}

// ============================================================
// EXECUTE PHASE (handles dry-run internally)
// ============================================================
async function executePhase(
  state: PipelineState<TestAnswers, TestPlan, TestExecResult, TestDetectionData, TestInspection>,
): Promise<Partial<PipelineState<TestAnswers, TestPlan, TestExecResult, TestDetectionData, TestInspection>> | void> {
  const { answers, ctx, plan } = state;

  // The execute phase handles dry-run internally by checking ctx.dryRun
  if (ctx.dryRun) {
    const execResult: TestExecResult = {
      completedSteps: [],
      message: `DRY-RUN: Would execute ${plan?.steps.join(", ")} for ${answers.name}`,
    };
    return { execResult };
  }

  // Real execution (simulated)
  const execResult: TestExecResult = {
    completedSteps: plan?.steps ?? [],
    message: `Executed ${plan?.steps.join(", ")} for ${answers.name}`,
  };

  return { execResult };
}

// ============================================================
// VERIFY PHASE
// ============================================================
async function verifyPhase(
  state: PipelineState<TestAnswers, TestPlan, TestExecResult, TestDetectionData, TestInspection>,
): Promise<Partial<PipelineState<TestAnswers, TestPlan, TestExecResult, TestDetectionData, TestInspection>> | void> {
  const { execResult } = state;

  const hasCompletedSteps = (execResult?.completedSteps.length ?? 0) > 0;
  const isDryRunMessage = execResult?.message?.includes("DRY-RUN") ?? false;
  const passed = hasCompletedSteps || isDryRunMessage;

  return {
    verification: {
      passed,
      failures: passed ? [] : ["No steps completed"],
    },
  };
}

// ============================================================
// SUMMARIZE PHASE
// ============================================================
async function summarizePhase(
  state: PipelineState<TestAnswers, TestPlan, TestExecResult, TestDetectionData, TestInspection>,
): Promise<void> {
  const { answers, execResult, verification, ctx } = state;

  const { TerminalRenderer } = await import("@dxgjs/terminal");

  TerminalRenderer.renderOutro({
    success: true,
    dryRun: ctx.dryRun ?? false,
    generatorType: "test",
    customMessage: undefined,
  });

  // For test purposes, we can also log
  const isDryRun = ctx.dryRun ?? false;
  console.log(`Test generator "${answers.name}" ${isDryRun ? "(dry-run)" : ""}: ${execResult?.message}`);
  console.log(`Verification: ${verification?.passed ? "PASSED" : "FAILED"}`);
}

// ============================================================
// DEFINE GENERATOR
// ============================================================

export const testGenerator = defineGenerator<
  TestAnswers,
  TestPlan,
  TestExecResult,
  TestDetectionData,
  TestInspection
>({
  name: "test",
  command: "test",
  description: "Minimal test generator for type verification",
  prompts: testPrompts,
  getPrompts: (state) => {
    const { ctx, answers } = state;
    const isInteractive = !ctx.nonInteractive && process.stdout.isTTY;

    // If non-interactive or CLI answers provided, no prompts needed
    if (!isInteractive || answers.name) {
      return [];
    }

    // Interactive mode: return the full testPrompts
    return testPrompts;
  },
  phases: {
    detect: detectPhase,
    validate: validatePhase,
    plan: planPhase,
    execute: executePhase,
    verify: verifyPhase,
    summarize: summarizePhase,
  },
});