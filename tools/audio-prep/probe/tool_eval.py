"""Phase 07-B: eSpeak NG and FFmpeg evaluation (evidence for PIPER-CAPABILITIES.md / PIPELINE.md)."""
import json
import re
import subprocess
from pathlib import Path

from teka_audio.audio import lufs, read_wav_bytes, silent_runs, true_peak_db
from teka_audio.providers.espeak_provider import EspeakProvider

OUT = Path("/out/capabilities")
R = {}
cap = json.loads((OUT / "capabilities.json").read_text())
same = diff = 0
diffs = []
for row in cap["phonemize"]:
    b = " ".join(row["piperBundled"]).replace("ʲ", "")
    c = " ".join(row["espeakNg152Cli"].split())
    norm = lambda s: re.sub(r"[.,;:!?]", "", s).split()
    if norm(b) == norm(c):
        same += 1
    else:
        diff += 1
        diffs.append({"text": row["text"], "bundled": row["piperBundled"], "cli": row["espeakNg152Cli"]})
R["phonemizerBundledVsCli"] = {"identicalIgnoringPalatalMarkAndPunctuation": same, "different": diff, "differences": diffs,
                               "note": "bundled espeakbridge adds ʲ after i before a vowel (iʲ); CLI splits clauses into lines"}
# eSpeak NG voice sample (evaluation only)
e = EspeakProvider()
x, rate, _ = e.synthesize("Où y a-t-il le plus de bananes ?", {})
import numpy as np
from teka_audio.audio import wav_bytes
(OUT / "espeak-ng-sample-U07.wav").write_bytes(wav_bytes(x / max(np.max(np.abs(x)), 1e-9) * 0.5, rate))
R["espeakVoice"] = {**e.describe(), "sampleRate": rate, "file": "espeak-ng-sample-U07.wav"}
# FFmpeg vs our BS.1770 on every page sample
rows = []
for f in sorted(Path("/out/site/audio").glob("*.wav")):
    data = f.read_bytes()
    y, r = read_wav_bytes(data)
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(f), "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    I = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", p)[-1])
    tp = float(re.findall(r"Peak:\s+(-?[\d.]+) dBFS", p)[-1])
    sd = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(f), "-af", "silencedetect=n=-50dB:d=0.15", "-f", "null", "-"],
                        capture_output=True, text=True).stderr
    rows.append({"file": f.name, "ours": round(lufs(y, r), 2), "ffmpeg": I, "deltaLU": round(I - lufs(y, r), 2),
                 "oursTruePeak": round(true_peak_db(y), 2), "ffmpegTruePeak": tp,
                 "ffmpegSilences": len(re.findall("silence_end", sd)), "oursSilences": len(silent_runs(y, r, -50, 10, 150))})
R["ffmpegLoudnessCrossCheck"] = {"n": len(rows), "maxAbsDeltaLU": max(abs(x["deltaLU"]) for x in rows),
                                 "maxTruePeakDelta": max(abs(x["oursTruePeak"] - x["ffmpegTruePeak"]) for x in rows), "rows": rows}
(OUT / "tool-eval.json").write_text(json.dumps(R, ensure_ascii=False, indent=1) + "\n")
print(json.dumps({k: (v if k != "ffmpegLoudnessCrossCheck" else {kk: vv for kk, vv in v.items() if kk != "rows"})
                  for k, v in R.items() if k != "phonemizerBundledVsCli"}, ensure_ascii=False, indent=1))
print("phonemizer", same, diff, json.dumps(diffs, ensure_ascii=False)[:1500])
