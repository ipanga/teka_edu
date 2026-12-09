#!/usr/bin/env python3
"""LOCAL DRY RUN ONLY (Phase 07-D.1 content): a NEW media root = the September root + the candidate media.

    python3 -I append-media-root.py --base ROOT --render <render-manifest.json> --render-dir <dir of it>
                                    --phase05b <content/v2/phase05b/generated> --images <id@v,...> --out NEW_DIR

Append-only (rules O-3 / MH-2), extends docs/v2-phase07c/content/tools/append-media-version.py to new picture ids:
  * the base root is only read, and every base file is re-hashed against its manifest;
  * every added entry is an id@version ABSENT from the base; a new version of an existing id must be above every base
    version of it; the bytes must hash to the recorded sha256;
  * audio: the 07-D.1 candidate renders (render-manifest.json); pictures: Phase 05-B generated pictures, reused with
    their recorded id@version and bytes;
  * the new manifest is the base assets unchanged and in order, then the added entries. Files are copied into NEW_DIR,
    which must not exist. Nothing is approved, published or listened to.
"""
import argparse, hashlib, json, shutil, sys
from pathlib import Path

EXT = {"audio/wav": "wav", "audio/mpeg": "mp3", "image/webp": "webp", "image/png": "png"}
FIELDS = ("mediaId", "version", "kind", "mime", "sha256", "bytes", "widthPx", "heightPx", "altFr", "releaseEligibility",
          "transcriptFr", "durationMs")


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    for k in ("--base", "--render", "--render-dir", "--phase05b", "--images", "--out"):
        ap.add_argument(k, required=True)
    a = ap.parse_args()
    base, out = Path(a.base), Path(a.out)
    if out.exists():
        sys.exit("--out exists")
    man = json.loads((base / "manifest.json").read_text(encoding="utf-8"))
    assets = man["assets"]
    have = {(x["mediaId"], x["version"]) for x in assets}
    for x in assets:
        if sha(base / ("%s.%s" % (x["sha256"], EXT[x["mime"]]))) != x["sha256"]:
            sys.exit("base file altered: %s@%s" % (x["mediaId"], x["version"]))
    new = []
    for r in json.loads(Path(a.render).read_text(encoding="utf-8"))["files"]:
        mid, ver = r["mediaRef"].rsplit("@", 1)
        e = {"mediaId": mid, "version": int(ver), "kind": "audio", "mime": "audio/wav", "sha256": r["sha256"],
             "bytes": r["bytes"], "releaseEligibility": "isolated_evaluation_only", "transcriptFr": r["transcriptFr"],
             "durationMs": r["durationMs"]}
        new.append((e, Path(a.render_dir) / r["file"]))
    gen = {"%s@%s" % (x["mediaId"], x["version"]): x for x in
           json.loads((Path(a.phase05b) / "manifest.json").read_text(encoding="utf-8"))}
    for ref in [s for s in a.images.split(",") if s]:
        g = gen[ref]
        new.append(({k: g[k] for k in FIELDS if k in g}, Path(a.phase05b) / ("%s.%s" % (g["sha256"], EXT[g["mime"]]))))
    for e, f in new:
        k = (e["mediaId"], e["version"])
        if k in have:
            sys.exit("O-3: %s@%s already in the base root" % k)
        lower = [v for (m, v) in have if m == e["mediaId"]]
        if lower and max(lower) >= e["version"]:
            sys.exit("not above the base versions: %s@%s" % k)
        if sha(f) != e["sha256"] or f.stat().st_size != e["bytes"]:
            sys.exit("bytes differ: %s@%s" % k)
        have.add(k)
    tmp = Path(str(out) + ".partial")
    tmp.mkdir()
    for x in assets:
        name = "%s.%s" % (x["sha256"], EXT[x["mime"]])
        if not (tmp / name).exists():
            shutil.copy2(base / name, tmp / name)
    for e, f in new:
        name = "%s.%s" % (e["sha256"], EXT[e["mime"]])
        if not (tmp / name).exists():
            shutil.copy2(f, tmp / name)
    doc = dict(man)
    doc["assets"] = assets + [e for e, _ in new]
    (tmp / "manifest.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    tmp.rename(out)
    print(json.dumps({"base": str(base), "baseManifestSha256": sha(base / "manifest.json"), "out": str(out),
                      "manifestSha256": sha(out / "manifest.json"), "added": ["%s@%s" % (e["mediaId"], e["version"]) for e, _ in new]}))


if __name__ == "__main__":
    main()
