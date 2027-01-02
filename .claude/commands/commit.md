---
description: Split the current working tree into atomic commits + changesets
---

Follow `.claude/git-workflow.md`.

Look at the whole working tree (`git status`, `git diff HEAD`, untracked files). Before touching the index, save a safety net: `git diff HEAD > /tmp/dxg-backup.patch` and list untracked files.

Learn the conventions first: `.changeset/config.json`, existing changesets, commitlint/husky config, `git log -30 --format=%s`.

Group the changes into atomic, dependency-ordered commits (foundation packages first, then consumers, then CLI, then docs/CI/chore). Each commit must be one logical unit, self-contained (new files + tests + `package.json`/lockfile changes together), and ideally buildable on its own.

Show me the plan first and STOP:

- for each commit: Conventional Commit message, exact file list (and hunks if partial), 1-2 line rationale
- for each changeset: package, bump type with justification (respect 0.x conventions), changeset text, and which commit it ships with
- the "no changeset needed" cases with the reason
- risks and questions (unclassifiable files, half-finished changes, suspicious files, lockfile oddities)

After I approve: stage exactly the planned paths/hunks, check `git diff --cached --stat`, add the changeset in the same commit, commit locally. Never `git add .`, never push, never rewrite history, never `--no-verify`.

Finish with `pnpm changeset status`, a clean `git status`, and a final report (commits, changesets, anything left uncommitted on purpose).
