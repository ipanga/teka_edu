#!/bin/bash
# Phase 09-A app stream: canonical pilot rig browser verification (LOCAL ONLY; run under the heavy lock).
# usage: run-browser.sh <out> <packages dir (…/w with store/)> <standalone build> [projects...]
# Steps: fresh rig DB teka_test_p09a_rig (rig-db.ts create; programme starts_on = today), app on 4551, Playwright per
# engine (chromium webkit firefox by default), app stopped, DB facts kept, DB dropped. Receipt: <out>/exit.
set -uo pipefail; umask 077
out=$1 pk=$2 build=$3; shift 3; projects=("$@"); [ ${#projects[@]} -gt 0 ] || projects=(chromium webkit firefox)
T=$(cd "$(dirname "$0")" && pwd); W=$(cd "$T/../../.." && pwd); DB=teka_test_p09a_rig; PORT=4551
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH PLAYWRIGHT_BROWSERS_PATH=/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/playwright-browsers
mkdir -p "$out"; rm -f "$out/exit"; : > "$out/steps.tsv"
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env; set +a
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres"
step() { echo -e "$1\t$2\t$(date -u +%FT%TZ)" >> "$out/steps.tsv"; }
finish() { "$T/rig-app.sh" stop $PORT >/dev/null 2>&1; echo "exit=$1 at=$(date -u +%FT%TZ) $2" > "$out/exit"; exit "$1"; }
cd "$W"
node node_modules/.bin/tsx "$T/rig-db.ts" drop $DB > "$out/drop-before.json" 2>&1
chmod -R a-w "$pk/store"  # the release store is read-only, as release-lib verifyManifestStore requires
node node_modules/.bin/tsx "$T/rig-db.ts" create $DB "$pk" "$(TZ=Africa/Kinshasa date +%F)" > "$out/create.json" 2> "$out/create.err"; rc=$?; step create $rc
[ $rc = 0 ] || finish 3 create
node node_modules/.bin/tsx "$T/rig-db.ts" facts $DB > "$out/facts-before.json" 2>&1; step facts $?
/opt/homebrew/bin/psql -X -w -q -t -A -d "${DATABASE_ADMIN_URL%/*}/$DB" -c "select json_agg(json_build_object('date', v.assignment_date, 'grade', v.grade_code, 'key', e.lesson_key, 'version', e.version_no, 'sha', e.content_sha256, 'content', e.content) order by 1) from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id where v.assignment_date between date '2026-09-01' and date '2026-09-11'" > "$out/visible-window.json" 2>&1; step visible $?
"$T/rig-app.sh" start $PORT $DB "$build" "$pk/store" > "$out/app-start.log" 2>&1; rc=$?; step app-start $rc
[ $rc = 0 ] || finish 4 app-start
base=${DATABASE_ADMIN_URL%/*}
mig=$(node -e 'const u=new URL(process.argv[1]);u.username="teka_migrator";u.password=process.env.TEKA_DB_MIGRATOR_PASSWORD;u.pathname="/"+process.argv[2];console.log(u.toString())' "$base/x" $DB)
fail=0
for p in "${projects[@]}"; do
  RIG_BASE=http://localhost:$PORT RIG_OUT="$out" RIG_MIGRATOR_URL="$mig" RIG_ADMIN_URL="$base/$DB" MAILPIT_API=http://127.0.0.1:8029 \
    node node_modules/@playwright/test/cli.js test -c "$T/browser/playwright.config.ts" --project "$p" > "$out/pw-$p.log" 2>&1; rc=$?; step "pw-$p" $rc
  [ $rc = 0 ] || fail=$((fail+1))
done
node node_modules/.bin/tsx "$T/rig-db.ts" facts $DB > "$out/facts-after.json" 2>&1; step facts-after $?
"$T/rig-app.sh" stop $PORT >/dev/null 2>&1
[ "${KEEP_RIG_DB:-0}" = 1 ] || { node node_modules/.bin/tsx "$T/rig-db.ts" drop $DB > "$out/drop-after.json" 2>&1; step drop $?; }
finish $fail "projects=${projects[*]} failed=$fail"
