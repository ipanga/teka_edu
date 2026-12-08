#!/bin/bash
# Phase 07-B ops: local checks with an exit receipt. Usage: checks.sh <new run dir outside the repo>
set -uo pipefail
RUN=${1:?usage: checks.sh <new run dir>}
[ ! -e "$RUN" ] || { echo "run dir exists" >&2; exit 2; }
mkdir -p "$RUN"
WT=$(cd "$(dirname "$0")/../../../.." && pwd -P)
export PATH="/Users/Apple/.nvm/versions/node/v24.23.0/bin:/opt/homebrew/bin:$PATH"
cd "$WT"
{ git rev-parse HEAD; git status --short; } > "$RUN/head.txt"
npx tsc --noEmit > "$RUN/typecheck.log" 2>&1; tc=$?
npx eslint --max-warnings=0 . > "$RUN/lint.log" 2>&1; li=$?
tools/test-runner/node_modules/.bin/vitest run --project unit > "$RUN/unit.log" 2>&1; un=$?
python3 -I -W error -m unittest discover -s scripts/v2/media-backup/tests -v > "$RUN/python.log" 2>&1; py=$?
echo "typecheck exit=$tc lint exit=$li unit exit=$un python exit=$py at=$(date -u +%FT%TZ)" > "$RUN/exit"
