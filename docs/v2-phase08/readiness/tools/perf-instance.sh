#!/bin/bash
# Phase 08 R44: one local app instance of a standalone build on a disposable clone of the owner preview DB (read via
# pg_dump only), port 4830 only, database teka_test_p08relfix_perf only. Derived from docs/v2-phase07b1/qa/tools/instance.sh.
#   perf-instance.sh build <worktree> <dest>     standalone build (no runtime env) copied to <dest>
#   perf-instance.sh clone | drop                the disposable database
#   perf-instance.sh start <build> <day>         serve on 4830 with TEKA_V2_PILOT_FIXTURE_DAY=<day> (V2 fixture mode)
#   perf-instance.sh stop | reset-limits
set -euo pipefail; umask 077
EVD=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/relfix/r44
P=/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview
NODE=/Users/Apple/.nvm/versions/node/v24.23.0/bin/node
DB=teka_test_p08relfix_perf; PORT=4830
mkdir -p "$EVD/private" "$EVD/logs"; chmod 700 "$EVD/private"
source "$P/private/cluster.env"
base=${DATABASE_ADMIN_URL%/*}
PSQL="/opt/homebrew/bin/psql -X -w -q -t -A -v ON_ERROR_STOP=1"
case "${1:-}" in
build)
  wt=$2; dest=$3
  for f in .env .env.local .env.production .env.production.local; do [ ! -e "$wt/$f" ] || { echo "worktree has $f; refusing" >&2; exit 1; }; done
  cd "$wt"; env -i HOME="$HOME" PATH="$(dirname "$NODE"):/usr/bin:/bin" TMPDIR="${TMPDIR:-/tmp}" NEXT_TELEMETRY_DISABLED=1 "$NODE" node_modules/next/dist/bin/next build
  out="$wt/.next/standalone"; [ -f "$out/server.js" ]
  rm -f "$out/.env"; rm -rf "$dest"; cp -R "$out" "$dest"
  rm -rf "$dest/.next/static" "$dest/public"; cp -R "$wt/.next/static" "$dest/.next/static"
  [ ! -d "$wt/public" ] || cp -R "$wt/public" "$dest/public"
  mkdir -p "$dest/content/v2/pilot"; cp "$wt"/content/v2/pilot/*.json "$dest/content/v2/pilot/"
  echo "$dest";;
clone)
  if [ "$($PSQL -d "$DATABASE_ADMIN_URL" -c "select count(*) from pg_database where datname='$DB'")" = 0 ]; then
    dump=$(mktemp "$EVD/private/dump.XXXXXX"); trap 'rm -f "$dump"' EXIT
    /opt/homebrew/bin/pg_dump -w -Fc -d "$base/teka_test_p07a_owner" -f "$dump"
    $PSQL -d "$DATABASE_ADMIN_URL" -c "create database $DB owner teka_migrator encoding 'UTF8' template template0"
    $PSQL -d "$DATABASE_ADMIN_URL" -c "revoke all on database $DB from public; grant connect, temporary on database $DB to teka_migrator; grant connect on database $DB to teka_app"
    /opt/homebrew/bin/pg_restore -w --exit-on-error --single-transaction -d "$base/$DB" "$dump"
  fi
  $PSQL -d "$base/$DB" -c "select current_database(), public.teka_database_purpose_class()";;
start)
  build=$2 day=$3
  [ -f "$build/server.js" ] || { echo "no server.js in build" >&2; exit 2; }
  [[ "$day" =~ ^20[0-9]{2}-[01][0-9]-[0-3][0-9]$ ]] || { echo "bad day" >&2; exit 2; }
  ! /usr/sbin/lsof -nP -iTCP:$PORT -sTCP:LISTEN -t >/dev/null || { echo "port $PORT busy" >&2; exit 1; }
  envfile=$(mktemp "$EVD/private/env.XXXXXX")
  python3 - "$P/private/app-env.json" "$envfile" "$day" "$PORT" "$DB" <<'PY'
import json, shlex, sys
src, out, day, port, db = sys.argv[1:6]
e = {k: v for k, v in json.load(open(src)).items() if not k.startswith("__")}
e["DATABASE_URL"] = e["DATABASE_URL"].rsplit("/", 1)[0] + "/" + db
e.update(NODE_ENV="production", PORT=port, HOSTNAME="localhost", APP_ORIGIN=f"http://localhost:{port}", BETTER_AUTH_URL=f"http://localhost:{port}", TEKA_V2_PILOT_FIXTURE_DAY=day)
open(out, "w").write("".join(f"export {k}={shlex.quote(str(v))}\n" for k, v in e.items()))
PY
  ( set -a; source "$envfile"; rm -f "$envfile"; cd "$build"; PATH=/usr/bin:/bin nohup "$NODE" server.js >>"$EVD/logs/app-$PORT.log" 2>&1 & echo $! > "$EVD/private/app-$PORT.pid" )
  for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:$PORT/api/health/ready)" = 200 ] && { echo "app ready on $PORT day=$day"; exit 0; }; sleep 0.5; done
  echo "app not ready on $PORT" >&2; exit 1;;
stop)
  if [ -s "$EVD/private/app-$PORT.pid" ]; then pid=$(cat "$EVD/private/app-$PORT.pid"); kill "$pid" 2>/dev/null || true
    for i in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done; fi
  rm -f "$EVD/private/app-$PORT.pid"; echo "stopped $PORT";;
reset-limits)
  $PSQL -d "$base/$DB" -c "select 1/(public.teka_database_purpose_class()='fictional_fixture')::int; delete from public.auth_rate_limit" >/dev/null; echo reset;;
drop) $PSQL -d "$DATABASE_ADMIN_URL" -c "drop database if exists $DB" && echo dropped;;
*) echo "usage" >&2; exit 2;;
esac
