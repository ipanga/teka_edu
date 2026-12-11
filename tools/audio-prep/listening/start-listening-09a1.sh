#!/bin/bash
# Serves the Phase 09-A.1 site (critique.html + corrections.html) on 127.0.0.1:<port>.
#   tools/audio-prep/listening/start-listening-09a1.sh 4451 [<site dir>]
#   default site: <EV>/phase09a1/site/site  (draft: <EV>/phase09a1/site/site-draft)
# Ports: 4451-4459 (site stream tests) or 4399 (owner page, switched deliberately by the coordinator). Never touches
# 4397 / 4398 / 4500. If the port is taken by ANY other process nothing is changed. Idempotent; stops nothing.
# Server: serve_09a1.py = the 09-A range server (serve_range.py) + /src-audio/<sha256> from the builder's allowlist
# (<site>.audio-map.json) + the 09-A pages mounted read-only under /09a/ when phase09a/audio/site exists.
# Decisions: browser key « teka-ecoute-09a1/v1 »; reports: « teka-ecoute-09a1/corrections/v1 ». Export regularly.
# Stop: kill "$(cat <EV>/phase09a1/site/logs/server-<port>.pid)"
set -u
PORT=${1:?usage: start-listening-09a1.sh <port> [<site dir>]}
case "$PORT" in 4399|445[1-9]) ;; *) echo "port refusé : $PORT (4399 ou 4451-4459)"; exit 1;; esac
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
E=$EV/phase09a1/site
SITE=${2:-$E/site}
case "$(cd "$SITE" 2>/dev/null && pwd)" in "$E"/*) ;; *) echo "site refusé (hors $E) : $SITE"; exit 1;; esac
MAP=$SITE.audio-map.json
[ -f "$SITE/critique.html" ] && [ -f "$SITE/data-09a1.js" ] && [ -f "$MAP" ] || { echo "site 09-A.1 absent : $SITE (build_site_09a1.py)"; exit 1; }
MOUNT=()
[ -f "$EV/phase09a/audio/site/pilote.html" ] && MOUNT=(--mount "09a=$EV/phase09a/audio/site")
mkdir -p "$E/logs"
PIDF=$E/logs/server-$PORT.pid
if [ -f "$PIDF" ] && ps -p "$(cat "$PIDF")" -o command= 2>/dev/null | grep -q "serve_09a1.py $PORT "; then
  echo "déjà en marche : http://127.0.0.1:$PORT/index.html"; exit 0
fi
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT occupé par un autre processus : rien changé"; exit 1; fi
nohup python3 "$(cd "$(dirname "$0")" && pwd)/serve_09a1.py" "$PORT" --bind 127.0.0.1 --directory "$SITE" --audio-map "$MAP" "${MOUNT[@]}" > "$E/logs/server-$PORT.log" 2>&1 &
echo $! > "$PIDF"; sleep 1
curl -fsS "http://127.0.0.1:$PORT/data-09a1.js" 2>/dev/null | head -c 200 | grep -q -m1 ECOUTE_09A \
  && echo "prêt : http://127.0.0.1:$PORT/index.html · critique.html · corrections.html  (arrêt : kill \$(cat $PIDF))" \
  || { echo "échec : la page 09-A.1 ne répond pas sur $PORT"; exit 1; }
