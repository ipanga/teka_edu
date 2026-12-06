#!/usr/bin/env python3
"""Add October new-art requests to a grade fragment, then merge the manifest.

Local (deterministic) pictures, described from their id (grammar in art_grammar.py):
    python3 -I docs/v2-october/tools/add-art.py --grade PS --slot 2026-10-13/PS MED2-OCT-ART-COLL-CHICK-3 [...]
An AI picture (genuinely missing original art; id MED2-OCT-ART-<GRADE>-<NAME>):
    python3 -I docs/v2-october/tools/add-art.py --grade PS --slot 2026-10-05/PS --ai MED2-OCT-ART-PS-FACE-NOSE \
        --aspect square --alt "Le nez d’un enfant." --brief "English brief: subject, framing, what must NOT appear."
Re-adding an existing id only records the extra slot. Nothing is generated or approved here.
"""
import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import art_grammar  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
MEDIA = ROOT / "docs/v2-october/media"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--grade", required=True, choices=["SHARED", "PS", "MS", "GS"])
    ap.add_argument("--slot", action="append", default=[])
    ap.add_argument("--ai", action="store_true")
    ap.add_argument("--aspect", choices=["square", "wide"])
    ap.add_argument("--alt")
    ap.add_argument("--brief")
    ap.add_argument("ids", nargs="+")
    a = ap.parse_args()
    path = MEDIA / ("art-requests-%s.json" % a.grade)
    doc = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {"requests": []}
    have = {e["mediaId"]: e for e in doc["requests"]}
    for mid in a.ids:
        if a.ai:
            if not re.fullmatch(r"MED2-OCT-ART-(PS|MS|GS)-[A-Z0-9-]{2,30}", mid) or len(mid) > 48:
                raise SystemExit("AI ids are MED2-OCT-ART-<GRADE>-<NAME>, at most 48 characters: %s" % mid)
            if art_grammar.parse(mid) is not None:
                raise SystemExit("%s is a local-art id" % mid)
            if not (a.aspect and a.alt and a.brief):
                raise SystemExit("--ai needs --aspect, --alt and --brief")
            entry = {"mediaId": mid, "version": 1, "altFr": a.alt, "brief": a.brief, "aspect": a.aspect,
                     "production": "ai_generation", "status": "requested"}
        else:
            if len(mid) > 48:
                raise SystemExit("id longer than 48 characters: %s" % mid)
            alt, brief, aspect, production = art_grammar.describe(mid)
            entry = {"mediaId": mid, "version": 1, "altFr": alt, "brief": brief, "aspect": aspect,
                     "production": production, "status": "requested"}
        old = have.get(mid)
        if old is not None:
            core = {k: old[k] for k in entry}
            if core != entry and not a.ai:
                raise SystemExit("%s already present with other fields" % mid)
            old.update(entry)
            old["neededBy"] = sorted(set(old.get("neededBy", [])) | set(a.slot))
        else:
            entry["neededBy"] = sorted(set(a.slot))
            doc["requests"].append(entry)
            have[mid] = entry
    doc["requests"].sort(key=lambda e: e["mediaId"])
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    import importlib.util
    spec = importlib.util.spec_from_file_location("merge", Path(__file__).resolve().parent / "merge-art-requests.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    print("%s: %d entries; manifest %d requests" % (path.name, len(doc["requests"]), m.merge()))


if __name__ == "__main__":
    main()
