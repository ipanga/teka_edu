#!/bin/bash
# 08.2: run a teka_audio module in the offline toolbox (python -I ignores PYTHONPATH, so the path is set explicitly).
# Usage: run-module.sh <out-dir> <module> [args]   e.g. run-module.sh /tmp/x teka_audio.plus_inventory
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$1"; MOD="$2"; shift 2
exec "$HERE/run-docker.sh" "$OUT" python -I -c "import sys, runpy; sys.path[:0] = ['/py', '/opt/extra', '/app']; sys.argv = ['$MOD'] + sys.argv[1:]; runpy.run_module('$MOD', run_name='__main__')" "$@"
