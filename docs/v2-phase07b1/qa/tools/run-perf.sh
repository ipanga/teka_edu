#!/bin/bash
# TEKA-V2-P07B.1 QA (TD-14): family-page query counts (through pg-count-proxy.mjs) and latency at 1/10/50 simulated
# users, V2 ON vs V2 OFF (V1 mode), on a fresh clone teka_test_p07b1_qa_perf, app on 4641 only, day 2026-10-14.
# usage: run-perf.sh <standalone-build-dir> <out-dir>
set -uo pipefail; umask 077
build=$1; out=$2; day=2026-10-14
Q=/Users/Apple/Documents/AppDev/Flutter/teka_edu-qa-p07b1
TOOLS=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$TOOLS/../../../.." && pwd)
DB=teka_test_p07b1_qa_perf; PORT=4641; O=http://localhost:$PORT; PROXY=45631; CTL=45632
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
mkdir -p "$out"; rm -f "$out/exit"
finish() { "$TOOLS/instance.sh" stop $PORT >/dev/null 2>&1; [ -n "${ppid:-}" ] && kill $ppid 2>/dev/null; echo "exit=$1 at=$(date -u +%FT%TZ) $2" > "$out/exit"; exit "$1"; }
{ echo "build=$build"; git -C "$REPO" rev-parse HEAD; } > "$out/head.txt"
"$TOOLS/instance.sh" stop $PORT >/dev/null 2>&1
"$TOOLS/instance.sh" drop $DB > "$out/setup.log" 2>&1; "$TOOLS/instance.sh" clone $DB >> "$out/setup.log" 2>&1 || finish 3 clone
node "$TOOLS/pg-count-proxy.mjs" $PROXY 45530 $CTL & ppid=$!
A=c18f69f5-02fb-45fd-9ff5-8419c8da85c4
V2P="/app/pilote,/app/pilote/$A,/app/pilote/calendrier?enfant=$A,/app/pilote/progression?enfant=$A,/app/pilote/$A/bibliotheque,/app/enfants,/app/compte,/app"
V1P="/app,/app/aujourdhui,/app/calendrier,/app/enfants/$A,/app/enfants/$A/progression,/app/compte"
run() { # mode proxy? label pages
  "$TOOLS/instance.sh" stop $PORT >/dev/null 2>&1
  if [ "$2" = proxy ]; then QA_DB_PORT=$PROXY "$TOOLS/instance.sh" start $PORT $DB "$build" $day $1 >> "$out/setup.log" 2>&1 || finish 3 start
  else "$TOOLS/instance.sh" start $PORT $DB "$build" $day $1 >> "$out/setup.log" 2>&1 || finish 3 start; fi
  "$TOOLS/instance.sh" reset-limits $DB >/dev/null
  node "$TOOLS/signin.mjs" $O parent.exemple@exemple.test "$Q/private/cookie-$PORT.txt" >> "$out/setup.log" 2>&1 || finish 4 signin
  node "$TOOLS/perf-family.mjs" $O "$Q/private/cookie-$PORT.txt" "$3" "$out/$3.json" "$4" $([ "$2" = proxy ] && echo http://127.0.0.1:$CTL) >> "$out/perf.log" 2>&1 || finish 5 "$3"
}
run v2 proxy v2-on-proxy "$V2P"
run v1 proxy v2-off-proxy "$V1P"
run v2 direct v2-on-direct "$V2P"
run v1 direct v2-off-direct "$V1P"
finish 0 done
