"""INTERIM owner-derived « plus » expectation (Phase 08.2), used ONLY until the speech stream's inventory arrives.

The classes below come from the owner's written listening decisions, quoted in docs/v2-phase08.2/CALIBRATION-RESULTS.md:
  Q   quantity (« plus de N », « le plus de N », « plus que <quantité> », « en plus », « c'est le plus. »,
      « il y en a plus. »)  -> [plys]   (08 export: 18 comments « se prononce plys »; 07-B I-PS-POS-OQLF « [plys] »)
  A   degree before an adjective/adverb (« le plus petit »)  -> [ply] before a consonant (08 export COMPARE-2-RETRY)
  N   negation (« ne … plus », « n'… plus »)  -> [ply]   (08 export 0911-A1-INTRO; 07-B B-NEG, B-NEG-REAL)
Classes WITHOUT an owner statement are returned with stated=False and are never used as headline labels:
  A before a vowel (liaison [plyz], « plus amusant »), ADD (« deux plus trois » [plys]), « de plus en plus », other.
This is a linguistic expectation, not a pronunciation authority: the speech stream's inventory (and the owner +
qualified French reviewer) supersede it. Nothing here is a human approval.
"""
from .plusverify import norm_word

NUMBERS = {"zéro", "un", "une", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze",
           "douze", "treize", "quatorze", "quinze", "seize", "vingt", "trente", "cent", "mille"}
NEG_BLOCK = {"pas", "jamais", "rien", "point"}
CLAUSE_END = set(".,;:!?…»«")


def _tokens(exp):
    """Words with a clause boundary after them. lingref displays carry no punctuation: the boundary comes from the
    expectation's pauses (sentence, comma, colon, quote …), and from punctuation only when a display has it."""
    out = []
    breaks = {p.get("afterWord") for p in exp.get("pauses", [])}
    for k, w in enumerate(exp["words"]):
        d = w.get("display") or w.get("spoken") or ""
        out.append({"w": norm_word(d), "raw": d, "punctAfter": k in breaks or any(c in CLAUSE_END for c in d[-2:]),
                    "elidedN": d.lower().replace("’", "'").startswith("n'")})
    return out


def classify(exp, wi, next_kind):
    """-> {cls, form, stated, why}. next_kind: context kind from plusverify.context (vowel/pause/consonant/...)."""
    t = _tokens(exp)
    prev = t[wi - 1]["w"] if wi > 0 else None
    end_here = t[wi]["punctAfter"] or wi + 1 >= len(t)
    nxt = None if end_here else t[wi + 1]["w"]
    if not end_here:  # elided « qu'une », « d'images »: the clitic decides the class, not the host word
        raw = t[wi + 1]["raw"].lower().replace("’", "'")
        if raw.startswith("qu'"):
            nxt = "qu"
        elif raw.startswith("d'"):
            nxt = "d"
    # clause start: after the last token carrying clause punctuation before wi
    k = wi - 1
    while k >= 0 and not t[k]["punctAfter"]:
        k -= 1
    clause = t[k + 1:wi]
    neg = any(x["w"] == "ne" or x["elidedN"] for x in clause) and not any(x["w"] in NEG_BLOCK for x in clause)
    if neg:
        return {"cls": "N", "form": ["ply"], "stated": True, "why": "négation ne … plus"}
    if prev in NUMBERS and nxt in NUMBERS:
        return {"cls": "ADD", "form": ["plys"], "stated": False, "why": "addition (pas de décision écrite)"}
    if prev == "de" and nxt == "en":
        return {"cls": "OTHER", "form": [], "stated": False, "why": "de plus en plus"}
    if prev in ("a", "as", "ont", "avons", "avez") and any(x["w"] == "en" for x in t[max(0, wi - 3):wi]):
        return {"cls": "Q", "form": ["plys"], "stated": True, "why": "il y en a plus (quantité)"}
    if prev == "en":
        return {"cls": "Q", "form": ["plys"], "stated": True, "why": "en plus"}
    if nxt in ("de", "d", "que", "qu"):
        return {"cls": "Q", "form": ["plys"], "stated": True, "why": "plus %s (quantité)" % nxt}
    if end_here:
        return {"cls": "Q", "form": ["plys"], "stated": True, "why": "plus en fin de groupe (quantité)"}
    if nxt in ("et", "ou"):
        return {"cls": "OTHER", "form": [], "stated": False, "why": "plus %s" % nxt}
    if next_kind == "vowel":
        return {"cls": "A-V", "form": ["plyz"], "stated": False, "why": "degré devant voyelle (liaison, pas de décision écrite)"}
    return {"cls": "A", "form": ["ply"], "stated": True, "why": "degré devant adjectif/adverbe"}
