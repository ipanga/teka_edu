#!/usr/bin/env python3
"""Phase 07-D.1 (TD-33): compare two rehearsal catalogs (catalog.sql output). Standard library only. Run: python3 -I catalog.py

  counts   <cat.json>                    one JSON line: the number of items per key (for the step log)
  equal    <reference.json> <actual.json> exit 0 iff the catalogs are equal: every key, every item, every field EXACTLY,
                                          except the deparse rewrites of ALLOW_LIST (applied to BOTH sides, reported by name)
  selftest                               the normalisation on the recorded dump + restore pairs, and the negative controls

WHY AN ALLOW-LIST. A CHECK constraint is stored as an expression tree; pg_dump writes it back as text
(pg_get_constraintdef) and the restore re-parses that text. The re-parsed tree is not always the stored one, so the text
read back differs while the constraint is the same. Observed (07-D.1 probe, PostgreSQL 17.11, all 31 migrations,
pg_dump -Fc | pg_restore: 13 of 694 constraints, every one of them this rewrite, nothing else in any key):

  and-left-flatten   `x BETWEEN a AND b` (and an explicitly parenthesised AND) is stored as an AND node nested as the
                     FIRST argument of the enclosing AND, deparsed `(((x >= a) AND (x <= b)) AND (c) ...)`. The parser's
                     makeAndExpr (src/backend/parser/gram.y) appends the arguments of a LEFT operand that is already an
                     AND into the new AND node, so the restored text reads `((x >= a) AND (x <= b) AND (c) ...)`. AND is
                     associative and the operand order is unchanged: same constraint. Only the FIRST operand is
                     flattened (as makeAndExpr does); an AND nested at any other position is a real difference here.

The rewrite applies to CHECK constraint definitions (table and domain) only. Every other field (index, view, trigger,
policy text, column default, sequence, type, ACL, default ACL, owner) is compared byte for byte.
"""
import json
import sys

ALLOW_LIST = {
    "and-left-flatten": "pg_dump/pg_restore re-parse flattens an AND nested as the first operand of an AND (gram.y makeAndExpr)",
}
# Per key: the fields that identify an item (the rest must be equal).
IDENT = {
    "schemas": ("n",), "extensions": ("n",), "functions": ("sig",), "relations": ("n",), "columns": ("t", "n"),
    "constraints": ("t", "ty", "n"), "indexes": ("n",), "views": ("n",), "sequences": ("n",), "types": ("n",),
    "triggers": ("t", "g"), "policies": ("s", "t", "p"), "defaultAcls": ("r", "s", "k"),
}


# ------------------------------------------------------------------------------------------ deparsed-expression tree
def parse(s):
    """Text -> list of tokens: ('q', text) quoted literal or identifier, ('t', text) other text, ('g', [tokens]) a
    parenthesised group. Raises ValueError on unbalanced parentheses or an unterminated quote."""
    stack, cur, i, buf = [], [], 0, []

    def flush():
        if buf:
            cur.append(("t", "".join(buf)))
            buf.clear()

    while i < len(s):
        ch = s[i]
        if ch in "'\"":
            flush()
            j = i + 1
            while True:
                if j >= len(s):
                    raise ValueError("unterminated quote")
                if s[j] == ch:
                    if j + 1 < len(s) and s[j + 1] == ch:  # doubled quote = escaped
                        j += 2
                        continue
                    break
                j += 1
            cur.append(("q", s[i:j + 1]))
            i = j + 1
            continue
        if ch == "(":
            flush()
            stack.append(cur)
            cur = []
        elif ch == ")":
            flush()
            if not stack:
                raise ValueError("unbalanced )")
            g = ("g", cur)
            cur = stack.pop()
            cur.append(g)
        else:
            buf.append(ch)
        i += 1
    flush()
    if stack:
        raise ValueError("unbalanced (")
    return cur


def text(tokens):
    return "".join(t[1] if t[0] != "g" else "(" + text(t[1]) + ")" for t in tokens)


def split_and(tokens):
    """The operands of a top-level ` AND ` chain (one operand when there is none). Split only inside plain text tokens."""
    ops, cur = [], []
    for t in tokens:
        if t[0] != "t" or " AND " not in t[1]:
            cur.append(t)
            continue
        parts = t[1].split(" AND ")
        for k, p in enumerate(parts):
            if p:
                cur.append(("t", p))
            if k < len(parts) - 1:
                ops.append(cur)
                cur = []
    ops.append(cur)
    return ops


def join_and(ops):
    out = []
    for k, op in enumerate(ops):
        if k:
            out.append(("t", " AND "))
        out.extend(op)
    return out


def flatten_left_and(tokens):
    """Rewrite and-left-flatten everywhere (bottom-up). Returns (tokens, number of rewrites)."""
    n = 0
    tokens = list(tokens)
    for k, t in enumerate(tokens):
        if t[0] == "g":
            inner, m = flatten_left_and(t[1])
            tokens[k] = ("g", inner)
            n += m
    ops = split_and(tokens)
    while len(ops) > 1:
        first = ops[0]
        if len(first) == 1 and first[0][0] == "g":
            sub = split_and(first[0][1])
            # Hardened (07-D.1 review): only when every operand of the inner AND is itself ONE parenthesised group, the
            # shape pg_get_constraintdef prints for an AND node (each argument deparsed in parentheses).
            if len(sub) > 1 and all(len([t for t in o if not (t[0] == "t" and not t[1].strip())]) == 1 and
                                    [t for t in o if not (t[0] == "t" and not t[1].strip())][0][0] == "g" for o in sub):
                ops = sub + ops[1:]
                n += 1
                continue
        break
    return (join_and(ops) if n else tokens), n


def norm_check(d):
    """(normalised text, rewrites applied) of a CHECK definition; the text unchanged when it does not parse."""
    try:
        toks, n = flatten_left_and(parse(d))
    except ValueError:
        return d, 0
    return text(toks), n


# ------------------------------------------------------------------------------------------ comparison
def key_of(name, item):
    return json.dumps([item.get(f) for f in IDENT.get(name, ())] if name in IDENT else item, sort_keys=True)


def normalise(name, item):
    """(item as compared, rewrites applied)."""
    if name == "constraints" and item.get("k") == "c" and isinstance(item.get("d"), str):
        d, n = norm_check(item["d"])
        if n:
            return dict(item, d=d), n
    return item, 0


def compare(a, b):
    report = {"equal": True, "differingKeys": [], "normalised": {}, "details": []}
    for name in sorted(set(a) | set(b)):
        x, y = a.get(name), b.get(name)
        if not (isinstance(x, list) and isinstance(y, list)):
            if x != y:
                report["differingKeys"].append(name)
                report["details"].append({"key": name, "reference": x, "actual": y})
            continue
        ix, iy = {}, {}
        dup = False
        for src, dst in ((x, ix), (y, iy)):
            for it in src:
                k = key_of(name, it)
                dup = dup or k in dst  # an identity seen twice cannot be matched: a difference
                dst[k] = it
        only_ref = sorted(set(ix) - set(iy))
        only_act = sorted(set(iy) - set(ix))
        changed, normalised = [], []
        for k in sorted(set(ix) & set(iy)):
            if ix[k] == iy[k]:
                continue
            nx, cx = normalise(name, ix[k])
            ny, cy = normalise(name, iy[k])
            if nx == ny:
                normalised.append({"item": json.loads(k), "rule": "and-left-flatten", "rewritesRef": cx, "rewritesActual": cy})
            else:
                changed.append({"item": json.loads(k), "reference": ix[k], "actual": iy[k]})
        if normalised:
            report["normalised"][name] = normalised
        if only_ref or only_act or changed or dup or len(x) != len(y):
            report["differingKeys"].append(name)
            report["details"].append({"key": name, "onlyInReference": [ix[k] for k in only_ref][:10], "onlyInActual": [iy[k] for k in only_act][:10],
                                      "changed": changed[:10], "duplicateIdentity": dup, "counts": [len(x), len(y)]})
    report["equal"] = not report["differingKeys"]
    return report


# ------------------------------------------------------------------------------------------ self-test
# The 13 forward / restored pairs observed by the 07-D.1 probe are of four shapes; one representative of each, verbatim.
PAIRS = [
    ("CHECK (((display_name IS NULL) OR (((char_length(display_name) >= 1) AND (char_length(display_name) <= 40)) AND (display_name = btrim(display_name)))))",
     "CHECK (((display_name IS NULL) OR ((char_length(display_name) >= 1) AND (char_length(display_name) <= 40) AND (display_name = btrim(display_name)))))"),
    ("CHECK ((((char_length(label) >= 1) AND (char_length(label) <= 120)) AND (label = btrim(label))))",
     "CHECK (((char_length(label) >= 1) AND (char_length(label) <= 120) AND (label = btrim(label))))"),
    ("CHECK ((((width >= 1) AND (width <= 2048)) AND ((height >= 1) AND (height <= 2048)) AND (((width)::bigint * height) <= 4194304)))",
     "CHECK (((width >= 1) AND (width <= 2048) AND ((height >= 1) AND (height <= 2048)) AND (((width)::bigint * height) <= 4194304)))"),
    ("CHECK (((note IS NULL) OR (((char_length(note) >= 1) AND (char_length(note) <= 280)) AND (note = btrim(note, ' \t\n'::text)) AND (note !~ '[\\x01-\\x08\\x0b-\\x1f\\x7f]'::text))))",
     "CHECK (((note IS NULL) OR ((char_length(note) >= 1) AND (char_length(note) <= 280) AND (note = btrim(note, ' \t\n'::text)) AND (note !~ '[\\x01-\\x08\\x0b-\\x1f\\x7f]'::text))))"),
]
# Real differences that must NOT be normalised away.
NEGATIVE = [
    ("bound changed", PAIRS[1][0], PAIRS[1][1].replace("<= 120", "<= 121")),
    ("AND became OR", PAIRS[1][0], PAIRS[1][1].replace(" AND (label = ", " OR (label = ")),
    ("operand dropped", PAIRS[1][0], "CHECK (((char_length(label) >= 1) AND (label = btrim(label))))"),
    ("operands reordered", PAIRS[1][0], "CHECK (((label = btrim(label)) AND (char_length(label) >= 1) AND (char_length(label) <= 120)))"),
    ("non-first AND flattened", "CHECK (((a > 0) AND ((b > 0) AND (b < 9))))", "CHECK (((a > 0) AND (b > 0) AND (b < 9)))"),
    ("AND inside a literal", "CHECK ((x = '(a) AND (b)'::text))", "CHECK ((x = 'a AND b'::text))"),
    ("inner AND operand not parenthesised (not the deparse shape)", "CHECK (((a > 0 AND b > 0) AND (c > 0)))", "CHECK ((a > 0 AND b > 0 AND (c > 0)))"),
    ("OR left-nesting (not observed, not allowed)", "CHECK ((((a > 0) OR (b > 0)) OR (c > 0)))", "CHECK (((a > 0) OR (b > 0) OR (c > 0)))"),
]


def selftest():
    bad = []
    for f, r in PAIRS:
        if f == r or norm_check(f)[0] != norm_check(r)[0] or norm_check(f)[1] < 1:
            bad.append({"pair_not_normalised": f})
    for why, f, r in NEGATIVE:
        if norm_check(f)[0] == norm_check(r)[0]:
            bad.append({"negative_normalised": why})
    # A non-CHECK field with the same shape is never rewritten (index / policy / view text are exact).
    a = {"indexes": [{"n": "i", "t": "t", "valid": True, "d": PAIRS[1][0]}]}
    b = {"indexes": [{"n": "i", "t": "t", "valid": True, "d": PAIRS[1][1]}]}
    if compare(a, b)["equal"]:
        bad.append({"non_check_normalised": "indexes"})
    c1 = {"constraints": [{"t": "x", "ty": "", "n": "c", "k": "c", "v": True, "d": PAIRS[0][0]}]}
    c2 = {"constraints": [{"t": "x", "ty": "", "n": "c", "k": "c", "v": True, "d": PAIRS[0][1]}]}
    r = compare(c1, c2)
    if not r["equal"] or "constraints" not in r["normalised"]:
        bad.append({"check_pair_not_equal": r})
    c3 = {"constraints": [dict(c2["constraints"][0], v=False)]}
    if compare(c1, c3)["equal"]:
        bad.append({"validated_flag_ignored": True})
    print(json.dumps({"ok": not bad, "pairs": len(PAIRS), "negatives": len(NEGATIVE), "problems": bad, "allowList": ALLOW_LIST}))
    return 0 if not bad else 1


def main(argv):
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "counts" and len(argv) == 3:
        d = json.load(open(argv[2]))
        print(json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in d.items()}))
        return 0
    if cmd == "equal" and len(argv) == 4:
        a, b = (json.load(open(p)) for p in argv[2:4])
        r = compare(a, b)
        for d in r["details"]:
            print(json.dumps(d, sort_keys=True)[:4000])
        n = {k: len(v) for k, v in r["normalised"].items()}
        print(json.dumps({"equal": r["equal"], "differingKeys": r["differingKeys"], "normalisedCounts": n,
                          "normalisedItems": {k: [x["item"] for x in v] for k, v in r["normalised"].items()},
                          "catalogVersion": [a.get("version"), b.get("version")]}))
        return 0 if r["equal"] else 1
    if cmd == "selftest":
        return selftest()
    sys.stderr.write(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
