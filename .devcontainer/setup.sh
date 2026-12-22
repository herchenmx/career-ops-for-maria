#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d ../career-ops-tracker ] || git clone https://github.com/herchenmx/career-ops-tracker.git ../career-ops-tracker
npm install
npm install --prefix web-ui
npx playwright install --with-deps chromium
git config core.hooksPath .githooks
bash personal/link.sh
