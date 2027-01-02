## DXG Monorepo — CLAUDE.md

@AGENTS.md

### Claude Code Specific

#### Imports & References

- Shared rules live in `AGENTS.md` (portable across agents)
- Template files in `.claude/templates/package/` for package creation
- User settings in `.claude/settings.local.json`

#### Hooks & Automation

- `rtk` token-optimizer hook rewrites commands transparently (see `.claude/settings.local.json`)
- Session memory in `.claude/projects/d--Programmation-NEXT-JS-2026-dxg/memory/`

#### Workflows

- Use `pnpm check:ci` locally to reproduce CI behavior (sets `CI=true`)
- Changesets for versioning: `pnpm changeset`
- Run `pnpm docs:sync` after generator changes (see AGENTS.md)

#### Git & changesets workflow

@.claude/git-workflow.md

#### Language

- **Discussion with user**: French
- **Code, comments, commits, docs**: English

#### Markdown Conventions

- See [AGENTS.md](#markdown-documentation-conventions) — headings start at `##` (no `#` H1)
- Anchor: `#markdown-documentation-conventions`
