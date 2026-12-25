import type { GeneratorContext, PromptDefinition } from "../types";
import {
  prompt,
  confirm,
  select,
  multiselect,
  text,
  isCancel,
} from "@dxgjs/prompts";

export interface OptionalMultiselectOptions {
  /** Message for the initial confirm gate (e.g., "Do you want to configure social OAuth providers?") */
  gateMessage: string;
  /** Message for the multiselect itself (shown only if gate is confirmed) */
  message: string;
  /** Options to present in the multiselect */
  options: Array<{ label: string; value: string; hint?: string }>;
  /** Pre-selected values (used when user confirms gate) */
  initialValues?: string[];
  /** Value provided via CLI flag (--social-providers, --plugins, etc.) — skips both gate and multiselect */
  flagValue?: string[];
}

/**
 * Prompts for an optional multiselect with a confirm gate.
 *
 * Flow:
 * 1. If `flagValue` is provided (CLI flag or --yes mode): return it immediately, no prompt.
 * 2. Otherwise, ask a boolean confirm gate first (default: No).
 *    - No → return `[]`, show no multiselect.
 * 3. Yes → show the multiselect with `required: true` (user explicitly opted in)
 *    and a clear hint: "Space to select, Enter to confirm".
 * 4. Handle `isCancel` consistently at both the gate and the multiselect.
 */
export async function promptOptionalMultiselect(
  options: OptionalMultiselectOptions,
  ctx: GeneratorContext,
): Promise<string[]> {
  const {
    gateMessage,
    message,
    options: msOptions,
    initialValues,
    flagValue,
  } = options;

  // 1. CLI flag provided — skip all prompts
  if (flagValue !== undefined) {
    return flagValue;
  }

  // 2. Non-interactive mode — return empty (caller handles defaults)
  const shouldPrompt =
    !ctx.nonInteractive && process.stdout.isTTY && !process.env.CI;
  if (!shouldPrompt) {
    return [];
  }

  // 3. Confirm gate — "Do you want to configure X?"
  const gateConfirmed = await confirm({
    message: gateMessage,
    initialValue: false,
  });
  if (isCancel(gateConfirmed)) {
    throw gateConfirmed;
  }

  if (!gateConfirmed) {
    // User said No — return empty array, no multiselect shown
    return [];
  }

  // 4. User said Yes — show multiselect with required: true (they opted in)
  // Add a clear hint to the message
  const multiselectMessage = `${message}`;

  const result = await multiselect({
    message: multiselectMessage,
    options: msOptions,
    initialValues,
    required: true, // User explicitly opted in via gate
  });

  if (isCancel(result)) {
    throw result;
  }

  return result as string[];
}

export class UnifiedPrompts {
  static async ask(
    definitions: PromptDefinition[],
    ctx: GeneratorContext,
  ): Promise<Record<string, unknown>> {
    // Determine if we should prompt (interactive mode)
    const shouldPrompt =
      !ctx.nonInteractive && process.stdout.isTTY && !process.env.CI;

    if (!shouldPrompt) {
      // Non-interactive mode: return empty, caller handles defaults
      return {};
    }

    // Convert PromptDefinition to @dxgjs/prompts format
    const promptQuestions = definitions.map((def) => {
      // Use initialValue, falling back to default for backward compatibility
      const initialValue =
        def.initialValue ?? (def as unknown as Record<string, unknown>).default;

      const base = {
        name: def.name,
        message: def.message,
        initialValue,
        required: def.required,
        validate: def.validate,
      };

      switch (def.type) {
        case "confirm":
          return { ...base, type: "confirm" as const, default: initialValue };
        case "select": {
          // Handle both options (PromptDefinition format) and choices (legacy format)
          const legacyChoices = (def as unknown as Record<string, unknown>)
            .choices as
            | Array<{ name: string; value: string; hint?: string }>
            | undefined;
          const sourceOptions =
            def.options ??
            legacyChoices?.map((c) => ({
              label: c.name,
              value: c.value,
              hint: c.hint,
            }));
          const mappedOptions = sourceOptions?.map((o) => ({
            label: o.label,
            value: o.value,
            hint: o.hint,
          }));
          return {
            ...base,
            type: "select" as const,
            default: initialValue,
            options: mappedOptions,
            // Include choices for backward compatibility with existing prompt definitions
            choices: mappedOptions?.map((o) => ({
              name: o.label,
              value: o.value,
              hint: o.hint,
            })),
          };
        }
        case "multiselect": {
          const mappedOptions = def.options?.map((o) => ({
            label: o.label,
            value: o.value,
            hint: o.hint,
          }));
          return {
            ...base,
            type: "multiselect" as const,
            options: mappedOptions,
            // Include choices for backward compatibility with @dxgjs/prompts (expects choices for multiselect)
            choices: mappedOptions?.map((o) => ({
              name: o.label,
              value: o.value,
              hint: o.hint,
            })),
            // Clack multiselect expects initialValues (plural) for array of initial values
            initialValues: Array.isArray(base.initialValue)
              ? base.initialValue
              : undefined,
          };
        }
        case "text":
          return {
            ...base,
            type: "text" as const,
            placeholder: def.placeholder ?? initialValue,
          };
        default:
          throw new Error(
            `Unknown prompt type: ${(def as PromptDefinition).type}`,
          );
      }
    });

    try {
      const answers = await prompt(
        promptQuestions as Parameters<typeof prompt>[0],
      );
      return answers;
    } catch (error) {
      if (isCancel(error)) {
        throw error; // Always propagate cancellation
      }
      throw error;
    }
  }

  // Convenience methods
  static async confirm(message: string, initialValue = true) {
    const result = await confirm({ message, initialValue });
    if (isCancel(result)) throw result;
    return result;
  }

  static async select(
    message: string,
    options: Array<{ label: string; value: string; hint?: string }>,
    initialValue?: string,
  ) {
    const result = await select({ message, options, initialValue });
    if (isCancel(result)) throw result;
    return result;
  }

  static async multiselect(
    message: string,
    options: Array<{ label: string; value: string; hint?: string }>,
    initialValues?: string[],
  ) {
    const result = await multiselect({ message, options, initialValues });
    if (isCancel(result)) throw result;
    return result;
  }

  static async text(
    message: string,
    placeholder?: string,
    initialValue?: string,
    validate?: (value: string | undefined) => string | Error | undefined,
  ) {
    const result = await text({ message, placeholder, initialValue, validate });
    if (isCancel(result)) throw result;
    return result;
  }

  /**
   * Prompt for an optional multiselect with a confirm gate.
   * See `promptOptionalMultiselect` for the standalone function version.
   */
  static async optionalMultiselect(
    options: OptionalMultiselectOptions,
    ctx: GeneratorContext,
  ): Promise<string[]> {
    return promptOptionalMultiselect(options, ctx);
  }
}
