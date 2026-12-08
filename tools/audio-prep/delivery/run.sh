#!/bin/bash
# TD-5 §3 delivery browser test on the SAMPLE (not the library). Log + exit receipt.
# usage: run.sh <delivery-sample dir> <out dir> [port, default 4399]
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../../.." && pwd)"
SAMPLE=$1; OUT=$2; PORT=${3:-4399}
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH=/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/playwright-browsers
mkdir -p "$OUT"; rm -f "$OUT/exit.txt"
node "$HERE/server.mjs" "$SAMPLE" "$HERE/page" "$PORT" > "$OUT/server.log" 2>&1 & SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
sleep 1
(cd "$REPO" && node "$HERE/run-playwright.mjs" "http://127.0.0.1:$PORT" "$OUT" chromium webkit brave) > "$OUT/playwright.log" 2>&1; rp=$?
rf=0; if [ -x /Applications/Firefox.app/Contents/MacOS/firefox ]; then
  (cd "$REPO" && node "$HERE/run-firefox-bidi.mjs" "http://127.0.0.1:$PORT" "$OUT") > "$OUT/firefox.log" 2>&1; rf=$?; fi
echo "exit=$((rp|rf)) playwright=$rp firefox=$rf at=$(date -u +%FT%TZ)" > "$OUT/exit.txt"
cat "$OUT/exit.txt"
