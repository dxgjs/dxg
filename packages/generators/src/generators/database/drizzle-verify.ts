import type { GeneratorContext } from "../../types";
import { ValidationError, BuildBlockedError } from "@dxgjs/errors";
import type { PlanDrizzleDatabaseResult } from "./drizzle-plan";

/**
 * Verifies the Drizzle database generator output.
 * Checks that all expected files exist and the Drizzle schema was generated.
 */
export async function verifyDrizzleDatabase(
  answers: Record<string, unknown>,
  ctx: GeneratorContext,
  plan?: PlanDrizzleDatabaseResult,
): Promise<void> {
  const { fs } = ctx;
  const planToUse = plan ?? (await import("./drizzle-plan")).planDrizzleDatabase(answers);

  // Verify that the DXG-owned application file exists if it was supposed to be created
  for (const { path } of planToUse.filesToCreate) {
    const exists = await fs.pathExists(path);
    if (!exists) {
      throw new ValidationError(
        `Expected file missing after generation: ${path}`,
      );
    }
  }

  // Drizzle-owned artifact: the generated schema. The path is determined by
  // the drizzle.config.ts `out` setting. `drizzle-kit generate` writes
  // the schema files at that output. Missing schema = the migrations
  // weren't generated.
  const generatedSchemaPath = "drizzle/meta/_journal.json"; // drizzle-kit generates a _journal.json in the migrations folder
  if (!(await fs.pathExists(generatedSchemaPath))) {
    throw new ValidationError(
      `Drizzle schema was not generated: ${generatedSchemaPath} is missing. Run "npm run db:generate" (drizzle-kit generate) and try again.`,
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

  // Note: We don't verify drizzle-owned files (drizzle.config.ts, drizzle/ schema)
  // as they are managed by Drizzle Kit CLI, not DXG — but the generated schema
  // IS verified because lib/db.ts imports the schema.
}