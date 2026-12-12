#!/bin/bash
# Phase 10-A TD-87: ADDITIVE gated rehearsal (LOCAL ONLY: local PostgreSQL 17 test cluster, disposable database
# teka_test_p09a2_p10a_add, app on localhost:4455, synthetic Ed25519 TEST keys generated per run; never production, never
# an owner key). It replays the production order for the NEXT package on top of the published pilot:
#
#   1  91922b75 release: migrations to 0032 (its journal), calendar, pilot-programme record (91922b75 programme-lib),
#      pilot package e164344b published by the operator CLI (--execute, signed test envelope, audio gate 5410343c), two
#      households per engine (real UI), invited by the operator CLI (signed) and backdated (rehearsal SQL) so that today is
#      pilot day 12 (H1) and 10 (H2); switches read-only then on (signed); children PS, MS, GS; H1 progress (completed run,
#      replay, a run stopped in practice). App = the 91922b75 standalone build.
#   2  0033 with the 10-A release (run.ts migrate code path); the 91922b75 app on 0033, then the 10-A app: nothing changed
#   3  Sept-rest package (final: r5 ca449e1f, 25 editions GS 6 / MS 10 / PS 9, gate ea8c049f) published additively (store
#      holds both manifests); production publish core (rolled back)
#   4  pilot-programme extend: the continuity guard on every date; --allow-unpublished and allowances after 09-30 refused;
#      the --allow-missing list is TAKEN FROM THE REFUSAL (multi-grade households) and compared with the package
#      derivation; single-grade: a clone of the database per grade in which only the single-child household of that grade
#      stays admitted (other households revoked by rehearsal SQL): the refusal lists that grade's pairs only, the
#      three-grade list is refused (stale pairs), the grade's list is accepted; then the accepted command on the main DB
#   5  browsers on the 10-A app (Chromium, WebKit)
#   6  rollback: switches off, the 91922b75 app on the 0033 database with the extended window, switches on again; the
#      91922b75 migrator refuses the 0033 journal
#
#   bash docs/v2-phase10a/rehearsal/rehearse-additive.sh <abs new out dir>
# env: OLD (91922b75 worktree), BUILD_OLD, BUILD_NEW (standalone builds), KEEP_DB=1 keeps the database.
# Receipt <out>/exit (exit=0: every step as expected); steps <out>/steps.tsv (name, expected, actual, PASS/FAIL, time).
set -uo pipefail; umask 077
OUT=${1:?out dir}
[ ! -e "$OUT" ] || { echo "out dir exists" >&2; exit 2; }
NEW=$(cd "$(dirname "$0")/../../.." && pwd)
T=$NEW/docs/v2-phase10a/rehearsal/tools; T09=$NEW/docs/v2-phase09a1/release/tools
OLD=${OLD:-/Users/Apple/.codex/worktrees/teka-v2-p10a-rehearsal-91922b75/teka_edu}
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
BUILD_OLD=${BUILD_OLD:-$EV/phase10a/rehearsal/builds/app-91922b75}; BUILD_NEW=${BUILD_NEW:-$EV/phase10a/rehearsal/builds/app-$(git -C "$NEW" rev-parse --short=8 HEAD)}
PILOT=$EV/phase09a1/release/pilot-package-bd220d6a/release
PGATE=$EV/phase09a1/freeze-final-11/audio-gate-pilot.json; PSTATE=$EV/phase09a1/freeze-final-11/acceptance-state.json
SEPT=${SEPT:-$EV/phase10a/content-r2/release/package-sept-rest-r5/release}
SGATE=${SGATE:-$EV/phase10a/content-r2/freeze-p10a-5/audio-gate.json}; SSTATE=${SSTATE:-$EV/phase10a/content-r2/freeze-p10a-5/acceptance-state.json}
LEDGER1=$EV/phase10a/content/release/ledger-after-pilot.json
SIMULATED=${SIMULATED:-$EV/phase10a/content-r2/release/ledger-after-sept-rest-r5.SIMULATED.json}
RECORD=$NEW/docs/v2-phase10a/batch4/release-record.conf
DB=teka_test_p09a2_p10a_add; PORT=4455; OP="FICTIF operateur 09-A.2" # the operator name the 09-A.2 rig envelope signs
STARTS_ON=2026-11-26
NODE=/Users/Apple/.nvm/versions/node/v24.23.0/bin/node
PSQL=/opt/homebrew/Cellar/postgresql@17/17.12/bin/psql
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH PLAYWRIGHT_BROWSERS_PATH=/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/playwright-browsers
LOCK=$EV/phase09a1/locks/heavy
for f in "$BUILD_OLD/server.js" "$BUILD_NEW/server.js" "$PILOT/package.json" "$SEPT/package.json" "$PGATE" "$PSTATE" "$SGATE" "$SSTATE" "$LEDGER1" "$SIMULATED" "$RECORD"; do
  [ -f "$f" ] || { echo "missing $f" >&2; exit 2; }; done
[ "$(git -C "$OLD" rev-parse HEAD)" = 91922b753d8dac55d56b9dba1085733b1e2eaada ] || { echo "OLD is not 91922b75" >&2; exit 2; }
mkdir -p "$OUT"; : > "$OUT/steps.tsv"
HEAD0=$(git -C "$NEW" rev-parse HEAD)   # the tree this run uses (never edit the script or tools while it runs)
mkdir -p "$(dirname "$LOCK")"; until mkdir "$LOCK" 2>/dev/null; do sleep 0.5; done
echo "10-A additive rehearsal pid=$$ at=$(date -u +%FT%TZ) out=$OUT" > "$LOCK/owner"
APP_PID=
stop_app() { [ -z "$APP_PID" ] || { kill "$APP_PID" 2>/dev/null; wait "$APP_PID" 2>/dev/null; APP_PID=; }; }
cleanup() { stop_app; chmod -R u+w "$OUT/store" 2>/dev/null; rm -rf "$LOCK"; }
trap cleanup EXIT
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1 || { echo "exit=2 env" > "$OUT/exit"; exit 2; }; set +a
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres"
ADMIN_DB=${DATABASE_ADMIN_URL%/*}/$DB
MIG=$("$NODE" -e 'const u=new URL(process.argv[1]);u.username="teka_migrator";u.password=process.env.TEKA_DB_MIGRATOR_PASSWORD;u.pathname="/"+process.argv[2];console.log(u.toString())' "${DATABASE_ADMIN_URL%/*}/x" $DB)
fails=0
step() { local v=PASS; [ "$2" = "$3" ] || { v=FAIL; fails=$((fails+1)); }; printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$v" "$(date -u +%FT%TZ)" >> "$OUT/steps.tsv"; }
TSX() { "$NODE" "$NEW/node_modules/.bin/tsx" "$@"; }
J() { python3 -I -c 'import json,sys; d=json.loads(sys.stdin.read().strip().splitlines()[-1].split("] ",1)[-1]); print(eval(sys.argv[1],{},{"d":d}))' "$1"; }
code_of() { python3 -I -c 'import json,sys
for l in reversed(sys.stdin.read().strip().splitlines()):
    try: d=json.loads(l)
    except Exception: continue
    print("ok" if d.get("ok") else "refused:"+str(d.get("code"))); break
else: print("none")'; }
Q() { "$PSQL" "$ADMIN_DB" -X -A -t -q -v ON_ERROR_STOP=1 -c "$1"; }
# snapshot: editions (+ approvals), visible pointers, programme, attempt rows (full row digest), migrations
snap() { Q "select json_build_object(
  'migrations', (select count(*) from drizzle.__drizzle_migrations),
  'programme', (select row_to_json(p) from (select first_lesson_date, last_lesson_date, starts_on, recorded_by, reference from teka_v2_release.pilot_programme) p),
  'editions', (select json_agg(json_build_object('id', e.id, 'key', e.lesson_key, 'v', e.version_no, 'date', e.assignment_date, 'grade', e.grade_code, 'sha', e.content_sha256,
                 'approval', (select row_to_json(x) from (select p.content_sha256, p.media_manifest_sha256, p.approved_by, p.approval_reference, p.recorded_at from teka_v2_release.edition_approval p where p.edition_id = e.id) x),
                 'events', (select count(*) from teka_v2_pilot.edition_event x where x.edition_id = e.id)) order by e.assignment_date, e.grade_code, e.version_no) from teka_v2_pilot.lesson_edition e),
  'visible', (select count(*) from teka_v2_pilot.visible_edition),
  'manifests', (select json_agg(distinct media_manifest_sha256) from teka_v2_release.edition_approval),
  'households', (select count(*) from teka_v2_release.pilot_household where revoked_at is null),
  'attempts', (select json_agg(json_build_object('id', a.id, 'state', a.state, 'row', md5(row_to_json(a)::text)) order by a.started_at, a.id) from teka_v2_pilot.lesson_attempt a),
  'switches', (select row_to_json(t) from (select family_read, family_progress from teka_v2_release.runtime_toggle) t))" > "$OUT/snap-$1.json"; }
cmpjson() { python3 -I - "$@" <<'PY'
import json,sys
a,b,what=json.load(open(sys.argv[1])),json.load(open(sys.argv[2])),sys.argv[3]
if what=="attempts": print("same" if a["attempts"]==b["attempts"] else "differs")
elif what=="pilot-editions":
    ids={e["id"] for e in a["editions"]}
    print("same" if [e for e in b["editions"] if e["id"] in ids]==a["editions"] else "differs")
elif what=="programme": print("same" if a["programme"]==b["programme"] else "differs")
PY
}
envelope_n=0
envelope() { envelope_n=$((envelope_n+1)); TSX "$T09/rig.ts" envelope "$OUT/keys" "$1-$envelope_n" $DB "$2" "$3" "$4" "$5"; }
RUNENV=(TEKA_ENV=test NODE_ENV=test TEKA_V2_RELEASE_EXERCISE=local_rehearsal_only DATABASE_MIGRATOR_URL="$MIG")
# operator <root> <label> <package dir> <gate> <state> <expect> [extra publish args…]: the real CLI of that release
operator() {
  local root=$1 label=$2 pkg=$3 G=$4 ST=$5 want=$6; shift 6
  local dry env got
  dry=$(cd "$root" && "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts publish --operator "$OP" --package "$pkg" --audio-gate "$G" --audio-state "$ST" "$@" 2>&1)
  echo "$dry" > "$OUT/op-$label.dry.log"
  if ! echo "$dry" | grep -q '"dryRun":true'; then got="refused:$(echo "$dry" | sed -n 's/.*refused (\([a-z_]*\)).*/\1/p' | head -1)"; step "op-$label" "$want" "$got"; return; fi
  local subj man gsha; subj=$(echo "$dry" | J 'd["subjectSha256"]'); man=$(echo "$dry" | J 'd["mediaManifestSha256"]'); gsha=$(echo "$dry" | J 'd["audioGateSha256"]')
  env=$(envelope "$label" publish "$subj" "$man" "$gsha"); echo "$env" > "$OUT/op-$label.envelope.json"
  (cd "$root" && env "${RUNENV[@]}" TEKA_V2_APPROVER_KEY_SHA256="$(echo "$env" | J 'd["pin"]')" \
    python3 -I "$T09/pty-confirm.py" "publish $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts publish --operator "$OP" --package "$pkg" --audio-gate "$G" --audio-state "$ST" "$@" \
      --database $DB --execute --approval "$(echo "$env" | J 'd["approval"]')" --signature "$(echo "$env" | J 'd["signature"]')" --approver-key "$(echo "$env" | J 'd["key"]')") > "$OUT/op-$label.log" 2>&1
  if grep -q '"action":"publish"' "$OUT/op-$label.log"; then
    got=$(tr -d '\r' < "$OUT/op-$label.log" | grep '"action":"publish"' | J '"published:%d" % sum(r["status"]=="published" for r in d["results"]) if any(r["status"]=="published" for r in d["results"]) else "unchanged:%d" % len(d["results"])')
  else got="refused:$(tr -d '\r' < "$OUT/op-$label.log" | sed -n 's/.*refused (\([a-z_]*\)).*/\1/p' | head -1)"; fi
  step "op-$label" "$want" "$got"
}
switches() { # switches <root> <state> <label>
  local root=$1 state=$2 label=$3 sdry senv
  if [ "$state" = off ]; then
    (cd "$root" && env "${RUNENV[@]}" python3 -I "$T09/pty-confirm.py" "switches $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts switches --state off --operator "$OP" --database $DB --execute) > "$OUT/op-$label.log" 2>&1
  else
    sdry=$(cd "$root" && "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts switches --state "$state" --operator "$OP" 2>&1)
    senv=$(envelope "$label" activate "$(echo "$sdry" | J 'd["subjectSha256"]')" null absent)
    (cd "$root" && env "${RUNENV[@]}" TEKA_V2_APPROVER_KEY_SHA256="$(echo "$senv" | J 'd["pin"]')" \
      python3 -I "$T09/pty-confirm.py" "switches $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts switches --state "$state" --operator "$OP" --database $DB --execute \
        --approval "$(echo "$senv" | J 'd["approval"]')" --signature "$(echo "$senv" | J 'd["signature"]')" --approver-key "$(echo "$senv" | J 'd["key"]')") > "$OUT/op-$label.log" 2>&1
  fi
  step "op-$label" 1 "$(tr -d '\r' < "$OUT/op-$label.log" | grep -c "\"state\":\"$state\"")"
}
revoke() { # revoke <root> <household id> <label>: the operator's revoke (signed test envelope)
  local root=$1 hid=$2 label=$3 rdry renv
  rdry=$(cd "$root" && python3 -I "$T/pty-answers.py" "Household id (hidden): =$hid" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts revoke --operator "$OP" 2>&1 | tr -d '\r')
  echo "$rdry" | grep '"dryRun"' > "$OUT/op-$label.dry.log"
  renv=$(envelope "$label" revoke "$(echo "$rdry" | grep '"dryRun"' | J 'd["subjectSha256"]')" null absent)
  (cd "$root" && env "${RUNENV[@]}" TEKA_V2_APPROVER_KEY_SHA256="$(echo "$renv" | J 'd["pin"]')" \
    python3 -I "$T/pty-answers.py" "Household id (hidden): =$hid" "to continue: =revoke $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts revoke --operator "$OP" --database $DB --execute \
      --approval "$(echo "$renv" | J 'd["approval"]')" --signature "$(echo "$renv" | J 'd["signature"]')" --approver-key "$(echo "$renv" | J 'd["key"]')") > "$OUT/op-$label.log" 2>&1
  step "op-$label" 1 "$(tr -d '\r' < "$OUT/op-$label.log" | grep -c '"action":"revoke"')"
}
invite() { # invite <root> <household id> <label>
  local root=$1 hid=$2 label=$3 idry ienv
  idry=$(cd "$root" && python3 -I "$T/pty-answers.py" "Household id (hidden): =$hid" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts invite --time-zone Africa/Kinshasa --operator "$OP" 2>&1 | tr -d '\r')
  echo "$idry" | grep '"dryRun"' > "$OUT/op-$label.dry.log"
  ienv=$(envelope "$label" invite "$(echo "$idry" | grep '"dryRun"' | J 'd["subjectSha256"]')" null absent)
  (cd "$root" && env "${RUNENV[@]}" TEKA_V2_APPROVER_KEY_SHA256="$(echo "$ienv" | J 'd["pin"]')" \
    python3 -I "$T/pty-answers.py" "Household id (hidden): =$hid" "to continue: =invite $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts invite --time-zone Africa/Kinshasa --operator "$OP" --database $DB --execute \
      --approval "$(echo "$ienv" | J 'd["approval"]')" --signature "$(echo "$ienv" | J 'd["signature"]')" --approver-key "$(echo "$ienv" | J 'd["key"]')") > "$OUT/op-$label.log" 2>&1
  step "op-$label" 1 "$(tr -d '\r' < "$OUT/op-$label.log" | grep -c '"action":"invite"')"
}
# lp <root> <label> <run.ts argv…>: the production runner's operation with that release's code (local-prod.ts)
lp() { local root=$1 label=$2; shift 2; (cd "$NEW" && LP_ROOT="$root" DATABASE_MIGRATOR_URL="${LPMIG:-$MIG}" TSX "$T/local-prod.ts" "$@") > "$OUT/lp-$label.log" 2>&1; }
# the pairs a continuity refusal names as unlisted ("… not listed in --allow-missing: P,P,…"), comma-separated, or "none"
refused_list() { python3 -I -c 'import re,sys; m=re.search(r"not listed in --allow-missing: ([A-Z]{2}:[0-9-]{10}(?:,[A-Z]{2}:[0-9-]{10})*)", sys.stdin.read()); print(m.group(1) if m else "none")' < "$OUT/lp-$1.log"; }
# the list derived from the package (scripts/db/production/allow-missing-from-package.ts), for the given grades
package_list() { TSX "$NEW/scripts/db/production/allow-missing-from-package.ts" --package "$SEPT/package.json" --to 2026-09-30 --grades "$1" 2>&1 | sed -n 's/.*--allow-missing \([^ ]*\).*/\1/p' | tail -1; }
lp_code() { if grep -q "refused" "$OUT/lp-$1.log"; then echo "refused:$(sed -n 's/.*refused: \([a-z_]*\).*/\1/p' "$OUT/lp-$1.log" | head -1)"; elif grep -q "failed" "$OUT/lp-$1.log"; then echo failed; else echo ok; fi; }
lp_json() { sed -n 's/^\[local-prod\] pilot-programme //p' "$OUT/lp-$1.log" | python3 -I -c 'import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1],{},{"d":d}))' "$2"; }
start_app() { # start_app <build> <label>
  local envfile; envfile=$(mktemp "$OUT/env.XXXXXX")
  python3 - "/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/app-env.json" "$envfile" "$PORT" "$DB" "$OUT/store" <<'PY'
import json,sys,shlex
src,out,port,db,store=sys.argv[1:6]
e={k:v for k,v in json.load(open(src)).items() if not k.startswith("__")}
for k in list(e):
    if k.startswith(("TEKA_V2_FOUNDATION","TEKA_V2_PILOT_","TEKA_EDITORIAL","TEKA_SUPERADMIN")): e.pop(k)
e["DATABASE_URL"]=e["DATABASE_URL"].rsplit("/",1)[0]+"/"+db
e.update(NODE_ENV="production",TEKA_ENV="test",PORT=port,HOSTNAME="localhost",APP_ORIGIN=f"http://localhost:{port}",BETTER_AUTH_URL=f"http://localhost:{port}",
         TEKA_V2_RELEASE="canonical_pilot",TEKA_V2_RELEASE_CONFIRM="invited_households_only",TEKA_V2_RELEASE_MEDIA_ROOT=store)
open(out,"w").write("".join(f"export {k}={shlex.quote(str(v))}\n" for k,v in e.items()))
PY
  ! /usr/sbin/lsof -nP -iTCP:$PORT -sTCP:LISTEN -t >/dev/null || { step "app-port-$2" free busy; rm -f "$envfile"; return 1; }
  ( set -a; source "$envfile"; rm -f "$envfile"; cd "$1"; PATH=/usr/bin:/bin exec "$NODE" server.js ) >> "$OUT/app-$2.log" 2>&1 &
  APP_PID=$!
  local ready=no; for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:$PORT/api/health/ready)" = 200 ] && { ready=yes; break; }; sleep 0.5; done
  step "app-ready-$2" yes $ready; [ $ready = yes ]
}
NEWMAN=$(shasum -a 256 "$SEPT/manifest.json" | cut -c1-64); PILOTMAN=$(shasum -a 256 "$PILOT/manifest.json" | cut -c1-64)
pw() { (cd "$NEW" && RIG_BASE=http://localhost:$PORT RIG_OUT="$OUT" RIG_PHASE=$1 RIG_PROJECT=$2 RIG_ADMIN_URL="$ADMIN_DB" RIG_NEW_MANIFEST="$NEWMAN" RIG_PILOT_MANIFEST="$PILOTMAN" MAILPIT_API=http://127.0.0.1:8029 \
  "$NODE" node_modules/@playwright/test/cli.js test -c "$T/browser/playwright.config.ts" --project "$2") > "$OUT/pw-$1-$2.log" 2>&1; step "pw-$1-$2" 0 $?; }
finish() { stop_app; snap final 2>/dev/null
  [ "${KEEP_DB:-0}" = 1 ] || TSX "$T09/rig.ts" drop $DB > "$OUT/drop.json" 2>&1
  for c in ps ms gs; do TSX "$T09/rig.ts" drop teka_test_p09a2_p10a_one_$c >> "$OUT/drop-clones.json" 2>&1; done
  echo "exit=$fails fails=$fails steps=$(wc -l < "$OUT/steps.tsv" | tr -d ' ') new=$HEAD0 head_at_end=$(git -C "$NEW" rev-parse HEAD) old=91922b75 at=$(date -u +%FT%TZ)" > "$OUT/exit"; exit $(( fails > 0 ? 1 : 0 )); }

{ echo "new $(git -C "$NEW" rev-parse HEAD) dirty=$(git -C "$NEW" status --porcelain | wc -l | tr -d ' ')"; echo "old $(git -C "$OLD" rev-parse HEAD)"
  echo "build_old $BUILD_OLD"; echo "build_new $BUILD_NEW"; echo "today_kinshasa $(TZ=Africa/Kinshasa date +%F)"
  shasum -a 256 "$PILOT/package.json" "$PILOT/manifest.json" "$PGATE" "$PSTATE" "$SEPT/package.json" "$SEPT/manifest.json" "$SGATE" "$SSTATE" "$LEDGER1"; } > "$OUT/inputs.txt"
# the frozen batch-4 release record names this package and gate
rec() { sed -n "s/^$1=//p" "$RECORD"; }
step record-frozen frozen "$(rec STATUS)"
step record-package-sha "$(rec PACKAGE_SHA256)" "$(shasum -a 256 "$SEPT/package.json" | cut -c1-64)"
step record-manifest-sha "$(rec NEW_MANIFEST_SHA256)" "$(shasum -a 256 "$SEPT/manifest.json" | cut -c1-64)"
step record-gate-path "$(rec AUDIO_GATE)" "$SGATE"
step record-gate-sha "$(rec AUDIO_GATE_SHA256)" "$(shasum -a 256 "$SGATE" | cut -c1-64)"
step record-state-sha "$(rec AUDIO_STATE_SHA256)" "$(shasum -a 256 "$SSTATE" | cut -c1-64)"
step today-is-2026-12-12 2026-12-12 "$(TZ=Africa/Kinshasa date +%F)"
# The 10-A build must be of this tree's application code: BUILD_NEW's recorded commit has the same src/ content/ public/.
BNEW_SHA=$(basename "$BUILD_NEW" | sed 's/^app-//')
step build-new-src-equals-head same "$(git -C "$NEW" diff --quiet "$BNEW_SHA" HEAD -- src content public package.json next.config.ts && echo same || echo differs)"

# ---------------------------------------------------------------- 0. package checks (offline)
TSX "$NEW/scripts/v2/package-builder/cli.ts" verify --package "$PILOT" > "$OUT/verify-pilot.json" 2>&1; step verify-pilot ok "$(code_of < "$OUT/verify-pilot.json")"
TSX "$NEW/scripts/v2/package-builder/cli.ts" verify --package "$SEPT" --ledger "$LEDGER1" > "$OUT/verify-sept.json" 2>&1; step verify-sept-on-pilot-ledger ok "$(code_of < "$OUT/verify-sept.json")"
python3 -I - "$PILOT/manifest.json" "$SEPT/manifest.json" > "$OUT/media-rebind.json" <<'PY'
import json,sys
a,b=(json.load(open(f))["assets"] for f in sys.argv[1:3])
ka={(x["mediaId"],x["version"]):x["sha256"] for x in a}
shared=[(x["mediaId"],x["version"]) for x in b if (x["mediaId"],x["version"]) in ka]
rebind=[f"{i}@{v}" for (i,v) in shared if ka[(i,v)]!=[x["sha256"] for x in b if (x["mediaId"],x["version"])==(i,v)][0]]
print(json.dumps({"pilotAssets":len(a),"newAssets":len(b),"sharedIdVersions":len(shared),"mediaRebind":len(rebind),"rebinds":rebind[:20]}))
PY
step media-rebind 0 "$(J 'd["mediaRebind"]' < "$OUT/media-rebind.json")"

# ---------------------------------------------------------------- 1. the published state (91922b75)
TSX "$T09/rig.ts" drop $DB > "$OUT/drop-before.json" 2>&1
(cd "$OLD" && "$NODE" node_modules/.bin/tsx docs/v2-phase09a1/release/tools/rig.ts create $DB) > "$OUT/create.json" 2> "$OUT/create.err"; step s1-db-create-91922b75 0 $?
step s1-migrations-0032 33 "$(Q 'select count(*) from drizzle.__drizzle_migrations')"
step s1-calendar-published ok "$(J '"ok" if d["calendar"] else "none"' < "$OUT/create.json" 2>/dev/null || echo none)"
lp "$OLD" s1-record pilot-programme record --starts-on $STARTS_ON --recorded-by "FICTIF operateur 10-A" --reference "FICTIF TD-87 rehearsal record (91922b75)" --execute
step s1-programme-record ok "$(lp_code s1-record)"
step s1-programme-row "2026-09-01 2026-09-11 $STARTS_ON" "$(Q "select first_lesson_date||' '||last_lesson_date||' '||starts_on from teka_v2_release.pilot_programme")"
S=$OUT/store; mkdir -p "$S"
TSX "$NEW/scripts/v2/package-builder/cli.ts" install --package "$PILOT" --store "$S" > "$OUT/install-pilot.json" 2>&1; step s1-install-pilot ok "$(code_of < "$OUT/install-pilot.json")"
chmod a-w "$S"
operator "$OLD" s1-pilot "$PILOT" "$PGATE" "$PSTATE" published:24 --media-store "$S"
operator "$OLD" s1-pilot-repeat "$PILOT" "$PGATE" "$PSTATE" unchanged:24 --media-store "$S"
start_app "$BUILD_OLD" old-1 || finish
pw household chromium; pw household webkit
n=0; for f in "$OUT"/chromium-state.json "$OUT"/webkit-state.json; do
  for h in h1 h2; do
    hid=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]]["hid"])' "$f" $h 2>/dev/null) || { step "invite-$h" hid none; continue; }
    on=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]]["invitedOn"])' "$f" $h)
    n=$((n+1)); invite "$OLD" "$hid" "s1-invite-$n"
    Q "update teka_v2_release.pilot_household set invited_at = (date '$on' + time '09:00') at time zone 'Africa/Kinshasa' where household_id = '$hid'" >/dev/null; step "s1-backdate-$n-$on" 0 $?
  done; done
step s1-households 4 "$(Q 'select count(*) from teka_v2_release.pilot_household where revoked_at is null')"
switches "$OLD" read-only s1-switches-ro; switches "$OLD" on s1-switches-on
pw seed chromium; pw seed webkit
# single-child households, one at a time (cap of five admitted households): invite, its one child, revoke
for g in PS MS GS; do
  hid=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["solo"+sys.argv[2]]["hid"])' "$OUT/chromium-state.json" $g 2>/dev/null) || { step "s1-solo-$g" hid none; continue; }
  gl=$(echo $g | tr A-Z a-z)  # envelope names are lower case (rig.ts)
  invite "$OLD" "$hid" "s1-invite-solo-$gl"
  Q "update teka_v2_release.pilot_household set invited_at = (date '$STARTS_ON' + time '09:00') at time zone 'Africa/Kinshasa' where household_id = '$hid'" >/dev/null; step "s1-backdate-solo-$g" 0 $?
  (cd "$NEW" && RIG_SOLO=solo$g RIG_BASE=http://localhost:$PORT RIG_OUT="$OUT" RIG_PHASE=solo RIG_PROJECT=chromium RIG_ADMIN_URL="$ADMIN_DB" RIG_NEW_MANIFEST="$NEWMAN" RIG_PILOT_MANIFEST="$PILOTMAN" MAILPIT_API=http://127.0.0.1:8029 \
    "$NODE" node_modules/@playwright/test/cli.js test -c "$T/browser/playwright.config.ts" --project chromium) > "$OUT/pw-solo-$g.log" 2>&1; step "pw-solo-$g" 0 $?
  revoke "$OLD" "$hid" "s1-revoke-solo-$gl"
done
step s1-households-after-solo 4 "$(Q 'select count(*) from teka_v2_release.pilot_household where revoked_at is null')"
step s1-solo-enrollments "GS 1,MS 1,PS 1" "$(Q "select string_agg(grade_code||' '||n, ',' order by grade_code) from (select e.grade_code, count(*) n from teka_v2.child_grade_enrollment e join teka_v2_release.pilot_household h on h.household_id = e.household_id and h.revoked_at is not null where e.closed_at is null group by 1) x")"
snap 1
step s1-editions 24 "$(Q 'select count(*) from teka_v2_pilot.lesson_edition')"
step s1-attempts-ps-replay "4" "$(Q "select count(*) from teka_v2_pilot.lesson_attempt a join teka_v2_pilot.lesson_edition e on e.id = a.edition_id where e.grade_code = 'PS' and a.state = 'completed'")"

# ---------------------------------------------------------------- 2. migration 0033 with the 10-A release; nothing changes
step s2-precondition-last-0911 "GS 2026-09-11,MS 2026-09-11,PS 2026-09-11" "$(Q "select string_agg(grade_code||' '||d, ',' order by grade_code) from (select grade_code, max(assignment_date)::text as d from teka_v2_pilot.visible_edition where assignment_date between '2026-09-01' and '2026-09-11' group by grade_code, calendar_profile_version_id) x")"
lp "$NEW" s2-migrate-wrong-tag migrate --backup-sha256=$(printf 'FICTIF dump' | shasum -a 256 | cut -c1-64) --expect-final-tag 0032_v2_pilot_programme
step s2-migrate-refuses-0032-tag refused:target_mismatch "$(lp_code s2-migrate-wrong-tag)"
lp "$NEW" s2-migrate migrate --backup-sha256=$(printf 'FICTIF dump' | shasum -a 256 | cut -c1-64) --expect-final-tag 0033_v2_programme_school_year
step s2-migrate-0033 ok "$(lp_code s2-migrate)"
step s2-migrate-applied "applied 1, 34 recorded" "$(sed -n 's/.*migrate ok: \(applied [0-9]*, [0-9]* recorded\).*/\1/p' "$OUT/lp-s2-migrate.log")"
lp "$NEW" s2-migrate-rerun migrate --backup-sha256=$(printf 'FICTIF dump' | shasum -a 256 | cut -c1-64) --expect-final-tag 0033_v2_programme_school_year
step s2-migrate-rerun "applied 0, 34 recorded" "$(sed -n 's/.*migrate ok: \(applied [0-9]*, [0-9]* recorded\).*/\1/p' "$OUT/lp-s2-migrate-rerun.log")"
lp "$NEW" s2-verify pilot-programme verify; step s2-programme-verify ok "$(lp_code s2-verify)"
step s2-window-rule-366 yes "$(Q "select case when pg_get_constraintdef(oid) like '%<= 366)%' then 'yes' else 'no' end from pg_constraint where conname = 'pilot_programme_window_check'")"
snap 2
step s2-programme-unchanged same "$(cmpjson "$OUT/snap-1.json" "$OUT/snap-2.json" programme)"
step s2-attempts-unchanged same "$(cmpjson "$OUT/snap-1.json" "$OUT/snap-2.json" attempts)"
pw same-old chromium; pw same-old webkit
stop_app; start_app "$BUILD_NEW" new-2 || finish
pw same-new chromium; pw same-new webkit
snap 2b
step s2-attempts-unchanged-after-reads same "$(cmpjson "$OUT/snap-1.json" "$OUT/snap-2b.json" attempts)"

# ---------------------------------------------------------------- 3. the Sept-rest package, additively
chmod u+w "$S"; TSX "$NEW/scripts/v2/package-builder/cli.ts" install --package "$SEPT" --store "$S" > "$OUT/install-sept.json" 2>&1; step s3-install-sept ok "$(code_of < "$OUT/install-sept.json")"
TSX "$NEW/scripts/v2/package-builder/cli.ts" install --package "$PILOT" --store "$S" > "$OUT/install-pilot-again.json" 2>&1; step s3-install-pilot-again ok "$(code_of < "$OUT/install-pilot-again.json")"
chmod a-w "$S"
step s3-store-manifests "$(printf '%s\n' "$PILOTMAN" "$NEWMAN" | sort | tr '\n' ' ')" "$(for d in "$S"/*/; do [ -f "$d/manifest.json" ] && shasum -a 256 "$d/manifest.json" | cut -c1-64; done | sort | tr '\n' ' ')"
# refusals first (nothing written): no store (the pilot manifest would be orphaned), the pilot gate for the new package
operator "$NEW" s3-no-store "$SEPT" "$SGATE" "$SSTATE" refused:manifest_would_orphan
operator "$NEW" s3-wrong-gate "$SEPT" "$PGATE" "$PSTATE" refused:audio_not_eligible --media-store "$S"
step s3-nothing-written-by-refusals 24 "$(Q 'select count(*) from teka_v2_pilot.lesson_edition')"
# the production publish core (production schema, test key, exact manifest set), rolled back
(cd "$NEW" && DATABASE_MIGRATOR_URL="$MIG" TSX "$T/prod-publish-check.ts" "$OUT/prodkeys" "$SEPT" "$SGATE" "$SSTATE" "$S") > "$OUT/prod-publish-check.log" 2>&1
step s3-prod-core-new-only refused:approval_mismatch "$(grep '"case":"new-manifest-only"' "$OUT/prod-publish-check.log" | J 'd["outcome"]')"
step s3-prod-core-recorded-plus-new published:25 "$(grep '"case":"recorded-plus-new"' "$OUT/prod-publish-check.log" | J 'd["outcome"]')"
step s3-prod-core-rolled-back 24 "$(Q 'select count(*) from teka_v2_pilot.lesson_edition')"
operator "$NEW" s3-sept "$SEPT" "$SGATE" "$SSTATE" published:25 --media-store "$S"
operator "$NEW" s3-sept-repeat "$SEPT" "$SGATE" "$SSTATE" unchanged:25 --media-store "$S"
operator "$NEW" s3-pilot-repeat "$PILOT" "$PGATE" "$PSTATE" unchanged:24 --media-store "$S"
TSX "$NEW/scripts/v2/package-builder/cli.ts" ledger --package "$SEPT" --ledger "$LEDGER1" --out "$OUT/ledger-after-sept-rest.json" > "$OUT/ledger-2.out" 2>&1; step s3-ledger ok "$(code_of < "$OUT/ledger-2.out")"
step s3-ledger-equals-simulated same "$(cmp -s "$OUT/ledger-after-sept-rest.json" "$SIMULATED" && echo same || echo differs)"
snap 3
step s3-pilot-editions-unchanged same "$(cmpjson "$OUT/snap-1.json" "$OUT/snap-3.json" pilot-editions)"
step s3-editions 49 "$(Q 'select count(*) from teka_v2_pilot.lesson_edition')"
step s3-approvals 49 "$(Q 'select count(*) from teka_v2_release.edition_approval')"
step s3-visible 49 "$(Q 'select count(*) from teka_v2_pilot.visible_edition')"
step s3-approvals-per-manifest "$PILOTMAN:24 $NEWMAN:25" "$(Q "select string_agg(media_manifest_sha256||':'||n, ' ' order by n) from (select media_manifest_sha256, count(*) n from teka_v2_release.edition_approval group by 1) x")"
step s3-new-dates "GS:09-14 09-16 09-17 09-21 09-22 09-23 MS:09-14 09-15 09-16 09-17 09-21 09-22 09-23 09-24 09-25 09-30 PS:09-16 09-17 09-18 09-21 09-23 09-24 09-25 09-28 09-29" \
  "$(Q "select string_agg(g||':'||ds, ' ' order by g) from (select e.grade_code g, string_agg(to_char(e.assignment_date,'MM-DD'), ' ' order by e.assignment_date) ds from teka_v2_pilot.lesson_edition e join teka_v2_release.edition_approval p on p.edition_id = e.id where p.media_manifest_sha256 = '$NEWMAN' group by 1) x")"
step s3-one-calendar-version 1 "$(Q 'select count(distinct calendar_profile_version_id) from teka_v2_pilot.lesson_edition')"
step s3-attempts-unchanged same "$(cmpjson "$OUT/snap-1.json" "$OUT/snap-3.json" attempts)"

# ---------------------------------------------------------------- 4. pilot-programme extend (switches ON)
: > "$OUT/extend-guard.tsv"
for d in 2026-09-14 2026-09-15 2026-09-16 2026-09-17 2026-09-18 2026-09-21 2026-09-22 2026-09-23 2026-09-24 2026-09-25 2026-09-28 2026-09-29 2026-09-30; do
  lp "$NEW" "s4-guard-$d" pilot-programme extend --last-lesson-date $d --recorded-by "FICTIF operateur 10-A" --reference "FICTIF TD-87 guard probe"
  printf '%s\t%s\t%s\n' "$d" "$(lp_code "s4-guard-$d")" "$(sed -n 's/.*refused: [a-z_]*: \(.*\)$/\1/p' "$OUT/lp-s4-guard-$d.log" | head -1)" >> "$OUT/extend-guard.tsv"
done
step s4-guard-accepts-none 0 "$(grep -vc 'refused:programme_unpublished' "$OUT/extend-guard.tsv")"
X=(--recorded-by "FICTIF operateur 10-A" --reference "FICTIF TD-87 extend after Sept-rest")
lp "$NEW" s4-allow-unpublished pilot-programme extend --last-lesson-date 2026-09-30 "${X[@]}" --allow-unpublished
step s4-allow-unpublished-refused refused:usage "$(lp_code s4-allow-unpublished)"
lp "$NEW" s4-allow-october pilot-programme extend --last-lesson-date 2026-09-30 "${X[@]}" --allow-missing GS:2026-10-01
step s4-allowance-after-0930-refused refused:usage "$(lp_code s4-allow-october)"
lp "$NEW" s4-to-october pilot-programme extend --last-lesson-date 2026-10-01 "${X[@]}"
step s4-extend-to-1001-refused refused:programme_unpublished "$(lp_code s4-to-october)"
lp "$NEW" s4-unchanged pilot-programme extend --last-lesson-date 2026-09-11 --recorded-by "FICTIF operateur 10-A" --reference "FICTIF TD-87"
step s4-same-date-refused refused:programme_unchanged "$(lp_code s4-unchanged)"
# the list is the one the refusal prints (no --allow-missing given), for the enrolled routes of the admitted households
ALLOW=$(refused_list s4-guard-2026-09-30); echo "$ALLOW" > "$OUT/allow-missing-multi.txt"
step s4-refusal-grades "grades GS,MS,PS" "$(grep -o 'grades [A-Z,]*' "$OUT/lp-s4-guard-2026-09-30.log" | head -1)"
step s4-refusal-list-count 14 "$(echo "$ALLOW" | tr ',' '\n' | grep -c .)"
step s4-refusal-list-equals-package "$(package_list PS,MS,GS)" "$ALLOW"
lp "$NEW" s4-stale pilot-programme extend --last-lesson-date 2026-09-30 "${X[@]}" --allow-missing "$ALLOW,MS:2026-09-21"
step s4-stale-pair-refused refused:programme_unpublished "$(lp_code s4-stale)"
lp "$NEW" s4-partial pilot-programme extend --last-lesson-date 2026-09-30 "${X[@]}" --allow-missing "$(echo "$ALLOW" | cut -d, -f2-)"
step s4-missing-pair-refused refused:programme_unpublished "$(lp_code s4-partial)"
# single-grade: one clone per grade, only that grade's single-child household admitted (the others revoked, rehearsal SQL)
stop_app
for g in PS MS GS; do
  C1=teka_test_p09a2_p10a_one_$(echo $g | tr A-Z a-z)
  hid=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["solo"+sys.argv[2]]["hid"])' "$OUT/chromium-state.json" $g 2>/dev/null || echo none)
  TSX "$T09/rig.ts" drop $C1 > /dev/null 2>&1
  "$PSQL" "$DATABASE_ADMIN_URL" -X -q -v ON_ERROR_STOP=1 -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$DB' and pid <> pg_backend_pid()" -c "create database $C1 owner teka_migrator template $DB" \
    -c "revoke all on database $C1 from public" -c "grant connect, temporary on database $C1 to teka_migrator" -c "grant connect on database $C1 to teka_app" > "$OUT/clone-$g.log" 2>&1
  step "s4-one-$g-clone" 0 $?
  "$PSQL" "${DATABASE_ADMIN_URL%/*}/$C1" -X -A -t -q -v ON_ERROR_STOP=1 -c "update teka_v2_release.pilot_household set revoked_at = now() where revoked_at is null and household_id <> '$hid'" \
    -c "update teka_v2_release.pilot_household set revoked_at = null where household_id = '$hid'" >> "$OUT/clone-$g.log" 2>&1
  step "s4-one-$g-admitted" "1 $g" "$("$PSQL" "${DATABASE_ADMIN_URL%/*}/$C1" -X -A -t -q -c "select count(distinct h.household_id)||' '||string_agg(distinct e.grade_code, ',') from teka_v2_release.pilot_household h join teka_v2.child_grade_enrollment e on e.household_id = h.household_id and e.closed_at is null where h.revoked_at is null")"
  CMIG=${MIG%/*}/$C1
  LPMIG=$CMIG lp "$NEW" "s4-one-$g-refusal" pilot-programme extend --last-lesson-date 2026-09-30 "${X[@]}"
  ONE=$(refused_list "s4-one-$g-refusal"); echo "$ONE" > "$OUT/allow-missing-one-$g.txt"
  step "s4-one-$g-refused" refused:programme_unpublished "$(lp_code "s4-one-$g-refusal")"
  step "s4-one-$g-grades" "grades $g" "$(grep -o 'grades [A-Z,]*' "$OUT/lp-s4-one-$g-refusal.log" | head -1)"
  step "s4-one-$g-list-equals-package" "$(package_list $g)" "$ONE"
  LPMIG=$CMIG lp "$NEW" "s4-one-$g-multi-list" pilot-programme extend --last-lesson-date 2026-09-30 "${X[@]}" --allow-missing "$ALLOW"
  step "s4-one-$g-three-grade-list-refused" refused:programme_unpublished "$(lp_code "s4-one-$g-multi-list")"
  LPMIG=$CMIG lp "$NEW" "s4-one-$g-dry" pilot-programme extend --last-lesson-date 2026-09-30 "${X[@]}" --allow-missing "$ONE"
  step "s4-one-$g-dry" dry_run "$(lp_json "s4-one-$g-dry" 'd["status"]' 2>/dev/null || echo none)"
  LPMIG=$CMIG lp "$NEW" "s4-one-$g-extend" pilot-programme extend --last-lesson-date 2026-09-30 "${X[@]}" --allow-missing "$ONE" --execute
  step "s4-one-$g-extended" extended "$(lp_json "s4-one-$g-extend" 'd["status"]' 2>/dev/null || echo none)"
  TSX "$T09/rig.ts" drop $C1 > "$OUT/drop-$C1.json" 2>&1; step "s4-one-$g-clone-dropped" 0 $?
done
start_app "$BUILD_NEW" new-4 || finish
lp "$NEW" s4-dry pilot-programme extend --last-lesson-date 2026-09-30 "${X[@]}" --allow-missing "$ALLOW"
step s4-dry-run dry_run "$(lp_json s4-dry 'd["status"]')"
step s4-dry-published-through 2026-09-23 "$(lp_json s4-dry 'd["publishedThrough"]')"
step s4-dry-switches-on on "$(lp_json s4-dry '"on" if d["switchesOn"]>0 else "off"')"
lp "$NEW" s4-extend pilot-programme extend --last-lesson-date 2026-09-30 "${X[@]}" --allow-missing "$ALLOW" --execute
step s4-extended extended "$(lp_json s4-extend 'd["status"]')"
step s4-previous-row "2026-09-01 2026-09-11 $STARTS_ON" "$(lp_json s4-extend '" ".join([d["previous"]["first_lesson_date"],d["previous"]["last_lesson_date"],d["previous"]["starts_on"]])')"
step s4-programme-row "2026-09-01 2026-09-30 $STARTS_ON" "$(Q "select first_lesson_date||' '||last_lesson_date||' '||starts_on from teka_v2_release.pilot_programme")"
lp "$NEW" s4-verify pilot-programme verify; step s4-verify ok "$(lp_code s4-verify)"
snap 4
step s4-attempts-unchanged same "$(cmpjson "$OUT/snap-1.json" "$OUT/snap-4.json" attempts)"

# ---------------------------------------------------------------- 5. browsers on the 10-A app
pw new chromium; pw new webkit
snap 5
step s5-pilot-editions-unchanged same "$(cmpjson "$OUT/snap-1.json" "$OUT/snap-5.json" pilot-editions)"
# every attempt row written at seed (completed runs, the replays, the MS run stopped in practice) is byte-identical after step 5
step s5-seed-attempt-rows-kept "$(python3 -I -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["attempts"]))' "$OUT/snap-1.json")" \
  "$(python3 -I -c 'import json,sys; a={x["id"]:x for x in json.load(open(sys.argv[1]))["attempts"]}; b={x["id"]:x for x in json.load(open(sys.argv[2]))["attempts"]}; print(sum(1 for i,x in a.items() if b.get(i)==x))' "$OUT/snap-1.json" "$OUT/snap-5.json")"
step s5-attempts-added-by-play "$(python3 -I -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["attempts"]))' "$OUT/snap-1.json") + 10" \
  "$(python3 -I -c 'import json,sys; a=json.load(open(sys.argv[1]))["attempts"]; b=json.load(open(sys.argv[2]))["attempts"]; print("%d + %d" % (len(a), len(b)-len(a)))' "$OUT/snap-1.json" "$OUT/snap-5.json")"

# ---------------------------------------------------------------- 6. rollback to the 91922b75 app on the 0033 database
switches "$NEW" off s6-switches-off
stop_app; start_app "$BUILD_OLD" old-6 || finish
pw closed chromium; pw closed webkit
switches "$OLD" read-only s6-switches-ro; switches "$OLD" on s6-switches-on
pw rollback chromium; pw rollback webkit
lp "$OLD" s6-old-migrate migrate --backup-sha256=$(printf 'FICTIF dump' | shasum -a 256 | cut -c1-64) --expect-final-tag 0032_v2_pilot_programme
step s6-old-migrator-refuses-0033-db refused:target_mismatch "$(lp_code s6-old-migrate)"
lp "$OLD" s6-old-verify pilot-programme verify; step s6-old-programme-verify ok "$(lp_code s6-old-verify)"
step s6-migrations-still-34 34 "$(Q 'select count(*) from drizzle.__drizzle_migrations')"
snap 6
step s6-pilot-editions-unchanged same "$(cmpjson "$OUT/snap-1.json" "$OUT/snap-6.json" pilot-editions)"
finish
