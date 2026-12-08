#!/bin/bash
# TEKA-V2-P07B.1 QA: integration suite (or some files) on disposable teka_ci* databases created/dropped by the test
# helpers (127.0.0.1:45530), with a JSON report listing every test with its state (skipped tests by name).
# usage: run-integration.sh <out-dir> [vitest file args...]   extra guard env is inherited (e.g. TEKA_P07A_STORE)
set -uo pipefail; umask 077
out=$1; shift
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
export PATH="/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH"
mkdir -p "$out"; rm -f "$out/exit"
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1 || { echo "exit=2 env" > "$out/exit"; exit 2; }; set +a
export TEKA_ENV=test SMTP_HOST=127.0.0.1 SMTP_PORT=1029 MAILPIT_API=http://127.0.0.1:8029 DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres" TEKA_DB_NAME=teka_ci
unset TEKA_V2_PILOT_FIXTURE_DAY TEKA_V2_PILOT_MEDIA_ROOT TEKA_V2_PILOT_MEDIA_MANIFESTS
dbs() { /opt/homebrew/bin/psql "$DATABASE_ADMIN_URL" -At -c "select datname from pg_database where datname like 'teka%' order by 1"; }
cd "$REPO"; { git rev-parse HEAD; git status --short; env | grep -E '^TEKA_(P07A|PRODUCTION)' | sed 's/=.*/=<set>/'; } > "$out/head.txt"; dbs > "$out/dbs-before.txt"
rel=test-results/qa-integration-$$.json
npm run -s test:integration -- --reporter=dot --reporter=json --outputFile.json="$rel" "$@" > "$out/integration.log" 2>&1; rc=$?
mv "$rel" "$out/report.json" 2>/dev/null
dbs > "$out/dbs-after.txt"
python3 - "$out/report.json" > "$out/tests.tsv" 2>/dev/null <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))
print("status\tfile\ttest")
for f in r["testResults"]:
    for t in f["assertionResults"]:
        print(f"{t['status']}\t{f['name'].split('/tests/integration/')[-1]}\t{t['fullName']}")
PY
echo "integration exit=$rc at=$(date -u +%FT%TZ) $(grep -E 'Tests ' "$out/integration.log" | tail -1 | tr -s ' ')" > "$out/exit"
