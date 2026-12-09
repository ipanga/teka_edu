"""Host side: second set of TARGETED calibration negatives (re-review 2026-12-09: MAJOR-1 glides, item 2 forbidden
liaison, MINOR h realistic number defect). Texts are NEW (none used in calibration items, risk set 1 included), so
this set is UNSEEN material: it is never used for tuning and gets its own split label « unseen-risk2 ».

    python3 scripts/make_risk2_spec.py <calibration-dir>     -> <calibration-dir>/controlled-risk2/spec.jsonl

Kinds (one per text, up to 24 texts each, random.Random(20261215)):
  glide_drop             a [j]/[w] of a word removed (« fille » [fij] -> [fi], « moi » [mwa] -> [ma])
  add_forbidden_liaison  the latent consonant realised in an EXCLUDED liaison (« grand‿et », « enfant‿a ») (lingref
                         LR-LIAISON-FORBIDDEN-* except -PUNCT, next word vowel-initial)
  num_final_s            « six » [sis] -> [si], « dix » [dis] -> [di] / [diz] (alternating), where the full form is
                         the only accepted one
Each text is also rendered clean. NOT FOR PRODUCTION (calibration folder only).
"""
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_risk_spec import CORPUS, norm  # noqa: E402

SEED = 20261215
N = 24
HIATUS = {"qui", "y", "voici"}


def flat(v):
    return "".join(v) if isinstance(v, list) else (v or "")


def target(d, kind):
    ws = d["expectation"]["words"]
    for i, w in enumerate(ws):
        s = (w.get("surface") or "").lower()
        vs = [flat(v) for v in (w.get("variants") or [])]
        if kind == "glide_drop" and vs and s not in HIATUS and len(vs[0]) >= 3 and \
                all(("j" in v or "w" in v) for v in vs):
            return {"surface": w["surface"], "index": i}
        if kind == "add_forbidden_liaison" and w.get("liaison_after") == "forbidden" and w.get("liaison_consonant") \
                and not any(r.endswith("-PUNCT") for r in w.get("rule_hits") or []) and i + 1 < len(ws):
            return {"surface": w["surface"], "index": i, "consonant": w["liaison_consonant"]}
        if kind == "num_final_s" and s in ("six", "dix") and vs and all(v.endswith("s") for v in vs):
            return {"surface": w["surface"], "index": i}
    return None


def main(cal):
    cal = Path(cal)
    used = {norm(json.loads(l).get("canonicalText")) for l in open(cal / "work/items.jsonl", encoding="utf-8")}
    for l in open(cal / "controlled-risk/spec.jsonl", encoding="utf-8"):
        used.add(norm(json.loads(l)["text"]))
    rows, seen = [], set()
    for l in open(CORPUS, encoding="utf-8"):
        d = json.loads(l)
        k = norm(d["text"])
        if k in used or k in seen or not d["text"] or len(d["text"]) > 220:
            continue
        seen.add(k)
        if any(w.get("slot") or w.get("human_review") for w in d["expectation"]["words"]):
            continue
        rows.append(d)
    rng = random.Random(SEED)
    rng.shuffle(rows)
    take = {k: [] for k in ("num_final_s", "add_forbidden_liaison", "glide_drop")}
    taken = set()
    for kind in take:
        for d in rows:
            if len(take[kind]) >= N:
                break
            if d["mediaId"] in taken:
                continue
            t = target(d, kind)
            if t:
                if kind == "num_final_s":
                    t["form"] = "di" if t["surface"].lower() == "dix" and len(take[kind]) % 2 == 0 else \
                        ("diz" if t["surface"].lower() == "dix" else "si")
                take[kind].append((d, t))
                taken.add(d["mediaId"])
    out = cal / "controlled-risk2"
    out.mkdir(parents=True, exist_ok=True)
    n = 0
    with open(out / "spec.jsonl", "w", encoding="utf-8") as f:
        for kind, lst in take.items():
            for d, t in lst:
                f.write(json.dumps({"id": "S%03d" % n, "group": "SG%03d" % n, "text": d["text"], "grade": d["grade"],
                                    "sourceMediaId": d["mediaId"], "corruptions": [kind], "target": t},
                                   ensure_ascii=False) + "\n")
                n += 1
    (out / "NOT-FOR-PRODUCTION.txt").write_text("Synthetic calibration audio (risk set 2). Never bound, never published.\n")
    print({k: len(v) for k, v in take.items()}, "->", out / "spec.jsonl")


if __name__ == "__main__":
    main(sys.argv[1])
