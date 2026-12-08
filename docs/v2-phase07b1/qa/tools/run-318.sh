#!/bin/bash
# TEKA-V2-P07B.1 QA: real playback of EVERY visible edition (PS/MS/GS x every fixture day) of a built application,
# one fixture day per app restart (TEKA_V2_PILOT_FIXTURE_DAY), on a FRESH disposable clone of the owner preview DB
# (teka_test_p07b1_qa_play, re-cloned at the start; the owner DB is only read by pg_dump). Loopback port 4641 only.
#
# usage: run-318.sh <standalone-build-dir> <out-dir> [engine=chromium] [day ...]
#   <standalone-build-dir>: output of teka_edu-qa-p07b1/build.sh <worktree> (server.js + .next/static + public)
#   no day list: every date of teka_v2_pilot.visible_edition. Re-runnable; writes <out-dir>/exit when finished.
# Outputs: expected.json (visible editions, read-only SQL), days/<day>.json (play-day.cjs), ledger.tsv, summary.json.
set -uo pipefail; umask 077
build=$1; out=$2; engine=${3:-chromium}; shift 3 2>/dev/null || shift $#
Q=/Users/Apple/Documents/AppDev/Flutter/teka_edu-qa-p07b1
TOOLS=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$TOOLS/../../../.." && pwd)
DB=teka_test_p07b1_qa_play; PORT=4641; ORIGIN=http://localhost:$PORT
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH=/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/playwright-browsers
mkdir -p "$out/days"; rm -f "$out/exit"
log() { echo "$(date -u +%FT%TZ) $*" >> "$out/run.log"; }
finish() { "$TOOLS/instance.sh" stop $PORT >/dev/null 2>&1; echo "exit=$1 at=$(date -u +%FT%TZ) $2" > "$out/exit"; exit "$1"; }
source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env
DBURL="${DATABASE_ADMIN_URL%/*}/$DB"
log "build=$build engine=$engine repo=$REPO head=$(git -C "$REPO" rev-parse HEAD)"
"$TOOLS/instance.sh" stop $PORT >/dev/null 2>&1
if [ "${QA_KEEP_DB:-0}" != 1 ]; then "$TOOLS/instance.sh" drop $DB >> "$out/run.log" 2>&1; fi
"$TOOLS/instance.sh" clone $DB >> "$out/run.log" 2>&1 || finish 3 "clone failed"
/opt/homebrew/bin/psql -X -w -q -t -A -v ON_ERROR_STOP=1 -d "$DBURL" -c "
  select coalesce(json_agg(x order by x.date, x.grade), '[]') from (
    select v.assignment_date::text as date, v.grade_code as grade, e.id::text as edition_id, e.lesson_key, e.version_no, e.activity_count
      from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id) x" > "$out/expected.json" || finish 3 "expected export failed"
fx=$(mktemp "$Q/private/fx.XXXXXX")
trap 'rm -f "$fx"' EXIT
days=("$@"); [ ${#days[@]} -gt 0 ] || days=($(python3 -c "import json,sys;print(' '.join(sorted({e['date'] for e in json.load(open(sys.argv[1]))})))" "$out/expected.json"))
log "days=${#days[@]} editions=$(python3 -c "import json,sys;print(len(json.load(open(sys.argv[1]))))" "$out/expected.json")"
sfx=""; [ "$engine" = chromium ] || sfx="-$engine"
first=1; pass=0; fail=0
for d in "${days[@]}"; do
  "$TOOLS/instance.sh" stop $PORT >/dev/null 2>&1
  if ! "$TOOLS/instance.sh" start $PORT $DB "$build" "$d" >> "$out/run.log" 2>&1; then log "$d start failed"; fail=$((fail+1)); continue; fi
  if [ $first = 1 ]; then
    "$TOOLS/instance.sh" reset-limits $DB >/dev/null
    node "$TOOLS/signin.mjs" $ORIGIN parent.exemple@exemple.test "$Q/private/cookie-$PORT.txt" >> "$out/run.log" 2>&1 || finish 4 "sign-in failed"
    /opt/homebrew/bin/psql -X -w -q -t -A -v ON_ERROR_STOP=1 -d "$DBURL" -c "
      select json_build_object('children', json_agg(json_build_object('grade', e.grade_code, 'id', c.id)))
        from public.child_profile c join teka_v2.child_grade_enrollment e on e.child_id = c.id and e.closed_at is null
        join public.household_membership m on m.household_id = c.household_id and m.role = 'owner' and m.status = 'active'
        join public.auth_user u on u.id = m.user_id and u.email = 'parent.exemple@exemple.test'
       where c.archived_at is null" | python3 -c "
import json,sys; d=json.load(sys.stdin); d['cookie']=open(sys.argv[1]).read().strip(); open(sys.argv[2],'w').write(json.dumps(d))" "$Q/private/cookie-$PORT.txt" "$fx" || finish 4 "fixture failed"
    first=0
  fi
  (cd "$REPO" && ENGINE=$engine node "$TOOLS/play-day.cjs" $ORIGIN "$d" "$fx" "$out/expected.json" "$out/days/$d$sfx.json") >> "$out/run.log" 2>&1
  if [ $? = 0 ]; then pass=$((pass+1)); else fail=$((fail+1)); fi
  log "$d done pass=$pass fail=$fail"
done
"$TOOLS/instance.sh" stop $PORT >/dev/null 2>&1
python3 "$TOOLS/ledger.py" "$out" "$engine" >> "$out/run.log" 2>&1; lrc=$?
[ $fail = 0 ] && [ $lrc = 0 ] && finish 0 "days_passed=$pass days_failed=$fail" || finish 1 "days_passed=$pass days_failed=$fail ledger_rc=$lrc"
