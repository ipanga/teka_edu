#!/bin/bash
# PREPARED BY THE AUDIO STREAM, TO BE RUN BY THE COORDINATOR ONLY.
# Switches http://127.0.0.1:4397/ from the 07-C site to the 07-D site (phase07d/audio/site). Nothing is deleted.
# Rollback: kill "$(cat <EV>/phase07d/audio/logs/server-4397.pid)", then run
#   /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/audio/start-listening.sh
set -u
C=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/audio
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/audio
mkdir -p "$E/logs"
if [ -f "$E/logs/server-4397.pid" ] && ps -p "$(cat "$E/logs/server-4397.pid")" -o command= 2>/dev/null | grep -q "http.server 4397.*phase07d/audio/site"; then
  echo "déjà en marche : http://127.0.0.1:4397/"; exit 0
fi
if [ -f "$C/logs/server-4397.pid" ]; then
  P=$(cat "$C/logs/server-4397.pid")
  if ps -p "$P" -o command= 2>/dev/null | grep -q "http.server 4397"; then kill "$P"; sleep 1; fi
fi
if lsof -nP -iTCP:4397 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "4397 est encore occupé par un autre processus : rien changé."; lsof -nP -iTCP:4397 -sTCP:LISTEN; exit 1
fi
nohup python3 -m http.server 4397 --bind 127.0.0.1 --directory "$E/site" > "$E/logs/server-4397.log" 2>&1 &
echo $! > "$E/logs/server-4397.pid"
sleep 1
curl -fsS -o /dev/null http://127.0.0.1:4397/ && curl -fsS http://127.0.0.1:4397/data.js 2>/dev/null | grep -q -m1 LISTENING_07D \
  && echo "prêt : http://127.0.0.1:4397/ (07-D)  arrêt : kill \$(cat $E/logs/server-4397.pid)" \
  || { echo "échec : la page 07-D ne répond pas sur 4397"; exit 1; }
