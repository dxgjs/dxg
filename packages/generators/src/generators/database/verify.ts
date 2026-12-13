// packages/generators/src/generators/database/verify.ts
// Verification logic for database generator
// Importers/callers: index.ts (verifyDatabase), prisma-flow.ts (uses verifyDatabase)
// Affected API: verifyDatabase function
// Data schemas: none (throws ValidationError on failure)
// User instruction: Mechanical split of database/index.ts

import type { GeneratorContext } from "../../types";
import { ValidationError, BuildBlockedError } from "@dxgjs/errors";
import type { PlanDatabaseResult } from "./plan";

/**
 * Verifies the database generator output.
 * Checks that all expected files exist and the Prisma client was generated.
 */
export async function verifyDatabase(
  answers: Record<string, unknown>,
  ctx: GeneratorContext,
  plan?: PlanDatabaseResult,
): Promise<void> {
  const { fs } = ctx;
  const planToUse = plan ?? (await import("./plan")).planDatabase(answers);

  // Verify that the DXG-owned application file exists if it was supposed to be created
  for (const { path } of planToUse.filesToCreate) {
    const exists = await fs.pathExists(path);
    if (!exists) {
      throw new ValidationError(
        `Expected file missing after generation: ${path}`,
      );
    }
  }

  // Prisma-owned artifact: the generated client. The path is DYNAMIC —
  // parsed from the schema's generator block when the project owns its
  // schema (custom output), the DXG default otherwise. `prisma generate`
  // writes client.ts at that output (prisma-client generator writes INTO
  // the project, not node_modules). Missing client.ts = the "did not
  // initialize yet" stub at import time — verified empirically in lab
  // e2e-pnpm/e2e-npm.
  const generatedClientPath = `${planToUse.generatorOutput}/client.ts`;
  if (!(await fs.pathExists(generatedClientPath))) {
    throw new ValidationError(
      `Prisma Client was not generated: ${generatedClientPath} is missing. Run "npm run db:generate" (prisma generate) and try again.`,
    );
  }

  // Native-driver artifact (SQLite only): the better-sqlite3 binding.
  // Version-aware (lab-verified): 12.x resolves lazily through the
  // `bindings` package → build/Release/better_sqlite3.node; 13.x ships
  // N-API prebuilds inside the tarball → prebuilds/<platform>-<arch>.node.
  // The plan pins ^12.6.0 (adapter requirement), but verification must
  // accept either layout — a user may have resolved a different major.
  // A missing binding is EXACTLY what a blocked install script leaves
  // behind: install exits 0 (npm/bun) or 1-with-tree-installed (pnpm),
  // `require("better-sqlite3")` still succeeds, and the failure only
  // surfaces at `new Database()` with "Could not locate the bindings file".
  if (planToUse.provider === "sqlite" && !ctx.dryRun) {
    const bindingCandidates = [
      "node_modules/better-sqlite3/build/Release/better_sqlite3.node", // 12.x
      // 13.x prebuilds: platform-arch named (win32-x64, linux-arm64, …) —
      // glob-less probe: the directory itself is the signal.
      "node_modules/better-sqlite3/prebuilds",
    ];
    let bindingFound = false;
    for (const candidate of bindingCandidates) {
      if (await fs.pathExists(candidate)) {
        bindingFound = true;
        break;
      }
    }
    if (!bindingFound) {
      throw new BuildBlockedError(["better-sqlite3"], {
        cause: new Error("Native binding not found after install"),
      });
    }
  }

  // Note: We don't verify prisma-owned files (schema.prisma, prisma7.config.ts, .env)
  // as they are managed by Prisma CLI, not DXG — but the generated client
  // IS verified because lib/prisma.ts imports it.
}