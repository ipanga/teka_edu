#!/usr/bin/env python3
"""Phase 07-A voice comparison, step 3 (host, standard library only; python3 -I).

Builds the blind listening page from WS/variants.json and WS/matched/*.wav:
  SITE/index.html, SITE/style.css, SITE/app.js (copied from tools/site/), SITE/data.js (texts + anonymous samples),
  SITE/audio/<sampleId>.wav (loudness-matched copies, anonymous names),
  KEY/reveal-key.json (seed, per-utterance order, sampleId -> variant): OUTSIDE the site directory, never loaded.

    python3 -I docs/v2-phase07a/tools/build-site.py --ws WS --site SITE --key KEY_DIR [--seed N]

Order: per utterance, random.Random("<seed>:<uid>").shuffle(["A","B","C"]); sample ids are random 12-hex tokens
from the same generator, so neither file names nor order reveal the variant. The page shows "Version 1/2/3".
"""
import argparse
import hashlib
import json
import random
import shutil
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
DEFAULT_SEED = 70_2026_1208


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ws", required=True)
    ap.add_argument("--site", required=True)
    ap.add_argument("--key", required=True)
    ap.add_argument("--seed", type=int, default=DEFAULT_SEED)
    a = ap.parse_args()
    ws, site, keyd = Path(a.ws), Path(a.site), Path(a.key)
    if site.resolve() in keyd.resolve().parents or keyd.resolve() == site.resolve():
        raise SystemExit("the key directory must be outside the site directory")
    variants = json.loads((ws / "variants.json").read_text(encoding="utf-8"))
    resolved = {u["id"]: u for u in json.loads((ws / "utterances.resolved.json").read_text(encoding="utf-8"))}
    if site.exists():
        shutil.rmtree(site)
    (site / "audio").mkdir(parents=True)
    keyd.mkdir(parents=True, exist_ok=True)
    items, key = [], []
    for rec in variants["records"]:
        uid = rec["id"]
        rnd = random.Random("%d:%s" % (a.seed, uid))
        order = ["A", "B", "C"]
        rnd.shuffle(order)
        samples, kitems = [], []
        for pos, v in enumerate(order, 1):
            sid = "%012x" % rnd.getrandbits(48)
            src = ws / "matched" / ("%s-%s.wav" % (uid, v))
            data = src.read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            assert digest == rec["matched"][v]["sha256"], src
            (site / "audio" / (sid + ".wav")).write_bytes(data)
            samples.append({"label": "Version %d" % pos, "sampleId": sid, "src": "audio/%s.wav" % sid,
                            "sha256": digest})
            kitems.append({"label": "Version %d" % pos, "sampleId": sid, "variant": v, "sha256": digest,
                           "lessonSha256": rec["raw"]["A"]["sha256"] if v == "A" else None})
        u = resolved[uid]
        items.append({"id": uid, "textFr": rec["transcriptFr"], "grade": u["grade"], "lessonId": u["lessonId"],
                      "mediaRef": u["mediaRef"], "date": u["date"], "samples": samples})
        key.append({"id": uid, "order": order, "samples": kitems})
    data = {"schema": "teka-v2-voice-comparison-page/1", "build": None, "items": items}
    body = json.dumps(data, ensure_ascii=False, indent=1)
    data["build"] = hashlib.sha256(body.encode("utf-8")).hexdigest()[:16]
    (site / "data.js").write_text("window.VOICE_COMPARISON = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n",
                                  encoding="utf-8")
    for n in ("index.html", "style.css", "app.js"):
        shutil.copyfile(TOOLS / "site" / n, site / n)
    (keyd / "reveal-key.json").write_text(json.dumps({
        "schema": "teka-v2-voice-comparison-key/1", "seed": a.seed, "pageBuild": data["build"],
        "method": "random.Random('<seed>:<uid>').shuffle(['A','B','C']); sampleId = 48 random bits of the same generator",
        "variants": {k: {kk: vv for kk, vv in v.items() if kk != "settings"} for k, v in variants["variants"].items()},
        "items": key}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    sums = []
    for p in sorted(site.rglob("*")):
        if p.is_file():
            sums.append("%s  %s" % (hashlib.sha256(p.read_bytes()).hexdigest(), p.relative_to(site)))
    (keyd / "SITE-SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    print("page build %s: %d utterances, %d samples; key in %s" % (data["build"], len(items), 3 * len(items), keyd))


if __name__ == "__main__":
    main()
