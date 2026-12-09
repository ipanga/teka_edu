#!/bin/bash
# TEKA-V2-P07D.1 player/compat stream: OWN local app instances for the TD-32 app-rollback demonstration.
# Ports 4720-4729 only; databases teka_test_p07d1_player* only (disposable clones of the QA clone teka_test_p07b1_qa,
# dumped while holding the shared e2e lock, never the owner-preview database). Read-only use of the owner-preview env.
# usage:
#   instance.sh clone <db>                      create <db> from teka_test_p07b1_qa (takes / releases the e2e lock)
#   instance.sh migrate <db>                    apply this worktree's pending migrations as teka_migrator
#   instance.sh start <port> <db> <build> <day> [v2|v1]
#   instance.sh stop <port>  |  instance.sh drop <db>  |  instance.sh preflight <db> [--accept-not-assessed-hidden]
set -euo pipefail; umask 077
P=/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/player/rollback
LOCK=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/locks/e2e-4601
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
NODE=/Users/Apple/.nvm/versions/node/v24.23.0/bin/node
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
mkdir -p "$EV/run" "$EV/logs"
source "$P/private/cluster.env"
base=${DATABASE_ADMIN_URL%/*}
hostport=${base#*@}
MIG="postgres://teka_migrator:${TEKA_DB_MIGRATOR_PASSWORD}@${hostport}"
PSQL="/opt/homebrew/bin/psql -X -w -q -t -A -v ON_ERROR_STOP=1"
okdb() { [[ "$1" =~ ^teka_test_p07d1_player[a-z0-9_]*$ ]] || { echo "refused db name" >&2; exit 2; }; }
okport() { [[ "$1" =~ ^472[0-9]$ ]] || { echo "refused port (4720-4729 only)" >&2; exit 2; }; }
case "${1:-}" in
clone)
  okdb "$2"
  [ "$($PSQL -d "$DATABASE_ADMIN_URL" -c "select count(*) from pg_database where datname='$2'")" = 0 ] || { echo "exists" >&2; exit 1; }
  until mkdir "$LOCK" 2>/dev/null; do echo "waiting for the e2e lock" >&2; sleep 120; done
  dump=$(mktemp "$EV/run/dump.XXXXXX"); trap 'rm -f "$dump"; rmdir "$LOCK" 2>/dev/null || true' EXIT
  /opt/homebrew/bin/pg_dump -w -Fc -d "$base/teka_test_p07b1_qa" -f "$dump"
  rmdir "$LOCK"
  $PSQL -d "$DATABASE_ADMIN_URL" -c "create database $2 owner teka_migrator encoding 'UTF8' template template0"
  $PSQL -d "$DATABASE_ADMIN_URL" -c "revoke all on database $2 from public; grant connect, temporary on database $2 to teka_migrator; grant connect on database $2 to teka_app"
  /opt/homebrew/bin/pg_restore -w --exit-on-error --single-transaction -d "$base/$2" "$dump"
  $PSQL -d "$base/$2" -c "select current_database(), public.teka_database_purpose_class(), (select count(*) from drizzle.__drizzle_migrations)";;
migrate)
  okdb "$2"
  ( cd "$REPO"; DATABASE_MIGRATOR_URL="$MIG/$2" npx tsx scripts/db/migrate.ts );;
preflight)
  okdb "$2"; db=$2; shift 2
  ( cd "$REPO"; TEKA_PREFLIGHT_DATABASE_URL="$MIG/$db" npx tsx scripts/v2/rollback-preflight.ts --target 07c "$@" );;
start)
  port=$2 db=$3 build=$4 day=$5 mode=${6:-v2}; okport "$port"; okdb "$db"
  [ -f "$build/server.js" ] || { echo "no server.js in build" >&2; exit 2; }
  ! /usr/sbin/lsof -nP -iTCP:$port -sTCP:LISTEN -t >/dev/null || { echo "port $port busy" >&2; exit 1; }
  envfile=$(mktemp "$EV/run/env.XXXXXX")
  python3 - "$P/private/app-env.json" "$envfile" "$day" "$mode" "$port" "$db" <<'PY'
import json,sys,shlex
src,out,day,mode,port,db=sys.argv[1:7]
e={k:v for k,v in json.load(open(src)).items() if not k.startswith("__")}
e["DATABASE_URL"]=e["DATABASE_URL"].rsplit("/",1)[0]+"/"+db
if mode=="v1":
    for k in ("TEKA_V2_FOUNDATION","TEKA_EDITORIAL_FEATURE","TEKA_V2_PILOT_MEDIA_ROOT","TEKA_V2_PILOT_MEDIA_MANIFESTS"): e.pop(k,None)
e.update(NODE_ENV="production",PORT=port,HOSTNAME="localhost",APP_ORIGIN=f"http://localhost:{port}",BETTER_AUTH_URL=f"http://localhost:{port}",TEKA_V2_PILOT_FIXTURE_DAY=day)
open(out,"w").write("".join(f"export {k}={shlex.quote(str(v))}\n" for k,v in e.items()))
PY
  ( set -a; source "$envfile"; rm -f "$envfile"; cd "$build"; PATH=/usr/bin:/bin nohup "$NODE" server.js >>"$EV/logs/app-$port.log" 2>&1 & echo $! > "$EV/run/app-$port.pid" )
  for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:$port/api/health/ready)" = 200 ] && { echo "app ready on $port db=$db build=$(basename "$build") day=$day mode=$mode"; exit 0; }; sleep 0.5; done
  echo "app not ready on $port" >&2; exit 1;;
stop)
  okport "$2"
  if [ -s "$EV/run/app-$2.pid" ]; then pid=$(cat "$EV/run/app-$2.pid"); kill "$pid" 2>/dev/null || true
    for i in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done; fi
  rm -f "$EV/run/app-$2.pid"; echo "stopped $2";;
drop) okdb "$2"; $PSQL -d "$DATABASE_ADMIN_URL" -c "drop database if exists $2" && echo dropped;;
*) echo "usage" >&2; exit 2;;
esac
