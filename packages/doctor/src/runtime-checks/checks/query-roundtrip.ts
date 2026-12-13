/**
 * Query roundtrip runtime check.
 * Tests basic CRUD operations through Prisma Client to verify full query path works.
 */

import type { RuntimeCheckContext, RuntimeCheckResult } from "../types";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join, dirname } from "path";
import { executeCommand, resolvePackageManagerCommand } from "@dxgjs/fs";

/** Main query roundtrip check function */
export async function checkQueryRoundtrip(
  ctx: RuntimeCheckContext
): Promise<RuntimeCheckResult | RuntimeCheckResult[]> {
  // Check if Prisma schema exists
  const schemaPath = ctx.prismaSchemaPath;
  if (!schemaPath || !existsSync(schemaPath)) {
    return {
      id: "database:query-roundtrip",
      name: "Query roundtrip test",
      category: "database",
      severity: "info",
      message: "Skipped — no Prisma schema found",
      detail: "Run dxg add db to set up Prisma",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Check if Prisma Client is generated
  const clientDir = join(dirname(schemaPath), "..", "lib", "generated", "prisma");
  let hasClient = false;

  // Check for client in multiple possible locations
  const clientPaths = [
    join(clientDir, "client.ts"),
    join(ctx.cwd, "node_modules", ".prisma", "client"),
    join(ctx.cwd, "node_modules", "@prisma", "client"),
  ];

  for (const path of clientPaths) {
    if (existsSync(path)) {
      hasClient = true;
      break;
    }
  }

  if (!hasClient) {
    return {
      id: "database:query-roundtrip",
      name: "Query roundtrip test",
      category: "database",
      severity: "warn",
      message: "Skipped — Prisma Client not generated",
      detail: "Run 'pnpm prisma generate' to generate client before running query test",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Check if DATABASE_URL is configured
  if (!ctx.databaseUrl) {
    return {
      id: "database:query-roundtrip",
      name: "Query roundtrip test",
      category: "database",
      severity: "info",
      message: "Skipped — DATABASE_URL not configured",
      detail: "Set DATABASE_URL in .env or environment to enable query roundtrip test",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Skip file-based databases (SQLite)
  if (ctx.databaseUrl.startsWith("file:") || ctx.databaseUrl.startsWith("sqlite:")) {
    return {
      id: "database:query-roundtrip",
      name: "Query roundtrip test",
      category: "database",
      severity: "info",
      message: "Skipped — file-based database (SQLite)",
      detail: "Query roundtrip test only for server databases (PostgreSQL, MySQL, SQL Server, etc.)",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  const timeout = ctx.options.doctorTimeout ?? 30000;
  const execResult = resolvePackageManagerCommand(ctx.packageManager, "execute", ["exec", "tsx", ".dxg-query-test.ts"]);

  try {
    // Create a temporary test script to run CRUD operations
    const testScript = createTestScript(schemaPath);
    const testFile = join(ctx.cwd, ".dxg-query-test.ts");

    try {
      writeFileSync(testFile, testScript);

      // Run the test script using tsx or ts-node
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
          id: "database:query-roundtrip",
          name: "Query roundtrip test",
          category: "database",
          severity: "ok",
          message: "Query roundtrip successful (CRUD operations work)",
          detail: output.trim() || "All CRUD operations completed successfully",
          fixable: false,
          requiresLiveDatabase: true,
        };
      }

      return {
        id: "database:query-roundtrip",
        name: "Query roundtrip test",
        category: "database",
        severity: "error",
        message: "Query roundtrip failed",
        detail: stderr.trim() || output.trim() || "CRUD operations failed",
        fixable: false,
        requiresLiveDatabase: true,
      };
    } finally {
      // Clean up test file
      try {
        const fs = require("fs");
        if (fs.existsSync(testFile)) {
          fs.unlinkSync(testFile);
        }
      } catch {
        // ignore cleanup errors
      }
    }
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
        id: "database:query-roundtrip",
        name: "Query roundtrip test",
        category: "database",
        severity: "error",
        message: "Query roundtrip timed out",
        detail: `CRUD operations did not complete within ${timeout}ms`,
        fixable: false,
        requiresLiveDatabase: true,
      };
    }

    // Handle other execution failures
    return {
      id: "database:query-roundtrip",
      name: "Query roundtrip test",
      category: "database",
      severity: "error",
      message: "Query roundtrip failed",
      detail: execaError.message || "An unknown error occurred during query roundtrip test.",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }
}

/** Create a test script for CRUD operations */
function createTestScript(schemaPath: string): string {
  // Read schema to find a suitable model to test
  let modelName = "User";
  let hasEmail = true;
  let hasName = true;

  try {
    const schema = readFileSync(schemaPath, "utf-8");
    // Find first model
    const modelMatch = schema.match(/model\s+(\w+)\s*\{/);
    if (modelMatch) {
      modelName = modelMatch[1];
    }
    // Check for common fields
    const modelBlockMatch = schema.match(new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\}`));
    if (modelBlockMatch) {
      const block = modelBlockMatch[1];
      hasEmail = /email\s+String/.test(block);
      hasName = /name\s+String\??/.test(block);
    }
  } catch {
    // Use defaults
  }

  // Determine import path for Prisma Client
  const importPath = "@prisma/client";

  return `import { PrismaClient } from "${importPath}";

const prisma = new PrismaClient();

async function main() {
  console.log("Testing CRUD operations on ${modelName}...");

  // CREATE
  const createData: Record<string, unknown> = {};
  ${hasEmail ? `createData.email = "test-\${Date.now()}@example.com";` : ""}
  ${hasName ? `createData.name = "Test User";` : ""}

  const created = await prisma.${modelName.toLowerCase()}.create({ data: createData });
  console.log("Created:", created.id);

  // READ
  const found = await prisma.${modelName.toLowerCase()}.findUnique({ where: { id: created.id } });
  if (!found) throw new Error("Read failed: record not found");
  console.log("Read:", found.id);

  // UPDATE
  ${hasName ? `const updated = await prisma.${modelName.toLowerCase()}.update({ where: { id: created.id }, data: { name: "Updated User" } });` : `const updated = await prisma.${modelName.toLowerCase()}.update({ where: { id: created.id }, data: {} });`}
  console.log("Updated:", updated.id);

  // DELETE
  await prisma.${modelName.toLowerCase()}.delete({ where: { id: created.id } });
  console.log("Deleted:", created.id);

  // VERIFY DELETE
  const deleted = await prisma.${modelName.toLowerCase()}.findUnique({ where: { id: created.id } });
  if (deleted) throw new Error("Delete failed: record still exists");
  console.log("Delete verified");

  console.log("All CRUD operations passed!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.\$disconnect();
  });
`;
}

/** Register the query roundtrip check */
export async function registerQueryRoundtripCheck(): Promise<void> {
  const { registerRuntimeCheck } = await import("../registry");

  registerRuntimeCheck(
    "database:query-roundtrip",
    checkQueryRoundtrip,
    "database",
    {
      defaultRun: false, // Not enabled by default - modifies database state
      requiresLiveDatabase: true,
      timeout: 30000,
    }
  );
}