#!/usr/bin/env python3
"""Phase 08.3 (speech), task 4: plyː (anti-hiss [ply], /y/ +12 ms median) owner listening set. Host, stdlib.

    python3 -I plyy_p083.py <ledger /5> <out.json>

Existing human evidence: the owner's 08.2 comparaison decisions on the « __plySEC » test renders. CAUTION, measured
from the challenge manifest: __plySEC requested plˌy (secondary stress; /y/ median 23 ms in the midply probe), NOT plyː;
the plyː test renders are « __plyLONG » and were not on the owner's page. So the owner's acceptance is evidence for plˌy,
and plyː has not been heard by the owner. Selection (≤ 12, seed 20261210, recorded): every phrase-final plyː occurrence
of a non-FAIL regenerated version, then mid-phrase ones (before a consonant) to fill 12, owner-commented items first.
Before-vowel plyː does not occur (the policy gives [plyz] there). Each sample: before = the stored original (bare ply /
plˈy request), after = the regenerated version (plyː), full file + passage window (±800 ms around the occurrence).
"""
import glob
import json
import random
import sys
from pathlib import Path

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
SEED = 20261210
PRIORITY = ("MED2-P04-VOICE-PS-0911-A1-INTRO@1", "MED2-PILOT-VOICE-GS-COMPARE-2-RETRY@1")


def jl(p):
    return [json.loads(x) for x in Path(p).read_text(encoding="utf-8").splitlines() if x.strip()]


def window(t, pad=0.8):
    return [round(max(0.0, t[0] - pad), 2), round(t[1] + pad, 2)] if t else None


def main(ledger, out):
    led = json.loads(Path(ledger).read_text(encoding="utf-8"))
    inv = {(r["id"], r["occurrence"]): r for r in jl(EV / "phase082/speech/plus-inventory/plus-inventory.jsonl")}
    items = {x["id"]: x for x in json.loads((EV / "phase08/audioqa/batch/results.json").read_text(encoding="utf-8"))["items"]}
    orig_plus = {}
    for r in jl(EV / "phase082/verifier/plus-batch-policy/plus-batch-decisions.jsonl"):
        orig_plus[r["sha256"]] = {o["ordinal"]: o for o in r["occurrences"]}
    cand = []
    for f in sorted(glob.glob(str(EV / "phase08[23]/speech/*/decisions-a[12].jsonl"))):
        for d in jl(f):
            if d["decision"] == "FAIL":
                continue
            for o in d["plusOccurrences"]:
                if o.get("requested") != "plyː":
                    continue
                r = inv[(d["ref"], o["ordinal"] + 1)]
                ctx = "phrase-final" if r["features"]["beforePause"] else "mid-phrase (before %s)" % r["features"]["nextOnset"]
                cand.append((d, o, r, ctx, str(Path(f).parent)))
    rng = random.Random(SEED)
    final = [c for c in cand if c[3] == "phrase-final"]
    mid = [c for c in cand if c[3] != "phrase-final"]
    rng.shuffle(mid)
    mid.sort(key=lambda c: c[0]["ref"] not in PRIORITY)
    pick = final + mid[:12 - len(final)]
    samples = []
    for d, o, r, ctx, run in pick:
        it = items[d["ref"]]
        op = orig_plus.get(it["sha256"], {}).get(o["ordinal"], {})
        dec = [{"import": x["import"], "decision": x.get("decision"), "comment": x.get("comment")}
               for x in led["decisions"] if x.get("sha256") == it["sha256"]]
        samples.append({"ref": d["ref"], "context": ctx, "contextClass": r["contextClass"], "grade": it["grade"],
                        "text": it["text"], "excerpt": it["text"][max(0, r["offset"] - 35):r["offset"] + 30],
                        "before": {"sha256": it["sha256"], "file": it["file"], "request": r["libraryRequest"],
                                   "verifier": {k: op.get(k) for k in ("decided", "verdict", "fricMs", "time")},
                                   "passageS": window(op.get("time")), "ownerDecisions": dec},
                        "after": {"ref": d["newRef"], "sha256": d["sha256"], "file": str(Path(run) / d["file"]),
                                  "request": "plyː", "decision": d["decision"], "qaStatus": d["qaStatus"],
                                  "verifier": {k: o.get(k) for k in ("decided", "verdict", "fricMs", "time")},
                                  "passageS": window(o.get("time"))}})
    ch = json.loads((EV / "phase082/challenge/challenge-manifest.json").read_text(encoding="utf-8"))
    by = {r["sha256"]: r for r in ch["renders"]}
    evidence = []
    for x in led["decisions"]:
        if x.get("fileKind") == "test_render" and x["itemId"].endswith(("__plySEC", "__plyLONG", "__ply")) and \
                x["sha256"] in by and by[x["sha256"]]["forcedForm"] in ("plˌy", "plyː", "ply"):
            r = by[x["sha256"]]
            if any(o.get("policyForm") == "ply" for o in r["occurrences"]) and \
                    any(o["contextClass"] in ("negation", "fixed_ply") or True for o in r["occurrences"]):
                evidence.append({"renderId": r["renderId"], "sha256": x["sha256"], "forcedForm": r["forcedForm"],
                                 "decision": x["decision"], "comment": x.get("comment") or None,
                                 "postVowelSibilantMs": [o.get("postVowelSibilantMs") for o in r["occurrences"]],
                                 "timeMsApprox": [o.get("timeMsApprox") for o in r["occurrences"]]})
    doc = {"schema": "teka-v2-p083-plyy-samples/1", "seed": SEED,
           "warning": "plyː has never been heard by the owner. The 3 owner-accepted « __plySEC » renders requested plˌy "
                      "(secondary stress), not plyː. No agent listened to any file.",
           "existingHumanEvidence": evidence,
           "strata": {"phrase-final": len([s for s in samples if s["context"] == "phrase-final"]),
                      "mid-phrase": len([s for s in samples if s["context"] != "phrase-final"]),
                      "before-vowel": 0, "available": {"phrase-final": len(final), "mid-phrase": len(mid)}},
           "question": "Dans « après », le « plus » est-il dit [ply] sans « s » et sans voyelle anormalement longue ?",
           "samples": samples}
    Path(out).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(doc["strata"]), len(evidence), [(e["renderId"][-30:], e["decision"]) for e in evidence])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
