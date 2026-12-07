#!/bin/bash
R=/private/tmp/teka-p06c-final; cd "$R"; F=$R/family-private.json
p() { echo "$1 $2 $(date +%FT%T)" >> chain3.progress; }
od() { bash on-day.sh store "$@"; }
mkdir -p calendar-second; mv calendar/*.json calendar/run.log calendar-second/ 2>/dev/null
for d in 2027-01-05 2027-01-06 2027-01-07 2027-01-08 2027-01-11 2026-12-23 2026-11-05 2026-10-09; do
  od $d cal -- env TEKA_P06C_ORIGIN=http://localhost:4430 node "$R/calendar.cjs" $d "$F" "$R/calendar/$d.json" >> calendar/run.log 2>&1; p "calendar $d" $?
done
od 2027-01-29 iso -- bash -c "source $R/runtime-env.sh teka_test_p06c_final store && export TEKA_V2_PILOT_FIXTURE_DAY=2027-01-29 && node $R/iso3.mjs $F $R/iso/isolation-live.json" > iso/run.log 2>&1; p iso3 $?
od 2027-01-29 seed -- bash -c "bash $R/seed-staff.sh > $R/seed-staff-3.out 2>&1 && node $R/list-check.mjs $R/publisher-session.json > $R/editorial-list-check.txt 2>&1"; p seed3-list $?
echo "done $(date +%FT%T)" > chain3.exit
