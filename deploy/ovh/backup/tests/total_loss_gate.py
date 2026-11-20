#!/usr/bin/env python3
"""TEST-ONLY replica-side decision logic of the total-loss lab (integration_total_loss_docker.py). NOT a deployable
tool: it exists to prove the design in docs (RECOVERY_RUNBOOK.md §9) on disposable clusters. Python stdlib only.

What it decides, from facts the lab reads on the ISOLATED off-host standby (`--network none`) and from records kept
OFF the database hosts:

  enrolment  owner-signed (lab key) record binding the encrypted base backup (ciphertext / tar / backup_manifest
             SHA-256), the primary's system identifier and timeline, and the replica custodian's public key pin;
  witness    the web side's append-only, hash-chained high-water journal of barrier ACKs (genesis = enrolment SHA);
  exclusion  owner-signed (lab key) statement that the original primary is permanently excluded;
  generation the externally persisted, write-once promotion generation (replay prevention).

Verdict GATE_PASS only when every condition holds; otherwise HOLD with reason codes. Never a rescue, no override.
"""
import hashlib
import json
import os
import re
import subprocess
from typing import Dict, List, Optional, Sequence, Tuple

SSH_KEYGEN = "/usr/bin/ssh-keygen"
NS_ENROLMENT = "teka-dr-enrolment@v1"
NS_EXCLUSION = "teka-dr-exclusion@v1"
PRINCIPAL_OWNER = "teka-db-recovery-owner"
SCHEMA_ENROLMENT = "teka-dr-enrolment/1"
SCHEMA_EXCLUSION = "teka-dr-exclusion/1"
SCHEMA_GENERATION = "teka-dr-generation/1"
EXCLUSION_STATEMENT = "The original Teka primary is permanently excluded and will never accept connections again."
HEX64 = re.compile(r"^[0-9a-f]{64}\Z")
LSN = re.compile(r"^[0-9A-F]{1,8}/[0-9A-F]{1,8}\Z")
SYSID = re.compile(r"^[1-9][0-9]{5,19}\Z")
ENROLMENT_KEYS = ("schema", "primary_system_identifier", "timeline", "start_lsn", "ciphertext_sha256", "base_tar_sha256",
                  "manifest_sha256", "slot", "application_name", "replica_custodian_pub_sha256", "issued_at")
WITNESS_KEYS = ("at", "h", "lsn", "op", "prev", "seq", "sysid", "timeline", "xid")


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


def lsn_value(s: str) -> int:
    if not isinstance(s, str) or not LSN.match(s):
        raise ValueError("lsn_shape")
    hi, lo = s.split("/")
    return (int(hi, 16) << 32) + int(lo, 16)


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


def load_signed(path: str, sig_path: str, signers_path: str, namespace: str) -> Tuple[Optional[Dict[str, object]], str, str]:
    """(record, sha256, reason). The record must be canonical JSON and verify in its own namespace."""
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
    if not ssh_verify(data, sig_path, signers_path, namespace):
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
    if not isinstance(rec["timeline"], int) or rec["timeline"] < 1:
        bad.append("enrolment_shape")
    try:
        lsn_value(str(rec["start_lsn"]))
    except ValueError:
        bad.append("enrolment_shape")
    return sorted(set(bad))


def verify_witness(path: str, genesis: str) -> Tuple[List[Dict[str, object]], str]:
    """Whole-chain verification: canonical lines, seq 1..n, prev = previous h (genesis = enrolment SHA-256),
    h = SHA-256 of the canonical body. Returns (entries, '') or ([], reason)."""
    if not os.path.isfile(path) or os.path.islink(path):
        return [], "witness_missing"
    raw = read_bytes(path)
    if raw and not raw.endswith(b"\n"):
        return [], "witness_truncated_line"
    entries: List[Dict[str, object]] = []
    prev = genesis
    for i, line in enumerate(raw.split(b"\n")[:-1] if raw else [], start=1):
        try:
            e = json.loads(line.decode("ascii"))
        except (UnicodeDecodeError, ValueError):
            return [], "witness_line_shape"
        if not isinstance(e, dict) or sorted(e) != sorted(WITNESS_KEYS) or canonical(e) != line:
            return [], "witness_line_shape"
        body = {k: v for k, v in e.items() if k != "h"}
        if e["seq"] != i or e["prev"] != prev or sha256_bytes(canonical(body)) != e["h"]:
            return [], "witness_chain_broken"
        try:
            lsn_value(str(e["lsn"]))
        except ValueError:
            return [], "witness_line_shape"
        prev = str(e["h"])
        entries.append(e)
    if not entries:
        return [], "witness_empty"
    return entries, ""


def gate(enrolment: Dict[str, object], enrolment_sha: str, witness: Sequence[Dict[str, object]], facts: Dict[str, object],
         xact_status: Dict[str, str], exclusion: Optional[Dict[str, object]], generation_path: str) -> Tuple[str, List[str]]:
    """Pure decision. `facts` from the isolated candidate: system_identifier, in_recovery, timeline, replay_lsn,
    network ('none'), databases (non-template names). `xact_status`: xid -> pg_xact_status on the candidate."""
    r: List[str] = []
    sysid = str(enrolment["primary_system_identifier"])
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
    if not witness:
        r.append("witness_missing_or_invalid")
    else:
        for e in witness:
            if str(e["sysid"]) != sysid or e["timeline"] != enrolment["timeline"]:
                r.append("witness_other_cluster_or_timeline")
                break
        high = max(lsn_value(str(e["lsn"])) for e in witness)
        try:
            replay = lsn_value(str(facts.get("replay_lsn")))
        except ValueError:
            replay = -1
        if replay < high:
            r.append("replay_below_high_water")
        if any(xact_status.get(str(e["xid"])) != "committed" for e in witness):
            r.append("acknowledged_xact_not_committed")
    if exclusion is None:
        r.append("old_primary_exclusion_missing")
    elif (exclusion.get("schema") != SCHEMA_EXCLUSION or exclusion.get("statement") != EXCLUSION_STATEMENT
          or str(exclusion.get("primary_system_identifier")) != sysid or exclusion.get("enrolment_sha256") != enrolment_sha):
        r.append("old_primary_exclusion_invalid")
    if os.path.lexists(generation_path):
        r.append("generation_already_consumed")
    return ("GATE_PASS" if not r else "HOLD"), sorted(set(r))


def consume_generation(generation_path: str, record: Dict[str, object]) -> str:
    """Write-once (O_EXCL) + fsync, BEFORE promotion. A second attempt for the same enrolment fails."""
    data = canonical(dict(record, schema=SCHEMA_GENERATION))
    fd = os.open(generation_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        os.write(fd, data)
        os.fsync(fd)
    finally:
        os.close(fd)
    return sha256_bytes(data)
