#!/usr/bin/env python3
"""Policy 2.6 (TD-86): the pronunciation lexicon of every word in a transcriber divergence. Two steps, both read-only on
their inputs and never overwriting an output:

    # host: the words (script + transcriber) of every evaluated file whose transcription diverges from its text
    python3 -I tools/audio-qa/scripts/asr_phones_10a.py collect --out <words.json> --results <results.json> [...]
    # toolbox container (espeak-ng 1.52.0, --network none): one isolated-word espeak-ng IPA per word
    scripts/run-toolbox.sh <dir> python -I /qa/scripts/asr_phones_10a.py phonemize /out/words.json /out/asr-phones.json

Output (teka-v2-asr-phones/1): {"schema", "phonemizer", "words": {word: ipa}}; elided clitics (d', l', qu'...) and the
pronoun « y » get their sound directly (espeak-ng spells an isolated letter). The policy compares only pronunciations
produced here, the same way for both sides. A word missing from the lexicon is never a homophone (fail closed).
"""
import argparse
import difflib
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

CLITIC_IPA = {"d": "d", "l": "l", "j": "ʒ", "m": "m", "n": "n", "s": "s", "t": "t", "c": "s", "qu": "k",
              "jusqu": "ʒysk", "lorsqu": "lɔʁsk", "puisqu": "pɥisk", "y": "i"}


def collect(results, out):
    from teka_audio_qa import textnorm
    words, files, lingref = set(), 0, {}
    for r in results:
        for it in json.loads(Path(r).read_text())["items"]:
            # the verifier's own expectation of each script word (lingref: « chaussettes /ʃosɛt|ʃosɛtz/ »)
            for m in re.finditer(r"(\S+) /([^/]*)/", it.get("expected") or ""):
                for w in textnorm.words(m.group(1)):
                    if len(textnorm.words(m.group(1))) == 1:
                        lingref.setdefault(w, set()).add(m.group(2).split("|")[0])
            if it.get("asrText") is None:
                continue
            ref, hyp = textnorm.words(it.get("text") or ""), textnorm.words(it["asrText"])
            if any(t != "equal" for t, *_ in difflib.SequenceMatcher(None, ref, hyp, autojunk=False).get_opcodes()):
                files += 1
                words |= set(ref) | set(hyp)
    doc = {"schema": "teka-v2-asr-words/1", "results": [{"file": str(r), "sha256": hashlib.sha256(Path(r).read_bytes()).hexdigest()}
                                                        for r in results], "divergentItems": files, "words": sorted(words),
           # used only when espeak-ng switches a French word to English (« coud » -> (en)kaʊd); one form per word
           "lingref": {w: sorted(v)[0] for w, v in sorted(lingref.items()) if w in words and len(v) == 1}}
    if Path(out).exists():
        raise SystemExit("refused: %s exists (never overwritten)" % out)
    Path(out).write_text(json.dumps(doc, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    print(json.dumps({"divergentItems": files, "words": len(words)}))


def phonemize(inp, out):
    if Path(out).exists():
        raise SystemExit("refused: %s exists (never overwritten)" % out)
    doc_in = json.loads(Path(inp).read_text())
    ws, lingref = doc_in["words"], doc_in.get("lingref") or {}
    ver = subprocess.run(["espeak-ng", "--version"], capture_output=True, text=True).stdout.strip()
    lex, from_lingref, foreign = {}, [], []
    for w in ws:
        if w in CLITIC_IPA:
            lex[w] = CLITIC_IPA[w]
            continue
        r = subprocess.run(["espeak-ng", "-v", "fr", "-q", "--ipa", w], capture_output=True, text=True, check=True)
        ipa = r.stdout.strip()
        if "(" in ipa:      # espeak-ng language switch: the verifier's French form when it has one, else marked foreign
            if w in lingref:
                ipa = lingref[w]
                from_lingref.append(w)
            else:
                foreign.append(w)
        lex[w] = ipa
    b = hashlib.sha256(Path(inp).read_bytes()).hexdigest()
    doc = {"schema": "teka-v2-asr-phones/1", "phonemizer": ver, "voice": "fr", "wordsFile": str(inp), "wordsSha256": b,
           "fromLingref": sorted(from_lingref), "foreign": sorted(foreign), "words": lex}
    Path(out).write_text(json.dumps(doc, ensure_ascii=False, sort_keys=True, indent=0) + "\n", encoding="utf-8")
    print(json.dumps({"words": len(lex), "phonemizer": ver}))


def main(argv=None):
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("collect")
    c.add_argument("--out", required=True)
    c.add_argument("--results", action="append", required=True)
    p = sub.add_parser("phonemize")
    p.add_argument("words")
    p.add_argument("out")
    a = ap.parse_args(argv)
    if a.cmd == "collect":
        collect(a.results, a.out)
    else:
        phonemize(a.words, a.out)


if __name__ == "__main__":
    sys.exit(main())
