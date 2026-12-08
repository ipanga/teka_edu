"""Locally synthesized sustained phonemes (Phase 07-B.1): an honest stand-in, NOT a human voice.

Piper cannot hold [s], [ʃ] or [m] beyond about 0.1-0.17 s (PIPER-CAPABILITIES.md). The owner's 07-B comment on G-S-DIAG
(« Ça se prononce "sss" ») asks for a continuous sound. These generators build one from first principles, with a fixed
seed, so the bytes are reproducible:

  s   white noise shaped by an alveolar-sibilant spectrum (main resonance about 6.5 kHz, little energy below 3 kHz)
  ʃ   white noise shaped by a post-alveolar spectrum (main resonance about 3 kHz, second about 5 kHz, lower and duller)
  m   a voiced nasal murmur: glottal pulse train (f0 about 210 Hz with small jitter and a slow drift) through a nasal
      filter (strong 250 Hz resonance, anti-resonance near 1 kHz, weak upper formants)

Every file made here is labelled « son synthétique (DSP local), pas une voix humaine ». Status stays needs_recording:
the recording requests REQ-PHON-S / -CH / -M are not closed by a synthetic sound; the owner decides whether a
synthetic stand-in is acceptable at all (gate G5b). Sample rate 48 kHz so the spectrum above 11 kHz is not cut.
"""
import numpy as np

RATE = 48000
SPECS = {
    "s": {"label": "[s:] tenu, synthétique (bruit filtré, DSP local)", "durationMs": 1300,
          "peaks": [(6500, 2200, 1.0), (9000, 2500, 0.45)], "highpass": 3200, "lufs": -26.0},
    "ʃ": {"label": "[ʃ:] tenu, synthétique (bruit filtré, DSP local)", "durationMs": 1300,
          "peaks": [(2900, 900, 1.0), (5000, 1600, 0.55)], "highpass": 1600, "lufs": -25.0},
    "m": {"label": "[m:] tenu, synthétique (murmure nasal, DSP local)", "durationMs": 1300, "lufs": -24.0},
}


def _envelope(n, attack_ms=90, release_ms=180):
    a, r = round(RATE * attack_ms / 1000), round(RATE * release_ms / 1000)
    env = np.ones(n)
    env[:a] = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, a))
    env[-r:] = 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, r))
    return env


def _shaped_noise(n, peaks, highpass, rng):
    x = rng.standard_normal(n)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1 / RATE)
    H = np.zeros_like(f)
    for fc, bw, g in peaks:
        H += g / (1 + ((f - fc) / (bw / 2)) ** 2)
    H *= 1 / (1 + (highpass / np.maximum(f, 1)) ** 8)  # steep high-pass
    H *= 1 / (1 + (f / 14000) ** 6)                     # gentle top roll-off
    return np.fft.irfft(X * H, n)


def _nasal_murmur(n, rng):
    t = np.arange(n) / RATE
    f0 = 210 * (1 + 0.015 * np.sin(2 * np.pi * 4.5 * t)) * (1 - 0.03 * t / t[-1])
    phase = np.cumsum(f0 / RATE)
    phase += np.cumsum(rng.standard_normal(n) * 0.0004)   # jitter
    pulses = np.zeros(n)
    idx = np.nonzero(np.diff(np.floor(phase)) > 0)[0]
    pulses[idx] = 1.0
    # glottal-like smoothing (two-pole low-pass) then nasal resonances in the frequency domain
    X = np.fft.rfft(pulses)
    f = np.fft.rfftfreq(n, 1 / RATE)
    glottal = 1 / (1 + (f / 300) ** 2)
    res = (1.0 / (1 + ((f - 250) / 60) ** 2) + 0.12 / (1 + ((f - 2200) / 250) ** 2)
           + 0.06 / (1 + ((f - 3300) / 300) ** 2))
    anti = 1 - 0.85 / (1 + ((f - 1000) / 150) ** 2)
    y = np.fft.irfft(X * glottal * res * anti, n)
    y += 0.002 * _shaped_noise(n, [(300, 400, 1.0)], 80, rng)  # breath floor
    return y


def synthesize(symbol, seed=7202612):
    """Return (float mono signal at RATE, spec). Deterministic for (symbol, seed)."""
    from .audio import normalize
    spec = SPECS[symbol]
    rng = np.random.default_rng(seed + ord(symbol))
    n = round(RATE * spec["durationMs"] / 1000)
    if symbol == "m":
        y = _nasal_murmur(n, rng)
    else:
        y = _shaped_noise(n, spec["peaks"], spec["highpass"], rng)
        y *= 1 + 0.04 * np.sin(2 * np.pi * 3.1 * np.arange(n) / RATE)  # slight breath-pressure movement
    y = y * _envelope(n)
    y, gain = normalize(y / (np.max(np.abs(y)) + 1e-12), RATE, spec["lufs"], -3.0)
    return y, {**spec, "symbol": symbol, "seed": seed, "sampleRate": RATE, "gainDb": gain,
               "method": "teka_audio.dsp_sounds (numpy, deterministic)",
               "status": "synthetic stand-in, NOT a human voice; recording request stays open; not releasable"}


def spectral_centroid(x, rate=RATE):
    X = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / rate)
    return float((X * f).sum() / (X.sum() + 1e-20))


def resample_linear(x, src, dst):
    """Simple band-limited resample (FFT) used to splice a DSP sound into a 22.05 kHz narration preview."""
    n = round(len(x) * dst / src)
    X = np.fft.rfft(x)
    m = n // 2 + 1
    Y = np.zeros(m, dtype=complex)
    k = min(m, len(X))
    Y[:k] = X[:k]
    return np.fft.irfft(Y, n) * (n / len(x))
