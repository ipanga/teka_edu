"""P0 « plus »: occurrence-level inventory over every Sep 2026 – Jan 2027 narration item (container side, no audio).

    run-docker.sh <OUT> python -I -m teka_audio.plus_inventory [--results /ev/phase08/audioqa/batch/results.json]

Universe: the 4,726 items of the Phase 08 audio-QA batch (every media item: intro, prompt, help, positive, retry of the
library + the 07-D.1 candidates), text as stored there. For each « plus » occurrence:
  * context class + features (teka_audio.plusctx) and the policy form (config/plus-policy.json);
  * `libraryRequest`: what the STORED recording asked the voice for. Library audio was made by the month tools
    (docs/v2-october/tools/synth-*.py): espeak-ng default phonemes of the whole text, per sentence, no TEKA rule
    (VOICE-COMPARISON.md: « Pronunciation overrides: None in the month tools »). Recomputed here with the same bundled
    espeak bridge;
  * `p082Request`: what the current planner (rules teka-rules/2026.12.10-p082.1) requests, with the rule id;
  * owner statement / owner decision for the item (config/plus-owner-statements.json, ledger import 08-2026-12-10).
A requested phoneme is not proof of what the audio contains (acoustic verifier + listening).
Writes <out>/plus-inventory.jsonl and <out>/plus-inventory-summary.json.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re

from . import plusctx as PC
from .lingref.corpus import markup_overrides
from .markup import auto_markup, strip, versions
from .plan import Planner
from .profiles import load_profile, make_provider

CONFIG = Path(__file__).resolve().parent.parent / "config"
MARKS = "ˈˌː-"


def base(ph):
    return "".join(c for c in (ph or "") if c not in MARKS and c not in ".,;:!?")


def espeak_plus_tokens(prov, text):
    out = []
    for sent in prov.phonemize(text):
        for tok in re.split(r"\s+", sent):
            b = base(tok)
            if b in ("ply", "plys", "plyz"):
                out.append(tok.strip(".,;:!?"))
    return out


def planner_plus(plan):
    out = []
    for s in plan["segments"]:
        if s["type"] != "speech":
            continue
        for w in s["words"]:
            if w["display"].lower() == "plus":
                out.append({"final": w["final"], "rule": w["rule"], "espeak": w["espeak"]})
    return out


def run(results, out, ev="/ev", content="/content/v2"):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    items = json.loads(Path(results).read_text(encoding="utf-8"))["items"]
    stm = json.loads((CONFIG / "plus-owner-statements.json").read_text(encoding="utf-8"))
    stated = {}
    for s in stm["statements"]:
        stated.setdefault(s["itemId"], []).append(s)
    accepted = {}
    for s in stm["acceptedFilesWithPlus"]:
        accepted.setdefault(s["itemId"], []).append(s)
    prov = make_provider(load_profile("siwis-07b-poc"))
    pl = Planner(prov)
    over, set07d, cands = markup_overrides(content, ev)
    rows, errors = [], []
    n_items = 0
    for it in items:
        text = it["text"]
        occ = PC.occurrences(text)
        if not occ:
            continue
        n_items += 1
        mid = it["id"].split("@")[0]
        mk = over.get(mid, (None,))[0]
        if mk is None or strip(mk) != text:
            mk = auto_markup(text)  # the reviewed markup belongs to another text version (07-D.1 candidate)
        try:
            plan = pl.build_markup("inv", mk, it["grade"], {"mediaRef": it["id"]})
        except Exception as e:  # noqa: BLE001 - recorded
            errors.append({"id": it["id"], "error": repr(e)})
            continue
        req = planner_plus(plan)
        lib = espeak_plus_tokens(prov, text)
        same_sentence = Counter(ctx.tokens[k].sentence for k, _, ctx in occ)
        for (k, n, ctx), r in zip(occ, req + [None] * (len(occ) - len(req))):
            c = PC.classify(ctx, k)
            exp = PC.expected(c["class"], c["features"])
            libr = lib[n - 1] if len(lib) == len(occ) else None
            st = [s["statedForm"] for s in stated.get(it["id"], [])]
            row = {"id": it["id"], "source": it["source"], "grade": it["grade"], "role": it["role"],
                   "month": it["month"], "date": it.get("date"), "lessons": it.get("lessons"), "text": text,
                   "occurrence": n, "occurrencesInText": len(occ),
                   "multipleInSentence": same_sentence[ctx.tokens[k].sentence] > 1,
                   "offset": ctx.tokens[k].start, "contextClass": c["class"], "features": c["features"],
                   "policyForm": exp, "policyRule": PC.POLICY["classes"][c["class"]]["rule"],
                   "policyStatus": PC.POLICY["classes"][c["class"]]["status"],
                   "libraryRequest": libr, "libraryRequestBase": base(libr) if libr else None,
                   "libraryAligned": libr is not None,
                   "p082Request": r["final"] if r else None, "p082RequestBase": base(r["final"]) if r else None,
                   "p082Rule": r["rule"] if r else None,
                   "ownerStatedForms": st, "ownerAcceptedFile": [a["sha256"] for a in accepted.get(it["id"], [])],
                   "batchStatus": it.get("status")}
            row["libraryCorrect"] = (row["libraryRequestBase"] == exp) if exp and libr else None
            row["p082MatchesPolicy"] = (row["p082RequestBase"] == exp) if exp and r else None
            row["ownerAgreesWithPolicy"] = (all(s == exp for s in st) if st else None)
            row["p082MatchesOwner"] = (all(s == row["p082RequestBase"] for s in st) if st else None)
            rows.append(row)
    with open(out / "plus-inventory.jsonl", "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    summ = {
        "schema": "teka-v2-plus-inventory-summary/1", "versions": versions(),
        "policyVersion": PC.POLICY["version"], "itemsInBatch": len(items), "itemsWithPlus": n_items,
        "occurrences": len(rows), "errors": errors,
        "bySource": dict(Counter(r["source"] for r in rows)),
        "byRole": dict(Counter(r["role"] for r in rows)), "byGrade": dict(Counter(r["grade"] for r in rows)),
        "byMonth": dict(Counter(r["month"] for r in rows)),
        "byClass": dict(Counter(r["contextClass"] for r in rows).most_common()),
        "multipleInSentence": sum(r["multipleInSentence"] for r in rows),
        "libraryAligned": sum(r["libraryAligned"] for r in rows),
        "libraryRequestForms": dict(Counter(r["libraryRequestBase"] for r in rows)),
        "libraryIncorrect": sum(1 for r in rows if r["libraryCorrect"] is False),
        "libraryIncorrectItems": len({r["id"] for r in rows if r["libraryCorrect"] is False}),
        "libraryIncorrectByClass": dict(Counter(r["contextClass"] for r in rows if r["libraryCorrect"] is False)),
        "libraryIncorrectByPair": dict(Counter("%s->%s" % (r["libraryRequestBase"], r["policyForm"]) for r in rows
                                               if r["libraryCorrect"] is False)),
        "p082Mismatch": [r for r in rows if r["p082MatchesPolicy"] is False],
        "ambiguous": [r for r in rows if r["contextClass"] == "ambiguous"],
        "ownerConflictsWithPolicy": [r for r in rows if r["ownerAgreesWithPolicy"] is False],
        "p082NotOwner": [r for r in rows if r["p082MatchesOwner"] is False],
        "ownerStatedOccurrences": sum(1 for r in rows if r["ownerStatedForms"]),
        "acceptedFilesWithPlusRequestedOtherThanPolicy": [
            {k: r[k] for k in ("id", "text", "occurrence", "contextClass", "libraryRequest", "policyForm")}
            for r in rows if r["ownerAcceptedFile"] and r["libraryCorrect"] is False],
    }
    (out / "plus-inventory-summary.json").write_text(json.dumps(summ, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return summ


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--results", default="/ev/phase08/audioqa/batch/results.json")
    ap.add_argument("--out", default="/out")
    a = ap.parse_args(argv)
    s = run(a.results, a.out)
    print("items %d withPlus %d occ %d libraryIncorrect %d (%d items) p082Mismatch %d ambiguous %d ownerConflicts %d "
          "p082NotOwner %d errors %d" % (s["itemsInBatch"], s["itemsWithPlus"], s["occurrences"], s["libraryIncorrect"],
                                         s["libraryIncorrectItems"], len(s["p082Mismatch"]), len(s["ambiguous"]),
                                         len(s["ownerConflictsWithPolicy"]), len(s["p082NotOwner"]), len(s["errors"])))


if __name__ == "__main__":
    main()
