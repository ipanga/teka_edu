#!/bin/bash
# Serves the Phase 07-D.1 comparison site (phase07d1/audio/site) on 127.0.0.1:<port> (default 4398, the audio test port).
# Usage: start-listening-07d1.sh [4398|4710-4719]      Stop: kill "$(cat <EV>/logs/server-<port>.pid)"
# Never touches 4397 (use start-listening-07d1-4397-COORDINATOR.sh, coordinator only). Idempotent. On the chosen port
# it stops only an earlier 07-D / 07-C test server identified by its own pid file AND command line; any other process
# on the port => nothing is changed.
set -u
PORT="${1:-4398}"
case "$PORT" in 4398|471[0-9]) ;; *) echo "port $PORT refusé (4398 ou 4710-4719 seulement)"; exit 2;; esac
R=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
E=$R/phase07d1/audio
mkdir -p "$E/logs"
if [ -f "$E/logs/server-$PORT.pid" ] && ps -p "$(cat "$E/logs/server-$PORT.pid")" -o command= 2>/dev/null | grep -q "http.server $PORT .*phase07d1/audio/site"; then
  echo "déjà en marche : http://127.0.0.1:$PORT/"; exit 0
fi
for prev in phase07d phase07c; do
  F=$R/$prev/audio/logs/server-$PORT.pid
  if [ -f "$F" ]; then P=$(cat "$F"); ps -p "$P" -o command= 2>/dev/null | grep -q "http.server $PORT .*$prev/audio/site" && kill "$P" && sleep 1; fi
done
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT occupé par un autre processus : rien changé"; exit 1; fi
[ -e "$E/site/septembre" ] || echo "note : site/septembre absent (le coordinateur crée le lien)"
nohup python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$E/site" > "$E/logs/server-$PORT.log" 2>&1 &
echo $! > "$E/logs/server-$PORT.pid"; sleep 1
curl -fsS "http://127.0.0.1:$PORT/data.js" 2>/dev/null | grep -q -m1 LISTENING_07D1 \
  && echo "prêt : http://127.0.0.1:$PORT/  (arrêt : kill \$(cat $E/logs/server-$PORT.pid))" \
  || { echo "échec : la page 07-D.1 ne répond pas sur $PORT"; exit 1; }
