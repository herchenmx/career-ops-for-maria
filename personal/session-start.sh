#!/usr/bin/env bash
# Claude Code cloud sessions: use the private repo as the career-ops data root.
cd "$(dirname "$0")/.." || exit 0
git config core.hooksPath .githooks
if [ "${CLAUDE_CODE_REMOTE:-}" = "true" ] && [ -d ../career-ops-tracker ]; then
  echo ../career-ops-tracker > .career-ops-data
  echo "Personal files live in ../career-ops-tracker (private). Commit and push them there, never in this public repo."
elif [ "${CLAUDE_CODE_REMOTE:-}" = "true" ]; then
  echo "The private career-ops-tracker repo is not attached to this session. Ask the user to add it before touching personal files."
fi
echo "This is a customised copy: do not run update-system.mjs apply. See personal/README.md to merge upstream."
