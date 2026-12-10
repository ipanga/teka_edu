#!/bin/bash
# Phase 08.3 release stream (tasks 2 + 4): package-builder DRY RUN of the corrected editions: the 93 lessons of the 08.2
# r3 binding (225 regenerated narrations) and edition 3 of the 2026-09-03 GS baseline (pilot.gs.les-coquillages-d-oka).
# Adapted from docs/v2-phase08.2/tools/dryrun-builder-082.sh: same base state (five first releases + September edition-2
# correction), candidate sources only through a local unpushed commit object (refs/p083release/candidates), append-only
# candidate media roots (hard-linked, TD-52/M1 guarded). Disposable store under <run>/w. Nothing published.
# usage: build-candidates.sh <new run dir>   (nohup; receipt <run>/exit; takes the heavy lock)
set -u
RUN=${1:?run dir}; [ ! -e "$RUN" ] || { echo "run dir exists" >&2; exit 2; }
L=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/locks/heavy
until mkdir $L 2>/dev/null; do sleep 60; done; echo "release-build $$ $(date -u +%FT%TZ)" > $L/owner
trap 'rm -f $L/owner; rmdir $L' EXIT; trap 'exit 9' INT TERM
mkdir -p "$RUN/logs" "$RUN/w"
cd /Users/Apple/.codex/worktrees/teka-v2-p083-release/teka_edu
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
BIND=${P083_BIND:-$EV/phase082/speech/regen-combined-r3/bind}   # r5: make-r5-candidates.py output (adopted versions preferred)
PILOT_ADD=$EV/phase083/release/pilot-e3/media-add-september-pilot.json
E3=docs/v2-phase08.3/pilot-edition/gs-les-coquillages-d-oka-edition-3.json
REV=$(git rev-parse HEAD); { echo "$REV"; echo "bind $BIND"; git status --short; } > "$RUN/head.txt"
root() { case $1 in september) echo $EV/v2-september-2026/media-root;; october) echo $EV/v2-october-2026/media-root-v1;;
  november) echo $EV/v2-november-2026/media-root-v5;; december) echo $EV/phase07c/content/dec-media-root-r4;;
  january) echo $EV/v2-january-2027/media-root-v2;; esac; }
MONTHS="september october november december january"
W=$RUN/w; S=$W/store; mkdir -p "$S"
for m in $MONTHS; do
  adds="$BIND/$m/media-add.json"; [ $m = september ] && adds="$adds $PILOT_ADD"
  python3 -I docs/v2-phase08.3/tools/append-media-root-linked.py "$(root $m)" "$W/root-$m" $adds > "$RUN/logs/root-$m.json" || { echo "root $m failed" > "$RUN/exit"; exit 3; }
done
idx=$(mktemp "$W/index.XXXXXX"); rm -f "$idx"; GIT_INDEX_FILE=$idx git read-tree "$REV"; n=0
for m in $MONTHS; do for f in $(cd "$BIND/$m" && find content -name "*.json"); do
  blob=$(git hash-object -w "$BIND/$m/$f"); GIT_INDEX_FILE=$idx git update-index --add --cacheinfo 100644,"$blob","$f"; n=$((n+1)); done; done
blob=$(git hash-object -w "$E3"); GIT_INDEX_FILE=$idx git update-index --add --cacheinfo 100644,"$blob",content/v2/pilot/gs-les-coquillages-d-oka-edition-3.json; n=$((n+1))
tree=$(GIT_INDEX_FILE=$idx git write-tree); rm -f "$idx"
C=$(git commit-tree "$tree" -p "$REV" -m "p083 release DRY RUN ONLY (never merge, never push): $n lesson files (r3 binding + 09-03 GS edition 3), built_unapproved")
git update-ref refs/p083release/candidates "$C"
printf 'base %s\nC %s\nfiles %s\n' "$REV" "$C" "$n" > "$RUN/commits.txt"; git diff --stat "$REV" "$C" > "$RUN/diff-C.txt"
B() { ../node_modules/.bin/tsx scripts/v2/package-builder/cli.ts "$@"; }
st() { local n=$1 want=$2 code=$3; shift 3; "$@" > "$RUN/logs/$n.out" 2> "$RUN/logs/$n.err"; local rc=$?
  local got=$(python3 -I -c 'import json,sys
try: print(json.loads(open(sys.argv[1]).read().strip().splitlines()[-1])["code"])
except Exception: print("-")' "$RUN/logs/$n.err")
  local v=PASS; { [ "$rc" = "$want" ] && { [ "$got" = "$code" ] || { [ "$code" = ANY ] && [ "$got" != - ]; }; }; } || v=FAIL
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$n" "$want" "$rc" "$code" "$got" "$v" >> "$RUN/steps.tsv"; }
L0=$W/ledger-0.json; first=1
for m in $MONTHS; do
  lg=(); [ $first = 1 ] || lg=(--ledger $L0)
  st base-build-$m 0 - B build --month $m --rev $REV --media-root $(root $m) --out $W/base-$m --first-release
  st base-install-$m 0 - B install --package $W/base-$m --store $S
  st base-ledger-$m 0 - B ledger --package $W/base-$m ${lg[@]+"${lg[@]}"} --out $W/ledger-$m.json
  first=0; L0=$W/ledger-$m.json
  if [ $m = september ]; then
    st base-build-september-b2 0 - B build --month september --rev $REV --media-root $(root september) --out $W/base-september-b2 --ledger $L0 --prior-store $S --baseline-edition 2
    st base-install-september-b2 0 - B install --package $W/base-september-b2 --store $S
    st base-ledger-september-b2 0 - B ledger --package $W/base-september-b2 --ledger $L0 --out $W/ledger-september-b2.json
    L0=$W/ledger-september-b2.json
  fi
done
L=$L0
# 09-03 GS edition 3 (explicit declaration; refused without the candidate media; then accepted)
K=pilot.gs.les-coquillages-d-oka
st cand-e3-refused-without-candidate-media 1 ANY B build --month september --rev $C --media-root $(root september) --out $W/x-e3-1 --ledger $L --prior-store $S --baseline-edition 3 --baseline-key $K
st cand-e3-build 0 - B build --month september --rev $C --media-root $W/root-september --out $W/cand-e3 --ledger $L --prior-store $S --baseline-edition 3 --baseline-key $K
st cand-e3-verify 0 - B verify --package $W/cand-e3 --ledger $L
st cand-e3-install 0 - B install --package $W/cand-e3 --store $S
st cand-e3-ledger 0 - B ledger --package $W/cand-e3 --ledger $L --out $W/ledger-cand-e3.json
L=$W/ledger-cand-e3.json
for m in $MONTHS; do
  st cand-$m-refused-without-candidate-media 1 ANY B build --month $m --rev $C --media-root $(root $m) --out $W/x-$m-1 --ledger $L --prior-store $S
  st cand-$m-build 0 - B build --month $m --rev $C --media-root $W/root-$m --out $W/cand-$m --ledger $L --prior-store $S
  st cand-$m-verify 0 - B verify --package $W/cand-$m --ledger $L
  st cand-$m-install 0 - B install --package $W/cand-$m --store $S
  st cand-$m-ledger 0 - B ledger --package $W/cand-$m --ledger $L --out $W/ledger-cand-$m.json
  L=$W/ledger-cand-$m.json
  st cand-$m-rebuild-nothing-to-publish 1 nothing_to_publish B build --month $m --rev $C --media-root $W/root-$m --out $W/x-$m-3 --ledger $L --prior-store $S
done
st nothing-written 0 - bash -c "! ls -d $W/x-* 2>/dev/null | grep -q ."
shasum -a 256 $W/ledger-*.json $W/*/release-manifest.json $W/root-*/manifest.json > "$RUN/SHA256SUMS" 2>/dev/null
echo "$(awk -F"\t" '$6!="PASS"{f++} END{print "fails=" f+0 " steps=" NR}' "$RUN/steps.tsv") at=$(date -u +%FT%TZ)" > "$RUN/exit"
