"""Raw evidence + expectation -> derived evidence -> decision (cheap; no neural model is loaded).

decision_key = sha256(raw evidence key, canonical text, expectation fingerprint, rule version, thresholds sha256).
"""
from hashlib import sha256
import json
import os

from . import analyze, decide as D
from .batch import expect_key, load_expect


def decision_key(raw_key, item, exp, T):
    parts = [raw_key, item.get("canonicalText") or "", (exp or {}).get("fingerprint") or "none",
             (exp or {}).get("ruleVersion") or "none", T.get("_sha256") or ""]
    return sha256("\x00".join(parts).encode()).hexdigest()


def iter_decisions(work, expect_path, T=None, items_path=None, aligner=None):
    """Yield (item, ev, decision) for every item of <work>/items.jsonl (or items_path)."""
    T = T or D.load_thresholds()
    exps = load_expect(expect_path)
    idx = {r["id"]: r for r in json.load(open(os.path.join(work, "evidence-index.json")))}
    if aligner is None:
        from .phonrec import Aligner
        aligner = Aligner()
    for l in open(items_path or os.path.join(work, "items.jsonl"), encoding="utf-8"):
        it = json.loads(l)
        r = idx.get(it["id"])
        if not r:
            yield it, None, {"status": "UNVERIFIED", "findings": [D.F("analysis", "unverified", "non analysé")]}
            continue
        ev = json.load(open(os.path.join(work, r["evidence"]), encoding="utf-8"))
        ev["item"] = dict(ev.get("item", {}), **it)
        exp = exps.get(expect_key(it.get("canonicalText") or "", it.get("grade") or "GS")) \
            if it.get("track", "narration") == "narration" else None
        if it.get("track", "narration") == "narration":
            analyze.derive(ev, exp, it, aligner, work)
        d = D.decide(ev, T)
        d["decisionKey"] = decision_key(r["key"], it, exp, T)
        yield it, ev, d
