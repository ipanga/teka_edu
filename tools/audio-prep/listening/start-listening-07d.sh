#!/bin/bash
# Serves the Phase 07-D comparison site (phase07d/audio/site) on 127.0.0.1:<port> (default 4398, the audio test port).
# Usage: start-listening-07d.sh [4398|4710-4719]      Stop: kill "$(cat <EV>/logs/server-<port>.pid)"
# Never touches 4397 (use start-listening-07d-4397-COORDINATOR.sh, coordinator only). On 4398 it stops only the 07-C
# test server, identified by its own pid file and command line; any other process on the port => nothing is changed.
set -u
PORT="${1:-4398}"
case "$PORT" in 4398|471[0-9]) ;; *) echo "port $PORT refusé (4398 ou 4710-4719 seulement)"; exit 2;; esac
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/audio
C=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/audio/logs/server-$PORT.pid
mkdir -p "$E/logs"
if [ -f "$E/logs/server-$PORT.pid" ] && ps -p "$(cat "$E/logs/server-$PORT.pid")" -o command= 2>/dev/null | grep -q "http.server $PORT.*phase07d/audio/site"; then
  echo "déjà en marche : http://127.0.0.1:$PORT/"; exit 0
fi
if [ -f "$C" ]; then P=$(cat "$C"); ps -p "$P" -o command= 2>/dev/null | grep -q "http.server $PORT .*phase07c/audio/site" && kill "$P" && sleep 1; fi
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT occupé par un autre processus : rien changé"; exit 1; fi
nohup python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$E/site" > "$E/logs/server-$PORT.log" 2>&1 &
echo $! > "$E/logs/server-$PORT.pid"; sleep 1
curl -fsS "http://127.0.0.1:$PORT/data.js" 2>/dev/null | grep -q -m1 LISTENING_07D \
  && echo "prêt : http://127.0.0.1:$PORT/  (arrêt : kill \$(cat $E/logs/server-$PORT.pid))" \
  || { echo "échec : la page 07-D ne répond pas sur $PORT"; exit 1; }
