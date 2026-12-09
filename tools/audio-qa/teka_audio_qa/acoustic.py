"""Acoustic / prosodic measurements (FFmpeg 9.1 + numpy + Praat via parselmouth). Measures only; decide.py judges.

integrity  ffprobe (codec, rate, channels, duration) + a full ffmpeg decode (errors = corrupt/truncated stream)
loudness   EBU R128 integrated loudness, loudness range, true peak (ffmpeg ebur128=peak=true)
clipping   samples at |x| >= 0.999 FS (native rate, float decode); runs of >= 3 consecutive clipped samples
silence    10 ms RMS frames, threshold = max(-50 dBFS, speech p90 - 35 dB): lead/tail silence, internal gaps >= 80 ms
edges      energy of the last/first 30 ms of speech relative to the speech median (abrupt start/end = truncation hint)
clicks     sample-to-sample jumps > 0.02 FS inside silent frames (clicks / splices at joins)
prosody    Praat pitch (75-500 Hz) median/range in semitones, voiced fraction; intensity
"""
import json
import re
import subprocess

import numpy as np

FRAME = 0.01


def ffprobe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                          "format=format_name,duration,bit_rate:stream=codec_name,sample_rate,channels,bits_per_sample",
                          "-of", "json", path], capture_output=True, text=True)
    try:
        d = json.loads(out.stdout or "{}")
    except ValueError:
        d = {}
    st = (d.get("streams") or [{}])[0]
    fm = d.get("format") or {}
    return {"codec": st.get("codec_name"), "sampleRate": int(st.get("sample_rate") or 0),
            "channels": st.get("channels"), "bitsPerSample": st.get("bits_per_sample"), "format": fm.get("format_name"),
            "durationS": float(fm.get("duration") or 0), "probeError": out.stderr.strip()[:300] or None}


def decode_native(path):
    p = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-ac", "1", "-f", "f32le", "-"],
                       capture_output=True)
    return np.frombuffer(p.stdout, dtype=np.float32).copy(), p.stderr.decode(errors="replace").strip()[:300] or None


def ebur128(path):
    p = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True)
    s = p.stderr[p.stderr.rfind("Summary:"):]
    def g(pat):
        m = re.search(pat, s, re.S)
        return float(m.group(1)) if m else None
    return {"integratedLufs": g(r"Integrated loudness:.*?I:\s+(-?[\d.]+|-inf)"), "lra": g(r"LRA:\s+(-?[\d.]+)"),
            "truePeakDbtp": g(r"True peak:.*?Peak:\s+(-?[\d.]+|-inf)")}


def frames_db(x, rate):
    n = max(1, int(rate * FRAME))
    k = len(x) // n
    if k == 0:
        return np.array([-120.0])
    f = x[:k * n].reshape(k, n)
    return 20 * np.log10(np.sqrt((f.astype(np.float64) ** 2).mean(1)) + 1e-9)


def measure(path, rate_hint=None):
    probe = ffprobe(path)
    x, dec_err = decode_native(path)
    rate = probe["sampleRate"] or rate_hint or 22050
    res = {"probe": probe, "decodeError": dec_err, "samples": int(len(x))}
    if len(x) < rate * 0.05:
        res["empty"] = True
        return res, x, rate
    res["loudness"] = ebur128(path)
    ax = np.abs(x)
    clipped = ax >= 0.999
    runs = 0
    if clipped.any():
        d = np.diff(np.concatenate([[0], clipped.astype(np.int8), [0]]))
        starts, ends = np.where(d == 1)[0], np.where(d == -1)[0]
        runs = int(((ends - starts) >= 3).sum())
    res["clipping"] = {"clippedSamples": int(clipped.sum()), "clipRuns3": runs, "samplePeak": float(ax.max())}
    db = frames_db(x, rate)
    p90 = float(np.percentile(db, 90))
    thr = max(-50.0, p90 - 35.0)
    speech = db > thr
    idx = np.where(speech)[0]
    if len(idx) == 0:
        res["silenceOnly"] = True
        return res, x, rate
    first, last = int(idx[0]), int(idx[-1])
    gaps = []
    run = None
    for i in range(first, last + 1):
        if not speech[i]:
            run = i if run is None else run
        elif run is not None:
            if (i - run) * FRAME >= 0.08:
                gaps.append({"start": round(run * FRAME, 3), "end": round(i * FRAME, 3), "ms": int((i - run) * FRAME * 1000)})
            run = None
    sp_med = float(np.median(db[speech]))
    edge = max(1, int(0.03 / FRAME))
    res["silence"] = {"thresholdDb": round(thr, 1), "leadMs": int(first * FRAME * 1000),
                      "tailMs": int((len(db) - 1 - last) * FRAME * 1000), "speechStart": round(first * FRAME, 3),
                      "speechEnd": round((last + 1) * FRAME, 3), "internalGaps": gaps,
                      "speechMedianDb": round(sp_med, 1),
                      "endEdgeDb": round(float(db[max(first, last - edge + 1):last + 1].mean()) - sp_med, 1),
                      "startEdgeDb": round(float(db[first:first + edge].mean()) - sp_med, 1),
                      "finalSampleAbs": float(ax[-1]), "firstSampleAbs": float(ax[0])}
    # clicks/splices: sample jumps INSIDE silent frames (speech itself has large legitimate jumps at 22 kHz)
    n = max(1, int(rate * FRAME))
    sil_frames = np.where(~speech)[0]
    worst, count = 0.0, 0
    for i in sil_frames:
        seg = x[i * n:(i + 1) * n + 1]
        if len(seg) > 1:
            j = float(np.abs(np.diff(seg)).max())
            worst = max(worst, j)
            count += j > 0.02
    res["clicks"] = {"maxJumpInSilence": round(worst, 4), "silentFramesWithJump": int(count)}
    try:
        import parselmouth
        snd = parselmouth.Sound(x.astype(np.float64), sampling_frequency=rate)
        pitch = snd.to_pitch(time_step=0.01, pitch_floor=75, pitch_ceiling=500)
        f0 = pitch.selected_array["frequency"]
        v = f0[f0 > 0]
        if len(v) > 5:
            st = 12 * np.log2(v / np.median(v))
            res["prosody"] = {"f0MedianHz": round(float(np.median(v)), 1),
                              "f0RangeSt": round(float(np.percentile(st, 95) - np.percentile(st, 5)), 2),
                              "voicedFraction": round(float(len(v) / max(1, (last - first + 1))), 3)}
    except Exception as e:  # prosody is optional evidence
        res["prosody"] = {"error": str(e)[:200]}
    return res, x, rate
