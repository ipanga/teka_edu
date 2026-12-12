#!/usr/bin/env python3
"""Phase 10-A: independent-transcriber divergence report for the audio of a release gate (read-only, host python3).

    python3 -I tools/audio-qa/scripts/asr_divergence_10a.py --state <acceptance-state.json> --gate <audio-gate.json> \
        [--only <slot> ...] --out <report.json>

Finding of Phase 10-A (c2, 2026-09-14 MS): the verifier's word findings (word_*) do not always report a word the
transcriber heard differently (« chaussettes » transcribed « chaussées », no word_* finding), and policy 2.x uses only the
word_* findings as transcriber corroboration. This report lists, for every eligible audio file of the selected gate
lessons, the words where the transcriber's text (asrText of the automated evidence the state used; whisper, no prompt)
differs from the expected text after the verifier's own normalisation (teka_audio_qa.textnorm.words), with the state and
reasons of the file. It decides nothing: it is input for a person (or a stricter future policy). No audio is played.
"""
import argparse
import difflib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import textnorm  # noqa: E402

ELIGIBLE = {"HUMAN_ACCEPTED", "AUTO_ACCEPTED", "OWNER_POLICY_ACCEPTED"}
# digits the transcriber writes for number words are not divergences
DIGITS = {"0": "zéro", "1": "un", "2": "deux", "3": "trois", "4": "quatre", "5": "cinq", "6": "six", "7": "sept",
          "8": "huit", "9": "neuf", "10": "dix", "11": "onze", "12": "douze"}


def norm(ws, ref=None):
    return [DIGITS.get(w, w) for w in ws]


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--state", required=True)
    ap.add_argument("--gate", required=True)
    ap.add_argument("--only", action="append")
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    files = {f["sha256"]: f for f in json.loads(Path(a.state).read_text())["files"]}
    gate = json.loads(Path(a.gate).read_text())
    cache, rows = {}, []
    for r in gate["results"]:
        if a.only and r["lesson"] not in a.only:
            continue
        for x in r["audio"]:
            f = files.get(x["sha256"])
            if not f or f["state"] not in ELIGIBLE:
                continue
            src = (f.get("automatedEvidence") or {}).get("source")
            if src not in cache:
                cache[src] = {o["sha256"]: o for o in json.load(open(src, encoding="utf-8"))["items"]} if src else {}
            e = cache[src].get(x["sha256"]) or {}
            asr = e.get("asrText")
            if asr is None:
                rows.append({"lesson": r["lesson"], "ref": x["ref"], "sha256": x["sha256"], "state": f["state"],
                             "divergence": "no transcriber text"})
                continue
            ref, hyp = norm(textnorm.words(f["text"] or "")), norm(textnorm.words(asr))
            ops = [(t, ref[i1:i2], hyp[j1:j2]) for t, i1, i2, j1, j2 in
                   difflib.SequenceMatcher(None, ref, hyp, autojunk=False).get_opcodes() if t != "equal"]
            if ops:
                wordf = [g.get("category") for g in e.get("findings") or [] if str(g.get("category", "")).startswith("word_")]
                rows.append({"lesson": r["lesson"], "ref": x["ref"], "sha256": x["sha256"], "state": f["state"],
                             "reasons": f["reasons"], "text": f["text"], "asrText": asr,
                             "diff": [{"op": t, "expected": " ".join(p), "heard": " ".join(q)} for t, p, q in ops],
                             "wordFindingsInEvidence": wordf})
    doc = {"schema": "teka-v2-p10a-asr-divergence/1", "state": a.state, "gate": a.gate, "lessons": a.only,
           "notice": "Report only: a divergence is not a decision; homophones and elisions are expected. No audio played.",
           "files": len(rows), "rows": rows}
    Path(a.out).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({"divergentFiles": len(rows)}))


if __name__ == "__main__":
    sys.exit(main())
