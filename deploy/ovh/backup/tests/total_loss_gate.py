#!/usr/bin/env python3
"""TEST-ONLY replica-side decision logic of the total-loss lab (integration_total_loss_docker.py). NOT a deployable
tool: it exists to prove the design in docs (RECOVERY_RUNBOOK.md §9) on disposable clusters. Python stdlib only.

What it decides, from facts the lab reads on the ISOLATED off-host standby (`--network none`) and from records kept
OFF the database hosts:

  enrolment  owner-signed (lab key) record binding the encrypted base backup (ciphertext / tar / backup_manifest
             SHA-256), the primary's system identifier and timeline, and the replica custodian's public key pin;
  witness    the INDEPENDENT witness's transactional journal (SQLite, one transaction per event, head row updated in
             the same transaction). Every controlled write attempt is journalled as
               intent  (before the write is dispatched to the database)
               bound   (the transaction's xid, BEFORE its COMMIT is sent)
               uncertain (non-terminal: warning / lost connection / deadline / standby unreachable)
               applied (terminal: the witness ITSELF saw, over authenticated TLS on the standby, pg_xact_status =
                        committed and replay LSN >= the recorded LSN; reason `ack` or later `resolved`)
             Any attempt without a terminal `applied` is UNRESOLVED -> HOLD, whatever the candidate shows (a commit
             that reached the standby after a cancelled wait is NOT a disposition). There is no rollback disposition:
             a rollback is never assumed from a crash, timeout or refusal.
  tip        a SEPARATELY stored, witness-key-signed expected tip (role, epoch, enrolment, count, last seq / prev / h
             and the digest of every event line). The journal must equal it exactly: a removed complete tail line,
             a rehashed history, a journal ahead of the tip (crash between journal commit and tip publication) or
             a stale / invalid / unsupported tip -> HOLD.
  exclusion  owner-signed (lab key) statement that the original primary is permanently excluded;
  generation the externally persisted, write-once promotion generation (replay prevention), created under a lock,
             after a re-check of the decision, with the file AND its directory fsynced.

Verdict GATE_PASS only when every condition holds; otherwise HOLD with reason codes. Never a rescue, no override.
Out of scope by design: an attacker able to roll back the journal AND the independently protected tip together.
"""
import fcntl
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import urllib.parse
from typing import Callable, Dict, List, Optional, Sequence, Tuple

SSH_KEYGEN = "/usr/bin/ssh-keygen"
NS_ENROLMENT = "teka-dr-enrolment@v1"
NS_EXCLUSION = "teka-dr-exclusion@v1"
NS_TIP = "teka-dr-witness-tip@v1"
PRINCIPAL_OWNER = "teka-db-recovery-owner"
PRINCIPAL_WITNESS = "teka-dr-witness"
SCHEMA_ENROLMENT = "teka-dr-enrolment/1"
SCHEMA_EXCLUSION = "teka-dr-exclusion/1"
SCHEMA_GENERATION = "teka-dr-generation/1"
SCHEMA_TIP = "teka-dr-witness-tip/1"
SCHEMA_JOURNAL = "teka-dr-witness-journal/1"
TIP_ROLES = ("witness",)
EXCLUSION_STATEMENT = "The original Teka primary is permanently excluded and will never accept connections again."
HEX64 = re.compile(r"^[0-9a-f]{64}\Z")
LSN = re.compile(r"^[0-9A-F]{1,8}/[0-9A-F]{1,8}\Z")
SYSID = re.compile(r"^[1-9][0-9]{5,19}\Z")
XID = re.compile(r"^[1-9][0-9]{0,19}\Z")
NAME = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}\Z")
REASON = re.compile(r"^[a-z0-9_]{1,64}\Z")
ISO = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\Z")
ENROLMENT_KEYS = ("schema", "primary_system_identifier", "timeline", "start_lsn", "ciphertext_sha256", "base_tar_sha256",
                  "manifest_sha256", "slot", "application_name", "replica_custodian_pub_sha256", "issued_at")
EVENT_KEYS = ("at", "attempt", "h", "kind", "lsn", "op", "prev", "reason", "seq", "sysid", "timeline", "xid")
TIP_KEYS = ("count", "enrolment_sha256", "epoch", "h", "issued_at", "log_sha256", "prev", "role", "schema", "seq")
GENERATION_KEYS = ("candidate", "consumed_at", "enrolment_sha256", "replay_lsn", "schema", "tip_h", "witness_count",
                   "witness_high_water")
KINDS = ("intent", "bound", "uncertain", "applied")
DISPOSITIONS = ("ack", "resolved")


def canonical(obj: object) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("ascii")


def read_bytes(path: str) -> bytes:
    with open(path, "rb") as fh:
        return fh.read()


def write_bytes(path: str, data: bytes) -> None:
    with open(path, "wb") as fh:
        fh.write(data)


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for b in iter(lambda: fh.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def is_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def lsn_value(s: str) -> int:
    if not isinstance(s, str) or not LSN.match(s):
        raise ValueError("lsn_shape")
    hi, lo = s.split("/")
    return (int(hi, 16) << 32) + int(lo, 16)


def fsync_dir(path: str) -> None:
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def ssh_verify(data: bytes, sig_path: str, signers_path: str, namespace: str, principal: str = PRINCIPAL_OWNER) -> bool:
    """ssh-keygen -Y verify on the exact bytes (pinned allowed_signers, fixed principal and namespace)."""
    if not os.path.isfile(sig_path) or os.path.islink(sig_path):
        return False
    try:
        p = subprocess.run([SSH_KEYGEN, "-Y", "verify", "-f", signers_path, "-I", principal, "-n", namespace, "-s", sig_path],
                           input=data, capture_output=True, timeout=30, env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"})
    except (OSError, subprocess.SubprocessError):
        return False
    return p.returncode == 0


def load_signed(path: str, sig_path: str, signers_path: str, namespace: str,
                principal: str = PRINCIPAL_OWNER) -> Tuple[Optional[Dict[str, object]], str, str]:
    """(record, sha256, reason). The record must be canonical JSON and verify in its own namespace."""
    if os.path.islink(path):
        return None, "", "record_shape"
    try:
        data = read_bytes(path)
    except OSError:
        return None, "", "record_missing"
    try:
        rec = json.loads(data.decode("ascii"))
    except (UnicodeDecodeError, ValueError):
        return None, "", "record_shape"
    if not isinstance(rec, dict) or canonical(rec) != data:
        return None, "", "record_not_canonical"
    if not ssh_verify(data, sig_path, signers_path, namespace, principal):
        return None, "", "signature_invalid"
    return rec, sha256_bytes(data), ""


def check_enrolment(rec: Dict[str, object]) -> List[str]:
    bad = []
    if sorted(rec) != sorted(ENROLMENT_KEYS) or rec.get("schema") != SCHEMA_ENROLMENT:
        return ["enrolment_shape"]
    if not SYSID.match(str(rec["primary_system_identifier"])):
        bad.append("enrolment_shape")
    for k in ("ciphertext_sha256", "base_tar_sha256", "manifest_sha256", "replica_custodian_pub_sha256"):
        if not HEX64.match(str(rec[k])):
            bad.append("enrolment_shape")
    if not is_int(rec["timeline"]) or rec["timeline"] < 1:  # type: ignore[operator]
        bad.append("enrolment_shape")
    try:
        lsn_value(str(rec["start_lsn"]))
    except ValueError:
        bad.append("enrolment_shape")
    return sorted(set(bad))


# ---------------------------------------------------------------------------------------------- witness journal

def event_shape(e: object) -> bool:
    """Strict per-kind shape of one journal event (exact keys, exact types, no extra or missing value)."""
    if not isinstance(e, dict) or sorted(e) != sorted(EVENT_KEYS):
        return False
    if not is_int(e["seq"]) or e["seq"] < 1 or not is_int(e["timeline"]) or e["timeline"] < 1:
        return False
    if not all(isinstance(e[k], str) for k in EVENT_KEYS if k not in ("seq", "timeline")):
        return False
    if (e["kind"] not in KINDS or not NAME.match(e["attempt"]) or not NAME.match(e["op"]) or not ISO.match(e["at"])
            or not SYSID.match(e["sysid"]) or not HEX64.match(e["prev"]) or not HEX64.match(e["h"])):
        return False
    k, xid, lsn, reason = e["kind"], e["xid"], e["lsn"], e["reason"]
    if k == "intent":
        return xid == "" and lsn == "" and reason == ""
    if k == "bound":
        return bool(XID.match(xid)) and lsn == "" and reason == ""
    if k == "uncertain":
        return (xid == "" or bool(XID.match(xid))) and lsn == "" and bool(REASON.match(reason))
    return bool(XID.match(xid)) and bool(LSN.match(lsn)) and reason in DISPOSITIONS


def event_hash(e: Dict[str, object]) -> str:
    return sha256_bytes(canonical({k: v for k, v in e.items() if k != "h"}))


def log_digest(events: Sequence[Dict[str, object]]) -> str:
    return sha256_bytes(b"".join(canonical(e) + b"\n" for e in events))


def read_journal(db_path: str, genesis: str) -> Tuple[List[Dict[str, object]], str]:
    """Read-only, whole-journal verification: schema, meta (schema + genesis = enrolment SHA-256), contiguous seq
    1..n, canonical lines, prev chain, recomputed h, head row == last event. Returns (events, '') or ([], reason)."""
    if not os.path.isfile(db_path) or os.path.islink(db_path):
        return [], "witness_missing"
    for suffix in ("-journal", "-wal"):
        if os.path.lexists(db_path + suffix):
            return [], "witness_unfinished_transaction"  # never roll a hot journal forward or back here: HOLD
    try:
        con = sqlite3.connect("file:%s?mode=ro" % urllib.parse.quote(os.path.abspath(db_path)), uri=True)
        try:
            if con.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                return [], "witness_unreadable"
            tables = sorted(r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'"))
            if tables != ["event", "head", "meta"]:
                return [], "witness_shape"
            meta = con.execute("SELECT k, v FROM meta ORDER BY k").fetchall()
            rows = con.execute("SELECT seq, line FROM event ORDER BY seq").fetchall()
            head = con.execute("SELECT id, seq, h FROM head").fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return [], "witness_unreadable"
    if meta != [("genesis", genesis), ("schema", SCHEMA_JOURNAL)]:
        return [], "witness_chain_broken" if any(k == "genesis" for k, _ in meta) else "witness_shape"
    events: List[Dict[str, object]] = []
    prev = genesis
    for i, (seq, line) in enumerate(rows, start=1):
        if seq != i or not isinstance(line, str):
            return [], "witness_chain_broken"
        try:
            raw = line.encode("ascii")
            e = json.loads(raw.decode("ascii"))
        except (UnicodeError, ValueError):
            return [], "witness_line_shape"
        if not event_shape(e) or canonical(e) != raw:
            return [], "witness_line_shape"
        if e["seq"] != i or e["prev"] != prev or event_hash(e) != e["h"]:
            return [], "witness_chain_broken"
        prev = str(e["h"])
        events.append(e)
    if head != [(1, len(events), prev)]:
        return [], "witness_head_mismatch"
    if not events:
        return [], "witness_empty"
    return events, ""


def load_tip(tip_path: str, sig_path: str, signers_path: str, expected_epoch: int) -> Tuple[Optional[Dict[str, object]], str]:
    """The independently stored expected tip: witness principal, its own namespace, canonical, strict shape, a
    supported role and EXACTLY the pinned key epoch."""
    rec, _, why = load_signed(tip_path, sig_path, signers_path, NS_TIP, PRINCIPAL_WITNESS)
    if rec is None:
        return None, {"record_missing": "tip_missing", "signature_invalid": "tip_signature_invalid"}.get(why, "tip_shape")
    if (sorted(rec) != sorted(TIP_KEYS) or rec["schema"] != SCHEMA_TIP or not is_int(rec["count"]) or not is_int(rec["seq"])
            or not is_int(rec["epoch"]) or rec["count"] < 1 or rec["seq"] != rec["count"] or not isinstance(rec["role"], str)
            or not all(isinstance(rec[k], str) and HEX64.match(rec[k]) for k in ("enrolment_sha256", "h", "log_sha256", "prev"))
            or not isinstance(rec["issued_at"], str) or not ISO.match(rec["issued_at"])):
        return None, "tip_shape"
    if rec["role"] not in TIP_ROLES:
        return None, "tip_role_unsupported"
    if not is_int(expected_epoch) or rec["epoch"] != expected_epoch:
        return None, "tip_epoch_unsupported"
    return rec, ""


def check_tip(events: Sequence[Dict[str, object]], tip: Dict[str, object], enrolment_sha: str) -> List[str]:
    r = []
    if tip["enrolment_sha256"] != enrolment_sha:
        r.append("tip_other_enrolment")
    last = events[-1] if events else None
    if (last is None or tip["count"] != len(events) or tip["seq"] != last["seq"] or tip["h"] != last["h"]
            or tip["prev"] != last["prev"] or tip["log_sha256"] != log_digest(events)):
        r.append("witness_tip_mismatch")
    return r


def attempt_states(events: Sequence[Dict[str, object]]) -> Tuple[List[Dict[str, object]], List[str], List[str]]:
    """(applied events, unresolved attempt ids, reasons). Per attempt: exactly one intent first, at most one bound,
    terminal applied only after bound with the same xid, nothing after terminal, same op throughout."""
    st: Dict[str, Dict[str, str]] = {}
    applied: List[Dict[str, object]] = []
    r: List[str] = []
    for e in events:
        a, k = str(e["attempt"]), e["kind"]
        s = st.get(a)
        if k == "intent":
            if s is not None:
                r.append("witness_attempt_order")
                continue
            st[a] = {"op": str(e["op"]), "xid": "", "state": "open"}
            continue
        if s is None or s["state"] == "applied" or e["op"] != s["op"]:
            r.append("witness_attempt_order")
            continue
        if k == "bound":
            if s["xid"]:
                r.append("witness_attempt_order")
            s["xid"] = str(e["xid"])
        elif k == "uncertain":
            if e["xid"] and e["xid"] != s["xid"]:
                r.append("witness_attempt_order")
        else:  # applied
            if not s["xid"] or e["xid"] != s["xid"]:
                r.append("witness_attempt_order")
                continue
            s["state"] = "applied"
            applied.append(e)
    unresolved = sorted(a for a, s in st.items() if s["state"] != "applied")
    if unresolved:
        r.append("unresolved_intent")
        if any(not st[a]["xid"] for a in unresolved):
            r.append("unresolved_intent_without_xid")
    return applied, unresolved, sorted(set(r))


def assess_witness(db_path: str, genesis: str, tip_path: str, tip_sig: str, signers_path: str,
                   expected_epoch: int) -> Tuple[List[Dict[str, object]], List[str]]:
    """(applied events, reasons). Reasons non-empty => the witness does not support a promotion."""
    events, why = read_journal(db_path, genesis)
    tip, twhy = load_tip(tip_path, tip_sig, signers_path, expected_epoch)
    r = [why] if why else []
    if twhy:
        r.append(twhy)
    if events and tip is not None:
        r += check_tip(events, tip, genesis)
    if not events:
        return [], sorted(set(r))
    applied, _, ar = attempt_states(events)
    return applied, sorted(set(r + ar))


# ---------------------------------------------------------------------------------------------- decision

def facts_shape(f: object) -> bool:
    return (isinstance(f, dict) and isinstance(f.get("network"), str) and f.get("in_recovery") in (True, False)
            and isinstance(f.get("system_identifier"), str) and is_int(f.get("timeline")) and isinstance(f.get("replay_lsn"), str)
            and isinstance(f.get("databases"), list) and all(isinstance(x, str) for x in f["databases"]))


def gate(enrolment: Dict[str, object], enrolment_sha: str, applied: Sequence[Dict[str, object]], witness_reasons: Sequence[str],
         facts: Dict[str, object], xact_status: Dict[str, str], exclusion: Optional[Dict[str, object]],
         generation_path: str) -> Tuple[str, List[str]]:
    """Pure decision. `applied`/`witness_reasons` from assess_witness. `facts` from the isolated candidate:
    system_identifier, in_recovery, timeline, replay_lsn, network ('none'), databases (non-template names).
    `xact_status`: xid -> pg_xact_status on the candidate."""
    r: List[str] = list(witness_reasons)
    sysid = str(enrolment["primary_system_identifier"])
    if not facts_shape(facts):
        r.append("candidate_facts_malformed")
        facts = {}
    if facts.get("network") != "none":
        r.append("candidate_not_isolated")
    if str(facts.get("system_identifier")) != sysid:
        r.append("wrong_cluster")
    if facts.get("in_recovery") is not True:
        r.append("candidate_not_in_recovery")
    if facts.get("timeline") != enrolment["timeline"]:
        r.append("wrong_timeline")
    if sorted(facts.get("databases") or []) != ["postgres", "teka_production"]:  # type: ignore[arg-type]
        r.append("sibling_database_present")
    if not applied:
        r.append("witness_missing_or_invalid")
    else:
        if any(str(e["sysid"]) != sysid or e["timeline"] != enrolment["timeline"] for e in applied):
            r.append("witness_other_cluster_or_timeline")
        high = max(lsn_value(str(e["lsn"])) for e in applied)
        try:
            replay = lsn_value(str(facts.get("replay_lsn")))
        except ValueError:
            replay = -1
        if replay < high:
            r.append("replay_below_high_water")
        if any(xact_status.get(str(e["xid"])) != "committed" for e in applied):
            r.append("acknowledged_xact_not_committed")
    if exclusion is None:
        r.append("old_primary_exclusion_missing")
    elif (sorted(exclusion) != ["enrolment_sha256", "primary_system_identifier", "schema", "statement"]
          or exclusion.get("schema") != SCHEMA_EXCLUSION or exclusion.get("statement") != EXCLUSION_STATEMENT
          or str(exclusion.get("primary_system_identifier")) != sysid or exclusion.get("enrolment_sha256") != enrolment_sha):
        r.append("old_primary_exclusion_invalid")
    if os.path.lexists(generation_path):
        r.append("generation_already_consumed")
    return ("GATE_PASS" if not r else "HOLD"), sorted(set(r))


class GateHold(Exception):
    pass


def generation_shape(rec: object) -> bool:
    return (isinstance(rec, dict) and sorted(rec) == sorted(GENERATION_KEYS) and rec["schema"] == SCHEMA_GENERATION
            and isinstance(rec["enrolment_sha256"], str) and bool(HEX64.match(rec["enrolment_sha256"]))
            and isinstance(rec["tip_h"], str) and bool(HEX64.match(rec["tip_h"])) and isinstance(rec["candidate"], str)
            and bool(NAME.match(rec["candidate"])) and isinstance(rec["replay_lsn"], str) and bool(LSN.match(rec["replay_lsn"]))
            and isinstance(rec["witness_high_water"], str) and bool(LSN.match(rec["witness_high_water"]))
            and is_int(rec["witness_count"]) and rec["witness_count"] >= 1
            and isinstance(rec["consumed_at"], str) and bool(ISO.match(rec["consumed_at"])))


def consume_generation(generation_path: str, record: Dict[str, object], recheck: Callable[[], Tuple[str, List[str]]]) -> str:
    """Write-once promotion generation, BEFORE promotion. Under an exclusive lock in the generation directory:
    pre-state (marker absent) -> the full decision is re-run (`recheck` must return GATE_PASS) -> O_EXCL create ->
    fsync(file) -> fsync(directory). Raises FileExistsError (replay) or GateHold; writes nothing in either case."""
    rec = dict(record, schema=SCHEMA_GENERATION)
    if not generation_shape(rec):
        raise ValueError("generation_shape")
    d = os.path.dirname(os.path.abspath(generation_path))
    lock = os.open(os.path.join(d, ".generation.lock"), os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if os.path.lexists(generation_path):
            raise FileExistsError(generation_path)
        verdict, why = recheck()
        if verdict != "GATE_PASS":
            raise GateHold(",".join(why))
        data = canonical(rec)
        fd = os.open(generation_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            os.write(fd, data)
            os.fsync(fd)
        finally:
            os.close(fd)
        fsync_dir(d)
        return sha256_bytes(data)
    finally:
        fcntl.flock(lock, fcntl.LOCK_UN)
        os.close(lock)
