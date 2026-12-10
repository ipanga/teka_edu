"""Phase 08.3 (speech), task 5: ONE bounded /s/ vs /z/ acoustic discrimination probe (pre-registered).

    run-module.sh <OUT> teka_audio.sz_p083 render          (container: test renders + per-sibilant features)
    python3 -I sz_p083.py evaluate <OUT>                   (host or container: dev fit, held-out once, confusion)

PRE-REGISTRATION (config/sz-probe-prereg.json, committed before any measurement): lexical minimal pairs (the sibilant is
the word's ONLY s/z phoneme, lexically fixed, so the label is the word, not a forced phoneme request), carrier
« Je dis <mot> maintenant. », 3 grade settings x 2 seed bases, siwis voice, TEST renders (never production). The span of
the sibilant is the piper alignment of its phoneme id (samplesPerId). Features per span: voicing ratio (share of 10-ms
frames with normalized autocorrelation peak >= 0.5 at 70-400 Hz lags), low-frequency ratio (dB, 50-500 Hz vs 2-10 kHz),
duration. Primary rule: voicing ratio >= T -> /z/, T chosen on DEV pairs only (max balanced accuracy; tie -> midpoint
of the tied interval). Held-out pairs evaluated ONCE with T frozen. Reliable iff, on held-out, both error rates are 0 or
their exact 95 % Clopper-Pearson upper bounds are <= 10 %. Otherwise: « stays human-routed » (TD-43), stop.
Not in scope (stated in advance): « plus » [plys]/[plyz] transfer (labels there are forced requests, not realizations),
real owner labels, other voices.
"""
import json
import math
import sys
from pathlib import Path

PREREG = Path(__file__).resolve().parent.parent / "config" / "sz-probe-prereg.json"


def load_prereg():
    return json.loads(PREREG.read_text(encoding="utf-8"))


def features(y, rate, s0, s1):
    import numpy as np
    seg = np.asarray(y[s0:s1], float)
    n = int(rate * 0.01)
    voiced = frames = 0
    for k in range(0, max(0, len(seg) - n + 1), n):
        f = seg[k:k + n * 3] if k + n * 3 <= len(seg) else seg[k:k + n]   # 30-ms analysis window when available
        f = f - f.mean()
        e = float(np.dot(f, f))
        frames += 1
        if e <= 1e-9:
            continue
        ac = np.correlate(f, f, "full")[len(f) - 1:] / e
        lo, hi = int(rate / 400), min(int(rate / 70), len(ac) - 1)
        if hi > lo and float(ac[lo:hi].max()) >= 0.5:
            voiced += 1
    sp = np.abs(np.fft.rfft(seg * np.hanning(len(seg)))) ** 2 if len(seg) > 8 else np.zeros(2)
    fq = np.fft.rfftfreq(len(seg), 1 / rate) if len(seg) > 8 else np.zeros(2)
    lf = sp[(fq >= 50) & (fq <= 500)].sum() + 1e-12
    hf = sp[(fq >= 2000) & (fq <= 10000)].sum() + 1e-12
    return {"voicingRatio": round(voiced / frames, 3) if frames else None, "lfRatioDb": round(10 * math.log10(lf / hf), 2),
            "durationMs": round((s1 - s0) * 1000 / rate, 1), "frames": frames}


def render_all(out):
    from hashlib import sha256
    import copy
    from .audio import read_wav_bytes
    from .markup import auto_markup
    from .phonctl import encode_ids, occurrence_id_spans
    from .plan import Planner
    from .profiles import load_profile, make_provider
    from .render import render
    pr = load_prereg()
    out = Path(out)
    (out / "audio").mkdir(parents=True, exist_ok=True)
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    prov.enable_alignments()
    pl = Planner(prov)
    idmap, clusters = prov.cfg.phoneme_id_map, prov.cfg.vowel_clusters
    sid, zid = idmap["s"][0], idmap["z"][0]
    rows, excluded = [], []
    for pair in pr["pairs"]:
        for label, word in (("s", pair["s"]), ("z", pair["z"])):
            for grade in pr["grades"]:
                for sb in pr["seedBases"]:
                    p = copy.deepcopy(prof)
                    p["seedBase"] = prof["seedBase"] + sb
                    text = pr["carrier"].format(w=word)
                    plan = pl.build_markup("SZ-%s-%s-%s" % (word, grade, sb), auto_markup(text), grade, None)
                    data, pv = render(plan, prov, p, "sz-probe", "sz-p083")
                    sha = sha256(data).hexdigest()
                    (out / "audio" / (sha + ".wav")).write_bytes(data)
                    y, rate = read_wav_bytes(data)
                    hit = None
                    tl = {t["segment"]: t for t in pv["timeline"]}
                    for si, seg in enumerate(plan["segments"]):
                        if seg["type"] != "speech":
                            continue
                        _ids, _u, owner = encode_ids(seg["phonemes"], idmap, clusters)
                        t = tl[si]
                        spi = t["samplesPerId"]
                        for sp in occurrence_id_spans(seg, owner, clusters, lambda w: w["display"].lower() == word.lower()):
                            if sp["idFirst"] is None:
                                continue
                            ks = [k for k in range(sp["idFirst"], sp["idLast"] + 1) if t["phonemeIds"][k] in (sid, zid)]
                            if len(ks) == 1:
                                k = ks[0]
                                s0 = sum(spi[:k]) - t["trimCutSamples"] + round(t["startMs"] * rate / 1000)
                                s1 = s0 + spi[k]
                                hit = {"requestedSymbol": "s" if t["phonemeIds"][k] == sid else "z", "span": [s0, s1],
                                       "wordPhonemes": sp["final"]}
                    rec = {"pair": pair["id"], "split": pair["split"], "label": label, "word": word, "grade": grade,
                           "seedBase": sb, "sha256": sha, "seed": pv["settings"]["seed"]}
                    if hit is None or hit["requestedSymbol"] != label:
                        excluded.append(dict(rec, why="target word has not exactly one s/z id equal to its label",
                                             hit=hit))
                        continue
                    rows.append(dict(rec, wordPhonemes=hit["wordPhonemes"], **features(y, rate, *hit["span"])))
    doc = {"schema": "teka-v2-p083-sz-probe/1", "notForProduction": True, "prereg": pr,
           "preregSha256": sha256(PREREG.read_bytes()).hexdigest(), "rows": rows, "excluded": excluded}
    (out / "sz-features.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("rows %d excluded %d" % (len(rows), len(excluded)))


def cp_upper(k, n, a=0.05):
    """Exact one-sided-equivalent two-sided Clopper-Pearson upper bound (bisection on the binomial CDF)."""
    if n == 0:
        return 1.0
    if k >= n:
        return 1.0

    def cdf(p):
        return sum(math.comb(n, i) * p ** i * (1 - p) ** (n - i) for i in range(k + 1))
    lo, hi = k / n, 1.0
    for _ in range(80):
        mid = (lo + hi) / 2
        if cdf(mid) > a / 2:
            lo = mid
        else:
            hi = mid
    return hi


def fit_threshold(rows):
    vals = sorted({r["voicingRatio"] for r in rows})
    cands = [0.0] + [(a + b) / 2 for a, b in zip(vals, vals[1:])] + [1.01]
    best, ties = -1, []
    for t in cands:
        tp = sum(1 for r in rows if r["label"] == "z" and r["voicingRatio"] >= t)
        tn = sum(1 for r in rows if r["label"] == "s" and r["voicingRatio"] < t)
        nz = sum(1 for r in rows if r["label"] == "z")
        ns = len(rows) - nz
        ba = (tp / nz + tn / ns) / 2
        if ba > best + 1e-12:
            best, ties = ba, [t]
        elif abs(ba - best) <= 1e-12:
            ties.append(t)
    return (min(ties) + max(ties)) / 2, best


def confusion(rows, t):
    m = {"s->s": 0, "s->z": 0, "z->z": 0, "z->s": 0}
    for r in rows:
        d = "z" if r["voicingRatio"] >= t else "s"
        m["%s->%s" % (r["label"], d)] += 1
    return m


def evaluate(out):
    out = Path(out)
    rec = out / "sz-heldout-once.json"
    if rec.exists():
        raise SystemExit("held-out already evaluated once: %s" % rec)
    doc = json.loads((out / "sz-features.json").read_text(encoding="utf-8"))
    pr = doc["prereg"]
    dev = [r for r in doc["rows"] if r["split"] == "dev" and r["voicingRatio"] is not None]
    held = [r for r in doc["rows"] if r["split"] == "heldout" and r["voicingRatio"] is not None]
    t, ba = fit_threshold(dev)
    cd, ch = confusion(dev, t), confusion(held, t)
    ns, nz = ch["s->s"] + ch["s->z"], ch["z->z"] + ch["z->s"]
    fz, fs = ch["s->z"], ch["z->s"]
    ub_sz, ub_zs = cp_upper(fz, ns), cp_upper(fs, nz)
    crit = pr["criterion"]["maxUpperBound"]
    reliable = (fz == 0 or ub_sz <= crit) and (fs == 0 or ub_zs <= crit) and ub_sz <= crit and ub_zs <= crit
    sec = {}
    for name in ("lfRatioDb", "durationMs"):
        sec[name] = {lab: sorted(r[name] for r in held if r["label"] == lab) for lab in ("s", "z")}
    res = {"threshold": round(t, 4), "devBalancedAccuracy": round(ba, 4), "devConfusion": cd, "heldoutConfusion": ch,
           "heldout": {"n_s": ns, "n_z": nz, "s_as_z": fz, "z_as_s": fs, "cpUpper_s_as_z": round(ub_sz, 4),
                       "cpUpper_z_as_s": round(ub_zs, 4)},
           "criterion": pr["criterion"], "reliable": reliable,
           "conclusion": ("reliable on lexical synthetic held-out only; NOT deployed (no real labels, no « plus » transfer)"
                          if reliable else "stays human-routed (TD-43)"),
           "secondaryFeaturesHeldout": sec, "excluded": len(doc["excluded"]), "preregSha256": doc["preregSha256"]}
    rec.write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: res[k] for k in ("threshold", "devBalancedAccuracy", "devConfusion", "heldoutConfusion",
                                          "heldout", "reliable", "conclusion")}, ensure_ascii=False))


if __name__ == "__main__":
    if sys.argv[1] == "render":
        render_all(sys.argv[2] if len(sys.argv) > 2 else "/out")
    else:
        evaluate(sys.argv[2])
