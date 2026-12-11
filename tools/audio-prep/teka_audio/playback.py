"""THE single definition of « played » for a human listening decision row (Phase 09-A, reviews #8 and #9). Stdlib only.

Every consumer uses this module (one definition, never re-implemented):
  tools/audio-qa/teka_audio_qa/sample_eval.py (evaluator, adjudication, ledger), tools/audio-qa/scripts/pilot_manifest_09a.py,
  scripts/v2/release-candidate/reconcile_candidate.py and build_audio_status.py, tools/audio-prep/teka_audio/namerefs.py.
It lives in tools/audio-prep because that is the only tree mounted in the audio-prep container; the host consumers load it
by path.

Rules
- 09-A page rows (any of coverage / listenedToEnd / lastFullPlayEndedAt present): played only when the row is internally
  consistent AND carries a full play bound to the decision: lastFullPlayEndedAt (<= the decision time) with
  lastFullPlayCoverage >= 0.95, plays >= 1. A row flagged burstFlag is NOT counted: it goes to a human (« burst_flag »).
- Earlier exports (08 / 08.2 / 08.3, ledger): plays + passagePlays > 0 (those pages recorded no coverage).
- No evidence field: not played (fail-closed).
- Inconsistent rows are never counted: coverage without plays, coverage outside [0, 1], listenedS not matching coverage,
  first play after the decision, full play after the decision, timestamps in the future or after the export time,
  roleSlot contradicting decidedBy.role.
- Role attribution: role_slot() maps « owner » -> owner and « francophone » -> reviewer. Consumers never pool the two.
The browser page is client-side code: an export can be edited by hand. These checks catch inconsistent rows; they cannot
prove a consistent row was produced by a person listening. That limit is documented (docs/v2-phase09a/PILOT-LISTENING.md).
"""
from datetime import datetime, timedelta, timezone

COVERAGE_MIN = 0.95
CLOCK_SKEW = timedelta(minutes=5)
ROLE_SLOTS = {"owner": "owner", "francophone": "reviewer"}
NINE_A_KEYS = ("coverage", "listenedToEnd", "lastFullPlayEndedAt", "lastFullPlayCoverage")
# review #12 NEW-2: fields only the 09-A page writes; their presence marks a 09-A row even when coverage keys are stripped
NINE_A_MARKERS = NINE_A_KEYS + ("burstFlag", "roleSlot", "firstPlayAt", "decisionGapMs")
SCHEMA_09A = "teka-v2-listening-09a-decisions/1"
LEGACY_EXPORT_SCHEMAS = ("teka-v2-listening-08-decisions/1", "teka-v2-listening-082-decisions/1",
                         "teka-v2-listening-083-decisions/1")
LEDGER = "ledger"


def role_slot(role):
    return ROLE_SLOTS.get(role or "")


def _ts(v):
    if not v or not isinstance(v, str):
        return None
    try:
        t = datetime.fromisoformat(v.replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return None
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def is_09a(row):
    return any(row.get(k) is not None for k in NINE_A_MARKERS)


def rule_for(row, schema=None):
    """Review #12 NEW-2: the rule is chosen by the EXPORT SCHEMA when it is known; by the row's fields only otherwise."""
    if schema == SCHEMA_09A:
        return "09a"
    if schema in LEGACY_EXPORT_SCHEMAS or schema == LEDGER:
        return "legacy"
    return "09a" if is_09a(row) else "legacy"


TS_FIELDS = ("updatedAt", "at", "firstPlayAt", "lastFullPlayEndedAt")
NUM_FIELDS = ("plays", "passagePlays", "coverage", "listenedS", "duration", "lastFullPlayCoverage", "decisionGapMs")
BOOL_FIELDS = ("listenedToEnd", "imported", "stampedAtDecision")


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and v not in (float("inf"), float("-inf"))


def type_problems(row, exported_at=None):
    """Review #14 N5: strict types, so a hand-edited row fails closed instead of passing or crashing. Present
    timestamps must be ISO 8601; present numbers must be real numbers (not strings, not booleans, finite); present
    booleans must be real booleans."""
    out = []
    for k in TS_FIELDS:
        if row.get(k) is not None and _ts(row.get(k)) is None:
            out.append("bad_timestamp:" + k)
    if exported_at is not None and _ts(exported_at) is None:
        out.append("bad_timestamp:exportedAt")
    for k in NUM_FIELDS:
        if row.get(k) is not None and not _num(row.get(k)):
            out.append("bad_number:" + k)
    for k in BOOL_FIELDS:
        if row.get(k) is not None and not isinstance(row.get(k), bool):
            out.append("bad_boolean:" + k)
    if row.get("decidedBy") is not None and not isinstance(row.get("decidedBy"), dict):
        out.append("bad_object:decidedBy")
    return out


def problems(row, exported_at=None, now=None, schema=None):
    """List of consistency problems of one decision row (empty = consistent)."""
    now = now or datetime.now(timezone.utc)
    out = type_problems(row, exported_at)
    if out:                                          # never compute on badly typed values
        return out
    rule = rule_for(row, schema)
    if rule == "legacy" and schema in LEGACY_EXPORT_SCHEMAS + (LEDGER,) and is_09a(row):
        out.append("09a_fields_in_legacy_export")
    if not (row.get("updatedAt") or row.get("at")) and (rule == "09a" or schema in LEGACY_EXPORT_SCHEMAS):
        out.append("no_decision_time")
    at = _ts(row.get("updatedAt") or row.get("at"))
    exp = _ts(exported_at)
    for name in ("updatedAt", "at", "firstPlayAt", "lastFullPlayEndedAt"):
        t = _ts(row.get(name))
        if t and t > now + CLOCK_SKEW:
            out.append("future_timestamp:" + name)
        if t and exp and t > exp + CLOCK_SKEW:
            out.append("after_export:" + name)
    if rule != "09a":
        return out
    plays = int(row.get("plays") or 0)
    if plays < 1:
        out.append("no_plays")
    cov = row.get("coverage")
    if cov is not None and not (0 <= float(cov) <= 1):
        out.append("coverage_out_of_range")
    if (float(cov or 0) > 0 or row.get("listenedToEnd") or row.get("lastFullPlayEndedAt")) and plays < 1:
        out.append("coverage_without_plays")
    dur, ls = row.get("duration"), row.get("listenedS")
    if cov is not None and dur and ls is not None and abs(float(ls) / float(dur) - float(cov)) > 0.02 and float(cov) < 1:
        out.append("listenedS_inconsistent_with_coverage")
    if dur and ls is not None and float(ls) > float(dur) * 1.02 + 0.05:
        out.append("listenedS_exceeds_duration")
    fp, lf = _ts(row.get("firstPlayAt")), _ts(row.get("lastFullPlayEndedAt"))
    if at and fp and fp > at:
        out.append("decision_before_first_play")
    if at and lf and lf > at:
        out.append("full_play_after_decision")
    if fp and lf and fp > lf:
        out.append("full_play_before_first_play")
    rs, by = row.get("roleSlot"), (row.get("decidedBy") or {}).get("role")
    if rs is not None and by is not None and rs != role_slot(by):
        out.append("roleSlot_conflicts_with_decidedBy.role")
    return out


def played(row, exported_at=None, now=None, schema=None):
    """(played: bool, why: str, evidence: dict) for one decision row. ``schema``: the export's schema (pass it whenever
    it is known; the rule is then chosen by it, never by the row's own fields)."""
    ev = {k: row.get(k) for k in ("plays", "passagePlays", "coverage", "listenedS", "duration", "listenedToEnd",
                                  "firstPlayAt", "lastFullPlayEndedAt", "lastFullPlayCoverage", "burstFlag",
                                  "imported", "importSource") if row.get(k) is not None}
    # review #12 NEW-2 / #14 N5: anything but an absent or real False burstFlag fails closed (e.g. "true", 1, "false")
    if row.get("burstFlag") is not None and row.get("burstFlag") is not False:
        return False, "burst_flag", ev
    pb = problems(row, exported_at, now, schema)
    if pb:
        return False, "inconsistent:" + ",".join(pb), ev
    if rule_for(row, schema) == "09a":
        if not row.get("lastFullPlayEndedAt") or float(row.get("lastFullPlayCoverage") or 0) < COVERAGE_MIN:
            return False, "no_full_play_bound_to_decision", ev
        return True, "full_play_bound_to_decision", ev
    if int(row.get("plays") or 0) + int(row.get("passagePlays") or 0) > 0:
        return True, "legacy_plays", ev
    return False, "no_playback_evidence", ev
