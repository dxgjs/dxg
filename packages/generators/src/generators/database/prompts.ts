// packages/generators/src/generators/database/prompts.ts
// Prompt definitions for database generator
// Importers/callers: index.ts (databasePrompts), prisma-flow.ts (uses prompts for interactive flow)
// Affected API: databasePrompts array
// Data schemas: GeneratorPrompt[] from "../../types"
// User instruction: Mechanical split of database/index.ts

import { GeneratorPrompt, GeneratorContext } from "../../types";
import { providerData } from "@dxgjs/database-meta";
import { DEFAULT_HELPER_PATH } from "@dxgjs/database-meta";
import { validateRelativeTsPath } from "./validation";
import { sep } from "path";
import { multiselect, isCancel } from "@dxgjs/prompts";
import { providerScripts, databaseScriptCatalog, recommendedScripts } from "@dxgjs/database-meta";

// Provider data is imported from @dxgjs/database-meta
// We need to patch template paths for this package
const patchedProviderData = { ...providerData };
for (const key of Object.keys(patchedProviderData)) {
  const provider = patchedProviderData[key];
  if (provider.templatePath) {
    const templateName =
      provider.templatePath.split(sep).pop() || provider.templatePath;
    patchedProviderData[key] = {
      ...provider,
      templatePath: templateName, // Will be resolved at runtime in index.ts
    };
  }
}
const providerDataLocal = patchedProviderData;

// Prompt questions for the database generator
export const databasePrompts: GeneratorPrompt[] = [
  {
    // ORM selection prompt: first interaction when --orm flag not provided.
    // Prisma is default; Drizzle shows "Coming soon" hint.
    type: "select" as const,
    name: "orm",
    message: "Which ORM would you like to use?",
    helpDescription: "Select ORM (prisma; drizzle coming soon)",
    initialValue: "prisma",
    choices: [
      {
        name: "Prisma",
        value: "prisma",
        hint: "Next-generation ORM with schema & migrations",
      },
      {
        name: "Drizzle",
        value: "drizzle",
        hint: "Lightweight & SQL-like TypeScript ORM (Coming soon)",
      },
    ],
  },
  {
    type: "select" as const,
    name: "provider",
    message: "Which database provider would you like to use?",
    helpDescription: "Select database provider (sqlite, postgresql, mysql, sqlserver, cockroachdb, planetscale, prisma-postgres)",
    default: "postgresql",
    choices: Object.values(providerDataLocal).map((p) => ({
      name: p.displayName,
      value: p.key,
    })),
  },
  {
    // DATABASE_URL prompt: shown for all providers after provider selection.
    // For SQLite, prefilled with the conventional file URL.
    // For server providers, shows a template placeholder the user can edit.
    // This prompt runs BEFORE the skills/scripts/helper prompts so the value
    // is available for planDatabase.
    type: "text" as const,
    name: "databaseUrl",
    message: "What is your database connection URL (DATABASE_URL)?",
    helpDescription: "Set database connection URL (DATABASE_URL)",
    // The default/initialValue will be set dynamically in run() based on provider
    validate: (value: unknown) =>
      typeof value === "string" && value.length > 0
        ? undefined
        : "DATABASE_URL cannot be empty",
  },
  {
    // DXG owns the Prisma agent skills decision: the user is asked here so
    // Prisma itself never has to ask. Default is No — Prisma agent skills
    // (.claude/skills/, .windsurf/skills/, .agents/skills/, skills-lock.json)
    // are only written into the user's project when explicitly requested.
    type: "confirm" as const,
    name: "installPrismaSkills",
    message: "Should Prisma agent skills be installed?",
    helpDescription: "Install Prisma agent skills",
    default: false,
  },
  {
    // Database scripts phase: decides which db:* npm scripts land in the
    // project's package.json. Default is the recommended set.
    type: "select" as const,
    name: "databaseScripts",
    message: "How would you like to configure database scripts?",
    helpDescription: "Configure database scripts mode (recommended, customize, skip)",
    default: "recommended",
    choices: [
      { name: "Recommended", value: "recommended" },
      { name: "Customize", value: "customize" },
      { name: "Skip", value: "skip" },
    ],
  },
  {
    // Helper path (decision document, section 6): where the DXG-owned
    // Prisma singleton helper lands. Relative to the project root;
    // backslashes, leading ./ and a missing .ts are normalized, and
    // protected Prisma/DXG paths are rejected by planDatabase.
    type: "text" as const,
    name: "helperPath",
    message: "Where should the Prisma client helper be created?",
    helpDescription: "Set path for the Prisma client helper (relative to workspace root)",
    default: DEFAULT_HELPER_PATH,
    initialValue: DEFAULT_HELPER_PATH,
    validate: validateRelativeTsPath,
  },
];

/** Runs the interactive part of the customize branch (the multiselect).
 * User already opted in by choosing "Customize", so no gate needed.
 * Uses required: true with a clear hint since empty selection = "Skip" was the alternative. */
export async function promptCustomScripts(
  providerKey: string,
  _ctx: GeneratorContext,
): Promise<string[]> {
  const offered = providerScripts(providerKey);
  const selected = await multiselect({
    message: "Select database scripts to add (Space to select, Enter to confirm)",
    options: offered.map((name) => ({
      label: name,
      value: name,
      hint: databaseScriptCatalog[name].hint,
    })),
    initialValues: recommendedScripts(providerKey),
    required: true,
  });
  if (isCancel(selected)) {
    throw selected;
  }
  return selected as string[];
}