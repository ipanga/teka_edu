"""Narration markup: the separately reviewed authoring field that says HOW a displayed text is spoken.

The displayed text is never changed. The narration markup is the displayed text plus explicit tags:

    {lettre:R}            a letter NAME (« la lettre R » -> [ɛʁ]); never a phoneme
    {phoneme:s}           a PHONEME, sustained (« le son sss » -> [s:]); never the letter name « ès ». Recording slot:
                          authorized adult recording, or a synthetic DSP stand-in labelled « placeholder d'évaluation
                          locale » (local evaluation only)
    {son:animal.chat}     a REAL recording (licensed animal / environmental sound), never synthesized
    {imitation:miaou}     words with which the NARRATOR imitates an animal: spoken by the voice and labelled as an
                          imitation, never presented as a real sound
    {pause:300}           an explicit pause in milliseconds (where punctuation alone does not give one)
    {ipa:plˈys|plus}      force the phonemes of one word (espeak-ng inventory) — used only with a justification

auto_markup() derives the markup deterministically from a displayed text (phoneme spellings in quotes, letter names,
imitation words); an author overrides it per text in a reviewed narration file. to_ssml() is a PURE function (no voice,
no espeak): it applies the context rules that do not need the phonemizer and the grade pause policy, and returns SSML
1.1 with a `teka:` namespace. It is the reviewable, testable view of a narration; synthesis uses the same parse
(to_planner_input) through plan.Planner.
"""
from hashlib import sha256
import json
from pathlib import Path
import re
from xml.sax.saxutils import escape, quoteattr

CONFIG = Path(__file__).resolve().parent.parent / "config"
LEX = json.loads((CONFIG / "lexicon.json").read_text(encoding="utf-8"))
RULESREG_PATH = CONFIG / "pronunciation-rules.json"

TAG_RE = re.compile(r"\{(lettre|phoneme|son|imitation|pause|ipa):([^{}]+)\}")
KINDS = ("lettre", "phoneme", "son", "imitation", "pause", "ipa")
LETTER_IPA = LEX["letterNames"]["ipa"]
PHONEME_SLOTS = LEX["phonemes"]["slots"]
PHONEME_SPELLINGS = LEX["phonemes"]["spellings"]
IMITATIONS = LEX["imitations"]["words"]
NS = "https://teka.local/ns/narration/1"


class MarkupError(ValueError):
    pass


def file_sha(p):
    return sha256(Path(p).read_bytes()).hexdigest()


def versions():
    """Lexicon + rule-registry versions and digests recorded in every plan and provenance."""
    reg = json.loads(RULESREG_PATH.read_text(encoding="utf-8"))
    return {"lexiconVersion": LEX["version"], "lexiconSha256": file_sha(CONFIG / "lexicon.json"),
            "rulesVersion": reg["version"], "rulesSha256": file_sha(RULESREG_PATH),
            "pausesSha256": file_sha(CONFIG / "pauses.json")}


# ------------------------------------------------------------------ parse
def parse(markup):
    """markup -> list of pieces: ("text", s) or (kind, value, raw). Unknown/invalid tags raise MarkupError."""
    out, pos = [], 0
    for m in TAG_RE.finditer(markup):
        if m.start() > pos:
            out.append(("text", markup[pos:m.start()]))
        kind, val = m.group(1), m.group(2).strip()
        if kind == "lettre" and (len(val) != 1 or val.lower() not in LETTER_IPA):
            raise MarkupError("lettre: one letter expected, got %r" % val)
        if kind == "phoneme" and "|" in val:
            # 07-D.1: {phoneme:s|s} = slot s, displayed as « s » (a single quoted letter after « le son »)
            val, shown = (x.strip() for x in val.split("|", 1))
            if not shown or "|" in shown:
                raise MarkupError("phoneme: '<slot>|<displayed spelling>' expected, got %r" % m.group(2))
        if kind == "phoneme" and val not in PHONEME_SLOTS:
            raise MarkupError("phoneme: no recording slot for %r (known: %s)" % (val, ", ".join(PHONEME_SLOTS)))
        if kind == "pause" and not (val.isdigit() and 40 <= int(val) <= 2000):
            raise MarkupError("pause: 40-2000 ms expected, got %r" % val)
        if kind == "ipa" and "|" not in val:
            raise MarkupError("ipa: '<phonemes>|<word>' expected, got %r" % val)
        if kind == "son" and not re.fullmatch(r"[a-z]+\.[a-z0-9.-]+", val):
            raise MarkupError("son: sound id expected (animal.chat), got %r" % val)
        out.append((kind, val, m.group(0)))
        pos = m.end()
    if pos < len(markup):
        out.append(("text", markup[pos:]))
    stray = [p for p in out if p[0] == "text" and re.search(r"[{}]", p[1])]
    if stray:
        raise MarkupError("unbalanced or unknown tag in %r" % stray[0][1])
    return out


def strip(markup):
    """The displayed text a markup corresponds to (tags replaced by what the child sees)."""
    show = {"s": "sss", "ʃ": "ch", "m": "mmm"}

    def rep(m):
        k, v = m.group(1), m.group(2).strip()
        if k == "phoneme":
            if "|" in v:
                return v.split("|", 1)[1].strip()
            return show.get(v, v)
        if k == "ipa":
            return v.split("|", 1)[1]
        if k in ("pause", "son"):
            return ""
        return v
    return re.sub(r"  +", " ", TAG_RE.sub(rep, markup)).strip()


# ------------------------------------------------------------------ auto markup from a displayed text
_QUOTED = re.compile(r"«\s*([^«»]+?)\s*»")
_LETTER_CTX = re.compile(r"(?<![\w'’])(?P<l>[A-Za-z])(?![\w'’])")
LETTER_LEFT = {"lettre", "lettres", "le", "la", "un", "une", "deux", "les", "des", "ce", "cette", "du"}


def auto_markup(display):
    """Displayed text -> narration markup (deterministic; reviewed before use).

    * « sss », « ch », « mmm » (a quoted phoneme spelling) -> {phoneme:x}
    * a single letter used as a letter name (« la lettre R », « le l minuscule », « M, L, S et R ») -> {lettre:x}
    * imitation words (« miaou », « cot-cot ») -> {imitation:...}
    """
    def quoted(m):
        inner = m.group(1)
        key = inner.lower()
        if key in PHONEME_SPELLINGS:
            return "« {phoneme:%s} »" % PHONEME_SPELLINGS[key]
        # 07-D.1: « le son « s » » / « le son « m » » : a single quoted letter announced as a SOUND is the phoneme
        # (recording slot), never the letter name « ès » / « èm » (owner PHONEME-NOT-LETTER). Only letters with a
        # recording slot are converted; any other single letter after « son » (« le son « a » », a vowel the voice
        # can say) is left as written for the author to review.
        before = re.findall(r"[\w'’]+", display[:m.start()].lower())
        if len(inner) == 1 and before and before[-1] in ("son", "sons") and inner.lower() in PHONEME_SLOTS:
            return "« {phoneme:%s|%s} »" % (inner.lower(), inner)
        parts = [p for p in re.split(r"[\s,!.]+", key) if p]
        if parts and all(p in IMITATIONS for p in parts):
            return "« {imitation:%s} »" % inner
        return m.group(0)
    s = _QUOTED.sub(quoted, display)

    # letter names: a lone letter that is not the verb « a », the preposition « à », the pronoun « y » or an elision
    out, pos = [], 0
    toks = list(_LETTER_CTX.finditer(s))
    words_before = lambda k: re.findall(r"[\w'’]+", s[:k].lower())
    for m in toks:
        l = m.group("l")
        if "{" in s[max(0, m.start() - 12):m.start()] and "}" in s[m.end():m.end() + 2]:
            continue  # already inside a tag
        prev = words_before(m.start())
        prevw = prev[-1] if prev else ""
        letter = False
        if l.isupper() and l not in ("A", "Y") and m.start() > 0:
            letter = True
        if l.isupper() and l in ("A",) and prevw in LETTER_LEFT:
            letter = True
        if l.islower() and l not in ("a", "y") and prevw in LETTER_LEFT:
            letter = True  # « le l minuscule »; « à » never matches [A-Za-z]
        if l.islower() and l == "a" and prevw == "lettre" and len(prev) > 1 and prev[-2] in ("la", "une", "petite"):
            # « la lettre a en minuscule » is the letter; « Chaque lettre a deux formes » is the verb
            nxt = re.match(r"\s*([\w'’]+|[^\w\s]|$)", s[m.end():])
            letter = nxt is not None and (nxt.group(1) in ("en", "minuscule", "capitale", "") or not nxt.group(1)[:1].isalpha())
        if not letter:
            continue
        # an enumeration of capitals at the start of the text (« M, L, S et R » mid-sentence) is caught above; a
        # sentence-initial capital letter alone (« A » as a word) is left to the author
        out.append(s[pos:m.start()])
        out.append("{lettre:%s}" % l)
        pos = m.end()
    out.append(s[pos:])
    s = "".join(out)

    # unquoted imitation words (« Le petit chat fait miaou. »)
    def imit(m):
        w = m.group(0)
        return "{imitation:%s}" % w if w.lower() in IMITATIONS else w
    parts = re.split(r"(\{[^{}]*\})", s)
    s = "".join(p if p.startswith("{") else re.sub(r"[^\W\d_]+(?:-[^\W\d_]+)*", imit, p) for p in parts)
    return s


# ------------------------------------------------------------------ planner input
PLACEHOLDER_WORDS = ["tekaslot" + chr(ord("a") + i) for i in range(26)]


def to_planner_input(markup):
    """markup -> (text for the tokenizer, annotations by character offset, explicit pauses by character offset).

    Letters become the letter itself (a WORD token) with forced phonemes; phonemes and real sounds become a
    placeholder word that the planner turns into a recording slot; imitation words stay as spoken words, flagged;
    explicit pauses are attached to the offset of the next word.
    """
    text, ann, pauses = [], {}, {}
    n_slot = 0
    pos = 0
    for p in parse(markup):
        if p[0] == "text":
            text.append(p[1])
            pos += len(p[1])
            continue
        kind, val, raw = p
        if kind == "pause":
            pauses[pos] = int(val)
            continue
        if kind == "lettre":
            ann[pos] = {"kind": "letter", "value": val, "phonemes": LETTER_IPA[val.lower()], "raw": raw}
            text.append(val)
            pos += len(val)
        elif kind in ("phoneme", "son"):
            if n_slot >= len(PLACEHOLDER_WORDS):
                raise MarkupError("too many recording slots in one text")
            w = PLACEHOLDER_WORDS[n_slot]
            n_slot += 1
            sid = PHONEME_SLOTS[val] if kind == "phoneme" else val
            ann[pos] = {"kind": "phoneme" if kind == "phoneme" else "real_sound", "value": val, "soundId": sid, "raw": raw}
            text.append(w)
            pos += len(w)
        elif kind == "imitation":
            ann[pos] = {"kind": "imitation", "value": val, "end": pos + len(val), "raw": raw}
            text.append(val)
            pos += len(val)
        elif kind == "ipa":
            ph, word = val.split("|", 1)
            ann[pos] = {"kind": "ipa", "value": word, "phonemes": ph, "raw": raw}
            text.append(word)
            pos += len(word)
    return "".join(text), ann, pauses


def markup_sha(markup):
    return sha256(markup.encode("utf-8")).hexdigest()


# ------------------------------------------------------------------ pure analysis + SSML
def analyse(markup, grade, policy=None):
    """Pure: word decisions + boundaries without the phonemizer. Returns (tokens, words, bounds)."""
    from . import rules as R
    from .numbers import spoken_number
    from .plan import PAUSES, Planner, annotation_decision
    from .text import NUMBER, WORD, tokenize
    text, ann, pauses = to_planner_input(markup)
    toks = tokenize(text)
    spoken = {i: spoken_number(t.text) for i, t in enumerate(toks) if t.kind == NUMBER}
    ctx = R.Context(toks, spoken, std=None)
    widx = [i for i, t in enumerate(toks) if t.kind in (WORD, NUMBER)]
    pl = Planner(None, policy=policy or PAUSES)
    pl._ann = {i: ann[toks[i].start] for i in widx if toks[i].start in ann}
    imit_spans = [(off, a["end"]) for off, a in ann.items() if a["kind"] == "imitation"]
    words = []
    for i in widx:
        a = pl._ann.get(i)
        d = annotation_decision(a) if a else R.decide(ctx, i)
        imitation = any(s <= toks[i].start < e for s, e in imit_spans)
        words.append({"i": i, "display": toks[i].text, "spoken": spoken.get(i, toks[i].text), "annotation": a,
                      "imitation": imitation, "rule": d.rule if d else None, "kind": d.kind if d else None,
                      "phonemes": d.phonemes if d else None, "note": d.note if d else ""})
    bounds = {}
    for a, b in zip(widx, widx[1:]):
        kind, why = pl._boundary(toks, ctx, widx, a, b, spoken)
        if any(toks[a].end <= off <= toks[b].start for off in pauses):
            ms = [pauses[off] for off in pauses if toks[a].end <= off <= toks[b].start][0]
            kind, why = "explicit", "markup {pause:%d}" % ms
            bounds[(a, b)] = (kind, why, ms)
            continue
        if (a in pl._ann and pl._ann[a]["kind"] in ("phoneme", "real_sound")) or \
                (b in pl._ann and pl._ann[b]["kind"] in ("phoneme", "real_sound")):
            if kind == "none":
                kind, why = "quote", "recording slot"
        g = (policy or PAUSES)["grades"][grade]
        bounds[(a, b)] = (kind, why, g.get(kind))
    return toks, words, bounds


def to_ssml(markup, grade, rate_percent=None, policy=None):
    """Pure text -> SSML 1.1 (teka: namespace). Deterministic; used by tests and shown on the review page."""
    from .plan import SPLIT_KINDS
    toks, words, bounds = analyse(markup, grade, policy)
    by_i = {w["i"]: w for w in words}
    order = [w["i"] for w in words]
    out = ['<speak version="1.1" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:teka="%s" xml:lang="fr-FR" '
           'teka:grade="%s">' % (NS, grade)]
    if rate_percent:
        out.append('<prosody rate="%d%%">' % rate_percent)
    in_imit = False
    for n, i in enumerate(order):
        w = by_i[i]
        a = w["annotation"]
        if w["imitation"] and not in_imit:
            out.append('<say-as interpret-as="teka:voice-imitation">')
            in_imit = True
        if a and a["kind"] == "letter":
            out.append('<say-as interpret-as="characters" teka:kind="letter-name"><phoneme alphabet="ipa" ph=%s>%s'
                       '</phoneme></say-as>' % (quoteattr(a["phonemes"]), escape(a["value"])))
        elif a and a["kind"] == "phoneme":
            out.append('<audio src="teka:slot/%s" teka:kind="phoneme" teka:ipa=%s><desc>phonème [%s] tenu, jamais le '
                       'nom de la lettre</desc></audio>' % (a["soundId"], quoteattr(a["value"]), escape(a["value"])))
        elif a and a["kind"] == "real_sound":
            out.append('<audio src="teka:sound/%s" teka:kind="real-sound"><desc>enregistrement réel sous licence</desc>'
                       '</audio>' % escape(a["soundId"]))
        elif w["kind"] == "phonemes":
            out.append('<phoneme alphabet="ipa" ph=%s teka:rule="%s">%s</phoneme>' % (
                quoteattr(w["phonemes"]), w["rule"], escape(w["display"])))
        elif w["kind"] in ("drop_liaison", "hold_stop", "hold_final"):
            out.append('<teka:w teka:rule="%s" teka:op="%s">%s</teka:w>' % (w["rule"], w["kind"], escape(w["display"])))
        elif w["spoken"] != w["display"]:
            out.append('<sub alias=%s>%s</sub>' % (quoteattr(w["spoken"]), escape(w["display"])))
        else:
            out.append(escape(w["display"]))
        nxt = order[n + 1] if n + 1 < len(order) else None
        if in_imit and (nxt is None or not by_i[nxt]["imitation"]):
            out.append("</say-as>")
            in_imit = False
        stop = nxt if nxt is not None else len(toks)
        punct = "".join(t.text for t in toks[i + 1:stop] if t.kind == "punct")
        if nxt is None:
            out.append(escape(punct))
            continue
        kind, why, ms = bounds[(i, nxt)]
        if kind in SPLIT_KINDS or kind == "explicit":
            out.append('%s <break time="%dms" teka:kind="%s"/> ' % (escape(punct), ms, kind))
        elif w["display"][-1:] in "'’":
            out.append(escape(punct))  # elision: l’histoire
        else:
            out.append(escape(punct) + " ")
    if rate_percent:
        out.append("</prosody>")
    out.append("</speak>")
    return "".join(out)
