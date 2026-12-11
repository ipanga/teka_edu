#!/usr/bin/env python3
"""Phase 09-A app stream: compares the editions the browser rig made visible for 2026-09-01..11 with the audio
stream's pilot manifest (intended lesson per slot). Per slot: lesson key, edition number, and French text
strings (titleFr / promptFr / labelFr / textFr ...) of the source file (every published French string must appear in the intended source file).
usage: compare-manifest.py <visible-window.json> <pilot-manifest.json> <out.json>"""
import json
import sys

vis_path, man_path, out_path = sys.argv[1:4]
visible = json.load(open(vis_path))
manifest = json.load(open(man_path))


def fr_strings(node, acc):
    if isinstance(node, dict):
        for k, v in node.items():
            if isinstance(v, str) and k.endswith("Fr") and v.strip():
                acc.add(v.strip())
            else:
                fr_strings(v, acc)
    elif isinstance(node, list):
        for x in node:
            fr_strings(x, acc)
    return acc


rows, ok = [], 0
for s in manifest["slots"]:
    i = s["intended"]
    v = next((x for x in visible if x["date"] == s["date"] and x["grade"] == s["grade"]), None)
    row = {"slot": s["slot"], "intendedKey": s["lessonKey"], "intendedEdition": i.get("edition"), "source": i["source"]}
    if v is None:
        row["result"] = "missing"
    else:
        src = fr_strings(json.load(open(i["file"])), set())
        pub = fr_strings(v["content"], set())
        row.update(publishedKey=v["key"], publishedVersion=v["version"], publishedSha256=v["sha"],
                   frStringsSource=len(src), frStringsPublished=len(pub), frOnlyInSource=len(src - pub), frOnlyInPublished=len(pub - src))
        # Source files also carry authoring-only French text (adult notes, media descriptions): every published string
        # must come from the intended source; the source may hold more.
        same = v["key"] == s["lessonKey"] and v["version"] == i.get("edition") and not (pub - src)
        row["result"] = "match" if same else "differs"
        ok += same
    rows.append(row)
json.dump({"slots": len(rows), "match": ok, "rows": rows}, open(out_path, "w"), indent=1, ensure_ascii=False)
print(f"slots={len(rows)} match={ok}")
for r in rows:
    if r["result"] != "match":
        print(json.dumps(r, ensure_ascii=False))
