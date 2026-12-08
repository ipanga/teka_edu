"""Phase 07-B: targeted acoustic experiments (non-decisive signals for choosing candidate overrides).

Uses Piper alignments (onnx in-memory patch) to measure the duration and voicing of single phonemes:
  - mangue vs manque: is the final /ɡ/ voiced (voice bar) or devoiced like /k/?
  - cinq + consonant: how long is the final /k/ (closure + burst)?
  - determinism: which noise settings give byte-identical output?
Output: /out/experiments.json. Listening decides; these numbers only help pick candidates.
"""
from pathlib import Path
import json

import numpy as np
from piper import PiperVoice, SynthesisConfig

OUT = Path("/out")
voice = PiperVoice.load("/siwis/voice.onnx", include_alignments=True)
RATE = voice.config.sample_rate


def synth_ph(ph, ls=1.2, ns=0.4, nw=0.0):
    ids = voice.phonemes_to_ids(list(ph))
    audio, samples = voice.phoneme_ids_to_audio(ids, SynthesisConfig(length_scale=ls, noise_scale=ns, noise_w_scale=nw),
                                                include_alignments=True)
    return audio, samples, ids


def segments(ph, samples):
    """Map each input phoneme character to its sample span (BOS,PAD, ph,PAD..., EOS)."""
    spans, pos = [], 0
    # ids layout: ^ _ (p _)* $ ; samples aligned per id
    pos += int(samples[0]) + int(samples[1])
    for i, c in enumerate(ph):
        n = int(samples[2 + 2 * i]) + int(samples[3 + 2 * i])
        spans.append((c, pos, pos + n))
        pos += n
    return spans


def voicing(x):
    """Fraction of 10 ms frames whose normalized autocorrelation peak (lag 2.5-12.5 ms, 80-400 Hz) > 0.5."""
    fr = round(RATE * 0.01)
    if len(x) < fr:
        return None
    v = 0
    n = 0
    for i in range(0, len(x) - fr + 1, fr // 2):
        f = x[i:i + 2 * fr] if i + 2 * fr <= len(x) else x[i:i + fr]
        f = f - np.mean(f)
        e = np.dot(f, f)
        n += 1
        if e < 1e-7:
            continue
        lo, hi = round(RATE / 400), min(round(RATE / 80), len(f) - 1)
        ac = [np.dot(f[:-k], f[k:]) / e for k in range(lo, hi)]
        if ac and max(ac) > 0.5:
            v += 1
    return round(v / n, 2) if n else None


def stop_measure(ph, target_index, repeats=5, **kw):
    res = []
    for _ in range(repeats):
        a, s, _ = synth_ph(ph, **kw)
        sp = segments(ph, s)
        c, b, e = sp[target_index]
        seg = a[b:e]
        rms = float(20 * np.log10(np.sqrt(np.mean(seg ** 2)) + 1e-9)) if len(seg) else None
        res.append({"ms": round((e - b) * 1000 / RATE), "voicing": voicing(seg), "rmsDb": round(rms, 1) if rms else None})
    return {"phonemes": ph, "target": ph[target_index], "runs": res,
            "meanMs": round(float(np.mean([r["ms"] for r in res])), 1),
            "meanVoicing": round(float(np.mean([r["voicing"] or 0 for r in res])), 2)}


def idx(ph, sub, occurrence=0):
    i = -1
    for _ in range(occurrence + 1):
        i = ph.index(sub, i + 1)
    return i


R = {}
# Determinism per noise setting
det = {}
for ns, nw in ((0.4, 0.0), (0.4, 0.28), (0.0, 0.0), (0.667, 0.0)):
    a, _, _ = synth_ph("tˈuʃ la- tˈas.", ns=ns, nw=nw)
    b, _, _ = synth_ph("tˈuʃ la- tˈas.", ns=ns, nw=nw)
    det["ns=%s nw=%s" % (ns, nw)] = bool(a.shape == b.shape and np.array_equal(a, b))
R["determinism"] = det

cases = {
    "une mangue (ref /ɡ/)": ("yn mˈɑ̃ɡ.", "ɡ"),
    "il manque (ref /k/)": ("il mˈɑ̃k.", "k"),
    "les mangues sont (default)": ("le- mˈɑ̃ɡ sˈɔ̃ pʁˈɔpʁ.", "ɡ"),
    "les mangues sont (ɡː)": ("le- mˈɑ̃ɡː sˈɔ̃ pʁˈɔpʁ.", "ɡ"),
    "les mangues sont (ɡə)": ("le- mˈɑ̃ɡə sˈɔ̃ pʁˈɔpʁ.", "ɡ"),
    "les mangues, sont (ɡ,)": ("le- mˈɑ̃ɡ, sˈɔ̃ pʁˈɔpʁ.", "ɡ"),
    "cinq graines (default)": ("sˈɛ̃k ɡʁˈɛn.", "k"),
    "cinq graines (kː)": ("sˈɛ̃kː ɡʁˈɛn.", "k"),
    "cinq graines (kə)": ("sˈɛ̃kə ɡʁˈɛn.", "k"),
    "cinq objets (default)": ("sˈɛ̃k ɔbʒˈɛ.", "k"),
    "cinq ballons (default)": ("sˈɛ̃k balˈɔ̃.", "k"),
    "cinq isolé": ("sˈɛ̃k.", "k"),
    "pain": ("pˈɛ̃.", "p"),
    "main": ("mˈɛ̃.", "m"),
    "chut (default ʃˈy)": ("ʃˈy.", "ʃ"),
    "chut (ʃˈyt)": ("ʃˈyt.", "t"),
}
R["stops"] = {k: stop_measure(ph, idx(ph, t)) for k, (ph, t) in cases.items()}

# Continuous phonemes: can the model hold [s] / [ʃ] alone?
cont = {}
for label, ph in (("s", "s"), ("sː", "sː"), ("sːː", "sːː"), ("ʃː", "ʃː"), ("ʃːː", "ʃːː"), ("mː", "mː")):
    a, s, _ = synth_ph(ph, ls=1.3)
    sp = segments(ph, s)
    cont[label] = {"totalMs": round(len(a) * 1000 / RATE), "firstPhonemeMs": round((sp[0][2] - sp[0][1]) * 1000 / RATE),
                   "voicingFirst": voicing(a[sp[0][1]:sp[0][2]])}
R["continuous"] = cont

(OUT / "experiments.json").write_text(json.dumps(R, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(json.dumps({"determinism": R["determinism"],
                  "stops": {k: (v["meanMs"], v["meanVoicing"]) for k, v in R["stops"].items()},
                  "continuous": R["continuous"]}, ensure_ascii=False, indent=1))
