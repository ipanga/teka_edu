"""Phase 08.3 risk classifier for French narration recordings (pure; stdlib only; no audio, no models).

Every audio item (one lesson slot ``mediaId@version`` or one bound regenerated version) gets EXACTLY ONE category:

    D  pedagogically critical sound: isolated phonemes, letter names, syllables, imitations / onomatopoeia, minimal
       pairs, scored sound / word identification, sound stand-ins. Always listened in full by a qualified listener.
    C  regenerated, superseded, rejected, ambiguous or acoustically uncertain. Always listened in full (or replaced).
    B  context-sensitive pronunciation: numbers, liaisons, « plus » with an acoustic PASS, recurring names, other
       lingref-sensitive words. Eligible for group acceptance sampling ONLY after owner + qualified reviewer approval.
    A  ordinary narration (no risky linguistic category; at most recogniser doubts or prosody / signal measurements).
       Eligible for group acceptance sampling ONLY after owner + qualified reviewer approval.

Precedence is D > C > B > A (the most constraining listening obligation wins). The full list of reasons is kept for every
item, including the reasons of the lower categories, so nothing is hidden by the precedence. The classifier never
reads audio and never decides acceptance: it only routes. A category is not a verdict on the recording.

Input: one ``facts`` dict per item (built by ``scripts/risk_population.py`` from the 08.1/08.2 evidence):

    kind                 "current" (referenced by a lesson edition) | "regen_bound" (bound 08.2 regenerated version)
                         | "adopted" (owner-accepted 08.2 test render adopted byte-identical as a new version, p083)
    superseded_by_adopted bool: an adopted owner-accepted version replaces this version in its lesson slot
    superseded_by_regen  bool: a bound regenerated version replaces this current version in its lesson slot
    regen_failed_all     bool: every regeneration attempt of this slot failed (never bound)
    registry_category    str|None   (sound registry category of the lesson media)
    registry_flags       list[str]  (e.g. listening_required, needs_sound_asset, tts_phoneme_standin)
    sound_sensitive      bool       (08.1 checker flag)
    objective            str        (activity objectiveId, e.g. LAN.PHON.GS.02)
    activity_kind        str        (listen_and_choose, sort_by_group, guided_practice, …)
    role                 str        (intro, prompt, help, positive, retry)
    qa_status            str|None   (AUTO_PASS, HUMAN_REVIEW_REQUIRED, AUTO_FAIL; regen: the candidate's QA status)
    findings             list of {category, severity, reason, subcats: [..], codes: [..]}
    plus                 None | {acoustic: PASS|FAIL|UNCERTAIN, owner_question: bool, liaison_context: bool}
    owner_current        None | accepter | correct | refuser | a_regenerer | a_corriger  (exact sha256 only)
    regen                None | {decision: AUTO_PASS|FOCUSED_REVIEW|FAIL, plus_verdicts: [..], intended_verified: bool|None}
"""

VERSION = "teka-risk-classifier/1.3.0 (p083, 2026-12-10)"
# 1.1.0 (independent review #2): MAJOR-1 every role of a scored LAN.PHON / LAN.LET / ART.SND activity and every
#        LAN.ARTIC clip is D; MINOR-1 conflicting automatic « plus » evidence (LR-PLUS phone_added / phone_substituted
#        finding while the verifier says PASS) is C.
# 1.2.0 (same day, before any definitive draw): one category per file (unify_shared_bytes): identical bytes used in a
#        D slot and in ordinary slots were in D-FULL and in an A/B frame at the same time (4 files, found on rebuild).
# 1.3.0 (independent review #4 MINOR-1, coordinator decision): « plus » all-PASS files are no longer sampled. The cause
#        is known: 17 pre-freeze owner refusals of the same form (v1 [ply] mid-sentence). B.plus_pass is kept as a
#        cause code and the file gets C.plus:known_cause (full listening, C-FULL); the B-PLUS group stays empty.

CATEGORY_ORDER = ("D", "C", "B", "A")
CATEGORY_LABEL = {
    "A": "low-risk ordinary narration",
    "B": "context-sensitive pronunciation (numbers, liaisons, names, « plus » PASS)",
    "C": "regenerated / superseded / rejected / ambiguous / acoustically uncertain",
    "D": "pedagogically critical sound",
}
FULL_LISTENING = ("C", "D")

D_REGISTRY = {"phoneme", "letter_name", "syllable", "onomatopoeia", "minimal_pair", "vocabulary"}
D_FLAGS = {"listening_required", "needs_sound_asset", "tts_phoneme_standin", "tts_real_sound_standin"}
D_FINDINGS = {"imitation", "soft_word", "phoneme_slot"}
D_FORM_CODES = {"LR-ONOMATOPOEIA": "onomatopoeia", "LR-SYLLABLE-ORAL": "oral_syllable"}
D_SENSITIVE_CODES = {"LR-LETTER-NAME"}
# scored sound identification: the child's scored answer depends on hearing a sound, a letter name or a phoneme
SOUND_ID_OBJECTIVES = ("LAN.PHON.", "LAN.LET.", "ART.SND.")
SCORED_KINDS = {"listen_and_choose", "sort_by_group", "order_sequence"}
ARTIC_OBJECTIVES = ("LAN.ARTIC.",)          # articulation: model syllables / minimal pairs, any activity kind

OWNER_NEGATIVE = {"refuser", "a_regenerer", "a_corriger"}
OWNER_POSITIVE = {"accepter", "correct"}

B_UNRELIABLE = {"number": "B.number", "liaison_obligatory": "B.liaison_obligatory",
                "liaison_normative": "B.liaison_normative", "liaison_forbidden": "B.liaison_forbidden"}
RECOGNISER = {"phone_substituted", "phone_missing", "phone_added", "word_substituted", "word_missing", "word_extra",
              "word_repeated", "glide"}
SIGNAL = {"pause_missing", "rate", "click", "loudness"}

# sampling groups (A and B only), in precedence order; an item belongs to the first group whose reason it carries
B_GROUPS = (
    ("B-PLUS", ("B.plus_pass",), "« plus » with every occurrence acoustically PASS (verifier p082)"),
    ("B-NUM", ("B.number",), "numbers / ordinals (one rule family: number words + final consonants)"),
    ("B-LIA-OBL", ("B.liaison_obligatory", "B.liaison_normative"), "obligatory / normative liaison requested"),
    ("B-LIA-FORB", ("B.liaison_forbidden",), "forbidden liaison (no consonant requested)"),
    ("B-LIA-MIS", ("B.liaison_mismatch",), "phone mismatch reported at a liaison junction"),
    ("B-NAME", ("B.name",), "recurring character names (Oka, Sara, Nino, Malia, Moïse…), no phone gap"),
    ("B-SENS", ("B.sensitive_word",), "other lingref-sensitive words (h initial, homographs, elision, foreign…)"),
)
A_GROUPS = (
    ("A-RECOG", ("A.recogniser_doubt",), "ordinary narration with recogniser doubts only (phone / word / glide)"),
    ("A-SIGNAL", ("A.prosody_signal",), "ordinary narration with prosody / signal measurements only"),
    ("A-CLEAN", ("A.auto_pass", "A.no_finding"), "ordinary narration, AUTO_PASS or no review finding"),
)
GROUP_LABEL = {g: lab for g, _, lab in B_GROUPS + A_GROUPS}


def _codes(f):
    return [c for c in (f.get("codes") or []) if c]


def reasons_of(facts):
    """All routing reasons of one item (sorted by category, then text). Pure and deterministic."""
    r = set()
    fnd = facts.get("findings") or []
    reg = facts.get("registry_category")
    flags = set(facts.get("registry_flags") or [])
    # ---- D signals
    if reg in D_REGISTRY:
        r.add("D.registry:" + reg)
    for fl in sorted(flags & D_FLAGS):
        r.add("D.flag:" + fl)
    if facts.get("sound_sensitive"):
        r.add("D.sound_sensitive")
    for f in fnd:
        cat = f.get("category")
        if cat in D_FINDINGS:
            r.add("D.finding:" + cat)
        if cat == "unreliable_category" and "letter_name" in (f.get("subcats") or []):
            r.add("D.letter_name")
        for c in _codes(f):
            if cat == "human_form" and c in D_FORM_CODES:
                r.add("D.form:" + D_FORM_CODES[c])
            if c in D_SENSITIVE_CODES:
                r.add("D.sensitive_word:" + c)
    obj = facts.get("objective") or ""
    if obj.startswith(SOUND_ID_OBJECTIVES) and facts.get("activity_kind") in SCORED_KINDS:
        r.add("D.scored_sound_id:" + obj.rsplit(".", 2)[0] + ":" + (facts.get("role") or "?"))
    if obj.startswith(ARTIC_OBJECTIVES):
        r.add("D.articulation:" + (facts.get("role") or "?"))
    # ---- C signals
    if facts.get("kind") == "regen_bound":
        r.add("C.regenerated")
        rg = facts.get("regen") or {}
        if rg.get("decision") and rg.get("decision") != "AUTO_PASS":
            r.add("C.regen_decision:" + rg["decision"])
        if rg.get("intended_verified") is False:
            r.add("C.regen_request_not_verified")
    if facts.get("superseded_by_regen"):
        r.add("C.superseded_by_regen")
    if facts.get("superseded_by_adopted"):
        r.add("C.superseded_by_adopted")
    if facts.get("kind") == "adopted":
        r.add("C.adopted_owner_accepted_render")
    if facts.get("regen_failed_all"):
        r.add("C.regen_failed_all_attempts")
    oc = facts.get("owner_current")
    if oc in OWNER_NEGATIVE:
        r.add("C.owner:" + oc)
    if facts.get("qa_status") == "AUTO_FAIL":
        r.add("C.qa:AUTO_FAIL")
    pl = facts.get("plus") or None
    for f in fnd:
        if f.get("severity") == "critical":
            r.add("C.critical:" + f.get("category", "?"))
        if f.get("category") == "human_form" and "écart phonémique" in (f.get("reason") or ""):
            r.add("C.name_phone_gap")
    if pl:
        if pl.get("acoustic") in ("FAIL", "UNCERTAIN"):
            r.add("C.plus:" + pl["acoustic"])
        if pl.get("owner_question"):
            r.add("C.plus:owner_question")
        if pl.get("liaison_context"):
            r.add("C.plus:liaison_context")
    # ---- B signals
    for f in fnd:
        cat = f.get("category")
        subs = f.get("subcats") or []
        if cat == "unreliable_category":
            for s in subs:
                if s in B_UNRELIABLE:
                    r.add(B_UNRELIABLE[s])
                if s == "plus" and pl and pl.get("acoustic") == "PASS" and not pl.get("liaison_context"):
                    r.add("B.plus_pass")
                if s == "plus" and not pl:
                    r.add("C.plus:not_verified")
        if cat == "human_form":
            if "LR-PROPER-NAME" in _codes(f):
                r.add("B.name")
        if cat == "liaison":
            r.add("B.liaison_mismatch")
        if cat == "human_form":
            continue
        for c in _codes(f):
            if not c.startswith("LR-") or c in D_SENSITIVE_CODES or c in D_FORM_CODES or c == "LR-PROPER-NAME":
                continue
            if c.startswith("LR-NUM"):
                r.add("B.number")
            elif c.startswith("LR-LIAISON-OBL"):
                r.add("B.liaison_obligatory")
            elif c.startswith("LR-LIAISON-FORB"):
                r.add("B.liaison_forbidden")
            elif c.startswith("LR-LIAISON-NORM"):
                r.add("B.liaison_normative")
            elif c.startswith("LR-PLUS"):
                if not pl:
                    r.add("C.plus:not_verified")
                elif cat in ("phone_added", "phone_substituted") and pl.get("acoustic") == "PASS":
                    r.add("C.plus:conflicting_evidence")
            else:
                r.add("B.sensitive_word")
    if pl and pl.get("acoustic") == "PASS" and not pl.get("liaison_context") and not pl.get("owner_question"):
        r.add("B.plus_pass")
    # ---- A signals
    cats = {f.get("category") for f in fnd if f.get("severity") in ("review", "human", "critical")}
    if cats & RECOGNISER:
        r.add("A.recogniser_doubt")
    if cats & SIGNAL:
        r.add("A.prosody_signal")
    if facts.get("qa_status") == "AUTO_PASS":
        r.add("A.auto_pass")
    if not fnd:
        r.add("A.no_finding")
    if "B.plus_pass" in r:
        r.add("C.plus:known_cause")   # 1.3.0: known « plus » cause, 17 pre-freeze owner refusals of the same form
    if oc in OWNER_POSITIVE:
        r.add("info.owner:" + oc)
    return sorted(r, key=lambda x: ("DCBAi".index(x[0]), x))


def category_of(reasons):
    for c in CATEGORY_ORDER:
        if any(x.startswith(c + ".") for x in reasons):
            return c
    return "A"   # an item with no routing reason at all is ordinary narration (A.no_finding normally covers it)


def group_of(category, reasons):
    """Sampling group for A/B items; C and D items return their category (listened in full, never sampled)."""
    if category in FULL_LISTENING:
        return category + "-FULL"
    table = B_GROUPS if category == "B" else A_GROUPS
    rs = set(reasons)
    for g, keys, _ in table:
        if any(k in rs for k in keys):
            return g
    return table[-1][0]


def classify(facts):
    reasons = reasons_of(facts)
    cat = category_of(reasons)
    return {"category": cat, "group": group_of(cat, reasons), "reasons": reasons, "classifier": VERSION}


def unify_shared_bytes(items):
    """1.2.0: one category per file. The same bytes (sha256) can serve several slots (a generic « Bravo ! » used in an
    articulation activity and in an ordinary one). Every slot of a file takes the highest category among its slots, so
    a file that must be listened in full (C/D) is never also put in an A/B sampling frame. Adds the reason
    ``<cat>.same_bytes_as:<key>``. Mutates and returns the number of items raised."""
    order = {"D": 0, "C": 1, "B": 2, "A": 3}
    by = {}
    for it in items:
        by.setdefault(it["sha256"], []).append(it)
    raised = 0
    for its in by.values():
        top = min(its, key=lambda i: (order[i["category"]], i["key"]))
        for it in its:
            if order[it["category"]] > order[top["category"]]:
                it["category"], it["group"] = top["category"], top["group"]
                it["reasons"] = ["%s.same_bytes_as:%s" % (top["category"], top["key"])] + it["reasons"]
                raised += 1
    return raised
