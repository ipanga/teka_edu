"""TEKA French Speech Engine: per-occurrence state model and verifier interface (Phase 08.2).

Layers (docs/v2-phase08.2/FRENCH-SPEECH-ARCHITECTURE.md): original text -> normalized spoken text -> grammatical /
semantic context -> expected phoneme sequence -> prosody / pause instructions -> voice parameters -> generated audio ->
independent acoustic verification (verifier stream) -> human review -> production approval.
The displayed lesson text never changes.

States of one pronunciation occurrence (e.g. one « plus » of one media file), in order:

  expectation_established     context class + policy form + source recorded (plusctx / rules / policy file)
  intended_phonemes_verified  the plan requests the expected phonemes AND the exact phoneme ids fed to the model encode
                              them (phonctl: ids asserted equal to an independent encoding; no discarded decision)
  audio_generated             bytes exist (sha256), provenance complete, id spans + alignment recorded
  acoustic_pass | acoustic_uncertain | acoustic_fail
                              set ONLY by the independent verifier (claude/v2-p082-verifier), from the audio
  human_review_done           a listening decision exists for that exact sha256 (ledger); set only from an owner export
  production_approved         owner approval for release; never set by an agent

Rules enforced here: no state can be skipped; acoustic_* can only follow audio_generated; human_review_done can only
follow an acoustic state; production_approved only follows human_review_done with decision « accepter » on the same
sha256. A state change on different bytes starts again at audio_generated (nothing transfers between files).
"""

ORDER = ["expectation_established", "intended_phonemes_verified", "audio_generated", "acoustic", "human_review_done",
         "production_approved"]
ACOUSTIC = {"acoustic_pass", "acoustic_uncertain", "acoustic_fail"}
SETTERS = {"expectation_established": "speech", "intended_phonemes_verified": "speech", "audio_generated": "speech",
           "acoustic": "verifier", "human_review_done": "owner-export-import", "production_approved": "owner"}

VERIFIER_INTERFACE = {
    "schema": "teka-v2-speech-verifier-io/1",
    "request (speech -> verifier)": {
        "sha256": "audio bytes (WAV PCM 16-bit mono 22,050 Hz)",
        "occurrences": [{"word": "plus", "offset": "char offset in the displayed text", "contextClass": "plusctx class",
                         "expectedForm": "policy form (ply|plys|plyz)", "requestedPhonemes": "string fed to the voice",
                         "idSpan": "[first, last] index in the segment ids", "timeMsApprox": "[start, end] from piper "
                         "per-id sample counts (alignment), file time", "labelUncertain": "bool + reasons"}]},
    "response (verifier -> speech)": {
        "sha256": "same bytes", "occurrence": "offset",
        "state": "acoustic_pass | acoustic_uncertain | acoustic_fail",
        "measured": "free-form evidence (frication ms, voicing, model scores)", "verifierVersion": "string"},
}


class StateError(ValueError):
    pass


def _rank(state):
    return ORDER.index("acoustic") if state in ACOUSTIC else ORDER.index(state)


def advance(record, new_state, actor, sha256=None, decision=None):
    """Return a new record (dict) with new_state appended. Refuses skips, wrong actors and transfers between files."""
    hist = list(record.get("history", []))
    cur = hist[-1]["state"] if hist else None
    want = _rank(new_state)
    have = -1 if cur is None else _rank(cur)
    expected_actor = SETTERS["acoustic" if new_state in ACOUSTIC else new_state]
    if actor != expected_actor:
        raise StateError("%s can only be set by %s, not %s" % (new_state, expected_actor, actor))
    if want != have + 1 and not (new_state in ACOUSTIC and cur in ACOUSTIC):
        raise StateError("cannot go from %s to %s" % (cur, new_state))
    if want >= ORDER.index("audio_generated"):
        if not sha256:
            raise StateError("%s needs the sha256 of the bytes" % new_state)
        if record.get("sha256") and record["sha256"] != sha256 and new_state != "audio_generated":
            raise StateError("state of %s cannot be set from other bytes %s" % (record["sha256"], sha256))
    if new_state == "production_approved" and record.get("decision") != "accepter":
        raise StateError("production approval needs an owner « accepter » on these exact bytes")
    out = dict(record)
    if new_state == "audio_generated":
        out["sha256"] = sha256
    if new_state == "human_review_done":
        out["decision"] = decision
    step = {"state": new_state, "actor": actor, "sha256": sha256}
    if new_state == "human_review_done":
        step["decision"] = decision
    hist.append(step)
    out["history"] = hist
    return out


# ---- role entry points (fresh review 2026-12-10, item 5) -------------------------------------------------------
# Tools call the entry point of their own role; the actor is fixed by the function, never passed by the caller.
# speech stream (render manifest):      speech_expectation / speech_intended_verified / speech_generated
# verifier output (plus-decisions):     verifier_acoustic
# owner export import (ledger):         owner_review_import
# production approval has no entry point here: it is a human gate, never set by a tool.

def speech_expectation(record):
    return advance(record, "expectation_established", "speech")


def speech_intended_verified(record):
    return advance(record, "intended_phonemes_verified", "speech")


def speech_generated(record, sha256):
    return advance(record, "audio_generated", "speech", sha256)


VERDICT_STATE = {"PASS": "acoustic_pass", "UNCERTAIN": "acoustic_uncertain", "FAIL": "acoustic_fail"}


def verifier_acoustic(record, verdict, sha256):
    """verdict = the verifier's PASS / UNCERTAIN / FAIL for this occurrence of these bytes."""
    if verdict not in VERDICT_STATE:
        raise StateError("unknown verifier verdict %r" % verdict)
    return advance(record, VERDICT_STATE[verdict], "verifier", sha256)


def owner_review_import(record, sha256, decision):
    return advance(record, "human_review_done", "owner-export-import", sha256, decision)


def replay(history):
    """Re-validate a stored state history step by step (refuses a tampered / skipped / wrong-actor history)."""
    rec = {}
    for h in history:
        rec = advance(rec, h["state"], h["actor"], h.get("sha256"), h.get("decision"))
    return rec


def current(record):
    return record["history"][-1]["state"] if record.get("history") else None


# ---- p083: reuse of an approved file (bytes AND applicable context) ---------------------------------------------
# Owner rule (08.3): approved audio is reused only when the BYTES and the applicable CONTEXT are unchanged. The context
# of a use is (displayed text, role, synthesis request). The request is the planner output for that text under the
# current pronunciation policy (speech phonemes + pause plan): when the policy version moved but the request for this
# text did not change, the approval still describes this use; when the request changed, it does not.
REUSE_CONTEXT_KEYS = ("text", "role", "requestSha256")


def request_sha256(segments):
    """Digest of a synthesis request: [(type, phonemes, ms, soundId)] of every plan segment, in order."""
    import hashlib
    import json
    body = [[s.get("type"), s.get("phonemes"), s.get("ms"), s.get("soundId")] for s in segments]
    return hashlib.sha256(json.dumps(body, ensure_ascii=False).encode("utf-8")).hexdigest()


def reuse_check(approved, use):
    """approved: {"sha256", "decision", "text", "role", "requestSha256", "policyVersion"} (the context in which the owner
    accepted the file); use: same keys for the new use. Returns (ok, reasons). ok only when the decision is « accepter »,
    the bytes are the same and every context key is equal."""
    reasons = []
    if approved.get("decision") != "accepter":
        reasons.append("no owner « accepter » for these bytes")
    if not approved.get("sha256") or approved.get("sha256") != use.get("sha256"):
        reasons.append("different bytes")
    for k in REUSE_CONTEXT_KEYS:
        if approved.get(k) is None or use.get(k) is None:
            reasons.append("context %s unknown" % k)
        elif approved[k] != use[k]:
            reasons.append("context %s changed" % k)
    note = None
    if approved.get("policyVersion") != use.get("policyVersion") and not reasons:
        note = "policy version %s -> %s with an identical request for this text" % (approved.get("policyVersion"),
                                                                                   use.get("policyVersion"))
    return (not reasons), reasons + ([note] if note else [])


def require_reusable(approved, use):
    ok, why = reuse_check(approved, use)
    if not ok:
        raise StateError("approval not reusable: %s" % "; ".join(why))
    return why
