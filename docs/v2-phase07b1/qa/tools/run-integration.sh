#!/bin/bash
# TEKA-V2-P07B.1 QA: integration suite (or some files) on disposable teka_ci* databases created/dropped by the test
# helpers (127.0.0.1:45530); verbose redacted output lists every test with its state (skipped tests by name, ↓).
# (A JSON reporter is NOT used: the runner's secret scan rewrites registered values inside it, breaking the JSON.)
# usage: run-integration.sh <out-dir> [vitest file args...]   extra guard env is inherited (e.g. TEKA_P07A_STORE)
set -uo pipefail; umask 077
out=$1; shift
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
export PATH="/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH"
mkdir -p "$out"; rm -f "$out/exit"
if [ "${QA_SKIP_ENV:-}" != 1 ]; then # QA_SKIP_ENV=1: the caller (run-lab-purpose.sh) already set the lab cluster env
  set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1 || { echo "exit=2 env" > "$out/exit"; exit 2; }; set +a
  export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres"
fi
export TEKA_ENV=test SMTP_HOST=127.0.0.1 SMTP_PORT=1029 MAILPIT_API=http://127.0.0.1:8029 TEKA_DB_NAME=teka_ci
unset TEKA_V2_PILOT_FIXTURE_DAY TEKA_V2_PILOT_MEDIA_ROOT TEKA_V2_PILOT_MEDIA_MANIFESTS
dbs() { /opt/homebrew/bin/psql "$DATABASE_ADMIN_URL" -At -c "select datname from pg_database where datname like 'teka%' order by 1"; }
cd "$REPO"; { git rev-parse HEAD; git status --short; env | grep -E '^TEKA_(P07A|PRODUCTION)' | sed 's/=.*/=<set>/'; } > "$out/head.txt"; dbs > "$out/dbs-before.txt"
npm run -s test:integration -- --reporter=${QA_REPORTER:-verbose} "$@" > "$out/integration.log" 2>&1; rc=$?
dbs > "$out/dbs-after.txt"
# Verbose output (redacted by the runner) names every test; skipped ones are marked with ↓.
grep -E '^\s+(↓|✓|×)' "$out/integration.log" | sed -E 's/^\s+//' > "$out/tests.txt"
echo "integration exit=$rc at=$(date -u +%FT%TZ) $(grep -E 'Tests ' "$out/integration.log" | tail -1 | tr -s ' ')" > "$out/exit"
