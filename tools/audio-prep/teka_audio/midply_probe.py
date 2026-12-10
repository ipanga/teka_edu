"""Mid-phrase [ply] before a consonant: does plyː or plˌy remove the added [s]-like frication, and at what cost in
/y/ duration (audible lengthening)? Coordinator request 2026-12-10 (COMPARE-2-RETRY « le plus petit »: 80 ms hiss).

    run-module.sh <OUT> teka_audio.midply_probe        (heavy lock held by the caller)

Texts: corpus occurrences of class comparative_consonant whose next word starts with a NON-fricative consonant (so
high-band energy after [y] is not the next consonant), + COMPARE-2-RETRY. Forms ply / plyː / plˌy, 3 seed bases.
Measures (speech-stream DSP, not the verifier): frication ms after the aligned end of [y] (same measure as the challenge
set, window cut at the next word's first id), /y/ duration from the alignment (the y id through the word's last id, i.e. incl. ː, with pads).
Keeps every file (owner preview). Writes <out>/midply.json and audio/<sha>.wav.
"""
import copy
from hashlib import sha256
import json
from pathlib import Path
import random

from . import plusctx as PC
from .audio import read_wav_bytes
from .challenge import ipa_markup
from .phonctl import encode_ids, occurrence_id_spans
from .plan import Planner
from .profiles import load_profile, make_provider
from .render import render

FRIC = set("szʃʒfv")
FORMS = {"ply": "ply", "plyː": "plyː", "plˌy": "plˌy"}


def frication_ms(y, rate, t0_ms, t1_ms):
    import numpy as np
    a = np.asarray(y, float)
    pk = np.max(np.abs(a)) + 1e-12
    n = int(rate * 0.01)
    ms = 0
    s = int(t0_ms * rate / 1000)
    e = int(t1_ms * rate / 1000)
    while s + n <= e:
        seg = a[s:s + n]
        s += n
        if 20 * np.log10(np.sqrt(np.mean(seg ** 2)) / pk + 1e-12) < -45:
            continue
        sp = np.abs(np.fft.rfft(seg * np.hanning(n))) ** 2
        fq = np.fft.rfftfreq(n, 1 / rate)
        if sp[fq > 3500].sum() / (sp.sum() + 1e-20) > 0.6:
            ms += 10
    return ms


def pick(inv_path, k=10, seed=20261212):
    rows = [json.loads(l) for l in open(inv_path, encoding="utf-8")]
    ok = []
    for r in rows:
        if r["contextClass"] != "comparative_consonant" or r["occurrencesInText"] != 1:
            continue
        nxt = r["features"]["next"] or ""
        if not nxt or nxt[0].lower() in "sçcfvzjh" or nxt.lower().startswith(("ch", "ge", "gi")):
            continue
        ok.append(r)
    must = [r for r in rows if r["id"].startswith("MED2-PILOT-VOICE-GS-COMPARE-2-RETRY")]
    random.Random(seed).shuffle(ok)
    seen, out = set(), []
    for r in must + ok:
        if r["text"] in seen:
            continue
        seen.add(r["text"])
        out.append(r)
        if len(out) >= k + len(must):
            break
    return out


def main(out="/out", inv="/ev/phase082/speech/plus-inventory/plus-inventory.jsonl"):
    out = Path(out)
    (out / "audio").mkdir(parents=True, exist_ok=True)
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    prov.enable_alignments()
    pl = Planner(prov)
    rate = prov.cfg.sample_rate
    ymap = prov.cfg.phoneme_id_map["y"][0]
    rows = []
    for r in pick(inv):
        for form in FORMS:
            for sb in range(3):
                p = copy.deepcopy(prof)
                p["seedBase"] = prof["seedBase"] + 1000 * sb
                mk = ipa_markup(r["text"], [(r["offset"], FORMS[form])])
                plan = pl.build_markup("midply", mk, r["grade"], None)
                data, pv = render(plan, prov, p, "midply", "midply-p082")
                d = sha256(data).hexdigest()
                (out / "audio" / (d + ".wav")).write_bytes(data)
                y16, _ = read_wav_bytes(data)
                tl = {t["segment"]: t for t in pv["timeline"]}
                res = None
                for si, seg in enumerate(plan["segments"]):
                    if seg["type"] != "speech":
                        continue
                    _ids, _u, owner = encode_ids(seg["phonemes"], prov.cfg.phoneme_id_map, prov.cfg.vowel_clusters)
                    t = tl[si]
                    spi = t["samplesPerId"]
                    for sp in occurrence_id_spans(seg, owner, prov.cfg.vowel_clusters,
                                                  lambda w: w["display"].lower() == "plus"):
                        if sp["offset"] != r["offset"]:
                            continue
                        yk = [kk for kk in range(sp["idFirst"], sp["idLast"] + 1) if t["phonemeIds"][kk] == ymap][0]
                        ms = lambda n: t["startMs"] + (sum(spi[:n]) - t["trimCutSamples"]) * 1000 / rate  # noqa: E731
                        y0, y1 = ms(yk), ms(sp["idLast"] + 2)   # y id through the word's last id (incl. ː) + pad
                        nxt = ms(sp["idLast"] + 2)        # first id after the word (space) -> next word onset approx
                        nxt_end = ms(min(sp["idLast"] + 6, len(spi)))
                        res = {"yMs": round(y1 - y0), "fricAfterYMs": frication_ms(y16, rate, y1, max(y1, nxt_end)),
                               "yStartMs": round(y0)}
                rows.append({"id": r["id"], "text": r["text"], "grade": r["grade"], "next": r["features"]["next"],
                             "form": form, "seedBase": p["seedBase"], "sha256": d, "file": "audio/%s.wav" % d, **(res or {})})
    summ = {}
    for form in FORMS:
        xs = [x for x in rows if x["form"] == form and "yMs" in x]
        ys = sorted(x["yMs"] for x in xs)
        fr = [x["fricAfterYMs"] for x in xs]
        summ[form] = {"n": len(xs), "yMsMedian": ys[len(ys) // 2] if ys else None, "yMsRange": [ys[0], ys[-1]] if ys else None,
                      "withFrication40": sum(f >= 40 for f in fr), "fricMsMax": max(fr) if fr else None}
    doc = {"schema": "teka-v2-midply-probe/1", "notForProduction": True,
           "method": "DSP only (speech stream); frication window = from the aligned end of [y] to ~2 ids into the next "
                     "word; next words starting with a fricative excluded. Not the verifier; no listening.",
           "summary": summ, "renders": rows}
    (out / "midply.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(summ))


if __name__ == "__main__":
    main()
