#!/usr/bin/env python3
"""Teka Edu Phase 09-A: R50 / G6 14-day monitoring capture recorder + monitoring query catalog (TD-60). LOCAL TOOL.

It never connects to Grafana, Prometheus, Loki, Better Stack, the OVH hosts or production. The owner runs the
queries (read-only Grafana Explore session, docs/v2-phase06/G6-CAPTURE-PROCEDURE.md) and saves each result as the
Prometheus HTTP API JSON (`query_range` matrix, Grafana query inspector -> Data / JSON). This tool then RECORDS exactly
what those files contain. It never fills a gap, never interpolates and never scales a partial window to 14 days.

  python3 -I teka_r50_capture.py queries                       # the catalog (PromQL / LogQL / SQL), JSON
  python3 -I teka_r50_capture.py validate-sql --dbname D       # every catalog SQL in ONE read-only transaction
  python3 -I teka_r50_capture.py validate-names --names FILE   # PromQL metric/label names vs a recorded name list
  python3 -I teka_r50_capture.py capture --input-dir DIR --export-end 2026-12-13T08:00:00Z [--step 300] --out RECORD.json
  python3 -I teka_r50_capture.py verify-record RECORD.json --input-dir DIR

EXPORT (owner, read-only Grafana / Prometheus session): one `query_range` per required query with start = END - 14 d,
end = END, step = 300 s (14 d / 300 s + 1 = 4,033 points per series, under Prometheus' default limit of 11,000 points
per series; a 60 s step would need 20,161 and is refused by Prometheus). END is the instant the owner chooses for the
export; it is passed as --export-end and RECORDED: the window is [END - 14 d, END], never the capture wall clock.

TIME GUARD (hard): `capture` REFUSES (exit 3) before 2026-12-12T15:40:00Z on the system UTC clock, and refuses an
--export-end before that instant or after the capture clock. `verify-record` refuses a record captured or ending
before that instant, a window shorter than 14 days, an export end after the capture time, a capture time in the
future, a `testMode: true` record, a missing required input, an input that no longer hashes to what was recorded, and
any record that differs from its recomputation from the same inputs (so no field can be edited).
LIMIT (stated, not hidden): a fake clock exists ONLY for tests (--fake-now with TEKA_R50_TEST=1) and stamps
`testMode: true`, but that flag is a LABEL, not a protection: a test record whose flag is flipped to false verifies like
a real capture of the same inputs once the real clock is past its capture time. A JSON record cannot prove who made it
or from which session; the protection is the owner's own exports (their provenance) and the owner's review.

GAP RESOLUTION: a `query_range` point exists at each step when a raw sample lies within Prometheus' 5-minute lookback.
A missing point (spacing > 1.5 x step inside the window, or > 0.5 x step at either edge) is a gap. Scrape outages
shorter than about step + 5 min (≈ 10 min at 300 s) can be invisible in a range export; the optional instant input
Q1-count.json (`count_over_time(...[14d])` evaluated at END) records the raw sample count per container against the
expected 20,160 at the recorded one-minute scrape interval, for the owner's review (it does not change the proposal).

Record (one JSON): capturedAt, exportEnd, step, window [exportEnd - 14 d, exportEnd], each input file's sha256 and
query text, and per series: labels, sample count, first/last sample, the largest spacing, gaps (listed), observed
coverage seconds inside the window, max value, and for counters the sum of positive deltas OVER OBSERVED SAMPLES ONLY.
Verdict proposal: COMPLETE only if every required series of every container covers the whole window with no gap;
otherwise PARTIAL with the measured coverage. No agent closes G6: the owner reviews the record.
"""
import argparse
import datetime as dt
import hashlib
import json
import os
import re
import subprocess
import sys

SCHEMA = "teka-r50-capture/1"
NOT_BEFORE = dt.datetime(2026, 12, 12, 15, 40, 0, tzinfo=dt.timezone.utc)
WINDOW = dt.timedelta(days=14)
DEFAULT_STEP = 300      # seconds: 4,033 points per series over 14 days
MAX_POINTS = 11000      # Prometheus' default per-series point limit for query_range
SCRAPE_SECONDS = 60     # one-minute scrape interval recorded on 2026-12-06
# Exact container names recorded in the owner-observed Grafana sessions (docs/v2-phase05c/evidence/monitoring-observed.md;
# docs/v2-phase05b/ops/monitoring.md). Teka keeps the container name tootiye-prod-web (RUNBOOK §8: replaced in place).
CONTAINERS = {"teka": "tootiye-prod-web", "footrdc": "footrdc-prod-wp", "sportrdc": "sportrdc-prod-wp", "mariadb": "mariadb-wp"}
NAME_RE = "|".join(CONTAINERS.values())

# Catalog. status: names-recorded = every metric and label value appears in the locally recorded name list;
# unverified = the source (Loki / an HTTP histogram) was never observed: needs the owner-authorized read-only session.
PROMQL = [
    {"id": "Q1", "purpose": "coverage: range export at a 300 s step (4,033 points per container over 14 d); the instant form counts raw samples (~20,160 at 60 s)", "required": True, "kind": "gauge",
     "range": f'ovh_container_memory_working_set_bytes{{name=~"{NAME_RE}"}}',
     "instant": f'count_over_time(ovh_container_memory_working_set_bytes{{name=~"{NAME_RE}"}}[14d])'},
    {"id": "Q2", "purpose": "OOM kill events (any increase on any container is a stop line; FootRDC and SportRDC included)", "required": True,
     "kind": "counter", "range": f'ovh_container_memory_oom_kill_events_total{{name=~"{NAME_RE}"}}',
     "instant": f'increase(ovh_container_memory_oom_kill_events_total{{name=~"{NAME_RE}"}}[14d])'},
    {"id": "Q3", "purpose": "peak CPU cores (5-min rate)", "required": True, "kind": "gauge",
     "range": f'rate(ovh_container_cpu_usage_seconds_total{{name=~"{NAME_RE}"}}[5m])',
     "instant": f'max_over_time(rate(ovh_container_cpu_usage_seconds_total{{name=~"{NAME_RE}"}}[5m])[14d:2m])'},
    {"id": "Q4", "purpose": "peak working set MiB; Teka stop line 435 MiB (85 % of 512 MiB)", "required": True, "kind": "gauge",
     "range": f'ovh_container_memory_working_set_bytes{{name=~"{NAME_RE}"}} / 1048576',
     "instant": f'max_over_time(ovh_container_memory_working_set_bytes{{name=~"{NAME_RE}"}}[14d]) / 1048576'},
    {"id": "Q5", "purpose": "memory limit hits (recorded name, coverage unverified)", "required": False, "kind": "counter",
     "range": f'ovh_container_memory_limit_hits_total{{name=~"{NAME_RE}"}}',
     "instant": f'increase(ovh_container_memory_limit_hits_total{{name=~"{NAME_RE}"}}[14d])'},
    {"id": "Q6", "purpose": "non-reclaimable memory (recorded name)", "required": False, "kind": "gauge",
     "range": f'ovh_container_memory_anon_bytes{{name=~"{NAME_RE}"}}',
     "instant": f'max_over_time(ovh_container_memory_anon_bytes{{name=~"{NAME_RE}"}}[14d])'},
]
# The 08.3 texts that did NOT use the recorded names (kept for the record; superseded by Q2 / Q4):
SUPERSEDED = [
    {"text": 'max_over_time(container_memory_working_set_bytes{name=~"teka.*"}[5m]) / 1024 / 1024',
     "why": "cAdvisor name; the recorded exporter is ovh_container_* and the Teka container is tootiye-prod-web (no 'teka' prefix)"},
    {"text": "increase(container_oom_events_total[1h])", "why": "not a recorded name; use ovh_container_memory_oom_kill_events_total"},
]
UNVERIFIED = [
    {"id": "L1", "lang": "LogQL", "text": 'sum by (route) (count_over_time({container=~"tootiye-prod-web"} |= "/api/v2/" | json | status >= 500 [5m]))',
     "why": "no Loki datasource or Teka log stream was ever observed; the app's log format (json, status field) is unverified"},
    {"id": "L2", "lang": "LogQL", "text": 'sum (count_over_time({container=~"tootiye-prod-web"} |~ "/api/v2/pilot/(media|library-media)/" | json | status >= 400 [5m]))',
     "why": "same as L1"},
    {"id": "L3", "lang": "LogQL", "text": 'sum (count_over_time({container=~"tootiye-prod-web"} |~ "/api/v2/pilot/.*/(attempt|progress)" | json | status = 409 [15m]))',
     "why": "same as L1"},
    {"id": "P1", "lang": "PromQL", "text": 'histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{job=~"teka.*"}[5m])))',
     "why": "no HTTP histogram is known for Teka; ovh_http_requests_5m / ovh_http_5xx_5m are WordPress-only; use Better Stack response times"},
]
SQL = [
    {"id": "S1", "purpose": "learner runs by state and last write",
     "text": "select count(*) filter (where state = 'in_progress') as open_runs, count(*) filter (where state = 'completed') as completed, "
             "count(*) filter (where state = 'ended') as ended, count(*) filter (where state not in ('in_progress', 'completed', 'ended')) as other, "
             "max(updated_at) as last_write from teka_v2_pilot.lesson_attempt"},
    {"id": "S2", "purpose": "not-assessed side records", "text": "select count(*) as not_assessed from teka_v2_pilot.attempt_not_assessed"},
    {"id": "S3", "purpose": "admitted pilot households (must be <= 5)",
     "text": "select count(*) filter (where revoked_at is null) as admitted, count(*) filter (where revoked_at is not null) as revoked from teka_v2_release.pilot_household"},
    {"id": "S4", "purpose": "V2 switches (all false until the owner flips them)",
     "text": "select (select row_to_json(t) from teka_v2.runtime_toggle t) as foundation, (select row_to_json(t) from teka_v2_pilot.runtime_toggle t) as pilot, "
             "(select row_to_json(t) from teka_v2_release.runtime_toggle t) as release"},
    {"id": "S5", "purpose": "attempt events per day (last 14 days, counts only)",
     "text": "select date_trunc('day', e.recorded_at) as day, count(*) as events from teka_v2_pilot.attempt_event e "
             "where e.recorded_at > now() - interval '14 days' group by 1 order by 1"},
    {"id": "S6", "purpose": "editions visible and approved (exact approval per visible edition)",
     "text": "select count(*) as visible, count(a.edition_id) as approved from teka_v2_pilot.visible_edition v "
             "left join teka_v2_release.edition_approval a on a.edition_id = v.edition_id"},
]
FORBIDDEN_SQL = ("insert ", "update ", "delete ", "alter ", "drop ", "create ", "grant ", "revoke ", "truncate", "copy ", "set role")


class Refused(Exception):
    pass


def utc(t):
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_utc(s):
    return dt.datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)


def clock(fake_now=None, env=None):
    """System UTC clock; a fake clock only in test mode (TEKA_R50_TEST=1), and the caller then stamps testMode."""
    env = os.environ if env is None else env
    if fake_now is not None:
        if env.get("TEKA_R50_TEST") != "1":
            raise Refused("fake_clock_outside_test_mode")
        try:
            return parse_utc(fake_now), True
        except ValueError:
            raise Refused("fake_now_format: expected YYYY-MM-DDTHH:MM:SSZ")
    return dt.datetime.now(dt.timezone.utc), False


def time_guard(now):
    if now < NOT_BEFORE:
        raise Refused("too_early: R50 capture is not allowed before %s (now %s); nothing recorded" % (utc(NOT_BEFORE), utc(now)))


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as fh:
        for b in iter(lambda: fh.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def check_step(step):
    if not (isinstance(step, int) and 60 <= step <= 300 and WINDOW.total_seconds() / step + 1 <= MAX_POINTS):
        raise Refused("step_out_of_range: %r (needs 60..300 s and at most %d points per series over 14 d)" % (step, MAX_POINTS))


def series_stats(values, start, end, kind, step):
    """values: [[unix_ts, "v"], ...] as returned. Statistics over OBSERVED samples inside [start, end] only. A gap is a
    missing range-query point: spacing > 1.5 x step inside, or > 0.5 x step at an edge."""
    inner, edge = 1.5 * step, 0.5 * step
    pts = sorted((float(t), float(v)) for t, v in values if start <= float(t) <= end and v not in ("NaN", "+Inf", "-Inf"))
    out = {"samples": len(pts)}
    if not pts:
        out.update(coveredSeconds=0, gapCount=1, gaps=[{"from": utc(dt.datetime.fromtimestamp(start, dt.timezone.utc)),
                                                        "to": utc(dt.datetime.fromtimestamp(end, dt.timezone.utc)), "seconds": int(end - start)}])
        return out
    gaps, covered = [], 0.0
    edges = [(start, pts[0][0], edge)] + [(pts[i][0], pts[i + 1][0], inner) for i in range(len(pts) - 1)] + [(pts[-1][0], end, edge)]
    for a, b, lim in edges:
        d = b - a
        if d > lim:
            gaps.append({"from": utc(dt.datetime.fromtimestamp(a, dt.timezone.utc)), "to": utc(dt.datetime.fromtimestamp(b, dt.timezone.utc)),
                         "seconds": int(d)})
        else:
            covered += d
    out.update(first=utc(dt.datetime.fromtimestamp(pts[0][0], dt.timezone.utc)), last=utc(dt.datetime.fromtimestamp(pts[-1][0], dt.timezone.utc)),
               maxSpacingSeconds=int(max(b - a for a, b, _ in edges)), coveredSeconds=int(covered), gaps=gaps[:50], gapCount=len(gaps),
               max=max(v for _, v in pts))
    if kind == "counter":  # positive deltas between consecutive observed samples; a decrease is a reset (counted as 0 + new value)
        inc, resets = 0.0, 0
        for (_, a), (_, b) in zip(pts, pts[1:]):
            if b >= a:
                inc += b - a
            else:
                resets += 1
                inc += b
        out.update(observedIncrease=inc, resets=resets)
    return out


def load_matrix(path):
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    data = doc.get("data", doc)
    if data.get("resultType") != "matrix" or not isinstance(data.get("result"), list):
        raise Refused("input_not_a_prometheus_matrix:%s" % os.path.basename(path))
    return data["result"]


def capture(input_dir, now, test_mode, export_end, step=DEFAULT_STEP):
    time_guard(now)
    check_step(step)
    if export_end < NOT_BEFORE:
        raise Refused("export_ends_before_%s: the 14-day window must end at or after the guard" % utc(NOT_BEFORE))
    if export_end > now:
        raise Refused("export_end_after_capture_time")
    start, end = (export_end - WINDOW).timestamp(), export_end.timestamp()
    rec = {"schema": SCHEMA, "capturedAt": utc(now), "exportEnd": utc(export_end), "step": step, "testMode": test_mode,
           "window": {"from": utc(export_end - WINDOW), "to": utc(export_end)},
           "gapRule": {"innerSeconds": 1.5 * step, "edgeSeconds": 0.5 * step}, "inputs": {}, "queries": {}, "notCaptured": [],
           "extrapolated": False}
    complete = True
    for q in PROMQL:
        p = os.path.join(input_dir, q["id"] + ".json")
        if not os.path.isfile(p):
            rec["notCaptured"].append(q["id"])
            complete = complete and not q["required"]
            continue
        rec["inputs"][q["id"]] = {"file": os.path.basename(p), "sha256": sha256_file(p)}
        out = {"query": q["range"], "series": []}
        seen = set()
        for s in load_matrix(p):
            labels = s.get("metric") or {}
            st = series_stats(s.get("values") or [], start, end, q["kind"], step)
            out["series"].append({"labels": labels, **st})
            seen.add(labels.get("name"))
            if q["required"] and st.get("gapCount", 1):
                complete = False
        missing = sorted(set(CONTAINERS.values()) - seen)
        out["containersMissing"] = missing
        if q["required"] and missing:
            complete = False
        rec["queries"][q["id"]] = out
    p = os.path.join(input_dir, "Q1-count.json")
    if os.path.isfile(p):
        rec["inputs"]["Q1-count"] = {"file": "Q1-count.json", "sha256": sha256_file(p)}
        with open(p, encoding="utf-8") as fh:
            doc = json.load(fh)
        data = doc.get("data", doc)
        if data.get("resultType") != "vector":
            raise Refused("Q1-count_not_an_instant_vector")
        expected = int(WINDOW.total_seconds() // SCRAPE_SECONDS)
        rec["rawSamples"] = {"expectedPerContainer": expected, "evaluatedAt": "exportEnd (owner-declared)",
                             "observed": {(r.get("metric") or {}).get("name", "?"): float(r["value"][1]) for r in data.get("result", [])}}
    else:
        rec["notCaptured"].append("Q1-count")
    for extra in ("betterstack-export.json", "sql-readonly.json"):
        p = os.path.join(input_dir, extra)
        if os.path.isfile(p):
            rec["inputs"][extra] = {"file": extra, "sha256": sha256_file(p)}
        else:
            rec["notCaptured"].append(extra)
    rec["verdictProposal"] = "COMPLETE" if complete else "PARTIAL"
    rec["note"] = ("Proposal only: the owner reviews and closes G6. Coverage is what was observed at the recorded step; missing "
                   "history is listed, never filled or extrapolated.")
    return rec


def verify_record(rec, input_dir, real_now=None):
    """The record must be EXACTLY what `capture` computes from the same inputs at the recorded instant (so no field can
    be edited), every required query must be present, and the instant must not be in the future. Provenance of the
    inputs (the owner's export session) is outside this check."""
    problems = []
    real_now = real_now or dt.datetime.now(dt.timezone.utc)
    if rec.get("schema") != SCHEMA:
        problems.append("schema")
    if rec.get("testMode") is not False:
        problems.append("test_mode_record_never_acceptable")
    try:
        cap = parse_utc(rec["capturedAt"])
        xend = parse_utc(rec["exportEnd"])
        wf, wt = parse_utc(rec["window"]["from"]), parse_utc(rec["window"]["to"])
    except (KeyError, ValueError, TypeError):
        return ["malformed_times"]
    if cap < NOT_BEFORE:
        problems.append("captured_before_%s" % utc(NOT_BEFORE))
    if xend < NOT_BEFORE:
        problems.append("export_ends_before_%s" % utc(NOT_BEFORE))
    if xend > cap:
        problems.append("export_end_after_capture_time")
    if wt != xend or wt - wf < WINDOW:
        problems.append("window_shorter_than_14_days")
    if rec.get("extrapolated") is not False:
        problems.append("extrapolated")
    if cap > real_now:
        problems.append("captured_in_the_future")
    for q in PROMQL:
        if q["required"] and q["id"] not in (rec.get("inputs") or {}):
            problems.append("required_input_missing:%s" % q["id"])
    for k, v in (rec.get("inputs") or {}).items():
        f = v.get("file", "") if isinstance(v, dict) else ""
        if not f or os.path.basename(f) != f:
            problems.append("input_file_name:%s" % k)
            continue
        p = os.path.join(input_dir, f)
        if not os.path.isfile(p) or sha256_file(p) != v.get("sha256"):
            problems.append("input_changed_or_missing:%s" % k)
    if not problems:
        try:
            again = capture(input_dir, cap, False, xend, rec.get("step"))
        except (Refused, OSError, ValueError, KeyError) as e:
            return problems + ["recompute_failed:%s" % type(e).__name__]
        if json.loads(json.dumps(again, sort_keys=True)) != json.loads(json.dumps(rec, sort_keys=True)):
            problems.append("record_differs_from_recomputation")
    return problems


def validate_sql(dbname):
    for q in SQL:
        low = q["text"].lower()
        if any(f in low for f in FORBIDDEN_SQL):
            raise Refused("catalog_sql_not_read_only:%s" % q["id"])
    script = ("\\set ON_ERROR_STOP on\n\\pset format unaligned\n\\pset tuples_only on\nSET default_transaction_read_only = on;\n"
              "BEGIN TRANSACTION READ ONLY;\nSET LOCAL statement_timeout = '15s';\nSET LOCAL lock_timeout = '2s';\n")
    for q in SQL:
        script += "SELECT '@@%s'; SELECT pg_catalog.count(*) FROM (%s) x;\n" % (q["id"], q["text"])
    script += "COMMIT;\n"
    r = subprocess.run(["psql", "-X", "-q", "-w", "-d", dbname], input=script, capture_output=True, text=True, timeout=120,
                       env=dict(os.environ, PGOPTIONS="-c default_transaction_read_only=on", PGAPPNAME="teka-r50-sql-validate"))
    res, cur = {}, None
    for line in r.stdout.splitlines():
        if line.startswith("@@"):
            cur = line[2:]
        elif cur and re.match(r"^\d+$", line.strip()):
            res[cur] = {"ok": True, "resultRows": int(line.strip())}
            cur = None
    for q in SQL:
        res.setdefault(q["id"], {"ok": False})
    return {"psqlRc": r.returncode, "sql": res, "ok": r.returncode == 0 and all(v["ok"] for v in res.values())}


METRIC = re.compile(r"\b(ovh_[a-z0-9_]+|container_[a-z0-9_]+|http_[a-z0-9_]+)\b")


def validate_names(names_text):
    known_metrics = set(re.findall(r"\b(ovh_[a-z0-9_]+)\b", names_text))
    known_names = set(re.findall(r"\b([a-z0-9]+(?:-[a-z0-9]+)*-(?:prod-web|prod-wp)|mariadb-wp)\b", names_text))
    out = {"knownMetrics": sorted(known_metrics), "knownContainers": sorted(known_names), "promql": {}}
    for q in PROMQL:
        metrics = set(METRIC.findall(q["instant"])) | set(METRIC.findall(q["range"]))
        out["promql"][q["id"]] = {"metricsUnknown": sorted(metrics - known_metrics),
                                  "containersUnknown": sorted(set(CONTAINERS.values()) - known_names)}
    for s in SUPERSEDED:
        metrics = set(METRIC.findall(s["text"]))
        s["metricsUnknown"] = sorted(metrics - known_metrics)
    out["superseded"] = SUPERSEDED
    out["ok"] = all(not v["metricsUnknown"] and not v["containersUnknown"] for v in out["promql"].values())
    return out


def main(argv=None, env=None):
    ap = argparse.ArgumentParser(description="R50 capture recorder (local)")
    sub = ap.add_subparsers(dest="cmd")
    sub.add_parser("queries")
    v = sub.add_parser("validate-sql")
    v.add_argument("--dbname", required=True)
    n = sub.add_parser("validate-names")
    n.add_argument("--names", required=True, action="append")
    c = sub.add_parser("capture")
    c.add_argument("--input-dir", required=True)
    c.add_argument("--out", required=True)
    c.add_argument("--export-end", required=True, help="the END of the owner's 14-day query_range export (UTC, ...Z)")
    c.add_argument("--step", type=int, default=DEFAULT_STEP)
    c.add_argument("--fake-now")
    r = sub.add_parser("verify-record")
    r.add_argument("record")
    r.add_argument("--input-dir", required=True)
    a = ap.parse_args(argv)
    try:
        if a.cmd == "queries":
            print(json.dumps({"promql": PROMQL, "superseded": SUPERSEDED, "unverified": UNVERIFIED, "sql": SQL}, indent=1))
            return 0
        if a.cmd == "validate-sql":
            res = validate_sql(a.dbname)
            print(json.dumps(res, sort_keys=True))
            return 0 if res["ok"] else 1
        if a.cmd == "validate-names":
            text = ""
            for p in a.names:
                with open(p, encoding="utf-8") as fh:
                    text += fh.read() + "\n"
            res = validate_names(text)
            print(json.dumps(res, sort_keys=True))
            return 0 if res["ok"] else 1
        if a.cmd == "capture":
            now, test = clock(a.fake_now, env)
            time_guard(now)
            try:
                xend = parse_utc(a.export_end)
            except ValueError:
                raise Refused("export_end_format: expected YYYY-MM-DDTHH:MM:SSZ")
            rec = capture(a.input_dir, now, test, xend, a.step)
            fd = os.open(a.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w") as fh:
                fh.write(json.dumps(rec, sort_keys=True, indent=1) + "\n")
            print(json.dumps({"ok": True, "capturedAt": rec["capturedAt"], "exportEnd": rec["exportEnd"], "testMode": rec["testMode"], "verdictProposal": rec["verdictProposal"],
                              "notCaptured": rec["notCaptured"]}, sort_keys=True))
            return 0
        if a.cmd == "verify-record":
            with open(a.record, encoding="utf-8") as fh:
                rec = json.load(fh)
            problems = verify_record(rec, a.input_dir)
            print(json.dumps({"acceptable": not problems, "problems": problems, "verdictProposal": rec.get("verdictProposal")}, sort_keys=True))
            return 0 if not problems else 1
    except Refused as e:
        print(json.dumps({"ok": False, "refused": str(e)}))
        return 3
    ap.print_usage(sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
