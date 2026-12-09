"""Phone inventory of the linguistic reference engine and espeak-ng IPA -> phone lists.

The synthesis voice is driven by espeak-ng IPA strings (stress ˈ ˌ, length ː, word-link « - »). The reference engine
expresses every expectation as a LIST OF PHONES in a small, standard French IPA inventory (below), so that an
acoustic phoneme model can map its own phone set onto it (docs/v2-phase08/linguistic/README.md § IPA inventory).

Length (ː) and stress are prosodic marks, not phones: they are removed (the synthesis uses ː only to hold a sound,
e.g. « plyː » = [ply] with a lengthened vowel). espeak's ʲ (palatal off-glide in « il y a » [iʲa]) is the glide [j];
espeak's « r » never occurs in the French voice output but would map to [ʁ]; « ɐ » maps to [a].
"""
import unicodedata

# phone -> (class, description). Order = the order of the published table.
INVENTORY = {
    "i": ("vowel", "oral, close front unrounded (lit)"),
    "e": ("vowel", "oral, close-mid front (été)"),
    "ɛ": ("vowel", "oral, open-mid front (mère)"),
    "a": ("vowel", "oral, open front (patte)"),
    "ɑ": ("vowel", "oral, open back (pâte); merged with [a] for most speakers"),
    "ɔ": ("vowel", "oral, open-mid back rounded (porte)"),
    "o": ("vowel", "oral, close-mid back rounded (eau)"),
    "u": ("vowel", "oral, close back rounded (loup)"),
    "y": ("vowel", "oral, close front rounded (lune)"),
    "ø": ("vowel", "oral, close-mid front rounded (deux)"),
    "œ": ("vowel", "oral, open-mid front rounded (peur)"),
    "ə": ("vowel", "schwa / e muet (le); often optional, see LR-SCHWA-*"),
    "ɛ̃": ("vowel", "nasal (vin)"),
    "ɑ̃": ("vowel", "nasal (vent)"),
    "ɔ̃": ("vowel", "nasal (bon)"),
    "œ̃": ("vowel", "nasal (brun, un); merged with [ɛ̃] for many speakers"),
    "j": ("glide", "palatal glide (yeux, fille)"),
    "w": ("glide", "labio-velar glide (oui, moi)"),
    "ɥ": ("glide", "labio-palatal glide (huit, nuit)"),
    "p": ("consonant", "voiceless bilabial stop"),
    "b": ("consonant", "voiced bilabial stop"),
    "t": ("consonant", "voiceless dental stop"),
    "d": ("consonant", "voiced dental stop"),
    "k": ("consonant", "voiceless velar stop"),
    "ɡ": ("consonant", "voiced velar stop (U+0261)"),
    "f": ("consonant", "voiceless labiodental fricative"),
    "v": ("consonant", "voiced labiodental fricative"),
    "s": ("consonant", "voiceless alveolar fricative"),
    "z": ("consonant", "voiced alveolar fricative"),
    "ʃ": ("consonant", "voiceless postalveolar fricative (chat)"),
    "ʒ": ("consonant", "voiced postalveolar fricative (jour)"),
    "m": ("consonant", "bilabial nasal"),
    "n": ("consonant", "alveolar nasal"),
    "ɲ": ("consonant", "palatal nasal (agneau); [nj] is an accepted realisation"),
    "ŋ": ("consonant", "velar nasal (loanwords: parking)"),
    "l": ("consonant", "alveolar lateral"),
    "ʁ": ("consonant", "uvular fricative/approximant (French r)"),
}
VOWELS = {p for p, (c, _) in INVENTORY.items() if c == "vowel"}
CONSONANTS = {p for p, (c, _) in INVENTORY.items() if c == "consonant"}
GLIDES = {p for p, (c, _) in INVENTORY.items() if c == "glide"}

# espeak-ng symbols -> inventory phones (applied after NFC + mark removal)
ESPEAK_MAP = {"ʲ": "j", "r": "ʁ", "ɐ": "a", "g": "ɡ", "ɾ": "ʁ", "ʀ": "ʁ", "χ": "ʁ"}
MARKS = set("ˈˌː-ˑ.‿ ,;:!?'’")
COMBINING_TILDE = "̃"

# Neutralisable pairs: a realisation with either member is correct standard French in the positions where the
# pair is neutralised (unstressed syllables, regional-neutral variation). The audio-QA stream must not reject one
# for the other. Sources: OQLF BDL (timbre variation), TLFi pronunciation notes (e.g. « aiguille » [e]/[ɛ]).
EQUIVALENCES = [["e", "ɛ"], ["o", "ɔ"], ["ø", "œ"], ["a", "ɑ"], ["ɛ̃", "œ̃"], ["ɲ", "n j"], ["ɥ", "y"]]
_EQ = {"ɛ": "e", "ɔ": "o", "œ": "ø", "ɑ": "a", "œ̃": "ɛ̃", "ɥ": "y"}


FOREIGN_OK = set("ɪʊʌæɒɜɹʏ")  # English phones espeak emits when it switches language (« ding » dˈɪŋ, « pull » pˈʊl)


def from_espeak(ipa):
    """Synthesis request (espeak-ng fr) -> phones. espeak-ng writes the glide [ɥ] as « y » before a vowel (« nuit »
    nyˈi, « huit » yˈit, « cuillère » kyijˈɛʁ): converted to ɥ. Symbols of another language (espeak switched to its
    English rules) are kept as-is so the request can be reported, never silently mapped."""
    out = to_phones(ipa, foreign=True)
    for k in range(len(out) - 1):
        if out[k] == "y" and out[k + 1] in VOWELS and out[k + 1] != "y":
            out[k] = "ɥ"
    return out


def foreign(phones):
    return [p for p in phones if p not in INVENTORY]


def to_phones(ipa, foreign=False):
    """espeak-ng / IPA string -> list of inventory phones (unknown symbols raise ValueError unless foreign=True)."""
    s = unicodedata.normalize("NFD", ipa or "")
    out = []
    for ch in s:
        if ch in MARKS:
            continue
        if ch == COMBINING_TILDE:
            if not out:
                raise ValueError("tilde without base in %r" % ipa)
            out[-1] = unicodedata.normalize("NFC", out[-1] + ch)
            continue
        ch = ESPEAK_MAP.get(ch, ch)
        out.append(ch)
    out = [unicodedata.normalize("NFC", p) for p in out]
    bad = [p for p in out if p not in INVENTORY and not (foreign and p in FOREIGN_OK)]
    if bad:
        raise ValueError("phones outside the inventory %s in %r" % (bad, ipa))
    return out


def key(phones):
    """Comparison key modulo the neutralisable pairs (used only to decide whether a request is acceptable)."""
    out = []
    for p in phones:
        if p == "ɲ":
            out += ["n", "j"]
        else:
            out.append(_EQ.get(p, p))
    return " ".join(out)


def same(a, b):
    return key(a) == key(b)


def is_vowel(p):
    return p in VOWELS


def is_consonant(p):
    return p in CONSONANTS


def inventory_table():
    rows = [{"phone": p, "class": c, "description": d, "codepoints": " ".join("U+%04X" % ord(x) for x in p)}
            for p, (c, d) in INVENTORY.items()]
    return {"phones": rows, "equivalences": EQUIVALENCES, "espeakMap": ESPEAK_MAP,
            "removedMarks": "stress ˈ ˌ, length ː ˑ, espeak word-link -, liaison tie ‿, syllable dot"}
