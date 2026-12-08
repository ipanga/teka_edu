"""Phase 07-A voice comparison, step 2 (local Piper, offline container). Never touches lesson audio.

    docker run --rm --pull never --network none \
      --mount type=bind,src=$WS,dst=/ws \
      --mount type=bind,src=$PY,dst=/py,readonly \
      --mount type=bind,src=$SIWIS,dst=/siwis,readonly \
      --mount type=bind,src=$UPMC,dst=/upmc,readonly \
      --mount type=bind,src=$TOOLS,dst=/tools,readonly \
      -e PYTHONPATH=/py python:3.12-slim python /tools/synth-compare.py

Inputs : /ws/utterances.resolved.json (prepare.py), /ws/a-src/<sha>.wav (lesson bytes, unchanged),
         /ws/audit-sample.json + /ws/audit-src/ (existing clips to measure),
         /siwis/voice.onnx(.json) (the pinned lesson voice), /upmc/fr_FR-upmc-medium.onnx(.json) (evaluation only).
Outputs: /ws/raw/<uid>-<A|B|C>.wav (before loudness matching), /ws/matched/<uid>-<A|B|C>.wav (loudness-matched,
         what the listening page plays), /ws/variants.json (settings, phonemes, metrics), /ws/audit.json.

Variants
  A  the lesson clip itself (exact bytes from the registry), only re-gained for loudness matching.
  B  same voice (siwis) with articulation settings: grade-specific slower pace, lower noise, longer sentence pauses,
     extra pauses at commas/colons/semicolons, digits written as words in the synthesis text.
  C  alternative female French voice: fr_FR-upmc-medium, speaker « jessica » (id 0), same settings and text as B.
Loudness matching (all three, per utterance): ITU-R BS.1770-4 integrated loudness (K-weighting, 400 ms blocks,
75 % overlap, -70 LUFS absolute and -10 LU relative gates), gain to -20 LUFS; true peak estimated by 4x FFT
oversampling must stay at or below -1.5 dBTP, otherwise the whole utterance group is lowered together.
"""
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
import json
import re
import wave

import numpy as np
from piper import PiperVoice, SynthesisConfig

WS = Path("/ws")
TARGET_LUFS = -20.0
PEAK_CEIL_DBTP = -1.5

SIWIS = (Path("/siwis/voice.onnx"), Path("/siwis/voice.onnx.json"),
         "b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef",
         "df814aa3dfedd00510a07144442cc0a220ff21e43d03c3b078444fc0be68fc37")
UPMC = (Path("/upmc/fr_FR-upmc-medium.onnx"), Path("/upmc/fr_FR-upmc-medium.onnx.json"),
        "5fb1f33170653efe62f5d209d7c89743c5402e24e6010cb0b66cd39ec836e315",
        "ee6df9a4ee72b042c0f8dc666bf3045c8a0c126c71b7bc5e45d2c61bcbdf8954")

# Variant A settings (synth-december/october/november/january.py, unchanged since the September pilot)
A_SETTINGS = {"lengthScale": {"PS": 1.15, "MS": 1.10, "GS": 1.10}, "noiseScale": 0.44, "noiseWScale": 0.32,
              "leadS": 0.12, "sentenceGapS": 0.24, "clauseGapS": None, "tailS": 0.21, "trimDb": -48,
              "marginsMs": [23, 43], "fadeMs": 10, "level": "-19 dBFS RMS, peak <= -1.5 dBFS (sample)",
              "textNormalization": None, "pronunciationOverrides": None}
# Variant B/C settings
B_SETTINGS = {"lengthScale": {"PS": 1.28, "MS": 1.20, "GS": 1.14}, "noiseScale": 0.40, "noiseWScale": 0.28,
              "leadS": 0.12, "sentenceGapS": {"PS": 0.42, "MS": 0.36, "GS": 0.32},
              "clauseGapS": {"PS": 0.20, "MS": 0.16, "GS": 0.14}, "tailS": 0.21, "trimDb": -48,
              "marginsMs": [23, 43], "fadeMs": 10, "level": "same chain as A before matching",
              "textNormalization": "digits 0-20 to French words; display text unchanged",
              "pronunciationOverrides": None}

NUM = {"0": "zéro", "1": "un", "2": "deux", "3": "trois", "4": "quatre", "5": "cinq", "6": "six", "7": "sept",
       "8": "huit", "9": "neuf", "10": "dix", "11": "onze", "12": "douze", "13": "treize", "14": "quatorze",
       "15": "quinze", "16": "seize", "17": "dix-sept", "18": "dix-huit", "19": "dix-neuf", "20": "vingt"}


def normalize_fr(text):
    def rep(m):
        if m.group(0) not in NUM:
            raise ValueError("number outside 0-20: " + m.group(0))
        return NUM[m.group(0)]
    return re.sub(r"\d+", rep, text)


def load_voice(spec):
    model, conf, msha, csha = spec
    assert sha256(model.read_bytes()).hexdigest() == msha, model
    assert sha256(conf.read_bytes()).hexdigest() == csha, conf
    return PiperVoice.load(model)


def read_wav(p):
    with wave.open(str(p), "rb") as f:
        assert f.getnchannels() == 1 and f.getsampwidth() == 2, p
        rate = f.getframerate()
        x = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2").astype(np.float64) / 32768.0
    return x, rate


def write_wav(p, x, rate):
    samples = np.clip(np.round(x * 32767), -32768, 32767).astype("<i2")
    with wave.open(str(p), "wb") as f:
        f.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        f.writeframes(samples.tobytes())
    return sha256(p.read_bytes()).hexdigest()


# ---------- measurement ----------
def biquad(x, b, a):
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
    # pre-filter (high shelf) and RLB high-pass, BS.1770 coefficients re-derived for the sample rate
    G, Q, fc = 3.99984385397, 0.7071752369554193, 1681.9744509555319
    A = 10 ** (G / 40)
    w0 = 2 * np.pi * fc / rate
    al = np.sin(w0) / (2 * Q)
    c = np.cos(w0)
    b = [A * ((A + 1) + (A - 1) * c + 2 * np.sqrt(A) * al), -2 * A * ((A - 1) + (A + 1) * c),
         A * ((A + 1) + (A - 1) * c - 2 * np.sqrt(A) * al)]
    a = [(A + 1) - (A - 1) * c + 2 * np.sqrt(A) * al, 2 * ((A - 1) - (A + 1) * c),
         (A + 1) - (A - 1) * c - 2 * np.sqrt(A) * al]
    x = biquad(x, b, a)
    Q, fc = 0.5003270373253953, 38.13547087613982
    w0 = 2 * np.pi * fc / rate
    al = np.sin(w0) / (2 * Q)
    c = np.cos(w0)
    return biquad(x, [(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + al, -2 * c, 1 - al])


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
    n = len(x)
    X = np.fft.rfft(x)
    up = np.fft.irfft(X, n * factor) * factor
    return float(20 * np.log10(max(np.max(np.abs(up)), np.max(np.abs(x)), 1e-12)))


def metrics(x, rate):
    thr = 10 ** (-48 / 20)
    act = np.where(np.abs(x) > thr)[0]
    lead = act[0] / rate if act.size else None
    tail = (len(x) - 1 - act[-1]) / rate if act.size else None
    # speech-active time: 20 ms frames above -40 dBFS RMS
    fr = round(0.02 * rate)
    frames = [x[i:i + fr] for i in range(0, len(x) - fr + 1, fr)]
    active = sum(1 for f in frames if np.sqrt(np.mean(f ** 2)) > 10 ** (-40 / 20)) * 0.02
    return {"durationMs": round(len(x) * 1000 / rate), "lufs": round(lufs(x, rate), 2),
            "rmsDbfs": round(float(20 * np.log10(np.sqrt(np.mean(x ** 2)))), 2),
            "samplePeakDbfs": round(float(20 * np.log10(np.max(np.abs(x)))), 2),
            "truePeakDbtp": round(true_peak_db(x), 2),
            "clippedSamples": int(np.sum(np.abs(x) >= 32767 / 32768)),
            "leadSilenceMs": round(lead * 1000) if lead is not None else None,
            "tailSilenceMs": round(tail * 1000) if tail is not None else None,
            "activeSpeechMs": round(active * 1000)}


# ---------- synthesis ----------
def silence(rate, s):
    return np.zeros(round(rate * s), dtype=np.float64)


def trim_fade(sig, rate):
    active = np.where(np.abs(sig) > 10 ** (-48 / 20))[0]
    assert active.size
    sig = sig[max(0, active[0] - round(rate * 0.023)): active[-1] + round(rate * 0.043)].astype(np.float64)
    fade = min(round(rate * 0.01), len(sig) // 2)
    sig[:fade] *= np.linspace(0, 1, fade)
    sig[-fade:] *= np.linspace(1, 0, fade)
    return sig


def split_clauses(phonemes):
    """Split one sentence's phoneme string after , : ; keeping the punctuation (continuation prosody)."""
    parts, cur = [], ""
    for ch in phonemes:
        cur += ch
        if ch in ",:;":
            parts.append(cur)
            cur = ""
    if cur.strip():
        parts.append(cur)
    return [p.strip() for p in parts if p.strip()]


def synth_b(voice, text, grade, speaker=None):
    rate = voice.config.sample_rate
    cfg = SynthesisConfig(speaker_id=speaker, length_scale=B_SETTINGS["lengthScale"][grade],
                          noise_scale=B_SETTINGS["noiseScale"], noise_w_scale=B_SETTINGS["noiseWScale"])
    stext = normalize_fr(text)
    sentences = ["".join(s) for s in voice.phonemize(stext)]
    parts = [silence(rate, B_SETTINGS["leadS"])]
    chunks_log = []
    for i, sent in enumerate(sentences):
        clauses = split_clauses(sent)
        chunks_log.append(clauses)
        for j, cl in enumerate(clauses):
            sig = trim_fade(voice.phoneme_ids_to_audio(voice.phonemes_to_ids(list(cl)), cfg), rate)
            parts.append(sig)
            if j < len(clauses) - 1:
                parts.append(silence(rate, B_SETTINGS["clauseGapS"][grade]))
        parts.append(silence(rate, B_SETTINGS["sentenceGapS"][grade] if i < len(sentences) - 1 else B_SETTINGS["tailS"]))
    sig = np.concatenate(parts)
    gain = min((10 ** (-19 / 20)) / np.sqrt(np.mean(sig ** 2)), (10 ** (-1.5 / 20)) / np.max(np.abs(sig)))
    return sig * gain, rate, stext, chunks_log


def main():
    utts = json.loads((WS / "utterances.resolved.json").read_text(encoding="utf-8"))
    siwis, upmc = load_voice(SIWIS), load_voice(UPMC)
    assert upmc.config.speaker_id_map.get("jessica") == 0
    for d in ("raw", "matched"):
        (WS / d).mkdir(exist_ok=True)
    records = []
    for u in utts:
        grade = u["grade"]
        a, ra = read_wav(WS / "a-src" / (u["a"]["sha256"] + ".wav"))
        b, rb, stext, b_chunks = synth_b(siwis, u["transcriptFr"], grade)
        c, rc, _, c_chunks = synth_b(upmc, u["transcriptFr"], grade, speaker=0)
        assert ra == rb == rc
        a_default = ["".join(s) for s in siwis.phonemize(u["transcriptFr"])]
        sig = {"A": a, "B": b, "C": c}
        raw = {}
        for k, x in sig.items():
            p = WS / "raw" / ("%s-%s.wav" % (u["id"], k))
            raw[k] = {"sha256": write_wav(p, x, ra) if k != "A" else u["a"]["sha256"], **metrics(x, ra)}
        # one gain per version to TARGET_LUFS, then lower the whole group if any true peak would exceed the ceiling
        target = TARGET_LUFS
        for k in sig:
            headroom = PEAK_CEIL_DBTP - (raw[k]["truePeakDbtp"] + (TARGET_LUFS - raw[k]["lufs"]))
            target = min(target, TARGET_LUFS + headroom)
        matched = {}
        for k, x in sig.items():
            g = 10 ** ((target - raw[k]["lufs"]) / 20)
            p = WS / "matched" / ("%s-%s.wav" % (u["id"], k))
            y = x * g
            h = write_wav(p, y, ra)
            y2, _ = read_wav(p)
            matched[k] = {"sha256": h, "gainDb": round(20 * np.log10(g), 2), **metrics(y2, ra)}
        records.append({"id": u["id"], "grade": grade, "transcriptFr": u["transcriptFr"], "synthesisTextBC": stext,
                        "targetLufs": round(target, 2), "phonemesA": a_default, "phonemesBClauses": b_chunks,
                        "phonemesCClauses": c_chunks, "raw": raw, "matched": matched})
        print(u["id"], {k: (raw[k]["lufs"], matched[k]["lufs"], matched[k]["truePeakDbtp"]) for k in sig}, flush=True)
    meta = {"schema": "teka-v2-voice-comparison-variants/1", "engine": "piper-tts " + version("piper-tts"),
            "onnxruntime": version("onnxruntime"), "numpy": np.__version__,
            "loudness": {"method": "ITU-R BS.1770-4 integrated, K-weighting re-derived for 22.05 kHz, gated",
                         "targetLufs": TARGET_LUFS, "truePeakCeilingDbtp": PEAK_CEIL_DBTP,
                         "truePeak": "4x FFT oversampling estimate"},
            "variants": {
                "A": {"voice": "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb", "modelSha256": SIWIS[2],
                      "configSha256": SIWIS[3], "source": "exact lesson bytes from the sound registry",
                      "settings": A_SETTINGS},
                "B": {"voice": "piper.fr_FR-siwis-medium.hifi92-ft.cf910fb", "modelSha256": SIWIS[2],
                      "configSha256": SIWIS[3], "settings": B_SETTINGS},
                "C": {"voice": "piper.fr_FR-upmc-medium (speaker jessica, id 0)", "modelSha256": UPMC[2],
                      "configSha256": UPMC[3], "settings": B_SETTINGS,
                      "rights": "evaluation only; CC BY-SA 4.0 dataset; licence NOT confirmed adequate for production"}},
            "records": records}
    (WS / "variants.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    audit = json.loads((WS / "audit-sample.json").read_text(encoding="utf-8"))
    out = []
    for c in audit["clips"]:
        x, r = read_wav(WS / "audit-src" / (c["sha256"] + ".wav"))
        out.append({**{k: c[k] for k in ("ref", "sha256", "sourceKind", "lengthScale", "months", "category")},
                    "rate": r, **metrics(x, r)})
    for u in records:  # the A clips of the comparison are lesson clips too
        out.append({"ref": "comparison:" + u["id"], "sha256": u["raw"]["A"]["sha256"], "sourceKind": "piper-tts",
                    "lengthScale": None, "months": None, "category": None, "rate": 22050,
                    **{k: v for k, v in u["raw"]["A"].items() if k != "sha256"}})
    (WS / "audit.json").write_text(json.dumps({"seed": audit["seed"], "clips": out}, ensure_ascii=False, indent=1) + "\n",
                                   encoding="utf-8")
    print("variants %d utterances x 3; audit clips %d" % (len(records), len(out)))


if __name__ == "__main__":
    main()
