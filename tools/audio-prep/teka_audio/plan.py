"""Narration plan: canonical displayed text -> spoken chunks + pedagogical pauses + recording slots.

The plan is pure data (JSON) and fully explains what will be synthesized: every chunk carries the exact phoneme string
given to the engine, every word shows espeak's in-context phonemes, the final phonemes and the rule that changed them.
The displayed text is never altered.
"""
from hashlib import sha256
import json
from pathlib import Path
import re

from . import rules as R
from .numbers import is_number_word, spoken_number
from .text import NUMBER, PUNCT, QCLOSE, QOPEN, WORD, normalize_word, onset_class, tokenize

CONFIG = Path(__file__).resolve().parent.parent / "config"
PAUSES = json.loads((CONFIG / "pauses.json").read_text(encoding="utf-8"))
SOUNDS = json.loads((CONFIG / "real-sounds.json").read_text(encoding="utf-8"))
LEX = json.loads((CONFIG / "lexicon.json").read_text(encoding="utf-8"))

MARKS = "ˈˌ-ː"
LIAISON_CONSONANTS = "ztnpʁkɡ"
VOWELS = set("aeiouyɛɔøœəɑɐ")
LIST_DETERMINERS = {"un", "une", "des", "le", "la", "les", "l'", "du", "de", "d'", "mon", "ma", "mes", "ton", "ta", "tes",
                    "son", "sa", "ses", "ce", "cet", "cette", "ces", "notre", "nos", "votre", "vos", "leur", "leurs"}
SPLIT_KINDS = ("sentence", "colon", "semicolon", "quote", "enumeration", "counting", "ellipsis", "micro", "explicit")
PLAN_SCHEMA = "teka-v2-narration-plan/1"


def base(ph):
    return "".join(c for c in ph if c not in MARKS)


def is_letter_name(toks, i):
    """A single capital letter used as a letter name (« la lettre T », « Le I »), not the verb « A » or « À »."""
    t = toks[i].text
    return toks[i].kind == WORD and len(t) == 1 and t.isupper() and t not in ("A", "À", "Y")


def _slot_for(token):
    if not token.quoted:
        return None
    w = normalize_word(token.text)
    for sid, s in SOUNDS["sounds"].items():
        if w in s.get("textForms", []):
            return sid
    return None


def annotation_decision(a):
    """Narration-markup annotation -> a forced rule decision (letter names, explicit IPA), or None."""
    if a is None:
        return None
    if a["kind"] == "letter":
        return R.Decision("LETTER-NAME", "phonemes", a["phonemes"], "nom de la lettre « %s » (balise {lettre:}) : jamais "
                          "le phonème" % a["value"], ["config/lexicon.json letterNames", "OWN-2026-12-08-PHONEME-NOT-LETTER"])
    if a["kind"] == "ipa":
        return R.Decision("MARKUP-IPA", "phonemes", a["phonemes"], "phonèmes imposés par la balise {ipa:} (choix d'auteur "
                          "relu)", ["narration markup"])
    return None


def _generic_slot(sid, ann):
    if sid in SOUNDS["sounds"]:
        return SOUNDS["sounds"][sid]
    return {"label": sid, "request": "REQ-" + sid.upper().replace(".", "-"), "status": "needs_recording",
            "spec": "voir config/real-sounds.json", "why": "balise %s" % ann.get("raw", "")}


class Planner:
    def __init__(self, provider, policy=PAUSES, disabled_rules=(), antihiss_ply=False):
        self.p = provider
        self.disabled = tuple(disabled_rules)
        # p082.2 (selective regeneration only): every [ply] request written plyː. Measured: the siwis voice adds
        # 60-265 ms of [s]-like frication to a bare [ply] phrase-finally and, in some contexts, mid-phrase (« le plus
        # petit »: 60-70 ms inside the aligned [y], 3/3 seeds); plyː: 0 in 33 mid-phrase + 18 phrase-final renders,
        # /y/ +12 ms median mid-phrase (evidence phase082/speech/midply). Off by default: no request change elsewhere.
        self.antihiss_ply = antihiss_ply
        self.policy = policy
        self._std = {}
        self._pair = {}

    # ---- phonemizer helpers (cached) ----
    def standalone(self, word):
        if word not in self._std:
            self._std[word] = " ".join(self.p.phonemize(word)).strip(" .,;:!?")
        return self._std[word]

    def liaison_between(self, a, b):
        """Liaison consonant espeak puts at the end of word a before word b, or ''."""
        key = (a, b)
        if key not in self._pair:
            out = [w for w in re.split(r"\s+", re.sub(r"[.,;:!?]", " ", " ".join(self.p.phonemize(a + " " + b)))) if w]
            std = base(self.standalone(a))
            c = ""
            if len(out) == 2 and base(out[0]) != std and base(out[0])[:-1] == std and base(out[0])[-1] in LIAISON_CONSONANTS:
                c = base(out[0])[-1]
            self._pair[key] = c
        return self._pair[key]

    # ---- plan ----
    def build_markup(self, uid, markup, grade, source=None):
        """Narration markup (teka_audio.markup) -> plan. Records the markup, its digest and the lexicon/rule versions."""
        from .markup import markup_sha, strip, to_planner_input, versions
        text, ann, pauses = to_planner_input(markup)
        plan = self.build(uid, text, grade, source, annotations=ann, pauses=pauses, display=strip(markup))
        plan["narrationMarkup"] = markup
        plan["markupSha256"] = markup_sha(markup)
        plan["pronunciation"] = versions()
        plan["planSha256"] = plan_digest(plan)
        return plan

    def build(self, uid, text, grade, source=None, annotations=None, pauses=None, display=None):
        g = self.policy["grades"][grade]
        toks = tokenize(text)
        spoken = {}
        for i, t in enumerate(toks):
            if t.kind == NUMBER:
                spoken[i] = spoken_number(t.text)
        mref = (source or {}).get("mediaRef") if isinstance(source, dict) else None
        ctx = R.Context(toks, spoken, std=self.standalone, media=mref.rsplit("@", 1)[0] if mref else None)
        widx = [i for i, t in enumerate(toks) if t.kind in (WORD, NUMBER)]
        ann = {i: annotations[toks[i].start] for i in widx if annotations and toks[i].start in annotations}
        self._ann = ann
        slots = {}
        for i in widx:
            a = ann.get(i)
            slots[i] = a["soundId"] if a and a["kind"] in ("phoneme", "real_sound") else (None if a else _slot_for(toks[i]))
        decisions = {i: (None if slots[i] else (annotation_decision(ann.get(i)) or R.decide(ctx, i, self.disabled)))
                     for i in widx}
        imit = [(off, a["end"]) for off, a in (annotations or {}).items() if a["kind"] == "imitation"]
        warnings = []

        # boundaries between consecutive words
        bounds = {}
        explicit_ms = {}
        for a, b in zip(widx, widx[1:]):
            bounds[(a, b)] = self._boundary(toks, ctx, widx, a, b, spoken)
            hit = [ms for off, ms in (pauses or {}).items() if toks[a].end <= off <= toks[b].start]
            if hit:
                bounds[(a, b)] = ("explicit", "markup {pause:%d}" % hit[0])
                explicit_ms[(a, b)] = hit[0]
        # recording slots are always isolated by quote boundaries
        for (a, b), kind in list(bounds.items()):
            if (slots[a] or slots[b]) and kind[0] == "none":
                bounds[(a, b)] = ("quote", "recording slot")
        # liaison guard for non-punctuation (micro) pauses
        for (a, b), (kind, why) in list(bounds.items()):
            if kind == "micro":
                c = self.liaison_between(ctx.spoken.get(a, toks[a].text), ctx.spoken.get(b, toks[b].text))
                if c:
                    bounds[(a, b)] = ("none", "micro pause refused: liaison [%s] links the words" % c)
                    warnings.append("pause after %r refused: liaison" % toks[a].text)

        # chunks
        segments = []
        cur = []
        for n, i in enumerate(widx):
            if slots[i]:
                if cur:
                    segments.append(("speech", cur))
                    cur = []
                segments.append(("slot", i))
            else:
                cur.append(i)
            if n + 1 < len(widx):
                kind, why = bounds[(i, widx[n + 1])]
                if kind in SPLIT_KINDS:
                    if cur:
                        segments.append(("speech", cur))
                        cur = []
                    segments.append(("pause", kind, why, explicit_ms.get((i, widx[n + 1]))))
        if cur:
            segments.append(("speech", cur))

        out = []
        rules_applied = []
        for seg in segments:
            if seg[0] == "pause":
                out.append({"type": "pause", "ms": seg[3] if seg[1] == "explicit" else g[seg[1]], "kind": seg[1],
                            "reason": seg[2]})
            elif seg[0] == "slot":
                sid = slots[seg[1]]
                a = ann.get(seg[1], {})
                s = _generic_slot(sid, a)
                out.append({"type": "recording_slot", "soundId": sid, "display": a.get("raw", toks[seg[1]].text),
                            "nature": {"phoneme": "phoneme (sustained sound, never the letter name)",
                                       "real_sound": "real recording (licensed), never synthesized"}.get(
                                a.get("kind"), "recording slot"), "label": s["label"],
                            "request": s["request"], "status": s["status"], "spec": s["spec"], "why": s["why"],
                            "previewSilenceMs": 900})
            else:
                sp, applied = self._speech(toks, ctx, seg[1], decisions, warnings)
                out.append(sp)
                rules_applied += applied
        # merge consecutive pauses (keep the longest) and drop leading/trailing pauses
        merged = []
        for s in out:
            if s["type"] == "pause" and merged and merged[-1]["type"] == "pause":
                if s["ms"] > merged[-1]["ms"]:
                    merged[-1] = s
                continue
            merged.append(s)
        while merged and merged[0]["type"] == "pause":
            merged.pop(0)
        while merged and merged[-1]["type"] == "pause":
            merged.pop()
        for seg_ in merged:
            if seg_["type"] == "speech":
                for w in seg_["words"]:
                    w["imitation"] = any(s0 <= w.get("offset", -1) < e0 for s0, e0 in imit)
                seg_["imitation"] = any(w["imitation"] for w in seg_["words"])
        plan = {"schema": PLAN_SCHEMA, "id": uid, "grade": grade, "displayText": display or text, "source": source,
                "spokenText": " ".join(ctx.spoken.get(i, toks[i].text) for i in widx),
                "lead_ms": g["lead"], "tail_ms": g["tail"], "segments": merged, "rulesApplied": rules_applied,
                "warnings": warnings, "disabledRules": list(self.disabled),
                "needsRecording": [s["soundId"] for s in merged if s["type"] == "recording_slot"]}
        if self.antihiss_ply:  # only then: default plans (and their digests) are unchanged
            plan["antihissPly"] = True
        plan["planSha256"] = plan_digest(plan)
        return plan

    def _boundary(self, toks, ctx, widx, a, b, spoken):
        between = toks[a + 1:b]
        puncts = [t.text for t in between if t.kind == PUNCT]
        quotes = [t for t in between if t.kind in (QOPEN, QCLOSE)]
        if any(p in (".", "!", "?") for p in puncts):
            return ("sentence", "end of sentence")
        if any(p in ("…", "...") for p in puncts):
            return ("ellipsis", "suspension « … » (espeak glues the words otherwise)")
        if ":" in puncts:
            return ("colon", "instruction colon « : »")
        if ";" in puncts:
            return ("semicolon", "« ; »")
        if quotes:
            q = self._quoted_len(toks, a, b)
            if q is not None and q <= self.policy["quotedShortMaxWords"]:
                return ("quote", "short quoted word or syllable")
        if "," in puncts:
            kind = self._enumeration(toks, ctx, widx, a, b)
            if kind:
                return (kind, "comma in an enumeration")
            return ("none", "ordinary comma: model pause only")
        # owner micro pauses (sentence-initial word)
        prev = ctx.prev_index(a)
        initial = prev is None or toks[a].sentence != toks[prev].sentence
        for m in self.policy["microPauses"]:
            if m["position"] == "sentence_initial" and initial and normalize_word(toks[a].text) == m["after"]:
                return ("micro", m["id"])
            if m["after"] == "<letter-name>" and (is_letter_name(toks, a) or
                                                  getattr(self, "_ann", {}).get(a, {}).get("kind") == "letter"):
                return ("micro", m["id"])
        return ("none", "")

    def _quoted_len(self, toks, a, b):
        """Length in words of the short quoted span touching the boundary a|b, if any."""
        def span(start, step):
            n = 0
            k = start
            while 0 <= k < len(toks):
                t = toks[k]
                if t.kind in (WORD, NUMBER):
                    if not t.quoted:
                        return None
                    n += 1
                elif t.kind in (QOPEN, QCLOSE):
                    return n
                elif t.kind == PUNCT and t.text in (".", "!", "?"):
                    pass
                k += step
            return n
        lens = []
        if toks[a].quoted:
            lens.append(span(a, -1))
        if toks[b].quoted:
            lens.append(span(b, 1))
        lens = [x for x in lens if x]
        return max(lens) if lens else None

    def _enumeration(self, toks, ctx, widx, a, b):
        """'counting' / 'enumeration' if the comma at a|b separates items of a list of short items, else None."""
        # collect the comma-separated run inside the current clause group (stop at . ! ? : ; … and quotes)
        def item_words(start, step):
            items, cur = [], []
            k = start
            while 0 <= k < len(toks):
                t = toks[k]
                if t.kind == PUNCT and t.text in (".", "!", "?", ":", ";", "…", "..."):
                    break
                if t.kind == PUNCT and t.text == ",":
                    items.append(cur)
                    cur = []
                elif t.kind in (WORD, NUMBER):
                    cur.append(ctx.spoken.get(k, t.text))
                k += step
            items.append(cur)
            return items
        left = item_words(a, -1)
        right = item_words(b, 1)
        items = [list(reversed(x)) for x in reversed(left)] + right
        # 07-D: a final « X et Y » / « X ou Y » is two items (« M, L, S et R », « des pommes, des poires et des
        # bananes »): no pause is added at « et », only at the commas
        split = []
        for x in items:
            cur = []
            for w in x:
                if normalize_word(w) in ("et", "ou") and cur:
                    split.append(cur)
                    cur = []
                else:
                    cur.append(w)
            split.append(cur)
        items = [x for x in split if x]
        if len(items) < 2:
            return None
        if all(len(x) == 1 and (is_number_word(normalize_word(x[0])) or x[0].isdigit()) for x in items):
            return "counting"
        mx = self.policy["enumerationMaxItemWords"]
        if len(items) >= 3 and all(len(x) <= mx for x in items):
            return "enumeration"
        # 07-D.1: a list of noun phrases introduced by a verb without a colon (« Je vois un chat, un chien et une
        # poule ») : the first item carries the lead words, so it is longer. Counted as an enumeration only when the
        # structure is parallel: every later item is a short determiner + noun group and the first item ENDS with one
        # of the same length (a clause comma such as « Quand il pleut, Oka court, saute et rit » is not a list).
        if len(items) >= 3 and all(len(x) <= mx for x in items[1:]) and \
                all(normalize_word(x[0]) in LIST_DETERMINERS or is_number_word(normalize_word(x[0])) for x in items[1:]):
            k = len(items[1])
            tail = items[0][-k:]
            if len(items[0]) > k and (normalize_word(tail[0]) in LIST_DETERMINERS or is_number_word(normalize_word(tail[0]))):
                return "enumeration"
        return None

    def _groups(self, toks, ctx, idxs):
        groups = []
        merge = False
        multi = [[normalize_word(w) for w in g] for g in LEX["multiwordGroups"]]
        k = 0
        while k < len(idxs):
            i = idxs[k]
            w = normalize_word(ctx.spoken.get(i, toks[i].text))
            matched = None
            for g in multi:
                n = len(g)
                ws = [normalize_word(ctx.spoken.get(j, toks[j].text)) for j in idxs[k:k + n]]
                if ws == g:
                    matched = idxs[k:k + n]
                    break
            if merge:
                groups[-1].append(i)
            elif matched:
                groups.append(list(matched))
                k += len(matched)
                merge = normalize_word(toks[matched[-1]].text).endswith("'")
                continue
            else:
                groups.append([i])
            merge = w.endswith("'")
            k += 1
        return groups

    def _speech(self, toks, ctx, idxs, decisions, warnings):
        # text of the chunk with its internal commas and the terminal punctuation
        parts = []
        for n, i in enumerate(idxs):
            parts.append(ctx.spoken.get(i, toks[i].text))
            nxt = idxs[n + 1] if n + 1 < len(idxs) else None
            stop = nxt if nxt is not None else len(toks)
            ps = [t.text for t in toks[i + 1:stop] if t.kind == PUNCT]
            if nxt is not None and "," in ps:
                parts[-1] += ","
        last = idxs[-1]
        follow = []
        for t in toks[last + 1:]:
            if t.kind in (WORD, NUMBER):
                break
            if t.kind == PUNCT:
                follow.append(t.text)
        if any(p in ("?", "!") for p in follow):
            term = [p for p in follow if p in ("?", "!")][0]
        elif "." in follow:
            term = "."
        elif ":" in follow:
            term = ":"
        else:
            term = ","
        nxt_exists = any(t.kind in (WORD, NUMBER) for t in toks[last + 1:])
        if not nxt_exists and term == ",":
            term = "."
        text = " ".join(parts).replace("' ", "'").replace("’ ", "’")
        groups = self._groups(toks, ctx, idxs)
        gtext = ["".join(ctx.spoken.get(i, toks[i].text) if toks[i].text[-1] in "'’" else ctx.spoken.get(i, toks[i].text) + " "
                         for i in g).strip() for g in groups]
        raw = " ".join(self.p.phonemize(text + term))
        pw = [w for w in re.split(r"\s+", re.sub(r"[.,;:!?]", " ", raw)) if w]
        mapping = "chunk"
        if len(pw) != len(groups):
            mapping = "pairwise-fallback"
            warnings.append("espeak word mapping fallback in chunk %r" % text)
            pw = []
            for n, gt in enumerate(gtext):
                ph = self.standalone(gt)
                if n + 1 < len(gtext):
                    c = self.liaison_between(gt, gtext[n + 1])
                    if c:
                        ph = ph + c
                pw.append(ph)
        words = []
        applied = []
        for n, g in enumerate(groups):
            ctxph = pw[n]
            final = ctxph
            rule = None
            note = ""
            for i in g:
                d = decisions.get(i)
                if d is None:
                    continue
                if len(g) > 1 and d.rule == "NAME-REF" and base(ctxph).endswith(base(d.phonemes)):
                    continue  # p083: « d'Oka » already carries the approved name phonemes (only NAME-REF, so other
                    # rules' plans and digests are unchanged)
                if len(g) > 1:
                    warnings.append("rule %s on %r skipped: word is part of an elided/multiword group" % (d.rule, toks[i].text))
                    continue
                if d.kind == "phonemes":
                    final = d.phonemes
                elif d.kind == "ensure":
                    # p082.1: assert-and-fix: espeak's in-context form is kept when it already has the expected
                    # phonemes (no request change), replaced otherwise
                    if base(ctxph) == base(d.phonemes):
                        continue
                    final = d.phonemes
                elif d.kind == "drop_liaison":
                    std = base(self.standalone(gtext[n]))
                    b = base(ctxph)
                    if b != std and b[:-1] == std and b[-1] in LIAISON_CONSONANTS:
                        final = ctxph[:-1] if ctxph[-1] == b[-1] else ctxph.replace(b[-1], "", 1)
                    else:
                        continue  # nothing to drop: rule not applicable here
                elif d.kind == "make_liaison":
                    # p082.3: keep espeak's liaison consonant when it is there; add it when it is not
                    std = base(self.standalone(gtext[n]))
                    b = base(ctxph)
                    if b == std + d.phonemes:
                        final = ctxph
                    elif b == std:
                        final = ctxph + d.phonemes
                    else:
                        raise ValueError("make_liaison: unexpected in-context form %r for %r" % (ctxph, gtext[n]))
                elif d.kind == "hold_final":
                    nxt = base(pw[n + 1])[:1] if n + 1 < len(pw) else ""
                    if base(ctxph)[-1:] == "z" and nxt in VOWELS:
                        final = ctxph + "ː"
                    else:
                        continue
                elif d.kind == "hold_stop":
                    nxt = base(pw[n + 1])[:1] if n + 1 < len(pw) else ""
                    if base(ctxph)[-1:] in R.VOICED_STOPS and nxt in R.VOICELESS:
                        final = ctxph + "ː"
                    else:
                        continue
                rule = d.rule
                note = d.note
                applied.append({"rule": d.rule, "word": toks[i].text, "offset": toks[i].start, "espeak": ctxph,
                                "final": final, "changed": base(final) != base(ctxph) or final != ctxph,
                                "note": d.note, "sources": d.sources})
            if self.antihiss_ply and len(g) == 1 and toks[g[0]].text.lower() == "plus" and base(final) == "ply" \
                    and "ː" not in final:
                applied.append({"rule": "PLUS-ANTIHISS-REGEN", "word": toks[g[0]].text, "offset": toks[g[0]].start,
                                "espeak": ctxph, "final": "plyː", "changed": True,
                                "note": "selective regeneration: [ply] written plyː (anti-[s] form, same phonemes)",
                                "sources": ["evidence: phase082/speech/midply", "evidence: phase07b1/audio/diagnostics"]})
                final, rule, note = "plyː", rule or "PLUS-ANTIHISS-REGEN", note or "anti-[s] form"
            words.append({"display": " ".join(toks[i].text for i in g), "spoken": gtext[n], "espeak": ctxph,
                          "final": final, "rule": rule, "note": note, "offset": toks[g[0]].start})
        # rebuild the phoneme string, keeping internal commas
        out = []
        for n, (g, wd) in enumerate(zip(groups, words)):
            s = wd["final"]
            last_i = g[-1]
            nxt = groups[n + 1][0] if n + 1 < len(groups) else None
            if nxt is not None and any(t.kind == PUNCT and t.text == "," for t in toks[last_i + 1:nxt]):
                s += ","
            out.append(s)
        # HIATUS-NASAL-JOIN (07-B.1, owner I-PS-INTRO « rythme peu naturel »): a nasal vowel followed, without
        # punctuation, by a word with an aspirated h (« en haut ») made the model stretch the hiatus: about 700 ms for
        # « en haut » at PS pace (gap 139-151 ms + long vowels, measured). Writing the two words without a space keeps
        # the hiatus (no liaison) and removed the gap (2,624 -> 2,473 ms for the chunk).
        joined = []
        for n in range(len(out) - 1):
            g, nxt = groups[n], groups[n + 1]
            if out[n].endswith("\u0303") and onset_class(ctx.spoken.get(nxt[0], toks[nxt[0]].text)) == "h_aspire" \
                    and len(nxt) == 1 and len(g) == 1:
                joined.append(n)
                applied.append({"rule": "HIATUS-NASAL-JOIN", "word": toks[g[-1]].text + " " + toks[nxt[0]].text,
                                "offset": toks[g[-1]].start, "espeak": out[n] + " " + out[n + 1],
                                "final": out[n] + out[n + 1], "changed": True,
                                "note": "voyelle nasale + h aspiré dans le même groupe : mots liés sans espace (sans "
                                        "liaison), la synthèse étirait l'hiatus (owner 07-B I-PS-INTRO)",
                                "sources": ["owner 07-B I-PS-INTRO", "evidence: phase07b1/audio/diagnostics"]})
        phon = ""
        for n, s in enumerate(out):
            phon += s + ("" if n in joined or n == len(out) - 1 else " ")
        phon += term
        return ({"type": "speech", "text": text, "terminal": term, "phonemes": phon, "espeakRaw": raw,
                 "mapping": mapping, "words": words}, applied)


def plan_digest(plan):
    body = {k: v for k, v in plan.items() if k != "planSha256"}
    return sha256(json.dumps(body, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()
