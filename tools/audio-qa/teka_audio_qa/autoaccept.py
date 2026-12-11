"""Risk-based automatic audio acceptance (owner directive 2026-12-11, Phase 09-A.1). Pure and deterministic: reads
evidence records, never audio, never writes.

Six states per audio file (sha256):

  HUMAN_ACCEPTED         a genuine human « accepter » with recorded in-page playback on these exact bytes (owner or
                         qualified reviewer slot, never pooled) and no later refusal by that slot
  AUTO_ACCEPTED          ordinary, non-critical audio whose complete automated evidence shows no consequential defect.
                         Publication eligibility ONLY: never a listening event, never pedagogical approval, rights
                         clearance or deployment authorization
  OWNER_POLICY_ACCEPTED  2.0 (owner directive « final owner acceptance », 2026-12-11): a file that 1.x routed to a person
                         only because of an inconclusive automated warning, a persistent UNCORROBORATED recognition
                         disagreement, or pedagogically critical content whose automated evidence is clean. Covered by
                         the owner's general approval of the critical queue (a POLICY decision recorded in
                         rec["ownerGeneralApproval"]), after the applicable automated checks. Never a listening event,
                         never pedagogical approval; publication-eligible
  HUMAN_REVIEW_REQUIRED  a genuinely critical exception: taught sound / minimal pair / letter / sound form, a human
                         « incertain », conflicting or unavailable automated evidence, a replacement of a refused
                         recording whose refusal cause is not automatically verifiable, or a defect that bounded
                         regeneration could not resolve
  REGENERATION_REQUIRED  a known, automatically detected, consequential defect (or a human refusal): targeted
                         correction + bounded regeneration first; the new bytes are evaluated afresh
  BLOCKED                integrity failure, or a confirmed critical defect whose regeneration already failed: the
                         activity is excluded until replaced

Precedence: integrity BLOCKED > open correction report (REGENERATION_REQUIRED) > human refusal in ANY slot
(REGENERATION_REQUIRED) > human acceptance contradicted by the other slot's « incertain » (HUMAN_REVIEW_REQUIRED) >
HUMAN_ACCEPTED > failed-regeneration BLOCKED > REGENERATION_REQUIRED > HUMAN_REVIEW_REQUIRED > AUTO_ACCEPTED.
1.2.0 (independent review 2026-12-11): findings the policy does not know fail CLOSED (person), never cosmetic.
A human acceptance with playback wins over an automated finding (the person heard these bytes); the automated finding is
kept as a note. Unplayed or burst-flagged human rows are never listening evidence: the file is evaluated automatically
and the row is reported as `unplayedOwnerAccept`, never as a human acceptance.

Every rule below cites the measurement that justifies it (docs/v2-phase08/audioqa/CALIBRATION.md; risk-set tables).
No threshold of the 08.1 checker is changed: severities « critical » keep their meaning; this policy only decides which
« review » findings are consequential.
"""
import re

POLICY_VERSION = "teka-audio-acceptance/2.3.0 (p09a2, owner general approval 2026-12-11; review + fix-checks 1-2 09A2)"
STATES = ("HUMAN_ACCEPTED", "AUTO_ACCEPTED", "OWNER_POLICY_ACCEPTED", "HUMAN_REVIEW_REQUIRED", "REGENERATION_REQUIRED",
          "BLOCKED")
ELIGIBLE = ("HUMAN_ACCEPTED", "AUTO_ACCEPTED", "OWNER_POLICY_ACCEPTED")

# ---- 2.0 owner general approval: what it may resolve, and what it never resolves
# persistent recognition disagreements that are a classifier limitation unless an INDEPENDENT check (the transcriber)
# also flags a word of the file
# 2.1 (review 09A2 M1): sensitive words (liaison, h, foreign, names, homographs, numbers, « plus ») are never covered
UNCORROBORATED_RESOLVABLE = {"defect:phone_ordinary_word", "defect:glide"}
# 2.1 (review 09A2 B2): number and quantity words are never covered, whatever their tag
NUMBER_WORDS = {"zéro", "un", "une", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze",
                "douze", "treize", "quatorze", "quinze", "seize", "vingt", "trente", "quarante", "cinquante", "soixante",
                "cent", "cents", "mille", "million", "premier", "première", "deuxième", "troisième", "dernier",
                "dernière", "moins", "plus", "autant", "nombre", "combien", "moitié", "double", "premiers", "premières",
                "derniers", "dernières", "dizaine", "dizaines", "douzaine", "demi", "demie", "septante", "nonante",
                "zéros", "chiffre", "chiffres", "millions", "millier", "milliers", "centaine", "centaines", "quart",
                "tiers", "second", "seconde", "vingts", "seul", "seule", "chacun", "chacune", "aucun", "aucune",
                "beaucoup", "peu"}
# 2.3 (fix-check 2 NEW-1): cardinal numbers whose identity a phone edit can change (« deux » [də], « un » [ɑ̃])
CARDINALS = {"zéro", "un", "une", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze",
             "douze", "treize", "quatorze", "quinze", "seize", "vingt", "vingts", "trente", "quarante", "cinquante",
             "soixante", "cent", "cents", "mille"}
_UN_NUMERAL = re.compile(r"(\bun\s*(?:[,.:;!?)»]|$|par\b|seul\b|de plus\b|de moins\b))|((?:dis|compte|après|avant)\s*«?\s*une?\b)",
                         re.IGNORECASE)
OWNER_RECORD_ID = "OWNER-GENERAL-AUDIO-APPROVAL-2026-12-11"
# 2.2 (fix-check minor-3): the exact bytes of docs/v2-phase09a2/OWNER-GENERAL-APPROVAL-2026-12-11.json
OWNER_RECORD_SHA256 = "ee9395f9d89851c81836d374c5657e8592f976fe17679608211cdb14fa7c181b"
HEX64 = re.compile(r"[0-9a-f]{64}")
# inconclusive warnings / critical content with clean evidence that the general approval covers
POLICY_RESOLVABLE_REASONS = {"evidence:plus_uncertain", "evidence:plus_conflict", "replacement:refused_original",
                             "critical:phonics_target", "critical:letter_name", "critical:listening_required",
                             "critical:registry"}
# never resolved by the general approval: sounds automation cannot judge when they decide an assessment, human
# doubts, missing evidence (critical:sound_form / phoneme_standin / human_track / phoneme registry are kept only in an
# assessment context, see _assessment_sound)
ASSESSMENT_SOUND_CODES = {"critical:sound_form", "critical:phoneme_standin", "critical:human_track"}

# ------------------------------------------------------------------ French reasons (queue and reports)
FR = {
    "integrity:missing_file": "fichier introuvable",
    "integrity:hash_mismatch": "les octets ne correspondent pas au sha256 déclaré",
    "integrity:no_duration": "audio vide ou illisible",
    "human:accepted": "accepté à l'écoute (lecture complète enregistrée)",
    "human:refused": "refusé à l'écoute : une nouvelle version est nécessaire",
    "human:uncertain": "marqué « incertain » à l'écoute : décision humaine nécessaire",
    "human:slots_disagree": "accepté par une personne, jugé « incertain » par l'autre : décision nécessaire",
    "critical:human_track": "phonème isolé ou son réel : validation humaine obligatoire",
    "owner_policy:general_approval": "couvert par l'approbation générale de la propriétaire (2026-12-11) après contrôles automatiques ; ce n'est pas une écoute",
    "evidence:unknown_finding": "constat automatique non reconnu par la règle : vérification humaine",
    "evidence:analysis_incomplete": "analyse automatique incomplète : vérification humaine",
    "critical:listening_required": "marqué « écoute obligatoire » dans la préparation du contenu",
    "human:reported_problem": "problème signalé (page des corrections) : correction ciblée nécessaire",
    "defect:word_confirmed": "mot manquant, remplacé, ajouté ou répété (transcription ET phonèmes concordent)",
    "defect:phones_many": "nombreux écarts phonémiques dans le fichier",
    "defect:signal": "défaut de signal (format, saturation, coupure ou volume hors limites)",
    "defect:request_wrong": "la demande de synthèse elle-même prononce mal un mot sensible",
    "defect:number_final": "consonne finale d'un nombre perdue ou ajoutée (cinq, huit, sept, neuf…)",
    "defect:liaison_obligatory_missing": "liaison obligatoire absente",
    "defect:liaison_forbidden_added": "liaison interdite réalisée",
    "defect:homograph_reading": "mauvaise lecture d'un homographe (est, tous, fils…) ou consonne muette prononcée",
    "defect:letter_name": "nom de lettre mal prononcé",
    "defect:plus_fail": "« plus » mal prononcé selon le vérificateur dédié",
    "defect:plus_old_render": "« plus » rendu avant la règle contextuelle (cause connue de refus) : à régénérer avec la règle",
    "defect:name_phone_gap": "prénom prononcé autrement que la référence approuvée",
    "defect:phone_ordinary_word": "son d'un mot courant différent de la prononciation attendue (consonne, voyelle ou son ajouté)",
    "defect:phone_sensitive_word": "son d'un mot sensible différent de la prononciation attendue",
    "defect:number_vowel": "voyelle d'un nombre différente (risque de mauvais nombre)",
    "defect:glide": "semi-voyelle [j]/[w]/[ɥ] perdue ou ajoutée",
    "defect:signal_review": "silence anormal au milieu, début ou fin coupés",
    "critical:registry": "son enseigné (phonème, syllabe, lettre, onomatopée, paire minimale, mot isolé)",
    "critical:sound_form": "forme sonore (imitation, onomatopée, syllabe épelée) que l'automate ne sait pas juger",
    "critical:letter_name": "nom de lettre enseigné",
    "critical:phonics_target": "mot cible d'une activité de discrimination auditive (le son décide de la réponse)",
    "critical:phoneme_standin": "phonème isolé produit par la synthèse",
    "evidence:missing": "pas de preuve automatique complète pour ces octets",
    "evidence:plus_uncertain": "« plus » : vérificateur incertain sur un rendu à règle contextuelle",
    "evidence:plus_conflict": "« plus » : vérificateur et contrôle phonémique en désaccord",
    "replacement:refused_original": "remplace un enregistrement refusé ; la cause du refus n'est pas vérifiable automatiquement",
    "regen:exhausted": "régénération bornée épuisée sans corriger le défaut",
    "regen:failed_all_attempts": "défaut critique confirmé et régénération déjà échouée",
}

# ------------------------------------------------------------------ finding classification
NUM_FINAL_UNRELIABLE = {"six", "dix"}          # CALIBRATION: num_final_s 21/21 on target but 13/21 clean flagged
SIBILANTS = {"s", "z"}
CONSONANTS = set("bcdfgklmnpqrstvzʁʃʒɲŋ") | {"ʁ", "ʃ", "ʒ", "ɲ", "ŋ", "ɡ"}
SIGNAL_CATS = {"format", "clipping", "loudness", "edges", "click", "silence", "truncation"}
COSMETIC_CATS = {"pause_missing", "rate", "click", "loudness", "unreliable_category"}
SIGNAL_REVIEW_DEFECTS = {"unexpected_silence", "truncation"}
GLIDES = {"j", "w", "ɥ"}
# every category this policy knows how to judge; anything else fails closed (person)
KNOWN_CATS = {"pause_missing", "rate", "click", "loudness", "unreliable_category", "glide", "unexpected_silence",
              "truncation", "phone_substituted", "phone_missing", "phone_added", "liaison", "imitation", "soft_word",
              "phoneme_slot", "human_form", "phones_many"}
# French vowel pairs whose alternation is accepted variation (mid-vowel neutralisation, schwa colouring, [a]/[ɑ], [ɛ̃]/[œ̃])
EQUIV_VOWELS = [{"e", "ɛ"}, {"o", "ɔ"}, {"ø", "œ", "ə"}, {"a", "ɑ"}, {"ɛ̃", "œ̃"}]


NASALS = {"ɑ̃", "ɔ̃", "ɛ̃", "œ̃"}
# Which substantive edit classes on an ORDINARY (non-sensitive) word count as a defect. Chosen per class from the
# labelled calibration sets (catch rate on injected defects vs. rate on clean renders); see AUDIO-ACCEPTANCE-POLICY.md.
ORDINARY_DEFECT_CLASSES = {"nasal_oral", "cons_del", "cons_sub", "cons_ins"}   # vowel + sib_ins: non-discriminating (measured)


def edit_class(o):
    op, a, b = o
    if op == "sub":
        if (a in NASALS) != (b in NASALS):
            return "nasal_oral"
        if a in CONSONANTS or b in CONSONANTS:
            return "cons_sub"
        return "vowel"
    x = a if op == "del" else b
    if x in CONSONANTS:
        return "sib_ins" if (op == "ins" and x in ("s", "z")) else ("cons_del" if op == "del" else "cons_ins")
    return "vowel"


def _substantive(ops):
    """1.1.0 (MEASURE run 2026-12-11, phase09a1/measure: 1.0.0 auto-accepted 285/522 injected defects, mostly
    single-phone edits on ordinary words such as « chat » [ʃo]): an edit is substantive unless it is an equivalent-vowel
    alternation or a schwa insertion/deletion."""
    out = []
    for o in ops:
        op, a, b = o
        if op == "sub" and any(a in g and b in g for g in EQUIV_VOWELS):
            continue
        if op in ("ins", "del") and (b if op == "ins" else a) == "ə":
            continue
        out.append(o)
    return out


def _rules(f):
    m = re.search(r"mot sensible : ([^)]*)", f.get("reason") or "")
    return [r.strip() for r in m.group(1).split(",")] if m else []


def _word(f):
    e = f.get("expected")
    return (e.split(" /")[0] if isinstance(e, str) else "").strip().lower()


def _ops(f):
    o = f.get("observed")
    return [x for x in o if isinstance(x, list) and len(x) == 3] if isinstance(o, list) else []


def _final_consonant_change(ops):
    """An inserted consonant, or a deleted consonant (the 08.1 decider only emits word-final consonant edits as
    liaison; for other categories a del/ins of a consonant changes the word's reading)."""
    return [o for o in ops if (o[0] == "ins" and o[2] in CONSONANTS) or (o[0] == "del" and o[1] in CONSONANTS)]


def _cardinal(w):
    w = (w or "").lower().replace("’", "'").split("'")[-1]
    parts = [p for p in w.split("-") if p and p != "et"]
    return bool(parts) and all(p in CARDINALS for p in parts)


def _numeral_context(w, text):
    """2.3: « un » / « une » are numbers in counting contexts only (« un, deux », « un par un », « dis un », or a text that
    also says another cardinal or a digit); unknown text -> strict (treated as a number)."""
    w = (w or "").lower().split("'")[-1]
    if w not in ("un", "une"):
        return True
    if not text:
        return True
    t = text.lower().replace("’", "'")
    if _UN_NUMERAL.search(t) or re.search(r"\d", t):
        return True
    return any(x in CARDINALS - {"un", "une"} for x in re.findall(r"[a-zàâçéèêëîïôûùüÿœ]+", t))


def classify_finding(f, *, name_forms=(), text=None):
    """-> (kind, code). kind: defect | cosmetic | limitation | sound_form | name_ok | plus (handled elsewhere)."""
    cat, sev = f.get("category"), f.get("severity")
    meas = f.get("measurements") or {}
    if not isinstance(cat, str) or not cat:
        return "evidence", "evidence:unknown_finding"
    if cat == "analysis" or sev == "unverified":
        return "evidence", "evidence:analysis_incomplete"
    if cat == "human_track":
        # 1.2.1 (fix check M5): an isolated phoneme / real sound track always needs a person, whatever the item context
        return "evidence", "critical:human_track"
    if sev == "critical":
        if cat in ("phones_many",):
            return "defect", "defect:phones_many"
        if cat.startswith("word_"):
            return "defect", "defect:word_confirmed"
        return "defect", "defect:signal"
    if cat in ("imitation", "soft_word", "phoneme_slot"):
        return "sound_form", "critical:sound_form"
    if cat == "human_form":
        obs = f.get("observed") or []
        if obs and isinstance(obs[0], str):          # a form flagged for listening without any phone gap
            if all("LR-PROPER-NAME" in s for s in obs):
                return "name_ok", "info:name_no_gap"
            return "sound_form", "critical:sound_form"
        w = _word(f)
        if w in name_forms:
            # approved dictionary name, request identical to the owner-accepted reference (0 changed requests,
            # p082.3 -> p083.1). Vowel-only edits are the merge with a neighbouring vowel (« Oka a », « Oka aligne »);
            # a consonant edit changes the name
            ops = _ops(f)
            if all(o[0] == "ins" and o[2] in SIBILANTS for o in ops):
                # a short sibilant after the name before a pause (« Oka [z] ? »): the same documented cosmetic class
                # as on ordinary words (and the known /s/-/z/ limitation of the phone check)
                return "cosmetic", "cosmetic:name_trailing_sibilant"
            if any((o[1] in CONSONANTS) or (o[2] in CONSONANTS) or (o[1] in GLIDES) or (o[2] in GLIDES) for o in ops):
                return "defect", "defect:name_phone_gap"
            return "cosmetic", "cosmetic:name_vowel_merge"
        return "sound_form", "critical:sound_form"
    if cat.startswith("word_"):
        # 1.2.0 (review M2): the decider lowers a CONFIRMED word error to severity « human » on names / imitations
        # (« d'Oka » heard « K »); confirmation is in the reason text « (transcription + phonèmes) ».
        if "transcription + phonèmes" in (f.get("reason") or ""):
            return "defect", "defect:word_confirmed"
        # transcription only, NOT confirmed by phones (« non confirmé »): recogniser doubt, not consequential by itself
        return "cosmetic", "cosmetic:asr_only_word"
    if cat in SIGNAL_REVIEW_DEFECTS:
        # a gap longer than every accepted pause, a clipped start or end: cheap to regenerate, audible to a child
        return "defect", "defect:signal_review"
    if cat == "glide":
        # CALIBRATION glide_drop 22/22 on target (9/22 clean renders also flagged): regeneration, not a person
        return ("defect", "defect:glide") if _substantive(_ops(f)) or not _ops(f) else ("cosmetic", "cosmetic:glide_equiv")
    if cat in COSMETIC_CATS:
        # review-severity signal/prosody findings are within the 08.1 FAIL margins (fail ones are « critical »);
        # glide: 9/22 clean renders flagged (CALIBRATION) -> not a defect signal; unreliable_category is routing,
        # not a finding: the specific rules below and the « plus » verifier judge those words.
        return "cosmetic", "cosmetic:" + cat
    if cat in ("phone_substituted", "phone_missing", "phone_added", "liaison"):
        rules = _rules(f)
        ops = _ops(f)
        w = _word(f)
        if meas.get("requestOk") is False:
            return "defect", "defect:request_wrong"
        # 2.3 (fix-check 2 NEW-1): on a cardinal number in a number context, any substituted or deleted phone (vowel
        # classes included: « deux » [də], « un » [ɑ̃] / deleted) is a defect; an added liaison consonant is not
        if _cardinal(w) and _numeral_context(w, text) and any(o[0] in ("sub", "del") for o in ops):
            fc = _final_consonant_change(ops)
            if fc and not (w in NUM_FINAL_UNRELIABLE and all((o[1] or o[2]) in SIBILANTS for o in fc)):
                return "defect", "defect:number_final"
            if any(o[0] in ("sub", "del") and not ((o[1] or "") in CONSONANTS) for o in ops):
                return "defect", "defect:number_vowel"
        if not meas.get("sensitive"):
            # 1.1.0: a substantive phone edit on an ordinary word (consonant, non-equivalent vowel, nasal/oral, inserted
            # sibilant) goes to bounded regeneration; a new render either clears it or keeps it (then a person decides)
            if any(edit_class(o) in ORDINARY_DEFECT_CLASSES for o in _substantive(ops)):
                return "defect", "defect:phone_ordinary_word"
            return "cosmetic", "cosmetic:phone_equivalent_variant"
        if any(r.startswith("LR-PLUS") for r in rules):
            return "plus", "plus:phone_finding"
        if any(r.startswith("LR-LETTER") for r in rules):
            return "defect", "defect:letter_name"
        fc = _final_consonant_change(ops)
        if any(r.startswith("LR-NUM") for r in rules):
            if w in NUM_FINAL_UNRELIABLE and fc and all((o[1] or o[2]) in SIBILANTS for o in fc):
                return "limitation", "limitation:num_final_s"
            if fc:
                return "defect", "defect:number_final"
            return ("defect", "defect:number_vowel") if _substantive(ops) else ("cosmetic", "cosmetic:number_equivalent_vowel")
        if any(r.startswith("LR-LIAISON-OBLIG") or r == "LR-T-EUPHONIQUE" for r in rules):
            # 1.1.0: a dropped OR substituted liaison consonant (« des » z->ʁ, « sans » z->t)
            if any((o[0] == "del" and o[1] in CONSONANTS) or (o[0] == "sub" and o[1] in CONSONANTS) for o in ops):
                return "defect", "defect:liaison_obligatory_missing"
        if any(r.startswith("LR-LIAISON-FORBIDDEN") and r != "LR-LIAISON-FORBIDDEN-PUNCT" for r in rules):
            if any(o[0] == "ins" and o[2] in CONSONANTS for o in ops):
                return "defect", "defect:liaison_forbidden_added"
        if any(r.startswith(("LR-HOMOGRAPH", "LR-SILENT")) for r in rules) and fc:
            return "defect", "defect:homograph_reading"
        if _substantive(ops):
            return "defect", "defect:phone_sensitive_word"
        return "cosmetic", "cosmetic:phone_sensitive_word_equivalent"
    return "evidence", "evidence:unknown_finding"


# ------------------------------------------------------------------ critical content (pedagogical)
ALWAYS_CRITICAL_REGISTRY = {"phoneme", "letter_name", "minimal_pair"}
TARGET_COLON = re.compile(r":\s*[«\w]")
LETTER_MENTION = re.compile(r"\b(lettre|minuscule|majuscule)\b|\b[Ll]e [a-zA-Z]\b", re.I)
SOUND_REGISTRY = {"syllable", "onomatopoeia"}
PHONICS_OBJECTIVES = ("LAN.PHON", "LAN.LET", "ART.SND", "LAN.ARTIC")
SCORED_KINDS = {"listen_and_choose", "sort_by_group", "order_sequence"}
QUOTE = re.compile(r"«[^»]+»")


def _sound_context(item):
    """The audio itself is what the child is taught or assessed on: a phonics / letter / sound / articulation
    objective, or a scored activity in which this clip presents the stimulus (not the « Bravo » feedback)."""
    obj = item.get("objective") or ""
    if obj.startswith(PHONICS_OBJECTIVES):
        return True
    return item.get("activityKind") in SCORED_KINDS and item.get("role") != "positive"


def critical_content(item, sound_form_found=False):
    """Critical codes for ONE population item (a lesson slot of the file). Refines the 08.3 category D (which sent
    every role of every scored sound activity and every registry hit to full listening): a « Bravo ! », a
    « Vous pouvez recommencer », a clap-game instruction tagged « syllable » in a C1.VIVRE activity or a vocabulary
    prompt whose word the transcriber and the phone check both confirm are ordinary narration. Critical = the taught
    sound, the letter, the minimal pair, the phoneme stand-in, a sound form (onomatopoeia, imitation, spelled syllable)
    in a sound context, or the quoted target word of a phonics / sound activity."""
    out = []
    reasons = item.get("reasons") or []
    reg = item.get("registry")
    obj = item.get("objective") or ""
    ctx = _sound_context(item)
    if reg in ALWAYS_CRITICAL_REGISTRY or (reg in SOUND_REGISTRY and ctx) or \
            (reg == "vocabulary" and obj.startswith("LAN.PHON")):
        out.append("critical:registry")
    if any(r == "D.flag:tts_phoneme_standin" for r in reasons):
        out.append("critical:phoneme_standin")
    has_form = sound_form_found or any(r.startswith(("D.finding:imitation", "D.finding:soft_word", "D.finding:phoneme_slot",
                                                     "D.form:")) for r in reasons)
    if has_form and ctx:
        out.append("critical:sound_form")
    if any(r.startswith(("D.letter_name", "D.sensitive_word:LR-LETTER")) for r in reasons) and \
            (obj.startswith("LAN.LET") or ctx):
        out.append("critical:letter_name")
    text = item.get("text") or ""
    # 1.2.0 (review M3): a quoted or colon-introduced word in a phonics / letter / sound / articulation activity is the
    # taught material (« Écoute bien la fin : chapeau. », « Mer-ci » : deux tapes), whatever the 08.3 reason tags say;
    # « Bravo » feedback excluded
    # 1.2.1 (fix check N1): a QUOTED word is the taught material in every role, also in the « Oui : « marteau »
    # commence comme « maman » » feedback; the colon form excludes « Bravo » feedback only
    if obj.startswith(PHONICS_OBJECTIVES) and (QUOTE.search(text) or
                                               (item.get("role") != "positive" and TARGET_COLON.search(text))):
        out.append("critical:phonics_target")
    if obj.startswith("LAN.LET") and LETTER_MENTION.search(text):
        out.append("critical:letter_name")
    if "D.flag:listening_required" in reasons:
        out.append("critical:listening_required")
    return sorted(set(out))


# ------------------------------------------------------------------ « plus »
def plus_assessment(kind, occurrences, phone_plus_findings):
    """kind: current (rendered before the 08.2 context rule) | regen_bound | adopted | other (rendered with it).
    occurrences: verifier records [{verdict, ...}]. Evidence: B.plus_pass on OLD renders was refused 17 times out of
    25 decided files (08.3 review #4 cause table), so a PASS on an old render is not acceptance evidence; the 12
    context-rule after-files were all accepted with playback (09-A comparaison page)."""
    if not occurrences and not phone_plus_findings:
        return None
    verdicts = [o.get("verdict") for o in occurrences]
    if kind == "current":
        return "defect:plus_old_render"
    if "FAIL" in verdicts:
        return "defect:plus_fail"
    if "UNCERTAIN" in verdicts or not verdicts:
        return "evidence:plus_uncertain"
    if phone_plus_findings:
        return "evidence:plus_conflict"
    return "ok"


# ------------------------------------------------------------------ file decision
def decide(rec):
    """rec: {
        integrity: {exists, hashOk, durationS},
        human: {owner: (disposition, reason), reviewer: (disposition, reason)}  # from the shared played() rule
        unplayedOwnerAccept: bool,
        items: [population-like items of the file],
        kind: current | regen_bound | adopted | other,
        evidence: {status, findings:[...]} | None,
        plus: [verifier occurrences],
        replacesRefused: {refusalCause: 'plus'|'other'|None} | None,
        regenFailedAllAttempts: bool, regenExhausted: bool,
        nameForms: [...]}
    -> {state, reasons:[codes], notes:[codes], critical:[codes]}"""
    reasons, notes = [], []
    integ = rec.get("integrity") or {}
    if not integ.get("exists"):
        return _out("BLOCKED", ["integrity:missing_file"], notes, [])
    if not integ.get("hashOk"):
        return _out("BLOCKED", ["integrity:hash_mismatch"], notes, [])
    if not (integ.get("durationS") or 0) > 0.2:
        return _out("BLOCKED", ["integrity:no_duration"], notes, [])
    # automated findings (always computed, also reported for human-accepted files)
    ev = rec.get("evidence")
    defects, plus_phone, sf = [], [], False
    if ev:
        for f in ev.get("findings") or []:
            k, code = classify_finding(f, name_forms=set(rec.get("nameForms") or ()), text=rec.get("text"))
            if k == "defect":
                defects.append(code)
            elif k == "plus":
                plus_phone.append(f)
            elif k == "sound_form":
                sf = True
            elif k in ("cosmetic", "limitation", "name_ok"):
                notes.append(code)
            elif k == "evidence":
                reasons.append(code)
        if ev.get("status") == "AUTO_FAIL" and not defects:
            defects.append("defect:signal")
        if ev.get("status") not in ("AUTO_PASS", "AUTO_FAIL", "HUMAN_REVIEW_REQUIRED"):
            reasons.append("evidence:analysis_incomplete")
    crit = sorted({c for it in rec.get("items") or [] for c in critical_content(it, sf)})
    reports = [r for r in rec.get("reports") or [] if r.get("status", "open") == "open"]
    if sf and not any(c == "critical:sound_form" for c in crit):
        notes.append("limitation:sound_form_in_narration")
    pa = plus_assessment(rec.get("kind"), rec.get("plus") or [], plus_phone)
    plus_reason = None
    if pa and pa != "ok":
        if pa.startswith("defect:"):
            defects.append(pa)
        else:
            plus_reason = pa
    defects = sorted(set(defects))
    notes = sorted(set(notes))
    # an open problem report blocks the bytes, whatever accepted them before (a report never accepts anything)
    if reports:
        return _out("REGENERATION_REQUIRED", ["human:reported_problem"] + defects, notes, crit)
    # human decisions (played only)
    hum = rec.get("human") or {}
    disp = {slot: (hum.get(slot) or ("pending_listening", "")) for slot in ("owner", "reviewer")}
    uncertain = []
    accepted = [slot for slot, (d, _) in disp.items() if d == "heard_accepted"]
    for slot, (d, why) in disp.items():
        if d == "blocked":
            if "incertain" in (why or ""):
                uncertain.append(slot)
            elif slot == "reviewer" and "owner" in accepted:
                # 1.2.1 (fix check N3): the owner decides; a reviewer refusal of owner-accepted bytes goes back to her
                uncertain.append(slot)
            else:   # 1.2.0 (review M4): an owner refusal, or a reviewer refusal of bytes the owner did not accept, wins
                return _out("REGENERATION_REQUIRED", ["human:refused"] + defects, notes, crit, slot=slot)
    for slot, (d, why) in disp.items():
        if d == "heard_accepted":
            if uncertain:
                return _out("HUMAN_REVIEW_REQUIRED", ["human:slots_disagree"], notes + ["automated:" + x for x in defects],
                            crit, slot=slot)
            return _out("HUMAN_ACCEPTED", ["human:accepted"], notes + ["automated:" + x for x in defects], crit, slot=slot)
    if uncertain:
        reasons.append("human:uncertain")
    if rec.get("regenFailedAllAttempts") and defects:
        return _out("BLOCKED", ["regen:failed_all_attempts"] + defects, notes, crit)
    oga = valid_owner_record(rec.get("ownerGeneralApproval"))
    # 2.1 (review 09A2 B1): critical content (taught letter, sound, minimal pair, target word...) keeps any persistent
    # defect: the general approval covers critical content only when its evidence is clean
    if defects and oga and rec.get("regenExhausted") and not crit:
        # 2.0: a recognition disagreement that survived bounded regeneration, on an ordinary or a non-number / non-
        # « plus » sensitive word, is a classifier limitation or a benign variant UNLESS the independent transcriber also
        # flags THAT word (word-level corroboration: the word_* finding's expected word equals the phone finding's word)
        asr_words = set()
        for f in (ev or {}).get("findings") or []:
            if str(f.get("category", "")).startswith("word_"):
                for t in (str(f.get("expected") or "") + " " + str(f.get("observed") or "")).replace("’", "'").split():
                    t = t.strip(".,;:!?«»'").lower()
                    asr_words |= {t, t.split("'")[-1]}          # 2.1 (review minor): « l'arbre » also corroborates « arbre »
        # 2.2 (fix-check N1): the transcriber hearing an extra word / missing a word corroborates any phone insertion /
        # deletion in the file (an extra word has no « expected » word to match)
        cats = {str(f.get("category", "")) for f in (ev or {}).get("findings") or []}
        asr_extra, asr_missing = "word_extra" in cats, "word_missing" in cats
        names = {n.lower() for n in rec.get("nameForms") or ()}
        # 2.1: decided per finding; a code stays when ANY of its findings is not coverable
        unresolved = set()
        for f in (ev or {}).get("findings") or []:
            k, code = classify_finding(f, name_forms=set(rec.get("nameForms") or ()), text=rec.get("text"))
            if k != "defect":
                continue
            w = _word(f).replace("’", "'")
            ops = _ops(f)
            coverable = (code in UNCORROBORATED_RESOLVABLE and not (f.get("measurements") or {}).get("sensitive")
                         and not _rules(f) and w not in asr_words and w.split("'")[-1] not in asr_words
                         # 2.2 (fix-check N2): number / quantity words are NEVER covered (owner record: wrong numbers)
                         and not _is_number_word(w)
                         # 2.2 (fix-check N3): names never covered, glides included
                         and w.lower() not in names and w.split("'")[-1].lower() not in names
                         and not (asr_extra and any(o[0] == "ins" for o in ops))
                         and not (asr_missing and any(o[0] == "del" for o in ops)))
            if not coverable:
                unresolved.add(code)
        kept = [x for x in defects if x not in UNCORROBORATED_RESOLVABLE or x in unresolved]
        notes += ["owner_policy:resolved:" + x for x in defects if x not in kept]
        defects = kept
        if not defects:
            notes.append("owner_policy:persistent_uncorroborated_finding")
    if defects:
        if rec.get("regenExhausted"):
            return _out("HUMAN_REVIEW_REQUIRED", ["regen:exhausted"] + defects, notes, crit)
        return _out("REGENERATION_REQUIRED", defects, notes, crit)
    if not ev:
        reasons.append("evidence:missing")
    if plus_reason:
        reasons.append(plus_reason)
    rr = rec.get("replacesRefused")
    if rr and not (rr.get("refusalCause") == "plus" and pa == "ok"):
        reasons.append("replacement:refused_original")
    reasons += crit
    if reasons and oga:
        keep = []
        for r in sorted(set(reasons)):
            if r in POLICY_RESOLVABLE_REASONS and not (r == "critical:registry" and _phoneme_registry(rec)):
                continue
            # 2.2 (fix-check MAJOR-2): an isolated sound track has no automated analysis at all: never covered
            if r in ASSESSMENT_SOUND_CODES and r != "critical:human_track" and not _assessment_sound(rec):
                continue
            keep.append(r)
        if not keep:
            return _out("OWNER_POLICY_ACCEPTED", ["owner_policy:general_approval"],
                        notes + ["owner_policy:resolved:" + r for r in sorted(set(reasons))], crit)
        reasons = keep
    if reasons:
        return _out("HUMAN_REVIEW_REQUIRED", sorted(set(reasons)), notes, crit)
    if any(n.startswith("owner_policy:") for n in notes):
        return _out("OWNER_POLICY_ACCEPTED", ["owner_policy:general_approval"], notes, crit)
    return _out("AUTO_ACCEPTED", ["auto:no_consequential_finding"], notes, crit)


def _phoneme_registry(rec):
    return any(it.get("registry") == "phoneme" for it in rec.get("items") or [])


def _is_number_word(w):
    """2.2 (fix-check N4): number and quantity words, compounds (dix-sept, vingt-et-un) and ordinals (-ième) included."""
    w = (w or "").lower().replace("’", "'").split("'")[-1]
    parts = [p for p in w.split("-") if p and p != "et"]
    return bool(parts) and (w in NUMBER_WORDS or any(p in NUMBER_WORDS for p in parts)
                            or w.endswith(("ième", "ièmes")) or w.isdigit())


def valid_owner_record(oga):
    """2.1 (review 09A2 minor): only the exact owner decision record enables the general approval."""
    if not isinstance(oga, dict) or oga.get("id") != OWNER_RECORD_ID or not oga.get("file"):
        return None
    if oga.get("sha256") != OWNER_RECORD_SHA256:
        return None
    return oga


def _assessment_sound(rec, any_role=False):
    """A sound form / phoneme stand-in that the child must judge: a scored activity (not guided practice), a role that
    presents the stimulus (not the « Bravo » / « recommencer » feedback). Automation cannot judge these sounds.
    2.1 (review 09A2 M2): an isolated sound track (no transcription / phone analysis at all) in a scored activity is
    kept in every role."""
    for it in rec.get("items") or []:
        if it.get("activityKind") in SCORED_KINDS and (any_role or it.get("role") != "positive"):
            return True
    return not (rec.get("items") or [])


def _out(state, reasons, notes, crit, slot=None):
    assert state in STATES
    o = {"state": state, "reasons": reasons, "notes": sorted(set(notes)), "critical": crit}
    if slot:
        o["humanSlot"] = slot
    return o


def reasons_fr(codes):
    return [FR.get(c, c) for c in codes]


REGEN_BOUND = 3


def inherit_exhaustion(rstate):
    """2.0: the version CHOSEN by a lineage whose regeneration bound is spent (>= REGEN_BOUND recorded attempts) is itself
    regeneration-exhausted: another round is not owed; its remaining findings are judged under the exhausted rules.
    Never inherits failedAllAttempts (that flag is about the old bytes). Returns a new dict; never overwrites an entry."""
    out = dict(rstate)
    for orig_sha, st in rstate.items():
        ch = st.get("chosenSha256")
        att = [a.get("sha256") for a in st.get("attempts") or [] if isinstance(a, dict) and a.get("sha256")]
        # p09a2 TASK 3 correction rounds are recorded as [n, sha256, state] under "task3"
        att += [a[1] for a in (st.get("task3") or {}).get("attempts") or []
                if isinstance(a, (list, tuple)) and len(a) > 1 and isinstance(a[1], str) and HEX64.fullmatch(a[1])]
        # 2.1 (review minor): only a chosen sha that IS one of the lineage's recorded attempts
        if ch and ch != orig_sha and ch not in out and len(att) >= REGEN_BOUND and ch in att:
            out[ch] = {"exhausted": True, "inheritedFrom": orig_sha}
    return out
