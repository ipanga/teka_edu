#!/bin/bash
# Serves the Phase 07-B listening page on http://127.0.0.1:4397/ (local only, bound to 127.0.0.1).
# Stop: kill "$(cat <EVIDENCE>/phase07b-audio/listening-server.pid)"
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-audio
if lsof -nP -iTCP:4397 -sTCP:LISTEN >/dev/null 2>&1; then echo "déjà en marche : http://127.0.0.1:4397/"; exit 0; fi
nohup python3 -m http.server 4397 --bind 127.0.0.1 --directory "$E/site" > "$E/listening-server.log" 2>&1 &
echo $! > "$E/listening-server.pid"
sleep 1
echo "prêt : http://127.0.0.1:4397/   (arrêt : kill \$(cat $E/listening-server.pid))"
