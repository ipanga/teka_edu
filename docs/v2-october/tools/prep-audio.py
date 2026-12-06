#!/usr/bin/env python3
"""Prepare the October Piper workspace: requests.json from the 66 October candidates, and reuse.json + out/<sha>.wav
for December clips with the SAME transcript, voice and length scale (synth-october.py reuses only those).

    python3 -I docs/v2-october/tools/prep-audio.py --ws WORKSPACE --reuse-records DEC_RECORDS_JSON --reuse-dir DEC_WAV_DIR

WORKSPACE must already hold voice.onnx, voice.onnx.json and py/ (the pinned Piper environment, copied from the
December workspace). Reused WAVs are copied byte-for-byte and re-hashed. Writes nothing else; synthesizes nothing.
"""
import argparse
import hashlib
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
VOICE = "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ws", required=True)
    ap.add_argument("--reuse-records", required=True)
    ap.add_argument("--reuse-dir", required=True)
    a = ap.parse_args()
    ws = Path(a.ws)
    (ws / "out").mkdir(parents=True, exist_ok=True)
    reqs, seen = [], {}
    for f in sorted((ROOT / "content/v2/october").glob("*/*.json")):
        cand = json.loads(f.read_text(encoding="utf-8"))
        grade = cand["fixture"]["grade"]
        for r in cand["media"]["requests"]:
            if r["kind"] != "audio":
                continue
            key = (r["mediaId"], r["version"])
            if key in seen:
                if seen[key] != r["transcriptFr"]:
                    raise SystemExit("two transcripts for %s@%s" % key)
                continue
            seen[key] = r["transcriptFr"]
            reqs.append({"mediaId": r["mediaId"], "version": r["version"], "grade": grade, "transcriptFr": r["transcriptFr"]})
    want = {(q["transcriptFr"], 1.15 if q["grade"] == "PS" else 1.10) for q in reqs}
    reuse, copied = [], 0
    for rec in json.loads(Path(a.reuse_records).read_text(encoding="utf-8")):
        p = rec.get("provenance") or {}
        if p.get("voice") != VOICE or (rec["transcriptFr"], p.get("lengthScale")) not in want:
            continue
        src = Path(a.reuse_dir) / (rec["sha256"] + ".wav")
        if not src.is_file() or hashlib.sha256(src.read_bytes()).hexdigest() != rec["sha256"]:
            continue
        dst = ws / "out" / src.name
        if not dst.is_file():
            shutil.copyfile(src, dst)
            copied += 1
        reuse.append(rec)
    (ws / "requests.json").write_text(json.dumps(reqs, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (ws / "reuse.json").write_text(json.dumps(reuse, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    distinct = {(q["transcriptFr"], q["grade"] == "PS") for q in reqs}
    print("requests %d (distinct transcript×scale %d); reusable December records %d (wav copied %d)" % (len(reqs), len(distinct), len(reuse), copied))


if __name__ == "__main__":
    main()
