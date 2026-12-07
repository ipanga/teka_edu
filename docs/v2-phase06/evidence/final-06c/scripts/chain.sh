#!/bin/bash
# Phase 06-C browser chain: every server uses the 5-month media store on :4430 (teka_test_p06c_final).
R=/private/tmp/teka-p06c-final; cd "$R"; mkdir -p interact nav calendar firefox-january iso
F=$R/family-private.json
p() { echo "$1 $2 $(date +%FT%T)" >> chain.progress; }
od() { bash on-day.sh store "$@"; }
od 2027-01-05 cookie -- node "$R/refresh-cookie.cjs" "$F" > cookie.out 2>&1; p cookie $?
for d in 2027-01-05 2027-01-06 2027-01-07 2027-01-08 2027-01-11 2026-12-23 2026-11-05 2026-10-09; do
  od $d cal -- env TEKA_P06C_ORIGIN=http://localhost:4430 node "$R/calendar.cjs" $d "$F" "$R/calendar/$d.json" >> calendar/run.log 2>&1; p "calendar $d" $?
done
for d in 2027-01-29 2027-01-08 2026-12-31; do
  od $d nav -- env TEKA_P06B_ORIGIN=http://localhost:4430 node "$R/nav.cjs" $d "$F" "$R/nav/$d.json" >> nav/run.log 2>&1; p "nav $d" $?
done
bash run-set.sh january chromium chromium-january $(cat days-january.txt); p chromium-january $?
TEKA_V2_PROBE_TABLET=1 bash run-set.sh january chromium tablet-chromium-january 2027-01-06:1 2027-01-13:2 2027-01-20:3 2027-01-28:4; p tablet-chromium-january $?
bash run-set.sh january webkit webkit-january 2027-01-05:1 2027-01-08:1 2027-01-11:2 2027-01-14:2 2027-01-18:3 2027-01-21:3 2027-01-25:4 2027-01-27:4 2027-01-29:4; p webkit-january $?
bash run-set.sh october webkit webkit-october 2026-10-09:2; p webkit-october $?
bash run-set.sh november webkit webkit-november 2026-11-18:3; p webkit-november $?
bash run-set.sh december webkit webkit-december 2026-12-17:3; p webkit-december $?
bash run-set.sh october chromium chromium-october 2026-10-01:1; p chromium-october $?
bash run-set.sh november chromium chromium-november 2026-11-03:1; p chromium-november $?
bash run-set.sh december chromium chromium-december 2026-12-02:1; p chromium-december $?
i() { local mode=$1 day=$2 eng=$3 grades=${4:-PS,MS,GS}; od "$day" "$mode" -- env TEKA_P06B_ORIGIN=http://localhost:4430 TEKA_P06B_ENGINE=$eng node "$R/interact.cjs" "$mode" "$day" "$F" "$R/interact/$mode-$eng-$day.json" "$grades" >> "$R/interact/run.log" 2>&1; p "interact $mode $eng $day" $?; }
for d in 2027-01-06 2027-01-11 2027-01-13 2027-01-15; do i keyboard $d chromium; done
i touch 2027-01-18 chromium
i touch 2027-01-19 webkit MS,GS
i audio 2027-01-20 chromium
for d in 2027-01-07 2027-01-12 2027-01-19 2027-01-25 2026-12-03; do i answers $d chromium; done
for d in 2027-01-07 2027-01-14 2027-01-26; do
  od $d ff -- env TEKA_V2_PROBE_MONTH=january node docs/v2-phase05/native-firefox.mjs $d "$F" "$R/firefox-january" 4430 > "$R/firefox-january/$d.json" 2>"$R/firefox-january/$d.stderr"; p "native-firefox $d" $?
done
echo "done $(date +%FT%T)" > chain.exit
