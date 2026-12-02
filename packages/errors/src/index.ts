/**
 * DXG Error Hierarchy
 *
 * Provides typed, structured errors with recovery hints and machine-readable output.
 * All DXG errors should inherit from DXGError.
 */

import pc from "picocolors";
import os from "node:os";

export type RecoveryAction =
  | "retry"
  | "reconfigure"
  | "manual-intervention"
  | "manual"
  | "abort";

export interface DXGErrorOptions {
  recoverable?: boolean;
  hints?: string[];
  docsUrl?: string;
  recoveryAction?: RecoveryAction;
  cause?: Error;
  /**
   * Whether this error is an expected user error (not a bug).
   * Expected errors: prompt cancellation, invalid options, doctor-detected issues,
   * and typed DXG errors that represent user mistakes.
   * Unexpected errors (bugs): everything else.
   * @default true for DXGError subclasses, false for unknown errors
   */
  expected?: boolean;
}

/**
 * Centralized documentation URLs for DXG errors.
 * These point to Prisma ORM v7 documentation and external references.
 * When a dxg.dev documentation site exists, migrate to dxg.dev/errors/* URLs.
 */
export const ERROR_DOCS_URLS = {
  PrismaVersionConflictError: "https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7",
  ProviderUnsupportedError: "https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases",
  ProviderMismatchError: "https://www.prisma.io/docs/orm/v7/reference/prisma-schema-reference",
  BuildBlockedError: "https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/generating-prisma-client",
  TemplateMissingError: "https://github.com/dxgjs/dxg/issues",
  InstallerFailureError: "https://www.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/introduction",
  ValidationError: "https://www.prisma.io/docs/orm/v7/reference/errors",
  GitError: "https://git-scm.com/doc",
  SpawnError: "https://nodejs.org/docs/latest/api/child_process.html",
} as const;

export type ErrorName = keyof typeof ERROR_DOCS_URLS;

/**
 * Get the documentation URL for a given error name.
 * Uses centralized ERROR_DOCS_URLS to avoid hardcoded URLs in error classes.
 */
export function getDocsUrl(errorName: ErrorName): string {
  return ERROR_DOCS_URLS[errorName];
}

/**
 * Allowed hostnames for documentation URLs.
 * Used for validation in tests to ensure no unexpected external domains.
 */
export const ALLOWED_DOCS_HOSTNAMES = [
  "www.prisma.io",
  "github.com",
  "git-scm.com",
  "nodejs.org",
] as const;

/**
 * Base DXGError class with structured error information.
 */
export class DXGError extends Error {
  public readonly code: string;
  public readonly recoverable: boolean;
  public readonly hints: string[];
  public readonly docsUrl: string;
  public readonly recoveryAction: RecoveryAction;
  public readonly cause?: Error;
  public readonly expected: boolean;

  constructor(code: string, message: string, options: DXGErrorOptions = {}) {
    super(message);
    this.name = "DXGError";
    this.code = code;
    this.recoverable = options.recoverable ?? false;
    this.hints = options.hints ?? [];
    this.docsUrl = options.docsUrl ?? "";
    this.recoveryAction = options.recoveryAction ?? "abort";
    this.cause = options.cause;
    // DXGError subclasses represent known error conditions (user errors), so default to expected
    this.expected = options.expected ?? true;

    // Maintains proper stack trace (only available on V8)
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, DXGError);
    }
  }

  /**
   * Serializes the error for structured logging / machine-readable output.
   */
  toJSON(): object {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      recoverable: this.recoverable,
      hints: this.hints,
      docsUrl: this.docsUrl,
      recoveryAction: this.recoveryAction,
      expected: this.expected,
      stack: this.stack,
      cause: this.cause?.message ?? null,
    };
  }
}

/**
 * Thrown when the project declares an incompatible Prisma version.
 * User must align their package.json to the verified 7.x pin (prisma@7).
 */
export class PrismaVersionConflictError extends DXGError {
  constructor(message: string, options: DXGErrorOptions = {}) {
    super("DXG_ERR_PRISMA_VERSION_CONFLICT", message, {
      recoverable: true,
      hints: [
        "Align the declared Prisma version to 7.x (e.g., ^7.10.1 for package.json, @7 for CLI)",
        "Run `dxg add database` again after fixing package.json",
      ],
      docsUrl: getDocsUrl("PrismaVersionConflictError"),
      recoveryAction: "reconfigure",
      ...options,
    });
    this.name = "PrismaVersionConflictError";
  }
}

/**
 * Thrown when a database provider is not supported by the generator.
 */
export class ProviderUnsupportedError extends DXGError {
  constructor(
    provider: string,
    supportedProviders: string[] = [],
    options: DXGErrorOptions = {},
  ) {
    super(
      "DXG_ERR_UNSUPPORTED_PROVIDER",
      `Provider "${provider}" is not supported.`,
      {
        recoverable: true,
        hints:
          supportedProviders.length > 0
            ? [
                `Supported providers: ${supportedProviders.join(", ")}`,
                `Rerun with a supported provider: --provider <name>`,
              ]
            : [`Rerun with a supported provider: --provider <name>`],
        docsUrl: getDocsUrl("ProviderUnsupportedError"),
        recoveryAction: "reconfigure",
        ...options,
      },
    );
    this.name = "ProviderUnsupportedError";
  }
}

/**
 * Thrown when the requested database provider differs from the existing Prisma configuration.
 */
export class ProviderMismatchError extends DXGError {
  public readonly existingProvider: string;
  public readonly requestedProvider: string;

  constructor(
    existingProvider: string,
    requestedProvider: string,
    options: DXGErrorOptions = {},
  ) {
    const docsUrl = getDocsUrl("ProviderMismatchError");
    super(
      "DXG_ERR_PROVIDER_MISMATCH",
      `Prisma is already configured with "${existingProvider}".\n  You requested "${requestedProvider}".`,
      {
        recoverable: false,
        hints: [
          `Rerun with the already configured provider: --provider ${existingProvider}`,
          `To change provider, follow the Prisma guide: ${docsUrl}`,
        ],
        docsUrl,
        recoveryAction: "manual",
        ...options,
      },
    );
    this.name = "ProviderMismatchError";
    this.existingProvider = existingProvider;
    this.requestedProvider = requestedProvider;
  }
}

/**
 * Thrown when a build script is blocked by the package manager.
 * User must approve the build and rebuild.
 */
export class BuildBlockedError extends DXGError {
  constructor(blockedPackages: string[], options: DXGErrorOptions = {}) {
    const packageList = blockedPackages.join(", ");
    super(
      "DXG_ERR_BUILD_BLOCKED",
      `Build scripts blocked for: ${packageList}`,
      {
        recoverable: true,
        hints: [
          `Approve builds: pnpm approve-builds ${packageList} / npm install-scripts approve ${packageList} / bun pm trust ${packageList}`,
          "Then rebuild: pnpm rebuild / npm rebuild / bun install",
        ],
        docsUrl: getDocsUrl("BuildBlockedError"),
        recoveryAction: "retry",
        ...options,
      },
    );
    this.name = "BuildBlockedError";
  }
}

/**
 * Thrown when a required template file is missing.
 */
export class TemplateMissingError extends DXGError {
  constructor(templatePath: string, options: DXGErrorOptions = {}) {
    super(
      "DXG_ERR_TEMPLATE_MISSING",
      `Template file not found: ${templatePath}`,
      {
        recoverable: false,
        hints: [
          "This is likely a DXG installation issue",
          "Try reinstalling DXG: `npm install -g dxg@latest`",
          "If the problem persists, report an issue at https://github.com/dxgjs/dxg/issues",
        ],
        docsUrl: getDocsUrl("TemplateMissingError"),
        recoveryAction: "manual-intervention",
        ...options,
      },
    );
    this.name = "TemplateMissingError";
  }
}

/**
 * Thrown when the dependency installer fails.
 */
export class InstallerFailureError extends DXGError {
  constructor(reason: string, output: string, options: DXGErrorOptions = {}) {
    super(
      "DXG_ERR_INSTALLER_FAILURE",
      `Dependency installation failed (${reason}): ${output}`,
      {
        recoverable: true,
        hints: [
          "Check the installation output above for the root cause",
          "Ensure you have network connectivity and the package registry is accessible",
          "Try running the suggested package manager command manually",
        ],
        docsUrl: getDocsUrl("InstallerFailureError"),
        recoveryAction: "retry",
        ...options,
      },
    );
    this.name = "InstallerFailureError";
  }
}

/**
 * Thrown when validation fails (e.g., missing required fields, invalid input).
 */
export class ValidationError extends DXGError {
  constructor(message: string, options: DXGErrorOptions = {}) {
    super("DXG_ERR_VALIDATION", message, {
      recoverable: true,
      hints: [
        "Check the error message for the specific validation failure",
        "Provide the required values and try again",
      ],
      docsUrl: getDocsUrl("ValidationError"),
      recoveryAction: "reconfigure",
      ...options,
    });
    this.name = "ValidationError";
  }
}

/**
 * Thrown when a Git operation fails.
 */
export class GitError extends DXGError {
  constructor(message: string, options: DXGErrorOptions = {}) {
    super("DXG_ERR_GIT", `Git operation failed: ${message}`, {
      recoverable: true,
      hints: [
        "Ensure you are in a Git repository",
        "Check that Git is installed and accessible in PATH",
        "Verify you have the necessary permissions",
      ],
      docsUrl: getDocsUrl("GitError"),
      recoveryAction: "manual-intervention",
      ...options,
    });
    this.name = "GitError";
  }
}

/**
 * Thrown when a child process spawn fails.
 */
export class SpawnError extends DXGError {
  constructor(
    command: string,
    args: string[],
    message: string,
    options: DXGErrorOptions = {},
  ) {
    super(
      "DXG_ERR_SPAWN",
      `Failed to spawn ${command} ${args.join(" ")}: ${message}`,
      {
        recoverable: true,
        hints: [
          `Ensure ${command} is installed and in PATH`,
          "Check that the command arguments are valid",
          "Verify you have the necessary permissions to execute the command",
        ],
        docsUrl: getDocsUrl("SpawnError"),
        recoveryAction: "manual-intervention",
        ...options,
      },
    );
    this.name = "SpawnError";
  }
}

/**
 * Type guard to check if an error is a DXGError.
 */
export function isDXGError(error: unknown): error is DXGError {
  return error instanceof DXGError;
}

/**
 * Formats a DXGError for user-friendly console output.
 * Includes hints, docs URL, and recovery action.
 */
export function formatError(error: unknown): string {
  if (error instanceof DXGError) {
    // Special formatting for ProviderMismatchError - clean format with providers in parentheses
    if (error instanceof ProviderMismatchError) {
      let message = `${pc.red(`Error [${error.code}]`)}: Prisma is already configured with "${error.existingProvider}" (requested: "${error.requestedProvider}")`;

      if (error.hints.length > 0) {
        message += "\n\nHints:";
        for (const hint of error.hints) {
          message += `\n  • ${hint}`;
        }
      }

      if (error.docsUrl) {
        message += `\n\nDocs: ${error.docsUrl}`;
      }

      if (error.recoveryAction) {
        message += `\nRecovery: ${error.recoveryAction}`;
      }

      if (error.cause) {
        message += `\n\nCaused by: ${error.cause.message}`;
      }

      return message;
    }

    // Default formatting for DXG errors
    let message = `${pc.red(`Error [${error.code}]`)}: ${error.message}`;

    if (error.hints.length > 0) {
      message += "\n\nHints:";
      for (const hint of error.hints) {
        message += `\n  • ${hint}`;
      }
    }

    if (error.docsUrl) {
      message += `\n\nDocs: ${error.docsUrl}`;
    }

    if (error.recoveryAction) {
      message += `\nRecovery: ${error.recoveryAction}`;
    }

    if (error.cause) {
      message += `\n\nCaused by: ${error.cause.message}`;
    }

    return message;
  }

  // For regular errors, just return the message
  if (error instanceof Error) {
    return `Error: ${error.message}`;
  }

  // For unknown errors, stringify
  return `Error: ${String(error)}`;
}

/**
 * Formats a DXGError as a machine-readable JSON object.
 * Useful for CI/CD, logging, and programmatic error handling.
 */
export function formatErrorJSON(error: unknown): object {
  if (error instanceof DXGError) {
    return error.toJSON();
  }

  if (error instanceof Error) {
    return {
      name: error.name,
      code: "DXG_ERR_UNKNOWN",
      message: error.message,
      recoverable: false,
      hints: [],
      docsUrl: "",
      recoveryAction: "abort",
      stack: error.stack,
      cause: null,
    };
  }

  return {
    name: "UnknownError",
    code: "DXG_ERR_UNKNOWN",
    message: String(error),
    recoverable: false,
    hints: [],
    docsUrl: "",
    recoveryAction: "abort",
    stack: null,
    cause: null,
  };
}

/**
 * Legacy compatibility: formatDXGError -> formatError
 * @deprecated Use formatError instead
 */
export function formatDXGError(error: unknown): string {
  return formatError(error);
}

/**
 * Type guard to check if an error is an "expected" user error (not a bug).
 * Expected errors are DXGError subclasses with expected=true (default).
 * Unexpected errors (bugs) are: non-DXGError instances, or DXGError with expected=false.
 */
export function isExpectedError(error: unknown): boolean {
  if (error instanceof DXGError) {
    return error.expected;
  }
  // Regular Errors and unknown errors are unexpected (potential bugs)
  return false;
}

/**
 * Anonymizes file paths in a string by replacing the user's home directory with ~.
 * Also handles Windows-style paths with backslashes.
 */
function anonymizePaths(input: string): string {
  const homeDir = os.homedir();
  if (!homeDir) return input;

  // Escape special regex characters in homeDir
  const escapedHomeDir = homeDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Also create a forward-slash version for matching paths in stack traces
  // (stack traces typically use forward slashes even on Windows)
  const homeDirForward = homeDir.replace(/\\/g, "/");
  const escapedHomeDirForward = homeDirForward.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Replace home directory with ~ (handle both forward and backslashes)
  let result = input.replace(new RegExp(escapedHomeDir, "g"), "~");
  result = result.replace(new RegExp(escapedHomeDirForward, "g"), "~");
  return result;
}

/**
 * Truncates a string to a maximum length, keeping the beginning and adding [truncated] marker.
 */
function truncateString(input: string, maxLength: number): string {
  if (input.length <= maxLength) return input;
  const marker = " [truncated]";
  const keepLength = maxLength - marker.length;
  return input.slice(0, keepLength) + marker;
}

/**
 * Builds a GitHub bug report URL for an unexpected error.
 * Returns null for expected errors (user errors that don't need a bug report).
 *
 * The URL includes:
 * - title: short error summary
 * - logs: formatted error message + stack trace (anonymized, truncated)
 * - environment: @dxgjs/cli version, Node.js, OS, arch, package manager
 *
 * Pure function - no side effects, suitable for testing.
 */
interface ErrorJSON {
  name: string;
  code: string;
  message: string;
  recoverable: boolean;
  hints: string[];
  docsUrl: string;
  recoveryAction: RecoveryAction;
  expected?: boolean;
  stack: string | null;
  cause: string | null;
}

interface BugReportOptions {
  cliVersion: string;
  packageManager?: string;
  maxUrlLength?: number;
  framework?: {
    name: string;
    detected: boolean;
    version?: string;
  };
}

export function buildBugReportUrl(
  error: unknown,
  options: BugReportOptions,
): string | null {
  // Don't create bug report URLs for expected errors
  if (isExpectedError(error)) {
    return null;
  }

  const cliVersion = options.cliVersion ?? "unknown";
  const packageManager = options.packageManager ?? "unknown";
  const maxUrlLength = options.maxUrlLength ?? 7000;

  // Format error for logs
  const formattedError = formatError(error);
  const errorJson = formatErrorJSON(error) as ErrorJSON;
  const stack = error instanceof Error ? error.stack : null;

  // Build logs: formatted error + stack trace
  let logs = formattedError;
  if (stack) {
    logs += "\n\nStack trace:\n" + stack;
  }

  // Anonymize paths
  logs = anonymizePaths(logs);

  // Build environment info
  const environmentLines = [
    `@dxgjs/cli: ${cliVersion}`,
    `Node.js: ${process.version}`,
    `OS: ${process.platform} ${process.arch}`,
    `Package manager: ${packageManager}`,
  ];

  // Add framework info if available
  if (options.framework && options.framework.detected) {
    const fw = options.framework;
    const fwVersion = fw.version ? ` ${fw.version}` : "";

    // Display name mapping for non-Next.js frameworks
    const frameworkDisplayNames: Record<string, string> = {
      vite: "Vite",
      astro: "Astro",
      "react-router": "React Router",
    };

    if (fw.name === "next-app") {
      environmentLines.push(`Framework: Next.js${fwVersion} (App Router)`);
    } else if (fw.name === "next-pages") {
      environmentLines.push(`Framework: Next.js${fwVersion} (Pages Router)`);
    } else if (fw.name.startsWith("next")) {
      environmentLines.push(`Framework: Next.js${fwVersion} (${fw.name})`);
    } else if (frameworkDisplayNames[fw.name]) {
      // Non-Next.js frameworks with display names and versions
      environmentLines.push(`Framework: ${frameworkDisplayNames[fw.name]}${fwVersion}`);
    } else {
      // Fallback for any other framework
      environmentLines.push(`Framework: ${fw.name}${fwVersion}`);
    }
  }

  const environment = environmentLines.join("\n");

  // Build URL params
  const params = new URLSearchParams();
  params.set("title", `bug: ${errorJson.code ?? "DXG_ERR_UNKNOWN"} - ${errorJson.message ?? String(error)}`.slice(0, 100));
  params.set("logs", logs);
  params.set("environment", environment);

  const baseUrl = "https://github.com/dxgjs/dxg/issues/new?template=bug_report.yml&";
  const url = baseUrl + params.toString();

  // Truncate if too long (keep beginning of logs)
  if (url.length > maxUrlLength) {
    // Rebuild with truncated logs
    const excess = url.length - maxUrlLength;
    const truncatedLogs = truncateString(logs, logs.length - excess - 50); // buffer
    params.set("logs", truncatedLogs);
    const truncatedUrl = baseUrl + params.toString();
    return truncatedUrl.length > maxUrlLength
      ? truncateString(truncatedUrl, maxUrlLength)
      : truncatedUrl;
  }

  return url;
}

/**
 * Gets the bug report URL for an error, or null if it's an expected error.
 * Convenience function that reads version from package.json if available.
 */
export function getBugReportUrl(
  error: unknown,
  options: { cliVersion?: string; framework?: { name: string; detected: boolean; version?: string } } = {}
): string | null {
  return buildBugReportUrl(error, {
    cliVersion: options.cliVersion ?? "unknown",
    framework: options.framework,
  });
}