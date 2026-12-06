#!/usr/bin/env python3
"""Copy library, December and October pictures as PNG for viewing (read-only on every media root).

    python3 -B docs/v2-october/tools/show-art.py --out DIR MEDIA_ID[@VERSION] [...]

Library ids resolve through docs/v2-december/media/illustration-library.tsv (sha256) in the 05-B fixture media root,
content/v2/phase05b/generated or the December media root; DEC-ILLUS-01 ids through the December media root manifest;
OCT ids through the October evidence folders (local-art / generated-art) once rendered. Writes DIR/<mediaId>.png.
"""
import argparse
import csv
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
ROOTS = [Path("/private/tmp/teka-v2-phase05b.Wl0K8L/media"), ROOT / "content/v2/phase05b/generated",
         Path("/private/tmp/teka-v2-december.4UZ7zd/media-v2")]
OCT = Path("/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-october-2026")


def index():
    by = {}
    with open(ROOT / "docs/v2-december/media/illustration-library.tsv", encoding="utf-8") as f:
        for r in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            by[(r["mediaId"], int(r["version"]))] = (r["sha256"] + ".webp", r["altFr"])
    for x in json.loads((ROOTS[2] / "manifest.json").read_text(encoding="utf-8"))["assets"]:
        if x["kind"] == "illustration":
            by.setdefault((x["mediaId"], x["version"]), (x["sha256"] + ".webp", x["altFr"]))
    for d in ("local-art", "generated-art"):
        for p in sorted(OCT.glob(d + "*/*.webp")):
            by[(p.stem, 1)] = (str(p), "(October %s candidate)" % d)
    return by


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("ids", nargs="+")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    by = index()
    for i in a.ids:
        mid, _, v = i.partition("@")
        hit = by.get((mid, int(v))) if v else next((by[k] for k in sorted(by, key=lambda k: -k[1]) if k[0] == mid), None)
        if hit is None:
            print("not found: %s" % i)
            continue
        name, alt = hit
        src = Path(name) if name.startswith("/") else next((r / name for r in ROOTS if (r / name).is_file()), None)
        if src is None:
            print("bytes not found: %s" % i)
            continue
        dst = out / (mid + ".png")
        Image.open(src).convert("RGB").save(dst)
        print(dst, "|", alt)


if __name__ == "__main__":
    main()
