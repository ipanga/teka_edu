#!/usr/bin/env python3
"""Teka Edu: pre-migration ciphertext RECEIPT (evidence capture + offline validation). PREPARED, NOT AUTHORISED.

A caller-supplied SHA-256 proves nothing. `run.ts migrate --backup-sha256=<hex>` only RECORDS a digest. This tool is
the owner-side gate that decides whether a digest may be recorded at all: it derives the digest from four independent
pieces of evidence and refuses unless every binding holds.

  object-evidence --key <S3 key>      DB VPS, root, read-only: S3 head + full GET of the ENCRYPTED object into a 0700
                                      temp dir, byte size + SHA-256 + age header/stanzas, the backup journal line for
                                      that key, host identity; the temp copy is deleted. Prints JSON.
  db-identity                         DB VPS, root, read-only transaction as postgres (peer): database, cluster
                                      system_identifier, purpose seal row and class, migration count, schema digest.
                                      Run once next to the backup ("source") and again right before migrating ("gate").
  validate --object F --source F --restore F --gate F --expected-system-identifier N [--max-age-hours H]
           [--claimed-sha256 HEX]     anywhere, offline: checks every binding; prints the digest ONLY when valid.

Nothing here decrypts, uploads, deletes or writes in S3 or PostgreSQL; no credential or row content is printed.
Exit: 0 ok/valid | 2 usage | 3 refused/invalid.
Test mode: TEKA_BKEG_TEST_ROOT=<dir with .teka-bkeg-disposable>; evidence is stamped test_mode=true and `validate`
refuses it unless --accept-test-evidence (tests only).
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import platform
import re
import shlex
import shutil
import socket
import subprocess
import sys
import tempfile
from typing import Dict, List, Optional, Sequence, Tuple

DATABASE = "teka_production"
EXPECTED_DB_HOST = "vps-34a67c11"  # handoff 2026-11-18, VERIFIED hostname of the DB VPS
BUCKET = "ovh-vps-db-backups-2026"
AWS = ["aws", "--profile", "ovh-db-backup", "--region", "eu-west-par", "--endpoint-url", "https://s3.eu-west-par.io.cloud.ovh.net"]
TMP_PARENT = "/var/lib/db-backup/tmp"  # used by the verified a9-verify.sh pattern
UNIT = "ovh-db-backup.service"
# Object naming for PostgreSQL entries is NOT VERIFIED (only postgresql/globals/postgresql_globals_<TS>.sql.zst.age and
# mariadb/<db>/<db>_<TS>.sql.zst.age are). The pattern accepts the analogous shape only; anything else is refused.
KEY_RE = re.compile(r"^postgresql/teka_production/(?:(snap15|daily)/)?teka_production_(\d{8}T\d{6}Z)\.(sql|dump)\.zst\.age$")
# Keys under snap15/ or daily/ are written by the Teka snapshot job (teka-db-snapshot.service, installed 2026-12-11), whose
# journal line is "TEKA_SNAPSHOT_OK kind=<k> key=<key> ciphertext_bytes=<n> ciphertext_sha256=<hex> ...", printed only
# after the ciphertext, the record and its signature were all stored and size-checked. Flat keys keep the nightly format.
SNAP_UNIT = "teka-db-snapshot.service"
HEX64 = re.compile(r"^[0-9a-f]{64}$")
SYSID = re.compile(r"^[0-9]{1,20}$")
TEST_MARKER = ".teka-bkeg-disposable"
AGE_MAGIC = b"age-encryption.org/v1"

# Byte-identical copy in teka_restore_rehearsal.py (a test asserts equality): the schema digest and seal facts must
# be computed the same way on the production database and on the restored copy.
IDENTITY_SQL = r"""\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
\pset pager off
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '5s';
SELECT (pg_catalog.to_regprocedure('public.teka_database_purpose_class()') IS NOT NULL) AS has_class,
       (pg_catalog.to_regclass('public.database_purpose') IS NOT NULL) AS has_purpose,
       (pg_catalog.to_regclass('drizzle.__drizzle_migrations') IS NOT NULL) AS has_journal \gset
\if :has_class
SELECT public.teka_database_purpose_class() AS purpose_class \gset
\else
\set purpose_class ''
\endif
\if :has_purpose
SELECT coalesce((SELECT pg_catalog.json_build_object('purpose', p.purpose, 'database_name', p.database_name,
         'system_identifier', p.system_identifier,
         'sealed_at', pg_catalog.to_char(p.sealed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))::text
       FROM public.database_purpose p WHERE p.id = 1), 'null') AS purpose_row,
       (SELECT pg_catalog.count(*) FROM public.database_purpose) AS purpose_rows \gset
\else
\set purpose_row 'null'
\set purpose_rows 0
\endif
\if :has_journal
SELECT pg_catalog.count(*) AS migrations, coalesce(pg_catalog.max(created_at)::text, '') AS latest_migration
  FROM drizzle.__drizzle_migrations \gset
\else
\set migrations 0
\set latest_migration ''
\endif
SELECT pg_catalog.json_build_object(
  'database', pg_catalog.current_database(),
  'system_identifier', (SELECT c.system_identifier::text FROM pg_catalog.pg_control_system() c),
  'server_version_num', pg_catalog.current_setting('server_version_num')::int,
  'purpose_class', NULLIF(:'purpose_class', ''),
  'purpose_row', (:'purpose_row')::json,
  'purpose_rows', :purpose_rows,
  'migrations', :migrations,
  'latest_migration', NULLIF(:'latest_migration', ''),
  'public_tables', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_tables WHERE schemaname = 'public'),
  'rls_enabled_tables', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                          WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relrowsecurity),
  'rls_forced_tables', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relforcerowsecurity),
  'schema_digest', (SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(pg_catalog.string_agg(
                      pg_catalog.format('%s.%s:%s:%s', c.table_name, c.column_name, c.data_type, c.is_nullable), E'\n'
                      ORDER BY c.table_name, c.ordinal_position), ''), 'UTF8')), 'hex')
                    FROM information_schema.columns c WHERE c.table_schema = 'public'),
  'captured_at', pg_catalog.to_char(pg_catalog.clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
COMMIT;
"""


class Refused(Exception):
    pass


def utcnow() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0)


def iso(t: dt.datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(s: object) -> dt.datetime:
    if not isinstance(s, str):
        raise ValueError("timestamp missing")
    s2 = s.replace("Z", "+00:00")
    t = dt.datetime.fromisoformat(s2)
    if t.tzinfo is None:
        raise ValueError("timestamp without zone")
    return t.astimezone(dt.timezone.utc)


def key_time(key: str) -> dt.datetime:
    m = KEY_RE.match(key)
    if not m:
        raise Refused("S3 key does not match postgresql/teka_production/[snap15/|daily/]teka_production_<YYYYMMDDTHHMMSSZ>.(sql|dump).zst.age")
    return dt.datetime.strptime(m.group(2), "%Y%m%dT%H%M%SZ").replace(tzinfo=dt.timezone.utc)


def is_snapshot_key(key: str) -> bool:
    m = KEY_RE.match(key)
    return bool(m and m.group(1))


def snapshot_journal_for(journal: str, key: str) -> Tuple[Optional[int], bool, Optional[str]]:
    """'TEKA_SNAPSHOT_OK kind=<k> key=<key> ciphertext_bytes=<n> ciphertext_sha256=<hex> ...' (teka-db-snapshot-job.sh).
    The line exists only for a fully successful run, so it is the success signal; a FAILED run prints no OK line."""
    km = KEY_RE.match(key)
    if not km or not km.group(1):
        return None, False, None
    pat = re.compile(r"^TEKA_SNAPSHOT_OK kind=" + re.escape(km.group(1)) + r" key=" + re.escape(key)
                     + r" ciphertext_bytes=(\d+) ciphertext_sha256=([0-9a-f]{64})(?: |$)")
    found = [pat.match(l.strip()) for l in journal.splitlines()]
    found = [m for m in found if m]
    if len(found) != 1:
        return None, False, None
    return int(found[0].group(1)), True, found[0].group(2)


def age_header_facts(head: bytes) -> Dict[str, object]:
    """Structure of an age v1 header (first 4 KiB). Counts recipient stanzas; never parses key material."""
    lines = head.split(b"\n")
    ok = lines[0] == AGE_MAGIC
    x25519 = other = 0
    terminated = False
    for l in lines[1:]:
        if l.startswith(b"--- "):
            terminated = True
            break
        if l.startswith(b"-> X25519 "):
            x25519 += 1
        elif l.startswith(b"-> "):
            other += 1
    return {"header": "age-encryption.org/v1" if ok else "absent", "x25519_stanzas": x25519, "other_stanzas": other,
            "header_terminated": terminated}


def hash_file(path: str) -> Tuple[str, int, bytes]:
    h = hashlib.sha256()
    n = 0
    head = b""
    with open(path, "rb") as fh:
        while True:
            b = fh.read(1 << 20)
            if not b:
                break
            if len(head) < 4096:
                head += b[: 4096 - len(head)]
            h.update(b)
            n += len(b)
    return h.hexdigest(), n, head


def journal_bytes_for(journal: str, key: str) -> Tuple[Optional[int], bool]:
    """'OK: <key> (<n> bytes)' then 'BACKUP SUCCESS:' later in the same run (format VERIFIED from Oct/Nov receipts)."""
    lines = journal.splitlines()
    pat = re.compile(r"OK: " + re.escape(key) + r" \((\d+) bytes\)\s*$")
    for i, l in enumerate(lines):
        m = pat.search(l)
        if m:
            success = False
            for later in lines[i + 1:]:
                if "BACKUP START:" in later:
                    break
                if "BACKUP SUCCESS:" in later:
                    success = True
                    break
            return int(m.group(1)), success
    return None, False


class Context:
    def __init__(self, env: Dict[str, str]):
        root = env.get("TEKA_BKEG_TEST_ROOT")
        self.env = env
        self.test = bool(root)
        if self.test:
            if not os.path.isfile(os.path.join(root, TEST_MARKER)):
                raise Refused("TEKA_BKEG_TEST_ROOT lacks the disposable marker")
            self.root = root
        else:
            bad = sorted(k for k in env if k.startswith("TEKA_BKEG_TEST_"))
            if bad:
                raise Refused(f"test variables are refused in production mode: {', '.join(bad)}")

    def require_db_host(self) -> None:
        if self.test:
            return
        if platform.system() != "Linux" or os.geteuid() != 0:
            raise Refused("run as root on the DB VPS")

    def host_identity(self) -> Dict[str, str]:
        if self.test:
            return {"hostname": self.env.get("TEKA_BKEG_TEST_HOSTNAME", EXPECTED_DB_HOST), "machine_id_sha256": "0" * 64}
        with open("/etc/machine-id", "rb") as fh:
            mid = hashlib.sha256(fh.read().strip()).hexdigest()
        return {"hostname": socket.gethostname().split(".")[0], "machine_id_sha256": mid}

    # --- S3 + journal (read-only) ------------------------------------------------------------------------------
    def head(self, key: str) -> Dict[str, object]:
        if self.test:
            return json.loads(self.env["TEKA_BKEG_TEST_HEAD_JSON"])
        r = subprocess.run(AWS + ["s3api", "head-object", "--bucket", BUCKET, "--key", key, "--output", "json"],
                           stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=120)
        if r.returncode != 0:
            raise Refused("head-object failed (key absent or no access); no detail printed")
        j = json.loads(r.stdout)
        return {"ContentLength": j.get("ContentLength"), "LastModified": j.get("LastModified"), "ETag": j.get("ETag")}

    def get(self, key: str, dest: str) -> None:
        if self.test:
            shutil.copyfile(self.env["TEKA_BKEG_TEST_OBJECT_FILE"], dest)
            return
        r = subprocess.run(AWS + ["s3", "cp", f"s3://{BUCKET}/{key}", dest, "--only-show-errors"],
                           stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=3600)
        if r.returncode != 0:
            raise Refused("GET of the encrypted object failed; no detail printed")

    def journal(self, unit: str = UNIT) -> str:
        if self.test:
            with open(self.env["TEKA_BKEG_TEST_JOURNAL"], encoding="utf-8") as fh:
                return fh.read()
        r = subprocess.run(["journalctl", "-u", unit, "--since", "-8d", "--no-pager", "-o", "cat"],
                           stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=120)
        return r.stdout

    def tmp_parent(self) -> str:
        return os.path.join(self.root, "tmp") if self.test else TMP_PARENT

    def psql_argv(self) -> List[str]:
        if self.test:
            return shlex.split(self.env["TEKA_BKEG_TEST_PSQL"])
        return ["runuser", "-u", "postgres", "--", "psql", "-X", "-q", "--no-password", f"--dbname={DATABASE}"]


def cmd_object_evidence(ctx: Context, key: str) -> Dict[str, object]:
    ctx.require_db_host()
    backup_ts = key_time(key)
    head = ctx.head(key)
    parent = ctx.tmp_parent()
    os.makedirs(parent, mode=0o700, exist_ok=True)
    work = tempfile.mkdtemp(prefix="teka-receipt.", dir=parent)
    os.chmod(work, 0o700)
    obj = os.path.join(work, "obj")
    try:
        ctx.get(key, obj)
        sha, size, first = hash_file(obj)
    finally:
        if os.path.lexists(obj):
            os.unlink(obj)
        os.rmdir(work)
    jsha = None
    if is_snapshot_key(key):
        jbytes, jsuccess, jsha = snapshot_journal_for(ctx.journal(SNAP_UNIT), key)
    else:
        jbytes, jsuccess = journal_bytes_for(ctx.journal(), key)
    hdr = age_header_facts(first)
    return {"kind": "teka-backup-object-evidence/1", "test_mode": ctx.test, "captured_at": iso(utcnow()), "key": key,
            "bucket": BUCKET, "backup_ts": iso(backup_ts), "bytes": size, "sha256": sha,
            "head_content_length": head.get("ContentLength"), "head_last_modified": head.get("LastModified"),
            "journal_bytes": jbytes, "journal_backup_success": jsuccess, "journal_sha256": jsha, "age": hdr, "host": ctx.host_identity(),
            "temp_copy_removed": not os.path.lexists(work)}


def run_identity(psql_argv: List[str]) -> Dict[str, object]:
    r = subprocess.run(psql_argv, input=IDENTITY_SQL, capture_output=True, text=True, timeout=120)
    if r.returncode != 0:
        # psql errors can contain object names but never row content; still, print only the SQLSTATE-free first token.
        raise Refused(f"identity query failed (psql rc={r.returncode})")
    lines = [l for l in r.stdout.splitlines() if l.startswith("{")]
    if len(lines) != 1:
        raise Refused("identity query returned an unexpected shape")
    return json.loads(lines[0])


def cmd_db_identity(ctx: Context) -> Dict[str, object]:
    ctx.require_db_host()
    ident = run_identity(ctx.psql_argv())
    return {"kind": "teka-db-identity/1", "test_mode": ctx.test, "host": ctx.host_identity(), "identity": ident}


# --- validation (pure) -----------------------------------------------------------------------------------------
def validate(obj: Dict, src: Dict, rst: Dict, gate: Dict, expected_sysid: str, now: dt.datetime, max_age_hours: float,
             accept_test: bool = False, claimed: Optional[str] = None, expected_host: str = EXPECTED_DB_HOST) -> Tuple[List[str], Optional[str]]:
    errs: List[str] = []

    def need(cond: bool, msg: str) -> None:
        if not cond:
            errs.append(msg)

    if not SYSID.match(expected_sysid or ""):
        return ["the owner-recorded expected system identifier is not a decimal cluster identifier"], None
    kinds = ((obj, "teka-backup-object-evidence/1"), (src, "teka-db-identity/1"), (rst, "teka-restore-evidence/1"), (gate, "teka-db-identity/1"))
    for e, k in kinds:
        if not isinstance(e, dict) or e.get("kind") != k:
            return [f"evidence of kind {k} is missing or malformed"], None
        if e.get("test_mode") and not accept_test:
            errs.append(f"{k} was produced in TEST mode")
    try:
        bts = key_time(str(obj.get("key")))
    except Refused as e:
        return [str(e)], None
    sha = obj.get("sha256")
    need(isinstance(sha, str) and bool(HEX64.match(sha)), "object SHA-256 is not 64 lower-case hex")
    size = obj.get("bytes")
    need(isinstance(size, int) and size > 0, "object size is missing")
    # O: the bytes hashed on the DB VPS are the stored object of the scheduled/on-demand run.
    need(obj.get("head_content_length") == size, "S3 ContentLength differs from the hashed byte count")
    need(obj.get("journal_bytes") == size, "the backup journal's byte count for this key differs (or is absent)")
    need(obj.get("journal_backup_success") is True, "the backup run that wrote this key did not report BACKUP SUCCESS")
    if is_snapshot_key(str(obj.get("key"))):
        need(obj.get("journal_sha256") == sha, "the snapshot job's recorded ciphertext SHA-256 differs from the fetched bytes")
    need(obj.get("temp_copy_removed") is True, "the DB-VPS temporary copy was not confirmed removed")
    age = obj.get("age") or {}
    need(age.get("header") == "age-encryption.org/v1" and age.get("header_terminated") is True, "not an age v1 file")
    need(isinstance(age.get("x25519_stanzas"), int) and age.get("x25519_stanzas", 0) >= 1, "no X25519 recipient stanza")
    need(age.get("other_stanzas") == 0, "unexpected non-X25519 recipient stanza (passphrase or plugin) present")
    need((obj.get("host") or {}).get("hostname") == expected_host, "object evidence was not captured on the DB VPS")
    # S: the dumped database is the sealed production database of the owner-recorded cluster.
    for label, ev in (("source", src), ("gate", gate)):
        i = ev.get("identity") or {}
        need((ev.get("host") or {}).get("hostname") == expected_host, f"{label} identity was not captured on the DB VPS")
        need(i.get("database") == DATABASE, f"{label} identity is not {DATABASE}")
        need(i.get("system_identifier") == expected_sysid, f"{label} cluster system identifier differs from the owner-recorded value")
        need(i.get("purpose_class") == "canonical_production", f"{label} purpose class is not canonical_production")
        row = i.get("purpose_row") or {}
        need(row.get("purpose") == "canonical_production" and row.get("database_name") == DATABASE
             and row.get("system_identifier") == expected_sysid and i.get("purpose_rows") == 1, f"{label} seal row is not the production binding")
        need(isinstance(i.get("server_version_num"), int) and 170000 <= i["server_version_num"] < 180000, f"{label} is not PostgreSQL 17")
        need(isinstance(i.get("migrations"), int) and i["migrations"] > 0, f"{label} has no migration journal")
        need(isinstance(i.get("schema_digest"), str) and bool(HEX64.match(i["schema_digest"])), f"{label} schema digest missing")
    si, gi = src.get("identity") or {}, gate.get("identity") or {}
    try:
        s_at = parse_iso(si.get("captured_at"))
        need(abs((s_at - bts).total_seconds()) <= 6 * 3600, "source identity was not captured within 6 h of the backup")
    except ValueError:
        errs.append("source identity timestamp invalid")
    # R: an independent copy of the SAME bytes was decrypted and restored elsewhere, and the seal stayed closed there.
    need(rst.get("key") == obj.get("key"), "restore evidence names another key")
    need(rst.get("encrypted_sha256") == sha and rst.get("encrypted_bytes") == size,
         "restore evidence hashed different ciphertext (SHA-256 or size differs from the DB-VPS hash)")
    need(rst.get("result") == "PASS", "restore rehearsal did not PASS")
    need(rst.get("decryption") == "PASS" and rst.get("decompression") == "PASS", "decryption/decompression not proven")
    ri = rst.get("restored") or {}
    need(ri.get("database") not in (None, DATABASE), "restore went into the production database name (refused by design)")
    need(ri.get("purpose_class") == "closed", "the restored copy is not closed (a restore must never read as live)")
    rrow = ri.get("purpose_row") or {}
    need(rrow.get("purpose") == "canonical_production" and rrow.get("database_name") == DATABASE
         and rrow.get("system_identifier") == expected_sysid, "the restored seal row does not carry the production binding")
    need(ri.get("system_identifier") != expected_sysid, "the rehearsal cluster is the production cluster (must be another cluster)")
    need(ri.get("migrations") == si.get("migrations") and ri.get("schema_digest") == si.get("schema_digest"),
         "restored migrations/schema differ from the source identity captured at backup time")
    cl = rst.get("cleanup") or {}
    need(cl.get("container_removed") is True and cl.get("workdir_removed") is True and cl.get("identity_copies_found") == 0
         and cl.get("identity_unchanged") is True, "restore cleanup/identity hygiene not proven")
    # G: nothing changed the schema since the backup, and everything is fresh.
    need(gi.get("migrations") == si.get("migrations") and gi.get("schema_digest") == si.get("schema_digest"),
         "the production schema/migrations changed since the backup: take a new backup")
    try:
        g_at = parse_iso(gi.get("captured_at"))
        need(g_at >= bts, "gate identity predates the backup")
        need((now - g_at).total_seconds() <= 3600, "gate identity is older than 1 h: capture it again right before migrating")
        r_at = parse_iso(rst.get("finished_at"))
        need(bts <= r_at <= now, "restore evidence time is outside backup..now")
    except ValueError:
        errs.append("gate/restore timestamp invalid")
    need((now - bts).total_seconds() <= max_age_hours * 3600, f"backup is older than {max_age_hours:g} h")
    need(bts <= now, "backup timestamp is in the future")
    if claimed is not None:
        need(claimed == sha, "the claimed SHA-256 is not the evidenced ciphertext digest (an arbitrary SHA is never accepted)")
    if errs:
        return errs, None
    return [], sha


def receipt_digest(parts: Sequence[Dict]) -> str:
    return hashlib.sha256(json.dumps(list(parts), sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _load(path: str) -> Dict:
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def main(argv: Sequence[str], env: Optional[Dict[str, str]] = None) -> int:
    env = dict(os.environ if env is None else env)
    args = list(argv)
    if not args:
        print(__doc__, file=sys.stderr)
        return 2
    op = args.pop(0)
    opts: Dict[str, str] = {}
    flags = set()
    while args:
        a = args.pop(0)
        if a in ("--accept-test-evidence",):
            flags.add(a)
        elif a.startswith("--") and "=" in a:
            k, v = a[2:].split("=", 1)
            if k in opts:
                print(f"duplicate option --{k}", file=sys.stderr)
                return 2
            opts[k] = v
        elif a.startswith("--") and args:
            k = a[2:]
            if k in opts:
                print(f"duplicate option --{k}", file=sys.stderr)
                return 2
            opts[k] = args.pop(0)
        else:
            print(f"unknown argument {a!r}", file=sys.stderr)
            return 2
    allowed = {"object-evidence": {"key"}, "db-identity": set(),
               "validate": {"object", "source", "restore", "gate", "expected-system-identifier", "max-age-hours", "claimed-sha256", "now"}}
    if op not in allowed or set(opts) - allowed[op] or (flags and op != "validate"):
        print(__doc__, file=sys.stderr)
        return 2
    try:
        ctx = Context(env)
        if op == "object-evidence":
            if "key" not in opts:
                return 2
            print(json.dumps(cmd_object_evidence(ctx, opts["key"]), sort_keys=True))
            return 0
        if op == "db-identity":
            print(json.dumps(cmd_db_identity(ctx), sort_keys=True))
            return 0
        for k in ("object", "source", "restore", "gate", "expected-system-identifier"):
            if k not in opts:
                print(f"missing --{k}", file=sys.stderr)
                return 2
        accept_test = "--accept-test-evidence" in flags
        if accept_test and not ctx.test:
            raise Refused("--accept-test-evidence is a test-mode option")
        if "now" in opts and not ctx.test:
            raise Refused("--now is a test-mode option")
        now = parse_iso(opts["now"]) if "now" in opts else utcnow()
        parts = [_load(opts[k]) for k in ("object", "source", "restore", "gate")]
        errs, sha = validate(parts[0], parts[1], parts[2], parts[3], opts["expected-system-identifier"], now,
                             float(opts.get("max-age-hours", "24")), accept_test, opts.get("claimed-sha256"))
        if errs:
            for e in errs:
                print(f"INVALID: {e}")
            print("RECEIPT INVALID: no digest may be recorded; take a new backup and evidence")
            return 3
        print(f"RECEIPT VALID key={parts[0]['key']} bytes={parts[0]['bytes']} sha256={sha}")
        print(f"receipt_sha256={receipt_digest(parts)} (keep the four evidence files with the release record)")
        print(f"next (OWNER, separate approval): run.ts migrate --backup-sha256={sha} --expect-final-tag <the release's authorized last migration tag>")
        return 0
    except Refused as e:
        print(f"REFUSE: {e}", file=sys.stderr)
        return 3
    except (OSError, ValueError, KeyError) as e:
        print(f"REFUSE: {type(e).__name__}", file=sys.stderr)
        return 3


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
