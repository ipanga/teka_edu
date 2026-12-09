"""ONE table: phoneme-model phone set <-> IPA, and the expected (espeak-ng IPA) -> model phone mapping.

Model: imenba6/wavlm-large-fr-phoneme-recognition @dc60fc6 (MIT). 35 phones, trained on Common Voice FR 19 with
automatic phonemizer/espeak fr-fr targets. Its symbols ARE IPA (identity mapping below). Not in its inventory:
ɥ, ɑ (back a), ʲ, ɐ, h, x. The expectation side (teka_audio planner = espeak-ng 1.52 IPA) is folded onto the model set
by EXPECTED_FOLD; anything unknown is kept and will surface as a substitution (never silently dropped).
CONFUSABLE groups are pairs the recognizer (and natural French variation) does not separate reliably: a substitution
inside a group is a MINOR finding (exactly lingref's equivalences e/ɛ, o/ɔ, ø/œ, ɛ̃/œ̃, a/ɑ; ɥ/y and ɲ/nj are folded
before comparison). Since 2026-12-09 review: ø/ə and y/w are NOT equivalent (« deux » [də] is an error).
"""

MODEL_PHONES = ["a", "b", "d", "e", "f", "i", "j", "k", "l", "m", "n", "o", "p", "s", "t", "u", "v", "w", "y", "z",
                "ø", "ŋ", "œ", "œ̃", "ɑ̃", "ɔ", "ɔ̃", "ə", "ɛ", "ɛ̃", "ɡ", "ɲ", "ʁ", "ʃ", "ʒ"]
MODEL_TO_IPA = {p: p for p in MODEL_PHONES}  # identity: the model's vocabulary is IPA

# espeak-ng fr IPA symbol -> model phone ('' = dropped diacritic / prosody mark)
EXPECTED_FOLD = {"ɑ": "a", "ɐ": "a", "ɥ": "y", "g": "ɡ", "r": "ʁ", "ʀ": "ʁ", "ɜ": "ə", "ʲ": "", "ˈ": "", "ˌ": "",
                 "ː": "", "-": "", ".": "", ",": "", "!": "", "?": "", ";": "", ":": "", "ʔ": "", "h": "", "x": "ʁ"}

CONFUSABLE = [{"e", "ɛ"}, {"o", "ɔ"}, {"ø", "œ"}, {"ɛ̃", "œ̃"}, {"a", "ɑ"}]  # = lingref equivalence classes only
VOWELS = {"a", "e", "i", "o", "u", "y", "ø", "œ", "ə", "ɛ", "ɔ", "œ̃", "ɑ̃", "ɔ̃", "ɛ̃"}
NASALS_V = {"œ̃", "ɑ̃", "ɔ̃", "ɛ̃"}
GLIDES = {"j", "w"}
CONSONANTS = set(MODEL_PHONES) - VOWELS - GLIDES


def split_phones(ipa):
    """IPA string -> list of phones; a combining tilde (U+0303) joins its base vowel."""
    out = []
    for ch in ipa:
        if ch == "̃" and out:
            out[-1] += ch
        elif ch.isspace():
            continue
        else:
            out.append(ch)
    return out


def fold_expected(ipa):
    res = []
    for p in split_phones(ipa):
        q = EXPECTED_FOLD.get(p, p)
        if q:
            res.append(q)
    return res


def confusable(a, b):
    return a == b or any(a in g and b in g for g in CONFUSABLE)


def sub_cost(a, b):
    if a == b:
        return 0.0
    if confusable(a, b):
        return 0.35
    if a in VOWELS and b in VOWELS:
        return 0.8
    return 1.0


def table_markdown():
    rows = ["| Model phone | IPA | class |", "|---|---|---|"]
    for p in MODEL_PHONES:
        cls = "vowel (nasal)" if p in NASALS_V else "vowel" if p in VOWELS else "glide" if p in GLIDES else "consonant"
        rows.append("| %s | %s | %s |" % (p, MODEL_TO_IPA[p], cls))
    rows += ["", "| espeak-ng IPA (expected) | folded to | why |", "|---|---|---|"]
    why = {"ɑ": "no back a in model", "ɐ": "no ɐ in model", "ɥ": "no ɥ in model (CV labels): nearest y",
           "g": "ASCII g vs IPA ɡ", "r": "uvular in French", "ʀ": "uvular", "ɜ": "central vowel", "ʲ": "diacritic",
           "x": "rare espeak fallback"}
    for k, v in EXPECTED_FOLD.items():
        if k in why:
            rows.append("| %s | %s | %s |" % (k, v or "(dropped)", why[k]))
    return "\n".join(rows)
