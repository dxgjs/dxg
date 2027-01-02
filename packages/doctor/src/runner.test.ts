import { describe, it, expect } from 'vitest';
import { determineExitCode } from './runner';
import type { DoctorReport } from './types';

function makeReport(overrides: Partial<DoctorReport> = {}): DoctorReport {
  return {
    results: { env: [], project: [], database: [], scripts: [], auth: [] },
    summary: { ok: 0, info: 0, warn: 0, error: 0, fixable: 0 },
    hasErrors: false,
    hasWarnings: false,
    hasFixes: false,
    ...overrides,
  };
}

describe('determineExitCode', () => {
  describe('check-only mode', () => {
    it('returns 0 when no errors and no warnings', () => {
      const report = makeReport({ hasErrors: false, hasWarnings: false });
      expect(determineExitCode(report, { checkOnly: true, strict: false })).toBe(0);
      expect(determineExitCode(report, { checkOnly: true, strict: true })).toBe(0);
    });

    it('returns 1 when errors present (strict irrelevant)', () => {
      const report = makeReport({ hasErrors: true, hasWarnings: false });
      expect(determineExitCode(report, { checkOnly: true, strict: false })).toBe(1);
      expect(determineExitCode(report, { checkOnly: true, strict: true })).toBe(1);
    });

    it('returns 0 for warnings without --strict', () => {
      const report = makeReport({ hasErrors: false, hasWarnings: true });
      expect(determineExitCode(report, { checkOnly: true, strict: false })).toBe(0);
    });

    it('returns 1 for single warning with --strict', () => {
      const report = makeReport({ hasErrors: false, hasWarnings: true });
      expect(determineExitCode(report, { checkOnly: true, strict: true })).toBe(1);
    });
  });

  describe('normal mode', () => {
    it('returns 0 when no errors', () => {
      const report = makeReport({ hasErrors: false, hasWarnings: false });
      expect(determineExitCode(report, { checkOnly: false })).toBe(0);
    });

    it('returns 0 for warnings (strict not allowed in normal mode)', () => {
      const report = makeReport({ hasErrors: false, hasWarnings: true });
      expect(determineExitCode(report, { checkOnly: false })).toBe(0);
    });

    it('returns 1 when errors present', () => {
      const report = makeReport({ hasErrors: true, hasWarnings: false });
      expect(determineExitCode(report, { checkOnly: false })).toBe(1);
    });
  });
});
