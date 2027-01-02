import type { Generator, GeneratorContext, GeneratorPrompt, FSInterface } from './types';
import type {
  PromptDefinition,
  GeneratorContext as TerminalGeneratorContext,
} from '@dxgjs/terminal';
import {
  DXGError,
  ValidationError,
  ProviderUnsupportedError,
  TemplateMissingError,
  InstallerFailureError,
  BuildBlockedError,
  SpawnError,
  isDXGError,
} from '@dxgjs/errors';
import { UnifiedPrompts } from '@dxgjs/terminal';
import { isCancel } from '@dxgjs/prompts';
import type { DependencyInstaller } from './install/types';
import type { TemplateData } from '@dxgjs/templates';

/**
 * Detection result returned by the optional detect phase.
 * Runs BEFORE prompts to inspect project state and identify conflicts/prerequisites.
 */
export interface DetectionResult<TDetection = unknown> {
  /** Inspection data for use in summary/rendering */
  inspection: unknown;
  /** Whether prerequisites are met (e.g., database exists for auth) */
  hasPrereqs: boolean;
  /** Conflict information if a conflict was detected */
  conflictInfo?: {
    hasConflict: boolean;
    message: string;
  };
  /** Additional detection-specific data */
  data?: TDetection;
}

/**
 * Verification output from the verify phase.
 */
export interface VerifyOutput {
  passed: boolean;
  failures: string[];
}

/**
 * Pipeline state accumulator that carries data through all generator phases.
 * Each phase returns Partial<PipelineState> to merge into the accumulator.
 */
export interface PipelineState<
  TAnswers = Record<string, unknown>,
  TPlan = unknown,
  TExecResult = unknown,
  TDetection = unknown,
> {
  /** User answers from prompts or CLI flags */
  answers: TAnswers;
  /** Generator context with filesystem, templates, awareness, installer, etc. */
  ctx: GeneratorContext;
  /** Detection result from the detect phase (if provided) */
  detection: DetectionResult<TDetection> | undefined;
  /** Execution plan from the plan phase */
  plan: TPlan | undefined;
  /** Execution result from the execute phase */
  execResult: TExecResult | undefined;
  /** Verification result from the verify phase */
  verification: VerifyOutput | undefined;
  /** Whether running in dry-run mode */
  dryRun: boolean;
  /** Whether running in non-interactive mode */
  nonInteractive: boolean;
  /** Whether force flag is set */
  force: boolean;
}

/**
 * Generator phases - each receives the current pipeline state and returns updates.
 */
export interface GeneratorPhases<
  TAnswers = Record<string, unknown>,
  TPlan = unknown,
  TExecResult = unknown,
  TDetection = unknown,
> {
  /** Optional detection phase - runs BEFORE prompts */
  detect?: (
    state: Pick<PipelineState<TAnswers, TPlan, TExecResult, TDetection>, 'ctx' | 'answers'>
  ) => Promise<DetectionResult<TDetection> | undefined>;

  /** Validate answers and context - throws ValidationError on failure */
  validate: (
    state: PipelineState<TAnswers, TPlan, TExecResult, TDetection>
  ) => Promise<Partial<PipelineState<TAnswers, TPlan, TExecResult, TDetection>> | void>;

  /** Create execution plan from validated answers */
  plan: (
    state: PipelineState<TAnswers, TPlan, TExecResult, TDetection>
  ) => Promise<Partial<PipelineState<TAnswers, TPlan, TExecResult, TDetection>> | void>;

  /** Execute the plan (or simulate in dry-run) */
  execute: (
    state: PipelineState<TAnswers, TPlan, TExecResult, TDetection>
  ) => Promise<Partial<PipelineState<TAnswers, TPlan, TExecResult, TDetection>> | void>;

  /** Verify execution results */
  verify: (
    state: PipelineState<TAnswers, TPlan, TExecResult, TDetection>
  ) => Promise<Partial<PipelineState<TAnswers, TPlan, TExecResult, TDetection>> | void>;

  /** Summarize and render output via TerminalRenderer */
  summarize: (state: PipelineState<TAnswers, TPlan, TExecResult, TDetection>) => Promise<void>;
}

/**
 * Configuration for the defineGenerator factory.
 */
export interface DefineGeneratorConfig<
  TAnswers = Record<string, unknown>,
  TPlan = unknown,
  TExecResult = unknown,
  TDetection = unknown,
> {
  /** Generator name (e.g., "database", "auth") */
  name: string;
  /** CLI command name (e.g., "db", "auth") */
  command: string;
  /** Human-readable description */
  description: string;
  /** Generator type for TerminalRenderer rendering */
  generatorType: 'database' | 'auth';

  /** Static prompts (used when getPrompts is not provided) */
  prompts?: GeneratorPrompt[];

  /** Dynamic prompt resolver - receives current state to conditionally determine prompts */
  getPrompts?: (
    state: Pick<
      PipelineState<TAnswers, TPlan, TExecResult, TDetection>,
      'ctx' | 'answers' | 'detection'
    >
  ) => GeneratorPrompt[] | Promise<GeneratorPrompt[]>;

  /** All pipeline phases */
  phases: GeneratorPhases<TAnswers, TPlan, TExecResult, TDetection>;

  /** Optional dry-run simulation hook - generators can override to customize dry-run behavior */
  simulateExecution?: (
    state: PipelineState<TAnswers, TPlan, TExecResult, TDetection>
  ) => Promise<Partial<PipelineState<TAnswers, TPlan, TExecResult, TDetection>> | void>;

  /** Optional: custom error handler for wrapping/transforming errors */
  onError?: (
    error: unknown,
    state: PipelineState<TAnswers, TPlan, TExecResult, TDetection>
  ) => never;

  /** Optional: cleanup function called after summarize (success or error) */
  cleanup?: (
    state: PipelineState<TAnswers, TPlan, TExecResult, TDetection>
  ) => Promise<void> | void;
}

/**
 * Merges CLI answers with defaults and validates required fields.
 */
function mergeAnswers<TAnswers extends Record<string, unknown>>(
  cliAnswers: Record<string, unknown>,
  defaults: Partial<TAnswers> = {}
): TAnswers {
  return { ...defaults, ...cliAnswers } as TAnswers;
}

/**
 * Creates a GeneratorContext from the terminal GeneratorContext and additional fields.
 */
function createGeneratorContext(
  terminalCtx: TerminalGeneratorContext,
  extra: {
    fs: FSInterface;
    templates: {
      render: (template: string, data: TemplateData) => Promise<string>;
    };
    installer?: DependencyInstaller;
  }
): GeneratorContext {
  return {
    fs: extra.fs,
    templates: extra.templates,
    awareness: terminalCtx.awareness as GeneratorContext['awareness'],
    dryRun: terminalCtx.dryRun,
    force: terminalCtx.force,
    nonInteractive: terminalCtx.nonInteractive,
    installer: extra.installer,
  };
}

/**
 * Runs the prompt resolution - either uses static prompts or calls getPrompts.
 */
async function resolvePrompts<TAnswers, TPlan, TExecResult, TDetection>(
  config: DefineGeneratorConfig<TAnswers, TPlan, TExecResult, TDetection>,
  state: PipelineState<TAnswers, TPlan, TExecResult, TDetection>
): Promise<GeneratorPrompt[]> {
  if (config.getPrompts) {
    return config.getPrompts({
      ctx: state.ctx,
      answers: state.answers,
      detection: state.detection,
    });
  }
  return config.prompts ?? [];
}

/**
 * Runs prompts via UnifiedPrompts in interactive mode, or returns CLI answers in non-interactive.
 * Runs prompts sequentially: resolves prompts, runs first prompt, updates answers, repeats.
 * This allows later prompts to depend on earlier answers (e.g., provider-specific prompts).
 */
async function runPrompts<TAnswers extends Record<string, unknown>, TPlan, TExecResult, TDetection>(
  config: DefineGeneratorConfig<TAnswers, TPlan, TExecResult, TDetection>,
  state: PipelineState<TAnswers, TPlan, TExecResult, TDetection>
): Promise<Partial<TAnswers>> {
  if (state.nonInteractive || !process.stdout.isTTY) {
    return {};
  }

  const allAnswers: Partial<TAnswers> = {};

  // Sequential prompt loop: resolve -> run first prompt -> update -> repeat
  while (true) {
    const prompts = await resolvePrompts(config, state);
    if (prompts.length === 0) {
      break;
    }

    // Run only the first prompt (sequential prompting)
    const prompt = prompts[0];
    try {
      const promptDefinitions: PromptDefinition[] = [
        {
          type: prompt.type === 'text' ? 'text' : prompt.type,
          name: prompt.name,
          message: prompt.message,
          initialValue: prompt.initialValue ?? prompt.default,
          placeholder: prompt.helpDescription,
          options: prompt.choices?.map(c => ({
            label: c.name,
            value: c.value,
            hint: c.hint,
          })),
          required: prompt.type !== 'confirm',
          validate: prompt.validate,
        },
      ];

      const answer = await UnifiedPrompts.ask(promptDefinitions, state.ctx);
      // Merge the single answer
      Object.assign(allAnswers, answer);
      // Update state for next iteration
      state = {
        ...state,
        answers: { ...state.answers, ...allAnswers } as TAnswers,
      };
    } catch (error) {
      if (isCancel(error)) {
        throw error; // Re-throw cancellation to be caught by run()
      }
      throw error;
    }
  }

  return allAnswers;
}

/**
 * Default error handler that wraps errors in DXGError types.
 */
function defaultErrorHandler(error: unknown, _state: PipelineState): never {
  if (isDXGError(error)) {
    throw error;
  }

  if (error instanceof Error) {
    // Check for common error patterns and wrap appropriately
    const message = error.message.toLowerCase();

    if (message.includes('template') && message.includes('not found')) {
      throw new TemplateMissingError(message.replace(/.*template.*?:\s*/i, ''), { cause: error });
    }

    if (message.includes('provider') && message.includes('not supported')) {
      throw new ProviderUnsupportedError(
        message.replace(/.*provider["\s]*(.*?)["\s]*is.*/i, '$1'),
        [],
        { cause: error }
      );
    }

    if (message.includes('build') && message.includes('blocked')) {
      throw new BuildBlockedError(
        message
          .match(/blocked.*?:\s*(.*)/i)?.[1]
          ?.split(',')
          .map(s => s.trim()) ?? [],
        { cause: error }
      );
    }

    if (message.includes('install') && message.includes('fail')) {
      throw new InstallerFailureError('installation', error.message, {
        cause: error,
      });
    }

    if (message.includes('spawn') || message.includes('eacces') || message.includes('enoent')) {
      throw new SpawnError('unknown', [], error.message, { cause: error });
    }

    if (
      message.includes('validation') ||
      message.includes('invalid') ||
      message.includes('required')
    ) {
      throw new ValidationError(error.message, { cause: error });
    }

    // Unknown error - wrap as DXGError
    throw new DXGError('DXG_ERR_UNKNOWN', error.message, {
      cause: error,
      expected: false,
      recoveryAction: 'abort',
    });
  }

  // Non-Error thrown
  throw new DXGError('DXG_ERR_UNKNOWN', String(error), {
    expected: false,
    recoveryAction: 'abort',
  });
}

/**
 * The defineGenerator factory function.
 *
 * Creates a Generator-compatible object with a standardized pipeline:
 * detect → validate → plan → execute → verify → summarize
 *
 * Features:
 * - Optional detect phase runs BEFORE prompts
 * - PipelineState accumulator passes data between steps
 * - Dry-run simulation hook
 * - Dynamic prompt resolution via getPrompts
 * - Proper DXGError handling and wrapping
 * - Cancellation handling via isCancel
 * - Full TypeScript generics for TAnswers, TPlan, TExecResult, TDetection
 */
export function defineGenerator<
  TAnswers extends Record<string, unknown> = Record<string, unknown>,
  TPlan = unknown,
  TExecResult = unknown,
  TDetection = unknown,
>(config: DefineGeneratorConfig<TAnswers, TPlan, TExecResult, TDetection>): Generator {
  const {
    name,
    command,
    description,
    generatorType,
    prompts: staticPrompts,
    phases,
    simulateExecution,
    onError = defaultErrorHandler,
    cleanup,
  } = config;

  // Validate required phases
  if (!phases.validate || !phases.plan || !phases.execute || !phases.verify || !phases.summarize) {
    throw new Error(
      'defineGenerator: all phases (validate, plan, execute, verify, summarize) are required'
    );
  }

  return {
    name,
    command,
    description,
    prompts: staticPrompts ?? [],
    async run(cliAnswers: Record<string, unknown>, terminalCtx: GeneratorContext) {
      // Initialize pipeline state with defaults
      const answers = mergeAnswers<TAnswers>(cliAnswers);

      // Extract flags from CLI answers and merge with context flags
      const dryRun = (cliAnswers.dryRun as boolean) ?? terminalCtx.dryRun ?? false;
      const force = (cliAnswers.force as boolean) ?? terminalCtx.force ?? false;
      const nonInteractive =
        (cliAnswers.nonInteractive as boolean) ?? terminalCtx.nonInteractive ?? false;

      // Use the full GeneratorContext passed by CLI (has fs, templates, awareness, installer)
      // Override only the flags from CLI answers
      const ctx: GeneratorContext = {
        ...terminalCtx,
        dryRun,
        force,
        nonInteractive,
      };

      // Initialize pipeline state
      let state: PipelineState<TAnswers, TPlan, TExecResult, TDetection> = {
        answers,
        ctx,
        detection: undefined,
        plan: undefined,
        execResult: undefined,
        verification: undefined,
        dryRun,
        nonInteractive,
        force,
      };

      try {
        // ============================================================
        // PHASE 0: DETECT (optional) - runs BEFORE prompts
        // ============================================================
        if (phases.detect) {
          const detection = await phases.detect({
            ctx: state.ctx,
            answers: state.answers,
          });
          if (detection) {
            state = { ...state, detection };

            // Check prerequisites
            if (!detection.hasPrereqs) {
              throw new ValidationError(
                detection.conflictInfo?.message ?? 'Prerequisites not met for this generator'
              );
            }

            // Handle conflict
            if (detection.conflictInfo?.hasConflict) {
              const { TerminalRenderer } = await import('@dxgjs/terminal');
              TerminalRenderer.renderOutro({
                success: false,
                dryRun: state.dryRun,
                generatorType,
                customMessage: `Conflict detected: ${detection.conflictInfo.message}`,
              });
              return;
            }
          }
        }

        // ============================================================
        // PHASE 1 & 2: PROMPT RESOLUTION & SEQUENTIAL PROMPTING
        // ============================================================
        // Run prompts sequentially: each prompt can depend on previous answers
        const promptAnswers = await runPrompts(config, state);
        state = {
          ...state,
          answers: { ...state.answers, ...promptAnswers } as TAnswers,
        };

        // ============================================================
        // PHASE 3: VALIDATE
        // ============================================================
        const validateResult = await phases.validate(state);
        if (validateResult) {
          state = { ...state, ...validateResult };
        }

        // ============================================================
        // PHASE 4: PLAN
        // ============================================================
        const planResult = await phases.plan(state);
        if (planResult) {
          state = { ...state, ...planResult };
        }

        // ============================================================
        // PHASE 5: EXECUTE (or simulate in dry-run)
        // ============================================================
        if (state.dryRun && simulateExecution) {
          const simulateResult = await simulateExecution(state);
          if (simulateResult) {
            state = { ...state, ...simulateResult };
          }
        } else {
          const executeResult = await phases.execute(state);
          if (executeResult) {
            state = { ...state, ...executeResult };
          }
        }

        // ============================================================
        // PHASE 6: VERIFY
        // ============================================================
        const verifyResult = await phases.verify(state);
        if (verifyResult) {
          state = { ...state, ...verifyResult };
        }

        // ============================================================
        // PHASE 7: SUMMARIZE
        // ============================================================
        await phases.summarize(state);
      } catch (error) {
        // Handle cancellation - re-throw without wrapping
        if (isCancel(error)) {
          throw error;
        }

        // Call custom error handler or default
        onError(error, state);
      } finally {
        // Optional cleanup
        if (cleanup) {
          try {
            await cleanup(state);
          } catch {
            // Cleanup errors are non-fatal
          }
        }
      }
    },
  };
}

/**
 * Helper to create a typed GeneratorContext for generators that need
 * to build it from CLI-provided context.
 */
export function createFullGeneratorContext(
  terminalCtx: TerminalGeneratorContext,
  fs: FSInterface,
  templates: {
    render: (template: string, data: TemplateData) => Promise<string>;
  },
  installer?: DependencyInstaller
): GeneratorContext {
  return createGeneratorContext(terminalCtx, { fs, templates, installer });
}

/**
 * Type helper to extract the answers type from a defineGenerator config.
 */
export type InferAnswers<T> = T extends DefineGeneratorConfig<infer A, any, any, any> ? A : never;

/**
 * Type helper to extract the plan type from a defineGenerator config.
 */
export type InferPlan<T> = T extends DefineGeneratorConfig<any, infer P, any, any> ? P : never;

/**
 * Type helper to extract the exec result type from a defineGenerator config.
 */
export type InferExecResult<T> =
  T extends DefineGeneratorConfig<any, any, infer E, any> ? E : never;

/**
 * Type helper to extract the detection type from a defineGenerator config.
 */
export type InferDetection<T> = T extends DefineGeneratorConfig<any, any, any, infer D> ? D : never;
