"""One file -> raw evidence (measurements, transcription, recognised phones, alignment, diffs). No status here.

The phone recogniser and whisper run in the same host process family; whisper output is produced beforehand in
chunks (asr.transcribe_many) and passed in. Every step that fails records an error instead of a guess.
"""
import os
import subprocess

from . import acoustic, compare, phoneset as P, textnorm


def wav16_path(cache, sha):
    return os.path.join(cache, "wav16", sha[:2], sha + ".wav")


def ensure_wav16(cache, sha, src):
    p = wav16_path(cache, sha)
    if not os.path.isfile(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", src, "-ac", "1", "-ar", "16000",
                        "-c:a", "pcm_s16le", p + ".tmp.wav"], check=True)
        os.replace(p + ".tmp.wav", p)
    return p


def soft_words(text, exp):
    """Canonical words not spoken as words by the plan (phoneme spellings, imitations, recording slots)."""
    spoken = set()
    for w in exp["words"]:
        if not w.get("imitation"):
            spoken.update(textnorm.words(w["spoken"]))
    return {w for w in textnorm.words(text) if w not in spoken}


def word_times(exp, aligned, ref_owner):
    """Forced-alignment phones -> per expected word (start, end)."""
    if not aligned:
        return None
    wt = {}
    for k, a in enumerate(aligned):
        wi = ref_owner[k]
        s, e = wt.get(wi, (a["start"], a["end"]))
        wt[wi] = (min(s, a["start"]), max(e, a["end"]))
    return wt


def analyse(item, exp, asr, recog, wav16):
    ev = {"errors": []}
    try:
        m, x, rate = acoustic.measure(item["file"])
        ev["acoustic"] = m
    except Exception as e:  # pragma: no cover - recorded
        ev["errors"].append("acoustic: %s" % e)
        m = {}
    if exp is None:
        ev["errors"].append("no expectation")
        return ev
    ev["slots"] = exp.get("slots", [])
    # ---- words
    if asr is not None:
        ref_w = textnorm.words(item["canonicalText"])
        hyp_w = textnorm.words(asr["text"])
        soft = soft_words(item["canonicalText"], exp)
        ev["asr"] = {"text": asr["text"], "refWords": ref_w, "hypWords": hyp_w, "soft": sorted(soft),
                     "tokens": asr.get("words", [])}
        ev["wordDiff"] = compare.word_diff(ref_w, hyp_w, soft)
    else:
        ev["errors"].append("asr missing")
    # ---- phones
    if recog is not None:
        try:
            import soundfile as sf
            y, sr = sf.read(wav16, dtype="float32")
            assert sr == 16000, sr
            lp = recog.emissions(y)
            rec = recog.recognise(lp)
            ev["phones"] = rec
            pd = compare.phone_diff(exp, [r["phone"] for r in rec])
            ev["phoneDiff"] = pd
            ref, owner, _ = compare.expected_sequence(exp, pd["variantChoice"])
            ali = recog.align(lp, ref)
            ev["alignment"] = ali
            known = [i for i, p in enumerate(ref) if p in recog.tok2id]
            wt = word_times(exp, ali, [owner[i] for i in known]) if ali else None
            ev["wordTimes"] = {str(k): v for k, v in (wt or {}).items()}
            ev["expectedPhones"] = len(ref)
        except Exception as e:
            ev["errors"].append("phones: %s: %s" % (type(e).__name__, e))
    return ev
