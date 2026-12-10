"""Evidence -> findings -> status (AUTO_PASS / AUTO_FAIL / HUMAN_REVIEW_REQUIRED / UNVERIFIED).

Thresholds come from config/thresholds.json (ranges DERIVED from human-accepted references by calibrate.py, recorded
with their provenance there; never universal constants). Policy (owner §2, §6): missing a critical error is worse
than an extra review, so
  * AUTO_FAIL   = a supported, specific defect with corroborating evidence (e.g. a word missing in the transcript AND
                  in the phones; clipping; decode error; truncated end; an unexpected long silence).
  * HUMAN_REVIEW_REQUIRED = any unconfirmed or single-source pronunciation anomaly, any category the toolchain does
                  not detect reliably (isolated phonemes, imitations, recording slots, real sounds, prosody
                  preference), or a measurement outside the accepted range.
  * UNVERIFIED  = a required analysis step failed (no expectation, ASR/phone model error) -> never a pass.
  * AUTO_PASS   = every check ran and nothing above was found. NOT a human approval.
"""
from hashlib import sha256
import json
from pathlib import Path

from . import phoneset as P

CONFIG = Path(__file__).resolve().parents[1] / "config" / "thresholds.json"
STATUS_ORDER = ["AUTO_PASS", "HUMAN_REVIEW_REQUIRED", "AUTO_FAIL", "UNVERIFIED"]


def load_thresholds(path=CONFIG):
    t = json.loads(Path(path).read_text(encoding="utf-8"))
    t["_sha256"] = sha256(Path(path).read_bytes()).hexdigest()
    for k in ("recognizerConfusions", "alignKeepScore"):
        if t.get("phones", {}).get(k):
            raise ValueError("phones.%s is no longer allowed (silent downgrade, review 2026-12-09)" % k)
    # re-review 2026-12-09 / Phase 08.2 m1: ALLOWLISTS (a denylist let « minor », « INFO », « none » through):
    # these settings may only keep a finding at review or higher.
    if t.get("phones", {}).get("reviewMinWords", 1) != 1:
        raise ValueError("phones.reviewMinWords must be exactly 1 (single-word anomalies must be reviewed)")
    if t.get("words", {}).get("unconfirmedSeverity", "review") not in UNCONFIRMED_ALLOWED:
        raise ValueError("words.unconfirmedSeverity must be one of %s" % sorted(UNCONFIRMED_ALLOWED))
    # Phase 08.2 m2: the hiatus-word list is a downgrade list; it is fixed in code and may not be extended by config.
    hw = t.get("glides", {}).get("hiatusWords")
    if hw is not None and set(hw) - HIATUS_WORDS:
        raise ValueError("glides.hiatusWords may not be extended without a versioned rule in decide.py")
    return t


UNCONFIRMED_ALLOWED = {"review", "human", "critical"}
# Phase 08.2 m2: words where lingref allows the form with and without the hiatus glide. The exemption applies only to
# the [j] of « qui », « y » (after or before [i]); « voici » [vwasi] keeps its [w]: a lost [w] is a finding.
HIATUS_WORDS = {"qui", "y", "voici"}
HIATUS_WORD_GLIDE = {"qui": {"j"}, "y": {"j"}, "voici": {"j"}}


def F(cat, sev, reason, t=None, expected=None, observed=None, **meas):
    return {"category": cat, "severity": sev, "reason": reason, "time": t, "expected": expected,
            "observed": observed, "measurements": meas or None}


HIATUS_AFTER = {"j": "i", "w": "u"}


def op_class(op, prev_expected=None, next_expected=None):
    """Phone edit -> 'critical' | 'glide' | 'minor'. A glide lost or added (« fille » [fi], « moi » [ma], « oui » [i])
    is a 'glide' edit, reported for review (re-review 2026-12-09); only the documented hiatus glide, [j] inserted after
    [i] / [w] after [u] BEFORE A VOWEL (« il y a » [ilija]), stays minor (Phase 08.2 m3: the next expected phone must
    be a vowel; unknown next phone = not a hiatus)."""
    e, o = op["expected"], op["observed"]
    if op["op"] == "match":
        return None
    if op["op"] in ("del", "ins"):
        p = e or o
        if p == "ə":
            return "minor"
        if p in P.GLIDES:
            if op["op"] == "ins" and prev_expected == HIATUS_AFTER.get(p) and next_expected in P.VOWELS:
                return "minor"
            return "glide"
        return "critical"
    if P.confusable(e, o):
        return "minor"
    # any other substitution, oral vowel included (« deux » [ø]->[ə]), is critical: no data-derived downgrades
    # (review 2026-12-09: recogniser-confusion lists and alignment-presence overrides masked real errors)
    return "critical"


_KEEP = {"score": None}


def phone_words(ev):
    """-> {word index: {'critical': [ops], 'minor': [ops]}}. A missing/substituted EXPECTED phone whose forced-
    alignment posterior is kept as evidence only: it never downgrades an edit (review 2026-12-09)."""
    out = {}
    prev = None
    ops = ev.get("phoneDiff", {}).get("ops", [])
    nxt = [None] * len(ops)  # next EXPECTED phone after each op (for the hiatus-glide check, m3)
    n = None
    for k in range(len(ops) - 1, -1, -1):
        nxt[k] = n
        if ops[k].get("expected"):
            n = ops[k]["expected"]
    for k, op in enumerate(ops):
        c = op_class(op, prev, nxt[k])
        if op.get("expected"):
            prev = op["expected"]
        if c and op["word"] is not None:
            out.setdefault(op["word"], {"critical": [], "minor": [], "glide": []})[c].append(op)
    return out


def _time_of_word(ev, wi):
    wt = ev.get("wordTimes") or {}
    return wt.get(str(wi))


def _rec_time(ev, ops):
    ph = ev.get("phones") or []
    js = [o["recIndex"] for o in ops if o.get("recIndex") is not None and o["recIndex"] < len(ph)]
    if js:
        return [ph[min(js)]["start"], ph[max(js)]["end"]]
    return None


def decide(ev, T):
    item = ev.get("item", {})
    track = item.get("track", "narration")
    fs = []
    a = ev.get("acoustic") or {}
    pr = a.get("probe") or {}
    # ---------------- integrity / format (all tracks)
    if ev.get("errors") and any(e.startswith("acoustic") for e in ev["errors"]):
        fs.append(F("integrity", "critical", "décodage impossible", observed=ev["errors"]))
    if a.get("decodeError") or pr.get("probeError"):
        fs.append(F("integrity", "critical", "erreur de décodage FFmpeg", observed=a.get("decodeError") or pr.get("probeError")))
    if a.get("empty") or a.get("silenceOnly"):
        fs.append(F("integrity", "critical", "fichier vide ou silencieux", observed=a.get("samples")))
    ok_fmt = (pr.get("codec") in T["format"]["codecs"] and pr.get("channels") == 1
              and pr.get("sampleRate") in T["format"]["sampleRates"])
    if pr and not ok_fmt:
        fs.append(F("format", "review", "format inattendu", expected=T["format"], observed=pr))
    cl = a.get("clipping") or {}
    if cl.get("clipRuns3", 0) > T["clipping"]["maxRuns3"] or cl.get("clippedSamples", 0) > T["clipping"]["maxSamples"]:
        fs.append(F("clipping", "critical", "écrêtage", observed=cl, **cl))
    ld = a.get("loudness") or {}
    tp, lu = ld.get("truePeakDbtp"), ld.get("integratedLufs")
    if tp is not None and tp > T["loudness"]["truePeakFailDbtp"]:
        fs.append(F("true_peak", "critical", "crête vraie trop haute", expected="<= %s dBTP" % T["loudness"]["truePeakFailDbtp"], observed=tp))
    elif tp is not None and tp > T["loudness"]["truePeakReviewDbtp"]:
        fs.append(F("true_peak", "review", "crête vraie au-dessus des références acceptées", expected="<= %s" % T["loudness"]["truePeakReviewDbtp"], observed=tp))
    sep = track in ("phoneme", "real_sound")
    if lu is not None and sep:
        # separate track (§8): narration loudness/edge/pause ranges do not apply; level is only an indication
        lo, hi = T["loudness"]["lufsRange"]
        if lu < lo - 2 * T["loudness"]["failMarginLu"] or lu > hi + T["loudness"]["failMarginLu"]:
            fs.append(F("loudness", "review", "niveau très éloigné de la narration (à vérifier à l'écoute)", observed=lu))
    elif lu is not None:
        lo, hi = T["loudness"]["lufsRange"]
        if lu < lo - T["loudness"]["failMarginLu"] or lu > hi + T["loudness"]["failMarginLu"]:
            fs.append(F("loudness", "critical", "niveau sonore hors plage", expected=[lo, hi], observed=lu))
        elif lu < lo or lu > hi:
            fs.append(F("loudness", "review", "niveau sonore hors de la plage des références acceptées", expected=[lo, hi], observed=lu))
    sil = a.get("silence") or {}
    if sil and sep:
        if sil["tailMs"] == 0 and sil["endEdgeDb"] > T["edges"]["abruptEndEdgeDb"]:
            fs.append(F("truncation", "review", "son jusqu'au dernier échantillon (à vérifier à l'écoute)",
                        observed=sil["tailMs"], endEdgeDb=sil["endEdgeDb"]))
    elif sil:
        if sil["tailMs"] < T["edges"]["minTailMs"] and sil["endEdgeDb"] > T["edges"]["abruptEndEdgeDb"]:
            fs.append(F("truncation", "critical", "fin coupée : parole jusqu'au dernier échantillon",
                        t=[sil["speechEnd"], sil["speechEnd"]], expected=">= %d ms de silence final" % T["edges"]["minTailMs"],
                        observed=sil["tailMs"], endEdgeDb=sil["endEdgeDb"]))
        elif sil["tailMs"] < T["edges"]["minTailMs"]:
            fs.append(F("truncation", "review", "silence final très court", observed=sil["tailMs"]))
        if sil["leadMs"] < T["edges"]["minLeadMs"]:
            fs.append(F("truncation", "review", "début abrupt (silence initial très court)", t=[0, sil["speechStart"]],
                        observed=sil["leadMs"]))
        for g in sil.get("internalGaps", []):
            if g["ms"] > T["pauses"]["maxGapFailMs"]:
                fs.append(F("unexpected_silence", "critical", "silence anormalement long au milieu", t=[g["start"], g["end"]],
                            expected="<= %d ms" % T["pauses"]["maxGapFailMs"], observed=g["ms"]))
            elif g["ms"] > T["pauses"]["maxGapReviewMs"]:
                fs.append(F("unexpected_silence", "review", "silence plus long que toutes les pauses acceptées",
                            t=[g["start"], g["end"]], expected="<= %d ms" % T["pauses"]["maxGapReviewMs"], observed=g["ms"]))
    ck = a.get("clicks") or {}
    if ck.get("silentFramesWithJump", 0) > T["clicks"]["maxSilentFramesWithJump"]:
        fs.append(F("click", "review", "clic ou raccord dans un silence", observed=ck))
    # ---------------- separate tracks: targeted human validation (owner §8)
    if track in ("phoneme", "real_sound"):
        fs.append(F("human_track", "human", "phonème isolé / son réel : validation humaine ciblée obligatoire (§8)"))
        return finish(fs, ev, T)
    exp = ev.get("expect")
    if exp is None or "asr" not in ev or "phoneDiff" not in ev:
        fs.append(F("analysis", "unverified", "analyse incomplète", observed=ev.get("errors")))
        return finish(fs, ev, T)
    for s in exp.get("slots", []):
        fs.append(F("phoneme_slot", "human", "emplacement de son/phonème (%s) : jamais jugé automatiquement" % s["soundId"],
                    t=_time_of_word(ev, s["afterWord"])))
    if any(w.get("imitation") for w in exp["words"]):
        fs.append(F("imitation", "human", "imitation / onomatopée : jugée à l'écoute"))
    hr = exp.get("humanReview") or []
    if hr:  # lingref human-review forms (names, onomatopoeia, spelled syllables): never auto-failed, always heard
        fs.append(F("human_form", "human", "forme à valider à l'écoute (nom propre, onomatopée, syllabe épelée)",
                    observed=sorted({"%s (%s)" % (h.get("surface"), h.get("rule_id")) for h in hr})))
    # ---------------- words + phones
    pw = phone_words(ev)
    words = exp["words"]
    sens = {i for i, w in enumerate(words) if w.get("rule")}
    wd = [d for d in ev.get("wordDiff", []) if d["type"] != "soft"]
    soft = [d for d in ev.get("wordDiff", []) if d["type"] == "soft"]
    if soft and not exp.get("slots"):
        fs.append(F("soft_word", "human", "graphie de son / imitation : vérification à l'écoute",
                    observed=[(d["expected"], d["observed"]) for d in soft]))
    ref_words = ev["asr"]["refWords"]
    confirmed_words = set()
    for d in wd:
        wi = _map_ref_word(d.get("refIndex"), ref_words, words)
        crit = pw.get(wi, {}).get("critical", []) if wi is not None else []
        conf = len(crit) >= T["words"]["confirmPhones"]
        if d["type"] in ("extra", "repeated"):
            # an inserted word must be backed by INSERTED phones (not by any phone edit elsewhere in the file)
            ins_crit = sum(1 for v in pw.values() for o in v["critical"] if o["op"] == "ins")
            conf = ins_crit >= T["words"]["confirmPhonesInsertion"]
        tt = _time_of_word(ev, wi) if wi is not None else None
        sev = "critical" if conf else T["words"].get("unconfirmedSeverity", "review")
        if d["type"] == "extra" and (soft or any(w.get("humanReview") or w.get("imitation") for w in words)):
            # transcribers split names / spelled sounds into extra words (« Oka » -> « au cas », « sss » -> « c'est »):
            # never auto-failed when the text holds a human-review form (coordinator 2026-12-09)
            sev = "human" if conf else sev
        if wi is not None and wi < len(words) and (words[wi].get("humanReview") or words[wi].get("imitation")):
            sev = "human"
        if conf and wi is not None:
            confirmed_words.add(wi)
        fs.append(F("word_" + d["type"], sev, ("mot %s (transcription + phonèmes)" if conf else
                                              "mot %s selon la transcription seule (non confirmé)") % _fr(d["type"]),
                    t=tt, expected=d.get("expected"), observed=d.get("observed")))
    n_crit_words = 0
    pending = []
    for wi, v in sorted(pw.items()):
        if not v["critical"] or wi in confirmed_words:
            continue
        w = words[wi] if wi < len(words) else {"spoken": "?", "variants": []}
        if w.get("humanReview") or w.get("imitation"):
            fs.append(F("human_form", "human", "écart phonémique sur une forme à valider à l'écoute",
                        t=_rec_time(ev, v["critical"]), expected="%s /%s/" % (w["spoken"], "|".join(w["variants"])),
                        observed=[[o["op"], o["expected"], o["observed"]] for o in v["critical"]]))
            continue
        n_crit_words += 1
        kinds = sorted({o["op"] for o in v["critical"]})
        cat = ("phone_missing" if kinds == ["del"] else "phone_added" if kinds == ["ins"] else "phone_substituted")
        at_end = any((o["op"] == "ins") or (o["refIndex"] is not None and _is_last_phone(ev, o, wi)) for o in v["critical"])
        if w.get("liaisonAfter") in ("obligatory", "optional", "forbidden") and at_end and \
                all((o["expected"] or o["observed"]) in P.CONSONANTS for o in v["critical"]):
            cat = "liaison"
        sensitive = is_sensitive(w)
        pending.append((wi, w, v, cat, sensitive))
    n_sens = sum(1 for p in pending if p[4])
    route = n_sens >= 1 or len(pending) >= T["phones"].get("reviewMinWords", 1)
    for wi, w, v, cat, sensitive in pending:
        fs.append(F(cat, "review" if route else "info",
                    "phonèmes différents de la prononciation attendue" + (" (mot sensible : %s)" % w.get("rule") if sensitive else ""),
                    t=_rec_time(ev, v["critical"]) or _time_of_word(ev, wi), expected="%s /%s/" % (w["spoken"], "|".join(w["variants"])),
                    observed=[[o["op"], o["expected"], o["observed"]] for o in v["critical"]],
                    sensitive=sensitive, requestOk=w.get("requestOk", True)))
    hiatus = set(T.get("glides", {}).get("hiatusWords", [])) & HIATUS_WORDS
    for wi, v in sorted(pw.items()):
        if not v.get("glide") or wi in confirmed_words:
            continue
        w = words[wi] if wi < len(words) else {"spoken": "?", "variants": []}
        nw = _norm(w.get("display") or w.get("spoken"))
        # Phase 08.2 m2: phone-level exemption only (the hiatus [j] of « qui », « y », « voici »); any other glide edit
        # on these words (« voici » without its [w]) is still a finding.
        ops = [o for o in v["glide"] if not (nw in hiatus and (o["expected"] or o["observed"]) in HIATUS_WORD_GLIDE[nw])]
        if not ops:
            continue
        sev = "human" if (w.get("humanReview") or w.get("imitation")) else "review"
        fs.append(F("glide", sev, "semi-voyelle [j]/[w] perdue ou ajoutée", t=_rec_time(ev, ops) or _time_of_word(ev, wi),
                    expected="%s /%s/" % (w["spoken"], "|".join(w["variants"])),
                    observed=[[o["op"], o["expected"], o["observed"]] for o in ops]))
    if n_crit_words >= T["phones"]["failCriticalWords"]:
        fs.append(F("phones_many", "critical", "nombreux écarts phonémiques (%d mots)" % n_crit_words, observed=n_crit_words))
    # ---------------- rate + pauses (ranges derived from accepted references)
    _rate_pause(ev, exp, T, fs)
    # ---------------- categories the automatic check cannot judge reliably: always heard by a person
    hit = unreliable_hits(exp, T)
    if hit:
        fs.append(F("unreliable_category", "review", "catégorie non fiable : écoute humaine obligatoire",
                    observed=hit, categories=sorted({h["category"] for h in hit})))
    return finish(fs, ev, T)


SENSITIVE_RULE_PREFIXES = ("LR-NUM", "LR-PLUS", "LR-LIAISON-OBLIG", "LR-LIAISON-FORBIDDEN-TU", "LR-HOMOGRAPH",
                           "LR-LETTER", "LR-FOREIGN", "NUM-", "PLUS-", "LIAISON-TU", "OU-FINAL")


def is_sensitive(w):
    """Pronunciation-sensitive word: numbers, « plus », obligatory/excluded liaisons, homographs, letter names,
    foreign-phone risks, or a synthesis request lingref judged wrong (request_ok false)."""
    if not w.get("requestOk", True):
        return True
    rules = (w.get("rule") or "").split(",")
    if any(r.startswith(SENSITIVE_RULE_PREFIXES) for r in rules):
        return True
    return w.get("liaisonAfter") == "obligatory"


def _norm(s):
    """Surface normalisation for list matching: lower case, typographic apostrophes, every non-letter/digit stripped
    from both ends (« (deux) », « deux, », « « deux » », « l'un » -> « un »)."""
    s = (s or "").lower().replace("’", "'").replace("ʼ", "'")
    s = s.split("'")[-1] if "'" in s.strip("'") else s
    i, j = 0, len(s)
    while i < j and not s[i].isalnum():
        i += 1
    while j > i and not s[j - 1].isalnum():
        j -= 1
    return s[i:j]


def unreliable_hits(exp, T):
    """Words whose lingref rules put them in a category documented as NOT reliably detected (config: unreliable).
    A category matches by rule prefix, liaison kind, surface (normalised), digits, surface+liaison kind
    (« quand », « tout » before a vowel), or a word sequence (« un par un », « une seule »)."""
    U = T.get("unreliable", {})
    out = []
    ws = (exp or {}).get("words", [])
    norm = [_norm(w.get("display") or w.get("spoken")) for w in ws]
    for wi, w in enumerate(ws):
        rules = [r for r in (w.get("rule") or "").split(",") if r]
        for cat, spec in U.get("categories", {}).items():
            sl = spec.get("surfaceLiaison", {})
            if any(r.startswith(tuple(spec.get("rulePrefixes", []))) and r not in spec.get("exclude", [])
                   for r in rules) or (spec.get("liaisonAfter") and w.get("liaisonAfter") in spec["liaisonAfter"]) \
                    or (norm[wi] in spec.get("surfaces", [])) \
                    or (norm[wi] in sl and w.get("liaisonAfter") in sl[norm[wi]]) \
                    or (spec.get("digits") and any(ch.isdigit() for ch in (w.get("display") or ""))) \
                    or any(norm[wi:wi + len(q)] == q for q in spec.get("sequences", [])):
                out.append({"category": cat, "word": w.get("display"), "index": wi})
                break
    return out


def _is_last_phone(ev, o, wi):
    ops = ev["phoneDiff"]["ops"]
    later = [x for x in ops if x["word"] == wi and x["refIndex"] is not None and x["refIndex"] > o["refIndex"]]
    return not later


def _fr(t):
    return {"missing": "manquant", "extra": "en trop", "substituted": "remplacé", "repeated": "répété",
            "truncated": "tronqué (fin)"}.get(t, t)


def _map_ref_word(ri, ref_words, words):
    """normalised-text word index -> expectation word index (by cumulative normalised forms)."""
    if ri is None:
        return None
    from .textnorm import words as tw
    k = 0
    for wi, w in enumerate(words):
        n = len(tw(w["spoken"])) or 1
        if ri < k + n:
            return wi
        k += n
    return len(words) - 1 if words else None


def _rate_pause(ev, exp, T, fs):
    sil = (ev.get("acoustic") or {}).get("silence")
    if not sil:
        return
    grade = (ev.get("item") or {}).get("grade") or "GS"
    gaps = sil.get("internalGaps", [])
    speech_s = sil["speechEnd"] - sil["speechStart"] - sum(g["ms"] for g in gaps) / 1000
    n = ev.get("expectedPhones") or 0
    if n >= 8 and speech_s > 0:
        msp = speech_s * 1000 / n
        lo, hi = T["rate"]["msPerPhone"][grade]
        ev["rateMsPerPhone"] = round(msp, 1)
        if msp < lo * (1 - T["rate"]["failMargin"]) or msp > hi * (1 + T["rate"]["failMargin"]):
            fs.append(F("rate", "critical", "débit très éloigné des références acceptées (%s)" % grade, expected=[lo, hi], observed=round(msp, 1)))
        elif msp < lo or msp > hi:
            fs.append(F("rate", "review", "débit hors de la plage des références acceptées (%s)" % grade, expected=[lo, hi], observed=round(msp, 1)))
    wt = ev.get("wordTimes") or {}
    for p in exp.get("pauses", []):
        if not p["required"]:
            continue
        a, b = wt.get(str(p["afterWord"])), wt.get(str(p["afterWord"] + 1))
        if not a or not b:
            continue
        lo, hi = a[1] - 0.06, b[0] + 0.06
        best = max([min(g["end"], hi) - max(g["start"], lo) for g in gaps] + [0.0]) * 1000
        need = T["pauses"]["minMsByKind"].get(p["kind"], T["pauses"]["minMsByKind"]["default"])
        if best < need:
            fs.append(F("pause_missing", "review", "pause attendue (%s) absente ou trop courte" % p["kind"], t=[a[1], b[0]],
                        expected=">= %d ms" % need, observed=round(best)))


def finish(fs, ev, T):
    sev = {f["severity"] for f in fs}
    if "unverified" in sev:
        st = "UNVERIFIED"
    elif "critical" in sev:
        st = "AUTO_FAIL"
    elif sev & {"review", "human"}:
        st = "HUMAN_REVIEW_REQUIRED"
    else:
        st = "AUTO_PASS"
    return {"status": st, "findings": fs, "thresholdsSha256": T.get("_sha256"),
            "note": "AUTO_PASS n'est jamais une validation humaine"}
