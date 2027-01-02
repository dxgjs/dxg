## DXG Public API Reference

This is the exported surface of each library, as of version 0.1.0. The libraries are pre-1.0 and mainly serve the CLI, so these APIs may change between minor versions. For what each package is for, see [`PACKAGES.md`](PACKAGES.md).

`@dxgjs/cli` has no programmatic API: it only provides the `dxg` binary.

### `@dxgjs/errors`

- **`DXGError`**: base error. Options: `recoverable`, `hints`, `docsUrl`, `recoveryAction` (`retry`, `reconfigure`, `manual-intervention`, `manual` or `abort`), `cause`, `expected` (default: `true` for subclasses).
- **Specialized errors:** `PrismaVersionConflictError`, `ProviderUnsupportedError`, `ProviderMismatchError`, `BuildBlockedError`, `TemplateMissingError`, `InstallerFailureError`, `ValidationError`, `GitError`, `SpawnError`.
- **`isDXGError(error)`**: type guard.
- **`formatError(error)`, `formatDXGError(error)`, `formatErrorJSON(error)`**: render an error as text or as a JSON-serializable object.
- **`ERROR_DOCS_URLS`**: const object mapping error names to documentation URLs (Prisma, Git, Node.js).
- **`getDocsUrl(errorName)`**: returns the documentation URL for a given error name.
- **`ALLOWED_DOCS_HOSTNAMES`**: const array of allowed documentation hostnames (`www.prisma.io`, `github.com`, `git-scm.com`, `nodejs.org`).
- **`isExpectedError(error)`**: type guard — returns `true` for `DXGError` subclasses (expected user errors), `false` for regular Errors and unknown errors (potential bugs).
- **`buildBugReportUrl(error, options)`**: builds a GitHub bug report URL with pre-filled title, logs (formatted error + stack trace, anonymized, truncated), and environment. Returns `null` for expected errors.
- **`getBugReportUrl(error, cliVersion?)`**: convenience function for `buildBugReportUrl`.
- **`anonymizePaths(input)`**: replaces user's home directory with `~` in strings (handles both Windows and POSIX paths).
- **`truncateString(input, maxLength)`**: truncates a string to max length, adding `[truncated]` marker.
- **`ErrorJSON`**: interface for the JSON-serializable error representation.

### `@dxgjs/fs`

- **File operations:** `readFile`, `writeFile`, `appendFile`, `copyFile`, `mkdir`, `rm`, `readdir`, `stat` (and the `*Sync` variants of the first seven), plus `pathExists` and `pathExistsSync`.
- **Paths:** `sep`, `join`, `dirname`, `relative`, `resolve`.
- **Globbing:** `glob`, `globSync` (built on `fast-glob`).
- **JSON:** `readJson<T>(filePath)` and `writeJson(filePath, data, options?)`.
- **`addPackageScripts(packageJson, projectRoot, dryRun, force, fsUtils, scriptsToAdd)`**: adds scripts to a `package.json`, honouring dry-run and force, and reports which scripts were added, skipped or in conflict.
- **`executeCommand(command, args?, options?)`**: runs a command (through execa) with a default timeout (10 min), and kills the whole process tree on timeout.
- **`detectPackageManager(startDir?, { withFallback?, stopDir? })`**: resolves to `"npm"`, `"pnpm"`, `"yarn"` or `"bun"`.
- **`resolvePackageManagerCommand(agent, action, args?)`**: resolves the full command for a package manager agent and action (`npm`, `pnpm`, `yarn`, `bun` + `add`, `addDev`, `execute`, `execute-local`, `install`, `run`). Returns `{ command, args }`.
- **`@dxgjs/fs/testing`:** `createMemoryFS(files?)`, an in-memory filesystem for tests (implements `MemoryFS` interface with `readFile`, `writeFile`, `pathExists`, `mkdir`, `rm`, `glob`, `readdir`).

### `@dxgjs/prompts`

- **`prompt<T>(questions)`**: asks a list of `PromptQuestion`s (`input`, `confirm` or `select`, each with `name`, `message` and optional `default`, `initialValue`, `choices`, `validate`) and resolves to the answers.
- **`spinner(options?)`**: progress spinner (headless-safe: uses Clack spinner on TTY, plain text on non-TTY).
- **Re-exported from `@clack/prompts`:** `text`, `confirm`, `select`, `multiselect`, `intro`, `outro`, `note`, `cancel`, `isCancel`.

### `@dxgjs/terminal`

- **`TerminalRenderer`**: static class for terminal output rendering.
  - **`formatOperationSummary(data: OperationSummaryData): string[]`** — formats operation summary as lines.
  - **`formatNextSteps(data: NextStepsData): string[]`** — formats next steps as lines.
  - **`formatOutro(data: OutroData): string`** — formats outro message.
  - **`renderCompleteFlow(summary, nextSteps, outro): void`** — convenience: prints all three sections.
- **`UnifiedPrompts`**: static class for structured prompting.
  - **`ask(definitions: PromptDefinition[], ctx: GeneratorContext): Promise<Record<string, unknown>>`** — batch prompting, returns `{}` in non-interactive mode, throws on cancel.
  - **`confirm(message: string, initialValue?: boolean): Promise<boolean>`** — yes/no prompt.
  - **`select(message: string, options: Array<{label, value, hint?}>, initialValue?: string): Promise<string>`** — single select.
  - **`multiselect(message: string, options: Array<{label, value, hint?}>, initialValues?: string[]): Promise<string[]>`** — multi select.
  - **`text(message: string, placeholder?: string, initialValue?: string, validate?: (v) => string | Error | undefined): Promise<string>`** — text input.
- **Types:**
  - **`OperationSummaryData`** — `title`, `detected`, `requested`, `created[]`, `updated[]`, `schemaAction`, `envAction`, `scriptsAdded[]`, `commandsRun[]`, `skipped[]`, `conflicts[]`, `errors[]`, `warnings[]`, `dryRun`, `packageManager`, `helperPath`.
  - **`NextStepsData`** — `steps: NextStep[]`, `tips[]`.
  - **`NextStep`** — `number`, `title`, `instruction?`, `command?`.
  - **`OutroData`** — `success`, `dryRun`, `providerName`, `adapterName`, `clientPath`, `customMessage`.
  - **`GeneratorContext`** — `nonInteractive`, `dryRun`, `force`, `awareness`, `fs`, `templates`, `installer?`.
  - **`PromptDefinition`** — `type: "text" | "confirm" | "select" | "multiselect"`, `name`, `message`, `required?`, `initialValue?`, `options?`, `validate?`, `placeholder?`.

### `@dxgjs/ast`

Edits files while preserving formatting, comments and key order. Also available as the sub-entries `@dxgjs/ast/json` and `@dxgjs/ast/ts-injection`.

- **JSON and `.gitignore`:** `createAstHandle`, `addNpmScript`, `addNpmScripts`, `ensureGitignoreEntry`, `ensureGitignoreEntries`.
- **TypeScript/JavaScript sources:** `ensureImport`, `ensureDefaultImport`, `ensureNamespaceImport`, `ensureExport`, `ensureDefaultExport`, `addPropertyToObject`, `removePropertyFromObject`, `findNode`, `findNodes`, `insertStatement`, `appendStatement`, `parseSourceFile`, `writeSourceFile`.

### `@dxgjs/workspace`

- **`detectWorkspace(root?)`**: resolves to `{ root, projects }`, where each project has `name`, `version?`, `location` and `workspaceDependencies`.
- **`detectProjectAwareness(projectPath)`**: resolves to a `ProjectAwareness` with `projectRoot`, `workspaceRoot`, `framework` (`next-app`, `next-pages`, `next`, `vite`, `astro`, `react-router` or `unknown`), `language` (`typescript` or `javascript`), `packageManager`, `styling` (Tailwind detection), `capabilities` (tests, linting, formatter, CI, Docker) and `packageJson`.
- **Types:** `WorkspaceProject`, `WorkspaceResult`, `FrameworkInfo`, `LanguageInfo`, `StylingInfo`, `CapabilityInfo`, `ProjectAwareness`.

### `@dxgjs/templates`

- **`render(template, data)`**: replaces `{{key}}` placeholders with values from `data`. Placeholders whose key is missing are left unchanged. There are no helpers, partials or conditionals.

### `@dxgjs/database-meta`

- **Paths:** `DEFAULT_GENERATOR_OUTPUT`, `DEFAULT_HELPER_PATH`, `PRISMA_CONFIG_PATH`, `SCHEMA_PATH`, `CONFIG_PATH`, `ENV_PATH`.
- **Version:** `PRISMA_PINNED_VERSION`, `PRISMA_CLI_VERSION`, `PRISMA_PACKAGE_VERSION`.
- **Providers:** `SUPPORTED_PROVIDERS` (`sqlite`, `postgresql`, `mysql`, `sqlserver`, `cockroachdb`, `planetscale`, `prismapostgres`), `providerData`, `getProviderData`, `isSupportedProvider`, `normalizePrismaProvider`, `extractProviderFromSchema`, `extractProviderFromConfig`, `providersMatch`, `providerPlaceholders`, `type ProviderData`.
- **Scripts:** `databaseScriptCatalog`, `SEED_SCRIPT_NAME`, `SEED_FILE_PATH`, `SEED_CONFIG_COMMAND`, `providerScripts`, `recommendedScripts`, `resolveDatabaseScripts`, `type DatabaseScriptCatalog`, `type DatabaseScriptCatalogEntry`.
- **Prisma args:** `buildPrismaInitArgs`.
- **Import path computation:** `resolveGeneratorOutput`, `computeRelativeImport`, `computeFileImport`, `parseGeneratorOutput`.
- **Helper path normalization/validation:** `normalizeHelperPath`, `validateHelperPath`, `isValidPrismaClientHelper`.
- **Version classification:** `parseVersion`, `classifyPrismaVersion`, `declaredVersion`, `specName`, `type PrismaVersionClass`.
- **Schema utilities:** `schemaHasLegacyDatasource`, `parseGeneratorOutput`.
- **Utils:** `normalizeContent`, `sanitizeEnvValue`, `validateDatabase`.
- **Types:** `DatabaseInspection`, `PrismaState`.

### `@dxgjs/generators`

- **`databaseGenerator`**: the database generator (also the default export).
- **`authGenerator`**: the authentication generator (Better Auth v1.6.28 with React Email).
- **Types:** `Generator` (`name`, `description`, `prompts`, `run(answers, context)`) and `GeneratorContext` (filesystem interface, template renderer, `awareness`, `dryRun`, `force`, `nonInteractive` and an optional `installer`).
- **Installer engine** (internal to the generators and exposed so the CLI can build the installer): `createDependencyInstaller`, `detectPackageManagerAgent`, `installerFailureHint`, `classifyInstallFailure`, the build-approval helpers (`applyPnpmAllowBuilds`, `applyNpmAllowScripts`, `applyYarnBerryDependenciesMeta`, `mergeAllowBuildsBlock`, `approvalPaths`, `withDlxBuildApprovals`) and the blocked-build detectors and parsers (`isBunBlockedPostinstall`, `isNativeBuildFailed`, `isNpmInstallScriptsWarning`, `isPackageNotFound`, `isPnpmIgnoredBuilds`, `isYarnDisabledBuildScripts`, `parseNpmBlockedScripts`, `parsePnpmIgnoredBuilds`, `scanBlockedBuilds`, `packageNameFromSpec`).
- **Note:** `parseDatabaseUrl` is defined in `generators/database/index.ts` but is NOT re-exported from the main package entry point — it is an internal utility.

### `@dxgjs/doctor`

- **`runDoctor(ctx)`**: runs all default checks (or those of the selected categories) and returns an aggregated report.
- **Registry:** `registerCheck`, `registerAllChecks`, `registerEnvChecks`, `registerProjectChecks`, `registerDatabaseChecks`, `registerScriptsChecks`, `getAllChecks`, `getCheck`, `getChecksByCategory`, `getDefaultChecks`, `clearRegistry`.
- **Running checks:** `runCheck`, `runCategoryChecks`, `formatCheckId`.
- **Fixes:** `showFixPreview`, `confirmFixes`, `applyFixes`.
- **Rendering:** `renderReport`, `renderJson`, `renderCheckResult`, `showIntro`, `showOutro`, `withSpinner`.
- **Options and exit codes:** `validateDoctorOptions`, `validateKnownFlags`, `mapExitCode`, `DoctorExitCode` (`OK` 0, `ISSUES_FOUND` 1, `INVALID_USAGE` 2), `determineExitCode`.
- **Types:** all types from `./types` (re-exported).
