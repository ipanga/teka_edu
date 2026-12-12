#!/usr/bin/env python3
"""Slot-level audio eligibility of the Sept–Jan lessons from a frozen acceptance state. Host python3, stdlib, read-only.

    python3 -I tools/audio-qa/scripts/lesson_eligibility_09a2.py --state <acceptance-state.json> \
        --missing-assets-from <previous lesson-eligibility.json> --note "<text>" --out <lesson-eligibility.json>

Per slot (every shipping file of the state, by slot): blocking = each non-eligible file once [first ref, state, reasons];
class = missing_assets (slots listed so by the previous file: art not produced, excluded regardless) | eligible (no
blocking file) | regen_or_blocked (a blocking file is REGENERATION_REQUIRED or BLOCKED) | exception_to_resolve;
countingOnly = every blocking file carries defect:number_vowel or defect:number_final. Reproduces freeze-final-11's
lesson-eligibility.json byte for byte from its own state (test_lesson_eligibility_09a2). Audio eligibility only.
"""
import argparse
import json
import sys
from pathlib import Path

SCHEMA = "teka-v2-lesson-audio-eligibility/1"
ELIGIBLE = {"HUMAN_ACCEPTED", "AUTO_ACCEPTED", "OWNER_POLICY_ACCEPTED"}
CLASSES = ("eligible", "exception_to_resolve", "regen_or_blocked", "missing_assets")
NUMBER_CODES = ("defect:number_vowel", "defect:number_final")


def build(state, missing, note):
    slots = {}
    for f in state["files"]:
        if f.get("shipping"):
            for s in f["slots"]:
                slots.setdefault(s, []).append(f)
    lessons = []
    for s in sorted(slots):
        fs = slots[s]
        bl = sorted([[f["refs"][0], f["state"], ",".join(f["reasons"])] for f in fs if f["state"] not in ELIGIBLE])
        cls = ("missing_assets" if s in missing else "eligible" if not bl
               else "regen_or_blocked" if any(b[1] in ("REGENERATION_REQUIRED", "BLOCKED") for b in bl)
               else "exception_to_resolve")
        co = bool(bl) and all(any(c in b[2].split(",") for c in NUMBER_CODES) for b in bl)
        lessons.append({"slot": s, "class": cls, "files": len(fs), "blocking": bl, "countingOnly": co})
    return {"schema": SCHEMA, "policy": state["policy"], "note": note,
            "summary": {c: sum(1 for L in lessons if L["class"] == c) for c in CLASSES}, "lessons": lessons}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--state", required=True)
    ap.add_argument("--missing-assets-from", required=True)
    ap.add_argument("--note", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    prev = json.loads(Path(a.missing_assets_from).read_text())
    if prev.get("schema") != SCHEMA:
        raise SystemExit("refused: --missing-assets-from is not %s" % SCHEMA)
    missing = {L["slot"] for L in prev["lessons"] if L["class"] == "missing_assets"}
    doc = build(json.loads(Path(a.state).read_text()), missing, a.note)
    out = Path(a.out)
    if out.exists():
        raise SystemExit("refused: %s exists (never overwritten)" % out)
    out.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(doc["summary"]))


if __name__ == "__main__":
    sys.exit(main())
