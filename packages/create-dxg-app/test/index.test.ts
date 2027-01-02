import { describe, it, expect } from 'vitest';
import { name, version, description } from '../src/index.js';

describe('create-dxg-app package metadata', () => {
  it('exports correct package name', () => {
    expect(name).toBe('create-dxg-app');
  });

  it('exports current version', () => {
    expect(version).toBe('0.0.0');
  });

  it('exports description', () => {
    expect(description).toBe(
      'Project scaffolding for DXG: Next.js + Database + Auth in one command'
    );
  });
});
