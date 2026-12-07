#!/bin/bash
# Serve DAY with MONTH's media root on :4430 (teka_test_p06c_final), run one command from the repo root, stop.
# Usage: on-day.sh MONTH DAY LABEL -- command...
set -uo pipefail
R=/private/tmp/teka-p06c-final
month=$1; day=$2; label=$3; shift 4
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
export PLAYWRIGHT_BROWSERS_PATH="$(cat /private/tmp/teka-v2-phase03-active)/browsers"
bash "$R/stop.sh"
bash "$R/serve.sh" teka_test_p06c_final "$month" "$label-$day" "$day" >/dev/null || exit 3
trap 'bash "$R/stop.sh"' EXIT
cd /Users/Apple/.codex/worktrees/teka-v2-int06c/teka_edu
"$@"
