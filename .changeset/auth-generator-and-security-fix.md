---
"@dxgjs/cli": minor
"@dxgjs/doctor": patch
"@dxgjs/generators": minor
"@dxgjs/fs": patch
---

## feat: implement `dxg add auth` generator with Better Auth v1.6.28

Adds a comprehensive authentication generator following the same patterns as `dxg add db`:

- **Interactive prompting**: OAuth provider multi-select (GitHub, Google, GitLab, Discord, Twitter), 2FA (TOTP + Email OTP) confirmation, email verification confirmation, email provider preset selection (Gmail, SendGrid, Mailgun, Resend, Custom)
- **State-aware planning**: Inspects existing project for Better Auth config, Prisma schema, email module, dependencies
- **Intelligent Prisma schema merge**: Adds Better Auth models (`User`, `Session`, `Account`, `Verification`, `TwoFactor`, `VerificationContext`) to existing schema while preserving user models and custom fields
- **Package-manager-agnostic installs**: Uses installer seam for dependencies including `better-auth@^1.6.28`, `@prisma/adapter-pg`, `argon2`, `nodemailer`, `@react-email/components`, `zod`, `react-hook-form`, `sonner`, `lucide-react`
- **20+ generated files**: Auth config (lib/auth.ts), client (lib/auth-client.ts), email module (config, transporter, senders, 4 React Email templates), type-safe route generation (lib/generate-routes.ts → lib/generated-routes.ts), API route handler, 6 form components, 7 auth pages, server actions, hooks
- **Security features**: OWASP-compliant rate limiting (15-20 custom rules), Argon2 password hashing, disposable email blocklist (120k+ VegaStack domains), secure .env handling (0o600 permissions)
- **Dry-run & non-interactive modes**: Full support matching `dxg add db` patterns
- **CLI integration**: Added `auth` to generator map with auth-specific options (`--oauth`, `--with-2fa`, `--with-email-verification`, `--email-provider`, `--auth-client-path`, `--auth-helper-path`, `--auth-scripts`, `--social-providers`, `--plugins`)

## fix: use cryptographically secure secret generation in doctor auth checks

Replaced `generate-secret-${Date.now()}` with `crypto.randomBytes(32).toString('base64url')` in `@dxgjs/doctor` auth checks for generating `BETTER_AUTH_SECRET` values. This provides 256 bits of entropy instead of predictable timestamp-based secrets.

## chore: update CLI help snapshot for new auth generator options

Updated snapshot test to reflect new `dxg add auth` command options.
