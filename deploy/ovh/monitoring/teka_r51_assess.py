#!/usr/bin/env python3
"""Teka Edu Phase 09-A.1: R51 shared-host capacity assessment from an R50 capture record. LOCAL TOOL, read-only.

It reads ONE record written by `teka_r50_capture.py capture` (schema teka-r50-capture/2) and proposes the R51 decision
with the thresholds already decided. It never connects to Grafana, Prometheus, the OVH hosts or production, never
changes an allocation and never closes R51: the owner decides, and any allocation change is its own authorization.

  python3 -I teka_r51_assess.py assess RECORD.json --input-dir DIR [--throttle THROTTLE.json] [--out OUT.json]

--input-dir is the directory of the owner's exports the record was captured from: the record is first checked with
`teka_r50_capture.verify_record` (no edited field, inputs unchanged, 14 days, not a test record). Without a valid
record the tool refuses (exit 1). TEST ONLY: TEKA_R51_TEST=1 with --allow-test-record skips that check for synthetic
fixtures and stamps `testMode: true` and `productionMeasurement: false` in the output.

--throttle (optional) is an owner export of the peak 5-minute throttled-period share per container, as a Prometheus
instant vector (value = share 0..1), e.g.
  max_over_time((rate(ovh_container_cpu_throttled_periods_total{name=~"..."}[5m])
                 / rate(ovh_container_cpu_periods_total{name=~"..."}[5m]))[14d:2m])
The R50 catalog does not capture throttling; without this file the SportRDC CPU criterion is NOT EVALUABLE (and the
answer is then « no SportRDC change »).

Decided inputs (never tuned by this tool):
- DECISIONS 2026-12-06 « Infrastructure unchanged »: Teka 0.75 vCPU / 512 MiB, FootRDC highest priority, SportRDC not
  reduced, no additional infrastructure cost.
- docs/v2-phase05c/CAPACITY-DECISION.md §1 pre-registered triggers: Teka cgroup peak above 435 MiB (85 % of 512) or any
  oom_kill -> memory candidate 736 MiB (CPU unchanged, owner decision); CPU candidate only on a p95 failure with
  throttling above 30 % (not observable in R50).
- docs/v2-phase07d/CAPACITY-NOTE.md: FootRDC is never a donor; SportRDC 1.00 -> 0.85 vCPU, CPU only, memory unchanged,
  reversible, only if necessary and if over 14 days SportRDC shows no new oom / oom_kill, a memory peak below 70 % of
  736 MiB and throttling below 30 %.
- RELEASE-GATES R51; STAGED-ROLLOUT stop lines (any oom_kill on the shared host; Teka memory > 435 MiB sustained).
Local estimates (arithmetic from local runs, labelled as such, never production):
- V2 memory increment about 63 MiB idle -> peak at 10 active children (CAPACITY-DECISION §2 item 5);
- V2 CPU about 0.10 cores average at 10 active children, 0.06 at 5 (CAPACITY-DECISION §5.5, 0.75 / 512 cell).
"""
import argparse
import importlib.util
import json
import math
import os
import sys

SCHEMA = "teka-r51-assessment/1"
HERE = os.path.dirname(os.path.abspath(__file__))

TEKA, FOOT, SPORT, MARIADB = "tootiye-prod-web", "footrdc-prod-wp", "sportrdc-prod-wp", "mariadb-wp"
LIMITS = {TEKA: {"cpu": 0.75, "memMiB": 512}, FOOT: {"cpu": 2.50, "memMiB": 1024},
          SPORT: {"cpu": 1.00, "memMiB": 736}, MARIADB: {"cpu": None, "memMiB": None}}
TEKA_STOP_MIB = 435.0                 # 85 % of 512 MiB (decided)
SPORT_MEM_SAFE_MIB = 0.70 * 736       # 515.2 MiB (decided criterion)
SPORT_THROTTLE_SAFE = 0.30            # decided criterion
SPORT_CPU_STEP = (1.00, 0.85)         # decided candidate, CPU only
FOOT_MEM_WATCH = 0.85                 # proposal: same 85 % ratio as Teka's stop line (not a decided FootRDC number)
V2_MEM_INCREMENT_MIB = 63.0           # local estimate, 10 active children
V2_CPU_INCREMENT = {5: 0.06, 10: 0.10}  # local estimate, average cores
DECIDED = [
    {"id": "teka-allocation", "value": "0.75 vCPU / 512 MiB", "source": "docs/DECISIONS.md 2026-12-06 « Infrastructure unchanged »"},
    {"id": "teka-memory-stop", "value": "435 MiB (85 % of 512)", "source": "docs/v2-phase05c/CAPACITY-DECISION.md §1; STAGED-ROLLOUT stop lines"},
    {"id": "oom-kill", "value": "any increase on any container is a stop line", "source": "STAGED-ROLLOUT monitoring; CAPACITY-DECISION §1"},
    {"id": "footrdc", "value": "highest priority, never a donor", "source": "DECISIONS 2026-12-06; CAPACITY-NOTE"},
    {"id": "sportrdc-step", "value": "1.00 -> 0.85 vCPU, CPU only, reversible, only if necessary and safe",
     "source": "docs/v2-phase07d/CAPACITY-NOTE.md; RELEASE-GATES R51"},
    {"id": "sportrdc-safe", "value": "no new oom/oom_kill in 14 d, memory peak < 70 % of 736 MiB, throttling < 30 %",
     "source": "docs/v2-phase07d/CAPACITY-NOTE.md"},
    {"id": "teka-cpu-trigger", "value": "p95 failure with throttling > 30 % and memory < 60 % -> CPU 1.0 candidate",
     "source": "CAPACITY-DECISION §1 (needs pilot latency evidence; not in R50)"},
]
# Pilot load estimate (local evidence; assumption: at most 3 children per household, one per grade).
STAGES = [
    {"stage": 1, "households": 1, "maxChildren": 3, "coveredBy": "local 5-child cell (B4, 21 min, writes): peak 194.9 MiB, 0.06 cores, p95 write 148 ms"},
    {"stage": 2, "households": 3, "maxChildren": 9, "coveredBy": "local 10-child cell (B4, 21 min, writes): peak 210.2 MiB, 0.10 cores, p95 write 196 ms"},
    {"stage": 3, "households": 5, "maxChildren": 15, "coveredBy": "NOT measured above 10 simultaneous children; not extrapolated. Re-assess before stage 3 from stage 1-2 observations"},
]


class Refused(Exception):
    pass


def load_r50():
    spec = importlib.util.spec_from_file_location("teka_r50_capture", os.path.join(HERE, "teka_r50_capture.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def per_container(rec, qid, field):
    out = {}
    for s in ((rec.get("queries") or {}).get(qid) or {}).get("series", []):
        name = (s.get("labels") or {}).get("name")
        if name and field in s:
            v = float(s[field])
            if not math.isfinite(v):
                raise Refused("non_finite_%s_%s:%s" % (qid, field, name))
            out[name] = max(out.get(name, float("-inf")), v)
    return out


def load_throttle(path):
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    data = doc.get("data", doc)
    if data.get("resultType") != "vector":
        raise Refused("throttle_not_an_instant_vector")
    out = {}
    for r in data.get("result", []):
        v = float(r["value"][1])
        if not 0.0 <= v <= 1.0:
            raise Refused("throttle_share_out_of_range")
        out[(r.get("metric") or {}).get("name", "?")] = v
    return out


def assess(rec, throttle=None):
    findings, notes = [], []
    verdict = rec.get("verdictProposal")
    complete = verdict in ("COMPLETE", "COMPLETE_WITH_RETENTION_EDGE")
    if verdict == "COMPLETE_WITH_RETENTION_EDGE":
        un = (rec.get("retentionEdge") or {}).get("unobserved") or {}
        notes.append("R50 is COMPLETE_WITH_RETENTION_EDGE: the first %s s of the window (%s .. %s) were expired by the 14-day "
                     "retention at export time and are NOT observed; peaks or OOM events inside them are not in this assessment."
                     % (un.get("seconds"), un.get("from"), un.get("to")))
    oom = per_container(rec, "Q2", "observedIncrease")
    cpu = per_container(rec, "Q3", "max")
    mem = per_container(rec, "Q4", "max")
    anon = {k: v / 1048576 for k, v in per_container(rec, "Q6", "max").items()}
    measured = {n: {"oomKillIncrease": oom.get(n), "peakCpuCores": cpu.get(n), "peakWorkingSetMiB": mem.get(n),
                    "peakAnonMiB": anon.get(n), "peakThrottledShare": (throttle or {}).get(n)} for n in LIMITS}

    if not complete:
        findings.append({"id": "R50_PARTIAL", "detail": "the record is PARTIAL (gaps or missing series): no complete 14-day evidence; nothing is extrapolated"})
    for n in LIMITS:
        if n not in mem or n not in oom:
            findings.append({"id": "SERIES_MISSING", "container": n, "detail": "Q2 or Q4 has no series for this container"})
    for n, inc in sorted(oom.items()):
        if inc > 0:
            findings.append({"id": "OOM_KILL_INCREASE", "container": n, "value": inc,
                             "detail": "stop line: any oom_kill on the shared host; investigate before stage 1"})

    teka = {"memory": "KEEP_512", "cpu": "KEEP_0.75"}
    tm, tc = mem.get(TEKA), cpu.get(TEKA)
    if tm is not None:
        projected = tm + V2_MEM_INCREMENT_MIB
        teka["projectedPeakMiB"] = round(projected, 1)
        teka["projectionBasis"] = "observed V1 peak + local V2 increment at 10 children (arithmetic, heaps do not simply add)"
        if tm > TEKA_STOP_MIB or oom.get(TEKA, 0) > 0:
            teka["memory"] = "TRIGGER_MEMORY_736_CANDIDATE"
            findings.append({"id": "TEKA_MEMORY_TRIGGER", "value": tm,
                             "detail": "pre-registered trigger met by V1 alone: memory 736 MiB candidate (CPU unchanged), owner decision and rerun"})
        elif projected > TEKA_STOP_MIB:
            teka["memory"] = "HEADROOM_AT_RISK"
            findings.append({"id": "TEKA_MEMORY_HEADROOM", "value": round(projected, 1),
                             "detail": "V1 peak + V2 increment exceeds 435 MiB: keep 512 for stage 1 (<= 3 children) with the stop line; "
                                       "a 736 MiB candidate before stage 2 is an owner decision (WEB host memory, no donor needed)"})
    if tc is not None:
        teka["projectedPeakCores10"] = round(tc + V2_CPU_INCREMENT[10], 3)
        if tc + V2_CPU_INCREMENT[10] > LIMITS[TEKA]["cpu"]:
            teka["cpu"] = "HEADROOM_AT_RISK"
            findings.append({"id": "TEKA_CPU_HEADROOM", "value": round(tc + V2_CPU_INCREMENT[10], 3),
                             "detail": "V1 peak 5-min CPU + local V2 average at 10 children exceeds 0.75; the pre-registered CPU trigger "
                                       "still needs pilot latency evidence (p95 + throttling)"})

    fm = mem.get(FOOT)
    foot = {"donor": False, "note": "FootRDC is never a donor (decided)"}
    if fm is not None and fm > FOOT_MEM_WATCH * LIMITS[FOOT]["memMiB"]:
        foot["memoryWatch"] = True
        findings.append({"id": "FOOTRDC_MEMORY_HIGH", "value": fm,
                         "detail": "FootRDC peak above 85 % of 1024 MiB (proposed watch ratio, not a decided threshold): owner review before stage 1"})

    sport = {"change": "NONE", "candidate": "1.00 -> 0.85 vCPU, CPU only"}
    necessary = teka["cpu"] == "HEADROOM_AT_RISK"
    if not necessary:
        sport["reason"] = "not necessary: Teka shows no CPU need in this record (a memory need is met from WEB host memory, not from SportRDC)"
    else:
        checks = {"noNewOomKill": oom.get(SPORT) == 0,
                  "memoryPeakBelow70pct": mem.get(SPORT) is not None and mem[SPORT] < SPORT_MEM_SAFE_MIB,
                  "throttlingBelow30pct": None if not throttle or SPORT not in throttle else throttle[SPORT] < SPORT_THROTTLE_SAFE,
                  "completeWindow": complete}
        sport["checks"] = checks
        if checks["throttlingBelow30pct"] is None:
            sport["reason"] = "necessary but NOT EVALUABLE: throttling not supplied (--throttle); no change"
        elif all(checks.values()):
            sport["change"] = "CANDIDATE"
            sport["reason"] = "necessary and every decided safety criterion met: a reversible CPU-only step is a candidate for the owner's separate authorization (rollback: any oom_kill or user-visible error -> 1.00)"
        else:
            sport["reason"] = "necessary but NOT SAFE on the decided criteria: no change"

    if not complete:
        proposal = "INCONCLUSIVE_PARTIAL_KEEP_ALLOCATIONS"
    elif any(f["id"] in ("OOM_KILL_INCREASE", "TEKA_MEMORY_TRIGGER", "FOOTRDC_MEMORY_HIGH", "SERIES_MISSING") for f in findings):
        proposal = "HOLD_INVESTIGATE_KEEP_ALLOCATIONS"
    elif teka["memory"] != "KEEP_512" or teka["cpu"] != "KEEP_0.75" or sport["change"] != "NONE":
        proposal = "CHANGE_CANDIDATE_FOR_OWNER"
    else:
        proposal = "KEEP_ALLOCATIONS"
    notes.append("peakAnonMiB (Q6) is optional and NOT coverage-checked: display only, no finding depends on it.")
    notes.append("R51 needs the owner's review; this is a proposal. Any allocation change is a separate owner authorization.")
    notes.append("Teka figures in R50 are V1 traffic only; the V2 part is a local estimate, not a production measurement.")
    return {"proposal": proposal, "findings": findings, "measured": measured, "teka": teka, "footrdc": foot, "sportrdc": sport,
            "pilotLoad": STAGES, "decidedInputs": DECIDED, "notes": notes}


def main(argv=None, env=None):
    env = os.environ if env is None else env
    ap = argparse.ArgumentParser(description="R51 capacity assessment from an R50 record (local)")
    sub = ap.add_subparsers(dest="cmd")
    a = sub.add_parser("assess")
    a.add_argument("record")
    a.add_argument("--input-dir")
    a.add_argument("--throttle")
    a.add_argument("--out")
    a.add_argument("--allow-test-record", action="store_true")
    args = ap.parse_args(argv)
    if args.cmd != "assess":
        ap.print_usage(sys.stderr)
        return 2
    try:
        with open(args.record, encoding="utf-8") as fh:
            rec = json.load(fh)
        r50 = load_r50()
        if rec.get("schema") != r50.SCHEMA:
            raise Refused("not_an_r50_record")
        test = False
        if args.allow_test_record:
            if env.get("TEKA_R51_TEST") != "1":
                raise Refused("test_record_outside_test_mode")
            test = True
        else:
            if not args.input_dir:
                raise Refused("input_dir_required: the record is verified against the owner's exports first")
            problems = r50.verify_record(rec, args.input_dir)
            if problems:
                print(json.dumps({"ok": False, "refused": "r50_record_not_acceptable", "problems": problems}, sort_keys=True))
                return 1
        throttle = load_throttle(args.throttle) if args.throttle else None
        res = {"schema": SCHEMA, "testMode": test, "productionMeasurement": not test,
               "r50": {"capturedAt": rec.get("capturedAt"), "exportEnd": rec.get("exportEnd"), "window": rec.get("window"),
                       "verdictProposal": rec.get("verdictProposal"), "recordVerified": not test},
               "throttleSupplied": throttle is not None, **assess(rec, throttle)}
        text = json.dumps(res, sort_keys=True, indent=1) + "\n"
        if args.out:
            fd = os.open(args.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w") as fh:
                fh.write(text)
        print(json.dumps({"ok": True, "proposal": res["proposal"], "testMode": test,
                          "findings": [f["id"] for f in res["findings"]]}, sort_keys=True))
        return 0
    except Refused as e:
        print(json.dumps({"ok": False, "refused": str(e)}))
        return 3


if __name__ == "__main__":
    sys.exit(main())
