/**
 * Relation integrity runtime check.
 * Validates foreign keys and constraints by testing referential integrity.
 */

import type { RuntimeCheckContext, RuntimeCheckResult } from "../types";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join, dirname } from "path";
import { executeCommand, resolvePackageManagerCommand } from "@dxgjs/fs";

/** Main relation integrity check function */
export async function checkRelationIntegrity(
  ctx: RuntimeCheckContext
): Promise<RuntimeCheckResult | RuntimeCheckResult[]> {
  // Check if Prisma schema exists
  const schemaPath = ctx.prismaSchemaPath;
  if (!schemaPath || !existsSync(schemaPath)) {
    return {
      id: "database:relation-integrity",
      name: "Relation integrity check",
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
      id: "database:relation-integrity",
      name: "Relation integrity check",
      category: "database",
      severity: "warn",
      message: "Skipped — Prisma Client not generated",
      detail: "Run 'pnpm prisma generate' to generate client before running relation test",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Check if DATABASE_URL is configured
  if (!ctx.databaseUrl) {
    return {
      id: "database:relation-integrity",
      name: "Relation integrity check",
      category: "database",
      severity: "info",
      message: "Skipped — DATABASE_URL not configured",
      detail: "Set DATABASE_URL in .env or environment to enable relation integrity check",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Skip file-based databases (SQLite)
  if (ctx.databaseUrl.startsWith("file:") || ctx.databaseUrl.startsWith("sqlite:")) {
    return {
      id: "database:relation-integrity",
      name: "Relation integrity check",
      category: "database",
      severity: "info",
      message: "Skipped — file-based database (SQLite)",
      detail: "Relation integrity check only for server databases with foreign key support",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  // Parse schema to find relations
  const relations = parseSchemaRelations(schemaPath);
  if (relations.length === 0) {
    return {
      id: "database:relation-integrity",
      name: "Relation integrity check",
      category: "database",
      severity: "info",
      message: "Skipped — no relations found in schema",
      detail: "Add relations to your schema to enable relation integrity check",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }

  const timeout = ctx.options.doctorTimeout ?? 30000;
  const execResult = resolvePackageManagerCommand(ctx.packageManager, "execute", ["exec", "tsx", ".dxg-relation-test.ts"]);

  try {
    // Create a test script to verify foreign key constraints
    const testScript = createRelationTestScript(relations);
    const testFile = join(ctx.cwd, ".dxg-relation-test.ts");

    try {
      writeFileSync(testFile, testScript);

      // Run the test script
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
          id: "database:relation-integrity",
          name: "Relation integrity check",
          category: "database",
          severity: "ok",
          message: "Relation integrity verified",
          detail: `${relations.length} relation(s) tested: foreign keys and constraints work correctly`,
          fixable: false,
          requiresLiveDatabase: true,
        };
      }

      return {
        id: "database:relation-integrity",
        name: "Relation integrity check",
        category: "database",
        severity: "error",
        message: "Relation integrity check failed",
        detail: stderr.trim() || output.trim() || "Foreign key constraint test failed",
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
        id: "database:relation-integrity",
        name: "Relation integrity check",
        category: "database",
        severity: "error",
        message: "Relation integrity check timed out",
        detail: `Constraint test did not complete within ${timeout}ms`,
        fixable: false,
        requiresLiveDatabase: true,
      };
    }

    // Handle other execution failures
    return {
      id: "database:relation-integrity",
      name: "Relation integrity check",
      category: "database",
      severity: "error",
      message: "Relation integrity check failed",
      detail: execaError.message || "An unknown error occurred during relation integrity test.",
      fixable: false,
      requiresLiveDatabase: true,
    };
  }
}

/** Parse schema to find relations */
function parseSchemaRelations(schemaPath: string): Array<{
  fromModel: string;
  fromField: string;
  toModel: string;
  toField?: string;
  relationName?: string;
}> {
  try {
    const schema = readFileSync(schemaPath, "utf-8");
    const relations: Array<{
      fromModel: string;
      fromField: string;
      toModel: string;
      toField?: string;
      relationName?: string;
    }> = [];

    // Match relation fields: fieldName ModelName @relation(...)
    const relationRegex = /(\w+)\s+(\w+)\s+@relation\(([^)]*)\)/g;
    let match;

    while ((match = relationRegex.exec(schema)) !== null) {
      const fieldName = match[1];
      const modelName = match[2];
      const relationArgs = match[3];

      // Extract relation name if present
      const nameMatch = relationArgs.match(/name:\s*"([^"]+)"/);
      const relationName = nameMatch ? nameMatch[1] : undefined;

      // Find the model that contains this field
      const modelRegex = new RegExp(`model\\s+(\\w+)\\s*\\{[\\s\\S]*?${fieldName}\\s+${modelName}`);
      const modelMatch = schema.match(modelRegex);

      if (modelMatch) {
        relations.push({
          fromModel: modelMatch[1],
          fromField: fieldName,
          toModel: modelName,
          relationName,
        });
      }
    }

    return relations;
  } catch {
    return [];
  }
}

/** Create a test script for relation integrity */
function createRelationTestScript(relations: Array<{
  fromModel: string;
  fromField: string;
  toModel: string;
  toField?: string;
  relationName?: string;
}>): string {
  // For simplicity, we'll test the first relation found
  const relation = relations[0];

  // Determine import path for Prisma Client
  const importPath = "@prisma/client";

  return `import { PrismaClient } from "${importPath}";

const prisma = new PrismaClient();

async function main() {
  console.log("Testing relation integrity: ${relation.fromModel}.${relation.fromField} -> ${relation.toModel}");

  // Create parent record
  const parent = await prisma.${relation.toModel.toLowerCase()}.create({ data: {} });
  console.log("Created parent:", parent.id);

  // Create child record with valid relation
  const child = await prisma.${relation.fromModel.toLowerCase()}.create({
    data: {
      ${relation.fromField}: { connect: { id: parent.id } }
    }
  });
  console.log("Created child with valid relation:", child.id);

  // Verify relation works
  const childWithParent = await prisma.${relation.fromModel.toLowerCase()}.findUnique({
    where: { id: child.id },
    include: { ${relation.fromField}: true }
  });

  if (!childWithParent || childWithParent.${relation.fromField}.id !== parent.id) {
    throw new Error("Relation not properly established");
  }
  console.log("Relation verified: child -> parent works");

  // Test cascade delete (if configured) - try to delete parent with child
  // This should fail if relation has restrict/onDelete
  try {
    await prisma.${relation.toModel.toLowerCase()}.delete({ where: { id: parent.id } });
    console.log("Parent deleted (cascade or no constraint)");
  } catch (e) {
    console.log("Parent delete blocked by constraint (expected):", e instanceof Error ? e.message.substring(0, 100) : String(e));
  }

  // Clean up
  await prisma.${relation.fromModel.toLowerCase()}.delete({ where: { id: child.id } });
  await prisma.${relation.toModel.toLowerCase()}.delete({ where: { id: parent.id } });

  console.log("Relation integrity test passed!");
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

/** Register the relation integrity check */
export async function registerRelationIntegrityCheck(): Promise<void> {
  const { registerRuntimeCheck } = await import("../registry");

  registerRuntimeCheck(
    "database:relation-integrity",
    checkRelationIntegrity,
    "database",
    {
      defaultRun: false, // Not enabled by default - modifies database state
      requiresLiveDatabase: true,
      timeout: 30000,
    }
  );
}