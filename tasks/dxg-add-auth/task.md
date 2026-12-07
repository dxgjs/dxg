# Task: Implement `dxg add auth` Generator

## Overview
Create a production-ready `dxg add auth` generator for Next.js 16 App Router with Better Auth v1.6.28, React Email, Prisma, following the exact patterns of `dxg add db`.

## Reference Project
`D:\Programmation\NEXT JS 2026\JUNIOR\auth-dashboard` — examined in `AUTH-DASHBOARD-EXAMINATION.md` and `BETTER_AUTH_IMPLEMENTATION_REPORT.md`

## Architecture Requirements (mirroring dxg add db)
- Interactive prompting with Clack (multiselect OAuth, confirm 2FA/email verification, select email provider)
- State-aware planning (inspects existing project, merges Prisma schema intelligently)
- Idempotent execution (safe to re-run)
- Package-manager-agnostic dependency installation via installer seam
- Clack-native UX: intro, spinners, notes, summary, next steps, outro
- Dry-run and non-interactive modes fully supported

## Phase 1: Core Infrastructure ✓ COMPLETED
- [x] `auth-meta.ts` — Single source of truth (OAuth providers, email presets, scripts, paths, secrets, rate limits, plugin order, template resolution)
- [x] `detect-auth-state.ts` — Read-only detection of existing Better Auth installation
- [x] `inspect.ts` — Deep project inspection for idempotent planning
- [x] `merge-schema.ts` — Intelligent Prisma schema merge (additive, preserves user models)

## Phase 2: Prompting Flow
- [x] `index.ts` — Main generator with prompts, planAuth, executeAuth, verifyAuth, summarizeAuth
- [ ] `auth-flow.ts` — Main entry point (mirrors prisma-flow.ts)
  - Validate OAuth providers
  - Detect existing auth state
  - Conflict check
  - Deep inspection
  - Interactive prompts / non-interactive defaults
  - Plan → Execute → Verify → Summarize
  - Next steps with package-manager-aware commands

## Phase 3: Templates (21 files in dependency order)
Based on auth-dashboard examination report:

### Core Library (8 files)
- [ ] `lib/hash.ts` — Argon2 helpers
- [ ] `lib/email/errors.ts` — EmailError class
- [ ] `lib/email/types.ts` — Email types
- [ ] `lib/email/validate-email.ts` — Disposable email blocklist
- [ ] `lib/email/config.ts` — SMTP config
- [ ] `lib/email/transporter.ts` — Nodemailer singleton
- [ ] `lib/email/send.ts` — sendEmail wrapper + Zod validation
- [ ] `lib/email/senders.tsx` — Template rendering + sending

### Email Templates (5 files)
- [ ] `emails/verification-email.tsx`
- [ ] `emails/reset-password-email.tsx`
- [ ] `emails/two-factor-otp-email.tsx`
- [ ] `emails/existing-user-signup-email.tsx`
- [ ] `emails/_components/custom-text.tsx`

### Auth Routes & Config (4 files)
- [ ] `lib/auth-routes.ts` — Route constants
- [ ] `lib/generate-routes.ts` — Route manifest generator
- [ ] `lib/auth.ts` — **CORE** Better Auth config
- [ ] `lib/auth-client.ts` — Client + plugins

### Prisma & API (2 files)
- [ ] `prisma/schema.prisma` — Merged schema template
- [ ] `app/api/auth/[...all]/route.ts` — Handler

### Components (10 files)
- [ ] `components/auth/forms/sign-in-form.tsx`
- [ ] `components/auth/forms/sign-up-form.tsx`
- [ ] `components/auth/forms/forgot-password-form.tsx`
- [ ] `components/auth/forms/reset-password-form.tsx`
- [ ] `components/auth/forms/verify-email-form.tsx`
- [ ] `components/auth/forms/two-factor-totp-form.tsx`
- [ ] `components/auth/forms/two-factor-email-otp-form.tsx`
- [ ] `components/auth/buttons/social-buttons.tsx`
- [ ] `components/auth/cards/auth-card.tsx`

### Auth Pages (8 files)
- [ ] `app/(auth)/layout.tsx`
- [ ] `app/(auth)/sign-in/page.tsx`
- [ ] `app/(auth)/sign-up/page.tsx`
- [ ] `app/(auth)/forgot-password/page.tsx`
- [ ] `app/(auth)/reset-password/page.tsx`
- [ ] `app/(auth)/verify-email/page.tsx`
- [ ] `app/(auth)/two-factor/page.tsx`
- [ ] `app/(auth)/two-factor/otp/page.tsx`

### Actions & Hooks (3 files)
- [ ] `actions/verify-email-actions.ts`
- [ ] `actions/reset-password-actions.ts`
- [ ] `hooks/use-email-verification.ts`

## Phase 4: CLI Integration
- [ ] Update `apps/cli/src/commands/add.ts` — Add `auth` to generatorMap
- [ ] Add CLI options: `--oauth`, `--with-2fa`, `--with-email-verification`, `--email-provider`, `--with-org`
- [ ] Ensure `--non-interactive`, `--dry-run`, `--force` work identically to database

## Phase 5: Testing
- [ ] Unit tests: planAuth, mergeAuthSchema, detectAuthState, inspectAuth
- [ ] Integration: `dxg add auth --dry-run`, `dxg add auth --non-interactive --oauth github,google --with-2fa`
- [ ] E2E: Full run in temp project, verify auth flow works

## User Clarifications Applied
1. Organization support: **Out of scope for v1** (deferred to `dxg add org`)
2. Resend preset: **Add later**, not in v1
3. Schema merge: **Additive merge**, using `@mrleebo/prisma-ast` (implemented with regex fallback)
4. Test DB: **TBD** (decide later)
5. shadcn/ui: **Required pre-installed** (templates assume it exists)

## Key Differences from dxg add db
| Aspect | dxg add db | dxg add auth |
|--------|------------|--------------|
| Schema | `prisma init` creates fresh | **Merge** into existing schema |
| OAuth | N/A | Multi-select providers, conditional registration |
| Email | N/A | **Complete module** (config, transporter, senders, 4 templates) |
| UI | N/A | **7 auth pages + 6 forms + components** |
| Secrets | `DATABASE_URL` only | **6+ vars**: BETTER_AUTH_SECRET, OAuth, SMTP |
| Rate Limiting | N/A | **OWASP-compliant** (15 custom rules) |
| DB Hooks | N/A | **Disposable email block** |
| Route Generation | N/A | **Type-safe routes** via `generate-routes.ts` |

## Success Criteria
- [ ] `dxg add auth` shows interactive prompts in TTY
- [ ] `dxg add auth --non-interactive --oauth github,google --with-2fa` works
- [ ] `dxg add auth --dry-run` shows correct plan without changes
- [ ] Re-running is idempotent (no duplicate files, no lockfile churn)
- [ ] Prisma schema merged correctly (user models preserved, Better Auth models added)
- [ ] All 21 files generated in correct dependency order
- [ ] `.env` gets all required vars (additive, secure permissions 0o600)
- [ ] Package.json scripts added
- [ ] `routes:generate` runs and creates `lib/generated-routes.ts`
- [ ] Disposable domains blocklist downloaded
- [ ] Better Auth secret generated if missing
- [ ] Clack UX matches dxg add db exactly (intro, spinners, notes, summary, outro)