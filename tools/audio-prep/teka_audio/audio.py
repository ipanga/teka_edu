"""Audio utilities: WAV I/O, trim and fades, silence, ITU-R BS.1770-4 loudness, true peak, clip metrics.

Loudness code is the 07-A implementation (K-weighting re-derived for the sample rate, 400 ms blocks, 75 % overlap,
-70 LUFS absolute and -10 LU relative gates), cross-checked against FFmpeg ebur128 in the tests.
"""
from hashlib import sha256
import io
import wave

import numpy as np


def read_wav_bytes(data):
    with wave.open(io.BytesIO(data), "rb") as f:
        if f.getnchannels() != 1 or f.getsampwidth() != 2:
            raise ValueError("expected 16-bit mono WAV")
        rate = f.getframerate()
        x = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2").astype(np.float64) / 32768.0
    return x, rate


def wav_bytes(x, rate):
    samples = np.clip(np.round(x * 32767), -32768, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as f:
        f.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        f.writeframes(samples.tobytes())
    return buf.getvalue()


def digest(data):
    return sha256(data).hexdigest()


def silence(rate, ms):
    return np.zeros(round(rate * ms / 1000.0), dtype=np.float64)


def trim_fade(sig, rate, threshold_db=-55, lead_ms=30, tail_ms=90, fade_in_ms=8, fade_out_ms=25):
    """Cut leading/trailing near-silence of one synthesized chunk, keeping margins so word endings are not cut."""
    act = np.where(np.abs(sig) > 10 ** (threshold_db / 20))[0]
    if not act.size:
        raise ValueError("synthesized chunk is silent")
    a = max(0, act[0] - round(rate * lead_ms / 1000))
    b = min(len(sig), act[-1] + round(rate * tail_ms / 1000))
    y = sig[a:b].astype(np.float64).copy()
    fi = min(round(rate * fade_in_ms / 1000), len(y) // 4)
    fo = min(round(rate * fade_out_ms / 1000), len(y) // 4)
    if fi:
        y[:fi] *= np.linspace(0, 1, fi)
    if fo:
        y[-fo:] *= np.linspace(1, 0, fo)
    return y


def _biquad(x, b, a):
    b0, b1, b2 = (v / a[0] for v in b)
    a1, a2 = a[1] / a[0], a[2] / a[0]
    y = np.empty_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, xi in enumerate(x.tolist()):
        yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        y[i] = yi
        x2, x1, y2, y1 = x1, xi, y1, yi
    return y


def k_weight(x, rate):
    G, Q, fc = 3.99984385397, 0.7071752369554193, 1681.9744509555319
    A = 10 ** (G / 40)
    w0 = 2 * np.pi * fc / rate
    al = np.sin(w0) / (2 * Q)
    c = np.cos(w0)
    b = [A * ((A + 1) + (A - 1) * c + 2 * np.sqrt(A) * al), -2 * A * ((A - 1) + (A + 1) * c),
         A * ((A + 1) + (A - 1) * c - 2 * np.sqrt(A) * al)]
    a = [(A + 1) - (A - 1) * c + 2 * np.sqrt(A) * al, 2 * ((A - 1) - (A + 1) * c),
         (A + 1) - (A - 1) * c - 2 * np.sqrt(A) * al]
    x = _biquad(x, b, a)
    Q, fc = 0.5003270373253953, 38.13547087613982
    w0 = 2 * np.pi * fc / rate
    al = np.sin(w0) / (2 * Q)
    c = np.cos(w0)
    return _biquad(x, [(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + al, -2 * c, 1 - al])


def lufs(x, rate):
    y = k_weight(x, rate)
    block, hop = round(0.4 * rate), round(0.1 * rate)
    if len(y) < block:
        y = np.concatenate([y, np.zeros(block - len(y))])
    z = np.array([np.mean(y[i:i + block] ** 2) for i in range(0, len(y) - block + 1, hop)])
    lk = -0.691 + 10 * np.log10(np.maximum(z, 1e-20))
    z1 = z[lk > -70]
    if not z1.size:
        return float("-inf")
    rel = -0.691 + 10 * np.log10(np.mean(z1)) - 10
    z2 = z[(lk > -70) & (lk > rel)]
    return float(-0.691 + 10 * np.log10(np.mean(z2)))


def true_peak_db(x, factor=4):
    up = np.fft.irfft(np.fft.rfft(x), len(x) * factor) * factor
    return float(20 * np.log10(max(np.max(np.abs(up)), np.max(np.abs(x)), 1e-12)))


def normalize(x, rate, target_lufs, ceiling_dbtp):
    """One gain to target_lufs, lowered if the true peak would exceed the ceiling. Gain only (no compression/EQ)."""
    L = lufs(x, rate)
    g_db = target_lufs - L
    tp = true_peak_db(x) + g_db
    if tp > ceiling_dbtp:
        g_db -= tp - ceiling_dbtp
    return x * 10 ** (g_db / 20), round(g_db, 2)


def silent_runs(x, rate, thr_db=-50, frame_ms=10, min_ms=60):
    """Internal silent stretches [(start_ms, length_ms)] between the first and last active frame."""
    fr = round(rate * frame_ms / 1000)
    rms = np.array([np.sqrt(np.mean(x[i:i + fr] ** 2)) for i in range(0, len(x) - fr + 1, fr)])
    active = rms > 10 ** (thr_db / 20)
    if not active.any():
        return []
    first, last = int(np.argmax(active)), len(active) - 1 - int(np.argmax(active[::-1]))
    runs, start = [], None
    for k in range(first, last + 1):
        if not active[k] and start is None:
            start = k
        elif active[k] and start is not None:
            if (k - start) * frame_ms >= min_ms:
                runs.append((start * frame_ms, (k - start) * frame_ms))
            start = None
    return runs


def metrics(x, rate):
    thr = 10 ** (-50 / 20)
    act = np.where(np.abs(x) > thr)[0]
    fr = round(0.02 * rate)
    frames = [x[i:i + fr] for i in range(0, len(x) - fr + 1, fr)]
    active = sum(1 for f in frames if np.sqrt(np.mean(f ** 2)) > 10 ** (-40 / 20)) * 20
    return {"durationMs": round(len(x) * 1000 / rate), "lufs": round(lufs(x, rate), 2),
            "samplePeakDbfs": round(float(20 * np.log10(max(np.max(np.abs(x)), 1e-12))), 2),
            "truePeakDbtp": round(true_peak_db(x), 2),
            "clippedSamples": int(np.sum(np.abs(x) >= 32767 / 32768)),
            "leadSilenceMs": round(act[0] * 1000 / rate) if act.size else None,
            "tailSilenceMs": round((len(x) - 1 - act[-1]) * 1000 / rate) if act.size else None,
            "activeSpeechMs": active}
