#!/bin/bash
# PREPARED BY THE AUDIO STREAM, TO BE RUN BY THE COORDINATOR ONLY (not run by the audio stream).
# Switches http://127.0.0.1:4397/ from the 07-D site (phase07d/audio/site) to the 07-D.1 site (phase07d1/audio/site).
# Idempotent; nothing is deleted; kills ONLY the 07-D server identified by phase07d/audio/logs/server-4397.pid AND its
# command line (http.server 4397 ... phase07d/audio/site). Any other process on 4397 => nothing is changed.
# septembre/: the coordinator creates the symlink <EV07D1>/site/septembre (as for 07-D); this script only reports it.
# Rollback: kill "$(cat <EV>/phase07d1/audio/logs/server-4397.pid)", then run
#   /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/audio/start-listening.sh
set -u
D=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/audio
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/audio
mkdir -p "$E/logs"
if [ -f "$E/logs/server-4397.pid" ] && ps -p "$(cat "$E/logs/server-4397.pid")" -o command= 2>/dev/null | grep -q "http.server 4397 .*phase07d1/audio/site"; then
  echo "déjà en marche : http://127.0.0.1:4397/ (07-D.1)"; exit 0
fi
if [ -f "$D/logs/server-4397.pid" ]; then
  P=$(cat "$D/logs/server-4397.pid")
  if ps -p "$P" -o command= 2>/dev/null | grep -q "http.server 4397 .*phase07d/audio/site"; then kill "$P"; sleep 1; fi
fi
if lsof -nP -iTCP:4397 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "4397 est encore occupé par un autre processus : rien changé."; lsof -nP -iTCP:4397 -sTCP:LISTEN; exit 1
fi
[ -e "$E/site/septembre" ] || echo "note : $E/site/septembre absent (lien à créer par le coordinateur)"
nohup python3 -m http.server 4397 --bind 127.0.0.1 --directory "$E/site" > "$E/logs/server-4397.log" 2>&1 &
echo $! > "$E/logs/server-4397.pid"
sleep 1
curl -fsS -o /dev/null http://127.0.0.1:4397/ && curl -fsS http://127.0.0.1:4397/data.js 2>/dev/null | grep -q -m1 LISTENING_07D1 \
  && echo "prêt : http://127.0.0.1:4397/ (07-D.1)  arrêt : kill \$(cat $E/logs/server-4397.pid)" \
  || { echo "échec : la page 07-D.1 ne répond pas sur 4397"; exit 1; }
