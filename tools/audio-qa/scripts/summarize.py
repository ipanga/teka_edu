"""Batch evidence -> decisions -> results.json (dashboard input) + summary JSON/MD (docs).

    venv/bin/python scripts/summarize.py <batch-work> <docs-dir> [--corrections <dir>[,<dir>...]]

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

SAMPLE_N = 29

CAT_FR = {"integrity": "intégrité", "format": "format", "clipping": "écrêtage", "true_peak": "crête vraie",
          "loudness": "niveau sonore", "truncation": "coupure / bord abrupt", "unexpected_silence": "silence inattendu",
          "click": "clic", "human_track": "piste humaine (phonème isolé / son réel)", "analysis": "analyse incomplète",
          "phoneme_slot": "emplacement de son", "imitation": "imitation", "soft_word": "graphie de son",
          "word_missing": "mot manquant", "word_extra": "mot en trop", "word_substituted": "mot remplacé",
          "word_repeated": "mot répété", "word_truncated": "fin de phrase manquante", "phone_missing": "phonème manquant",
          "phone_added": "phonème ajouté", "phone_substituted": "phonème remplacé", "liaison": "liaison",
          "phones_many": "nombreux écarts phonémiques", "rate": "débit", "pause_missing": "pause manquante",
          "unreliable_category": "catégorie non fiable", "human_form": "forme à valider à l'écoute"}


def expected_str(exp):
    if not exp:
        return None
    return " ".join("%s /%s/" % (w["spoken"], "|".join(w["variants"])) for w in exp["words"])


PRON_CATS = {"phone_missing", "phone_added", "phone_substituted", "liaison", "phones_many", "word_substituted",
             "word_missing", "word_extra", "human_form"}


PHONE_CATS = {"phone_missing", "phone_added", "phone_substituted", "liaison", "phones_many"}


def lingref_agreement(o, sus):
    """Acoustic verdict on each lingref TEXT-level suspected defect of this file (neither side is ground truth):
    confirmed    = a phone-level finding on that word whose edited phone is one where the synthesis request and
                   lingref's expected form differ (e.g. an inserted [z] for a forbidden liaison);
    inconclusive = only word-level / human-form findings on the word (transcriber noise or a name): listening needed;
    not_confirmed = no finding on the word (the audio matched the expected form, or the defect is not detectable)."""
    res = []
    for s_ in sus:
        surf = (s_.get("surface") or "").lower().strip("’'")
        req = set(s_.get("requested") or [])
        exp = set((s_.get("expected") or [[]])[0]) if s_.get("expected") else set()
        diff = req ^ exp
        on = [f for f in o["findings"] if f["severity"] in ("critical", "review", "human") and surf
              and str(f.get("expected") or "").lower().split(" /")[0].strip() in (surf, surf.split("’")[-1])]
        conf = [f for f in on if f["category"] in PHONE_CATS and any(
            (op[1] in diff or op[2] in diff) for op in (f.get("observed") or []) if isinstance(op, list) and len(op) == 3)]
        verdict = "confirmed" if conf else "inconclusive" if on else "not_confirmed"
        res.append(dict(s_, acoustic=verdict, findings=sorted({f["category"] for f in (conf or on)})))
    return res


SOUND_RULES = ("LR-LETTER", "LR-SYLL", "LR-PHONEME", "LR-SOUND")


def _sound_sensitive(text, exp):
    """Letter names, spelled syllables or « le son … » texts: content whose correctness depends on a single sound."""
    import re
    if re.search(r"\b(le|du|au) son\b|\bsyllabe|\blettre", (text or "").lower()):
        return True
    return any(r.startswith(SOUND_RULES) for w in (exp or {}).get("words", []) for r in (w.get("rule") or "").split(",") if r)


def main(work, docs, corrections=None):
    T = D.load_thresholds()
    from teka_audio_qa.evaluate import iter_decisions
    corr = defaultdict(list)
    for cdir in (corrections or "").split(","):  # several correction loops (comma-separated dirs)
        ef = next((os.path.join(cdir, n) for n in ("evaluated-v2.jsonl", "evaluated.jsonl")
                   if cdir and os.path.isfile(os.path.join(cdir, n))), None)
        if ef:
            for l in open(ef, encoding="utf-8"):
                r = json.loads(l)
                r.setdefault("loop", os.path.basename(cdir.rstrip("/")))
                corr[r["ref"]].append(r)
    out, missing = [], []
    for it, ev, d in iter_decisions(work, os.path.join(work, "expect-out-lingref.jsonl"), T):
        if ev is None:
            missing.append(it["id"])
            continue
        for f in d["findings"]:
            f["categoryFr"] = CAT_FR.get(f["category"], f["category"])
        kinds = sorted({a.split("/")[-1] for a in it.get("activities", []) if a.count("/") >= 2})
        out.append({"id": it["id"], "sha256": it["sha256"], "file": it["file"],
                    "mime": "audio/mpeg" if it["file"].endswith(".mp3") else "audio/wav", "month": it["month"],
                    "date": it["date"], "grade": it["grade"], "role": it["role"], "activityKinds": kinds,
                    "assessmentClass": it.get("assessmentClass"), "priority": it["priority"], "source": it["source"],
                    "lessons": it.get("lessons", []), "text": it["canonicalText"], "expected": expected_str(ev.get("expect")),
                    "asrText": (ev.get("asr") or {}).get("text"), "status": d["status"], "findings": d["findings"],
                    "evidenceKey": ev.get("key"), "decisionKey": d.get("decisionKey"), "rateMsPerPhone": ev.get("rateMsPerPhone"),
                    "corrected": corr.get(it["id"], []), "sampled": False,
                    "notCertified": T.get("unreliable", {}).get("neverCertifiedByAutoPass", []),
                    "soundSensitive": _sound_sensitive(it["canonicalText"], ev.get("expect")),
                    "optionalVariation": any(w.get("liaisonAfter") == "optional" or "LR-SCHWA-OPTIONAL" in (w.get("rule") or "")
                                             for w in (ev.get("expect") or {}).get("words", []))})
        if it.get("lingrefSuspected"):
            out[-1]["lingrefSuspected"] = lingref_agreement(out[-1], it["lingrefSuspected"])
    # AUTO_PASS sample (review 2026-12-09): strata = grade x audio-dependent x « optional-variation risk » (optional
    # liaison or optional schwa in the expectation); n = min(29, stratum size). 0 defects heard in n = 29 bounds the
    # stratum's defect rate among AUTO_PASS files at <= 10 % (one-sided 95 %): 1 - 0.05**(1/n). It measures the
    # defect rate AMONG AUTO_PASS, not the false-acceptance rate of the check.
    rng = random.Random(20261214)
    strata = defaultdict(list)
    for o in out:
        if o["status"] == "AUTO_PASS":
            # re-review (g): two more strata: sound-sensitive content (letter names, syllables, « le son … ») and the
            # 07-D.1 candidates, so neither is drowned in a large regular stratum
            o["stratum"] = "%s|%s|%s|%s" % (o["grade"], "audio" if o["assessmentClass"] == "audio_dependent" else "other",
                                            "optvar" if o.get("optionalVariation") else "plain",
                                            "candidate" if o["source"] != "library" else
                                            "sound" if o.get("soundSensitive") else "regular")
            strata[o["stratum"]].append(o)
    sample_plan = {}
    for k in sorted(strata):
        n = min(SAMPLE_N, len(strata[k]))
        for o in rng.sample(sorted(strata[k], key=lambda x: x["id"]), n):
            o["sampled"] = True
        sample_plan[k] = {"autoPass": len(strata[k]), "sampled": n,
                          "boundIfZeroDefects": round(1 - 0.05 ** (1 / n), 3) if n else None}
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
            "autoPassSample": [o["id"] for o in out if o["sampled"]], "autoPassSamplePlan": sample_plan,
            "autoPassSampleNote": "defect rate among AUTO_PASS per stratum, one-sided 95 %: 0 defects in n=29 -> <=10 %, "
                                  "n=59 -> <=5 %, n=299 -> <=1 %; not the false-acceptance rate of the check",
            "unreliableRouted": dict(Counter(c for o in out for f in o["findings"] if f["category"] == "unreliable_category"
                                             for c in (f.get("measurements") or {}).get("categories", []))),
            "notAnalysed": missing}
    seen, agree = set(), Counter()
    rows = []
    for o in out:
        if o.get("lingrefSuspected") and o["sha256"] not in seen:
            seen.add(o["sha256"])
            for x in o["lingrefSuspected"]:
                agree[x["acoustic"]] += 1
                rows.append({"id": o["id"], "surface": x.get("surface"), "rule": x.get("rule_id"),
                             "acoustic": x["acoustic"], "status": o["status"]})
    summ["lingrefSuspectedAgreement"] = {"note": "text-level predictions checked acoustically; neither side is ground "
                                                 "truth; confirmed = a phone-level finding on that word at a phone where request and expected form differ; inconclusive = only word-level or human-form findings (listen); not_confirmed = no finding",
                                         "counts": dict(agree), "files": len(seen),
                                         "fileStatus": dict(Counter(r["status"] for r in rows)), "rows": rows}
    os.makedirs(docs, exist_ok=True)
    Path(docs, "BATCH-SUMMARY.json").write_text(json.dumps(summ, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    Path(docs, "BATCH-SUMMARY.md").write_text(markdown(summ), encoding="utf-8")
    print(json.dumps({k: summ[k] for k in ("totals", "byMonth", "byGrade", "filesWithCategory")}, ensure_ascii=False, indent=1))
    print(json.dumps({k: v for k, v in summ["lingrefSuspectedAgreement"].items() if k != "rows"}, ensure_ascii=False))


def markdown(s):
    st = ["AUTO_PASS", "HUMAN_REVIEW_REQUIRED", "AUTO_FAIL", "UNVERIFIED"]

    def table(title, d):
        L = ["", "### %s" % title, "", "| | " + " | ".join(st) + " |", "|---|" + "---|" * len(st)]
        for k, v in d.items():
            L.append("| %s | " % k + " | ".join(str(v.get(x, 0)) for x in st) + " |")
        return L
    t = s["totals"]
    L = ["# Phase 08 AUDIO-QA: batch summary", "",
         "Generated %s; thresholds sha256 %s. **AUTO_PASS is not a human approval**; listening, educator, rights and "
         "production-eligibility decisions remain separate and open." % (s["generatedAt"], s["thresholdsSha256"][:16]), "",
         "Analysed %d items (%s)." % (t["analysed"], ", ".join("%s %d" % (k, t[k]) for k in st + ["correctedCandidates", "notAnalysed"]))]
    L += table("By month", s["byMonth"]) + table("By grade", s["byGrade"]) + table("By priority", s["byPriority"])
    L += table("By assessment class", s["byAssessmentClass"]) + table("By source", s["bySource"])
    L += ["", "### Files per finding category", "", "| category | files |", "|---|---|"]
    L += ["| %s | %d |" % kv for kv in s["filesWithCategory"].items()]
    a = s["lingrefSuspectedAgreement"]
    L += ["", "### lingref suspected defects, acoustic check", "", a["note"] + ".", "",
          "Files: %d; per suspected word: %s; file status: %s." % (a["files"], a["counts"], a["fileStatus"]), ""]
    L += ["### Unreliable categories routed to humans (files per category)", "", json.dumps(s["unreliableRouted"],
          ensure_ascii=False), "", "### AUTO_PASS listening sample (risk-stratified)", "", s["autoPassSampleNote"] + ".", "",
          "| stratum | AUTO_PASS | sampled | bound if 0 defects |", "|---|---|---|---|"]
    L += ["| %s | %d | %d | %s |" % (k, v["autoPass"], v["sampled"], v["boundIfZeroDefects"]) for k, v in s["autoPassSamplePlan"].items()]
    return "\n".join(L) + "\n"


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0], a[1], a[a.index("--corrections") + 1] if "--corrections" in a else None)
