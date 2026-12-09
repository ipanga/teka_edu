#!/bin/bash
# TEKA-V2-P07B.1 QA: the family regression suite (tests/e2e-pilot/family-regression.spec.ts) on ONE fixture day, against a
# built application, on a FRESH clone of the fictional owner-preview database (teka_test_p07b1_qa, re-cloned each time):
# a V2 app on 4601 and a V1-mode app (V2 + editorial off) on 4641, same database and day. Since 07-D the suite also runs
# family-resume-corrected.spec.ts and family-sound-recovery.spec.ts (playwright.family-regression.config.ts).
# usage: run-e2e.sh <standalone-build-dir> <day> <out-dir> [browser=chromium]
# TEKA-V2-P07D.1 variant (docs/v2-phase07d1/player/tools/run-e2e-0031.sh): identical, plus this worktree's pending
# migrations (0031) applied to the fresh clone as teka_migrator BEFORE the apps start (deployment order: 0031 before the
# 07-D.1 application). Takes and releases the shared e2e lock itself.
set -uo pipefail; umask 077
build=$1; day=$2; out=$3; browser=${4:-chromium}
Q=/Users/Apple/Documents/AppDev/Flutter/teka_edu-qa-p07b1
REPO=$(cd "$(dirname "$0")/../../../.." && pwd); TOOLS=$REPO/docs/v2-phase07b1/qa/tools
LOCK=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/locks/e2e-4601
until mkdir "$LOCK" 2>/dev/null; do echo "waiting for the e2e lock" >&2; sleep 120; done
DB=teka_test_p07b1_qa
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH=/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/playwright-browsers
mkdir -p "$out"; rm -f "$out/exit"
finish() { "$TOOLS/instance.sh" stop 4601 >/dev/null 2>&1; "$TOOLS/instance.sh" stop 4641 >/dev/null 2>&1; rmdir "$LOCK" 2>/dev/null; echo "exit=$1 at=$(date -u +%FT%TZ) $2" > "$out/exit"; exit "$1"; }
source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env
DBURL="${DATABASE_ADMIN_URL%/*}/$DB"
{ echo "build=$build day=$day browser=$browser head=$(git -C "$REPO" rev-parse HEAD)"; git -C "$REPO" status --short; } > "$out/head.txt"
"$TOOLS/instance.sh" stop 4601 >/dev/null 2>&1; "$TOOLS/instance.sh" stop 4641 >/dev/null 2>&1
"$TOOLS/instance.sh" drop $DB > "$out/setup.log" 2>&1
"$TOOLS/instance.sh" clone $DB >> "$out/setup.log" 2>&1 || finish 3 "clone failed"
( cd "$REPO"; DATABASE_MIGRATOR_URL="postgres://teka_migrator:${TEKA_DB_MIGRATOR_PASSWORD}@${DATABASE_ADMIN_URL#*@}" ; DATABASE_MIGRATOR_URL="${DATABASE_MIGRATOR_URL%/*}/$DB" npx tsx scripts/db/migrate.ts ) >> "$out/setup.log" 2>&1 || finish 3 "migrate failed"
"$TOOLS/instance.sh" start 4601 $DB "$build" "$day" v2 >> "$out/setup.log" 2>&1 || finish 3 "v2 start failed"
"$TOOLS/instance.sh" start 4641 $DB "$build" "$day" v1 >> "$out/setup.log" 2>&1 || finish 3 "v1 start failed"
"$TOOLS/instance.sh" reset-limits $DB >> "$out/setup.log" 2>&1
fx=$(mktemp "$Q/private/e2e-fx.XXXXXX"); trap 'rm -f "$fx"' EXIT
/opt/homebrew/bin/psql -X -w -q -t -A -v ON_ERROR_STOP=1 -d "$DBURL" -c "
  with fam as (select m.household_id from public.household_membership m join public.auth_user u on u.id = m.user_id
                where u.email = 'parent.exemple@exemple.test' and m.role = 'owner' and m.status = 'active'),
  kids as (select c.id, e.grade_code, c.preferred_name from public.child_profile c join fam on fam.household_id = c.household_id
             join teka_v2.child_grade_enrollment e on e.child_id = c.id and e.closed_at is null where c.archived_at is null),
  other as (select c.household_id, c.id, c.preferred_name from public.child_profile c
             where c.household_id <> (select household_id from fam) and c.archived_at is null
               and exists (select 1 from teka_v2.child_grade_enrollment e where e.child_id = c.id and e.closed_at is null)
             order by c.created_at limit 1)
  select json_build_object('email', 'parent.exemple@exemple.test', 'password', 'JardinOka-2027-test',
    'householdId', (select household_id from fam),
    'children', (select json_agg(json_build_object('id', id, 'grade', grade_code, 'name', preferred_name)) from kids),
    'other', (select json_build_object('householdId', household_id, 'childId', id, 'name', preferred_name) from other))" > "$fx" || finish 3 "fixture failed"
cd "$REPO"
# 07-D: the spec files of the suite build their corrected-edition fixture on THIS disposable clone (TEKA_QA_DB_URL, admin
# connection, process environment only, never logged); TEKA_QA_SHOTS / TEKA_QA_SHOT_LABEL pass through when set.
TEKA_QA_REGRESSION=fixture TEKA_QA_DAY=$day TEKA_QA_FIXTURE=$fx TEKA_QA_BROWSER=$browser TEKA_QA_DB_URL="$DBURL" \
  node node_modules/@playwright/test/cli.js test -c playwright.family-regression.config.ts ${TEKA_QA_GREP:+-g "$TEKA_QA_GREP"} > "$out/e2e.log" 2>&1; rc=$?
cp test-results/v2-family-regression/report.json "$out/report.json" 2>/dev/null
python3 - "$out/report.json" > "$out/summary.txt" 2>&1 <<'PY'
import json,sys
r=json.load(open(sys.argv[1])); c={}
def walk(s):
    for sp in s.get("specs",[]):
        for t in sp["tests"]:
            st=t["results"][-1]["status"] if t["results"] else "notrun"
            c[st]=c.get(st,0)+1; print(st, "|", sp["title"], "|", "; ".join(a.get("description","") for a in t.get("annotations",[])))
    for x in s.get("suites",[]): walk(x)
for s in r["suites"]: walk(s)
print("COUNTS", c)
PY
finish $rc "$(tail -1 "$out/summary.txt")"
