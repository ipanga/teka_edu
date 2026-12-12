#!/usr/bin/env python3
"""LOST-SOURCE recovery lab, DR option B (local Docker only, two disposable OFFLINE PostgreSQL 17.11 clusters).

  python3 -I integration_lost_source_docker.py --work <scratch dir> --node-modules <dir with drizzle-orm, pg, esbuild> [--node-image <local image>]

Demonstrates, on synthetic data only, the owner's acceptance criterion of 2026-11-20: a restore after the COMPLETE
loss of the source DB host, with safe handling of stale credentials, MFA changes, deleted accounts and revoked
permissions. SOURCE S: teka_production built by the REAL repository code (migrator, curriculum, productionSeal, the
reviewed editorial definers), synthetic households / staff whose passwords are REAL Better Auth verifiers of per-run
fictional passwords. The real 15-minute job (teka-db-snapshot-job.sh) runs twice against S (real age + zstd, a local
stand-in for the Teka bucket that enforces object lock); the second run races a concurrent write. Then security
changes happen AFTER the last snapshot (a password change, a TOTP replacement, a staff revocation, a deletion request,
a caregiver removal, ordinary data), S is DESTROYED with its custodian private key, and the owner restores from the
bucket objects alone onto a new cluster T. Prints check names, codes, counts and timings only; never a row, password,
verifier, key or address.

TD-85 (Phase 10-A): on a V2 tree the source also holds, as production since 2026-12-12, every V2 switch ON and the
teka_preflight role (deploy/ovh/db/provision-teka-preflight-role.sql + a password + FIRST-RELEASE-PROCEDURE §9a), so
the 15-minute snapshots carry its ACLs; the new target gets provision-teka-recovery-preflight-role.sql. The lab proves
the lost-source adoption keeps the role NOLOGIN without a password, with exactly the source role's reach, and V2 off.
"""
import json
import os
import re
import secrets
import shutil
import stat
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
BK = os.path.dirname(HERE)
REPO = os.path.abspath(os.path.join(BK, "..", "..", ".."))
BROKER = os.path.join(BK, "teka_db_recovery.py")
JOB = os.path.join(BK, "teka-db-snapshot-job.sh")
FIXTURE = os.path.join(HERE, "fixtures", "recovery_source_data.sql")
SEED_TS = os.path.join(REPO, "tests", "recovery", "recovery_source_seed.ts")
PREFLIGHT_PROD = os.path.join(REPO, "deploy", "ovh", "db", "provision-teka-preflight-role.sql")
PREFLIGHT_TARGET = os.path.join(REPO, "deploy", "ovh", "db", "provision-teka-recovery-preflight-role.sql")
FIRST_RELEASE = os.path.join(REPO, "docs", "v2-phase09a", "FIRST-RELEASE-PROCEDURE.md")
V2_SWITCHES = ("SELECT (SELECT published_read OR staff_draft_read OR family_enrollment_write FROM teka_v2.runtime_toggle)::text || '|' || "
               "(SELECT staff_editorial OR family_read OR family_progress FROM teka_v2_pilot.runtime_toggle)::text || '|' || "
               "(SELECT family_read OR family_progress FROM teka_v2_release.runtime_toggle)::text")
PF_REACH = ("SELECT coalesce(string_agg(n.nspname || '.' || c.relname || ':' || (has_table_privilege('teka_preflight', c.oid, 'SELECT'))::int::text || "
            "(has_any_column_privilege('teka_preflight', c.oid, 'SELECT'))::int::text || (has_table_privilege('teka_preflight', c.oid, 'INSERT, UPDATE, DELETE, "
            "TRUNCATE, REFERENCES, TRIGGER, MAINTAIN'))::int::text || (has_any_column_privilege('teka_preflight', c.oid, 'INSERT, UPDATE, REFERENCES'))::int::text, ';' "
            "ORDER BY n.nspname || '.' || c.relname COLLATE \"C\"), '') FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname IN ('public', 'drizzle', 'teka_superadmin', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release') AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')")
WRITER_TS = os.path.join(REPO, "tests", "recovery", "total_loss_writer.ts")
IMAGE_ID = "sha256:858bb5e98eed02eb8cafbcdc007f9a65d1b613972028944a8ec2133ccaf80d27"
NODE_IMAGE = "sha256:0e2646ab57e77b7a384a0cb59b6815b182c77e1f9c3ba36bd8435bd9c4e6680e"
PY = sys.executable
RESULTS = []
TIMINGS = {}
OUTPUTS = []
SECRETS = []  # per-run fictional passwords + verifiers: must never appear in any output, receipt or record
CANARIES = (b"RCANARY", b"recovery-lab.invalid", b"AGE-SECRET-KEY", b"BEGIN OPENSSH PRIVATE KEY")
P1, P2, CARER = "a0000000-0000-4000-8000-000000000001", "a0000000-0000-4000-8000-000000000002", "a0000000-0000-4000-8000-000000000003"
S1, S2 = "a0000000-0000-4000-8000-000000000004", "a0000000-0000-4000-8000-000000000005"
sys.path.insert(0, BK)
import teka_db_recovery as broker  # noqa: E402

# Local stand-in for the Teka bucket: `aws ... s3api put-object|head-object|delete-object`. Enforces what the real
# bucket is configured to enforce (a put-only key, COMPLIANCE object lock): an existing locked key is never replaced
# and nothing can be deleted. It never prints an object body.
AWS_STUB = r'''#!/usr/bin/env python3
import json, os, shutil, sys
a = sys.argv[1:]
def opt(n):
    return a[a.index(n) + 1] if n in a else None
root = os.environ["TEKA_LAB_BUCKET_ROOT"]
op = a[a.index("s3api") + 1]
path = os.path.join(root, opt("--bucket"), opt("--key"))
if op == "put-object":
    if opt("--object-lock-mode") != "COMPLIANCE" or not opt("--object-lock-retain-until-date"):
        sys.exit("lock required")
    if os.path.exists(path):
        sys.exit("AccessDenied: object locked")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    shutil.copyfile(opt("--body"), path)
    json.dump({"mode": opt("--object-lock-mode"), "until": opt("--object-lock-retain-until-date")}, open(path + ".lock", "w"))
elif op == "head-object":
    print(os.path.getsize(path))
else:
    sys.exit("AccessDenied: %s" % op)
'''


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
        self.name = "teka-dbrec-lost-%s-%s" % (label, secrets.token_hex(3))

    def start(self, server_args=()):
        r = sh(["docker", "run", "-d", "--pull", "never", "--name", self.name, "--label", "teka.disposable=dbrec-lost", "--network", "none",
                "--tmpfs", "/var/lib/postgresql/data:rw,size=1g", "--memory", "1g", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE_ID]
               + (["postgres"] + list(server_args) if server_args else []))
        assert r.returncode == 0, "cluster start failed"
        for _ in range(120):
            lg = sh(["docker", "logs", self.name])
            if b"init process complete" in lg.stdout + lg.stderr and sh(["docker", "exec", self.name, "pg_isready", "-q", "-U", "postgres"]).returncode == 0:
                break
            time.sleep(1)
        assert self.q("postgres", "SELECT 1") == "1", "cluster not ready"
        assert sh(["docker", "inspect", "-f", "{{.HostConfig.NetworkMode}}", self.name]).stdout.decode().strip() == "none", "cluster not offline"

    def psql_argv(self, db="teka_production", user="postgres"):
        return ["docker", "exec", "-i", self.name, "psql", "-U", user, "-d", db]

    def q(self, db, sql, user="postgres"):
        r = sh(self.psql_argv(db, user) + ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=sqlstate"], data=sql.encode())
        if r.returncode != 0:
            codes = [l.split()[-1] for l in r.stderr.decode().splitlines() if "ERROR:" in l]
            return "ERROR %s" % ",".join(codes)
        return r.stdout.decode().strip()

    def write(self, path, text):
        assert sh(["docker", "exec", "-i", self.name, "sh", "-c", 'cat > "%s"' % path], data=text.encode()).returncode == 0

    def sysid(self):
        return self.q("postgres", "SELECT system_identifier FROM pg_control_system()")

    def exists(self):
        return sh(["docker", "inspect", self.name]).returncode == 0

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


def first_json(out):
    for l in out.splitlines():
        if l.startswith("{"):
            return json.loads(l)
    return {}


def main(argv):
    work = os.path.abspath(argv[argv.index("--work") + 1])
    nm = os.path.abspath(argv[argv.index("--node-modules") + 1])
    os.makedirs(work, mode=0o700, exist_ok=True)
    root = os.path.join(work, "dbrec-lost-" + secrets.token_hex(3))
    os.makedirs(root, mode=0o700)
    open(os.path.join(root, ".teka-dbrec-disposable"), "w").close()
    d = {k: os.path.join(root, k) for k in ("keys", "owner", "seed", "bin", "bucket", "snapstate")}
    for p in d.values():
        os.makedirs(p, mode=0o700)
    before = docker_state()
    S, T = Cluster("src"), Cluster("tgt")
    t_all = time.monotonic()
    try:
        # ------------------------------------------------------------------ source S: real code, real verifiers
        t0 = time.monotonic()
        lab_cluster = "teka_dbrec_src_" + secrets.token_hex(12)
        lab_sentinel = secrets.token_hex(32)
        S.start(["-c", "cluster_name=" + lab_cluster])
        check("S: per-run lab identity + reviewed role model",
              S.q("postgres", "CREATE TABLE public.teka_dbrec_lab_sentinel (token text PRIMARY KEY); INSERT INTO public.teka_dbrec_lab_sentinel VALUES ('%s');" % lab_sentinel) == ""
              and S.q("postgres", "\n".join(broker.PROVISION_SQL)) == "")
        lab_env = {"TEKA_DBREC_SEED_CLUSTER_NAME": lab_cluster, "TEKA_DBREC_SEED_SENTINEL": lab_sentinel, "TEKA_DBREC_SEED_SYSID": S.sysid()}

        def bundle_ts(src, out):
            r = sh([os.path.join(nm, ".bin", "esbuild"), src, "--bundle", "--platform=node", "--format=cjs", "--target=node22", "--packages=external",
                    "--log-level=error", '--define:import.meta.url="file:///w/scripts/db/recovery-seed.js"',
                    '--define:import.meta.dirname="/w/tests/fixtures/editorial"', "--tsconfig=" + os.path.join(REPO, "tsconfig.json"), "--outfile=" + out])
            return r.returncode == 0, r.stderr.decode()[-200:]
        ok1, e1 = bundle_ts(SEED_TS, os.path.join(d["seed"], "seed.cjs"))
        ok2, e2 = bundle_ts(WRITER_TS, os.path.join(d["seed"], "writer.cjs"))
        check("seed + Better Auth helper bundled with the repository esbuild", ok1 and ok2, e1 + e2)
        # Phase 08.3 (TD-50): the pinned image is a local build no longer present; --node-image <ref> substitutes another
        # LOCAL image (as integration_recovery_docker.py already allows). Its image id is printed with the result.
        node_image = sh(["docker", "image", "inspect", "--format", "{{.Id}}", argv[argv.index("--node-image") + 1] if "--node-image" in argv else
                         NODE_IMAGE]).stdout.decode().strip()
        print(json.dumps({"nodeImageId": node_image, "pinned": NODE_IMAGE, "substituted": node_image != NODE_IMAGE}))

        def node(script, args, network=None, stdin_obj=None):
            a = ["docker", "run", "--rm", "-i", "--pull", "never", "--network", network or ("container:" + S.name), "-v", REPO + ":/w:ro",
                 "-v", nm + ":/node_modules:ro", "-v", d["seed"] + ":/seed:ro", "-w", "/w", "-e", "TEKA_DBREC_SEED_DISPOSABLE=1", "--read-only",
                 "--tmpfs", "/tmp", "--label", "teka.disposable=dbrec-lost"]
            for k, v in lab_env.items():
                a += ["-e", "%s=%s" % (k, v)]
            r = sh(a + [node_image, "node", "/seed/" + script] + list(args),
                   data=(json.dumps(stdin_obj) + "\n").encode() if stdin_obj is not None else b"", timeout=600)
            lines = [l for l in r.stdout.decode().splitlines() if l.startswith("{")]
            return r.returncode, json.loads(lines[-1]) if lines else {"err": r.stderr.decode()[-300:]}

        def helper(op, obj):
            """Better Auth's own hashPassword / verifyPassword, offline (network none); secrets only on stdin."""
            rc, out = node("writer.cjs", [op], network="none", stdin_obj=obj)
            return out if rc == 0 else {"err": "helper_failed"}

        rc, out = node("seed.cjs", ["base"])
        check("S: REAL migrator (24), accepted curriculum, productionSeal -> canonical_production",
              rc == 0 and out.get("migrated", {}).get("total") == len(broker.migration_chain(os.path.join(REPO, "src", "server", "db", "migrations"))) and out.get("class") == "canonical_production", out)
        names = ("p1", "p2", "carer", "s1", "s2")
        pw = {k + "_old": "lab-" + secrets.token_urlsafe(24) for k in names}
        pw.update({"p1_new": "lab-" + secrets.token_urlsafe(24), "p1_reset": "lab-" + secrets.token_urlsafe(24)})
        hs = helper("hash", {"passwords": [pw[k + "_old"] for k in names] + [pw["p1_new"], pw["p1_reset"]]}).get("hashes") or []
        SECRETS.extend(list(pw.values()) + hs)
        fixture = open(FIXTURE, "rb").read()
        subst_ok = len(hs) == 7
        for i in range(1, 6):
            lit = b"'scrypt:RCANARY-not-a-real-hash-%d'" % i
            subst_ok = subst_ok and fixture.count(lit) == 1 and re.match(r"^[0-9a-f]{32}:[0-9a-f]{128}\Z", hs[i - 1]) is not None
            fixture = fixture.replace(lit, ("'%s'" % hs[i - 1]).encode())
        r = sh(S.psql_argv() + ["-X", "-q", "-v", "ON_ERROR_STOP=1"], data=fixture)
        check("S: synthetic households / staff / caregiver / sessions with every guard live; all five adults hold REAL Better Auth verifiers",
              subst_ok and r.returncode == 0, r.stderr.decode()[-200:])
        rc, out = node("seed.cjs", ["editorial"])
        check("S: production owner_acceptance via the reviewed definers + learning progress",
              rc == 0 and out.get("decision") == "owner_acceptance" and out.get("counts", {}).get("learning_session") == 1, out)
        v2 = S.q("teka_production", "SELECT to_regnamespace('teka_v2') IS NOT NULL") == "t"
        if v2:
            # TD-85: production since 2026-12-12: V2 switches ON, teka_preflight with its AUTH-ROLE and AUTH-GRANT privileges.
            on = ("BEGIN; SET LOCAL session_replication_role = replica; UPDATE teka_v2.runtime_toggle SET published_read = true, family_enrollment_write = true; "
                  "UPDATE teka_v2_pilot.runtime_toggle SET family_read = true, family_progress = true; "
                  "UPDATE teka_v2_release.runtime_toggle SET family_read = true, family_progress = true; COMMIT;")
            check("S (TD-85): every V2 family switch ON at the source", S.q("teka_production", on) == "" and S.q("teka_production", V2_SWITCHES) == "true|true|true")
            r = sh(S.psql_argv() + ["-X", "-q", "-v", "ON_ERROR_STOP=1"], data=open(PREFLIGHT_PROD, "rb").read())
            sec = open(FIRST_RELEASE).read().split("## 9a.", 1)[1].split("\n## ", 1)[0]
            check("S (TD-85): teka_preflight as in production (AUTH-ROLE file + password, then the §9a grants)",
                  r.returncode == 0 and S.q("teka_production", "ALTER ROLE teka_preflight PASSWORD '%s'" % secrets.token_hex(16)) == ""
                  and S.q("teka_production", "\n".join(l for l in sec.splitlines() if l.startswith("GRANT "))) == ""
                  and S.q("teka_production", sec.split("-- verification (expect eight t):", 1)[1].split("```", 1)[0]) == "|".join(["t"] * 8),
                  r.stderr.decode()[-200:])
            src_reach = S.q("teka_production", PF_REACH)
        s_sysid = S.sysid()
        q = lambda sql: S.q("teka_production", sql)  # noqa: E731
        pre = {"p1_hash": q("SELECT password FROM auth_account WHERE user_id = '%s'" % P1),
               "p1_cv": q("SELECT credential_version FROM auth_security_state WHERE user_id = '%s'" % P1),
               "s1_secret": q("SELECT md5(secret) FROM auth_two_factor WHERE user_id = '%s'" % S1)}
        SECRETS.append(pre["p1_hash"])
        TIMINGS["source_build_seconds"] = round(time.monotonic() - t0, 1)

        # ------------------------------------------------------------------ keys, broker config, the 15-minute job
        def keygen(name):
            p = os.path.join(d["keys"], name)
            assert sh(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "lab", "-f", p]).returncode == 0
            return p
        owner_key, source_key = keygen("owner"), keygen("source-custodian")
        signers = os.path.join(root, "allowed_signers")
        open(signers, "w").write('teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1" ssh-ed25519 %s\n'
                                 % open(owner_key + ".pub").read().split()[1])
        ssigners = os.path.join(root, "source_signers")
        open(ssigners, "w").write('teka-db-source-custodian namespaces="teka-db-source-fence@v1" ssh-ed25519 %s\n'
                                  % open(source_key + ".pub").read().split()[1])
        conf = os.path.join(root, "recovery.conf")
        open(conf, "w").write("ALLOWED_SIGNERS=%s\nALLOWED_SIGNERS_SHA256=%s\nSOURCE_SIGNERS=%s\nSOURCE_SIGNERS_SHA256=%s\nSOURCE_FENCE_KEY=%s\n"
                              % (signers, broker.sha256_file(signers), ssigners, broker.sha256_file(ssigners), source_key))
        os.chmod(conf, 0o600)
        identity = os.path.join(d["keys"], "age-identity.txt")
        r = sh(["age-keygen", "-o", identity])
        recipient = [l for l in r.stderr.decode().splitlines() if l.startswith("Public key:")][0].split()[-1]
        recipients = os.path.join(root, "age-recipients")
        open(recipients, "w").write(recipient + "\n")
        aws = os.path.join(d["bin"], "aws")
        open(aws, "w").write(AWS_STUB)
        os.chmod(aws, 0o700)
        snap_conf = os.path.join(root, "snapshot.conf")
        open(snap_conf, "w").write("BROKER=%s\nAGE_RECIPIENTS_FILE=%s\nS3_BUCKET=teka-lab-bucket\nS3_ENDPOINT=http://bucket.invalid\nS3_PREFIX=teka_production\n"
                                   "AWS_CONFIG_FILE=%s/aws-config\nAWS_SHARED_CREDENTIALS_FILE=%s/aws-credentials\nAWS_PROFILE_NAME=teka-snapshot\n"
                                   "STATE_DIR=%s\nWORK_PARENT=%s/work\nRETAIN_SNAP_DAYS=2\nRETAIN_DAILY_DAYS=35\n"
                                   % (BROKER, recipients, root, root, d["snapstate"], d["snapstate"]))
        os.chmod(snap_conf, 0o600)
        base_env = {"PATH": d["bin"] + ":" + os.environ.get("PATH", "/usr/bin:/bin"), "HOME": root, "TEKA_DBREC_TEST_ROOT": root}
        job_env = dict(base_env, TEKA_SNAP_CONF=snap_conf, TEKA_LAB_BUCKET_ROOT=d["bucket"],
                       TEKA_DBREC_TEST_PSQL_SOURCE=" ".join(S.psql_argv()),
                       TEKA_DBREC_TEST_PG_DUMP_SOURCE="docker exec -i %s pg_dump -U postgres -d teka_production" % S.name)

        def job(extra=None):
            r = sh(["/bin/bash", JOB], env=dict(job_env, **(extra or {})), timeout=1800)
            OUTPUTS.append(r.stdout + r.stderr)
            line = [l for l in r.stdout.decode().splitlines() if l.startswith("TEKA_SNAPSHOT_")]
            return r.returncode, (line[-1] if line else r.stderr.decode()[-200:])

        rc, line1 = job()
        check("JOB run 1: snapshot-bound record + age(zstd(pg_dump)) stored under COMPLIANCE lock as the day's 'daily' set",
              rc == 0 and line1.startswith("TEKA_SNAPSHOT_OK kind=daily"), line1)
        # Run 2 races a write: the job's snapshot is exported, then (paused) a write commits, then digests + dump run.
        time.sleep(1.2)
        race = {}

        def racer():
            # Only once the job's holder transaction has EXPORTED its snapshot (idle in transaction, paused): the write
            # then commits inside the job's window but after its snapshot, so it must be in neither digests nor dump.
            for _ in range(600):
                if S.q("postgres", "SELECT count(*) FROM pg_stat_activity WHERE datname = 'teka_production' AND state = 'idle in transaction' "
                                   "AND backend_xmin IS NOT NULL") == "1":
                    race["holder_seen"] = True
                    break
                time.sleep(0.05)
            race["r"] = q('INSERT INTO audit_event (actor_type, action, outcome, target_type, target_id, metadata) VALUES (\'system\', \'recovery_lab.race_write\', \'success\', \'household\', \'d0000000-0000-4000-8000-000000000001\', \'{"lab": "lost"}\') RETURNING 1')
        th = threading.Thread(target=racer)
        th.start()
        rc, line2 = job({"TEKA_DBREC_TEST_SNAPSHOT_PAUSE": "5"})
        th.join()
        check("JOB run 2 (15-minute 'snap15' set) completed while a concurrent write committed inside its snapshot window (no fence, no outage)",
              rc == 0 and line2.startswith("TEKA_SNAPSHOT_OK kind=snap15") and race.get("r") == "1" and race.get("holder_seen"), (line2, race))
        stored = sorted(os.path.relpath(os.path.join(dp, f), d["bucket"]) for dp, _, fs in os.walk(d["bucket"]) for f in fs if not f.endswith(".lock"))
        locks = [json.load(open(os.path.join(d["bucket"], s + ".lock"))) for s in stored]
        check("bucket: 2 complete sets (ciphertext + signed record + signature), every object COMPLIANCE-locked; daily vs snap15 prefixes",
              len(stored) == 6 and all(l["mode"] == "COMPLIANCE" for l in locks)
              and sum("/daily/" in s for s in stored) == 3 and sum("/snap15/" in s for s in stored) == 3, stored)
        ct2 = [s for s in stored if "/snap15/" in s and s.endswith(".dump.zst.age")][0]
        r = sh([aws, "s3api", "put-object", "--bucket", "x", "--key", "y", "--body", aws], env=dict(job_env))  # sanity: stub refuses unlocked put
        r2 = sh([aws, "--profile", "teka-snapshot", "s3api", "delete-object", "--bucket", ct2.split("/")[0], "--key", "/".join(ct2.split("/")[1:])],
                env=dict(job_env))
        check("bucket stand-in refuses an unlocked put and any delete (the Teka key is put-only)", r.returncode != 0 and r2.returncode != 0)

        # ------------------------------------------------------------------ AFTER the last snapshot: security changes
        p1_new_hash = hs[5]
        after = [
            ("P1 changes password (new real verifier; live trigger bumps credential_version)",
             q("UPDATE auth_account SET password = '%s' WHERE user_id = '%s' RETURNING 1" % (p1_new_hash, P1))),
            ("S1 replaces its TOTP factor (live trigger bumps the epoch)",
             q("UPDATE auth_two_factor SET secret = 'RCANARY-synthetic-ciphertext-4-replaced' WHERE user_id = '%s' RETURNING 1" % S1)),
            ("S2's pedagogical_admin grant is revoked",
             q("UPDATE staff_role_grant SET revoked_at = now(), revoked_by_operator = 'lab-operator', revoke_reason = 'lab revocation' "
               "WHERE user_id = '%s' AND revoked_at IS NULL RETURNING 1" % S2)),
            ("P2 requests account deletion", q("UPDATE auth_user SET status = 'deletion_requested' WHERE id = '%s' RETURNING 1" % P2)),
            ("H1 owner removes the caregiver (membership ends, grant revoked by the owner)",
             q("BEGIN; UPDATE child_grant SET revoked_at = now(), revoked_by_user_id = '%s' WHERE membership_id = 'e0000000-0000-4000-8000-000000000003' "
               "AND revoked_at IS NULL; UPDATE household_membership SET status = 'removed', ended_at = now() WHERE id = 'e0000000-0000-4000-8000-000000000003' "
               "RETURNING 1; COMMIT;" % P1)),
            ("ordinary data written after the snapshot", q('INSERT INTO audit_event (actor_type, action, outcome, target_type, target_id, metadata) VALUES (\'system\', \'recovery_lab.post_snapshot\', \'success\', \'household\', \'d0000000-0000-4000-8000-000000000001\', \'{"lab": "lost"}\') RETURNING 1')),
        ]
        check("S: six changes committed AFTER the last snapshot with every guard live: " + "; ".join(n for n, _ in after),
              all(v == "1" for _, v in after), [v for _, v in after])
        v = helper("verify", {"hash": q("SELECT password FROM auth_account WHERE user_id = '%s'" % P1), "candidates": [pw["p1_old"], pw["p1_new"]]}).get("ok")
        check("S (pre-loss): P1's live verifier accepts only the NEW password", v == [False, True], v)
        v = helper("verify", {"hash": pre["p1_hash"], "candidates": [pw["p1_old"], pw["p1_new"]]}).get("ok")
        check("the RISK: the verifier inside the last backup still accepts P1's OLD (superseded) password", v == [True, False], v)

        # ------------------------------------------------------------------ COMPLETE LOSS of the source host
        S.remove()
        os.unlink(source_key)
        check("TOTAL LOSS: source cluster + data destroyed and the source-custodian PRIVATE key deleted (public key stays pinned)",
              not S.exists() and not os.path.exists(source_key) and os.path.exists(source_key + ".pub"))

        # ------------------------------------------------------------------ owner Mac: restore from the bucket alone
        t0 = time.monotonic()
        env = dict(base_env)
        complete = sorted({s[:-len(".dump.zst.age")] for s in stored if s.endswith(".dump.zst.age")
                           if os.path.exists(os.path.join(d["bucket"], s[:-len(".dump.zst.age")] + ".snap.json.sig"))})
        latest = complete[-1]
        check("owner selects the newest COMPLETE object set from the bucket (the snap15 one)", "/snap15/" in latest, latest)

        def fetch(stem, tag):
            out = {}
            for suffix, name in ((".dump.zst.age", "ct"), (".snap.json", "rec"), (".snap.json.sig", "sig")):
                dst = os.path.join(d["owner"], tag + suffix)
                shutil.copyfile(os.path.join(d["bucket"], stem + suffix), dst)
                out[name] = dst
            plain = os.path.join(d["owner"], tag + ".dump")
            r = sh(["sh", "-c", 'age -d -i "$1" "$2" | zstd -q -d -o "$3"', "_", identity, out["ct"], plain])
            out["plain"] = plain if r.returncode == 0 else ""
            return out
        L = fetch(latest, "latest")
        D1 = fetch([c for c in complete if "/daily/" in c][0], "daily")
        check("owner Mac: age -d + zstd -d of the stored ciphertext (private identity, never on the server)", bool(L["plain"]) and bool(D1["plain"]))
        release_sha = sh(["git", "-C", REPO, "rev-parse", "HEAD"]).stdout.decode().strip()

        def write_point(path, rec=L["rec"], sig=L["sig"], plain=L["plain"], declare="yes"):
            if os.path.exists(path):
                os.unlink(path)
            return run_broker(env, "write-lost-recovery-point", "--t-snap=" + rec, "--t-snap-sig=" + sig, "--archive=" + plain, "--ciphertext=" + L["ct"],
                              "--release-sha=" + release_sha, "--declare-source-lost=" + declare, "--out=" + path,
                              "--object-key=" + latest + ".dump.zst.age")
        point = os.path.join(d["owner"], "point.json")

        def sign(path, ns, key=owner_key):
            if os.path.exists(path + ".sig"):
                os.unlink(path + ".sig")
            assert sh(["ssh-keygen", "-q", "-Y", "sign", "-f", key, "-n", ns, path]).returncode == 0
            return path + ".sig"
        rc, out, ref = write_point(point, declare="no")
        check("write-lost-recovery-point refuses without the explicit loss declaration", rc == 3 and ref == "usage_declare_source_lost", ref)
        rc, out, ref = write_point(point, plain=D1["plain"])
        check("PROVENANCE: an archive not attested by this signed snapshot record (the earlier daily dump) is refused",
              rc == 3 and ref == "archive_not_attested_by_source_snapshot", ref)
        forged = os.path.join(d["owner"], "forged.snap.json")
        shutil.copyfile(L["rec"], forged)
        rc, out, ref = write_point(point, rec=forged, sig=sign(forged, broker.NS_FENCE, owner_key))
        check("PROVENANCE: a snapshot record signed by the OWNER key (not the pinned source custodian) is refused", rc == 3 and ref == "signature_invalid", ref)
        rec = json.load(open(L["rec"]))
        rec["manifest_digest"] = "0" * 64
        open(forged, "wb").write(broker.canonical_json(rec))
        shutil.copyfile(L["sig"], forged + ".sig")
        rc, out, ref = write_point(point, rec=forged, sig=forged + ".sig")
        check("PROVENANCE: an edited snapshot record under the original custodian signature is refused", rc == 3 and ref == "signature_invalid", ref)
        rc, out, ref = write_point(point)
        pj = first_json(out)
        check("S1 recovery point: interval evidence snapshot_bound_lost_source, archive attested by the custodian-signed snapshot record",
              rc == 0 and pj.get("interval_evidence") == "snapshot_bound_lost_source", ref)
        point_sig = sign(point, broker.NS_POINT)
        dec = os.path.join(d["owner"], "decrypted.dump")
        rc, out, ref = run_broker(env, "decrypt", "--point=" + point, "--point-sig=" + point_sig, "--encrypted=" + L["ct"], "--identity=" + identity, "--out=" + dec)
        check("broker decrypt: ciphertext SHA bound by S1 before age -d; plaintext SHA == S1", rc == 0, ref)
        bundle = os.path.join(d["owner"], "bundle")
        rc, out, ref = run_broker(env, "build-bundle", "--point=" + point, "--point-sig=" + point_sig, "--archive=" + dec, "--t-dump=" + L["rec"],
                                  "--t-dump-sig=" + L["sig"], "--t-final=" + L["rec"], "--t-final-sig=" + L["sig"],
                                  "--migrations=" + os.path.join(REPO, "src/server/db/migrations"), "--out=" + bundle + "-x")
        check("the FENCED build-bundle verb refuses a lost-source point", rc == 3 and ref == "point_lane_mismatch", ref)
        rc, out, ref = run_broker(env, "build-lost-bundle", "--point=" + point, "--point-sig=" + point_sig, "--archive=" + dec, "--t-snap=" + L["rec"],
                                  "--t-snap-sig=" + L["sig"], "--migrations=" + os.path.join(REPO, "src/server/db/migrations"), "--out=" + bundle)
        check("build-lost-bundle: reference from the exact migrations == snapshot catalog; quarantine content == the signed snapshot digests "
              "(so the raced write is provably NOT in the archive)", rc == 0, ref or out[-300:])
        if rc != 0:
            raise SystemExit("bundle failed")
        check("bundle binds the lost-source plan", json.load(open(os.path.join(bundle, "bundle.json")))["plan_id"] == broker.PLAN_ID_LOST)
        check("TD-85: build-lost-bundle selected the reference overlay %s" % ("base_v2" if v2 else "absent"),
              first_json(out).get("preflight_overlay") == ("base_v2" if v2 else "absent"), first_json(out))
        TIMINGS["owner_mac_seconds"] = round(time.monotonic() - t0, 1)

        # ------------------------------------------------------------------ new target cluster T
        T.start()
        check("T: reviewed role model + empty teka_production", T.q("postgres", "\n".join(broker.PROVISION_SQL)) == "")
        T.q("postgres", "CREATE DATABASE sister_sentinel;")
        T.q("sister_sentinel", "CREATE TABLE sentinel (id int PRIMARY KEY, v text); INSERT INTO sentinel VALUES (1, 'unrelated-app-sentinel');")
        sister0 = T.q("sister_sentinel", "SELECT md5(string_agg(s::text, ',')) FROM sentinel s")
        hba = "local all postgres trust\nlocal teka_production teka_migrator trust\n"
        T.write("$PGDATA/pg_hba.conf", hba)
        T.q("postgres", "SELECT pg_reload_conf();")
        if v2:
            r = sh(T.psql_argv() + ["-X", "-q", "-v", "ON_ERROR_STOP=1"], data=open(PREFLIGHT_TARGET, "rb").read())
            check("T (TD-85): teka_preflight provisioned with provision-teka-recovery-preflight-role.sql", r.returncode == 0, r.stderr.decode()[-200:])
        t_sysid = T.sysid()
        check("two distinct clusters (the lost one and the new one)", s_sysid != t_sysid)
        env.update({"TEKA_DBREC_TEST_PSQL_ADMIN": " ".join(T.psql_argv()), "TEKA_DBREC_TEST_PSQL_MIGRATOR": " ".join(T.psql_argv(user="teka_migrator")),
                    "TEKA_DBREC_TEST_STAGE_CONTAINER": T.name, "TEKA_DBREC_TEST_HOSTNAME": "teka-db-recovery-lab"})
        rc, out, ref = run_broker(env, "prepare-target")
        prep = first_json(out)
        check("prepare-target on T: empty DB, role model, closed HBA, fresh nonce", rc == 0 and prep.get("system_identifier") == t_sysid, ref)

        def authorize(statement, name, plan=None):
            path = os.path.join(d["owner"], name)
            if os.path.exists(path):
                os.unlink(path)
            rc, out, ref = run_broker(env, "write-target-authorization", "--point=" + point, "--bundle=" + bundle, "--target-hostname=teka-db-recovery-lab",
                                      "--target-system-identifier=" + t_sysid, "--nonce=" + prep["nonce"], "--statement=" + statement, "--out=" + path)
            if rc == 0 and plan:
                r = json.load(open(path))
                r["plan_id"], r["plan_sha256"] = plan, broker.plan_sha256(plan)
                os.unlink(path)
                open(path, "wb").write(broker.canonical_json(r))
            return rc, ref, path

        def adopt(path):
            return run_broker(env, "adopt", "--point=" + point, "--point-sig=" + point_sig, "--authorization=" + path,
                              "--authorization-sig=" + sign(path, broker.NS_TARGET), "--bundle=" + bundle)
        rc, ref, _ = authorize(broker.TARGET_STATEMENT, "auth-fenced-statement.json")
        check("S2 with the FENCED statement for a lost-source point cannot be written (the owner must sign the loss declaration)",
              rc == 3 and ref == "target_shape", ref)
        rc, ref, a = authorize(broker.TARGET_STATEMENT_LOST, "auth-wrong-plan.json", plan=broker.PLAN_ID)
        r = json.load(open(a))
        r["statement"] = broker.TARGET_STATEMENT
        os.unlink(a)
        open(a, "wb").write(broker.canonical_json(r))
        rc, out, ref = adopt(a)
        check("an S2 that binds the FENCED plan (no security reset) for a lost-source point is refused before any mutation",
              rc == 3 and ref == "authorization_binds_other_plan" and not os.listdir(os.path.join(root, "state", "consumed")), ref)
        rc, ref, a = authorize(broker.TARGET_STATEMENT_LOST, "auth.json")
        t0 = time.monotonic()
        rc, out, ref = adopt(a)
        a_sig = a + ".sig"
        res = first_json(out)
        TIMINGS["adopt_and_verify_seconds"] = round(time.monotonic() - t0, 1)
        check("ADOPT committed in one transaction (lost-source plan: reconcile + fail-safe reset, invariants TR050/TR051 inside)",
              res.get("adopt") == "COMMITTED", res)
        check("VERIFY PASS (catalog == reference; content == signed snapshot except reconciled / reset tables; reset invariants; RLS deny; HBA closed)",
              rc == 0 and "RECOVERY_VERIFY=PASS" in out, out[-300:])

        # ------------------------------------------------------------------ the security outcome on T
        tq = lambda sql, user="postgres": T.q("teka_production", sql, user)  # noqa: E731
        check("T: zero sessions, step-ups, permits, MFA challenges and reset values (every pre-loss bearer gone)",
              tq("SELECT (SELECT count(*) FROM auth_session) + (SELECT count(*) FROM auth_step_up) + (SELECT count(*) FROM auth_session_permit) "
                 "+ (SELECT count(*) FROM auth_mfa_challenge) + (SELECT count(*) FROM auth_verification)") == "0")
        check("STALE CREDENTIALS: no adult has a password verifier on T (5 of 5 cleared); the resurrected pre-change P1 verifier is gone",
              tq("SELECT count(*) || '|' || count(*) FILTER (WHERE password IS NULL) FROM auth_account") == "5|5")
        check("P1 credential_version on T = backup value + 1 (what the live trigger does on a credential change)",
              tq("SELECT credential_version FROM auth_security_state WHERE user_id = '%s'" % P1) == str(int(pre["p1_cv"]) + 1))
        check("MFA CHANGE: S1's factor on T is the PRE-replacement one (lost change) — kept, so staff are never locked out (all-factor-loss is disabled)",
              tq("SELECT md5(secret) FROM auth_two_factor WHERE user_id = '%s'" % S1) == pre["s1_secret"])
        check("REVOKED PERMISSIONS: no active staff grant on T (S2's lost revocation and every other grant: revoked, reason lost-source)",
              tq("SELECT count(*) FILTER (WHERE revoked_at IS NULL) || '|' || count(*) FILTER (WHERE revoked_by_operator = 'teka-db-recovery:lost-source') "
                 "FROM staff_role_grant") == "0|2")
        check("a revoked grant cannot be revived on T (live 0001 guard): re-confirmation is a NEW grant by the owner",
              tq("UPDATE staff_role_grant SET revoked_at = NULL, revoked_by_operator = NULL, revoke_reason = NULL WHERE user_id = '%s'" % S2) == "ERROR 23514")
        check("CAREGIVER: the membership whose removal was lost is ended on T (no active caregiver membership)",
              tq("SELECT count(*) FROM household_membership WHERE role = 'caregiver' AND status = 'active'") == "0"
              and tq("SELECT status FROM household_membership WHERE id = 'e0000000-0000-4000-8000-000000000003'") == "removed")
        check("DELETED ACCOUNT: P2's lost deletion request is not on T (status active) but the account has no verifier: inaccessible until the "
              "owner re-applies the request (runbook §12.4)",
              tq("SELECT u.status || '|' || (a.password IS NULL)::text FROM auth_user u JOIN auth_account a ON a.user_id = u.id WHERE u.id = '%s'" % P2)
              == "active|true")
        check("DATA LOSS IS REAL (RPO > 0): the post-snapshot write and the raced write are both absent; pre-snapshot data present",
              tq("SELECT count(*) FROM audit_event WHERE action IN ('recovery_lab.post_snapshot', 'recovery_lab.race_write')") == "0"
              and tq("SELECT count(*) FROM learning_session") == "1")
        check("T: seal bound to T's own system identifier (not the lost source's)",
              tq("SELECT system_identifier FROM database_purpose") == t_sysid != s_sysid)
        check("unrelated database on T unchanged", T.q("sister_sentinel", "SELECT md5(string_agg(s::text, ',')) FROM sentinel s") == sister0)
        if v2:
            check("V2 (TD-85): every switch OFF on T (they were ON at the source)", tq(V2_SWITCHES) == "false|false|false")
            check("TD-85: teka_preflight on T NOLOGIN, no password verifier (the source had one), no elevated attribute",
                  tq("SELECT concat_ws('|', rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication, rolpassword IS NULL) "
                     "FROM pg_authid WHERE rolname = 'teka_preflight'") == "f|f|f|f|f|f|t")
            t_reach = tq(PF_REACH)
            readable = [x.split(":")[0] for x in t_reach.split(";") if x.split(":")[1][:2] != "00"]
            check("TD-85: teka_preflight's relation privileges on T == on the lost source; no write anywhere; no child / household / auth / learning read",
                  t_reach == src_reach and len(readable) > 30 and all(x.split(":")[1][2:] == "00" for x in t_reach.split(";"))
                  and not [r for r in readable if re.search(r"child|household|auth_|learning_session|attempt|enrollment|staff_role|mail|audit", r)],
                  readable[:5])

        # ------------------------------------------------------------------ opening gate
        common = ("--point=" + point, "--point-sig=" + point_sig, "--authorization=" + a, "--authorization-sig=" + a_sig, "--bundle=" + bundle)
        rc, out, ref = run_broker(env, "open-check-lost", *common)
        oc = first_json(out)
        check("open-check-lost immediately after adoption: HOLD (24 h e-mail verification TTL since the committed outcome)",
              rc == 3 and oc.get("open_check") == "HOLD" and oc.get("reasons") == ["email_verification_ttl_not_elapsed_since_adoption"], oc.get("reasons"))
        later = broker.utc_text(broker.parse_utc(oc["open_not_before"], "x") + broker.dt.timedelta(minutes=1))
        rc, out, ref = run_broker(dict(env, TEKA_DBREC_TEST_NOW=later), "open-check-lost", *common)
        check("open-check-lost after the TTL: OPEN_READY (live re-verification, HBA closed, nobody connected)",
              rc == 0 and first_json(out).get("open_check") == "OPEN_READY", first_json(out).get("reasons"))
        rc, out, ref = run_broker(dict(env, TEKA_DBREC_TEST_NOW=later), "open-check", *common, "--t-final=" + L["rec"], "--t-final-sig=" + L["sig"])
        check("the FENCED open-check cannot be used for a lost-source generation (no fence record exists)", rc == 3, ref)

        # ------------------------------------------------------------------ after the owner opens: what an attacker / a user can do
        T.write("$PGDATA/pg_hba.conf", hba + "local teka_production teka_app trust\n")
        T.q("postgres", "SELECT pg_reload_conf();")
        time.sleep(0.5)
        ctx = ("BEGIN; SET LOCAL ROLE teka_app; SELECT set_config('teka.session_id', '%s', true), set_config('teka.user_id', '%s', true), "
               "set_config('teka.ctx_xact', pg_current_xact_id()::text, true) \\g /dev/null\n SELECT %s; COMMIT;")

        def session_for(uid):
            """What sign-in does AFTER the real verifier accepted a password: the live guard stamps the CURRENT epoch."""
            return tq("INSERT INTO auth_session (token, user_id, expires_at, teka_assurance, teka_lifetime, teka_authenticated_at, teka_last_activity_at, "
                      "teka_credential_version, teka_proof_security_epoch) SELECT 'lab-%s', st.user_id, now() + interval '1 hour', 'password', 'parent_sliding', "
                      "statement_timestamp(), statement_timestamp(), st.credential_version, st.security_epoch FROM auth_security_state st "
                      "WHERE st.user_id = '%s' RETURNING id" % (secrets.token_hex(4), uid))
        stale = tq(ctx % ("40000000-0000-4000-8000-000000000004", S1, "public.teka_editorial_create_package('2026-10', array['PS','GS'])"))
        check("a pre-loss staff session id (with its step-up) cannot act on T", stale == "ERROR TKE01", stale)
        old = tq(ctx % ("40000000-0000-4000-8000-000000000001", P1, "(SELECT count(*) FROM child_profile)"))
        check("a pre-loss parent session id reads nothing on T", old == "0", old)
        carer = tq(ctx % (session_for(CARER), CARER, "(SELECT count(*) FROM child_profile) || '|' || (SELECT count(*) FROM household)"))
        check("even a CURRENT session of the caregiver (as if it had reset its password) reads 0 children / 0 households: its removal holds",
              carer == "0|0", carer)
        s2 = tq(ctx % (session_for(S2), S2, "public.teka_editorial_create_package('2026-10', array['PS','GS'])"))
        check("even a CURRENT session of S2 (revoked after the snapshot) cannot act as staff on T", s2.startswith("ERROR"), s2)
        # P1's legitimate way back: a fresh e-mail reset writes a new verifier (simulated: the library's credential update).
        reset = tq("UPDATE auth_account SET password = '%s' WHERE user_id = '%s' RETURNING 1" % (hs[6], P1))
        v = helper("verify", {"hash": tq("SELECT password FROM auth_account WHERE user_id = '%s'" % P1),
                              "candidates": [pw["p1_old"], pw["p1_new"], pw["p1_reset"]]}).get("ok")
        own = tq(ctx % (session_for(P1), P1, "(SELECT count(*) FROM child_profile WHERE household_id = 'd0000000-0000-4000-8000-000000000001') || '|' "
                        "|| (SELECT count(*) FROM child_profile WHERE household_id = 'd0000000-0000-4000-8000-000000000002')"))
        check("P1's way back: after a fresh reset only the NEW reset password verifies (old and lost-new refused); the live trigger accepts the "
              "new verifier; P1 sees its own children and none of H2",
              reset == "1" and v == [False, False, True] and own.split("|")[1:] == ["0"] and own.split("|")[0] not in ("", "0"), (reset, v, own))
        TIMINGS["total_seconds"] = round(time.monotonic() - t_all, 1)

        # ------------------------------------------------------------------ privacy
        blob = b"".join(OUTPUTS) + open(os.path.join(root, "state", "receipts.jsonl"), "rb").read() + json.dumps(RESULTS).encode()
        check("broker + job outputs, receipts and check details carry no row content, address, key, lab password or verifier",
              not any(c in blob for c in CANARIES) and not any(s.encode() in blob for s in SECRETS),
              [c.decode() for c in CANARIES if c in blob])
    finally:
        S.remove()
        T.remove()
        time.sleep(1)
        now = docker_state()
        check("cleanup: docker containers / volumes back to the pre-run state", now == before,
              {k: sorted(set(now[k]) ^ set(before[k])) for k in now})
        shutil.rmtree(root, ignore_errors=True)
    passed = sum(r["ok"] for r in RESULTS)
    print(json.dumps({"lost_source_lab": "%d/%d" % (passed, len(RESULTS)), "timings": TIMINGS}, sort_keys=True))
    return 0 if passed == len(RESULTS) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
