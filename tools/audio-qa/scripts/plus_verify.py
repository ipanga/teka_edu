"""« plus » verifier runner + evaluation (Phase 08.2).

    venv/bin/python scripts/plus_verify.py run <plus-dir>                 # measure every occurrence (cached, resumable)
    venv/bin/python scripts/plus_verify.py eval <plus-dir> dev            # metrics on the DEV split (tuning allowed)
    venv/bin/python scripts/plus_verify.py tune <plus-dir> <log.json>     # decision grid on DEV only, log committed
    venv/bin/python scripts/plus_verify.py heldout <plus-dir> <record.json>   # HELD-OUT once (ledger "plusverify/1")

run: <plus-dir>/cases.jsonl (scripts/plus_cases.py) -> <plus-dir>/measure/<key>.json per file, key = sha256(audio sha256,
expectation fingerprint, plusverify VERSION, acoustic-config sha256). Measurements (phone-model hypothesis scores,
localisation, acoustics) do not depend on the decision block of config/plusverify.json, so tuning the decision never
re-measures. Real and synthetic labels are always reported separately.
"""
from collections import Counter
import copy
from hashlib import sha256
import itertools
import json
import math
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import ledger as L, plusverify as PV  # noqa: E402
from teka_audio_qa.batch import expect_key, load_expect  # noqa: E402

EVALUATION = "plusverify/1"


def mkey(case, exp, C):
    ac = sha256(json.dumps(C["acoustic"], sort_keys=True).encode()).hexdigest()
    return sha256("\x00".join([case["sha256"], exp.get("fingerprint") or "", PV.VERSION, ac]).encode()).hexdigest()


def load_cases(d):
    return [json.loads(l) for l in open(os.path.join(d, "cases.jsonl"), encoding="utf-8")]


def run(d):
    from teka_audio_qa.phonrec import Aligner
    C = PV.load_config()
    al = Aligner()
    exps = {}
    os.makedirs(os.path.join(d, "measure"), exist_ok=True)
    n = done = 0
    for c in load_cases(d):
        if c.get("missing") or not c.get("plusCount"):
            continue
        if c["expectFile"] not in exps:
            exps[c["expectFile"]] = load_expect(c["expectFile"])
        exp = exps[c["expectFile"]][expect_key(c["text"], c["grade"] or "GS")]
        k = mkey(c, exp, C)
        p = os.path.join(d, "measure", k + ".json")
        n += 1
        if os.path.isfile(p):
            continue
        ev = json.load(open(os.path.join(c["workDir"], c["evidence"]), encoding="utf-8"))
        res = PV.verify(ev, exp, c["file"], c["workDir"], al, C)
        tmp = p + ".tmp"
        json.dump({"sha256": c["sha256"], "key": k, "occurrences": res}, open(tmp, "w"), ensure_ascii=False)
        os.replace(tmp, p)
        done += 1
        if done % 25 == 0:
            print("measured", done, flush=True)
    print("files with plus", n, "newly measured", done)


def load_measured(d, C=None):
    C = C or PV.load_config()
    exps = {}
    out = []
    for c in load_cases(d):
        if c.get("missing") or not c.get("plusCount"):
            continue
        if c["expectFile"] not in exps:
            exps[c["expectFile"]] = load_expect(c["expectFile"])
        exp = exps[c["expectFile"]][expect_key(c["text"], c["grade"] or "GS")]
        p = os.path.join(d, "measure", mkey(c, exp, C) + ".json")
        if os.path.isfile(p):
            out.append((c, json.load(open(p, encoding="utf-8"))["occurrences"]))
    return out


def redecide(occ, expected, C):
    if occ.get("posterior") is None:
        return None, 0.0, "UNCERTAIN", occ.get("reasons", [])
    return PV.decide_occurrence(occ["posterior"], occ["acoustic"], occ["context"], set(expected or []), C)


def cp(k, n, a=0.05):
    """Exact two-sided Clopper-Pearson interval (bisection on the binomial CDF; no scipy)."""
    def cdf(x, p):
        return sum(math.comb(n, i) * p ** i * (1 - p) ** (n - i) for i in range(0, x + 1))

    def solve(f, lo=0.0, hi=1.0):
        for _ in range(60):
            m = (lo + hi) / 2
            if f(m):
                lo = m
            else:
                hi = m
        return (lo + hi) / 2
    if n == 0:
        return [None, None]
    lo = 0.0 if k == 0 else solve(lambda p: 1 - cdf(k - 1, p) < a / 2)
    hi = 1.0 if k == n else solve(lambda p: cdf(k, p) > a / 2)
    return [round(lo, 3), round(hi, 3)]


def rows_for(d, split, C, sources=("real", "synthetic")):
    rows = []
    for c, occs in load_measured(d, C):
        if c.get("split") != split or c["labelSource"] not in sources:
            continue
        by = {o["ordinal"]: o for o in occs}
        for lb in c.get("occLabels", []):
            o = by.get(lb["ordinal"])
            if not o:
                continue
            exp = lb.get("expected")
            if c["labelSource"] == "synthetic":
                # synthetic: the expected form for the PASS/FAIL view is the CLEAN render's requested form
                exp = [c["meta"]["synthRequested"]] if c["meta"]["synthKind"] == "clean" else None
            dec, conf, verdict, reasons = redecide(o, exp or [], C)
            rows.append({"case": c["itemId"], "sha256": c["sha256"], "labelSource": c["labelSource"], "tier": lb["tier"],
                         "ordinal": lb["ordinal"], "context": o["context"]["kind"], "heard": lb.get("heard"),
                         "notHeard": lb.get("notHeard"), "expected": exp, "decided": dec, "verdict": verdict,
                         "modelBest": o.get("modelBest"), "fricS": (o.get("acoustic") or {}).get("fricS"),
                         "voiceBar": (o.get("acoustic") or {}).get("voiceBarFrac"), "reasons": reasons,
                         "synthKind": c["meta"].get("synthKind"), "text": c["text"]})
    return rows


def metrics(rows):
    """Per label source: 3x3 confusion (heard x decided, + UNCERTAIN), 'not-X' rows for explicit rejections,
    binary detection vs the owner's expectation: sensitivity (wrong pronunciations caught as FAIL), false
    acceptance (wrong -> PASS), false rejection (right -> FAIL), routed (UNCERTAIN)."""
    out = {}
    for src in ("real", "synthetic"):
        R = [r for r in rows if r["labelSource"] == src]
        if not R:
            continue
        conf = Counter()
        for r in R:
            h = r["heard"] or ("not-" + r["notHeard"] if r.get("notHeard") else None)
            conf[(h, r["decided"] or "UNCERTAIN")] += 1
        if src == "real":
            bad = [r for r in R if r["tier"] == "rejected-explicit"]
            good = [r for r in R if r["tier"] == "accepted-stated"]
        else:  # synthetic: swapped occurrence = wrong vs the clean render's request; clean = right
            bad = [r for r in R if r["synthKind"] == "plus_swap"]
            good = [r for r in R if r["synthKind"] == "clean"]
        # for synthetic swaps the verdict is computed against the clean form: re-evaluate
        def verdict_vs(r, exp):
            if r["decided"] is None:
                return "UNCERTAIN"
            return "PASS" if r["decided"] in exp else "FAIL"
        if src == "synthetic":
            other = {"ply": "plys", "plys": "ply"}
            for r in bad:
                r["verdict"] = verdict_vs(r, [other.get(r["heard"], "?")])
        caught = sum(r["verdict"] == "FAIL" for r in bad)
        fa = sum(r["verdict"] == "PASS" for r in bad)
        fr = sum(r["verdict"] == "FAIL" for r in good)
        gp = sum(r["verdict"] == "PASS" for r in good)
        decided3 = [r for r in R if r["heard"] and r["decided"]]
        acc3 = sum(r["heard"] == r["decided"] for r in decided3)
        out[src] = {"n": len(R), "wrong": len(bad), "right": len(good),
                    "sensitivity": [caught, len(bad), cp(caught, len(bad))],
                    "falseAcceptance": [fa, len(bad), cp(fa, len(bad))],
                    "wrongRouted": [len(bad) - caught - fa, len(bad)],
                    "falseRejection": [fr, len(good), cp(fr, len(good))],
                    "rightAutoPass": [gp, len(good), cp(gp, len(good))],
                    "rightRouted": [len(good) - gp - fr, len(good)],
                    "decidedAccuracy3": [acc3, len(decided3), cp(acc3, len(decided3))],
                    "uncertainShare": [sum(r["decided"] is None for r in R), len(R)],
                    "confusion": {"%s -> %s" % k: v for k, v in sorted(conf.items(), key=str)},
                    "uncertainReasons": Counter(r["reasons"][0].split("(")[0].split(":")[0] if r["reasons"] else "?"
                                                for r in R if r["decided"] is None).most_common(),
                    "byContext": {k: dict(Counter(r["verdict"] for r in R if r["context"] == k)) for k in
                                  sorted({r["context"] for r in R})},
                    "unstatedAccepted": dict(Counter("%s -> %s" % (r["heard"], r["decided"]) for r in R
                                                     if r["tier"] == "accepted-unstated"))}
    return out


def evaluate(d, split, C=None, quiet=False):
    if split != "dev":
        raise SystemExit("eval prints DEV only; the held-out split goes through 'heldout' (ledger)")
    C = C or PV.load_config()
    rows = rows_for(d, "dev", C)
    m = metrics(rows)
    if not quiet:
        print(json.dumps(m, indent=1, ensure_ascii=False, default=str))
    return m, rows


GRID = {"plyMaxFricS": [0.01, 0.015, 0.02, 0.025], "sMinFricS": [0.025, 0.03, 0.04, 0.05],
        "marginFullS": [0.02], "minConfidence": [0.0, 0.25, 0.5], "mode": ["acoustic", "both", "model"]}


def tune(d, log):
    C0 = PV.load_config()
    res = []
    for combo in itertools.product(*GRID.values()):
        C = copy.deepcopy(C0)
        for k, v in zip(GRID, combo):
            C["decision"][k] = v
        if C["decision"]["plyMaxFricS"] > C["decision"]["sMinFricS"]:
            continue
        m = metrics(rows_for(d, "dev", C))
        rr, ss = m.get("real", {}), m.get("synthetic", {})

        def frac(x):
            return x[0] / x[1] if x and x[1] else 0.0
        # criterion (owner rule: a missed wrong pronunciation is worse than an extra listening). REAL owner labels
        # first (human ground truth): min false acceptance, min false rejection, max sensitivity, min UNCERTAIN; the
        # synthetic labels (requested form, not proof of the audio: K:R066 swap asked [ply] and Piper produced a
        # 265 ms [s]) only break ties. Disclosed change: a first run ranked synthetic FA second, which selected the
        # degenerate "both" mode (the phone model never says [plys], so every [plys] was routed).
        key = (frac(rr.get("falseAcceptance")), frac(rr.get("falseRejection")), -frac(rr.get("sensitivity")),
               frac(rr.get("uncertainShare")), frac(ss.get("falseAcceptance")), frac(ss.get("falseRejection")),
               -frac(ss.get("sensitivity")), frac(ss.get("uncertainShare")))
        res.append({"params": dict(zip(GRID, combo)), "key": key,
                    "real": {k: rr.get(k) for k in ("sensitivity", "falseAcceptance", "falseRejection", "uncertainShare")},
                    "synthetic": {k: ss.get(k) for k in ("sensitivity", "falseAcceptance", "falseRejection", "uncertainShare")}})
    res.sort(key=lambda r: r["key"])
    import datetime
    import subprocess
    rec = {"at": datetime.datetime.now(datetime.timezone.utc).isoformat(), "split": "dev only",
           "gitHead": subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True, cwd=L.REPO).stdout.strip(),
           "toolsDirty": bool(subprocess.run(["git", "status", "--porcelain", "--", "tools/audio-qa"], capture_output=True,
                                             text=True, cwd=L.REPO).stdout.strip()),
           "baseConfigSha256": C0["_sha256"], "grid": GRID, "criterion": "real: min FA, min FR, max sensitivity, min "
           "uncertain; then synthetic: same order (tie-break only)", "chosen": res[0], "top": res[:15], "n": len(res)}
    Path(log).write_text(json.dumps(rec, indent=1, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
    for r in res[:8]:
        print(r["params"], [round(x, 3) for x in r["key"]])


def heldout(d, out):
    C = PV.load_config()
    sp = json.load(open(os.path.join(d, "plus-split-p082.json")))
    texts = [c["text"] for c in load_cases(d) if c.get("split") == "heldout"]
    tsha = L.text_set_sha(texts)
    try:
        if os.path.exists(out):
            raise L.Refused("output exists")
        L.check(EVALUATION, sp["splitSha256"], tsha, C["_sha256"])
    except L.Refused as e:
        print("refused:", e)
        sys.exit(3)
    rows = rows_for(d, "heldout", C)
    m = metrics(rows)
    rec = {"evaluation": EVALUATION, "kind": "held-out, first evaluation", "configSha256": C["_sha256"],
           "splitSha256": sp["splitSha256"], "textSetSha256": tsha, "metrics": m, "rows": rows}
    Path(out).write_text(json.dumps(rec, indent=1, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
    row = L.append(EVALUATION, sp["splitSha256"], tsha, C["_sha256"], out, rec["kind"])
    rec.update({"at": row["at"], "gitHead": row["gitHead"], "toolsDirty": row["toolsDirty"]})
    Path(out).write_text(json.dumps(rec, indent=1, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
    print(json.dumps(m, indent=1, ensure_ascii=False, default=str))


POSTHOC_EVALUATION = "plusverify/1-posthoc-pluscontext-ad97c57"


def posthoc(d, original, out):
    """POST-HOC re-run of the plusverify/1 owner-label held-out with the CURRENT code (pluscontext changed after the
    original run, commit ad97c57). Recorded under its own ledger key; never replaces the original record."""
    C = PV.load_config()
    sp = json.load(open(os.path.join(d, "plus-split-p082.json")))
    texts = [c["text"] for c in load_cases(d) if c.get("split") == "heldout"]
    tsha = L.text_set_sha(texts)
    try:
        if os.path.exists(out):
            raise L.Refused("output exists")
        L.check(POSTHOC_EVALUATION, sp["splitSha256"], tsha, C["_sha256"])
    except L.Refused as e:
        print("refused:", e)
        sys.exit(3)
    rows = rows_for(d, "heldout", C)
    m_now = metrics(rows)  # metrics() re-states synthetic swap verdicts in place, as in the original record
    orig = json.load(open(original, encoding="utf-8"))
    key = lambda r: (r["sha256"], r["ordinal"])  # noqa: E731
    fields = ("heard", "notHeard", "tier", "expected", "decided", "verdict")
    o = {key(r): r for r in orig["rows"]}
    n = {key(r): r for r in rows}
    diffs = [{"sha256": k[0], "ordinal": k[1], "field": f, "original": o[k].get(f), "now": n[k].get(f)}
             for k in sorted(set(o) & set(n)) for f in fields if o[k].get(f) != n[k].get(f)]
    rec = {"evaluation": POSTHOC_EVALUATION, "kind": "POST-HOC check (current code after ad97c57); the original "
           "plusverify/1 record stays the held-out result", "original": original, "configSha256": C["_sha256"],
           "originalConfigSha256": orig.get("configSha256"), "splitSha256": sp["splitSha256"], "textSetSha256": tsha,
           "rowsOriginal": len(o), "rowsNow": len(n), "onlyInOriginal": sorted(map(list, set(o) - set(n))),
           "onlyNow": sorted(map(list, set(n) - set(o))), "differences": diffs,
           "metricsNow": m_now, "metricsOriginal": orig.get("metrics")}
    row = L.append(POSTHOC_EVALUATION, sp["splitSha256"], tsha, C["_sha256"], out, "post-hoc")
    rec.update({"at": row["at"], "gitHead": row["gitHead"], "toolsDirty": row["toolsDirty"]})
    Path(out).write_text(json.dumps(rec, indent=1, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
    print("rows", len(o), len(n), "differences", len(diffs), "onlyOriginal", len(rec["onlyInOriginal"]), "onlyNow",
          len(rec["onlyNow"]))


if __name__ == "__main__":
    a = sys.argv[1:]
    {"run": lambda: run(a[1]), "eval": lambda: evaluate(a[1], a[2]), "tune": lambda: tune(a[1], a[2]),
     "heldout": lambda: heldout(a[1], a[2]), "posthoc": lambda: posthoc(a[1], a[2], a[3])}[a[0]]()
