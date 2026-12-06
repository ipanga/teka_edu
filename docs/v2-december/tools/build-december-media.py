#!/usr/bin/env python3
"""LOCAL FIXTURE ONLY: assemble the December 2026 media root (manifest.json + digest-named files).

    python3 -B docs/v2-december/tools/build-december-media.py --library DIR --local DIR --generated DIR \
        --audio DIR --out NEW_DIR

--library    an existing media root (manifest.json, either teka-v2-pilot-media/1 or a plain asset list, + <sha256>.webp);
             repeat for several roots (e.g. the 05-B fixture root and content/v2/phase05b/generated)
--local      output of make-local-art.py (local-art.json + <mediaId>.webp)
--generated  output of import-generated-art.py (generated-art.json + <mediaId>.webp)
--audio      synth-december.py output directory (december-audio.json + <sha256>.wav)

The manifest holds exactly the (mediaId, version) pairs the 66 December candidates request, each with the alt text
or transcript the lesson uses, its bytes re-hashed here. Every request must resolve; anything else stops the tool.
All entries are `isolated_evaluation_only`. Nothing is approved, published or sent anywhere.
"""
import argparse
import hashlib
import json
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
ELIG = "isolated_evaluation_only"


def digest(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def webp_size(p):
    from PIL import Image
    with Image.open(p) as im:
        return im.size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--library", required=True, action="append")
    for k in ("local", "generated", "audio", "out"):
        ap.add_argument("--" + k, required=True)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=False, exist_ok=False)

    by_ref = {}
    for root in a.library:
        lib = json.loads((Path(root) / "manifest.json").read_text(encoding="utf-8"))
        for x in lib if isinstance(lib, list) else lib["assets"]:
            if x["kind"] == "illustration":
                key = (x["mediaId"], x["version"])
                if key in by_ref and by_ref[key][0]["sha256"] != x["sha256"]:
                    raise SystemExit("library roots disagree on %s@%s" % key)
                by_ref.setdefault(key, (x, Path(root)))
    new_art = {}
    for name, d in (("local-art.json", a.local), ("generated-art.json", a.generated)):
        data = json.loads((Path(d) / name).read_text(encoding="utf-8"))
        for r in data if isinstance(data, list) else data["records"]:
            new_art[(r["mediaId"], r["version"])] = Path(d) / (r["mediaId"] + ".webp")
    audio = {}
    for r in json.loads((Path(a.audio) / "december-audio.json").read_text(encoding="utf-8")):
        audio[(r["mediaId"], r["version"])] = r

    assets, files = {}, {}
    for f in sorted((ROOT / "content/v2/december").glob("*/*.json")):
        cand = json.loads(f.read_text(encoding="utf-8"))
        for r in cand["media"]["requests"]:
            key = (r["mediaId"], r["version"])
            if r["kind"] == "audio":
                rec = audio.get(key)
                if rec is None or rec["transcriptFr"] != r["transcriptFr"]:
                    raise SystemExit("%s: audio %s@%s missing or transcript differs" % (f, *key))
                src = Path(a.audio) / (rec["sha256"] + ".wav")
                entry = {k: rec[k] for k in ("mediaId", "version", "kind", "mime", "sha256", "bytes", "releaseEligibility", "transcriptFr", "durationMs")}
            elif key in new_art:
                src = new_art[key]
                w, h = webp_size(src)
                entry = {"mediaId": key[0], "version": key[1], "kind": "illustration", "mime": "image/webp", "sha256": digest(src),
                         "bytes": src.stat().st_size, "widthPx": w, "heightPx": h, "altFr": r["altFr"], "releaseEligibility": ELIG}
            elif key in by_ref:
                x, root = by_ref[key]
                if x["altFr"] != r["altFr"]:
                    raise SystemExit("%s: library %s@%s differs" % (f, *key))
                src = root / (x["sha256"] + ".webp")
                entry = {k: x[k] for k in ("mediaId", "version", "kind", "mime", "sha256", "bytes", "widthPx", "heightPx", "altFr")}
                entry["releaseEligibility"] = ELIG
            else:
                raise SystemExit("%s: %s@%s resolves nowhere" % (f, *key))
            if digest(src) != entry["sha256"] or src.stat().st_size != entry["bytes"]:
                raise SystemExit("%s: bytes do not match for %s@%s" % (f, *key))
            if entry["releaseEligibility"] != ELIG:
                raise SystemExit("%s: eligibility for %s@%s" % (f, *key))
            prev = assets.get(key)
            if prev is not None and prev != entry:
                raise SystemExit("%s: two definitions of %s@%s" % (f, *key))
            assets[key] = entry
            files[entry["sha256"]] = (src, "wav" if entry["mime"] == "audio/wav" else "webp")
    for sha, (src, ext) in files.items():
        dst = out / ("%s.%s" % (sha, ext))
        try:
            os.link(src, dst)
        except OSError:
            shutil.copyfile(src, dst)
    manifest = {"schema": "teka-v2-pilot-media/1", "assets": [assets[k] for k in sorted(assets)]}
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    kinds = {}
    for e in manifest["assets"]:
        kinds[e["kind"]] = kinds.get(e["kind"], 0) + 1
    print("manifest: %d assets %s, %d files, %d bytes manifest" % (len(assets), kinds, len(files), (out / "manifest.json").stat().st_size))


if __name__ == "__main__":
    main()
