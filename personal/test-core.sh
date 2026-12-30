#!/usr/bin/env bash
# Run career-ops' own test suite (test-all.mjs) on a throwaway copy of the last
# commit without this copy's additions, which that suite's repository rules were
# never written for. web-ui/ has its own tests: run `npm test` there; for app/: `node --test app/tests/*.test.mjs`.
# Usage: bash personal/test-core.sh   (takes about 12 minutes; commit first)
set -euo pipefail
CODE="$(cd "$(dirname "$0")/.." && pwd)"
[ -z "$(git -C "$CODE" status --porcelain)" ] || { echo "Commit your changes first: only committed files are tested." >&2; exit 1; }
T="$(mktemp -d)"
HOSTS_BACKUP=""
cleanup() {
  [ -z "$HOSTS_BACKUP" ] || cat "$HOSTS_BACKUP" > /etc/hosts
  rm -rf "$T"
}
trap cleanup EXIT

git clone -q "$CODE" "$T/repo"
cd "$T/repo"
git rm -rq app web-ui deploy personal .githooks render.yaml
printf '@AGENTS.md\n' > CLAUDE.md
git add CLAUDE.md
git -c user.name=test -c user.email=test@localhost commit -qm "career-ops files only"
npm install --no-audit --no-fund >/dev/null
npm install --prefix web --no-audit --no-fund >/dev/null
git checkout -q -- .

# Cloud containers only: the preinstalled browser can be an older revision than
# the one this Playwright expects. Link it under the expected name.
if [ -d /opt/pw-browsers ]; then
  rev="$(node -p 'require("./node_modules/playwright-core/browsers.json").browsers.find(b => b.name === "chromium-headless-shell").revision')"
  want="chromium_headless_shell-$rev"
  if [ ! -d "/opt/pw-browsers/$want" ]; then
    mkdir -p "$T/pw/$want/chrome-headless-shell-linux64"
    for d in /opt/pw-browsers/*; do [ -e "$T/pw/$(basename "$d")" ] || ln -s "$d" "$T/pw/"; done
    shell="$(ls /opt/pw-browsers/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell | head -1)"
    ln -s "$(dirname "$shell")"/* "$T/pw/$want/chrome-headless-shell-linux64/"
    export PLAYWRIGHT_BROWSERS_PATH="$T/pw"
  fi
fi

# Cloud containers only: names are resolved by the proxy, so a test that looks up
# example.com itself needs an entry for as long as the run lasts.
if ! getent hosts example.com >/dev/null && [ -w /etc/hosts ]; then
  HOSTS_BACKUP="$T/hosts"
  cp /etc/hosts "$HOSTS_BACKUP"
  echo "93.184.216.34 example.com" >> /etc/hosts
fi

node test-all.mjs
