#!/usr/bin/env bash
# Stop hook: block the agent from finishing if too many files are uncommitted.
set -euo pipefail

input="$(cat)"

# Avoid infinite loops: if a stop hook already forced a continuation, let it stop.
if echo "$input" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-.}"

threshold="${DXG_MAX_UNCOMMITTED_FILES:-8}"
count="$(git status --porcelain | wc -l | tr -d ' ')"

if [ "$count" -gt "$threshold" ]; then
  echo "There are $count uncommitted files (limit: $threshold). Before stopping: split them into atomic Conventional Commits (stage by path, commit locally, never push) and add the needed changesets in the same commits. See .claude/git-workflow.md or run /commit." >&2
  exit 2
fi

exit 0
