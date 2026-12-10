#!/usr/bin/env python3
"""Phase 08.3 (speech), task 3: compact dataset of the five COMPARE owner questions for the review stream's 4399 page.
Host, standard library. Accepted original (never touched) vs the policy-correct candidate (NEW version, regen-p083).

    python3 -I compare5_p083.py <ledger /5> <out.json>
"""
import json
import sys
from hashlib import sha256
from pathlib import Path

EV = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence")
REFS = ["MED2-PILOT-VOICE-GS-COMPARE-1-INTRO@1", "MED2-PILOT-VOICE-GS-COMPARE-1-PROMPT@1",
        "MED2-PILOT-VOICE-GS-COMPARE-1-RETRY@1", "MED2-PILOT-VOICE-GS-COMPARE-3-PROMPT@1",
        "MED2-PILOT-VOICE-GS-COMPARE-3-RETRY@1"]


def jl(p):
    return [json.loads(x) for x in Path(p).read_text(encoding="utf-8").splitlines() if x.strip()]


def main(ledger, out):
    led = json.loads(Path(ledger).read_text(encoding="utf-8"))
    t = (EV / "phase082/verifier/site/data-082.js").read_text(encoding="utf-8")
    page = json.loads(t[t.index("=") + 1:].strip().rstrip(";"))
    items = {x["id"]: x for x in json.loads((EV / "phase08/audioqa/batch/results.json").read_text(encoding="utf-8"))["items"]}
    inv = {}
    for r in jl(EV / "phase082/speech/plus-inventory/plus-inventory.jsonl"):
        inv.setdefault(r["id"], []).append(r)
    R = EV / "phase083/speech/regen-p083"
    dec = {}
    for a in (1, 2):
        p = R / ("decisions-a%d.jsonl" % a)
        if p.exists():
            for d in jl(p):
                dec.setdefault(d["ref"], []).append(d)
    man = {}
    for a in (1, 2):
        p = R / ("manifest-a%d.json" % a)
        if p.exists():
            for r in json.loads(p.read_text(encoding="utf-8"))["renders"]:
                man[r["sha256"]] = r
    rows = []
    for ref in REFS:
        it = items[ref]
        f = page["files"].get(it["sha256"], {})
        hist = [{"import": d["import"], "decision": d.get("decision"), "comment": d.get("comment")}
                for d in led["decisions"] if d.get("sha256") == it["sha256"]]
        occ = []
        for k, o in enumerate(inv.get(ref, [])):
            occ.append({"ordinal": k, "offset": o["offset"], "contextClass": o["contextClass"], "rule": o["policyRule"],
                        "policyForm": o["policyForm"], "policyStatus": o["policyStatus"],
                        "originalRequest": o["libraryRequest"], "candidateRequest": o["p082Request"],
                        "context": o["text"][max(0, o["offset"] - 30):o["offset"] + 34]})
        orig_plus = [{"ordinal": p["ordinal"], "expected": p["expected"], "decided": p["decided"],
                      "verdict": p["verdict"], "fricMs": p.get("fricMs"), "timeS": p.get("time"),
                      "rule": p.get("expectationSource")} for p in f.get("plus", [])]
        cands = []
        for d in sorted(dec.get(ref, []), key=lambda x: x["attempt"]):
            m = man.get(d["sha256"], {})
            fpath = R / d["file"]
            cands.append({"ref": d["newRef"], "attempt": d["attempt"], "sha256": d["sha256"],
                          "file": str(fpath), "bytesVerified": sha256(fpath.read_bytes()).hexdigest() == d["sha256"],
                          "decision": d["decision"], "decisionReasons": d["decisionReasons"], "qaStatus": d["qaStatus"],
                          "critical": [c.get("category") for c in d.get("qaFindingsCritical", [])],
                          "plus": [{"ordinal": o["ordinal"], "requested": o.get("requested"), "expected": o["expected"],
                                    "decided": o["decided"], "verdict": o["verdict"], "fricMs": o.get("fricMs"),
                                    "timeS": o.get("time")} for o in d["plusOccurrences"]],
                          "requestedTimeMs": [o.get("timeMsApprox") for o in m.get("occurrences", [])],
                          "status": "built_unapproved (new version; never bound to the byte-pinned pilot baseline "
                                    "without an owner-authorized new baseline edition)"
                                    if d["decision"] != "FAIL" else "FAIL: escalated, never bound"})
        rows.append({"ref": ref, "text": it["text"], "grade": it["grade"], "role": it["role"], "lessons": it.get("lessons"),
                     "original": {"sha256": it["sha256"], "file": it["file"], "pageSrc": f.get("src"),
                                  "ownerDecisions": hist, "verifierPlus": orig_plus,
                                  "note": "accepted by the owner (08 export); never overwritten or regenerated in place"},
                     "policy": occ, "candidates": cands,
                     "question": "Vous avez accepté l'original, où « plus » est prononcé [ply] ; la règle TEKA demande "
                                 "[plys] (quantité / comparaison). Quelle version garder pour ce média ?",
                     "choices": ["garder l'original accepté (exception à la règle pour ce fichier)",
                                 "prendre le candidat [plys] (nouvelle version)", "les deux sont acceptables"]})
    doc = {"schema": "teka-v2-p083-compare5/1",
           "notice": "Aucun agent n'a écouté ces fichiers. Les verdicts automatiques ne sont pas des décisions humaines.",
           "sameBytes": "COMPARE-1-PROMPT@1 and COMPARE-3-PROMPT@1 have the same text, the same original bytes and the "
                        "same candidate bytes: one listening decides both only if the owner says so (same bytes AND "
                        "same text, role and request: speech_state.reuse_check).",
           "rows": rows}
    Path(out).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps([[r["ref"], r["original"]["sha256"][:10], [(c["ref"], c["decision"]) for c in r["candidates"]]]
                      for r in rows]))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
