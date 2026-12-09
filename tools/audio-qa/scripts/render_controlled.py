"""Container side: CONTROLLED calibration renders through the real Piper voice B pipeline (teka_audio.render).

    run-toolbox.sh <OUT> python -I /qa/scripts/render_controlled.py /out/spec.jsonl

NOT FOR PRODUCTION: outputs go to <OUT>/audio (a calibration folder in the evidence dir), never into a media store;
every label says so. For each spec line {id, text, grade, group, corruptions:[kind...]} renders:
  clean           the normal plan (current rules)                              -> label positive_clean
  <corruption>    a deliberately corrupted plan or post-processed clean render  -> label negative_controlled
  old_rules       the plan with ALL context rules disabled (= espeak default, the pre-fix request) when its phonemes
                  differ from the clean plan                                    -> label negative_old_rule
Plan corruptions edit the phoneme string given to the engine (one token = one space-separated phonemizer word);
post corruptions edit the rendered samples. Deterministic: random.Random(seed + id).
"""
from hashlib import sha256
import json
import os
import random
import sys

sys.path[:0] = ["/py", "/opt/extra", "/app", "/qa"]

import numpy as np  # noqa: E402

from teka_audio.audio import read_wav_bytes, wav_bytes  # noqa: E402
from teka_audio.markup import auto_markup, versions  # noqa: E402
from teka_audio.plan import Planner, plan_digest  # noqa: E402
from teka_audio.profiles import load_profile, make_provider  # noqa: E402
from teka_audio.render import render  # noqa: E402
from teka_audio import rules as R  # noqa: E402
from teka_audio_qa.expect import from_plan  # noqa: E402

SEED = 20261209
MARKS = "ˈˌː-"
PUNCT = ".,!?;:"
VOW = set("aeiouyɛɔøœəɑɐ")
SUBS = {"z": "v", "s": "ʃ", "ʃ": "s", "p": "t", "t": "k", "k": "t", "b": "d", "d": "ɡ", "m": "n", "n": "m", "l": "ʁ",
        "ʁ": "l", "v": "z", "f": "s", "ʒ": "z", "ɡ": "d"}
NASAL_ORAL = {"ɑ̃": "a", "ɔ̃": "o", "ɛ̃": "ɛ", "œ̃": "œ"}
CRITICAL = {"drop_final_consonant", "drop_consonant", "sub_consonant", "nasal_to_oral", "add_liaison", "drop_word",
            "repeat_word", "truncate", "clip", "old_rules", "insert_word"}


def units(tok):
    """phonemizer token -> list of (symbol, is_phone) keeping marks/punctuation in place."""
    out = []
    for ch in tok:
        if ch == "̃" and out:
            out[-1] = (out[-1][0] + ch, True)
        else:
            out.append((ch, ch not in MARKS and ch not in PUNCT))
    return out


def join(u):
    return "".join(s for s, _ in u)


def speech_tokens(plan):
    res = []
    for si, seg in enumerate(plan["segments"]):
        if seg["type"] == "speech":
            for ti, tok in enumerate(seg["phonemes"].split(" ")):
                res.append((si, ti, tok))
    return res


def set_token(plan, si, ti, new):
    toks = plan["segments"][si]["phonemes"].split(" ")
    toks[ti] = new
    plan["segments"][si]["phonemes"] = " ".join(t for t in toks if t != "")


def corrupt(plan, kind, rng):
    """-> (plan', detail) or (None, reason)."""
    p = json.loads(json.dumps(plan))
    toks = speech_tokens(p)
    rng.shuffle(toks)
    for si, ti, tok in toks:
        u = units(tok)
        ph = [k for k, (s, isp) in enumerate(u) if isp]
        if len(ph) < 2:
            continue
        cons = [k for k in ph if u[k][0][0] not in VOW and u[k][0] not in ("j", "w", "ɥ")]
        if kind == "drop_final_consonant" and cons and cons[-1] == ph[-1]:
            k = ph[-1]
            new = join(u[:k] + u[k + 1:])
        elif kind == "drop_consonant" and len(cons) >= 1 and len(ph) >= 3:
            k = rng.choice(cons)
            new = join(u[:k] + u[k + 1:])
        elif kind == "sub_consonant" and any(u[k][0] in SUBS for k in cons):
            k = rng.choice([k for k in cons if u[k][0] in SUBS])
            new = join(u[:k] + [(SUBS[u[k][0]], True)] + u[k + 1:])
        elif kind == "nasal_to_oral" and any(u[k][0] in NASAL_ORAL for k in ph):
            k = rng.choice([k for k in ph if u[k][0] in NASAL_ORAL])
            new = join(u[:k] + [(NASAL_ORAL[u[k][0]], True)] + u[k + 1:])
        elif kind == "add_liaison" and u[ph[0]][0][0] in VOW and ti > 0:
            new = rng.choice(["z", "t"]) + tok
        elif kind == "drop_word" and len(ph) >= 3:
            new = ""
        elif kind == "repeat_word" and len(ph) >= 3:
            base = "".join(c for c in tok if c not in PUNCT)
            new = base + " " + tok
        else:
            continue
        set_token(p, si, ti, new)
        p["planSha256"] = plan_digest(p)
        return p, {"segment": si, "token": ti, "before": tok, "after": new}
    return None, "no eligible token for " + kind


NUM_IPA = {"un": "œ̃", "deux": "dø", "trois": "tʁwa", "quatre": "katʁ", "cinq": "sɛ̃k", "six": "sis", "sept": "sɛt",
           "huit": "ɥit", "neuf": "nœf", "dix": "dis"}
NUM_SWAP = {"deux": "trois", "trois": "quatre", "quatre": "cinq", "cinq": "six", "six": "sept", "sept": "huit",
            "huit": "neuf", "neuf": "dix", "dix": "deux"}
ORAL_SUB = {"ø": "ə", "i": "e", "u": "y", "y": "u", "a": "ɔ", "e": "i", "o": "u", "ɛ": "a", "ɔ": "a", "œ": "o"}
TARGETED = {"wrong_number", "oral_vowel", "plus_swap", "drop_oblig_liaison",
            "glide_drop", "add_forbidden_liaison", "num_final_s"}  # last three: risk set 2 (re-review 2026-12-09)
CRITICAL |= TARGETED


def locate(plan, surface):
    """(segment, token index) of the first word displayed as `surface` (1 word = 1 phonemizer token required)."""
    for si, seg in enumerate(plan["segments"]):
        if seg["type"] != "speech":
            continue
        toks = seg["phonemes"].split(" ")
        ws = seg.get("words") or []
        for wi, w in enumerate(ws):
            if (w.get("display") or "").lower() == surface.lower():
                if len(ws) == len(toks):
                    return si, wi, toks
                bare = lambda t: "".join(c for c in t if c not in MARKS + PUNCT)
                for ti, t in enumerate(toks):
                    if bare(t) == bare(w.get("final") or ""):
                        return si, ti, toks
    return None


def corrupt_target(plan, kind, tgt):
    p = json.loads(json.dumps(plan))
    loc = locate(p, tgt["surface"])
    if not loc:
        return None, "target word not found as a single token: " + tgt["surface"]
    si, ti, toks = loc
    tok = toks[ti]
    u = units(tok)
    ph = [k for k, (x, isp) in enumerate(u) if isp]
    tail = "".join(c for c in tok if c in PUNCT)
    sl = tgt["surface"].lower()
    if kind == "wrong_number":
        other = NUM_SWAP.get(sl)
        if not other:
            return None, "not a swappable number"
        set_token(p, si, ti, "ˈ" + NUM_IPA[other] + tail)
        new = "ˈ" + NUM_IPA[other] + tail
    elif kind == "oral_vowel":
        ks = [k for k in ph if u[k][0] in ORAL_SUB]
        if not ks:
            return None, "no oral vowel"
        k = ks[-1]
        new = join(u[:k] + [(ORAL_SUB[u[k][0]], True)] + u[k + 1:])
        set_token(p, si, ti, new)
    elif kind == "plus_swap":
        if not ph:
            return None, "empty"
        if u[ph[-1]][0] == "s":
            new = join(u[:ph[-1]] + u[ph[-1] + 1:])
        else:
            new = join(u[:ph[-1] + 1] + [("s", True)] + u[ph[-1] + 1:])
        set_token(p, si, ti, new)
    elif kind == "drop_oblig_liaison":
        c = tgt.get("consonant")
        if ph and u[ph[-1]][0] == c:
            new = join(u[:ph[-1]] + u[ph[-1] + 1:])
            set_token(p, si, ti, new)
        elif ti + 1 < len(toks):
            u2 = units(toks[ti + 1])
            ph2 = [k for k, (x, isp) in enumerate(u2) if isp]
            if ph2 and u2[ph2[0]][0] == c and len(ph2) > 1:
                new = join(u2[:ph2[0]] + u2[ph2[0] + 1:])
                set_token(p, si, ti + 1, new)
                tok = toks[ti + 1]
            else:
                return None, "obligatory liaison not realised in the plan"
        else:
            return None, "obligatory liaison not realised in the plan"
    elif kind == "glide_drop":
        ks = [k for k in ph if u[k][0] in ("j", "w")]
        if not ks:
            return None, "no glide in the planned token"
        new = join(u[:ks[0]] + u[ks[0] + 1:])
        set_token(p, si, ti, new)
    elif kind == "add_forbidden_liaison":
        c = tgt["consonant"]
        if not ph or u[ph[-1]][0] == c:
            return None, "consonant already realised"
        if ti + 1 >= len(toks) or any(ch in PUNCT for ch in tok):
            return None, "no following word in the same segment"
        new = join(u[:ph[-1] + 1] + [(c, True)] + u[ph[-1] + 1:])
        set_token(p, si, ti, new)
    elif kind == "num_final_s":
        if not ph or u[ph[-1]][0] != "s":
            return None, "final s not planned"
        repl = [] if tgt.get("form") in ("si", "di") else [("z", True)]
        new = join(u[:ph[-1]] + repl + u[ph[-1] + 1:])
        set_token(p, si, ti, new)
    else:
        raise ValueError(kind)
    p["planSha256"] = plan_digest(p)
    return p, {"segment": si, "token": ti, "target": tgt, "before": tok, "after": new}


def drop_pause(plan, rng):
    p = json.loads(json.dumps(plan))
    idx = [k for k, s in enumerate(p["segments"]) if s["type"] == "pause" and s["kind"] in
           ("sentence", "enumeration", "colon", "quote", "counting")]
    if not idx:
        return None, "no required pause"
    k = rng.choice(idx)
    seg = p["segments"].pop(k)
    p["planSha256"] = plan_digest(p)
    return p, {"removedPause": seg, "segmentIndex": k}


def post(data, kind, rng):
    y, rate = read_wav_bytes(data)
    y = y.astype(np.float64)
    if kind == "truncate":
        cut = int(len(y) * rng.uniform(0.6, 0.8))
        return wav_bytes(y[:cut], rate), {"cutAtS": round(cut / rate, 3), "originalS": round(len(y) / rate, 3)}
    if kind == "clip":
        g = 10 ** (rng.uniform(10, 16) / 20)
        return wav_bytes(np.clip(y * g, -1, 1), rate), {"gainDb": round(20 * np.log10(g), 1)}
    if kind == "silence_gap":
        at = int(len(y) * rng.uniform(0.35, 0.65))
        ms = rng.choice([1200, 1600, 2000])
        return wav_bytes(np.concatenate([y[:at], np.zeros(int(rate * ms / 1000)), y[at:]]), rate), {"atS": round(at / rate, 3), "ms": ms}
    raise ValueError(kind)


def main():
    spec_path = sys.argv[1]
    out = "/out"
    os.makedirs(out + "/audio", exist_ok=True)
    prof = load_profile("siwis-07b-poc")
    prov = make_provider(prof)
    planner = Planner(prov)
    no_rules = Planner(prov, disabled_rules=[r.id for r in R.RULES])
    vers = versions()
    git = os.environ.get("TEKA_GIT_COMMIT", "unknown")
    done = set()
    lab_path = out + "/labels.jsonl"
    if os.path.isfile(lab_path):
        done = {json.loads(l)["id"] for l in open(lab_path, encoding="utf-8") if l.strip()}
    lab = open(lab_path, "a", encoding="utf-8")

    def emit(cid, base, kind, label, data, plan, detail, exp):
        sha = sha256(data).hexdigest()
        with open("%s/audio/%s.wav" % (out, sha), "wb") as f:
            f.write(data)
        rec = {"id": cid, "group": base["group"], "text": base["text"], "grade": base["grade"], "kind": kind,
               "label": label, "critical": kind in CRITICAL, "sha256": sha, "file": "audio/%s.wav" % sha,
               "detail": detail, "expect": exp, "planSha256": plan["planSha256"] if plan else None,
               "notForProduction": True, "pipeline": vers, "gitCommit": git}
        lab.write(json.dumps(rec, ensure_ascii=False) + "\n")
        lab.flush()
        print(cid, kind, sha[:12], flush=True)

    for line in open(spec_path, encoding="utf-8"):
        s = json.loads(line)
        rng = random.Random("%d:%s" % (SEED, s["id"]))
        mk = auto_markup(s["text"])
        plan = planner.build_markup("cal:" + s["id"], mk, s["grade"])
        if plan["needsRecording"]:
            continue
        exp = from_plan(plan, vers, s["grade"])
        clean = None
        cid = s["id"] + ":clean"
        if cid not in done:
            clean, _ = render(plan, prov, prof, "calibration:" + cid, git)
            emit(cid, s, "clean", "positive_clean", clean, plan, None, exp)
        for kind in s["corruptions"]:
            cid = "%s:%s" % (s["id"], kind)
            if cid in done:
                continue
            if kind == "old_rules":
                op = no_rules.build_markup("cal:" + cid, mk, s["grade"])
                a = [x["phonemes"] for x in op["segments"] if x["type"] == "speech"]
                b = [x["phonemes"] for x in plan["segments"] if x["type"] == "speech"]
                strip = lambda t: "".join(c for c in t if c not in MARKS + PUNCT)
                if [strip(x) for x in a] == [strip(x) for x in b]:
                    continue
                data, _ = render(op, prov, prof, "calibration:" + cid, git)
                emit(cid, s, kind, "negative_old_rule", data, op,
                     {"oldPhonemes": a, "newPhonemes": b, "rulesClean": [r["rule"] for r in plan["rulesApplied"]]}, exp)
            elif kind in ("truncate", "clip", "silence_gap"):
                if clean is None:
                    clean, _ = render(plan, prov, prof, "calibration:" + s["id"] + ":clean", git)
                data, det = post(clean, kind, rng)
                emit(cid, s, kind, "negative_controlled", data, plan, det, exp)
            elif kind in ("rate_fast", "rate_slow"):
                p2 = dict(prof, lengthScale={g: v * (0.68 if kind == "rate_fast" else 1.6) for g, v in prof["lengthScale"].items()})
                data, _ = render(plan, prov, p2, "calibration:" + cid, git)
                emit(cid, s, kind, "negative_controlled", data, plan, {"lengthScale": p2["lengthScale"][s["grade"]]}, exp)
            elif kind == "drop_pause":
                p2, det = drop_pause(plan, rng)
                if p2:
                    data, _ = render(p2, prov, prof, "calibration:" + cid, git)
                    emit(cid, s, kind, "negative_controlled", data, p2, det, exp)
            elif kind in TARGETED:
                p2, det = corrupt_target(plan, kind, s["target"])
                if p2:
                    data, _ = render(p2, prov, prof, "calibration:" + cid, git)
                    emit(cid, s, kind, "negative_controlled", data, p2, det, exp)
                else:
                    print(cid, "SKIPPED", det, flush=True)
            else:
                p2, det = corrupt(plan, kind, rng)
                if p2:
                    data, _ = render(p2, prov, prof, "calibration:" + cid, git)
                    emit(cid, s, kind, "negative_controlled", data, p2, det, exp)
    lab.close()


if __name__ == "__main__":
    main()
