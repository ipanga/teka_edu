#!/bin/bash
# Phase 09-A app stream (LOCAL ONLY; nothing published anywhere but a disposable teka_test_* database later; nothing pushed).
# Builds the CANONICAL September packages that carry the exact intended pilot lesson versions, with the package builder of
# THIS checkout (clean HEAD), in the order production would publish them (as docs/v2-phase08.3/tools/build-candidates.sh,
# September only):
#   base-september (first release, content of the 08.3 base commit) -> base-september-b2 (2026-09-03 edition 2)
#   -> cand-e3 (2026-09-03 GS edition 3, commit refs/p083release/candidates-e3)
#   -> cand-september (r5 corrected lessons, commit refs/p083release/candidates).
# Candidate media root: the September root + the r5 and pilot-e3 additions, hard-linked (append-media-root-linked.py).
# usage: build-pilot-packages.sh <new run dir>   (caller holds the heavy lock)
set -u
RUN=${1:?run dir}; [ ! -e "$RUN" ] || { echo "run dir exists" >&2; exit 2; }
mkdir -p "$RUN/logs" "$RUN/w"
WT=/Users/Apple/.codex/worktrees/teka-v2-p09a-app/teka_edu; cd "$WT"
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
# The two node_modules SYMLINKS of this worktree (dependencies, not sources) are ignored for the builder's clean check only.
X=$RUN/excludes; printf '/node_modules\n/tools/test-runner/node_modules\n' > "$X"
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.excludesFile GIT_CONFIG_VALUE_0=$X
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
BIND=$EV/phase083/release/r5-candidates
PILOT_ADD=$EV/phase083/release/pilot-e3/media-add-september-pilot.json
BASE_ROOT=$EV/v2-september-2026/media-root
REV=c98ad76ab13d5031c40e1541e0c50a4f7f373bbd   # 08.3 release base (t4-build/run-4/commits.txt)
C1=$(git rev-parse refs/p083release/candidates-e3); C=$(git rev-parse refs/p083release/candidates)
[ -z "$(git status --porcelain --untracked-files=all)" ] || { echo "dirty builder checkout" > "$RUN/exit"; exit 2; }
{ echo "builder $(git rev-parse HEAD)"; echo "base $REV"; echo "C1 $C1"; echo "C $C"; echo "bind $BIND"; } > "$RUN/head.txt"
W=$RUN/w; S=$W/store; mkdir -p "$S"
python3 -I docs/v2-phase08.3/tools/append-media-root-linked.py "$BASE_ROOT" "$W/root-september" "$BIND/september/media-add.json" "$PILOT_ADD" > "$RUN/logs/root-september.json" || { echo "fails=1 root" > "$RUN/exit"; exit 3; }
B() { node_modules/.bin/tsx scripts/v2/package-builder/cli.ts "$@"; }
st() { local n=$1; shift; "$@" > "$RUN/logs/$n.out" 2> "$RUN/logs/$n.err"; local rc=$?; printf '%s\t%s\n' "$n" "$rc" >> "$RUN/steps.tsv"; return $rc; }
K=pilot.gs.les-coquillages-d-oka
st base-build B build --month september --rev $REV --media-root $BASE_ROOT --out $W/base-september --first-release &&
st base-install B install --package $W/base-september --store $S &&
st base-ledger B ledger --package $W/base-september --out $W/ledger-1.json &&
st b2-build B build --month september --rev $REV --media-root $BASE_ROOT --out $W/base-september-b2 --ledger $W/ledger-1.json --prior-store $S --baseline-edition 2 &&
st b2-install B install --package $W/base-september-b2 --store $S &&
st b2-ledger B ledger --package $W/base-september-b2 --ledger $W/ledger-1.json --out $W/ledger-2.json &&
st e3-build B build --month september --rev $C1 --media-root $W/root-september --out $W/cand-e3 --ledger $W/ledger-2.json --prior-store $S --baseline-edition 3 --baseline-key $K &&
st e3-install B install --package $W/cand-e3 --store $S &&
st e3-ledger B ledger --package $W/cand-e3 --ledger $W/ledger-2.json --out $W/ledger-3.json &&
st cand-build B build --month september --rev $C --media-root $W/root-september --out $W/cand-september --ledger $W/ledger-3.json --prior-store $S &&
st cand-install B install --package $W/cand-september --store $S &&
st cand-ledger B ledger --package $W/cand-september --ledger $W/ledger-3.json --out $W/ledger-4.json
rc=$?
shasum -a 256 $W/*/release-manifest.json $W/*/manifest.json $W/ledger-*.json > "$RUN/SHA256SUMS" 2>/dev/null
echo "exit=$rc steps=$(wc -l < "$RUN/steps.tsv") at=$(date -u +%FT%TZ)" > "$RUN/exit"; exit $rc
