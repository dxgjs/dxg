/**
 * Seed executable runtime check.
 * Verifies that the Prisma seed script runs successfully.
 */

import type { RuntimeCheckContext, RuntimeCheckResult } from "../types";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { executeCommand, resolvePackageManagerCommand } from "@dxgjs/fs";

/** Main seed executable check function */
export async function checkSeedExecutable(
  ctx: RuntimeCheckContext
): Promise<RuntimeCheckResult | RuntimeCheckResult[]> {
  // Check if Prisma schema exists
  const schemaPath = ctx.prismaSchemaPath;
  if (!schemaPath || !existsSync(schemaPath)) {
    return {
      id: "database:seed-executable",
      name: "Seed script executable",
      category: "database",
      severity: "info",
      message: "Skipped — no Prisma schema found",
      detail: "Run dxg add db to set up Prisma",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Check if package.json exists and has db:seed script
  const pkgPath = join(ctx.cwd, "package.json");
  if (!existsSync(pkgPath)) {
    return {
      id: "database:seed-executable",
      name: "Seed script executable",
      category: "database",
      severity: "info",
      message: "Skipped — package.json not found",
      detail: "Run pnpm init to create package.json",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  let hasSeedScript = false;
  const seedCommand = "db:seed";
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
    hasSeedScript = !!pkg.scripts?.[seedCommand];
  } catch {
    // ignore parse errors
  }

  if (!hasSeedScript) {
    return {
      id: "database:seed-executable",
      name: "Seed script executable",
      category: "database",
      severity: "info",
      message: "Skipped — db:seed script not configured",
      detail: "Add 'db:seed' script to package.json to enable seed check",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Check if DATABASE_URL is configured
  if (!ctx.databaseUrl) {
    return {
      id: "database:seed-executable",
      name: "Seed script executable",
      category: "database",
      severity: "info",
      message: "Skipped — DATABASE_URL not configured",
      detail: "Set DATABASE_URL in .env or environment to enable seed check",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Skip file-based databases (SQLite)
  if (ctx.databaseUrl.startsWith("file:") || ctx.databaseUrl.startsWith("sqlite:")) {
    return {
      id: "database:seed-executable",
      name: "Seed script executable",
      category: "database",
      severity: "info",
      message: "Skipped — file-based database (SQLite)",
      detail: "Seed execution test only for server databases (PostgreSQL, MySQL, SQL Server, etc.)",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  const timeout = ctx.options.doctorTimeout ?? 60000; // Longer timeout for seed
  const execResult = resolvePackageManagerCommand(ctx.packageManager, "run", [seedCommand]);

  try {
    // Run the seed script
    const result = await executeCommand(execResult.command, execResult.args, {
      cwd: ctx.cwd,
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
      killDescendants: true,
    });

    const output = typeof result.stdout === "string" ? result.stdout : "";
    const stderr = typeof result.stderr === "string" ? result.stderr : "";

    if (result.exitCode === 0) {
      return {
        id: "database:seed-executable",
        name: "Seed script executable",
        category: "database",
        severity: "ok",
        message: "Seed script executed successfully",
        detail: output.trim() || "Seed completed without errors",
        fixable: false,
        requiresLiveDatabase: true,
      };
    }

    return {
      id: "database:seed-executable",
      name: "Seed script executable",
      category: "database",
      severity: "error",
      message: "Seed script failed",
      detail: stderr.trim() || output.trim() || "Seed script exited with non-zero code",
      fixable: false,
      requiresLiveDatabase: true,
    };
  } catch (error) {
    const execaError = error as Error & {
      code?: string;
      timedOut?: boolean;
      exitCode?: number;
      stdout?: string;
      stderr?: string;
    };

    // Handle explicit timeout
    if (execaError.code === "ETIMEDOUT" || execaError.timedOut) {
      return {
        id: "database:seed-executable",
        name: "Seed script executable",
        category: "database",
        severity: "error",
        message: "Seed script timed out",
        detail: `Seed script did not complete within ${timeout}ms`,
        fixable: false,
        requiresLiveDatabase: true,
      };
    }

    // Handle other execution failures
    return {
      id: "database:seed-executable",
      name: "Seed script executable",
      category: "database",
      severity: "error",
      message: "Seed script failed",
      detail: execaError.message || "An unknown error occurred during seed execution.",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }
}

/** Register the seed executable check */
export async function registerSeedExecutableCheck(): Promise<void> {
  const { registerRuntimeCheck } = await import("../registry");

  registerRuntimeCheck(
    "database:seed-executable",
    checkSeedExecutable,
    "database",
    {
      defaultRun: false, // Not enabled by default - modifies database state
      requiresLiveDatabase: true,
      timeout: 60000,
    }
  );
}