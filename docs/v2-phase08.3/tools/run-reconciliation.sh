#!/bin/bash
# Phase 08.3 release stream: lesson reconciliation r5 (PROPOSAL ONLY). Rerunnable by the coordinator.
# usage: run-reconciliation.sh <new out dir> [adoption.json] [routing-fixes.json]
#   without adoption: inputs of r4 + the 08.2 owner export (12:04) + TD-52 list + historical list (M1) + the 09-03 GS
#   edition-3 pilot binding (4 COMPARE @2). Also writes the intermediate variant "a" (r4 inputs + export + lists, no
#   pilot binding) to separate the effects. With adoption.json (speech stream): its rows are added as registered
#   replacement versions (build_audio_status.py --adoption); human acceptance still comes only from the owner export.
set -euo pipefail
OUT=${1:?out dir}; ADOPT=${2:-}; ROUTE=${3:-}
#   routing-fixes.json (speech stream): bound AUTO_PASS rows moved to FOCUSED_REVIEW (same newRef + sha256), both variants.
[ ! -e "$OUT" ] || { echo "out exists" >&2; exit 2; }
W=$(cd "$(dirname "$0")/../../.." && pwd); E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
RC=$W/scripts/v2/release-candidate
LESSONS=$E/phase08/readiness/lessons-318.json; RES=$E/phase08/audioqa/batch/results.json
WHATIF=$E/phase082/verifier/plus-batch-policy/plus-batch-decisions.jsonl
BIND=$E/phase082/speech/regen-combined-r3/bind/binding.json
PILOT=$W/docs/v2-phase08.3/pilot-edition/pilot-binding.json
OWN07=$E/phase082/owner-export/teka-controle-08-2c0955fa8f60c0b5-2026-12-10T07-12-38-033Z.json
OWN12=$E/phase083/owner-export/teka-verif-082-003c3bb8c3d1f432-2026-12-10T12-04-48-395Z.json
mkdir -p "$OUT/a" "$OUT/b"
{ echo "head $(git -C "$W" rev-parse HEAD) dirty=$(git -C "$W" status --porcelain | wc -l | tr -d ' ')"; echo "adoption ${ADOPT:-none}"; echo "routing-fixes ${ROUTE:-none}"; } > "$OUT/head.txt"
python3 -I "$RC/export_ambiguous_refs.py" --evidence "$E" --check "$RC/legacy-ambiguous-refs.json" > "$OUT/check-legacy.json"
bash "$W/docs/v2-phase08.3/tools/scan-historical.sh" --check "$RC/historical-ambiguous-refs.json" > "$OUT/check-historical.json"
common=(--lessons "$LESSONS" --audio-status "$RES" --listening "$OWN07" --listening "$OWN12"
        --ambiguous-refs "$RC/legacy-ambiguous-refs.json" --historical-refs "$RC/historical-ambiguous-refs.json" --generated-at 2026-12-10T15:00:00Z)
rf=(); [ -z "$ROUTE" ] || rf=(--routing-fixes "$ROUTE")
python3 -I "$RC/build_audio_status.py" --whatif "$WHATIF" --binding "$BIND" --lessons "$LESSONS" ${rf[@]+"${rf[@]}"} --out "$OUT/a/p083-audio-status.json" > "$OUT/a/status.out"
python3 -I "$RC/reconcile_candidate.py" "${common[@]}" --audio-status "$OUT/a/p083-audio-status.json" --out "$OUT/a/candidate-reconciliation.json" --out-md "$OUT/a/candidate-reconciliation.md" > "$OUT/a/stdout.txt"
extra=(); [ -z "$ADOPT" ] || extra=(--adoption "$ADOPT" --owner-export "$OWN12")
python3 -I "$RC/build_audio_status.py" --whatif "$WHATIF" --binding "$BIND" --binding "$PILOT" --lessons "$LESSONS" ${extra[@]+"${extra[@]}"} ${rf[@]+"${rf[@]}"} --out "$OUT/b/p083-audio-status.json" > "$OUT/b/status.out"
python3 -I "$RC/reconcile_candidate.py" "${common[@]}" --audio-status "$OUT/b/p083-audio-status.json" --out "$OUT/b/candidate-reconciliation.json" --out-md "$OUT/b/candidate-reconciliation.md" > "$OUT/b/stdout.txt"
python3 -I "$W/docs/v2-phase08.3/tools/regen-inventory.py" --evidence "$E" --reconciliation "$OUT/b/candidate-reconciliation.json" --owner-export "$OWN12" --pilot-binding "$PILOT" ${ADOPT:+--adoption "$ADOPT"} --out "$OUT/regen-inventory.json" --out-md "$OUT/regen-inventory.md"
(cd "$OUT" && find . -type f ! -name SHA256SUMS | sort | xargs shasum -a 256 > SHA256SUMS)
cat "$OUT/a/stdout.txt" "$OUT/b/stdout.txt"
