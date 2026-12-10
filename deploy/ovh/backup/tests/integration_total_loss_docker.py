#!/usr/bin/env python3
"""Total-loss lab: Teka-only PG17 primary + OFF-HOST synchronous standby; the primary is annihilated, the standby is
isolated, gated, promoted, and the UNCHANGED reviewed FENCED broker adopts it into a NEW cluster (distinct sysid).

  python3 -I integration_total_loss_docker.py --work <scratch dir> --node-modules <dir with drizzle-orm, pg, esbuild> [--node-image <local image>]

Local Docker only, synthetic data only, no real key / owner statement / infrastructure. Containers, the volumes and the
internal network are labelled `teka.disposable=dbrec-tl` and removed at the end. Prints check names, codes, counts and
timings only; never a row. Crypto is REAL (openssl Ed25519 lab CA + TLS 1.3 certificates, age + zstd, ssh-keygen
Ed25519 lab keys, Better Auth's own hashPassword / verifyPassword). See RECOVERY_RUNBOOK.md §9 for what this does and
does not prove.

Gate order (fail early): every controlled write is journalled by the INDEPENDENT witness (intent before dispatch,
bound xid before COMMIT, applied only after the witness itself verified the standby). UNCERTAIN attempts are RESOLVED
before the primary is destroyed, by the witness's own standby proof (never an assumed rollback). After the loss the
production-mode decision runs FIRST on the isolated standby and aborts the lab on HOLD (no promotion, no generation,
no adoption). Negatives then run on witness SNAPSHOTS (pending intents, unbound intent, removed tail line, crash
before tip publication, stale / foreign-key / unsupported tips) against the same live candidate facts, and each
proves the generation marker was NOT created.
"""
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
BK = os.path.dirname(HERE)
REPO = os.path.abspath(os.path.join(BK, "..", "..", ".."))
BROKER = os.path.join(BK, "teka_db_recovery.py")
FIXTURE = os.path.join(HERE, "fixtures", "recovery_source_data.sql")
SEED_TS = os.path.join(REPO, "tests", "recovery", "recovery_source_seed.ts")
WRITER_TS = os.path.join(REPO, "tests", "recovery", "total_loss_writer.ts")
IMAGE_ID = "sha256:858bb5e98eed02eb8cafbcdc007f9a65d1b613972028944a8ec2133ccaf80d27"
NODE_IMAGE = "sha256:0e2646ab57e77b7a384a0cb59b6815b182c77e1f9c3ba36bd8435bd9c4e6680e"
LABEL = "teka.disposable=dbrec-tl"
PY = sys.executable
RESULTS = []
TIMINGS = {}
OUTPUTS = []
CANARIES = (b"RCANARY", b"recovery-lab.invalid", b"AGE-SECRET-KEY", b"BEGIN OPENSSH PRIVATE KEY", b"BEGIN PRIVATE KEY", b"scrypt:")
sys.path.insert(0, BK)
sys.path.insert(0, HERE)
import teka_db_recovery as broker  # noqa: E402
import total_loss_gate as gate  # noqa: E402
import total_loss_witness as twit  # noqa: E402

TAG = secrets.token_hex(3)
NET = "teka-dbrec-tl-net-" + TAG
P1 = "a0000000-0000-4000-8000-000000000001"
P2 = "a0000000-0000-4000-8000-000000000002"
CARER = "a0000000-0000-4000-8000-000000000003"
DELETABLE = "a0000000-0000-4000-8000-000000000006"
WITNESS_EPOCH = 1
SECRETS = []  # per-run fictional passwords + their verifiers: must never appear in any output, receipt or record


def sh(args, data=None, env=None, timeout=1800):
    return subprocess.run(args, input=data, stdin=None if data is not None else subprocess.DEVNULL, capture_output=True, env=env, timeout=timeout)


def check(name, cond, detail=""):
    RESULTS.append({"check": name, "ok": bool(cond), "detail": str(detail)[:300]})
    print("%s: %s%s" % ("PASS" if cond else "FAIL", name, (" — " + str(detail)[:300]) if detail else ""), flush=True)
    return bool(cond)


def docker_state():
    return {"containers": sorted(sh(["docker", "ps", "-a", "--format", "{{.Names}}"]).stdout.decode().split()),
            "volumes": sorted(sh(["docker", "volume", "ls", "-q"]).stdout.decode().split()),
            "networks": sorted(sh(["docker", "network", "ls", "--format", "{{.Name}}"]).stdout.decode().split())}


class Node:
    """A disposable PG 17.11 container. `volume` (standby) keeps PGDATA across the isolation restart."""

    def __init__(self, label, volume=None):
        self.name = "teka-dbrec-tl-%s-%s" % (label, secrets.token_hex(3))
        self.volume = volume

    def run(self, network, alias=None, args=(), entry=None, env=()):
        a = ["docker", "run", "-d", "--pull", "never", "--name", self.name, "--label", LABEL, "--network", network, "--memory", "1g"]
        if alias:
            a += ["--network-alias", alias]
        if self.volume:
            a += ["-v", self.volume + ":/var/lib/postgresql/data", "-e", "PGDATA=/var/lib/postgresql/data/pgdata"]
        else:
            a += ["--tmpfs", "/var/lib/postgresql/data:rw,size=1g", "-e", "POSTGRES_HOST_AUTH_METHOD=trust"]
        for e in env:
            a += ["-e", e]
        if entry:
            a += ["--entrypoint", entry]
        r = sh(a + [IMAGE_ID] + list(args))
        assert r.returncode == 0, "start failed %s" % r.stderr.decode()[-300:]

    def wait(self, fresh=False):
        for _ in range(120):
            lg = sh(["docker", "logs", self.name])
            ok = (not fresh) or b"init process complete" in lg.stdout + lg.stderr
            if ok and sh(["docker", "exec", self.name, "pg_isready", "-q", "-U", "postgres"]).returncode == 0 and self.q("postgres", "SELECT 1") == "1":
                return
            time.sleep(1)
        raise AssertionError("not ready: " + self.name)

    def psql_argv(self, db="teka_production", user="postgres"):
        return ["docker", "exec", "-i", self.name, "psql", "-U", user, "-d", db]

    def q(self, db, sql, user="postgres"):
        r = sh(self.psql_argv(db, user) + ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=sqlstate"], data=sql.encode())
        if r.returncode != 0:
            codes = [l.split()[-1] for l in r.stderr.decode().splitlines() if "ERROR:" in l or "FATAL:" in l]
            return "ERROR %s" % ",".join(codes)
        return r.stdout.decode().strip()

    def put(self, src, dst):
        assert sh(["docker", "cp", src, self.name + ":" + dst]).returncode == 0
        assert sh(["docker", "exec", "-u", "root", self.name, "sh", "-c", "chown postgres:postgres '%s' && chmod 600 '%s'" % (dst, dst)]).returncode == 0

    def write(self, path_expr, text, append=False):
        r = sh(["docker", "exec", "-i", "-u", "postgres", self.name, "sh", "-c", 'cat %s "%s"' % (">>" if append else ">", path_expr)], data=text.encode())
        assert r.returncode == 0, r.stderr.decode()[-200:]

    def sysid(self):
        return self.q("postgres", "SELECT system_identifier FROM pg_control_system()")

    def network(self):
        return sh(["docker", "inspect", "-f", "{{.HostConfig.NetworkMode}}", self.name]).stdout.decode().strip()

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


def openssl(*a):
    r = sh(["openssl"] + list(a))
    assert r.returncode == 0, r.stderr.decode()[-200:]


def make_pki(d):
    """Private lab CA (Ed25519) + server certs (SAN = lab alias) + client certs (CN = PostgreSQL role)."""
    j = lambda n: os.path.join(d, n)  # noqa: E731
    openssl("req", "-x509", "-newkey", "ed25519", "-nodes", "-keyout", j("ca.key"), "-out", j("ca.crt"), "-days", "2", "-subj", "/CN=teka-dr-lab-ca")
    for name, cn, san in (("p", "dr-p", "DNS:dr-p"), ("r", "dr-r", "DNS:dr-r"), ("repl", "dr_replicator", None), ("probe", "dr_probe", None)):
        openssl("req", "-newkey", "ed25519", "-nodes", "-keyout", j(name + ".key"), "-out", j(name + ".csr"), "-subj", "/CN=" + cn)
        ext = j(name + ".ext")
        open(ext, "w").write(("subjectAltName=%s\n" % san) if san else "extendedKeyUsage=clientAuth\n")
        openssl("x509", "-req", "-in", j(name + ".csr"), "-CA", j("ca.crt"), "-CAkey", j("ca.key"), "-CAcreateserial", "-out", j(name + ".crt"), "-days", "2", "-extfile", ext)
    os.unlink(j("ca.key"))  # nothing can mint further lab certificates


def main(argv):
    work = os.path.abspath(argv[argv.index("--work") + 1])
    nm = os.path.abspath(argv[argv.index("--node-modules") + 1])
    os.makedirs(work, mode=0o700, exist_ok=True)
    root = os.path.join(work, "dbrec-tl-" + TAG)
    os.makedirs(root, mode=0o700)
    open(os.path.join(root, ".teka-dbrec-disposable"), "w").close()
    # Host stand-ins, each a separate private directory: P host, R host, web host (witness), owner Mac, target host.
    # web_host = the independent witness (journal + its signing key); tips = the separately protected expected-tip store.
    d = {k: os.path.join(root, k) for k in ("p_host", "r_host", "web_host", "tips", "owner", "files", "generations", "pki", "seed", "attacker", "snap")}
    for p in d.values():
        os.makedirs(p, mode=0o700)
    before = docker_state()
    vol_r, vol_r2 = "teka-dbrec-tl-vol-r-" + TAG, "teka-dbrec-tl-vol-r2-" + TAG
    P, R, T = Node("p"), Node("r", volume=vol_r), Node("t")
    R2 = Node("r2", volume=vol_r2)
    Riso = Node("riso", volume=vol_r)
    WEB = Node("web")  # the witness's network probe (TLS client of the standby only)
    t_all = time.monotonic()
    try:
        assert sh(["docker", "network", "create", "--internal", "--label", LABEL, NET]).returncode == 0
        for v in (vol_r, vol_r2):
            assert sh(["docker", "volume", "create", "--label", LABEL, v]).returncode == 0
        make_pki(d["pki"])
        pki = lambda n: os.path.join(d["pki"], n)  # noqa: E731
        # ------------------------------------------------------------------ keys (lab only)
        def keygen(where, name):
            p = os.path.join(where, name)
            assert sh(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "lab", "-f", p]).returncode == 0
            return p
        owner_key = keygen(d["owner"], "owner")
        p_custodian = keygen(d["p_host"], "source-custodian")     # the ORIGINAL primary's fence key: never used here
        r_custodian = keygen(d["r_host"], "replica-custodian")    # pre-enrolled replica custodian (on R only)
        owner_pub = open(owner_key + ".pub").read().split()[1]
        signers = os.path.join(d["owner"], "allowed_signers")  # the broker's file, exactly its two namespaces (unchanged format)
        open(signers, "w").write('teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1" ssh-ed25519 %s\n' % owner_pub)
        dr_signers = os.path.join(d["owner"], "dr_allowed_signers")  # lab enrolment / exclusion records only
        open(dr_signers, "w").write('teka-db-recovery-owner namespaces="%s,%s" ssh-ed25519 %s\n' % (gate.NS_ENROLMENT, gate.NS_EXCLUSION, owner_pub))
        witness_key = keygen(d["web_host"], "witness-signer")  # the witness's tip key (lab); its PUBLIC key is pinned by the owner
        attacker_key = keygen(d["attacker"], "attacker")
        witness_signers = os.path.join(d["owner"], "witness_signers")
        open(witness_signers, "w").write('%s namespaces="%s" ssh-ed25519 %s\n' % (gate.PRINCIPAL_WITNESS, gate.NS_TIP, open(witness_key + ".pub").read().split()[1]))
        r_pub = open(r_custodian + ".pub").read().split()[1]
        ssigners = os.path.join(d["owner"], "source_signers")
        open(ssigners, "w").write('teka-db-source-custodian namespaces="teka-db-source-fence@v1" ssh-ed25519 %s\n' % r_pub)
        r_age_identity = os.path.join(d["r_host"], "age-identity.txt")
        r_age_recipient = [l for l in sh(["age-keygen", "-o", r_age_identity]).stderr.decode().splitlines() if l.startswith("Public key:")][0].split()[-1]
        owner_age_identity = os.path.join(d["owner"], "age-identity.txt")
        owner_age_recipient = [l for l in sh(["age-keygen", "-o", owner_age_identity]).stderr.decode().splitlines() if l.startswith("Public key:")][0].split()[-1]

        def sign(path, ns, key=owner_key):
            if os.path.exists(path + ".sig"):
                os.unlink(path + ".sig")
            assert sh(["ssh-keygen", "-q", "-Y", "sign", "-f", key, "-n", ns, path]).returncode == 0
            return path + ".sig"

        # ------------------------------------------------------------------ P: dedicated Teka-only primary (real code)
        t0 = time.monotonic()
        lab_cluster = "teka_dbrec_src_" + secrets.token_hex(12)
        lab_sentinel = secrets.token_hex(32)
        P.run(NET, alias="dr-p", args=["postgres", "-c", "cluster_name=" + lab_cluster])
        P.wait(fresh=True)
        assert sh(["docker", "exec", "-u", "root", P.name, "mkdir", "-p", "/etc/teka-tls"]).returncode == 0
        for f, src in (("ca.crt", pki("ca.crt")), ("p.crt", pki("p.crt")), ("p.key", pki("p.key"))):
            P.put(src, "/etc/teka-tls/" + f)  # OUTSIDE PGDATA: never part of a base backup
        P.write("$PGDATA/pg_hba.conf", "local all all trust\nlocal replication postgres trust\nhost all all 127.0.0.1/32 trust\n"
                "hostssl replication dr_replicator samenet cert\n")
        P.q("postgres", "ALTER SYSTEM SET ssl = on; ALTER SYSTEM SET ssl_cert_file = '/etc/teka-tls/p.crt'; ALTER SYSTEM SET ssl_key_file = '/etc/teka-tls/p.key'; "
                        "ALTER SYSTEM SET ssl_ca_file = '/etc/teka-tls/ca.crt'; ALTER SYSTEM SET ssl_min_protocol_version = 'TLSv1.3'; SELECT pg_reload_conf();")
        check("P: per-run lab identity + reviewed role model + dedicated replication / probe roles (no grant in teka_production)",
              P.q("postgres", "CREATE TABLE public.teka_dbrec_lab_sentinel (token text PRIMARY KEY); INSERT INTO public.teka_dbrec_lab_sentinel VALUES ('%s');" % lab_sentinel) == ""
              and P.q("postgres", "\n".join(broker.PROVISION_SQL)) == ""
              and P.q("postgres", "CREATE ROLE dr_replicator LOGIN REPLICATION; CREATE ROLE dr_probe LOGIN;") == ""
              and P.q("postgres", "SELECT has_database_privilege('dr_probe', 'teka_production', 'CONNECT')") == "f")
        lab_env = {"TEKA_DBREC_SEED_CLUSTER_NAME": lab_cluster, "TEKA_DBREC_SEED_SENTINEL": lab_sentinel, "TEKA_DBREC_SEED_SYSID": P.sysid()}
        p_sysid = P.sysid()

        def bundle_ts(src, out):
            r = sh([os.path.join(nm, ".bin", "esbuild"), src, "--bundle", "--platform=node", "--format=cjs", "--target=node22", "--packages=external",
                    "--log-level=error", '--define:import.meta.url="file:///w/scripts/db/recovery-seed.js"',
                    '--define:import.meta.dirname="/w/tests/fixtures/editorial"', "--tsconfig=" + os.path.join(REPO, "tsconfig.json"), "--outfile=" + out])
            return r.returncode == 0, r.stderr.decode()[-200:]
        ok1, e1 = bundle_ts(SEED_TS, os.path.join(d["seed"], "seed.cjs"))
        ok2, e2 = bundle_ts(WRITER_TS, os.path.join(d["seed"], "writer.cjs"))
        check("seed + controlled writer bundled with the repository esbuild", ok1 and ok2, e1 + e2)
        # Phase 08.3 (TD-50): the pinned image is a local build no longer present; --node-image <ref> substitutes another
        # LOCAL image (as integration_recovery_docker.py already allows). Its image id is printed with the result.
        node_image = sh(["docker", "image", "inspect", "--format", "{{.Id}}", argv[argv.index("--node-image") + 1] if "--node-image" in argv else
                         NODE_IMAGE]).stdout.decode().strip()
        print(json.dumps({"nodeImageId": node_image, "pinned": NODE_IMAGE, "substituted": node_image != NODE_IMAGE}))

        def node(script, args, extra_env=(), detach=False, network=None, stdin_obj=None):
            a = ["docker", "run", "--rm", "-i", "--pull", "never", "--network", network or ("container:" + P.name), "-v", REPO + ":/w:ro",
                 "-v", nm + ":/node_modules:ro", "-v", d["seed"] + ":/seed:ro", "-w", "/w", "-e", "TEKA_DBREC_SEED_DISPOSABLE=1", "--read-only",
                 "--tmpfs", "/tmp", "--label", LABEL]
            for k, v in list(lab_env.items()) + list(extra_env):
                a += ["-e", "%s=%s" % (k, v)]
            a += [node_image, "node", "/seed/" + script] + list(args)
            if detach:
                return subprocess.Popen(a, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            r = sh(a, data=(json.dumps(stdin_obj) + "\n").encode() if stdin_obj is not None else b"", timeout=600)
            lines = [l for l in r.stdout.decode().splitlines() if l.startswith("{")]
            return r.returncode, json.loads(lines[-1]) if lines else {"err": r.stderr.decode()[-300:]}

        def helper(op, obj):
            """Better Auth's hashPassword / verifyPassword in a node container with NO network; secrets on stdin."""
            rc, out = node("writer.cjs", [op], network="none", stdin_obj=obj)
            return out if rc == 0 else {"err": "helper_failed"}

        rc, out = node("seed.cjs", ["base"])
        check("P: REAL migrator (24), accepted curriculum, productionSeal -> canonical_production",
              rc == 0 and out.get("migrated", {}).get("total") == len(broker.migration_chain(os.path.join(REPO, "src", "server", "db", "migrations"))) and out.get("class") == "canonical_production", out)
        # Fictional per-run passwords (never printed). The OLD ones are real Better Auth verifiers in the base backup.
        pw = {k: "lab-" + secrets.token_urlsafe(24) for k in ("p1_old", "p2_old", "carer_old", "p2_new", "carer_new", "p1_cancel", "p1_local", "p1_term")}
        hs = helper("hash", {"passwords": [pw["p1_old"], pw["p2_old"], pw["carer_old"]]}).get("hashes") or []
        SECRETS.extend(list(pw.values()) + hs)
        fixture = open(FIXTURE, "rb").read()
        subst_ok = len(hs) == 3
        for i, h in enumerate(hs, start=1):  # the fixture file is unchanged on disk; only this run's stream carries real verifiers
            lit = b"'scrypt:RCANARY-not-a-real-hash-%d'" % i
            subst_ok = subst_ok and fixture.count(lit) == 1 and re.match(r"^[0-9a-f]{32}:[0-9a-f]{128}\Z", h) is not None
            fixture = fixture.replace(lit, ("'%s'" % h).encode())
        r = sh(P.psql_argv() + ["-X", "-q", "-v", "ON_ERROR_STOP=1"], data=fixture)
        check("P: synthetic households / staff / sessions with every guard live; parents one/two + caregiver hold REAL Better Auth "
              "hashPassword verifiers of fictional per-run passwords", subst_ok and r.returncode == 0, r.stderr.decode()[-200:])
        check("P: one fictional UNREFERENCED adult (no membership / household / grant / staff role) for the deletion proof",
              P.q("teka_production", "BEGIN; INSERT INTO auth_user (id, name, email, email_verified, display_name) VALUES ('%s', 'RCANARY deletable', "
                  "'rcanary.deletable@recovery-lab.invalid', true, 'RCANARY D6'); INSERT INTO auth_account (account_id, provider_id, user_id, password) "
                  "VALUES ('%s', 'credential', '%s', 'scrypt:RCANARY-not-a-real-hash-6'); COMMIT;" % (DELETABLE, DELETABLE, DELETABLE)) == ""
              and P.q("teka_production", "SELECT (SELECT count(*) FROM auth_user WHERE id = '%s') || '|' || (SELECT count(*) FROM auth_account WHERE user_id = '%s')"
                      % (DELETABLE, DELETABLE)) == "1|1")
        v_old = helper("verify", {"hash": P.q("teka_production", "SELECT password FROM auth_account WHERE user_id = '%s'" % P2),
                                  "candidates": [pw["p2_old"], pw["p2_new"]]}).get("ok")
        check("P (pre-backup): Better Auth verifyPassword accepts parent two's OLD password, refuses the future one", v_old == [True, False], v_old)
        rc, out = node("seed.cjs", ["editorial"])
        check("P: September owner_acceptance (44 synthetic lessons) via the reviewed definers + learning progress",
              rc == 0 and out.get("decision") == "owner_acceptance" and out.get("counts", {}).get("published_lesson") == 44, out)
        base_state = {k: P.q("teka_production", s) for k, s in (
            ("p1_pw", "SELECT md5(password) FROM auth_account WHERE user_id = 'a0000000-0000-4000-8000-000000000001'"),
            ("p2_pw", "SELECT md5(password) FROM auth_account WHERE user_id = 'a0000000-0000-4000-8000-000000000002'"),
            ("carer_pw", "SELECT md5(password) FROM auth_account WHERE user_id = '%s'" % CARER),
            ("p2_cv", "SELECT credential_version FROM auth_security_state WHERE user_id = 'a0000000-0000-4000-8000-000000000002'"),
            ("p2_ep", "SELECT security_epoch FROM auth_security_state WHERE user_id = 'a0000000-0000-4000-8000-000000000002'"),
            ("staff_epoch", "SELECT security_epoch FROM auth_security_state WHERE user_id = 'a0000000-0000-4000-8000-000000000004'"),
            ("staff_bank", "SELECT md5(backup_codes) FROM auth_two_factor WHERE user_id = 'a0000000-0000-4000-8000-000000000004'"))}
        TIMINGS["primary_build_seconds"] = round(time.monotonic() - t0, 1)

        # ------------------------------------------------------------------ encrypted base backup + signed enrolment
        t0 = time.monotonic()
        r = sh(["docker", "exec", P.name, "sh", "-c", "pg_basebackup -U postgres -D /tmp/bb -Fp -X stream -C -S dr_r1 --manifest-checksums=SHA256 "
                "&& tar -C /tmp/bb -cf - . && rm -rf /tmp/bb"])
        base_tar = os.path.join(d["p_host"], "base.tar")
        open(base_tar, "wb").write(r.stdout)
        manifest_bytes = sh(["tar", "-xOf", base_tar, "./backup_manifest"]).stdout
        manifest_path = os.path.join(d["p_host"], "backup_manifest")
        open(manifest_path, "wb").write(manifest_bytes)
        mf = json.loads(manifest_bytes)
        check("P: Teka-only physical base backup (pg_basebackup, WAL streamed, slot dr_r1, SHA-256 manifest); cluster holds ONLY postgres + teka_production",
              r.returncode == 0 and len(r.stdout) > 1000000 and mf.get("WAL-Ranges") and str(mf["System-Identifier"]) == p_sysid
              and P.q("postgres", "SELECT string_agg(datname, ',' ORDER BY datname) FROM pg_database WHERE NOT datistemplate") == "postgres,teka_production")
        zst = base_tar + ".zst"
        enc = os.path.join(d["files"], "teka_basebackup.tar.zst.age")
        check("base backup compressed + age-encrypted to the replica custodian's recipient (REAL zstd + age)",
              sh(["zstd", "-q", "-19", base_tar, "-o", zst]).returncode == 0 and sh(["age", "-r", r_age_recipient, "-o", enc, zst]).returncode == 0)
        enrol = {"schema": gate.SCHEMA_ENROLMENT, "primary_system_identifier": p_sysid, "timeline": int(mf["WAL-Ranges"][0]["Timeline"]),
                 "start_lsn": mf["WAL-Ranges"][0]["Start-LSN"], "ciphertext_sha256": gate.sha256_file(enc), "base_tar_sha256": gate.sha256_file(base_tar),
                 "manifest_sha256": gate.sha256_file(manifest_path), "slot": "dr_r1", "application_name": "dr_r1",
                 "replica_custodian_pub_sha256": gate.sha256_bytes(r_pub.encode()), "issued_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        enrol_path = os.path.join(d["files"], "enrolment.json")
        open(enrol_path, "wb").write(gate.canonical(enrol))
        enrol_sig = sign(enrol_path, gate.NS_ENROLMENT)
        for f in (zst, base_tar):
            os.unlink(f)  # no plaintext copy of the backup stays on the primary's side
        enrol_sha = gate.sha256_file(enrol_path)

        # ------------------------------------------------------------------ R host: authenticate, decrypt, verify, boot
        def provision_standby(node, ciphertext, record, record_sig, stream):
            """R host: enrolment signature -> ciphertext SHA BEFORE decryption -> tar SHA -> extract -> pg_verifybackup
            against the enrolment-bound manifest -> own TLS + HBA -> standby. Returns a refusal code or ''."""
            rec, _, why = gate.load_signed(record, record_sig, dr_signers, gate.NS_ENROLMENT)
            if rec is None or gate.check_enrolment(rec):
                return "enrolment_" + (why or "shape")
            if gate.sha256_file(ciphertext) != rec["ciphertext_sha256"]:
                return "ciphertext_sha_mismatch"
            plain = sh(["sh", "-c", 'age -d -i "$1" "$2" | zstd -q -d -c', "x", r_age_identity, ciphertext])
            if plain.returncode != 0 or gate.sha256_bytes(plain.stdout) != rec["base_tar_sha256"]:
                return "base_tar_sha_mismatch"
            helper = ["docker", "run", "--rm", "-i", "--pull", "never", "--network", "none", "--label", LABEL, "-u", "root",
                      "-v", node.volume + ":/var/lib/postgresql/data", "--entrypoint", "sh", IMAGE_ID, "-c"]
            x = sh(helper + ["set -e; D=/var/lib/postgresql/data; rm -rf $D/pgdata $D/tls; mkdir -p $D/pgdata $D/tls; chmod 700 $D/pgdata; "
                             "tar -x -C $D/pgdata; sha256sum $D/pgdata/backup_manifest | cut -c1-64; chown -R postgres:postgres $D; "
                             "su postgres -c 'pg_verifybackup -q '$D/pgdata && echo VERIFIED"], data=plain.stdout, timeout=600)
            lines = x.stdout.decode().split()
            if x.returncode != 0 or len(lines) < 2 or lines[0] != rec["manifest_sha256"] or lines[-1] != "VERIFIED":
                return "manifest_or_verifybackup_failed"
            node.run("none", entry="sleep", args=["infinity"])
            for f in ("ca.crt", "r.crt", "r.key", "repl.crt", "repl.key"):
                node.put(pki(f), "/var/lib/postgresql/data/tls/" + f)
            t = "/var/lib/postgresql/data/tls/"
            conf = ("ssl = on\nssl_cert_file = '%sr.crt'\nssl_key_file = '%sr.key'\nssl_ca_file = '%sca.crt'\nssl_min_protocol_version = 'TLSv1.3'\nhot_standby = on\n" % (t, t, t))
            if stream:
                conf += ("primary_conninfo = 'host=dr-p port=5432 user=dr_replicator application_name=dr_r1 sslmode=verify-full sslrootcert=%sca.crt "
                         "sslcert=%srepl.crt sslkey=%srepl.key'\nprimary_slot_name = 'dr_r1'\n" % (t, t, t))
            node.write("$PGDATA/postgresql.auto.conf", conf, append=True)
            node.write("$PGDATA/pg_hba.conf", "local all postgres trust\nhostssl postgres dr_probe samenet cert\n")
            node.write("$PGDATA/standby.signal", "")
            node.remove()
            return ""

        # Negative enrolment / artifact cases first (nothing is extracted on refusal).
        bad = os.path.join(d["files"], "bad.age")
        b = bytearray(open(enc, "rb").read())
        b[200] ^= 1
        open(bad, "wb").write(bytes(b))
        check("R: altered ciphertext refused BEFORE decryption", provision_standby(R, bad, enrol_path, enrol_sig, True) == "ciphertext_sha_mismatch")
        forged = os.path.join(d["files"], "enrolment-forged.json")
        open(forged, "wb").write(gate.canonical(dict(enrol, manifest_sha256="0" * 64)))
        shutil.copy(enrol_sig, forged + ".sig")
        check("R: edited enrolment (manifest pin) with the original signature refused",
              provision_standby(R, enc, forged, forged + ".sig", True) == "enrolment_signature_invalid")
        open(forged, "wb").write(gate.canonical(dict(enrol, manifest_sha256="0" * 64)))
        sign(forged, gate.NS_ENROLMENT, key=p_custodian)
        check("R: enrolment signed by a non-owner key (the primary's custodian key) refused",
              provision_standby(R, enc, forged, forged + ".sig", True) == "enrolment_signature_invalid")
        sign(forged, gate.NS_ENROLMENT)  # validly signed but binds a different manifest
        check("R: enrolment binding another manifest -> pg_verifybackup gate refuses", provision_standby(R, enc, forged, forged + ".sig", True) == "manifest_or_verifybackup_failed")
        check("R: authenticated encrypted base backup decrypted, SHA-bound, pg_verifybackup PASS", provision_standby(R, enc, enrol_path, enrol_sig, True) == "")
        check("R2 (stale candidate): same backup, never streamed", provision_standby(R2, enc, enrol_path, enrol_sig, False) == "")
        R.run(NET, alias="dr-r")
        R.wait()
        for _ in range(60):
            rep = P.q("postgres", "SELECT r.application_name || '|' || r.state || '|' || s.ssl || '|' || coalesce(s.client_dn, '') FROM pg_stat_replication r JOIN pg_stat_ssl s USING (pid)")
            if "streaming" in rep:
                break
            time.sleep(1)
        check("R streams from P over TLS with the dedicated replication certificate (CN = dr_replicator)",
              rep == "dr_r1|streaming|true|/CN=dr_replicator", rep)
        tls_files = sh(["docker", "exec", R.name, "sh", "-c", "ls /var/lib/postgresql/data/tls; test ! -e /etc/teka-tls && echo NO_P_TLS; "
                                                              "find $PGDATA -name 'p.key' | wc -l"]).stdout.decode().split()
        check("R is the same cluster (sysid) in recovery, holds its OWN TLS key only (P's TLS key never copied: outside PGDATA)",
              R.q("postgres", "SELECT pg_is_in_recovery()") == "t" and R.sysid() == p_sysid
              and sorted(tls_files[:-2]) == ["ca.crt", "r.crt", "r.key", "repl.crt", "repl.key"] and tls_files[-2:] == ["NO_P_TLS", "0"], tls_files)
        P.q("postgres", "ALTER SYSTEM SET synchronous_standby_names = 'FIRST 1 (dr_r1)'; ALTER SYSTEM SET synchronous_commit = 'remote_apply'; SELECT pg_reload_conf();")
        time.sleep(1)
        check("P: synchronous_standby_names = FIRST 1 (dr_r1), synchronous_commit = remote_apply, R is 'sync'",
              P.q("postgres", "SELECT current_setting('synchronous_standby_names') || '|' || current_setting('synchronous_commit') || '|' || (SELECT sync_state FROM pg_stat_replication)")
              == "FIRST 1 (dr_r1)|remote_apply|sync")
        # Spoofing the standby name: no certificate / a certificate of another role -> refused by P's HBA.
        spoof = Node("spoof")
        spoof.run(NET, entry="sleep", args=["infinity"])
        assert sh(["docker", "exec", "-u", "root", spoof.name, "mkdir", "-p", "/tls"]).returncode == 0
        for f in ("ca.crt", "probe.crt", "probe.key"):
            spoof.put(pki(f), "/tls/" + f)
        base_conn = "host=dr-p user=dr_replicator replication=true application_name=dr_r1 sslmode=verify-full sslrootcert=/tls/ca.crt connect_timeout=5"
        r1 = sh(["docker", "exec", "-u", "postgres", spoof.name, "psql", base_conn, "-c", "IDENTIFY_SYSTEM"])
        r2 = sh(["docker", "exec", "-u", "postgres", spoof.name, "psql", base_conn + " sslcert=/tls/probe.crt sslkey=/tls/probe.key", "-c", "IDENTIFY_SYSTEM"])
        check("a replication client claiming application_name dr_r1 without the replica certificate (none / another role's) is refused",
              r1.returncode != 0 and r2.returncode != 0 and P.q("postgres", "SELECT count(*) FROM pg_stat_replication") == "1")
        spoof.remove()
        TIMINGS["standby_enrol_seconds"] = round(time.monotonic() - t0, 1)

        # ------------------------------------------------------------------ independent witness + controlled writer (post-backup)
        W = twit.Witness.create(os.path.join(d["web_host"], "witness.db"), d["tips"], witness_key, enrol_sha, p_sysid, 1, WITNESS_EPOCH)
        WEB.run(NET, entry="sleep", args=["infinity"])
        assert sh(["docker", "exec", "-u", "root", WEB.name, "mkdir", "-p", "/tls"]).returncode == 0
        for f in ("ca.crt", "probe.crt", "probe.key"):
            WEB.put(pki(f), "/tls/" + f)
        probe_conn = ("host=dr-r port=5432 dbname=postgres user=dr_probe sslmode=verify-full sslrootcert=/tls/ca.crt sslcert=/tls/probe.crt "
                      "sslkey=/tls/probe.key connect_timeout=2 application_name=teka-tl-witness")
        hard = ("standby_not_tls", "standby_not_in_recovery", "standby_wrong_cluster", "standby_wrong_timeline")

        def standby_proof(xid, min_lsn):
            """The WITNESS's own authenticated read of the standby (TLS verify-full against the pinned lab CA, probe
            client certificate, database postgres only): (replay_lsn, '') once xid is committed there and replay >= min_lsn."""
            sql_ = ("SELECT (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), pg_is_in_recovery(), (SELECT system_identifier FROM pg_control_system()), "
                    "(SELECT timeline_id FROM pg_control_checkpoint()), pg_last_wal_replay_lsn(), coalesce(pg_last_wal_replay_lsn() >= '%s'::pg_lsn, false), "
                    "pg_xact_status('%s'::xid8)" % (min_lsn, xid))
            r_ = sh(["docker", "exec", "-u", "postgres", WEB.name, "psql", probe_conn, "-X", "-q", "-A", "-t", "-F", "|", "-v", "ON_ERROR_STOP=1", "-c", sql_], timeout=30)
            if r_.returncode != 0:
                return None, "standby_unreachable_or_error"
            row = r_.stdout.decode().strip().split("|")
            if len(row) != 7:
                return None, "standby_reply_shape"
            if row[0] != "t":
                return None, "standby_not_tls"
            if row[1] != "t":
                return None, "standby_not_in_recovery"
            if row[2] != p_sysid:
                return None, "standby_wrong_cluster"
            if row[3] != "1":
                return None, "standby_wrong_timeline"
            if row[5] == "t" and row[6] == "committed":
                return row[4].upper(), ""
            return None, "standby_not_yet_applied"

        def witness_verify(xid, min_lsn, deadline_s):
            end = time.monotonic() + deadline_s
            while True:
                lsn, why = standby_proof(xid, min_lsn)
                if lsn or why in hard or time.monotonic() >= end:
                    return lsn, why
                time.sleep(0.2)

        n_attempt = [0]

        def attempt(op, deadline_s=8.0, sync=None, secret=None, during=None):
            """intent (journalled BEFORE dispatch) -> writer -> bound xid journalled BEFORE its COMMIT -> GO -> outcome
            -> the WITNESS verifies the standby itself -> applied(ack), or uncertain (non-terminal, stays open)."""
            n_attempt[0] += 1
            a = ("a%02d-%s" % (n_attempt[0], op.replace("_", "-")))[:64]
            W.append("intent", a, op)
            proc = node("writer.cjs", [op], extra_env=[("TEKA_TL_SYNC", sync)] if sync else [], detach=True)
            proc.stdin.write((json.dumps({"pw": secret} if secret else {}) + "\n").encode())
            proc.stdin.flush()
            first = proc.stdout.readline()
            try:
                xid = str(json.loads(first).get("bound") or "") if first.startswith(b'{"bound"') else ""
            except ValueError:
                xid = ""
            if xid:
                W.append("bound", a, op, xid=xid)
                proc.stdin.write(b"GO\n")
                proc.stdin.flush()
            if during:
                during()
            out, _ = proc.communicate(timeout=180)
            res_lines = [l for l in ([] if xid else [first.decode()]) + out.decode().splitlines() if l.startswith("{")]
            res = json.loads(res_lines[-1]) if res_lines else {"result": "NO_RESULT", "exit": proc.returncode}
            if res.get("result") == "COMMITTED" and xid and res.get("xid") == xid:
                lsn, why = witness_verify(xid, res["lsn"], deadline_s) if deadline_s > 0 else (None, "barrier_deadline")
                if lsn:
                    W.append("applied", a, op, xid=xid, lsn=lsn, reason="ack")
                    return a, dict(res, witness="ACK")
                res = dict(res, witness_reason=why)
            reason = re.sub(r"[^a-z0-9_]", "_", str(res.get("witness_reason") or res.get("reason") or "no_result"))[:64]
            W.append("uncertain", a, op, xid=xid, reason=reason)
            return a, dict(res, witness="UNCERTAIN")

        def journal():
            return gate.attempt_states(W.events())

        brief = lambda res: {k: res.get(k) for k in ("result", "reason", "witness", "witness_reason")}  # noqa: E731
        for op, secret in (("revoke_member", None), ("archive_child", None), ("operator_delete_adult", None), ("password_p2_new", pw["p2_new"]), ("mfa_staff", None)):
            _, res = attempt(op, secret=secret)
            check("ACK %s: intent journalled before dispatch, xid bound before COMMIT, `applied` only after the WITNESS itself saw it committed + "
                  "replayed on the standby over authenticated TLS" % op, res.get("result") == "COMMITTED" and res.get("witness") == "ACK", brief(res))
        _, res = attempt("password_carer_new", deadline_s=0, sync="off", secret=pw["carer_new"])
        check("synchronous_commit=off + no verification window -> COMMITTED on P, but the witness journals UNCERTAIN (open), never success",
              res.get("result") == "COMMITTED" and res.get("witness") == "UNCERTAIN", brief(res))
        applied0, open0, why0 = journal()
        check("witness journal: 5 terminal ACKs + 1 open attempt; the separately stored signed tip equals the journal",
              len(applied0) == 5 and len(open0) == 1 and why0 == ["unresolved_intent"]
              and gate.assess_witness(W.db_path, enrol_sha, *W.tip_paths(), witness_signers, WITNESS_EPOCH)[1] == ["unresolved_intent"], (len(applied0), open0, why0))

        # ------------------------------------------------------------------ standby loss: stock server behaviours
        assert sh(["docker", "network", "disconnect", NET, R.name]).returncode == 0

        def waiting_backend(op, timeout=60):
            for _ in range(timeout * 4):
                pid = P.q("postgres", "SELECT pid FROM pg_stat_activity WHERE application_name = 'teka-tl-writer-%s' AND wait_event = 'SyncRep'" % op)
                if pid.isdigit():
                    return pid
                time.sleep(0.25)
            return ""

        def p1_pw():
            return P.q("teka_production", "SELECT md5(password) FROM auth_account WHERE user_id = '%s'" % P1)
        seen = {}

        def cancel_during():
            seen["cancel"] = waiting_backend("password_p1_cancel")
            P.q("postgres", "SELECT pg_cancel_backend(%s)" % (seen["cancel"] or "0"))
        _, res = attempt("password_p1_cancel", secret=pw["p1_cancel"], during=cancel_during)
        check("standby lost: the commit waits in SyncRep (no automatic fallback to local)", seen.get("cancel", "") != "", seen)
        check("cancel during the synchronous wait: stock server returns COMMIT + WARNING; the witness journals UNCERTAIN (commit_warning)",
              res.get("result") == "UNCERTAIN" and res.get("reason") == "commit_warning" and res.get("witness") == "UNCERTAIN", brief(res))
        check("... and the write IS committed locally on P (visible), yet never acknowledged", p1_pw() != base_state["p1_pw"])
        _, res = attempt("password_p1_local", deadline_s=3, sync="local", secret=pw["p1_local"])
        check("role's own SET LOCAL synchronous_commit=local: COMMIT returns at once, but the witness cannot see it on R -> UNCERTAIN",
              res.get("result") == "COMMITTED" and res.get("witness") == "UNCERTAIN"
              and res.get("witness_reason") in ("standby_unreachable_or_error", "standby_not_yet_applied"), brief(res))

        def term_during():
            seen["term"] = waiting_backend("password_p1_term")
            P.q("postgres", "SELECT pg_terminate_backend(%s)" % (seen["term"] or "0"))
        _, res = attempt("password_p1_term", secret=pw["p1_term"], during=term_during)
        check("backend terminated during the synchronous wait (lost connection) -> UNCERTAIN (commit_outcome_unknown), never 'rolled back'",
              seen.get("term", "") != "" and res.get("result") == "UNCERTAIN" and res.get("reason") == "commit_outcome_unknown", brief(res))
        applied1, open1, why1 = journal()
        check("witness: the 4 UNCERTAIN attempts are OPEN (intent + bound xid, no terminal disposition); the 5 ACKs unchanged",
              len(applied1) == 5 and len(open1) == 4 and applied1 == applied0 and why1 == ["unresolved_intent"], (open1, why1))

        # Negative evidence prepared NOW from the real journal, each in its OWN snapshot + tip store (the real journal
        # and the real tip are never edited).
        sn = lambda n: (os.path.join(d["snap"], n + ".db"), os.path.join(d["snap"], n + "-tips"))  # noqa: E731
        W.snapshot(*sn("pending"))                          # the 4 open attempts, consistently signed
        W.copy_tip_to(sn("stale")[1])                        # validly signed now, STALE once the attempts are resolved
        W.snapshot(*sn("unbound")).append("intent", "a99-dispatch-lost", "password_p1_lost")  # dispatcher died before any xid
        pending_xids = sorted({str(e["xid"]) for e in W.events() if e["kind"] == "bound" and e["attempt"] in open1})

        # ------------------------------------------------------------------ resolution BEFORE the loss (witness-side standby proof only)
        assert sh(["docker", "network", "connect", "--alias", "dr-r", NET, R.name]).returncode == 0
        resolved = []
        for e in [e for e in W.events() if e["kind"] == "bound" and e["attempt"] in open1]:
            lsn, why = witness_verify(str(e["xid"]), "0/0", 90)
            if lsn:
                W.append("applied", str(e["attempt"]), str(e["op"]), xid=str(e["xid"]), lsn=lsn, reason="resolved")
                resolved.append(str(e["attempt"]))
        applied2, open2, why2 = journal()
        check("RESOLVED before the loss: standby back; the WITNESS proves each open xid committed + replayed on R and journals `resolved` (4/4); "
              "no rollback is ever assumed; no open attempt remains", sorted(resolved) == sorted(open1) and open2 == [] and why2 == [] and len(applied2) == 9,
              (resolved, open2, why2))
        for _ in range(60):
            if P.q("postgres", "SELECT coalesce((SELECT sync_state FROM pg_stat_replication WHERE application_name = 'dr_r1'), '')") == "sync":
                break
            time.sleep(1)
        check("R streams again and is 'sync'", P.q("postgres", "SELECT coalesce((SELECT sync_state FROM pg_stat_replication WHERE application_name = 'dr_r1'), '')") == "sync")
        w_trunc = W.snapshot(*sn("trunc"), publish=False)
        W.copy_tip_to(sn("trunc")[1])
        w_trunc.drop_last_event_reheaded()                   # removed COMPLETE tail line, head rewritten: a valid prefix
        w_crash = W.snapshot(*sn("crash"), publish=False)
        W.copy_tip_to(sn("crash")[1])
        w_crash.append("intent", "a98-crash", "mfa_staff", publish=False)  # journal committed, tip never published
        cur = W.tip_record()
        W.publish_tip(cur, tip_dir=sn("foreign")[1], key=attacker_key)
        W.publish_tip(W.tip_record(epoch=WITNESS_EPOCH + 1), tip_dir=sn("epoch")[1])
        W.publish_tip(W.tip_record(role="writer"), tip_dir=sn("role")[1])
        os.unlink(witness_key)
        check("the witness's PRIVATE tip key is removed before any gate: verification uses only the owner-pinned public key",
              not os.path.exists(witness_key) and os.path.exists(witness_signers))
        WEB.remove()

        # ------------------------------------------------------------------ total loss of the primary
        P.remove()
        shutil.rmtree(d["p_host"])  # the primary's data, its custodian (fence) key, TLS key: gone
        check("PRIMARY ANNIHILATED: container + data removed, its host dir (source custodian key, base tar) deleted, nothing contacts it again",
              sh(["docker", "inspect", P.name]).returncode != 0 and not os.path.exists(p_custodian) and not os.path.exists(d["p_host"]))
        TIMINGS["loss_at_monotonic"] = round(time.monotonic() - t_all, 1)

        # ------------------------------------------------------------------ isolate the standby (network none)
        sh(["docker", "stop", "-t", "30", R.name])
        R.remove()
        Riso.run("none")
        Riso.wait()
        R2.run("none")
        R2.wait()
        T.run("none")
        T.wait(fresh=True)

        def facts(n):
            row = n.q("postgres", "SELECT pg_is_in_recovery() || '|' || (SELECT system_identifier FROM pg_control_system()) || '|' || "
                                  "(SELECT timeline_id FROM pg_control_checkpoint()) || '|' || coalesce(pg_last_wal_replay_lsn()::text, '') || '|' || "
                                  "(SELECT string_agg(datname, ',' ORDER BY datname) FROM pg_database WHERE NOT datistemplate)").split("|")
            if len(row) != 5:
                return {"network": n.network()}
            return {"in_recovery": row[0] == "true", "system_identifier": row[1], "timeline": int(row[2]), "replay_lsn": row[3].upper(),
                    "databases": row[4].split(","), "network": n.network()}

        def statuses(n, entries):
            return {str(e["xid"]): n.q("postgres", "SELECT coalesce(pg_xact_status('%s'::xid8), 'null')" % e["xid"]) for e in entries}

        excl = {"schema": gate.SCHEMA_EXCLUSION, "primary_system_identifier": p_sysid, "enrolment_sha256": enrol_sha, "statement": gate.EXCLUSION_STATEMENT}
        excl_path = os.path.join(d["files"], "exclusion.json")
        open(excl_path, "wb").write(gate.canonical(excl))
        excl_sig = sign(excl_path, gate.NS_EXCLUSION)
        gen_path = os.path.join(d["generations"], enrol_sha + ".json")

        def run_gate(n, wdb=None, tipdir=None, xpath=excl_path, xsig=excl_sig):
            rec, rsha, why = gate.load_signed(enrol_path, enrol_sig, dr_signers, gate.NS_ENROLMENT)
            assert rec is not None, why
            tp = os.path.join(tipdir or d["tips"], "tip.json")
            applied, wr = gate.assess_witness(wdb or W.db_path, rsha, tp, tp + ".sig", witness_signers, WITNESS_EPOCH)
            x, _, _ = gate.load_signed(xpath, xsig, dr_signers, gate.NS_EXCLUSION)
            return gate.gate(rec, rsha, applied, wr, facts(n), statuses(n, applied), x, gen_path)

        # PRODUCTION-MODE DECISION FIRST. On HOLD the lab aborts here: nothing promoted, consumed, adopted or opened.
        f0 = facts(Riso)
        v, why = run_gate(Riso)
        if not check("PRODUCTION-MODE DECISION FIRST on the isolated standby: GATE_PASS (network none, enrolled sysid + timeline, in recovery, journal == "
                     "signed expected tip, 0 unresolved attempts, replay >= high-water, all 9 applied xacts committed, only postgres + teka_production, "
                     "exclusion signed, generation unused)", v == "GATE_PASS" and f0["network"] == "none" and not os.path.lexists(gen_path), (why, f0)):
            raise AssertionError("positive gate HOLD: aborted before any promotion / generation / adoption")

        def neg(name, v_why, code):
            v_, why_ = v_why
            check("HOLD, generation NOT consumed: " + name, v_ == "HOLD" and code in why_ and not os.path.lexists(gen_path), why_)
        st_pending = statuses(Riso, [{"xid": x} for x in pending_xids])
        check("the 4 formerly-UNCERTAIN xids ARE committed on the isolated candidate (their WAL reached it after the uncertain outcome)",
              len(pending_xids) == 4 and sorted(st_pending.values()) == ["committed"] * 4, st_pending)
        neg("pending-intent journal (consistently signed) on the SAME live candidate facts: the open attempts control although their WAL is applied",
            run_gate(Riso, *sn("pending")), "unresolved_intent")
        neg("unknown unfinished intent (no xid was ever bound)", run_gate(Riso, *sn("unbound")), "unresolved_intent_without_xid")
        neg("removed COMPLETE tail line (valid prefix, head rewritten) vs the current signed expected tip", run_gate(Riso, *sn("trunc")), "witness_tip_mismatch")
        neg("crash between journal commit and tip publication (journal ahead of the tip)", run_gate(Riso, *sn("crash")), "witness_tip_mismatch")
        neg("STALE but validly signed tip vs the current journal", run_gate(Riso, tipdir=sn("stale")[1]), "witness_tip_mismatch")
        neg("tip signed by a non-pinned key", run_gate(Riso, tipdir=sn("foreign")[1]), "tip_signature_invalid")
        neg("validly signed tip with an unsupported key epoch", run_gate(Riso, tipdir=sn("epoch")[1]), "tip_epoch_unsupported")
        neg("validly signed tip with an unsupported role", run_gate(Riso, tipdir=sn("role")[1]), "tip_role_unsupported")
        neg("expected tip missing", run_gate(Riso, tipdir=os.path.join(d["snap"], "no-tips")), "tip_missing")
        neg("witness journal missing", run_gate(Riso, wdb=os.path.join(d["snap"], "absent.db")), "witness_missing")
        neg("no owner-signed old-primary exclusion", run_gate(Riso, xpath=os.path.join(d["files"], "absent.json")), "old_primary_exclusion_missing")
        xbad = os.path.join(d["files"], "exclusion-other.json")
        open(xbad, "wb").write(gate.canonical(dict(excl, primary_system_identifier="7000000000000000001")))
        neg("exclusion statement for another cluster", run_gate(Riso, xpath=xbad, xsig=sign(xbad, gate.NS_EXCLUSION)), "old_primary_exclusion_invalid")
        v, why = run_gate(R2)
        check("HOLD: stale standby (base backup only, never streamed) -> replay below the witness high-water, applied xacts absent",
              v == "HOLD" and "replay_below_high_water" in why and "acknowledged_xact_not_committed" in why and not os.path.lexists(gen_path), why)
        check("deletion precondition: the fictional adult IS in the encrypted base backup (the base-only standby R2 holds it)",
              R2.q("teka_production", "SELECT (SELECT count(*) FROM auth_user WHERE id = '%s') || '|' || (SELECT count(*) FROM auth_account WHERE user_id = '%s')"
                   % (DELETABLE, DELETABLE)) == "1|1")
        v, why = run_gate(T)
        check("HOLD: another cluster as candidate -> wrong cluster / not in recovery / wrong timeline", v == "HOLD" and "wrong_cluster" in why and not os.path.lexists(gen_path), why)
        applied_f, wr_f = gate.assess_witness(W.db_path, enrol_sha, *W.tip_paths(), witness_signers, WITNESS_EPOCH)
        gen_rec = {"enrolment_sha256": enrol_sha, "candidate": "isolated-standby", "replay_lsn": f0["replay_lsn"],
                   "witness_high_water": max(applied_f, key=lambda e: gate.lsn_value(e["lsn"]))["lsn"], "witness_count": len(applied_f),
                   "tip_h": W.tip_record()["h"], "consumed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        gate.consume_generation(gen_path, gen_rec, lambda: run_gate(Riso))
        check("generation consumed ONCE: exclusive lock, pre-state absent, full decision re-run = GATE_PASS, O_EXCL marker fsynced + its directory fsynced",
              wr_f == [] and os.path.isfile(gen_path) and gate.generation_shape(json.loads(open(gen_path, "rb").read())))
        Riso.q("postgres", "ALTER SYSTEM RESET primary_conninfo; ALTER SYSTEM RESET primary_slot_name; SELECT pg_reload_conf();")
        promoted = Riso.q("postgres", "SELECT pg_promote(true, 60)")
        Riso.q("postgres", "CHECKPOINT")
        check("promote under isolation (pg_promote, wait) -> read-write, timeline 2, same sysid as the lost primary (limitation: not a distinct cluster)",
              promoted == "t" and Riso.q("postgres", "SELECT pg_is_in_recovery()") == "f"
              and Riso.q("postgres", "SELECT timeline_id FROM pg_control_checkpoint()") == "2" and Riso.sysid() == p_sysid)
        v, why = run_gate(Riso)
        check("REPLAY: a second gate on the same enrolment -> HOLD (generation consumed; promoted copy is no longer the enrolled timeline)",
              v == "HOLD" and "generation_already_consumed" in why and "candidate_not_in_recovery" in why, why)
        try:
            gate.consume_generation(gen_path, gen_rec, lambda: ("GATE_PASS", []))
            replay_refused = False
        except FileExistsError:
            replay_refused = True
        check("REPLAY: the external generation record is write-once (refused at the locked pre-state, even with a permissive re-check)", replay_refused)
        R2.remove()

        # ------------------------------------------------------------------ what the recovered copy holds
        rq = lambda sql: Riso.q("teka_production", sql)  # noqa: E731
        check("recovered: caregiver membership removed and its child grant revoked (removeMember, ACKed)",
              rq("SELECT status FROM household_membership WHERE id = 'e0000000-0000-4000-8000-000000000003'") == "removed"
              and rq("SELECT revoked_at IS NOT NULL FROM child_grant WHERE id = '30000000-0000-4000-8000-000000000001'") == "t")
        check("recovered: child two archived (setArchived, ACKed)", rq("SELECT archived_at IS NOT NULL FROM child_profile WHERE id = 'f0000000-0000-4000-8000-000000000002'") == "t")
        check("recovered: the fictional adult is DELETED (bounded operator transaction, ACKed): user, credential and security rows absent",
              rq("SELECT (SELECT count(*) FROM auth_user WHERE id = '%s') || '|' || (SELECT count(*) FROM auth_account WHERE user_id = '%s') || '|' || "
                 "(SELECT count(*) FROM auth_security_state WHERE user_id = '%s')" % (DELETABLE, DELETABLE, DELETABLE)) == "0|0|0")
        check("recovered: parent two's new verifier + credential_version bumped by the trigger (ACKed)",
              rq("SELECT md5(password) FROM auth_account WHERE user_id = '%s'" % P2) != base_state["p2_pw"]
              and int(rq("SELECT credential_version FROM auth_security_state WHERE user_id = '%s'" % P2)) == int(base_state["p2_cv"]) + 1)
        check("recovered: staff TOTP counter advanced, recovery-code bank rotated, security epoch bumped (ACKed)",
              rq("SELECT last_totp_counter FROM auth_mfa_state WHERE user_id = 'a0000000-0000-4000-8000-000000000004'") == "59000123"
              and rq("SELECT md5(backup_codes) FROM auth_two_factor WHERE user_id = 'a0000000-0000-4000-8000-000000000004'") != base_state["staff_bank"]
              and int(rq("SELECT security_epoch FROM auth_security_state WHERE user_id = 'a0000000-0000-4000-8000-000000000004'")) > int(base_state["staff_epoch"]))
        rctx = ("BEGIN; SET LOCAL ROLE teka_app; SELECT set_config('teka.session_id', '%s', true), set_config('teka.user_id', '%s', true), "
                "set_config('teka.ctx_xact', pg_current_xact_id()::text, true) \\g /dev/null\n SELECT %s; COMMIT;")
        exists = rq("SELECT (SELECT count(*) FROM auth_session WHERE id = '40000000-0000-4000-8000-000000000002') || '|' || "
                    "(SELECT count(*) FROM auth_session WHERE id = '40000000-0000-4000-8000-000000000001')")
        pre = rq(rctx % ("40000000-0000-4000-8000-000000000002", P2, "(SELECT count(*) FROM household) || '|' || (SELECT count(*) FROM child_profile)"))
        check("recovered copy (BEFORE the broker deletes sessions): parents two's and one's pre-change sessions were deleted by their own password-change "
              "transactions (0008 trigger) and are refused at use (0|0)", exists == "0|0" and pre == "0|0", (exists, pre))
        check("recovered: every formerly UNCERTAIN attempt (resolved by witness proof before the loss) is present: parent one's and the caregiver's verifiers changed",
              rq("SELECT md5(password) FROM auth_account WHERE user_id = '%s'" % P1) != base_state["p1_pw"]
              and rq("SELECT md5(password) FROM auth_account WHERE user_id = '%s'" % CARER) != base_state["carer_pw"])

        # ------------------------------------------------------------------ the UNCHANGED FENCED lane: R -> new T
        t0 = time.monotonic()
        check("T is a NEW cluster: distinct system identifier from the lost primary / recovered copy", T.sysid() != p_sysid and T.sysid().isdigit())
        check("T: reviewed role model + empty teka_production", T.q("postgres", "\n".join(broker.PROVISION_SQL)) == "")
        T.q("postgres", "CREATE DATABASE sister_sentinel;")
        T.q("sister_sentinel", "CREATE TABLE sentinel (id int PRIMARY KEY, v text); INSERT INTO sentinel VALUES (1, 'unrelated-app-sentinel');")
        sister0 = T.q("sister_sentinel", "SELECT md5(string_agg(s::text, ',')) FROM sentinel s")
        hba = "local all postgres trust\nlocal teka_production teka_migrator trust\n"
        T.write("$PGDATA/pg_hba.conf", hba)
        T.q("postgres", "SELECT pg_reload_conf();")
        t_sysid = T.sysid()
        conf = os.path.join(root, "recovery.conf")
        open(conf, "w").write("ALLOWED_SIGNERS=%s\nALLOWED_SIGNERS_SHA256=%s\nSOURCE_SIGNERS=%s\nSOURCE_SIGNERS_SHA256=%s\nSOURCE_FENCE_KEY=%s\n"
                              % (signers, broker.sha256_file(signers), ssigners, broker.sha256_file(ssigners), r_custodian))
        os.chmod(conf, 0o600)
        check("fence signer pinned = the pre-enrolled REPLICA custodian key (pin == enrolment), never the lost primary's key",
              gate.sha256_bytes(r_pub.encode()) == enrol["replica_custodian_pub_sha256"] and not os.path.exists(p_custodian))
        env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": root, "TEKA_DBREC_TEST_ROOT": root,
               "TEKA_DBREC_TEST_PSQL_SOURCE": " ".join(Riso.psql_argv()), "TEKA_DBREC_TEST_PSQL_ADMIN": " ".join(T.psql_argv()),
               "TEKA_DBREC_TEST_PSQL_MIGRATOR": " ".join(T.psql_argv(user="teka_migrator")), "TEKA_DBREC_TEST_STAGE_CONTAINER": T.name,
               "TEKA_DBREC_TEST_HOSTNAME": "teka-db-recovery-lab"}

        def fence(phase, name, *extra, e2=None):
            p = os.path.join(d["files"], name)
            rc, out, ref = run_broker(e2 or env, "fence-identity", "--phase=" + phase, "--out=" + p, *extra)
            return rc, out, ref, p, p + ".sig"
        Riso.q("postgres", "ALTER DATABASE teka_production CONNECTION LIMIT 0; ALTER ROLE teka_app NOLOGIN; ALTER ROLE teka_migrator NOLOGIN;")
        rc, out, ref, t_dump, t_dump_sig = fence("t_dump", "t_dump.json")
        check("FENCED lane on the recovered copy: T_dump fenced, signed by the replica custodian", rc == 0 and '"fenced": true' in out, ref)
        plain = os.path.join(d["files"], "teka_production.dump")
        r = subprocess.run(["docker", "exec", Riso.name, "pg_dump", "-U", "postgres", "-d", "teka_production", "-Fc"], stdin=subprocess.DEVNULL, capture_output=True)
        open(plain, "wb").write(r.stdout)
        time.sleep(1.2)
        rc, out, ref, t_final, t_final_sig = fence("t_final", "t_final.json", "--archive=" + plain)
        rc2, out2, _ = run_broker(env, "assess", "--t-dump=" + t_dump, "--t-dump-sig=" + t_dump_sig, "--t-final=" + t_final, "--t-final-sig=" + t_final_sig)
        check("T_final attests the dump at the recovered copy; assess -> ADOPTABLE", rc == 0 and r.returncode == 0 and rc2 == 0 and '"ADOPTABLE"' in out2, ref)
        enc2 = os.path.join(d["files"], "teka_production_20261120T000000Z.dump.zst.age")
        assert sh(["zstd", "-q", "-19", plain, "-o", plain + ".zst"]).returncode == 0 and sh(["age", "-r", owner_age_recipient, "-o", enc2, plain + ".zst"]).returncode == 0
        os.unlink(plain + ".zst")
        point = os.path.join(d["files"], "point.json")
        release_sha = sh(["git", "-C", REPO, "rev-parse", "HEAD"]).stdout.decode().strip()
        rc, out, ref = run_broker(env, "write-recovery-point", "--t-dump=" + t_dump, "--t-dump-sig=" + t_dump_sig, "--t-final=" + t_final, "--t-final-sig=" + t_final_sig,
                                  "--archive=" + plain, "--ciphertext=" + enc2, "--release-sha=" + release_sha, "--out=" + point,
                                  "--object-key=postgresql/teka_production/teka_production_20261120T000000Z.dump.zst.age")
        check("S1 written (fenced_equal from two replica-custodian-signed fences)", rc == 0, ref)
        os.unlink(plain)
        point_sig = sign(point, broker.NS_POINT)
        plain2 = os.path.join(d["files"], "decrypted.dump")
        rc, out, ref = run_broker(env, "decrypt", "--point=" + point, "--point-sig=" + point_sig, "--encrypted=" + enc2, "--identity=" + owner_age_identity, "--out=" + plain2)
        check("decrypt: protected archive SHA-bound to S1", rc == 0, ref)
        bundle = os.path.join(d["files"], "bundle")
        rc, out, ref = run_broker(env, "build-bundle", "--point=" + point, "--point-sig=" + point_sig, "--archive=" + plain2, "--t-dump=" + t_dump,
                                  "--t-dump-sig=" + t_dump_sig, "--t-final=" + t_final, "--t-final-sig=" + t_final_sig,
                                  "--migrations=" + os.path.join(REPO, "src/server/db/migrations"), "--out=" + bundle)
        check("bundle: reference catalog == recovered copy; quarantine content == S1", rc == 0, ref or out[-300:])
        rc, out, ref = run_broker(env, "prepare-target")
        prep = json.loads(out.splitlines()[0]) if rc == 0 else {}
        check("prepare-target on the new T (closed HBA, fresh nonce)", rc == 0 and prep.get("system_identifier") == t_sysid, ref)
        auth = os.path.join(d["files"], "auth.json")
        rc, out, ref = run_broker(env, "write-target-authorization", "--point=" + point, "--bundle=" + bundle, "--target-hostname=teka-db-recovery-lab",
                                  "--target-system-identifier=" + t_sysid, "--nonce=" + prep.get("nonce", ""), "--statement=" + broker.TARGET_STATEMENT, "--out=" + auth)
        auth_sig = sign(auth, broker.NS_TARGET)
        signed = ["--point=" + point, "--point-sig=" + point_sig, "--authorization=" + auth, "--authorization-sig=" + auth_sig, "--bundle=" + bundle]
        rc, out, ref = run_broker(env, "adopt", *signed)
        first = json.loads(out.splitlines()[0]) if out.strip().startswith("{") else {}
        check("ADOPT committed in one transaction + VERIFY PASS on the new cluster", rc == 0 and first.get("adopt") == "COMMITTED" and "RECOVERY_VERIFY=PASS" in out, ref or out[-300:])
        rc, out, ref = run_broker(env, "adopt", *signed)
        check("REPLAY of the consumed S2 refused (unchanged broker)", rc == 3 and ref == "authorization_already_consumed", ref)
        open_bind = first.get("open_binding", "")
        later = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 25 * 3600))
        env_later = dict(env, TEKA_DBREC_TEST_NOW=later)
        oc = signed + ["--t-final=" + t_final, "--t-final-sig=" + t_final_sig]
        _, _, _, t_open_now, t_open_now_sig = fence("t_open", "t_open-now.json", "--binding=" + open_bind)
        rc, out, _ = run_broker(env, "open-check", *(oc + ["--t-open=" + t_open_now, "--t-open-sig=" + t_open_now_sig]))
        check("open-check before the 24 h e-mail token TTL since T_dump (taken AFTER the loss) -> HOLD", rc == 3 and "email_verification_ttl_not_elapsed" in out, out[-200:])
        _, _, _, t_open, t_open_sig = fence("t_open", "t_open.json", "--binding=" + open_bind, e2=env_later)
        rc, out, _ = run_broker(env_later, "open-check", *(oc + ["--t-open=" + t_open, "--t-open-sig=" + t_open_sig]))
        res = json.loads(out.splitlines()[0]) if out.strip().startswith("{") else {}
        check("open-check: T_open signed by the replica custodian on the still-fenced recovered copy, TTL elapsed -> OPEN_READY with binding",
              rc == 0 and "RECOVERY_OPEN=OPEN_READY" in out and res.get("target_system_identifier") == t_sysid and res.get("open_binding") == open_bind, out[-300:])
        TIMINGS["fenced_lane_seconds"] = round(time.monotonic() - t0, 1)

        # ------------------------------------------------------------------ the replacement T: accepted records + refusals
        q = lambda sql, user="postgres": T.q("teka_production", sql, user)  # noqa: E731
        for t in ("auth_user", "auth_account", "auth_two_factor", "auth_mfa_state", "auth_security_state", "staff_role_grant", "household",
                  "household_membership", "child_profile", "child_grant", "child_enrollment", "learning_session", "activity_event",
                  "package_revision", "lesson_revision", "owner_decision", "owner_decision_attestation", "published_lesson", "audit_event"):
            sql = "SET TimeZone='UTC'; SELECT count(*) || ':' || coalesce(md5(string_agg(x::text, '' ORDER BY x::text)), '') FROM %s x" % t
            check("T == recovered copy exactly: %s" % t, rq(sql) == q(sql) and not q(sql).startswith("ERROR"))
        check("T: seal bound to T (new sysid) by the unchanged guard; source seal row never loaded",
              q("SELECT teka_database_purpose_class() || '|' || (system_identifier = (SELECT system_identifier::text FROM pg_control_system()))::text || '|' || (system_identifier <> '%s')::text FROM database_purpose" % p_sysid)
              == "canonical_production|true|true")
        check("T: accepted editorial metadata (1 owner_acceptance, 1 attestation, 44 published lessons, hashes recomputable) and progress preserved",
              q("SELECT (SELECT count(*) FROM owner_decision) || '|' || (SELECT count(*) FROM owner_decision_attestation) || '|' || (SELECT count(*) FROM published_lesson) || '|' || (SELECT count(*) FROM learning_session)") == "1|1|44|1"
              and q("SELECT bool_and(content_sha256 = teka_jsonb_sha256(content)) FROM lesson_revision") == "t")
        check("T: every session / step-up / permit / challenge / reset value invalidated",
              q("SELECT (SELECT count(*) FROM auth_session) + (SELECT count(*) FROM auth_step_up) + (SELECT count(*) FROM auth_session_permit) + (SELECT count(*) FROM auth_mfa_challenge) + (SELECT count(*) FROM auth_verification)") == "0")
        check("T: removed membership, revoked grant, archived child, deleted fictional adult, new verifier, MFA counter = the ACKed state",
              q("SELECT status FROM household_membership WHERE id = 'e0000000-0000-4000-8000-000000000003'") == "removed"
              and q("SELECT revoked_at IS NOT NULL FROM child_grant WHERE id = '30000000-0000-4000-8000-000000000001'") == "t"
              and q("SELECT archived_at IS NOT NULL FROM child_profile WHERE id = 'f0000000-0000-4000-8000-000000000002'") == "t"
              and q("SELECT (SELECT count(*) FROM auth_user WHERE id = '%s') || '|' || (SELECT count(*) FROM auth_account WHERE user_id = '%s')" % (DELETABLE, DELETABLE)) == "0|0"
              and q("SELECT md5(password) FROM auth_account WHERE user_id = '%s'" % P2) != base_state["p2_pw"]
              and q("SELECT last_totp_counter FROM auth_mfa_state WHERE user_id = 'a0000000-0000-4000-8000-000000000004'") == "59000123")
        check("T: unrelated sister database unchanged; no sibling database came from the lost cluster",
              T.q("sister_sentinel", "SELECT md5(string_agg(s::text, ',')) FROM sentinel s") == sister0
              and T.q("postgres", "SELECT string_agg(datname, ',' ORDER BY datname) FROM pg_database WHERE NOT datistemplate") == "postgres,sister_sentinel,teka_production")
        T.write("$PGDATA/pg_hba.conf", hba + "local teka_production teka_app trust\n")
        T.q("postgres", "SELECT pg_reload_conf();")
        time.sleep(0.5)
        ctx = ("BEGIN; SET LOCAL ROLE teka_app; SELECT set_config('teka.session_id', '%s', true), set_config('teka.user_id', '%s', true), "
               "set_config('teka.ctx_xact', pg_current_xact_id()::text, true) \\g /dev/null\n SELECT %s; COMMIT;")

        def verifier(uid):  # captured, never printed
            return q("SELECT password FROM auth_account WHERE user_id = '%s' AND provider_id = 'credential'" % uid)
        vr = {k: helper("verify", {"hash": verifier(uid), "candidates": c}).get("ok") for k, uid, c in (
            ("p1", P1, [pw["p1_old"], pw["p1_cancel"], pw["p1_local"], pw["p1_term"]]),
            ("p2", P2, [pw["p2_old"], pw["p2_new"]]),
            ("carer", CARER, [pw["carer_old"], pw["carer_new"]]))}
        check("T: Better Auth verifyPassword against the RECOVERED verifiers (the library primitive the sign-in uses; the HTTP sign-in route is NOT "
              "exercised): parent two OLD refused / NEW accepted; caregiver OLD refused / NEW accepted; parent one only its LAST resolved change accepted",
              vr == {"p1": [False, False, False, True], "p2": [False, True], "carer": [False, True]}, vr)

        def sign_in(uid, k, idx):
            """A session row ONLY after the real verifier accepted a known password (what sign-in does after
            verifyPassword); the live session guard stamps credential_version / epoch. No session is minted otherwise."""
            if not (vr.get(k) or [])[idx:idx + 1] == [True]:
                return "00000000-0000-4000-8000-000000000000"
            return q("INSERT INTO auth_session (token, user_id, expires_at, teka_assurance, teka_lifetime, teka_authenticated_at, teka_last_activity_at, teka_credential_version, teka_proof_security_epoch) "
                     "SELECT 'verified-lab-%s', st.user_id, now() + interval '1 hour', 'password', 'parent_sliding', statement_timestamp(), statement_timestamp(), st.credential_version, st.security_epoch "
                     "FROM auth_security_state st WHERE st.user_id = '%s' RETURNING id" % (secrets.token_hex(4), uid))
        own = q(ctx % (sign_in(P1, "p1", 3), P1,
                       "(SELECT count(*) FROM child_profile WHERE archived_at IS NULL) || '|' || (SELECT count(*) FROM child_profile WHERE household_id = 'd0000000-0000-4000-8000-000000000002') || '|' || (SELECT count(*) FROM learning_session)"))
        check("RLS positive on T: H1 owner (session only after verifier accepted its current password) sees 1 active child (the other archived), 0 of H2, its progress",
              own == "1|0|1", own)
        carer = q(ctx % (sign_in(CARER, "carer", 1), CARER, "(SELECT count(*) FROM child_profile) || '|' || (SELECT count(*) FROM household)"))
        check("REVOKED caregiver, even after its verifier accepted its current password: 0 children, 0 households (permission refused by RLS)", carer == "0|0", carer)
        old = q(ctx % ("40000000-0000-4000-8000-000000000001", "a0000000-0000-4000-8000-000000000001", "(SELECT count(*) FROM child_profile)"))
        check("pre-loss parent session id -> no access on T", old == "0", old)
        stale = q(ctx % ("40000000-0000-4000-8000-000000000004", "a0000000-0000-4000-8000-000000000004", "public.teka_editorial_create_package('2026-10', array['PS','GS'])"))
        check("pre-loss staff session + step-up cannot act on T", stale == "ERROR TKE01", stale)
        stale_ep = q("INSERT INTO auth_session (token, user_id, expires_at, teka_assurance, teka_lifetime, teka_authenticated_at, teka_last_activity_at, teka_credential_version, teka_proof_security_epoch) "
                     "SELECT 'stale-ep', st.user_id, now() + interval '1 hour', 'password', 'parent_sliding', statement_timestamp(), statement_timestamp(), st.credential_version, %s "
                     "FROM auth_security_state st WHERE st.user_id = 'a0000000-0000-4000-8000-000000000002' RETURNING id" % base_state["p2_ep"])
        cv_new = q(ctx % (sign_in(P2, "p2", 1), P2, "(SELECT count(*) FROM household) || '|' || (SELECT count(*) FROM child_profile)"))
        check("T: a session row carrying parent two's PRE-CHANGE security epoch is refused by the live session guard (TK001); after the verifier "
              "accepted the NEW password a current session works (1|1)", stale_ep == "ERROR TK001" and cv_new == "1|1", (stale_ep, cv_new))
        replay = q("BEGIN; UPDATE auth_mfa_state SET last_totp_counter = 59000100 WHERE user_id = 'a0000000-0000-4000-8000-000000000004' AND (last_totp_counter IS NULL OR last_totp_counter < 59000100) RETURNING user_id; ROLLBACK;", user="teka_app")
        check("a TOTP slot used before the loss (counter < recovered high-water) cannot be claimed again on T (replay refused)", replay == "", replay)

        # ------------------------------------------------------------------ privacy
        tip_bytes = b"".join(open(os.path.join(dp, f), "rb").read() for dp, _, fs in os.walk(d["tips"]) for f in fs)
        blob = (b"".join(OUTPUTS) + open(os.path.join(root, "state", "receipts.jsonl"), "rb").read() + open(W.db_path, "rb").read() + tip_bytes
                + json.dumps(RESULTS).encode())
        secrets_b = [s.encode() for s in SECRETS]
        check("broker outputs, receipts, the witness journal + tips and every check detail carry no row content, address, key, credential "
              "canary, lab password or verifier", len(secrets_b) == 11 and not any(c in blob for c in CANARIES) and not any(s in blob for s in secrets_b),
              [c.decode() for c in CANARIES if c in blob])
    finally:
        for n in (P, R, R2, Riso, T, WEB):
            n.remove()
        sh(["docker", "rm", "-fv"] + [l for l in sh(["docker", "ps", "-aq", "--filter", "label=" + LABEL]).stdout.decode().split()])
        for v in (vol_r, vol_r2):
            sh(["docker", "volume", "rm", v])
        sh(["docker", "network", "rm", NET])
    after = docker_state()
    check("no disposable container / volume / network left; docker state identical to the baseline", before == after)
    TIMINGS["total_seconds"] = round(time.monotonic() - t_all, 1)
    summary = {"utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "image": IMAGE_ID, "checks": len(RESULTS),
               "failed": [r["check"] for r in RESULTS if not r["ok"]], "timings": TIMINGS, "results": RESULTS}
    with open(os.path.join(work, "total-loss-summary.json"), "w") as fh:
        json.dump(summary, fh, indent=1)
    shutil.rmtree(root, ignore_errors=True)
    print("TIMINGS: %s" % json.dumps(TIMINGS, sort_keys=True))
    print("TOTAL-LOSS LAB: %d/%d checks passed" % (len(RESULTS) - len(summary["failed"]), len(RESULTS)))
    return 0 if not summary["failed"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
