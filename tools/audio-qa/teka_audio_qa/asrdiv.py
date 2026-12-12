"""Policy 2.6 (TD-86, Phase 10-A): credible transcriber word substitutions. Pure and deterministic; no audio, no model.

Finding of Phase 10-A (MS-0914-2-INTRO, attempts c2 D1-D3): the independent transcriber (whisper, no prompt) heard
« chaussées » for « chaussettes » on every attempt, the phone check showed the /t/ deleted, and the verifier emitted NO
word_* finding, so the owner general approval would have accepted the file. 2.6 therefore reads the transcriber's text
itself (evidence asrText), aligns it to the script words (the verifier's own textnorm.words) and judges every divergent
span. It separates two families:

  RECOGNITION UNCERTAINTY (a note; never blocks by itself)
    name          the span carries an approved name (Oka, Sara...) the transcriber does not know; it re-segments the
                  neighbouring sounds (« Oka rentre » -> « au car entre »). Covered only when every OTHER script word of
                  the span is either heard inside the span or confirmed by the phone check (no deletion, no substantive
                  consonant / nasal edit on it); names themselves are judged by the name-reference phone rule
    sound_form    the span carries an onomatopoeia / sound form (« cui-cui », « mêê »): judged by the critical-content
                  rules (never by the transcriber)
    homophone     both sides have the same pronunciation (espeak-ng, the toolbox phonemizer) after the policy's own
                  cosmetic classes: equivalent vowels (e/ɛ, o/ɔ, ø/œ, a/ɑ, ɛ̃/œ̃), schwa, a doubled sound across a word
                  boundary, one final /s z/ at the end of the span (the voice's documented parasitic /s/):
                  seau/sceau, balai/ballet, sourit/souris, mets/mais, « tasses que »/« tasks »
    inflection    same word, other inflection or spelling (savonnées/savonnés, essaie/essaye, un/une as an article)
    elision       only an elided clitic (« d' », « l' », « qu' ») differs
    merge         a dropped word whose sounds equal the neighbouring sound (« Oka a » -> « Oka »)
    drop_phones_present  the transcriber dropped a word but the phone check (WavLM, an independent model) found its
                  sounds (no deletion on it): measured, drop_word was caught on 27/28 injected files by the phone side
    vowel_word_drop  a vowel-only word (« à », « a », « en », « on ») that both recognisers lose in a vowel sequence:
                  vowel deletions are the measured non-discriminating class (policy 1.1)
    extra         the transcriber heard an extra word that is neither a number nor a negation

  CREDIBLE DEFECT (blocks: regeneration, then exclusion; NEVER covered by the owner general approval)
    number        a number, quantity or counting word of the script is not heard as itself, or the transcriber hears
                  a cardinal the script does not say there (owner 2026-12-12: numbers always block)
    substitution  a different word with another pronunciation and another lemma (chaussettes -> chaussées,
                  il -> elle, dans -> gants, où -> au). Transcriber confidence is reported, never used to clear: a
                  low-confidence real word is exactly where a meaning error hides, and the remedy (a new render) is
                  automatic
    missing       a dropped word whose deletion the phone check corroborates with a deleted consonant (not a merge)
    extra_meaning an extra negation (« ne », « pas », « jamais »...) heard by the transcriber
"""
import difflib
import re
import unicodedata

from . import textnorm

SCHEMA = "teka-v2-asr-divergence-2.6/1"
EQUIV = {"ɛ": "e", "ɔ": "o", "œ": "ø", "ɑ": "a", "œ̃": "ɛ̃"}
SCHWA = "ə"
SIB = {"s", "z"}
CLITICS = {"d", "l", "j", "m", "n", "s", "t", "c", "qu", "jusqu", "lorsqu", "puisqu"}
# an extra « n' » alone is the « on a » / « on n'a » liaison homophone: not a negation by itself
NEGATIONS = {"ne", "pas", "jamais", "rien", "personne", "non", "aucun", "aucune", "plus"}
# 2.6.5: the recogniser's documented transcription of an approved name that happens to be a negation word
NAME_HEARD_AS = {"oka": {"aucun", "aucune"}}
# owner 2026-12-12: numbers and counting words always block
COUNTING_WORDS = {"compte", "comptes", "compter", "comptez", "comptons", "comptent", "comptant", "compté", "comptée",
                  "comptés", "comptées", "recompte", "recomptes", "recompter", "recomptez", "recomptons", "dénombre",
                  "dénombrer", "dénombrez", "nombre", "nombres"}
INFLECTION_SUFFIXES = ("ées", "ons", "és", "ée", "es", "ent", "ez", "er", "é", "e", "s", "x", "t")
PHONE_CATS = {"phone_missing", "phone_substituted", "phone_added", "liaison", "glide", "human_form"}
CONS = set("bcdfgklmnpqrstvzʁʃʒɲŋɡ")
GLIDES = {"j", "w", "ɥ"}
# vowel-only FUNCTION words lost in a vowel sequence (the measured non-discriminating class); never content words such
# as « oui », « eau », « où », « haut » (review 2.6 finding 8)
VOWEL_FUNCTION = {"à", "a", "en", "on", "ou", "et", "y", "au", "aux", "eu", "ai", "es", "est", "un", "une"}
# articles, prepositions and clitics a name re-segmentation may swallow without a phone finding (review 2.6 finding 1);
# pronouns (il / elle) and meaning words (dans, sur, avec) are never on this list
FUNCTION_WORDS = {"le", "la", "les", "l", "un", "une", "des", "de", "du", "d", "à", "a", "au", "aux", "et", "en", "y",
                  "se", "s", "c", "est", "qu", "que", "n", "j", "t", "m"}  # never pronouns or meaning-bearing words
NASAL = {"ɑ̃", "ɔ̃", "ɛ̃", "œ̃"}


# ------------------------------------------------------------------ phones
def phones(ipa):
    """IPA string -> list of phones (combining marks kept on their base; stress, length, ties, spaces dropped)."""
    s = unicodedata.normalize("NFD", re.sub(r"\([a-z-]+\)", "", ipa or ""))
    s = re.sub(r"[ˈˌːˑ‿͡\-\s'.|/]", "", s).replace("g", "ɡ").replace("r", "ʁ")
    out = []
    for ch in s:
        if unicodedata.combining(ch) and out:
            out[-1] = unicodedata.normalize("NFC", out[-1] + ch)
        else:
            out.append(ch)
    return out


def norm_phones(ps):
    """Policy cosmetic classes: equivalent vowels mapped to one symbol, schwa removed, doubled sounds merged."""
    out = []
    for p in ps:
        if p == SCHWA:
            continue
        p = EQUIV.get(p, p)
        if out and out[-1] == p:
            continue
        out.append(p)
    return out


def span_phones(ws, lex):
    """-> normalised phones of a word span, or None when a word has no recorded pronunciation (fail closed)."""
    allp = []
    for w in ws:
        ipa = lex.get(w)
        if ipa is None:
            return None
        allp += phones(ipa)
    return norm_phones(allp)


def homophone(a, b, lex):
    pa, pb = span_phones(a, lex), span_phones(b, lex)
    if pa is None or pb is None or not pa or not pb:
        return False
    if pa == pb:
        return True
    # one final /s z/ the transcriber heard AFTER the script's sounds: the voice's documented parasitic sibilant
    # (policy §4, INSERTED /s z/). Never the other direction: a script /s/ not heard is a dropped consonant
    # (« danse » heard « dent », « os » heard « eau ») - review 2.6 finding 4.
    if len(pb) == len(pa) + 1 and pb[-1] in SIB and pb[:-1] == pa:
        # 2.6.4 (re-check of 2.6.3, older MINOR): never for a listed pair of distinct words (dans / danse, cas / case)
        return not (a and b and _distinct(a[-1], b[-1]))
    return False


ARTICLE_PAIRS = {frozenset(("un", "une"))}
# 2.6.3: script word + « e » heard, with the final consonant pronounced, that is ANOTHER word (another lemma or meaning):
# never an inflection. Seed of the 2.6.2 review + pairs of the same shape checked against the Sept-Jan scripts.
DISTINCT_LEMMAS = {frozenset(p) for p in (
    ("port", "porte"), ("pot", "pote"), ("rat", "rate"), ("sort", "sorte"), ("vers", "verse"), ("vent", "vente"),
    ("plat", "plate"), ("dos", "dose"), ("mont", "monte"), ("trait", "traite"), ("chant", "chante"), ("camp", "campe"),
    ("rang", "range"), ("plant", "plante"), ("point", "pointe"), ("bord", "borde"), ("fond", "fonde"), ("tard", "tarde"),
    ("lard", "larde"), ("pont", "ponte"), ("bas", "base"), ("tas", "tasse"),
    # found in the Sept-Jan scripts (lexicon4 scan: script word w and w + « e(s) » both present, heard one consonant longer)
    ("cas", "case"), ("chut", "chute"), ("coup", "coupe"), ("cours", "course"), ("dans", "danse"), ("goût", "goûte"),
    ("récit", "récite"), ("saut", "saute"), ("suit", "suite"), ("vis", "vise"), ("agit", "agite"),
    # 2.6.4: the 2.6.3 re-check (/s z/ pairs and misses of the « +e » scan)
    ("bris", "brise"), ("loup", "loupe"), ("tant", "tante"),
    # 2.6.4 Sept-Jan scan (scripts/distinct_lemma_scan.py on lexicon4), parasitic-/s z/ door: different words only. Left
    # out as the same word inflected: grand/grande, gros/grosse, assis/assise, nombreux/nombreuses, tout/tous,
    # fini/finissent, grandit/grandissent, choisi/choisissent, dis/disent, lis/lisent, naît/naissent, redit/redisse.
    # Never a cardinal (si/six, dis/dix): the number rule owns those, with the pre-consonant short form [si] [di]
    ("an", "anse"), ("en", "anse"), ("au", "os"), ("aux", "os"), ("eau", "os"),
    ("haut", "os"), ("avant", "avance"), ("baie", "baisse"), ("bé", "baisse"), ("bêê", "baisse"), ("carré", "caresse"),
    ("carrée", "caresse"), ("cas", "casse"), ("ka", "case"), ("ka", "casse"), ("cent", "sens"), ("sang", "sens"),
    ("sans", "sens"), ("ces", "cesse"), ("ses", "cesse"), ("sais", "cesse"), ("sait", "cesse"),
    ("chaud", "chose"), ("cho", "chose"),
    ("co", "cause"), ("cot", "cause"), ("chez", "chaise"), ("comment", "commence"), ("cour", "course"), ("court", "course"),
    ("courent", "course"), ("dedans", "danse"), ("dent", "danse"), ("différent", "différence"), ("fa", "face"),
    ("fera", "phrase"), ("lai", "laisse"), ("lait", "laisse"), ("les", "laisse"), ("lent", "lance"), ("lis", "lisse"),
    ("lit", "lisse"), ("main", "mince"), ("mou", "mousse"), ("nez", "naisse"), ("pa", "passe"), ("pas", "passe"),
    ("pat", "passe"), ("pain", "pince"), ("peint", "pince"), ("par", "parce"), ("pars", "parce"), ("part", "parce"),
    ("pied", "pièce"), ("plat", "place"), ("po", "pose"), ("pot", "pose"), ("po", "posse"), ("pot", "posse"),
    ("pou", "pouce"), ("pou", "pousse"), ("près", "presse"), ("prêt", "presse"), ("sau", "sauce"), ("saut", "sauce"),
    ("sceau", "sauce"), ("seau", "sauce"), ("so", "sauce"), ("sot", "sauce"), ("soar", "sauce"), ("ta", "tasse"),
    ("to", "tous"), ("trait", "tresse"), ("très", "tresse"), ("vert", "verse"), ("vie", "vise"))}


def _forms(w):
    """The word and its plural / 3rd-plural endings stripped (plates, pièces, seaux, commencent)."""
    out = {w}
    if len(w) > 2 and w[-1] in "sx":
        out.add(w[:-1])
    if len(w) > 3 and w.endswith("es"):
        out.add(w[:-2])
    if len(w) > 4 and w.endswith("ent"):
        out.add(w[:-2])
    return out


def _distinct(a, b):
    """A listed pair of distinct words, either side also by its plural / « -ent » form (plat / plates, pieds / pièces)."""
    return any(frozenset((x, y)) in DISTINCT_LEMMAS for x in _forms(a) for y in _forms(b) if x != y)


def same_lemma(a, b, lex=None):
    """Same word, other inflection / spelling variant: savonnées/savonnés, essaie/essaye, chaussette/chaussettes,
    un/une (article). The orthographic stems must agree AND (review 2.6 finding 3) the pronunciations must too: equal
    after the cosmetic classes, or the HEARD side longer by a single final consonant / glide (petit heard petite). A stem match alone
    joined different words (chaussons/chaussées, crayons/craie, content/conte, pâtes/pâté)."""
    if a == b or frozenset((a, b)) in ARTICLE_PAIRS:
        return True
    if not _same_stem(a, b):
        return False
    pa, pb = span_phones([a], lex or {}), span_phones([b], lex or {})
    if not pa or not pb:
        return False
    if pa == pb:
        return True
    # one final consonant / glide the transcriber heard IN ADDITION, never a script consonant not heard (« bus » heard
    # « bu », « dix » heard « dit »: review 2.6 finding 4 by the inflection door). 2.6.3 (review of 2.6.2, MAJOR 3): only
    # a REGULAR inflection - the heard spelling is the script word + « e » / « es » (petit -> petite, grand -> grandes)
    # or the y/i spelling variant (essaie -> essaye) - and never a pair of distinct words (port / porte, pot / pote).
    if not (len(pb) == len(pa) + 1 and pb[:-1] == pa and (pb[-1] in CONS or pb[-1] in GLIDES)):
        return False
    if _distinct(a, b):
        return False
    return b in (a + "e", a + "es") or a.replace("y", "i") == b.replace("y", "i")


def _same_stem(a, b):

    def stem(w):
        w = w.replace("y", "i")
        for suf in INFLECTION_SUFFIXES:
            if len(w) > len(suf) + 1 and w.endswith(suf):
                return w[: -len(suf)]
        return w
    a2, b2 = a.replace("y", "i"), b.replace("y", "i")
    return a2 == b2 or stem(a) == stem(b) or stem(a) == b2 or stem(b) == a2


# ------------------------------------------------------------------ numbers
def _num_value(w):
    from .autoaccept import NUMBER_VALUE, _cardinal
    if w.isdigit():
        return int(w)
    if w in NUMBER_VALUE:
        return NUMBER_VALUE[w]
    return w if _cardinal(w) else None


# a heard cardinal before a consonant loses its final consonant (« dix boules » [di]): used only to decide whether a
# cardinal the transcriber wrote where the script has none is a homophone of the script (« sans » / « cent »)
CARDINAL_SHORT = {"six": "si", "dix": "di", "huit": "ɥi", "cinq": "sɛ̃"}
# owner counting-voice decision (policy 2.4/2.5): the recogniser confusions the owner ruled correct; the same confusion
# heard by the transcriber is not a different number when the file's own number finding is covered by that decision
COUNTING_HEARD = {"un": {"an", "en"}, "deux": {"de"}}


def _short_cardinal(a, b, i, ref, lex, text=""):
    """« dix perles » is said [di pɛʁl]: a script cardinal of CARDINAL_SHORT followed by a script word that starts with a
    consonant letter, heard as a word with exactly that short pronunciation (« dit »), is the number itself.
    2.6.3 (review of 2.6.2, MINOR 2): in the ORIGINAL text the cardinal must be followed by spaces only and then that
    word - no punctuation (« dix. Merci », « cinq, six »), no hyphenated compound (« dix-neuf »)."""
    short = CARDINAL_SHORT.get(a)
    nxt = ref[i + 1] if i + 1 < len(ref) else ""
    if not short or not nxt or nxt[0] in "aeiouyàâäéèêëîïôöùûüœh":
        return False
    occ = sum(1 for w in ref[:i] if w == a)          # which occurrence of the cardinal this script position is
    t = unicodedata.normalize("NFC", text or "").lower().replace("’", "'")
    ms = list(re.finditer(r"(?<![\w'-])%s(?![\w'])" % re.escape(a), t))
    if occ >= len(ms):
        return False
    after = t[ms[occ].end():]
    if not re.match(r"[ \t\u00a0\u202f]+%s(?![\w])" % re.escape(nxt), after):
        return False
    return homophone([short], [b], dict(lex, **{short: short}))


def is_number(w, text):
    from .autoaccept import _is_number_word, _numeral_context
    if w in COUNTING_WORDS:
        return True
    if w in ("un", "une"):
        return _numeral_context(w, text)
    return _is_number_word(w)


# ------------------------------------------------------------------ phone-check evidence per word
def _fword(f):
    e = f.get("expected")
    w = (e.split(" /")[0] if isinstance(e, str) else "").strip().lower().replace("’", "'")
    return w.split("'")[-1]


def _fops(f):
    o = f.get("observed")
    return [x for x in o if isinstance(x, list) and len(x) == 3] if isinstance(o, list) else []


def _fexp_len(f):
    e = f.get("expected")
    if not isinstance(e, str) or "/" not in e:
        return None
    alt = e.split("/", 1)[1].split("|")[0].rstrip("/")
    return len(phones(alt)) or None


def phone_evidence(findings):
    """word -> {"deleted": bool, "substantive": bool, "seen": bool} from the phone check's findings on that word."""
    out = {}
    for f in findings or []:
        if f.get("category") not in PHONE_CATS:
            continue
        w = _fword(f)
        if not w:
            continue
        ops = _fops(f)
        n = _fexp_len(f) or max(1, len(ops))
        dels = sum(1 for o in ops if o[0] == "del")
        cons = any((o[0] in ("sub", "del") and (o[1] in CONS)) or (o[0] == "ins" and o[2] in CONS and o[2] not in SIB)
                   or (o[0] == "sub" and ((o[1] in NASAL) != (o[2] in NASAL))) for o in ops)
        e = out.setdefault(w, {"deleted": False, "deleted_consonant": False, "substantive": False, "seen": True})
        gone = dels > 0 and 2 * dels >= n
        e["deleted"] |= gone
        # policy 1.1 measurement: vowel edits (deletions included) do not discriminate; a deleted consonant does
        e["deleted_consonant"] |= gone and any(o[0] == "del" and (o[1] in CONS or o[1] in GLIDES) for o in ops)
        e["substantive"] |= cons
    return out


def _merge(i, ref, lex):
    """Dropped ref[i] whose normalised sounds equal the end of the previous word or the start of the next one."""
    p = span_phones([ref[i]], lex)
    if not p:
        return False
    prev = span_phones([ref[i - 1]], lex) if i > 0 else None
    nxt = span_phones([ref[i + 1]], lex) if i + 1 < len(ref) else None
    return bool((prev and prev[-len(p):] == p) or (nxt and nxt[:len(p)] == p))


def sound_form_words(findings):
    out = set()
    for f in findings or []:
        if f.get("category") == "human_form":
            for s in f.get("observed") or []:
                if isinstance(s, str) and "(LR-" in s and "LR-PROPER-NAME" not in s:
                    out |= set(textnorm.words(s.split(" (LR-")[0]))
        if f.get("category") in ("imitation", "soft_word", "phoneme_slot"):
            w = _fword(f)
            if w:
                out.add(w)
    return out


# ------------------------------------------------------------------ assessment
def divergences(text, asr_text):
    ref, hyp = textnorm.words(text or ""), textnorm.words(asr_text or "")
    ops = [(t, i1, i2, j1, j2) for t, i1, i2, j1, j2 in
           difflib.SequenceMatcher(None, ref, hyp, autojunk=False).get_opcodes() if t != "equal"]
    return ref, hyp, ops


def _num_match(a, b, lex):
    va, vb = _num_value(a), _num_value(b)
    if va is not None or vb is not None:
        return va is not None and va == vb
    return same_lemma(a, b, lex) or homophone([a], [b], lex)


CLITIC_PRONOUNS = {"t", "il", "elle", "on", "ce", "ils", "elles", "je", "tu", "nous", "vous", "le", "la", "les", "moi",
                   "toi", "lui", "en", "y", "leur", "leurs"}
STOP_SYLL = {"oui", "non", "bon", "bien", "puis", "ici", "là", "alors", "voici", "voilà", "et", "ou", "bravo", "un",
             "une", "deux", "trois"}


def letter_and_syllable_tokens(text):
    """Script tokens the transcriber cannot judge as words: a standalone letter (« le T », « le E »; not an elided
    clitic « d' », not the euphonic « -t- », not « a », « à », « y ») and syllable lists (« râ, teau », « to, mate »,
    « a, ro, soir »: a whole delimited list of two or more comma- or hyphen-separated alphabetic fragments of at most 5
    letters, other than ordinary words such as « oui »). They are taught sounds, judged by the critical-content rules."""
    t = unicodedata.normalize("NFC", text or "").replace("’", "'")
    out = set()
    for m in re.finditer(r"(?<![\w'-])([A-Za-zÀ-ÿ])(?![\w'-])", t):
        c = m.group(1).lower()
        if c not in ("a", "à", "y", "ô"):
            out.add(c)
    # a whole list between delimiters (start, « », : ; . ! ?), never a run inside a sentence (« viens tôt, le chat »)
    for m in re.finditer(r"(?:^|[«:;.!?…]\s*)([A-Za-zÀ-ÿ]{1,5}(?:\s*[,-]\s*[A-Za-zÀ-ÿ]{1,5})+)(?=\s*(?:[»:;.!?…]|$))", t):
        g = m.group(1)
        parts = [x.lower() for x in re.split(r"\s*[,-]\s*", g)]
        # review 2.6 finding 6: a list of short WORDS (« Rouge, vert, bleu ») is not a syllable list: at least one
        # fragment of at most 2 letters (« râ, teau », « to, mate », « a, ro, soir »)
        comma_list = "," in g and not all(x in STOP_SYLL for x in parts) and any(len(x) <= 2 for x in parts)
        hyphen_list = "," not in g and all(len(x) <= 4 for x in parts) and not any(x in CLITIC_PRONOUNS for x in parts)
        if comma_list or hyphen_list:
            out |= {x for x in parts if x not in STOP_SYLL}
    return out


def assess(text, asr_text, findings, name_forms, lex, counting_ok=()):
    """-> {"spans": [{op, expected, heard, kind: credible|uncertain, cls, words}], "credible": [codes]}.
    lex: word -> IPA (espeak-ng); a word without a recorded pronunciation is never a homophone (fail closed)."""
    lex = lex or {}
    names = {textnorm.words(n)[-1] for n in name_forms or () if textnorm.words(n)}
    sforms = sound_form_words(findings) | letter_and_syllable_tokens(text)
    pe = phone_evidence(findings)
    ref, hyp, ops = divergences(text, asr_text)
    spans = []
    # review 2.6 finding 2: an empty transcript, or one that shares no word with a script of three words or more, is not
    # a set of local divergences (silence, truncation, a hallucinated caption): one credible span, the file is regenerated
    if ref:
        kept = sum(b.size for b in difflib.SequenceMatcher(None, ref, hyp, autojunk=False).get_matching_blocks())
        if not hyp or (kept == 0 and len(ref) >= 3):
            return {"spans": [{"op": "replace", "expected": " ".join(ref), "heard": " ".join(hyp), "kind": "credible",
                               "cls": "transcript_lost", "words": []}], "credible": ["defect:asr_word_missing"]}

    def add(t, S, H, kind, cls, words=()):
        spans.append({"op": t, "expected": " ".join(S), "heard": " ".join(H), "kind": kind, "cls": cls,
                      "words": sorted(set(words))})

    for t, i1, i2, j1, j2 in ops:
        S, H = ref[i1:i2], hyp[j1:j2]
        idx = list(range(i1, i2))       # script positions of S (kept aligned when S is filtered)
        # 2.6.3 (review of 2.6.2, MAJOR 1): once numbers are removed from a span the rest is judged POSITION BY POSITION,
        # never as one joined sound string (a sound missing before the number and one added after it cancelled out)
        paired = False
        # 1. numbers and counting words (owner 2026-12-12: always block). Every number / counting / quantity word of
        # the script must be heard as itself: a cardinal with the same value (strict, homophones included), a counting
        # or quantity word as the same word (inflection or homophone: « compte » / « comptent »). A cardinal the
        # transcriber hears where the script has none blocks unless the span is a homophone (« sans » / « cent »).
        sn = [w for w in S if is_number(w, text)]
        hcard = [w for w in H if _num_value(w) is not None and (w not in ("un", "une") or is_number(w, text))]
        # heard quantity / counting words count only against script numbers (« Oka » heard « aucun » is name noise)
        hn = [w for w in H if w in hcard or (sn and is_number(w, text))]
        if sn or hcard:
            if len(S) == len(H):    # position by position: each script number heard as itself, no other cardinal
                # 2.6.5 (owner rule « numbers always block »): a cardinal heard at a position whose script word is
                # not a number blocks, homophone or not (« dis » heard « dix », « si » heard « six »)
                ok = all((_num_match(a, b, lex) or _short_cardinal(a, b, idx[k], ref, lex, text)) if a in sn
                         else b not in hcard
                         for k, (a, b) in enumerate(zip(S, H)))
            else:
                ok = len(sn) == len(hn) and all(_num_match(a, b, lex) for a, b in zip(sn, hn))
            if not ok:
                # the owner counting-voice confusion, position by position (« deux ding » heard « de digne »)
                pairs = list(zip(S, H)) if len(S) == len(H) else []
                # review 2.6 finding 9: each covered number finding of the file covers ONE heard confusion of its word
                budget = dict(_count(counting_ok))
                cover = bool(counting_ok) and bool(pairs) and not hcard
                for a, b in pairs:
                    if a in sn:
                        cover = cover and b in COUNTING_HEARD.get(a, ()) and budget.get(a, 0) > 0
                        budget[a] = budget.get(a, 0) - 1
                if not cover:
                    add(t, S, H, "credible", "number", sn + hn)
                    continue
                add(t, [a for a, b in pairs if a in sn], [b for a, b in pairs if a in sn], "uncertain",
                    "owner_counting_confusion")
                keep = [k for k, (a, b) in enumerate(pairs) if a not in sn]
                S, H, idx = [S[k] for k in keep], [H[k] for k in keep], [idx[k] for k in keep]
                paired = True
                if not S:
                    continue
            elif sn and len(S) == len(H):
                # the script numbers were judged above (heard as themselves); the other words of the span go on
                judged = [k for k, a in enumerate(S) if a in sn and a != H[k]]
                if judged:
                    add(t, [S[k] for k in judged], [H[k] for k in judged], "uncertain", "number_heard_as_itself")
                keep = [k for k, a in enumerate(S) if a not in sn]
                S, H, idx = [S[k] for k in keep], [H[k] for k in keep], [idx[k] for k in keep]
                paired = True
                if not S:
                    continue
        # 2. insertion only
        if not S:
            neg = [w for w in H if w in NEGATIONS]
            add(t, S, H, "credible" if neg else "uncertain", "extra_meaning" if neg else "extra", neg)
            continue
        # 3. elided clitic only
        if all(w in CLITICS for w in S) and all(w in CLITICS or len(w) <= 2 for w in H):
            add(t, S, H, "uncertain", "elision")
            continue
        # 4. names / sound forms: the rest of the span must be heard or confirmed by the phone check
        special = [w for w in S if w in names or w in sforms]
        # 2.6.5 (re-check of 2.6.4, MAJOR B): a negation heard inside a name / sound-form span that the script span does
        # not have reverses the instruction (« Viens, Oka » heard « Viens pas, au cas »)
        # - unless the heard negation adds no sound to the script span (« Oka a un » heard « aucun » is the same sounds)
        sp_ = span_phones(S, lex)
        neg = [w for w in H if w in NEGATIONS and w not in S
               and not (sp_ and span_phones([w], lex) and _subseq(span_phones([w], lex), sp_))]
        # the documented recogniser confusion of an approved name (« Oka » transcribed « aucun », policy 2.6.1 name noise)
        # is the name, not a heard negation: one per occurrence of the name in the span
        for nm, heard in NAME_HEARD_AS.items():
            for _ in range(S.count(nm)):
                hit = next((w for w in neg if w in heard), None)
                if hit:
                    neg.remove(hit)
        if special and neg:
            add(t, S, H, "credible", "extra_meaning", neg)
            continue
        if special:
            rest = [k for k, w in enumerate(S) if w not in names and w not in sforms and w not in CLITICS]
            hp = span_phones(H, lex)
            bad = []
            if paired:
                # 2.6.4 (re-check of 2.6.3, older MAJOR): position by position, the heard word must BE the script word
                # (equal, homophone or inflection); containing its sounds is not enough (« roues » heard « trous »)
                bad = [S[k] for k in rest if not (S[k] == H[k] or homophone([S[k]], [H[k]], lex)
                                                   or same_lemma(S[k], H[k], lex))]
            else:
                # review 2.6 finding 1: a name never clears its neighbours by itself. 2.6.4: the non-name words must be
                # heard IN ORDER inside the transcriber's sounds, and every extra heard sound must sit where a name (or
                # sound form or clitic) explains it: « Oka et roues » heard « O caisse
                # trous » leaves [st] between « et » and « roues », which no name explains
                # 2.6.5 (re-check of 2.6.4, MAJOR A): the extra heard sounds a name / sound form / clitic may explain
                # must be its OWN unheard sounds - a subsequence of them, in order (« Oka a un » heard « aucun »: [ok]
                # is Oka's; « Moïse rit » heard « moi prit »: [mwap] is not Moïse's [mɔiz]; « Sara l'aime » heard
                # « Sarah crème »: [kʁ] is not the clitic's [l]). Heard exactly, it explains nothing more.
                # names: the gap must be a subsequence of the name's sounds (plus its documented transcription, « aucun »
                # for Oka). Sound forms (letters, syllables, onomatopoeia) have unreliable isolated pronunciations: an
                # unheard one allows as many sounds as it has; a single letter heard exactly allows ONE more sound, its
                # letter-name vowel when its recorded form is a bare consonant (« T » [t] heard « té »)
                rset, pos, budget, wild = set(rest), 0, [], 0
                for k, w in enumerate(S):
                    wp = span_phones([w], lex)
                    if k not in rset:
                        exact = bool(hp and wp and hp[pos:pos + len(wp)] == wp)
                        if exact:
                            pos += len(wp)
                        if w in names:
                            if not exact:
                                budget += wp or []
                                for al in sorted(NAME_HEARD_AS.get(w, ())):
                                    if al in H:
                                        budget += span_phones([al], lex) or []
                        elif not exact:
                            wild += len(wp) if wp else 2
                        elif w in sforms and len(w) == 1 and wp and all(x in CONS for x in wp):
                            wild += 1       # a letter whose recorded form lacks its letter-name vowel (« t » [t])
                        continue
                    j = _find(hp, wp, pos) if hp and wp else -1
                    if j == pos and j >= 0:
                        pos, budget, wild = j + len(wp), [], 0
                        continue
                    ev = pe.get(w) or {}
                    # merged into a neighbour (« Sara a » heard « Sarah »): its sounds are the neighbour's; it explains
                    # nothing else
                    if _merge(idx[k], ref, lex):
                        continue
                    if j > pos and _gap_ok(hp[pos:j], budget, wild):
                        pos, budget, wild = j + len(wp), [], 0
                        continue
                    # a short function word the phone check found intact (no deletion, no consonant / nasal edit):
                    # kept, but it explains no extra heard sound either
                    if w in FUNCTION_WORDS and not ev.get("deleted") and not ev.get("substantive"):
                        continue
                    bad.append(w)
                tail = hp[pos:] if hp else []
                if rest and tail and not _gap_ok(tail, budget, wild) and not (len(tail) == 1 and tail[0] in SIB) and not bad:
                    bad.append(S[rest[-1]])
            if bad:
                add(t, S, H, "credible", "substitution", bad)
            else:
                add(t, S, H, "uncertain", "name" if any(w in names for w in special) else "sound_form")
            continue
        # 5. deletion only: corroborated by the phone check?
        if not H:
            content = [w for w in S if w not in FUNCTION_WORDS and w not in VOWEL_FUNCTION and w not in CLITICS]
            for k, w in enumerate(S):
                ev = pe.get(w) or {}
                if w in NEGATIONS and w != "ne":
                    # review 2.6 finding 5: a dropped negation reverses the instruction
                    add("delete", [w], [], "credible", "missing", [w])
                elif len(content) >= 2 and w in content:
                    # two or more content words lost together: not a single-word recogniser slip
                    add("delete", [w], [], "credible", "missing", [w])
                elif ev.get("deleted"):
                    if _merge(idx[k], ref, lex):
                        add("delete", [w], [], "uncertain", "merge")
                    elif not ev.get("deleted_consonant") and w in VOWEL_FUNCTION:
                        # a vowel-only word (« à », « a », « en », « on », « ou ») lost in a vowel sequence: both
                        # recognisers' weakest class (vowel deletions, measured non-discriminating, policy 1.1)
                        add("delete", [w], [], "uncertain", "vowel_word_drop")
                    else:
                        add("delete", [w], [], "credible", "missing", [w])
                elif w in CLITICS:
                    add("delete", [w], [], "uncertain", "elision")
                else:
                    add("delete", [w], [], "uncertain", "drop_phones_present")
            continue
        # 6. substitution
        if not paired and homophone(S, H, lex):
            add(t, S, H, "uncertain", "homophone")
            continue
        if len(S) == len(H):
            bad = [a for a, b in zip(S, H) if not (homophone([a], [b], lex) or same_lemma(a, b, lex))]
            if not bad:
                add(t, S, H, "uncertain", "inflection" if any(same_lemma(a, b, lex) and a != b for a, b in zip(S, H))
                    else "homophone")
            else:
                add(t, S, H, "credible", "substitution", bad)
            continue
        add(t, S, H, "credible", "substitution", S)
    codes = sorted({"defect:asr_" + ("number" if s["cls"] == "number" else
                                     "word_missing" if s["cls"] == "missing" else "word_substitution")
                    for s in spans if s["kind"] == "credible"})
    return {"spans": spans, "credible": codes}


def _count(xs):
    out = {}
    for x in xs or ():
        out[x] = out.get(x, 0) + 1
    return out


def _subseq(part, whole):
    """part is a subsequence of whole (in order, gaps allowed)."""
    it = iter(whole)
    return all(any(x == y for y in it) for x in part)


def _gap_ok(gap, budget, wild):
    """Extra heard sounds explained: by a name's own sounds (in order), or - sound forms - by count only."""
    if _subseq(gap, budget):
        return True
    return wild > 0 and len(gap) <= wild + len(budget)


def _find(hay, needle, start=0):
    n = len(needle)
    for i in range(start, len(hay) - n + 1):
        if hay[i:i + n] == needle:
            return i
    return -1
