#!/usr/bin/env bash
cd "$(dirname "$0")/.."
git -C ../career-ops-tracker -c commit.gpgsign=false pull -q --rebase || echo "could not pull private data"
bash personal/link.sh
setsid nohup bash personal/autosave.sh > /tmp/autosave.log 2>&1 &
# The port is private. This lets the web UI accept its own forwarded address.
if [ -n "${CODESPACE_NAME:-}" ]; then
  export ALLOWED_HOSTS="${CODESPACE_NAME}-4317.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
fi
CAREER_OPS_ROOT="$PWD" PORT=4317 HOST=127.0.0.1 setsid nohup node web-ui/server/index.mjs > /tmp/web-ui.log 2>&1 &
