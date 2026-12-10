#!/bin/bash
# Serves the Phase 08.3 risk-based listening site (phase083/review/site) on 127.0.0.1:<port> (default 4399).
#   tools/audio-prep/listening/start-listening-083.sh            # owner page, port 4399 (coordinator switches the port)
#   tools/audio-prep/listening/start-listening-083.sh 4421       # test port (review stream: 4421-4429 only)
# Never touches 4397 / 4398 / 4500 / 4501. If the port is already taken by ANY other process (for example the 08.2 page
# still running on 4399) nothing is changed: stop that server first, deliberately. Idempotent; stops nothing.
# Stop: kill "$(cat <EV>/phase083/review/logs/server-<port>.pid)"
set -u
PORT=${1:-4399}
case "$PORT" in 4399|442[1-9]) ;; *) echo "port refusé : $PORT (4399 ou 4421-4429)"; exit 1;; esac
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/review
SITE=$E/site
[ -f "$SITE/ecoute.html" ] && [ -f "$SITE/data-083.js" ] || { echo "site 08.3 absent : $SITE (build_site_083.py)"; exit 1; }
mkdir -p "$E/logs"
PIDF=$E/logs/server-$PORT.pid
if [ -f "$PIDF" ] && ps -p "$(cat "$PIDF")" -o command= 2>/dev/null | grep -q "serve_range.py $PORT .*phase083/review/site"; then
  echo "déjà en marche : http://127.0.0.1:$PORT/ecoute.html"; exit 0
fi
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT occupé par un autre processus : rien changé"; exit 1; fi
nohup python3 "$(cd "$(dirname "$0")" && pwd)/serve_range.py" "$PORT" --bind 127.0.0.1 --directory "$SITE" > "$E/logs/server-$PORT.log" 2>&1 &
echo $! > "$PIDF"; sleep 1
curl -fsS "http://127.0.0.1:$PORT/data-083.js" 2>/dev/null | head -c 200 | grep -q -m1 ECOUTE_083 \
  && echo "prêt : http://127.0.0.1:$PORT/ecoute.html  (arrêt : kill \$(cat $PIDF))" \
  || { echo "échec : la page 08.3 ne répond pas sur $PORT"; exit 1; }
