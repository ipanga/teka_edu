#!/bin/bash
# Phase 09-A.2 RELEASE TASK 2: PRODUCTION-PATH rehearsal. Every published package is built by the production package
# builder (scripts/v2/package-builder/cli.ts build-pilot), never by the rehearsal assembler (tools/pilot-packages.ts),
# and published through the real signed operator (v2-release.ts publish --execute) with the audio binding enforced.
# LOCAL ONLY: test cluster, disposable database teka_test_p09a2_rb, app on localhost:4455, synthetic Ed25519 test key.
#
#   bash docs/v2-phase09a1/release/rehearse-builder.sh <abs freeze dir> <abs new out dir> <abs standalone build>
#
#   freeze dir   e.g. …/phase09a1/freeze-final-11 (FREEZE.SHA256SUMS, audio-gate-pilot.json, acceptance-state.json,
#                inputs/pilot-manifest-09a1.json, inputs/source-overrides.txt)
#   build        `docs/v2-phase09a/tools/rig-app.sh build <dest>` of an app commit (src unchanged since e8058ff7)
#   env          BASE_ROOT (reviewed base media root; default the 07-D.1 candidate root), KEEP_DB=1 keeps the database.
# The builder reads the approved documents from the commit of this clean checkout (HEAD); --rev is that commit.
# Steps -> <out>/steps.tsv (expected, actual, PASS/FAIL); receipt <out>/exit (exit=0: every step as expected).
set -uo pipefail; umask 077
FREEZE=${1:?freeze dir}; OUT=${2:?out dir}; BUILD=${3:?standalone build}
[ ! -e "$OUT" ] || { echo "out dir exists" >&2; exit 2; }
[ -f "$BUILD/server.js" ] || { echo "no standalone build at $BUILD" >&2; exit 2; }
for f in FREEZE.SHA256SUMS audio-gate-pilot.json acceptance-state.json SHA256SUMS inputs/pilot-manifest-09a1.json inputs/source-overrides.txt; do
  [ -f "$FREEZE/$f" ] || { echo "freeze lacks $f" >&2; exit 2; }; done
T=$(cd "$(dirname "$0")/tools" && pwd); W=$(cd "$T/../../../.." && pwd)
BASE_ROOT=${BASE_ROOT:-/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/content/media-root-candidates}
DB=teka_test_p09a2_rb; PORT=4455; OP="FICTIF operateur 09-A.2"
NODE=/Users/Apple/.nvm/versions/node/v24.23.0/bin/node
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH PLAYWRIGHT_BROWSERS_PATH=/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/playwright-browsers
LOCK=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/locks/heavy
cd "$W"
[ -z "$(git status --porcelain)" ] || { echo "checkout not clean: the builder refuses (commit first)" >&2; exit 2; }
REV=$(git rev-parse HEAD)
mkdir -p "$OUT/pk"; : > "$OUT/steps.tsv"
until mkdir "$LOCK" 2>/dev/null; do sleep 0.5; done
echo "release rehearse-builder pid=$$ at=$(date -u +%FT%TZ) out=$OUT" > "$LOCK/owner"
APP_PID=
cleanup() { [ -z "$APP_PID" ] || { kill "$APP_PID" 2>/dev/null; wait "$APP_PID" 2>/dev/null; }; chmod -R u+w "$OUT/store" 2>/dev/null; rm -rf "$LOCK"; }
trap cleanup EXIT
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1 || { echo "exit=2 env" > "$OUT/exit"; exit 2; }; set +a
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres"
fails=0
step() { local v=PASS; [ "$2" = "$3" ] || { v=FAIL; fails=$((fails+1)); }; printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$v" "$(date -u +%FT%TZ)" >> "$OUT/steps.tsv"; }
TSX() { "$NODE" node_modules/.bin/tsx "$@"; }
J() { python3 -I -c 'import json,sys; d=json.loads(sys.stdin.read().strip().splitlines()[-1].split("] ",1)[-1]); print(eval(sys.argv[1],{},{"d":d}))' "$1"; }
code_of() { python3 -I -c 'import json,sys
for l in reversed(sys.stdin.read().strip().splitlines()):
    try: d=json.loads(l)
    except Exception: continue
    print("ok" if d.get("ok") else "refused:"+str(d.get("code"))); break
else: print("none")'; }
finish() { TSX "$T/rig.ts" facts $DB > "$OUT/facts-final.json" 2>&1
  [ "${KEEP_DB:-0}" = 1 ] || TSX "$T/rig.ts" drop $DB > "$OUT/drop.json" 2>&1
  echo "exit=$fails fails=$fails steps=$(wc -l < "$OUT/steps.tsv" | tr -d ' ') freeze=$FREEZE rev=$REV at=$(date -u +%FT%TZ)" > "$OUT/exit"; exit $(( fails > 0 ? 1 : 0 )); }

MAN=$FREEZE/inputs/pilot-manifest-09a1.json; OVR=$FREEZE/inputs/source-overrides.txt; BASESRC=$W/docs/v2-phase09a2/release/pilot-base-sources.txt
GATE=$FREEZE/audio-gate-pilot.json; STATE=$FREEZE/acceptance-state.json
# 0. freeze integrity; the frozen gate is the signed input (re-running the gate tool must give the same verdicts)
(cd "$FREEZE" && shasum -a 256 -c FREEZE.SHA256SUMS) > "$OUT/freeze-check.log" 2>&1; step freeze-sums 0 $?
shasum -a 256 "$FREEZE/FREEZE.SHA256SUMS" "$GATE" "$STATE" "$MAN" "$OVR" > "$OUT/inputs.sha256"
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$STATE" --sums "$FREEZE/SHA256SUMS" --manifest "$MAN" --out "$OUT/gate-rerun.json" > "$OUT/gate-rerun.out" 2>&1
step gate-rerun-same-verdicts same "$(python3 -I -c 'import json,sys
a,b=(json.load(open(f)) for f in sys.argv[1:3])
k=lambda g: [(r["lesson"],r["lessonKey"],r["audioEligible"],[(x["ref"],x["sha256"],x["state"]) for x in r["audio"]]) for r in g["results"]]
print("same" if k(a)==k(b) and a["acceptanceStateSha256"]==b["acceptanceStateSha256"] and a["lessonSourceSha256"]==b["lessonSourceSha256"] else "differs")' "$GATE" "$OUT/gate-rerun.json")"
BP() { TSX scripts/v2/package-builder/cli.ts build-pilot --pilot-manifest "$MAN" --sources "$OVR" --sources "$BASESRC" --audio-state "$STATE" --media-root "$BASE_ROOT" "$@"; }

# 1. the production builder: first release of every audio-eligible lesson
BP --rev "$REV" --audio-gate "$GATE" --freeze-sums "$FREEZE/FREEZE.SHA256SUMS" --first-release --out "$OUT/pk/release" > "$OUT/build-release.json" 2>&1
step build-release ok "$(code_of < "$OUT/build-release.json")"; [ -d "$OUT/pk/release" ] || finish
TSX scripts/v2/package-builder/cli.ts verify --package "$OUT/pk/release" > "$OUT/verify-release.json" 2>&1; step verify-release ok "$(code_of < "$OUT/verify-release.json")"
NE=$(J 'd["editions"]' < "$OUT/build-release.json"); EXCL=$(J '" ".join(d["excludedByGate"])' < "$OUT/build-release.json")
step build-selected-eq-gate-eligible "$(python3 -I -c 'import json,sys; print(sum(r["audioEligible"] for r in json.load(open(sys.argv[1]))["results"]))' "$GATE")" "$NE"
# Correction target: the first eligible slot of the earliest date, PS first. Its approved document path and lesson key.
read -r TSLOT TKEY TPATH < <(python3 -I - "$MAN" "$GATE" "$OVR" "$BASESRC" <<'PY'
import json,sys
m=json.load(open(sys.argv[1])); g=json.load(open(sys.argv[2]))
ok={r["lessonKey"] for r in g["results"] if r["audioEligible"]}
src={}
for f in sys.argv[3:5]:
    for l in open(f):
        l=l.strip()
        if l.startswith("--source "): k,v=l.split(" ",1)[1].split("=",1); src[k]=v
s=sorted([s for s in m["slots"] if s["lessonKey"] in ok], key=lambda s:(s["date"],"PS MS GS".split().index(s["grade"])))[0]
print(s["slot"], s["lessonKey"], src[s["slot"]])
PY
)
echo "target $TSLOT $TKEY $TPATH" > "$OUT/target.txt"
# 1b. builder refusals
# --freeze-sums is required on the command line (REVIEW-FINAL-09A2 MINOR 4)
BP --rev "$REV" --audio-gate "$GATE" --first-release --out "$OUT/neg-nosums" > "$OUT/neg-build-no-freeze-sums.json" 2>&1
step neg-build-no-freeze-sums refused:usage "$(code_of < "$OUT/neg-build-no-freeze-sums.json")"
for x in $EXCL; do BP --rev "$REV" --audio-gate "$GATE" --freeze-sums "$FREEZE/FREEZE.SHA256SUMS" --first-release --only "$x" --out "$OUT/neg-only-$x" > "$OUT/neg-build-only-$x.json" 2>&1
  step "neg-build-only-excluded-$x" refused:only_not_eligible "$(code_of < "$OUT/neg-build-only-$x.json")"; done
N=$OUT/neg; mkdir -p "$N"
# A sums file that is not the freeze's (a copy outside the freeze folder): the builder requires gate, state and manifest
# to be listed by the sums file of THEIR folder (freeze_mismatch); the tampered-sums case itself is a unit test.
cp "$FREEZE/FREEZE.SHA256SUMS" "$N/FREEZE.SHA256SUMS"
BP --rev "$REV" --audio-gate "$GATE" --first-release --freeze-sums "$N/FREEZE.SHA256SUMS" --out "$OUT/neg-sums" > "$N/build-foreign-sums.json" 2>&1
step neg-build-sums-not-the-freeze refused:freeze_mismatch "$(code_of < "$N/build-foreign-sums.json")"
# The CURRENT-gate refusal inputs: one audio file of the target REGENERATION_REQUIRED (state re-frozen + gate re-run).
python3 -I - "$STATE" "$MAN" "$TSLOT" "$N" <<'PY' > "$N/regen.json"
import json,sys,hashlib
st,man,slot,n=sys.argv[1:5]
d=json.load(open(st)); m=json.load(open(man))
s=[x for x in m["slots"] if x["slot"]==slot][0]; sha=s["audio"][0]["sha256"]
for f in d["files"]:
    if f["sha256"]==sha: f["state"]="REGENERATION_REQUIRED"; f["reasons"]=["FICTIF rehearsal: injected confirmed defect"]
b=json.dumps(d).encode(); open(n+"/acceptance-state.json","wb").write(b)
open(n+"/SHA256SUMS","w").write(hashlib.sha256(b).hexdigest()+"  acceptance-state.json\n")
print(json.dumps({"slot":slot,"ref":s["audio"][0]["ref"],"sha256":sha}))
PY
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$N/acceptance-state.json" --sums "$N/SHA256SUMS" --manifest "$MAN" --out "$N/gate-regen.json" > "$N/gate-regen.out" 2>&1
step neg-gate-regen-excludes-target 1 $?
# its own freeze folder (state, gate re-run, the unchanged manifest) with its FREEZE.SHA256SUMS
mkdir -p "$N/regen-freeze" && cp "$N/acceptance-state.json" "$N/gate-regen.json" "$N/regen-freeze/" && cp "$MAN" "$N/regen-freeze/pilot-manifest-09a1.json" \
  && (cd "$N/regen-freeze" && shasum -a 256 acceptance-state.json gate-regen.json pilot-manifest-09a1.json > FREEZE.SHA256SUMS)
TSX scripts/v2/package-builder/cli.ts build-pilot --pilot-manifest "$N/regen-freeze/pilot-manifest-09a1.json" --sources "$OVR" --sources "$BASESRC" --audio-state "$N/regen-freeze/acceptance-state.json" --media-root "$BASE_ROOT" \
  --rev "$REV" --audio-gate "$N/regen-freeze/gate-regen.json" --freeze-sums "$N/regen-freeze/FREEZE.SHA256SUMS" --first-release --only "$TSLOT" --out "$OUT/neg-regen" > "$N/build-regen.json" 2>&1
step neg-build-regeneration-required refused:only_not_eligible "$(code_of < "$N/build-regen.json")"
# operator refusals on the BUILDER package (dry runs)
dryneg() { TSX scripts/operator/v2-release.ts publish --operator "$OP" --package "$OUT/pk/release" "$@" > "$N/$label.log" 2>&1
  local r; r=$(sed -n 's/.*refused (\([a-z_]*\)).*/\1/p' "$N/$label.log" | head -1); echo "refused:${r:-none}"; }
label=op-regen; step neg-op-regeneration-required refused:audio_not_eligible "$(dryneg --audio-gate "$N/gate-regen.json" --audio-state "$N/acceptance-state.json")"
label=op-state-mismatch; step neg-op-state-sha-mismatch refused:audio_gate_mismatch "$(dryneg --audio-gate "$GATE" --audio-state "$N/acceptance-state.json")"
cp "$MAN" "$N/manifest-changed.json"; printf ' ' >> "$N/manifest-changed.json"
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$STATE" --sums "$FREEZE/SHA256SUMS" --manifest "$N/manifest-changed.json" --out "$N/gate-x1.json" > "$N/gate-manifest.out" 2>&1
step neg-gate-manifest-sha-mismatch 2 $?
mkdir -p "$N/mc-freeze" && cp "$GATE" "$STATE" "$N/mc-freeze/" && cp "$N/manifest-changed.json" "$N/mc-freeze/pilot-manifest-09a1.json" \
  && (cd "$N/mc-freeze" && shasum -a 256 "$(basename "$GATE")" "$(basename "$STATE")" pilot-manifest-09a1.json > FREEZE.SHA256SUMS)
TSX scripts/v2/package-builder/cli.ts build-pilot --pilot-manifest "$N/mc-freeze/pilot-manifest-09a1.json" --sources "$OVR" --sources "$BASESRC" --audio-state "$N/mc-freeze/$(basename "$STATE")" --media-root "$BASE_ROOT" \
  --rev "$REV" --audio-gate "$N/mc-freeze/$(basename "$GATE")" --freeze-sums "$N/mc-freeze/FREEZE.SHA256SUMS" --first-release --out "$OUT/neg-man" > "$N/build-manifest.json" 2>&1
step neg-build-manifest-sha-mismatch refused:audio_gate_mismatch "$(code_of < "$N/build-manifest.json")"
# flip the first hex digit of every line (0 -> 1, anything else -> 0): a real change whatever the digest
sed -e 's/^0/X/' -e 's/^[1-9a-f]/0/' -e 's/^X/1/' "$FREEZE/SHA256SUMS" > "$N/SHA256SUMS-tampered"
cmp -s "$FREEZE/SHA256SUMS" "$N/SHA256SUMS-tampered" && echo "tamper did not change the sums" >&2
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$STATE" --sums "$N/SHA256SUMS-tampered" --manifest "$MAN" --out "$N/gate-x2.json" > "$N/gate-sums.out" 2>&1
step neg-gate-tampered-sums 2 $?
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$N/absent.json" --sums "$FREEZE/SHA256SUMS" --manifest "$MAN" --out "$N/gate-x3.json" > "$N/gate-nostate.out" 2>&1
step neg-gate-missing-state refused "$([ $? -ne 0 ] && [ ! -e "$N/gate-x3.json" ] && echo refused || echo accepted)"
label=op-no-state-flag; step neg-op-missing-state-flag refused:usage "$(dryneg --audio-gate "$GATE")"
label=op-state-absent; step neg-op-missing-state-file refused:file_unreadable "$(dryneg --audio-gate "$GATE" --audio-state "$N/absent.json")"
label=op-no-gate; step neg-op-missing-gate refused:usage "$(dryneg --audio-state "$STATE")"

# 2. database, programme (starts on the weekday that makes the LAST window date reachable today), store
read -r STARTS GAPS < <(python3 -I - "$MAN" "$(TZ=Africa/Kinshasa date +%F)" "$EXCL" <<'PY'
import json,sys,datetime as dt
m=json.load(open(sys.argv[1])); today=dt.date.fromisoformat(sys.argv[2]); excl=sys.argv[3].split()
dates=sorted({s["date"] for s in m["slots"]})
def wd(a,b):
    n=0; d=a
    while d<=b:
        n+= d.weekday()<5; d+=dt.timedelta(days=1)
    return n
def start_for(k):
    d=today
    while wd(d,today)!=k: d-=dt.timedelta(days=1)
    return d.isoformat()
by={}
for s in excl: by.setdefault(s[:10],[]).append(s[11:])
gaps=[{"date":d,"pilotDay":dates.index(d)+1,"invitedOn":start_for(dates.index(d)+1),"excluded":sorted(g)} for d,g in sorted(by.items())]
print(start_for(len(dates)), json.dumps(gaps,separators=(",",":")))
PY
)
echo "$GAPS" > "$OUT/gaps.json"
TSX "$T/rig.ts" drop $DB > "$OUT/drop-before.json" 2>&1
TSX "$T/rig.ts" create $DB > "$OUT/create.json" 2> "$OUT/create.err"; step db-create 0 $?
TSX "$T/rig.ts" programme $DB "$STARTS" > "$OUT/programme.json" 2>&1; step programme 0 $?
S=$OUT/store; mkdir -p "$S"
inst() { chmod u+w "$S"; TSX scripts/v2/package-builder/cli.ts install --package "$OUT/pk/$1" --store "$S" > "$OUT/install-$1.json" 2>&1; local c; c=$(code_of < "$OUT/install-$1.json"); chmod a-w "$S"; step "install-$1" ok "$c"; }
inst release
MIG=$("$NODE" -e 'const u=new URL(process.argv[1]);u.username="teka_migrator";u.password=process.env.TEKA_DB_MIGRATOR_PASSWORD;u.pathname="/"+process.argv[2];console.log(u.toString())' "${DATABASE_ADMIN_URL%/*}/x" $DB)
KEYS=$OUT/keys; n=0
envelope() { n=$((n+1)); TSX "$T/rig.ts" envelope "$KEYS" "$1-$n" $DB "$2" "$3" "$4" "$5"; }
# operator <label> <package> <gate file> <envelope: gate|absent|other> <expect>
operator() {
  local label=$1 pkg=$OUT/pk/$2 G=$3 mode=$4 want=$5 ST=${6:-$STATE} dry env got
  dry=$(TSX scripts/operator/v2-release.ts publish --operator "$OP" --package "$pkg" --audio-gate "$G" --audio-state "$ST" --media-store "$S" 2>&1)
  echo "$dry" > "$OUT/op-$label.dry.log"
  if ! echo "$dry" | grep -q '"dryRun":true'; then got="refused:$(echo "$dry" | sed -n 's/.*refused (\([a-z_]*\)).*/\1/p' | head -1)"; step "op-$label" "$want" "$got"; return; fi
  local subj man gsha; subj=$(echo "$dry" | J 'd["subjectSha256"]'); man=$(echo "$dry" | J 'd["mediaManifestSha256"]'); gsha=$(echo "$dry" | J 'd["audioGateSha256"]')
  case $mode in gate) ;; absent) gsha=absent;; other) gsha=$(printf 'FICTIF other gate' | shasum -a 256 | cut -c1-64);; esac
  env=$(envelope "$label" publish "$subj" "$man" "$gsha"); echo "$env" > "$OUT/op-$label.envelope.json"
  local A Sg K PIN; A=$(echo "$env" | J 'd["approval"]'); Sg=$(echo "$env" | J 'd["signature"]'); K=$(echo "$env" | J 'd["key"]'); PIN=$(echo "$env" | J 'd["pin"]')
  TEKA_ENV=test NODE_ENV=test TEKA_V2_RELEASE_EXERCISE=local_rehearsal_only DATABASE_MIGRATOR_URL="$MIG" TEKA_V2_APPROVER_KEY_SHA256="$PIN" \
    python3 -I "$T/pty-confirm.py" "publish $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts publish --operator "$OP" --package "$pkg" --audio-gate "$G" --audio-state "$ST" \
      --media-store "$S" --database $DB --execute --approval "$A" --signature "$Sg" --approver-key "$K" > "$OUT/op-$label.log" 2>&1
  if grep -q '"action":"publish"' "$OUT/op-$label.log"; then
    got=$(tr -d '\r' < "$OUT/op-$label.log" | grep '"action":"publish"' | J '"published:%d" % sum(r["status"]=="published" for r in d["results"]) if any(r["status"]=="published" for r in d["results"]) else "unchanged:%d" % len(d["results"])')
  else got="refused:$(tr -d '\r' < "$OUT/op-$label.log" | sed -n 's/.*refused (\([a-z_]*\)).*/\1/p' | head -1)"; fi
  step "op-$label" "$want" "$got"
}
TSX "$T/rig.ts" facts $DB > "$OUT/facts-0.json" 2>&1
# 3. envelope refusals, nothing written
operator old-envelope release "$GATE" absent refused:approval_mismatch
operator other-gate release "$GATE" other refused:approval_mismatch
TSX "$T/rig.ts" facts $DB > "$OUT/facts-1.json" 2>&1
step nothing-written-by-refusals "[]" "$(python3 -I -c 'import json,sys; print(json.dumps(json.load(open(sys.argv[1]))["editions"] or []))' "$OUT/facts-1.json")"
# 4. publication of the builder package, repeat unchanged, ledger
operator release release "$GATE" gate "published:$NE"
operator release-repeat release "$GATE" gate "unchanged:$NE"
TSX scripts/v2/package-builder/cli.ts ledger --package "$OUT/pk/release" --out "$OUT/ledger-1.json" > "$OUT/ledger-1.out" 2>&1; step ledger-1 ok "$(code_of < "$OUT/ledger-1.out")"
# 5. switches on
sdry=$(TSX scripts/operator/v2-release.ts switches --state on --operator "$OP" 2>&1); ssub=$(echo "$sdry" | J 'd["subjectSha256"]')
senv=$(envelope switches activate "$ssub" null absent)
TEKA_ENV=test NODE_ENV=test TEKA_V2_RELEASE_EXERCISE=local_rehearsal_only DATABASE_MIGRATOR_URL="$MIG" TEKA_V2_APPROVER_KEY_SHA256="$(echo "$senv" | J 'd["pin"]')" \
  python3 -I "$T/pty-confirm.py" "switches $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts switches --state on --operator "$OP" --database $DB --execute \
    --approval "$(echo "$senv" | J 'd["approval"]')" --signature "$(echo "$senv" | J 'd["signature"]')" --approver-key "$(echo "$senv" | J 'd["key"]')" > "$OUT/op-switches.log" 2>&1
step switches-on 1 "$(grep -c '"state":"on"' "$OUT/op-switches.log")"
TSX "$T/rig.ts" facts $DB > "$OUT/facts-2.json" 2>&1
step published-editions "$NE" "$(python3 -I -c 'import json,sys; f=json.load(open(sys.argv[1])); print(len(f["editions"] or []))' "$OUT/facts-2.json")"
step published-events-name-gate "$NE" "$(python3 -I -c 'import json,sys; f=json.load(open(sys.argv[1])); g=sys.argv[2]; print(sum(any(x["kind"]=="published" and ("audio-gate:"+g) in (x["reason"] or "") for x in (e["events"] or [])) for e in (f["editions"] or [])))' "$OUT/facts-2.json" "$(shasum -a 256 "$GATE" | cut -c1-64)")"
step excluded-keys-absent none "$(python3 -I - "$OUT/facts-2.json" "$MAN" "$EXCL" <<'PY'
import json,sys
f=json.load(open(sys.argv[1])); m=json.load(open(sys.argv[2])); ex=set(sys.argv[3].split())
keys={s["lessonKey"] for s in m["slots"] if s["slot"] in ex}
hit=[e["key"] for e in (f["editions"] or []) if e["key"] in keys]
print("none" if not hit else json.dumps(hit)[:200])
PY
)"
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
pw() { RIG_BASE=http://localhost:$PORT RIG_OUT="$OUT" RIG_PHASE=$1 RIG_PROJECT=$2 RIG_TARGET_KEY="$TKEY" RIG_GAPS="$GAPS" RIG_MIGRATOR_URL="$MIG" RIG_ADMIN_URL="$ADMIN_DB" MAILPIT_API=http://127.0.0.1:8029 \
  "$NODE" node_modules/@playwright/test/cli.js test -c "$T/browser/playwright.config.ts" --project "$2" > "$OUT/pw-$1-$2.log" 2>&1; step "pw-$1-$2" 0 $?; }
# 6. browsers, first release
pw before chromium; pw before webkit
# 7. content-only correction of the target, BUILT BY THE BUILDER from a commit holding the revised document (a local commit
#    object, never on a branch, never pushed), a derived pilot manifest (target document sha256) and the gate re-run on it.
C=$OUT/corr; mkdir -p "$C"
git show "$REV:$TPATH" | python3 -I -c 'import json,sys
d=json.load(sys.stdin); L=(d["fixture"]["lesson"] if isinstance(d.get("fixture"),dict) else d["lesson"])
add=" Révision de répétition (FICTIVE)."; t=L["parentSummaryFr"]; L["parentSummaryFr"]=(t+add) if len(t)+len(add)<=400 else t[:400-len(add)].rstrip()+add
sys.stdout.write(json.dumps(d,ensure_ascii=False,indent=1)+"\n")' > "$C/revised.json"
blob=$(git hash-object -w "$C/revised.json")
GIT_INDEX_FILE=$C/index git read-tree "$REV" && GIT_INDEX_FILE=$C/index git update-index --cacheinfo "100644,$blob,$TPATH" && tree=$(GIT_INDEX_FILE=$C/index git write-tree)
CREV=$(git commit-tree "$tree" -p "$REV" -m "FICTIF 09-A.2 rehearsal: content-only correction of $TSLOT (local object, never on a branch)")
echo "$CREV" > "$C/commit.txt"; rm -f "$C/index"
python3 -I - "$MAN" "$TSLOT" "$C/revised.json" "$C/pilot-manifest-09a1.json" <<'PY'
import json,sys,hashlib
m=json.load(open(sys.argv[1])); h=hashlib.sha256(open(sys.argv[3],"rb").read()).hexdigest()
for s in m["slots"]:
    if s["slot"]==sys.argv[2]: s["intended"]["contentSha256"]=h; s["intended"]["note"]="FICTIF rehearsal correction"
open(sys.argv[4],"w").write(json.dumps(m,ensure_ascii=False,indent=1)+"\n")
PY
# The new freeze's acceptance state: the same per-file verdicts (no audio byte changed), bound to the derived manifest
# (inputs.pilotManifestSha256; in the real path the state builder is re-run on the new manifest), with its own SHA256SUMS.
python3 -I - "$STATE" "$C/pilot-manifest-09a1.json" "$C" <<'PY'
import json,sys,hashlib
d=json.load(open(sys.argv[1])); d["inputs"]["pilotManifestSha256"]=hashlib.sha256(open(sys.argv[2],"rb").read()).hexdigest()
d["inputs"]["note09a2"]="FICTIF rehearsal: state re-bound to the correction manifest, verdicts unchanged"
b=json.dumps(d,ensure_ascii=False).encode(); open(sys.argv[3]+"/acceptance-state.json","wb").write(b)
open(sys.argv[3]+"/SHA256SUMS","w").write(hashlib.sha256(b).hexdigest()+"  acceptance-state.json\n")
PY
python3 -I scripts/v2/release-candidate/audio_acceptance_gate.py --state "$C/acceptance-state.json" --sums "$C/SHA256SUMS" --manifest "$C/pilot-manifest-09a1.json" --out "$C/gate.json" > "$C/gate.out" 2>&1
step corr-gate "0or1" "$(r=$?; [ $r -le 1 ] && echo 0or1 || echo $r)"
step corr-gate-target-eligible True "$(python3 -I -c 'import json,sys; print([r["audioEligible"] for r in json.load(open(sys.argv[1]))["results"] if r["lessonKey"]==sys.argv[2]][0])' "$C/gate.json" "$TKEY" 2>&1)"
(cd "$C" && shasum -a 256 acceptance-state.json gate.json pilot-manifest-09a1.json > FREEZE.SHA256SUMS)
TSX scripts/v2/package-builder/cli.ts build-pilot --pilot-manifest "$C/pilot-manifest-09a1.json" --sources "$OVR" --sources "$BASESRC" --audio-state "$C/acceptance-state.json" --media-root "$BASE_ROOT" \
  --rev "$CREV" --audio-gate "$C/gate.json" --freeze-sums "$C/FREEZE.SHA256SUMS" --prior-store "$S" --ledger "$OUT/ledger-1.json" --only "$TSLOT" --out "$OUT/pk/correction" > "$OUT/build-correction.json" 2>&1
step build-correction ok "$(code_of < "$OUT/build-correction.json")"
step build-correction-is-v2 "1/1" "$(J '"%d/%d" % (d["editions"], d["corrections"])' < "$OUT/build-correction.json")"
inst correction
operator correction correction "$C/gate.json" gate published:1 "$C/acceptance-state.json"
TSX scripts/v2/package-builder/cli.ts ledger --package "$OUT/pk/correction" --ledger "$OUT/ledger-1.json" --out "$OUT/ledger-2.json" > "$OUT/ledger-2.out" 2>&1; step ledger-2 ok "$(code_of < "$OUT/ledger-2.out")"
pw after chromium; pw after webkit
# 8. rollback = the approved @1 document built again by the builder (new version @3); refused under a CURRENT gate where
#    its audio is REGENERATION_REQUIRED, published under the real gate.
BP --rev "$REV" --audio-gate "$GATE" --freeze-sums "$FREEZE/FREEZE.SHA256SUMS" --prior-store "$S" --ledger "$OUT/ledger-2.json" --only "$TSLOT" --out "$OUT/pk/rollback" > "$OUT/build-rollback.json" 2>&1
step build-rollback ok "$(code_of < "$OUT/build-rollback.json")"
inst rollback
label=op-rollback-current-gate; step op-rollback-under-regen-gate refused:audio_not_eligible "$(dryneg_pkg() { TSX scripts/operator/v2-release.ts publish --operator "$OP" --package "$OUT/pk/rollback" --audio-gate "$N/gate-regen.json" --audio-state "$N/acceptance-state.json" > "$N/$label.log" 2>&1; sed -n 's/.*refused (\([a-z_]*\)).*/\1/p' "$N/$label.log" | head -1; }; echo "refused:$(dryneg_pkg)")"
operator rollback rollback "$GATE" gate published:1
TSX "$T/rig.ts" facts $DB > "$OUT/facts-3.json" 2>&1
step target-versions "1 2 3" "$(python3 -I - "$OUT/facts-3.json" "$TKEY" <<'PY'
import json,sys
f=json.load(open(sys.argv[1])); k=sys.argv[2]
print(" ".join(str(e["version"]) for e in sorted((f["editions"] or []), key=lambda e: e["version"]) if e["key"]==k))
PY
)"
pw rollback chromium; pw rollback webkit
# 9. excluded lessons: households whose pilot day is each excluded date (Chromium, WebKit)
pw gaps chromium; pw gaps webkit
finish
