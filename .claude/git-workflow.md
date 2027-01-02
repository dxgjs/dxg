## Git & changesets workflow

Rules for any AI agent working in this repository.

- After finishing each logical unit of work (one feature, one refactor, one fix), commit it before starting the next. Never leave more than one logical unit uncommitted.
- Use Conventional Commits, scope = package or area: `feat(generators): ...`, `refactor(core): ...`, `build(deps): ...`, `ci: ...`, `docs: ...`. Imperative subject, 72 characters max.
- Stage explicitly by path (or `git add -p` when one file mixes several units). Never use `git add .` or `git add -A`.
- If a change affects a publishable `@dxgjs/*` package in a way a consumer can observe (feature, fix, breaking change), add a changeset in the same commit (`.changeset/*.md`). One changeset per distinct change. Write it for a CHANGELOG reader: what changed and why it matters. Breaking changes must say what to migrate.
- No changeset for: private or ignored packages, tests-only, docs-only, CI, tooling, or internal refactors with no behavior or API change.
- Commit locally only. Never push, never rewrite history (`reset --hard`, `rebase`, `commit --amend` on pushed commits), never bypass hooks with `--no-verify`.
- Run the checks relevant to the touched packages before each commit (`pnpm typecheck`, `pnpm test`), and `pnpm check:ci` before the last commit of a task.
- A Stop hook (`.claude/hooks/check-uncommitted.sh`) blocks the agent from finishing while too many files are uncommitted. Use `/commit` to split a large working tree into atomic commits.
