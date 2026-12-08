#!/bin/bash
# TEKA-V2-P07B.1 QA: native (installed) Firefox sample of real lesson playback with docs/v2-phase05/native-firefox.mjs
# (WebDriver BiDi), one day per month family it supports, on a fresh clone teka_test_p07b1_qa_play, app on 4641.
# usage: run-native-firefox.sh <standalone-build-dir> <out-dir> [day:month ...]  (default 2026-09-16:september
#        2026-11-18:november 2027-01-21:january)
set -uo pipefail; umask 077
build=$1; out=$2; shift 2
Q=/Users/Apple/Documents/AppDev/Flutter/teka_edu-qa-p07b1
TOOLS=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$TOOLS/../../../.." && pwd)
DB=teka_test_p07b1_qa_play; PORT=4641
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
mkdir -p "$out"; rm -f "$out/exit"
source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env
finish() { "$TOOLS/instance.sh" stop $PORT >/dev/null 2>&1; echo "exit=$1 at=$(date -u +%FT%TZ) $2" > "$out/exit"; exit "$1"; }
"$TOOLS/instance.sh" stop $PORT >/dev/null 2>&1; "$TOOLS/instance.sh" drop $DB > "$out/run.log" 2>&1
"$TOOLS/instance.sh" clone $DB >> "$out/run.log" 2>&1 || finish 3 clone
fx=$(mktemp "$Q/private/ff.XXXXXX"); trap 'rm -f "$fx"' EXIT
items=("$@"); [ ${#items[@]} -gt 0 ] || items=(2026-09-16:september 2026-11-18:november 2027-01-21:january)
first=1; fail=0
for it in "${items[@]}"; do d=${it%%:*}; m=${it##*:}
  "$TOOLS/instance.sh" stop $PORT >/dev/null 2>&1
  "$TOOLS/instance.sh" start $PORT $DB "$build" "$d" >> "$out/run.log" 2>&1 || { fail=$((fail+1)); continue; }
  if [ $first = 1 ]; then
    "$TOOLS/instance.sh" reset-limits $DB >/dev/null
    node "$TOOLS/signin.mjs" http://localhost:$PORT parent.exemple@exemple.test "$Q/private/cookie-$PORT.txt" >> "$out/run.log" 2>&1 || finish 4 signin
    /opt/homebrew/bin/psql -X -w -q -t -A -d "${DATABASE_ADMIN_URL%/*}/$DB" -c "
      select json_build_object('children', json_agg(json_build_object('grade', e.grade_code, 'id', c.id)))
        from public.child_profile c join teka_v2.child_grade_enrollment e on e.child_id = c.id and e.closed_at is null
        join public.household_membership m on m.household_id = c.household_id and m.role = 'owner' and m.status = 'active'
        join public.auth_user u on u.id = m.user_id and u.email = 'parent.exemple@exemple.test' where c.archived_at is null" |
      python3 -c "import json,sys;d=json.load(sys.stdin);d['cookie']=open(sys.argv[1]).read().strip();open(sys.argv[2],'w').write(json.dumps(d))" "$Q/private/cookie-$PORT.txt" "$fx"
    first=0
  fi
  menv=""; [ "$m" = september ] || menv=$m
  (cd "$REPO" && env ${menv:+TEKA_V2_PROBE_MONTH=$menv} node docs/v2-phase05/native-firefox.mjs "$d" "$fx" "$out" $PORT > "$out/$d.json" 2> "$out/$d.stderr"); rc=$?
  [ $rc = 0 ] || fail=$((fail+1)); echo "$d $m rc=$rc" >> "$out/run.log"
done
[ $fail = 0 ] && finish 0 "days=${#items[@]}" || finish 1 "failed=$fail"
