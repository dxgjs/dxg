## create-dxg-app — Architecture & Implementation Plan

> **Status**: Audit & Design Phase (Phase 0) — no code written yet
> **Branch**: `feat/create-dxg-app`
> **Target Location**: `packages/create-dxg-app` (published as `create-dxg-app` on npm)

---

### 1. Diagnostic de réutilisabilité — Paquets internes `@dxgjs/*`

| Paquet                   | Exports clés réutilisables                                                                                                                                                                                                          | Gaps / Extensions nécessaires pour `create-dxg-app`                                                                                                                         |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **@dxgjs/cli**           | `createProgram()`, `registerAddCommand()`, `registerDoctorCommand()`, `prepareContext()`, `runInTargetDirectory()`, `findProjectRoot()`, `detectProjectAwareness()`                                                                 | Exporter `runGenerator()` (actuellement privé dans `add.ts`) pour invocation programmatique ; ajouter `runDoctorProgrammatic()` ; exposer `CommanderOptions` type           |
| **@dxgjs/generators**    | `databaseGenerator`, `authGenerator`, `Generator` interface, `GeneratorContext`, `planDatabase()`, `executeDatabase()`, `verifyDatabase()`, `summarizeDatabase()`, `planAuth()`, `executeAuth()`, `verifyAuth()`, `summarizeAuth()` | Déjà consommables programmatiquement — **aucune modification requise**                                                                                                      |
| **@dxgjs/terminal**      | `TerminalRenderer.renderCompleteFlow()`, `UnifiedPrompts.ask()`, `promptOptionalMultiselect()`, types `OperationSummaryData`, `NextStepsData`, `OutroData`, `PromptDefinition`                                                      | Ajouter `renderCreateAppFlow()` (nouveau flux : Project Init → DB → Auth → Doctor → Summary) ; ajouter `PromptDefinition` pour framework selection, package manager, preset |
| **@dxgjs/prompts**       | `prompt`, `confirm`, `select`, `multiselect`, `text`, `isCancel`, `intro`, `outro`, `note`, `spinner`                                                                                                                               | Suffisant — réutiliser directement                                                                                                                                          |
| **@dxgjs/errors**        | Hiérarchie complète (`ValidationError`, `ProviderUnsupportedError`, `TemplateMissingError`, `InstallerFailureError`, `SpawnError`, `BuildBlockedError`, `isExpectedError`, `formatError`, `getBugReportUrl`)                        | Suffisant — réutiliser directement ; créer `CreateAppError` subclass si erreurs spécifiques au scaffolding initial                                                          |
| **@dxgjs/fs**            | `readFile`, `writeFile`, `writeSecureFile`, `pathExists`, `stat`, `mkdir`, `readdir`, `readJson`, `writeJson`, `glob`, `executeCommand`, `detectPackageManagerAgent`, `resolvePackageManagerCommand`, `addPackageScripts`, `open`   | Ajouter `createProjectScaffold()` (copie template + `package.json` initial) ; `detectPackageManager` déjà dispo via `@antfu/ni`                                             |
| **@dxgjs/workspace**     | `detectProjectAwareness()`, `detectProjectAwarenessForDryRun()`, `ProjectAwareness`, `FrameworkInfo`, `PackageJson`                                                                                                                 | Étendre `FrameworkInfo.name` pour inclure `"create-dxg-app"` (projet vierge) ; ajouter `detectEmptyDirectory()`                                                             |
| **@dxgjs/templates**     | `render(template, data)`, `getTemplateBasePath(import.meta.url)`                                                                                                                                                                    | Ajouter `create-dxg-app` template set (Next.js starter + DXG configs) ; `getTemplateBasePath` déjà caller-based                                                             |
| **@dxgjs/database-meta** | `providerData`, `PRISMA_PINNED_VERSION`, `buildPrismaInitArgs`, `decideEnvDatabaseUrl`, `providerScripts`, `recommendedScripts`                                                                                                     | Suffisant — réutiliser directement                                                                                                                                          |
| **@dxgjs/doctor**        | `runDoctor()`, `runFullDoctor()`, `registerAllChecks()`, `renderReport()`, `validateDoctorOptions()`                                                                                                                                | Exposer `runDoctorProgrammatic(context)` pour exécution post-setup sans CLI                                                                                                 |
| **@dxgjs/install**       | `createDependencyInstaller()`, `DependencyPlan`, `DependencySpec`, `install()`, `buildApprovalNames`                                                                                                                                | Suffisant — réutiliser via `ctx.installer` dans `GeneratorContext`                                                                                                          |

#### Nouveaux exports publics requis (PUBLIC-API)

| Paquet             | Nouvel export                                          | Raison                                                                              |
| ------------------ | ------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `@dxgjs/cli`       | `runGenerator(generatorName, options, cwd)`            | Invocation programmatique depuis `create-dxg-app`                                   |
| `@dxgjs/cli`       | `runDoctorProgrammatic(cwd, options)`                  | Exécution doctor post-setup                                                         |
| `@dxgjs/terminal`  | `renderCreateAppFlow(data)`                            | Flux unifié Project Init → DB → Auth → Doctor                                       |
| `@dxgjs/terminal`  | `CreateAppPromptDefinitions`                           | Prompts spécifiques : framework, package manager, preset, DB provider, auth options |
| `@dxgjs/fs`        | `createProjectScaffold(templateName, targetDir, vars)` | Copie template Next.js + injection variables                                        |
| `@dxgjs/workspace` | `detectEmptyDirectory(path)`                           | Validation pré-flight (dossier vide ou nouveau)                                     |

---

### 2. Parcours utilisateur (UX Flow)

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                    create-dxg-app — UX Flow Complet                         │
└─────────────────────────────────────────────────────────────────────────────┘

$ pnpm create dxg-app my-app
       │
       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ 1. PRÉ-VOL (Pre-flight)                                                     │
│    ├─ Vérifier Node >= 22.18                                                │
│    ├─ Détecter gestionnaire de paquets (pnpm/npm/yarn/bun)                 │
│    ├─ Valider cible : dossier vide / n'existe pas / --force                │
│    └─ Afficher banner DXG (logo + version)                                 │
└─────────────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ 2. SÉLECTION FRAMEWORK (Framework Selection)                                │
│    ┌─────────────────────────────────────────────────────────────────────┐  │
│    │ ? Which framework would you like to use?                            │  │
│    │ ◉ Next.js (App Router) — Recommended                               │  │
│    │ ◯ Next.js (Pages Router) — Legacy                                  │  │
│    │ ◯ TanStack Start — Coming soon                                     │  │
│    │ ◯ React Router v7 — Coming soon                                    │  │
│    └─────────────────────────────────────────────────────────────────────┘  │
│    Flags: --framework next-app | next-pages | tanstack | react-router      │
└─────────────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ 3. PRESET / QUICK START (Preset Selection)                                  │
│    ┌─────────────────────────────────────────────────────────────────────┐  │
│    │ ? Choose a preset:                                                  │  │
│    │ ◉ Full Stack — DB (PostgreSQL) + Auth (Better Auth) + Email            │  │
│    │ ◯ Database Only — Prisma + PostgreSQL/SQLite                       │  │
│    │ ◯ Auth Only — Better Auth + React Email                            │  │
│    │ ◯ Minimal — Next.js App Router only (run dxg add later)            │  │
│    │ ◯ Custom — Choose each module interactively                        │  │
│    └─────────────────────────────────────────────────────────────────────┘  │
│    Flags: --preset full | db-only | auth-only | minimal | custom           │
│    Flags: --yes (accepte tous les défauts du preset choisi)                │
└─────────────────────────────────────────────────────────────────────────────┘
       │
       ├─── Si "Full Stack" ou "Database Only" ────────────────────────────▶
       │      ┌─────────────────────────────────────────────────────────┐   │
       │      │ 4. DATABASE CONFIGURATION                               │   │
       │      │  ┌───────────────────────────────────────────────────┐  │   │
       │      │  │ ? Database provider:                              │  │   │
       │      │  │ ◉ PostgreSQL                                     │  │   │
       │      │  │ ◯ SQLite (local file, zero-config)               │  │   │
       │      │  │ ◯ MySQL                                          │  │   │
       │      │  │ ◯ SQL Server                                     │  │   │
       │      │  │ ◯ CockroachDB                                    │  │   │
       │      │  │ ◯ PlanetScale                                    │  │   │
       │      │  │ ◯ Prisma Postgres                                │  │   │
       │      │  └───────────────────────────────────────────────────┘  │   │
       │      │  Flags: --db-provider postgresql|sqlite|mysql|...       │   │
       │      │  Si server DB: --database-url "postgresql://..."        │   │
       │      └─────────────────────────────────────────────────────────┘   │
       │
       ├─── Si "Full Stack" ou "Auth Only" ───────────────────────────────▶
       │      ┌─────────────────────────────────────────────────────────┐   │
       │      │ 5. AUTH CONFIGURATION                                   │   │
       │      │  ├─ Email & Password: [Y/n]                            │   │
       │      │  ├─ Email Verification: [Y/n]                          │   │
       │      │  ├─ Social Providers: (multiselect) github,google,...  │   │
       │      │  ├─ Plugins: (multiselect) twoFactor,organization,...  │   │
       │      │  ├─ Email Provider: gmail|sendgrid|mailgun|resend|custom│  │
       │      │  ├─ Next.js Middleware: [Y/n]                          │   │
       │      │  └─ Install Auth Skills: [y/N]                         │   │
       │      │  Flags: --auth-* (tous les flags dxg add auth)         │   │
       │      └─────────────────────────────────────────────────────────┘   │
       │
       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ 6. PACKAGE MANAGER CONFIRMATION                                             │
│    ┌─────────────────────────────────────────────────────────────────────┐  │
│    │ ? Package manager: (auto-detected: pnpm)                           │  │
│    │ ◉ pnpm    ◯ npm    ◯ yarn    ◯ bun                                 │  │
│    └─────────────────────────────────────────────────────────────────────┘  │
│    Flag: --package-manager pnpm|npm|yarn|bun                              │
└─────────────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ 7. EXÉCUTION ORCHESTRÉE (Orchestrated Execution)                            │
│                                                                             │
│    ████████████████████████████████████████████████████████████████████████  │
│    █  STEP 1/5: Scaffold Next.js Project                                  █  │
│    █  ├── create-next-app --ts --app --eslint --tailwind --src-dir       █  │
│    │  ├── --import-alias "@/*" --use-pnpm (or detected PM)                │  │
│    │  └── Result: my-app/ avec structure Next.js App Router              │  │
│    ████████████████████████████████████████████████████████████████████████  │
│                                    │                                       │
│                                    ▼                                       │
│    ████████████████████████████████████████████████████████████████████████  │
│    █  STEP 2/5: dxg add db (si preset inclut DB)                         █  │
│    │  ├── Appelle @dxgjs/generators/databaseGenerator.run()              │  │
│    │  ├── Réutilise réponses du preset (provider, databaseUrl, etc.)    │  │
│    │  ├── Prisma init + generate + db push (PostgreSQL)                     │  │
│    │  └── Scripts db:* ajoutés au package.json                           │  │
│    ████████████████████████████████████████████████████████████████████████  │
│                                    │                                       │
│                                    ▼                                       │
│    ████████████████████████████████████████████████████████████████████████  │
│    █  STEP 3/5: dxg add auth (si preset inclut Auth)                     █  │
│    │  ├── Appelle @dxgjs/generators/authGenerator.run()                 │  │
│    │  ├── Réutilise réponses du preset (providers, plugins, email...)   │  │
│    │  ├── Better Auth + React Email + Middleware + Routes               │  │
│    │  └── Scripts auth:* ajoutés au package.json                         │  │
│    ████████████████████████████████████████████████████████████████████████  │
│                                    │                                       │
│                                    ▼                                       │
│    ████████████████████████████████████████████████████████████████████████  │
│    █  STEP 4/5: dxg doctor --fix                                         █  │
│    │  ├── Vérifie .env, .gitignore, Prisma client, scripts, deps        │  │
│    │  └── Répare automatiquement ce qui peut l'être                     │  │
│    ████████████████████████████████████████████████████████████████████████  │
│                                    │                                       │
│                                    ▼                                       │
│    ████████████████████████████████████████████████████████████████████████  │
│    █  STEP 5/5: Git Init + First Commit                                 █  │
│    │  ├── git init                                                       │  │
│    │  ├── git add .                                                      │  │
│    │  └── git commit -m "chore: initial commit from create-dxg-app"     │  │
│    ████████████████████████████████████████████████████████████████████████  │
└─────────────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ 8. RÉSUMÉ FINAL UNIFIÉ (Unified TerminalRenderer Flow)                      │
│                                                                             │
│    ┌─────────────────────────────────────────────────────────────────────┐  │
│    │ Operation Summary                                                    │  │
│    │ ├─ Project: my-app (Next.js App Router + TypeScript + Tailwind)   │  │
│    │ ├─ Database: PostgreSQL ✓ (Prisma 7.10.1, schema created, client gen) │  │
│    │ ├─ Auth: Better Auth ✓ (Email/Password, GitHub, Google, 2FA)      │  │
│    │ ├─ Files created: 47 | Updated: 3 | Skipped: 0 | Conflicts: 0     │  │
│    │ ├─ Commands run: 12 (pnpm install, prisma init, generate, push...) │  │
│    │ └─ Duration: 42.3s                                                 │  │
│    ├────────────────────────────────────────────────────────────────────┤  │
│    │ Next Steps                                                           │  │
│    │ 1. Configure OAuth credentials in .env:                             │  │
│    │    GITHUB_CLIENT_ID=xxx    GITHUB_CLIENT_SECRET=xxx                 │  │
│    │    GOOGLE_CLIENT_ID=xxx    GOOGLE_CLIENT_SECRET=xxx                 │  │
│    │ 2. Start dev server:                                                │  │
│    │    cd my-app && pnpm dev                                            │  │
│    │ 3. Visit http://localhost:3000/sign-in to test auth                │  │
│    ├────────────────────────────────────────────────────────────────────┤  │
│    │ ✓ Project ready!  Database: postgresql | Schema: created               │  │
│    │   Client: lib/prisma.ts | Auth: lib/auth.ts                        │  │
│    └─────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

#### Flags CLI prévus (`create-dxg-app --help`)

```bash
Usage: create-dxg-app <project-directory> [options]

Create a new Next.js App Router project with DXG modules pre-configured.

Arguments:
  <project-directory>    Target directory (created if not exists)

Options:
  -f, --framework <name>       Framework: next-app (default), next-pages, tanstack, react-router
  -p, --preset <name>          Preset: full (default), db-only, auth-only, minimal, custom
  -y, --yes                    Accept all defaults for chosen preset (non-interactive)
  --db-provider <provider>     Database provider: postgresql (default), sqlite, mysql, sqlserver, cockroachdb, planetscale, prisma-postgres
  --database-url <url>         Database connection URL (required for server providers)
  --auth-providers <list>      Comma-separated social providers: github,google,discord,...
  --auth-plugins <list>        Comma-separated Better Auth plugins: twoFactor,organization,...
  --email-provider <name>      Email preset: gmail, sendgrid, mailgun, resend, custom
  --package-manager <pm>       Package manager: pnpm, npm, yarn, bun (auto-detected)
  --no-git                     Skip git init + first commit
  --no-doctor                  Skip final dxg doctor --fix pass
  --dry-run                    Preview all steps without making changes
  --force                      Overwrite non-empty target directory
  -h, --help                   Display help
  -v, --version                Output version number

Examples:
  # Interactive full-stack setup (default)
  $ create-dxg-app my-app

  # Non-interactive CI-friendly full stack with PostgreSQL
  $ create-dxg-app my-app --preset full --yes --db-provider postgresql

  # Database only, PostgreSQL, non-interactive
  $ create-dxg-app my-app --preset db-only --db-provider postgresql \
      --database-url "postgresql://user:pass@localhost:5432/mydb" --yes

  # Auth only with custom providers
  $ create-dxg-app my-app --preset auth-only \
      --auth-providers github,google --auth-plugins twoFactor,organization --yes

  # Minimal Next.js only (run dxg add later)
  $ create-dxg-app my-app --preset minimal --yes

  # Dry-run to preview what would be created
  $ create-dxg-app my-app --dry-run
```

---

### 3. Architecture technique

#### 3.1 Choix d'invocation : Programmatique vs Sous-processus CLI

| Approche                                                           | Avantages                                                                                                                                                                | Inconvénients                                                                                                                 | Décision       |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | -------------- |
| **Programmatique** (import `@dxgjs/generators` + `runGenerator()`) | • Pas de spawn overhead<br>• Partage `GeneratorContext` (installer, fs, awareness)<br>• Contrôle fin erreurs/annulation<br>• Dry-run natif<br>• Tests in-process faciles | • Couplage interne (acceptable: même monorepo)                                                                                | ✅ **CHOISIE** |
| Sous-processus CLI (`dxg add db ...`)                              | • Isolation processus<br>• Compatible binaire global                                                                                                                     | • Perte contexte (awareness, installer)<br>• Parsing sortie fragile<br>• Dry-run complexe<br>• Overhead spawn × N générateurs | ❌ Rejetée     |

**Architecture retenue** : `create-dxg-app` importe `@dxgjs/generators` et appelle directement `databaseGenerator.run()` / `authGenerator.run()` avec un `GeneratorContext` construit sur mesure (réutilise `prepareContext()` logique du CLI).

#### 3.2 Gestion des gestionnaires de paquets

- **Détection** : `@dxgjs/fs/detectPackageManagerAgent()` (via `@antfu/ni`) — déjà utilisée par les générateurs
- **Exécution** : `createDependencyInstaller({ agent, fs })` — installer seam unifié
- **Commandes `create-next-app`** : Résolution via `resolvePackageManagerCommand(agent, "create", ["next-app@latest", ...])` pour `pnpm create`, `npm create`, `yarn create`, `bun create`
- **Cohérence** : Le même agent détecté au départ est utilisé pour TOUTES les étapes (scaffold, deps, prisma, doctor)

#### 3.3 Gestion erreurs & annulation (Ctrl+C)

```typescript
// Pattern unifié dans create-dxg-app
try {
  await orchestrateCreateApp(context);
} catch (err) {
  if (isCancel(err)) {
    // 1. Afficher message annulation stylé (Clack cancel)
    // 2. NETTOYAGE : supprimer dossier cible si créé par nous
    // 3. Exit code 0 (annulation utilisateur ≠ erreur)
    await cleanupOnCancel(targetDir, createdByUs);
    return;
  }
  // Erreur réelle : formatError() + bug report URL + exit 1
  throw err;
}
```

**Rollback propre** : Si l'utilisateur annule (Ctrl+C) à n'importe quelle étape, `create-dxg-app` supprime le dossier de projet créé **sauf** si l'utilisateur a explicitement ciblé un dossier existant non-vide (mode `--force`).

#### 3.4 Passage fluide des options (Pas de double prompting)

```typescript
// Architecture : Single Source of Truth = réponses utilisateur collectées UNE FOIS
interface CreateAppAnswers {
  // Project meta
  projectName: string;
  targetDir: string;
  framework: 'next-app' | 'next-pages';
  packageManager: 'pnpm' | 'npm' | 'yarn' | 'bun';

  // Preset & modules
  preset: 'full' | 'db-only' | 'auth-only' | 'minimal' | 'custom';

  // Database (si preset inclut DB)
  dbProvider?:
    | 'postgresql'
    | 'sqlite'
    | 'mysql'
    | 'sqlserver'
    | 'cockroachdb'
    | 'planetscale'
    | 'prisma-postgres';
  databaseUrl?: string;
  dbScripts?: 'recommended' | 'customize' | 'skip';
  installPrismaSkills?: boolean;
  helperPath?: string;

  // Auth (si preset inclut Auth)
  enableEmailPassword?: boolean;
  enableEmailVerification?: boolean;
  socialProviders?: string[];
  plugins?: string[];
  emailProvider?: string;
  addMiddleware?: boolean;
  authHelperPath?: string;
  authClientPath?: string;
  emailDir?: string;
  authScripts?: 'recommended' | 'customize' | 'skip';
  installAuthSkills?: boolean;

  // Flags globaux
  dryRun: boolean;
  force: boolean;
  noGit: boolean;
  noDoctor: boolean;
}

// Ces réponses sont transformées en `cliAnswers` pour chaque générateur :
const dbCliAnswers = pick(
  dbAnswers,
  databaseGenerator.prompts.map(p => p.name)
);
const authCliAnswers = pick(
  authAnswers,
  authGenerator.prompts.map(p => p.name)
);
```

---

### 4. Plan d'implémentation par phases

#### Phase 1 — MVP v0.1.0 (Publication npm semaine 1-2)

**Périmètre** : `create-dxg-app` fonctionnel pour Next.js App Router + presets `full`, `db-only`, `auth-only`, `minimal` avec PostgreSQL par défaut.

| Tâche | Description                                                                                                         | Dépendances                               |
| ----- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 1.1   | Créer package `packages/create-dxg-app` via `./scripts/create-package.sh`                                           | —                                         |
| 1.2   | Implémenter `src/index.ts` : point d'entrée `createApp()` exporté                                                   | 1.1                                       |
| 1.3   | Implémenter `src/cli.ts` : Commander program + flags + help                                                         | 1.2                                       |
| 1.4   | Implémenter `src/preflight.ts` : Node version, PM detection, target dir validation                                  | 1.2                                       |
| 1.5   | Implémenter `src/prompts.ts` : Framework select, Preset select, DB config, Auth config (réutilise `UnifiedPrompts`) | 1.2, `@dxgjs/terminal`                    |
| 1.6   | Implémenter `src/scaffold.ts` : Appel `create-next-app` via resolved PM command                                     | 1.2, `@dxgjs/fs`                          |
| 1.7   | Implémenter `src/orchestrator.ts` : Séquence Scaffold → DB → Auth → Doctor → Git                                    | 1.6, `@dxgjs/generators`, `@dxgjs/doctor` |
| 1.8   | Étendre `@dxgjs/cli` : Exporter `runGenerator()` et `runDoctorProgrammatic()`                                       | — (package séparé)                        |
| 1.9   | Étendre `@dxgjs/terminal` : `renderCreateAppFlow()` + `CreateAppPromptDefinitions`                                  | — (package séparé)                        |
| 1.10  | Étendre `@dxgjs/fs` : `createProjectScaffold()` pour template Next.js                                               | — (package séparé)                        |
| 1.11  | Étendre `@dxgjs/workspace` : `detectEmptyDirectory()`                                                               | — (package séparé)                        |
| 1.12  | Templates Next.js dans `packages/create-dxg-app/templates/` (minimal, full)                                         | 1.1                                       |
| 1.13  | Tests unitaires : preflight, prompts, scaffold, orchestrateur (Vitest)                                              | 1.1-1.12                                  |
| 1.14  | Test e2e : `pnpm create dxg-app test-app --preset full --yes --db-provider postgresql`                              | 1.13                                      |
| 1.15  | `pnpm docs:sync` (si nouveaux generators) + `pnpm changeset`                                                        | 1.14                                      |
| 1.16  | Publication `npm publish packages/create-dxg-app` (OIDC)                                                            | 1.15                                      |

**Critères de réussite MVP** :

- ✅ `pnpm create dxg-app my-app --preset full --yes --db-provider postgresql` crée un projet complet en < 60s
- ✅ Projet généré passe `dxg doctor --check-only` sans erreur
- ✅ `cd my-app && pnpm dev` démarre sans erreur
- ✅ Auth fonctionne (sign-in/sign-up) avec PostgreSQL
- ✅ Dry-run (`--dry-run`) affiche plan complet sans écrire

---

#### Phase 2 — Expérience avancée v0.2.0+ (Semaines 3-6)

| Fonctionnalité               | Description                                                                            | Valeur ajoutée                        |
| ---------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------- |
| **Presets personnalisés**    | `--preset-file ./my-preset.json` + `create-dxg-app preset save <name>`                 | Équipes partagent config standardisée |
| **Multi-frameworks**         | Support TanStack Start, React Router v7, Astro via framework adapters                  | Différenciation vs `create-next-app`  |
| **Mode `--offline`**         | Utilise templates locaux + deps cached (pas de réseau)                                 | CI/CD air-gapped, vitesse             |
| **Rollback/Resume**          | Si échec étape N, `--resume` repart de l'étape N (state file `.dxg-create-state.json`) | Résilience grands projets             |
| **GitHub Actions bootstrap** | Génère `.github/workflows/ci.yml` + `release.yml` pré-configurés                       | DX "production-ready" day 1           |
| **VS Code workspace**        | Génère `.vscode/settings.json`, `extensions.json` (ESLint, Prettier, Prisma, Tailwind) | Onboarding zéro config                |
| **Analytics opt-in**         | `create-dxg-app --telemetry` (anonyme, agrégé)                                         | Amélioration produit data-driven      |
| **Thèmes UI**                | `--ui-theme shadcn                                                                     | radix                                 | ark                                      | none` pour composants auth/pages | Personnalisation design system |
| **i18n scaffolding**         | `--i18n fr                                                                             | en                                    | es` — structure next-intl pré-configurée | Internationalisation native      |

---

### 5. Structure du package `create-dxg-app`

```
packages/create-dxg-app/
├── src/
│   ├── index.ts              # Export principal: createApp()
│   ├── cli.ts                # Commander CLI: parse args, dispatch
│   ├── preflight.ts          # Validations pré-exécution
│   ├── prompts.ts            # Prompts interactifs (UnifiedPrompts)
│   ├── scaffold.ts           # create-next-app invocation
│   ├── orchestrator.ts       # Séquence: Scaffold → DB → Auth → Doctor → Git
│   ├── cleanup.ts            # Rollback sur Ctrl+C / erreur
│   ├── types.ts              # CreateAppAnswers, CreateAppContext
│   └── utils.ts              # Helpers (pick, transformAnswers, etc.)
├── templates/
│   ├── minimal/              # Next.js minimal (app router, ts, tailwind)
│   │   ├── package.json.hbs
│   │   ├── tsconfig.json
│   │   ├── next.config.mjs
│   │   ├── tailwind.config.ts
│   │   ├── src/app/layout.tsx
│   │   ├── src/app/page.tsx
│   │   └── src/app/globals.css
│   └── full/                 # Minimal + configs DXG (.env.example, .gitignore, etc.)
│       ├── .env.example
│       ├── .gitignore
│       └── ... (autres configs partagées)
├── bin/
│   └── index.js              # Entry point binaire (create-dxg-app)
├── test/
│   ├── preflight.test.ts
│   ├── prompts.test.ts
│   ├── scaffold.test.ts
│   ├── orchestrator.test.ts
│   └── e2e/
│       └── create-app.test.ts
├── package.json
├── tsconfig.json
├── tsup.config.ts
├── eslint.config.mjs
├── vitest.config.ts
└── CHANGELOG.md
```

---

### 6. Risques & Mitigations

| Risque                                                    | Probabilité | Impact | Mitigation                                                                                       |
| --------------------------------------------------------- | ----------- | ------ | ------------------------------------------------------------------------------------------------ |
| `create-next-app` change son API/flags                    | Moyenne     | Élevé  | Version pin dans `scaffold.ts` ; tests e2e hebdomadaires ; fallback template local               |
| Conflit versions deps (Prisma, Better Auth, Next.js)      | Moyenne     | Élevé  | `@dxgjs/database-meta` pinne Prisma ; auth generator pinne Better Auth ; tests matrix Node 22/26 |
| Annulation Ctrl+C laisse dossier corrompu                 | Faible      | Moyen  | `cleanup.ts` avec marqueur `.dxg-create-marker` ; suppression atomique                           |
| Package manager detection diverge (CLI vs create-dxg-app) | Faible      | Moyen  | Single source: `@dxgjs/fs/detectPackageManagerAgent()` utilisé partout                           |
| Dry-run ne reflète pas réalité                            | Faible      | Élevé  | Dry-run utilise MÊME code path que run réel (flags `dryRun: true` dans context)                  |
| Windows paths / line endings                              | Moyenne     | Moyen  | `@dxgjs/fs` gère déjà ; tests CI Windows obligatoires                                            |

---

### 7. Métriques de succès (KPIs)

| Métrique                                                        | Cible MVP | Cible Phase 2 |
| --------------------------------------------------------------- | --------- | ------------- |
| Temps `create-dxg-app --preset full --yes --db-provider sqlite` | < 60s     | < 45s         |
| Taux succès premier essai (pas d'erreur post-génération)        | > 95%     | > 99%         |
| Taux adoption `--yes` (non-interactive CI)                      | > 60%     | > 80%         |
| NPS développeurs (enquête post-génération)                      | > 50      | > 70          |
| Issues "project doesn't start" sur GitHub                       | < 5/mois  | < 1/mois      |

---

### 8. Décisions ouvertes (À trancher avant Phase 1)

1. **Nom npm** : `create-dxg-app` vs `@dxgjs/create-app` vs `dxg-create` — _Recommandation: `create-dxg-app` (standard `create-*`)_
2. **Template Next.js** : Fork de `create-next-app` template vs template maison minimal — _Recommandation: Template maison (contrôle total, pas de drift upstream)_
3. **Git init par défaut** : Oui vs Non — _Recommandation: Oui (DX), flag `--no-git` pour opt-out_
4. **Telemetry par défaut** : Opt-in vs Opt-out — _Recommandation: Opt-in strict (RGPD, confiance)_
5. **Support `pnpm dlx create-dxg-app`** : Oui (nécessite `bin` dans package.json) — _Recommandation: Oui, standard npm_

---

### 9. Prochaines étapes immédiates

1. **Valider ce plan** avec l'équipe (review async ou sync)
2. **Créer le package** : `./scripts/create-package.sh create-dxg-app "Project scaffolding for DXG: Next.js + Database + Auth in one command"`
3. **Implémenter Phase 1.1-1.5** (core CLI + prompts + preflight)
4. **Ouvrir PR** pour review architecture (focus sur `orchestrator.ts` et exports publics requis)
5. **Itérer** vers MVP complet

---

_Document généré lors de l'audit d'architecture Phase 0 — `feat/create-dxg-app` branch_
_Dernière mise à jour : 2026-12-17_
