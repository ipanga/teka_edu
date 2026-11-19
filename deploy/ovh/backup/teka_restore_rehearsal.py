#!/usr/bin/env python3
"""Teka Edu: SEAL-AWARE restore rehearsal of one encrypted teka_production backup (OWNER, on the owner's Mac).

PREPARED, NOT AUTHORISED for real backups until the owner approves. Same isolation pattern as the reviewed FootRDC B7
`restore-test-isolated.sh` (restore tests never run on the shared DB VPS):

  python3 -I teka_restore_rehearsal.py --encrypted <file> --key <S3 key> --expected-sha256 <hex from object evidence>
      --expected-system-identifier <owner-recorded production cluster id> [--identity <age identity path>]
      [--target-db teka_restore_check_<suffix>] [--evidence-out <file>]

- The age identity is read IN PLACE by `age -d -i` (default ~/.config/ovh-db-backup/identity.txt): never copied,
  printed, logged or passed as content. Its SHA-256 before/after is compared; the work dir is scanned for key material.
- The ciphertext must hash to --expected-sha256 BEFORE decryption. Decrypted data stays compressed in a 0700 work dir;
  the SQL plaintext only streams into psql and is never written to disk. The work dir is deleted on every exit.
- Target guards (fail closed): local Docker socket only, no DOCKER_HOST, no production/staging containers on this
  daemon, a container this tool creates itself (`--network none`, tmpfs data, no volume, disposable label, trust auth
  on its private socket only), a server holding only system databases, PostgreSQL 17.
- The restore goes into ANOTHER database name in ANOTHER cluster. The purpose seal binds name + cluster, so the copy
  MUST read `closed`; anything else is a FAIL. The tool never re-seals, never UPDATEs/DELETEs the seal, never disables
  a trigger, never renames a database, never touches production, and has no "adopt as live" mode: adoption is a
  separate, later, reviewed owner operation (README §6).
- Plain dumps are scanned: CREATE DATABASE, \\connect and every psql meta-command other than \\restrict/\\unrestrict
  are refused. Output is codes, counts, digests and the (non-secret) seal binding; never a row of any table.

Exit: 0 PASS | 2 usage | 3 refused or FAIL.
Test mode (disposable only): TEKA_BKEG_TEST_ROOT=<dir with .teka-bkeg-disposable> allows Linux, --age-cmd/--zstd-cmd
mocks and --image; evidence is stamped test_mode=true and crypto=MOCK when mocks are used.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import platform
import re
import secrets
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Dict, IO, Iterable, List, Optional, Sequence

DATABASE = "teka_production"
IMAGE = "postgres:17.11-bookworm"
LABEL = "teka.disposable=restore-rehearsal"
ROLES = ("teka_app", "teka_migrator", "teka_authz", "teka_editor")
TARGET_RE = re.compile(r"^teka_restore_check_[a-z0-9_]{1,40}$")
KEY_RE = re.compile(r"^postgresql/teka_production/teka_production_\d{8}T\d{6}Z\.(sql|dump)\.zst\.age$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")
SYSID = re.compile(r"^[0-9]{1,20}$")
FORBIDDEN_CONTAINERS = re.compile(r"^(mariadb-wp|tootiye-prod-web|ovh-.*|.*-prod-.*|.*-staging-.*|footrdc-.*|acturdc-.*|sportrdc-.*)$")
TEST_MARKER = ".teka-bkeg-disposable"
SECRET_MARKER = b"AGE-SECRET-KEY-"
ALLOWED_META = ("\\restrict ", "\\unrestrict ")

# Byte-identical copy of teka_backup_receipt.IDENTITY_SQL (asserted by the tests).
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

# Fixed setup statements run in the disposable cluster only (roles mirror production names, NOLOGIN, no password).
SETUP_SQL = "\n".join(
    [r"\set ON_ERROR_STOP on"]
    + [f"CREATE ROLE {r} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;" for r in ROLES]
) + "\n"


class Refused(Exception):
    pass


class DumpRefused(Refused):
    pass


def utc() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_path(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for b in iter(lambda: fh.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


class PlainDumpScanner:
    """Line filter for a plain pg_dump: refuses database-level and arbitrary psql meta-commands outside COPY data."""

    def __init__(self) -> None:
        self.in_copy = False
        self.lines = 0
        self.statements_copy = 0
        self.saw_header = False
        self.buf = b""

    def check_line(self, raw: bytes) -> None:
        self.lines += 1
        line = raw.decode("utf-8", errors="strict").rstrip("\r\n")
        if self.in_copy:
            if line == "\\.":
                self.in_copy = False
            return
        if self.lines <= 3 and line.startswith("-- PostgreSQL database dump"):
            self.saw_header = True
        if line.startswith("\\"):
            if not line.startswith(ALLOWED_META):
                raise DumpRefused(f"psql meta-command refused at dump line {self.lines}")
            return
        up = line.lstrip().upper()
        if up.startswith("CREATE DATABASE") or up.startswith("ALTER DATABASE") or up.startswith("DROP DATABASE"):
            raise DumpRefused(f"database-level statement refused at dump line {self.lines} (dump made with --create?)")
        if re.match(r"^COPY .* FROM stdin;$", line):
            self.in_copy = True
            self.statements_copy += 1

    def feed(self, chunk: bytes) -> bytes:
        """Returns ONLY complete, already-validated lines; an incomplete tail is held back until its newline."""
        self.buf += chunk
        cut = self.buf.rfind(b"\n")
        if cut < 0:
            return b""
        ready, self.buf = self.buf[: cut + 1], self.buf[cut + 1:]
        for line in ready.splitlines(keepends=True):
            self.check_line(line)
        return ready

    def finish(self) -> bytes:
        tail, self.buf = self.buf, b""
        if tail:
            self.check_line(tail)
        if not self.saw_header:
            raise DumpRefused("not a plain pg_dump (header absent)")
        if self.in_copy:
            raise DumpRefused("dump ends inside COPY data (truncated)")
        return tail


class Docker:
    def __init__(self, argv0: Sequence[str] = ("docker",)):
        self.argv0 = list(argv0)

    def run(self, args: Sequence[str], **kw) -> subprocess.CompletedProcess:
        if "input" not in kw:
            kw.setdefault("stdin", subprocess.DEVNULL)
        return subprocess.run(self.argv0 + list(args), capture_output=True, text=True, **kw)


class Rehearsal:
    def __init__(self, opts: Dict[str, str], env: Dict[str, str]):
        self.env = env
        root = env.get("TEKA_BKEG_TEST_ROOT")
        self.test = bool(root)
        if self.test:
            if not os.path.isfile(os.path.join(root, TEST_MARKER)):
                raise Refused("TEKA_BKEG_TEST_ROOT lacks the disposable marker")
        else:
            bad = sorted(k for k in env if k.startswith("TEKA_BKEG_TEST_"))
            if bad:
                raise Refused(f"test variables are refused: {', '.join(bad)}")
            for k in ("age-cmd", "zstd-cmd", "image"):
                if k in opts:
                    raise Refused(f"--{k} is a test-mode option")
        self.encrypted = opts["encrypted"]
        self.key = opts["key"]
        self.want_sha = opts["expected-sha256"]
        self.want_sysid = opts["expected-system-identifier"]
        self.identity = os.path.expanduser(opts.get("identity", "~/.config/ovh-db-backup/identity.txt"))
        self.target = opts.get("target-db", "teka_restore_check_" + dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d"))
        self.image = opts.get("image", IMAGE)
        self.age = shlex.split(opts.get("age-cmd", "age"))
        self.zstd = shlex.split(opts.get("zstd-cmd", "zstd"))
        self.mock_crypto = "age-cmd" in opts or "zstd-cmd" in opts
        self.docker = Docker()
        self.container = "teka-restore-rehearsal-" + secrets.token_hex(4)
        self.work = ""
        self.ev: Dict[str, object] = {"kind": "teka-restore-evidence/1", "test_mode": self.test,
                                      "crypto": "MOCK (not age/zstd; tests only)" if self.mock_crypto else "age+zstd",
                                      "key": self.key, "started_at": utc(), "result": "FAIL"}

    # --- guards ------------------------------------------------------------------------------------------------
    def check_inputs(self) -> None:
        if not KEY_RE.match(self.key):
            raise Refused("bad key")
        if not HEX64.match(self.want_sha):
            raise Refused("--expected-sha256 must be 64 lower-case hex (from the DB-VPS object evidence)")
        if not SYSID.match(self.want_sysid):
            raise Refused("--expected-system-identifier must be the owner-recorded decimal cluster id")
        if not TARGET_RE.match(self.target) or self.target == DATABASE:
            raise Refused("target database must be teka_restore_check_<suffix>, never the production name")
        if not os.path.isfile(self.identity) or not os.access(self.identity, os.R_OK):
            raise Refused("identity not readable")
        if not os.path.isfile(self.encrypted):
            raise Refused("encrypted file missing")

    def check_target(self) -> None:
        if not self.test and platform.system() != "Darwin":
            raise Refused("not the owner's Mac")
        if self.env.get("DOCKER_HOST"):
            raise Refused("DOCKER_HOST is set")
        ctx = self.docker.run(["context", "show"]).stdout.strip()
        ep = self.docker.run(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}", ctx]).stdout.strip()
        if not ep.startswith("unix://"):
            raise Refused("docker context is not a local socket")
        names = self.docker.run(["ps", "-a", "--format", "{{.Names}}"]).stdout.split()
        if any(FORBIDDEN_CONTAINERS.match(n) for n in names):
            raise Refused("this Docker daemon runs production/staging site containers")
        if self.docker.run(["image", "inspect", self.image]).returncode != 0:
            raise Refused(f"image {self.image} not present (pull it deliberately first)")
        if not self.test:
            v = subprocess.run(self.age + ["--version"], capture_output=True, text=True, stdin=subprocess.DEVNULL)
            if v.returncode != 0 or not v.stdout.strip().startswith("v1."):
                raise Refused("`age` v1.x not found")

    # --- steps -------------------------------------------------------------------------------------------------
    def verify_ciphertext(self) -> None:
        sha = sha256_path(self.encrypted)
        size = os.path.getsize(self.encrypted)
        with open(self.encrypted, "rb") as fh:
            head = fh.read(21)
        self.ev.update({"encrypted_sha256": sha, "encrypted_bytes": size})
        if head != b"age-encryption.org/v1":
            raise Refused("not an age file")
        if sha != self.want_sha:
            raise Refused("encrypted SHA-256 differs from the DB-VPS object evidence")

    def decrypt(self) -> str:
        out = os.path.join(self.work, "db.zst")
        r = subprocess.run(self.age + ["-d", "-i", self.identity, "-o", out, self.encrypted],
                           stdin=subprocess.DEVNULL, capture_output=True, text=True)
        if r.returncode != 0:
            self.ev["decryption"] = "FAIL"
            raise Refused("age decryption failed (wrong identity or tampered ciphertext)")
        os.chmod(out, 0o600)
        self.ev["decryption"] = "PASS"
        t = subprocess.run(self.zstd + ["-tq", out], stdin=subprocess.DEVNULL, capture_output=True)
        if t.returncode != 0:
            self.ev["decompression"] = "FAIL"
            raise Refused("zstd integrity check failed")
        self.ev["decompression"] = "PASS"
        return out

    def start_server(self) -> None:
        r = self.docker.run(["run", "-d", "--pull", "never", "--name", self.container, "--label", LABEL,
                             "--network", "none", "--tmpfs", "/var/lib/postgresql/data:rw,size=1g",
                             "--memory", "1g", "--memory-swap", "1g", "--cpus", "2",
                             "-e", "POSTGRES_HOST_AUTH_METHOD=trust", self.image])
        if r.returncode != 0:
            raise Refused("could not start the disposable server")
        self.ev["container"] = self.container
        deadline = time.monotonic() + 120
        while time.monotonic() < deadline:
            logs = self.docker.run(["logs", self.container])
            text = logs.stdout + logs.stderr
            if "PostgreSQL init process complete; ready for start up." in text and \
                    self.psql("postgres", "SELECT 1").strip() == "1":
                break
            time.sleep(1)
        else:
            raise Refused("disposable server not ready (final server)")
        insp = self.docker.run(["inspect", "-f", '{{.HostConfig.NetworkMode}} {{index .Config.Labels "teka.disposable"}} {{len .Mounts}}',
                                self.container]).stdout.strip()
        if insp != "none restore-rehearsal 0":
            raise Refused(f"target is not the disposable offline container ({insp})")
        dbs = self.psql("postgres", "SELECT string_agg(datname, ',' ORDER BY datname) FROM pg_database").strip()
        if dbs != "postgres,template0,template1":
            raise Refused("target cluster already holds databases")
        ver = int(self.psql("postgres", "SHOW server_version_num").strip())
        if not (170000 <= ver < 180000):
            raise Refused("disposable server is not PostgreSQL 17")
        self.ev["rehearsal_server_version_num"] = ver

    def psql(self, db: str, sql: str, stdin_text: Optional[str] = None) -> str:
        args = ["exec", "-i", self.container, "psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db]
        if stdin_text is None:
            args += ["-c", sql]
        r = self.docker.run(args, input=stdin_text) if stdin_text is not None else self.docker.run(args)
        if r.returncode != 0:
            raise Refused(f"disposable psql failed (rc={r.returncode})")
        return r.stdout

    def prepare(self) -> None:
        self.psql("postgres", "", stdin_text=SETUP_SQL)
        self.psql("postgres", f'CREATE DATABASE "{self.target}" OWNER teka_migrator')

    def restore(self, zst: str) -> None:
        z = subprocess.Popen(self.zstd + ["-dcq", zst], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        assert z.stdout is not None
        first = z.stdout.read(5)
        plain_hash = hashlib.sha256(first)
        n = len(first)
        err_path = os.path.join(self.work, "restore.err")
        fmt = "custom" if first == b"PGDMP" else "plain"
        self.ev["dump_format"] = fmt
        if fmt == "custom":
            cmd = self.docker.argv0 + ["exec", "-i", self.container, "pg_restore", "--exit-on-error", "-U", "postgres", "-d", self.target]
        else:
            cmd = self.docker.argv0 + ["exec", "-i", self.container, "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1",
                                       "-U", "postgres", "-d", self.target]
        scanner = PlainDumpScanner() if fmt == "plain" else None
        t0 = time.monotonic()
        with open(err_path, "wb") as err:
            p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=err)
            assert p.stdin is not None
            refused: Optional[DumpRefused] = None
            try:
                # Plain: only complete lines that passed the scanner are forwarded, so a refused line (or any part of
                # it) never reaches psql. Custom format is binary and goes to pg_restore unchanged.
                p.stdin.write(scanner.feed(first) if scanner else first)
                while True:
                    chunk = z.stdout.read(1 << 16)
                    if not chunk:
                        break
                    plain_hash.update(chunk)
                    n += len(chunk)
                    p.stdin.write(scanner.feed(chunk) if scanner else chunk)
                if scanner:
                    p.stdin.write(scanner.finish())
            except DumpRefused as e:
                refused = e
            except BrokenPipeError:
                pass
            finally:
                if refused:
                    # Kill BEFORE closing stdin: psql must never see EOF and run a buffered statement.
                    p.kill()
                    z.kill()
                try:
                    p.stdin.close()
                except BrokenPipeError:
                    pass
                rc = p.wait()
                zrc = z.wait()
        if refused:
            self.ev["restore"] = {"refused": str(refused)}
            raise refused
        with open(err_path, "rb") as fh:
            errors = sum(1 for l in fh if l.startswith(b"ERROR") or b"error:" in l)
        self.ev["plaintext_sha256"] = plain_hash.hexdigest()
        self.ev["plaintext_bytes"] = n
        self.ev["restore"] = {"rc": rc, "decompress_rc": zrc, "error_lines": errors, "seconds": round(time.monotonic() - t0, 1),
                              "copy_blocks": scanner.statements_copy if scanner else None}
        if rc != 0 or zrc != 0 or errors:
            raise Refused("restore failed (psql/pg_restore rc or error lines; details stay in the deleted work dir)")

    def inspect_restored(self) -> Dict[str, object]:
        out = self.psql(self.target, "", stdin_text=IDENTITY_SQL)
        lines = [l for l in out.splitlines() if l.startswith("{")]
        if len(lines) != 1:
            raise Refused("identity query on the restored copy returned an unexpected shape")
        ident = json.loads(lines[0])
        self.ev["restored"] = ident
        return ident

    def judge(self, ident: Dict[str, object]) -> List[str]:
        problems: List[str] = []
        row = ident.get("purpose_row") or {}
        if ident.get("database") != self.target:
            problems.append("restored database name unexpected")
        if ident.get("purpose_class") != "closed":
            problems.append(f"restored copy reads {ident.get('purpose_class')!r}, not 'closed'")
        if not isinstance(row, dict) or row.get("purpose") != "canonical_production" or row.get("database_name") != DATABASE:
            problems.append("restored seal row is not the canonical_production binding of teka_production")
        elif row.get("system_identifier") != self.want_sysid:
            problems.append("restored seal row binds another cluster than the owner-recorded production cluster")
        if ident.get("system_identifier") == self.want_sysid:
            problems.append("the rehearsal cluster carries the production system identifier")
        if ident.get("purpose_rows") != 1:
            problems.append("restored copy does not hold exactly one seal row")
        if not isinstance(ident.get("migrations"), int) or ident["migrations"] < 1:
            problems.append("restored copy has no migration journal")
        return problems

    def cleanup(self, idsha0: Optional[str]) -> None:
        rm = self.docker.run(["rm", "-fv", self.container])
        present = self.docker.run(["ps", "-a", "-q", "--filter", f"name=^{self.container}$"]).stdout.strip()
        leaks = 0
        if self.work and os.path.isdir(self.work):
            for dp, _, fns in os.walk(self.work):
                for fn in fns:
                    try:
                        with open(os.path.join(dp, fn), "rb") as fh:
                            if SECRET_MARKER in fh.read():
                                leaks += 1
                    except OSError:
                        pass
            shutil.rmtree(self.work, ignore_errors=True)
        same = idsha0 is not None and os.path.isfile(self.identity) and sha256_path(self.identity) == idsha0
        self.ev["cleanup"] = {"container_removed": present == "" and rm.returncode in (0, 1),
                              "workdir_removed": bool(self.work) and not os.path.exists(self.work),
                              "identity_copies_found": leaks, "identity_unchanged": same}

    def run(self) -> int:
        idsha0: Optional[str] = None
        started = False
        try:
            self.check_inputs()
            idsha0 = sha256_path(self.identity)
            self.check_target()
            self.verify_ciphertext()
            self.work = tempfile.mkdtemp(prefix="teka-restore.")
            os.chmod(self.work, 0o700)
            zst = self.decrypt()
            started = True
            self.start_server()
            self.prepare()
            self.restore(zst)
            ident = self.inspect_restored()
            problems = self.judge(ident)
            self.ev["problems"] = problems
            self.ev["result"] = "PASS" if not problems else "FAIL"
        except Refused as e:
            self.ev["refused"] = str(e)
            self.ev["result"] = "FAIL"
        finally:
            if started or self.work:
                self.cleanup(idsha0)
            self.ev["finished_at"] = utc()
        cl = self.ev.get("cleanup") or {}
        if self.ev["result"] == "PASS" and not (cl.get("container_removed") and cl.get("workdir_removed")
                                                and cl.get("identity_copies_found") == 0 and cl.get("identity_unchanged")):
            self.ev["result"] = "FAIL"
            self.ev.setdefault("problems", []).append("cleanup or identity hygiene failed")  # type: ignore[union-attr]
        return 0 if self.ev["result"] == "PASS" else 3


def main(argv: Sequence[str], env: Optional[Dict[str, str]] = None) -> int:
    env = dict(os.environ if env is None else env)
    args = list(argv)
    opts: Dict[str, str] = {}
    allowed = {"encrypted", "key", "expected-sha256", "expected-system-identifier", "identity", "target-db",
               "evidence-out", "age-cmd", "zstd-cmd", "image"}
    while args:
        a = args.pop(0)
        if a.startswith("--") and "=" in a:
            k, v = a[2:].split("=", 1)
        elif a.startswith("--") and args:
            k, v = a[2:], args.pop(0)
        else:
            print(__doc__, file=sys.stderr)
            return 2
        if k not in allowed or k in opts:
            print(f"unknown or duplicate option --{k}", file=sys.stderr)
            return 2
        opts[k] = v
    for k in ("encrypted", "key", "expected-sha256", "expected-system-identifier"):
        if k not in opts:
            print(f"missing --{k}", file=sys.stderr)
            return 2
    try:
        r = Rehearsal(opts, env)
    except Refused as e:
        print(f"REFUSE: {e}", file=sys.stderr)
        return 3
    rc = r.run()
    doc = json.dumps(r.ev, sort_keys=True)
    if "evidence-out" in opts:
        fd = os.open(opts["evidence-out"], os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as fh:
            fh.write(doc + "\n")
    print(doc)
    print(f"RESTORE_REHEARSAL={r.ev['result']}")
    return rc


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
