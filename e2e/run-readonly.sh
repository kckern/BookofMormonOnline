#!/usr/bin/env bash
# Runs the read-only e2e specs against the human (Vite) app, serially.
#   e2e/run-readonly.sh [extra playwright args]
# Why these settings (all learned the hard way on the dev host):
#  - Playwright is installed in frontend/next, not here: the specs require('@playwright/test'), so
#    NODE_PATH must point there.
#  - Base URL is :8201 (Vite). :8200 is the Next front door, which serves SSR to headless Chrome.
#  - --workers=1: parallel workers on a busy dev host cause 15 s waitForFunction timeouts that pass
#    when run serially.
#  - Specs read ids from e2e/local-fixtures.json (fixtures.json only holds REPLACE_ME placeholders).
#  - e2e/community writes to the database behind its own guards; it is NOT part of this script.
set -euo pipefail
cd "$(dirname "$0")"
export NODE_PATH="$(cd ../frontend/next/node_modules && pwd)"
export E2E_BASE_URL="${E2E_BASE_URL:-http://localhost:8201}"
exec "$NODE_PATH/.bin/playwright" test --config playwright.config.js --workers=1 --reporter=list \
  smoke.spec.js route-walk.spec.js deeplink-commentary.spec.js deeplink-image.spec.js \
  deeplink-notfound.spec.js deeplink-renavigation.spec.js map-event-url.spec.js greenfield-readonly.spec.js "$@"
