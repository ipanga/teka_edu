"""Calibration reporting (review 2026-12-09): owner labels and synthetic injections reported SEPARATELY, exact
(Clopper-Pearson) 95 % bounds, and per-kind ACOUSTIC detection (decided with the « catégorie non fiable » routing
switched off) so that routing cannot hide whether the acoustic check itself catches a defect."""
from collections import Counter
import copy
import math

from . import decide as D

NEG = {"human_rejected", "negative_controlled", "negative_old_rule"}
POS = {"human_accepted", "positive_clean"}


def _binom_cdf(x, n, p):
    return sum(math.comb(n, k) * p ** k * (1 - p) ** (n - k) for k in range(0, x + 1))


def cp(x, n, conf=0.95):
    """Exact two-sided Clopper-Pearson interval for x successes in n."""
    if n == 0:
        return [None, None]
    a = (1 - conf) / 2

    def solve(f):
        lo, hi = 0.0, 1.0
        for _ in range(60):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if f(mid) else (lo, mid)
        return round((lo + hi) / 2, 3)
    lower = 0.0 if x == 0 else solve(lambda p: 1 - _binom_cdf(x - 1, n, p) < a)
    upper = 1.0 if x == n else solve(lambda p: _binom_cdf(x, n, p) > a)
    return [lower, upper]


def rate(x, n):
    return {"x": x, "n": n, "rate": round(x / n, 3) if n else None, "ci95": cp(x, n)}


def _on_target(it, d):
    t = ((it.get("detail") or {}).get("target") or {}).get("surface")
    if not t:
        return None
    t = t.lower()
    for f in d["findings"]:
        if f["severity"] in ("critical", "review", "human") and f["category"] != "unreliable_category":
            ex = str(f.get("expected") or "").lower()
            if ex.split(" /")[0].strip() in (t, t.split("’")[-1]) or ex.startswith(t):
                return True
    return False


def summary(rows, T):
    T0 = copy.deepcopy(T)
    T0["unreliable"] = {"categories": {}}
    narr = [r for r in rows if r[0]["track"] == "narration" and r[0]["label"] in NEG | POS]
    out = {"bySource": {}, "bySet": {}, "byKind": {}, "owner": {}}
    groups = [("bySource", src, [r for r in narr if r[0].get("origin", "owner" if r[0]["kind"] == "human" else
                                                                  "synthetic") == src]) for src in ("owner", "synthetic")]
    # by material (MAJOR-2): risk1/risk2 = texts never used to drive a rule or threshold change (closest to held-out)
    groups += [("bySet", st, [r for r in narr if r[0].get("set") == st])
               for st in ("owner", "controlled", "risk1", "risk2") if any(r[0].get("set") == st for r in narr)]
    for key, src, rs in groups:
        neg = [r for r in rs if r[0]["label"] in NEG]
        pos = [r for r in rs if r[0]["label"] in POS]
        out[key][src] = {
            "recall": rate(sum(r[1]["status"] != "AUTO_PASS" for r in neg), len(neg)),
            "falseAcceptance": rate(sum(r[1]["status"] == "AUTO_PASS" for r in neg), len(neg)),
            "falseRejection": rate(sum(r[1]["status"] == "AUTO_FAIL" for r in pos), len(pos)),
            "positivesToHuman": rate(sum(r[1]["status"] == "HUMAN_REVIEW_REQUIRED" for r in pos), len(pos)),
            "positivesAutoPass": rate(sum(r[1]["status"] == "AUTO_PASS" for r in pos), len(pos)),
            "statusByLabel": {lab: dict(Counter(r[1]["status"] for r in rs if r[0]["label"] == lab))
                              for lab in sorted({r[0]["label"] for r in rs})}}
    for it, d, ev in narr:
        if it["label"] not in NEG:
            continue
        k = it["kind"] if it["kind"] != "human" else "owner_rejected"
        b = out["byKind"].setdefault(k, {"n": 0, "final": 0, "acoustic": 0, "autoFail": 0, "onTarget": 0,
                                         "targeted": 0})
        b["n"] += 1
        b["final"] += d["status"] != "AUTO_PASS"
        b["autoFail"] += d["status"] == "AUTO_FAIL"
        a = D.decide(ev, T0) if ev.get("item") else d
        b["acoustic"] += a["status"] != "AUTO_PASS"
        ot = _on_target(it, a)
        if ot is not None:
            b["targeted"] += 1
            b["onTarget"] += bool(ot)
    for k, b in out["byKind"].items():
        b["finalRate"] = rate(b["final"], b["n"])
        b["acousticRate"] = rate(b["acoustic"], b["n"])
        if b["targeted"]:
            b["onTargetRate"] = rate(b["onTarget"], b["targeted"])
    return out
