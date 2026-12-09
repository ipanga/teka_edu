#!/bin/bash
# 07-D.1: runs the package tests that the default suite skips because TEKA_PACKAGE_DIR (/out) holds the current
# package only. Each historical package is read from the evidence root, mounted read-only at /ev by run-docker.sh:
#   tests.test_p07b1.PackageB1Outputs  <- /ev/phase07b1/audio  (schema teka-v2-listening-07b1-manifest/1)
#   tests.test_p07c.PackageC           <- /ev/phase07c/audio   (schema teka-v2-listening-07c-manifest/1)
# A test that still skips here is reported as skipped, never as passed.
# Usage: TEKA_EVIDENCE_DIR=<dir> run-tests-historical.sh [label]  -> <dir>/checks/tests-hist-<label>-{b1,c}.log + -exit.txt
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
EV="${TEKA_EVIDENCE_DIR:?set TEKA_EVIDENCE_DIR}"
LABEL="${1:-run}"
mkdir -p "$EV/checks" "$EV/checks/hist-scratch"
overall=0
for spec in "b1:/ev/phase07b1/audio:tests.test_p07b1.PackageB1Outputs" "c:/ev/phase07c/audio:tests.test_p07c.PackageC"; do
  tag="${spec%%:*}"; rest="${spec#*:}"; pkg="${rest%%:*}"; mod="${rest#*:}"
  log="$EV/checks/tests-hist-$LABEL-$tag.log"
  "$HERE/run-docker.sh" "$EV/checks/hist-scratch" sh -c "cd /app && TEKA_PACKAGE_DIR=$pkg python -m unittest -v $mod" > "$log" 2>&1
  rc=$?
  echo "exit=$rc package=$pkg module=$mod at=$(date -u +%FT%TZ)" > "$EV/checks/tests-hist-$LABEL-$tag-exit.txt"
  tail -4 "$log"
  [ $rc -eq 0 ] || overall=$rc
done
exit $overall
