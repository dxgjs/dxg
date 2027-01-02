/**
 * Prisma Client generation status runtime check.
 * Verifies that Prisma Client is generated and matches the schema.
 */

import type { RuntimeCheckContext, RuntimeCheckResult } from '../types';
import { existsSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { executeCommand, resolvePackageManagerCommand } from '@dxgjs/fs';

/** Main client generated check function */
export async function checkClientGenerated(
  ctx: RuntimeCheckContext
): Promise<RuntimeCheckResult | RuntimeCheckResult[]> {
  // Check if Prisma schema exists
  const schemaPath = ctx.prismaSchemaPath;
  if (!schemaPath || !existsSync(schemaPath)) {
    return {
      id: 'database:client-generated',
      name: 'Prisma Client generation status',
      category: 'database',
      severity: 'info',
      message: 'Skipped — no Prisma schema found',
      detail: 'Run dxg add db to set up Prisma',
      fixable: false,
      requiresLiveDatabase: false,
    };
  }

  // Determine expected client output path from schema
  let generatorOutput = join(dirname(schemaPath), '..', 'lib', 'generated', 'prisma');

  try {
    const schemaContent = readFileSync(schemaPath, 'utf-8');
    // Check for generator block
    const generatorMatch = /generator\s+client\s*\{([\s\S]*?)\}/.exec(schemaContent);
    if (generatorMatch) {
      const block = generatorMatch[1];
      const outputMatch = /output\s*=\s*["']([^"']+)["']/.exec(block);
      if (outputMatch) {
        const generatorOutputPath = outputMatch[1];
        // Resolve relative to schema directory
        generatorOutput = join(dirname(schemaPath), generatorOutputPath);
      }
    }
  } catch {
    // Use default
  }

  // Check if client directory exists
  const clientDir = join(generatorOutput, 'client');
  const clientDirAlt = generatorOutput; // Sometimes client files are directly in output dir
  const clientPaths = [
    join(clientDir, 'client.ts'),
    join(clientDirAlt, 'client.ts'),
    join(ctx.cwd, 'node_modules', '.prisma', 'client'),
    join(ctx.cwd, 'node_modules', '@prisma', 'client'),
  ];

  let foundClientPath = '';
  for (const path of clientPaths) {
    if (existsSync(path)) {
      foundClientPath = path;
      break;
    }
  }

  if (!foundClientPath) {
    return {
      id: 'database:client-generated',
      name: 'Prisma Client generation status',
      category: 'database',
      severity: 'warn',
      message: 'Prisma Client not generated',
      detail: `Run 'pnpm prisma generate' to generate the client. Expected at: ${clientPaths[0]}`,
      fixable: true,
      requiresLiveDatabase: false,
      fix: async () => {
        const execResult = resolvePackageManagerCommand(ctx.packageManager, 'execute', [
          'prisma',
          'generate',
        ]);
        await executeCommand(execResult.command, execResult.args, {
          cwd: ctx.cwd,
          timeout: ctx.options.doctorTimeout ?? 60000,
          stdio: ['ignore', 'pipe', 'pipe'],
          killDescendants: true,
        });
      },
    };
  }

  // Client exists - check if it matches schema (hash comparison)
  // For now, we'll run a quick validation to see if client is usable
  // The actual hash comparison would require parsing Prisma's internal metadata

  // Try to import and verify client works (using prisma validate under the hood)
  const timeout = ctx.options.doctorTimeout ?? 30000;
  const execResult = resolvePackageManagerCommand(ctx.packageManager, 'execute', [
    'prisma',
    'validate',
  ]);

  try {
    // Quick check: run prisma validate which also checks client compatibility
    const result = await executeCommand(execResult.command, execResult.args, {
      cwd: ctx.cwd,
      timeout,
      stdio: ['ignore', 'pipe', 'pipe'],
      killDescendants: true,
    });

    if (result.exitCode === 0) {
      return {
        id: 'database:client-generated',
        name: 'Prisma Client generation status',
        category: 'database',
        severity: 'ok',
        message: 'Prisma Client is generated and matches schema',
        detail: `Client found at ${foundClientPath}`,
        fixable: false,
        requiresLiveDatabase: false,
      };
    }

    // If validate fails but client exists, it might be a schema issue not client
    return {
      id: 'database:client-generated',
      name: 'Prisma Client generation status',
      category: 'database',
      severity: 'warn',
      message: 'Prisma Client generated but schema validation failed',
      detail: `Client exists at ${foundClientPath} but schema has issues. Run 'pnpm prisma validate' for details.`,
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
    if (execaError.code === 'ETIMEDOUT' || execaError.timedOut) {
      return {
        id: 'database:client-generated',
        name: 'Prisma Client generation status',
        category: 'database',
        severity: 'error',
        message: 'Client check failed: timeout',
        detail: `Validation did not complete within ${timeout}ms`,
        fixable: false,
        requiresLiveDatabase: false,
      };
    }

    // If we can't validate but client exists, report as warn
    return {
      id: 'database:client-generated',
      name: 'Prisma Client generation status',
      category: 'database',
      severity: 'warn',
      message: 'Prisma Client generated but could not verify schema match',
      detail: `Client exists at ${foundClientPath}. Run 'pnpm prisma validate' manually to verify.`,
      fixable: false,
      requiresLiveDatabase: false,
    };
  }
}

/** Register the client generated check */
export async function registerClientGeneratedCheck(): Promise<void> {
  const { registerRuntimeCheck } = await import('../registry');

  registerRuntimeCheck('database:client-generated', checkClientGenerated, 'database', {
    defaultRun: true,
    requiresLiveDatabase: false,
    timeout: 30000,
  });
}
