#!/usr/bin/env python3
"""Phase 09-A workload with GENUINE decisions only (recorded playback), Sept 2026 - Jan 2027 and per month.

    python3 -I tools/audio-qa/scripts/workload_09a.py --out <EV>/phase09a/audio/workload-09a.json

Shipping set = the 08.3 frozen population (every current lesson version not superseded by a bound regenerated version,
plus bound regenerated / adopted versions). Disposition per sha256 by pilot_manifest_09a.disposition (played-only).
Counts MEASURED; hours PROJECTED (51 s / 29 s per decision, MEASURED owner pace; audio-only floor). Sampling of ordinary
narration stays a PROPOSAL (RISK-BASED-AUDIO-ACCEPTANCE.md) and is NOT applied here.
"""
import argparse
import importlib.util
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

_p = Path(__file__).with_name("pilot_manifest_09a.py")
_s = importlib.util.spec_from_file_location("pm", _p)
PM = importlib.util.module_from_spec(_s)
_s.loader.exec_module(PM)


def run(ev=PM.EV):
    ev = Path(ev)
    pop = [json.loads(l) for l in (ev / "phase083/review/population/population.jsonl").read_text().splitlines() if l.strip()]
    dec, meta = PM.load_decisions(ev)
    ship = [i for i in pop if not i.get("supersededBy")]
    rank = {"D": 0, "C": 1, "B": 2, "A": 3}
    files = {}
    for i in sorted(ship, key=lambda i: (rank[i["category"]], i["date"])):
        if i["sha256"] not in files:
            files[i["sha256"]] = {"cat": i["category"], "dur": i["durationS"] or 0, "month": i["month"],
                                  "d": PM.disposition(dec.get(i["sha256"], []))[0]}

    def tally(fs):
        c = Counter(f["d"] for f in fs)
        rem = [f for f in fs if f["d"] in ("pending_listening", "unplayed_decision", "burst_flag")]
        dur = sum(f["dur"] for f in rem)
        cd = [f for f in rem if f["cat"] in ("C", "D")]
        return {"distinctFiles": len(fs), "byDisposition": dict(c), "remaining": len(rem),
                "hoursAt51s": round(len(rem) * 51 / 3600, 1), "hoursAt29s": round(len(rem) * 29 / 3600, 1),
                "audioOnlyHours1Pass": round(dur / 3600, 2), "audioOnlyHours1.44": round(dur * 1.44 / 3600, 2),
                "remainingCD": len(cd), "remainingCDHoursAt51s": round(len(cd) * 51 / 3600, 1)}
    by_m = defaultdict(list)
    for f in files.values():
        by_m[f["month"]].append(f)
    return {"schema": "teka-v2-p09a-workload/1",
            "notice": "Genuine decisions only (recorded playback). MEASURED counts, PROJECTED hours. No agent listened. "
                      "Sampling is a proposal for ordinary narration only and is not applied here.",
            "ownerExports": meta, "septJan": tally(list(files.values())),
            "byMonth": {m: tally(v) for m, v in sorted(by_m.items())}}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    d = run()
    Path(a.out).write_text(json.dumps(d, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({"septJan": d["septJan"], "byMonth": {k: (v["distinctFiles"], v["remaining"], v["hoursAt51s"]) for k, v in d["byMonth"].items()}}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    sys.exit(main())
