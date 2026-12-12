#!/usr/bin/env python3
"""Teka Edu Phase 09-A: R50 / G6 14-day monitoring capture recorder + monitoring query catalog (TD-60). LOCAL TOOL.

It never connects to Grafana, Prometheus, Loki, Better Stack, the OVH hosts or production. The owner runs the
queries in their own read-only Grafana Cloud session and saves each result as the raw Prometheus HTTP API JSON
(`query_range` matrix; Q1-count an instant vector). This tool then RECORDS exactly what those files contain. It never
fills a gap, never interpolates and never scales a partial window to 14 days.

  python3 -I teka_r50_capture.py queries                       # the catalog (PromQL / LogQL / SQL), JSON
  python3 -I teka_r50_capture.py export-script --datasource-uid UID > r50-export.js   # owner's browser-console exporter
  python3 -I teka_r50_capture.py validate-sql --dbname D       # every catalog SQL in ONE read-only transaction
  python3 -I teka_r50_capture.py validate-names --names FILE   # PromQL metric/label names vs a recorded name list
  python3 -I teka_r50_capture.py capture --input-dir DIR --export-end 2026-12-13T08:00:00Z --queried-at 2026-12-13T08:03:12Z \
          [--step 300] --out RECORD.json
  python3 -I teka_r50_capture.py verify-record RECORD.json --input-dir DIR

EXPORT (owner, read-only Grafana session; docs/v2-phase10a/R50-R51.md "Owner export"): one POST `query_range` per
query through the Grafana datasource proxy (a GET through the proxy was seen to shift the grid on 2026-12-12), end =
END, step = 300 s (14 d / 300 s + 1 = 4,033 grid points, under Prometheus' default limit of 11,000; a 60 s step would
need 20,161), and start = the first point of the END - 14 d grid that is still inside retention at the moment of the
request (a start before the retention boundary is re-anchored off the grid by Grafana Cloud). END is chosen just before
exporting, on the step grid (floor(now / 300 s) x 300 s), to keep the unobservable start edge below one step plus the
export duration; it is passed as --export-end and RECORDED: the window is [END - 14 d, END], never the capture wall
clock. `export-script` prints a console script that does exactly this and also writes export-log.json.

TIME GUARD (hard): `capture` REFUSES (exit 3) before 2026-12-12T15:40:00Z on the system UTC clock, and refuses an
--export-end before that instant or after the capture clock, and a --queried-at before END or after the capture
clock. `verify-record` refuses a record captured or ending
before that instant, a window shorter than 14 days, an export end after the capture time, a capture time in the
future, a `testMode: true` record, a missing required input, an input that no longer hashes to what was recorded, and
any record that differs from its recomputation from the same inputs (so no field can be hand-edited). capturedAt and
queriedAt are operator inputs: a re-run with other values gives another self-consistent record. queriedAt is bound to
the export only through export-log.json (it must equal the logged queriedAt), which is REQUIRED for any COMPLETE verdict.
LIMIT (stated, not hidden): a fake clock exists ONLY for tests (--fake-now with TEKA_R50_TEST=1) and stamps
`testMode: true`, but that flag is a LABEL, not a protection: a test record whose flag is flipped to false verifies like
a real capture of the same inputs once the real clock is past its capture time. A JSON record cannot prove who made it
or from which session; the protection is the owner's own exports (their provenance) and the owner's review.

GAP RESOLUTION (schema 2, TD-92 edge rule reviewed 2026-12-12): a `query_range` point exists at each step when a raw
sample lies within Prometheus' 5-minute lookback. Every required series is checked point by point:
  - every timestamp must lie EXACTLY on the window grid start + k x step (a re-anchored or shifted grid is PARTIAL);
  - no duplicate timestamp, no point outside the window, no NaN/Inf point;
  - no interior gap (any spacing > step is a gap, listed with its seconds);
  - END EDGE STRICT: the last point must be exactly END (any end gap is PARTIAL);
  - START EDGE: 0 s, or a gap explained by the measured 14-day retention (below). Anything else is PARTIAL.
Scrape outages shorter than about step + 5 min can be invisible in a range export; the instant input Q1-count.json
(`count_over_time(...[14d])` evaluated AT END) is therefore REQUIRED for any COMPLETE verdict: per container the raw
sample count must be >= 20,160 - ceil(startEdge / 60) - 1 (20,160 = 14 d at the recorded 60 s scrape; the -1 absorbs
one scrape at the open window boundary, as MariaDB's 20,159 on 2026-12-12), and the vector must be evaluated at END.

RETENTION EDGE (why, and how narrow): Grafana Cloud (stack joyfulpea721) keeps exactly 14 days (probed 2026-12-12:
start = now - 14 d + 600 s gives an exact grid; now - 14 d - 600 s is re-anchored to the retention boundary; now - 16 d
is empty). A window [END - 14 d, END] queried at instant Q (>= END) therefore cannot be observed in a range export for
its first (Q - END) seconds. The owner declares Q with --queried-at (the instant AFTER the last export response). A start
edge is accepted ONLY when 0 < Q - END <= 900 s (MAX_EDGE_LAG_SECONDS) and edge <= (Q - END) + one step, the edge being
measured on the exact grid. The unobserved seconds are RECORDED (startEdge, retentionEdge: "observed": false), never
filled, and the verdict is then the distinct COMPLETE_WITH_RETENTION_EDGE, never COMPLETE. The window stays exactly
14 days: the edge is reported as unobserved, not trimmed away. Without --queried-at, with a larger lag, or with a
larger edge, the verdict is PARTIAL. export-log.json (written by `export-script`) is REQUIRED for any COMPLETE
verdict and cross-checked: END, step, POST, the catalog query text and SHA-256 of every file, no duplicate entry, each
request start on the grid and within (requestedAt - END) + 5 s + step, every series' first point AT the requested start
(so a start edge is the request's retention margin, not missing data), queriedAt EQUAL to --queried-at, and END not
after the Grafana server's Date header. The raw count must also be <= 20,161 and uses min(edge, lag) when the lag
is known. Values are judged by math.isfinite, not by spelling.

Record (one JSON): capturedAt, exportEnd, queriedAt, step, window [exportEnd - 14 d, exportEnd], each input file's
sha256 and query text, and per series: labels, sample count vs expected, first/last sample, start/end edge seconds,
off-grid and duplicate points, the largest spacing, gaps (listed with kind), observed coverage seconds, max value, and
for counters the sum of positive deltas OVER OBSERVED SAMPLES ONLY (an OOM in an unobserved edge is not seen).
Verdict proposal: COMPLETE (every check, no edge), COMPLETE_WITH_RETENTION_EDGE (every check, start edge justified as
above), otherwise PARTIAL with partialReasons. No agent closes G6/R50: the owner reviews the record.
"""
import argparse
import datetime as dt
import hashlib
import json
import email.utils
import math
import os
import re
import subprocess
import sys

SCHEMA = "teka-r50-capture/2"  # 2: exact-grid checks, strict end edge, retention start edge, Q1-count gate
NOT_BEFORE = dt.datetime(2026, 12, 12, 15, 40, 0, tzinfo=dt.timezone.utc)
WINDOW = dt.timedelta(days=14)
DEFAULT_STEP = 300      # seconds: 4,033 points per series over 14 days
MAX_POINTS = 11000      # Prometheus' default per-series point limit for query_range
SCRAPE_SECONDS = 60     # one-minute scrape interval recorded on 2026-12-06
RETENTION = dt.timedelta(days=14)  # Grafana Cloud joyfulpea721 retention, probed 2026-12-12 (R50-R51.md, TD-92)
MAX_EDGE_LAG_SECONDS = 900  # largest (queriedAt - END) for which a start edge may be attributed to retention
EXPORT_MARGIN = 5        # s: the exporter requests its start this far inside retention (EXPORT_JS MARGIN)
TS_TOL = 0.001          # Prometheus timestamps carry milliseconds; anything coarser is a real offset
VERDICTS = ("COMPLETE", "COMPLETE_WITH_RETENTION_EDGE", "PARTIAL")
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
    if not (isinstance(step, int) and 60 <= step <= 300 and WINDOW.total_seconds() / step + 1 <= MAX_POINTS
            and int(WINDOW.total_seconds()) % step == 0):
        raise Refused("step_out_of_range: %r (needs 60..300 s dividing 14 d, at most %d points per series)" % (step, MAX_POINTS))


def iso(t):
    return utc(dt.datetime.fromtimestamp(t, dt.timezone.utc))


def series_stats(values, start, end, kind, step):
    """values: [[unix_ts, "v"], ...] as returned. Every point is checked against the exact grid start + k x step.
    Statistics are over OBSERVED finite samples inside [start, end] only. Gaps are listed with their kind: start_edge,
    interior (spacing > step), end_edge (last point != end) or no_data. The start edge is judged by `capture`."""
    pts, outside, nonfinite = [], 0, 0
    for t, v in values:
        t = float(t)
        if not (start - TS_TOL <= t <= end + TS_TOL):
            outside += 1
        else:
            try:
                fv = float(v)
            except (TypeError, ValueError):
                fv = float("nan")
            if math.isfinite(fv):
                pts.append((t, fv))
            else:
                nonfinite += 1
    pts.sort()
    expected = int((end - start) // step) + 1
    out = {"samples": len(pts), "expectedSamples": expected, "pointsOutsideWindow": outside, "nonFinitePoints": nonfinite}
    if not pts:
        out.update(coveredSeconds=0, gapCount=1, startEdgeSeconds=int(end - start), endEdgeSeconds=int(end - start),
                   offGridPoints=0, duplicateTimestamps=0,
                   gaps=[{"kind": "no_data", "from": iso(start), "to": iso(end), "seconds": int(end - start)}])
        return out
    off_grid = sum(1 for t, _ in pts if abs((t - start) / step - round((t - start) / step)) * step > TS_TOL)
    dups = sum(1 for i in range(len(pts) - 1) if pts[i + 1][0] - pts[i][0] <= TS_TOL)
    gaps, covered = [], 0.0
    s_edge, e_edge = pts[0][0] - start, end - pts[-1][0]
    if s_edge > TS_TOL:
        gaps.append({"kind": "start_edge", "from": iso(start), "to": iso(pts[0][0]), "seconds": round(s_edge, 3)})
    for i in range(len(pts) - 1):
        d = pts[i + 1][0] - pts[i][0]
        if d > step + TS_TOL:
            gaps.append({"kind": "interior", "from": iso(pts[i][0]), "to": iso(pts[i + 1][0]), "seconds": round(d, 3)})
        else:
            covered += d
    if e_edge > TS_TOL:
        gaps.append({"kind": "end_edge", "from": iso(pts[-1][0]), "to": iso(end), "seconds": round(e_edge, 3)})
    spacings = [s_edge, e_edge] + [pts[i + 1][0] - pts[i][0] for i in range(len(pts) - 1)]
    out.update(first=iso(pts[0][0]), firstTimestamp=pts[0][0], last=iso(pts[-1][0]), startEdgeSeconds=round(s_edge, 3), endEdgeSeconds=round(e_edge, 3),
               offGridPoints=off_grid, duplicateTimestamps=dups, maxSpacingSeconds=int(max(spacings)),
               coveredSeconds=int(covered), gaps=gaps[:50], gapCount=len(gaps), max=max(v for _, v in pts))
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


def series_problems(st, allowance):
    """Reasons a required series is not complete. allowance = the start edge (seconds) explained by retention, 0 if none."""
    r = []
    if st["samples"] == 0:
        return ["no_data"]
    for key, name in (("pointsOutsideWindow", "points_outside_window"), ("nonFinitePoints", "non_finite_points"),
                      ("offGridPoints", "off_grid_points"), ("duplicateTimestamps", "duplicate_timestamps")):
        if st[key]:
            r.append("%s:%d" % (name, st[key]))
    for g in st["gaps"]:
        if g["kind"] in ("interior", "end_edge"):
            r.append("%s_gap:%ss" % (g["kind"], g["seconds"]))
    if st["gapCount"] > len(st["gaps"]):
        r.append("more_gaps_than_listed:%d" % st["gapCount"])
    edge = st["startEdgeSeconds"]
    if edge > TS_TOL:
        if allowance <= 0:
            r.append("start_edge_not_explained_by_retention:%ss" % edge)
        elif edge > allowance + TS_TOL:
            r.append("start_edge_exceeds_retention_allowance:%ss>%ss" % (edge, allowance))
    return r


def load_matrix(path):
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    data = doc.get("data", doc)
    if data.get("resultType") != "matrix" or not isinstance(data.get("result"), list):
        raise Refused("input_not_a_prometheus_matrix:%s" % os.path.basename(path))
    return data["result"]


def parse_iso_ms(v):
    """ISO-8601 UTC with optional fraction, as written by the browser (Date.toISOString)."""
    m = re.fullmatch(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?Z", str(v))
    if not m:
        raise ValueError("iso_format")
    return parse_utc(m.group(1) + "Z") + dt.timedelta(microseconds=int((m.group(2) or "0").ljust(6, "0")))


def check_export_log(doc, export_end, start, step, queried_at, hashes, first_points):
    """Cross-check export-log.json written by `export-script` (hashes: input id -> sha256 of the files present;
    first_points: range query id -> first timestamps of its series). It binds each file to its query text, request
    start, request instant and the Grafana server clock. Mismatches are reasons, never repairs."""
    r = []
    if not isinstance(doc, dict) or not isinstance(doc.get("files"), list):
        return ["export_log_malformed"]
    names = [str(f.get("file", "")).rsplit(".json", 1)[0] for f in doc["files"] if isinstance(f, dict)]
    if len(names) != len(doc["files"]) or len(set(names)) != len(names):
        r.append("export_log_duplicate_or_malformed_entries")
    logged = {str(f.get("file", "")).rsplit(".json", 1)[0]: f for f in doc["files"] if isinstance(f, dict)}
    for fid, h in sorted(hashes.items()):
        if fid not in logged:
            r.append("export_log_missing_entry:%s" % fid)
        elif logged[fid].get("sha256") != h:
            r.append("export_log_sha256_mismatch:%s" % fid)
    if doc.get("exportEnd") != utc(export_end):
        r.append("export_log_end_mismatch")
    if doc.get("step") != step:
        r.append("export_log_step_mismatch")
    if doc.get("method") != "POST":
        r.append("export_log_method_not_post")
    try:
        if queried_at is None or parse_utc(doc.get("queriedAt")) != queried_at:
            r.append("export_log_queried_at_differs_from_declared")
    except (TypeError, ValueError):
        r.append("export_log_queried_at_malformed")
    texts = {q["id"]: q["range"] for q in PROMQL}
    texts["Q1-count"] = PROMQL[0]["instant"]
    for fid, f in sorted(logged.items()):
        if fid not in texts or f.get("query") != texts[fid]:
            r.append("export_log_query_mismatch:%s" % fid)
        if f.get("httpStatus") != 200:
            r.append("export_log_http_status:%s" % fid)
        if fid == "Q1-count":
            if f.get("time") != int(export_end.timestamp()):
                r.append("export_log_count_time_mismatch")
            continue
        if f.get("end") != int(export_end.timestamp()) or f.get("step") != step:
            r.append("export_log_range_mismatch:%s" % fid)
        fs = f.get("start")
        if not isinstance(fs, (int, float)) or fs < start or (fs - start) % step:
            r.append("export_log_start_off_grid:%s" % fid)
            continue
        # the start edge must be the REQUESTED start (retention), not missing data after it
        for t in first_points.get(fid, []):
            if t is None or abs(t - fs) > TS_TOL:
                r.append("first_point_not_at_requested_start:%s" % fid)
                break
        try:
            req = parse_iso_ms(f.get("requestedAt"))
            if fs - start > (req - export_end).total_seconds() + EXPORT_MARGIN + step:
                r.append("export_log_start_not_explained_by_request_time:%s" % fid)
            if queried_at is not None and req > queried_at:
                r.append("export_log_request_after_queried_at:%s" % fid)
        except (TypeError, ValueError, AttributeError):
            r.append("export_log_requested_at_malformed:%s" % fid)
    for fid, f in sorted(logged.items()):
        try:
            srv = email.utils.parsedate_to_datetime(f.get("serverDate"))
            if srv is None or srv.tzinfo is None:
                raise ValueError
            if srv < export_end:  # END must not lie in the Grafana server's future
                r.append("export_log_end_after_server_time:%s" % fid)
            if queried_at is not None and srv > queried_at + dt.timedelta(seconds=60):  # client/server clock slack
                r.append("export_log_server_time_after_queried_at:%s" % fid)
        except (TypeError, ValueError, IndexError):
            r.append("export_log_server_date_missing:%s" % fid)
    return r


def capture(input_dir, now, test_mode, export_end, step=DEFAULT_STEP, queried_at=None):
    time_guard(now)
    check_step(step)
    if export_end < NOT_BEFORE:
        raise Refused("export_ends_before_%s: the 14-day window must end at or after the guard" % utc(NOT_BEFORE))
    if export_end > now:
        raise Refused("export_end_after_capture_time")
    if queried_at is not None and queried_at < export_end:
        raise Refused("queried_at_before_export_end")
    if queried_at is not None and queried_at > now:
        raise Refused("queried_at_after_capture_time")
    start, end = (export_end - WINDOW).timestamp(), export_end.timestamp()
    lag = None if queried_at is None else int((queried_at - export_end).total_seconds())
    allowance = lag + step if lag is not None and 0 < lag <= MAX_EDGE_LAG_SECONDS else 0
    rec = {"schema": SCHEMA, "capturedAt": utc(now), "exportEnd": utc(export_end), "step": step, "testMode": test_mode,
           "queriedAt": utc(queried_at) if queried_at is not None else None,
           "window": {"from": utc(export_end - WINDOW), "to": utc(export_end)},
           "gapRule": {"grid": "exact: start + k x step", "innerSeconds": step, "endEdgeSeconds": 0,
                       "startEdgeAllowanceSeconds": allowance,
                       "startEdgeRule": "0, or <= (queriedAt - exportEnd) + step when 0 < queriedAt - exportEnd <= %d s "
                                        "(Grafana Cloud 14-day retention); verdict COMPLETE_WITH_RETENTION_EDGE" % MAX_EDGE_LAG_SECONDS,
                       "rawCountRule": "Q1-count at exportEnd >= %d - ceil(startEdge / %d) - 1 per container"
                                       % (int(WINDOW.total_seconds() // SCRAPE_SECONDS), SCRAPE_SECONDS)},
           "inputs": {}, "queries": {}, "notCaptured": [], "partialReasons": [], "extrapolated": False}
    reasons = rec["partialReasons"]
    if lag is not None and lag > MAX_EDGE_LAG_SECONDS:
        rec["gapRule"]["note"] = "queriedAt - exportEnd = %d s exceeds %d s: no start edge can be attributed to retention" % (lag, MAX_EDGE_LAG_SECONDS)
    q1_edges, max_edge, first_points = {}, 0.0, {}
    for q in PROMQL:
        p = os.path.join(input_dir, q["id"] + ".json")
        if not os.path.isfile(p):
            rec["notCaptured"].append(q["id"])
            if q["required"]:
                reasons.append("required_query_missing:%s" % q["id"])
            continue
        rec["inputs"][q["id"]] = {"file": os.path.basename(p), "sha256": sha256_file(p)}
        out = {"query": q["range"], "series": []}
        seen = set()
        for s in load_matrix(p):
            labels = s.get("metric") or {}
            st = series_stats(s.get("values") or [], start, end, q["kind"], step)
            name = labels.get("name")
            first_points.setdefault(q["id"], []).append(st.get("firstTimestamp"))
            if q["required"]:
                probs = series_problems(st, allowance)
                st["problems"] = probs
                reasons.extend("%s/%s:%s" % (q["id"], name, x) for x in probs)
                if not probs:
                    max_edge = max(max_edge, st["startEdgeSeconds"])
                if q["id"] == "Q1":
                    q1_edges[name] = max(q1_edges.get(name, 0.0), st["startEdgeSeconds"])
            out["series"].append({"labels": labels, **st})
            seen.add(name)
        missing = sorted(set(CONTAINERS.values()) - seen)
        out["containersMissing"] = missing
        if q["required"] and missing:
            reasons.extend("%s/%s:container_missing" % (q["id"], n) for n in missing)
        rec["queries"][q["id"]] = out
    p = os.path.join(input_dir, "Q1-count.json")
    expected = int(WINDOW.total_seconds() // SCRAPE_SECONDS)
    if os.path.isfile(p):
        rec["inputs"]["Q1-count"] = {"file": "Q1-count.json", "sha256": sha256_file(p)}
        with open(p, encoding="utf-8") as fh:
            doc = json.load(fh)
        data = doc.get("data", doc)
        if data.get("resultType") != "vector" or not isinstance(data.get("result"), list):
            raise Refused("Q1-count_not_an_instant_vector")
        observed, seen = [], set()
        for r in data["result"]:
            name = (r.get("metric") or {}).get("name", "?")
            try:
                t, v = float(r["value"][0]), float(r["value"][1])
            except (KeyError, IndexError, TypeError, ValueError):
                raise Refused("Q1-count_malformed_sample:%s" % name)
            if not math.isfinite(v):
                reasons.append("Q1-count/%s:non_finite_count" % name)
                v = -1.0
            edge = q1_edges.get(name)
            # retention removes about lag / 60 samples, never more than the grid edge: use the smaller of the two
            lost = None if edge is None else (min(edge, lag) if lag is not None and lag > 0 else edge)
            need = None if lost is None else expected - math.ceil(lost / SCRAPE_SECONDS) - 1
            ok = need is not None and abs(t - end) <= TS_TOL and need <= v <= expected + 1
            observed.append({"name": name, "count": v, "evaluatedAt": iso(t), "minimumRequired": need, "ok": ok})
            seen.add(name)
            if abs(t - end) > TS_TOL:
                reasons.append("Q1-count/%s:not_evaluated_at_exportEnd" % name)
            elif need is None:
                reasons.append("Q1-count/%s:no_Q1_range_series" % name)
            elif v < need:
                reasons.append("Q1-count/%s:low_raw_count:%d<%d" % (name, v, need))
            elif v > expected + 1:
                reasons.append("Q1-count/%s:count_above_expected:%d>%d" % (name, v, expected + 1))
        reasons.extend("Q1-count/%s:container_missing" % n for n in sorted(set(CONTAINERS.values()) - seen))
        rec["rawSamples"] = {"expectedPerContainer": expected, "scrapeSeconds": SCRAPE_SECONDS, "observed": observed}
    else:
        rec["notCaptured"].append("Q1-count")
        reasons.append("Q1-count_missing: raw sample count required to corroborate coverage")
    p = os.path.join(input_dir, "export-log.json")
    if os.path.isfile(p):
        rec["inputs"]["export-log"] = {"file": "export-log.json", "sha256": sha256_file(p)}
        with open(p, encoding="utf-8") as fh:
            try:
                log = json.load(fh)
            except ValueError:
                log = None
        hashes = {k: v["sha256"] for k, v in rec["inputs"].items() if k != "export-log"}
        reasons.extend(check_export_log(log, export_end, start, step, queried_at, hashes, first_points))
    else:
        rec["notCaptured"].append("export-log.json")
        reasons.append("export_log_missing: no binding of the files to their queries, request start and query instant")
    for extra in ("betterstack-export.json", "sql-readonly.json"):
        p = os.path.join(input_dir, extra)
        if os.path.isfile(p):
            rec["inputs"][extra] = {"file": extra, "sha256": sha256_file(p)}
        else:
            rec["notCaptured"].append(extra)
    if reasons:
        verdict = "PARTIAL"
    elif max_edge > TS_TOL:
        verdict = "COMPLETE_WITH_RETENTION_EDGE"
    else:
        verdict = "COMPLETE"
    rec["retentionEdge"] = {
        "retentionDays": RETENTION.days, "queriedAt": rec["queriedAt"], "lagSeconds": lag, "allowanceSeconds": allowance,
        "maxStartEdgeSeconds": round(max_edge, 3) if verdict == "COMPLETE_WITH_RETENTION_EDGE" else None,
        "unobserved": ({"from": utc(export_end - WINDOW), "to": iso(start + max_edge), "seconds": round(max_edge, 3), "observed": False}
                       if verdict == "COMPLETE_WITH_RETENTION_EDGE" else None),
        "statement": "Seconds at the start of the window that no range export observed (expired by retention at queriedAt). "
                     "They are not filled; an OOM or peak inside them is not in this record."}
    rec["verdictProposal"] = verdict
    rec["note"] = ("Proposal only: the owner reviews and closes G6/R50. Coverage is what was observed on the exact grid at the "
                   "recorded step; missing history is listed, never filled or extrapolated.")
    return rec


def verify_record(rec, input_dir, real_now=None):
    """The record must be EXACTLY what `capture` computes from the same inputs at the recorded instants (so no field can
    be hand-edited; capturedAt / queriedAt are operator inputs, queriedAt bound by export-log.json), every required query must be present, and the instant must not be in the future. Provenance of the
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
        qat = None if rec.get("queriedAt") is None else parse_utc(rec["queriedAt"])
    except (KeyError, ValueError, TypeError):
        return ["malformed_times"]
    if cap < NOT_BEFORE:
        problems.append("captured_before_%s" % utc(NOT_BEFORE))
    if xend < NOT_BEFORE:
        problems.append("export_ends_before_%s" % utc(NOT_BEFORE))
    if xend > cap:
        problems.append("export_end_after_capture_time")
    if qat is not None and not xend <= qat <= cap:
        problems.append("queried_at_outside_export_end_and_capture_time")
    if wt != xend or wt - wf < WINDOW:
        problems.append("window_shorter_than_14_days")
    if rec.get("extrapolated") is not False:
        problems.append("extrapolated")
    if rec.get("verdictProposal") not in VERDICTS:
        problems.append("unknown_verdict")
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
            again = capture(input_dir, cap, False, xend, rec.get("step"), qat)
        except (Refused, OSError, ValueError, KeyError, TypeError, IndexError) as e:
            return problems + ["recompute_failed:%s" % type(e).__name__]
        if json.loads(json.dumps(again, sort_keys=True)) != json.loads(json.dumps(rec, sort_keys=True)):
            problems.append("record_differs_from_recomputation")
    return problems


EXPORT_JS = r"""// Teka R50 exporter (generated by teka_r50_capture.py export-script). Paste into the DevTools console of YOUR
// logged-in Grafana Cloud tab. Read-only: POST query_range / query through the datasource proxy, then saves the RAW
// responses (unmodified) as downloads, plus export-log.json. Nothing in Grafana is changed.
(async () => {
  const DS = __DS__, STEP = __STEP__, WIN = 14 * 86400, MARGIN = __MARGIN__;
  const RANGE = __RANGE__, COUNT = __COUNT__;
  const now = () => Date.now() / 1000;
  const END = Math.floor(now() / STEP) * STEP, START = END - WIN;
  const isoS = (t) => new Date(t * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const save = (name, text) => { const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], {type: 'application/json'})); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); };
  const post = (path, params) => fetch('/api/datasources/proxy/uid/' + encodeURIComponent(DS) + path, {method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(params)});
  const sha = async (text) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(text)))).map((b) => b.toString(16).padStart(2, '0')).join('');
  const log = {exportEnd: isoS(END), step: STEP, method: 'POST', datasourceUid: DS, files: []};
  for (const [id, q] of Object.entries(RANGE)) {
    // first point of the END - 14 d grid that is still inside the 14-day retention now (avoids the re-anchored grid)
    const start = START + Math.max(0, Math.ceil((now() - END + MARGIN) / STEP)) * STEP;
    const requestedAt = new Date().toISOString();
    const r = await post('/api/v1/query_range', {query: q, start: String(start), end: String(END), step: String(STEP)});
    const text = await r.text();
    log.files.push({file: id + '.json', query: q, start, end: END, step: STEP, httpStatus: r.status, serverDate: r.headers.get('date'), requestedAt,
                    receivedAt: new Date().toISOString(), sha256: await sha(text)});
    save(id + '.json', text);
    await new Promise((ok) => setTimeout(ok, 400));
  }
  {
    const requestedAt = new Date().toISOString();
    const r = await post('/api/v1/query', {query: COUNT, time: String(END)});
    const text = await r.text();
    log.files.push({file: 'Q1-count.json', query: COUNT, time: END, httpStatus: r.status, serverDate: r.headers.get('date'), requestedAt,
                    receivedAt: new Date().toISOString(), sha256: await sha(text)});
    save('Q1-count.json', text);
  }
  log.queriedAt = isoS(Math.ceil(now()));
  save('export-log.json', JSON.stringify(log, null, 1));
  console.log('R50 export done. Use: --export-end ' + log.exportEnd + ' --queried-at ' + log.queriedAt);
})();
"""


def export_script(ds_uid, step=DEFAULT_STEP):
    check_step(step)
    rng = {q["id"]: q["range"] for q in PROMQL}
    return (EXPORT_JS.replace("__DS__", json.dumps(ds_uid)).replace("__STEP__", str(step)).replace("__MARGIN__", str(EXPORT_MARGIN))
            .replace("__RANGE__", json.dumps(rng)).replace("__COUNT__", json.dumps(PROMQL[0]["instant"])))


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
    c.add_argument("--queried-at", help="instant (UTC, ...Z) AFTER the last export response; needed for a retention start edge")
    c.add_argument("--fake-now")
    e = sub.add_parser("export-script")
    e.add_argument("--datasource-uid", required=True)
    e.add_argument("--step", type=int, default=DEFAULT_STEP)
    r = sub.add_parser("verify-record")
    r.add_argument("record")
    r.add_argument("--input-dir", required=True)
    a = ap.parse_args(argv)
    try:
        if a.cmd == "queries":
            print(json.dumps({"promql": PROMQL, "superseded": SUPERSEDED, "unverified": UNVERIFIED, "sql": SQL}, indent=1))
            return 0
        if a.cmd == "export-script":
            print(export_script(a.datasource_uid, a.step))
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
            try:
                qat = parse_utc(a.queried_at) if a.queried_at else None
            except ValueError:
                raise Refused("queried_at_format: expected YYYY-MM-DDTHH:MM:SSZ")
            rec = capture(a.input_dir, now, test, xend, a.step, qat)
            fd = os.open(a.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w") as fh:
                fh.write(json.dumps(rec, sort_keys=True, indent=1) + "\n")
            print(json.dumps({"ok": True, "capturedAt": rec["capturedAt"], "exportEnd": rec["exportEnd"], "testMode": rec["testMode"], "verdictProposal": rec["verdictProposal"],
                              "notCaptured": rec["notCaptured"], "partialReasons": rec["partialReasons"][:20],
                              "retentionEdge": rec["retentionEdge"]["unobserved"]}, sort_keys=True))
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
