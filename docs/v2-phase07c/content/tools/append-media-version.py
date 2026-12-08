#!/usr/bin/env python3
"""LOCAL FIXTURE ONLY (Phase 07-C content): a NEW media root = an earlier root + new versions of existing clips.

    python3 -I append-media-version.py --base ROOT --records DIR/<month>-audio.json --out NEW_DIR

Append-only (rules O-3 / MH-2): the base root is only read (every base file is re-hashed against its manifest); every
record must be a NEW mediaId@version (absent from the base) whose mediaId already exists in the base at a lower version,
with bytes hashing to its sha256; the new manifest is the base manifest's assets, unchanged and in the same order, plus
the new records (provenance dropped, the manifest fields of the base entries kept). Files are copied (APFS clone where
possible) into NEW_DIR, which must not exist. Nothing is approved, published or listened to.
"""
import argparse, hashlib, json, os, shutil, sys
from pathlib import Path

FIELDS = ("mediaId", "version", "kind", "mime", "sha256", "bytes", "releaseEligibility", "transcriptFr", "durationMs")
EXT = {"audio/wav": "wav", "audio/mpeg": "mp3", "image/webp": "webp", "image/png": "png"}


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True); ap.add_argument("--records", required=True); ap.add_argument("--out", required=True)
    a = ap.parse_args()
    base, out = Path(a.base), Path(a.out)
    if out.exists():
        sys.exit("--out exists")
    man = json.loads((base / "manifest.json").read_text(encoding="utf-8"))
    assets = man["assets"]
    have = {(x["mediaId"], x["version"]): x for x in assets}
    for x in assets:
        f = base / ("%s.%s" % (x["sha256"], EXT[x["mime"]]))
        if sha(f) != x["sha256"]:
            sys.exit("base file altered: %s@%s" % (x["mediaId"], x["version"]))
    recs = json.loads(Path(a.records).read_text(encoding="utf-8"))
    src = Path(a.records).parent
    new = []
    for r in recs:
        k = (r["mediaId"], r["version"])
        if k in have:
            sys.exit("O-3: %s@%s already in the base root" % k)
        if not any(m == r["mediaId"] and v < r["version"] for (m, v) in have):
            sys.exit("not a new version of an existing clip: %s@%s" % k)
        f = src / ("%s.%s" % (r["sha256"], EXT[r["mime"]]))
        if sha(f) != r["sha256"] or f.stat().st_size != r["bytes"]:
            sys.exit("record bytes differ: %s@%s" % k)
        new.append(({k2: r[k2] for k2 in FIELDS if k2 in r}, f))
    tmp = Path(str(out) + ".partial")
    tmp.mkdir()
    for x in assets:
        name = "%s.%s" % (x["sha256"], EXT[x["mime"]])
        if not (tmp / name).exists():
            shutil.copy2(base / name, tmp / name)
    for entry, f in new:
        if not (tmp / f.name).exists():
            shutil.copy2(f, tmp / f.name)
    doc = dict(man)
    doc["assets"] = assets + [e for e, _ in new]
    (tmp / "manifest.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    os.rename(tmp, out)
    print("base %d assets + %d new -> %d; manifest %s" % (len(assets), len(new), len(doc["assets"]), sha(out / "manifest.json")))


main()
