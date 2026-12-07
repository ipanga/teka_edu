#!/usr/bin/env python3
"""Merge the October new-art fragments into content/v2/october/illustration-requests.json (batch OCT-ILLUS-01).

    python3 -I docs/v2-october/tools/merge-art-requests.py

Fragments: docs/v2-october/media/art-requests-{SHARED,PS,MS,GS}.json, each {"requests": [entry, ...]} where an entry
has the manifest fields (mediaId, version, altFr, brief, aspect, production, status) plus optional "neededBy" (slots),
which stays in the fragment. The same local id may appear in several fragments only with identical fields. Writes
the manifest sorted by mediaId. Approves nothing.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import month_cfg  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
FIELDS = ("mediaId", "version", "altFr", "brief", "aspect", "production", "status")
STYLE_REFS = ["MED2-PILOT-GARDEN@2", "MED2-PILOT-ART-OKA-WAVE@1", "MED2-P04-ART-B2-MS-GIRL-READ-MAT@1",
              "MED2-P04-ART-B3-GS-BUCKET-FILL@1", "MED2-DEC-ART-CHILD-LOOKS@1", "MED2-DEC-ART-MAP-GARDEN@1"]


def merge(M=None):
    M = M or month_cfg.MONTHS["october"]
    MEDIA = ROOT / M["docs"] / "media"
    OUT = ROOT / M["content"] / "illustration-requests.json"
    entries = {}
    for g in ("SHARED", "PS", "MS", "GS"):
        p = MEDIA / ("art-requests-%s.json" % g)
        if not p.is_file():
            continue
        for e in json.loads(p.read_text(encoding="utf-8"))["requests"]:
            core = {k: e[k] for k in FIELDS}
            prev = entries.get(core["mediaId"])
            if prev is not None and prev != core:
                raise SystemExit("%s defined twice with different fields (%s)" % (core["mediaId"], p.name))
            entries[core["mediaId"]] = core
    doc = {"schema": "teka-v2-%s-illustration-requests/1" % M["name"], "batch": M["batch"], "styleReferences": STYLE_REFS,
           "requests": [entries[k] for k in sorted(entries)]}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(doc, ensure_ascii=False, indent=2) + "\n"
    if not OUT.is_file() or OUT.read_text(encoding="utf-8") != text:
        OUT.write_text(text, encoding="utf-8")
    return len(entries)


if __name__ == "__main__":
    M, _ = month_cfg.pop_month(sys.argv[1:])
    print("merged %d %s art requests" % (merge(M), M["label"]))
