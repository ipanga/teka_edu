#!/bin/bash
# Runs the audio-prep test suite in the toolbox container (offline). Long-run convention: log + exit receipt.
# Usage: [TEKA_EVIDENCE_DIR=<dir>] run-tests.sh [label]   -> <EVIDENCE>/phase07b-audio/checks/tests-<label>.log and tests-<label>-exit.txt
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
EV="${TEKA_EVIDENCE_DIR:-/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-audio}"
LABEL="${1:-run}"
mkdir -p "$EV/checks"
"$HERE/run-docker.sh" "$EV" sh -c 'cd /app && TEKA_PACKAGE_DIR=/out python -m unittest discover -s tests -t . -v' \
  > "$EV/checks/tests-$LABEL.log" 2>&1
rc=$?
echo "exit=$rc at=$(date -u +%FT%TZ)" > "$EV/checks/tests-$LABEL-exit.txt"
tail -5 "$EV/checks/tests-$LABEL.log"
exit $rc
