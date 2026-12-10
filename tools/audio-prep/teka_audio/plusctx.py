"""Grammatical / semantic context of each « plus » occurrence (Phase 08.2, layer 3 of the TEKA French Speech Engine).

This layer only CLASSIFIES an occurrence from its context (tokens, neighbouring words, clause negation, punctuation).
The pronunciation chosen for each class is in config/plus-policy.json (with sources and the TEKA editorial choice where
references record variation). The synthesis rules (rules.py, PLUS-*) are the executable form of that policy; the
inventory (plus_inventory.py) and test_p082 check, occurrence by occurrence over the whole corpus, that the rule
decision equals the policy for the class. No global replacement: every decision is per occurrence.
"""
import json
from pathlib import Path

from .numbers import is_number_word
from .rules import FUNCTION_NEXT, Context, locution_closes_group, negation_is_ne_plus  # noqa: F401 (FUNCTION_NEXT re-exported)
from .text import NUMBER, PUNCT, WORD, normalize_word, tokenize

POLICY = json.loads((Path(__file__).resolve().parent.parent / "config" / "plus-policy.json").read_text(encoding="utf-8"))

LOCUTION_PREV = {"en", "de", "au", "sans"}


def _num(w):
    return w is not None and (is_number_word(w) or w.isdigit())


def classify(ctx, i):
    """-> {"class", "features"} for the « plus » token at index i (ctx = rules.Context)."""
    p, n = ctx.prev_word(i), ctx.next_word(i)
    onset = ctx.next_onset(i)
    before = ctx.clause_before(i)
    neg = negation_is_ne_plus(before)
    j = ctx.next_index(i)
    final = onset == "pause"
    sentence_final = final and (j is None or any(ctx.tokens[k].kind == PUNCT and ctx.tokens[k].text in (".", "!", "?", "…")
                                                 for k in range(i + 1, j)))
    pp = ctx.w(ctx.prev_index(ctx.prev_index(i))) if ctx.prev_index(i) is not None else None
    nn = ctx.w(ctx.next_index(j)) if j is not None and ctx.next_index(j) is not None else None
    feats = {"prev": p, "next": n, "nextOnset": onset, "negation": neg, "beforePause": final,
             "sentenceFinal": sentence_final}
    if _num(p) and _num(n):
        c = "addition"
    elif p == "pas" and n in ("de", "d'"):
        c = "quantity_de"        # review 2026-12-10: « pas plus de » = quantity class ([plys], TEKA editorial choice)
    elif p == "pas" and n in ("que", "qu'"):
        c = "comparison_que"     # « pas plus que » = comparison class ([plys], TEKA editorial choice)
    elif p == "pas":
        c = "pas_plus_comparative"
    elif p in ("non", "ni") or (p == "en" and pp == "plus"):
        c = "fixed_ply"
    elif n == "en" and nn == "plus" and not neg:
        c = "de_plus_en_plus_first"
    elif n == "ou" and nn == "moins":
        c = "plus_ou_moins"
    elif p == "qui" and n == "est":
        c = "qui_plus_est"
    elif onset == "vowel" and n is not None and j is not None and ctx.tokens[j].text[:1].isupper() and \
            ctx.tokens[j].sentence == ctx.tokens[i].sentence and len(ctx.tokens[j].text) > 1:
        c = "proper_noun"
    elif neg:
        c = "negation"
    elif n in ("de", "d'"):
        c = "superlative_quantity_de" if p in ("le", "la", "les") else "quantity_de"
    elif n in ("que", "qu'"):
        c = "comparison_que"
    elif p in LOCUTION_PREV and not (p == "de" and n == "en") and locution_closes_group(ctx, i):
        c = "locution"
    elif final:
        c = "superlative_final" if p in ("le", "la", "les") else "davantage_final"
    elif onset == "vowel" and n in FUNCTION_NEXT:
        c = "davantage_before_function_word"
    elif n is not None and onset == "vowel":
        c = "comparative_liaison"
    elif n is not None:
        c = "comparative_consonant"
    else:
        c = "ambiguous"
    return {"class": c, "features": feats}


def expected(cls, features):
    """Policy pronunciation (base form, stress/length marks excluded) for a class: 'ply' | 'plys' | 'plyz'."""
    e = POLICY["classes"][cls]
    if "byOnset" in e:
        return e["byOnset"].get(features["nextOnset"], e["byOnset"].get("default"))
    return e["form"]


def occurrences(text):
    """All « plus » tokens of a displayed text -> [(token_index, occurrence_number (1-based), Context)]."""
    toks = tokenize(text)
    spoken = {}
    from .numbers import spoken_number
    for k, t in enumerate(toks):
        if t.kind == NUMBER:
            spoken[k] = spoken_number(t.text)
    ctx = Context(toks, spoken)
    out, n = [], 0
    for k, t in enumerate(toks):
        if t.kind == WORD and normalize_word(t.text) == "plus":
            n += 1
            out.append((k, n, ctx))
    return out
