#!/usr/bin/env bash
# Point this checkout's personal files at the private data repo. Safe to re-run:
# if a save replaced a link with a real file, the new content is moved into the
# private repo and the link is restored.
set -euo pipefail
CODE="$(cd "$(dirname "$0")/.." && pwd)"
DATA="${PERSONAL_DATA_DIR:-$CODE/../career-ops-tracker}"
[ -d "$DATA/.git" ] || { echo "private data repo not found at $DATA" >&2; exit 1; }
DATA="$(cd "$DATA" && pwd)"
cd "$CODE"
in_git=false; [ -e "$CODE/.git" ] && in_git=true   # the server image has no .git
ignore() {
  $in_git || return 0
  local exclude; exclude="$(git rev-parse --git-path info/exclude)"
  mkdir -p "$(dirname "$exclude")"
  grep -qxF "/$1" "$exclude" 2>/dev/null || echo "/$1" >> "$exclude"
}

for f in cv.md config/profile.yml portals.yml modes/_profile.md modes/_custom.md modes/_brief.md \
         article-digest.md voice-dna.md config/memory.md config/career-plan.md config/two-pager.yml \
         config/plugins.yml config/cv-facts.json batch/batch-input.tsv; do
  mkdir -p "$DATA/$(dirname "$f")" "$(dirname "$f")"
  if [ -f "$f" ] && [ ! -L "$f" ]; then mv -f "$f" "$DATA/$f"; fi
  if [ -e "$DATA/$f" ]; then ln -sfn "$DATA/$f" "$f"; ignore "$f"; fi
done

for d in data reports jds output documents interview-prep writing-samples networking batch/tracker-additions; do
  mkdir -p "$DATA/$d" "$(dirname "$d")"
  if [ -d "$d" ] && [ ! -L "$d" ]; then
    if $in_git; then git ls-files -z "$d" | xargs -0 -r git update-index --skip-worktree --; fi
    cp -Rn "$d/." "$DATA/$d/" 2>/dev/null || true
    rm -rf "${CODE:?}/${d:?}"
  fi
  ln -sfn "$DATA/$d" "$d"
  ignore "$d"
done
