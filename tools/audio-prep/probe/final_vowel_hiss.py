"""Phrase-final words whose EXPECTED form ends in a vowel: is a spurious sibilant tail added (Piper end-hiss)?
Speech-stream DSP diagnostic (not the verifier), on 08.2 renders whose provenance has the alignment (samplesPerId).
Words whose requested form ends in a consonant are skipped (« dix » phrase-final [dis] is correct).

    run-docker.sh <OUT> python -I /probe/final_vowel_hiss.py <store dir> [<store dir> ...]   -> stdout JSON lines
"""
import json, sys
from pathlib import Path
sys.path[:0] = ["/py", "/opt/extra", "/app"]
import numpy as np
from teka_audio.audio import read_wav_bytes
from teka_audio.profiles import load_profile, make_provider

prov = make_provider(load_profile("siwis-07b-poc"))
idmap = prov.cfg.phoneme_id_map
PUNCT = {idmap[c][0] for c in ".,;:!?…" if c in idmap}
SKIP = PUNCT | {0, 1, 2} | {idmap[c][0] for c in "ˈˌː- " if c in idmap}
VOWEL_IDS = {idmap[c][0] for c in "aeiouyøœɛɔəɑ" if c in idmap} | {idmap[c][0] for c in ("̃",) if c in idmap}
TERMINAL = {idmap[c][0] for c in ".!?…" if c in idmap}
rate = prov.cfg.sample_rate
for root in sys.argv[1:]:
    root = Path(root)
    for pf in sorted((root / "provenance").glob("*.json")):
        p = json.loads(pf.read_text(encoding="utf-8"))
        y, _ = read_wav_bytes((root / "audio" / (pf.stem + ".wav")).read_bytes())
        a = np.asarray(y, float); pk = np.max(np.abs(a)) + 1e-12; n = int(rate * 0.01)
        words = {s_i: s for s_i, s in enumerate(p["plan"]["segments"])}
        for t in p["timeline"]:
            if t["type"] != "speech" or not t.get("samplesPerId"):
                continue
            ids, spi = t["phonemeIds"], t["samplesPerId"]
            if not any(i in TERMINAL for i in ids[-4:]):
                continue
            k = max(i for i, x in enumerate(ids) if x not in SKIP)
            if ids[k] not in VOWEL_IDS:
                continue  # expected form ends in a consonant (e.g. dix [dis]): not checked
            seg = words[t["segment"]]
            last = [w for w in seg.get("words", []) if w.get("final")][-1]
            t0 = t["startMs"] + (sum(spi[:k]) - t["trimCutSamples"]) * 1000 / rate
            s = int(t0 * rate / 1000); hb = 0; prof = ""
            for j in range(40):
                fr = a[s + j * n:s + (j + 1) * n]
                if len(fr) < n:
                    break
                if 20 * np.log10(np.sqrt(np.mean(fr ** 2)) / pk + 1e-12) < -45:
                    prof += " "; continue
                sp = np.abs(np.fft.rfft(fr * np.hanning(n))) ** 2; fq = np.fft.rfftfreq(n, 1 / rate)
                h = sp[fq > 3500].sum() / (sp.sum() + 1e-20) > 0.6; hb += h; prof += "#" if h else "."
            print(json.dumps({"sha256": pf.stem, "assetKey": p["assetKey"], "word": last["display"], "final": last["final"],
                              "hissMs": int(hb) * 10, "profile": prof}, ensure_ascii=False))
