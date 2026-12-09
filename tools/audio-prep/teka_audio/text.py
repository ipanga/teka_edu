"""Canonical displayed text -> tokens. The displayed text itself is never modified; tokens keep their offsets."""
from dataclasses import dataclass, field
import re
import unicodedata

WORD, NUMBER, PUNCT, QOPEN, QCLOSE, SPACE = "word", "number", "punct", "qopen", "qclose", "space"

APOS = "'’"
_TOKEN_RE = re.compile(
    r"(?P<number>\d+(?:ères|ère|èmes|ème|ers|er|res|re|es|e|è)(?![^\W\d_])|\d+)"
    r"|(?P<word>(?i:aujourd['’]hui|presqu['’]île|quelqu['’]un)"
    r"|(?i:jusqu|lorsqu|puisqu|quoiqu|qu|[cdjlmnst])['’](?=[^\W\d_])"
    r"|[^\W\d_]+(?:[-‐][^\W\d_]+)*)"
    r"|(?P<qopen>[«“])|(?P<qclose>[»”])|(?P<dq>\")"
    r"|(?P<punct>\.\.\.|…|[.,;:!?()\-–—])"
    r"|(?P<space>\s+)",
    re.UNICODE)

VOWEL_LETTERS = set("aeiouyàâäéèêëîïôöùûüœæ")
# Words starting with an aspirated h, or behaving like one for liaison/elision (huit, onze, oui).
H_ASPIRE = {"haricot", "haricots", "hibou", "hiboux", "hérisson", "hérissons", "haut", "hauts", "haute", "hautes",
            "hutte", "huttes", "hamac", "hamacs", "hanche", "hanches", "hache", "haches", "hors", "honte", "héros",
            "huit", "huitième", "onze", "onzième", "oui", "ouate", "hamster", "hamsters", "harpe", "hareng",
            "hérissé", "hurler", "hurle", "hop"}
ELISION_EXCEPTIONS = {"aujourd’hui", "aujourd'hui", "presqu’île", "quelqu’un", "prud’homme"}


@dataclass
class Token:
    kind: str
    text: str
    start: int
    end: int
    quoted: bool = False          # inside « … »
    sentence: int = 0             # sentence index
    notes: list = field(default_factory=list)

    @property
    def norm(self):
        return normalize_word(self.text)


def normalize_word(w):
    return unicodedata.normalize("NFC", w).replace("’", "'").lower()


def tokenize(text):
    """Split the displayed text into tokens (words keep hyphens; elided forms such as n' l' qu' are own tokens)."""
    text = unicodedata.normalize("NFC", text)
    out = []
    pos = 0
    in_quote = False
    dq_open = False
    sentence = 0
    while pos < len(text):
        m = _TOKEN_RE.match(text, pos)
        if not m:
            raise ValueError("cannot tokenize at %d: %r" % (pos, text[pos:pos + 10]))
        kind = m.lastgroup
        s = m.group(0)
        if kind == "dq":
            kind = QCLOSE if dq_open else QOPEN
            dq_open = not dq_open
        if kind == QOPEN:
            in_quote = True
        tok = Token(kind, s, m.start(), m.end(), quoted=in_quote and kind in (WORD, NUMBER, PUNCT), sentence=sentence)
        out.append(tok)
        if kind == QCLOSE:
            in_quote = False
        if kind == PUNCT and s in (".", "!", "?", "...", "…") and not in_quote:
            sentence += 1
        pos = m.end()
    return out


def words(tokens):
    return [t for t in tokens if t.kind in (WORD, NUMBER)]


def next_word(tokens, i):
    """Index of the next word/number token after i, or None. Stops at nothing (caller checks punctuation between)."""
    for j in range(i + 1, len(tokens)):
        if tokens[j].kind in (WORD, NUMBER):
            return j
    return None


def prev_word(tokens, i):
    for j in range(i - 1, -1, -1):
        if tokens[j].kind in (WORD, NUMBER):
            return j
    return None


def boundary_between(tokens, i, j):
    """'none' if only spaces separate tokens i and j, else 'punct' / 'quote' (a prosodic break in the written text)."""
    kinds = {tokens[k].kind for k in range(i + 1, j)}
    if PUNCT in kinds:
        return "punct"
    if QOPEN in kinds or QCLOSE in kinds:
        return "quote"
    return "none"


def onset_class(word):
    """Orthographic onset of a word for liaison decisions: 'vowel', 'consonant' or 'h_aspire'."""
    w = normalize_word(word)
    if not w:
        return "consonant"
    if w in H_ASPIRE or w.split("-")[0] in H_ASPIRE:
        return "h_aspire"
    if w[0] == "h":
        return "vowel"  # h muet by default (habite, heure, hiver, homme)
    if w[0] == "y" and len(w) > 1 and w[1] in VOWEL_LETTERS:
        return "consonant"  # yaourt, yeux is an exception handled by espeak itself
    return "vowel" if w[0] in VOWEL_LETTERS else "consonant"
