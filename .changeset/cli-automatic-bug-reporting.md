---
"@dxgjs/cli": minor
---

Integrate automatic bug reporting in CLI commands:

- `dxg add` command: catch unexpected errors and display GitHub bug report link via `getBugReportUrl()`
- `dxg doctor` command: catch unexpected errors and display GitHub bug report link via `getBugReportUrl()`
- Use `isExpectedError()` to suppress bug report link for expected user errors (validation errors, doctor-detected issues, prompt cancellations)
- Show dimmed, underlined bug report URL in console output for unexpected errors only
