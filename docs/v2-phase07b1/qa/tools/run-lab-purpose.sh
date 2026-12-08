#!/bin/bash
# TEKA-V2-P07B.1 QA: runs tests/integration/production-purpose.test.ts (21 cases, skipped by default) the only way it
# is allowed to run: on a DEDICATED DISPOSABLE local PostgreSQL 17 cluster named teka_s3_lab (no teka_dev database),
# created here under the QA runtime folder on 127.0.0.1:45541, then stopped and deleted. Never another cluster.
# usage: run-lab-purpose.sh <out-dir>
set -uo pipefail; umask 077
out=$1; TOOLS=$(cd "$(dirname "$0")" && pwd)
Q=/Users/Apple/Documents/AppDev/Flutter/teka_edu-qa-p07b1; LAB=$Q/lab-s3; PORT=45541
PG=/opt/homebrew/opt/postgresql@17/bin
mkdir -p "$out"; rm -f "$out/exit"
[ -e "$LAB" ] && { echo "exit=2 lab dir exists" > "$out/exit"; exit 2; }
mkdir -p "$LAB"; chmod 700 "$LAB"
pw=$(openssl rand -hex 24); printf '%s' "$pw" > "$LAB/pw"
"$PG/initdb" -D "$LAB/data" -U teka_lab_admin --auth=scram-sha-256 --pwfile="$LAB/pw" -E UTF8 --locale=C > "$out/initdb.log" 2>&1 || { echo "exit=3 initdb" > "$out/exit"; exit 3; }
"$PG/pg_ctl" -D "$LAB/data" -l "$LAB/pg.log" -o "-p $PORT -c listen_addresses=127.0.0.1 -c cluster_name=teka_s3_lab -c unix_socket_directories=$LAB" -w start > "$out/pgctl.log" 2>&1 || { echo "exit=3 start" > "$out/exit"; exit 3; }
cleanup() { "$PG/pg_ctl" -D "$LAB/data" -m fast -w stop >> "$out/pgctl.log" 2>&1; rm -rf "$LAB"; }
trap cleanup EXIT
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1; set +a
export DATABASE_ADMIN_URL="postgres://teka_lab_admin:$pw@127.0.0.1:$PORT/postgres" TEKA_PRODUCTION_PURPOSE_LAB=1
"$PG/psql" "$DATABASE_ADMIN_URL" -At -c "select current_setting('cluster_name'), version()" > "$out/cluster.txt" 2>&1
QA_SKIP_ENV=1 bash "$TOOLS/run-integration.sh" "$out" tests/integration/production-purpose.test.ts
