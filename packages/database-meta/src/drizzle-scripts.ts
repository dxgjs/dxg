import type { DrizzleScriptCatalog, DrizzleScriptCatalogEntry } from "./types";

// Drizzle Kit script contract — owned by the database domain for Drizzle ORM.

// Re-export types for consumers
export type { DrizzleScriptCatalog, DrizzleScriptCatalogEntry };
//
// Every entry must have a concrete, immediately-useful purpose after
// `dxg add database --orm drizzle`.
//
// Deliberately NOT exposed as scripts:
// - db:migrate — Drizzle migrations are NOT managed by DXG;
//   users who need migrations run the Drizzle Kit CLI directly.
// - db:reset — destructive; developers who adopt the migrations workflow
//   already know the Drizzle Kit CLI.
// - db:check / db:up / db:export — advanced Drizzle Kit features, not
//   needed for the default workflow.
export const drizzleScriptCatalog: DrizzleScriptCatalog = {
  "db:generate": {
    command: "drizzle-kit generate",
    hint: "Generate SQL migrations from Drizzle schema",
    recommended: true,
  },
  "db:push": {
    command: "drizzle-kit push",
    hint: "Push Drizzle schema directly to the database",
    recommended: true,
  },
  "db:studio": {
    command: "drizzle-kit studio",
    hint: "Open Drizzle Studio",
    recommended: true,
  },
  "db:pull": {
    command: "drizzle-kit pull",
    hint: "Introspect database schema and generate Drizzle schema",
    recommended: true,
  },
};

/** Scripts offered for a given Drizzle provider key. */
export function drizzleProviderScripts(_: string): string[] {
  // All Drizzle providers get the same script catalogue since migrations
  // are not managed by DXG.
  return Object.keys(drizzleScriptCatalog);
}

/** The recommended script names for a given Drizzle provider key. */
export function drizzleRecommendedScripts(providerKey: string): string[] {
  return drizzleProviderScripts(providerKey).filter(
    (name) => drizzleScriptCatalog[name].recommended,
  );
}

/**
 * Resolves the interactive database scripts decision into the final script
 * names to add for Drizzle. Owned by the database domain.
 *
 * - "recommended" -> the provider's recommended set.
 * - "customize"   -> a Clack multiselect over the provider-appropriate
 *   catalogue (each option shows what the script does).
 * - "skip"        -> no scripts.
 * - undefined     -> "recommended" (non-interactive / dry-run / CI default:
 *   the generator stays deterministic without a TTY).
 *
 * Throws the Clack cancel symbol when the user cancels the multiselect
 * (existing cancellation convention: primitives resolve with the symbol,
 * `prompt()` throws it, `run` catches isCancel).
 */
export function resolveDrizzleDatabaseScripts(
  decision: unknown,
  providerKey: string,
): string[] {
  if (decision === "skip") {
    return [];
  }
  if (decision === "recommended") {
    return drizzleRecommendedScripts(providerKey);
  }
  if (Array.isArray(decision)) {
    // Pre-resolved selection (tests / programmatic answers).
    const offered = new Set(drizzleProviderScripts(providerKey));
    return decision.filter(
      (name): name is string => typeof name === "string" && offered.has(name),
    );
  }
  return drizzleRecommendedScripts(providerKey);
}