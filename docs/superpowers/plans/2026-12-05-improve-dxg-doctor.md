# Improve dxg doctor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve `dxg doctor` output and behavior: better messages for uninitialized projects, placeholder detection for DATABASE_URL, .env.local warning, consistent suggested command (`dxg add db`), single-line wrapped output, accurate `--check-only` description.

**Architecture:** The changes are localized to the `@dxgjs/doctor` package, specifically in the check implementations (env.ts, database.ts, project.ts, scripts.ts) and renderers.ts. We'll add a shared constant for the suggested command, consolidate database "Skipped" messages, add placeholder detection logic using the database-meta placeholders table, and fix line wrapping in the note() boxes.

**Tech Stack:** TypeScript, vitest, @dxgjs/database-meta (for placeholders), @dxgjs/prompts (Clack note/spinner), picocolors

**Spec:** User request in pasted_content

## Global Constraints

- Text, code, and commits in English; discussion in French
- No modifications to generators or database-meta packages (only import placeholders table)
- --json output must keep each check with id and status; only human output changes
- Start with clean `git status --short`
- One commit per subject
- No throwaway scripts/report files in repo
- Experiments in temp dirs with built CLI and NO_COLOR=1
- Changeset: @dxgjs/doctor minor (new warnings), @dxgjs/cli patch if changed
- Indicate that `--check-only --strict` may now fail on freshly scaffolded project due to placeholder warning

---

## Task 1: Add shared constant for suggested command

**Files:**
- Create: `packages/doctor/src/constants.ts`
- Modify: `packages/doctor/src/checks/env.ts`, `packages/doctor/src/checks/database.ts`, `packages/doctor/src/checks/project.ts`, `packages/doctor/src/checks/scripts.ts`
- Test: `packages/doctor/src/constants.test.ts`

**Interfaces:**
- Exports: `SUGGESTED_ADD_DB_COMMAND = "dxg add db"` (string constant)

- [ ] **Step 1: Write the failing test**

```typescript
// packages/doctor/src/constants.test.ts
import { describe, it, expect } from "vitest";
import { SUGGESTED_ADD_DB_COMMAND } from "./constants";

describe("constants", () => {
  it("exports suggested add db command as dxg add db", () => {
    expect(SUGGESTED_ADD_DB_COMMAND).toBe("dxg add db");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/doctor/src/constants.test.ts`
Expected: FAIL - module not found

- [ ] **Step 3: Write minimal implementation**

```typescript
// packages/doctor/src/constants.ts
/**
 * Shared constants for doctor checks.
 * Centralizes strings that should be consistent across all checks.
 */
export const SUGGESTED_ADD_DB_COMMAND = "dxg add db";
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run packages/doctor/src/constants.test.ts`
Expected: PASS

- [ ] **Step 5: Update all doctor check files to use the constant**

Replace all occurrences of `"dxg add database"` and `'dxg add database'` with `SUGGESTED_ADD_DB_COMMAND` in:
- `packages/doctor/src/checks/env.ts` (2 occurrences)
- `packages/doctor/src/checks/database.ts` (6 occurrences)
- `packages/doctor/src/checks/project.ts` (1 occurrence)
- `packages/doctor/src/checks/scripts.ts` (2 occurrences)

- [ ] **Step 6: Run all doctor tests to verify no regressions**

Run: `pnpm vitest run packages/doctor`
Expected: All tests pass

- [ ] **Step 7: Commit**

```bash
git add packages/doctor/src/constants.ts packages/doctor/src/constants.test.ts packages/doctor/src/checks/*.ts
git commit -m "feat(doctor): add shared constant for suggested add db command"
```

---

## Task 2: Consolidate database "Skipped" messages

**Files:**
- Modify: `packages/doctor/src/checks/database.ts`
- Test: `packages/doctor/src/checks/database.test.ts` (if exists, otherwise verify manually)

**Interfaces:**
- Each check function returns a single `DoctorCheckResult` (or array for sqlite)
- When no Prisma schema/config: return single INFO result with message "Database checks skipped — no Prisma schema or config found. Run `dxg add db`."

- [ ] **Step 1: Write failing test for consolidated message**

```typescript
// packages/doctor/src/checks/database.test.ts (new or existing)
import { describe, it, expect, vi, beforeEach } from "vitest";
import { checkPrismaSchema, checkPrismaConfig, checkProvider, checkPrismaClient, checkHelperFile, checkSeedConfig, checkConnectivity } from "./database";
import type { DoctorContext } from "../index";

function makeEmptyContext(): DoctorContext {
  return {
    cwd: "/tmp/empty",
    packageJson: { name: "test", private: true },
    awareness: { /* minimal */ },
    fs: { /* mock */ },
    templates: { /* mock */ },
    options: { /* mock */ },
  };
}

describe("database checks - no Prisma", () => {
  it("checkPrismaSchema returns single INFO with consolidated message", async () => {
    const ctx = makeEmptyContext();
    const result = await checkPrismaSchema(ctx);
    expect(result.severity).toBe("info");
    expect(result.message).toContain("Database checks skipped");
    expect(result.message).toContain("Run `dxg add db`");
  });
  // Similar for checkPrismaConfig, checkProvider, checkPrismaClient, checkHelperFile, checkSeedConfig, checkConnectivity
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/doctor/src/checks/database.test.ts`
Expected: FAIL - messages don't match

- [ ] **Step 3: Modify database.ts to consolidate messages**

In each check function (`checkPrismaSchema`, `checkPrismaConfig`, `checkProvider`, `checkPrismaClient`, `checkHelperFile`, `checkSeedConfig`, `checkConnectivity`):
- When no schema AND no config found, return single INFO result with consolidated message
- Remove the individual "Skipped — no Prisma schema or config" messages
- Use `SUGGESTED_ADD_DB_COMMAND` constant

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run packages/doctor/src/checks/database.test.ts`
Expected: PASS

- [ ] **Step 5: Manual verification in temp dir**

Run doctor in empty dir and verify only ONE INFO line for database category

- [ ] **Step 6: Commit**

```bash
git add packages/doctor/src/checks/database.ts packages/doctor/src/checks/database.test.ts
git commit -m "feat(doctor): consolidate database skipped messages into single INFO line"
```

---

## Task 3: Single ERR for missing package.json, suppress cascade

**Files:**
- Modify: `packages/doctor/src/checks/project.ts`, `packages/doctor/src/checks/scripts.ts`
- Test: `packages/doctor/src/checks/project.test.ts` (new or existing)

**Interfaces:**
- `checkPackageJson` returns ERR when no package.json
- `checkPackageJsonScripts` (scripts.ts) should return INFO (not ERR) when no package.json, with message "Skipped — no package.json (project not initialized)"
- Dependent checks should not produce ERR when package.json is missing

- [ ] **Step 1: Write failing test**

```typescript
// packages/doctor/src/checks/project.test.ts
import { describe, it, expect } from "vitest";
import { checkPackageJson } from "./project";
import { checkPackageJsonScripts, checkPrismaScripts } from "./scripts";
import type { DoctorContext } from "../index";

describe("project checks - no package.json", () => {
  it("checkPackageJson returns ERR with clear message", async () => {
    const ctx = makeEmptyContext();
    const result = await checkPackageJson(ctx);
    expect(result.severity).toBe("error");
    expect(result.message).toBe("package.json not found — create your project first, e.g. `pnpm create next-app`");
  });

  it("scripts checks return INFO not ERR when no package.json", async () => {
    const ctx = makeEmptyContext();
    const scriptsResult = await checkPackageJsonScripts(ctx);
    const prismaResult = await checkPrismaScripts(ctx);
    expect(scriptsResult.severity).toBe("info");
    expect(prismaResult.severity).toBe("info");
    expect(scriptsResult.message).toContain("Skipped");
    expect(prismaResult.message).toContain("Skipped");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/doctor/src/checks/project.test.ts packages/doctor/src/checks/scripts.test.ts`
Expected: FAIL

- [ ] **Step 3: Modify project.ts checkPackageJson**

Change message to: `"package.json not found — create your project first, e.g. \`pnpm create next-app\`"`

- [ ] **Step 4: Modify scripts.ts**

In `checkPackageJsonScripts` and `checkPrismaScripts`:
- When no package.json, return INFO (not ERR) with message like "Skipped — no package.json (project not initialized)"

- [ ] **Step 5: Keep .gitignore check (independent)**

The `.gitignore` check should still run and return WARN if missing (it's independent of package.json)

- [ ] **Step 6: Run tests**

Run: `pnpm vitest run packages/doctor/src/checks/project.test.ts packages/doctor/src/checks/scripts.test.ts`
Expected: PASS

- [ ] **Step 7: Manual verification in empty temp dir**

Run doctor and verify:
- Single ERR: "package.json not found — create your project first, e.g. `pnpm create next-app`"
- No ERR for scripts checks
- .gitignore still shows WARN (fixable)

- [ ] **Step 8: Commit**

```bash
git add packages/doctor/src/checks/project.ts packages/doctor/src/checks/scripts.ts packages/doctor/src/checks/*.test.ts
git commit -m "feat(doctor): single ERR for missing package.json, suppress cascade errors"
```

---

## Task 4: Fix line wrapping in note() boxes

**Files:**
- Modify: `packages/doctor/src/renderers.ts`
- Test: `packages/doctor/src/renderers.test.ts` (new)

**Interfaces:**
- `formatCheckLines` function formats check result lines
- Long detail/fixable lines should wrap with indentation under the message start (not at margin)
- Verify at 80 columns and narrow terminal

- [ ] **Step 1: Analyze current wrapping behavior**

The current code in `formatCheckLines`:
- `prefix = tag + categoryLabel + name + " — "`
- `detailIndent = tagVisualLength` (6 chars for "[WARN]")
- Detail lines use `indent = " ".repeat(detailIndent)` 
- But the categoryLabel and name are NOT included in the indent!

This means detail lines align under the TAG, not under the message start.

- [ ] **Step 2: Write failing test**

```typescript
// packages/doctor/src/renderers.test.ts
import { describe, it, expect } from "vitest";
import { formatCheckLines } from "./renderers";
import type { DoctorCheckResult } from "./types";

describe("formatCheckLines", () => {
  it("wraps detail lines under message start, not at margin", () => {
    const result: DoctorCheckResult = {
      id: "test:check",
      name: "Test check name",
      category: "env",
      severity: "warn",
      message: "This is a warning message",
      detail: "This is a very long detail message that should wrap under the message start position, not at the left margin of the box",
      fixable: false,
    };
    const lines = formatCheckLines(result, false); // report mode (no category label)
    
    // First line has prefix: "[WARN] Test check name — This is a warning message"
    // Detail line should be indented to align with "This is a warning message"
    // Not just 6 chars (tag length)
    const detailLine = lines[1];
    expect(detailLine.startsWith("      ")).toBe(true); // 6 spaces for tag
    // But should be MORE spaces to align after " — "
    const messageStart = lines[0].indexOf("—") + 2; // position after " — "
    const actualIndent = detailLine.search(/\S/); // first non-space
    expect(actualIndent).toBeGreaterThanOrEqual(messageStart);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm vitest run packages/doctor/src/renderers.test.ts`
Expected: FAIL - current indent is only 6 chars

- [ ] **Step 4: Fix formatCheckLines**

Calculate the visual position of the message start (after " — ") and use that for detail/fixable indent:
```typescript
const prefix = `${tag}${categoryLabel}${name} — `;
const prefixVisualLength = stripAnsi(prefix).length;
const detailIndent = prefixVisualLength; // Align under message start
```

But need to account for Clack's `note()` box padding. The note() adds its own left padding. So we need to test with actual note() rendering.

Actually, looking at the code more carefully:
- In `renderReport`, `formatCheckLines` is called with `showCategory = false`
- The lines are joined with "\n" and passed to `note(lines.join("\n"), title)`
- Clack's `note()` adds a box with padding

The detail lines should align with the message text, not the box edge.

Let me check: the prefix includes tag (6 chars) + name + " — ". The detail should align after the " — ".

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run packages/doctor/src/renderers.test.ts`
Expected: PASS

- [ ] **Step 6: Manual verification at 80 columns and narrow terminal**

Run doctor in various scenarios and verify wrapping looks correct

- [ ] **Step 7: Commit**

```bash
git add packages/doctor/src/renderers.ts packages/doctor/src/renderers.test.ts
git commit -m "feat(doctor): fix line wrapping in note boxes to continue under message start"
```

---

## Task 5: Placeholder DATABASE_URL detection

**Files:**
- Modify: `packages/doctor/src/checks/env.ts`
- Import: `@dxgjs/database-meta` (providerPlaceholders)
- Test: `packages/doctor/src/checks/env.test.ts` (new or existing)

**Interfaces:**
- Import `providerPlaceholders` from `@dxgjs/database-meta`
- Add prisma init placeholder: `postgresql://johndoe:randompassword@localhost:5432/mydb?schema=public`
- In `checkDatabaseUrl` and `checkDatabaseUrlFormat`: detect known placeholders
- If placeholder detected:
  - Return WARN: "DATABASE_URL is still a placeholder"
  - Detail: actionable next steps
  - In `checkDatabaseUrlFormat`: return INFO "Skipped — DATABASE_URL is a placeholder" instead of validating format
  - In `checkConnectivity` (database.ts): skip with INFO "Skipped — DATABASE_URL is a placeholder" instead of 4s timeout

- [ ] **Step 1: Write failing test**

```typescript
// packages/doctor/src/checks/env.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { checkDatabaseUrl, checkDatabaseUrlFormat } from "./env";
import type { DoctorContext } from "../index";

describe("env checks - placeholder detection", () => {
  it("detects DXG postgresql placeholder", async () => {
    const ctx = makeContextWithEnv('DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"');
    const result = await checkDatabaseUrl(ctx);
    expect(result.severity).toBe("warn");
    expect(result.message).toBe("DATABASE_URL is still a placeholder");
    expect(result.detail).toContain("Run `dxg add db`");
  });

  it("detects prisma init placeholder", async () => {
    const ctx = makeContextWithEnv('DATABASE_URL="postgresql://johndoe:randompassword@localhost:5432/mydb?schema=public"');
    const result = await checkDatabaseUrl(ctx);
    expect(result.severity).toBe("warn");
    expect(result.message).toBe("DATABASE_URL is still a placeholder");
  });

  it("checkDatabaseUrlFormat skips validation for placeholder", async () => {
    const ctx = makeContextWithEnv('DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public"');
    const result = await checkDatabaseUrlFormat(ctx);
    expect(result.severity).toBe("info");
    expect(result.message).toContain("Skipped");
    expect(result.message).toContain("placeholder");
  });

  it("real URL passes validation", async () => {
    const ctx = makeContextWithEnv('DATABASE_URL="postgresql://user:pass@host:5432/db"');
    const result = await checkDatabaseUrl(ctx);
    expect(result.severity).toBe("ok");
    const formatResult = await checkDatabaseUrlFormat(ctx);
    expect(formatResult.severity).toBe("ok");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/doctor/src/checks/env.test.ts`
Expected: FAIL

- [ ] **Step 3: Add placeholder detection helper**

In env.ts (or new utility file):
```typescript
import { providerPlaceholders } from "@dxgjs/database-meta";

const PRISMA_INIT_PLACEHOLDER = "postgresql://johndoe:randompassword@localhost:5432/mydb?schema=public";

export function isPlaceholderDatabaseUrl(url: string): boolean {
  const placeholders = Object.values(providerPlaceholders);
  placeholders.push(PRISMA_INIT_PLACEHOLDER);
  return placeholders.some(p => url.includes(p.replace(/[USER|PASSWORD|HOST|DATABASE]/g, ".*")));
}
```

Better: exact match or pattern match for each placeholder.

- [ ] **Step 4: Modify checkDatabaseUrl**

After extracting value, check if it's a placeholder:
```typescript
if (isPlaceholderDatabaseUrl(value)) {
  return {
    id: "env:database-url",
    name: ENV_CHECKS["env:database-url"].name,
    category: "env",
    severity: "warn",
    message: "DATABASE_URL is still a placeholder",
    detail: `Replace with your connection string. Run ${SUGGESTED_ADD_DB_COMMAND} to configure.`,
    fixable: false,
  };
}
```

- [ ] **Step 5: Modify checkDatabaseUrlFormat**

Skip validation for placeholders:
```typescript
if (isPlaceholderDatabaseUrl(value)) {
  return {
    id: "env:database-url-format",
    name: ENV_CHECKS["env:database-url-format"].name,
    category: "env",
    severity: "info",
    message: "Skipped — DATABASE_URL is a placeholder",
    fixable: false,
  };
}
```

- [ ] **Step 6: Modify database.ts checkConnectivity**

Import the helper and skip for placeholders:
```typescript
if (isPlaceholderDatabaseUrl(databaseUrl)) {
  return {
    id: "database:connectivity",
    name: DATABASE_CHECKS["database:connectivity"].name,
    category: "database",
    severity: "info",
    message: "Skipped — DATABASE_URL is a placeholder",
    detail: "Configure a real DATABASE_URL to enable connectivity check",
    fixable: false,
  };
}
```

- [ ] **Step 7: Run tests**

Run: `pnpm vitest run packages/doctor/src/checks/env.test.ts packages/doctor/src/checks/database.test.ts`
Expected: PASS

- [ ] **Step 8: Manual verification**

Test with DXG placeholder, prisma init placeholder, and real URL

- [ ] **Step 9: Commit**

```bash
git add packages/doctor/src/checks/env.ts packages/doctor/src/checks/database.ts packages/doctor/src/checks/env.test.ts
git commit -m "feat(doctor): detect DATABASE_URL placeholders (DXG + prisma init), warn and skip connectivity"
```

---

## Task 6: .env.local warning

**Files:**
- Modify: `packages/doctor/src/checks/env.ts`
- Test: `packages/doctor/src/checks/env.test.ts`

**Interfaces:**
- In `checkDatabaseUrl`: check if .env.local exists and has DATABASE_URL
- If .env has no/placeholder DATABASE_URL but .env.local has a value:
  - Return WARN: "DATABASE_URL is set in .env.local but Prisma CLI loads .env only"
  - Detail: "Move DATABASE_URL to .env or use dotenv.config({ path: '.env.local' }) in your code. .env.local is not a valid source for Prisma CLI."

- [ ] **Step 1: Write failing test**

```typescript
it("warns when DATABASE_URL only in .env.local", async () => {
  const ctx = makeContextWithFiles({
    ".env": "",
    ".env.local": 'DATABASE_URL="postgresql://user:pass@host:5432/db"'
  });
  const result = await checkDatabaseUrl(ctx);
  expect(result.severity).toBe("warn");
  expect(result.message).toContain(".env.local");
  expect(result.detail).toContain("Prisma CLI loads .env only");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/doctor/src/checks/env.test.ts`
Expected: FAIL

- [ ] **Step 3: Modify checkDatabaseUrl**

After checking .env, also check .env.local:
```typescript
const envLocalPath = join(ctx.cwd, ".env.local");
let envLocalDatabaseUrl = "";
if (existsSync(envLocalPath)) {
  const content = readFileSync(envLocalPath, "utf-8");
  const lines = content.split("\n");
  const line = lines.find(l => l.trim().startsWith("DATABASE_URL"));
  if (line) {
    envLocalDatabaseUrl = line.split("=")[1]?.trim().replace(/^["']|["']$/g, "") || "";
  }
}

if (!value && envLocalDatabaseUrl) {
  return {
    id: "env:database-url",
    name: ENV_CHECKS["env:database-url"].name,
    category: "env",
    severity: "warn",
    message: "DATABASE_URL is set in .env.local but Prisma CLI loads .env only",
    detail: "Move DATABASE_URL to .env or use dotenv.config({ path: '.env.local' }) in your code. .env.local is not a valid source for Prisma CLI.",
    fixable: false,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run packages/doctor/src/checks/env.test.ts`
Expected: PASS

- [ ] **Step 5: Manual verification**

Test with .env.local only, .env with placeholder + .env.local with real URL

- [ ] **Step 6: Commit**

```bash
git add packages/doctor/src/checks/env.ts packages/doctor/src/checks/env.test.ts
git commit -m "feat(doctor): warn when DATABASE_URL only in .env.local (not read by Prisma CLI)"
```

---

## Task 7: Fix --check-only description

**Files:**
- Modify: `apps/cli/src/commands/doctor.ts` (help text)
- Verify: `packages/doctor/src/flags.ts` (validation logic)

**Interfaces:**
- The `--check-only` flag description currently says "Exit with code 1 if any issues found (for CI)"
- Actual behavior: In check-only mode, exit 1 on errors only (unless --strict adds warnings)
- This matches normal mode + --strict behavior
- The description should be accurate: "Exit with code 1 if any errors found (for CI). With --strict, also exit 1 on warnings."

- [ ] **Step 1: Verify current behavior**

From runner.ts:
- Normal mode: exit 1 if hasErrors
- --check-only: exit 1 if hasErrors OR (strict && hasWarnings)
- --strict requires --check-only

So --check-only alone is SAME as normal mode (exit 1 on errors). The only difference is --check-only + --strict adds warnings.

- [ ] **Step 2: Update help text in doctor.ts**

Change line 38:
```typescript
.option("--check-only", "Exit with code 1 if any errors found (for CI). With --strict, also exit 1 on warnings.")
```

- [ ] **Step 3: Verify no behavior change needed**

The behavior is correct, only description was inaccurate.

- [ ] **Step 4: Commit**

```bash
git add apps/cli/src/commands/doctor.ts
git commit -m "docs(doctor): fix --check-only description to accurately reflect behavior"
```

---

## Task 8: Run full test suite and smoke test

**Files:**
- Test: All doctor tests
- Smoke test: temp dir scenarios

- [ ] **Step 1: Run all doctor tests**

Run: `pnpm vitest run packages/doctor`
Expected: All tests pass

- [ ] **Step 2: Build**

Run: `pnpm turbo run build --force --filter=@dxgjs/doctor --filter=@dxgjs/cli`
Expected: Build succeeds

- [ ] **Step 3: Smoke test scenarios**

Test in temp dirs with NO_COLOR=1:
1. Empty dir
2. package.json only
3. Configured project (should NOT change)
4. DXG placeholder
5. prisma init placeholder
6. .env.local only

Verify output matches expectations.

- [ ] **Step 4: Run lint and typecheck**

Run: `pnpm turbo run check --force --filter=@dxgjs/doctor --filter=@dxgjs/cli`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "test(doctor): verify all changes work correctly"
```

---

## Task 9: Create changeset

**Files:**
- Create: `.changeset/doctor-improvements.md`

**Interfaces:**
- @dxgjs/doctor: minor (new warnings for placeholder and .env.local)
- @dxgjs/cli: patch (help text fix)

- [ ] **Step 1: Create changeset**

Run: `pnpm changeset`
Select: @dxgjs/doctor (minor), @dxgjs/cli (patch)
Message: Detailed description of changes

- [ ] **Step 2: Verify changeset content**

- [ ] **Step 3: Commit**

```bash
git add .changeset/*
git commit -m "chore: add changeset for doctor improvements"
```

---

## Summary of Files Modified

| File | Purpose |
|------|---------|
| `packages/doctor/src/constants.ts` (new) | Shared constant for `dxg add db` |
| `packages/doctor/src/constants.test.ts` (new) | Test for constant |
| `packages/doctor/src/checks/env.ts` | Placeholder detection, .env.local warning, use constant |
| `packages/doctor/src/checks/database.ts` | Consolidate skipped messages, skip connectivity for placeholders, use constant |
| `packages/doctor/src/checks/project.ts` | Single ERR for missing package.json, use constant |
| `packages/doctor/src/checks/scripts.ts` | Suppress cascade ERR, use constant |
| `packages/doctor/src/renderers.ts` | Fix line wrapping in note boxes |
| `packages/doctor/src/renderers.test.ts` (new) | Test for line wrapping |
| `packages/doctor/src/checks/*.test.ts` | Tests for new behaviors |
| `apps/cli/src/commands/doctor.ts` | Fix --check-only help text |
| `.changeset/doctor-improvements.md` | Changeset |

---

## Expected Commits

1. `feat(doctor): add shared constant for suggested add db command`
2. `feat(doctor): consolidate database skipped messages into single INFO line`
3. `feat(doctor): single ERR for missing package.json, suppress cascade errors`
4. `feat(doctor): fix line wrapping in note boxes to continue under message start`
5. `feat(doctor): detect DATABASE_URL placeholders (DXG + prisma init), warn and skip connectivity`
6. `feat(doctor): warn when DATABASE_URL only in .env.local (not read by Prisma CLI)`
7. `docs(doctor): fix --check-only description to accurately reflect behavior`
8. `test(doctor): verify all changes work correctly`
9. `chore: add changeset for doctor improvements`