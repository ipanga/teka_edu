#!/bin/bash
# P07A media-history regression: one integration file on ONE disposable teka_test_p07a_media_<hex> database
# (created and dropped by the test helper on 127.0.0.1:45530). Lists teka* databases before/after; writes an exit receipt.
# Usage: run-integration.sh <run dir (outside the repo)> <store dir built by build-media-store.py v5 v1> <evidence json (new)>
RUN=$1 STORE=$2 EVID=$3
WT=$(cd "$(dirname "$0")/../../.." && pwd -P)
export PATH="/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH"
source /private/tmp/teka-v2-phase05b.Wl0K8L/runtime-env.sh >/dev/null 2>&1 || { echo "env failed" > "$RUN/exit"; exit 2; }
set -uo pipefail
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres" TEKA_DB_NAME=teka_ci
unset TEKA_V2_PILOT_FIXTURE_DAY TEKA_V2_PILOT_MEDIA_ROOT TEKA_V2_PILOT_MEDIA_MANIFESTS
export TEKA_P07A_STORE="$STORE" TEKA_P07A_EVIDENCE="$EVID"
dbs() { psql "$DATABASE_ADMIN_URL" -At -c "select datname from pg_database where datname like 'teka%' order by 1"; }
cd "$WT"
{ git rev-parse HEAD; git status --short; } > "$RUN/head.txt"
dbs > "$RUN/dbs-before.txt"
npm run -s test:integration -- tests/integration/v2-media-history.test.ts --reporter=verbose > "$RUN/integration.log" 2>&1
rc=$?
dbs > "$RUN/dbs-after.txt"
echo "integration exit=$rc at=$(date -u +%FT%TZ)" > "$RUN/exit"
exit $rc
