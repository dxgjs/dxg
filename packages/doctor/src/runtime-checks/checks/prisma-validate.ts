/**
 * Prisma schema validation runtime check.
 * Runs `prisma validate` to check schema syntax and compatibility.
 */

import type { RuntimeCheckContext, RuntimeCheckResult } from "../types";
import { existsSync } from "fs";
import { executeCommand, resolvePackageManagerCommand } from "@dxgjs/fs";

/** Main prisma validate check function */
export async function checkPrismaValidate(
  ctx: RuntimeCheckContext
): Promise<RuntimeCheckResult | RuntimeCheckResult[]> {
  // Check if Prisma schema exists
  const schemaPath = ctx.prismaSchemaPath;
  if (!schemaPath || !existsSync(schemaPath)) {
    return {
      id: "database:prisma-validate",
      name: "Prisma schema validation",
      category: "database",
      severity: "info",
      message: "Skipped — no Prisma schema found",
      detail: "Run dxg add db to set up Prisma",
      fixable: false,
      requiresLiveDatabase: false,
    };
  }

  // Use timeout from context or default
  const timeout = ctx.options.doctorTimeout ?? 30000;

  // Resolve the correct package manager command for executing Prisma
  const execResult = resolvePackageManagerCommand(ctx.packageManager, "execute", ["prisma", "validate"]);

  try {
    // Use Prisma CLI to validate schema
    const result = await executeCommand(execResult.command, execResult.args, {
      cwd: ctx.cwd,
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
      killDescendants: true,
    });

    if (result.exitCode === 0) {
      return {
        id: "database:prisma-validate",
        name: "Prisma schema validation",
        category: "database",
        severity: "ok",
        message: "Prisma schema is valid",
        detail: "Schema syntax and references are correct",
        fixable: false,
        requiresLiveDatabase: false,
      };
    }

    return {
      id: "database:prisma-validate",
      name: "Prisma schema validation",
      category: "database",
      severity: "error",
      message: "Prisma schema validation failed",
      detail: typeof result.stderr === "string"
        ? result.stderr.trim()
        : "Schema validation failed with unknown error",
      fixable: false,
      requiresLiveDatabase: false,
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
        id: "database:prisma-validate",
        name: "Prisma schema validation",
        category: "database",
        severity: "error",
        message: "Validation failed: timeout",
        detail: `Prisma validate did not complete within ${timeout}ms`,
        fixable: false,
        requiresLiveDatabase: false,
      };
    }

    // Handle other execution failures
    return {
      id: "database:prisma-validate",
      name: "Prisma schema validation",
      category: "database",
      severity: "error",
      message: "Prisma schema validation failed",
      detail: execaError.message || "An unknown validation error occurred.",
      fixable: false,
      requiresLiveDatabase: false,
    };
  }
}

/** Register the prisma validate check */
export async function registerPrismaValidateCheck(): Promise<void> {
  const { registerRuntimeCheck } = await import("../registry");

  registerRuntimeCheck(
    "database:prisma-validate",
    checkPrismaValidate,
    "database",
    {
      defaultRun: true,
      requiresLiveDatabase: false,
      timeout: 30000,
    }
  );
}