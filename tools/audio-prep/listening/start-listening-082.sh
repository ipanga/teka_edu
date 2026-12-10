#!/bin/bash
# Serves the Phase 08.2 focused review site (phase082/verifier/site) on 127.0.0.1:4399 ONLY.
# Never touches 4397 / 4398 (Phase 08 sites) nor 4500/4501. Idempotent; stops only its own earlier server (pid file +
# command line). Stop: kill "$(cat <EV>/phase082/verifier/logs/server-4399.pid)"
set -u
PORT=4399
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/verifier
SITE=$E/site
[ -f "$SITE/verification.html" ] && [ -f "$SITE/data-082.js" ] || { echo "site 08.2 absent : $SITE (build_site_082.py)"; exit 1; }
mkdir -p "$E/logs"
PIDF=$E/logs/server-$PORT.pid
if [ -f "$PIDF" ] && ps -p "$(cat "$PIDF")" -o command= 2>/dev/null | grep -q "serve_range.py $PORT .*phase082/verifier/site"; then
  echo "déjà en marche : http://127.0.0.1:$PORT/verification.html"; exit 0
fi
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT occupé par un autre processus : rien changé"; exit 1; fi
nohup python3 "$(cd "$(dirname "$0")" && pwd)/serve_range.py" "$PORT" --bind 127.0.0.1 --directory "$SITE" > "$E/logs/server-$PORT.log" 2>&1 &
echo $! > "$PIDF"; sleep 1
curl -fsS "http://127.0.0.1:$PORT/data-082.js" 2>/dev/null | grep -q -m1 VERIF_082 \
  && echo "prêt : http://127.0.0.1:$PORT/verification.html  (arrêt : kill \$(cat $PIDF))" \
  || { echo "échec : la page 08.2 ne répond pas sur $PORT"; exit 1; }
