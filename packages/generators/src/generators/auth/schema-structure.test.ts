import { describe, test, expect } from 'vitest';
import { generateFullAuthSchema } from './merge-schema';

// Modèles du schéma de référence Better Auth (générés par le générateur auth).
const AUTH_MODELS = [
  'User',
  'Session',
  'Account',
  'Verification',
  'TwoFactor',
  'VerificationContext',
];

function extractModelBlocks(schema: string): Map<string, string> {
  const blocks = new Map<string, string>();
  const modelRegex = /model (\w+)\s*{/g;
  let match: RegExpExecArray | null;
  while ((match = modelRegex.exec(schema)) !== null) {
    const modelName = match[1];
    let depth = 1;
    let i = match.index + match[0].length;
    while (i < schema.length && depth > 0) {
      if (schema[i] === '{') depth++;
      else if (schema[i] === '}') depth--;
      i++;
    }
    blocks.set(modelName, schema.slice(match.index, i));
  }
  return blocks;
}

function baseType(type: string): string {
  return type.replace(/\[\]$/, '').replace(/\?$/, '');
}

function fieldsOf(block: string): { name: string; type: string }[] {
  const fields: { name: string; type: string }[] = [];
  for (const line of block.split('\n')) {
    const m = line.match(/^\s+([A-Za-z_]\w*)\s+([A-Za-z_]\w*(\[\])?\??)/);
    if (m) fields.push({ name: m[1], type: m[2] });
  }
  return fields;
}

function relationFields(block: string): { name: string; target: string }[] {
  return fieldsOf(block)
    .filter(f => AUTH_MODELS.includes(baseType(f.type)))
    .map(f => ({ name: f.name, target: baseType(f.type) }));
}

describe('Auth Generator - Schema Structural Checks', () => {
  test('generated Verification model has no userId / user relation', () => {
    const schema = generateFullAuthSchema({ includeOrgModels: false });
    const blocks = extractModelBlocks(schema);

    expect(blocks.has('Verification')).toBe(true);
    const verification = blocks.get('Verification')!;
    // Better Auth's official verification table carries no userId and no user relation.
    expect(verification).not.toMatch(/userId/);
    expect(verification).not.toMatch(/user\b/);
    const vFields = relationFields(verification);
    expect(vFields).toHaveLength(0);
  });

  test('generated User model has no orphan verifications relation', () => {
    const schema = generateFullAuthSchema({ includeOrgModels: false });
    const blocks = extractModelBlocks(schema);

    expect(blocks.has('User')).toBe(true);
    const user = blocks.get('User')!;
    // The orphan relation that caused P1012 is removed; Better Auth does not own it.
    expect(user).not.toMatch(/verifications/);
    const uFields = relationFields(user);
    const uTargets = uFields.map(f => f.target);
    expect(uTargets).not.toContain('Verification');
  });

  test('every relation in the generated schema has its opposite field', () => {
    const schema = generateFullAuthSchema({ includeOrgModels: false });
    const blocks = extractModelBlocks(schema);

    const allFields = new Map<string, { name: string; target: string }[]>();
    for (const [model, block] of blocks) {
      allFields.set(model, relationFields(block));
    }

    for (const [model, fields] of allFields) {
      for (const f of fields) {
        const opposite = allFields.get(f.target);
        expect(opposite).toBeDefined();
        expect(opposite!.some(o => o.target === model)).toBe(true);
      }
    }
  });
});
