#!/usr/bin/env python3
"""LOCAL FIXTURE ONLY: assemble the October 2026 media root (adapted from docs/v2-december/tools/build-december-media.py) (manifest.json + digest-named files).

    python3 -B docs/v2-october/tools/build-october-media.py --library DIR --local DIR --generated DIR \
        --audio DIR --out NEW_DIR [--allow-missing]

--library    an existing media root (manifest.json, either teka-v2-pilot-media/1 or a plain asset list, + <sha256>.webp);
             repeat for several roots (e.g. the 05-B fixture root and content/v2/phase05b/generated)
--local      output of make-local-art.py (local-art.json + <mediaId>.webp)
--generated  output of import-generated-art.py (generated-art.json + <mediaId>.webp)
--audio      synth-october.py output directory (october-audio.json + <sha256>.wav)
--prior-root  an EARLIER media root of the same month (repeatable; e.g. media-root-v1 … v3). Rule O-3: a mediaId@version
             already in a prior root must keep exactly the same bytes (sha256); new bytes need a new version
             (docs/<month>/media/media-versions.json, then fill-media.py). Any mismatch stops the tool and writes nothing.
--carry-root  an earlier root of the same month whose entries are KEPT in the new manifest although no lesson requests
             them any more (repeatable): old editions that still pin them stay playable when the server switches to the
             new root. A carried mediaId@version must have the same bytes as any entry of the new manifest (rule O-3);
             different ids may share bytes. Bytes are re-hashed.
--allow-missing  list (never fake) requests that resolve nowhere yet — AI pictures waiting for generation — in
             NEW_DIR/missing.json instead of stopping; those lessons stay WAITING_FOR_ILLUSTRATIONS

The manifest holds exactly the (mediaId, version) pairs the 66 October candidates request (December art is reused
from the December media root given as --library), each with the alt text
or transcript the lesson uses, its bytes re-hashed here. Every request must resolve; anything else stops the tool.
All entries are `isolated_evaluation_only`. Nothing is approved, published or sent anywhere.
"""
import argparse
import hashlib
import json
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import month_cfg  # noqa: E402
ELIG = "isolated_evaluation_only"


def digest(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def webp_size(p):
    from PIL import Image
    with Image.open(p) as im:
        return im.size


def o3_conflicts(assets, prior_roots):
    """Rule O-3: every (mediaId, version) of the new manifest that a prior root also holds must have the same sha256.
    Returns "<id>@<v>: <root name> <old sha12> -> <new sha12>" lines, sorted; [] when the rule holds."""
    out = []
    for root in prior_roots:
        f = Path(root) / "manifest.json"
        if not f.is_file():
            raise SystemExit("--prior-root %s has no manifest.json" % root)
        doc = json.loads(f.read_text(encoding="utf-8"))
        for x in doc if isinstance(doc, list) else doc["assets"]:
            key = (x["mediaId"], x["version"])
            new = assets.get(key)
            if new is not None and new["sha256"] != x["sha256"]:
                out.append("%s@%s: %s %s -> %s" % (key[0], key[1], Path(root).name, x["sha256"][:12], new["sha256"][:12]))
    return sorted(out)


def main():
    M, argv = month_cfg.pop_month(sys.argv[1:])
    ap = argparse.ArgumentParser()
    ap.add_argument("--library", required=True, action="append")
    # extra local-art dirs (local-art.json + <mediaId>.webp) holding earlier months' local candidates, e.g. December r3
    ap.add_argument("--extra-local", action="append", default=[])
    ap.add_argument("--allow-missing", action="store_true")
    ap.add_argument("--prior-root", action="append", default=[])
    ap.add_argument("--carry-root", action="append", default=[])
    for k in ("local", "generated", "audio", "out"):
        ap.add_argument("--" + k, required=True)
    a = ap.parse_args(argv)
    # Receipt of the exact invocation (review 06-C V-4): the log of a build starts with its arguments.
    print("args: --month %s %s" % (M["name"], " ".join(argv)), flush=True)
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
    for name, d in [("local-art.json", a.local), ("generated-art.json", a.generated)] + [("local-art.json", x) for x in a.extra_local]:
        extra = d in a.extra_local
        data = json.loads((Path(d) / name).read_text(encoding="utf-8"))
        for r in data if isinstance(data, list) else data["records"]:
            key = (r["mediaId"], r["version"])
            if extra and (key in by_ref or key in new_art):
                continue  # an extra dir only fills gaps; library roots and this month's art win
            new_art[key] = Path(d) / (r["mediaId"] + ".webp")
    audio = {}
    for r in json.loads((Path(a.audio) / ("%s-audio.json" % M["name"])).read_text(encoding="utf-8")):
        audio[(r["mediaId"], r["version"])] = r

    assets, files, missing = {}, {}, {}
    for f in sorted((ROOT / M["content"]).glob("*/*.json")):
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
                if not a.allow_missing:
                    raise SystemExit("%s: %s@%s resolves nowhere" % (f, *key))
                missing.setdefault("%s@%s" % key, {"kind": r["kind"], "usedBy": []})["usedBy"].append(f.parent.name + "/" + f.stem)
                continue
            if digest(src) != entry["sha256"] or src.stat().st_size != entry["bytes"]:
                raise SystemExit("%s: bytes do not match for %s@%s" % (f, *key))
            if entry["releaseEligibility"] != ELIG:
                raise SystemExit("%s: eligibility for %s@%s" % (f, *key))
            prev = assets.get(key)
            if prev is not None and prev != entry:
                raise SystemExit("%s: two definitions of %s@%s" % (f, *key))
            assets[key] = entry
            files[entry["sha256"]] = (src, "wav" if entry["mime"] == "audio/wav" else "webp")
    carried = 0
    for root in a.carry_root:
        doc = json.loads((Path(root) / "manifest.json").read_text(encoding="utf-8"))
        for x in doc if isinstance(doc, list) else doc["assets"]:
            key = (x["mediaId"], x["version"])
            prev = assets.get(key)
            if prev is not None:
                if prev["sha256"] != x["sha256"]:
                    out.rmdir()
                    raise SystemExit("rule O-3: carried %s@%s from %s has other bytes than the new manifest" % (key[0], key[1], Path(root).name))
                continue
            src = Path(root) / ("%s.%s" % (x["sha256"], "wav" if x["mime"] == "audio/wav" else "webp"))
            if digest(src) != x["sha256"] or src.stat().st_size != x["bytes"] or x["releaseEligibility"] != ELIG:
                out.rmdir()
                raise SystemExit("carried %s@%s: bytes or eligibility do not match" % key)
            assets[key] = dict(x)
            files.setdefault(x["sha256"], (src, "wav" if x["mime"] == "audio/wav" else "webp"))
            carried += 1
    conflicts = o3_conflicts(assets, a.prior_root)
    if conflicts:
        out.rmdir()
        raise SystemExit("rule O-3: %d mediaId@version would change bytes against a prior root (give each a new version in media-versions.json):\n  %s"
                         % (len(conflicts), "\n  ".join(conflicts)))
    for sha, (src, ext) in files.items():
        dst = out / ("%s.%s" % (sha, ext))
        try:
            os.link(src, dst)
        except OSError:
            shutil.copyfile(src, dst)
    manifest = {"schema": "teka-v2-pilot-media/1", "assets": [assets[k] for k in sorted(assets)]}
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (out / "missing.json").write_text(json.dumps(missing, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    kinds = {}
    for e in manifest["assets"]:
        kinds[e["kind"]] = kinds.get(e["kind"], 0) + 1
    print("manifest: %d assets %s, %d files, %d bytes manifest; missing %d; carried %d; prior roots checked %d (O-3 conflicts 0)"
          % (len(assets), kinds, len(files), (out / "manifest.json").stat().st_size, len(missing), carried, len(a.prior_root)))


if __name__ == "__main__":
    main()
