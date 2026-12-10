#!/usr/bin/env python3
"""Phase 08.2 selective regeneration: combine the FULL TEKA Audio QA decision and the « plus » verifier per occurrence
for one attempt. Runs the verifier's committed tools IN PLACE (read-only), with the QA venv:

    $PY regen_decide.py <verifier tools/audio-qa dir> <regen dir> <attempt> <plus_check out dir>

Inputs: <regen>/manifest-a<n>.json, <regen>/renders-a<n>.jsonl; <check>/work (raw evidence + expectations made by
plus_check.sh), <check>/plus/plus-decisions.jsonl. Output: <regen>/decisions-a<n>.jsonl (one line per regenerated
item) and <regen>/decisions-a<n>-summary.json. Routing (coordinator 2026-12-10):
  QA AUTO_FAIL or any « plus » FAIL                         -> FAIL (attempt 2 if attempt 1; else escalated)
  QA HUMAN_REVIEW_REQUIRED, any « plus » UNCERTAIN, any [plyz] occurrence, any liaison-related change  -> FOCUSED_REVIEW
  otherwise                                                 -> AUTO_PASS (an automated state, never a human approval)
"""
import json
import os
import subprocess
import sys
from collections import Counter
from pathlib import Path

LIAISON_RULES = {"LIAISON-BEFORE-ET", "LIAISON-FORBIDDEN-SCOPED", "LIAISON-OPTIONAL-MADE-SCOPED", "T-INVERSION"}
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "tools/audio-prep"))
from teka_audio import speech_state as SS  # noqa: E402


def occurrence_states(render, plus):
    """Per « plus » occurrence: the speech-state record (teka_audio.speech_state), built only through the role entry
    points: the speech steps from the render manifest, the acoustic step from the verifier's plus-decisions output.
    Returns (records, problems). A step the model refuses leaves the record at its last valid state."""
    by = {o["ordinal"]: o for o in (plus or {}).get("occurrences", [])}
    recs, problems = [], []
    for o in render["occurrences"]:
        rec = {"occurrence": o["occurrence"], "offset": o["offset"]}
        try:
            if o.get("policyForm") is None:
                raise SS.StateError("no expected form (policy) for this occurrence")
            rec = SS.speech_expectation(rec)
            if not o.get("requestEqualsPolicy") or render.get("renderProblems"):
                raise SS.StateError("requested phonemes do not equal the expected form")
            rec = SS.speech_intended_verified(rec)
            rec = SS.speech_generated(rec, render["sha256"])
            v = by.get((o["occurrence"] or 0) - 1)
            if v is None:
                raise SS.StateError("no verifier output for this occurrence")
            rec = SS.verifier_acoustic(rec, v["verdict"], render["sha256"])
        except SS.StateError as e:
            problems.append("occurrence %s: %s" % (o["occurrence"], e))
        rec["state"] = SS.current(rec)
        recs.append(rec)
    return recs, problems


def targeted(reason):
    """p083 (review m3): AUTO_PASS needs a targeted verifier for the correction itself. Only « plus » rule changes have
    one (the per-occurrence « plus » verifier); LEX-WORD, owner « à régénérer », unresolved QA failures and explicit
    reasons have none, so they go to focused human review even when the general QA passes."""
    return bool(reason) and all(r.startswith("PLUS-") for r in reason)


def check_exit(receipt):
    """p083 (review N4): the plus_check receipt must say exit=0; any other value (or none) stops the decision loudly
    instead of silently routing partial evidence to FOCUSED_REVIEW."""
    fields = dict(x.split("=", 1) for x in receipt.split() if "=" in x)
    if fields.get("exit") != "0":
        raise SystemExit("plus_check receipt is not exit=0 (%r): refusing to decide on partial evidence" % receipt.strip())
    return True


def main(qa, regen, attempt, check):
    qa, regen, check = Path(qa), Path(regen), Path(check)
    sys.path.insert(0, str(qa))
    from teka_audio_qa.evaluate import iter_decisions
    pinned = qa.parent.parent / "PINNED.txt"   # read-only pinned copy (git archive, no .git): commit from PINNED.txt
    if pinned.exists() and subprocess.run(["git", "-C", str(qa), "rev-parse", "HEAD"], capture_output=True).returncode:
        line = [x for x in pinned.read_text().splitlines() if x.startswith("commit:")]
        if not line:
            raise SystemExit("PINNED.txt has no commit line")
        head, dirty = "pinned:" + line[0].split()[1], ""
    else:
        head = subprocess.run(["git", "-C", str(qa), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
        dirty = subprocess.run(["git", "-C", str(qa), "status", "--porcelain", "--", "."], capture_output=True,
                               text=True).stdout.strip()
    ex = (check / "plus-check.exit").read_text()
    check_exit(ex)
    eh = ex.split("head=")[1].split() if "head=" in ex else []
    evidence_commit = eh[0] if eh and not eh[0].startswith("at=") else (head if head.startswith("pinned:") else "unknown")
    work = check / "work"
    qa_dec = {it["id"]: (it["sha256"], d) for it, ev, d in iter_decisions(str(work), str(work / "expect-out-lingref.jsonl"))}
    plus = {}
    for l in open(check / "plus" / "plus-decisions.jsonl", encoding="utf-8"):
        r = json.loads(l)
        plus[r["sha256"]] = r
    man = json.load(open(regen / ("manifest-a%d.json" % attempt), encoding="utf-8"))
    by_sha = {}
    bad_keys = {x["key"][:16] for x in man.get("problems", [])}  # render problems recorded by selective.py
    for r in man["renders"]:
        r["renderProblems"] = r["textId"] in bad_keys
        sha, d = qa_dec.get(r["renderId"], (None, {"status": "UNVERIFIED", "findings": []}))
        assert sha in (None, r["sha256"]), "QA evidence for other bytes"
        p = plus.get(r["sha256"])
        pv = [o["verdict"] for o in (p or {}).get("occurrences", [])]
        nocc = len(r["occurrences"])
        forms = [o["intendedForm"] for o in r["occurrences"]]
        states, sproblems = occurrence_states(r, p)
        by_sha[r["sha256"]] = {"qaStatus": d["status"], "qaFindings": d["findings"], "plusVerdicts": pv,
                               "occurrenceStates": states, "stateProblems": sproblems,
                               "plusOccurrences": (p or {}).get("occurrences", []), "plusExpected": nocc,
                               "plusMissing": nocc and len(pv) != nocc, "forms": forms}
    rows = []
    for l in open(regen / ("renders-a%d.jsonl" % attempt), encoding="utf-8"):
        it = json.loads(l)
        b = by_sha[it["sha256"]]
        reasons = []
        if b["qaStatus"] in ("AUTO_FAIL", "UNVERIFIED"):
            reasons.append("QA " + b["qaStatus"])
        if "FAIL" in b["plusVerdicts"]:
            reasons.append("plus FAIL")
        if any(x["state"] in (None, "expectation_established") for x in b["occurrenceStates"]):
            reasons.append("state model: intended phonemes not verified")
        if reasons:
            final = "FAIL"
        else:
            if b["qaStatus"] == "HUMAN_REVIEW_REQUIRED":
                reasons.append("QA HUMAN_REVIEW_REQUIRED")
            if "UNCERTAIN" in b["plusVerdicts"] or b["plusMissing"] or \
                    any(x["state"] != "acoustic_pass" for x in b["occurrenceStates"]):
                reasons.append("plus UNCERTAIN/missing")
            if any(f == "plyz" for f in b["forms"]):
                reasons.append("[plyz] (liaison: human-routed)")
            if set(it["reason"]) & LIAISON_RULES:
                reasons.append("liaison change: human-routed")
            if not targeted(it["reason"]):
                reasons.append("no targeted check for this correction (category C): human-routed")
            final = "FOCUSED_REVIEW" if reasons else "AUTO_PASS"
        rows.append(dict(it, qaStatus=b["qaStatus"], qaFindingsCritical=[f for f in b["qaFindings"]
                                                                          if f.get("severity") == "critical"],
                         plusVerdicts=b["plusVerdicts"], plusOccurrences=b["plusOccurrences"],
                         occurrenceStates=b["occurrenceStates"], stateProblems=b["stateProblems"], decision=final,
                         decisionReasons=reasons, humanApproval=False, verifierCommit=head + ("-dirty" if dirty else ""),
                         verifierEvidenceCommit=evidence_commit,
                         decisionRule="regen_decide.py (coordinator routing 2026-12-10)"))
    with open(regen / ("decisions-a%d.jsonl" % attempt), "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    summ = {"attempt": attempt, "items": len(rows), "renders": len(by_sha), "verifierCommit": head + ("-dirty" if dirty else ""),
            "verifierEvidenceCommit": evidence_commit,
            "decision": dict(Counter(r["decision"] for r in rows)),
            "decisionByTier": {t: dict(Counter(r["decision"] for r in rows if r["tier"] == t)) for t in ("P0-plus", "P1-other")},
            "qaStatus": dict(Counter(b["qaStatus"] for b in by_sha.values())),
            "plusVerdicts": dict(Counter(v for b in by_sha.values() for v in b["plusVerdicts"])),
            "occurrenceStates": dict(Counter(x["state"] for b in by_sha.values() for x in b["occurrenceStates"])),
            "stateProblems": sum(len(b["stateProblems"]) for b in by_sha.values()),
            "note": "AUTO_PASS is an automated state, never a human approval; FOCUSED_REVIEW goes to the human queue."}
    json.dump(summ, open(regen / ("decisions-a%d-summary.json" % attempt), "w"), indent=1, ensure_ascii=False)
    print(json.dumps(summ))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4])
