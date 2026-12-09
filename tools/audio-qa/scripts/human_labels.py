"""Host side: owner listening exports (07-B, 07-B.1, 07-C) -> human-labelled benchmark (by exact sha256).

    python3 scripts/human_labels.py <out-dir>

Each decided file becomes one row: label human_accepted (correct/accepter) or human_rejected (a_corriger/refuser/
a_regenerer), the owner's comment verbatim, the text and grade from the file's own provenance (or the 07-B item text),
the track (narration / phoneme / real_sound) and the audio path found by hashing the phase packages (read only).
The split (calibration / held-out) is by ITEM id with random.Random(20261210), fixed before any tuning.
"""
from hashlib import sha256
import glob
import json
import os
import random
import sys

EV = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence"
EXPORTS = ["phase07b1/owner-input/teka-ecoute-07b-0a0b38e2f19c54d2-2026-12-08T12-47-28-595Z.json",
           "phase07c/owner-input/teka-ecoute-07b1-5cff2886253c34ff-2026-12-08T16-01-15-980Z.json",
           "phase07d/owner-input/teka-ecoute-07c-bdbc77962ed955c3-2026-12-09T06-21-25-608Z.json"]
PACKAGES = ["phase07b-audio", "phase07b1/audio", "phase07c/audio", "phase07d/audio", "phase07d1/audio"]
POS = {"correct", "accepter"}
SEED = 20261210


def main(out):
    os.makedirs(out, exist_ok=True)
    prov = {}
    for pk in PACKAGES:
        for f in glob.glob(os.path.join(EV, pk, "**/provenance/*.json"), recursive=True):
            try:
                d = json.load(open(f, encoding="utf-8"))
            except ValueError:
                continue
            if "output" in d:
                prov[d["output"]["sha256"]] = d
    files = {}
    for pk in PACKAGES + ["voice-comparison-07a"]:
        for f in glob.glob(os.path.join(EV, pk, "**/*.wav"), recursive=True):
            if os.path.getsize(f) < 50_000_000:
                h = sha256(open(f, "rb").read()).hexdigest()
                files.setdefault(h, f)
    rows, texts = [], {}
    for ex in EXPORTS:
        d = json.load(open(os.path.join(EV, ex), encoding="utf-8"))
        exsha = sha256(open(os.path.join(EV, ex), "rb").read()).hexdigest()
        samples = []
        for it in d.get("items", []):
            if it.get("textFr"):
                texts[it["itemId"]] = it["textFr"]
            for s in it.get("samples", []):
                samples.append(dict(s, itemId=it["itemId"]))
        samples += d.get("files", [])
        for s in samples:
            if not s.get("decision"):
                continue
            p = prov.get(s["sha256"])
            text = p["input"]["displayText"] if p else texts.get(s["itemId"])
            grade = p["input"]["grade"] if p else None
            sid = s["sampleId"]
            track = ("real_sound" if s.get("role") == "real" or sid.startswith("H-CARD") else
                     "phoneme" if sid.startswith("G-") or "-dsp" in sid or (p and p["plan"]["needsRecording"]) else
                     "narration")
            rows.append({"id": "%s@%s" % (sid, exsha[:8]), "itemId": s["itemId"], "sampleId": sid,
                         "sha256": s["sha256"], "file": files.get(s["sha256"]), "text": text, "grade": grade,
                         "decision": s["decision"], "label": "human_accepted" if s["decision"] in POS else "human_rejected",
                         "comment": s.get("comment", ""), "export": ex, "exportSha256": exsha,
                         "listener": d.get("listener"), "role": d.get("role"), "track": track,
                         "plannedPlan": p["plan"]["planSha256"] if p else None})
    items = sorted({r["itemId"] for r in rows})
    rng = random.Random(SEED)
    rng.shuffle(items)
    cal = set(items[: len(items) // 2])
    for r in rows:
        r["split"] = "calibration" if r["itemId"] in cal else "heldout"
    with open(os.path.join(out, "labels.jsonl"), "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    split = {"seed": SEED, "method": "item-id shuffle 50/50", "calibrationItems": sorted(cal),
             "heldoutItems": sorted(set(items) - cal)}
    split["splitSha256"] = sha256(json.dumps(split, sort_keys=True).encode()).hexdigest()
    json.dump(split, open(os.path.join(out, "split.json"), "w"), indent=1)
    from collections import Counter
    print(Counter((r["track"], r["label"], r["split"]) for r in rows), "missing files:",
          [r["sampleId"] for r in rows if not r["file"]])


if __name__ == "__main__":
    main(sys.argv[1])
