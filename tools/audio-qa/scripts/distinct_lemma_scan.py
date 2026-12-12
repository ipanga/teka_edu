#!/usr/bin/env python3
"""Phase 10-A AUDIO, policy 2.6.4: DISTINCT_LEMMAS corpus scan. Run it on every new month's script lexicon BEFORE that
month's audio is accepted (AUDIO-2.6.md section 2, process rule).

Lists the pairs of script words that the policy would take for the same word when the transcriber hears the longer form:
  * « X » / « Xe(s) » with one extra final consonant or glide heard (inflection door: port / porte);
  * any two words whose sounds differ by one final /s z/ heard (parasitic-sibilant door: dans / danse).
A pair already in asrdiv.DISTINCT_LEMMAS is marked « listed ». Every « UNLISTED » pair needs a decision: add it to
DISTINCT_LEMMAS when the two are different words (loup / loupe), leave it when it is the same word inflected
(grand / grande). The scan decides nothing by itself.

    python3 -I scripts/distinct_lemma_scan.py <asr-phones.json> [--json out.json]
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import asrdiv  # noqa: E402


def scan(lex):
    by_phones = {}
    for w in lex:
        p = asrdiv.span_phones([w], lex)
        if p:
            by_phones.setdefault(tuple(p), []).append(w)
    rows = {}
    for a in lex:
        pa = asrdiv.span_phones([a], lex)
        if not pa or len(a) < 2:
            continue
        cands = [(a + suf, "inflection") for suf in ("e", "es") if a + suf in lex]
        cands += [(b, "parasitic_s") for c in asrdiv.SIB for b in by_phones.get(tuple(pa) + (c,), [])]
        for b, door in cands:
            pb = asrdiv.span_phones([b], lex)
            if not pb or len(pb) != len(pa) + 1 or pb[:-1] != pa:
                continue
            accepted = asrdiv.homophone([a], [b], lex) or asrdiv.same_lemma(a, b, lex)
            rows[(a, b)] = {"script": a, "heard": b, "door": door, "acceptedAsSame": accepted,
                            "status": "listed" if asrdiv._distinct(a, b) else "UNLISTED" if accepted else "blocked"}
    return sorted(rows.values(), key=lambda r: (r["status"], r["script"], r["heard"]))


def main(argv):
    lex = json.load(open(argv[1], encoding="utf-8"))
    lex = lex.get("words", lex)
    rows = scan(lex)
    if "--json" in argv:
        Path(argv[argv.index("--json") + 1]).write_text(json.dumps(rows, ensure_ascii=False, indent=1) + "\n",
                                                         encoding="utf-8")
    for r in rows:
        if r["status"] == "UNLISTED":
            print("UNLISTED %-14s heard %-14s (%s)" % (r["script"], r["heard"], r["door"]))
    print(json.dumps({"words": len(lex), "pairs": len(rows),
                      "unlisted": sum(r["status"] == "UNLISTED" for r in rows),
                      "listed": sum(r["status"] == "listed" for r in rows)}))


if __name__ == "__main__":
    main(sys.argv)
