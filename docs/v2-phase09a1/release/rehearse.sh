#!/bin/bash
# Phase 09-A.2 RELEASE stream: GATED rehearsal of the pilot release on the LOCAL test cluster (never production; synthetic
# test key; disposable database teka_test_p09a2_rh; app on 127.0.0.1:4455). One command per frozen candidate:
#
#   bash docs/v2-phase09a1/release/rehearse.sh <abs freeze dir> <abs new out dir> <abs standalone build>
#
#   freeze dir  e.g. …/phase09a1/freeze-final-2 or …/freeze-final-3 (acceptance-state.json, SHA256SUMS,
#               inputs/pilot-manifest-09a1.json); build = `docs/v2-phase09a/tools/rig-app.sh build <dest>` of this HEAD.
# Steps (each recorded in <out>/steps.tsv with expected vs actual; receipt <out>/exit):
#   1 audio gate (audio_acceptance_gate.py) -> gate.json            2 packages (tools/pilot-packages.ts) -> pk/
#   3 DB create + store install                                      4 operator publish refusals (old envelope without
#     audioGateSha256, envelope naming another gate, a NOT eligible lesson) — nothing written
#   5 publish of every eligible lesson through the REAL operator CLI (--execute, typed confirmation through a pty)
#   6 switches on (signed)   7 Playwright Chromium + WebKit, phase before   8 content-only correction of the target @2
#   9 Playwright phase after   10 rollback to the target's replaced audio: refused (CURRENT gate)   11 rollback @3 = @1
#   12 Playwright phase rollback   13 facts, app stop, DB drop (KEEP_DB=1 keeps it)
# Takes the heavy lock (phase09a1/locks/heavy). Exit 0 = every step as expected.
set -uo pipefail; umask 077
FREEZE=${1:?freeze dir}; OUT=${2:?out dir}; BUILD=${3:?standalone build}
[ ! -e "$OUT" ] || { echo "out dir exists" >&2; exit 2; }
[ -f "$BUILD/server.js" ] || { echo "no standalone build at $BUILD" >&2; exit 2; }
for f in acceptance-state.json SHA256SUMS inputs/pilot-manifest-09a1.json; do [ -f "$FREEZE/$f" ] || { echo "freeze lacks $f" >&2; exit 2; }; done
T=$(cd "$(dirname "$0")/tools" && pwd); W=$(cd "$T/../../../.." && pwd)
DB=teka_test_p09a2_rh; PORT=4455; OP="FICTIF operateur 09-A.2"
NODE=/Users/Apple/.nvm/versions/node/v24.23.0/bin/node
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH PLAYWRIGHT_BROWSERS_PATH=/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/playwright-browsers
LOCK=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/locks/heavy
mkdir -p "$OUT"; : > "$OUT/steps.tsv"
until mkdir "$LOCK" 2>/dev/null; do sleep 0.5; done
echo "release rehearse pid=$$ at=$(date -u +%FT%TZ) out=$OUT" > "$LOCK/owner"
APP_PID=
cleanup() { [ -z "$APP_PID" ] || { kill "$APP_PID" 2>/dev/null; wait "$APP_PID" 2>/dev/null; }; chmod -R u+w "$OUT/store" 2>/dev/null; rm -rf "$LOCK"; }
trap cleanup EXIT
cd "$W"
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1 || { echo "exit=2 env" > "$OUT/exit"; exit 2; }; set +a
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres"
fails=0
# step <name> <expected> <actual> : records and counts
step() { local v=PASS; [ "$2" = "$3" ] || { v=FAIL; fails=$((fails+1)); }; printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$v" "$(date -u +%FT%TZ)" >> "$OUT/steps.tsv"; }
TSX() { "$NODE" node_modules/.bin/tsx "$@"; }
J() { python3 -I -c 'import json,sys; d=json.loads(sys.stdin.read().strip().splitlines()[-1].split("] ",1)[-1]); print(eval(sys.argv[1],{},{"d":d}))' "$1"; }
finish() { "$NODE" node_modules/.bin/tsx "$T/rig.ts" facts $DB > "$OUT/facts-final.json" 2>&1
  [ "${KEEP_DB:-0}" = 1 ] || TSX "$T/rig.ts" drop $DB > "$OUT/drop.json" 2>&1
  echo "exit=$fails fails=$fails steps=$(wc -l < "$OUT/steps.tsv" | tr -d ' ') freeze=$FREEZE head=$(git rev-parse --short HEAD) at=$(date -u +%FT%TZ)" > "$OUT/exit"; exit $(( fails > 0 ? 1 : 0 )); }

# 0. the freeze folder is exactly what FREEZE.SHA256SUMS lists (bound by digest in the receipt)
if [ -f "$FREEZE/FREEZE.SHA256SUMS" ]; then (cd "$FREEZE" && shasum -a 256 -c FREEZE.SHA256SUMS) > "$OUT/freeze-check.log" 2>&1; step freeze-sums 0 $?
  shasum -a 256 "$FREEZE/FREEZE.SHA256SUMS" > "$OUT/freeze-sums.sha256"; else step freeze-sums present absent; fi
# 1. gate (exit 0 = all eligible, 1 = some excluded: both fine; 2 = refused input)
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$FREEZE/acceptance-state.json" --sums "$FREEZE/SHA256SUMS" \
  --manifest "$FREEZE/inputs/pilot-manifest-09a1.json" --out "$OUT/gate.json" > "$OUT/gate.out" 2>&1; rc=$?
step gate "0or1" "$([ $rc -le 1 ] && echo 0or1 || echo $rc)"; [ $rc -le 1 ] || finish
GATE=$OUT/gate.json; STATE=$FREEZE/acceptance-state.json
# 2. packages
TSX "$T/pilot-packages.ts" --freeze "$FREEZE" --gate "$GATE" --out "$OUT/pk" > "$OUT/packages.out" 2>&1; step packages 0 $?
[ -f "$OUT/pk/plan.json" ] || finish
# 2b. refusal tests on derived copies of the inputs (never the freeze itself), under $OUT/neg
N=$OUT/neg; mkdir -p "$N"
# (a) one audio file of an eligible lesson REGENERATION_REQUIRED (state re-frozen with its own SHA256SUMS)
python3 -I - "$STATE" "$OUT/pk/plan.json" "$FREEZE/inputs/pilot-manifest-09a1.json" "$N" <<'PY' > "$N/regen.json"
import json,sys,hashlib
st,plan,man,n=sys.argv[1:5]
d=json.load(open(st)); p=json.load(open(plan)); m=json.load(open(man))
slot=[s for s in m["slots"] if s["slot"]==p["eligibleSlots"][0]][0]; sha=slot["audio"][0]["sha256"]
for f in d["files"]:
    if f["sha256"]==sha: f["state"]="REGENERATION_REQUIRED"; f["reasons"]=["FICTIF rehearsal: injected confirmed defect"]
b=json.dumps(d).encode(); open(n+"/acceptance-state.json","wb").write(b)
open(n+"/SHA256SUMS","w").write(hashlib.sha256(b).hexdigest()+"  acceptance-state.json\n")
print(json.dumps({"slot":slot["slot"],"ref":slot["audio"][0]["ref"],"sha256":sha}))
PY
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$N/acceptance-state.json" --sums "$N/SHA256SUMS" --manifest "$FREEZE/inputs/pilot-manifest-09a1.json" --out "$N/gate-regen.json" > "$N/gate-regen.out" 2>&1
step neg-gate-regen-excludes-lesson 1 $?
dryneg() { TSX scripts/operator/v2-release.ts publish --operator "$OP" --package "$OUT/pk/eligible" "$@" > "$N/$label.log" 2>&1
  local r; r=$(sed -n 's/.*refused (\([a-z_]*\)).*/\1/p' "$N/$label.log" | head -1); echo "refused:${r:-none}"; }
label=op-regen-state; step neg-op-regeneration-required refused:audio_not_eligible "$(dryneg --audio-gate "$N/gate-regen.json" --audio-state "$N/acceptance-state.json")"
# (b) the gate with a state that is not the one it names (state sha mismatch)
label=op-state-mismatch; step neg-op-state-sha-mismatch refused:audio_gate_mismatch "$(dryneg --audio-gate "$GATE" --audio-state "$N/acceptance-state.json")"
# (c) manifest sha mismatch: the state was built from another manifest (one byte appended)
cp "$FREEZE/inputs/pilot-manifest-09a1.json" "$N/manifest-changed.json"; printf ' ' >> "$N/manifest-changed.json"
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$STATE" --sums "$FREEZE/SHA256SUMS" --manifest "$N/manifest-changed.json" --out "$N/gate-x1.json" > "$N/gate-manifest.out" 2>&1
step neg-gate-manifest-sha-mismatch 2 $?
# (d) tampered SHA256SUMS
# flip the first hex digit of every line (0 -> 1, anything else -> 0): a real change whatever the digest
sed -e 's/^0/X/' -e 's/^[1-9a-f]/0/' -e 's/^X/1/' "$FREEZE/SHA256SUMS" > "$N/SHA256SUMS-tampered"
cmp -s "$FREEZE/SHA256SUMS" "$N/SHA256SUMS-tampered" && echo "tamper did not change the sums" >&2
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$STATE" --sums "$N/SHA256SUMS-tampered" --manifest "$FREEZE/inputs/pilot-manifest-09a1.json" --out "$N/gate-x2.json" > "$N/gate-sums.out" 2>&1
step neg-gate-tampered-sums 2 $?
cp "$FREEZE/FREEZE.SHA256SUMS" "$N/FREEZE.SHA256SUMS-tampered" 2>/dev/null && sed -i '' -e '1s/^0/X/' -e '1s/^[1-9a-f]/0/' -e '1s/^X/1/' "$N/FREEZE.SHA256SUMS-tampered" && \
  { (cd "$FREEZE" && shasum -a 256 -c "$N/FREEZE.SHA256SUMS-tampered") > "$N/freeze-tampered.log" 2>&1; step neg-freeze-tampered-sums 1 $?; }
# (e) missing state: gate tool (no file) and operator (flag absent / file absent)
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$N/absent.json" --sums "$FREEZE/SHA256SUMS" --manifest "$FREEZE/inputs/pilot-manifest-09a1.json" --out "$N/gate-x3.json" > "$N/gate-nostate.out" 2>&1
step neg-gate-missing-state refused "$([ $? -ne 0 ] && [ ! -e "$N/gate-x3.json" ] && echo refused || echo accepted)"
label=op-no-state-flag; step neg-op-missing-state-flag refused:usage "$(dryneg --audio-gate "$GATE")"
label=op-state-absent; step neg-op-missing-state-file refused:file_unreadable "$(dryneg --audio-gate "$GATE" --audio-state "$N/absent.json")"
label=op-no-gate; step neg-op-missing-gate refused:usage "$(dryneg --audio-state "$STATE")"
TARGET_KEY=$(python3 -I -c 'import json,sys; p=json.load(open(sys.argv[1])); print([x for x in p["packages"] if x["name"]=="correction"][0]["editions"][0].split("@")[0])' "$OUT/pk/plan.json")
# 3. database + store (every package installed: a refusal must come from the audio binding, never from the store)
TSX "$T/rig.ts" drop $DB > "$OUT/drop-before.json" 2>&1
TSX "$T/rig.ts" create $DB > "$OUT/create.json" 2> "$OUT/create.err"; step db-create 0 $?
TSX "$T/rig.ts" programme $DB "$(TZ=Africa/Kinshasa date +%F)" > "$OUT/programme.json" 2>&1; step programme 0 $?
S=$OUT/store; mkdir -p "$S"
for p in "$OUT"/pk/*/; do TSX "$T/rig.ts" install "$S" "${p%/}" >> "$OUT/install.jsonl" 2>&1 || step "install-$(basename "$p")" 0 1; done
chmod a-w "$S"
MIG=$("$NODE" -e 'const u=new URL(process.argv[1]);u.username="teka_migrator";u.password=process.env.TEKA_DB_MIGRATOR_PASSWORD;u.pathname="/"+process.argv[2];console.log(u.toString())' "${DATABASE_ADMIN_URL%/*}/x" $DB)
KEYS=$OUT/keys; n=0
envelope() { n=$((n+1)); TSX "$T/rig.ts" envelope "$KEYS" "$1-$n" $DB "$2" "$3" "$4" "$5"; }
# operator <label> <package> <envelope gate: gate|absent|other> <expect: published:N|unchanged:N|refused:code>
operator() {
  local label=$1 pkg=$OUT/pk/$2 mode=$3 want=$4 dry env got
  dry=$(TSX scripts/operator/v2-release.ts publish --operator "$OP" --package "$pkg" --audio-gate "$GATE" --audio-state "$STATE" --media-store "$S" 2>&1)
  echo "$dry" > "$OUT/op-$label.dry.log"
  if ! echo "$dry" | grep -q '"dryRun":true'; then got="refused:$(echo "$dry" | sed -n 's/.*refused (\([a-z_]*\)).*/\1/p' | head -1)"; step "op-$label" "$want" "$got"; return; fi
  local subj man gsha; subj=$(echo "$dry" | J 'd["subjectSha256"]'); man=$(echo "$dry" | J 'd["mediaManifestSha256"]'); gsha=$(echo "$dry" | J 'd["audioGateSha256"]')
  case $mode in gate) ;; absent) gsha=absent;; other) gsha=$(printf 'FICTIF other gate' | shasum -a 256 | cut -c1-64);; esac
  env=$(envelope "$label" publish "$subj" "$man" "$gsha"); echo "$env" > "$OUT/op-$label.envelope.json"
  local A Sg K PIN; A=$(echo "$env" | J 'd["approval"]'); Sg=$(echo "$env" | J 'd["signature"]'); K=$(echo "$env" | J 'd["key"]'); PIN=$(echo "$env" | J 'd["pin"]')
  # The real CLI; its typed confirmation goes through a pseudo-terminal (script), as an operator would type it.
  TEKA_ENV=test NODE_ENV=test TEKA_V2_RELEASE_EXERCISE=local_rehearsal_only DATABASE_MIGRATOR_URL="$MIG" TEKA_V2_APPROVER_KEY_SHA256="$PIN" \
    python3 -I "$T/pty-confirm.py" "publish $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts publish --operator "$OP" --package "$pkg" --audio-gate "$GATE" --audio-state "$STATE" \
      --media-store "$S" --database $DB --execute --approval "$A" --signature "$Sg" --approver-key "$K" > "$OUT/op-$label.log" 2>&1
  if grep -q '"action":"publish"' "$OUT/op-$label.log"; then
    got=$(tr -d '\r' < "$OUT/op-$label.log" | grep '"action":"publish"' | J '"published:%d" % sum(r["status"]=="published" for r in d["results"]) if any(r["status"]=="published" for r in d["results"]) else "unchanged:%d" % len(d["results"])')
  else got="refused:$(tr -d '\r' < "$OUT/op-$label.log" | sed -n 's/.*refused (\([a-z_]*\)).*/\1/p' | head -1)"; fi
  step "op-$label" "$want" "$got"
}
NE=$(python3 -I -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["eligibleSlots"]))' "$OUT/pk/plan.json")
TSX "$T/rig.ts" facts $DB > "$OUT/facts-0.json" 2>&1
# 4. refusals (nothing may be written)
operator old-envelope eligible absent refused:approval_mismatch
operator other-gate eligible other refused:approval_mismatch
[ -d "$OUT/pk/excluded" ] && operator excluded excluded gate refused:audio_not_eligible
TSX "$T/rig.ts" facts $DB > "$OUT/facts-1.json" 2>&1
step nothing-written-by-refusals "[]" "$(python3 -I -c 'import json,sys; print(json.dumps(json.load(open(sys.argv[1]))["editions"] or []))' "$OUT/facts-1.json")"
# 5. eligible lessons, then a repeat (unchanged)
operator eligible eligible gate "published:$NE"
operator eligible-repeat eligible gate "unchanged:$NE"
# 6. switches on through the CLI with a signed activate envelope
sdry=$(TSX scripts/operator/v2-release.ts switches --state on --operator "$OP" 2>&1); ssub=$(echo "$sdry" | J 'd["subjectSha256"]')
senv=$(envelope switches activate "$ssub" null absent)
TEKA_ENV=test NODE_ENV=test TEKA_V2_RELEASE_EXERCISE=local_rehearsal_only DATABASE_MIGRATOR_URL="$MIG" TEKA_V2_APPROVER_KEY_SHA256="$(echo "$senv" | J 'd["pin"]')" \
  python3 -I "$T/pty-confirm.py" "switches $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts switches --state on --operator "$OP" --database $DB --execute \
    --approval "$(echo "$senv" | J 'd["approval"]')" --signature "$(echo "$senv" | J 'd["signature"]')" --approver-key "$(echo "$senv" | J 'd["key"]')" > "$OUT/op-switches.log" 2>&1
step switches-on 1 "$(grep -c '"state":"on"' "$OUT/op-switches.log")"
TSX "$T/rig.ts" facts $DB > "$OUT/facts-2.json" 2>&1
# app
envfile=$(mktemp "$OUT/env.XXXXXX")
python3 - "/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/app-env.json" "$envfile" "$PORT" "$DB" "$S" <<'PY'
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
! /usr/sbin/lsof -nP -iTCP:$PORT -sTCP:LISTEN -t >/dev/null || { step app-port free busy; finish; }
( set -a; source "$envfile"; rm -f "$envfile"; cd "$BUILD"; PATH=/usr/bin:/bin exec "$NODE" server.js ) >> "$OUT/app.log" 2>&1 &
APP_PID=$!
ready=no; for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:$PORT/api/health/ready)" = 200 ] && { ready=yes; break; }; sleep 0.5; done
step app-ready yes $ready; [ $ready = yes ] || finish
ADMIN_DB=${DATABASE_ADMIN_URL%/*}/$DB
pw() { RIG_BASE=http://localhost:$PORT RIG_OUT="$OUT" RIG_PHASE=$1 RIG_PROJECT=$2 RIG_TARGET_KEY="$TARGET_KEY" RIG_MIGRATOR_URL="$MIG" RIG_ADMIN_URL="$ADMIN_DB" MAILPIT_API=http://127.0.0.1:8029 \
  "$NODE" node_modules/@playwright/test/cli.js test -c "$T/browser/playwright.config.ts" --project "$2" > "$OUT/pw-$1-$2.log" 2>&1; step "pw-$1-$2" 0 $?; }
# 7. browsers, before the correction
pw before chromium; pw before webkit
# 8-9. content-only correction of the target, browsers again
operator correction correction gate published:1
pw after chromium; pw after webkit
# 10-12. rollback: to the replaced audio (refused: not in the CURRENT gate), then to the @1 content (published)
[ -d "$OUT/pk/rollback-bad" ] && operator rollback-bad rollback-bad gate refused:audio_not_eligible
operator rollback rollback gate published:1
pw rollback chromium; pw rollback webkit
finish
