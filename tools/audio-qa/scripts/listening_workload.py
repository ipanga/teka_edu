#!/usr/bin/env python3
"""Phase 08.3 listening workload scenarios (MEASURED counts, PROJECTED times). Stdlib only; reads, never writes media.

    python3 tools/audio-qa/scripts/listening_workload.py --review <EV>/phase083/review [--export <owner export> …]

Unit of listening = one distinct file (sha256): a human decision applies to exact bytes only. Shipping set = every
current lesson version that is not superseded by a bound regenerated version, plus every bound regenerated version.
For every file of the shipping set exactly one disposition:
  decided        the owner already decided these exact bytes and accepted them (never asked again)
  blocked        the owner refused / asked to regenerate these exact bytes and no replacement is bound: a NEW version
                 must be made and listened (counted as +1 PROJECTED listen after regeneration)
  full           category C or D, undecided: listened in full
  sample         category A or B, undecided, drawn in the frozen sample (stage 1 or 2)
  unsampled      category A or B, undecided, not drawn: covered only by the group bound, never individually listened
Superseded current versions are listed (not shipped unless their replacement is refused). Regenerated files are never
assumed reviewed. Times: decisions × seconds-per-decision (owner exports) and an audio-only floor (duration × plays).
"""
import argparse
import json
import statistics
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "audio-qa"))
from teka_audio_qa import acceptance as A  # noqa: E402

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
EXPORTS = [EV / "phase082/owner-export/teka-controle-08-2c0955fa8f60c0b5-2026-12-10T07-12-38-033Z.json",
           EV / "phase083/owner-export/teka-verif-082-003c3bb8c3d1f432-2026-12-10T12-04-48-395Z.json"]
PILOT = ("2026-09-01", "2026-09-11")
POS = {"accepter", "correct"}


def ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def pace(path):
    d = json.load(open(path, encoding="utf-8"))
    dec = [f for f in d.get("files", []) if f.get("decision") and f.get("updatedAt")]
    t = sorted(ts(f["updatedAt"]) for f in dec)
    gaps = [(b - a).total_seconds() for a, b in zip(t, t[1:])]
    span = (t[-1] - t[0]).total_seconds()
    big = max(gaps)
    return {"export": Path(path).name, "page": d.get("page", d.get("schema")), "device": d.get("device"),
            "decisions": len(dec), "spanMin": round(span / 60, 1),
            "secPerDecision": round(span / len(dec), 1),
            "secPerDecisionWithoutLongestGap": round((span - big) / (len(dec) - 1), 1),
            "longestGapS": round(big), "medianGapS": round(statistics.median(gaps), 1),
            "playsPerDecision": round(sum(f.get("plays", 0) for f in dec) / len(dec), 2),
            "passagePlaysPerDecision": round(sum(f.get("passagePlays", 0) for f in dec) / len(dec), 2),
            "note": "updatedAt is the last change of a row (decision or comment); the span runs from the first to the "
                    "last decision, so time before the first decision is not counted (lower bound)"}


def dispositions(items, sample_rows, window=None):
    """sha256 -> (disposition, category, durationS, grade, month)"""
    ship = [i for i in items if not i.get("supersededBy") and (window is None or window[0] <= i["date"] <= window[1])]
    drawn = {}
    for g, x in sample_rows.items():
        for r in x["sample"]:
            drawn[r["sha256"]] = r["stage"]
    out = {}
    rank = {"D": 0, "C": 1, "B": 2, "A": 3}
    for i in sorted(ship, key=lambda i: rank[i["category"]]):
        s = i["sha256"]
        if s in out:
            continue
        oc = i.get("ownerCurrent")
        if oc in POS:
            d = "decided"
        elif oc:
            d = "blocked"
        elif i["category"] in ("C", "D"):
            d = "full"
        elif s in drawn:
            d = "sample%d" % drawn[s]
        else:
            d = "unsampled"
        out[s] = {"d": d, "cat": i["category"], "dur": i["durationS"] or 0, "grade": i["grade"], "month": i["month"],
                  "kind": i["kind"]}
    return out, ship


def tally(disp, spd, plays):
    c = Counter(v["d"] for v in disp.values())
    dur = defaultdict(float)
    for v in disp.values():
        dur[v["d"]] += v["dur"]

    def listen(keys):
        n = sum(c[k] for k in keys)
        secs = sum(dur[k] for k in keys)
        return {"files": n, "hoursAtPace": {str(p): round(n * p / 3600, 1) for p in spd},
                "audioOnlyHours": round(secs * plays / 3600, 2)}
    by_cat = Counter((v["cat"], v["d"]) for v in disp.values())
    return {"files": len(disp), "byDisposition": dict(c), "byCategoryDisposition": {"%s:%s" % k: n for k, n in sorted(by_cat.items())},
            "listen_full_all": listen(["full", "sample1", "sample2", "unsampled"]),
            "listen_CD_plus_stage1": listen(["full", "sample1"]),
            "listen_CD_plus_stage2": listen(["full", "sample1", "sample2"]),
            "listen_CD_only": listen(["full"]),
            "regenerationsThenListen": c["blocked"]}


def month_plan(items, month, spd):
    """A future month: no owner decision, no regeneration yet; the same classifier on the month's current items, a
    fresh per-month frame per group (hypergeometric c = 0, p0 = alpha = 5 %, per group and Šidák)."""
    cur = [i for i in items if i["kind"] == "current" and i["month"] == month]
    seen, cd, groups = set(), 0, defaultdict(set)
    rank = {"D": 0, "C": 1, "B": 2, "A": 3}
    for i in sorted(cur, key=lambda i: rank[i["category"]]):
        if i["sha256"] in seen:
            continue
        seen.add(i["sha256"])
        if i["category"] in ("C", "D"):
            cd += 1
        else:
            groups[i["group"]].add(i["sha256"])
    k = len(groups)
    a_sim = A.sidak_alpha(0.05, k)
    n1 = sum(A.hypergeometric_n(len(v), 0.05, 0.05) for v in groups.values())
    n2 = sum(A.hypergeometric_n(len(v), 0.05, a_sim) for v in groups.values())
    ab = sum(len(v) for v in groups.values())
    return {"month": month, "files": len(seen), "CD_full": cd, "AB_frame": ab, "groups": k, "stage1": n1, "stage2": n2,
            "listen_stage1": cd + n1, "listen_stage2": cd + n2, "listen_full": len(seen),
            "hours_stage1": {str(p): round((cd + n1) * p / 3600, 1) for p in spd},
            "hours_stage2": {str(p): round((cd + n2) * p / 3600, 1) for p in spd},
            "hours_full": {str(p): round(len(seen) * p / 3600, 1) for p in spd}}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--review", required=True)
    ap.add_argument("--export", action="append")
    a = ap.parse_args(argv)
    rv = Path(a.review)
    items = [json.loads(l) for l in open(rv / "population" / "population.jsonl", encoding="utf-8")]
    man = json.load(open(rv / "sampling-v2" / "sample-preview.json", encoding="utf-8"))
    paces = [pace(p) for p in (a.export or EXPORTS)]
    spd = sorted({51.0, 29.0})
    plays = 1.44
    full, ship = dispositions(items, man["frameSets"]["sept-jan"]["groups"])
    pil, pship = dispositions(items, man["frameSets"]["pilot-0901-0911"]["groups"], PILOT)
    superseded = [i for i in items if i.get("supersededBy")]
    out = {"schema": "teka-p083-listening-workload/2", "sampleDraw": man.get("drawKind"),
           "notice": "Counts MEASURED from the frozen population; hours PROJECTED from measured owner pace. No agent "
                     "listened. Sampling is a proposal, not approved. Sample sizes are fixed by the frozen plan; which files are drawn comes from the PREVIEW draw until the owner phrase is given.",
           "ownerPace": paces, "secondsPerDecisionUsed": spd, "playsPerFileUsed": plays,
           "superseded": {"items": len(superseded), "uniqueSha256": len({i['sha256'] for i in superseded})},
           "scenario1_pilot": dict(tally(pil, spd, plays), window=PILOT, lessons=len({i["lessonKey"] for i in pship}),
                                   lessonsByGrade=dict(Counter(g for g in {(i["lessonKey"], i["grade"]) for i in pship} for g in [g[1]]))),
           "scenario2_septjan": dict(tally(full, spd, plays), lessons=len({i["lessonKey"] for i in ship})),
           "scenario3_month": [month_plan(items, m, spd) for m in ("september", "october", "november", "december", "january")]}
    ms = out["scenario3_month"]
    out["scenario3_month_mean"] = {k: round(statistics.mean(m[k] for m in ms), 1)
                                   for k in ("files", "CD_full", "AB_frame", "stage1", "stage2", "listen_stage1", "listen_stage2", "listen_full")}
    (rv / "workload").mkdir(exist_ok=True)
    json.dump(out, open(rv / "workload" / "workload.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False, indent=1)[:6000])


if __name__ == "__main__":
    sys.exit(main())
