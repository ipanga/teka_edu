#!/usr/bin/env python3
"""LOCAL ONLY (Phase 08.3 release stream; derived from docs/v2-phase08/audioqa/tools/append-media-root.py): a NEW
month media root = <base> + the bound candidate narrations, with base files HARD-LINKED (same volume, no copy) and the
TD-52 / review-M1 guards: an added id@version must not be in scripts/v2/release-candidate/legacy-ambiguous-refs.json nor
in historical-ambiguous-refs.json (an added version must be new everywhere, not only in this base).

    python3 -I append-media-root-linked.py <base root> <new dir> <media-add.json> [<media-add.json> ...]

Same append-only rules as docs/v2-phase07d1/content/tools/append-media-root.py (O-3 / MH-2): the base is only read
and every base file is re-hashed against its manifest; each added id@version must be ABSENT from the base and above
every base version of that id; bytes must hash to the recorded sha256; base assets kept unchanged and in order, then
the added entries (releaseEligibility isolated_evaluation_only). <new dir> must not exist. Nothing is published.

Review #6 MINOR-4: a hard link shares its inode, so the derived root and the reviewed evidence are the SAME files.
Before the root is renamed into place, every file in it, linked media and manifest alike, is made read-only (chmod
a-w). The mode belongs to the inode, so the evidence originals become read-only too. That is intended: they are
evidence, and no tool may rewrite them through either name. A tool that needs a writable copy must copy, never link.
"""
import hashlib, json, os, shutil, sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
GUARD = set()
for _f in ("legacy-ambiguous-refs.json", "historical-ambiguous-refs.json"):
    GUARD |= set(json.loads((REPO / "scripts/v2/release-candidate" / _f).read_text(encoding="utf-8"))["refs"])

EXT = {"audio/wav": "wav", "audio/mpeg": "mp3", "image/webp": "webp", "image/png": "png"}


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main(base, out, *adds):
    base, out = Path(base), Path(out)
    if out.exists():
        sys.exit("out exists")
    man = json.loads((base / "manifest.json").read_text(encoding="utf-8"))
    assets = man["assets"]
    have = {(x["mediaId"], x["version"]) for x in assets}
    for x in assets:
        if sha(base / ("%s.%s" % (x["sha256"], EXT[x["mime"]]))) != x["sha256"]:
            sys.exit("base file altered: %s@%s" % (x["mediaId"], x["version"]))
    new = []
    entries = [e for add in adds for e in json.loads(Path(add).read_text(encoding="utf-8"))]
    for e in entries:
        src = Path(e.pop("source"))
        k = (e["mediaId"], e["version"])
        if "%s@%s" % k in GUARD:
            sys.exit("TD-52/M1: %s@%s is an ambiguous ref; allocate a new version" % k)
        if k in have:
            sys.exit("O-3: %s@%s already in the base root" % k)
        lower = [v for (m, v) in have if m == e["mediaId"]]
        if lower and max(lower) >= e["version"]:
            sys.exit("not above the base versions: %s@%s" % k)
        if sha(src) != e["sha256"] or src.stat().st_size != e["bytes"]:
            sys.exit("bytes differ: %s@%s" % k)
        have.add(k)
        new.append((e, src))
    tmp = Path(str(out) + ".partial")
    tmp.mkdir(parents=True)
    for x in assets:
        name = "%s.%s" % (x["sha256"], EXT[x["mime"]])
        if not (tmp / name).exists():
            os.link(base / name, tmp / name)
    for e, f in new:
        name = "%s.%s" % (e["sha256"], EXT[e["mime"]])
        if not (tmp / name).exists():
            os.link(f, tmp / name)
    doc = dict(man)
    doc["assets"] = assets + [e for e, _ in new]
    (tmp / "manifest.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for p in tmp.iterdir():  # MINOR-4: shared inodes are evidence -> read-only through every name
        os.chmod(p, p.stat().st_mode & ~0o222)
    tmp.rename(out)
    print(json.dumps({"base": str(base), "baseManifestSha256": sha(base / "manifest.json"), "out": str(out),
                      "manifestSha256": sha(out / "manifest.json"), "added": len(new)}))


if __name__ == "__main__":
    main(*sys.argv[1:])
