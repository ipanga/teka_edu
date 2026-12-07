#!/bin/bash
# Serve the candidate for DAY (multi-month media store by default; TEKA_P06C_MEDIA=<month> for one root) on :4430 against teka_test_p06c_final, play PS/MS/GS with the probe
# (layout checks strict), stop. Usage: probe-day.sh MONTH DAY BATCH ENGINE OUTDIR
set -euo pipefail
R=/private/tmp/teka-p06c-final
month=$1; day=$2; batch=$3; engine=$4; out=$5
case $month in december) [[ "$day" =~ ^2026-12-[0-3][0-9]$ ]];; october) [[ "$day" =~ ^2026-10-[0-3][0-9]$ ]];; november) [[ "$day" =~ ^2026-11-[0-3][0-9]$ ]];; january) [[ "$day" =~ ^2027-01-[0-3][0-9]$ ]];; *) exit 2;; esac
media=${TEKA_P06C_MEDIA:-store}
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH="$(cat /private/tmp/teka-v2-phase03-active)/browsers"
bash "$R/stop.sh"
bash "$R/serve.sh" teka_test_p06c_final "$media" "probe-$month-$day" "$day" >/dev/null
trap 'bash "$R/stop.sh"' EXIT
cd /Users/Apple/.codex/worktrees/teka-v2-int06c/teka_edu
TEKA_V2_PROBE_MONTH=$month TEKA_V2_PROBE_ORIGIN=http://localhost:4430 TEKA_V2_PROBE_ENGINE=$engine node docs/v2-december/tools/probe-december-day.cjs "$day" "$batch" "$R/family-private.json" "$out"
