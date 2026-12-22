#!/usr/bin/env bash
# Every minute: repair links, then commit and sync the private data repo.
CODE="$(cd "$(dirname "$0")/.." && pwd)"
DATA="${PERSONAL_DATA_DIR:-$CODE/../career-ops-tracker}"
while true; do
  "$CODE/personal/link.sh"
  git -C "$DATA" add -A
  git -C "$DATA" diff --cached --quiet || git -C "$DATA" -c commit.gpgsign=false commit -qm "autosave $(date -u +%FT%TZ)"
  if git -C "$DATA" -c commit.gpgsign=false pull -q --rebase; then
    git -C "$DATA" push -q || echo "$(date) push failed"
  else
    git -C "$DATA" rebase --abort 2>/dev/null
    echo "$(date) sync conflict: ask Claude to merge career-ops-tracker"
  fi
  sleep "${AUTOSAVE_SECONDS:-60}"
done
