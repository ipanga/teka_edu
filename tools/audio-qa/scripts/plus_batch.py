"""« plus » batch decision with the separate QA state model (Phase 08.2 goals 5 and 8). Resumable: measurements are
cached by scripts/plus_verify.py run; this step only decides.

    venv/bin/python scripts/plus_batch.py <plus-dir> <batch-results.json> <out-dir> [--manifest <speech render manifest>]

State fields per file (never merged; AUTO_PASS / acoustic PASS is never a human or production approval):
  linguisticExpectation  per occurrence: "owner-stated class" | "lingref (interim, not owner-validated)" | "none"
  intendedPhonemesVerified  true/false from the speech stream's render manifest (requested == expected), else null
  audioGenerated         true (the file exists and its sha256 was recomputed)
  acoustic               PASS / FAIL / UNCERTAIN for « plus » only (all occurrences PASS -> PASS; any FAIL -> FAIL)
  humanReview            owner decisions found for this exact sha256 (any export), else "not reviewed"
  productionApproved     always false here (a human gate)
The file-level QA status of the general checker is reported unchanged; a what-if (« plus » routing replaced by the
verifier) is computed for information only and NOT applied (thresholds.json unchanged).
"""
from collections import Counter
import copy
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from teka_audio_qa import decide as D, plusverify as PV  # noqa: E402
import plus_verify as RUN  # noqa: E402


EXPORT_ORDER = ("owner-07:teka-ecoute-07b-", "owner-07:teka-ecoute-07b1-", "owner-07:teka-ecoute-07c-", "owner-08")
ACCEPT = {"accepter", "correct"}


def current_owner_decision(decisions):
    """Every decision is kept in the history; the most recent export's decision on the same sha256 is the current one
    (exports are ordered 07-B < 07-B.1 < 07-C < 08; within one export a sha256 has one decision)."""
    def rank(d):
        return max((i for i, p in enumerate(EXPORT_ORDER) if d["source"].startswith(p)), default=-1)
    ds = [d for d in decisions or [] if d.get("decision")]
    return max(ds, key=rank)["decision"] if ds else None


def norm_text(t):
    return " ".join(t.replace("’", "'").split())


def load_policy(inv, policy_file):
    """Speech-stream per-occurrence policy: (normalised text, grade, 0-based ordinal) -> inventory row."""
    import hashlib
    rows = [json.loads(l) for l in open(inv, encoding="utf-8")]
    pol = json.load(open(policy_file, encoding="utf-8"))
    meta = {"inventory": inv, "inventorySha256": hashlib.sha256(Path(inv).read_bytes()).hexdigest(),
            "policyFile": policy_file, "policySha256": hashlib.sha256(Path(policy_file).read_bytes()).hexdigest(),
            "policyVersion": pol.get("version") or pol.get("policyVersion") or pol.get("schema")}
    return {(norm_text(r["text"]), r["grade"], r["occurrence"] - 1): r for r in rows}, meta


def main(d, results, out, manifest=None, policy=None):
    os.makedirs(out, exist_ok=True)
    pol, polmeta = load_policy(*policy) if policy else ({}, None)
    differs = []
    C = PV.load_config()
    res = json.load(open(results, encoding="utf-8"))
    status = {}
    for it in res["items"]:
        status[it["sha256"]] = (it["status"], it["findings"], it["id"], "library")
        for c in it["corrected"]:
            status[c["sha256"]] = (c["status"], c["findings"], c.get("newRef"), "candidate")
    man = {}
    if manifest:
        for l in open(manifest, encoding="utf-8"):
            r = json.loads(l)
            man[r["sha256"]] = r
    rows = []
    for c, occs in RUN.load_measured(d, C):
        if c["labelSource"] == "synthetic" or c["sha256"] not in status:
            continue  # synthetic renders and earlier-phase listening files are not part of the batch
        labs = {x["ordinal"]: x for x in c.get("occLabels", [])}
        cls = {o["ordinal"]: o for o in c.get("occ", [])}
        ov = []
        for o in occs:
            oc = cls.get(o["ordinal"], {}).get("ownerClass") or {}
            pr = pol.get((norm_text(c["text"]), c["grade"] or "GS", o["ordinal"]))
            ownerq = False
            if policy:
                interim = oc["form"] if oc.get("stated") else (o.get("expected") or [])
                if not pr:
                    exp, src = [], "none (not in the speech policy inventory)"
                else:
                    exp, src = [pr["policyForm"]], "speech policy (%s; %s)" % (pr["policyRule"], pr["policyStatus"])
                    # owner accepted this exact file although it was requested with another form than the policy
                    ownerq = current_owner_decision(c.get("decisions")) in ACCEPT and \
                        c["sha256"] in (pr.get("ownerAcceptedFile") or []) and \
                        pr.get("libraryRequestBase") != pr["policyForm"] and pr.get("ownerAgreesWithPolicy") is not True
                    if sorted(interim) != sorted(exp):
                        differs.append({"sha256": c["sha256"], "text": c["text"], "ordinal": o["ordinal"],
                                        "interim": interim, "interimWhy": oc.get("why"), "policy": exp,
                                        "policyRule": pr["policyRule"]})
            elif oc.get("stated"):
                exp, src = oc["form"], "owner-stated class (%s)" % oc.get("why")
            elif o.get("expected"):
                exp, src = o["expected"], "lingref (interim, not owner-validated)"
            else:
                exp, src = [], "none"
            dec, conf, verdict, reasons = RUN.redecide(o, exp, C)
            ov.append({"ordinal": o["ordinal"], "context": o["context"], "expected": exp, "expectationSource": src,
                       "decided": dec, "confidence": conf, "verdict": verdict, "reasons": reasons,
                       "fricMs": round(1000 * ((o.get("acoustic") or {}).get("fricS") or 0)),
                       "voiceBar": (o.get("acoustic") or {}).get("voiceBarFrac"), "time": o.get("time"),
                       "ownerLabel": labs.get(o["ordinal"]), "ownerQuestion": ownerq})
        vs = [x["verdict"] for x in ov]
        ac = "FAIL" if "FAIL" in vs else "UNCERTAIN" if ("UNCERTAIN" in vs or not vs) else "PASS"
        st, fs, ref, kind = status.get(c["sha256"], (None, [], c["itemId"], "?"))
        m = man.get(c["sha256"])
        rows.append({"sha256": c["sha256"], "ref": ref, "kind": kind, "text": c["text"], "grade": c["grade"],
                     "file": c["file"],
                     "state": {"linguisticExpectation": sorted({x["expectationSource"].split(" (")[0] for x in ov}),
                               "intendedPhonemesVerified": (m.get("requestedEqualsExpected") if m else None),
                               "audioGenerated": bool(c.get("shaVerified")),
                               "acousticPlus": ac,
                               "humanReview": [x["decision"] for x in c.get("decisions", [])] or "not reviewed",
                               "ownerCurrentDecision": current_owner_decision(c.get("decisions")),
                               "productionApproved": False},
                     "generalQaStatus": st, "occurrences": ov})
    # what-if, information only: « plus » routing replaced by the verifier
    T = D.load_thresholds()
    whatif = Counter()
    for r in rows:
        st, fs = status.get(r["sha256"], (None, []))[:2]
        others = []
        for f in fs:
            if f["category"] == "unreliable_category":
                cats = set((f.get("measurements") or {}).get("categories") or [])
                if cats - {"plus"}:
                    others.append(f)
            else:
                others.append(f)
        sev = {f["severity"] for f in others}
        base = "AUTO_FAIL" if "critical" in sev else "HUMAN_REVIEW_REQUIRED" if sev & {"review", "human"} else "AUTO_PASS"
        a = r["state"]["acousticPlus"]
        cur = r["state"]["ownerCurrentDecision"]
        if cur and cur not in ACCEPT:  # owner refusal / regenerate is final for this sha: regeneration, never AUTO_PASS
            r["whatIfStatus"], r["whatIfWhy"] = "AUTO_FAIL", "owner refused this exact file (regeneration)"
            whatif[(st, r["whatIfStatus"], r["whatIfWhy"])] += 1
            continue
        # owner-accepted files that disagree with the policy are owner questions: never auto-FAIL into regeneration
        if a == "FAIL" and any(x["ownerQuestion"] and x["verdict"] == "FAIL" for x in r["occurrences"]):
            a = "OWNER_QUESTION"
        # liaison is never automated: any occurrence before a vowel, or with [plyz] expected or decided, stays human
        liaison = any(x["context"]["kind"] == "vowel" or "plyz" in (x["expected"] or []) or x["decided"] == "plyz"
                      for x in r["occurrences"])
        new = "AUTO_FAIL" if (a == "FAIL" or base == "AUTO_FAIL") else \
            "HUMAN_REVIEW_REQUIRED" if (a in ("UNCERTAIN", "OWNER_QUESTION") or base == "HUMAN_REVIEW_REQUIRED" or liaison) else "AUTO_PASS"
        r["whatIfStatus"] = new
        r["whatIfWhy"] = ("plus FAIL" if a == "FAIL" else "other critical finding") if new == "AUTO_FAIL" else \
            ("plus UNCERTAIN" if a == "UNCERTAIN" else "owner question (accepted file disagrees with policy)"
             if a == "OWNER_QUESTION" else "other review findings remain" if base == "HUMAN_REVIEW_REQUIRED"
             else "liaison / [plyz] context (never automated)") if new == "HUMAN_REVIEW_REQUIRED" else \
            "plus-only routing; every occurrence acoustically PASS; no liaison"
        whatif[(st, new, r["whatIfWhy"])] += 1
    if policy:
        Path(out, "interim-vs-policy.json").write_text(json.dumps({"policy": polmeta, "differences": differs}, indent=1,
                                                                  ensure_ascii=False) + "\n", encoding="utf-8")
    with open(os.path.join(out, "plus-batch-decisions.jsonl"), "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    lib = [r for r in rows if r["kind"] == "library"]
    summ = {"files": len(rows), "library": len(lib), "candidates": len(rows) - len(lib),
            "occurrences": sum(len(r["occurrences"]) for r in rows),
            "acousticPlusByFile": dict(Counter(r["state"]["acousticPlus"] for r in rows)),
            "acousticPlusLibrary": dict(Counter(r["state"]["acousticPlus"] for r in lib)),
            "occurrenceVerdicts": dict(Counter(x["verdict"] for r in rows for x in r["occurrences"])),
            "decidedForms": dict(Counter(str(x["decided"]) for r in rows for x in r["occurrences"])),
            "expectationSources": dict(Counter(x["expectationSource"].split(" (")[0] for r in rows for x in r["occurrences"])),
            "uncertainReasons": Counter((x["reasons"] or ["?"])[0].split("(")[0].split(":")[0] for r in rows for x in r["occurrences"]
                                        if x["verdict"] == "UNCERTAIN").most_common(),
            "failByExpected": dict(Counter("%s heard, %s expected (%s)" % (x["decided"], "/".join(x["expected"]), x["expectationSource"].split(" (")[0])
                                           for r in rows for x in r["occurrences"] if x["verdict"] == "FAIL")),
            "generalQaStatus": dict(Counter(str(r["generalQaStatus"]) for r in rows)),
            "whatIfNotApplied": {"%s -> %s (%s)" % k: v for k, v in sorted(whatif.items(), key=str)},
            "policy": polmeta, "interimDiffersFromPolicy": len(differs), "configSha256": C["_sha256"], "thresholdsSha256": T["_sha256"],
            "notice": "acoustic PASS is an automatic result for « plus » only; not a human approval, not production approval"}
    Path(out, "plus-batch-summary.json").write_text(json.dumps(summ, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(summ, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    a = sys.argv[1:]
    main(a[0], a[1], a[2], a[a.index("--manifest") + 1] if "--manifest" in a else None,
         (a[a.index("--policy") + 1], a[a.index("--policy") + 2]) if "--policy" in a else None)
