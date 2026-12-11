#!/bin/bash
# Phase 09-A app stream: LOCAL standalone build and app instance for the canonical pilot rig (rig-db.ts). Never production.
# usage: rig-app.sh build <dest>                       next build of this worktree (no runtime env) copied to <dest>
#        rig-app.sh start <port 4551-4559> <db teka_test_p09a_*> <build> <release media store>
#        rig-app.sh stop <port>
set -euo pipefail; umask 077
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/app; P=/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview
NODE=/Users/Apple/.nvm/versions/node/v24.23.0/bin/node; W=$(cd "$(dirname "$0")/../../.." && pwd); mkdir -p "$E/logs" "$E/run"
okport() { [[ "$1" =~ ^455[1-9]$ ]] || { echo "refused port (4551-4559 only)" >&2; exit 2; }; }
case "${1:-}" in
build)
  dest=$2; for f in .env .env.local .env.production .env.production.local; do [ ! -e "$W/$f" ] || { echo "worktree has $f" >&2; exit 1; }; done
  cd "$W"; env -i HOME="$HOME" PATH="$(dirname "$NODE"):/usr/bin:/bin" TMPDIR="${TMPDIR:-/tmp}" NEXT_TELEMETRY_DISABLED=1 "$NODE" node_modules/next/dist/bin/next build
  [ -f .next/standalone/server.js ]; rm -rf "$dest"; cp -R .next/standalone "$dest"; rm -f "$dest/.env"
  rm -rf "$dest/.next/static" "$dest/public"; cp -R .next/static "$dest/.next/static"; [ ! -d public ] || cp -R public "$dest/public"
  echo "built $(git rev-parse HEAD) -> $dest";;
start)
  port=$2 db=$3 build=$4 store=$5; okport "$port"; [[ "$db" =~ ^teka_test_p09a_[a-z0-9_]+$ ]] || { echo "refused db" >&2; exit 2; }
  [ -f "$build/server.js" ] && [ -d "$store" ] || { echo "no build/store" >&2; exit 2; }
  ! /usr/sbin/lsof -nP -iTCP:$port -sTCP:LISTEN -t >/dev/null || { echo "port $port busy" >&2; exit 1; }
  envfile=$(mktemp "$E/run/env.XXXXXX")
  python3 - "$P/private/app-env.json" "$envfile" "$port" "$db" "$store" <<'PY'
import json,sys,shlex
src,out,port,db,store=sys.argv[1:6]
e={k:v for k,v in json.load(open(src)).items() if not k.startswith("__")}
for k in list(e):
    if k.startswith(("TEKA_V2_FOUNDATION","TEKA_V2_PILOT_","TEKA_EDITORIAL","TEKA_SUPERADMIN")): e.pop(k)
e["DATABASE_URL"]=e["DATABASE_URL"].rsplit("/",1)[0]+"/"+db
e.update(NODE_ENV="production",TEKA_ENV="test",PORT=port,HOSTNAME="localhost",APP_ORIGIN=f"http://localhost:{port}",BETTER_AUTH_URL=f"http://localhost:{port}",
         TEKA_V2_RELEASE="canonical_pilot",TEKA_V2_RELEASE_CONFIRM="invited_households_only",TEKA_V2_RELEASE_MEDIA_ROOT=store)
open(out,"w").write("".join(f"export {k}={shlex.quote(str(v))}\n" for k,v in e.items()))
PY
  ( set -a; source "$envfile"; rm -f "$envfile"; cd "$build"; PATH=/usr/bin:/bin nohup "$NODE" server.js >>"$E/logs/app-$port.log" 2>&1 & echo $! > "$E/run/app-$port.pid" )
  for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:$port/api/health/ready)" = 200 ] && { echo "app ready on $port db=$db"; exit 0; }; sleep 0.5; done
  echo "app not ready on $port" >&2; exit 1;;
stop)
  okport "$2"
  if [ -s "$E/run/app-$2.pid" ]; then pid=$(cat "$E/run/app-$2.pid"); kill "$pid" 2>/dev/null || true
    for i in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done; fi
  rm -f "$E/run/app-$2.pid"; echo "stopped $2";;
*) echo usage >&2; exit 2;;
esac
