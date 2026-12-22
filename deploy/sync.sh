#!/usr/bin/env bash
# Keep the server's copy of the private data repo and GitHub in step.
#   sync.sh loop  – commit and push changes within seconds, pull every minute
#   sync.sh once  – one full sync (used at shutdown)
CODE="$(cd "$(dirname "$0")/.." && pwd)"
DATA="${PERSONAL_DATA_DIR:?}"
STATUS="${SYNC_STATUS_FILE:-/tmp/sync-status}"
git_() { git -C "$DATA" -c commit.gpgsign=false "$@"; }

sync_once() { # $1 = pull | nopull
  "$CODE/personal/link.sh" || { echo "Saving is failing: files could not be linked." > "$STATUS"; return 1; }
  git_ add -A
  git_ diff --cached --quiet || git_ commit -qm "web: save $(date -u +%FT%TZ)"
  local ahead; ahead="$(git_ rev-list --count '@{u}..HEAD' 2>/dev/null || echo 0)"
  [ "$ahead" != 0 ] || [ "$1" = pull ] || return 0
  if ! git_ pull -q --rebase; then
    git_ rebase --abort 2>/dev/null
    echo "Changes are NOT being saved to GitHub: sync failed (conflict or token problem)." > "$STATUS"
    return 1
  fi
  if ! git_ push -q; then
    echo "Changes are NOT being saved to GitHub: push failed. Check the access token." > "$STATUS"
    return 1
  fi
  : > "$STATUS"
}

case "${1:-loop}" in
  once) git_ rebase --abort 2>/dev/null; sync_once pull ;;
  loop)
    last=0
    while true; do
      now=$(date +%s)
      if [ $((now - last)) -ge "${PULL_SECONDS:-60}" ]; then sync_once pull; last=$now; else sync_once nopull; fi
      sleep "${SYNC_SECONDS:-5}"
    done ;;
esac
