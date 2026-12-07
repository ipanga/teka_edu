# Source from bash:  source runtime-env.sh <target_db> [december|october|november] || exit 1
# Phase 06-C final regression env: phase05b layered test env, retargeted to a teka_test_p06c_final clone, app on :4430.
# Touches no database and prints no values.
_teka_p06_env() {
  [ -n "${BASH_VERSION:-}" ] || { echo "runtime-env: bash required" >&2; return 1; }
  case $- in *x*) echo "runtime-env: refusing to run with xtrace on" >&2; return 1;; esac
  local target=$1 month=${2:-december}
  [[ "$target" =~ ^teka_test_p06c_final$ ]] || { echo "runtime-env: target must be teka_test_p06c_final" >&2; return 1; }
  source /private/tmp/teka-v2-phase05b.Wl0K8L/runtime-env.sh >/dev/null 2>&1 || { echo "runtime-env: phase05b env failed" >&2; return 1; }
  local derived
  derived=$(TARGET="$target" /usr/bin/python3 -I - <<'PY'
import os, shlex, sys
from urllib.parse import urlsplit, urlunsplit
SOURCE, TARGET = "teka_test_phase05b_candidate", os.environ["TARGET"]
out = []
for name in ("DATABASE_URL", "DATABASE_MIGRATOR_URL", "DATABASE_ADMIN_URL"):
    u = urlsplit(os.environ[name])
    allowed = {SOURCE, "postgres"} if name == "DATABASE_ADMIN_URL" else {SOURCE}
    if not (u.scheme in ("postgres", "postgresql") and u.hostname == "127.0.0.1" and u.port == 45530 and not u.query and u.path[1:] in allowed):
        sys.stderr.write("runtime-env: check failed for %s\n" % name); sys.exit(1)
    out.append("export %s=%s" % (name, shlex.quote(urlunsplit(u._replace(path="/" + TARGET)))))
print("\n".join(out))
PY
  ) || return 1
  eval "$derived"
  export TEKA_P06_RUN=/private/tmp/teka-p06c-final
  export TEKA_UX_SOURCE_DB=teka_test_phase05b_candidate
  export TEKA_DB_NAME=$target
  export TEKA_V2_WORKTREE=/Users/Apple/.codex/worktrees/teka-v2-int06c/teka_edu
  export APP_ORIGIN=http://localhost:4430
  export HOSTNAME=localhost
  export PORT=4430
  unset TEKA_V2_PILOT_MEDIA_MANIFESTS
  case $month in
    september) export TEKA_V2_PILOT_MEDIA_ROOT=/private/tmp/teka-v2-phase05b.Wl0K8L/media;;
    october) export TEKA_V2_PILOT_MEDIA_ROOT=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-october-2026/media-root-v1;;
    november) export TEKA_V2_PILOT_MEDIA_ROOT=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-november-2026/media-root-v5;;
    december) export TEKA_V2_PILOT_MEDIA_ROOT=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-december-2026-r3/media-root;;
    january) export TEKA_V2_PILOT_MEDIA_ROOT=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-january-2027/media-root-v1;;
    store) export TEKA_V2_PILOT_MEDIA_ROOT=/private/tmp/teka-p06c-final/media-store
           TEKA_V2_PILOT_MEDIA_MANIFESTS=$(paste -sd, /private/tmp/teka-p06c-final/media-store/manifests.txt) || return 1
           export TEKA_V2_PILOT_MEDIA_MANIFESTS;;
    *) echo "runtime-env: month must be september, october, november, december, january or store" >&2; return 1;;
  esac
  export TEKA_P06_MONTH=$month
  export TEKA_EDITORIAL_FEATURE=fixture
}
_teka_p06_env "$@"
_teka_rc=$?
unset -f _teka_p06_env
return $_teka_rc
