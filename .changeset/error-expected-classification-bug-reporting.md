---
"@dxgjs/errors": minor
---

Add expected error classification and automatic bug reporting URL generation:

- Add `expected` property to `DXGErrorOptions` and `DXGError` class (default: true for DXGError subclasses, false for unknown errors)
- Add `isExpectedError(error)` type guard to distinguish expected user errors from unexpected bugs
- Add `buildBugReportUrl(error, options)` pure function to generate GitHub issue URL with:
  - Title: error code and message (truncated to 100 chars)
  - Logs: formatted error + stack trace (anonymized: home directory → `~`)
  - Environment: @dxgjs/cli version, Node.js, OS/arch, package manager
  - URL truncation to ~7000 chars to stay within GitHub limits
- Add `getBugReportUrl(error, cliVersion?)` convenience function
- Add `anonymizePaths(input)` utility to replace home directory paths with `~` (handles Windows backslashes and forward slashes in stack traces)
- Add `truncateString(input, maxLength)` utility with `[truncated]` marker
- Add `ErrorJSON` interface for typed `formatErrorJSON()` return type
- Add 39 tests covering new functionality (isExpectedError, buildBugReportUrl, getBugReportUrl, anonymizePaths, truncateString)