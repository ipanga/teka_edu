#!/bin/bash
# Serves the Phase 09-A full pilot listening site (phase09a/audio/site) on 127.0.0.1:<port>.
#   tools/audio-prep/listening/start-listening-09a.sh 4399   # owner page (the coordinator switches 4399 deliberately)
#   tools/audio-prep/listening/start-listening-09a.sh 4441   # test ports of the audio stream: 4441-4449
# Never touches 4397 / 4398 / 4500. If the port is already taken by ANY other process (for example the 08.3 page on
# 4399) nothing is changed: stop that server first, deliberately. Idempotent; stops nothing.
# Decisions are kept in the browser under a storage key that does not depend on the build (« teka-ecoute-09a/v1 »):
# a rebuilt page keeps every decision whose sha256 still exists. Export them regularly anyway.
# Stop: kill "$(cat <EV>/phase09a/audio/logs/server-<port>.pid)"
set -u
PORT=${1:?usage: start-listening-09a.sh <port>}
case "$PORT" in 4399|444[1-9]) ;; *) echo "port refusé : $PORT (4399 ou 4441-4449)"; exit 1;; esac
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio
SITE=$E/site
[ -f "$SITE/pilote.html" ] && [ -f "$SITE/data-09a.js" ] || { echo "site 09-A absent : $SITE (build_site_09a.py)"; exit 1; }
mkdir -p "$E/logs"
PIDF=$E/logs/server-$PORT.pid
if [ -f "$PIDF" ] && ps -p "$(cat "$PIDF")" -o command= 2>/dev/null | grep -q "serve_range.py $PORT .*phase09a/audio/site"; then
  echo "déjà en marche : http://127.0.0.1:$PORT/pilote.html"; exit 0
fi
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT occupé par un autre processus : rien changé"; exit 1; fi
nohup python3 "$(cd "$(dirname "$0")" && pwd)/serve_range.py" "$PORT" --bind 127.0.0.1 --directory "$SITE" > "$E/logs/server-$PORT.log" 2>&1 &
echo $! > "$PIDF"; sleep 1
curl -fsS "http://127.0.0.1:$PORT/data-09a.js" 2>/dev/null | head -c 200 | grep -q -m1 ECOUTE_09A \
  && echo "prêt : http://127.0.0.1:$PORT/pilote.html · comparaison.html · references.html  (arrêt : kill \$(cat $PIDF))" \
  || { echo "échec : la page 09-A ne répond pas sur $PORT"; exit 1; }
