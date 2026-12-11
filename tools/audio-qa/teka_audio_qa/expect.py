"""Expected pronunciation behind ONE interface: expect(text, grade) -> JSON (schema teka-audio-qa-expect/1).

Backends:
  * "planner"  (ADAPTER, default until lingref lands): the existing teka_audio narration planner (auto markup -> plan),
               i.e. exactly the phonemes the pipeline requests from the voice under the current rules, as a SINGLE
               variant per word. Needs espeak-ng (Piper's espeakbridge): runs inside the toolbox container
               (scripts/run-toolbox.sh ... python -I /qa/scripts/expect_batch.py).
  * "lingref"  teka_audio.lingref.expect(text, grade) from the parallel linguistic stream (claude/v2-p08-linguistic),
               multi-variant + liaison/elision decisions + pause requirements. Switch = BACKEND below (one line).
The output is normalised to the same JSON either way, so compare.py never knows which backend produced it.
"""
from hashlib import sha256
import json

BACKEND = "lingref"  # "planner" = the pre-lingref single-variant adapter (one-line switch)
SCHEMA = "teka-audio-qa-expect/1"
REQUIRED_PAUSES = {"sentence", "colon", "semicolon", "quote", "enumeration", "counting", "ellipsis", "explicit"}
MARKS = "ˈˌ-ː"


def strip_marks(ph):
    return "".join(c for c in ph if c not in MARKS and c not in ".,!?;:")


def fingerprint(exp):
    core = {"words": [[w["spoken"], w["variants"]] for w in exp["words"]],
            "pauses": [[p["afterWord"], p["kind"], p["required"]] for p in exp["pauses"]],
            "slots": exp["slots"], "versions": exp["versions"]}
    return sha256(json.dumps(core, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def from_plan(plan, versions, grade):
    """Narration plan (teka-v2-narration-plan/1) -> normalised expectation."""
    words, pauses, slots, liaisons = [], [], [], []
    for seg in plan["segments"]:
        if seg["type"] == "speech":
            for w in seg["words"]:
                ipa = strip_marks(w["final"]).replace(" ", "")
                words.append({"display": w["display"], "spoken": w["spoken"], "variants": [ipa], "rule": w.get("rule"),
                              "imitation": bool(w.get("imitation")), "chunk": len(pauses) + len(slots)})
        elif seg["type"] == "pause":
            pauses.append({"afterWord": len(words) - 1, "kind": seg["kind"], "ms": seg["ms"],
                           "required": seg["kind"] in REQUIRED_PAUSES, "reason": seg.get("reason")})
        elif seg["type"] == "recording_slot":
            slots.append({"afterWord": len(words) - 1, "soundId": seg["soundId"], "nature": seg.get("nature")})
    for r in plan.get("rulesApplied", []):
        if "LIAISON" in r["rule"] or "ELISION" in r["rule"] or r["rule"].startswith("PLUS") or r["rule"].startswith("NUM"):
            liaisons.append({"rule": r["rule"], "word": r["word"], "final": strip_marks(r["final"]),
                             "espeak": strip_marks(r.get("espeak") or ""), "sources": r.get("sources", [])})
    exp = {"schema": SCHEMA, "backend": "planner-adapter", "grade": grade, "displayText": plan.get("displayText"),
           "spokenText": plan.get("spokenText"), "words": words, "pauses": pauses, "slots": slots,
           "ruleHits": liaisons, "variantsNote": "single variant per word (planner request); lingref adds alternatives",
           "versions": {k: versions.get(k) for k in ("lexiconVersion", "rulesVersion", "rulesSha256", "lexiconSha256",
                                                    "pausesSha256")}}
    exp["fingerprint"] = fingerprint(exp)
    exp["ruleVersion"] = versions.get("rulesVersion")
    return exp


# Preposed adjectives whose [ʁ] liaison is current usage (« premier‿enfant »); any other -er word is a verb form.
ER_LIAISON_OK = {"premier", "dernier", "léger", "entier", "fier"}


def _er_verb(w):
    s = (w.get("surface") or w.get("spoken") or "").lower().replace("’", "'").split("'")[-1]
    s = "".join(c for c in s if c.isalpha())
    return len(s) > 3 and s.endswith("er") and s not in ER_LIAISON_OK


def _lr_variants(w):
    """lingref word -> IPA strings: each acceptable variant, with the liaison consonant appended when the liaison
    after the word is obligatory (always) or optional (both forms); forbidden/none: never appended.
    Phase 08.2 review M1: an optional [ʁ] after an -er verb form (« avancer un », « chercher une ») is never appended,
    whatever lingref rule tagged it (LR-LIAISON-OPTIONAL-INFINITIVE or LR-LIAISON-UNCLASSIFIED): the liaison is not
    used in child narration, so an inserted [ʁ] must surface as a finding instead of matching an accepted variant."""
    out = []
    cons = w.get("liaison_consonant")
    vs = [list(v) for v in (w.get("variants") or [w.get("requested") or []])]
    if cons == "ʁ" and w.get("liaison_after") == "optional" and _er_verb(w):
        cons = None
        # lingref itself lists the liaison form among its variants (LR-LIAISON-UNCLASSIFIED: « avancer » [avɑ̃se] and
        # [avɑ̃seʁ]): drop every variant that is another variant + [ʁ]
        plain = {"".join(v) for v in vs}
        vs = [v for v in vs if not (v and v[-1] == "ʁ" and "".join(v[:-1]) in plain)] or vs
    for v in vs:
        base = "".join(v)
        forms = [base]
        if cons and not base.endswith(cons):
            if w.get("liaison_after") == "obligatory":
                forms = [base + cons]
            elif w.get("liaison_after") == "optional":
                forms = [base, base + cons]
        for f in forms:
            if f not in out:
                out.append(f)
    return out or [""]


def from_lingref(ref):
    """teka-v2-lingref-expectation/1 -> normalised expectation (adapt field names here only)."""
    words, slots = [], []
    for w in ref["words"]:
        if w.get("slot"):
            sl = w["slot"]
            slots.append({"afterWord": len(words) - 1, "soundId": sl.get("soundId") if isinstance(sl, dict) else sl,
                          "nature": w.get("kind"), "detail": sl})
            continue
        words.append({"display": w.get("surface"), "spoken": w.get("spoken") or w.get("surface"),
                      "variants": _lr_variants(w), "rule": ",".join(w.get("rule_hits") or []) or None,
                      "imitation": bool(w.get("imitation")), "humanReview": bool(w.get("human_review")),
                      "liaisonAfter": w.get("liaison_after"), "requestOk": w.get("request_ok", True),
                      "requested": "".join(w.get("requested") or []), "lrIndex": w.get("index")})
    remap = {w["lrIndex"]: k for k, w in enumerate(words)}

    def kept(i):  # a pause after a slot belongs to the last spoken word before it
        while i is not None and i >= 0 and i not in remap:
            i -= 1
        return remap.get(i, -1) if i is not None else -1
    pauses = [{"afterWord": kept(p.get("after_word_index")), "kind": p.get("kind"),
               "ms": p.get("planned_ms"), "required": bool(p.get("required")), "reason": p.get("rule_id")}
              for p in ref.get("pauses", [])]
    hits = []
    for h in ref.get("rule_hits", []):
        if isinstance(h, dict):
            hits.append({"rule": h.get("rule_id") or h.get("rule"), "word": h.get("surface") or h.get("word") or "",
                         "final": "", "sources": [h.get("source_url")] if h.get("source_url") else []})
    exp = {"schema": SCHEMA, "backend": "lingref", "grade": ref.get("grade"), "displayText": ref.get("text"),
           "spokenText": " ".join(w["spoken"] for w in words), "words": words, "pauses": pauses, "slots": slots,
           "ruleHits": hits, "humanReview": ref.get("humanReview", []), "conflicts": ref.get("conflicts", []),
           "versions": ref.get("versions", {})}
    exp["lingrefFingerprint"] = ref.get("fingerprint")
    exp["fingerprint"] = fingerprint(exp)
    v = ref.get("versions", {})
    exp["ruleVersion"] = v.get("lingrefRules") or v.get("rulesVersion")
    return exp


def expect(text, grade, planner=None, versions=None, markup=None):
    """The single interface. planner: a teka_audio Planner (container side) for the adapter backend.
    markup (09-A.1, optional): the narration markup the file was actually requested with (e.g. an {ipa:…|word} request
    fix); lingref then compares ITS expected variants with that request. None = the text (auto markup), as before."""
    if BACKEND == "lingref":
        from teka_audio import lingref
        ctx = {"planner": planner} if planner is not None else None
        if markup is not None:
            ctx = dict(ctx or {}, markup=markup)
        return from_lingref(lingref.expect(text, grade, ctx))
    from teka_audio.markup import auto_markup
    plan = planner.build_markup("qa", auto_markup(text), grade)
    plan.setdefault("displayText", text)
    return from_plan(plan, versions, grade)
