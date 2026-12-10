"""Controlled phoneme synthesis (Phase 08.2): the exact phoneme IDs fed to the ONNX voice, asserted and recorded.

Facts this module relies on (verified on the pinned env, docs/v2-phase08.2/FRENCH-SPEECH-ARCHITECTURE.md §4):
  * piper-tts 1.5.0 converts phonemes to ids with `phonemes_to_ids`: BOS + PAD, then (id + PAD) per symbol, then EOS.
    A symbol missing from the voice's phoneme_id_map is DROPPED with only a log warning.
  * piper 1.5.0 also accepts raw `[[ … ]]` phoneme blocks in text, but those characters are passed through with the
    same silent drop. TEKA does not use `[[ ]]`: the planner builds the complete phoneme string of a whole prosodic
    unit (sentence chunk) and the provider feeds ids directly (no isolated-word splicing, no respelling).

This module re-encodes the phoneme string independently of piper, refuses any symbol outside the voice map, and checks
that piper's own encoding gives exactly the same id sequence (a dropped symbol or a changed cluster merge would differ).
It also checks that every word decision of the plan (rule or explicit per-occurrence override) is present, in order,
in the phoneme string actually encoded: an override that was skipped or lost is reported as `discarded`.

Requested phonemes are what we ASK the model to say. They are not proof of what the audio contains: only the
independent acoustic verifier (and a human listener) can say that.
"""
from hashlib import sha256
import json
import unicodedata

BOS, EOS, PAD = "^", "$", "_"
MARKS = "ˈˌ-ː"


class PhonemeControlError(ValueError):
    """The phoneme string cannot be fed to the voice exactly as requested."""


def units(phonemes, vowel_clusters=None):
    """Phoneme string -> list of symbols as piper sees them (NFD code points, known vowel clusters merged)."""
    phs = list(unicodedata.normalize("NFD", phonemes))
    if vowel_clusters:
        clusters = {tuple(c) for c in vowel_clusters}
        mx = max(len(c) for c in clusters)
        out, i = [], 0
        while i < len(phs):
            hit = None
            for n in range(min(mx, len(phs) - i), 1, -1):
                if tuple(phs[i:i + n]) in clusters:
                    hit = phs[i:i + n]
                    break
            if hit:
                out.append("".join(hit))
                i += len(hit)
            else:
                out.append(phs[i])
                i += 1
        phs = out
    return phs


def encode_ids(phonemes, id_map, vowel_clusters=None):
    """Independent re-implementation of piper's encoding. Refuses (raises) unknown symbols instead of dropping them.

    Returns (ids, units, unit_index_of_each_id) where unit_index_of_each_id[k] is the unit index for id k
    (None for BOS/PAD/EOS) - used to locate a word's ids and, with alignments, its time span.
    """
    us = units(phonemes, vowel_clusters)
    missing = sorted({u for u in us if u not in id_map})
    if missing:
        raise PhonemeControlError("symbols not in the voice phoneme_id_map (piper would drop them silently): %s in %r"
                                  % (missing, phonemes))
    ids, owner = list(id_map[BOS]), [None] * len(id_map[BOS])
    ids += id_map[PAD]
    owner += [None] * len(id_map[PAD])
    for k, u in enumerate(us):
        ids += id_map[u]
        owner += [k] * len(id_map[u])
        ids += id_map[PAD]
        owner += [None] * len(id_map[PAD])
    ids += id_map[EOS]
    owner += [None] * len(id_map[EOS])
    return ids, us, owner


def ids_digest(ids):
    return sha256(json.dumps(ids).encode()).hexdigest()


def word_unit_spans(phonemes, vowel_clusters=None):
    """Space-separated phoneme words -> [(word_text, first_unit, last_unit_exclusive)] in unit coordinates."""
    us = units(phonemes, vowel_clusters)
    spans, start = [], 0
    for k, u in enumerate(us + [" "]):
        if u == " ":
            if k > start:
                spans.append(("".join(us[start:k]), start, k))
            start = k + 1
    return spans


PUNCT = ".,;:!?…"


def _clean(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if c not in PUNCT)


def align_words(segment):
    """Word-boundary-aware alignment of the plan's words to the space-separated phoneme tokens of the segment.

    Returns [(word, token_indices or None, exact)] in word order. A word matches when consecutive tokens EQUAL its
    final phonemes token by token (punctuation removed; stress and length marks kept; a hyphenated word such as
    « Rappelle-toi » has two tokens), or when one HIATUS-NASAL-JOIN token equals the concatenation of this word and the
    next one (both words get that token). No substring search: a requested « ply » never matches an encoded « plys »
    (fresh review 2026-12-10, finding on the earlier substring check). A word not found as whole tokens (in order,
    after the previous match) gets None."""
    toks = [_clean(t) for t in segment["phonemes"].split()]
    toks = [t for t in toks if t]
    words = [w for w in segment.get("words", []) if _clean(w["final"])]
    out, t, n = [], 0, 0
    while n < len(words):
        f = [x for x in (_clean(y) for y in words[n]["final"].split()) if x]
        nxt = _clean(words[n + 1]["final"]) if n + 1 < len(words) else None
        hit = None
        for k in range(t, len(toks)):
            if toks[k:k + len(f)] == f:
                hit = ("one", list(range(k, k + len(f))))
                break
            if nxt is not None and len(f) == 1 and " " not in nxt and toks[k] == f[0] + nxt:
                hit = ("two", [k])
                break
        if hit is None:
            out.append((words[n], None, False))
            n += 1
            continue
        kind, ks = hit
        out.append((words[n], ks, True))
        if kind == "two":
            out.append((words[n + 1], ks, True))
            n += 1
        t = ks[-1] + 1
        n += 1
    return out


def verify_segment_decisions(segment):
    """Every word decision (rule or explicit override) must be present as its own whole token, in order.

    Returns {"checked": n, "discarded": [...]}: a decision is discarded when no phoneme token equals its final form
    (see align_words). Comparison is per word at token boundaries, never a substring search."""
    checked, discarded = 0, []
    for w, k, exact in align_words(segment):
        if not w.get("rule"):
            continue
        checked += 1
        if k is None:
            discarded.append({"display": w["display"], "rule": w["rule"], "final": w["final"],
                              "offset": w.get("offset")})
    return {"checked": checked, "discarded": discarded}


def occurrence_id_spans(segment, id_owner_units, vowel_clusters=None, word_filter=None):
    """Locate words of a segment in the id sequence: [{display, offset, final, rule, idFirst, idLast}] (inclusive).

    Uses align_words (whole-token equality): the span is exactly the ids of the token that equals the word's final
    form (a glued HIATUS-NASAL-JOIN token holds two words: both get the token's span). A word without an exact token
    is reported with idFirst/idLast None (never the span of another word)."""
    spans = word_unit_spans(segment["phonemes"], vowel_clusters)
    tok_spans = [sp for sp in spans if _clean(sp[0])]
    us = units(segment["phonemes"], vowel_clusters)
    out = []
    for w, k, exact in align_words(segment):
        if word_filter is not None and not word_filter(w):
            continue
        ks = []
        if k is not None:
            u0, u1 = tok_spans[k[0]][1], tok_spans[k[-1]][2]
            ks = [m for m, o in enumerate(id_owner_units) if o is not None and u0 <= o < u1 and us[o] not in PUNCT]
        out.append({"display": w["display"], "offset": w.get("offset"), "final": w["final"], "rule": w.get("rule"),
                    "idFirst": ks[0] if ks else None, "idLast": ks[-1] if ks else None, "exactToken": k is not None})
    return out
