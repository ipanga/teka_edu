"""Targeted « plus » verifier (Phase 08.2): which of [ply] / [plys] / [plyz] was SPOKEN at each occurrence.

Evidence is combined, never taken alone (whisper text, the requested phonemes and forced alignment are not proof):
  1. Localisation: CTC forced alignment of the expected phones (stored WavLM emissions, no model load) gives the
     spike of plus' /y/ and of the next word's first phone; the canonical text gives the context (next word onset:
     vowel = liaison site, sibilant/fricative = masking risk, pause, consonant).
  2. Hypothesis comparison on the phone model: the whole expected phone sequence is scored three times, once per
     hypothesis for this occurrence only (CTC marginal likelihood, torch ctc_loss = sum over all alignments, i.e.
     constrained decoding of each competing sequence; not free recognition). Equal priors -> posterior per hypothesis.
  3. Acoustics on the native-rate audio after the /y/: duration of the high-band (4-10 kHz) frication run,
     spectral centroid, zero-crossing rate, and voicing during it (Praat periodicity + low-band voice-bar energy)
     to separate /z/ from /s/.
Per occurrence the output is a decided pronunciation (or None), a confidence, the evidence, and a verdict against
the expected set: PASS / FAIL / UNCERTAIN. A next-word onset that is itself a fricative/sibilant, a missing
alignment, or disagreeing evidence gives UNCERTAIN (routed to a person). PASS is an automatic acoustic result only:
it is never a human approval and never a production approval.
"""
from hashlib import sha256
import json
import math
import os
from pathlib import Path

import numpy as np

from . import compare, phoneset as P

HYPS = ("ply", "plys", "plyz")
HYP_PHONES = {"ply": ["p", "l", "y"], "plys": ["p", "l", "y", "s"], "plyz": ["p", "l", "y", "z"]}
FRAME_S = 0.02
CONFIG = Path(__file__).resolve().parents[1] / "config" / "plusverify.json"
VERSION = "plusverify/1"
FRICATIVES = {"s", "z", "ʃ", "ʒ", "f", "v"}
SIBILANTS = {"s", "z", "ʃ", "ʒ"}
VOICED_OBSTRUENTS = {"b", "d", "ɡ", "v", "z", "ʒ"}


def load_config(path=CONFIG):
    c = json.loads(Path(path).read_text(encoding="utf-8"))
    c["_sha256"] = sha256(Path(path).read_bytes()).hexdigest()
    return c


def norm_word(s):
    s = (s or "").lower().replace("’", "'")
    s = s.split("'")[-1]
    return "".join(ch for ch in s if ch.isalpha())


def occurrences(exp):
    return [i for i, w in enumerate(exp.get("words", [])) if norm_word(w.get("spoken") or w.get("display")) == "plus"]


def variant_class(v):
    """IPA variant string of « plus » -> ply / plys / plyz (None if something else)."""
    ph = P.fold_expected(v)
    for h, hp in HYP_PHONES.items():
        if ph == hp:
            return h
    return None


def context(exp, wi):
    """Next-word onset and pause after this plus (from the expectation, i.e. the known text)."""
    words = exp["words"]
    pause = any(p.get("afterWord") == wi for p in exp.get("pauses", []))
    nxt = words[wi + 1] if wi + 1 < len(words) else None
    onset = None
    if nxt and not pause:
        v = (nxt.get("variants") or [""])[0]
        ph = P.fold_expected(v)
        onset = ph[0] if ph else None
    if nxt is None or pause:
        kind = "pause"
    elif onset in P.VOWELS or onset in P.GLIDES:
        kind = "vowel"
    elif onset in SIBILANTS:
        kind = "sibilant"
    elif onset in FRICATIVES:
        kind = "fricative"
    else:
        kind = "consonant"
    return {"next": (nxt or {}).get("display"), "nextOnset": onset, "pauseAfter": pause, "kind": kind}


def _seq_with(exp, choice, wi, hyp):
    ref, owner, _ = compare.expected_sequence(exp, choice)
    idx = [k for k, o in enumerate(owner) if o == wi]
    if not idx:
        return None, None
    a, b = idx[0], idx[-1] + 1
    seq = ref[:a] + HYP_PHONES[hyp] + ref[b:]
    own = owner[:a] + [wi] * len(HYP_PHONES[hyp]) + owner[b:]
    return seq, own


def ctc_scores(lp, exp, choice, wi, tok2id, blank):
    """-> {hyp: log p(sequence | audio)} (CTC marginal over all alignments) for the three hypotheses."""
    import torch
    out = {}
    T = lp.shape[0]
    for h in HYPS:
        seq, _ = _seq_with(exp, choice, wi, h)
        if not seq:
            return None
        ids = [tok2id[p] for p in seq if p in tok2id]
        need = len(ids) + sum(1 for a, b in zip(ids, ids[1:]) if a == b)
        if need > T:
            return None
        loss = torch.nn.functional.ctc_loss(lp.unsqueeze(1), torch.tensor([ids], dtype=torch.long),
                                            torch.tensor([T]), torch.tensor([len(ids)]), blank=blank,
                                            reduction="sum", zero_infinity=False)
        out[h] = -float(loss)
    return out


def posteriors(scores):
    m = max(scores.values())
    z = sum(math.exp(v - m) for v in scores.values())
    return {h: math.exp(v - m) / z for h, v in scores.items()}


def localise(lp, exp, choice, wi, aligner, hyp):
    """Forced alignment under one hypothesis -> times (s) of plus' /y/ spike, its final consonant (if any) and the
    next word's first phone. CTC spans are spikes: they localise, they do not give phone boundaries."""
    seq, own = _seq_with(exp, choice, wi, hyp)
    if not seq:
        return None
    known = [k for k, p in enumerate(seq) if p in aligner.tok2id]
    ali = aligner.align(lp, seq)
    if not ali:
        return None
    pos = {known[k]: a for k, a in enumerate(ali)}
    idx = [k for k, o in enumerate(own) if o == wi]
    y = pos.get(idx[2])
    fin = pos.get(idx[3]) if len(idx) > 3 else None
    nxt = [k for k, o in enumerate(own) if o == wi + 1]
    n0 = pos.get(nxt[0]) if nxt else None
    p0 = pos.get(idx[0])
    return {"pStart": p0["start"] if p0 else None, "yStart": y["start"] if y else None, "yEnd": y["end"] if y else None,
            "final": [fin["start"], fin["end"]] if fin else None,
            "nextStart": n0["start"] if n0 else None, "nextPhone": seq[nxt[0]] if nxt else None}


# ------------------------------------------------------------------ acoustics
def _stft_feats(x, sr, t0, t1, hop=0.005, win=0.02):
    """Frame features in [t0, t1): total energy dB, high-band (4-10 kHz) ratio, centroid, ZCR, low-band (<400 Hz)
    ratio (voice bar)."""
    n = int(win * sr)
    h = int(hop * sr)
    a, b = max(0, int(t0 * sr)), min(len(x), int(t1 * sr))
    w = np.hanning(n)
    freqs = np.fft.rfftfreq(n, 1 / sr)
    hb = (freqs >= 4000) & (freqs <= min(10000, sr / 2 - 1))
    lb = (freqs >= 50) & (freqs < 400)
    rows = []
    for s in range(a, max(a, b - n) + 1, h):
        f = x[s:s + n]
        if len(f) < n:
            break
        spec = np.abs(np.fft.rfft(f * w)) ** 2
        tot = spec.sum() + 1e-12
        zc = np.mean(np.abs(np.diff(np.signbit(f).astype(np.int8))))
        rows.append({"t": round((s + n / 2) / sr, 4), "db": 10 * np.log10(tot / n + 1e-12),
                     "hb": float(spec[hb].sum() / tot), "lb": float(spec[lb].sum() / tot),
                     "cent": float((spec * freqs).sum() / tot), "zcr": float(zc)})
    return rows


def _voicing(x, sr, t0, t1):
    """Praat periodicity in [t0, t1): -> list of (t, voiced bool) at 5 ms."""
    import parselmouth
    a, b = max(0, int(t0 * sr)), min(len(x), int(t1 * sr))
    if b - a < int(0.05 * sr):
        return []
    snd = parselmouth.Sound(x[a:b].astype(np.float64), sampling_frequency=sr)
    pit = snd.to_pitch_ac(time_step=0.005, pitch_floor=75, pitch_ceiling=500, voicing_threshold=0.45)
    return [(t0 + t, f > 0) for t, f in zip(pit.xs(), pit.selected_array["frequency"])]


def acoustic_final(x, sr, loc, ctx, C):
    """Measure plus' final-consonant region: from the /y/ spike to the next word's first spike (+guard) or +maxSearch.
    A frame is fricative if its high-band (4-10 kHz) share >= hbMin, ZCR >= zcrMin and its level is within
    fricDbBelowPeak dB of the loudest frame of the region (so pause noise is not frication). The run must start
    before onsetMaxS of near-silence has elapsed after the vowel. Voicing of the run: share of frames with a voice bar
    (50-400 Hz share >= voiceBarMin) and, for information, Praat periodicity."""
    A = C["acoustic"]
    if not loc or loc.get("yStart") is None:
        return {"ok": False, "why": "no /y/ localisation"}
    ty = loc["yStart"]
    t_end = ty + A["maxSearchS"]
    if loc.get("nextStart") is not None and ctx["kind"] != "pause":
        t_end = min(t_end, loc["nextStart"] + A["nextOnsetGuardS"])
    t_end = max(t_end, ty + A["minSearchS"])
    rows = _stft_feats(x, sr, ty - 0.02, t_end, hop=A["hopS"])
    if len(rows) < 3:
        return {"ok": False, "why": "region too short"}
    vo = _voicing(x, sr, ty - 0.06, t_end + 0.06)
    vt = np.array([v[0] for v in vo]) if vo else np.array([])
    vv = np.array([v[1] for v in vo]) if vo else np.array([])

    def praat_voiced(t):
        if not len(vt):
            return False
        k = int(np.argmin(np.abs(vt - t)))
        return bool(vv[k]) if abs(vt[k] - t) < 0.006 else False
    peak = max(r["db"] for r in rows)
    hop = A["hopS"]
    for r in rows:
        r["loud"] = r["db"] >= peak - A["fricDbBelowPeak"]
        r["fric"] = r["loud"] and r["hb"] >= A["hbMin"] and r["zcr"] >= A["zcrMin"]
    k, quiet, start = 0, 0.0, None
    while k < len(rows):
        if rows[k]["fric"]:
            start = k
            break
        quiet = quiet + hop if not rows[k]["loud"] else 0.0
        if quiet > A["onsetMaxS"]:
            break
        k += 1
    run = []
    if start is not None:
        j = start
        while j < len(rows) and rows[j]["fric"]:
            run.append(rows[j])
            j += 1
    dur = len(run) * hop
    res = {"ok": True, "searchStart": round(ty, 3), "searchEnd": round(t_end, 3), "fricS": round(dur, 3),
           "fricStart": run[0]["t"] if run else None, "fricEnd": run[-1]["t"] if run else None,
           "regionPeakDb": round(peak, 1)}
    if run:
        res.update({"voiceBarFrac": round(sum(r["lb"] >= A["voiceBarMin"] for r in run) / len(run), 3),
                    "praatVoicedFrac": round(sum(praat_voiced(r["t"]) for r in run) / len(run), 3),
                    "lowBand": round(float(np.median([r["lb"] for r in run])), 4),
                    "highBand": round(float(np.median([r["hb"] for r in run])), 3),
                    "centroidHz": round(float(np.median([r["cent"] for r in run]))),
                    "zcr": round(float(np.median([r["zcr"] for r in run])), 3),
                    "fricDbRelPeak": round(float(np.median([r["db"] for r in run])) - peak, 1)})
    return res


# ------------------------------------------------------------------ decision
def acoustic_class(ac, D):
    """Acoustic evidence alone -> (class or None, margin s, reason)."""
    f = ac["fricS"]
    if f < D["plyMaxFricS"]:
        return "ply", D["plyMaxFricS"] - f, None
    if f < D["sMinFricS"]:
        return None, 0.0, "frication %d ms between the [ply] and [s] limits" % round(f * 1000)
    vb = ac.get("voiceBarFrac") or 0.0
    if vb >= D["zMinVoiceBar"]:
        return "plyz", f - D["sMinFricS"], None
    if vb <= D["sMaxVoiceBar"]:
        return "plys", f - D["sMinFricS"], None
    return None, 0.0, "fricative voicing %.0f %% undecided between [s] and [z]" % (vb * 100)


def decide_occurrence(post, ac, ctx, expected, C):
    """-> (decided, confidence, verdict, reasons). expected: set of acceptable classes (empty = unknown).
    Mode (config decision.mode): "acoustic" (frication evidence decides; the phone model may only veto when it is
    confident AND disagrees, if useModelVeto), "model" (phone-model posterior alone; for comparison only), or
    "both" (both must agree)."""
    D = C["decision"]
    reasons = []
    mbest = max(post, key=post.get) if post else None
    mconf = post[mbest] if post else 0.0
    if ctx["kind"] in ("sibilant", "fricative") and D.get("uncertainBeforeFricative", True):
        reasons.append("next word starts with a fricative (%s): final consonant not separable" % ctx["nextOnset"])
        decided, conf = None, 0.0
    elif not ac.get("ok"):
        reasons.append("acoustics unavailable: %s" % ac.get("why"))
        decided, conf = None, 0.0
    else:
        acls, margin, why = acoustic_class(ac, D)
        if ctx["kind"] != "vowel" and ac["fricS"] >= D["sMinFricS"] and (ac.get("voiceBarFrac") or 0) > D["sMaxVoiceBar"] \
                and ac["fricS"] < D["voicedShortMaxS"]:
            # dev finding (Phase 08.2): a short VOICED sibilant before a consonant (« le plus de » [plyzdə], 35-60 ms)
            # was accepted twice and rejected once by the owner: perceptually ambiguous -> a person decides
            reasons.append("short voiced sibilant (%d ms) before a consonant: perceptually ambiguous"
                           % round(ac["fricS"] * 1000))
            acls, margin, why = None, 0.0, None
        elif acls == "plyz" and ctx["kind"] != "vowel":
            reasons.append("long voiced sibilant before a consonant: counted as [plys]")
            acls = "plys"
        if why:
            reasons.append(why)
        conf = min(1.0, margin / D["marginFullS"]) if acls else 0.0
        mode = D["mode"]
        if mode == "model":
            decided, conf = (mbest, mconf) if mconf >= D["minPosterior"] else (None, mconf)
        elif mode == "both":
            decided = acls if (acls and acls == mbest and mconf >= D["minPosterior"]) else None
            if acls and acls != mbest:
                reasons.append("acoustics [%s] vs phone model [%s]" % (acls, mbest))
        else:
            decided = acls
            if acls and D.get("useModelVeto") and mbest != acls and mconf >= D["vetoPosterior"]:
                reasons.append("phone model [%s] p=%.2f disagrees with acoustics [%s]" % (mbest, mconf, acls))
                decided = None
        if decided and conf < D["minConfidence"]:
            reasons.append("decision margin too small (confidence %.2f)" % conf)
            decided = None
    if decided is None:
        verdict = "UNCERTAIN"
    elif not expected:
        verdict = "UNCERTAIN"
        reasons.append("no established expectation")
    elif decided in expected:
        verdict = "PASS"
    else:
        verdict = "FAIL"
    return decided, round(conf, 4), verdict, reasons


def verify(ev, exp, audio_path, work, aligner, C, expected_by_word=None, x_sr=None):
    """Raw evidence (with stored emissions) + expectation + audio -> list of per-occurrence results."""
    import torch
    occ = occurrences(exp or {})
    if not occ:
        return []
    if not ev.get("emissions"):
        return [{"word": wi, "verdict": "UNCERTAIN", "reasons": ["no phone-model emissions"]} for wi in occ]
    lp = torch.from_numpy(np.load(os.path.join(work, ev["emissions"])).astype(np.float32))
    rec = [r["phone"] for r in ev.get("phones") or []]
    choice = compare.phone_diff(exp, rec)["variantChoice"] if rec else {}
    choice = {int(k): v for k, v in choice.items()}
    if x_sr is None:
        from .acoustic import decode_native, ffprobe
        x, _ = decode_native(audio_path)
        sr = ffprobe(audio_path)["sampleRate"]
    else:
        x, sr = x_sr
    out = []
    for n, wi in enumerate(occ):
        w = exp["words"][wi]
        ctx = context(exp, wi)
        lingref = sorted({c for c in (variant_class(v) for v in w.get("variants") or []) if c})
        expected = set((expected_by_word or {}).get(wi, lingref))
        sc = ctc_scores(lp, exp, choice, wi, aligner.tok2id, aligner.blank)
        if not sc:
            out.append({"word": wi, "ordinal": n, "context": ctx, "verdict": "UNCERTAIN", "decided": None,
                        "reasons": ["CTC scoring impossible"], "expected": sorted(expected)})
            continue
        post = posteriors(sc)
        best = max(post, key=post.get)
        loc = localise(lp, exp, choice, wi, aligner, "ply")  # /y/ and next-onset spikes; hypothesis-neutral
        ac = acoustic_final(x, sr, loc, ctx, C)
        decided, conf, verdict, reasons = decide_occurrence(post, ac, ctx, expected, C)
        out.append({"word": wi, "ordinal": n, "display": w.get("display"), "context": ctx,
                    "lingrefVariants": lingref, "lingrefRule": w.get("rule"), "requested": w.get("requested"),
                    "expected": sorted(expected), "ctcLogLik": {h: round(v, 3) for h, v in sc.items()},
                    "posterior": {h: round(v, 4) for h, v in post.items()}, "modelBest": best, "loc": loc,
                    "acoustic": ac, "decided": decided, "confidence": conf, "verdict": verdict, "reasons": reasons,
                    "time": [loc["pStart"], ac.get("searchEnd")] if loc else None})
    return out
