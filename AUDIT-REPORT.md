# DXG Monorepo — Generator Architecture Audit Report

**Date:** 2026-12-13  
**Scope:** Read-only audit of `@dxgjs/generators` (database, auth), CLI orchestration, and shared packages  
**Goal:** Identify duplication, hardcoded knowledge, and infrastructure gaps that would make a third generator require writing infrastructure instead of only generator-specific content.

---

## 1. Executive Summary (Top 5 Architectural Problems)

| Rank | Problem | Impact on Generator N+1 |
|------|---------|------------------------|
| **1** | **No shared flow runner** — Each generator reimplements `detect → inspect → prompt → plan → execute → verify → summarize` with different control flow, error handling, and state-passing patterns. | **HIGH** — A third generator must reimplement ~600 lines of orchestration logic (prompts, dry-run branching, cancellation handling, context wiring). |
| **2** | **Metadata lives in generator-local files, not shared packages** — Auth has `auth-meta.ts` (inline in `generators/auth/`), Database uses `@dxgjs/database-meta` (separate package). No common registry pattern. | **HIGH** — Generator 3 must decide: create `@dxgjs/xxx-meta` (duplicating database-meta structure) or inline (duplicating auth-meta pattern). Either way, new package or new conventions. |
| **3** | **Prompt definitions duplicated in structure but not in code** — Both generators define `GeneratorPrompt[]` arrays with identical field shapes (`type`, `name`, `message`, `validate`, `choices`, `helpDescription`), but validation logic, multiselect gates, and conditional prompting are reimplemented separately. | **MEDIUM-HIGH** — Generator 3 must copy-paste ~200 lines of prompt definitions + ~150 lines of flow control for conditional/gated prompts. |
| **4** | **Hardcoded dependency specs & build approvals** — Both generators embed exact package names, versions, and `requiresBuild` logic in their `plan*` functions (e.g., `argon2`, `esbuild`, `better-sqlite3`, `prisma`, `@prisma/engines`). No declarative dependency catalog. | **MEDIUM-HIGH** — Generator 3 must hand-write its dependency plan with correct build approvals, duplicating the installer integration logic. |
| **5** | **Template path resolution duplicated** — Both generators have identical `__dirname`/bundled detection logic to compute `templateBasePath` (lines 78-92 in database/index.ts, lines 312-328 in auth-meta.ts). | **MEDIUM** — Generator 3 must copy this boilerplate. Trivial to extract but currently duplicated. |

---

## 2. Duplication & Divergence Map

### 2.1 File Role × Generator Matrix

| Role | Database Generator (`packages/generators/src/generators/database/`) | Auth Generator (`packages/generators/src/generators/auth/`) | CLI / Shared |
|------|--------------------------------------------------------------------|-----------------------------------------------------------|--------------|
| **Entry point / Generator interface** | `index.ts` → `databaseGenerator: Generator` | `index.ts` → `authGenerator: Generator` | `apps/cli/src/commands/add.ts` builds `generatorMap` |
| **Flow orchestration** | `prisma-flow.ts` → `setupPrismaFlow()` | `auth-flow.ts` → `setupAuthFlow()` + `promptAuthAnswers()` | `generator-run.ts` → `prepareContext()`, `runInTargetDirectory()` |
| **Prompt definitions** | `databasePrompts: GeneratorPrompt[]` (11 prompts) | `authPrompts: GeneratorPrompt[]` (11 prompts) | `@dxgjs/prompts` wraps Clack |
| **Metadata / constants** | `@dxgjs/database-meta` (separate package) | `auth-meta.ts` (inline, ~430 lines) | — |
| **State detection** | `detect-prisma-state.ts` → `detectPrismaState()` | `detect-auth-state.ts` → `detectAuthState()` | `@dxgjs/workspace` → `detectProjectAwareness()` |
| **Deep inspection** | `inspect.ts` → `inspectDatabase()` | `inspect.ts` → `inspectAuth()` | — |
| **Planning** | `planDatabase()` → returns large inline object | `planAuth()` → returns `AuthPlan` (typed interfaces) | — |
| **Execution** | `executeDatabase()` → 1000+ lines | `executeAuth()` → 180 lines | `@dxgjs/fs`, `@dxgjs/templates`, installer seam |
| **Verification** | `verifyDatabase()` → checks Prisma client, bindings | `verifyAuth()` → checks files, Prisma client, routes, blocklist | — |
| **Summarization** | `summarizeDatabase()` → `TerminalRenderer.renderCompleteFlow()` | `summarizeAuth()` → `TerminalRenderer.renderCompleteFlow()` | `@dxgjs/terminal` |
| **Template rendering** | `ctx.templates.render()` (via `@dxgjs/templates`) | Same | `@dxgjs/templates` |
| **Env file handling** | Inline in `executeDatabase()` (400+ lines) | `writeEnvFile()` (30 lines) + `computeEnvPlan()` | `@dxgjs/fs.writeSecureFile()` |
| **Package.json scripts** | `addPackageScripts()` from `@dxgjs/fs` | Inline `addPackageScriptsToManifest()` (10 lines) | `@dxgjs/fs.addPackageScripts()` |
| **Dependency installation** | Uses `ctx.installer` (DependencyInstaller seam) | Uses `ctx.installer` but builds `DependencyPlan` inline | `@dxgjs/generators/install/` |
| **Error handling** | `@dxgjs/errors` (ValidationError, ProviderMismatchError, etc.) | Same error types | `@dxgjs/errors` |
| **Dry-run support** | Full: every step has `if (ctx.dryRun)` branch | Full: `setupAuthFlow` returns early, `index.ts` builds dry-run execResult | `CommanderOptions.dryRun` |

### 2.2 Side-by-Side Comparison by Responsibility

#### A. Flow Orchestration (`setupPrismaFlow` vs `setupAuthFlow`)

| Aspect | Database (`prisma-flow.ts:87-570`) | Auth (`auth-flow.ts:254-345`) | Classification |
|--------|-----------------------------------|------------------------------|----------------|
| **Length** | ~480 lines | ~90 lines (delegates to `index.ts`) | **SHARED** — Both implement the same 8-step sequence |
| **Detection order** | Provider validation → detect Prisma → provider mismatch → inspect | Detect auth → detect Prisma (prereq) → detect auth → conflict → inspect | **SPECIFIC** — Auth has DB prerequisite; DB does not |
| **Prompt handling** | Sequential, conditional per-field (provider → databaseUrl → skills → scripts → helper) | Batched via `UnifiedPrompts.ask()` + 2 gated multiselects + 1 conditional confirm | **SHARED** — Same intent, different implementation |
| **Dry-run** | Full simulation with `wouldRun` commands | Early return in flow; dry-run execResult built in `index.ts` | **SHARED** — Same contract, different placement |
| **Cancellation** | `UnifiedPrompts.ask()` throws; caught at top level | Same | **SHARED** — Identical |
| **Error gating** | 3 gates (empty prisma dir, version conflict, provider mismatch) | 1 gate (auth conflict) | **SPECIFIC** — Domain-specific |

**Verdict:** The 8-step skeleton is **identical in intent** (detect → inspect → prompt → plan → execute → verify → summarize). Database inlines more in the flow file; Auth delegates to `index.ts`. A shared `runGeneratorFlow()` with declarative step configuration would eliminate ~500 lines of duplication.

---

#### B. Prompt Definitions (`databasePrompts` vs `authPrompts`)

| Aspect | Database (`index.ts:151-239`) | Auth (`index.ts:73-210`) | Classification |
|--------|------------------------------|--------------------------|----------------|
| **Structure** | `GeneratorPrompt[]` (11 items) | `GeneratorPrompt[]` (11 items) | **SHARED** — Same type |
| **Validation functions** | `validateRelativeTsPath` (inline, line 102-110) | `validateRelativeTsPath` + `validateRelativeDirPath` (inline, lines 52-71) | **SHARED** — Identical regex, duplicated |
| **Conditional prompts** | `databaseUrl` only if no existing DATABASE_URL; `helperPath` auto-reuse logic | `enableEmailVerification` only if `enableEmailPassword`; gated multiselects for OAuth/plugins | **SHARED** — Same pattern, reimplemented |
| **Multiselect** | `promptCustomScripts()` (lines 597-619) | `promptOptionalMultiselect()` from `@dxgjs/terminal` (2 gates) | **DIVERGENT** — Auth uses shared util; DB has custom |
| **Default values** | Dynamic (provider-dependent placeholder) | Static constants from `auth-meta` | **SPECIFIC** — Domain-dependent |

**Verdict:** The `GeneratorPrompt` type is shared, but **every generator reimplements validation, conditional logic, and multiselect gating**. A shared `PromptBuilder` with declarative conditional rules would eliminate this.

---

#### C. Metadata / Constants

| Aspect | Database (`@dxgjs/database-meta`) | Auth (`auth-meta.ts`) | Classification |
|--------|-----------------------------------|----------------------|----------------|
| **Location** | Separate package (`packages/database-meta/`) | Inline in `generators/auth/auth-meta.ts` | **DIVERGENT** |
| **Provider/option definitions** | `providerData` (7 providers), `databaseScriptCatalog` | `oauthProviders` (7), `emailProviderPresets` (5), `authScriptCatalog` | **SHARED** — Same pattern: array of objects with `key`, `displayName`, env vars, hints |
| **Dependency specs** | In `providerData` per provider (`devDependencies`, `dependencies`) | `authDependencies`, `authDevDependencies`, `authBuildApprovalNames` (top-level) | **SHARED** — Same concept |
| **Path constants** | `paths.ts` → `DEFAULT_GENERATOR_OUTPUT`, `DEFAULT_HELPER_PATH`, `PRISMA_CONFIG_PATH` | Top of `auth-meta.ts` → 20+ path constants | **SHARED** — Same concept |
| **Version pins** | `version.ts` → `PRISMA_PINNED_VERSION`, `PRISMA_CLI_VERSION` | `BETTER_AUTH_VERSION` constant | **SHARED** — Same concept |
| **Template path resolution** | In `database/index.ts:78-92` | In `auth-meta.ts:312-328` | **SHARED** — **Identical boilerplate** |
| **Env placeholders** | `providerPlaceholders` (per provider) | `placeholderSecrets` (flat object) | **SHARED** — Same concept |
| **Import path computation** | `imports.ts` → `computeRelativeImport`, `computeFileImport` | Inline in `computeAuthTemplateData()` | **SHARED** — Auth reimplements |
| **Schema utilities** | `schema-utils.ts`, `provider-detection.ts` | Inline in `merge-schema.ts`, `inspect.ts` | **SPECIFIC** — Different domains |

**Verdict:** **Database has a proper shared package; Auth does not.** Both define the same *kinds* of metadata (providers, scripts, paths, versions, placeholders, import computation). The correct design is **either one package per domain OR a single generic registry** — not a mix.

---

#### D. Planning (`planDatabase` vs `planAuth`)

| Aspect | Database (`index.ts:278-595`) | Auth (`index.ts:331-362` + helpers) | Classification |
|--------|------------------------------|-------------------------------------|----------------|
| **Return type** | Large inline object (320 lines) | `AuthPlan` interface (typed, 6 sub-plans) | **DIVERGENT** — Auth is better structured |
| **Dependency plan** | Computed inline with `requiresBuild` logic per spec | `computeDependencyPlan()` → simple arrays + static `buildApprovals` | **SHARED** — Both compute install batches from inspection |
| **Idempotence markers** | `initRequired`, `prismaDeclarationsSatisfied`, `declaredProviderDepsDropped`, `generatorOutput` | None explicit (relies on inspection `*Missing`/`*Satisfied` arrays) | **SHARED** — Same intent, DB more explicit |
| **File plan** | `filesToCreate` array with `path`, `templatePath`, `data` | `filePlan` array with `action`, `reason`, `special: "schema"` | **SHARED** — Same concept, different structure |
| **Schema plan** | `generatorOutput` + `prismaInitOutput` (Prisma-specific) | `schemaPlan` with `action: "merged"\|"generated"`, `addedModels[]` | **SPECIFIC** — DB: Prisma init; Auth: merge/generate |
| **Env plan** | `decideEnvDatabaseUrl()` from `database-meta` → `EnvDecisionOutput` | `computeEnvPlan()` → `EnvPlan` with `varsToAdd`, `varsToUpdate` | **SHARED** — Same concept, different implementation |
| **Script plan** | `resolveDatabaseScripts()` → selected script names | `computeScriptPlan()` → `scriptsToAdd` object | **SHARED** — Same concept |
| **Verification plan** | Implicit in `verifyDatabase()` | Explicit `verificationPlan` with `filesToVerify[]`, `commandsToRun[]` | **SHARED** — Auth better structured |

**Verdict:** Auth's `AuthPlan` with typed sub-plans is **superior**. Database's inline object is harder to test and extend. Both compute the same *categories* of plans.

---

#### E. Execution (`executeDatabase` vs `executeAuth`)

| Aspect | Database (`index.ts:857-1857`) | Auth (`index.ts:787-963`) | Classification |
|--------|------------------------------|--------------------------|----------------|
| **Length** | ~1000 lines | ~180 lines | **DIVERGENT** — DB does much more |
| **Dependency install** | Full installer seam with spinner, build approvals, blocked build detection | Same installer seam but simpler plan | **SHARED** — Both use `ctx.installer` |
| **Env handling** | 400 lines of additive `.env` reconciliation, placeholder replacement, `.gitignore` gating | 30 lines `writeEnvFile()` — simple append/create | **SHARED** — Same file, DB far more sophisticated |
| **Prisma init** | Complex: `buildPrismaInitArgs`, `@antfu/ni` resolution, dlx workaround, pnpm build approvals | N/A (Auth merges schema instead) | **SPECIFIC** |
| **Schema handling** | `prisma init` (creates schema) → `prisma db push` (SQLite) → `prisma generate` | Write merged schema → `prisma generate` → `routes:generate` → `update:blocklist` | **SPECIFIC** |
| **Template rendering** | Loop over `filesToCreate` with content comparison, `normalizeContent` | Loop over `filePlan` with `action` check, `ctx.templates.render()` | **SHARED** — Same pattern, DB has conflict/skip logic |
| **Package.json scripts** | `addPackageScripts()` from `@dxgjs/fs` (proper reconciliation) | Inline `addPackageScriptsToManifest()` (naive merge) | **SHARED** — **DB uses shared util; Auth reimplements poorly** |

**Verdict:** Database's execution is **much more robust** (idempotent env, proper script reconciliation, conflict detection). Auth's is simpler but has gaps (naive script merge, no conflict detection for scripts). **Both should use shared execution utilities.**

---

#### F. Verification

| Aspect | Database (`index.ts:1860-1926`) | Auth (`index.ts:1017-1061`) | Classification |
|--------|--------------------------------|---------------------------|----------------|
| **Files checked** | DXG-owned app files + generated Prisma client + better-sqlite3 binding | 7 auth files + Prisma client + generated routes + blocklist + env placeholders | **SHARED** — Both verify generated artifacts |
| **Prisma client** | Dynamic path from `plan.generatorOutput` | Hardcoded `node_modules/.prisma/client/index.js` + fallback | **SHARED** — DB correct; Auth fragile |
| **Native bindings** | Checks `better-sqlite3` binding (version-aware) | N/A | **SPECIFIC** |
| **Env placeholders** | N/A | Checks all `placeholderSecrets` keys for placeholder values | **SHARED** — Auth does this; DB doesn't need to |

**Verdict:** Both verify generated artifacts. **Auth's verification plan is declarative; DB's is imperative.** Declarative is better for testability.

---

#### G. Summarization (Both use `TerminalRenderer.renderCompleteFlow`)

| Aspect | Database (`index.ts:1928-2134`) | Auth (`index.ts:1067-1279`) | Classification |
|--------|--------------------------------|---------------------------|----------------|
| **Data structure** | `SummarizeDatabaseOptions` (38 fields) | `AuthSummaryData` (25 fields) | **SHARED** — Both map to `OperationSummaryData` / `NextStepsData` / `OutroData` |
| **Command normalization** | Strips `$`, prepends package manager | Same | **SHARED** — Duplicated logic |
| **Next steps** | Conditional on `envWrotePlaceholder`, `isSqlite`, `userProvidedDatabaseUrl` | Fixed steps + conditional OAuth/email blocks | **SHARED** — Same pattern |
| **Outro message** | Dynamic with provider, schema status, client path | Dynamic with providers, plugins, email, middleware | **SHARED** — Same pattern |

**Verdict:** Both correctly delegate to `TerminalRenderer`. The **mapping logic is duplicated** (~200 lines each). A shared `buildSummaryData()` helper would eliminate this.

---

#### H. Template Path Resolution (Boilerplate)

| File | Lines | Code |
|------|-------|------|
| `database/index.ts` | 78-92 | `__filename` → `__dirname` → `isBundled` → `templateBasePath` |
| `auth-meta.ts` | 312-328 | **Identical logic** |

**Classification:** **SHARED** — Trivial to extract to `@dxgjs/templates` or a shared util.

---

#### I. Dependency Installation (Installer Seam)

Both generators use `ctx.installer` (type `DependencyInstaller` from `@dxgjs/generators/install/types.ts`). The **installer itself is shared** (created in `generator-run.ts:222`). However:

- Database builds `DependencyPlan` with `requiresBuild` per spec (lines 450-477)
- Auth builds `DependencyPlan` inline with hardcoded `requiresBuild` array (lines 816-834)

**Classification:** **SHARED** — The `requiresBuild` logic should be declarative in the dependency catalog, not reimplemented per generator.

---

### 2.3 Summary: SHARED vs SPECIFIC

| Responsibility | SHARED (fix in one → fix in other) | SPECIFIC (legitimately different) |
|----------------|-----------------------------------|----------------------------------|
| Flow orchestration skeleton | ✅ | |
| Prompt definition structure & conditional logic | ✅ | |
| Validation functions (`validateRelativeTsPath`) | ✅ | |
| Metadata pattern (providers, scripts, paths, versions, placeholders) | ✅ | |
| Template path resolution boilerplate | ✅ | |
| Dependency plan structure + `requiresBuild` logic | ✅ | |
| Env file additive reconciliation | ✅ | |
| Package.json script reconciliation | ✅ | |
| Template rendering with conflict/skip | ✅ | |
| Verification of generated artifacts | ✅ | |
| Summarization mapping to TerminalRenderer | ✅ | |
| Command normalization for dry-run | ✅ | |
| Prisma init / schema generation | | ✅ (DB only) |
| Better Auth schema merge | | ✅ (Auth only) |
| OAuth / email provider config | | ✅ (Auth only) |
| Database provider config | | ✅ (DB only) |
| Native binding verification | | ✅ (DB only) |
| Auth-specific routes/blocklist generation | | ✅ (Auth only) |

**Key finding:** ~80% of generator code is **SHARED infrastructure** implemented differently. Only ~20% is domain-specific.

---

## 3. Gap List — What Generator 3 (e.g., "i18n") Would Require Today

For each item: **(a) = generator-specific content (acceptable)**, **(b) = infrastructure that should already exist (gap)**.

| # | File / Artifact | Description | (a)/(b) |
|---|-----------------|-------------|---------|
| 1 | `packages/generators/src/generators/i18n/index.ts` | Generator entry point implementing `Generator` interface | (a) |
| 2 | `packages/generators/src/generators/i18n/i18n-flow.ts` | Flow orchestration: detect → inspect → prompt → plan → execute → verify → summarize (~500 lines) | **(b)** |
| 3 | `packages/generators/src/generators/i18n/auth-meta.ts` equivalent | Metadata: providers (locales?), scripts, paths, versions, placeholders, import computation | **(b)** — No shared registry pattern |
| 4 | Prompt definitions (`i18nPrompts: GeneratorPrompt[]`) | 8-12 prompts with validation, conditionals, multiselect gates | **(b)** — No shared `PromptBuilder` |
| 5 | `validateRelativeTsPath` / `validateRelativeDirPath` | Path validation regex + logic | **(b)** — Duplicated in both generators |
| 6 | `planI18n()` returning `I18nPlan` | Dependency plan, file plan, schema plan (if any), env plan, script plan, verification plan | **(b)** — No shared plan types or builder |
| 7 | `executeI18n()` | Dependency install, env handling, template rendering, script reconciliation | **(b)** — No shared execution utilities |
| 8 | `verifyI18n()` | Check generated files, artifacts | **(b)** — No shared verifier framework |
| 9 | `summarizeI18n()` | Map to `OperationSummaryData`, `NextStepsData`, `OutroData` | **(b)** — Duplicated mapping logic |
| 10 | Template path resolution boilerplate | `__dirname` → `isBundled` → `templateBasePath` | **(b)** — Trivial shared util |
| 11 | `requiresBuild` logic for i18n deps | Determine which deps need build approval | **(b)** — Should be in dependency catalog |
| 12 | Env variable definitions & placeholders | e.g., `DEFAULT_LOCALE`, `SUPPORTED_LOCALES` | (a) |
| 13 | Dependency specs (names, versions) | e.g., `next-intl@^3.x`, `i18next@^23.x` | (a) |
| 14 | Template files (`.tmpl`) | Generator-specific templates | (a) |
| 15 | CLI subcommand registration | `dxg add i18n` with options | (a) — But CLI help generation is shared |
| 16 | Generator registration in `packages/generators/src/index.ts` | Add to `generators` array | (a) |
| 17 | `docs:sync` integration | Auto-update READMEs from generator metadata | **(b)** — Requires generator to follow metadata conventions |

**Total gaps (b): 11 out of 17 items** — Generator 3 must write ~1500 lines of infrastructure that should be shared.

---

## 4. Proposed Target Architecture

### 4.1 Package List (Post-Refactor)

```
dxg/
├── apps/cli/                    # @dxgjs/cli — unchanged
├── packages/
│   ├── generators/              # @dxgjs/generators — THIN registry + shared flow runner
│   │   ├── src/
│   │   │   ├── flow/            # NEW: shared flow runner
│   │   │   │   ├── runGeneratorFlow.ts      # Orchestrates detect→inspect→prompt→plan→execute→verify→summarize
│   │   │   │   ├── steps/
│   │   │   │   │   ├── detect.ts            # Shared detection interface
│   │   │   │   │   ├── inspect.ts           # Shared inspection interface
│   │   │   │   │   ├── prompt.ts            # Shared prompting (UnifiedPrompts + PromptBuilder)
│   │   │   │   │   ├── plan.ts              # Shared plan types + builder
│   │   │   │   │   ├── execute.ts           # Shared execution utilities
│   │   │   │   │   ├── verify.ts            # Shared verification framework
│   │   │   │   │   └── summarize.ts         # Shared summarization builder
│   │   │   ├── types.ts       # Generator, GeneratorContext, GeneratorPrompt (existing)
│   │   │   ├── index.ts       # Registry: generators = [databaseGenerator, authGenerator, ...]
│   │   │   └── generators/    # Domain generators (THIN — only domain-specific content)
│   │   │       ├── database/
│   │   │       │   ├── index.ts          # Exports: databaseGenerator (delegates to flow runner)
│   │   │       │   ├── database-meta.ts  # MOVED from @dxgjs/database-meta (or re-exports)
│   │   │       │   ├── detect.ts         # detectDatabaseState()
│   │   │       │   ├── inspect.ts        # inspectDatabase()
│   │   │       │   ├── plan.ts           # planDatabase() → returns Plan<DatabasePlan>
│   │   │       │   ├── execute.ts        # executeDatabase() → uses shared exec utils
│   │   │       │   ├── verify.ts         # verifyDatabase() → uses shared verifier
│   │   │       │   ├── summarize.ts      # summarizeDatabase() → uses shared builder
│   │   │       │   └── templates/        # .tmpl files
│   │   │       ├── auth/
│   │   │       │   ├── index.ts
│   │   │       │   ├── auth-meta.ts      # MOVED from generators/auth/auth-meta.ts
│   │   │       │   ├── detect.ts
│   │   │       │   ├── inspect.ts
│   │   │       │   ├── plan.ts
│   │   │       │   ├── execute.ts
│   │   │       │   ├── verify.ts
│   │   │       │   ├── summarize.ts
│   │   │       │   └── templates/
│   │   │       └── i18n/         # NEW generator — only domain files
│   │   └── install/             # @dxgjs/generators/install — unchanged (DependencyInstaller)
│   ├── terminal/                # @dxgjs/terminal — unchanged (TerminalRenderer, UnifiedPrompts)
│   ├── prompts/                 # @dxgjs/prompts — unchanged (Clack wrapper)
│   ├── errors/                  # @dxgjs/errors — unchanged
│   ├── fs/                      # @dxgjs/fs — unchanged (addPackageScripts, etc.)
│   ├── templates/               # @dxgjs/templates — ADD: template path resolution util
│   ├── workspace/               # @dxgjs/workspace — unchanged
│   ├── database-meta/           # @dxgjs/database-meta — DEPRECATE: merge into generators/database/
│   └── scripts/                 # @dxgjs/scripts — docs-sync updated for new metadata location
```

### 4.2 Concrete `Generator` Contract (TypeScript)

```typescript
// packages/generators/src/types.ts (enhanced)

/** Declarative step configuration — generators declare WHAT, flow runner does HOW */
export interface GeneratorStepConfig {
  /** Unique step ID for logging/dry-run */
  id: string;
  /** Human-readable title for spinner/UI */
  title: string;
  /** Async function: (context, previousStepsOutput) => stepOutput */
  run: (ctx: GeneratorContext, prev: Record<string, unknown>) => Promise<unknown>;
  /** Optional: skip in dry-run (default: false — dry-run simulates) */
  dryRunSimulate?: boolean;
  /** Optional: run only if condition met (e.g., provider === "sqlite") */
  when?: (ctx: GeneratorContext, prev: Record<string, unknown>) => boolean;
}

/** Generator declares its steps; flow runner executes them in order */
export interface Generator {
  name: string;
  command: string;
  description: string;
  /** Prompt definitions — used by flow runner for interactive + CLI help */
  prompts: GeneratorPrompt[];
  /** Step declarations — replaces imperative run() method */
  steps: GeneratorStepConfig[];
  /** Domain-specific metadata for docs-sync, help, etc. */
  meta: GeneratorMeta;
}

/** Metadata for docs-sync, CLI help, marketplace */
export interface GeneratorMeta {
  /** Package manager dependencies (declarative catalog) */
  dependencies: DependencySpec[];
  devDependencies: DependencySpec[];
  /** Environment variables this generator manages */
  envVars: EnvVarSpec[];
  /** Files this generator owns (for conflict detection, verification) */
  ownedFiles: OwnedFileSpec[];
  /** Package.json scripts this generator manages */
  scripts: ScriptSpec[];
  /** Verification checks (declarative) */
  verification: VerificationSpec[];
}

/** Declarative dependency spec (replaces inline requiresBuild logic) */
export interface DependencySpec {
  spec: string;                    // "prisma@^7.10.1"
  requiresBuild?: boolean;         // true for native addons
  reason?: string;                 // "Prisma schema engine binary"
  approvalOnly?: boolean;          // transitive dep needing approval
}

/** Declarative env var spec */
export interface EnvVarSpec {
  name: string;                    // "DATABASE_URL"
  placeholder?: string;            // "postgresql://user:pass@host:5432/db"
  description: string;             // "PostgreSQL connection string"
  generatorOwned: boolean;         // true = DXG manages; false = user manages
}

/** Declarative owned file spec */
export interface OwnedFileSpec {
  path: string;                    // "lib/prisma.ts" or "prisma/schema.prisma"
  template: string;                // "lib-prisma.ts.tmpl" or "prisma-schema.prisma.tmpl"
  generatorOwned: boolean;         // true = DXG writes; false = Prisma CLI writes
  conflictStrategy?: "error" | "skip" | "merge"; // default: "error"
}

/** Declarative script spec */
export interface ScriptSpec {
  name: string;                    // "db:push"
  command: string;                 // "prisma db push"
  generatorOwned: boolean;         // true = DXG adds to package.json
}

/** Declarative verification spec */
export interface VerificationSpec {
  type: "file-exists" | "command-succeeds" | "content-matches" | "custom";
  target: string;                  // file path or command
  expected?: string;               // for content-matches
  custom?: (ctx: GeneratorContext) => Promise<string[]>; // returns failures
}
```

### 4.3 Shared Flow Runner Responsibilities

`runGeneratorFlow(generator: Generator, cliAnswers, context: GeneratorContext): Promise<void>`

1. **Context preparation** — Already in `generator-run.ts:prepareContext()` (keep)
2. **Detection step** — Run generator's detect step (or shared `detectProjectAwareness`)
3. **Inspection step** — Run generator's inspect step; pass result to subsequent steps
4. **Prompting** —
   - Build prompt list from `generator.prompts` + conditional rules from `meta`
   - Use `UnifiedPrompts.ask()` for interactive; merge CLI answers for non-interactive
   - Handle cancellation uniformly (throw, caught at top level)
5. **Planning** — Run generator's plan step; validate output against `Plan` schema
6. **Execution** — Run generator's execute step with shared utilities:
   - `installDependencies(plan.dependencyPlan, ctx)` — uses installer seam
   - `reconcileEnv(plan.envPlan, ctx)` — additive, placeholder-aware, .gitignore gating
   - `renderTemplates(plan.filePlan, ctx)` — with conflict detection, `normalizeContent`
   - `reconcileScripts(plan.scriptPlan, ctx)` — uses `addPackageScripts()` from `@dxgjs/fs`
   - `runCommands(plan.commandPlan, ctx)` — spinner + `executeCommand` + output capture
7. **Verification** — Run declarative `generator.meta.verification` checks + generator's custom verify
8. **Summarization** — Build `OperationSummaryData`/`NextStepsData`/`OutroData` from:
   - Step outputs (created/updated/skipped/conflicts/errors/warnings)
   - `generator.meta` for next steps (env vars, scripts, commands)
   - Call `TerminalRenderer.renderCompleteFlow()`
9. **Dry-run simulation** — For each step with `dryRunSimulate: true`, record `wouldRun` commands instead of executing
10. **Error handling** — Wrap in try/catch; format via `@dxgjs/errors`; bug report URL for unexpected errors

### 4.4 Dependency Rules (Enforced by Architecture)

| Rule | Enforcement |
|------|-------------|
| Generators never import other generators | ESLint rule: `no-restricted-imports` with patterns `../database/**`, `../auth/**` |
| Shared code never imports generator code | Package boundary: `@dxgjs/generators/flow` has no deps on `generators/*` |
| CLI only orchestrates (no domain logic) | CLI imports only `Generator` type and `generators` registry |
| Domain metadata lives in generator's folder | `generators/<name>/<name>-meta.ts` — not separate package |
| All shared utilities in `@dxgjs/generators/flow/steps/` | Import path convention |

---

## 5. Migration Plan (Small, Independently Mergeable Steps)

Each step includes: **Goal**, **Files Touched**, **Risk**, **Verification**, **Behavioral Parity**.

### Step 1: Extract Shared Prompt Validation Utilities
- **Goal:** Eliminate duplicated `validateRelativeTsPath` / `validateRelativeDirPath`
- **Files:** New `packages/generators/src/flow/steps/prompt/validators.ts`; update `database/index.ts`, `auth/index.ts`, `auth-flow.ts`
- **Risk:** LOW — Pure functions, no behavior change
- **Verification:** `pnpm test` (existing prompt tests), `pnpm typecheck`
- **Parity:** Both generators use identical validation logic (already identical regex)

### Step 2: Extract Template Path Resolution to `@dxgjs/templates`
- **Goal:** Single source for `templateBasePath` computation
- **Files:** New `packages/templates/src/resolve-template-path.ts`; update `database/index.ts`, `auth-meta.ts`
- **Risk:** LOW — Pure function, identical logic in both places
- **Verification:** `pnpm build`, `pnpm test` (template rendering tests)
- **Parity:** Both generators resolve templates identically

### Step 3: Create Shared `PromptBuilder` with Declarative Conditionals
- **Goal:** Replace imperative prompt logic in both generators with declarative config
- **Files:** New `packages/generators/src/flow/steps/prompt/prompt-builder.ts`; update `database/index.ts` (prompt defs), `auth/index.ts` (prompt defs), `auth-flow.ts` (remove `promptAuthAnswers`)
- **Risk:** MEDIUM — Changes prompt flow; must test interactive + non-interactive + dry-run
- **Verification:** `pnpm test` (prompt flow tests), manual `dxg add db --dry-run`, `dxg add auth --dry-run`
- **Parity:** Snapshot tests for prompt sequences; CLI help output unchanged

### Step 4: Unify Metadata Pattern — Move `auth-meta.ts` to Generator Folder, Deprecate `@dxgjs/database-meta`
- **Goal:** Single metadata pattern (per-generator folder, not separate package)
- **Files:** Move `packages/generators/src/generators/auth/auth-meta.ts` → same location (already there); create `packages/generators/src/generators/database/database-meta.ts` re-exporting from `@dxgjs/database-meta` temporarily; update imports in database generator
- **Risk:** LOW — Just file moves + re-exports
- **Verification:** `pnpm build`, `pnpm test`, `pnpm docs:sync:check`
- **Parity:** All metadata imports resolve to same content

### Step 5: Define Shared Plan Types + `PlanBuilder` in `@dxgjs/generators/flow/steps/plan/`
- **Goal:** Replace inline plan objects with typed `Plan<T>` structure
- **Files:** New `plan/types.ts`, `plan/builder.ts`; update `database/index.ts` (`planDatabase`), `auth/index.ts` (`planAuth`)
- **Risk:** MEDIUM — Refactors core planning logic; must preserve idempotence markers
- **Verification:** `pnpm test` (planning tests), `pnpm check:ci`, snapshot tests for plan output
- **Parity:** `planDatabase` and `planAuth` return same field categories; existing exec/verify use same data

### Step 6: Create Shared Execution Utilities in `@dxgjs/generators/flow/steps/execute/`
- **Goal:** Extract `installDependencies`, `reconcileEnv`, `renderTemplates`, `reconcileScripts`, `runCommands`
- **Files:** New `execute/utils.ts`; update `database/index.ts` (`executeDatabase`), `auth/index.ts` (`executeAuth`)
- **Risk:** HIGH — Core execution logic; env handling, script reconciliation, conflict detection
- **Verification:** `pnpm test` (execution tests), `pnpm check:ci`, **e2e tests** (`database-fresh.e2e.ts`, `database-scenarios.e2e.ts`, `database-security.e2e.ts`), manual `dxg add db`, `dxg add auth`
- **Parity:** Behavioral tests for idempotence (rerun = noop), conflict detection, env placeholder replacement, .gitignore gating

### Step 7: Create Shared Verification Framework in `@dxgjs/generators/flow/steps/verify/`
- **Goal:** Declarative verification specs + custom verifiers
- **Files:** New `verify/framework.ts`; update `database/index.ts` (`verifyDatabase`), `auth/index.ts` (`verifyAuth`)
- **Risk:** MEDIUM — Changes verification logic; must catch all existing checks
- **Verification:** `pnpm test` (verification tests), e2e tests, manual verification after `dxg add`
- **Parity:** All existing verification checks pass; new framework catches same failures

### Step 8: Create Shared Summarization Builder in `@dxgjs/generators/flow/steps/summarize/`
- **Goal:** Eliminate duplicated mapping to `TerminalRenderer` types
- **Files:** New `summarize/builder.ts`; update `database/index.ts` (`summarizeDatabase`), `auth/index.ts` (`summarizeAuth`)
- **Risk:** LOW — Pure data transformation; TerminalRenderer output unchanged
- **Verification:** `pnpm test` (snapshot tests for terminal output), `pnpm check:ci`
- **Parity:** Snapshot tests for Operation Summary, Next Steps, Outro — **exact match**

### Step 9: Implement `runGeneratorFlow()` in `@dxgjs/generators/flow/runGeneratorFlow.ts`
- **Goal:** Single flow runner that executes declarative steps
- **Files:** New `runGeneratorFlow.ts`; update `database/prisma-flow.ts` → thin wrapper, `auth/auth-flow.ts` → thin wrapper, `database/index.ts` (run), `auth/index.ts` (run)
- **Risk:** HIGH — Replaces both flow orchestrators
- **Verification:** `pnpm test` (all generator tests), **full e2e suite**, `pnpm check:ci`, manual `dxg add db`, `dxg add auth`, `dxg add db --dry-run`, `dxg add auth --dry-run`
- **Parity:** **Behavioral snapshot tests** for complete flow (prompts → summary) before/after refactor

### Step 10: Convert Generators to Declarative `Generator` Contract
- **Goal:** Each generator exports `Generator` with `steps[]` + `meta`; no imperative `run()`
- **Files:** Update `database/index.ts`, `auth/index.ts` to new contract; remove `prisma-flow.ts`, `auth-flow.ts`
- **Risk:** MEDIUM — Final integration step
- **Verification:** `pnpm test`, `pnpm check:ci`, e2e suite, `pnpm docs:sync`
- **Parity:** Identical CLI behavior

### Step 11: Remove `@dxgjs/database-meta` Package (After Step 4 Transition Complete)
- **Goal:** Eliminate separate package; metadata lives in generator folder
- **Files:** Delete `packages/database-meta/`; update `pnpm-workspace.yaml`, `package.json`, `tsconfig.json`, import paths
- **Risk:** LOW — After all imports migrated
- **Verification:** `pnpm build`, `pnpm test`, `pnpm check:ci`

---

## 6. Definition of Done — Adding a New Generator After Refactor

A new generator (e.g., `i18n`) is **done** when:

### Files to Create (Generator-Specific Content Only)
- [ ] `packages/generators/src/generators/i18n/index.ts` — Exports `i18nGenerator: Generator`
- [ ] `packages/generators/src/generators/i18n/i18n-meta.ts` — Domain metadata (locales, providers, paths, versions, placeholders, deps, env vars, scripts, owned files, verification specs)
- [ ] `packages/generators/src/generators/i18n/detect.ts` — `detectI18nState(ctx)` → `I18nState`
- [ ] `packages/generators/src/generators/i18n/inspect.ts` — `inspectI18n(ctx)` → `I18nInspection`
- [ ] `packages/generators/src/generators/i18n/plan.ts` — `planI18n(answers, ctx, inspection)` → `Plan<I18nPlan>`
- [ ] `packages/generators/src/generators/i18n/execute.ts` — `executeI18n(answers, ctx, plan)` → uses shared exec utils
- [ ] `packages/generators/src/generators/i18n/verify.ts` — `verifyI18n(answers, ctx, plan)` → uses shared verifier
- [ ] `packages/generators/src/generators/i18n/summarize.ts` — `summarizeI18n(data)` → uses shared builder
- [ ] `packages/generators/src/generators/i18n/templates/*.tmpl` — Template files

### Registration (One Line Each)
- [ ] Add `i18nGenerator` to `generators` array in `packages/generators/src/index.ts`
- [ ] Add CLI subcommand in `apps/cli/src/commands/add.ts` (follows `authCmd`/`dbCmd` pattern — auto-generated from `meta` in future)

### Declarative Metadata (In `i18n-meta.ts`)
- [ ] `dependencies: DependencySpec[]` — with `requiresBuild`, `reason`, `approvalOnly`
- [ ] `devDependencies: DependencySpec[]`
- [ ] `envVars: EnvVarSpec[]` — with `placeholder`, `description`, `generatorOwned`
- [ ] `ownedFiles: OwnedFileSpec[]` — with `template`, `conflictStrategy`
- [ ] `scripts: ScriptSpec[]` — with `command`, `generatorOwned`
- [ ] `verification: VerificationSpec[]` — declarative checks

### What NOT to Write (Infrastructure Already Exists)
- ❌ Flow orchestration (`detect → inspect → prompt → plan → execute → verify → summarize`)
- ❌ Prompt handling (interactive, non-interactive, dry-run, cancellation, conditional prompts)
- ❌ Template path resolution
- ❌ Dependency installation (installer seam, build approvals, blocked build detection)
- ❌ Env file reconciliation (additive, placeholder replacement, .gitignore gating)
- ❌ Template rendering with conflict/skip/normalizeContent
- ❌ Package.json script reconciliation (using `@dxgjs/fs.addPackageScripts`)
- ❌ Command execution with spinner + output capture
- ❌ Verification framework (file exists, command succeeds, content matches)
- ❌ Summarization mapping to `TerminalRenderer`
- ❌ Dry-run simulation
- ❌ Error handling / bug report URLs
- ❌ CLI help generation (from `prompts` + `meta`)

### Verification Gates
- [ ] `pnpm typecheck` passes
- [ ] `pnpm test` passes (unit + generator tests)
- [ ] `pnpm check:ci` passes
- [ ] `dxg add i18n --dry-run` shows correct Operation Summary + Next Steps
- [ ] `dxg add i18n` (interactive) works end-to-end
- [ ] `dxg add i18n --non-interactive --locale en,fr` works
- [ ] Rerun `dxg add i18n` on same project = noop (idempotent)
- [ ] `pnpm docs:sync` updates READMEs correctly
- [ ] Snapshot tests for terminal output match expected format

---

## Appendix: Evidence References

| Claim | File / Lines |
|-------|--------------|
| Database flow orchestration | `packages/generators/src/generators/database/prisma-flow.ts:87-570` |
| Auth flow orchestration | `packages/generators/src/generators/auth/auth-flow.ts:254-345` |
| Database prompts | `packages/generators/src/generators/database/index.ts:151-239` |
| Auth prompts | `packages/generators/src/generators/auth/index.ts:73-210` |
| Database metadata (shared package) | `packages/database-meta/src/index.ts` |
| Auth metadata (inline) | `packages/generators/src/generators/auth/auth-meta.ts` |
| Template path resolution (DB) | `packages/generators/src/generators/database/index.ts:78-92` |
| Template path resolution (Auth) | `packages/generators/src/generators/auth/auth-meta.ts:312-328` |
| Database plan | `packages/generators/src/generators/database/index.ts:278-595` |
| Auth plan | `packages/generators/src/generators/auth/index.ts:331-362` |
| Database execute | `packages/generators/src/generators/database/index.ts:857-1857` |
| Auth execute | `packages/generators/src/generators/auth/index.ts:787-963` |
| Database verify | `packages/generators/src/generators/database/index.ts:1860-1926` |
| Auth verify | `packages/generators/src/generators/auth/index.ts:1017-1061` |
| Database summarize | `packages/generators/src/generators/database/index.ts:1928-2134` |
| Auth summarize | `packages/generators/src/generators/auth/index.ts:1067-1279` |
| TerminalRenderer | `packages/terminal/src/sections/renderer.ts` |
| Generator interface | `packages/generators/src/types.ts:56-62` |
| Installer seam | `packages/generators/src/install/types.ts:166-179` |
| CLI generator registration | `apps/cli/src/commands/add.ts:209-218` |
| Shared validation fns (duplicated) | `database/index.ts:102-110`, `auth/index.ts:52-71`, `auth-flow.ts:40-54` |