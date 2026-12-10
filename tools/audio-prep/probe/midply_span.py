"""Frame profile from the aligned START of [y] (+300 ms) for the mid-phrase probe ('#' high-band >0.6, '.' other,
' ' silence, '|' aligned end of the vowel incl. length mark). Speech-stream DSP diagnostic only."""
import json, sys
sys.path[:0] = ["/py", "/opt/extra", "/app"]
import numpy as np
from teka_audio.audio import read_wav_bytes
D = "/ev/phase082/speech/midply"
m = json.load(open(D + "/midply.json", encoding="utf-8"))
for r in m["renders"]:
    if "yStartMs" not in r:
        continue
    y, rate = read_wav_bytes(open(D + "/" + r["file"], "rb").read())
    a = np.asarray(y, float); pk = np.max(np.abs(a)) + 1e-12; n = int(rate * 0.01)
    t0 = int(r["yStartMs"] * rate / 1000); s = ""; hb = 0
    for k in range(30):
        if k == round(r["yMs"] / 10): s += "|"
        seg = a[t0 + k * n:t0 + (k + 1) * n]
        if len(seg) < n: break
        if 20 * np.log10(np.sqrt(np.mean(seg ** 2)) / pk + 1e-12) < -45: s += " "; continue
        sp = np.abs(np.fft.rfft(seg * np.hanning(n))) ** 2; fq = np.fft.rfftfreq(n, 1 / rate)
        h = sp[fq > 3500].sum() / (sp.sum() + 1e-20) > 0.6; hb += h; s += "#" if h else "."
    print("%-34s %-9s %-5s %d [%s]" % (r["id"][5:39], r["next"], r["form"], r["seedBase"] % 10000 // 1000, s))
