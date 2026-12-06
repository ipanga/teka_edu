#!/usr/bin/env bash
# Phase 05-C capacity wrapper (LOCAL, FICTIONAL ONLY). Docs: docs/v2-phase05c/CAPACITY-SETUP.md
#
#   scripts/v2/phase05c-capacity-run.sh <stage>      stages: setup | plan | smoke | sustained | all | teardown
#
# Required environment (paths only; the files hold the secrets and stay outside the repository, mode 600):
#   P05C_ADMIN_ENV   file with DATABASE_ADMIN_URL (127.0.0.1:45530/postgres), TEKA_DB_MIGRATOR_PASSWORD, TEKA_DB_APP_PASSWORD
#   P05C_BUILD_ROOT  built baseline (.next/standalone, .next/static, public)
#   P05C_MEDIA_ROOT  pilot media root (manifest.json)
#   P05C_WORK        NEW private directory outside the repository (created by setup, mode 700)
# Optional: P05C_DAY (2026-09-16)  P05C_HOUSEHOLDS (4)  P05C_MINUTES (20)  P05C_SIZES (5,10)  P05C_SEED (5)
#           P05C_MAILPIT_SMTP (11252)  P05C_MAILPIT_API (18052)  P05C_DB_CONTAINER (named local pg container, else not sampled)
#           P05C_LABEL (baseline)
# Nothing is committed, built, pulled or published. Output: counts and fixed codes only.
set -euo pipefail
umask 077

stage="${1:-}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
: "${P05C_ADMIN_ENV:?}" "${P05C_WORK:?}"
day="${P05C_DAY:-2026-09-16}"
households="${P05C_HOUSEHOLDS:-4}"   # >= 4: 10 concurrent children need 10 distinct children (3 per household)
minutes="${P05C_MINUTES:-20}"
sizes="${P05C_SIZES:-5,10}"
seed="${P05C_SEED:-5}"
label="${P05C_LABEL:-baseline}"
tsx="$repo/node_modules/.bin/tsx"
cd "$repo"

setup_args=(--admin-env "$P05C_ADMIN_ENV" --out-dir "$P05C_WORK")
cap_inputs() {
  printf '%s\0' --label "$label" --build-root "$P05C_BUILD_ROOT" --env-file "$P05C_WORK/env" --fixture "$P05C_WORK/fixture.json" \
    --media-root "$P05C_MEDIA_ROOT" --households "$households" --seed "$seed"
  if [ -n "${P05C_DB_CONTAINER:-}" ]; then printf '%s\0' --db-container "$P05C_DB_CONTAINER"; fi
}
cap() { # cap <mode-args...>; inputs are read NUL-delimited so no path is ever word-split
  local inputs=()
  while IFS= read -r -d '' x; do inputs+=("$x"); done < <(cap_inputs)
  node scripts/v2/phase05c-capacity.mjs "${inputs[@]}" "$@"
}
stamp="$(date +%Y%m%d-%H%M%S)"

case "$stage" in
  setup)
    : "${P05C_BUILD_ROOT:?}" "${P05C_MEDIA_ROOT:?}"
    extra=()
    [ "${P05C_RECREATE:-}" = "1" ] && extra+=(--recreate)
    "$tsx" scripts/v2/phase05c-capacity-setup.ts "${setup_args[@]}" --build-root "$P05C_BUILD_ROOT" --media-root "$P05C_MEDIA_ROOT" \
      --day "$day" --households "$households" --mailpit-smtp-port "${P05C_MAILPIT_SMTP:-11252}" --mailpit-api-port "${P05C_MAILPIT_API:-18052}" ${extra[@]+"${extra[@]}"}
    ;;
  plan)
    : "${P05C_BUILD_ROOT:?}" "${P05C_MEDIA_ROOT:?}"
    node scripts/v2/phase05c-capacity.mjs --selftest
    cap --sizes "$sizes" --minutes "$minutes" --out "$P05C_WORK/plan-$stamp.json"
    ;;
  smoke)   # one child, 3 minutes: proves a lesson can be played from the fixture before the long runs
    : "${P05C_BUILD_ROOT:?}" "${P05C_MEDIA_ROOT:?}"
    cap --sizes 1 --minutes 3 --out "$P05C_WORK/smoke-$stamp.json" --execute
    ;;
  sustained)   # 5 then 10 concurrent children, think time, real progress writes
    : "${P05C_BUILD_ROOT:?}" "${P05C_MEDIA_ROOT:?}"
    cap --sizes "$sizes" --minutes "$minutes" --out "$P05C_WORK/sustained-$stamp.json" --execute
    ;;
  all)
    bash "$here/phase05c-capacity-run.sh" setup
    bash "$here/phase05c-capacity-run.sh" plan
    bash "$here/phase05c-capacity-run.sh" smoke
    bash "$here/phase05c-capacity-run.sh" sustained
    ;;
  teardown)
    "$tsx" scripts/v2/phase05c-capacity-setup.ts --teardown "${setup_args[@]}"
    ;;
  *)
    echo "usage: $0 setup|plan|smoke|sustained|all|teardown" >&2
    exit 64
    ;;
esac
