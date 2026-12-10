"""Reproduce the owner's 08 export decisions (Phase 08.2 goal 1): for every decided file (by sha256, verified),
the current QA status (cached evidence, current code), the old checker's evidence on « plus » with the routing
switched OFF (is there any finding on a « plus » word?), and the new verifier per occurrence.

    venv/bin/python scripts/plus_reproduce.py <plus-dir> <out.json> <out.md>
"""
import copy
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from teka_audio_qa import decide as D, plusverify as PV  # noqa: E402
from teka_audio_qa.evaluate import iter_decisions  # noqa: E402
import plus_verify as RUN  # noqa: E402

EV = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence"
RESULTS08 = EV + "/phase08/audioqa/batch/results.json"


def main(d, out_json, out_md):
    C = PV.load_config()
    T = D.load_thresholds()
    T_off = copy.deepcopy(T)
    T_off["unreliable"]["categories"] = {}
    cases = [c for c in RUN.load_cases(d) if "owner-08" in c.get("sources", [])]
    meas = {c["sha256"]: o for c, o in RUN.load_measured(d, C)}
    old = {}
    for it in json.load(open(RESULTS08))["items"]:
        old[it["sha256"]] = it["status"]
        for cc in it["corrected"]:
            old[cc["sha256"]] = cc["status"]
    from teka_audio_qa.phonrec import Aligner
    al = Aligner()
    rows = []
    for c in cases:
        # current QA from cached evidence (no model run)
        tmp = os.path.join(d, "_one-item.jsonl")
        it = {"id": c["itemId"], "sha256": c["sha256"], "file": c["file"], "canonicalText": c["text"],
              "grade": c["grade"], "track": "narration"}
        open(tmp, "w").write(json.dumps(it, ensure_ascii=False) + "\n")
        cur = off = None
        for _, ev, dd in iter_decisions(c["workDir"], c["expectFile"], T, items_path=tmp, aligner=al):
            cur = dd
            off = D.decide(ev, T_off) if ev else None
        plus_off = [f for f in (off or {}).get("findings", []) if str(f.get("expected") or "").lower().startswith("plus ")]
        occ = meas.get(c["sha256"], [])
        labs = {x["ordinal"]: x for x in c.get("occLabels", [])}
        ov = []
        for o in occ:
            lb = labs.get(o["ordinal"])
            exp = (lb or {}).get("expected") or [x for x in (o.get("expected") or [])]
            dec, conf, verdict, reasons = RUN.redecide(o, exp, C)
            ov.append({"ordinal": o["ordinal"], "context": o["context"]["kind"], "next": o["context"]["next"],
                       "fricMs": round(1000 * ((o.get("acoustic") or {}).get("fricS") or 0)),
                       "voiceBar": (o.get("acoustic") or {}).get("voiceBarFrac"), "modelBest": o.get("modelBest"),
                       "decided": dec, "confidence": conf, "expected": exp,
                       "expectedSource": "owner label" if lb else "lingref", "label": lb, "verdict": verdict,
                       "reasons": reasons})
        dec_ = c["decisions"][0]
        rows.append({"sha256": c["sha256"], "where": c["meta"].get("where"), "itemId": c["itemId"],
                     "text": c["text"], "grade": c["grade"], "shaVerified": c.get("shaVerified"),
                     "ownerDecision": dec_["decision"], "comment": dec_["comment"],
                     "allDecisions": c["decisions"], "status08": old.get(c["sha256"]),
                     "statusNow": cur["status"] if cur else None, "plusCount": c.get("plusCount") or 0,
                     "oldCheckerPlusFindingsRoutingOff": [[f["category"], f["expected"], f["observed"]] for f in plus_off],
                     "plusVerifier": ov})
    os.remove(os.path.join(d, "_one-item.jsonl"))
    Path(out_json).write_text(json.dumps(rows, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    L = ["| file (where) | owner | comment | 08 status | now | « plus » | old checker, routing off: finding on « plus » | new verifier per occurrence (decided / verdict vs expected) |",
         "|---|---|---|---|---|---|---|---|"]
    for r in rows:
        pv = "; ".join("#%d %s→%s %s (%d ms, exp %s %s)" % (o["ordinal"], o["context"][:4], o["decided"] or "?",
                                                             o["verdict"], o["fricMs"], "/".join(o["expected"] or ["?"]),
                                                             "owner" if o["label"] else "lingref")
                       for o in r["plusVerifier"]) or "—"
        L.append("| %s | %s | %s | %s | %s | %d | %s | %s |" % (
            (r["where"] or r["itemId"]).replace("MED2-", ""), r["ownerDecision"], (r["comment"] or "").replace("|", "/")[:60],
            r["status08"], r["statusNow"], r["plusCount"],
            "yes (%d)" % len(r["oldCheckerPlusFindingsRoutingOff"]) if r["oldCheckerPlusFindingsRoutingOff"] else
            ("no" if r["plusCount"] else "—"), pv))
    Path(out_md).write_text("\n".join(L) + "\n", encoding="utf-8")
    print(len(rows), "files")


if __name__ == "__main__":
    main(*sys.argv[1:4])
