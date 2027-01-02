## ADR 0001: Terminal Rendering Architecture

**Status**: Accepted
**Date**: 2026-12-09
**Author**: DXG Team

### Context

The DXG CLI generators (`dxg add db`, `dxg add auth`) previously used ad-hoc terminal output formatting scattered across multiple generator files. This led to:

1. **Inconsistent output** - Different formatting styles between auth and database generators
2. **Duplicated logic** - Similar summary/next-steps/outro rendering duplicated
3. **Hard to test** - Output mixed with business logic, no pure formatting functions
4. **Poor DX** - No structured approach to interactive prompts, cancellation handling varied

### Decision

We introduce `@dxgjs/terminal` as a new foundation package with three core components:

#### 1. TerminalRenderer (static class)

Single orchestrator for all terminal output with pure formatting methods:

- `formatOperationSummary(data: OperationSummaryData): string[]`
- `formatNextSteps(data: NextStepsData): string[]`
- `formatOutro(data: OutroData): string`
- `renderCompleteFlow(summary, nextSteps, outro): void` - convenience for generators

All formatting is pure (no side effects) for testability via snapshot tests.

#### 2. UnifiedPrompts (static class)

Batch prompting with `PromptDefinition[]` that:

- Returns empty object in non-interactive mode (`--non-interactive`, non-TTY, CI)
- Throws on cancellation (propagates Clack's cancel symbol)
- Provides convenience methods: `confirm()`, `select()`, `multiselect()`, `text()`
- Validates responses before returning

#### 3. Type Definitions

- `OperationSummaryData` - structured summary of what was done
- `NextStepsData` - array of `NextStep` objects with number, title, command/instruction, tips
- `OutroData` - success/dryRun/providerName/adapterName/clientPath/customMessage
- `GeneratorContext` - minimal context for prompts (fs, awareness, flags)

**Importers/Callers**:

- `@dxgjs/generators` (auth and database generators)
- `apps/cli` (for any CLI-level terminal output)

**Affected API**:

- New exports from `@dxgjs/terminal`: `TerminalRenderer`, `UnifiedPrompts`, `OperationSummaryData`, `NextStepsData`, `OutroData`, `GeneratorContext`, `PromptDefinition`, `NextStep`

**Data Schemas**:

- `OperationSummaryData`: title, detected, requested, created[], updated[], schemaAction, envAction, scriptsAdded[], commandsRun[], skipped[], conflicts[], errors[], warnings[], dryRun, packageManager, helperPath
- `NextStepsData`: steps[NextStep], tips[]
- `NextStep`: number, title, instruction?, command?
- `OutroData`: success, dryRun, providerName, adapterName, clientPath, customMessage

**User's verbatim instruction**: "continue jusqu'à la phase final phase 8"

### Migration Strategy

Completed in 8 phases:

1. Scaffold `@dxgjs/terminal` package
2. Extract formatters from auth generator
3. Unify renderer with pure functions
4. Migrate auth generator
5. Migrate database generator (prisma-flow.ts, index.ts)
6. Add snapshot tests for TerminalRenderer and UnifiedPrompts
7. Run full test suite, verify dry-run parity
8. Documentation & ADR

### Consequences

#### Positive

- **Consistent UX** - All generators use same output format
- **Testable** - Pure formatting functions enable snapshot testing
- **Maintainable** - Single source of truth for terminal output
- **Type-safe** - TypeScript interfaces for all data structures
- **Cancellation consistency** - All prompts throw on cancel

#### Negative

- **New dependency** - Generators now depend on `@dxgjs/terminal`
- **Migration effort** - Existing generators needed refactoring

#### Neutral

- Package is in foundations layer (no circular deps)
- Uses existing `@dxgjs/prompts` and `@dxgjs/errors`

### Alternatives Considered

1. **Keep ad-hoc formatting** - Rejected: doesn't solve consistency/testability
2. **Use a CLI framework (ink, clack directly)** - Rejected: adds heavy dependency, less control
3. **Separate packages per concern** - Rejected: over-engineering for current scope

### Related

- `@dxgjs/prompts` - Clack wrapper with headless spinner for CI
- `@dxgjs/errors` - DXGError hierarchy for structured errors
- Generator authoring guide (to be created)
