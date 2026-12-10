#!/bin/bash
# Phase 08.2 speech (adapted from docs/v2-phase08/audioqa/tools/dryrun-builder.sh): would the package builder accept the lessons that bind the regenerated narration candidates
# (AUTO_PASS / HUMAN_REVIEW_REQUIRED only; AUTO_FAIL never bound) as NEW editions? DRY RUN on a disposable store under
# <run dir>; nothing published, no database, no owner-preview file written. Follows docs/v2-phase07d1/content/tools/
# dryrun-builder.sh: candidate sources reach the builder only through a local, unpushed commit object
# (refs/p082speech/dryrun-candidates) whose tree = HEAD + the candidate lesson files; branch and content/ unchanged.
# Base state per month = the Phase 08 readiness builds (first release; September then its edition-2 correction).
# usage: dryrun-builder.sh <new run dir> <bind dir (bind-candidates.py)>   (nohup; receipt <run dir>/exit)
set -u
RUN=${1:?run dir}; BIND=${2:?bind dir}; [ ! -e "$RUN" ] || { echo "run dir exists" >&2; exit 2; }
mkdir -p "$RUN/logs" "$RUN/w"
cd /Users/Apple/.codex/worktrees/teka-v2-p082-speech/teka_edu
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
TOOLS=docs/v2-phase08/audioqa/tools
REV=$(git rev-parse HEAD); { echo "$REV"; git status --short; } > "$RUN/head.txt"
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
root() { case $1 in september) echo $EV/v2-september-2026/media-root;; october) echo $EV/v2-october-2026/media-root-v1;;
  november) echo $EV/v2-november-2026/media-root-v5;; december) echo $EV/phase07c/content/dec-media-root-r4;;
  january) echo $EV/v2-january-2027/media-root-v2;; esac; }   # bash 3.2: no associative arrays
MONTHS="september october november december january"
W=$RUN/w; S=$W/store; mkdir -p "$S"
# candidate media roots (append-only copies of the base roots + the bound candidates)
for m in $MONTHS; do python3 -I $TOOLS/append-media-root.py "$(root $m)" "$BIND/$m/media-add.json" "$W/root-$m" > "$RUN/logs/root-$m.json" || exit 3; done
# candidate commit (local object only)
idx=$(mktemp "$W/index.XXXXXX"); rm -f "$idx"; GIT_INDEX_FILE=$idx git read-tree "$REV"; n=0
for m in $MONTHS; do for f in $(cd "$BIND/$m" && find content -name "*.json"); do
  blob=$(git hash-object -w "$BIND/$m/$f"); GIT_INDEX_FILE=$idx git update-index --add --cacheinfo 100644,"$blob","$f"; n=$((n+1)); done; done
tree=$(GIT_INDEX_FILE=$idx git write-tree); rm -f "$idx"
C=$(git commit-tree "$tree" -p "$REV" -m "p082 speech DRY RUN ONLY (never merge, never push): $n lesson files bind regenerated narration candidates (built_unapproved)")
git update-ref refs/p082speech/dryrun-candidates "$C"
printf 'base %s\nC %s\nfiles %s\n' "$REV" "$C" "$n" > "$RUN/commits.txt"; git diff --stat "$REV" "$C" > "$RUN/diff-C.txt"
B() { ../node_modules/.bin/tsx scripts/v2/package-builder/cli.ts "$@"; }
st() { local n=$1 want=$2 code=$3; shift 3; "$@" > "$RUN/logs/$n.out" 2> "$RUN/logs/$n.err"; local rc=$?
  local got=$(python3 -I -c 'import json,sys
try: print(json.loads(open(sys.argv[1]).read().strip().splitlines()[-1])["code"])
except Exception: print("-")' "$RUN/logs/$n.err")
  local v=PASS; { [ "$rc" = "$want" ] && { [ "$got" = "$code" ] || { [ "$code" = ANY ] && [ "$got" != - ]; }; }; } || v=FAIL
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$n" "$want" "$rc" "$code" "$got" "$v" >> "$RUN/steps.tsv"; }
# 1. base state: the five months' first releases (September + its edition-2 correction), one cumulative ledger
L=$W/ledger-0.json; first=1
for m in $MONTHS; do
  if [ $first = 1 ]; then
    st base-build-$m 0 - B build --month $m --rev $REV --media-root $(root $m) --out $W/base-$m --first-release
    st base-install-$m 0 - B install --package $W/base-$m --store $S
    st base-ledger-$m 0 - B ledger --package $W/base-$m --out $W/ledger-$m.json
    first=0
  else
    st base-build-$m 0 - B build --month $m --rev $REV --media-root $(root $m) --out $W/base-$m --first-release
    st base-install-$m 0 - B install --package $W/base-$m --store $S
    st base-ledger-$m 0 - B ledger --package $W/base-$m --ledger $L --out $W/ledger-$m.json
  fi
  L=$W/ledger-$m.json
  if [ $m = september ]; then
    st base-build-september-b2 0 - B build --month september --rev $REV --media-root $(root september) --out $W/base-september-b2 --ledger $L --prior-store $S --baseline-edition 2
    st base-install-september-b2 0 - B install --package $W/base-september-b2 --store $S
    st base-ledger-september-b2 0 - B ledger --package $W/base-september-b2 --ledger $L --out $W/ledger-september-b2.json
    L=$W/ledger-september-b2.json
  fi
done
# 2. candidates per month: refused without the candidate media; accepted as NEW editions with it; idempotent after
for m in $MONTHS; do
  st cand-$m-refused-without-candidate-media 1 ANY B build --month $m --rev $C --media-root $(root $m) --out $W/x-$m-1 --ledger $L --prior-store $S
  st cand-$m-base-rev-nothing-to-publish 1 nothing_to_publish B build --month $m --rev $REV --media-root $W/root-$m --out $W/x-$m-2 --ledger $L --prior-store $S
  st cand-$m-build 0 - B build --month $m --rev $C --media-root $W/root-$m --out $W/cand-$m --ledger $L --prior-store $S
  st cand-$m-verify 0 - B verify --package $W/cand-$m --ledger $L
  st cand-$m-install 0 - B install --package $W/cand-$m --store $S
  st cand-$m-ledger 0 - B ledger --package $W/cand-$m --ledger $L --out $W/ledger-cand-$m.json
  L=$W/ledger-cand-$m.json
  st cand-$m-rebuild-nothing-to-publish 1 nothing_to_publish B build --month $m --rev $C --media-root $W/root-$m --out $W/x-$m-3 --ledger $L --prior-store $S
done
st nothing-written 0 - bash -c "! ls -d $W/x-* 2>/dev/null | grep -q ."
shasum -a 256 $W/ledger-*.json $W/*/release-manifest.json > "$RUN/SHA256SUMS" 2>/dev/null
echo "$(awk -F"\t" '$6!="PASS"{f++} END{print "fails=" f+0 " steps=" NR}' "$RUN/steps.tsv") at=$(date -u +%FT%TZ)" > "$RUN/exit"
