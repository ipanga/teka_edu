#!/bin/bash
# Phase 07-D.1 content §5.1: would the package builder accept the candidate editions as NEW editions?
# DRY RUN on a disposable release store under <run dir>; nothing is published, no database is touched, no owner-preview
# file is written. Candidate sources reach the builder only through local, unpushed commit objects (refs/p07d1/*) whose
# tree = HEAD with the candidate files dropped in; the branch and content/ on disk stay unchanged.
# usage: dryrun-builder.sh <new run dir> <candidate media root>   (nohup; receipt <run dir>/exit)
set -u
RUN=${1:?run dir}; RC=${2:?candidate media root}; [ ! -e "$RUN" ] || { echo "run dir exists" >&2; exit 2; }
mkdir -p "$RUN/logs" "$RUN/w"
cd /Users/Apple/.codex/worktrees/teka-v2-p07d1-content/teka_edu
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
REV=$(git rev-parse HEAD); { echo "$REV"; git status --short; } > "$RUN/head.txt"
CD=docs/v2-phase07d1/content/candidates
R=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-september-2026/media-root
W=$RUN/w; S=$W/store; mkdir -p "$S"
# candidate commits (local objects only)
mk_commit() { # <ref> <message> <dst=src>...
  local ref=$1 msg=$2; shift 2; local idx; idx=$(mktemp "$RUN/w/index.XXXXXX"); rm -f "$idx"
  GIT_INDEX_FILE=$idx git read-tree "$REV"
  for pair in "$@"; do local dst=${pair%%=*} src=${pair#*=}; local blob; blob=$(git hash-object -w "$src")
    GIT_INDEX_FILE=$idx git update-index --add --cacheinfo 100644,"$blob","$dst"; done
  local tree; tree=$(GIT_INDEX_FILE=$idx git write-tree); rm -f "$idx"
  local c; c=$(git commit-tree "$tree" -p "$REV" -m "$msg"); git update-ref "$ref" "$c"; echo "$c"; }
SEPF=(); for f in $CD/september/*/*.json; do SEPF+=("content/v2/${f#$CD/}=$f"); done
C1=$(mk_commit refs/p07d1/dryrun-candidates "p07d1 DRY RUN ONLY (never merge, never push): 8 September candidate editions dropped in" "${SEPF[@]}")
# run-3 on (2026-12-09): the edition-3 candidates are ADDED beside edition 2 under the builder's edition-n convention
# (content/v2/pilot/<file>-edition-3.json); edition 2 is untouched. (run-1/run-2 replaced the edition-2 files.)
C2=$(mk_commit refs/p07d1/dryrun-candidates-baseline3 "p07d1 DRY RUN ONLY (never merge, never push): + 2026-09-03 edition-3 candidates beside edition 2" "${SEPF[@]}" \
  "content/v2/pilot/ps-les-mots-du-jardin-edition-3.json=$CD/pilot/ps-les-mots-du-jardin-edition-3-candidate.json" \
  "content/v2/pilot/ms-le-panier-d-oka-edition-3.json=$CD/pilot/ms-le-panier-d-oka-edition-3-candidate.json")
printf 'base %s\nC1 %s\nC2 %s\n' "$REV" "$C1" "$C2" > "$RUN/commits.txt"
git diff --stat "$REV" "$C1" > "$RUN/diff-C1.txt"; git diff --stat "$REV" "$C2" > "$RUN/diff-C2.txt"
B() { node_modules/.bin/tsx scripts/v2/package-builder/cli.ts "$@"; }
st() { local n=$1 want=$2 code=$3; shift 3; "$@" > "$RUN/logs/$n.out" 2> "$RUN/logs/$n.err"; local rc=$?
  local got=$(python3 -I -c 'import json,sys
try: print(json.loads(open(sys.argv[1]).read().strip().splitlines()[-1])["code"])
except Exception: print("-")' "$RUN/logs/$n.err")
  local v=PASS; { [ "$rc" = "$want" ] && { [ "$got" = "$code" ] || { [ "$code" = ANY ] && [ "$got" != - ]; }; }; } || v=FAIL
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$n" "$want" "$rc" "$code" "$got" "$v" >> "$RUN/steps.tsv"; }
# 1. the state the owner preview represents: September first release, then the 2026-09-03 edition-2 correction
st build-sep 0 - B build --month september --rev $REV --media-root $R --out $W/pkg-sep --first-release
st install-sep 0 - B install --package $W/pkg-sep --store $S
st ledger-1 0 - B ledger --package $W/pkg-sep --out $W/ledger-1.json
st build-b2 0 - B build --month september --rev $REV --media-root $R --out $W/pkg-b2 --ledger $W/ledger-1.json --prior-store $S --baseline-edition 2
st install-b2 0 - B install --package $W/pkg-b2 --store $S
st ledger-2 0 - B ledger --package $W/pkg-b2 --ledger $W/ledger-1.json --out $W/ledger-2.json
st base-nothing-to-publish 1 nothing_to_publish B build --month september --rev $REV --media-root $R --out $W/x1 --ledger $W/ledger-2.json --prior-store $S
# 2. the candidates: 8 September lessons -> new editions (the media root must carry the candidate media)
st cand-refused-without-candidate-media 1 ANY B build --month september --rev $C1 --media-root $R --out $W/x2 --ledger $W/ledger-2.json --prior-store $S
st build-cand 0 - B build --month september --rev $C1 --media-root $RC --out $W/pkg-cand --ledger $W/ledger-2.json --prior-store $S
st verify-cand 0 - B verify --package $W/pkg-cand --ledger $W/ledger-2.json
st install-cand 0 - B install --package $W/pkg-cand --store $S
st ledger-3 0 - B ledger --package $W/pkg-cand --ledger $W/ledger-2.json --out $W/ledger-3.json
st cand-rebuild-nothing-to-publish 1 nothing_to_publish B build --month september --rev $C1 --media-root $RC --out $W/x3 --ledger $W/ledger-3.json --prior-store $S
# 3. the 2026-09-03 edition-3 candidates (A1, A2): only by explicit declaration (--baseline-edition 3 --baseline-key)
KPS=pilot.ps.les-mots-du-jardin; KMS=pilot.ms.le-panier-d-oka
st b3-noflag-nothing-to-publish 1 nothing_to_publish B build --month september --rev $C2 --media-root $RC --out $W/x4 --ledger $W/ledger-3.json --prior-store $S
st b3-flag2-refused 1 baseline_edition_ledger B build --month september --rev $C2 --media-root $RC --out $W/x5 --ledger $W/ledger-3.json --prior-store $S --baseline-edition 2
st b3-wrong-n-refused 1 baseline_edition_declaration B build --month september --rev $C2 --media-root $RC --out $W/x6 --ledger $W/ledger-3.json --prior-store $S --baseline-edition 4 --baseline-key $KPS --baseline-key $KMS
st b3-undeclared-ms-refused 1 baseline_edition_declaration B build --month september --rev $C2 --media-root $RC --out $W/x7 --ledger $W/ledger-3.json --prior-store $S --baseline-edition 3 --baseline-key $KPS
st b3-no-key-refused 1 baseline_edition_declaration B build --month september --rev $C2 --media-root $RC --out $W/x8 --ledger $W/ledger-3.json --prior-store $S --baseline-edition 3
st b3-stale-ledger-refused 1 ledger_stale B build --month september --rev $C2 --media-root $RC --out $W/x9 --ledger $W/ledger-2.json --prior-store $S --baseline-edition 3 --baseline-key $KPS --baseline-key $KMS
st b3-without-sources-refused 1 baseline_edition_declaration B build --month september --rev $C1 --media-root $RC --out $W/x10 --ledger $W/ledger-3.json --prior-store $S --baseline-edition 3 --baseline-key $KPS --baseline-key $KMS
st build-b3 0 - B build --month september --rev $C2 --media-root $RC --out $W/pkg-b3 --ledger $W/ledger-3.json --prior-store $S --baseline-edition 3 --baseline-key $KPS --baseline-key $KMS
st verify-b3 0 - B verify --package $W/pkg-b3 --ledger $W/ledger-3.json
st install-b3 0 - B install --package $W/pkg-b3 --store $S
st ledger-4 0 - B ledger --package $W/pkg-b3 --ledger $W/ledger-3.json --out $W/ledger-4.json
st after-b3-nothing-to-publish 1 nothing_to_publish B build --month september --rev $C2 --media-root $RC --out $W/x11 --ledger $W/ledger-4.json --prior-store $S
st after-b3-source-missing-refused 1 baseline_invalid B build --month september --rev $C1 --media-root $RC --out $W/x12 --ledger $W/ledger-4.json --prior-store $S
st after-b3-stale-ledger-refused 1 ledger_stale B build --month september --rev $C2 --media-root $RC --out $W/x13 --ledger $W/ledger-3.json --prior-store $S
st b3-again-refused 1 baseline_edition_declaration B build --month september --rev $C2 --media-root $RC --out $W/x14 --ledger $W/ledger-4.json --prior-store $S --baseline-edition 3 --baseline-key $KPS --baseline-key $KMS
st nothing-written 0 - bash -c "! ls -d $W/x* 2>/dev/null | grep -q ."
shasum -a 256 $W/ledger-*.json $W/pkg-*/release-manifest.json > "$RUN/SHA256SUMS"
echo "$(awk -F"\t" '$6!="PASS"{f++} END{print "fails=" f+0 " steps=" NR}' "$RUN/steps.tsv") at=$(date -u +%FT%TZ)" > "$RUN/exit"
