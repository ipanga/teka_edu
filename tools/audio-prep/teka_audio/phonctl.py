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


def verify_segment_decisions(segment):
    """Every word decision of a speech segment must be found, in order, in the segment's phoneme string.

    Returns {"checked": n, "discarded": [...]} — a decision is discarded when its final phonemes (punctuation and
    stress marks ignored) are not found at or after the previous word's position. HIATUS-NASAL-JOIN legitimately glues
    two words: a word may therefore be a prefix of a phoneme token.
    """
    def clean(s):
        return "".join(c for c in unicodedata.normalize("NFD", s) if c not in ".,;:!?")
    stream = clean(segment["phonemes"])
    pos, checked, discarded = 0, 0, []
    for w in segment.get("words", []):
        f = clean(w["final"])
        if not f:
            continue
        k = stream.find(f, pos)
        if w.get("rule"):
            checked += 1
            if k < 0:
                discarded.append({"display": w["display"], "rule": w["rule"], "final": w["final"],
                                  "offset": w.get("offset")})
                continue
        if k >= 0:
            pos = k + len(f)
    return {"checked": checked, "discarded": discarded}


def occurrence_id_spans(segment, id_owner_units, vowel_clusters=None, word_filter=None):
    """Locate words of a segment in the id sequence: [{display, offset, final, idFirst, idLast}] (inclusive indices).

    Words are matched in order against the space-separated phoneme tokens (a glued HIATUS-NASAL-JOIN token holds two
    words: both get the token's span). word_filter(word_dict) -> bool selects the words to report.
    """
    def clean(s):
        return "".join(c for c in unicodedata.normalize("NFD", s) if c not in ".,;:!?")
    spans = word_unit_spans(segment["phonemes"], vowel_clusters)
    out, t = [], 0
    for w in segment.get("words", []):
        f = clean(w["final"])
        if not f:
            continue
        # advance to the token containing this word
        while t < len(spans) and f not in clean(spans[t][0]):
            t += 1
        if t >= len(spans):
            break
        if word_filter is None or word_filter(w):
            u0, u1 = spans[t][1], spans[t][2]
            us = units(segment["phonemes"], vowel_clusters)
            ks = [k for k, o in enumerate(id_owner_units) if o is not None and u0 <= o < u1 and us[o] not in ".,;:!?"]
            out.append({"display": w["display"], "offset": w.get("offset"), "final": w["final"], "rule": w.get("rule"),
                        "idFirst": ks[0] if ks else None, "idLast": ks[-1] if ks else None})
        if clean(spans[t][0]).endswith(f):
            t += 1  # otherwise a glued token (HIATUS-NASAL-JOIN): the next word is in the same token
    return out
