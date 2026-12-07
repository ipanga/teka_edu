#!/bin/bash
# Start the Phase 06 candidate standalone build on :4430 against ONE teka_test_p06c_final clone.
# Usage: serve.sh <db> <september|october|november|december|january|store> <label> [fixture-day]
set -euo pipefail
R=/private/tmp/teka-p06c-final
db=$1; month=$2; label=$3; day=${4:-}
source "$R/runtime-env.sh" "$db" "$month"
for v in BETTER_AUTH_SECRET SMTP_HOST SMTP_PORT MAIL_FROM TEKA_ENV; do [ -n "${!v:-}" ] || { echo "missing variable: $v" >&2; exit 1; }; done
case $TEKA_ENV in test|ci) ;; *) echo "TEKA_ENV must be test or ci" >&2; exit 1;; esac
[ "${TEKA_V2_FOUNDATION:-}" = fixture ] || { echo "V2 fixture gate is not set" >&2; exit 1; }
[ "$PORT" = 4430 ] || { echo "port must be 4430" >&2; exit 1; }
if [ "$month" = store ]; then [ -n "$TEKA_V2_PILOT_MEDIA_MANIFESTS" ]; else [ -f "$TEKA_V2_PILOT_MEDIA_ROOT/manifest.json" ]; fi
[ -z "$day" ] || [[ "$day" =~ ^(2026-(09|10|11|12)|2027-01)-[0-3][0-9]$ ]] || { echo "bad day" >&2; exit 1; }
! /usr/sbin/lsof -nP -iTCP:4430 -sTCP:LISTEN -t >/dev/null || { echo "port 4430 in use" >&2; exit 1; }
[ -s "$R/app.pid" ] && { echo "an app of this run is already recorded" >&2; exit 1; }
export NODE_ENV=production
if [ -n "$day" ]; then export TEKA_V2_PILOT_FIXTURE_DAY="$day"; else unset TEKA_V2_PILOT_FIXTURE_DAY; fi
mkdir -p "$R/logs"
cd "$R/standalone"
nohup /Users/Apple/.nvm/versions/node/v24.23.0/bin/node server.js >>"$R/logs/app-$label.log" 2>&1 &
echo $! > "$R/app.pid"
pwd -P > "$R/app.dir"
for i in {1..120}; do curl -s -o /dev/null http://localhost:4430/ && break; sleep .25; done
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:4430/
