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
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import month_cfg  # noqa: E402
VOICE = "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb"


def main():
    M, argv = month_cfg.pop_month(sys.argv[1:])
    ap = argparse.ArgumentParser()
    ap.add_argument("--ws", required=True)
    # repeatable, in pairs (November reuses December and October clips)
    ap.add_argument("--reuse-records", required=True, action="append")
    ap.add_argument("--reuse-dir", required=True, action="append")
    a = ap.parse_args(argv)
    if len(a.reuse_records) != len(a.reuse_dir):
        raise SystemExit("--reuse-records and --reuse-dir come in pairs")
    ws = Path(a.ws)
    (ws / "out").mkdir(parents=True, exist_ok=True)
    reqs, seen = [], {}
    for f in sorted((ROOT / M["content"]).glob("*/*.json")):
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
    def records(path):  # a plain record list, or a media-root manifest ({"assets": [...]})
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return data["assets"] if isinstance(data, dict) else data

    pairs = [(rec, d) for recs, d in zip(a.reuse_records, a.reuse_dir) for rec in records(recs)]
    for rec, reuse_dir in pairs:
        if rec.get("kind", "audio") != "audio":
            continue
        p = rec.get("provenance") or {}
        if p.get("voice") != VOICE or (rec["transcriptFr"], p.get("lengthScale")) not in want:
            continue
        src = Path(reuse_dir) / (rec["sha256"] + ".wav")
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
    print("requests %d (distinct transcript×scale %d); reusable earlier records %d (wav copied %d)" % (len(reqs), len(distinct), len(reuse), copied))


if __name__ == "__main__":
    main()
