// packages/generators/src/generators/database/seed-config.ts
// Seed configuration functions for Prisma 7
// Importers/callers: index.ts (applySeedConfigToPrismaFile, insertSeedIntoPrismaConfig, readSeedFromPrismaConfig), prisma-flow.ts (re-exports)
// Affected API: insertSeedIntoPrismaConfig, readSeedFromPrismaConfig, applySeedConfigToPrismaFile
// Data schemas: none (file transformation functions)
// User instruction: Mechanical split of database/index.ts

import type { GeneratorContext } from "../../types";
import { join } from "path";
import { SEED_CONFIG_COMMAND, PRISMA_CONFIG_PATH } from "@dxgjs/database-meta";

/**
 * Inserts the seed entry into the `migrations` block of a Prisma 7 config
 * file's raw text, preserving every other byte (comments, imports, the
 * `process.env["DATABASE_URL"]` datasource form, formatting).
 *
 * This is a deliberately narrow, domain-local text transform — a
 * temporary mechanism owned by the database generator. A robust,
 * reusable transformer for user-owned files (prisma7.config.ts, Better
 * Auth configs, layouts...) is deferred to a separate architectural
 * task; this one intentionally handles only the single shape `prisma
 * init` writes (verified against the prisma@7 CLI bundle).
 */
export function insertSeedIntoPrismaConfig(
  configText: string,
): string | undefined {
  // A pre-existing seed line is REPLACED in place (the --force path —
  // a conflict was already reported for the different value, force
  // resolves it by overwriting, exactly like conflicting scripts).
  const existingSeed = configText.match(
    /^[ \t]*seed\s*:\s*["'][^"']*["'],?[ \t]*$/m,
  );
  if (existingSeed) {
    const replacement = existingSeed[0].replace(
      /(["']).*?\1/,
      `"${SEED_CONFIG_COMMAND}"`,
    );
    return configText.replace(existingSeed[0], replacement);
  }
  // Fresh insert: anchored on the migrations block `path` line prisma
  // init always writes. A string replace (not regex) keeps the match
  // literal and the rest of the file untouched. The seed entry is
  // formatted exactly like the surrounding prisma init entries
  // (4-space indent inside migrations).
  const pathLine = '    path: "prisma/migrations",';
  const anchor = configText.indexOf(pathLine);
  if (anchor === -1) {
    return undefined;
  }
  const insertAt = anchor + pathLine.length;
  return (
    configText.slice(0, insertAt) +
    "\n" +
    `    seed: "${SEED_CONFIG_COMMAND}",` +
    configText.slice(insertAt)
  );
}

/**
 * Extracts the existing `migrations.seed` command from a Prisma config
 * file's raw text, if one is configured. Returns the trimmed command
 * string (e.g. `"node custom-seed.js"`) or undefined.
 */
export function readSeedFromPrismaConfig(
  configText: string,
): string | undefined {
  const match = configText.match(/seed\s*:\s*["']([^"']+)["']/);
  return match ? match[1] : undefined;
}

/**
 * Applies the Prisma 7 seed contract to the prisma7.config.ts file:
 * `migrations.seed = "tsx prisma/seed.ts"` — the ONLY place `prisma db
 * seed` reads the seed command. Semantics mirror addPackageScripts
 * (@dxgjs/fs): identical → already satisfied (skipped), different →
 * conflict preserved unless force. The rest of the config file is
 * preserved byte-for-byte. Domain-local on purpose — Prisma seed-config
 * knowledge belongs to the database domain.
 */
export async function applySeedConfigToPrismaFile(
  fs: GeneratorContext["fs"],
  projectRoot: string,
  force: boolean,
): Promise<
  | { added: false; skipped: true; conflictExisting?: undefined }
  | { added: false; skipped: false; conflictExisting: string }
  | { added: true; skipped: false; conflictExisting?: undefined }
> {
  const configPath = join(projectRoot, PRISMA_CONFIG_PATH);
  // Fresh read from disk: prisma init (executeDatabase step 3) wrote the
  // file moments ago; ctx.awareness snapshots predate it. Missing file →
  // empty string (the transform reports a missing anchor, not a crash —
  // prisma init owns that file and any failure there surfaced earlier).
  const current =
    ((await fs.readFile(configPath, { encoding: "utf8" })) as
      | string
      | undefined) ?? "";

  const existing = readSeedFromPrismaConfig(current);
  if (existing !== undefined) {
    if (existing === SEED_CONFIG_COMMAND) {
      return { added: false, skipped: true };
    }
    // The user configured their own seed command — never clobber it
    // without --force (same contract as conflicting scripts).
    if (!force) {
      return { added: false, skipped: false, conflictExisting: existing };
    }
  }

  const updated = insertSeedIntoPrismaConfig(current);
  if (updated === undefined) {
    // The migrations block anchor is missing (user restructured the
    // config) — report as a conflict rather than guessing where to
    // insert, so nothing is silently misplaced.
    return {
      added: false,
      skipped: false,
      conflictExisting: "migrations.path (missing anchor)",
    };
  }
  await fs.writeFile(configPath, updated, "utf8");
  return { added: true, skipped: false };
}