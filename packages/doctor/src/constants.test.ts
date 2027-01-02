import { describe, it, expect } from 'vitest';
import { SUGGESTED_ADD_DB_COMMAND } from './constants';

describe('constants', () => {
  it('exports suggested add db command as dxg add db', () => {
    expect(SUGGESTED_ADD_DB_COMMAND).toBe('dxg add db');
  });
});
