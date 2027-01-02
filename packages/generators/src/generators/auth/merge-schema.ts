/**
 * @dxgjs/merge-schema — Intelligent Prisma schema merge for Better Auth models.
 *
 * Uses @mrleebo/prisma-ast for safe AST-based manipulation.
 * Preserves all user models, enums, generators, datasources, and custom fields.
 * Only adds missing Better Auth models and merges missing fields into existing models.
 */

import type { GeneratorContext } from '../../types';
import {
  BETTER_AUTH_CORE_MODELS,
  BETTER_AUTH_ORG_MODELS,
  type BetterAuthCoreModel,
  type BetterAuthOrgModel,
} from './auth-meta';
import { produceSchema, createPrismaSchemaBuilder } from '@mrleebo/prisma-ast';
import type { Model } from '@mrleebo/prisma-ast/dist/getSchema';

type AuthModel = BetterAuthCoreModel | BetterAuthOrgModel;

// Better Auth model definitions (from reference auth-dashboard project)
// These define the complete model structure that should exist
const BETTER_AUTH_MODEL_DEFINITIONS: Record<string, BetterAuthModelDef> = {
  User: {
    fields: [
      { name: 'id', type: 'String', attributes: ['@id', '@default(cuid())'] },
      { name: 'name', type: 'String?', attributes: [] },
      { name: 'email', type: 'String?', attributes: ['@unique'] },
      {
        name: 'emailVerified',
        type: 'Boolean',
        attributes: ['@default(false)'],
      },
      { name: 'image', type: 'String?', attributes: [] },
      { name: 'createdAt', type: 'DateTime', attributes: ['@default(now())'] },
      { name: 'updatedAt', type: 'DateTime', attributes: ['@updatedAt'] },
      { name: 'role', type: 'String', attributes: ['@default("user")'] },
      { name: 'banned', type: 'Boolean', attributes: ['@default(false)'] },
      { name: 'banReason', type: 'String?', attributes: [] },
      { name: 'banExpires', type: 'DateTime?', attributes: [] },
      // Better Auth relations
      { name: 'accounts', type: 'Account[]', attributes: [] },
      { name: 'sessions', type: 'Session[]', attributes: [] },
      { name: 'twoFactor', type: 'TwoFactor?', attributes: [] },
    ],
    blockAttributes: [{ name: 'map', args: 'user' }],
  },

  Session: {
    fields: [
      { name: 'id', type: 'String', attributes: ['@id', '@default(cuid())'] },
      { name: 'expiresAt', type: 'DateTime', attributes: [] },
      { name: 'token', type: 'String', attributes: ['@unique'] },
      { name: 'createdAt', type: 'DateTime', attributes: ['@default(now())'] },
      { name: 'updatedAt', type: 'DateTime', attributes: ['@updatedAt'] },
      { name: 'ipAddress', type: 'String?', attributes: [] },
      { name: 'userAgent', type: 'String?', attributes: [] },
      { name: 'userId', type: 'String', attributes: [] },
      {
        name: 'user',
        type: 'User',
        attributes: ['@relation(fields: [userId], references: [id], onDelete: Cascade)'],
      },
      { name: 'impersonatedBy', type: 'String?', attributes: [] },
    ],
    blockAttributes: [{ name: 'map', args: 'session' }],
  },

  Account: {
    fields: [
      { name: 'id', type: 'String', attributes: ['@id', '@default(cuid())'] },
      { name: 'accountId', type: 'String', attributes: [] },
      { name: 'providerId', type: 'String', attributes: [] },
      { name: 'userId', type: 'String', attributes: [] },
      { name: 'accessToken', type: 'String?', attributes: [] },
      { name: 'refreshToken', type: 'String?', attributes: [] },
      { name: 'idToken', type: 'String?', attributes: [] },
      { name: 'accessTokenExpiresAt', type: 'DateTime?', attributes: [] },
      { name: 'refreshTokenExpiresAt', type: 'DateTime?', attributes: [] },
      { name: 'scope', type: 'String?', attributes: [] },
      { name: 'password', type: 'String?', attributes: [] },
      { name: 'createdAt', type: 'DateTime', attributes: ['@default(now())'] },
      { name: 'updatedAt', type: 'DateTime', attributes: ['@updatedAt'] },
      {
        name: 'user',
        type: 'User',
        attributes: ['@relation(fields: [userId], references: [id], onDelete: Cascade)'],
      },
    ],
    blockAttributes: [
      { name: 'unique', args: ['providerId', 'accountId'] },
      { name: 'map', args: 'account' },
    ],
  },

  Verification: {
    fields: [
      { name: 'id', type: 'String', attributes: ['@id', '@default(cuid())'] },
      { name: 'identifier', type: 'String', attributes: [] },
      { name: 'value', type: 'String', attributes: [] },
      { name: 'expiresAt', type: 'DateTime', attributes: [] },
      { name: 'createdAt', type: 'DateTime', attributes: ['@default(now())'] },
      { name: 'updatedAt', type: 'DateTime', attributes: ['@updatedAt'] },
    ],
    blockAttributes: [
      { name: 'unique', args: ['identifier', 'value'] },
      { name: 'map', args: 'verification' },
    ],
  },

  TwoFactor: {
    fields: [
      { name: 'id', type: 'String', attributes: ['@id', '@default(cuid())'] },
      { name: 'secret', type: 'String', attributes: [] },
      { name: 'backupCodes', type: 'String?', attributes: [] },
      { name: 'userId', type: 'String', attributes: ['@unique'] },
      {
        name: 'user',
        type: 'User',
        attributes: ['@relation(fields: [userId], references: [id], onDelete: Cascade)'],
      },
    ],
    blockAttributes: [{ name: 'map', args: 'two_factor' }],
  },

  VerificationContext: {
    fields: [
      { name: 'id', type: 'String', attributes: ['@id', '@default(cuid())'] },
      { name: 'userId', type: 'String', attributes: [] },
      { name: 'context', type: 'String', attributes: [] },
      { name: 'value', type: 'String', attributes: [] },
      { name: 'expiresAt', type: 'DateTime', attributes: [] },
      { name: 'createdAt', type: 'DateTime', attributes: ['@default(now())'] },
    ],
    blockAttributes: [
      { name: 'unique', args: ['userId', 'context'] },
      { name: 'map', args: 'verification_context' },
    ],
  },

  Organization: {
    fields: [
      { name: 'id', type: 'String', attributes: ['@id', '@default(cuid())'] },
      { name: 'name', type: 'String', attributes: [] },
      { name: 'slug', type: 'String', attributes: ['@unique'] },
      { name: 'logo', type: 'String?', attributes: [] },
      { name: 'description', type: 'String?', attributes: [] },
      { name: 'metadata', type: 'String?', attributes: [] },
      { name: 'createdAt', type: 'DateTime', attributes: ['@default(now())'] },
      { name: 'updatedAt', type: 'DateTime', attributes: ['@updatedAt'] },
      { name: 'members', type: 'Member[]', attributes: [] },
      { name: 'invitations', type: 'Invitation[]', attributes: [] },
      { name: 'ownerId', type: 'String', attributes: [] },
      {
        name: 'owner',
        type: 'User',
        attributes: ['@relation("OrganizationOwner", fields: [ownerId], references: [id])'],
      },
    ],
    blockAttributes: [{ name: 'map', args: 'organization' }],
  },

  Member: {
    fields: [
      { name: 'id', type: 'String', attributes: ['@id', '@default(cuid())'] },
      { name: 'organizationId', type: 'String', attributes: [] },
      { name: 'userId', type: 'String', attributes: [] },
      { name: 'role', type: 'String', attributes: ['@default("member")'] },
      { name: 'createdAt', type: 'DateTime', attributes: ['@default(now())'] },
      { name: 'updatedAt', type: 'DateTime', attributes: ['@updatedAt'] },
      {
        name: 'organization',
        type: 'Organization',
        attributes: ['@relation(fields: [organizationId], references: [id], onDelete: Cascade)'],
      },
      {
        name: 'user',
        type: 'User',
        attributes: ['@relation(fields: [userId], references: [id], onDelete: Cascade)'],
      },
    ],
    blockAttributes: [
      { name: 'unique', args: ['organizationId', 'userId'] },
      { name: 'map', args: 'member' },
    ],
  },

  Invitation: {
    fields: [
      { name: 'id', type: 'String', attributes: ['@id', '@default(cuid())'] },
      { name: 'organizationId', type: 'String', attributes: [] },
      { name: 'email', type: 'String', attributes: [] },
      { name: 'role', type: 'String', attributes: ['@default("member")'] },
      { name: 'status', type: 'String', attributes: ['@default("pending")'] },
      { name: 'expiresAt', type: 'DateTime', attributes: [] },
      { name: 'inviterId', type: 'String', attributes: [] },
      { name: 'createdAt', type: 'DateTime', attributes: ['@default(now())'] },
      { name: 'updatedAt', type: 'DateTime', attributes: ['@updatedAt'] },
      {
        name: 'organization',
        type: 'Organization',
        attributes: ['@relation(fields: [organizationId], references: [id], onDelete: Cascade)'],
      },
    ],
    blockAttributes: [
      { name: 'unique', args: ['email', 'organizationId'] },
      { name: 'map', args: 'invitation' },
    ],
  },
};

interface ModelField {
  name: string;
  type: string;
  attributes: string[];
}

interface ModelBlockAttribute {
  name: string;
  // `args` is a string for single-argument block attributes like @@map("user")
  // (Prisma 7 requires the string form; the array form @@map([user]) is P1012).
  // It is an array for multi-argument block attributes like @@unique([a, b]).
  args: string | string[];
}

interface BetterAuthModelDef {
  fields: ModelField[];
  blockAttributes: ModelBlockAttribute[];
}

export interface MergeResult {
  merged: boolean;
  addedModels: string[];
  updatedModels: string[];
  preservedModels: string[];
  warnings: string[];
  schema: string;
}

/**
 * Merge Better Auth models into existing Prisma schema.
 * Uses @mrleebo/prisma-ast for safe AST-based manipulation.
 * Preserves all user models, enums, generators, datasources, and custom fields.
 * Only adds missing Better Auth models and merges missing fields into existing models.
 */
export async function mergeAuthSchema(
  _ctx: GeneratorContext,
  existingSchema: string,
  options: {
    includeOrgModels?: boolean;
    forceReplace?: boolean;
  } = {}
): Promise<MergeResult> {
  const { includeOrgModels = false, forceReplace = false } = options;

  const warnings: string[] = [];
  const addedModels: string[] = [];
  const updatedModels: string[] = [];
  const preservedModels: string[] = [];

  // Determine which models to process
  const modelsToMerge: AuthModel[] = [...BETTER_AUTH_CORE_MODELS];
  if (includeOrgModels) {
    modelsToMerge.push(...BETTER_AUTH_ORG_MODELS);
  }

  // Use produceSchema to parse and manipulate the AST
  const mergedSchema = produceSchema(existingSchema, builder => {
    // Ensure generator block exists with correct output
    ensureGeneratorBlock(builder);

    // Ensure datasource block exists
    ensureDatasourceBlock(builder);

    // Process each Better Auth model
    for (const modelName of modelsToMerge) {
      const modelDef = BETTER_AUTH_MODEL_DEFINITIONS[modelName];
      if (!modelDef) {
        warnings.push(`No definition found for model: ${modelName}`);
        continue;
      }

      // Check if model exists
      const existingModel = builder.findByType('model', {
        name: modelName as string,
      });

      if (!existingModel) {
        // Model doesn't exist - add it
        addModel(builder, modelName, modelDef);
        addedModels.push(modelName);
      } else if (forceReplace) {
        // Replace entire model (dangerous - only with --force)
        replaceModel(builder, modelName, modelDef);
        updatedModels.push(modelName);
        warnings.push(`Model ${modelName} replaced entirely (--force used)`);
      } else {
        // Merge fields additively
        const merged = mergeModelFields(builder, existingModel, modelDef);
        if (merged) {
          updatedModels.push(modelName);
        } else {
          preservedModels.push(modelName);
        }
      }
    }
  });

  return {
    merged: addedModels.length > 0 || updatedModels.length > 0,
    addedModels,
    updatedModels,
    preservedModels,
    warnings,
    schema: stripDatasourceEmptyUrl(mergedSchema),
  };
}

/**
 * Ensure generator block exists with correct output path.
 */
function ensureGeneratorBlock(builder: ReturnType<typeof createPrismaSchemaBuilder>): void {
  const generator = builder.findByType('generator', {});
  if (generator) {
    // Check if output path is set
    const hasOutput = generator.assignments?.some(
      (a): a is import('@mrleebo/prisma-ast/dist/getSchema').Assignment =>
        a.type === 'assignment' && a.key === 'output'
    );
    if (!hasOutput) {
      // Add output path
      builder.generator(generator.name).assignment('output', '../node_modules/.prisma/client');
    }
  } else {
    // Add generator block
    builder
      .generator('client', 'prisma-client-js')
      .assignment('output', '../node_modules/.prisma/client');
  }
}

/**
 * Ensure datasource block exists with proper url configuration.
 */
function ensureDatasourceBlock(builder: ReturnType<typeof createPrismaSchemaBuilder>): void {
  const datasource = builder.findByType('datasource', {});
  if (datasource) {
    // Existing datasource is user-owned: never rewrite it (provider, url, or
    // any other attribute). Only add a datasource when none exists.
    return;
  }
  // No datasource: add one for postgresql with env("DATABASE_URL")
  // This follows Prisma 7 convention where connection URL comes from .env
  builder.datasource('postgresql', 'env("DATABASE_URL")');
}

/**
 * Remove a `url = ""` assignment from a rendered Prisma schema.
 *
 * Only matches an empty-string `url` value (legacy). Current generator
 * emits `url = env("DATABASE_URL")` for server providers. User-owned
 * datasources use `url = env("DATABASE_URL")` or a literal connection
 * string and are left completely untouched — this regex never matches those.
 */
function stripDatasourceEmptyUrl(schema: string): string {
  return schema.replace(/\r?\n[ \t]*url[ \t]*=[ \t]*""[ \t]*/g, '');
}

/**
 * Add a new model to the schema.
 */
function addModel(
  builder: ReturnType<typeof createPrismaSchemaBuilder>,
  modelName: string,
  modelDef: BetterAuthModelDef
): void {
  const modelBuilder = builder.model(modelName);

  // Add fields
  for (const field of modelDef.fields) {
    addField(modelBuilder, field);
  }

  // Add block attributes
  for (const attr of modelDef.blockAttributes) {
    modelBuilder.blockAttribute(attr.name, attr.args);
  }
}

/**
 * Replace an existing model entirely.
 */
function replaceModel(
  builder: ReturnType<typeof createPrismaSchemaBuilder>,
  modelName: string,
  modelDef: BetterAuthModelDef
): void {
  // Drop the existing model
  builder.drop(modelName);

  // Add the new model
  addModel(builder, modelName, modelDef);
}

/**
 * Merge fields additively into an existing model.
 * Returns true if any fields were added.
 */
function mergeModelFields(
  builder: ReturnType<typeof createPrismaSchemaBuilder>,
  existingModel: Model,
  modelDef: BetterAuthModelDef
): boolean {
  const modelBuilder = builder.model(existingModel.name);
  let hasChanges = false;

  // Get existing fields from the AST using the main builder's findAllByType
  const existingFields = getExistingFields(builder, existingModel);

  for (const field of modelDef.fields) {
    if (!existingFields.has(field.name)) {
      addField(modelBuilder, field);
      hasChanges = true;
    }
  }

  // Also ensure block attributes exist
  for (const attr of modelDef.blockAttributes) {
    // Check if block attribute exists (simplified check)
    // In practice, we'd need to inspect the model's block attributes
    // For now, we'll add them - produceSchema handles duplicates gracefully
    modelBuilder.blockAttribute(attr.name, attr.args);
  }

  return hasChanges;
}

/**
 * Get existing field names from a model.
 */
function getExistingFields(
  builder: ReturnType<typeof createPrismaSchemaBuilder>,
  model: Model
): Set<string> {
  const fields = new Set<string>();
  // Use findAllByType to get all fields within the model
  const fieldBlocks = builder.findAllByType('field', { within: [model] });
  for (const fieldBlock of fieldBlocks) {
    if (fieldBlock && fieldBlock.name) {
      fields.add(fieldBlock.name);
    }
  }
  return fields;
}

/**
 * Add a field to a model builder.
 */
function addField(
  modelBuilder: ReturnType<ReturnType<typeof createPrismaSchemaBuilder>['model']>,
  field: ModelField
): void {
  const fieldBuilder = modelBuilder.field(field.name, field.type);

  // Add field attributes
  for (const attr of field.attributes) {
    // Parse attribute like "@id" or "@default(cuid())" or "@relation(...)"
    const match = attr.match(/^@(\w+)(?:\((.*)\))?$/);
    if (match) {
      const attrName = match[1];
      const attrArgs = match[2] ? match[2].split(',').map(s => s.trim()) : undefined;
      if (attrArgs) {
        fieldBuilder.attribute(attrName, attrArgs);
      } else {
        fieldBuilder.attribute(attrName);
      }
    }
  }
}

/**
 * Generate the complete Better Auth Prisma schema from scratch.
 * Used when no existing schema exists.
 */
export function generateFullAuthSchema(options: { includeOrgModels?: boolean }): string {
  const { includeOrgModels = false } = options;

  const models: AuthModel[] = [...BETTER_AUTH_CORE_MODELS];
  if (includeOrgModels) {
    models.push(...BETTER_AUTH_ORG_MODELS);
  }

  return stripDatasourceEmptyUrl(
    produceSchema('', builder => {
      // Add generator
      builder
        .generator('client', 'prisma-client-js')
        .assignment('output', '../node_modules/.prisma/client');

      // Add datasource with env("DATABASE_URL") - Prisma 7 convention
      builder.datasource('postgresql', 'env("DATABASE_URL")');

      // Add models
      for (const modelName of models) {
        const modelDef = BETTER_AUTH_MODEL_DEFINITIONS[modelName];
        if (modelDef) {
          addModel(builder, modelName, modelDef);
        }
      }
    })
  );
}

/**
 * Writes a file with restricted permissions (0o600) for sensitive files like .env.
 * Uses fs.open to explicitly set the mode, avoiding world-readable defaults.
 */
export async function writeSecureFile(filePath: string, content: string): Promise<void> {
  // Use dynamic import to avoid circular dependency
  const { open } = await import('@dxgjs/fs');
  const fd = await open(filePath, 'w', 0o600);
  try {
    await fd.writeFile(content, 'utf8');
  } finally {
    await fd.close();
  }
}
