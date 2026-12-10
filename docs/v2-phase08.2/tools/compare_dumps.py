#!/usr/bin/env python3
"""Compare two request dumps (tools/audio-prep/probe/request_dump.py) item by item: p08.1 code vs current code.

    python3 -I compare_dumps.py <old dump.jsonl> <new dump.jsonl> <out summary.json>

A request = the speech segments' phoneme strings + the pause plan of an item. Every changed item is attributed to
the rules that appear / disappear in its rulesApplied. Prints and writes: items, errors, requests changed, changed in
the 07-D set and in the 07-D.1 candidates, changes per rule signature, new words per rule.
"""
from collections import Counter, defaultdict
import json
import sys


def load(p):
    rows = [json.loads(l) for l in open(p, encoding="utf-8") if l.strip()]
    return rows[0], {x["id"]: x for x in rows[1:]}


def main(old, new, out):
    va, a = load(old)
    vb, b = load(new)
    if set(a) != set(b):
        sys.exit("the two dumps do not cover the same items")
    diff = [i for i in a if a[i]["request"] != b[i]["request"]]
    cause, words, per = Counter(), defaultdict(Counter), []
    for i in diff:
        ra = {tuple(r) for r in a[i]["rules"] or []}
        rb = {tuple(r) for r in b[i]["rules"] or []}
        sig = tuple(sorted({r[0] for r in rb - ra} | {"-" + r[0] for r in ra - rb}))
        cause[sig] += 1
        for r in rb - ra:
            words[r[0]][r[1].lower()] += 1
        per.append({"id": i, "in07d": b[i]["in07d"], "in07d1": b[i]["in07d1"], "signature": list(sig)})
    doc = {"old": {"dump": old, "versions": va["versions"]}, "new": {"dump": new, "versions": vb["versions"]},
           "items": len(a), "errorsOld": sum(1 for x in a.values() if x["error"]),
           "errorsNew": sum(1 for x in b.values() if x["error"]), "requestsChanged": len(diff),
           "changedIn07dSet": sum(b[i]["in07d"] for i in diff), "changedIn07d1Candidates": sum(b[i]["in07d1"] for i in diff),
           "bySignature": [[n, list(k)] for k, n in cause.most_common()],
           "newWordsByRule": {k: dict(v.most_common()) for k, v in words.items()}, "changed": per}
    json.dump(doc, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps({k: doc[k] for k in ("items", "errorsOld", "errorsNew", "requestsChanged", "changedIn07dSet",
                                          "changedIn07d1Candidates", "bySignature")}, ensure_ascii=False))


if __name__ == "__main__":
    main(*sys.argv[1:4])
