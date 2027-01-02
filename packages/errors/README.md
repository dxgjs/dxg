## @dxgjs/errors

DXG Error hierarchy and formatting utilities.

> Internal package of the [DXG](https://github.com/dxgjs/dxg) monorepo. If you want to use DXG, install the CLI instead: `npx @dxgjs/cli`.

### Installation

```bash
npm i @dxgjs/errors
# or
pnpm add @dxgjs/errors
```

### Requirements

- Node.js >= 22.18
- ESM only

### Exports

#### Base Error: `DXGError`

All DXG errors extend `DXGError` which carries:

- `message` — Human-readable error message
- `name` — Error class name (e.g., "ValidationError")
- `recoverable` — Whether the error can be recovered from
- `hints` — Array of actionable hints for the user
- `docsUrl` — Link to documentation
- `recoveryAction` — One of: `retry`, `reconfigure`, `manual-intervention`, `manual`, `abort`
- `cause` — Original error that caused this one
- `expected` — `true` for expected user errors, `false` for bugs

#### Specialized Errors

| Error                      | When it's thrown                          |
| -------------------------- | ----------------------------------------- |
| `ValidationError`          | Invalid user input (provider, path, etc.) |
| `ProviderUnsupportedError` | Database provider not supported           |
| `ProviderMismatchError`    | Schema provider doesn't match requested   |
| `BuildBlockedError`        | Native build blocked by package manager   |
| `TemplateMissingError`     | Template file not found                   |
| `InstallerFailureError`    | Dependency installation failed            |
| `GitError`                 | Git operation failed                      |
| `SpawnError`               | Child process failed                      |

#### Type Guards

```typescript
import { isDXGError, isExpectedError } from '@dxgjs/errors';

if (isDXGError(error)) {
  // error is DXGError with hints, docsUrl, etc.
}

if (isExpectedError(error)) {
  // Expected user error (validation, config) — don't report as bug
} else {
  // Unexpected error (potential bug) — offer bug report
}
```

#### Formatting

```typescript
import { formatError, formatDXGError, formatErrorJSON } from '@dxgjs/errors';

// Human-readable text (with colors on TTY)
console.log(formatError(error));

// DXG-specific formatting (includes hints, docs URL)
console.log(formatDXGError(error));

// JSON for machine consumption (CI, logs)
console.log(JSON.stringify(formatErrorJSON(error), null, 2));
```

#### Bug Reporting

```typescript
import { buildBugReportUrl, getBugReportUrl, anonymizePaths } from '@dxgjs/errors';

// Build GitHub issue URL with pre-filled title, logs, environment
const url = buildBugReportUrl(error, { cliVersion: '0.1.0' });
// or convenience
const url = getBugReportUrl(error, '0.1.0');

// Anonymize paths in logs (replaces home dir with ~)
const safeLog = anonymizePaths(rawLog);
```

#### Documentation URLs

```typescript
import { ERROR_DOCS_URLS, ALLOWED_DOCS_HOSTNAMES, getDocsUrl } from '@dxgjs/errors';

// Get docs URL for a specific error
const url = getDocsUrl('PrismaVersionConflictError');
// https://www.prisma.io/docs/orm/reference/prisma-cli-reference#prisma-generate

// All error docs URLs
console.log(ERROR_DOCS_URLS);

// Allowed hostnames for docs links (security)
console.log(ALLOWED_DOCS_HOSTNAMES);
// ["www.prisma.io", "github.com", "git-scm.com", "nodejs.org"]
```

### Usage in Generators

Generators use `@dxgjs/errors` for all error handling:

```typescript
import { ValidationError, InstallerFailureError, formatError } from '@dxgjs/errors';

throw new ValidationError('Invalid provider', {
  hints: ['Use --provider sqlite|postgresql|...'],
  recoveryAction: 'reconfigure',
});

try {
  await installDeps();
} catch (e) {
  throw new InstallerFailureError('Failed to install', { cause: e });
}
```

### Relationship to @dxgjs/terminal

`@dxgjs/errors` is a direct dependency of `@dxgjs/terminal` (which uses it for error formatting in terminal output) and a transitive dependency of `@dxgjs/generators` via the terminal package.

### Links

- Repository: https://github.com/dxgjs/dxg
- Issues: https://github.com/dxgjs/dxg/issues

### License

MIT
