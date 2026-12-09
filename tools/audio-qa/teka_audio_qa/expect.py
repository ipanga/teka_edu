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

BACKEND = "planner"  # <- switch to "lingref" when teka_audio.lingref is merged (one-line change)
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


def from_lingref(ref):
    """lingref JSON -> normalised expectation (field names per the linguistic stream contract; adapt here only)."""
    words = [{"display": w.get("display", w.get("text")), "spoken": w.get("spoken", w.get("text")),
              "variants": [strip_marks(v).replace(" ", "") for v in w.get("ipaVariants", w.get("variants", []))],
              "rule": ",".join(w.get("rules", [])) or None, "imitation": False, "chunk": 0} for w in ref["words"]]
    pauses = [{"afterWord": p.get("afterWord"), "kind": p.get("kind"), "ms": p.get("ms"),
               "required": bool(p.get("required")), "reason": p.get("reason")} for p in ref.get("pauses", [])]
    exp = {"schema": SCHEMA, "backend": "lingref", "grade": ref.get("grade"), "displayText": ref.get("text"),
           "spokenText": " ".join(w["spoken"] for w in words), "words": words, "pauses": pauses,
           "slots": ref.get("slots", []), "ruleHits": ref.get("ruleHits", []),
           "versions": {"rulesVersion": ref.get("ruleVersion"), "lingrefFingerprint": ref.get("fingerprint")}}
    exp["fingerprint"] = fingerprint(exp)
    exp["ruleVersion"] = ref.get("ruleVersion")
    return exp


def expect(text, grade, planner=None, versions=None):
    """The single interface. planner: a teka_audio Planner (container side) for the adapter backend."""
    if BACKEND == "lingref":
        from teka_audio import lingref  # noqa: available once the linguistic stream lands
        return from_lingref(lingref.expect(text, grade))
    from teka_audio.markup import auto_markup
    plan = planner.build_markup("qa", auto_markup(text), grade)
    plan.setdefault("displayText", text)
    return from_plan(plan, versions, grade)
