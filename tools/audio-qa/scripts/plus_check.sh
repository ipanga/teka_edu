#!/bin/bash
# « plus » verifier, stable CLI (Phase 08.2). Local, offline, resumable, cached.
#   tools/audio-qa/scripts/plus_check.sh <manifest.json> <out-dir>
# manifest: teka-v2-plus-challenge/1 render schema — {"renders":[{"renderId","text","grade","file" (relative to the
#   manifest), "sha256", "occurrences":[{"occurrence" (1-based « plus » index in the text), "intendedForm" (requested),
#   "policyForm" (expected: ply | plys | plyz; plyː / plˌy / plˈy count as ply)}]}]}
# output: <out-dir>/plus/plus-decisions.jsonl — per render, per occurrence: decided form, verdict PASS/FAIL/UNCERTAIN
#   against policyForm, confidence, frication ms, reasons, time span; + verifierVersion and configSha256.
# Steps: sha256 check -> lingref expectations (toolbox image teka-audio-prep:07b, --network none) -> raw evidence
#   (whisper + WavLM) -> « plus » measurement -> decisions. Model steps hold the heavy lock; receipt
#   <out-dir>/plus-check.exit. A PASS is never a human approval; [plyz]/liaison and UNCERTAIN go to humans.
set -u
M=$(cd "$(dirname "$1")" && pwd)/$(basename "$1"); OUT=$(mkdir -p "$2" && cd "$2" && pwd)
Q=$(cd "$(dirname "$0")/.." && pwd)
PY=/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models/venv/bin/python
LOCK=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/locks/heavy
rm -f "$OUT/plus-check.exit"
cd "$Q" || exit 2
$PY scripts/plus_challenge.py prep "$M" "$OUT/work" || { echo "exit=2 step=prep" > "$OUT/plus-check.exit"; exit 2; }
until mkdir "$LOCK" 2>/dev/null; do sleep 20; done
echo "plus_check $$ $(date -u +%FT%TZ) $OUT" > "$LOCK/owner"
trap 'rm -f "$LOCK/owner"; rmdir "$LOCK"' EXIT
"$Q/scripts/run-toolbox.sh" "$OUT/work" python -I /qa/scripts/expect_batch.py /out/expect-in.jsonl /out/expect-out-lingref.jsonl; a=$?
$PY -m teka_audio_qa.batch "$OUT/work/items.jsonl" "$OUT/work"; b=$?
$PY scripts/plus_challenge.py cases "$M" "$OUT/work" "$OUT/plus"; c=$?
$PY scripts/plus_verify.py run "$OUT/plus"; d=$?
$PY scripts/plus_challenge.py export "$OUT/plus" "$OUT/plus/plus-decisions.jsonl"; e=$?
echo "exit=$((a|b|c|d|e)) expect=$a batch=$b cases=$c measure=$d export=$e head=$(git -C "$Q" rev-parse HEAD) at=$(date -u +%FT%TZ)" > "$OUT/plus-check.exit"
cat "$OUT/plus-check.exit"
