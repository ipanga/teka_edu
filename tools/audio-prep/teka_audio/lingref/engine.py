"""French linguistic reference engine: displayed text -> expected pronunciation (all acceptable variants).

It is a REFERENCE, separate from the synthesis planner (teka_audio.plan / rules.py): it never changes what the
voice is asked to say. When a planner is available (toolbox container: Piper's bundled espeak-ng), the synthesis
request of every word is recorded and checked against the acceptable variants; a request outside them is a
« conflict » (suspected existing defect). Without a planner (« rules-only » mode, pure Python) the expectation holds
only what the rules decide on their own (rule-decided words, liaisons, pauses, notes).

Rule metadata (id, category, sources, rationale, examples) lives in config/lingref/rules.json; the functions here
are keyed by the same ids (tests check both directions).
"""
from hashlib import sha256
import json
from pathlib import Path
import re

from .. import markup as M
from ..numbers import is_number_word
from ..plan import PAUSES, SPLIT_KINDS, Planner
from ..text import H_ASPIRE, NUMBER, PUNCT, QCLOSE, QOPEN, WORD, normalize_word, onset_class
from . import phones as P

CONFIG = Path(__file__).resolve().parent.parent.parent / "config"
REG = json.loads((CONFIG / "lingref" / "rules.json").read_text(encoding="utf-8"))
LEX = json.loads((CONFIG / "lingref" / "lexicon.json").read_text(encoding="utf-8"))
SYN_LEX = M.LEX
RULES = REG["rules"]
SCHEMA = "teka-v2-lingref-expectation/1"

LIAISON_CONS = {"z", "t", "n", "ʁ", "p", "k", "v"}
DETERMINERS_PL = {"les", "des", "ces", "mes", "tes", "ses", "nos", "vos", "leurs", "aux", "quels", "quelles",
                  "plusieurs", "quelques", "certains", "certaines", "deux", "trois", "vingt", "cent", "cents",
                  "aucuns", "aucunes"}
DETERMINERS_SG_LATENT = {"un", "aucun", "mon", "ton", "son", "tout", "quel", "cet", "petit"}
DETERMINERS_SG = {"le", "la", "l'", "un", "une", "mon", "ton", "son", "ma", "ta", "sa", "ce", "cet", "cette", "du", "au",
                  "notre", "votre", "leur", "chaque", "quel", "quelle", "aucun", "aucune"}
SUBJECT_PRON = {"il", "elle", "on", "ils", "elles", "qui", "ça", "cela", "ce", "c'", "je", "j'", "nous", "vous", "tu"}
PRONOUNS_LIAISON = {"nous", "vous", "ils", "elles", "on", "en", "les", "eux"}
PREP_MONO = {"dans", "chez", "sans", "sous", "en"}
PREP_FORBIDDEN = {"vers", "hors"}
ADV_MONO = {"très"}
ADV_OPT = {"pas", "jamais", "toujours", "trop", "beaucoup", "assez", "rien", "bien", "moins", "tout", "toutes", "tous"}
PREP_POLY = {"après", "avant", "depuis", "pendant", "devant"}
CONJ_OPT = {"quand", "mais", "dont", "soit"}
PREPOSED_ADJ = {"petit", "petits", "petite", "petites", "grand", "grands", "grande", "grandes", "gros", "grosse",
                "grosses", "bon", "bons", "bonne", "bonnes", "mauvais", "mauvaise", "mauvaises", "beau", "beaux", "bel",
                "belle", "belles", "joli", "jolis", "jolie", "jolies", "premier", "premiers", "première", "premières",
                "dernier", "derniers", "dernière", "dernières", "deuxième", "deuxièmes", "troisième", "autres",
                "mêmes", "nouveaux", "nouvel", "vieux", "vieil", "longs", "jeunes", "vrais", "vraies", "seuls",
                "seules", "différents", "différentes", "certains", "certaines", "plusieurs", "quelques", "second",
                "seconds", "secondes", "même"}
FUNCTION_NEXT = {"et", "ou", "à", "au", "aux", "en", "avec", "est", "sont", "a", "ont", "y", "on", "il", "elle", "ils",
                 "elles", "ici", "aussi", "encore", "alors", "après", "avant", "un", "une"}
VERB_HINT_NEXT = {"il", "elle", "on", "ils", "elles"}
LOCUTIONS_OBLIG = {("plus", "en"), ("petit", "à"), ("tout", "à"), ("temps", "en"), ("de", "haut"), ("haut", "en"),
                   ("vis", "à"), ("pas", "à"), ("mot", "à"), ("nez", "à"), ("bras", "en"), ("dos", "à"),
                   ("les", "uns"), ("les", "unes"), ("c'est", "à"), ("tout", "au"), ("tout", "en")}
LOCUTIONS_OPT = {("pas", "à"), ("mot", "à"), ("nez", "à"), ("dos", "à"), ("bras", "en")}  # usual readings vary
NO_LATENT = {"sept", "huit", "net", "ouest", "fils", "os", "ours", "sens", "hélas", "mars", "bus", "maïs", "tous",
             "plus", "six", "dix", "cinq", "neuf", "chut", "tchic", "tuuut", "tuut", "tuiit", "boum", "clap", "claps"}
YW_ONSET = {"oui", "ouistiti", "ouate", "yaourt", "yaourts", "yoga", "yoyo", "yack", "whisky", "week-end", "yeti",
            "yéti", "ouf"}
NUMERAL_ONSET = {"onze", "onzième", "huit", "huitième", "un", "une"}  # un/une: OQLF exception (liaison possible)
EN_PRON_VERBS = {"a", "ai", "as", "avons", "avez", "ont", "est", "es", "sont", "était", "étaient", "aime", "aiment",
                 "entend", "entends", "entendent", "attend", "attends", "arrive", "arrivent", "ouvre", "ouvrent",
                 "imite", "écoute", "écoutent", "écris", "écrit", "aide", "aident", "allons", "allez", "habite",
                 "invente", "observe", "utilise", "achète", "y"}
SINGLE_LETTER_SOUNDS = {"a": "a", "i": "i", "o": "o", "u": "y", "é": "e", "è": "ɛ", "ou": "u", "on": "ɔ̃", "an": "ɑ̃",
                        "in": "ɛ̃"}
ELIDABLE = {"le": "l'", "la": "l'", "de": "d'", "je": "j'", "me": "m'", "te": "t'", "se": "s'", "ne": "n'",
            "que": "qu'", "ce": "c'", "jusque": "jusqu'", "lorsque": "lorsqu'", "puisque": "puisqu'"}
ELISION_FULL = {"l'": ["le", "la"], "d'": ["de"], "j'": ["je"], "m'": ["me"], "t'": ["te"], "s'": ["se", "si"],
                "n'": ["ne"], "qu'": ["que"], "c'": ["ce"], "jusqu'": ["jusque"], "lorsqu'": ["lorsque"],
                "puisqu'": ["puisque"]}
SYLLABLE_CUES = re.compile(r"syllab|\btapes?\b|\bclaps?\b|morceaux?\b|recoll", re.I)
CLITIC_SCHWA = {"le", "de", "je", "me", "te", "se", "ne", "que", "ce"}
OBSTRUENT_LIQUID = re.compile(r"[pbtdkɡfv][ʁl]$")
MONTHS_VOWEL = {"avril", "août", "octobre"}
MONTHS = {"janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre",
          "décembre"}
NEUF_V = {"ans", "heures", "hommes", "autres"}
ENT_NOUNS = {"dent", "dents", "vent", "vents", "moment", "moments", "argent", "parent", "parents", "souvent", "comment",
             "cent", "cents", "client", "président", "serpent", "serpents", "accident", "talent", "content", "contents",
             "absent", "présent", "différent", "différents", "prudent", "évident", "urgent", "lent", "couvent",
             "enfant", "enfants", "pendant", "devant", "dent", "agent", "ent", "rent", "pent", "ment", "trent"}
OPERATOR_AFTER = {"égale", "égalent", "égal", "font", "fait", "donne", "donnent"}


# ------------------------------------------------------------------ small helpers
class Hit:
    def __init__(self, rule, variants=None, liaison=None, consonant=None, note="", human=False, check=True):
        self.rule = rule
        self.variants = variants        # list of IPA strings (complete forms incl. any liaison consonant) or None
        self.liaison = liaison          # obligatory | optional | forbidden | none (when the rule decides it)
        self.consonant = consonant      # liaison consonant phone
        self.note = note
        self.human = human
        self.check = check              # False: the request is recorded, never called a conflict (human review)


def rule_meta(rid):
    r = RULES[rid]
    return {"rule_id": rid, "source_url": r["sources"][0], "rationale": r["rationale"]}


def last_part(w):
    return w.split("-")[-1] if w else w


def latent_consonant(w):
    """Orthographic latent (liaison) consonant of a word, or None."""
    w = last_part(w)
    if not w or w in NO_LATENT:
        return None
    if w in ("trop", "beaucoup"):
        return "p"
    if w == "long":
        return "k"
    if w in ("un", "aucun", "chacun", "quelqu'un", "mon", "ton", "son", "en", "on", "bien", "rien", "commun", "bon", "certain", "plein",
             "divin", "moyen", "ancien", "lointain", "prochain", "vilain", "humain"):
        return "n"
    if w in ("premier", "dernier", "léger", "entier", "fier"):
        return "ʁ"
    if w.endswith(("s", "x", "z")):
        return "z"
    if w.endswith(("t", "d")):
        return "t"
    if len(w) > 3 and w.endswith("er"):
        return "ʁ"
    return None


def is_proper(tok, prev_tok_sentence_break):
    t = tok.text
    return t[:1].isupper() and len(t) > 1 and not prev_tok_sentence_break


# ------------------------------------------------------------------ text model
class Word:
    def __init__(self, idx, toks_i, tokens, ann):
        self.index = idx
        self.toks = toks_i
        self.tokens = tokens
        first, last = tokens[toks_i[0]], tokens[toks_i[-1]]
        self.surface = "".join(tokens[i].text + ("" if tokens[i].text[-1:] in "'’" else " ") for i in toks_i).strip()
        self.norm = normalize_word(self.surface)
        self.head = normalize_word(last.text)        # last token (the word after an elided clitic)
        self.first = normalize_word(first.text)
        self.start = first.start
        self.quoted = first.quoted
        self.sentence = first.sentence
        self.ann = ann
        self.slot = ann is not None and ann["kind"] in ("phoneme", "real_sound")
        self.spoken = None
        self.capital = last.text[:1].isupper()
        self.hits = []
        self.requested = None
        self.std = None


class Text:
    """Words (planner groups), boundaries and tokens of one narration text."""

    def __init__(self, markup, grade, policy=PAUSES):
        self.markup = markup
        self.grade = grade
        text, ann, pauses = M.to_planner_input(markup)
        self.planner_text = text
        toks, aw, bounds = M.analyse(markup, grade, policy)
        self.tokens = toks
        self.bounds = bounds
        self.ann_by_tok = {w["i"]: w["annotation"] for w in aw if w["annotation"]}
        self.spoken = {w["i"]: w["spoken"] for w in aw}
        self.imitation = {w["i"]: w["imitation"] for w in aw}
        widx = [w["i"] for w in aw]
        self.widx = widx
        pl = Planner(None, policy=policy)
        from .. import rules as R
        ctx = R.Context(toks, {i: s for i, s in self.spoken.items() if toks[i].kind == NUMBER})
        words = []
        run = []

        def flush():
            if run:
                for g in pl._groups(toks, ctx, run):
                    words.append(g)
                run.clear()
        for i in widx:
            a = self.ann_by_tok.get(i)
            if a is not None and a["kind"] in ("phoneme", "real_sound"):
                flush()
                words.append([i])
            else:
                run.append(i)
        flush()
        self.words = [Word(n, g, toks, self.ann_by_tok.get(g[0]) if len(g) == 1 else None) for n, g in enumerate(words)]
        for w in self.words:
            if w.slot:
                w.surface = M.strip(w.ann["raw"]) if w.ann["kind"] == "phoneme" else w.ann["raw"]
                w.norm = normalize_word(w.surface)
            w.spoken = "".join(self.spoken.get(i, toks[i].text) + ("" if toks[i].text[-1:] in "'’" else " ")
                               for i in w.toks).strip()
            w.imitation = any(self.imitation.get(i) for i in w.toks)

    # ---- neighbourhood
    def nxt(self, w):
        return self.words[w.index + 1] if w.index + 1 < len(self.words) else None

    def prv(self, w):
        return self.words[w.index - 1] if w.index > 0 else None

    def between(self, a, b):
        """Tokens between word a and word b."""
        return self.tokens[a.toks[-1] + 1:b.toks[0]]

    def boundary(self, a, b):
        """(kind, planned_ms) of the planner's boundary between a and b (pure analysis)."""
        k = self.bounds.get((a.toks[-1], b.toks[0]))
        return (k[0], k[2]) if k else ("none", None)

    def broken(self, a, b):
        """True if punctuation or quotes separate a and b (no liaison across)."""
        if b is None:
            return True
        return any(t.kind in (PUNCT, QOPEN, QCLOSE) for t in self.between(a, b)) or a.slot or b.slot

    def onset(self, w):
        if w.slot:
            return "pause"
        s = normalize_word(w.spoken)
        if s in YW_ONSET or s.split("-")[0] in YW_ONSET:
            return "yw"
        if s.split("'")[-1] in ("yeux", "y") or s.startswith("y-"):
            return "vowel"  # « les yeux » [lezjø], « allons-y »
        return onset_class(s)

    def sentence_initial(self, w):
        p = self.prv(w)
        return p is None or any(t.kind == PUNCT and t.text in (".", "!", "?", "…", "...") for t in self.between(p, w))

    def proper(self, w):
        return w.capital and len(w.head) > 1 and not self.sentence_initial(w) and not (w.ann and w.ann["kind"] == "letter")

    def clause_words(self, w):
        out = []
        k = w.index - 1
        while k >= 0:
            p = self.words[k]
            if self.broken(p, self.words[k + 1]):
                break
            out.append(p)
            k -= 1
        return out


# ------------------------------------------------------------------ rule functions (return Hit or None)
def r_plus(T, w):
    if w.head != "plus" or len(w.toks) != 1:
        return None
    p, n = T.prv(w), T.nxt(w)
    pw = p.head if p and not T.broken(p, w) else None
    nw = n.head if n and not T.broken(w, n) else None
    on = "pause" if T.broken(w, n) else T.onset(n)
    pp = T.prv(p) if p else None
    num = lambda x: x is not None and (is_number_word(x) or x.isdigit())
    if num(pw) and num(nw):
        return Hit("LR-PLUS-ADDITION", ["plys"], "none")
    if pw in ("non", "ni") or (pw == "en" and pp is not None and pp.head == "plus"):
        return Hit("LR-PLUS-FIXED-PLY", ["ply"], "forbidden" if on == "vowel" else "none")
    if nw == "en" and n is not None and T.nxt(n) is not None and T.nxt(n).head == "plus":
        return Hit("LR-PLUS-LIAISON-PLYZ", ["plyz"], "obligatory", "z")
    if nw == "ou" and T.nxt(n) is not None and T.nxt(n).head == "moins":
        return Hit("LR-PLUS-LIAISON-PLYZ", ["plyz"], "obligatory", "z")
    if pw == "qui" and nw == "est":
        return Hit("LR-PLUS-LIAISON-PLYZ", ["plyz"], "obligatory", "z")
    if on == "vowel" and n is not None and T.proper(n):
        return Hit("LR-PLUS-PROPER-NOUN", ["ply"], "forbidden")
    clause = [x.head for x in T.clause_words(w)]
    neg = ("ne" in clause or "n'" in clause or any(x.first in ("n'",) for x in T.clause_words(w))) and pw != "pas"
    if neg:
        if on == "vowel":
            return Hit("LR-PLUS-NEGATION", ["plyz"], "obligatory", "z")
        return Hit("LR-PLUS-NEGATION", ["ply"], "none")
    if pw in ("en", "au", "sans", "bien") or (pw == "de" and nw != "en"):
        return Hit("LR-PLUS-LOCUTION-VARIATION", ["ply", "plys"], "none" if on != "vowel" else "optional", "z")
    if p is not None and pw == "a" and pp is not None and pp.head == "y" and on == "pause":
        return Hit("LR-PLUS-PAUSE", ["plys"], "none")
    if nw in ("que", "qu'") or (n is not None and n.first == "qu'"):
        return Hit("LR-PLUS-QUE", ["plys", "ply"], "none")
    if nw in ("de", "d'") or (n is not None and n.first == "d'"):
        return Hit("LR-PLUS-DE-QUANTITY", ["plys", "ply"], "none")
    if on == "pause":
        return Hit("LR-PLUS-PAUSE", ["plys"], "none")
    if on == "vowel":
        return Hit("LR-PLUS-LIAISON-PLYZ", ["plyz"], "obligatory", "z")
    return Hit("LR-PLUS-CONSONANT", ["ply"], "none")


def _num_role(T, w):
    """'pause' | 'det_v' | 'det_c' | 'pron' | 'date_v' | 'date_c' | 'mult' (before mille/million...)."""
    n = T.nxt(w)
    if T.broken(w, n) or w.quoted:
        return "pause"
    nw = n.head
    p = T.prv(w)
    if nw in MONTHS:
        return "date_v" if nw in MONTHS_VOWEL else "date_c"
    if nw in ("mille", "million", "millions", "milliard", "milliards"):
        return "mult"
    if nw in ("pour",) and T.nxt(n) is not None and T.nxt(n).head == "cent":
        return "pourcent"
    if p is not None and not T.broken(p, w) and p.head in ("page", "numéro", "chiffre", "nombre"):
        return "pron"
    if nw in ("et", "ou", "à", "de", "d'", "sur", "dans", "plus", "moins", "fois", "par", "est", "sont", "égale",
              "égalent", "font", "fait", "comme", "en", "y", "pour", "avec", "aussi", "ici", "là", "vont", "va", "ont",
              "a", "restent", "reste", "manque", "manquent", "vient", "viennent") or \
            (nw.endswith("ent") and nw not in ENT_NOUNS and not nw.endswith("ment")) or \
            is_number_word(nw) or nw.isdigit() or n.first in ("d'", "c'", "qu'"):
        return "pron"
    on = T.onset(n)
    return "det_v" if on == "vowel" else "det_c"


NUMBER_TABLE = {
    # role -> variants
    "six": {"pause": ["sis"], "pron": ["sis"], "det_v": ["siz"], "det_c": ["si"], "mult": ["si"],
            "date_v": ["sis", "siz"], "date_c": ["sis", "si"], "pourcent": ["si", "sis"]},
    "dix": {"pause": ["dis"], "pron": ["dis"], "det_v": ["diz"], "det_c": ["di"], "mult": ["di"],
            "date_v": ["dis", "diz"], "date_c": ["dis", "di"], "pourcent": ["di", "dis"]},
    "cinq": {"pause": ["sɛ̃k"], "pron": ["sɛ̃k"], "det_v": ["sɛ̃k"], "det_c": ["sɛ̃k", "sɛ̃"], "mult": ["sɛ̃k", "sɛ̃"],
             "date_v": ["sɛ̃k"], "date_c": ["sɛ̃k"], "pourcent": ["sɛ̃k"]},
    "huit": {"pause": ["ɥit"], "pron": ["ɥit"], "det_v": ["ɥit"], "det_c": ["ɥi"], "mult": ["ɥi"],
             "date_v": ["ɥit"], "date_c": ["ɥit", "ɥi"], "pourcent": ["ɥit", "ɥi"]},
    "neuf": {"pause": ["nœf"], "pron": ["nœf"], "det_v": ["nœf"], "det_c": ["nœf"], "mult": ["nœf"],
             "date_v": ["nœf"], "date_c": ["nœf"], "pourcent": ["nœf"]},
    "sept": {r: ["sɛt"] for r in ("pause", "pron", "det_v", "det_c", "mult", "date_v", "date_c", "pourcent")},
    "vingt": {"pause": ["vɛ̃"], "pron": ["vɛ̃"], "det_v": ["vɛ̃t"], "det_c": ["vɛ̃"], "mult": ["vɛ̃"],
              "date_v": ["vɛ̃t"], "date_c": ["vɛ̃"], "pourcent": ["vɛ̃"]},
}
NUMBER_RULE = {"six": "LR-NUM-SIX-DIX", "dix": "LR-NUM-SIX-DIX", "cinq": "LR-NUM-CINQ", "huit": "LR-NUM-HUIT",
               "neuf": "LR-NUM-NEUF", "sept": "LR-NUM-SEPT", "vingt": "LR-NUM-VINGT"}


def r_numbers(T, w):
    if len(w.toks) != 1:
        return None
    s = normalize_word(w.spoken)
    parts = s.replace("-", " ").split()
    if not parts or not all(is_number_word(x) or x == "et" for x in parts):
        return None
    if len(parts) > 1:
        return r_number_compound(T, w, parts)
    x = parts[0]
    if x not in NUMBER_TABLE:
        return None
    role = _num_role(T, w)
    if x == "neuf" and role in ("det_v",) and T.nxt(w).head in NEUF_V:
        return Hit("LR-NUM-NEUF", ["nœv"], "obligatory", "v", "neuf + ans/heures/hommes/autres : [nœv] (OQLF)")
    v = NUMBER_TABLE[x][role]
    liaison = {"det_v": "obligatory" if x in ("six", "dix", "vingt") else "none"}.get(role, "none")
    if role == "date_v" and x in ("six", "dix"):
        liaison = "optional"
    cons = {"six": "z", "dix": "z", "vingt": "t"}.get(x)
    return Hit(NUMBER_RULE[x], v, liaison, cons, "rôle détecté : %s" % role)


def r_number_compound(T, w, parts):
    """dix-sept, dix-huit, dix-neuf, vingt-x, quatre-vingt-x: internal consonants (OQLF vingt; TLFi dix)."""
    s = "-".join(parts)
    fixed = {"dix-sept": ["disɛt"], "dix-huit": ["dizɥit"], "dix-neuf": ["diznœf"]}
    if s in fixed:
        role = _num_role(T, w)
        v = fixed[s]
        if s == "dix-huit" and role == "det_c":
            v = ["dizɥi", "dizɥit"]
        return Hit("LR-NUM-DIX-COMPOUND", v, "none")
    if parts[0] == "vingt" and len(parts) >= 2:
        return Hit("LR-NUM-VINGT", None, None, None, "vingt dans 21-29 : t prononcé (vingt-deux [vɛ̃tdø])")
    if parts[:2] == ["quatre", "vingt"] and len(parts) >= 3:
        return Hit("LR-NUM-VINGT", None, None, None, "quatre-vingt-x : t de vingt muet (OQLF)")
    return None


def r_homograph(T, w):
    h = w.head
    p, n = T.prv(w), T.nxt(w)
    pw = p.head if p is not None and not T.broken(p, w) else None
    nw = n.head if n is not None and not T.broken(w, n) else None
    if len(w.toks) == 1 and h == "est" and not "-" in w.norm:
        if pw in ("l'",) or (p is not None and p.norm in ("l'", "à l'", "de l'")) or w.first == "l'" or \
                pw in ("nord", "sud") or (w.norm.startswith("l'") and len(w.toks) > 1):
            return Hit("LR-HOMOGRAPH-EST", ["ɛst"], "none", None, "nom (point cardinal) : [ɛst]")
        return Hit("LR-HOMOGRAPH-EST", ["ɛ", "e"], None, "t", "verbe être : [ɛ] (ou [e]) ; liaison [t] facultative")
    if w.norm.endswith("l'est") and len(w.toks) == 2 and w.first == "l'":
        return Hit("LR-HOMOGRAPH-EST", ["lɛst"], "none", None, "nom (point cardinal) : [ɛst]")
    if h == "tous" and len(w.toks) == 1:
        if nw in ("les", "ces", "mes", "tes", "ses", "nos", "vos", "leurs", "ceux", "celles"):
            return Hit("LR-HOMOGRAPH-TOUS", ["tu"], "none", None, "adjectif/déterminant devant déterminant : [tu]")
        return Hit("LR-HOMOGRAPH-TOUS", ["tus"], "none", None, "pronom : [tus]")
    if h == "fils" and len(w.toks) == 1:
        if pw in ("mon", "ton", "son", "le", "un", "notre", "votre", "leur", "ses", "mes", "tes", "nos", "vos", "leurs",
                  "petit", "grand") and not (n is not None and n.head in ("électriques", "de", "du")):
            return Hit("LR-HOMOGRAPH-FILS", ["fis"], "none", None, "enfant : [fis]")
        return Hit("LR-HOMOGRAPH-FILS", ["fis", "fil"], "none", None, "ambigu (enfant [fis] / fils à coudre [fil]) : "
                   "à confirmer par le sens", human=True, check=False)
    if h == "os" and len(w.toks) == 1:
        if pw in ("les", "des", "ces", "mes", "ses", "deux", "trois", "quatre", "plusieurs", "quelques"):
            return Hit("LR-HOMOGRAPH-OS", ["o", "ɔs"], "none", None, "pluriel : [o] (norme) ou [ɔs] (usage)")
        return Hit("LR-HOMOGRAPH-OS", ["ɔs"], "none", None, "singulier : [ɔs]")
    if h in ("sens",) and len(w.toks) == 1:
        if pw in ("je", "tu") or "-" in w.norm:
            return Hit("LR-HOMOGRAPH-SENS", ["sɑ̃"], None, None, "verbe sentir : [sɑ̃]")
        if pw in ("le", "un", "ce", "bon", "même", "son", "mon", "ton", "dans", "les", "cinq") or nw in ("de", "du", "d'"):
            return Hit("LR-HOMOGRAPH-SENS", ["sɑ̃s"], "none", None, "nom : [sɑ̃s]")
        return None
    if h.startswith("sens-") and h.split("-")[1] in ("tu", "il", "elle", "on"):
        return None
    if h == "as" and len(w.toks) == 1:
        if pw in ("tu",) or (p is not None and p.head == "tu"):
            return Hit("LR-HOMOGRAPH-AS", ["a"], None, "z", "verbe avoir : [a]")
        if pw in ("un", "l'", "les", "des", "cet") or w.first == "l'":
            return Hit("LR-HOMOGRAPH-AS", ["ɑs", "as"], "none", None, "nom (carte, champion) : [ɑs]")
    if h in ("couvent", "président", "résident", "affluent", "expédient", "violent", "convient") and len(w.toks) == 1:
        if pw in ("ils", "elles") or (p is not None and p.head.endswith("s") and p.head not in DETERMINERS_PL and
                                      T.prv(p) is not None and T.prv(p).head in DETERMINERS_PL):
            base = {"couvent": "kuv", "président": "pʁezid", "résident": "ʁezid", "affluent": "afly", "expédient": "ɛkspedi",
                    "violent": "vjɔl", "convient": "kɔ̃vjɛ̃"}[h]
            return Hit("LR-HOMOGRAPH-ENT", [base], None, "t", "verbe (3e pers. du pluriel) : -ent muet")
        if h == "convient":
            return None
        base = {"couvent": "kuvɑ̃", "président": "pʁezidɑ̃", "résident": "ʁezidɑ̃", "affluent": "aflyɑ̃",
                "expédient": "ɛkspedjɑ̃", "violent": "vjɔlɑ̃"}[h]
        return Hit("LR-HOMOGRAPH-ENT", [base], None, "t", "nom/adjectif : [ɑ̃]")
    if h == "fait" and pw == "en" and len(w.toks) == 1 and (p is None or T.prv(p) is None or T.prv(p).head not in
                                                             ("il", "elle", "on", "ce", "c'", "qu'", "que")):
        return Hit("LR-HOMOGRAPH-EN-FAIT", ["fɛt", "fɛ"], "none", None, "locution « en fait » : [fɛt] (usage), [fɛ]")
    return None


def r_lexicon(T, w):
    for table, rid in (("exceptions", "LR-LEX-EXCEPTION"), ("cultural", "LR-LEX-CULTURAL")):
        key = w.head if len(w.toks) > 1 and w.first.endswith("'") else w.norm
        e = LEX[table].get(key) if not key.startswith("_") else None
        if e:
            pre = ""
            if len(w.toks) > 1 and w.first.endswith("'"):
                pre = {"l'": "l", "d'": "d", "j'": "ʒ", "m'": "m", "t'": "t", "s'": "s", "n'": "n", "qu'": "k", "c'": "s"}.get(w.first, "")
            return Hit(rid, [pre + v for v in e["ipa"]], None, None, e["why"] + " (" + e["source"] + ")")
    return None


def r_proper(T, w):
    e = LEX["properNames"].get(w.head)
    if e and (w.capital or w.quoted):
        return Hit("LR-PROPER-NAME", None, None, None, e["why"], human=True, check=False)
    return None


def r_onomatopoeia(T, w):
    if w.imitation or w.head in LEX["onomatopoeia"]["words"] or re.search(r"([aeiouyêé])\1\1", w.head or ""):
        return Hit("LR-ONOMATOPOEIA", None, None, None, "onomatopée / imitation : lecture enregistrée, acceptabilité "
                   "décidée à l'écoute", human=True, check=False)
    return None


def r_letter(T, w):
    a = w.ann
    if a is None:
        return None
    if a["kind"] == "letter":
        l = a["value"].lower()
        v = [SYN_LEX["letterNames"]["ipa"][l]] + LEX["letterNameVariants"]["extra"].get(l, [])
        return Hit("LR-LETTER-NAME", v, None, None, "nom de la lettre « %s »" % a["value"])
    return None


def r_markup_ipa(T, w):
    """Author-forced phonemes: the expected form only when no linguistic rule decides the word (a forced form that
    contradicts a reference rule is reported as a conflict)."""
    a = w.ann
    if a is not None and a["kind"] == "ipa":
        return Hit("LR-MARKUP-IPA", [a["phonemes"]], None, None, "phonèmes imposés par l'auteur ({ipa:})")
    return None


def r_slot(T, w):
    a = w.ann
    if a is None or a["kind"] not in ("phoneme", "real_sound"):
        return None
    if a["kind"] == "phoneme":
        return Hit("LR-PHONEME-SLOT", None, "none", None, "phonème tenu [%s] (enregistrement), jamais le nom de la lettre"
                   % a["value"], check=False)
    return Hit("LR-REAL-SOUND-SLOT", None, "none", None, "enregistrement réel (%s), jamais synthétisé" % a["soundId"],
               check=False)


def r_sound_vowel(T, w):
    """« le son « a » » : a quoted vowel letter announced as a sound is the vowel phoneme."""
    if not w.quoted or w.head not in SINGLE_LETTER_SOUNDS:
        return None
    p = T.prv(w)
    if p is None or p.head not in ("son", "sons"):
        return None
    return Hit("LR-SOUND-VOWEL", [SINGLE_LETTER_SOUNDS[w.head]], "none", None, "voyelle annoncée comme son : le phonème")


SYLL_STOP = {"et", "ou", "oui", "non", "puis", "le", "la", "les", "un", "une", "deux", "trois", "tape", "tapes",
             "stop", "clap", "claps", "boum", "ding", "tchic"}


def syllable_runs(T):
    """Clauses made only of short comma-separated fragments that spell one word syllable by syllable
    (« cho, co, lat. », « « O, range » », « Pa, nier et pou, sin : ») in a text that talks about syllables/claps."""
    if not SYLLABLE_CUES.search(T.markup):
        return []

    def opens(a, b):  # boundary before b starts a clause
        if a is None:
            return True
        if a.head == "et":
            return True
        return any((t.kind == PUNCT and t.text in ".:;!?…") or t.kind == QOPEN for t in T.between(a, b))

    def comma_only(a, b):
        bt = T.between(a, b)
        return any(t.kind == PUNCT and t.text == "," for t in bt) and all(
            (t.kind == PUNCT and t.text == ",") or t.kind in (QOPEN, "space") for t in bt)

    def closes(a, b):
        if b is None:
            return True
        if b.head == "et":
            return True
        return any((t.kind == PUNCT and t.text in ".:;!?…") or t.kind == QCLOSE for t in T.between(a, b))
    out = []
    ws = T.words
    k = 0
    while k < len(ws):
        if not opens(ws[k - 1] if k else None, ws[k]):
            k += 1
            continue
        run = [ws[k]]
        j = k
        while j + 1 < len(ws) and comma_only(ws[j], ws[j + 1]):
            run.append(ws[j + 1])
            j += 1
        nxt = ws[j + 1] if j + 1 < len(ws) else None
        frag = lambda x: len(x.toks) == 1 and x.tokens[x.toks[0]].kind == WORD and len(x.head) <= 5 and not x.slot \
            and x.head not in SYLL_STOP
        if len(run) >= 2 and closes(run[-1], nxt) and all(frag(x) for x in run) and \
                len({x.head for x in run}) > 1:
            joined = "".join(x.head for x in run)
            if len(joined) >= 4:
                out.append((run, joined))
        k = j + 1
    return out


def r_quoted_syllable(T, w):
    return None  # handled per run in build(): rule LR-SYLLABLE-ORAL


# ---- liaison classification
VERB_FORMS = {"est", "sont", "ont", "a", "as", "es", "va", "vont", "font", "fait", "dit", "met", "voit", "sait", "veut",
              "peut", "doit", "vient", "viennent", "prend", "sent", "part", "sert", "court", "dort", "reste", "restent"}
OBJ_CLITICS = {"le", "la", "les", "l'", "lui", "leur", "me", "m'", "te", "t'", "se", "s'", "nous", "vous", "en", "y"}


def _verbish(x):
    return x is not None and ((x.endswith("ent") and x not in ENT_NOUNS and not x.endswith("ment")) or x in VERB_FORMS)


def liaison(T, w):
    """(class, rule_id or None, consonant) for the boundary after word w."""
    n = T.nxt(w)
    h = w.head
    c = latent_consonant(h) if not w.slot else None
    if w.std is not None and c is not None and w.std:
        last, letter = w.std[-1], last_part(h)[-1]
        verb_ent = h.endswith("ent") and h not in ENT_NOUNS and w.std[-1] != "ɑ̃"
        pron = {"t": ("t",), "d": ("d", "t"), "s": ("s",), "x": ("s", "k"), "z": ("z",), "p": ("p",), "g": ("ɡ", "k"),
                "r": ("ʁ",)}.get(letter, ())
        if last in pron and not verb_ent:
            c = None  # final consonant already pronounced: enchaînement, not liaison
    if n is None:
        return ("none", None, None)
    between = T.between(w, n)
    if any(t.kind == PUNCT for t in between) or w.slot or n.slot:
        return ("forbidden", "LR-LIAISON-FORBIDDEN-PUNCT", c) if c and T.onset(n) == "vowel" else ("none", None, None)
    on = T.onset(n)
    if h == "et" and on == "vowel":
        return ("forbidden", "LR-LIAISON-FORBIDDEN-ET", "t")
    if c is None:
        return ("none", None, None)
    if on == "h_aspire":
        if n.head in NUMERAL_ONSET or n.head.startswith("huit") or n.head.startswith("onz"):
            return ("forbidden", "LR-LIAISON-FORBIDDEN-NUMERAL", c)
        return ("forbidden", "LR-LIAISON-FORBIDDEN-H-ASPIRE", c)
    if on == "yw":
        return ("forbidden", "LR-LIAISON-FORBIDDEN-YW", c)
    if on != "vowel":
        return ("none", None, None)
    if any(t.kind in (QOPEN, QCLOSE) for t in between):
        return ("optional", "LR-LIAISON-UNCLASSIFIED", c)  # quotation marks: a break may or may not be made
    nh = n.head
    p = T.prv(w)
    pw = p.head if p is not None and not T.broken(p, w) else None
    pp = T.prv(p) if p is not None else None
    ppw = pp.head if pp is not None and not T.broken(pp, p) else None
    n_letter = n.ann is not None and n.ann["kind"] == "letter" or (len(nh) == 1 and T.broken(n, T.nxt(n)))
    n_verb = _verbish(nh) and not n_letter
    p = T.prv(w)
    pw = p.head if p is not None and not T.broken(p, w) else None
    if nh in ("et", "ou") and (is_number_word(h) or h.isdigit()):
        return ("forbidden", "LR-LIAISON-FORBIDDEN-NUMBER-NAME", c)
    if nh == "et" and not h.endswith(("s", "x")) and h not in ("tout", "c'est") and not w.norm.endswith("'est") \
            and h not in ("est", "sont", "ont", "font", "vont") and h not in DETERMINERS_SG_LATENT | {"un"} \
            and not _verbish(h) and not (pw in SUBJECT_PRON or (p is not None and p.first in ("j'", "n'"))):
        return ("forbidden", "LR-LIAISON-FORBIDDEN-SINGULAR", c)
    if (h, nh) in LOCUTIONS_OBLIG or (w.norm, nh) in LOCUTIONS_OBLIG:
        if (h, nh) in LOCUTIONS_OPT:
            return ("optional", "LR-LIAISON-OPTIONAL-LOCUTION", c)
        return ("obligatory", "LR-LIAISON-OBLIG-LOCUTION", c)
    if pw == "tu" and h.endswith("s") and h not in PRONOUNS_LIAISON and h not in ("es", "as"):
        return ("forbidden", "LR-LIAISON-FORBIDDEN-TU-VERB", c)
    if h in PREP_FORBIDDEN or (pw == "à" and h == "travers") or h == "selon":
        return ("forbidden", "LR-LIAISON-FORBIDDEN-PREP", c)
    if T.proper(n) and h not in DETERMINERS_PL and h not in DETERMINERS_SG_LATENT:
        return ("optional", "LR-LIAISON-OPTIONAL-PROPER-NAME", c)
    noun_son = h in ("son", "sons") and pw in DETERMINERS_SG | DETERMINERS_PL  # « un son aigu » : the noun
    if (h in DETERMINERS_PL or h in ("un", "aucun", "mon", "ton", "son", "quel", "cet")) and not noun_son:
        if h in ("les", "des") and (pw in SUBJECT_PRON | {"ne", "n'"} or (p is not None and p.first in ("n'", "j'"))):
            return ("obligatory", "LR-LIAISON-OBLIG-PRONOUN", c)
        if n_verb or (nh in FUNCTION_NEXT and not n_letter) or is_number_word(nh):
            return ("optional", "LR-LIAISON-UNCLASSIFIED", c)  # pronoun or number name, not a determiner here
        return ("obligatory", "LR-LIAISON-OBLIG-DETERMINER", c)
    if h in ("nous", "vous", "ils", "elles", "on", "eux"):
        if h in ("ils", "elles", "on"):
            return ("obligatory", "LR-LIAISON-OBLIG-PRONOUN", c)
        if pw in ("avec", "pour", "chez", "à", "de", "sans", "sur", "entre", "que", "qu'", "et", "ou", "comme") or \
                (p is not None and "-" in p.norm):
            return ("optional", "LR-LIAISON-OPTIONAL-VERB", c)
        return ("obligatory", "LR-LIAISON-OBLIG-PRONOUN", c)
    if "-" in w.norm and last_part(w.norm) in ("les", "nous", "vous", "en", "eux"):
        return ("optional", "LR-LIAISON-OPTIONAL-VERB", c)
    if h in PREP_MONO:
        return ("obligatory", "LR-LIAISON-OBLIG-PREPOSITION", c)
    if h in ADV_MONO:
        return ("obligatory", "LR-LIAISON-OBLIG-ADVERB", c)
    if h in PREPOSED_ADJ:
        if (nh in FUNCTION_NEXT and not n_letter) or n_verb or (pw in ("le", "la", "l'", "un", "du", "au") and nh in ("est", "a")
                                                                and not n_letter):
            if h.endswith(("s", "x")):
                return ("optional", "LR-LIAISON-OPTIONAL-PLURAL", c)
            return ("forbidden", "LR-LIAISON-FORBIDDEN-SINGULAR", c)
        return ("obligatory", "LR-LIAISON-OBLIG-ADJECTIVE", c)
    if h in ("est", "sont", "était", "étaient", "suis", "es", "as") or w.norm.endswith("'est"):
        return ("optional", "LR-LIAISON-OPTIONAL-ETRE", c)
    if h in CONJ_OPT:
        return ("optional", "LR-LIAISON-OPTIONAL-CONJ", c)
    if h in ADV_OPT:
        return ("optional", "LR-LIAISON-OPTIONAL-ADVERB", c)
    if h in PREP_POLY:
        return ("optional", "LR-LIAISON-OPTIONAL-PREPOSITION", c)
    if pw in SUBJECT_PRON or (p is not None and p.first in ("j'", "c'", "n'", "s'", "m'", "t'", "l'") and
                              len(p.toks) == 1) or nh in VERB_HINT_NEXT or \
            (pw in OBJ_CLITICS and (ppw in SUBJECT_PRON or ppw in ("ne", "n'"))) or \
            (w.first in ("m'", "t'", "s'", "n'", "j'") and len(w.toks) > 1):
        return ("optional", "LR-LIAISON-OPTIONAL-VERB", c)
    if h.endswith("er") and pw in ("à", "de", "d'", "pour", "sans", "va", "vais", "vas", "vont", "peut", "peux", "veut",
                                   "veux", "faut", "doit", "dois", "aime", "aimes", "sait", "sais", "allons", "pouvez"):
        return ("optional", "LR-LIAISON-OPTIONAL-INFINITIVE", c)
    singular = w.first == "l'" and len(w.toks) > 1
    k = w.index - 1
    det = None
    while k >= 0 and k >= w.index - 3 and not singular:
        q = T.words[k]
        if T.broken(q, T.words[k + 1]):
            break
        if len(q.toks) == 1 and (q.head in DETERMINERS_SG or q.head in DETERMINERS_PL):
            det = q.head
            break
        if q.head not in PREPOSED_ADJ:
            break
        k -= 1
    if det is not None and det in DETERMINERS_SG and not _verbish(h):
        singular = True
    if singular and not h.endswith(("s", "x")) or (singular and det in DETERMINERS_SG):
        return ("forbidden", "LR-LIAISON-FORBIDDEN-SINGULAR", c)
    if singular:
        return ("forbidden", "LR-LIAISON-FORBIDDEN-SINGULAR", c)
    if h.endswith(("s", "x")) and (det in DETERMINERS_PL or w.first == "d'"):
        return ("optional", "LR-LIAISON-OPTIONAL-PLURAL", c)
    return ("optional", "LR-LIAISON-UNCLASSIFIED", c)


def inversion(T, w):
    """verb-t-pronoun / verb-pronoun (« a-t-il », « est-il », « fait-on »): [t] obligatory at the junction."""
    parts = w.norm.split("-")
    if len(parts) < 2 or parts[-1] not in ("il", "ils", "elle", "elles", "on"):
        return None
    if parts[-2] == "t":
        return Hit("LR-T-EUPHONIQUE", None, None, None, "t euphonique écrit : [t] prononcé")
    v = parts[-2]
    if v.endswith(("t", "d")):
        return Hit("LR-LIAISON-OBLIG-INVERSION", None, None, None, "inversion verbe-pronom : liaison [t] obligatoire")
    if v.endswith(("a", "e")) and not v.endswith("t"):
        return Hit("LR-T-EUPHONIQUE", None, None, None, "verbe en voyelle + pronom sans -t- écrit : texte à corriger",
                   check=False)
    return None


def pron_phones(p):
    return {"il": ["i", "l"], "ils": ["i", "l"], "elle": ["ɛ", "l"], "elles": ["ɛ", "l"], "on": ["ɔ̃"]}[p]


# ---- schwa / silent letters
def _no_liaison_variant(lrule, c, core, surface=None):
    """p08.2 (re-review 2026-12-09 c): no '+consonant' variant when
    * the word already ENDS with that consonant sound (« choses avec » ʃoz: enchaînement, not a second [z]; was ʃozz);
    * optional [ʁ] liaison after an -er infinitive (« avancer un » [avɑ̃seʁ]): OQLF lists it as optional but it is a
      formal/archaic usage never used in child narration, so an inserted [ʁ] must not be accepted as correct.
    p08.2.1 (fresh review of 08.1 round 2): the [ʁ] exclusion is decided at ENGINE level, not by the label: any -er
    verb form whose pronounced core ends in [e] (« avancer un », labelled LR-LIAISON-UNCLASSIFIED by the corpus, or
    LR-LIAISON-OPTIONAL-INFINITIVE) gets no [ʁ] liaison variant. Only the obligatory prenominal adjective class keeps it
    (« premier enfant », « dernier été »: LR-LIAISON-OBLIG-ADJECTIVE)."""
    if core and core[-1] == c:
        return True
    if c != "ʁ" or lrule == "LR-LIAISON-OBLIG-ADJECTIVE":
        return False
    if lrule == "LR-LIAISON-OPTIONAL-INFINITIVE":
        return True
    return bool(surface) and surface.replace("’", "'").lower().split("'")[-1].endswith("er") and \
        bool(core) and core[-1] == "e"


def schwa_variants(ph, prev_last=None, next_first=None, clitic=False, stressed=False, initial_ok=True):
    """Optional schwa deletions of a phone list (three-consonant guard). Returns (variants, kept_positions)."""
    out = []
    kept = []
    for k, x in enumerate(ph):
        if x != "ə":
            continue
        if stressed:
            kept.append(k)
            continue
        left = 0
        j = k - 1
        while j >= 0 and P.is_consonant(ph[j]):
            left += 1
            j -= 1
        if j < 0 and prev_last is not None and P.is_consonant(prev_last):
            left += 1
            if left == 1 and k >= 1:
                pass
        if j < 0 and prev_last is None and k == 0:
            kept.append(k)
            continue
        right = 0
        j2 = k + 1
        while j2 < len(ph) and (P.is_consonant(ph[j2])):
            right += 1
            j2 += 1
        if j2 >= len(ph) and next_first is not None and P.is_consonant(next_first):
            right += 1
        if j2 >= len(ph) and next_first is None and clitic:
            kept.append(k)
            continue
        if left + right >= 3 or left == 0 or right == 0:
            kept.append(k)
            continue
        if j < 0 and not initial_ok:
            kept.append(k)
            continue
        out.append(k)
    variants = []
    for mask in range(1, 2 ** min(len(out), 2)):
        drop = {out[b] for b in range(min(len(out), 2)) if mask >> b & 1}
        variants.append([x for i, x in enumerate(ph) if i not in drop])
    return variants, kept


def epenthetic(ph, next_first):
    if next_first is not None and P.is_consonant(next_first) and len(ph) >= 2 and \
            OBSTRUENT_LIQUID.search("".join(ph[-2:])):
        return ph + ["ə"]
    return None


def silent_notes(w, req):
    """Orthographic silent letters of the word (informational)."""
    notes = []
    h = w.head
    if not h or not h[-1].isalpha() or w.slot:
        return notes
    last = req[-1] if req else None
    m = re.search(r"(ent|es|s|x|t|d|p|z|e|er|ez|g|c)$", h)
    if h.endswith("ent") and req is not None and last not in ("ɑ̃",) and not h.endswith("ment"):
        notes.append({"letters": "ent", "note": "désinence verbale -ent muette"})
    elif h.endswith(("s", "x")) and req is not None and last not in ("s", "z", "k"):
        notes.append({"letters": h[-1], "note": "consonne finale muette (sauf liaison)"})
    elif h.endswith(("t", "d", "p", "g")) and req is not None and last not in ("t", "d", "p", "ɡ", "k"):
        notes.append({"letters": h[-1], "note": "consonne finale muette (sauf liaison)"})
    elif h.endswith("er") and len(h) > 3 and req is not None and last != "ʁ":
        notes.append({"letters": "r", "note": "r final de -er muet"})
    elif h.endswith("e") and len(h) > 2 and req is not None and last != "ə":
        notes.append({"letters": "e", "note": "e final muet"})
    if h.startswith("h"):
        notes.append({"letters": "h", "note": "h aspiré : ni liaison ni élision" if onset_class(h) == "h_aspire"
                      else "h muet : liaison et élision comme devant voyelle"})
    return notes


# ------------------------------------------------------------------ build
WORD_RULES = [r_slot, r_letter, r_plus, r_numbers, r_homograph, r_lexicon, r_sound_vowel, r_markup_ipa, r_proper,
              r_onomatopoeia]


def versions():
    v = M.versions()
    return {"lingrefRules": REG["version"], "lingrefLexicon": LEX["version"], "synthesisRules": v["rulesVersion"],
            "synthesisLexicon": v["lexiconVersion"], "lingrefRulesSha256": M.file_sha(CONFIG / "lingref" / "rules.json"),
            "lingrefLexiconSha256": M.file_sha(CONFIG / "lingref" / "lexicon.json")}


def _ipa_list(v):
    return [P.to_phones(x) for x in v]


def _dedupe(vs):
    seen, out = set(), []
    for v in vs:
        k = " ".join(v)
        if k not in seen:
            seen.add(k)
            out.append(v)
    return out


def _requested(plan):
    """offset -> requested phoneme string of each spoken word group of a plan."""
    out = {}
    for s in plan["segments"]:
        if s["type"] == "speech":
            for w in s["words"]:
                out[w["offset"]] = w
    return out


MATH_SYMBOLS = {"+": " plus ", "=": " égale ", "×": " fois ", "÷": " divisé par ", "−": " moins "}


def build(text, grade, markup=None, planner=None, policy=PAUSES):
    sym_issue = bool(re.search(r"[+=×÷−]", markup if markup is not None else text))
    src = markup if markup is not None else text
    if sym_issue:
        for k, v in MATH_SYMBOLS.items():
            src = src.replace(k, v)
        src = re.sub(r"  +", " ", src).strip()
    mk = src if markup is not None else M.auto_markup(src)
    T = Text(mk, grade, policy)
    plan = planner.build_markup("lingref", mk, grade) if planner is not None else None
    req = _requested(plan) if plan else {}
    hits_text = []
    conflicts = []
    human = []
    text_issues = []

    # requested + standalone phones
    for w in T.words:
        if w.slot:
            continue
        r = req.get(w.start)
        if r is not None:
            w.requested = P.from_espeak(r["final"])
            w.synth_rule = r["rule"]
            w.std = P.from_espeak(planner.standalone(r["spoken"]))
        else:
            w.synth_rule = None

    words_out = []
    for w in T.words:
        hits = []
        for fn in WORD_RULES:
            h = fn(T, w)
            if h is not None:
                hits.append(h)
        inv = inversion(T, w) if not (w.ann is not None and w.ann["kind"] == "letter") else None
        if inv is not None:
            hits.append(inv)
        main = next((h for h in hits if h.variants is not None), None)
        if w.slot:
            lcls, lrule, lcons = "none", None, None
        elif main is not None and main.liaison is not None:
            lcls, lrule, lcons = main.liaison, None, main.consonant
            if main.liaison in ("optional",) and lcons is None:
                lcls = "none"
        else:
            if main is not None and w.std is not None:
                w.std = P.to_phones(main.variants[0])  # the rule's form decides whether the final consonant is sounded
            lcls, lrule, lcons = liaison(T, w)
            if main is not None and main.consonant and lcons is None:
                lcons = main.consonant
        if lrule:
            hits.append(Hit(lrule, None, lcls, lcons))
        n = T.nxt(w)
        nfirst = n.requested[0] if n is not None and n.requested and not T.broken(w, n) else None
        p = T.prv(w)
        plast = p.requested[-1] if p is not None and p.requested and not T.broken(p, w) else None

        variants = None
        req_core, req_lc = w.requested, None
        if w.requested and w.std and len(w.requested) == len(w.std) + 1 and P.same(w.requested[:-1], w.std) and \
                w.requested[-1] in LIAISON_CONS:
            req_core, req_lc = w.requested[:-1], w.requested[-1]
        if w.slot:
            variants = []
        elif main is not None:
            variants = _ipa_list(main.variants)
            if main.liaison is None and lcls in ("obligatory", "optional") and lcons and \
                    not _no_liaison_variant(lrule, lcons, variants[0] if variants else None, w.norm):
                withc = [v + [lcons] for v in variants]
                variants = withc if lcls == "obligatory" else variants + withc
        elif req_core is not None:
            variants = [req_core]
            c = lcons or req_lc
            if lcls in ("obligatory", "optional") and c and not _no_liaison_variant(lrule, c, req_core, w.norm):
                withc = [req_core + [c]]
                if req_core and req_core[-1] in ("ɔ̃", "ɛ̃", "ɑ̃", "œ̃") and c == "n":
                    den = {"ɔ̃": "ɔ", "ɛ̃": "ɛ", "ɑ̃": "ɑ̃", "œ̃": "œ̃"}[req_core[-1]]
                    withc.append(req_core[:-1] + [den, "n"])
                variants = withc if lcls == "obligatory" else variants + withc
        # schwa
        if variants:
            extra = []
            clitic = w.head in CLITIC_SCHWA and len(w.toks) == 1
            stressed = ("-" in w.norm and last_part(w.norm) in ("le",)) or \
                       (w.head == "que" and T.sentence_initial(w)) or (clitic and (n is None or T.broken(w, n)))
            for v in variants:
                sv, kept = schwa_variants(v, plast, nfirst, clitic=clitic, stressed=stressed)
                if sv:
                    extra += sv
                    if not any(x.rule == "LR-SCHWA-OPTIONAL" for x in hits):
                        hits.append(Hit("LR-SCHWA-OPTIONAL"))
                elif "ə" in v and not any(x.rule == "LR-SCHWA-KEPT" for x in hits):
                    hits.append(Hit("LR-SCHWA-KEPT"))
                e = epenthetic(v, nfirst) if lcls in ("none", "forbidden") else None
                if e:
                    extra.append(e)
                    if not any(x.rule == "LR-SCHWA-EPENTHETIC" for x in hits):
                        hits.append(Hit("LR-SCHWA-EPENTHETIC"))
            variants = _dedupe(variants + extra)[:16]
        # conflict check
        ok = None
        checked = [h for h in hits if h.check]
        if w.requested is not None and variants and not w.slot and len(w.requested) >= 2 and \
                w.requested[-1] == "j" and w.requested[-2] == "i" and n is not None and T.onset(n) == "vowel" and \
                any(P.same(w.requested[:-1], v) for v in variants):
            variants = variants + [w.requested]
            hits.append(Hit("LR-HIATUS-GLIDE", None, None, None, "glide de transition [j] entre [i] et la voyelle suivante"))
        fphones = P.foreign(w.requested) if w.requested else []
        if fphones:
            exp = variants if variants and not P.foreign(variants[0]) else []
            conflicts.append({"word_index": w.index, "surface": w.surface, "requested": w.requested, "expected": exp,
                              "rule_id": "LR-FOREIGN-PHONE", "liaison_after": lcls, "synthesis_rule": w.synth_rule,
                              "source_url": RULES["LR-FOREIGN-PHONE"]["sources"][0],
                              "foreignPhones": fphones})
            hits.append(Hit("LR-FOREIGN-PHONE"))
            variants = [v for v in (variants or []) if not P.foreign(v)]
            ok = False
        if w.requested is not None and variants and not w.slot and not fphones:
            ok = any(P.same(w.requested, v) for v in variants)
            if not ok and main is not None and not main.check:
                ok = None
            if ok:
                variants = [w.requested] + [v for v in variants if not P.same(v, w.requested)]
            elif ok is False:
                rid = main.rule if main is not None and not any(P.same(w.requested[:len(v)], v) and
                                                                len(w.requested) == len(v) + 1 for v in _ipa_list(main.variants)) \
                    else (lrule or (main.rule if main else None))
                if main is None:
                    rid = lrule
                conflicts.append({"word_index": w.index, "surface": w.surface, "requested": w.requested,
                                  "expected": variants, "rule_id": rid, "liaison_after": lcls,
                                  "synthesis_rule": w.synth_rule,
                                  "source_url": RULES[rid]["sources"][0] if rid in RULES else None})
        # inversion check
        if inv is not None and inv.check and w.requested is not None and not P.foreign(w.requested):
            pr = last_part(w.norm)
            pp_ = pron_phones(pr)
            rq = w.requested[:-1] if w.requested and w.requested[-1] in LIAISON_CONS and lcls != "none" and \
                not P.key(w.requested).endswith(P.key(pp_)) else w.requested
            ok_inv = P.key(rq).endswith(P.key(["t"] + pp_))
            if not ok_inv:
                ok = False
                if P.key(rq).endswith(P.key(pp_)):
                    exp = [rq[:-len(pp_)] + ["t"] + pp_]
                else:
                    exp = [w.std[:-len(pp_)] + ["t"] + pp_] if w.std and P.key(w.std).endswith(P.key(pp_)) else []
                conflicts.append({"word_index": w.index, "surface": w.surface, "requested": w.requested,
                                  "expected": exp, "rule_id": inv.rule, "liaison_after": lcls,
                                  "synthesis_rule": w.synth_rule, "source_url": RULES[inv.rule]["sources"][0]})
                variants = exp
        if inv is not None and not inv.check:
            text_issues.append({"word_index": w.index, "surface": w.surface, "rule_id": inv.rule, "issue": inv.note})
        for h in hits:
            if h.human:
                human.append({"word_index": w.index, "surface": w.surface, "rule_id": h.rule, "note": h.note,
                              "requested": w.requested})
        if w.ann is not None and w.ann["kind"] == "letter" and normalize_word(w.surface) != w.ann["value"].lower():
            exp = [w.std] if w.std and len(w.std) > 1 else []
            conflicts.append({"word_index": w.index, "surface": w.surface, "requested": w.requested, "expected": exp,
                              "rule_id": "LR-LETTER-NAME", "liaison_after": lcls, "synthesis_rule": w.synth_rule,
                              "source_url": RULES["LR-LETTER-NAME"]["sources"][0],
                              "note": "nom de lettre forcé sur un mot plus long que la lettre (auto_markup) : la voix ne "
                                      "dit que la lettre"})
            ok = False
        # elision
        el = None
        if w.first.endswith("'") and len(w.toks) > 1:
            el = {"form": w.first, "full": ELISION_FULL.get(w.first, []), "before": normalize_word(
                w.tokens[w.toks[1]].text)}
            hits.append(Hit("LR-ELISION"))
        kind = "word"
        slot = None
        if w.ann and w.ann["kind"] == "letter":
            kind = "letter_name"
        elif w.ann and w.ann["kind"] == "phoneme":
            kind = "sustained_sound_slot"
            slot = {"soundId": w.ann["soundId"], "phone": w.ann["value"], "sustained": True,
                    "note": "phonème tenu (enregistrement ou placeholder d'évaluation) ; jamais le nom de la lettre"}
        elif w.ann and w.ann["kind"] == "real_sound":
            kind = "real_sound_slot"
            slot = {"soundId": w.ann["soundId"]}
        sil = silent_notes(w, w.requested) if kind == "word" else []
        if sil:
            hits.append(Hit("LR-SILENT-FINAL" if any(s["letters"] != "h" for s in sil) else "LR-H-INITIAL"))
            if any(s["letters"] == "h" for s in sil) and any(s["letters"] != "h" for s in sil):
                hits.append(Hit("LR-H-INITIAL"))
        # -ent verb check
        if w.head.endswith("ent") and not w.head.endswith("ment") and w.head not in ENT_NOUNS and len(w.toks) == 1 and \
                len(w.head) >= 6 and w.head not in ("couvent", "président", "résident", "affluent", "expédient", "violent",
                                                    "convient", "devient", "revient", "parvient", "retient", "obtient",
                                                    "contient", "souvient") and \
                p is not None and (p.head in ("ils", "elles") or p.head in ("les", "se", "s'", "en", "y", "ne", "n'", "leur", "me", "nous", "vous")
                                   and T.prv(p) is not None and T.prv(p).head in ("ils", "elles")):
            hits.append(Hit("LR-SILENT-ENT-VERB"))
            if w.requested is not None and w.requested[-1] == "ɑ̃":
                conflicts.append({"word_index": w.index, "surface": w.surface, "requested": w.requested,
                                  "expected": [w.requested[:-1]], "rule_id": "LR-SILENT-ENT-VERB", "liaison_after": lcls,
                                  "synthesis_rule": w.synth_rule, "source_url": RULES["LR-SILENT-ENT-VERB"]["sources"][0]})
                ok = False
        words_out.append({"index": w.index, "surface": w.surface, "normalized": w.norm, "spoken": w.spoken,
                          "kind": kind, "slot": slot, "imitation": w.imitation,
                          "variants": [list(v) for v in (variants or [])],
                          "requested": w.requested, "request_ok": ok,
                          "liaison_after": lcls, "liaison_consonant": lcons if lcls in ("obligatory", "optional",
                                                                                         "forbidden") else None,
                          "elision": el, "silent_letters": sil,
                          "human_review": any(h.human for h in hits),
                          "rule_hits": sorted({h.rule for h in hits}),
                          "notes": [h.note for h in hits if h.note]})
        w.hits = hits

    # syllable runs (oral syllables)
    for run, joined in syllable_runs(T):
        for w in run:
            words_out[w.index]["rule_hits"] = sorted(set(words_out[w.index]["rule_hits"]) | {"LR-SYLLABLE-ORAL"})
        if planner is None or not all(w.requested for w in run):
            continue
        alts = [P.from_espeak(planner.standalone(joined))] + [P.to_phones(v) for v in (
            LEX["exceptions"].get(joined) or LEX["cultural"].get(joined) or {"ipa": []})["ipa"]]
        cat = sum((w.requested for w in run), [])
        if any(P.same(cat, a) for a in alts):
            continue
        whole = alts[0]
        pos = 0
        for k, w in enumerate(run):
            fr = w.requested
            seg = whole[pos:pos + len(fr)]
            if P.same(seg, fr):
                pos += len(fr)
                continue
            last = k == len(run) - 1
            if last and len(fr) > 1 and P.is_consonant(fr[-1]) and P.same(whole[pos:], fr[:-1]):
                kind, exp = "conflict", [fr[:-1]]
                note = "lettre finale muette du mot prononcée dans la dernière syllabe"
            elif len(seg) == len(fr) and all(P.same([a], [b]) or {a, b} == {"s", "z"} for a, b in zip(seg, fr)):
                kind, exp = "human", [seg, fr]
                note = "syllabe orthographique ([s]) / syllabe orale ([z]) de « %s » : choix pédagogique à confirmer" % joined
            elif len(seg) == len(fr):
                kind, exp = "conflict", [seg]
                note = "la syllabe dite ne correspond pas à la syllabe orale du mot « %s »" % joined
            else:
                kind, exp = "human", [seg]
                note = "découpage en syllabes de « %s » non aligné : à vérifier à l'écoute" % joined
            if kind == "conflict":
                conflicts.append({"word_index": w.index, "surface": w.surface, "requested": w.requested, "expected": exp,
                                  "rule_id": "LR-SYLLABLE-ORAL", "liaison_after": "none", "synthesis_rule": w.synth_rule,
                                  "word": joined, "note": note, "source_url": RULES["LR-SYLLABLE-ORAL"]["sources"][0]})
                words_out[w.index]["request_ok"] = False
                words_out[w.index]["variants"] = exp
            else:
                human.append({"word_index": w.index, "surface": w.surface, "rule_id": "LR-SYLLABLE-ORAL", "note": note,
                              "requested": w.requested, "word": joined})
                words_out[w.index]["human_review"] = True
                words_out[w.index]["variants"] = _dedupe([fr] + exp)
            pos += len(fr)

    # pauses
    pauses = []
    for a, b in zip(T.words, T.words[1:]):
        kind, ms = T.boundary(a, b)
        between = T.between(a, b)
        puncts = [t.text for t in between if t.kind == PUNCT]
        quotes = any(t.kind in (QOPEN, QCLOSE) for t in between)
        rid = None
        if kind in SPLIT_KINDS or kind == "explicit":
            required = kind not in ("micro",)
            if kind == "sentence":
                kind2 = "question" if "?" in puncts else ("exclamation" if "!" in puncts else "sentence")
            else:
                kind2 = kind
            rid = {"sentence": "LR-PAUSE-SENTENCE", "colon": "LR-PAUSE-COLON", "semicolon": "LR-PAUSE-SEMICOLON",
                   "quote": "LR-PAUSE-QUOTE", "enumeration": "LR-PAUSE-ENUMERATION", "counting": "LR-PAUSE-COUNTING",
                   "ellipsis": "LR-PAUSE-ELLIPSIS", "micro": "LR-PAUSE-MICRO", "explicit": "LR-PAUSE-EXPLICIT"}[kind]
            pauses.append({"after_word_index": a.index, "kind": kind2, "required": required, "planned_ms": ms,
                           "rule_id": rid})
        elif "," in puncts:
            pauses.append({"after_word_index": a.index, "kind": "comma", "required": False, "planned_ms": None,
                           "rule_id": "LR-PAUSE-COMMA"})
        elif quotes:
            pauses.append({"after_word_index": a.index, "kind": "quote", "required": False, "planned_ms": None,
                           "rule_id": "LR-PAUSE-QUOTE"})
        elif a.slot or b.slot:
            pauses.append({"after_word_index": a.index, "kind": "quote", "required": True, "planned_ms": ms,
                           "rule_id": "LR-PAUSE-QUOTE"})

    # numbers / maths
    numbers, maths = [], []
    for w in T.words:
        for i in w.toks:
            t = T.tokens[i]
            if t.kind == NUMBER:
                kind = "ordinal" if not t.text.isdigit() else "cardinal"
                numbers.append({"word_index": w.index, "surface": t.text, "spoken": T.spoken.get(i), "kind": kind,
                                "rule_id": "LR-NUM-ORDINAL" if kind == "ordinal" else "LR-NUM-DIGITS"})
                words_out[w.index]["rule_hits"] = sorted(set(words_out[w.index]["rule_hits"]) |
                                                         {"LR-NUM-ORDINAL" if kind == "ordinal" else "LR-NUM-DIGITS"})
        p, n = T.prv(w), T.nxt(w)
        isnum = lambda x: x is not None and (is_number_word(normalize_word(x.spoken)) or x.head.isdigit())
        if w.head in ("plus", "moins", "fois") and isnum(p) and isnum(n) and not T.broken(p, w) and not T.broken(w, n):
            maths.append({"word_index": w.index, "operator": w.head, "spoken": {"plus": "plys", "moins": "mwɛ̃",
                                                                               "fois": "fwa"}[w.head],
                          "rule_id": "LR-MATH-OPERATOR"})
            words_out[w.index]["rule_hits"] = sorted(set(words_out[w.index]["rule_hits"]) | {"LR-MATH-OPERATOR"})
            if w.head == "moins":
                words_out[w.index]["liaison_after"] = "optional" if T.onset(n) == "vowel" else "none"
        if w.head in OPERATOR_AFTER and isnum(p) and not T.broken(p, w) and any(m["word_index"] == w.index - 2 for m in maths):
            maths.append({"word_index": w.index, "operator": "result", "spoken": w.head, "rule_id": "LR-MATH-OPERATOR"})
    if sym_issue:
        text_issues.append({"word_index": None, "surface": text, "rule_id": "LR-MATH-SYMBOL",
                            "issue": "symbole mathématique dans le texte affiché : écrire la lecture orale dans la "
                                     "narration (le tokeniseur de synthèse ne lit pas les symboles)"})

    # elision text checks
    for w in T.words:
        n = T.nxt(w)
        if n is None or T.broken(w, n) or len(w.toks) != 1:
            continue
        h = w.head
        nh0 = normalize_word(T.tokens[n.toks[0]].text)
        on = T.onset(n)
        n_is_letter = (n.ann is not None and n.ann["kind"] == "letter") or len(n.head) == 1 or n.head in ("un", "une") \
            or n.quoted
        if h in ELIDABLE and on == "vowel" and not w.quoted and not (h == "le" and "-" in w.norm) and not n_is_letter and \
                not (h in ("le", "la") and n.head in ("un", "une") and False):
            if h == "que" and nh0 in ("un", "une"):
                pass
            text_issues.append({"word_index": w.index, "surface": w.surface + " " + n.surface,
                                "rule_id": "LR-ELISION-REQUIRED", "issue": "élision obligatoire non écrite (%s → %s)"
                                % (h, ELIDABLE[h])})
            words_out[w.index]["rule_hits"] = sorted(set(words_out[w.index]["rule_hits"]) | {"LR-ELISION-REQUIRED"})
        if h == "si" and nh0 in ("il", "ils"):
            text_issues.append({"word_index": w.index, "surface": w.surface + " " + n.surface,
                                "rule_id": "LR-ELISION-REQUIRED", "issue": "si il → s'il"})
    for w in T.words:
        if w.first.endswith("'") and len(w.toks) > 1:
            nxt0 = normalize_word(T.tokens[w.toks[1]].text)
            if onset_class(nxt0) == "h_aspire" or nxt0 in YW_ONSET:
                text_issues.append({"word_index": w.index, "surface": w.surface, "rule_id": "LR-ELISION-FORBIDDEN",
                                    "issue": "élision interdite devant h aspiré / huit / onze / oui"})
                words_out[w.index]["rule_hits"] = sorted(set(words_out[w.index]["rule_hits"]) | {"LR-ELISION-FORBIDDEN"})
        if w.head in ("le", "la", "de", "que") and len(w.toks) == 1:
            n = T.nxt(w)
            if n is not None and not T.broken(w, n) and T.onset(n) == "h_aspire":
                words_out[w.index]["rule_hits"] = sorted(set(words_out[w.index]["rule_hits"]) | {"LR-ELISION-FORBIDDEN"})

    # pauses / rhythm hits
    rh = REG["rhythm"][grade]
    expectation = {
        "schema": SCHEMA, "grade": grade, "text": text, "normalizedText": " ".join(w.spoken for w in T.words if not w.slot),
        "markup": mk, "mode": "planner" if planner is not None else "rules-only",
        "words": words_out, "pauses": pauses, "numbers": numbers, "maths": maths,
        "humanReview": human, "conflicts": conflicts, "textIssues": text_issues,
        "rhythm": {"grade": grade, "rule_id": "LR-RHYTHM-GRADE", "notes": rh["notes"], "plannedPausesMs":
                   policy["grades"][grade]},
        "versions": versions(),
        "phoneEquivalences": P.EQUIVALENCES,
    }
    rule_hits = []
    for w in words_out:
        for r in w["rule_hits"]:
            rule_hits.append(dict(rule_meta(r), word_index=w["index"]))
    for p_ in pauses:
        rule_hits.append(dict(rule_meta(p_["rule_id"]), word_index=p_["after_word_index"]))
    for t in text_issues:
        rule_hits.append(dict(rule_meta(t["rule_id"]), word_index=t["word_index"]))
    rule_hits.append(dict(rule_meta("LR-RHYTHM-GRADE"), word_index=None))
    expectation["rule_hits"] = rule_hits
    expectation["fingerprint"] = fingerprint(expectation)
    return expectation


def fingerprint(exp):
    body = {k: v for k, v in exp.items() if k != "fingerprint"}
    return sha256(json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
