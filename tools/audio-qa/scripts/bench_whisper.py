"""Benchmark whisper.cpp models on THIS Mac: time, peak RSS, transcription accuracy on French child-directed TTS.

    python3 scripts/bench_whisper.py <out-dir>

Set: human-accepted narration (owner exports, exact bytes) + clean controlled renders (accuracy = WER vs canonical,
since the audio is known to say the text) + controlled word-level negatives (drop_word, repeat_word, truncate:
detection = the word diff reports a non-soft finding). Peak RSS from /usr/bin/time -l (whisper-cli process).
"""
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from teka_audio_qa import asr, compare, textnorm  # noqa: E402

EV = "/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa"


def wer(ref, hyp):
    ops, _ = compare.align(ref, hyp, lambda a, b: 0.0 if a == b else 1.0)
    return sum(1 for o in ops if o[0] != "match") / max(1, len(ref))


def main(out):
    out = Path(out)
    (out / "wav").mkdir(parents=True, exist_ok=True)
    rows = []
    for l in open(EV + "/calibration/human/labels.jsonl", encoding="utf-8"):
        r = json.loads(l)
        if r["track"] == "narration" and r["label"] == "human_accepted":
            rows.append({"id": r["sampleId"], "file": r["file"], "text": r["text"], "kind": "accepted"})
    for l in open(EV + "/calibration/controlled/labels.jsonl", encoding="utf-8"):
        r = json.loads(l)
        if r["kind"] in ("clean", "drop_word", "repeat_word", "truncate") and r["id"] < "C050":
            rows.append({"id": r["id"], "file": EV + "/calibration/controlled/" + r["file"], "text": r["text"],
                         "kind": r["kind"]})
    seen, uniq = set(), []
    for r in rows:
        if r["id"] not in seen:
            seen.add(r["id"])
            uniq.append(r)
    rows = uniq
    for r in rows:
        p = out / "wav" / (re.sub(r"[^A-Za-z0-9_.-]", "_", r["id"]) + ".wav")
        if not p.is_file():
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", r["file"], "-ac", "1", "-ar", "16000",
                            "-c:a", "pcm_s16le", str(p)], check=True)
        r["wav16"] = str(p)
    audio_s = sum(os.path.getsize(r["wav16"]) - 44 for r in rows) / 32000
    report = {"files": len(rows), "audioSeconds": round(audio_s, 1), "whisper": asr.whisper_version(), "models": {}}
    for model in ("small-q5_1", "medium-q5_0", "large-v3-turbo-q5_0"):
        mpath = os.path.join(asr.MODELS, "whisper", asr.WHISPER_MODELS[model])
        args = ["/usr/bin/time", "-l", "whisper-cli", "-m", mpath, "-l", "fr", "-t", "8", "-bs", "5", "-tp", "0",
                "-ojf", "-np"]
        for r in rows:
            args += ["-f", r["wav16"]]
        t0 = time.time()
        p = subprocess.run(args, capture_output=True, text=True)
        wall = time.time() - t0
        m = re.search(r"(\d+)\s+maximum resident set size", p.stderr)
        peak = int(m.group(1)) if m else None
        stats = {"accepted": [], "clean": [], "detect": {"drop_word": [0, 0], "repeat_word": [0, 0], "truncate": [0, 0]}}
        for r in rows:
            j = asr.parse(r["wav16"] + ".json")
            os.replace(r["wav16"] + ".json", r["wav16"] + ".%s.json" % model)
            ref, hyp = textnorm.words(r["text"]), textnorm.words(j["text"])
            if r["kind"] in ("accepted", "clean"):
                stats[r["kind"]].append(wer(ref, hyp))
            else:
                found = [d for d in compare.word_diff(ref, hyp) if d["type"] != "soft"]
                stats["detect"][r["kind"]][0] += 1 if found else 0
                stats["detect"][r["kind"]][1] += 1
        report["models"][model] = {
            "exit": p.returncode, "wallSeconds": round(wall, 1), "realTimeFactor": round(wall / audio_s, 4),
            "peakRssMB": round(peak / 1e6, 1) if peak else None, "modelBytes": os.path.getsize(mpath),
            "werAcceptedMean": round(sum(stats["accepted"]) / max(1, len(stats["accepted"])), 4),
            "werCleanMean": round(sum(stats["clean"]) / max(1, len(stats["clean"])), 4),
            "filesWithAnyWordErrorAccepted": sum(1 for w in stats["accepted"] if w > 0),
            "filesWithAnyWordErrorClean": sum(1 for w in stats["clean"] if w > 0),
            "nAccepted": len(stats["accepted"]), "nClean": len(stats["clean"]), "detection": stats["detect"]}
        print(model, json.dumps(report["models"][model]), flush=True)
    (out / "bench-whisper.json").write_text(json.dumps(report, indent=1) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
