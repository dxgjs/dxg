## Security Policy

### Reporting a Vulnerability

**Do not open a public issue for security vulnerabilities.**

Please report security vulnerabilities privately via **GitHub Private Vulnerability Reporting**:

🔗 https://github.com/dxgjs/dxg/security/advisories/new

This ensures the vulnerability is handled securely before any public disclosure.

#### What to Include

When reporting a vulnerability, please include:

- **Version of @dxgjs/cli** affected (run `dxg --version` or check `package.json`)
- **Steps to reproduce** the vulnerability
- **Estimated impact** (what could an attacker achieve?)
- Any **proof-of-concept** code or commands (if safe to share)

#### What Happens Next

- The report will be reviewed as soon as possible
- We will coordinate a fix and disclosure timeline
- You will be credited in the security advisory (unless you prefer anonymity)

> **Note**: This project is maintained by a single person. While we aim to review all reports promptly, we cannot guarantee specific response timeframes. All reports will be examined and handled in a coordinated manner.

### Supported Versions

Only the **latest published version** of `@dxgjs/cli` receives security updates.

| Version        | Supported |
| -------------- | --------- |
| Latest (0.1.x) | ✅ Yes    |
| Older versions | ❌ No     |

We do not maintain long-term support (LTS) branches. Please upgrade to the latest version to receive security fixes.

### Scope

#### What IS a Security Vulnerability

- Code execution via crafted input (command injection, path traversal)
- Exposure of sensitive data (secrets, tokens, credentials)
- Privilege escalation or sandbox escape
- Supply chain attacks (malicious package installation)

#### What is NOT a Security Vulnerability

Bugs in code generation or scaffolding that do not have a security impact should be reported as regular issues:

- Incorrect generated code (wrong syntax, missing imports)
- Generator logic errors (wrong provider detection, template issues)
- CLI usability problems (confusing prompts, missing help text)
- Non-exploitable crashes or panics

Use the [Bug Report template](https://github.com/dxgjs/dxg/issues/new?template=bug_report.yml) for these.

### Security Considerations for Users

When using DXG:

- **Never commit generated `.env` files** — they may contain database credentials and auth secrets (from both `dxg add database` and `dxg add auth`)
- **Review generated code** before running in production — this applies to both database and authentication generators
- **Use `dxg doctor`** to validate your project configuration for both database and auth setups
- Keep `@dxgjs/cli` updated to the latest version
