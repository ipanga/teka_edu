#!/usr/bin/env python3
"""Phase 08.3 acceptance-sampling PROPOSAL: freeze the sampling frames, then draw (two separate steps).

    # 1. freeze: frames (unique sha256 per A/B group) + plan + seed, written BEFORE any draw
    python3 tools/audio-qa/scripts/acceptance_sample.py freeze --population <EV>/phase083/review/population \
        --out <EV>/phase083/review/sampling --record docs/v2-phase08.3/sampling/freeze.json
    git add docs/v2-phase08.3/sampling/freeze.json && git commit …          # the seed is now on record
    # 2. draw: refuses unless the freeze record is committed unchanged in HEAD and the frames still hash the same
    python3 tools/audio-qa/scripts/acceptance_sample.py draw --record docs/v2-phase08.3/sampling/freeze.json \
        --out <EV>/phase083/review/sampling

STATUS: PROPOSAL, NOT APPROVED. Nothing here accepts any recording. The plan applies only after the technical checks and
the calibration, and only if the owner and a qualified French reviewer approve it. A sample never proves that every
recording is correct; it bounds a group's defect rate with a stated confidence.

Frames: for each sampling group of categories A and B (``risk.group_of``), the distinct sha256 of the items of the
Sept–Jan population that (a) are not superseded and (b) carry no owner decision on those exact bytes. Owner-decided files
are listed apart (never counted as sample draws: they were chosen because they were flagged, not at random). A second
frame set restricts the same groups to the initial-pilot window (lessons dated 2026-09-01 … 2026-09-11).

Draw: each frame is ordered by sha256(seed | frame | group | sha256) ascending. The first n1 files are the per-group
plan (hypergeometric, c = 0, p0, alpha per group); the first n2 >= n1 files are the simultaneous plan (Šidák-adjusted
alpha over the k groups of the frame set). A prefix of a uniformly random order is a simple random sample, so both
plans come from one ordering and stage 2 only extends stage 1. The seed is derived from the frame-set digest (nobody
chooses it after seeing the files): seed = sha256("teka-p083-acceptance/1|" + framesSha256).
"""
import argparse
import hashlib
import json
import subprocess
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "audio-qa"))
from teka_audio_qa import acceptance as A, risk  # noqa: E402

PLAN = {"p0": 0.05, "alpha": 0.05, "c": 0, "familyAlpha": 0.05, "multiplicity": "sidak"}
PILOT_WINDOW = ("2026-09-01", "2026-09-11")
STATUS = "PROPOSAL — NOT APPROVED (owner + qualified French reviewer approval required; nothing is accepted by this file)"


def canon(o):
    return json.dumps(o, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def h(b):
    return hashlib.sha256(b).hexdigest()


def group_rank():
    order = [g for g, _, _ in risk.B_GROUPS] + [g for g, _, _ in risk.A_GROUPS]
    return {g: i for i, g in enumerate(order)}


def build_frames(items, window=None):
    rank = group_rank()
    best, decided = {}, {}
    for it in items:
        if it["category"] not in ("A", "B") or it.get("supersededBy"):
            continue
        if window and not (window[0] <= it["date"] <= window[1]):
            continue
        if it.get("ownerCurrent"):
            decided[it["sha256"]] = {"group": it["group"], "decision": it["ownerCurrent"]}
            continue
        g = it["group"]
        if it["sha256"] not in best or rank[g] < rank[best[it["sha256"]]]:
            best[it["sha256"]] = g
    for s in decided:                          # bytes decided anywhere are decided everywhere
        best.pop(s, None)
    groups = defaultdict(list)
    for s, g in best.items():
        groups[g].append(s)
    return {g: sorted(v) for g, v in sorted(groups.items())}, dict(sorted(decided.items()))


def plan_sizes(frames, plan):
    k = len([g for g in frames if frames[g]])
    a_sim = A.sidak_alpha(plan["familyAlpha"], k) if plan["multiplicity"] == "sidak" else A.bonferroni_alpha(plan["familyAlpha"], k)
    out = {}
    for g, shas in frames.items():
        N = len(shas)
        n1 = A.hypergeometric_n(N, plan["p0"], plan["alpha"], plan["c"])
        n2 = max(n1, A.hypergeometric_n(N, plan["p0"], a_sim, plan["c"]))
        out[g] = {"N": N, "n1": n1, "n2": n2, "D0": A.defects_exceeding(N, plan["p0"])}
    return out, k, a_sim


def freeze(a):
    pop = Path(a.population)
    sums = dict(reversed(l.split("  ", 1)) for l in (pop / "SHA256SUMS").read_text().splitlines() if l.strip())
    pbytes = (pop / "population.jsonl").read_bytes()
    if h(pbytes) != sums["population.jsonl"]:
        raise SystemExit("REFUSED: population.jsonl differs from its SHA256SUMS")
    items = [json.loads(l) for l in pbytes.decode().splitlines()]
    frames = {"sept-jan": build_frames(items), "pilot-0901-0911": build_frames(items, PILOT_WINDOW)}
    body = {"schema": "teka-p083-acceptance-frames/1", "status": STATUS, "classifier": risk.VERSION,
            "populationSha256": h(pbytes), "pilotWindow": PILOT_WINDOW,
            "frameSets": {k: {"groups": v[0], "ownerDecidedExcluded": v[1]} for k, v in frames.items()}}
    fbytes = canon(body)
    fsha = h(fbytes)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "frames.json").write_bytes(fbytes)
    seed = h(("teka-p083-acceptance/1|" + fsha).encode())
    plans = {}
    for k, (fr, _) in frames.items():
        sizes, kk, a_sim = plan_sizes(fr, PLAN)
        plans[k] = {"groups": sizes, "k": kk, "perGroupAlpha": PLAN["alpha"], "simultaneousPerGroupAlpha": a_sim,
                    "n1Total": sum(v["n1"] for v in sizes.values()), "n2Total": sum(v["n2"] for v in sizes.values()),
                    "frameTotal": sum(v["N"] for v in sizes.values())}
    rec = {"schema": "teka-p083-acceptance-freeze/1", "status": STATUS,
           "frozenAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "classifier": risk.VERSION, "populationSha256": h(pbytes), "framesFile": str(out / "frames.json"),
           "framesSha256": fsha, "seedDerivation": 'sha256("teka-p083-acceptance/1|" + framesSha256)', "seed": seed,
           "ordering": "ascending sha256(seed + '|' + frameSet + '|' + group + '|' + sha256)",
           "plan": PLAN, "plans": plans,
           "rules": ["population and frames frozen before any draw; seed derived from the frame digest, recorded here",
                     "no file is excluded from a frame because it is difficult; owner-decided bytes are listed apart",
                     "every sampled file is listened in full by a qualified francophone; failures and « unsure » kept",
                     "c = 0: any defect stops acceptance of the group; a systematic defect escalates the whole group and "
                     "every group sharing its cause to full listening / regeneration",
                     "any change of voice, lexicon, rules, policy, adapter or file bytes voids the frame: re-freeze",
                     "accepted-by-sampling is a group state, never an individual listening approval, never production"]}
    rp = Path(a.record)
    rp.parent.mkdir(parents=True, exist_ok=True)
    rp.write_text(json.dumps(rec, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("frozen: frames %s seed %s… sept-jan n1=%d n2=%d frame=%d; pilot n1=%d n2=%d frame=%d" % (
        fsha[:16], seed[:16], plans["sept-jan"]["n1Total"], plans["sept-jan"]["n2Total"], plans["sept-jan"]["frameTotal"],
        plans["pilot-0901-0911"]["n1Total"], plans["pilot-0901-0911"]["n2Total"], plans["pilot-0901-0911"]["frameTotal"]))


def committed(path):
    p = Path(path).resolve()
    repo = subprocess.run(["git", "-C", str(p.parent), "rev-parse", "--show-toplevel"], capture_output=True, text=True).stdout.strip()
    if not repo:
        return False, "not in a git repository"
    rel = str(p.relative_to(repo))
    if subprocess.run(["git", "-C", repo, "ls-files", "--error-unmatch", rel], capture_output=True).returncode:
        return False, "freeze record not tracked by git"
    if subprocess.run(["git", "-C", repo, "diff", "--quiet", "HEAD", "--", rel]).returncode:
        return False, "freeze record differs from HEAD"
    commit = subprocess.run(["git", "-C", repo, "log", "-1", "--format=%H %cI", "--", rel], capture_output=True, text=True).stdout.strip()
    return True, commit


def order_key(seed, fs, g, sha):
    return h(("%s|%s|%s|%s" % (seed, fs, g, sha)).encode())


def draw(a):
    rec = json.load(open(a.record, encoding="utf-8"))
    ok, info = committed(a.record)
    if not ok and not a.allow_uncommitted:
        raise SystemExit("REFUSED: " + info + " (commit the freeze record before drawing)")
    fbytes = Path(rec["framesFile"]).read_bytes()
    if h(fbytes) != rec["framesSha256"]:
        raise SystemExit("REFUSED: frames.json changed since the freeze")
    if h(("teka-p083-acceptance/1|" + rec["framesSha256"]).encode()) != rec["seed"]:
        raise SystemExit("REFUSED: seed does not follow its recorded derivation")
    frames = json.loads(fbytes)
    pop = {}
    for line in open(Path(rec["framesFile"]).parent.parent / "population" / "population.jsonl", encoding="utf-8"):
        it = json.loads(line)
        pop.setdefault(it["sha256"], []).append(it)
    out = {"schema": "teka-p083-acceptance-sample/1", "status": STATUS, "freezeRecord": str(Path(a.record).resolve()),
           "freezeCommit": info if ok else "UNCOMMITTED (test run only)", "framesSha256": rec["framesSha256"],
           "seed": rec["seed"], "plan": rec["plan"], "drawnAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "frameSets": {}}
    for fs, body in frames["frameSets"].items():
        plans = rec["plans"][fs]
        gs = {}
        for g, shas in body["groups"].items():
            p = plans["groups"][g]
            ordered = sorted(shas, key=lambda s: order_key(rec["seed"], fs, g, s))[:p["n2"]]
            rows = []
            for i, s in enumerate(ordered, 1):
                its = pop[s]
                rows.append({"rank": i, "stage": 1 if i <= p["n1"] else 2, "sha256": s,
                             "keys": sorted(x["key"] for x in its), "grade": sorted({x["grade"] for x in its}),
                             "month": sorted({x["month"] for x in its})})
            n1, n2, N = p["n1"], p["n2"], p["N"]
            gs[g] = {"label": risk.GROUP_LABEL.get(g, g), "N": N, "n1": n1, "n2": n2, "D0": p["D0"],
                     "census": n2 >= N,
                     "ifZeroDefectsStage1": {"hypergeometricUpperDefects": A.hypergeometric_upper(0, n1, N, rec["plan"]["alpha"])[0],
                                             "clopperPearsonUpper": round(A.clopper_pearson_upper(0, n1, rec["plan"]["alpha"]), 4)},
                     "ifZeroDefectsStage2": {"hypergeometricUpperDefects": A.hypergeometric_upper(0, n2, N, plans["simultaneousPerGroupAlpha"])[0],
                                             "alpha": plans["simultaneousPerGroupAlpha"]},
                     "sample": rows}
        out["frameSets"][fs] = {"k": plans["k"], "n1Total": plans["n1Total"], "n2Total": plans["n2Total"],
                                "frameTotal": plans["frameTotal"], "perGroupAlpha": plans["perGroupAlpha"],
                                "simultaneousPerGroupAlpha": plans["simultaneousPerGroupAlpha"], "groups": gs}
    o = Path(a.out)
    o.mkdir(parents=True, exist_ok=True)
    b = json.dumps(out, ensure_ascii=False, indent=1).encode()
    (o / "sample-manifest.json").write_bytes(b)
    (o / "SHA256SUMS").write_text("%s  frames.json\n%s  sample-manifest.json\n" % (h(fbytes), h(b)), encoding="utf-8")
    for fs, v in out["frameSets"].items():
        print("%s: k=%d stage1 %d, stage2 %d of %d frame files" % (fs, v["k"], v["n1Total"], v["n2Total"], v["frameTotal"]))


def main(argv=None):
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    f = sp.add_parser("freeze")
    f.add_argument("--population", required=True)
    f.add_argument("--out", required=True)
    f.add_argument("--record", required=True)
    d = sp.add_parser("draw")
    d.add_argument("--record", required=True)
    d.add_argument("--out", required=True)
    d.add_argument("--allow-uncommitted", action="store_true", help="tests only; the manifest is then marked UNCOMMITTED")
    a = ap.parse_args(argv)
    (freeze if a.cmd == "freeze" else draw)(a)


if __name__ == "__main__":
    sys.exit(main())
