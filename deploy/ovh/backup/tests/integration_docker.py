#!/usr/bin/env python3
"""Disposable end-to-end rehearsal (local Docker only): python3 -I integration_docker.py --work <scratch dir>

SYNTHETIC "production" cluster S (offline container, tmpfs, label) holds teka_production sealed canonical_production
by a teka_migrator session (tests/fixtures/synthetic_production_seal.sql, fictional rows). It is dumped (plain and
custom format), compressed with MOCK zstd and encrypted with MOCK age (tests/mock_*.py; NOT real age/zstd, which this
authoring session could not run), then:
  1. object evidence + source identity via teka_backup_receipt.py (test mode adapters, same IDENTITY_SQL);
  2. seal-aware restore via teka_restore_rehearsal.py into ANOTHER cluster under ANOTHER name -> must read `closed`;
  3. the same dump restored into S under another name -> must read `closed` too;
  4. gate identity + validate -> VALID with exactly the evidenced digest;
  5. negatives: tampered ciphertext, wrong identity, wrong expected SHA, injected \\connect / CREATE DATABASE, wrong
     production cluster id, a schema change after the backup (gate refuses), arbitrary claimed SHA;
  6. state hygiene: containers, networks and volumes identical to the baseline; work dirs and mock key copies gone.
Prints counts/codes/digests only; never a row. No network, no real key, no real database.
"""
import json
import os
import secrets
import shlex
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
BK = os.path.dirname(HERE)
RECEIPT = os.path.join(BK, "teka_backup_receipt.py")
RESTORE = os.path.join(BK, "teka_restore_rehearsal.py")
MOCK_AGE = os.path.join(HERE, "mock_age.py")
MOCK_ZSTD = os.path.join(HERE, "mock_zstd.py")
FIXTURE = os.path.join(HERE, "fixtures", "synthetic_production_seal.sql")
IMAGE = "postgres:17.11-bookworm"
PY = sys.executable
RESULTS = []


def sh(args, **kw):
    kw.setdefault("capture_output", True)
    kw.setdefault("text", True)
    if "input" not in kw:
        kw.setdefault("stdin", subprocess.DEVNULL)
    return subprocess.run(args, **kw)


def check(name, cond, detail=""):
    RESULTS.append({"check": name, "ok": bool(cond), "detail": detail})
    print(f"{'PASS' if cond else 'FAIL'}: {name}{(' — ' + detail) if detail else ''}")


def docker_state():
    return {"containers": sorted(sh(["docker", "ps", "-a", "--format", "{{.Names}}"]).stdout.split()),
            "networks": sorted(sh(["docker", "network", "ls", "--format", "{{.Name}}"]).stdout.split()),
            "volumes": sorted(sh(["docker", "volume", "ls", "-q"]).stdout.split())}


class Source:
    def __init__(self):
        self.name = "teka-bkeg-it-src-" + secrets.token_hex(3)

    def start(self):
        r = sh(["docker", "run", "-d", "--pull", "never", "--name", self.name, "--label", "teka.disposable=backup-egress-it",
                "--network", "none", "--tmpfs", "/var/lib/postgresql/data:rw,size=512m", "--memory", "768m",
                "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE])
        assert r.returncode == 0, "source container start failed"
        for _ in range(120):
            logs = sh(["docker", "logs", self.name])
            if "PostgreSQL init process complete; ready for start up." in logs.stdout + logs.stderr and \
                    self.q("postgres", "SELECT 1") == "1":
                return
            time.sleep(1)
        raise SystemExit("source not ready")

    def psql_argv(self, db, user="postgres"):
        return ["docker", "exec", "-i", self.name, "psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", db]

    def q(self, db, sql, user="postgres"):
        r = sh(self.psql_argv(db, user) + ["-c", sql])
        return r.stdout.strip() if r.returncode == 0 else f"ERROR rc={r.returncode}"

    def run_file(self, db, text, user="postgres"):
        return sh(self.psql_argv(db, user), input=text)

    def dump(self, fmt):
        r = subprocess.run(["docker", "exec", self.name, "pg_dump", "-U", "postgres", "-d", "teka_production", f"--format={fmt}"],
                           stdin=subprocess.DEVNULL, capture_output=True)
        assert r.returncode == 0, "pg_dump failed"
        return r.stdout

    def remove(self):
        sh(["docker", "rm", "-fv", self.name])


def make_artifacts(work, dump_bytes, ext, ts, recipient):
    raw = os.path.join(work, f"dump.{ext}")
    with open(raw, "wb") as fh:
        fh.write(dump_bytes)
    zst = raw + ".zst"
    with open(zst, "wb") as fh:
        assert sh([PY, "-I", MOCK_ZSTD, "-cq", raw], text=False, stdout=fh, capture_output=False).returncode == 0
    os.unlink(raw)  # plaintext never kept
    enc = os.path.join(work, f"teka_production_{ts}.{ext}.zst.age")
    assert sh([PY, "-I", MOCK_AGE, "-r", recipient, "-o", enc, zst]).returncode == 0
    os.unlink(zst)
    return enc, f"postgresql/teka_production/teka_production_{ts}.{ext}.zst.age"


def receipt(env, *args):
    r = sh([PY, "-I", RECEIPT] + list(args), env=env)
    return r


def restore(env, enc, key, sha, sysid, identity, extra=()):
    out = enc + f".{secrets.token_hex(3)}.evidence.json"
    r = sh([PY, "-I", RESTORE, f"--encrypted={enc}", f"--key={key}", f"--expected-sha256={sha}",
            f"--expected-system-identifier={sysid}", f"--identity={identity}", f"--evidence-out={out}",
            f"--age-cmd={shlex.join([PY, '-I', MOCK_AGE])}", f"--zstd-cmd={shlex.join([PY, '-I', MOCK_ZSTD])}"] + list(extra), env=env)
    ev = json.load(open(out)) if os.path.exists(out) else {}
    return r.returncode, ev, out


def main(argv):
    work = os.path.abspath(argv[argv.index("--work") + 1])
    os.makedirs(work, mode=0o700, exist_ok=True)
    root = os.path.join(work, "it-root-" + secrets.token_hex(3))
    os.makedirs(root, mode=0o700)
    open(os.path.join(root, ".teka-bkeg-disposable"), "w").close()
    tmp = os.path.join(root, "tmpdir")
    os.makedirs(tmp, mode=0o700)
    base_env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin:/usr/local/bin"), "HOME": os.environ.get("HOME", root),
                "TMPDIR": tmp, "TEKA_BKEG_TEST_ROOT": root}
    before = docker_state()
    src = Source()
    try:
        src.start()
        setup = ("\\set ON_ERROR_STOP on\nCREATE ROLE teka_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 5;\n"
                 "CREATE ROLE teka_app NOLOGIN NOINHERIT; CREATE ROLE teka_authz NOLOGIN NOINHERIT; CREATE ROLE teka_editor NOLOGIN NOINHERIT;\n"
                 "CREATE DATABASE teka_production OWNER teka_migrator;\n")
        check("synthetic production roles and database created", src.run_file("postgres", setup).returncode == 0)
        r = src.run_file("teka_production", open(FIXTURE).read(), user="teka_migrator")
        check("synthetic seal fixture applied as a teka_migrator session", r.returncode == 0, f"rc={r.returncode}")
        sysid = src.q("teka_production", "SELECT system_identifier FROM pg_control_system()")
        check("source class is canonical_production", src.q("teka_production", "SELECT teka_database_purpose_class()") == "canonical_production")
        check("seal binding derived (name + this cluster)", src.q("teka_production",
              "SELECT database_name || ':' || (system_identifier = (SELECT system_identifier::text FROM pg_control_system()))::text FROM database_purpose") == "teka_production:true")
        check("seal is immutable (UPDATE refused)", src.q("teka_production", "UPDATE database_purpose SET purpose = purpose").startswith("ERROR"))
        check("a supplied binding is refused (no re-seal)", src.q("teka_production",
              "INSERT INTO database_purpose VALUES (1,'canonical_production','teka_production','1','x','teka_migrator',now())", user="teka_migrator").startswith("ERROR"))

        identity = os.path.join(root, "mock-identity.txt")
        recipient = sh([PY, "-I", MOCK_AGE, "keygen", "-o", identity]).stdout.strip()
        wrong_identity = os.path.join(root, "mock-identity-wrong.txt")
        sh([PY, "-I", MOCK_AGE, "keygen", "-o", wrong_identity])
        ts = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
        src_env = dict(base_env, TEKA_BKEG_TEST_PSQL=shlex.join(src.psql_argv("teka_production")[:-4] + ["-U", "postgres", "-d", "teka_production"]))
        r = receipt(src_env, "db-identity")
        source_ev = json.loads(r.stdout) if r.returncode == 0 else {}
        check("db-identity (source) captured", r.returncode == 0 and source_ev["identity"]["purpose_class"] == "canonical_production",
              f"migrations={source_ev.get('identity', {}).get('migrations')} schema={source_ev.get('identity', {}).get('schema_digest', '')[:12]}")
        src_path = os.path.join(root, "source.json")
        json.dump(source_ev, open(src_path, "w"))

        for fmt, ext in (("plain", "sql"), ("custom", "dump")):
            enc, key = make_artifacts(root, src.dump(fmt), ext, ts, recipient)
            size = os.path.getsize(enc)
            journal = os.path.join(root, f"journal-{ext}.txt")
            with open(journal, "w") as fh:
                fh.write(f"BACKUP START: {ts}\nOK: {key} ({size} bytes)\nOK: postgresql/globals/postgresql_globals_{ts}.sql.zst.age (530 bytes)\n"
                         f"BACKUP SUCCESS: {time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}\n")
            obj_env = dict(base_env, TEKA_BKEG_TEST_OBJECT_FILE=enc, TEKA_BKEG_TEST_JOURNAL=journal,
                           TEKA_BKEG_TEST_HEAD_JSON=json.dumps({"ContentLength": size, "LastModified": "synthetic"}))
            r = receipt(obj_env, "object-evidence", f"--key={key}")
            obj = json.loads(r.stdout) if r.returncode == 0 else {}
            check(f"[{fmt}] object evidence", r.returncode == 0 and obj.get("age", {}).get("x25519_stanzas") == 1, f"bytes={size} sha={obj.get('sha256', '')[:12]}")
            obj_path = os.path.join(root, f"object-{ext}.json")
            json.dump(obj, open(obj_path, "w"))

            rc, ev, ev_path = restore(base_env, enc, key, obj["sha256"], sysid, identity)
            rst = ev.get("restored") or {}
            check(f"[{fmt}] restore into another cluster + name PASS", rc == 0 and ev.get("result") == "PASS",
                  f"format={ev.get('dump_format')} crypto={ev.get('crypto', '')[:4]} class={rst.get('purpose_class')} problems={ev.get('problems')} refused={ev.get('refused')}")
            check(f"[{fmt}] restored copy reads closed, keeps the ORIGINAL binding",
                  rst.get("purpose_class") == "closed" and (rst.get("purpose_row") or {}).get("system_identifier") == sysid
                  and rst.get("system_identifier") != sysid and (rst.get("purpose_row") or {}).get("database_name") == "teka_production")
            check(f"[{fmt}] restored schema/migrations equal the source identity",
                  rst.get("schema_digest") == source_ev["identity"]["schema_digest"] and rst.get("migrations") == source_ev["identity"]["migrations"])
            check(f"[{fmt}] RLS flags survived", rst.get("rls_forced_tables") == source_ev["identity"]["rls_forced_tables"] == 1)
            cl = ev.get("cleanup") or {}
            check(f"[{fmt}] rehearsal cleanup + identity hygiene", cl == {"container_removed": True, "workdir_removed": True,
                                                                          "identity_copies_found": 0, "identity_unchanged": True}, json.dumps(cl))
            ev_text = open(ev_path).read()
            check(f"[{fmt}] evidence holds no row content", "example.invalid" not in ev_text and "Enfant fictif" not in ev_text and "AGE-SECRET-KEY" not in ev_text)

            r = receipt(src_env, "db-identity")
            gate_path = os.path.join(root, f"gate-{ext}.json")
            open(gate_path, "w").write(r.stdout)
            args = ["validate", f"--object={obj_path}", f"--source={src_path}", f"--restore={ev_path}", f"--gate={gate_path}",
                    f"--expected-system-identifier={sysid}", "--accept-test-evidence"]
            r = receipt(base_env, *args)
            check(f"[{fmt}] receipt VALID with the evidenced digest only", r.returncode == 0 and f"--backup-sha256={obj['sha256']}" in r.stdout)
            r = receipt(base_env, *args, "--claimed-sha256=" + "ab" * 32)
            check(f"[{fmt}] arbitrary claimed SHA refused", r.returncode == 3 and "arbitrary SHA" in r.stdout)

            if fmt == "plain":
                plain_enc = (enc, key, obj)

        enc, key, obj = plain_enc
        # Same cluster, another name: restore the same plain dump inside S itself (harness SQL, disposable S only).
        dump = src.dump("plain")
        src.run_file("postgres", "CREATE DATABASE teka_restore_check_samecluster OWNER teka_migrator;")
        r = sh(src.psql_argv("teka_restore_check_samecluster"), input=dump.decode())
        check("same cluster, another name: restored", r.returncode == 0)
        check("same cluster, another name: reads closed", src.q("teka_restore_check_samecluster", "SELECT teka_database_purpose_class()") == "closed")

        tampered = enc + ".tampered"
        data = bytearray(open(enc, "rb").read())
        data[-40] ^= 0x01
        open(tampered, "wb").write(bytes(data))
        rc, ev, _ = restore(base_env, tampered, key, obj["sha256"], sysid, identity)
        check("tampered ciphertext refused before decryption (SHA bound)", rc == 3 and "differs" in ev.get("refused", ""))
        tsha = sh(["shasum", "-a", "256", tampered]).stdout.split()[0]
        rc, ev, _ = restore(base_env, tampered, key, tsha, sysid, identity)
        check("tampered ciphertext fails authenticated decryption", rc == 3 and ev.get("decryption") == "FAIL")
        rc, ev, _ = restore(base_env, enc, key, obj["sha256"], sysid, wrong_identity)
        check("wrong identity fails decryption", rc == 3 and ev.get("decryption") == "FAIL")
        rc, ev, _ = restore(base_env, enc, key, obj["sha256"], "1234567890", identity)
        check("wrong production cluster id -> FAIL (binds another cluster)", rc == 3 and any("another cluster" in p for p in ev.get("problems", [])))

        for label, evil in (("\\connect", dump.replace(b"SET statement_timeout", b"\\connect postgres\nSET statement_timeout", 1)),
                            ("CREATE DATABASE", dump.replace(b"SET statement_timeout", b"CREATE DATABASE evil;\nSET statement_timeout", 1))):
            eenc, ekey = make_artifacts(root, evil, "sql", ts.replace("Z", "") [:-1] + "9Z", recipient)
            esha = sh(["shasum", "-a", "256", eenc]).stdout.split()[0]
            rc, ev, _ = restore(base_env, eenc, ekey, esha, sysid, identity)
            check(f"injected {label} refused before reaching psql; restore aborted, disposable container removed",
                  rc == 3 and "refused" in json.dumps(ev.get("restore", {})) and (ev.get("cleanup") or {}).get("container_removed") is True)
            os.unlink(eenc)

        src.q("teka_production", "INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('synthetic-25', 1770000000000)", user="teka_migrator")
        src.q("teka_production", "ALTER TABLE public.lesson_progress ADD COLUMN synthetic_flag boolean", user="teka_migrator")
        r = receipt(src_env, "db-identity")
        gate2 = os.path.join(root, "gate-after-change.json")
        open(gate2, "w").write(r.stdout)
        ev_plain = [f for f in os.listdir(root) if f.endswith(".evidence.json") and ".sql." in f]
        good_ev = None
        for f in ev_plain:
            e = json.load(open(os.path.join(root, f)))
            if e.get("result") == "PASS":
                good_ev = os.path.join(root, f)
        r = receipt(base_env, "validate", f"--object={os.path.join(root, 'object-sql.json')}", f"--source={src_path}",
                    f"--restore={good_ev}", f"--gate={gate2}", f"--expected-system-identifier={sysid}", "--accept-test-evidence")
        check("schema change after the backup -> gate refuses (new backup needed)", r.returncode == 3 and "changed since the backup" in r.stdout)
    finally:
        src.remove()
    after = docker_state()
    check("docker containers/networks/volumes identical to baseline", before == after,
          "" if before == after else json.dumps({k: sorted(set(after[k]) ^ set(before[k])) for k in before}))
    leftovers = [d for d in os.listdir(tmp)]
    check("no rehearsal work dir left behind", leftovers == [], str(leftovers))
    summary = {"utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "image": IMAGE, "crypto": "MOCK age/zstd (tests/mock_*.py)",
               "checks": len(RESULTS), "failed": [r["check"] for r in RESULTS if not r["ok"]], "results": RESULTS}
    json.dump(summary, open(os.path.join(work, "integration-summary.json"), "w"), indent=1)
    shutil.rmtree(root)
    print(f"INTEGRATION: {len(RESULTS) - len(summary['failed'])}/{len(RESULTS)} checks passed")
    return 0 if not summary["failed"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
