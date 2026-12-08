#!/bin/bash
# QA stream 07-B.1: local app instances on disposable clones of the owner preview DB (read via pg_dump only).
# usage:
#   instance.sh clone <db>                          create <db> (teka_test_p07b1_qa*) from teka_test_p07a_owner if absent
#   instance.sh start <port> <db> <build> <day> [v2|v1]   serve <build>/server.js (v1: V2 + editorial features OFF)
#                                                          QA_DB_PORT=<n>: connect through a local counting proxy
#   instance.sh stop <port>   |   instance.sh drop <db>   |   instance.sh reset-limits <db>
set -euo pipefail; umask 077
Q=/Users/Apple/Documents/AppDev/Flutter/teka_edu-qa-p07b1
P=/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview
NODE=/Users/Apple/.nvm/versions/node/v24.23.0/bin/node
source "$P/private/cluster.env"
base=${DATABASE_ADMIN_URL%/*}
PSQL="/opt/homebrew/bin/psql -X -w -q -t -A -v ON_ERROR_STOP=1"
okdb() { [[ "$1" =~ ^teka_test_p07b1_qa[a-z0-9_]*$ ]] || { echo "refused db name" >&2; exit 2; }; }
okport() { [[ "$1" = 4601 || "$1" = 4641 ]] || { echo "refused port (4601/4641 only)" >&2; exit 2; }; }
case "${1:-}" in
clone)
  okdb "$2"
  if [ "$($PSQL -d "$DATABASE_ADMIN_URL" -c "select count(*) from pg_database where datname='$2'")" = 0 ]; then
    dump=$(mktemp "$Q/private/dump.XXXXXX"); trap 'rm -f "$dump"' EXIT
    /opt/homebrew/bin/pg_dump -w -Fc -d "$base/teka_test_p07a_owner" -f "$dump"
    $PSQL -d "$DATABASE_ADMIN_URL" -c "create database $2 owner teka_migrator encoding 'UTF8' template template0"
    $PSQL -d "$DATABASE_ADMIN_URL" -c "revoke all on database $2 from public; grant connect, temporary on database $2 to teka_migrator; grant connect on database $2 to teka_app"
    /opt/homebrew/bin/pg_restore -w --exit-on-error --single-transaction -d "$base/$2" "$dump"
  fi
  $PSQL -d "$base/$2" -c "select current_database(), public.teka_database_purpose_class()";;
start)
  port=$2 db=$3 build=$4 day=$5 mode=${6:-v2}; okport "$port"; okdb "$db"
  [ -f "$build/server.js" ] || { echo "no server.js in build" >&2; exit 2; }
  [[ "$day" =~ ^20[0-9]{2}-[01][0-9]-[0-3][0-9]$ ]] || { echo "bad day" >&2; exit 2; }
  ! /usr/sbin/lsof -nP -iTCP:$port -sTCP:LISTEN -t >/dev/null || { echo "port $port busy" >&2; exit 1; }
  envfile=$(mktemp "$Q/private/env.XXXXXX")
  python3 - "$P/private/app-env.json" "$envfile" "$day" "$mode" "$port" "$db" <<'PY'
import json,sys,shlex
src,out,day,mode,port,db=sys.argv[1:7]
e={k:v for k,v in json.load(open(src)).items() if not k.startswith("__")}
e["DATABASE_URL"]=e["DATABASE_URL"].rsplit("/",1)[0]+"/"+db
import os,re
if os.environ.get("QA_DB_PORT","").isdigit():  # TD-14 counting proxy (pg-count-proxy.mjs), loopback only
    e["DATABASE_URL"]=re.sub(r"@127\.0\.0\.1:\d+/", "@127.0.0.1:"+os.environ["QA_DB_PORT"]+"/", e["DATABASE_URL"])
if mode=="v1":
    for k in ("TEKA_V2_FOUNDATION","TEKA_EDITORIAL_FEATURE","TEKA_V2_PILOT_MEDIA_ROOT","TEKA_V2_PILOT_MEDIA_MANIFESTS"): e.pop(k,None)
e.update(NODE_ENV="production",PORT=port,HOSTNAME="localhost",APP_ORIGIN=f"http://localhost:{port}",BETTER_AUTH_URL=f"http://localhost:{port}",TEKA_V2_PILOT_FIXTURE_DAY=day)
open(out,"w").write("".join(f"export {k}={shlex.quote(str(v))}\n" for k,v in e.items()))
PY
  ( set -a; source "$envfile"; rm -f "$envfile"; cd "$build"; PATH=/usr/bin:/bin nohup "$NODE" server.js >>"$Q/logs/app-$port.log" 2>&1 & echo $! > "$Q/app-$port.pid" )
  for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:$port/api/health/ready)" = 200 ] && { echo "app ready on $port db=$db day=$day mode=$mode"; exit 0; }; sleep 0.5; done
  echo "app not ready on $port" >&2; exit 1;;
stop)
  okport "$2"
  if [ -s "$Q/app-$2.pid" ]; then pid=$(cat "$Q/app-$2.pid"); kill "$pid" 2>/dev/null || true
    for i in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done; fi
  rm -f "$Q/app-$2.pid"; echo "stopped $2";;
reset-limits)
  okdb "$2"; $PSQL -d "$base/$2" -c "select 1/(public.teka_database_purpose_class()='fictional_fixture')::int; delete from public.auth_rate_limit" >/dev/null; echo reset;;
drop) okdb "$2"; $PSQL -d "$DATABASE_ADMIN_URL" -c "drop database if exists $2" && echo dropped;;
*) echo "usage" >&2; exit 2;;
esac
