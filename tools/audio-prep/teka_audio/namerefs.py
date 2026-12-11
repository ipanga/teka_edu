"""Recurring-name pronunciation references (Phase 08.3): config/name-references.json, gated by owner approval.

An entry is USED by synthesis (rule NAME-REF, decision kind « ensure ») only when it is APPROVED, and an approval is
valid only when it is an owner export decision « accepter » on the exact sha256 of the entry's reference render:

    entry["status"] == "approved"
    entry["approval"] == {"decision": "accepter", "sha256": entry["referenceRender"]["sha256"],
                          "exportSha256": <64 hex>, "import": <ledger import id>, "listener"/"role": owner ...}

Every other entry (pending_owner, refused, approved without a valid approval) is never used: the planner keeps
espeak-ng's in-context form, exactly as before this file existed. An entry marked approved whose approval does not
match its reference render is a configuration error and fails closed (NameRefError at load time), so a hand edit cannot
switch a name on. Approval never skips any other check: the contextual rules still run, and the acoustic QA and the
human / sampling routing of the audio are unchanged (an approved name only proves the INTENDED phonemes).
"""
import json

from . import playback as _PB
from pathlib import Path
import re

CONFIG = Path(__file__).resolve().parent.parent / "config" / "name-references.json"
SCHEMA = "teka-v2-name-references/1"
HEX64 = re.compile(r"[0-9a-f]{64}")


class NameRefError(ValueError):
    pass


def validate_entry(e):
    """Return True if the entry may be used, False if it must not be used; raise on an inconsistent approval."""
    st = e.get("status")
    if st != "approved":
        if e.get("approval") and st == "pending_owner":
            raise NameRefError("%s: pending entry carries an approval record" % e.get("form"))
        return False
    a = e.get("approval") or {}
    rr = (e.get("referenceRender") or {}).get("sha256")
    if not rr or not HEX64.fullmatch(rr):
        raise NameRefError("%s: approved without a reference render sha256" % e.get("form"))
    if a.get("decision") != "accepter":
        raise NameRefError("%s: approved without an owner « accepter »" % e.get("form"))
    if a.get("sha256") != rr:
        raise NameRefError("%s: approval is for other bytes (%s) than the reference render (%s)"
                           % (e.get("form"), a.get("sha256"), rr))
    if not HEX64.fullmatch(a.get("exportSha256") or "") or not a.get("import"):
        raise NameRefError("%s: approval does not cite an owner export (sha256 + ledger import id)" % e.get("form"))
    if not e.get("phonemes"):
        raise NameRefError("%s: approved without phonemes" % e.get("form"))
    return True


def load(path=CONFIG):
    p = Path(path)
    if not p.exists():
        return {"schema": SCHEMA, "version": None, "entries": []}
    d = json.loads(p.read_text(encoding="utf-8"))
    if d.get("schema") != SCHEMA:
        raise NameRefError("unknown schema %r" % d.get("schema"))
    return d


def approved(cfg):
    """form (lower case) -> entry, for valid approved entries only."""
    out = {}
    for e in cfg.get("entries", []):
        if validate_entry(e):
            out[e["form"].lower()] = e
    return out


def played(d, exported_at=None, schema=None):
    """Playback evidence of one decision row: THE shared definition (teka_audio/playback.py, review #9 MINOR-5)."""
    return _PB.played(d, exported_at, schema=schema)[0]


def apply_owner_decisions(cfg, decisions, import_id, export_sha, listener=None, role=None, schema=None):
    """New config dict: entries whose reference render sha256 got an owner decision. decisions: iterable of
    {"sha256", "decision", "updatedAt"?, "plays"/"passagePlays" or "coverage"}. Only role « owner » can approve. « accepter »
    WITH recorded playback -> approved (with approval
    record); « refuser » / « a_regenerer » -> refused (never used). Other entries are unchanged."""
    if role != "owner":
        raise NameRefError("only an owner export can approve a name reference (role %r)" % role)
    # review #9 MINOR-5: rows stamped with another role (a qualified reviewer in a 09-A export) never approve here
    by = {d["sha256"]: d for d in decisions
          if not d.get("decidedBy") or _PB.role_slot((d.get("decidedBy") or {}).get("role")) == "owner"}
    out = json.loads(json.dumps(cfg))
    for e in out["entries"]:
        d = by.get((e.get("referenceRender") or {}).get("sha256"))
        if not d or not d.get("decision"):
            continue
        pok, pwhy, _ = _PB.played(d, schema=schema)
        if d["decision"] == "accepter" and not pok:
            # review #8 NOTE-7: an acceptance without recorded playback is not listening evidence: the entry stays
            # pending and the owner intent is kept beside it
            e["unplayedDecision"] = {"decision": "accepter", "import": import_id, "exportSha256": export_sha,
                                     "at": d.get("updatedAt"), "rule": "not listening evidence (" + pwhy + ")",
                                     "provenance": {k: d.get(k) for k in ("imported", "importSource") if d.get(k) is not None}}
            validate_entry(e)
            continue
        if d["decision"] == "accepter":
            e["status"] = "approved"
            e["approval"] = {"decision": "accepter", "sha256": e["referenceRender"]["sha256"], "exportSha256": export_sha,
                             "import": import_id, "listener": listener, "role": role, "at": d.get("updatedAt"),
                             "playback": {k: d.get(k) for k in ("plays", "passagePlays", "coverage", "listenedS", "listenedToEnd",
                                                    "lastFullPlayEndedAt", "lastFullPlayCoverage", "imported", "importSource")
                                          if d.get(k) is not None}}
        else:
            e["status"] = "refused"
            e["approval"] = None
            e["ownerDecision"] = {"decision": d["decision"], "import": import_id, "exportSha256": export_sha,
                                  "comment": d.get("comment")}
        validate_entry(e)
    return out
