import { formatError, formatErrorJSON, getBugReportUrl, isExpectedError } from '@dxgjs/errors';

export class ErrorRenderer {
  static renderHuman(error: unknown): void {
    console.error(formatError(error));
  }

  static renderJSON(error: unknown): void {
    console.error(JSON.stringify(formatErrorJSON(error), null, 2));
  }

  static getBugReportUrl(
    error: unknown,
    options: {
      cliVersion?: string;
      framework?: { name: string; detected: boolean; version?: string };
    } = {}
  ): string | null {
    return getBugReportUrl(error, options);
  }

  static isBug(error: unknown): boolean {
    return !isExpectedError(error);
  }
}
