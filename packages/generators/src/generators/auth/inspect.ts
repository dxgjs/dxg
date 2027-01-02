/**
 * @dxgjs/inspect-auth — Deep project inspection for idempotent auth planning.
 *
 * Mirrors inspect.ts pattern for dxg add db.
 * Returns comprehensive state for planAuth to make idempotent decisions.
 */

import { join } from 'node:path';

import type { GeneratorContext } from '../../types';
import {
  PRISMA_SCHEMA_PATH,
  AUTH_CONFIG_PATH,
  AUTH_CLIENT_PATH,
  AUTH_ROUTES_PATH,
  GENERATED_ROUTES_PATH,
  EMAIL_DIR,
  LIB_EMAIL_DIR,
  ACTIONS_DIR,
  HOOKS_DIR,
  COMPONENTS_AUTH_FORMS_DIR,
  COMPONENTS_AUTH_BUTTONS_DIR,
  COMPONENTS_AUTH_CARDS_DIR,
  APP_AUTH_DIR,
  DATA_DIR,
  BETTER_AUTH_CORE_MODELS,
  BETTER_AUTH_ORG_MODELS,
  authDependencies,
  authDevDependencies,
  placeholderSecrets,
  type AuthInspection,
  emptyAuthInspection,
} from './auth-meta';

/**
 * Convert readFile result (string | Uint8Array) to string.
 */
function readFileAsString(content: string | Uint8Array): string {
  return typeof content === 'string' ? content : content.toString();
}

/**
 * Check if a path exists and is a directory.
 */
async function pathExists(fs: GeneratorContext['fs'], path: string): Promise<boolean> {
  try {
    await fs.stat(path);
    return true;
  } catch {
    return false;
  }
}

export async function inspectAuth(
  ctx: GeneratorContext,
  _options: { includeDevDeps?: boolean } = {}
): Promise<AuthInspection> {
  void _options;
  const inspection = emptyAuthInspection();

  // 1. package.json inspection
  await inspectPackageJson(ctx, inspection);

  // 2. Prisma schema inspection
  await inspectPrismaSchema(ctx, inspection);

  // 3. Auth config files
  await inspectAuthConfigFiles(ctx, inspection);

  // 4. Email module
  await inspectEmailModule(ctx, inspection);

  // 5. Auth routes & generated routes
  await inspectAuthRoutes(ctx, inspection);

  // 6. Actions & hooks
  await inspectActionsAndHooks(ctx, inspection);

  // 7. Auth components
  await inspectAuthComponents(ctx, inspection);

  // 8. Auth pages (app/(auth))
  await inspectAuthPages(ctx, inspection);

  // 9. Environment variables
  await inspectEnvFile(ctx, inspection);

  // 10. shadcn/ui & Tailwind detection
  await inspectUiConfig(ctx, inspection);

  // 11. Disposable domains blocklist
  await inspectBlocklist(ctx, inspection);

  return inspection;
}

/**
 * Extract package name from a dependency spec.
 * Handles both regular packages (e.g., "pkg@^1.0.0") and scoped packages (e.g., "@scope/pkg@^1.0.0").
 * Uses lastIndexOf to find the version separator, not the scope prefix.
 */
function extractPackageName(spec: string): string {
  const at = spec.lastIndexOf('@');
  return at > 0 ? spec.slice(0, at) : spec;
}

async function inspectPackageJson(
  ctx: GeneratorContext,
  inspection: AuthInspection
): Promise<void> {
  const fs = ctx.fs;
  const pkgPath = 'package.json';
  if (!(await pathExists(fs, pkgPath))) {
    inspection.packageJsonExists = false;
    return;
  }
  inspection.packageJsonExists = true;

  const pkg = (await fs.readJson(pkgPath)) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const allDeps = {
    ...(pkg.dependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
  };

  // Check auth dependencies
  for (const dep of authDependencies) {
    const name = extractPackageName(dep);
    if (name in allDeps) {
      inspection.authDepsDeclared.push(name);
      if (semverSatisfies(allDeps[name], dep)) {
        inspection.authDepsSatisfied.push(name);
      } else {
        inspection.authDepsMissing.push(name);
      }
    } else {
      inspection.authDepsMissing.push(name);
    }
  }

  // Check auth dev dependencies
  for (const dep of authDevDependencies) {
    const name = extractPackageName(dep);
    if (name in allDeps) {
      inspection.authDevDepsDeclared.push(name);
      if (semverSatisfies(allDeps[name], dep)) {
        inspection.authDevDepsSatisfied.push(name);
      } else {
        inspection.authDevDepsMissing.push(name);
      }
    } else {
      inspection.authDevDepsMissing.push(name);
    }
  }
}

function semverSatisfies(installed: string, required: string): boolean {
  // Simple semver check: extract version from "pkg@^1.2.3" or "pkg@~1.2.3"
  const requiredVersion = required.split('@')[1]?.replace(/^[\^~]/, '') ?? '';
  const installedVersion = installed.replace(/^[\^~]/, '');
  if (!requiredVersion || !installedVersion) return true;

  const [reqMajor, reqMinor] = requiredVersion.split('.').map(Number);
  const [insMajor, insMinor] = installedVersion.split('.').map(Number);

  if (isNaN(reqMajor) || isNaN(insMajor)) return true;
  return insMajor > reqMajor || (insMajor === reqMajor && insMinor >= reqMinor);
}

async function inspectPrismaSchema(
  ctx: GeneratorContext,
  inspection: AuthInspection
): Promise<void> {
  const fs = ctx.fs;
  if (!(await pathExists(fs, PRISMA_SCHEMA_PATH))) {
    inspection.schemaExists = false;
    return;
  }
  inspection.schemaExists = true;

  const schemaContent = await fs.readFile(PRISMA_SCHEMA_PATH);
  const models = extractModelsFromSchema(readFileAsString(schemaContent));

  for (const model of BETTER_AUTH_CORE_MODELS) {
    if (models.includes(model)) {
      inspection.schemaHasAuthModels.push(model);
    } else {
      inspection.schemaMissingAuthModels.push(model);
    }
  }

  inspection.schemaHasOrgModels = BETTER_AUTH_ORG_MODELS.every(m => models.includes(m));
}

function extractModelsFromSchema(schemaContent: string): string[] {
  const models: string[] = [];
  const modelRegex = /model\s+(\w+)\s*{/g;
  let match;
  while ((match = modelRegex.exec(schemaContent)) !== null) {
    models.push(match[1]);
  }
  return models;
}

async function inspectAuthConfigFiles(
  ctx: GeneratorContext,
  inspection: AuthInspection
): Promise<void> {
  const fs = ctx.fs;
  inspection.authConfigExists = await pathExists(fs, AUTH_CONFIG_PATH);
  inspection.authClientExists = await pathExists(fs, AUTH_CLIENT_PATH);
  inspection.authRoutesExist = await pathExists(fs, AUTH_ROUTES_PATH);
  inspection.generatedRoutesExist = await pathExists(fs, GENERATED_ROUTES_PATH);
}

async function inspectEmailModule(
  ctx: GeneratorContext,
  inspection: AuthInspection
): Promise<void> {
  const fs = ctx.fs;
  inspection.emailModuleExists = await pathExists(fs, LIB_EMAIL_DIR);

  if (await pathExists(fs, EMAIL_DIR)) {
    const files = await fs.readdir(EMAIL_DIR);
    inspection.emailTemplatesExist = files
      .filter(f => f.endsWith('.tsx') || f.endsWith('.ts'))
      .map(f => f.replace(/\.(tsx?)$/, ''));
  }
}

async function inspectAuthRoutes(ctx: GeneratorContext, inspection: AuthInspection): Promise<void> {
  const fs = ctx.fs;
  inspection.authRoutesExist = await pathExists(fs, AUTH_ROUTES_PATH);
  inspection.generatedRoutesExist = await pathExists(fs, GENERATED_ROUTES_PATH);
}

async function inspectActionsAndHooks(
  ctx: GeneratorContext,
  inspection: AuthInspection
): Promise<void> {
  const fs = ctx.fs;
  inspection.actionsExist = await pathExists(fs, ACTIONS_DIR);
  inspection.hooksExist = await pathExists(fs, HOOKS_DIR);
}

async function inspectAuthComponents(
  ctx: GeneratorContext,
  inspection: AuthInspection
): Promise<void> {
  const fs = ctx.fs;
  const dirs = [COMPONENTS_AUTH_FORMS_DIR, COMPONENTS_AUTH_BUTTONS_DIR, COMPONENTS_AUTH_CARDS_DIR];

  for (const dir of dirs) {
    if (await pathExists(fs, dir)) {
      const files = await fs.readdir(dir);
      const componentNames = files
        .filter(f => f.endsWith('.tsx') || f.endsWith('.ts'))
        .map(f => f.replace(/\.(tsx?)$/, ''));
      inspection.componentsAuthExist.push(...componentNames);
    }
  }
}

async function inspectAuthPages(ctx: GeneratorContext, inspection: AuthInspection): Promise<void> {
  const fs = ctx.fs;
  if (!(await pathExists(fs, APP_AUTH_DIR))) return;

  const pages = await findPageFiles(fs, APP_AUTH_DIR);
  inspection.pagesAuthExist = pages;
}

async function findPageFiles(fs: GeneratorContext['fs'], dir: string): Promise<string[]> {
  const pages: string[] = [];
  const entries = await fs.readdir(dir);
  for (const entry of entries) {
    const fullPath = `${dir}/${entry}`;
    try {
      const stat = await fs.stat(fullPath);
      if (stat.isDirectory()) {
        const subPages = await findPageFiles(fs, fullPath);
        pages.push(...subPages);
      } else if (entry === 'page.tsx' || entry === 'page.ts') {
        // Return relative path from app/(auth)
        const relPath = fullPath
          .replace(`${APP_AUTH_DIR}/`, '')
          .replace('/page.tsx', '')
          .replace('/page.ts', '');
        pages.push(relPath || 'root');
      }
    } catch {
      // Ignore stat errors
    }
  }
  return pages;
}

async function inspectEnvFile(ctx: GeneratorContext, inspection: AuthInspection): Promise<void> {
  const fs = ctx.fs;
  const envPath = join(ctx.awareness.projectRoot, '.env');
  inspection.envExists = await pathExists(fs, envPath);

  if (!inspection.envExists) return;

  const envContent = await fs.readFile(envPath);
  const envLines = readFileAsString(envContent).split('\n');
  const envVars = new Set<string>();

  for (const line of envLines) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const eqIndex = trimmed.indexOf('=');
      if (eqIndex > 0) {
        envVars.add(trimmed.substring(0, eqIndex).trim());
      }
    }
  }

  for (const secret of Object.keys(placeholderSecrets)) {
    if (envVars.has(secret)) {
      const value = getEnvValue(readFileAsString(envContent), secret);
      if (value && !isPlaceholderValue(secret, value)) {
        inspection.envHasAuthSecrets.push(secret);
      } else {
        inspection.envMissingAuthSecrets.push(secret);
      }
    } else {
      inspection.envMissingAuthSecrets.push(secret);
    }
  }
}

function getEnvValue(content: string, key: string): string | null {
  const regex = new RegExp(`^${key}\\s*=\\s*(.*)$`, 'm');
  const match = content.match(regex);
  return match ? match[1].trim() : null;
}

function isPlaceholderValue(key: string, value: string): boolean {
  const placeholder = placeholderSecrets[key];
  if (!placeholder) return false;
  // Check if value looks like a placeholder (contains "your-" or "generate-")
  return value.includes('your-') || value.includes('generate-') || value === placeholder;
}

async function inspectUiConfig(ctx: GeneratorContext, inspection: AuthInspection): Promise<void> {
  const fs = ctx.fs;
  inspection.componentsJsonExists = await pathExists(fs, 'components.json');

  if (inspection.componentsJsonExists) {
    const componentsJson = (await fs.readJson('components.json')) as {
      $schema?: string;
    };
    inspection.hasShadcnUi = !!componentsJson.$schema?.includes('shadcn');
  }

  if (await pathExists(fs, 'package.json')) {
    const pkg = (await fs.readJson('package.json')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
    };
    inspection.hasTailwindV4 = '@tailwindcss/postcss' in allDeps || 'tailwindcss@^4' in allDeps;
  }
}

async function inspectBlocklist(ctx: GeneratorContext, inspection: AuthInspection): Promise<void> {
  const fs = ctx.fs;
  const blocklistPath = `${DATA_DIR}/disposable-domains.json`;
  inspection.blocklistExists = await pathExists(fs, blocklistPath);
}
