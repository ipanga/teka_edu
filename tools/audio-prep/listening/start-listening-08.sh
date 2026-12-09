#!/bin/bash
# Serves the Phase 08 site (07-D.1 kept + « Contrôle automatique », phase08/audioqa/site) on 127.0.0.1:<port>.
# Usage: start-listening-08.sh [4398|4810-4819]      Stop: kill "$(cat <EV>/phase08/audioqa/logs/server-<port>.pid)"
# Test builds only: TEKA_SITE08_DIR=<dir under phase08/audioqa/> overrides the served directory.
# Never touches 4397 (start-listening-08-4397-COORDINATOR.sh, coordinator only), never 4500/4501. Idempotent. On the
# chosen port it stops only an earlier 08 / 07-D.1 / 07-D test server identified by its own pid file AND command line;
# any other process on the port => nothing is changed.
set -u
PORT="${1:-4398}"
case "$PORT" in 4398|481[0-9]) ;; *) echo "port $PORT refusé (4398 ou 4810-4819 seulement)"; exit 2;; esac
R=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
E=$R/phase08/audioqa
SITE="${TEKA_SITE08_DIR:-$E/site}"
case "$SITE" in "$E"/*) ;; *) echo "dossier refusé (doit être sous $E) : $SITE"; exit 2;; esac
[ -f "$SITE/controle.html" ] && [ -f "$SITE/data-08.js" ] || { echo "site 08 absent : $SITE (construire avec build_site_08.py)"; exit 1; }
mkdir -p "$E/logs"
if [ -f "$E/logs/server-$PORT.pid" ] && ps -p "$(cat "$E/logs/server-$PORT.pid")" -o command= 2>/dev/null | grep -Eq "(http.server|serve_range.py) $PORT .*phase08/audioqa/site"; then
  if ps -p "$(cat "$E/logs/server-$PORT.pid")" -o command= | grep -q -- "--directory $SITE\$"; then echo "déjà en marche : http://127.0.0.1:$PORT/controle.html"; exit 0; fi
  kill "$(cat "$E/logs/server-$PORT.pid")"; sleep 1   # our own server, other 08 directory
fi
for prev in phase07d1 phase07d; do
  F=$R/$prev/audio/logs/server-$PORT.pid
  if [ -f "$F" ]; then P=$(cat "$F"); ps -p "$P" -o command= 2>/dev/null | grep -q "http.server $PORT .*$prev/audio/site" && kill "$P" && sleep 1; fi
done
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT occupé par un autre processus : rien changé"; exit 1; fi
# range-capable server (Safari/WebKit needs HTTP Range to seek inside WAV candidates)
nohup python3 "$(cd "$(dirname "$0")" && pwd)/serve_range.py" "$PORT" --bind 127.0.0.1 --directory "$SITE" > "$E/logs/server-$PORT.log" 2>&1 &
echo $! > "$E/logs/server-$PORT.pid"; sleep 1
curl -fsS "http://127.0.0.1:$PORT/data-08.js" 2>/dev/null | grep -q -m1 AUDIOQA_08 \
  && echo "prêt : http://127.0.0.1:$PORT/controle.html  (arrêt : kill \$(cat $E/logs/server-$PORT.pid))" \
  || { echo "échec : la page 08 ne répond pas sur $PORT"; exit 1; }
