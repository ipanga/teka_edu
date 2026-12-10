"""Context-aware French pronunciation rules (not global substitutions).

Every rule looks at one word token and its neighbours and may return a Decision for that word:
  phonemes      replace the word's phonemes (espeak-ng inventory, the one the voice was trained on)
  drop_liaison  keep espeak's in-context phonemes but remove a liaison consonant espeak added at the word end
  hold_stop     lengthen a final voiced stop (ɡ b d) before a voiceless consonant (it was devoiced: « manque »)
Rules run in order; the first rule that decides a word wins (precedence is the list order in RULES).

Sources are cited per rule. « OQLF » = Office québécois de la langue française, Banque de dépannage linguistique
(pages read 2026-12-08). « Owner » = owner listening decision of 2026-12-08 (07-A export) or the Phase 01 owner
requests. Where the owner's request goes beyond OQLF (« le plus de » with [s]), the rule says so: a qualified French
listener still has to confirm (gate G5b).
"""
from dataclasses import dataclass, field
import json
from pathlib import Path

from .numbers import is_number_word
from .text import NUMBER, PUNCT, QCLOSE, QOPEN, WORD, normalize_word, onset_class

OQLF_PLUS = "https://vitrinelinguistique.oqlf.gouv.qc.ca/23066/la-prononciation/prononciation-de-mots-particuliers/prononciation-de-plus"
OQLF_CINQ = "https://vitrinelinguistique.oqlf.gouv.qc.ca/23135/la-prononciation/prononciation-des-nombres/prononciation-de-cinq"
OQLF_SIXDIX = "https://vitrinelinguistique.oqlf.gouv.qc.ca/23137/la-prononciation/prononciation-des-nombres/prononciation-de-six-et-dix"
OQLF_EXCLUDED = "https://vitrinelinguistique.oqlf.gouv.qc.ca/23552/la-prononciation/liaisons/contextes-de-liaisons-interdites"
TLFI_PLUS = "https://www.cnrtl.fr/definition/plus"
LAROUSSE_PLUS = "https://www.larousse.fr/dictionnaires/francais/plus/61811"
OQLF_OBLIG = "https://vitrinelinguistique.oqlf.gouv.qc.ca/23549/la-prononciation/liaisons/contextes-de-liaisons-obligatoires"
OQLF_OPTIONAL = "https://vitrinelinguistique.oqlf.gouv.qc.ca/23550/la-prononciation/liaisons/contextes-de-liaisons-facultatives"

LIAISON_SCOPE_DOC = json.loads((Path(__file__).resolve().parent.parent / "config" / "liaison-forbidden-scope.json")
                               .read_text(encoding="utf-8"))
LIAISON_SCOPE = {}
LIAISON_MADE_DOC = json.loads((Path(__file__).resolve().parent.parent / "config" / "liaison-optional-made-scope.json")
                              .read_text(encoding="utf-8"))
LIAISON_MADE = {(_e["mediaId"], _e["word"], _e["next"]): _e["consonant"] for _e in LIAISON_MADE_DOC["items"]}
for _e in LIAISON_SCOPE_DOC["items"]:
    LIAISON_SCOPE.setdefault(_e["mediaId"], set()).add((_e["word"], _e["next"]))

from . import namerefs as _NR  # noqa: E402
NAME_REFS = _NR.approved(_NR.load())   # approved entries only; pending_owner / refused entries are never used
LEXICON = json.loads((Path(__file__).resolve().parent.parent / "config" / "lexicon.json").read_text(encoding="utf-8"))

# Words after which a following number is not a determiner (the number is a pronoun / number name: « six et quatre »).
NON_NOUN_FOLLOWERS = {"et", "ou", "que", "qu'", "à", "au", "aux", "de", "d'", "du", "des", "dans", "sur", "sous", "pour",
                      "avec", "en", "est", "sont", "c'", "ce", "cela", "ça", "mais", "puis", "plus", "moins", "fois",
                      "jusqu'à", "jusqu'", "par", "sans", "chez", "comme", "il", "elle", "on", "je", "tu", "nous", "vous",
                      "ils", "elles", "y", "se", "s'", "ne", "n'", "pas", "dit", "fait", "font", "va", "vont", "reste",
                      "restent", "manque", "manquent", "vient", "viennent", "the"}
# Words that legitimately carry a liaison to a vowel-initial next word (kept); everything else ending in s/x/z
# loses an espeak liaison (optional liaison after plural nouns and verbs, omitted for clarity: OQLF optional list).
LIAISON_TRIGGERS = {"les", "des", "ces", "mes", "tes", "ses", "nos", "vos", "leurs", "aux", "quels", "quelles",
                    "deux", "trois", "six", "dix", "plusieurs", "quelques", "certains", "certaines", "aucuns",
                    "nous", "vous", "ils", "elles", "on", "en", "dans", "sans", "chez", "sous", "très", "plus", "moins",
                    "trop", "tout", "tous", "rien", "bien", "est", "sont", "ont", "c'est", "quand", "dont", "un", "une",
                    "aucun", "mon", "ton", "son", "petits", "petites", "grands", "grandes", "bons", "bonnes", "beaux",
                    "gros", "mauvais", "vieux", "jolis", "jolies", "premiers", "deuxièmes", "vingt", "cent", "cents",
                    "pas", "jamais", "toujours", "après", "avant", "depuis", "pendant", "lorsqu'", "puisqu'", "jusqu'",
                    "comment"}
VOICELESS = set("ptkfsʃ")
VOICED_STOPS = set("ɡ")


@dataclass
class Decision:
    rule: str
    kind: str                 # phonemes | ensure | drop_liaison | make_liaison | hold_final | hold_stop
    phonemes: str = None
    note: str = ""
    sources: list = field(default_factory=list)


@dataclass
class Rule:
    id: str
    title: str
    sources: list
    fn: object

    def __call__(self, ctx, i):
        d = self.fn(ctx, i)
        if d is not None:
            d.rule = self.id
            d.sources = self.sources
        return d


class Context:
    """Token-level context for rules. i, j are indices into ctx.tokens."""

    def __init__(self, tokens, spoken, std=None, media=None):
        self.media = media    # source media id without version (only the synthesis planner sets it)
        self.tokens = tokens
        self.spoken = spoken  # token index -> spoken word (digits already written as words)
        self.std = std        # word -> standalone espeak phonemes (provided by the planner)

    def w(self, i):
        return normalize_word(self.spoken.get(i, self.tokens[i].text)) if i is not None else None

    def next_index(self, i):
        for j in range(i + 1, len(self.tokens)):
            if self.tokens[j].kind in (WORD, NUMBER):
                return j
        return None

    def prev_index(self, i):
        for j in range(i - 1, -1, -1):
            if self.tokens[j].kind in (WORD, NUMBER):
                return j
        return None

    def gap_has_break(self, a, b):
        """True if punctuation or a quote mark separates tokens a < b (written prosodic break)."""
        if a is None or b is None:
            return True
        return any(self.tokens[k].kind in (PUNCT, QOPEN, QCLOSE) for k in range(a + 1, b))

    def next_onset(self, i):
        j = self.next_index(i)
        if j is None or self.gap_has_break(i, j) or self.tokens[i].quoted != self.tokens[j].quoted:
            return "pause"
        return onset_class(self.spoken.get(j, self.tokens[j].text))

    def next_word(self, i):
        j = self.next_index(i)
        return None if j is None or self.gap_has_break(i, j) else self.w(j)

    def prev_word(self, i):
        j = self.prev_index(i)
        return None if j is None or self.gap_has_break(j, i) else self.w(j)

    def clause_before(self, i):
        """Words of the same clause before i (back to the previous punctuation)."""
        out = []
        k = i - 1
        while k >= 0 and self.tokens[k].kind != PUNCT:
            if self.tokens[k].kind in (WORD, NUMBER):
                out.append(self.w(k))
            k -= 1
        return out


# ---------------- plus ----------------
# Phase 07-B.1 finding (owner 07-B export, B-NEG and B-NEG-REAL « Le "s" n'est pas muet ») : the plan asked for [ply]
# but the siwis model adds a 130-290 ms [s]-like fricative after a GROUP-FINAL « ply » (measured: spectral share
# above 3.5 kHz > 0.6 for 230-250 ms in « Il n'y en a plus. », 130-160 ms before the comma in « Il ne pleut plus, »;
# not after « vu », « dessus », « jus », nor after « ply » before a consonant). The model learned it from training
# speech in which « plus » was said [plys] while the transcription said ply. A lengthened vowel « plyː » removed the
# fricative in every measured run (12 seeds x 3 grades x 5 contexts: 0 ms), so a silent-s « plus » before a pause is
# written plyː. Evidence: phase07b1/audio/diagnostics/plus-hiss.txt; regression test test_plus_silent_s_no_fricative.
PLY_GROUP_FINAL = "plyː"


def _ply(ctx, i):
    return PLY_GROUP_FINAL if ctx.next_onset(i) == "pause" else "ply"


def _liaison_blocked_proper_noun(ctx, i):
    """True if the next word is a proper noun (capitalised, not sentence-initial): OQLF « plus André » [ply], no liaison."""
    j = ctx.next_index(i)
    if j is None or ctx.gap_has_break(i, j):
        return False
    t = ctx.tokens[j].text
    return t[:1].isupper() and len(t) > 1 and ctx.tokens[j].sentence == ctx.tokens[i].sentence


def plus_proper_noun(ctx, i):
    if ctx.w(i) == "plus" and ctx.next_onset(i) == "vowel" and _liaison_blocked_proper_noun(ctx, i):
        return Decision("", "phonemes", "ply", "« plus » devant un nom propre : pas de liaison, [ply] (OQLF « Elle ne "
                        "voit plus André »)")
    return None


def _is_num(w):
    return w is not None and (is_number_word(w) or w.isdigit())


def plus_pas_comparative(ctx, i):
    """07-D.1: « ne… pas plus » / « pas plus » : the negation is carried by « pas »; « plus » is the comparative
    (davantage), not the negation « ne… plus ». OQLF: davantage is [plys] before a pause or in stressed position
    (« économiser plus » [plys]), [ply] before a consonant (« plus souvent »), [plyz] before a vowel (« plus inspiré »).
    Before 07-D.1 PLUS-NEG caught « ils ne sont pas plus nombreux » (same [ply]) but also « il n'en faut pas plus. »,
    which it wrote plyː (negation form) instead of [plys]. Since p082.2, « pas plus de / que » follow the quantity / comparison classes ([plys], TEKA editorial
    choice; fresh review 2026-12-10)."""
    if ctx.w(i) != "plus" or ctx.prev_word(i) != "pas":
        return None
    nxt = ctx.next_word(i)
    if nxt in ("de", "d'", "que", "qu'"):
        # p082.2 (fresh review): « pas plus de / que » follow the quantity / comparison classes ([plys], TEKA
        # editorial choice, plus-policy.json); the negation is carried by « pas »
        return Decision("", "phonemes", "plˈys", "« pas plus %s » : comparatif de quantité / comparaison, choix "
                        "éditorial TEKA [plys] (comme « plus %s » affirmatif)" % (nxt, nxt))
    on = ctx.next_onset(i)
    if on == "pause":
        return Decision("", "phonemes", "plˈys", "« pas plus » en fin de groupe : comparatif (davantage) suivi d'une "
                        "pause : [plys] (OQLF) ; ce n'est pas la négation « ne… plus »")
    if on == "vowel":
        return Decision("", "phonemes", "plyz", "« pas plus » + voyelle : comparatif, liaison [plyz] (OQLF)")
    return Decision("", "phonemes", "ply", "« pas plus » + consonne : comparatif devant consonne [ply] (OQLF) ; "
                    "ce n'est pas la négation « ne… plus »")


def negation_is_ne_plus(before):
    """True if the clause before « plus » holds « ne »/« n' » whose negative particle is « plus » itself.

    p082.1: « n'a pas forcément le plus de coquillages » : the negation is « ne… pas »; « le plus de » is the
    superlative of quantity, not « ne… plus » (clause_before lists words nearest first)."""
    for w in before:
        if w == "pas":
            return False
        if w in ("ne", "n'"):
            return True
    return False


def plus_negation(ctx, i):
    if ctx.w(i) != "plus":
        return None
    before = ctx.clause_before(i)
    if negation_is_ne_plus(before):
        on = ctx.next_onset(i)
        return Decision("", "phonemes", "plyz" if on == "vowel" else _ply(ctx, i),
                        "négation ne… plus : [ply], [plyz] devant voyelle ; en fin de groupe écrit plyː (la synthèse "
                        "ajoutait un [s] parasite, propriétaire 07-B B-NEG)")
    return None


def plus_non_ni(ctx, i):
    """« non plus », « ni plus ni moins », second « plus » of « de plus en plus »: [ply] (OQLF, no variation listed)."""
    if ctx.w(i) != "plus":
        return None
    p = ctx.prev_word(i)
    if p in ("non", "ni") or (p == "en" and ctx.w(ctx.prev_index(ctx.prev_index(i))) == "plus"):
        return Decision("", "phonemes", _ply(ctx, i), "locution non plus / ni plus ni moins / de plus en plus (2e) : "
                        "[ply] (OQLF) ; plyː en fin de groupe (pas de [s] parasite)")
    return None


# Closed-class words that « plus » does NOT modify (« il y en a plus en bas », « il y a plus à faire »): before them
# « plus » is the adverb of quantity (davantage) closing its group (p082.1, PLUS-DAVANTAGE-V).
FUNCTION_NEXT = {"en", "à", "au", "aux", "avec", "dans", "sur", "sous", "chez", "pour", "par", "un", "une", "des",
                 "le", "la", "les", "l'", "il", "elle", "ils", "elles", "on", "et", "ou", "ici", "là", "y", "du",
                 "aujourd'hui", "encore", "ensemble", "après", "avant", "alors"}


def locution_closes_group(ctx, i):
    """« en plus », « de plus », « au plus » are locutions only when « plus » does not modify the next word: a pause,
    or a word it cannot modify (preposition, pronoun, determiner, que, de) follows. « une de plus. », « un citron en
    plus en a », « une de plus que six » are locutions; « fait de plus grands sauts », « du plus court au plus long »
    are comparatives/superlatives of an adjective."""
    n = ctx.next_word(i)
    return ctx.next_onset(i) == "pause" or n in FUNCTION_NEXT or n in ("que", "qu'", "de", "d'")


def plus_davantage_before_function_word(ctx, i):
    """p082.1, owner 08 MS-0921-1-INTRO (« il y en a plus en bas » : « plys »): before a vowel-initial word that plus
    does not modify (preposition, pronoun, determiner, conjunction), plus is davantage at the end of its group and is
    accented: [plys] (OQLF « il y a plus »). PLUS-V wrote [plyz] (a liaison that only exists when plus modifies the
    next adjective/adverb: « plus inspiré »). Negation is decided earlier by PLUS-NEG."""
    if ctx.w(i) == "plus" and ctx.next_onset(i) == "vowel" and ctx.next_word(i) in FUNCTION_NEXT:
        j = ctx.next_index(i)
        if ctx.next_word(i) == "en" and ctx.next_word(j) == "plus":
            return None  # first plus of « de plus en plus »: [plyz] (OQLF), left to PLUS-V
        return Decision("", "phonemes", "plˈys", "« plus » (davantage) devant un mot qu'il ne modifie pas (« plus en "
                        "bas ») : fin de groupe accentuée, [plys] (OQLF « il y a plus » ; propriétaire 08 MS-0921-1-INTRO)")
    return None


def plus_locution_variation(ctx, i):
    """« en plus », « de plus », « au plus », « sans plus »: OQLF allows [ply] (« on peut aussi »); TLFi records
    variation ([plys] at a pause, Martinet-Walter: « sans plus » [plys] for the majority). Project choice until p08.1:
    [ply]. p082.1: [plys] (owner 08 export, « un citron en plus » = plys), still flagged as legitimate variation for the
    French-fluent reviewer (gate G5b); an author can force [ply] with {ipa:ply|plus}."""
    if ctx.w(i) != "plus":
        return None
    p, n = ctx.prev_word(i), ctx.next_word(i)
    if not locution_closes_group(ctx, i):
        return None  # p082.1: « de plus grands sauts », « au plus long » : comparative before an adjective (PLUS-C/V)
    if p in ("en", "au", "sans") or (p == "de" and n != "en"):
        return Decision("", "phonemes", "plˈys", "locution (en plus, de plus, au plus, sans plus) : variation légitime "
                        "([ply] « on peut aussi », OQLF ; [plys] en usage, TLFi). Choix TEKA p082.1 : [plys] (propriétaire "
                        "08 MS-0921-2-INTRO « un citron en plus » = plys ; évite la confusion avec la négation, TLFi/Robert)")
    return None


def plus_addition(ctx, i):
    if ctx.w(i) != "plus":
        return None
    if _is_num(ctx.prev_word(i)) and _is_num(ctx.next_word(i)):
        return Decision("", "phonemes", "plˈys", "signe de l'addition : [plys]")
    return None


def plus_le_plus_de(ctx, i):
    if ctx.w(i) != "plus":
        return None
    if ctx.prev_word(i) in ("le", "la", "les") and ctx.next_word(i) in ("de", "d'"):
        return Decision("", "phonemes", "plˈys",
                        "« le plus de » (superlatif de quantité) : [plys] demandé par le propriétaire (07-A U07, U15 ; Phase 01 "
                        "gs01.q1/q4). L'OQLF ne traite pas ce cas ; à confirmer par une écoute francophone qualifiée")
    return None


def plus_de_quantity(ctx, i):
    if ctx.w(i) != "plus" or ctx.next_word(i) not in ("de", "d'"):
        return None
    before = ctx.clause_before(i)
    if negation_is_ne_plus(before):
        return None  # 07-D.1: never under negation (the owner decision was given for an affirmative sentence)
    return Decision("", "phonemes", "plˈys",
                    "« plus de » de quantité sans négation (« il y a plus de bananes ») : [plys], décision du "
                    "propriétaire (export 07-B.1 du 2026-12-08, PS 1202-3 : « Le son exact de « plus de » c'est "
                    "[plys] »). Négation (« n'… plus de ») inchangée en [ply] ; pas de généralisation de « plus »")


def plus_que(ctx, i):
    if ctx.w(i) != "plus":
        return None
    if ctx.next_word(i) in ("que", "qu'"):
        return Decision("", "phonemes", "plˈys",
                        "« plus que » (comparaison de quantité) : [plys] demandé par le propriétaire (07-A U17) ; l'OQLF note "
                        "« parfois » [plys]")
    return None


def plus_ou_moins(ctx, i):
    if ctx.w(i) == "plus" and ctx.next_word(i) == "ou":
        j = ctx.next_index(ctx.next_index(i))
        if j is not None and ctx.w(j) == "moins":
            return Decision("", "phonemes", "plyz", "« plus ou moins » : [plyz]")
    return None


def plus_before_pause(ctx, i):
    if ctx.w(i) == "plus" and ctx.next_onset(i) == "pause":
        return Decision("", "phonemes", "plˈys", "« plus » (davantage) suivi d'une pause ou accentué : [plys]")
    return None


def plus_before_vowel(ctx, i):
    if ctx.w(i) == "plus" and ctx.next_onset(i) == "vowel":
        return Decision("", "phonemes", "plyz", "« plus » devant voyelle ou h muet : liaison [plyz]")
    return None


def plus_before_consonant(ctx, i):
    if ctx.w(i) == "plus":
        return Decision("", "phonemes", "ply", "« plus » devant consonne ou h aspiré : [ply]")
    return None


# ---------------- numbers ----------------
MULTIPLIED = {"mille", "million", "millions", "milliard", "milliards"}
NUMBER_FORMS = {
    # word: (isolated / pronoun / noun, determiner + vowel, determiner + consonant)
    "six": ("sˈis", "sˈiz", "sˈi"),
    "dix": ("dˈis", "dˈiz", "dˈi"),
    "huit": ("yˈit", "yˈit", "yˈi"),
    "cinq": ("sˈɛ̃k", "sˈɛ̃k", "sˈɛ̃kː"),
}


def number_role(ctx, i):
    """'isolated' (pronoun, number name, counting, quoted, before a pause) or 'det_vowel' / 'det_consonant'."""
    if ctx.tokens[i].quoted:
        return "isolated"
    on = ctx.next_onset(i)
    if on == "pause":
        return "isolated"
    n = ctx.next_word(i)
    if n in MULTIPLIED:
        # 07-D.1: « six mille », « dix millions » : the number multiplies the next number word and is said like a
        # determiner before a consonant, [si] [di] (OQLF « Vingt-six mille billets » [vẽtsimil], « soixante-dix
        # millions » [swasãtdimiljɔ̃]). « cent » is NOT listed: OQLF « l'usage hésite » between [si] and [sis].
        return "det_consonant"
    if n in NON_NOUN_FOLLOWERS or _is_num(n):
        return "isolated"
    return "det_vowel" if on == "vowel" else "det_consonant"


def numbers_cinq_six_dix_huit(ctx, i):
    w = ctx.w(i)
    if w not in NUMBER_FORMS:
        return None
    role = number_role(ctx, i)
    iso, dv, dc = NUMBER_FORMS[w]
    ph = {"isolated": iso, "det_vowel": dv, "det_consonant": dc}[role]
    if w == "cinq" and role == "isolated" and ctx.next_onset(i) in ("consonant", "h_aspire"):
        # 07-B.1, owner A-U12 « le premier 5 est prononcé "sen" » : « Le chiffre 5 se dit » -> the [k] of a cinq
        # that is NOT a determiner but is followed by a consonant without a pause lasted 23-35 ms (measured), so it
        # is held like the determiner case (104-128 ms measured, isolated cinq: 128-139 ms).
        return Decision("", "phonemes", dc, "cinq (nom du nombre) suivi d'une consonne sans pause : [k] tenu (ː), "
                        "owner 07-B A-U12 « sen au lieu de senk » — rôle détecté : " + role)
    notes = {
        "six": {"isolated": "pronom, nom ou fin de groupe : [sis] (OQLF)", "det_vowel": "déterminant devant voyelle : [siz]",
                "det_consonant": "déterminant devant consonne : [si]"},
        "dix": {"isolated": "pronom, nom ou fin de groupe : [dis] (OQLF)", "det_vowel": "déterminant devant voyelle : [diz]",
                "det_consonant": "déterminant devant consonne : [di]"},
        "huit": {"isolated": "isolé ou pronom : [ɥit]", "det_vowel": "devant voyelle : [ɥit] (enchaînement)",
                 "det_consonant": "déterminant devant consonne : [ɥi]"},
        "cinq": {"isolated": "isolé ou pronom : [sɛ̃k] (OQLF : toujours)", "det_vowel": "devant voyelle : [sɛ̃k] (OQLF)",
                 "det_consonant": "devant consonne : [sɛ̃k] gardé et tenu (ː) : l'OQLF admet [sɛ̃] et [sɛ̃k], le propriétaire "
                                  "demande un [k] audible (07-A U12, U16)"},
    }[w][role]
    return Decision("", "phonemes", ph, notes + " — rôle détecté : " + role)


# ---------------- liaisons ----------------
def liaison_forbidden_scoped(ctx, i):
    """Phase 08 audio-QA: forbidden liaison (OQLF excluded contexts: after a singular noun/adjective, after a number
    name, after interrogative « quand ») that espeak-ng realised (« grand‿et » ɡʁˈɑ̃t e). Applied ONLY at the boundaries
    pinned per media id in config/liaison-forbidden-scope.json, so no other synthesis request changes."""
    pins = LIAISON_SCOPE.get(ctx.media)
    if pins and (ctx.w(i), ctx.next_word(i)) in pins:
        return Decision("", "drop_liaison", None, "liaison interdite (contexte exclu OQLF), portée limitée par média")
    return None


def liaison_optional_made_scoped(ctx, i):
    """p082.3: an optional liaison that IS made (« mais‿ils » [mɛzil], OQLF optional contexts), ONLY at the boundaries
    pinned per media id in config/liaison-optional-made-scope.json. Default policy elsewhere: LIAISON-OPTIONAL-OMIT.
    Reason: with the liaison omitted (« mɛ il », hiatus) the voice swallowed « ils » on two seeds (MED2-NOV-V-MS-1103-2-
    INTRO, phase082/speech/regen attempts 1-2)."""
    c = LIAISON_MADE.get((ctx.media, ctx.w(i), ctx.next_word(i)))
    if c and ctx.next_onset(i) == "vowel":
        return Decision("", "make_liaison", c, "liaison facultative réalisée (« mais‿ils »), portée limitée par média : "
                        "sans elle la synthèse avalait le mot suivant")
    return None


def liaison_tu_verb(ctx, i):
    """Excluded liaison after a 2nd person singular verb ending in s (« tu sais | utiliser »). Phase 01 ui.tuto.3."""
    w = ctx.w(i)
    if w and w[-1] == "s" and ctx.prev_word(i) == "tu" and ctx.next_onset(i) == "vowel":
        return Decision("", "drop_liaison", None, "liaison interdite après un verbe à la 2e personne du singulier")
    return None


def liaison_optional_omitted(ctx, i):
    """Optional liaisons after plural nouns / verbs in -s/-x/-z are omitted (clear speech for young learners)."""
    w = ctx.w(i)
    if not w or w[-1] not in "sxz" or w in LIAISON_TRIGGERS or _is_num(w):
        return None
    if ctx.next_onset(i) != "vowel":
        return None
    return Decision("", "drop_liaison", None,
                    "liaison facultative (nom pluriel, verbe) non réalisée : choix de clarté du projet")


# ---------------- word fixes ----------------
CLITICS = {"la": "lˈa", "les": "lˈe", "le": "lˈə", "moi": "mwˈa", "toi": "twˈa", "lui": "lyˈi", "leur": "lˈœʁ",
           "nous": "nˈu", "vous": "vˈu"}


def imperative_clitic(ctx, i):
    """Imperative + object pronoun (« Recolle-les », « Range-la ») : the pronoun keeps a full stressed vowel.

    espeak-ng marks it as an unstressed clitic glued to the verb (ʁəkˈɔllˈe-, ʁˈɑ̃ʒla-).
    """
    w = ctx.w(i)
    if not w or w.count("-") != 1 or ctx.std is None:
        return None
    verb, pron = w.split("-")
    if pron not in CLITICS or len(verb) < 3:
        return None
    prev = ctx.prev_index(i)
    if prev is not None and not ctx.gap_has_break(prev, i):
        return None  # not sentence/clause initial: probably not an imperative
    return Decision("", "phonemes", ctx.std(verb) + " " + CLITICS[pron],
                    "impératif + pronom complément : pronom détaché et accentué (owner 07-A U11/U20 : « rythme peu "
                    "naturel »)")

def name_reference(ctx, i):
    """p083: recurring-name reference (config/name-references.json). Fires ONLY for an owner-approved entry (approval =
    owner export « accepter » on the entry's reference render sha256; teka_audio.namerefs). Kind « ensure »: espeak-ng's
    in-context form is kept when its phonemes already equal the approved ones."""
    e = NAME_REFS.get(ctx.w(i))
    if e:
        return Decision("", "ensure", e["phonemes"], "référence de prénom approuvée par le propriétaire (rendu %s…)"
                        % e["approval"]["sha256"][:12])
    return None


def lexicon_word(ctx, i):
    e = LEXICON["entries"].get(ctx.w(i))
    if e:
        return Decision("", "phonemes", e["phonemes"], e["source"])
    return None


def ou_final_vowel(ctx, i):
    """07-D.1 phonemizer fix: espeak-ng (the version bundled with the voice) turns the final [u] of words in -oues /
    -ouent into the glide [w] with no vowel: « jouent » ʒw, « roues » ʁˈw, « joues » ʒw (probe 2026-12-09:
    phase07d1/audio/checks/liaison-probe.txt), and makes a liaison « jouent ensemble » ʒwt. The singular is right
    (« joue » ʒˈu, « roue » ʁˈu). TLFi: (il) joue [ʒu], roue [ʀu]; the plural -s and the 3rd-person -ent are silent, so
    the plural forms are said like the singular. The word gets the singular vowel [u]; no liaison (an optional
    liaison after a plural verb is not made, LIAISON-OPTIONAL-OMIT policy)."""
    w = ctx.w(i)
    if not w or ctx.std is None or not w.endswith(("oues", "ouent")) or len(w) < 4:
        return None
    ph = ctx.std(w)
    if not ph.endswith("w"):
        return None
    ph = ph[:-1] + ("u" if "ˈ" in ph else "ˈu")
    return Decision("", "phonemes", ph, "-oues / -ouent : [u] final comme au singulier (« joue » [ʒu], TLFi) ; "
                    "espeak-ng donnait la semi-voyelle [w] sans voyelle")


def voiced_stop_hold(ctx, i):
    """Final voiced stop before a voiceless consonant (« mangues sont ») is lengthened: the model devoices it."""
    if ctx.next_onset(i) not in ("consonant",):
        return None
    w = ctx.w(i)
    if not w or len(w) < 4 or not w.endswith(("gue", "gues")):  # only /ɡ/ was measured; b, d are untested
        return None
    return Decision("", "hold_stop", None,
                    "consonne sonore finale tenue (ː) devant une consonne sourde : la synthèse la dévoisait "
                    "(« mangues » entendu « manques », propriétaire 07-A U04 ; mesure : experiments.json)")


def final_fricative_hold(ctx, i):
    """Word-final [z] of the word itself (not a liaison) before a vowel: held (zː).

    07-B.1, owner B-NEG-REAL « "phrase" est prononcé "frav" au lieu de "fraz" ». espeak gives fʁˈaz correctly; in
    « la phrase avant » the model reduced [z] to 23 ms with no frication (measured), so the listener hears « fra-avant ».
    zː gave 58-81 ms with frication. Only [z] was measured; ʒ and v are left untouched.
    """
    if ctx.next_onset(i) != "vowel" or ctx.std is None:
        return None
    w = ctx.w(i)
    if not w or len(w) < 3 or "'" in w:
        return None
    std = "".join(c for c in ctx.std(w) if c not in "ˈˌ-ː")
    if not std.endswith("z"):
        return None
    return Decision("", "hold_final", None, "[z] final du mot tenu (zː) devant voyelle : la synthèse l'avalait "
                    "(« phrase avant » entendu « frav… », propriétaire 07-B B-NEG-REAL)")


# ---------------- p082.1: inversion, homographs, liaison before « et » ----------------
INV_PRON = {"il": "il", "ils": "il", "elle": "ɛl", "elles": "ɛl", "on": "ɔ̃"}


def t_inversion(ctx, i):
    """Verb ending in -t/-d + subject pronoun (« court-elle », « sert-il », « vient-il »): the junction [t] is
    obligatory (OQLF liaisons obligatoires: inversion). espeak-ng drops it (« court-elle » kuʁɛl; lingref
    LR-LIAISON-OBLIG-INVERSION, 10 suspected defects). Written « -t- » forms are already right and are not touched."""
    w = ctx.w(i)
    if not w or ctx.std is None or w.count("-") != 1:
        return None
    verb, pron = w.split("-")
    if pron not in INV_PRON or not verb.endswith(("t", "d")) or len(verb) < 2:
        return None
    vstd = ctx.std(verb).strip()
    vb = "".join(c for c in vstd if c not in "ˈˌː-")
    if vb.endswith("t"):
        return None  # the verb itself ends with a pronounced [t]: espeak's chaining is already right
    want = vstd + "t" + INV_PRON[pron]
    return Decision("", "ensure", want, "inversion verbe-pronom : [t] de liaison obligatoire (« court-elle » "
                    "[kuʁtɛl]) ; espeak-ng l'omettait")


def homograph_tous(ctx, i):
    """« tous » determiner [tu] before a determiner (« tous les ») ; pronoun [tus] at a pause (« ils sont tous. »)."""
    if ctx.w(i) != "tous":
        return None
    n = ctx.next_word(i)
    if n in ("les", "des", "ces", "mes", "tes", "ses", "nos", "vos", "leurs", "ceux", "celles"):
        return Decision("", "ensure", "tu", "« tous » déterminant devant déterminant : [tu] (CNRTL tout)")
    if ctx.next_onset(i) == "pause":
        return Decision("", "ensure", "tˈus", "« tous » pronom en fin de groupe : [tus] (CNRTL tout)")
    return None  # other contexts: espeak-ng output kept; lingref LR-HOMOGRAPH-TOUS checks it


def homograph_sens(ctx, i):
    """« sens » noun [sɑ̃s] after a determiner/adjective (« le sens », « deux sens », « l'autre sens ») ; verb [sɑ̃]
    after « je » / « tu » (« tu sens les fleurs »)."""
    if ctx.w(i) != "sens":
        return None
    p = ctx.prev_word(i)
    if p in ("je", "tu"):
        return Decision("", "ensure", "sˈɑ̃", "« sens » verbe sentir (je/tu sens) : [sɑ̃] (CNRTL sentir)")
    if p in ("le", "les", "un", "des", "ce", "ces", "mon", "ton", "son", "nos", "vos", "leur", "leurs", "bon", "même",
             "quel", "quels", "deux", "trois", "cinq", "autre", "l'autre", "de", "du", "cinq") or _is_num(p):
        return Decision("", "ensure", "sˈɑ̃s", "« sens » nom : [sɑ̃s] (CNRTL sens)")
    return None


def homograph_est(ctx, i):
    """« l'est » / « à l'est » (cardinal point) [ɛst]; the verb « est » [ɛ] is espeak's default."""
    if ctx.w(i) == "l'est" or (ctx.w(i) == "est" and ctx.prev_word(i) in ("l'", "nord", "sud")):
        return Decision("", "ensure", "ˈɛst", "« est » point cardinal : [ɛst] (CNRTL est)")
    return None


def homograph_fils(ctx, i):
    """« fils » (son) [fis] after a possessive/determiner + « de » context is ambiguous with « fils » (threads) [fil]:
    only « fils de laine / de fer / de couleur » are decided ([fil]); everything else goes to human review."""
    if ctx.w(i) != "fils":
        return None
    j = ctx.next_index(i)
    if ctx.next_word(i) in ("de", "d'") and j is not None and ctx.next_word(j) in ("laine", "fer", "couleur", "coton",
                                                                                 "pêche", "soie"):
        return Decision("", "ensure", "fˈil", "« fils » (de laine, de fer…) = pluriel de fil : [fil] (CNRTL fil)")
    return None


def liaison_before_et(ctx, i):
    """No liaison before « et ». The left word is a singular noun/adjective/adverb or a number name (OQLF excluded
    contexts) or a plural noun/adjective/verb (optional liaison, not made in TEKA narration: LIAISON-OPTIONAL-OMIT).
    espeak-ng realised « grand‿et » ɡʁˈɑ̃t e, « deux‿et » dˈøz e, « un‿et » œ̃n e. p08.1 fixed only 35 pinned
    boundaries (LIAISON-FORBIDDEN-SCOPED); p082.1 makes it a context rule for every boundary before « et »."""
    if ctx.next_word(i) == "et" and ctx.next_onset(i) == "vowel":
        return Decision("", "drop_liaison", None, "pas de liaison devant « et » (OQLF, liaisons interdites)")
    return None


RULES = [
    Rule("LIAISON-FORBIDDEN-SCOPED", "liaison interdite réalisée par espeak-ng, limitée aux médias listés",
         [OQLF_EXCLUDED, "config/liaison-forbidden-scope.json", "phase08 audio-QA correction loop"],
         liaison_forbidden_scoped),
    Rule("LIAISON-OPTIONAL-MADE-SCOPED", "liaison facultative réalisée, limitée aux médias listés",
         [OQLF_OPTIONAL, "config/liaison-optional-made-scope.json", "phase082/speech/regen (1103-2-INTRO)"],
         liaison_optional_made_scoped),
    Rule("NAME-REF", "prénom récurrent : prononciation de référence approuvée par le propriétaire (sinon inactif)",
         ["config/name-references.json", "OWN-owner-export (accepter on the reference render sha256)"], name_reference),
    Rule("LEX-WORD", "Correction lexicale d'un mot mal phonétisé par espeak-ng", ["config/lexicon.json"], lexicon_word),
    Rule("IMPERATIVE-CLITIC", "impératif + pronom (Recolle-les)", ["owner 07-A U11/U20", "espeak-ng probe"],
         imperative_clitic),
    Rule("PLUS-PROPER-NOUN", "plus devant un nom propre : [ply]", [OQLF_PLUS], plus_proper_noun),
    Rule("PLUS-PAS-COMPARATIVE", "pas plus : comparatif (davantage), pas la négation ne… plus", [OQLF_PLUS],
         plus_pas_comparative),
    Rule("PLUS-NEG", "plus dans ne… plus", [OQLF_PLUS], plus_negation),
    Rule("PLUS-ADD", "plus = addition", [OQLF_PLUS, LAROUSSE_PLUS], plus_addition),
    Rule("PLUS-NON-NI", "non plus, ni plus ni moins, de plus en plus (2e) : [ply]", [OQLF_PLUS], plus_non_ni),
    Rule("PLUS-LOCUTION-VAR", "en plus, de plus, au plus, sans plus : [plys] (variation légitime, choix TEKA p082.1)",
         [OQLF_PLUS, TLFI_PLUS, "owner 08 export 2026-12-10 MS-0921-2-INTRO"], plus_locution_variation),
    Rule("PLUS-LE-DE", "le plus de (quantité)", ["owner 07-A U07/U15; Phase 01 gs01.q1/q4", OQLF_PLUS], plus_le_plus_de),
    Rule("PLUS-DE-QUANTITY", "plus de (quantité, sans négation) : [plys]",
         ["owner 07-B.1 export 2026-12-08 (I-PS-POS-OQLF)", OQLF_PLUS], plus_de_quantity),
    Rule("PLUS-QUE", "plus que (comparaison)", ["owner 07-A U17", OQLF_PLUS], plus_que),
    Rule("PLUS-OU-MOINS", "plus ou moins", [OQLF_PLUS], plus_ou_moins),
    Rule("PLUS-PAUSE", "plus devant une pause", [OQLF_PLUS, LAROUSSE_PLUS], plus_before_pause),
    Rule("PLUS-DAVANTAGE-V", "plus (davantage) devant un mot non modifié commençant par une voyelle : [plys]",
         [OQLF_PLUS, "owner 08 export 2026-12-10 MS-0921-1-INTRO"], plus_davantage_before_function_word),
    Rule("PLUS-V", "plus devant voyelle", [OQLF_PLUS], plus_before_vowel),
    Rule("PLUS-C", "plus devant consonne", [OQLF_PLUS], plus_before_consonant),
    Rule("NUM-CINQ-SIX-DIX-HUIT", "cinq, six, dix, huit selon le contexte", [OQLF_CINQ, OQLF_SIXDIX, "owner 07-A U12/U16"],
         numbers_cinq_six_dix_huit),
    Rule("OU-FINAL-VOWEL", "-oues / -ouent : [u] final (espeak-ng donnait [w])",
         ["https://www.cnrtl.fr/definition/jouer", "https://www.cnrtl.fr/definition/roue",
          "evidence: phase07d1/audio/checks/liaison-probe.txt"], ou_final_vowel),
    Rule("T-INVERSION", "inversion verbe-pronom : [t] de liaison obligatoire",
         [OQLF_OBLIG, "evidence: phase08/linguistic/suspected-defects.json"], t_inversion),
    Rule("HOMOGRAPH-TOUS", "tous déterminant [tu] / pronom [tus]", ["https://www.cnrtl.fr/definition/tout"], homograph_tous),
    Rule("HOMOGRAPH-SENS", "sens nom [sɑ̃s] / verbe [sɑ̃]", ["https://www.cnrtl.fr/definition/sens",
                                                            "https://www.cnrtl.fr/definition/sentir"], homograph_sens),
    Rule("HOMOGRAPH-EST", "est point cardinal [ɛst]", ["https://www.cnrtl.fr/definition/est"], homograph_est),
    Rule("HOMOGRAPH-FILS", "fils (de laine) [fil]", ["https://www.cnrtl.fr/definition/fil"], homograph_fils),
    Rule("LIAISON-TU-VERB", "liaison interdite après tu + verbe en -s", [OQLF_EXCLUDED, "Phase 01 ui.tuto.3"], liaison_tu_verb),
    Rule("LIAISON-OPTIONAL-OMIT", "liaison facultative omise", [OQLF_OPTIONAL, "owner 07-A U13: « Liaison à améliorer »"],
         liaison_optional_omitted),
    Rule("STOP-HOLD", "consonne sonore finale tenue", ["owner 07-A U04", "evidence: capabilities/experiments.json"],
         voiced_stop_hold),
    Rule("FRIC-HOLD-Z", "[z] final tenu devant voyelle", ["owner 07-B B-NEG-REAL", "evidence: phase07b1/audio/diagnostics"],
         final_fricative_hold),
    # last: it must not pre-empt LIAISON-OPTIONAL-OMIT (same effect) nor FRIC-HOLD-Z (« chaise et » keeps zː)
    Rule("LIAISON-BEFORE-ET", "pas de liaison devant « et »", [OQLF_EXCLUDED], liaison_before_et),
]
RULES_BY_ID = {r.id: r for r in RULES}


def decide(ctx, i, disabled=()):
    for r in RULES:
        if r.id in disabled:
            continue
        d = r(ctx, i)
        if d is not None:
            return d
    return None
