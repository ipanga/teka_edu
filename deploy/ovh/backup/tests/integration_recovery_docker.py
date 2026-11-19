#!/usr/bin/env python3
"""Cross-cluster FENCED recovery lab (local Docker only, two disposable OFFLINE PostgreSQL 17.11 clusters).

  python3 -I integration_recovery_docker.py --work <scratch dir> --node-modules <dir with drizzle-orm, pg, esbuild>

SOURCE cluster S: teka_production built by the REAL repository code (migrator, accepted curriculum, productionSeal;
recovery_source_seed.ts bundled with the repository's esbuild, run in an offline node container on S's loopback),
synthetic content with every guard live (fixtures/recovery_source_data.sql), then the September production acceptance
through the reviewed definers (owner_acceptance + attestation, published lessons) and real learning progress.
TARGET cluster T: the reviewed role model, an EMPTY teka_production, a sister database with a sentinel, an HBA with
no teka_app line. Crypto is REAL (age + zstd, synthetic identity; ssh-keygen Ed25519 synthetic owner keys); no key
or secret is printed or kept. Prints check names, codes, counts and timings only; never a row.
"""
import json
import os
import secrets
import shutil
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
BK = os.path.dirname(HERE)
REPO = os.path.abspath(os.path.join(BK, "..", "..", ".."))
BROKER = os.path.join(BK, "teka_db_recovery.py")
REHEARSAL = os.path.join(BK, "teka_restore_rehearsal.py")
FIXTURE = os.path.join(HERE, "fixtures", "recovery_source_data.sql")
SEED_TS = os.path.join(REPO, "tests", "recovery", "recovery_source_seed.ts")
IMAGE_ID = "sha256:858bb5e98eed02eb8cafbcdc007f9a65d1b613972028944a8ec2133ccaf80d27"
PY = sys.executable
RESULTS = []
TIMINGS = {}
CANARIES = (b"RCANARY", b"recovery-lab.invalid", b"AGE-SECRET-KEY", b"BEGIN OPENSSH PRIVATE KEY", b"scrypt:")
sys.path.insert(0, BK)
import teka_db_recovery as broker  # noqa: E402


def sh(args, data=None, env=None, timeout=1800):
    return subprocess.run(args, input=data, stdin=None if data is not None else subprocess.DEVNULL, capture_output=True, env=env, timeout=timeout)


def check(name, cond, detail=""):
    RESULTS.append({"check": name, "ok": bool(cond), "detail": str(detail)[:300]})
    print("%s: %s%s" % ("PASS" if cond else "FAIL", name, (" — " + str(detail)[:300]) if detail else ""), flush=True)
    return bool(cond)


def docker_state():
    return {"containers": sorted(sh(["docker", "ps", "-a", "--format", "{{.Names}}"]).stdout.decode().split()),
            "volumes": sorted(sh(["docker", "volume", "ls", "-q"]).stdout.decode().split())}


class Cluster:
    def __init__(self, label):
        self.name = "teka-dbrec-it-%s-%s" % (label, secrets.token_hex(3))

    def start(self):
        r = sh(["docker", "run", "-d", "--pull", "never", "--name", self.name, "--label", "teka.disposable=dbrec-it", "--network", "none",
                "--tmpfs", "/var/lib/postgresql/data:rw,size=1g", "--memory", "1g", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE_ID])
        assert r.returncode == 0, "cluster start failed"
        for _ in range(120):
            lg = sh(["docker", "logs", self.name])
            if b"init process complete" in lg.stdout + lg.stderr and sh(["docker", "exec", self.name, "pg_isready", "-q", "-U", "postgres"]).returncode == 0:
                break
            time.sleep(1)
        assert self.q("postgres", "SELECT 1") == "1", "cluster not ready"
        r = sh(["docker", "inspect", "-f", "{{.HostConfig.NetworkMode}}", self.name])
        assert r.stdout.decode().strip() == "none", "cluster not offline"

    def psql_argv(self, db="teka_production", user="postgres"):
        return ["docker", "exec", "-i", self.name, "psql", "-U", user, "-d", db]

    def q(self, db, sql, user="postgres"):
        r = sh(self.psql_argv(db, user) + ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=sqlstate"], data=sql.encode())
        if r.returncode != 0:
            codes = [l.split()[-1] for l in r.stderr.decode().splitlines() if "ERROR:" in l]
            return "ERROR %s" % ",".join(codes)
        return r.stdout.decode().strip()

    def sysid(self):
        return self.q("postgres", "SELECT system_identifier FROM pg_control_system()")

    def remove(self):
        sh(["docker", "rm", "-fv", self.name])


def run_broker(env, *args, timeout=3600):
    r = sh([PY, "-I", BROKER] + list(args), env=env, timeout=timeout)
    out = r.stdout.decode()
    OUTPUTS.append(r.stdout + r.stderr)
    refused = ""
    for l in out.splitlines():
        if l.startswith("RECOVERY_REFUSED="):
            refused = l.split("=", 1)[1]
    return r.returncode, out, refused


OUTPUTS = []


def main(argv):
    work = os.path.abspath(argv[argv.index("--work") + 1])
    nm = os.path.abspath(argv[argv.index("--node-modules") + 1])
    os.makedirs(work, mode=0o700, exist_ok=True)
    root = os.path.join(work, "dbrec-it-" + secrets.token_hex(3))
    os.makedirs(root, mode=0o700)
    open(os.path.join(root, ".teka-dbrec-disposable"), "w").close()
    open(os.path.join(root, ".teka-bkeg-disposable"), "w").close()
    keys = os.path.join(root, "keys")
    os.makedirs(keys, mode=0o700)
    files = os.path.join(root, "files")
    os.makedirs(files, mode=0o700)
    before = docker_state()
    S, T = Cluster("src"), Cluster("tgt")
    t_all = time.monotonic()
    try:
        # ------------------------------------------------------------------ the synthetic source (real code)
        t0 = time.monotonic()
        S.start()
        check("source: reviewed role model provisioned", S.q("postgres", "\n".join(broker.PROVISION_SQL)) == "")
        seed_js = os.path.join(root, "seed", "seed.cjs")
        os.makedirs(os.path.dirname(seed_js))
        r = sh([os.path.join(nm, ".bin", "esbuild"), SEED_TS, "--bundle", "--platform=node", "--format=cjs", "--target=node22", "--packages=external",
                "--log-level=error", '--define:import.meta.url="file:///w/scripts/db/recovery-seed.js"',
                '--define:import.meta.dirname="/w/tests/fixtures/editorial"', "--tsconfig=" + os.path.join(REPO, "tsconfig.json"), "--outfile=" + seed_js])
        check("seed bundled with the repository esbuild", r.returncode == 0, r.stderr.decode()[-200:])
        node_image = sh(["docker", "image", "inspect", "--format", "{{.Id}}", argv[argv.index("--node-image") + 1] if "--node-image" in argv else
                         "sha256:0e2646ab57e77b7a384a0cb59b6815b182c77e1f9c3ba36bd8435bd9c4e6680e"]).stdout.decode().strip()

        def seed(mode):
            r = sh(["docker", "run", "--rm", "--pull", "never", "--network", "container:" + S.name, "-v", REPO + ":/w:ro", "-v", nm + ":/node_modules:ro",
                    "-v", os.path.dirname(seed_js) + ":/seed:ro", "-w", "/w", "-e", "TEKA_DBREC_SEED_DISPOSABLE=1", "--read-only", "--tmpfs", "/tmp",
                    "--label", "teka.disposable=dbrec-it", node_image, "node", "/seed/seed.cjs", mode])
            lines = [l for l in r.stdout.decode().splitlines() if l.startswith("{")]
            return r.returncode, json.loads(lines[-1]) if lines else {"err": r.stderr.decode()[-300:]}
        rc, out = seed("base")
        check("source: REAL migrator (24), accepted curriculum, productionSeal -> canonical_production",
              rc == 0 and out.get("migrated", {}).get("total") == 24 and out.get("seal") == "sealed" and out.get("class") == "canonical_production", out)
        r = sh(S.psql_argv() + ["-X", "-q", "-v", "ON_ERROR_STOP=1"], data=open(FIXTURE, "rb").read())
        check("source: synthetic households / staff / sessions with every guard live", r.returncode == 0, r.stderr.decode()[-200:])
        rc, out = seed("editorial")
        check("source: production owner_acceptance + attestation via the reviewed definers; progress via the app's inserts",
              rc == 0 and out.get("decision") == "owner_acceptance" and out.get("scope") == "canonical_production"
              and out.get("counts", {}).get("attestation") == 1 and out.get("counts", {}).get("learning_session") == 1, out)
        s_sysid = S.sysid()
        TIMINGS["source_build_seconds"] = round(time.monotonic() - t0, 1)

        # ------------------------------------------------------------------ the target cluster
        T.start()
        check("target: reviewed role model + empty teka_production", T.q("postgres", "\n".join(broker.PROVISION_SQL)) == "")
        T.q("postgres", "CREATE DATABASE sister_sentinel;")
        T.q("sister_sentinel", "CREATE TABLE sentinel (id int PRIMARY KEY, v text); INSERT INTO sentinel VALUES (1, 'unrelated-app-sentinel');")
        sister0 = T.q("sister_sentinel", "SELECT md5(string_agg(s::text, ',')) FROM sentinel s")
        hba = "local all postgres trust\nlocal teka_production teka_migrator trust\n"
        sh(["docker", "exec", "-i", T.name, "sh", "-c", 'cat > "$PGDATA/pg_hba.conf"'], data=hba.encode())
        T.q("postgres", "SELECT pg_reload_conf();")
        check("target: HBA has no teka_app line (closed)", T.q("postgres", "SELECT count(*) FROM pg_hba_file_rules WHERE 'teka_app' = ANY(user_name) OR 'all' = ANY(user_name) AND auth_method <> 'reject' AND NOT ('postgres' = ANY(user_name))") == "0")
        t_sysid = T.sysid()
        check("two distinct clusters", s_sysid != t_sysid and s_sysid.isdigit() and t_sysid.isdigit())

        # ------------------------------------------------------------------ owner keys, config, crypto
        def keygen(name):
            p = os.path.join(keys, name)
            assert sh(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "lab", "-f", p]).returncode == 0
            return p
        owner_key, wrong_key = keygen("owner"), keygen("wrong")
        pub = open(owner_key + ".pub").read().split()
        signers = os.path.join(root, "allowed_signers")
        open(signers, "w").write('teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1" ssh-ed25519 %s\n' % pub[1])
        conf = os.path.join(root, "recovery.conf")
        open(conf, "w").write("ALLOWED_SIGNERS=%s\nALLOWED_SIGNERS_SHA256=%s\n" % (signers, broker.sha256_file(signers)))

        def sign(path, ns, key=owner_key):
            if os.path.exists(path + ".sig"):
                os.unlink(path + ".sig")
            assert sh(["ssh-keygen", "-q", "-Y", "sign", "-f", key, "-n", ns, path]).returncode == 0
            return path + ".sig"

        env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": root, "TEKA_DBREC_TEST_ROOT": root,
               "TEKA_DBREC_TEST_PSQL_SOURCE": " ".join(S.psql_argv()), "TEKA_DBREC_TEST_PSQL_ADMIN": " ".join(T.psql_argv()),
               "TEKA_DBREC_TEST_PSQL_MIGRATOR": " ".join(T.psql_argv(user="teka_migrator")), "TEKA_DBREC_TEST_STAGE_CONTAINER": T.name,
               "TEKA_DBREC_TEST_HOSTNAME": "teka-db-recovery-lab"}
        if "--diag" in argv:  # lab diagnostics: verbose psql errors kept under the disposable root, copied to <work>/diag
            env["TEKA_DBREC_TEST_KEEP_STDERR"] = "1"

        # ------------------------------------------------------------------ fence, dump, fence (FENCED lane)
        rc, out, ref = run_broker(env, "fence-identity", "--phase=t_dump", "--out=" + os.path.join(files, "unfenced.json"))
        check("fence-identity on an UNFENCED source reports fenced=false (exit 3)", rc == 3 and '"fenced": false' in out, ref)
        rc, out, _ = run_broker(env, "assess", "--t-dump=" + os.path.join(files, "unfenced.json"))
        check("assess: unfenced evidence -> HOLD", rc == 3 and '"HOLD"' in out)
        S.q("postgres", "ALTER DATABASE teka_production CONNECTION LIMIT 0; ALTER ROLE teka_app NOLOGIN; ALTER ROLE teka_migrator NOLOGIN;")
        t_dump = os.path.join(files, "t_dump.json")
        rc, out, ref = run_broker(env, "fence-identity", "--phase=t_dump", "--out=" + t_dump)
        check("fence-identity T_dump: fenced (connection limit 0, both login roles NOLOGIN, no backend)", rc == 0 and '"fenced": true' in out, ref)
        plain = os.path.join(files, "teka_production.dump")
        r = subprocess.run(["docker", "exec", S.name, "pg_dump", "-U", "postgres", "-d", "teka_production", "-Fc"], stdin=subprocess.DEVNULL, capture_output=True)
        open(plain, "wb").write(r.stdout)
        check("custom-format dump of the fenced source", r.returncode == 0 and r.stdout[:5] == b"PGDMP")
        time.sleep(1.2)
        t_final = os.path.join(files, "t_final.json")
        rc, out, ref = run_broker(env, "fence-identity", "--phase=t_final", "--out=" + t_final)
        check("fence-identity T_final: still fenced", rc == 0, ref)
        rc, out, _ = run_broker(env, "assess", "--t-dump=" + t_dump, "--t-final=" + t_final)
        check("assess T_dump == T_final -> ADOPTABLE", rc == 0 and '"ADOPTABLE"' in out)
        identity = os.path.join(keys, "age-identity.txt")
        r = sh(["age-keygen", "-o", identity])
        recipient = [l for l in r.stderr.decode().splitlines() if l.startswith("Public key:")][0].split()[-1]
        zst, enc = plain + ".zst", os.path.join(files, "teka_production_20261119T000000Z.dump.zst.age")
        check("real zstd + age (synthetic identity)", sh(["zstd", "-q", "-19", plain, "-o", zst]).returncode == 0
              and sh(["age", "-r", recipient, "-o", enc, zst]).returncode == 0)
        os.unlink(zst)
        point = os.path.join(files, "point.json")
        release_sha = sh(["git", "-C", REPO, "rev-parse", "HEAD"]).stdout.decode().strip()
        rc, out, ref = run_broker(env, "write-recovery-point", "--t-dump=" + t_dump, "--t-final=" + t_final, "--archive=" + plain, "--ciphertext=" + enc,
                                  "--release-sha=" + release_sha, "--out=" + point, "--object-key=postgresql/teka_production/teka_production_20261119T000000Z.dump.zst.age")
        check("S1 recovery point written (interval evidence derived: fenced_equal)", rc == 0, ref)
        os.unlink(plain)
        point_sig = sign(point, broker.NS_POINT)
        plain2 = os.path.join(files, "decrypted.dump")
        rc, out, ref = run_broker(env, "decrypt", "--point=" + point, "--point-sig=" + point_sig, "--encrypted=" + enc, "--identity=" + identity, "--out=" + plain2)
        check("decrypt: ciphertext SHA bound before age -d, plaintext SHA == S1", rc == 0, ref)

        # ------------------------------------------------------------------ bundle (reference + quarantine)
        bundle = os.path.join(files, "bundle")
        t0 = time.monotonic()
        rc, out, ref = run_broker(env, "build-bundle", "--point=" + point, "--point-sig=" + point_sig, "--archive=" + plain2, "--t-dump=" + t_dump,
                                  "--t-final=" + t_final, "--migrations=" + os.path.join(REPO, "src/server/db/migrations"), "--out=" + bundle)
        TIMINGS["bundle_seconds"] = round(time.monotonic() - t0, 1)
        check("bundle: reference from the exact migrations == source catalog; archive inventory exact; quarantine content == S1", rc == 0, ref or out[-300:])
        if rc != 0:
            raise SystemExit("bundle failed")
        bdoc = json.load(open(os.path.join(bundle, "bundle.json")))
        check("reference catalog (python drizzle-equivalent) == source catalog (REAL drizzle migrator)",
              bdoc["reference"]["catalog_digest"] == json.load(open(t_dump))["catalog_digest"])

        # ------------------------------------------------------------------ negatives before any mutation (T4)
        def prepare():
            rc, out, ref = run_broker(env, "prepare-target")
            return rc, (json.loads(out.splitlines()[0]) if rc == 0 else {}), ref

        rc, prep, ref = prepare()
        check("prepare-target: empty DB, role model, closed HBA, fresh nonce", rc == 0 and prep.get("system_identifier") == t_sysid, ref)

        def authorize(nonce, sysid=t_sysid, host="teka-db-recovery-lab", statement=broker.TARGET_STATEMENT, b=bundle, name="auth.json", key=owner_key,
                      ns=broker.NS_TARGET):
            path = os.path.join(files, name)
            if os.path.exists(path):
                os.unlink(path)
            rc, out, ref = run_broker(env, "write-target-authorization", "--point=" + point, "--bundle=" + b, "--target-hostname=" + host,
                                      "--target-system-identifier=" + sysid, "--nonce=" + nonce, "--statement=" + statement, "--out=" + path)
            assert rc == 0, ref
            return path, sign(path, ns, key)

        def adopt(auth, sig, extra_env=None, p=point, psig=None, b=bundle, extra=()):
            e2 = dict(env, **(extra_env or {}))
            return run_broker(e2, "adopt", "--point=" + p, "--point-sig=" + (psig or point_sig), "--authorization=" + auth,
                              "--authorization-sig=" + sig, "--bundle=" + b, *extra)

        def consumed():
            d = os.path.join(root, "state", "consumed")
            return len(os.listdir(d)) if os.path.isdir(d) else 0

        def target_empty():
            return T.q("teka_production", "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema','pg_toast') AND n.nspname !~ '^pg_(toast_)?temp_'") == "0"

        nonce = prep["nonce"]
        a, s = authorize(nonce, key=wrong_key)
        rc, out, ref = adopt(a, s)
        check("T4 wrong signing key refused, nothing consumed", rc == 3 and ref == "signature_invalid" and consumed() == 0, ref)
        a, s = authorize(nonce, ns="teka-release-approval@v1")
        rc, out, ref = adopt(a, s)
        check("T4 P3 release namespace refused", rc == 3 and ref == "signature_invalid", ref)
        a, s = authorize(nonce)
        data = open(a, "rb").read()
        open(a, "wb").write(data.replace(b'"operation": "adopt"', b'"operation": "adopt" '))
        rc, out, ref = adopt(a, s)
        check("T4 modified record bytes refused (canonical form / signature)", rc == 3 and ref in ("record_not_canonical", "signature_invalid"), ref)
        a, s = authorize(nonce, host="other-host")
        rc, out, ref = adopt(a, s)
        check("T4 other host refused", rc == 3 and ref == "authorization_binds_other_host", ref)
        a, s = authorize(nonce, sysid="1234567890123")
        rc, out, ref = adopt(a, s)
        check("T4 other cluster (system identifier) refused", rc == 3 and ref == "authorization_binds_other_preparation", ref)
        a, s = authorize("ab" * 16)
        rc, out, ref = adopt(a, s)
        check("T4 other nonce refused", rc == 3 and ref == "authorization_binds_other_preparation", ref)
        a, s = authorize(nonce)
        rec = json.load(open(a))
        rec["statement"] = "I approve."
        os.unlink(a)
        open(a, "wb").write(broker.canonical_json(rec))
        s = sign(a, broker.NS_TARGET)
        rc, out, ref = adopt(a, s)
        check("T4 statement not the exact owner statement refused", rc == 3 and ref == "target_shape", ref)
        a, s = authorize(nonce)
        rc, out, ref = adopt(a, s, extra_env={"TEKA_DBREC_TEST_NOW": "2030-01-01T00:00:00Z"})
        check("T4 expired authorization refused", rc == 3 and ref == "target_expired_or_future", ref)
        open(os.path.join(root, "pin-bad.conf"), "w").write("x")
        good_conf = open(conf).read()
        open(conf, "w").write("ALLOWED_SIGNERS=%s\nALLOWED_SIGNERS_SHA256=%s\n" % (signers, "0" * 64))
        rc, out, ref = adopt(a, s)
        check("T4 allowed_signers pin mismatch refused", rc == 3 and ref == "signers_pin_mismatch", ref)
        open(conf, "w").write(good_conf)
        tampered = os.path.join(files, "bundle-tampered")
        shutil.copytree(bundle, tampered)
        victim = sorted(os.listdir(os.path.join(tampered, "data")))[3]
        with open(os.path.join(tampered, "data", victim), "r+b") as fh:
            fh.seek(30)
            b0 = fh.read(1)
            fh.seek(30)
            fh.write(bytes([b0[0] ^ 1]))
        rc, out, ref = adopt(a, s, b=tampered)
        check("T4 tampered bundle data file refused before any mutation", rc == 3 and ref == "bundle_file_sha_mismatch" and consumed() == 0, ref)
        # Attested-only evidence (owner signs a point that is not fenced_equal): HOLD at adoption.
        weak = json.load(open(point))
        weak["interval_evidence"] = "owner_attested"
        weak_path = os.path.join(files, "point-attested.json")
        open(weak_path, "wb").write(broker.canonical_json(weak))
        weak_sig = sign(weak_path, broker.NS_POINT)
        rc, out, ref = adopt(a, s, p=weak_path, psig=weak_sig)
        check("T3 owner-attested-only interval evidence -> HOLD (signature alone is never evidence)", rc == 3 and ref == "hold_interval_evidence_not_fenced", ref)
        check("T4/T3 refusals left the target empty and consumed nothing", target_empty() and consumed() == 0)

        # ------------------------------------------------------------------ T6 injected failure at every phase -> empty
        for ph in (10, 20, 30, 40, 50, 60, 70, 80, 90):
            if ph != 10:
                rc, prep, ref = prepare()
            a, s = authorize(prep["nonce"], name="auth-f%d.json" % ph)
            rc, out, ref = adopt(a, s, extra_env={"TEKA_DBREC_TEST_INJECT": "fail:%d" % ph})
            res = json.loads(out.splitlines()[0]) if out.strip().startswith("{") else {}
            check("T6 injected failure at phase %d -> ROLLED_BACK, target empty" % ph,
                  rc == 3 and res.get("adopt") == "ROLLED_BACK" and res.get("code") == "TR099" and target_empty(), res)
        # ------------------------------------------------------------------ T7 timeout: the backend is terminated
        rc, prep, ref = prepare()
        a, s = authorize(prep["nonce"], name="auth-timeout.json")
        rc, out, ref = adopt(a, s, extra_env={"TEKA_DBREC_TEST_INJECT": "sleep:40:60"}, extra=("--max-seconds=12",))
        res = json.loads(out.splitlines()[0]) if out.strip().startswith("{") else {}
        check("T7 wall-clock timeout -> backend terminated, ROLLED_BACK, target empty",
              rc == 3 and res.get("adopt") == "ROLLED_BACK" and res.get("code") == "timeout" and target_empty(), res)
        rc, out, _ = run_broker(env, "status")
        check("status after the timeout resolves to 'empty' (no ambiguous state)", '"status": "empty"' in out, out[:200])

        # ------------------------------------------------------------------ happy path (with source-file replacement)
        rc, prep, ref = prepare()
        auth_ok, sig_ok = authorize(prep["nonce"], name="auth-ok.json")
        replaced = {}

        def replace_later():
            time.sleep(3)
            f = os.path.join(bundle, "data", sorted(os.listdir(os.path.join(bundle, "data")))[5])
            replaced["file"] = f
            replaced["orig"] = open(f, "rb").read()
            open(f, "wb").write(b"PGCOPY\n\xff\r\n\x00garbage-after-verification")
        th = threading.Thread(target=replace_later)
        th.start()
        t0 = time.monotonic()
        rc, out, ref = adopt(auth_ok, sig_ok, extra_env={"TEKA_DBREC_TEST_INJECT": "sleep:10:6"})
        TIMINGS["adopt_and_verify_seconds"] = round(time.monotonic() - t0, 1)
        th.join()
        open(replaced["file"], "wb").write(replaced["orig"])
        first = json.loads(out.splitlines()[0]) if out.strip().startswith("{") else {}
        check("ADOPT committed in one transaction (bundle file replaced mid-run had no effect: private copy)", first.get("adopt") == "COMMITTED", first)
        check("VERIFY PASS (catalog == reference, content == S1, RLS denies teka_app without context, HBA closed)",
              rc == 0 and "RECOVERY_VERIFY=PASS" in out, out[-400:])
        TIMINGS["adopt_transaction_seconds"] = first.get("seconds")

        # ------------------------------------------------------------------ independent assertions on T
        q = lambda sql, user="postgres": T.q("teka_production", sql, user)  # noqa: E731
        check("T9 class canonical_production; seal bound to the TARGET cluster by teka_migrator (derived by the unchanged guard)",
              q("SELECT teka_database_purpose_class() || '|' || (system_identifier = (SELECT system_identifier::text FROM pg_control_system()))::text || '|' || sealed_by FROM database_purpose")
              == "canonical_production|true|teka_migrator")
        check("T9 the source seal row was never loaded (one row, not the source cluster)",
              q("SELECT count(*) || '|' || bool_and(system_identifier <> '%s') FROM database_purpose" % s_sysid) == "1|true")
        def src_digest(sql):
            return S.q("teka_production", sql)
        for t in ("auth_user", "auth_account", "auth_two_factor", "auth_mfa_state", "auth_security_state", "staff_role_grant", "household",
                  "household_membership", "child_profile", "child_grant", "child_enrollment", "invitation_child_grant", "learning_session",
                  "activity_event", "session_day_binding", "monthly_package", "package_revision", "lesson_revision", "owner_decision",
                  "owner_decision_attestation", "editorial_presentation", "editorial_qa_gate", "published_lesson", "audit_event", "mail_outbox",
                  "curriculum_revision", "lesson_slot"):
            sql = "SET TimeZone='UTC'; SELECT count(*) || ':' || coalesce(md5(string_agg(x::text, '' ORDER BY x::text)), '') FROM %s x" % t
            check("content preserved exactly: %s" % t, src_digest(sql) == q(sql) and not q(sql).startswith("ERROR"))
        check("editorial hashes preserved (manifest / content SHA-256 bound and recomputable)",
              q("SELECT bool_and(manifest_sha256 = teka_jsonb_sha256(manifest)) FROM package_revision") == "t"
              and q("SELECT bool_and(content_sha256 = teka_jsonb_sha256(content)) FROM lesson_revision") == "t")
        check("family availability of the accepted production lessons holds on the new cluster",
              q("SELECT count(*) FILTER (WHERE teka_lesson_revision_is_publishable(id)) || '/' || count(*) FROM lesson_revision") ==
              src_digest("SELECT count(*) FILTER (WHERE teka_lesson_revision_is_publishable(id)) || '/' || count(*) FROM lesson_revision"))
        check("sessions, step-ups, permits, challenges, pending factors, verification values: all 0",
              q("SELECT (SELECT count(*) FROM auth_session) + (SELECT count(*) FROM auth_step_up) + (SELECT count(*) FROM auth_session_permit) + (SELECT count(*) FROM auth_mfa_challenge) + (SELECT count(*) FROM auth_mfa_pending_factor) + (SELECT count(*) FROM auth_verification)") == "0")
        check("pending invitation expired (native terminal state); accepted invitation kept",
              q("SELECT string_agg(status || ':' || (retired_at IS NOT NULL)::text, ',' ORDER BY id) FROM household_invitation") == "accepted:false,expired:true")
        check("sequences continue after the restored values",
              q("SELECT last_value FROM editorial_publication_event_id_seq") == src_digest("SELECT last_value FROM editorial_publication_event_id_seq"))
        check("all triggers enabled 'O'; 12 tables ENABLE + FORCE RLS",
              q("SELECT count(*) FILTER (WHERE tgenabled <> 'O') FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT tgisinternal") == "0"
              and q("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND relrowsecurity AND relforcerowsecurity") == "12")
        check("no CREATE on public for teka_authz / teka_editor / teka_app after COMMIT",
              q("SELECT has_schema_privilege('teka_authz','public','CREATE') OR has_schema_privilege('teka_editor','public','CREATE') OR has_schema_privilege('teka_app','public','CREATE')") == "f")
        # RLS: real context with a NEW session (the old ones no longer exist).
        new_sid = q("INSERT INTO auth_session (token, user_id, expires_at, teka_assurance, teka_lifetime, teka_authenticated_at, teka_last_activity_at, teka_credential_version, teka_proof_security_epoch) "
                    "SELECT 'fresh-lab-token', st.user_id, now() + interval '1 hour', 'password', 'parent_sliding', statement_timestamp(), statement_timestamp(), st.credential_version, st.security_epoch "
                    "FROM auth_security_state st WHERE st.user_id = 'a0000000-0000-4000-8000-000000000001' RETURNING id")
        ctx = ("BEGIN; SET LOCAL ROLE teka_app; SELECT set_config('teka.session_id', '%s', true), set_config('teka.user_id', '%s', true), "
               "set_config('teka.ctx_xact', pg_current_xact_id()::text, true) \\g /dev/null\n SELECT %s; COMMIT;")
        own = q(ctx % (new_sid, "a0000000-0000-4000-8000-000000000001", "(SELECT count(*) FROM child_profile) || '|' || (SELECT count(*) FROM child_profile WHERE household_id = 'd0000000-0000-4000-8000-000000000002') || '|' || (SELECT count(*) FROM learning_session)"))
        check("RLS positive: owner of H1 with a fresh session sees H1's 2 children and its progress; 0 of H2", own == "2|0|1", own)
        old = q(ctx % ("40000000-0000-4000-8000-000000000001", "a0000000-0000-4000-8000-000000000001", "(SELECT count(*) FROM child_profile) || '|' || (SELECT count(*) FROM household)"))
        check("old (pre-recovery) parent session context -> no access", old == "0|0", old)
        other = q(ctx % (new_sid, "a0000000-0000-4000-8000-000000000002", "(SELECT count(*) FROM child_profile)"))
        check("session of H1's adult presented as H2's adult -> no access", other == "0", other)
        stale = q(ctx % ("40000000-0000-4000-8000-000000000004", "a0000000-0000-4000-8000-000000000004",
                         "public.teka_editorial_create_package('2026-10', array['PS','GS'])"))
        check("old staff session + its step-up cannot act (editorial definer refuses with its own code)", stale == "ERROR TKE01", stale)
        check("unrelated sister database unchanged", T.q("sister_sentinel", "SELECT md5(string_agg(s::text, ',')) FROM sentinel s") == sister0)
        check("teka_app cannot log in before the owner opens HBA (no-op start)", sh(T.psql_argv(user="teka_app") + ["-c", "SELECT 1"]).returncode != 0)

        # ------------------------------------------------------------------ replay (T5)
        rc, out, ref = adopt(auth_ok, sig_ok)
        check("T5 replay of the consumed authorization refused", rc == 3 and ref == "authorization_already_consumed", ref)
        shutil.rmtree(os.path.join(root, "state", "consumed"))
        os.makedirs(os.path.join(root, "state", "consumed"), mode=0o700)
        rc, out, ref = adopt(auth_ok, sig_ok)
        check("T5 marker deleted: still refused (single-use preparation used, target not empty)", rc == 3 and ref in ("target_not_prepared", "target_not_preparable"), ref)
        rc, out, ref = prepare()
        check("prepare-target refuses a non-empty target", rc == 3 and ref == "target_not_preparable", ref)

        # ------------------------------------------------------------------ open-check
        rc, out, _ = run_broker(env, "open-check", "--point=" + point, "--t-final=" + t_final)
        check("open-check without a T_open fence record -> HOLD", rc == 3 and "t_open_missing" in out)
        t_open = os.path.join(files, "t_open.json")
        run_broker(env, "fence-identity", "--phase=t_open", "--out=" + t_open)
        rc, out, _ = run_broker(env, "open-check", "--point=" + point, "--t-final=" + t_final, "--t-open=" + t_open)
        check("open-check before the e-mail verification TTL elapsed since the fence -> HOLD", rc == 3 and "email_verification_ttl_not_elapsed" in out)
        later = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 25 * 3600))
        rc, out, _ = run_broker(dict(env, TEKA_DBREC_TEST_NOW=later), "open-check", "--point=" + point, "--t-final=" + t_final, "--t-open=" + t_open)
        check("open-check with T_open == T_final, still fenced, TTL elapsed -> OPEN_READY", rc == 0 and "RECOVERY_OPEN=OPEN_READY" in out, out[-300:])
        sh(["docker", "exec", "-i", T.name, "sh", "-c", 'cat >> "$PGDATA/pg_hba.conf"'], data=b"local teka_production teka_app trust\n")
        T.q("postgres", "SELECT pg_reload_conf();")
        check("owner opens HBA (separate act): teka_app logs in, class canonical_production",
              T.q("teka_production", "SELECT teka_database_purpose_class()", user="teka_app") == "canonical_production")

        # ------------------------------------------------------------------ T2 post-dump writes on the source -> HOLD
        def mutate_and_assess(label, sql):
            S.q("postgres", "ALTER ROLE teka_migrator LOGIN;")
            S.q("teka_production", sql)
            S.q("postgres", "ALTER ROLE teka_migrator NOLOGIN;")
            p = os.path.join(files, "t_final-%s.json" % label)
            rc, out, ref = run_broker(env, "fence-identity", "--phase=t_final", "--out=" + p)
            rc2, out2, _ = run_broker(env, "assess", "--t-dump=" + t_dump, "--t-final=" + p)
            rc3, out3, ref3 = run_broker(env, "write-recovery-point", "--t-dump=" + t_dump, "--t-final=" + p, "--archive=" + plain2, "--ciphertext=" + enc,
                                         "--release-sha=" + release_sha, "--out=" + os.path.join(files, "p-%s.json" % label))
            check("T2 post-dump %s -> HOLD (assess) and no recovery point" % label,
                  rc == 0 and rc2 == 3 and "source_changed_between_fences" in out2 and rc3 == 3 and ref3 == "hold_source_changed_between_fences", ref3)
        mutate_and_assess("child-grant-revoke", "UPDATE child_grant SET revoked_at = now(), revoked_by_user_id = 'a0000000-0000-4000-8000-000000000001' WHERE id = '30000000-0000-4000-8000-000000000001'")
        mutate_and_assess("staff-grant-revoke", "UPDATE staff_role_grant SET revoked_at = now(), revoked_by_operator = 'lab', revoke_reason = 'lab' WHERE id = 'c0000000-0000-4000-8000-000000000005'")
        mutate_and_assess("session-deletion", "DELETE FROM auth_session WHERE id = '40000000-0000-4000-8000-000000000002'")
        mutate_and_assess("child-archive", "UPDATE child_profile SET archived_at = now(), version = version + 1 WHERE id = 'f0000000-0000-4000-8000-000000000003'")
        mutate_and_assess("acl-change", "GRANT SELECT ON public.academic_year TO teka_authz")

        # ------------------------------------------------------------------ T8 hostile / divergent archives
        S.q("postgres", "ALTER DATABASE teka_production CONNECTION LIMIT 16;")
        S.q("postgres", "CREATE DATABASE teka_hostile TEMPLATE teka_production;")
        S.q("teka_hostile", "SELECT lo_create(0);")
        hostile = os.path.join(files, "hostile.dump")
        open(hostile, "wb").write(subprocess.run(["docker", "exec", S.name, "pg_dump", "-U", "postgres", "-d", "teka_hostile", "-Fc"], stdin=subprocess.DEVNULL, capture_output=True).stdout)
        hp = dict(json.load(open(point)))
        hp["archive"] = dict(hp["archive"], plaintext_sha256=broker.sha256_file(hostile), plaintext_bytes=os.path.getsize(hostile))
        hpath = os.path.join(files, "point-hostile.json")
        open(hpath, "wb").write(broker.canonical_json(hp))
        hsig = sign(hpath, broker.NS_POINT)
        rc, out, ref = run_broker(env, "build-bundle", "--point=" + hpath, "--point-sig=" + hsig, "--archive=" + hostile, "--t-dump=" + t_dump,
                                  "--t-final=" + t_final, "--migrations=" + os.path.join(REPO, "src/server/db/migrations"), "--out=" + os.path.join(files, "bundle-h1"))
        check("T8 archive with an extra data category (large object) refused by the native TOC inventory", rc == 3 and ref == "archive_data_entry_refused", ref)
        S.q("postgres", "DROP DATABASE teka_hostile;")
        S.q("postgres", "CREATE DATABASE teka_hostile TEMPLATE teka_production;")
        S.q("teka_hostile", "UPDATE child_profile SET preferred_name = 'RCANARY changed', version = version + 1 WHERE id = 'f0000000-0000-4000-8000-000000000002'")
        open(hostile, "wb").write(subprocess.run(["docker", "exec", S.name, "pg_dump", "-U", "postgres", "-d", "teka_hostile", "-Fc"], stdin=subprocess.DEVNULL, capture_output=True).stdout)
        hp["archive"] = dict(hp["archive"], plaintext_sha256=broker.sha256_file(hostile), plaintext_bytes=os.path.getsize(hostile))
        os.unlink(hpath)
        open(hpath, "wb").write(broker.canonical_json(hp))
        hsig = sign(hpath, broker.NS_POINT)
        rc, out, ref = run_broker(env, "build-bundle", "--point=" + hpath, "--point-sig=" + hsig, "--archive=" + hostile, "--t-dump=" + t_dump,
                                  "--t-final=" + t_final, "--migrations=" + os.path.join(REPO, "src/server/db/migrations"), "--out=" + os.path.join(files, "bundle-h2"))
        check("T8 archive whose content differs from the fenced source refused (quarantine manifest != S1)", rc == 3 and ref == "hold_archive_content_differs_from_fenced_source", ref)
        S.q("postgres", "DROP DATABASE teka_hostile;")

        # ------------------------------------------------------------------ HOLD lane: closed quarantine only (existing tool)
        hold_env = {"PATH": env["PATH"], "HOME": root, "TMPDIR": root, "TEKA_BKEG_TEST_ROOT": root}
        ev = os.path.join(files, "hold-rehearsal.json")
        r = sh([PY, "-I", REHEARSAL, "--encrypted=" + enc, "--key=postgresql/teka_production/teka_production_20261119T000000Z.dump.zst.age",
                "--expected-sha256=" + broker.sha256_file(enc), "--expected-system-identifier=" + s_sysid, "--identity=" + identity,
                "--evidence-out=" + ev, "--image=" + IMAGE_ID], env=hold_env, timeout=1800)
        hev = json.load(open(ev)) if os.path.exists(ev) else {}
        check("HOLD lane: the same backup restores only into the closed quarantine (class 'closed', removed afterwards)",
              r.returncode == 0 and (hev.get("restored") or {}).get("purpose_class") == "closed" and (hev.get("cleanup") or {}).get("container_removed") is True,
              hev.get("refused") or hev.get("problems"))

        # ------------------------------------------------------------------ privacy (T11)
        blob = b"".join(OUTPUTS) + open(os.path.join(root, "state", "receipts.jsonl"), "rb").read()
        check("T11 broker outputs and receipts carry no row content, address, key or credential canary",
              not any(c in blob for c in CANARIES), [c.decode() for c in CANARIES if c in blob])
        check("T11 receipts are codes / counts / digests only", all(set(json.loads(l)) <= {"schema", "at", "verb", "result", "test_mode", "authorization_sha256", "recovery_point_sha256",
                                                                                         "bundle_sha256", "code", "last_phase", "seconds", "workdir_removed", "problems",
                                                                                         "catalog_digest", "reasons", "system_identifier"}
                                                                     for l in open(os.path.join(root, "state", "receipts.jsonl"))))
    finally:
        S.remove()
        T.remove()
    leftovers = [n for n in sh(["docker", "ps", "-a", "--filter", "label=teka.disposable", "--format", "{{.Names}}"]).stdout.decode().split() if n.startswith("teka-dbrec-")]
    check("no disposable recovery container left", leftovers == [], leftovers)
    after = docker_state()
    check("docker containers / volumes identical to the baseline", before == after)
    TIMINGS["total_seconds"] = round(time.monotonic() - t_all, 1)
    summary = {"utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "image": IMAGE_ID, "crypto": "REAL age + zstd + ssh-keygen ed25519 (synthetic keys)",
               "checks": len(RESULTS), "failed": [r["check"] for r in RESULTS if not r["ok"]], "timings": TIMINGS, "results": RESULTS}
    with open(os.path.join(work, "recovery-integration-summary.json"), "w") as fh:
        json.dump(summary, fh, indent=1)
    if "--diag" in argv:
        os.makedirs(os.path.join(work, "diag"), exist_ok=True)
        for f in os.listdir(root):
            if f.startswith("psql-stderr-"):
                shutil.copy(os.path.join(root, f), os.path.join(work, "diag", f))
    shutil.rmtree(root)
    print("TIMINGS: %s" % json.dumps(TIMINGS, sort_keys=True))
    print("RECOVERY INTEGRATION: %d/%d checks passed" % (len(RESULTS) - len(summary["failed"]), len(RESULTS)))
    return 0 if not summary["failed"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
