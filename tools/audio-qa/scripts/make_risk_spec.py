"""Host side: TARGETED calibration negatives for the categories the 2026-12-09 review found unmeasured.

    python3 scripts/make_risk_spec.py <calibration-dir>     -> <calibration-dir>/controlled-risk/spec.jsonl

Kinds (one per text, 24 texts each, distinct texts, none already used in calibration; random.Random(20261212)):
  wrong_number        a number word spoken as another number (« cinq » -> « six »)
  oral_vowel          an oral vowel replaced by a non-equivalent one (« deux » [dø] -> [də] when present)
  plus_swap           « plus » [ply] <-> [plys]
  drop_oblig_liaison  the realised obligatory liaison consonant removed (« les‿enfants » -> « les enfants »)
Each text is also rendered clean (positive). Texts come from the Sep-Jan corpus expectations (lingref). Rendering is
NOT FOR PRODUCTION (calibration folder only).
"""
import json
import random
import re
import sys
from pathlib import Path

CORPUS = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/linguistic/corpus-expectations.jsonl"
SEED = 20261212
N = 24
NUMS = {"deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"}


def norm(t):
    return re.sub(r"[^\w]+", " ", (t or "").lower()).strip()


def main(cal):
    cal = Path(cal)
    used = set()
    for l in open(cal / "work/items.jsonl", encoding="utf-8"):
        used.add(norm(json.loads(l).get("canonicalText")))
    rows, seen = [], set()
    for l in open(CORPUS, encoding="utf-8"):
        d = json.loads(l)
        k = norm(d["text"])
        if k in used or k in seen or not d["text"]:
            continue
        seen.add(k)
        ws = d["expectation"]["words"]
        if any(w.get("slot") or w.get("human_review") for w in ws):
            continue  # keep targets unambiguous: no names / slots / onomatopoeia in risk texts
        rows.append(d)
    rng = random.Random(SEED)
    rng.shuffle(rows)
    take = {k: [] for k in ("wrong_number", "oral_vowel", "plus_swap", "drop_oblig_liaison")}
    used_t = set()

    def target(d, kind):
        ws = d["expectation"]["words"]
        for i, w in enumerate(ws):
            s = (w.get("surface") or "").lower()
            if kind == "wrong_number" and s in NUMS:
                return {"surface": w["surface"], "index": i}
            if kind == "plus_swap" and s == "plus":
                return {"surface": w["surface"], "index": i}
            if kind == "drop_oblig_liaison" and w.get("liaison_after") == "obligatory" and w.get("liaison_consonant"):
                return {"surface": w["surface"], "index": i, "consonant": w["liaison_consonant"]}
        if kind == "oral_vowel":
            for i, w in enumerate(ws):
                if (w.get("surface") or "").lower() == "deux":
                    return {"surface": w["surface"], "index": i}
            cand = [(i, w) for i, w in enumerate(ws) if len(w.get("surface") or "") >= 4 and
                    any(p in "iuyaeo" for p in "".join((w.get("variants") or [[]])[0]))]
            if cand:
                i, w = cand[0]
                return {"surface": w["surface"], "index": i}
        return None
    for kind in ("plus_swap", "drop_oblig_liaison", "wrong_number", "oral_vowel"):
        for d in rows:
            if len(take[kind]) >= N:
                break
            if d["mediaId"] in used_t:
                continue
            t = target(d, kind)
            if t and len(d["text"]) <= 220:
                take[kind].append((d, t))
                used_t.add(d["mediaId"])
    out = cal / "controlled-risk"
    out.mkdir(parents=True, exist_ok=True)
    n = 0
    with open(out / "spec.jsonl", "w", encoding="utf-8") as f:
        for kind, lst in take.items():
            for d, t in lst:
                f.write(json.dumps({"id": "R%03d" % n, "group": "RG%03d" % n, "text": d["text"], "grade": d["grade"],
                                    "sourceMediaId": d["mediaId"], "corruptions": [kind], "target": t},
                                   ensure_ascii=False) + "\n")
                n += 1
    print({k: len(v) for k, v in take.items()}, "->", out / "spec.jsonl")


if __name__ == "__main__":
    main(sys.argv[1])
