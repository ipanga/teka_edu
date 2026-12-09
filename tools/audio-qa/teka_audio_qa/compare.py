"""Word diff (canonical vs independent transcription) and phone diff (expected variants vs recognised phones).

Both are weighted Levenshtein alignments with a full backtrace; the result is a list of edit operations that the
decision layer turns into findings. Nothing here decides a status.
"""
import re

from . import phoneset as P
from .textnorm import strip_accents


def align(ref, hyp, sub_cost, ins_cost=lambda p: 1.0, del_cost=lambda p: 1.0):
    """-> list of (op, i, j): op in match/sub/del/ins; i index in ref (or None), j index in hyp (or None)."""
    n, m = len(ref), len(hyp)
    D = [[0.0] * (m + 1) for _ in range(n + 1)]
    B = [[None] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        D[i][0], B[i][0] = D[i - 1][0] + del_cost(ref[i - 1]), "del"
    for j in range(1, m + 1):
        D[0][j], B[0][j] = D[0][j - 1] + ins_cost(hyp[j - 1]), "ins"
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            c = sub_cost(ref[i - 1], hyp[j - 1])
            best = (D[i - 1][j - 1] + c, "match" if c == 0 else "sub")
            d = D[i - 1][j] + del_cost(ref[i - 1])
            if d < best[0]:
                best = (d, "del")
            a = D[i][j - 1] + ins_cost(hyp[j - 1])
            if a < best[0]:
                best = (a, "ins")
            D[i][j], B[i][j] = best
    ops, i, j = [], n, m
    while i > 0 or j > 0:
        op = B[i][j]
        if op in ("match", "sub"):
            ops.append((op, i - 1, j - 1))
            i, j = i - 1, j - 1
        elif op == "del":
            ops.append((op, i - 1, None))
            i -= 1
        else:
            ops.append((op, None, j - 1))
            j -= 1
    return ops[::-1], D[n][m]


# ------------------------------------------------------------------ words
def fold_fr(w):
    """Rough French homophone key for TRANSCRIBER spelling choices (seau/sceau/saut, capitale/capital, plural -s).
    Only used to ignore orthographic differences between two written forms; never applied to the audio side."""
    w = strip_accents(w.lower())
    for a, b in (("sc", "s"), ("eau", "o"), ("aux", "o"), ("au", "o"), ("qu", "k"), ("gu", "g"), ("ph", "f"),
                 ("ll", "l"), ("nn", "n"), ("mm", "m"), ("tt", "t"), ("ss", "s"), ("rr", "r"), ("ai", "e"), ("ei", "e")):
        w = w.replace(a, b)
    w = re.sub(r"c(?=[aou])", "k", w)
    while len(w) > 2 and w[-1] in "sxtde":
        w = w[:-1]
    return w


def _wsub(a, b):
    if a == b:
        return 0.0
    if strip_accents(a) == strip_accents(b) or fold_fr(a) == fold_fr(b):
        return 0.1  # spelling/homophone difference of the transcriber: not evidence of a speech error
    return 1.0


def word_diff(ref_words, hyp_words, soft=()):
    """-> list of {type, refIndex, hypIndex, expected, observed}; soft ref words (phoneme spellings, imitations)
    are reported as 'soft' instead of missing/substituted (routed to the phoneme/human track)."""
    ops, _ = align(ref_words, hyp_words, _wsub)
    out = []
    n_ref = len(ref_words)
    last_matched = max([i for op, i, j in ops if op in ("match", "sub") and i is not None] or [-1])
    for k, (op, i, j) in enumerate(ops):
        if op == "match" or (op == "sub" and _wsub(ref_words[i], hyp_words[j]) < 1):
            continue
        e = ref_words[i] if i is not None else None
        o = hyp_words[j] if j is not None else None
        if (e and e in soft) or (o and o in soft):
            out.append({"type": "soft", "refIndex": i, "hypIndex": j, "expected": e, "observed": o})
            continue
        if op == "del":
            t = "truncated" if i > last_matched else "missing"
        elif op == "ins":
            prev_h = hyp_words[j - 1] if j > 0 else None
            nxt_h = hyp_words[j + 1] if j + 1 < len(hyp_words) else None
            t = "repeated" if o in (prev_h, nxt_h) else "extra"
        else:
            t = "substituted"
        out.append({"type": t, "refIndex": i, "hypIndex": j, "expected": e, "observed": o})
    return out


# ------------------------------------------------------------------ phones
def expected_sequence(exp, variant_choice=None):
    """Expectation -> (phones, word index per phone, variant index per word)."""
    phones, owner, chosen = [], [], []
    for wi, w in enumerate(exp["words"]):
        vs = w["variants"] or [""]
        v = (variant_choice or {}).get(wi, 0)
        chosen.append(v)
        for p in P.fold_expected(vs[v]):
            phones.append(p)
            owner.append(wi)
    return phones, owner, chosen


def _pdel(p):
    return 0.6 if p == "ə" else 1.0


def phone_diff(exp, rec_phones):
    """Align expected phones (best variant per word) with recognised phones -> ops with word ownership."""
    ref, owner, _ = expected_sequence(exp)
    ops, cost = align(ref, rec_phones, P.sub_cost, _pdel, _pdel)
    # second pass: per-word best variant against the recognised span aligned to that word
    choice = {}
    for wi, w in enumerate(exp["words"]):
        if len(w["variants"]) < 2:
            continue
        span = [rec_phones[j] for op, i, j in ops if j is not None and i is not None and owner[i] == wi]
        best = min(range(len(w["variants"])),
                   key=lambda v: align(P.fold_expected(w["variants"][v]), span, P.sub_cost, _pdel, _pdel)[1])
        if best:
            choice[wi] = best
    if choice:
        ref, owner, _ = expected_sequence(exp, choice)
        ops, cost = align(ref, rec_phones, P.sub_cost, _pdel, _pdel)
    res = []
    for op, i, j in ops:
        wi = owner[i] if i is not None else _nearest_owner(ops, owner, i, j)
        res.append({"op": op, "expected": ref[i] if i is not None else None,
                    "observed": rec_phones[j] if j is not None else None, "refIndex": i, "recIndex": j, "word": wi})
    return {"ops": res, "cost": round(cost, 3), "refLen": len(ref), "variantChoice": choice}


def _nearest_owner(ops, owner, i, j):
    # an insertion belongs to the word of the previous aligned expected phone (or the next one at the start)
    k = [n for n, o in enumerate(ops) if o[2] == j and o[1] is None][0]
    for n in range(k - 1, -1, -1):
        if ops[n][1] is not None:
            return owner[ops[n][1]]
    for n in range(k + 1, len(ops)):
        if ops[n][1] is not None:
            return owner[ops[n][1]]
    return None
