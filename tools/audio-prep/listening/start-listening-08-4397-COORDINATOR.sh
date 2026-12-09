#!/bin/bash
# PREPARED BY THE AUDIO-QA STREAM, TO BE RUN BY THE COORDINATOR ONLY (never run by the audio-QA stream).
# Switches http://127.0.0.1:4397/ from the 07-D.1 site (phase07d1/audio/site) to the 08 site (phase08/audioqa/site =
# 07-D.1 kept byte for byte except one banner line in index.html, + controle.html « Contrôle automatique »).
# Idempotent; nothing is deleted; kills ONLY the 07-D.1 server identified by phase07d1/audio/logs/server-4397.pid AND
# its command line (http.server 4397 ... phase07d1/audio/site). Any other process on 4397 => nothing is changed.
# Owner decisions: localStorage is per origin+key; the 07-D.1 page in the 08 site keeps its own key
# (teka-ecoute-07d1-<build>) on the same origin 127.0.0.1:4397, so unexported 07-D.1 answers remain visible there.
# septembre/: not part of the 08 site (07-D.1 had it as a coordinator-made symlink); this script only reports it.
# Rollback: kill "$(cat /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa/logs/server-4397.pid)",
#   then run /Users/Apple/.codex/worktrees/<07-D.1 worktree>/tools/audio-prep/listening/start-listening-07d1-4397-COORDINATOR.sh
#   or directly: nohup python3 -m http.server 4397 --bind 127.0.0.1 --directory <EV>/phase07d1/audio/site \
#     > <EV>/phase07d1/audio/logs/server-4397.log 2>&1 & echo $! > <EV>/phase07d1/audio/logs/server-4397.pid
set -u
D=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/audio
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa
[ -f "$E/site/controle.html" ] && [ -f "$E/site/data-08.js" ] || { echo "site 08 absent : $E/site (rien changé)"; exit 1; }
mkdir -p "$E/logs"
if [ -f "$E/logs/server-4397.pid" ] && ps -p "$(cat "$E/logs/server-4397.pid")" -o command= 2>/dev/null | grep -q "http.server 4397 .*phase08/audioqa/site\$"; then
  echo "déjà en marche : http://127.0.0.1:4397/ (08)"; exit 0
fi
if [ -f "$D/logs/server-4397.pid" ]; then
  P=$(cat "$D/logs/server-4397.pid")
  if ps -p "$P" -o command= 2>/dev/null | grep -q "http.server 4397 .*phase07d1/audio/site"; then kill "$P"; sleep 1; fi
fi
if lsof -nP -iTCP:4397 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "4397 est encore occupé par un autre processus : rien changé."; lsof -nP -iTCP:4397 -sTCP:LISTEN; exit 1
fi
nohup python3 -m http.server 4397 --bind 127.0.0.1 --directory "$E/site" > "$E/logs/server-4397.log" 2>&1 &
echo $! > "$E/logs/server-4397.pid"
sleep 1
curl -fsS -o /dev/null http://127.0.0.1:4397/ && curl -fsS http://127.0.0.1:4397/data-08.js 2>/dev/null | grep -q -m1 AUDIOQA_08 \
  && echo "prêt : http://127.0.0.1:4397/controle.html (08)  arrêt : kill \$(cat $E/logs/server-4397.pid)" \
  || { echo "échec : la page 08 ne répond pas sur 4397"; exit 1; }
