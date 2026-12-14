// packages/generators/src/generators/auth/verify.ts
// Verification logic for auth generator
// Importers/callers: auth-generator.ts (uses verifyAuth), index.ts (re-exports)
// Affected API: verifyAuth function
// Data schemas: returns { passed: boolean; failures: string[] }
// User instruction: Mechanical split of auth/index.ts

import type { GeneratorContext } from "../../types";
import type { AuthPlan } from "./types";
import type { AuthAnswers } from "./types";
import { parseGeneratorOutput } from "@dxgjs/database-meta";
import { PRISMA_SCHEMA_PATH, GENERATED_ROUTES_PATH, DATA_DIR, placeholderSecrets } from "./auth-meta";

export async function verifyAuth(
  _answers: AuthAnswers,
  ctx: GeneratorContext,
  plan: AuthPlan,
): Promise<{ passed: boolean; failures: string[] }> {
  const fs = ctx.fs;
  const failures: string[] = [];

  for (const filePath of plan.verificationPlan.filesToVerify) {
    if (!(await fs.pathExists(filePath))) {
      failures.push(`Missing file: ${filePath}`);
    }
  }

  // Dynamically detect Prisma client output path from schema
  let prismaClientFound = false;
  if (await fs.pathExists(PRISMA_SCHEMA_PATH)) {
    const schemaContent = await fs.readFile(PRISMA_SCHEMA_PATH, { encoding: "utf8" });
    const schemaText = typeof schemaContent === "string" ? schemaContent : schemaContent.toString();
    const generatorOutput = parseGeneratorOutput(schemaText);
    if (generatorOutput.present && generatorOutput.output) {
      const clientPath = `${generatorOutput.output}/index.js`;
      if (await fs.pathExists(clientPath)) {
        prismaClientFound = true;
      }
    }
  }

  // Fallback to default Prisma client locations
  if (!prismaClientFound) {
    const defaultPaths = [
      "node_modules/.prisma/client/index.js",
      "node_modules/@prisma/client/index.js",
    ];
    for (const clientPath of defaultPaths) {
      if (await fs.pathExists(clientPath)) {
        prismaClientFound = true;
        break;
      }
    }
  }

  if (!prismaClientFound) {
    failures.push("Prisma client not generated");
  }

  if (!(await fs.pathExists(GENERATED_ROUTES_PATH))) {
    failures.push("Generated routes not found: lib/generated-routes.ts");
  }

  const blocklistPath = `${DATA_DIR}/disposable-domains.json`;
  if (!(await fs.pathExists(blocklistPath))) {
    failures.push("Disposable domains blocklist not found");
  }

  if (await fs.pathExists(".env")) {
    const fileContent = await fs.readFile(".env");
    const envContent =
      typeof fileContent === "string" ? fileContent : fileContent.toString();
    for (const key of Object.keys(placeholderSecrets)) {
      const value = getEnvValue(envContent, key);
      if (value && isPlaceholderValue(key, value)) {
        failures.push(`.env variable ${key} still has placeholder value`);
      }
    }
  }

  return { passed: failures.length === 0, failures };
}

function getEnvValue(content: string, key: string): string | null {
  const regex = new RegExp(`^${key}\\s*=\\s*(.*)$`, "m");
  const match = content.match(regex);
  return match ? match[1].trim() : null;
}

function isPlaceholderValue(key: string, value: string): boolean {
  const placeholder = placeholderSecrets[key];
  if (!placeholder) return false;
  return (
    value.includes("your-") ||
    value.includes("generate-") ||
    value === placeholder
  );
}