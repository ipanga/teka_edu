#!/usr/bin/env python3
"""Teka V2 Phase 09-A: operator wrapper for the pilot programme row (teka_v2_release.pilot_programme, migration 0032).

LOCAL / REHEARSAL TOOL (teka_test_* databases). It is NOT the production path: in production the row is written by
`teka-dbops.sh migrator <sha> --confirm=db-<12 hex> -- pilot-programme …` (scripts/db/production/programme-lib.ts, the
same rules, run in the release's production-migrator image with its secret file and verify-full TLS; review #15
MAJOR-1). FIRST-RELEASE-PROCEDURE.md 13b [AUTH-PROGRAMME] / STAGED-ROLLOUT.md [AUTH-PROGRAMME-REMOVE].

  record  --starts-on YYYY-MM-DD --recorded-by NAME --reference TEXT   (window fixed: 2026-09-01 … 2026-09-11)
  remove  (end of the programme: back to calendar behaviour; history and progress are kept)
  verify  (read only: the row and the V2 switch state)

Without --confirm it only VALIDATES the values and PRINTS the exact SQL (dry run, exit 0); it connects to nothing.
With --confirm --dbname CONNINFO it runs that SQL through psql in ONE transaction as the connecting role, which must
be teka_migrator (current_user AND session_user; a superuser session that SET ROLE is refused) on teka_production or a
teka_test_* database (checked inside the transaction), then prints the verification result. Values are passed as psql
variables (never spliced into the SQL text). The switch rows are locked FOR SHARE before the check. CONNINFO must not
carry a password (use PGPASSFILE / a service file): a password on a command line is visible in the process list.

What the row changes: an INVITED, ADMITTED household sees pilot day N = the N-th eligible lesson date of the window
from `starts_on` on, instead of the real calendar. It enables nothing by itself: the canonical-database gate, the
release switches (they stay OFF here: this tool never writes a switch, and record / remove refuse unless every V2
switch is off: the row is recorded BEFORE stage 1 activation and removed only after the pilot is switched off), the invitation / admission, the visible editions
and their approvals, and RLS all still apply first. No signing key is involved (the row is not a signed release record).
"""
import argparse
import datetime
import json
import re
import subprocess
import sys

WINDOW = ("2026-09-01", "2026-09-11")
TEXT_OK = re.compile(r"^[^\x00-\x1f\x7f]+\Z")

GUARD = r"""
DO $guard$
BEGIN
  IF current_user <> 'teka_migrator' OR session_user <> 'teka_migrator'
     OR coalesce((SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = session_user), true) THEN
    RAISE EXCEPTION 'pilot programme: run as teka_migrator (not %, session %)', current_user, session_user;
  END IF;
  IF pg_catalog.current_database() <> 'teka_production' AND pg_catalog.current_database() !~ '^teka_test_[a-z0-9_]+$' THEN
    RAISE EXCEPTION 'pilot programme: refused database';
  END IF;
  IF pg_catalog.to_regclass('teka_v2_release.pilot_programme') IS NULL THEN
    RAISE EXCEPTION 'pilot programme: migration 0032 is not applied';
  END IF;
END
$guard$;
"""

SWITCHES_OFF = r"""
SELECT 1 FROM teka_v2.runtime_toggle FOR SHARE;
SELECT 1 FROM teka_v2_pilot.runtime_toggle FOR SHARE;
SELECT 1 FROM teka_v2_release.runtime_toggle FOR SHARE;
DO $off$
BEGIN
  IF EXISTS (SELECT 1 FROM teka_v2.runtime_toggle WHERE published_read OR staff_draft_read OR family_enrollment_write)
     OR EXISTS (SELECT 1 FROM teka_v2_pilot.runtime_toggle WHERE staff_editorial OR family_read OR family_progress)
     OR EXISTS (SELECT 1 FROM teka_v2_release.runtime_toggle WHERE family_read OR family_progress) THEN
    RAISE EXCEPTION 'pilot programme: a V2 switch is ON: record (before stage 1) or remove (after switches off) only with every V2 switch off';
  END IF;
END
$off$;
"""

RECORD = r"""
-- as teka_migrator; writes EVERY column so the trace always matches the row (PILOT-ACCESS.md §3)
INSERT INTO teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference, recorded_at)
VALUES (1, :'first'::date, :'last'::date, :'starts_on'::date, :'recorded_by', :'reference', pg_catalog.now())
ON CONFLICT (id) DO UPDATE SET first_lesson_date = excluded.first_lesson_date, last_lesson_date = excluded.last_lesson_date,
  starts_on = excluded.starts_on, recorded_by = excluded.recorded_by, reference = excluded.reference, recorded_at = excluded.recorded_at;
"""

REMOVE = r"""
DELETE FROM teka_v2_release.pilot_programme;
"""

VERIFY = r"""
SELECT pg_catalog.json_build_object(
  'database', pg_catalog.current_database(),
  'programme', (SELECT pg_catalog.json_agg(pg_catalog.json_build_object('id', p.id, 'first_lesson_date', p.first_lesson_date,
                  'last_lesson_date', p.last_lesson_date, 'starts_on', p.starts_on, 'recorded_by', p.recorded_by,
                  'reference', p.reference, 'recorded_at', p.recorded_at)) FROM teka_v2_release.pilot_programme p),
  'switchesOn', (SELECT pg_catalog.count(*) FROM teka_v2.runtime_toggle WHERE published_read OR staff_draft_read OR family_enrollment_write)
              + (SELECT pg_catalog.count(*) FROM teka_v2_pilot.runtime_toggle WHERE staff_editorial OR family_read OR family_progress)
              + (SELECT pg_catalog.count(*) FROM teka_v2_release.runtime_toggle WHERE family_read OR family_progress));
"""


def iso(v, name):
    try:
        d = datetime.date.fromisoformat(v)
    except (TypeError, ValueError):
        raise ValueError("%s_not_a_date" % name)
    if d.isoformat() != v:
        raise ValueError("%s_not_a_date" % name)
    return d


def validate(a):
    if a.action != "record":
        return {}
    first, last = iso(WINDOW[0], "first"), iso(WINDOW[1], "last")
    starts = iso(a.starts_on, "starts_on")
    if starts <= last:
        raise ValueError("starts_on_must_be_after_the_window")  # the pilot starts in December, after the lesson window
    if starts > datetime.date(2027, 6, 30):
        raise ValueError("starts_on_too_far")
    for name, v, n in (("recorded_by", a.recorded_by, 120), ("reference", a.reference, 300)):
        if v is None or not v.strip() or len(v.strip()) > n or not TEXT_OK.match(v):
            raise ValueError("%s_invalid (1..%d printable characters)" % (name, n))
    return {"first": first.isoformat(), "last": last.isoformat(), "starts_on": starts.isoformat(),
            "recorded_by": a.recorded_by.strip(), "reference": a.reference.strip()}


def script(action):
    if action == "record":
        return GUARD + SWITCHES_OFF + RECORD + VERIFY
    if action == "remove":
        return GUARD + SWITCHES_OFF + REMOVE + VERIFY  # end the programme only once families are switched off
    return GUARD + VERIFY


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("action", choices=("record", "remove", "verify"))
    ap.add_argument("--starts-on")
    ap.add_argument("--recorded-by")
    ap.add_argument("--reference")
    ap.add_argument("--dbname", help="libpq conninfo or URL (teka_migrator); only with --confirm")
    ap.add_argument("--confirm", action="store_true", help="execute (otherwise: validate and print the SQL only)")
    a = ap.parse_args(argv)
    try:
        values = validate(a)
    except ValueError as e:
        print(json.dumps({"refused": str(e)}))
        return 2
    sql = script(a.action)
    if not a.confirm:
        print("-- DRY RUN (nothing executed). psql variables:", json.dumps(values, sort_keys=True))
        print("-- run: psql -X -v ON_ERROR_STOP=1 --single-transaction " + " ".join("-v %s=…" % k for k in sorted(values)))
        print(sql)
        return 0
    if not a.dbname:
        print(json.dumps({"refused": "dbname_required_with_confirm"}))
        return 2
    if re.search(r"password\s*=|://[^/@:]*:[^/@]*@", a.dbname, re.I):
        print(json.dumps({"refused": "password_in_dbname (use PGPASSFILE or a service file)"}))
        return 2
    cmd = ["psql", "-X", "-q", "-A", "-t", "-w", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-d", a.dbname]
    for k in sorted(values):
        cmd += ["-v", "%s=%s" % (k, values[k])]
    r = subprocess.run(cmd, input=sql.encode(), capture_output=True)
    if r.returncode != 0:
        err = r.stderr.decode(errors="replace")
        m = re.search(r"pilot programme: [^\n]*|violates [^\n]*", err)
        print(json.dumps({"ok": False, "action": a.action, "error": m.group(0) if m else "psql_failed"}))
        return 1
    out = [ln for ln in r.stdout.decode().splitlines() if ln.startswith("{")]
    res = json.loads(out[-1]) if out else None
    ok = res is not None and res["switchesOn"] == 0 and (
        (a.action == "record" and res["programme"] and res["programme"][0]["starts_on"] == values["starts_on"])
        or (a.action == "remove" and not res["programme"])) or (a.action == "verify" and res is not None)
    print(json.dumps({"ok": ok, "action": a.action, "verification": res}, sort_keys=True, default=str))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
