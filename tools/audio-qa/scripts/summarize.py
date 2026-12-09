"""Batch evidence -> decisions -> results.json (dashboard input) + summary JSON/MD (docs).

    venv/bin/python scripts/summarize.py <batch-work> <docs-dir> [--corrections <corrections-work>]

Every item of items.jsonl gets a status (decided with the current config/thresholds.json). AUTO_PASS sample: stratified
random (month x grade, 2 per stratum, random.Random(20261211)) for human spot-listening. Corrections (if given): the
re-evaluated NEW candidate renders are attached to their original item.
"""
from collections import Counter, defaultdict
import json
import os
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import decide as D  # noqa: E402

CAT_FR = {"integrity": "intégrité", "format": "format", "clipping": "écrêtage", "true_peak": "crête vraie",
          "loudness": "niveau sonore", "truncation": "coupure / bord abrupt", "unexpected_silence": "silence inattendu",
          "click": "clic", "human_track": "piste humaine (phonème isolé / son réel)", "analysis": "analyse incomplète",
          "phoneme_slot": "emplacement de son", "imitation": "imitation", "soft_word": "graphie de son",
          "word_missing": "mot manquant", "word_extra": "mot en trop", "word_substituted": "mot remplacé",
          "word_repeated": "mot répété", "word_truncated": "fin de phrase manquante", "phone_missing": "phonème manquant",
          "phone_added": "phonème ajouté", "phone_substituted": "phonème remplacé", "liaison": "liaison",
          "phones_many": "nombreux écarts phonémiques", "rate": "débit", "pause_missing": "pause manquante"}


def expected_str(exp):
    if not exp:
        return None
    return " ".join("%s /%s/" % (w["spoken"], "|".join(w["variants"])) for w in exp["words"])


def main(work, docs, corrections=None):
    T = D.load_thresholds()
    items = [json.loads(l) for l in open(os.path.join(work, "items.jsonl"), encoding="utf-8")]
    idx = {r["id"]: r for r in json.load(open(os.path.join(work, "evidence-index.json")))}
    corr = defaultdict(list)
    if corrections and os.path.isfile(os.path.join(corrections, "evaluated.jsonl")):
        for l in open(os.path.join(corrections, "evaluated.jsonl"), encoding="utf-8"):
            r = json.loads(l)
            corr[r["ref"]].append(r)
    out, missing = [], []
    for it in items:
        r = idx.get(it["id"])
        if not r or not os.path.isfile(os.path.join(work, r["evidence"])):
            missing.append(it["id"])
            continue
        ev = json.load(open(os.path.join(work, r["evidence"]), encoding="utf-8"))
        ev["item"] = dict(ev.get("item", {}), **{k: it[k] for k in ("grade", "track")})
        d = D.decide(ev, T)
        for f in d["findings"]:
            f["categoryFr"] = CAT_FR.get(f["category"], f["category"])
        kinds = sorted({a.split("/")[-1] for a in it.get("activities", []) if a.count("/") >= 2})
        out.append({"id": it["id"], "sha256": it["sha256"], "file": it["file"],
                    "mime": "audio/mpeg" if it["file"].endswith(".mp3") else "audio/wav", "month": it["month"],
                    "date": it["date"], "grade": it["grade"], "role": it["role"], "activityKinds": kinds,
                    "assessmentClass": it.get("assessmentClass"), "priority": it["priority"], "source": it["source"],
                    "lessons": it.get("lessons", []), "text": it["canonicalText"], "expected": expected_str(ev.get("expect")),
                    "asrText": (ev.get("asr") or {}).get("text"), "status": d["status"], "findings": d["findings"],
                    "evidenceKey": r["key"], "rateMsPerPhone": ev.get("rateMsPerPhone"),
                    "corrected": corr.get(it["id"], []), "sampled": False})
    rng = random.Random(20261211)
    strata = defaultdict(list)
    for o in out:
        if o["status"] == "AUTO_PASS":
            strata[(o["month"], o["grade"])].append(o)
    for k in sorted(strata):
        for o in rng.sample(strata[k], min(2, len(strata[k]))):
            o["sampled"] = True
    tot = Counter(o["status"] for o in out)
    totals = {"analysed": len(out), "AUTO_PASS": tot["AUTO_PASS"], "AUTO_FAIL": tot["AUTO_FAIL"],
              "HUMAN_REVIEW_REQUIRED": tot["HUMAN_REVIEW_REQUIRED"], "UNVERIFIED": tot["UNVERIFIED"],
              "correctedCandidates": sum(len(o["corrected"]) for o in out), "notAnalysed": len(missing)}
    res = {"schema": "teka-audioqa-08-results/1", "generatedAt": __import__("datetime").datetime.utcnow().isoformat() + "Z",
           "notice": "AUTO_PASS n'est jamais une validation humaine ; l'écoute, la validation pédagogique, les droits et "
                     "l'éligibilité à la production restent des décisions humaines séparées.",
           "thresholdsSha256": T["_sha256"], "totals": totals, "items": out}
    Path(work, "results.json").write_text(json.dumps(res, ensure_ascii=False) + "\n", encoding="utf-8")
    by = lambda key: {"%s" % k: dict(Counter(o["status"] for o in out if key(o) == k))
                      for k in sorted({key(o) for o in out}, key=str)}
    cats = Counter()
    for o in out:
        for c in {f["category"] for f in o["findings"]}:
            cats[c] += 1
    summ = {"schema": "teka-audioqa-08-summary/1", "generatedAt": res["generatedAt"], "totals": totals,
            "thresholdsSha256": T["_sha256"], "byMonth": by(lambda o: o["month"]), "byGrade": by(lambda o: o["grade"]),
            "byPriority": by(lambda o: o["priority"]), "byAssessmentClass": by(lambda o: o["assessmentClass"]),
            "bySource": by(lambda o: o["source"]), "filesWithCategory": dict(cats.most_common()),
            "autoPassSample": [o["id"] for o in out if o["sampled"]], "notAnalysed": missing}
    os.makedirs(docs, exist_ok=True)
    Path(docs, "BATCH-SUMMARY.json").write_text(json.dumps(summ, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: summ[k] for k in ("totals", "byMonth", "byGrade", "filesWithCategory")}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0], a[1], a[a.index("--corrections") + 1] if "--corrections" in a else None)
