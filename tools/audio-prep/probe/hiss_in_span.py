"""Frame-level high-band profile over each forced-[ply]/[plys] occurrence span (from [y] start to +400 ms).
Speech-stream DSP diagnostic only (not the verifier). Prints, per occurrence, 10-ms frames: '#' = high-band share >0.6
and level > -45 dB re peak, '.' = voiced/low-band, ' ' = silence; '|' marks the aligned end of [y]."""
import json, sys
sys.path[:0] = ["/py", "/opt/extra", "/app"]
import numpy as np
from teka_audio.audio import read_wav_bytes
C = "/ev/phase082/challenge"
m = json.load(open(C + "/challenge-manifest.json", encoding="utf-8"))
want = set(sys.argv[1].split(",")) if len(sys.argv) > 1 else None
for r in m["renders"]:
    if want and not any(w in r["renderId"] for w in want):
        continue
    y, rate = read_wav_bytes(open(C + "/" + r["file"], "rb").read())
    a = np.asarray(y, float); pk = np.max(np.abs(a)) + 1e-12; n = int(rate * 0.01)
    for o in r["occurrences"]:
        if o["vowelEndMsApprox"] is None:
            continue
        t0 = int((o["vowelEndMsApprox"] - 150) * rate / 1000); s = ""
        for k in range(55):
            seg = a[t0 + k * n:t0 + (k + 1) * n]
            if len(seg) < n: break
            if k == 15: s += "|"
            if 20 * np.log10(np.sqrt(np.mean(seg ** 2)) / pk + 1e-12) < -45: s += " "; continue
            sp = np.abs(np.fft.rfft(seg * np.hanning(n))) ** 2; fq = np.fft.rfftfreq(n, 1 / rate)
            s += "#" if sp[fq > 3500].sum() / (sp.sum() + 1e-20) > 0.6 else "."
        print("%-48s %-5s [%s]" % (r["renderId"][:48], o["forcedFormExact"], s))
