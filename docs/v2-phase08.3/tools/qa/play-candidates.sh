#!/bin/bash
# Phase 08.3 release stream, tasks 2 + 4 (LOCAL FIXTURE ONLY; nothing reaches production; nothing is pushed).
# Publishes the corrected editions (the 93 lessons of the 08.2 r3 binding + edition 3 of the 2026-09-03 GS baseline)
# as SUPERSEDING editions on a disposable clone of the owner preview DB, through the editorial API in correction mode
# (resume policy closed), then plays every visible edition of the affected days in Chromium (docs/v2-phase07b1 play-day.cjs).
# Before/after SQL proves the history: old editions kept, the 09-03 GS edition 2 kept with its runs and events.
#
# usage: play-candidates.sh <builder run dir (build-candidates.sh, exit fails=0)> <new out dir>   (nohup; heavy lock)
# Ports 4531 only; DB teka_test_p083rel_play; disposable store <out>/store (APFS clones, deleted at the end with the DB).
set -uo pipefail; umask 077
RUN=${1:?builder run}; OUT=${2:?out}; [ ! -e "$OUT" ] || { echo "out exists" >&2; exit 2; }
grep -q "^fails=0 " "$RUN/exit" || { echo "builder run not clean" >&2; exit 2; }
L=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/locks/heavy
until mkdir $L 2>/dev/null; do sleep 60; done; echo "release-play $$ $(date -u +%FT%TZ)" > $L/owner
W=/Users/Apple/.codex/worktrees/teka-v2-p083-release/teka_edu; T=$W/docs/v2-phase08.3/tools; QT=$W/docs/v2-phase07b1/qa/tools
I=$T/qa/instance.sh; E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
BUILD=/Users/Apple/Documents/AppDev/Flutter/teka_edu-qa-p07b1/builds/83cae6a
PREV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/media-store
BIND=${P083_BIND:-$E/phase082/speech/regen-combined-r3/bind}; LESSONS=$E/phase08/readiness/lessons-318.json
DB=teka_test_p083rel_play; PORT=4531; ORIGIN=http://localhost:$PORT
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH=/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/playwright-browsers
mkdir -p "$OUT"/{q/private,q/logs,days,receipts,sql} ; Q=$OUT/q
log() { echo "$(date -u +%FT%TZ) $*" >> "$OUT/run.log"; }
cleanup() { "$I" stop $PORT >/dev/null 2>&1; if [ "${KEEP:-0}" != 1 ]; then "$I" drop $DB >> "$OUT/run.log" 2>&1
  for x in "$OUT/store" "$OUT/tree"; do [ -d "$x" ] && find "$x" -type d -exec chmod u+w {} + && rm -rf "$x"; done; fi
  rm -rf "$Q/private"; rm -f $L/owner; rmdir $L 2>/dev/null; }
finish() { echo "exit=$1 at=$(date -u +%FT%TZ) $2" > "$OUT/exit"; cleanup; exit "$1"; }
trap 'finish 9 interrupted' INT TERM
export P083_Q=$Q
source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env
DBURL="${DATABASE_ADMIN_URL%/*}/$DB"; PSQL="/opt/homebrew/bin/psql -X -w -q -t -A -v ON_ERROR_STOP=1 -d $DBURL"
C=$(git -C "$W" rev-parse refs/p083release/candidates); log "head=$(git -C "$W" rev-parse HEAD) candidates=$C build=$BUILD run=$RUN"
# 1. disposable media store: the 6 preview manifests + the 5 candidate roots (APFS clones: no extra space)
mkdir -p "$OUT/store"; man=()
for d in $(cat "$PREV/manifests.txt"); do cp -c -R "$PREV/$d" "$OUT/store/$d"; man+=("$d"); done
for m in september october november december january; do
  s=$(shasum -a 256 "$RUN/w/root-$m/manifest.json" | cut -c1-64)
  [ -d "$OUT/store/$s" ] || cp -c -R "$RUN/w/root-$m" "$OUT/store/$s"; man+=("$s"); echo "$m $s" >> "$OUT/candidate-manifests.txt"
done
export P083_MEDIA_ROOT=$OUT/store P083_MEDIA_MANIFESTS=$(IFS=,; echo "${man[*]}")
# 2. candidate tree (content only) from the local dry-run commit object
mkdir -p "$OUT/tree"; git -C "$W" archive "$C" content/v2 | tar -x -C "$OUT/tree"
python3 - "$BIND" "$LESSONS" "$OUT" <<'PY' || finish 3 "lists"
import json, os, sys
bind, lessons, out = sys.argv[1:4]
key = {(l["date"], l["grade"]): l["lessonKey"] for l in json.load(open(lessons))["lessons"]}
n = 0
for m in ("september", "october", "november", "december", "january"):
    rows = []
    for dp, _, fs in os.walk(os.path.join(bind, m, "content")):
        for f in fs:
            rel = os.path.relpath(os.path.join(dp, f), os.path.join(bind, m))
            date, grade = rel.split("/")[-2], f[:-5]
            rows.append("%s\t%s" % (rel, key[(date, grade)]))
    if m == "september":
        rows.append("content/v2/pilot/gs-les-coquillages-d-oka-edition-3.json\tpilot.gs.les-coquillages-d-oka")
    open(os.path.join(out, "list-%s.tsv" % m), "w").write("\n".join(sorted(rows)) + "\n")
    n += len(rows)
print(n)
PY
# 3. clone + BEFORE state
"$I" clone $DB >> "$OUT/run.log" 2>&1 || finish 3 "clone failed"
snap() { $PSQL -c "select json_build_object(
  'editions', (select count(*) from teka_v2_pilot.lesson_edition), 'visible', (select count(*) from teka_v2_pilot.visible_edition),
  'editionEvents', (select count(*) from teka_v2_pilot.edition_event), 'attempts', (select count(*) from teka_v2_pilot.lesson_attempt),
  'attemptEvents', (select count(*) from teka_v2_pilot.attempt_event),
  'gs0903', (select json_agg(json_build_object('versionNo', e.version_no, 'contentTextSha256', encode(sha256(convert_to(e.content::text, 'UTF8')), 'hex'),
       'events', (select json_agg(v.kind order by v.seq) from teka_v2_pilot.edition_event v where v.edition_id = e.id),
       'attempts', (select count(*) from teka_v2_pilot.lesson_attempt a where a.edition_id = e.id),
       'attemptEvents', (select count(*) from teka_v2_pilot.attempt_event x join teka_v2_pilot.lesson_attempt a on a.id = x.attempt_id where a.edition_id = e.id),
       'editionEvents', (select count(*) from teka_v2_pilot.edition_event v where v.edition_id = e.id)) order by e.version_no)
     from teka_v2_pilot.lesson_edition e where e.lesson_key = 'pilot.gs.les-coquillages-d-oka'),
  'editionEventsByKind', (select json_object_agg(kind, n) from (select kind, count(*) n from teka_v2_pilot.edition_event group by kind) s),
  'attemptsByState', (select json_object_agg(state, n) from (select state, count(*) n from teka_v2_pilot.lesson_attempt group by state) s))"; }
snap > "$OUT/sql/before.json" || finish 3 "before snapshot"
# 4. app + editor session + publication (plan, then publish) per month
"$I" start $PORT $DB "$BUILD" 2026-09-03 >> "$OUT/run.log" 2>&1 || finish 4 "start failed"
"$I" reset-limits $DB > /dev/null
(cd "$W" && node --experimental-strip-types "$T/qa/signin-editor.mjs" $ORIGIN "$Q/private/editor.json") >> "$OUT/run.log" 2>&1 || finish 4 "editor sign-in failed"
# one fresh step-up proof per publication (0029); the fixture DB's rate-limit rows are cleared before each (QA helper)
export P083_BEFORE_STEP_UP="P083_Q='$Q' '$I' reset-limits $DB"
for m in september october november december january; do
  s=$(grep "^$m " "$OUT/candidate-manifests.txt" | cut -d' ' -f2)
  for mode in plan publish; do
    fl=(); [ $mode = publish ] && fl=(--publish --step-up)
    (cd "$W" && TEKA_V2_PUBLISH_ORIGIN=$ORIGIN ../node_modules/.bin/tsx "$T/publish-candidates.mjs" --tree "$OUT/tree" --list "$OUT/list-$m.tsv" \
      --session "$Q/private/editor.json" --manifest "$OUT/store/$s/manifest.json" --receipt "$OUT/receipts/$m-$mode.json" ${fl[@]+"${fl[@]}"}) >> "$OUT/run.log" 2>&1 \
      || finish 5 "publication $m $mode refused"
    log "$m $mode ok"
  done
done
snap > "$OUT/sql/after-publication.json" || finish 3 "after snapshot"
# 5. play every visible edition of the affected days (one app restart per fixture day)
$PSQL -c "select coalesce(json_agg(x order by x.date, x.grade), '[]') from (
    select v.assignment_date::text as date, v.grade_code as grade, e.id::text as edition_id, e.lesson_key, e.version_no, e.activity_count
      from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id
     where v.assignment_date in ($(cat "$OUT"/list-*.tsv | python3 -c "
import sys
d = set()
for l in sys.stdin:
    rel = l.split(chr(9))[0].strip()
    if rel:
        d.add('2026-09-03' if rel.startswith('content/v2/pilot/') else rel.split('/')[-2])
print(','.join(chr(39) + x + chr(39) for x in sorted(d)))"))) x" > "$OUT/expected.json" || finish 3 "expected"
fx="$Q/private/fx.json"; first=1; pass=0; fail=0
for d in $(python3 -c "import json,sys;print(' '.join(sorted({e['date'] for e in json.load(open(sys.argv[1]))})))" "$OUT/expected.json"); do
  "$I" stop $PORT >/dev/null 2>&1
  "$I" start $PORT $DB "$BUILD" "$d" >> "$OUT/run.log" 2>&1 || { log "$d start failed"; fail=$((fail+1)); continue; }
  if [ $first = 1 ]; then
    "$I" reset-limits $DB > /dev/null
    node "$QT/signin.mjs" $ORIGIN parent.exemple@exemple.test "$Q/private/cookie.txt" >> "$OUT/run.log" 2>&1 || finish 6 "parent sign-in failed"
    $PSQL -c "select json_build_object('children', json_agg(json_build_object('grade', e.grade_code, 'id', c.id)))
        from public.child_profile c join teka_v2.child_grade_enrollment e on e.child_id = c.id and e.closed_at is null
        join public.household_membership m on m.household_id = c.household_id and m.role = 'owner' and m.status = 'active'
        join public.auth_user u on u.id = m.user_id and u.email = 'parent.exemple@exemple.test' where c.archived_at is null" | python3 -c "
import json,sys; d=json.load(sys.stdin); d['cookie']=open(sys.argv[1]).read().strip(); open(sys.argv[2],'w').write(json.dumps(d))" "$Q/private/cookie.txt" "$fx" || finish 6 "fixture"
    first=0
  fi
  (cd "$W" && ENGINE=chromium node "$QT/play-day.cjs" $ORIGIN "$d" "$fx" "$OUT/expected.json" "$OUT/days/$d.json") >> "$OUT/run.log" 2>&1 && pass=$((pass+1)) || fail=$((fail+1))
  log "$d pass=$pass fail=$fail"
done
"$I" stop $PORT >/dev/null 2>&1
snap > "$OUT/sql/after-play.json"
python3 "$QT/ledger.py" "$OUT" chromium >> "$OUT/run.log" 2>&1; lrc=$?
[ $fail = 0 ] && [ $lrc = 0 ] && finish 0 "days_passed=$pass days_failed=$fail" || finish 1 "days_passed=$pass days_failed=$fail ledger_rc=$lrc"
