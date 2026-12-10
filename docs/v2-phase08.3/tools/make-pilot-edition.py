#!/usr/bin/env python3
"""Phase 08.3 release stream: candidate source of edition N of the 2026-09-03 GS baseline (gs-les-coquillages-d-oka).

    python3 -I make-pilot-edition.py --base <content/v2/pilot/gs-les-coquillages-d-oka-edition-2.json>
        --replace MEDIA_ID@FROM=TO [...] --out <new file>

Copies the edition-2 source byte for byte and moves ONLY the named audio refs ({"mediaId": X, "version": FROM}) to
version TO. Text, answers, illustrations and every other ref are unchanged (checked: the parsed documents differ only
in those version numbers). Default use: the four 08.2 regeneration candidates COMPARE-1-POS, COMPARE-2-RETRY,
COMPARE-3-INTRO, COMPARE-3-POS @1 -> @2 (built_unapproved, unheard). With the speech stream's adoption.json, rerun
with the adopted versions instead. Never writes into content/: the source reaches the builder only through a local
dry-run commit object (07-D.1 convention).
"""
import argparse, json, os, re, sys


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--base", required=True)
    p.add_argument("--replace", action="append", required=True)
    p.add_argument("--out", required=True)
    a = p.parse_args()
    if os.path.exists(a.out):
        sys.exit("out exists")
    text = open(a.base, encoding="utf-8").read()
    changes = {}
    for r in a.replace:
        m = re.fullmatch(r"([A-Za-z0-9._:-]+)@(\d+)=(\d+)", r)
        if not m or int(m.group(3)) <= int(m.group(2)):
            sys.exit("bad --replace %s" % r)
        changes[m.group(1)] = (int(m.group(2)), int(m.group(3)))
    for mid, (old, new) in changes.items():
        pat = re.compile(r'("mediaId": "%s",\s*"version": )%d\b' % (re.escape(mid), old))
        text, n = pat.subn(lambda m: m.group(1) + str(new), text)
        if n < 1:
            sys.exit("%s@%d not found" % (mid, old))
    before, after = json.load(open(a.base, encoding="utf-8")), json.loads(text)

    def strip(o):
        if isinstance(o, dict):
            return {k: (None if k == "version" and o.get("mediaId") in changes else strip(v)) for k, v in o.items()}
        if isinstance(o, list):
            return [strip(v) for v in o]
        return o
    if strip(before) != strip(after):
        sys.exit("unexpected difference")
    with open(a.out, "x", encoding="utf-8") as f:
        f.write(text)
    print(json.dumps({"out": a.out, "changes": {k: "%d->%d" % v for k, v in changes.items()}}))


if __name__ == "__main__":
    main()
