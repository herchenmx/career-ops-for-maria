#!/usr/bin/env bash
# Server start: fetch the private data, then run saving, the web UI, the job tracker app and the password gate.
set -uo pipefail
CODE="$(cd "$(dirname "$0")/.." && pwd)"
: "${APP_PASSWORD:?set APP_PASSWORD}"

# A test copy (APP_TEST_MODE=1): only the job tracker app, and nothing is ever saved back.
# Without TRACKER_TOKEN it shows made-up data. With one, it shows a copy of the private
# repo taken at start, which has no address to push to; no sync runs.
if [ "${APP_TEST_MODE:-}" = 1 ]; then
  TEST_DATA="$HOME/test-data"
  export SYNC_STATUS_FILE="${SYNC_STATUS_FILE:-/tmp/sync-status}"
  if [ -n "${TRACKER_TOKEN:-}" ]; then
    rm -rf "$TEST_DATA"
    TRACKER_URL="${TRACKER_URL:-https://github.com/${TRACKER_REPO:-herchenmx/career-ops-tracker}.git}"
    GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=credential.helper \
      GIT_CONFIG_VALUE_0='!f() { echo username=x-access-token; echo "password=$TRACKER_TOKEN"; }; f' \
      git clone -q --depth 1 "$TRACKER_URL" "$TEST_DATA" \
      || { echo "Could not download the private data repo. Check TRACKER_TOKEN." >&2; exit 1; }
    git -C "$TEST_DATA" remote remove origin || exit 1
    rm -f "$TEST_DATA/data/app-push.json"   # never notify the real devices
    echo "Test copy of your data from $(date -u '+%d %b %H:%M') UTC. Changes here are NOT saved." > "$SYNC_STATUS_FILE"
  else
    node "$CODE/deploy/test-data.mjs" "$TEST_DATA" || exit 1
    echo "Test copy: made-up data, reset when the server restarts." > "$SYNC_STATUS_FILE"
  fi
  unset TRACKER_TOKEN
  CAREER_OPS_ROOT="$TEST_DATA" node "$CODE/app/server.mjs" & APP=$!
  node "$CODE/deploy/gate.mjs" & GATE=$!
  trap 'kill $APP $GATE 2>/dev/null; exit 0' TERM INT
  wait -n $APP $GATE
  kill $APP $GATE 2>/dev/null
  exit 1
fi
export PERSONAL_DATA_DIR="${PERSONAL_DATA_DIR:-$HOME/career-ops-tracker}"
TRACKER_URL="${TRACKER_URL:-https://github.com/${TRACKER_REPO:-herchenmx/career-ops-tracker}.git}"

# Git reads the token from the environment; it is never written to disk or a URL.
if [ -n "${TRACKER_TOKEN:-}" ]; then
  export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=credential.helper
  export GIT_CONFIG_VALUE_0='!f() { echo username=x-access-token; echo "password=$TRACKER_TOKEN"; }; f'
fi
export GIT_TERMINAL_PROMPT=0
export GIT_AUTHOR_NAME="career-ops server" GIT_AUTHOR_EMAIL="server@users.noreply.github.com"
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"

[ -d "$PERSONAL_DATA_DIR/.git" ] || git clone -q "$TRACKER_URL" "$PERSONAL_DATA_DIR" \
  || { echo "Could not download the private data repo. Check TRACKER_TOKEN." >&2; exit 1; }
bash "$CODE/personal/link.sh" || exit 1

bash "$CODE/deploy/sync.sh" loop & SYNC=$!
HOSTS="${RENDER_EXTERNAL_HOSTNAME:-}${EXTRA_HOST:+,$EXTRA_HOST}"
# The web UI only listens inside the server and never sees the password or token.
env -u APP_PASSWORD -u TRACKER_TOKEN -u GIT_CONFIG_COUNT \
  ALLOWED_HOSTS="$HOSTS" CAREER_OPS_ROOT="$CODE" HOST=127.0.0.1 PORT=4317 \
  node "$CODE/web-ui/server/index.mjs" & WEB=$!
env -u TRACKER_TOKEN -u GIT_CONFIG_COUNT CAREER_OPS_ROOT="$CODE" node "$CODE/app/server.mjs" & APP=$!
env -u TRACKER_TOKEN -u GIT_CONFIG_COUNT node "$CODE/deploy/gate.mjs" & GATE=$!

shutdown() {
  kill $WEB $APP $GATE $SYNC 2>/dev/null; wait $SYNC 2>/dev/null
  bash "$CODE/deploy/sync.sh" once
  exit "${1:-0}"
}
trap 'shutdown 0' TERM INT
wait -n $WEB $APP $GATE $SYNC
shutdown 1
