import type { GeneratorContext } from "../../types";
import type { PackageManagerAgent } from "../../install/types";

// Shared database meta (single source of truth for Drizzle version, providers, scripts, paths)
import {
  DRIZZLE_CONFIG_PATH,
  classifyDrizzleVersion,
  declaredVersion,
  type DatabaseInspection,
} from "@dxgjs/database-meta";

import { isPackageInstalled } from "./inspect";

/**
 * Inspects the project for Drizzle-specific state.
 * All reads go through ctx.fs so tests drive the same seam as production,
 * and nothing here mutates state.
 */
export async function inspectDrizzleDatabase(
  ctx: Pick<GeneratorContext, "fs"> & {
    installer?: { agent: PackageManagerAgent };
  },
  providerKey: string,
): Promise<DatabaseInspection> {
  const fs = ctx.fs;

  // First, get the Prisma inspection (for shared fields like .env, helper candidates, etc.)
  // We reuse the existing inspectDatabase for Prisma-agnostic fields
  const prismaInspection = await inspectDatabase(ctx, providerKey);

  // Drizzle-specific checks
  const drizzleConfigExists = await fs.pathExists(DRIZZLE_CONFIG_PATH);
  const drizzleSchemaExists = await fs.pathExists("drizzle/schema.ts");
  const drizzleDirExists = await fs.pathExists("drizzle");

  // package.json read fresh (never the pre-run awareness snapshot).
  // In dry-run mode, package.json might not exist - handle gracefully.
  let packageJson:
    | (Record<string, unknown> & {
        devDependencies?: Record<string, string>;
        dependencies?: Record<string, string>;
      })
    | undefined;
  try {
    packageJson = await fs.readJson<
      | (Record<string, unknown> & {
          devDependencies?: Record<string, string>;
          dependencies?: Record<string, string>;
        })
      | undefined
    >("package.json");
  } catch {
    packageJson = undefined;
  }

  const drizzleKitDeclaredSpec = declaredVersion(packageJson, "drizzle-kit");
  const drizzleOrmDeclaredSpec = declaredVersion(packageJson, "drizzle-orm");
  const drizzleKitVersion = classifyDrizzleVersion(drizzleKitDeclaredSpec);
  const drizzleOrmVersion = classifyDrizzleVersion(drizzleOrmDeclaredSpec);

  const agent = ctx.installer?.agent;
  const drizzleKitInstalled = await isPackageInstalled(fs, agent, "drizzle-kit");
  const drizzleOrmInstalled = await isPackageInstalled(fs, agent, "drizzle-orm");

  // Return merged inspection with Drizzle fields
  return {
    ...prismaInspection,
    drizzleConfigExists,
    drizzleSchemaExists,
    drizzleDirExists,
    drizzleKitVersion,
    drizzleKitDeclaredSpec,
    drizzleOrmVersion,
    drizzleOrmDeclaredSpec,
    drizzleKitInstalled,
    drizzleOrmInstalled,
  };
}

// Re-export the Prisma inspectDatabase function for internal use
import { inspectDatabase } from "./inspect";