"""Acoustic measurements on Piper output with per-phoneme alignments (Phase 07-B.1 regression checks).

Non-decisive signals: they show that a defect the owner heard is gone in N synthesized runs; listening decides.

PROBE-ONLY, NOT PRODUCTION: nothing here renders lesson audio (lesson audio goes through render.py + the provider).
Since 08.2 (fresh review 2026-12-10, note 6) the ids sent to the voice are nevertheless asserted like the provider
does: unknown symbols are refused (piper would drop them silently) and piper's ids must equal phonctl.encode_ids.
"""
import unicodedata

import numpy as np

_VOICE = None


def voice():
    global _VOICE
    if _VOICE is None:
        from piper import PiperVoice
        _VOICE = PiperVoice.load("/siwis/voice.onnx", include_alignments=True)
    return _VOICE


def _frames(x, rate, ms=10):
    fr = round(rate * ms / 1000)
    out = []
    for i in range(0, len(x) - fr + 1, fr):
        f = x[i:i + fr] * np.hanning(fr)
        sp = np.abs(np.fft.rfft(f)) ** 2
        fq = np.fft.rfftfreq(fr, 1 / rate)
        out.append((10 * np.log10(np.mean(x[i:i + fr] ** 2) + 1e-20), float(sp[fq > 3500].sum() / (sp.sum() + 1e-20))))
    return out


def run(phonemes, length_scale, noise=0.4, noise_w=0.28):
    """One synthesis with alignments -> (audio, rate, per-symbol [(symbol, start, end)])."""
    from piper import SynthesisConfig
    v = voice()
    from .phonctl import PhonemeControlError, encode_ids
    phs = list(unicodedata.normalize("NFD", phonemes))
    ids = v.phonemes_to_ids(phs)
    mine, _u, _o = encode_ids("".join(phs), v.config.phoneme_id_map)   # raises on an unknown symbol
    if mine != ids:
        raise PhonemeControlError("probe ids differ from the independent encoding: %r" % phonemes)
    a, sm = v.phoneme_ids_to_audio(ids, SynthesisConfig(length_scale=length_scale, noise_scale=noise,
                                                        noise_w_scale=noise_w), include_alignments=True)
    st = np.cumsum([0] + [int(x) for x in sm])
    spans = [(phs[i], int(st[1 + 2 * i]), int(st[3 + 2 * i])) for i in range(len(phs))]
    return np.asarray(a, dtype=np.float64), v.config.sample_rate, spans


def _index(phonemes, target):
    s = unicodedata.normalize("NFD", phonemes)
    t = unicodedata.normalize("NFD", target)
    return s.index(t) + len(t) - 1


def fricative_after(phonemes, target, length_scale, runs=8):
    """ms of sibilant-like frames (share > 3.5 kHz above 0.6, within 45 dB of the peak) from the start of the last
    symbol of `target` up to the next letter symbol. One value per run."""
    k = _index(phonemes, target)
    out = []
    for _ in range(runs):
        a, rate, spans = run(phonemes, length_scale)
        j = k + 1
        while j < len(spans) and not spans[j][0].isalpha():
            j += 1
        end = spans[j][1] if j < len(spans) else len(a)
        pk = 20 * np.log10(np.max(np.abs(a)) + 1e-12)
        out.append(10 * sum(1 for db, h in _frames(a[spans[k][1]:end], rate) if h > 0.6 and db > pk - 45))
    return out


def symbol_ms(phonemes, target, length_scale, runs=6):
    """Duration (ms) of the last symbol of `target`, including a following length mark ː."""
    k = _index(phonemes, target)
    out = []
    for _ in range(runs):
        a, rate, spans = run(phonemes, length_scale)
        e = spans[k][2]
        if k + 1 < len(spans) and spans[k + 1][0] == "ː":
            e = spans[k + 1][2]
        out.append(round((e - spans[k][1]) * 1000 / rate))
    return out
