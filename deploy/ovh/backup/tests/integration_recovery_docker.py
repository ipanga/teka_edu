#!/usr/bin/env python3
"""Cross-cluster FENCED recovery lab (local Docker only, two disposable OFFLINE PostgreSQL 17.11 clusters).

  python3 -I integration_recovery_docker.py --work <scratch dir> --node-modules <dir with drizzle-orm, pg, esbuild>
      [--rollback-0031 --tree-0030 <reviewed 0030 migrations dir>] [--preflight absent|base|base_v2]
      [--programme-last YYYY-MM-DD]

TD-91 (Phase 10-A): --programme-last sets the pilot_programme row's last_lesson_date (default 2026-09-11, first lesson
2026-09-01). A window over 62 days is accepted only from 0033_v2_programme_school_year (366-day rule).

TD-85 (Phase 10-A): --preflight (default base_v2 on a V2 tree, as production since 2026-12-12 07:38Z) gives the source the
teka_preflight role exactly as production got it: deploy/ovh/db/provision-teka-preflight-role.sql (AUTH-ROLE, a LOGIN
role with a password) and, for base_v2, the FIRST-RELEASE-PROCEDURE §9a grants (AUTH-GRANT) read from that document.
The target then gets deploy/ovh/db/provision-teka-recovery-preflight-role.sql; the lab proves the restored role is
NOLOGIN without a password, reads exactly what the source role read and nothing private, writes nothing, and that
the broker refuses a target whose role differs from the bundle's requirement.

V2 (Phase 08.2, R61): on a tree with 0024-0031 the source also holds FICTIONAL V2 learner rows (scripts/v2/
phase05c-rehearsal/v2-learner-seed.sql, superuser + replica mode, as the R10 upgrade rig) and every V2 switch ON; the
adopted target must hold the V2 content byte-equal and every V2 switch OFF. --rollback-0031: the source is taken
back to 0030 with docs/v2-phase07d1/player/rollback-0031.sql (as teka_migrator) before the fence; the current tree is
then refused (hold_release_journal_differs) and the bundle is built from --tree-0030.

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
V2_SEED = os.path.join(REPO, "scripts", "v2", "phase05c-rehearsal", "v2-learner-seed.sql")
ROLLBACK_0031 = os.path.join(REPO, "docs", "v2-phase07d1", "player", "rollback-0031.sql")
PREFLIGHT_PROD = os.path.join(REPO, "deploy", "ovh", "db", "provision-teka-preflight-role.sql")
PREFLIGHT_TARGET = os.path.join(REPO, "deploy", "ovh", "db", "provision-teka-recovery-preflight-role.sql")
FIRST_RELEASE = os.path.join(REPO, "docs", "v2-phase09a", "FIRST-RELEASE-PROCEDURE.md")
# Every relation of the data schemas -> the privileges a role holds on it (has_*_privilege; the same text on S and T).
PRIV_MAP = ("SELECT coalesce(string_agg(n.nspname || '.' || c.relname || ':' || concat_ws(',', "
            "CASE WHEN has_table_privilege('%(r)s', c.oid, 'SELECT') THEN 'select' END, "
            "CASE WHEN has_any_column_privilege('%(r)s', c.oid, 'SELECT') THEN 'colselect' END, "
            "CASE WHEN has_table_privilege('%(r)s', c.oid, 'INSERT') THEN 'insert' END, CASE WHEN has_table_privilege('%(r)s', c.oid, 'UPDATE') THEN 'update' END, "
            "CASE WHEN has_table_privilege('%(r)s', c.oid, 'DELETE') THEN 'delete' END, CASE WHEN has_table_privilege('%(r)s', c.oid, 'TRUNCATE') THEN 'truncate' END, "
            "CASE WHEN has_table_privilege('%(r)s', c.oid, 'REFERENCES') THEN 'references' END, CASE WHEN has_table_privilege('%(r)s', c.oid, 'TRIGGER') THEN 'trigger' END, "
            "CASE WHEN has_table_privilege('%(r)s', c.oid, 'MAINTAIN') THEN 'maintain' END, "
            "CASE WHEN has_any_column_privilege('%(r)s', c.oid, 'INSERT, UPDATE, REFERENCES') THEN 'colwrite' END), ';' ORDER BY n.nspname || '.' || c.relname COLLATE \"C\") "
            "FILTER (WHERE has_table_privilege('%(r)s', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN') "
            "OR has_any_column_privilege('%(r)s', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')), '') "
            "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname IN ('public', 'drizzle', 'teka_superadmin', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release') "
            "AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')")
V2_SWITCHES = ("SELECT (SELECT published_read OR staff_draft_read OR family_enrollment_write FROM teka_v2.runtime_toggle)::text || '|' || "
               "(SELECT staff_editorial OR family_read OR family_progress FROM teka_v2_pilot.runtime_toggle)::text || '|' || "
               "(SELECT family_read OR family_progress FROM teka_v2_release.runtime_toggle)::text")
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

    def start(self, server_args=()):
        r = sh(["docker", "run", "-d", "--pull", "never", "--name", self.name, "--label", "teka.disposable=dbrec-it", "--network", "none",
                "--tmpfs", "/var/lib/postgresql/data:rw,size=1g", "--memory", "1g", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE_ID]
               + (["postgres"] + list(server_args) if server_args else []))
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
    rollback_0031 = "--rollback-0031" in argv
    tree = os.path.join(REPO, "src", "server", "db", "migrations")
    chain = broker.migration_chain(tree)
    v2 = len(chain) > 24
    has_programme = False  # set at the source build when the tree has 0032 (pilot_programme)
    preflight = argv[argv.index("--preflight") + 1] if "--preflight" in argv else ("base_v2" if v2 else "base")
    assert preflight in ("absent", "base", "base_v2") and (v2 or preflight != "base_v2"), "--preflight absent|base|base_v2 (base_v2 needs a V2 tree)"
    print("TD-85 preflight variant: %s" % preflight, flush=True)
    programme_last = argv[argv.index("--programme-last") + 1] if "--programme-last" in argv else "2026-09-11"
    assert len(programme_last) == 10 and programme_last[4] == programme_last[7] == "-" and programme_last.replace("-", "").isdigit(), "--programme-last YYYY-MM-DD"
    bundle_tree = os.path.abspath(argv[argv.index("--tree-0030") + 1]) if rollback_0031 else tree
    if rollback_0031:
        c30 = broker.migration_chain(bundle_tree)
        assert [x[:3] for x in c30] == [x[:3] for x in chain[:31]] and len(c30) == 31, "--tree-0030 is not the current tree up to 0030"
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
        # Per-run lab identity: a unique cluster_name fixed at server start, a per-run sentinel token in the maintenance
        # database (never in teka_production, so no content digest sees it) and the system identifier. The seed
        # re-reads all three on its own writing connections and refuses any mismatch before its first write.
        lab_cluster = "teka_dbrec_src_" + secrets.token_hex(12)
        lab_sentinel = secrets.token_hex(32)
        S.start(["-c", "cluster_name=" + lab_cluster])
        check("source: per-run lab identity (cluster_name + sentinel) in place",
              S.q("postgres", "CREATE TABLE public.teka_dbrec_lab_sentinel (token text PRIMARY KEY); INSERT INTO public.teka_dbrec_lab_sentinel VALUES ('%s');" % lab_sentinel) == ""
              and S.q("postgres", "SELECT current_setting('cluster_name')") == lab_cluster)
        lab_env = {"TEKA_DBREC_SEED_CLUSTER_NAME": lab_cluster, "TEKA_DBREC_SEED_SENTINEL": lab_sentinel, "TEKA_DBREC_SEED_SYSID": S.sysid()}
        check("source: reviewed role model provisioned", S.q("postgres", "\n".join(broker.PROVISION_SQL)) == "")
        seed_js = os.path.join(root, "seed", "seed.cjs")
        os.makedirs(os.path.dirname(seed_js))
        r = sh([os.path.join(nm, ".bin", "esbuild"), SEED_TS, "--bundle", "--platform=node", "--format=cjs", "--target=node22", "--packages=external",
                "--log-level=error", '--define:import.meta.url="file:///w/scripts/db/recovery-seed.js"',
                '--define:import.meta.dirname="/w/tests/fixtures/editorial"', "--tsconfig=" + os.path.join(REPO, "tsconfig.json"), "--outfile=" + seed_js])
        check("seed bundled with the repository esbuild", r.returncode == 0, r.stderr.decode()[-200:])
        node_image = sh(["docker", "image", "inspect", "--format", "{{.Id}}", argv[argv.index("--node-image") + 1] if "--node-image" in argv else
                         "sha256:0e2646ab57e77b7a384a0cb59b6815b182c77e1f9c3ba36bd8435bd9c4e6680e"]).stdout.decode().strip()

        def seed(mode, **override):
            ident = []
            for k, v in dict(lab_env, **override).items():
                ident += ["-e", "%s=%s" % (k, v)]
            r = sh(["docker", "run", "--rm", "--pull", "never", "--network", "container:" + S.name, "-v", REPO + ":/w:ro", "-v", nm + ":/node_modules:ro",
                    "-v", os.path.dirname(seed_js) + ":/seed:ro", "-w", "/w", "-e", "TEKA_DBREC_SEED_DISPOSABLE=1"] + ident + ["--read-only", "--tmpfs", "/tmp",
                    "--label", "teka.disposable=dbrec-it", node_image, "node", "/seed/seed.cjs", mode])
            lines = [l for l in r.stdout.decode().splitlines() if l.startswith("{")]
            return r.returncode, json.loads(lines[-1]) if lines else {"err": r.stderr.decode()[-300:]}

        def relations():
            return S.q("teka_production", "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                       "WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast') AND n.nspname NOT LIKE 'pg_temp%' AND n.nspname NOT LIKE 'pg_toast_temp%'")
        refusals = [seed("base", TEKA_DBREC_SEED_SENTINEL=secrets.token_hex(32)),
                    seed("base", TEKA_DBREC_SEED_CLUSTER_NAME="teka_dbrec_src_" + secrets.token_hex(12)),
                    seed("base", TEKA_DBREC_SEED_SYSID="7000000000000000001"),
                    seed("base", TEKA_DBREC_SEED_SENTINEL="")]
        check("seed refuses a mismatched / missing lab identity before any write (sentinel, cluster_name, sysid, absent)",
              all(rc == 3 and ("lab sentinel mismatch" in o.get("err", "") or "lab cluster identity mismatch" in o.get("err", "")
                               or "lab identity missing or malformed" in o.get("err", "")) for rc, o in refusals) and relations() == "0",
              [(rc, o.get("err", "")[-80:]) for rc, o in refusals])
        rc, out = seed("base")
        check("source: REAL migrator (%d, the tree's journal), accepted curriculum" % len(chain) + ", productionSeal -> canonical_production",
              rc == 0 and out.get("migrated", {}).get("total") == len(chain) and out.get("seal") == "sealed" and out.get("class") == "canonical_production", out)
        r = sh(S.psql_argv() + ["-X", "-q", "-v", "ON_ERROR_STOP=1"], data=open(FIXTURE, "rb").read())
        check("source: synthetic households / staff / sessions with every guard live", r.returncode == 0, r.stderr.decode()[-200:])
        rc, out = seed("editorial")
        check("source: production owner_acceptance + attestation via the reviewed definers; progress via the app's inserts",
              rc == 0 and out.get("decision") == "owner_acceptance" and out.get("scope") == "canonical_production"
              and out.get("counts", {}).get("attestation") == 1 and out.get("counts", {}).get("learning_session") == 1, out)
        if v2:
            seed_sql = open(V2_SEED).read()
            if rollback_0031:  # rollback-0031.sql refuses while not-assessed records exist (documented down-script rule)
                a = seed_sql.index("insert into teka_v2_pilot.attempt_not_assessed")
                seed_sql = seed_sql[:a] + seed_sql[seed_sql.index(";", a) + 1:]
            r = sh(S.psql_argv() + ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-v", "hid=d0000000-0000-4000-8000-000000000002",
                                    "-v", "cid=f0000000-0000-4000-8000-000000000003", "-v", "uid=a0000000-0000-4000-8000-000000000002"], data=seed_sql.encode())
            check("source V2: fictional learner rows (release chain, 2 pilot households, 2 enrolments, attempts + events)", r.returncode == 0,
                  r.stderr.decode()[-200:])
            on = ("BEGIN; SET LOCAL session_replication_role = replica; UPDATE teka_v2.runtime_toggle SET published_read = true, family_enrollment_write = true; "
                  "UPDATE teka_v2_pilot.runtime_toggle SET family_read = true, family_progress = true; "
                  "UPDATE teka_v2_release.runtime_toggle SET family_read = true, family_progress = true; COMMIT;")
            check("source V2: every family switch ON at the source", S.q("teka_production", on) == "" and S.q("teka_production", V2_SWITCHES) == "true|true|true")
            # Phase 09-A / 0032 (APP stream): when the tree has the pilot programme, the source also holds its singleton row.
            has_programme = S.q("teka_production", "SELECT to_regclass('teka_v2_release.pilot_programme') IS NOT NULL") == "t"
            if has_programme:
                check("source V2: a pilot_programme row (0032) at the source, window 2026-09-01 .. %s" % programme_last,
                      S.q("teka_production", "BEGIN; SET LOCAL session_replication_role = replica; INSERT INTO teka_v2_release.pilot_programme "
                          "(id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference) VALUES (1, '2026-09-01', '%s', "
                          "'2026-12-14', 'lab', 'fictional lab row'); COMMIT;" % programme_last) == "")
                print("pilot_programme window days: %s" % S.q("teka_production", "SELECT last_lesson_date - first_lesson_date FROM teka_v2_release.pilot_programme"), flush=True)
            check("source V2: an approved, visible edition (edition_approval row bound to the edition's content SHA-256)",
                  S.q("teka_production", "BEGIN; SET LOCAL session_replication_role = replica; INSERT INTO teka_v2_release.edition_approval "
                      "(edition_id, content_sha256, media_manifest_sha256, approved_by, approval_reference) SELECT e.id, e.content_sha256, '%s', "
                      "'lab owner (fictional)', 'fictional lab approval' FROM teka_v2_pilot.lesson_edition e JOIN teka_v2_pilot.visible_edition v "
                      "ON v.edition_id = e.id WHERE e.id = 'a8000000-0000-4000-8000-000000000003'; COMMIT;" % secrets.token_hex(32)) == ""
                  and S.q("teka_production", "SELECT count(*) FROM teka_v2_release.edition_approval") == "1")
            check("source V2: attempts and events present",
                  S.q("teka_production", "SELECT (SELECT count(*) FROM teka_v2_pilot.lesson_attempt) || '|' || (SELECT count(*) FROM teka_v2_pilot.attempt_event) "
                      "|| '|' || (SELECT count(*) FROM teka_v2_release.pilot_household)") == "2|5|2")
        if rollback_0031:
            r = sh(S.psql_argv(user="teka_migrator") + ["-X", "-q", "-v", "ON_ERROR_STOP=1"], data=open(ROLLBACK_0031, "rb").read())
            check("source: rollback-0031.sql applied as teka_migrator (journal ends at 0030, attempt_not_assessed gone)",
                  r.returncode == 0 and S.q("teka_production", "SELECT count(*) || '|' || max(created_at) FROM drizzle.__drizzle_migrations") == "31|%d" % c30[-1][2]
                  and S.q("teka_production", "SELECT to_regclass('teka_v2_pilot.attempt_not_assessed') IS NULL") == "t", r.stderr.decode()[-200:])
        if preflight != "absent":
            # TD-85: exactly the production sequence. AUTH-ROLE (2026-12-11): the reviewed file as the superuser, then a
            # password (\password in production); AUTH-GRANT (2026-12-12, after 0032): the §9a statements of the procedure.
            r = sh(S.psql_argv() + ["-X", "-q", "-v", "ON_ERROR_STOP=1"], data=open(PREFLIGHT_PROD, "rb").read())
            check("source TD-85: teka_preflight provisioned with the PRODUCTION file (AUTH-ROLE), password set, LOGIN, read-only default",
                  r.returncode == 0 and S.q("teka_production", "ALTER ROLE teka_preflight PASSWORD '%s'" % secrets.token_hex(16)) == ""
                  and S.q("teka_production", "SELECT rolcanlogin::text || '|' || (rolpassword IS NOT NULL)::text FROM pg_authid WHERE rolname = 'teka_preflight'") == "true|true"
                  and "default_transaction_read_only=on" in S.q("teka_production", "SELECT array_to_string(setconfig, ',') FROM pg_db_role_setting WHERE setrole = 'teka_preflight'::regrole"),
                  r.stderr.decode()[-200:])
            if preflight == "base_v2":
                sec = open(FIRST_RELEASE).read().split("## 9a.", 1)[1].split("\n## ", 1)[0]
                grants = [l for l in sec.splitlines() if l.startswith("GRANT ")]
                verification = sec.split("-- verification (expect eight t):", 1)[1].split("```", 1)[0]
                check("source TD-85: FIRST-RELEASE-PROCEDURE §9a grants (AUTH-GRANT) applied as in production; its verification = 8 x t",
                      len(grants) == 3 and S.q("teka_production", "\n".join(grants)) == "" and S.q("teka_production", verification) == "|".join(["t"] * 8))
            src_priv = S.q("teka_production", PRIV_MAP % {"r": "teka_preflight"})
            check("source TD-85: teka_preflight reads reference / switch / programme tables only (no write)",
                  src_priv and not src_priv.startswith("ERROR") and all(x.split(":")[1] in ("select", "select,colselect", "colselect") for x in src_priv.split(";")),
                  src_priv[:200])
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
        owner_key, wrong_key, source_key = keygen("owner"), keygen("wrong"), keygen("source-custodian")
        pub = open(owner_key + ".pub").read().split()
        signers = os.path.join(root, "allowed_signers")
        open(signers, "w").write('teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1" ssh-ed25519 %s\n' % pub[1])
        ssigners = os.path.join(root, "source_signers")
        open(ssigners, "w").write('teka-db-source-custodian namespaces="teka-db-source-fence@v1" ssh-ed25519 %s\n'
                                  % open(source_key + ".pub").read().split()[1])
        conf = os.path.join(root, "recovery.conf")
        conf_text = ("ALLOWED_SIGNERS=%s\nALLOWED_SIGNERS_SHA256=%s\nSOURCE_SIGNERS=%s\nSOURCE_SIGNERS_SHA256=%s\nSOURCE_FENCE_KEY=%s\n"
                     % (signers, broker.sha256_file(signers), ssigners, broker.sha256_file(ssigners), source_key))
        open(conf, "w").write(conf_text)
        os.chmod(conf, 0o600)

        def sign(path, ns, key=owner_key):
            if os.path.exists(path + ".sig"):
                os.unlink(path + ".sig")
            assert sh(["ssh-keygen", "-q", "-Y", "sign", "-f", key, "-n", ns, path]).returncode == 0
            return path + ".sig"

        env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": root, "TEKA_DBREC_TEST_ROOT": root,
               "TEKA_DBREC_TEST_PSQL_SOURCE": " ".join(S.psql_argv()), "TEKA_DBREC_TEST_PSQL_ADMIN": " ".join(T.psql_argv()),
               "TEKA_DBREC_TEST_PSQL_MIGRATOR": " ".join(T.psql_argv(user="teka_migrator")), "TEKA_DBREC_TEST_STAGE_CONTAINER": T.name,
               "TEKA_DBREC_TEST_HOSTNAME": "teka-db-recovery-lab"}

        def fence(phase, name, *extra, e2=None):
            p = os.path.join(files, name)
            rc, out, ref = run_broker(e2 or env, "fence-identity", "--phase=" + phase, "--out=" + p, *extra)
            return rc, out, ref, p, p + ".sig"

        # ------------------------------------------------------------------ test-mode boundary (no real runner)
        rc, out, ref = run_broker(dict(env, TEKA_DBREC_TEST_PSQL_ADMIN="psql -h /var/run/postgresql -U postgres -d teka_production"), "status")
        check("test mode refuses a non-disposable database runner", rc == 3 and ref == "test_runner_not_disposable", ref)
        rc, out, ref = run_broker(dict(env, TEKA_DBREC_TEST_PSQL_ADMIN="docker exec -i teka-dbrec-absent-0 psql -U postgres"), "status")
        check("test mode refuses a runner whose container is not an inspected offline disposable", rc == 3 and ref == "test_runner_not_disposable", ref)
        rc, out, ref = run_broker({k: v for k, v in env.items() if k != "TEKA_DBREC_TEST_PSQL_ADMIN"}, "status")
        check("test mode never falls back to the real local cluster", rc == 3 and ref == "test_mode_requires_disposable_runner", ref)

        # ------------------------------------------------------------------ fence, dump, fence (FENCED lane)
        rc, out, ref, unf, unf_sig = fence("t_dump", "unfenced.json")
        check("fence-identity on an UNFENCED source reports fenced=false (exit 3), still signed by the source custodian",
              rc == 3 and '"fenced": false' in out and os.path.isfile(unf_sig), ref)
        rc, out, _ = run_broker(env, "assess", "--t-dump=" + unf, "--t-dump-sig=" + unf_sig)
        check("assess: unfenced evidence -> HOLD", rc == 3 and '"HOLD"' in out)
        S.q("postgres", "ALTER DATABASE teka_production CONNECTION LIMIT 0; ALTER ROLE teka_app NOLOGIN; ALTER ROLE teka_migrator NOLOGIN;")
        rc, out, ref, t_dump, t_dump_sig = fence("t_dump", "t_dump.json")
        check("fence-identity T_dump: fenced (connection limit 0, both login roles NOLOGIN, no backend), source-signed", rc == 0 and '"fenced": true' in out, ref)
        plain = os.path.join(files, "teka_production.dump")
        r = subprocess.run(["docker", "exec", S.name, "pg_dump", "-U", "postgres", "-d", "teka_production", "-Fc"], stdin=subprocess.DEVNULL, capture_output=True)
        open(plain, "wb").write(r.stdout)
        check("custom-format dump of the fenced source", r.returncode == 0 and r.stdout[:5] == b"PGDMP")
        time.sleep(1.2)
        rc, out, ref, t_final, t_final_sig = fence("t_final", "t_final.json", "--archive=" + plain)
        check("fence-identity T_final: still fenced; the dump's SHA-256 attested AT SOURCE", rc == 0
              and json.load(open(t_final))["archive"]["plaintext_sha256"] == broker.sha256_file(plain), ref)
        rc, out, _ = run_broker(env, "assess", "--t-dump=" + t_dump, "--t-dump-sig=" + t_dump_sig, "--t-final=" + t_final, "--t-final-sig=" + t_final_sig)
        check("assess T_dump == T_final -> ADOPTABLE", rc == 0 and '"ADOPTABLE"' in out)
        # Another dump of the SAME fenced source (a nightly-like copy): different bytes, never attested -> refused.
        time.sleep(1.2)
        other = os.path.join(files, "other.dump")
        open(other, "wb").write(subprocess.run(["docker", "exec", S.name, "pg_dump", "-U", "postgres", "-d", "teka_production", "-Fc"],
                                               stdin=subprocess.DEVNULL, capture_output=True).stdout)
        identity = os.path.join(keys, "age-identity.txt")
        r = sh(["age-keygen", "-o", identity])
        recipient = [l for l in r.stderr.decode().splitlines() if l.startswith("Public key:")][0].split()[-1]
        zst, enc = plain + ".zst", os.path.join(files, "teka_production_20261119T000000Z.dump.zst.age")
        check("real zstd + age (synthetic identity)", sh(["zstd", "-q", "-19", plain, "-o", zst]).returncode == 0
              and sh(["age", "-r", recipient, "-o", enc, zst]).returncode == 0)
        os.unlink(zst)
        point = os.path.join(files, "point.json")
        release_sha = sh(["git", "-C", REPO, "rev-parse", "HEAD"]).stdout.decode().strip()

        def write_point(out_path, td=t_dump, tds=t_dump_sig, tf=t_final, tfs=t_final_sig, archive=plain):
            return run_broker(env, "write-recovery-point", "--t-dump=" + td, "--t-dump-sig=" + tds, "--t-final=" + tf, "--t-final-sig=" + tfs,
                              "--archive=" + archive, "--ciphertext=" + enc, "--release-sha=" + release_sha, "--out=" + out_path,
                              "--object-key=postgresql/teka_production/teka_production_20261119T000000Z.dump.zst.age")
        rc, out, ref = write_point(os.path.join(files, "p-other.json"), archive=other)
        check("PROVENANCE: a dump not attested at source by T_final (nightly-like copy of the same source) is never eligible",
              rc == 3 and ref == "archive_not_attested_by_source_fence" and broker.sha256_file(other) != broker.sha256_file(plain), ref)
        forged = os.path.join(files, "t_final-forged.json")
        shutil.copy(t_final, forged)
        rc, out, ref = write_point(os.path.join(files, "p-forged.json"), tf=forged, tfs=sign(forged, broker.NS_FENCE, owner_key))
        check("PROVENANCE: a fence record signed by the OWNER key (not the pinned source custodian) refused", rc == 3 and ref == "signature_invalid", ref)
        edited = json.load(open(t_final))
        edited["fence"]["other_backends"] = 0
        edited["captured_at"] = edited["fence"]["captured_at"] = "2099-01-01T00:00:00Z"
        os.unlink(forged)
        open(forged, "wb").write(broker.canonical_json(edited))
        shutil.copy(t_final_sig, forged + ".sig2")
        rc, out, ref = write_point(os.path.join(files, "p-edited.json"), tf=forged, tfs=forged + ".sig2")
        check("PROVENANCE: an edited fence record with the original source signature refused", rc == 3 and ref == "signature_invalid", ref)
        rc, out, ref = write_point(point)
        check("S1 recovery point written (interval evidence derived: fenced_equal; both fences source-signed; archive attested)", rc == 0, ref)
        os.unlink(plain)
        point_sig = sign(point, broker.NS_POINT)
        plain2 = os.path.join(files, "decrypted.dump")
        rc, out, ref = run_broker(env, "decrypt", "--point=" + point, "--point-sig=" + point_sig, "--encrypted=" + enc, "--identity=" + identity, "--out=" + plain2)
        check("decrypt: ciphertext SHA bound before age -d, plaintext SHA == S1", rc == 0, ref)

        # ------------------------------------------------------------------ bundle (reference + quarantine)
        bundle = os.path.join(files, "bundle")
        t0 = time.monotonic()
        def build(p, psig, archive, tf, tfs, out_dir):
            return run_broker(env, "build-bundle", "--point=" + p, "--point-sig=" + psig, "--archive=" + archive, "--t-dump=" + t_dump,
                              "--t-dump-sig=" + t_dump_sig, "--t-final=" + tf, "--t-final-sig=" + tfs,
                              "--migrations=" + mig, "--out=" + out_dir)
        if rollback_0031:
            mig = tree
            rc, out, ref = build(point, point_sig, plain2, t_final, t_final_sig, os.path.join(files, "bundle-0031-tree"))
            check("rollback-0031: a bundle from the CURRENT (0031) tree is refused (journal ends at 0030)",
                  rc == 3 and ref == "hold_release_journal_differs", ref)
        mig = bundle_tree
        rc, out, ref = build(point, point_sig, plain2, t_final, t_final_sig, bundle)
        TIMINGS["bundle_seconds"] = round(time.monotonic() - t0, 1)
        check("bundle: reference from the exact migrations == source catalog; archive inventory exact; quarantine content == S1", rc == 0, ref or out[-300:])
        if rc != 0:
            raise SystemExit("bundle failed")
        bout = json.loads(out.splitlines()[0])
        check("TD-85 bundle: the reference overlay that equals the source catalog is '%s' (printed with the target requirement)" % preflight,
              bout.get("preflight_overlay") == preflight and bout.get("preflight_role") == ("absent" if preflight == "absent" else "present"), bout)
        bdoc = json.load(open(os.path.join(bundle, "bundle.json")))
        check("reference catalog (python drizzle-equivalent) == source catalog (REAL drizzle migrator)",
              bdoc["reference"]["catalog_digest"] == json.load(open(t_dump))["catalog_digest"])

        # ------------------------------------------------------------------ negatives before any mutation (T4)
        def prepare():
            rc, out, ref = run_broker(env, "prepare-target")
            return rc, (json.loads(out.splitlines()[0]) if rc == 0 else {}), ref

        def write_hba(text, reload=True):
            sh(["docker", "exec", "-i", T.name, "sh", "-c", 'cat > "$PGDATA/pg_hba.conf"'], data=text.encode())
            if reload:
                T.q("postgres", "SELECT pg_reload_conf();")
                time.sleep(0.5)

        def app_can_login():
            return sh(T.psql_argv(user="teka_app") + ["-c", "SELECT 1"]).returncode == 0

        for label, extra in (("+group", "local teka_production +teka_authz trust\n"), ("all users", "local all all reject\nlocal teka_production all trust\n"),
                             ("host path for the migrator", "host teka_production teka_migrator 127.0.0.1/32 trust\n")):
            write_hba(hba + extra)
            rc, _, ref = prepare()
            check("HBA fail-closed: %s rule -> prepare-target refused" % label, rc == 3 and ref == "target_not_preparable", ref)
        # File closed but the LOADED rules open (edited without reload): prepare reloads, after which teka_app is out.
        write_hba(hba + "local teka_production teka_app trust\n")
        loaded_open = app_can_login()
        write_hba(hba, reload=False)
        rc, prep, ref = prepare()
        check("prepare-target: empty DB, role model, closed HBA RELOADED (loaded-open file-closed case closed), fresh nonce",
              loaded_open and rc == 0 and prep.get("system_identifier") == t_sysid and not app_can_login(), ref)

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
        check("TD-85 prepare-target reports the target's teka_preflight state (none provisioned yet)", prep.get("preflight_role") == "absent", prep)

        def target_role_file():
            return sh(T.psql_argv() + ["-X", "-q", "-v", "ON_ERROR_STOP=1"], data=open(PREFLIGHT_TARGET, "rb").read()).returncode
        a, s = authorize(nonce, name="auth-td85.json")
        if preflight != "absent":
            rc, out, ref = adopt(a, s)
            check("TD-85: the bundle requires teka_preflight, the target has none -> refused before consuming, target empty",
                  rc == 3 and ref == "target_preflight_role_differs_from_bundle" and consumed() == 0 and target_empty(), ref)
            check("TD-85: target role provisioned with provision-teka-recovery-preflight-role.sql (superuser, before adoption)", target_role_file() == 0)
            check("TD-85: the target file refuses a second run (no realignment)", target_role_file() != 0)
            for label, bad, undo in (("LOGIN", "ALTER ROLE teka_preflight LOGIN", "ALTER ROLE teka_preflight NOLOGIN"),
                                     ("a password", "ALTER ROLE teka_preflight PASSWORD 'lab-not-a-secret'", "ALTER ROLE teka_preflight PASSWORD NULL"),
                                     ("BYPASSRLS", "ALTER ROLE teka_preflight BYPASSRLS", "ALTER ROLE teka_preflight NOBYPASSRLS"),
                                     ("read-only default off", "ALTER ROLE teka_preflight IN DATABASE teka_production SET default_transaction_read_only = off",
                                      "ALTER ROLE teka_preflight IN DATABASE teka_production SET default_transaction_read_only = on"),
                                     ("a membership in teka_editor", "GRANT teka_editor TO teka_preflight", "REVOKE teka_editor FROM teka_preflight"),
                                     ("TEMPORARY on the database", "GRANT TEMPORARY ON DATABASE teka_production TO teka_preflight",
                                      "REVOKE TEMPORARY ON DATABASE teka_production FROM teka_preflight")):
                T.q("teka_production", bad)
                rc, out, ref = adopt(a, s)
                T.q("teka_production", undo)
                check("TD-85: a target teka_preflight with %s -> refused (target_not_preparable), nothing consumed" % label,
                      rc == 3 and ref == "target_not_preparable" and consumed() == 0 and target_empty(), ref)
        else:
            check("TD-85 (absent): target role provisioned although the bundle needs none", target_role_file() == 0)
            rc, out, ref = adopt(a, s)
            check("TD-85 (absent): a target teka_preflight the bundle does not require -> refused before consuming",
                  rc == 3 and ref == "target_preflight_role_differs_from_bundle" and consumed() == 0 and target_empty(), ref)
            check("TD-85 (absent): role removed again", T.q("teka_production", "REVOKE CONNECT ON DATABASE teka_production FROM teka_preflight; "
                                                        "ALTER ROLE teka_preflight IN DATABASE teka_production RESET ALL; REVOKE pg_read_all_stats FROM teka_preflight; "
                                                        "DROP ROLE teka_preflight;") == "")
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
        open(conf, "w").write(conf_text.replace(broker.sha256_file(signers), "0" * 64))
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
        check("T7 wall-clock timeout (12 s) -> process group killed, tagged backend terminated, ROLLED_BACK, target empty, bounded wall time",
              rc == 3 and res.get("adopt") == "ROLLED_BACK" and res.get("code") == "timeout" and target_empty()
              and isinstance(res.get("seconds"), (int, float)) and res["seconds"] < 12 + 30, res)
        check("T7 no recovery backend left on the target", T.q("postgres", "SELECT count(*) FROM pg_stat_activity WHERE application_name LIKE 'teka-db-recovery-%'") == "0")
        rc, out, _ = run_broker(env, "status")
        st = json.loads(out.splitlines()[0]) if out.strip().startswith("{") else {}
        check("status after the timeout: target 'empty', every generation resolved (ROLLED_BACK), none UNRESOLVED / AMBIGUOUS",
              st.get("status") == "empty" and st.get("generations") and all(g["result"] == "ROLLED_BACK" for g in st["generations"]), out[:300])

        # ------------------------------------------------------------------ happy path (with source-file replacement)
        rc, prep, ref = prepare()
        check("TD-85 prepare-target (happy path) reports preflight_role %s" % ("absent" if preflight == "absent" else "reviewed"),
              prep.get("preflight_role") == ("absent" if preflight == "absent" else "reviewed"), prep)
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
                  "owner_decision_attestation", "editorial_presentation", "editorial_qa_gate", "published_lesson", "audit_event",
                  "curriculum_revision", "lesson_slot"):
            sql = "SET TimeZone='UTC'; SELECT count(*) || ':' || coalesce(md5(string_agg(x::text, '' ORDER BY x::text)), '') FROM %s x" % t
            check("content preserved exactly: %s" % t, src_digest(sql) == q(sql) and not q(sql).startswith("ERROR"))
        if v2:
            tree_tags = {c[0] for c in broker.migration_chain(bundle_tree)}
            v2_tables = sorted(t for t in broker.V2_KEPT_TABLES if not (rollback_0031 and t == "teka_v2_pilot.attempt_not_assessed")
                               and broker.V2_TABLE_SINCE.get(t, "0000") in tree_tags | {"0000"})
            for t in v2_tables:
                sql = "SET TimeZone='UTC'; SELECT count(*) || ':' || coalesce(md5(string_agg(x::text, '' ORDER BY x::text)), '') FROM %s x" % t
                check("V2 content preserved exactly: %s" % t, src_digest(sql) == q(sql) and not q(sql).startswith("ERROR"))
            check("V2: the learner rows arrived (2 attempts, 5 events, 2 enrolments, 2 pilot households)",
                  q("SELECT (SELECT count(*) FROM teka_v2_pilot.lesson_attempt) || '|' || (SELECT count(*) FROM teka_v2_pilot.attempt_event) || '|' || "
                    "(SELECT count(*) FROM teka_v2.child_grade_enrollment) || '|' || (SELECT count(*) FROM teka_v2_release.pilot_household)") == "2|5|2|2")
            check("V2: every switch OFF on the target (source had them ON); one singleton row each",
                  src_digest(V2_SWITCHES) == "true|true|true" and q(V2_SWITCHES) == "false|false|false"
                  and q("SELECT (SELECT count(*) FROM teka_v2.runtime_toggle) + (SELECT count(*) FROM teka_v2_pilot.runtime_toggle) + "
                        "(SELECT count(*) FROM teka_v2_release.runtime_toggle)") == "3")
            check("V2: no CREATE / USAGE left on a V2 schema for teka_authz / teka_editor",
                  q("SELECT count(*) FROM pg_namespace n, (VALUES ('teka_authz'), ('teka_editor')) r(role) WHERE n.nspname LIKE 'teka\\_%' "
                    "AND (has_schema_privilege(r.role, n.oid, 'CREATE') OR has_schema_privilege(r.role, n.oid, 'USAGE'))") == "0")
            check("V2: journal on the target == the bundle tree (%d migrations)" % len(broker.migration_chain(bundle_tree)),
                  q("SELECT count(*) FROM drizzle.__drizzle_migrations") == str(len(broker.migration_chain(bundle_tree))))
        # Mail: history kept; the jobs active at the fence finished natively, never re-sent nor re-queued.
        hist = ("SET TimeZone='UTC'; SELECT count(*) || ':' || coalesce(md5(string_agg(x::text, '' ORDER BY x::text)), '') FROM mail_outbox x "
                "WHERE id NOT IN ('61000000-0000-4000-8000-000000000001', '61000000-0000-4000-8000-000000000002')")
        check("mail: every other outbox / ledger row preserved exactly; same row count", src_digest(hist) == q(hist)
              and src_digest("SELECT count(*) FROM mail_outbox") == q("SELECT count(*) FROM mail_outbox"))
        check("mail: source held one PENDING and one CLAIMED job at the fence",
              src_digest("SELECT string_agg(status, ',' ORDER BY id) FROM mail_outbox WHERE id::text LIKE '61000000-%'") == "pending,claimed")
        mail = q("SELECT string_agg(concat_ws(':', status, uncertain, attempts, completed_at IS NOT NULL, claim_token IS NULL AND lease_until IS NULL, last_outcome), ',' ORDER BY id) "
                 "FROM mail_outbox WHERE id::text LIKE '61000000-%'")
        check("mail: pending -> abandoned_not_accepted (certain, never sent); claimed -> abandoned_unknown (uncertain, lease cleared); no new attempt",
              mail == "abandoned_not_accepted:f:0:t:t:window_expired,abandoned_unknown:t:1:t:t:lease_expired", mail)
        check("mail: no job left pending or claimed, nothing marked accepted by the recovery",
              q("SELECT count(*) FROM mail_outbox WHERE status IN ('pending', 'claimed')") == "0"
              and q("SELECT count(*) FROM mail_outbox WHERE status = 'accepted'") == src_digest("SELECT count(*) FROM mail_outbox WHERE status = 'accepted'"))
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
        check("unrelated sister database unchanged", T.q("sister_sentinel", "SELECT md5(string_agg(s::text, ',')) FROM sentinel s") == sister0)
        check("teka_app cannot log in before the owner opens HBA (no-op start)", sh(T.psql_argv(user="teka_app") + ["-c", "SELECT 1"]).returncode != 0)
        # ------------------------------------------------------------------ TD-85: the restored teka_preflight
        if preflight == "absent":
            check("TD-85 (absent): no teka_preflight on the target", q("SELECT count(*) FROM pg_roles WHERE rolname = 'teka_preflight'") == "0")
        else:
            check("TD-85: restored role NOLOGIN, no password verifier (the source had one), not superuser / BYPASSRLS / CREATEDB / CREATEROLE / REPLICATION",
                  q("SELECT concat_ws('|', rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication, rolpassword IS NULL, rolconnlimit) "
                    "FROM pg_authid WHERE rolname = 'teka_preflight'") == "f|f|f|f|f|f|t|2"
                  and S.q("teka_production", "SELECT (rolpassword IS NOT NULL)::text FROM pg_authid WHERE rolname = 'teka_preflight'") == "true")
            check("TD-85: restored role is read-only by default, member of pg_read_all_stats only, nobody is a member of it",
                  q("SELECT array_to_string(setconfig, ',') FROM pg_db_role_setting WHERE setrole = 'teka_preflight'::regrole")
                  == S.q("teka_production", "SELECT array_to_string(setconfig, ',') FROM pg_db_role_setting WHERE setrole = 'teka_preflight'::regrole")
                  and "default_transaction_read_only=on" in q("SELECT array_to_string(setconfig, ',') FROM pg_db_role_setting WHERE setrole = 'teka_preflight'::regrole")
                  and q("SELECT string_agg(roleid::regrole::text, ',') FROM pg_auth_members WHERE member = 'teka_preflight'::regrole") == "pg_read_all_stats"
                  and q("SELECT count(*) FROM pg_auth_members WHERE roleid = 'teka_preflight'::regrole") == "0")
            tgt_priv = q(PRIV_MAP % {"r": "teka_preflight"})
            check("TD-85: restored role holds EXACTLY the source role's relation privileges (every relation of the data schemas)",
                  tgt_priv == src_priv and tgt_priv != "" and "insert" not in tgt_priv and "colwrite" not in tgt_priv, (tgt_priv[:120], src_priv[:120]))
            check("TD-85: schema USAGE / CREATE and function EXECUTE equal to the source; CREATE nowhere; no TEMPORARY / CREATE on the database",
                  q("SELECT string_agg(nspname || ':' || has_schema_privilege('teka_preflight', oid, 'USAGE')::text || has_schema_privilege('teka_preflight', oid, 'CREATE')::text, ',' ORDER BY nspname) FROM pg_namespace WHERE nspname !~ '^pg_'")
                  == S.q("teka_production", "SELECT string_agg(nspname || ':' || has_schema_privilege('teka_preflight', oid, 'USAGE')::text || has_schema_privilege('teka_preflight', oid, 'CREATE')::text, ',' ORDER BY nspname) FROM pg_namespace WHERE nspname !~ '^pg_'")
                  and "truetrue" not in q("SELECT string_agg(nspname || ':' || has_schema_privilege('teka_preflight', oid, 'USAGE')::text || has_schema_privilege('teka_preflight', oid, 'CREATE')::text, ',') FROM pg_namespace")
                  and q("SELECT has_function_privilege('teka_preflight', 'public.teka_database_purpose_class()', 'EXECUTE')") == "t"
                  and q("SELECT has_database_privilege('teka_preflight', 'teka_production', 'CREATE') OR has_database_privilege('teka_preflight', 'teka_production', 'TEMPORARY')") == "f"
                  and q("SELECT has_database_privilege('teka_preflight', 'teka_production', 'CONNECT')") == "t")
            private = ["public.child_profile", "public.household", "public.household_membership", "public.auth_user", "public.auth_account",
                       "public.auth_session", "public.auth_two_factor", "public.learning_session", "public.activity_event", "public.staff_role_grant",
                       "public.mail_outbox", "public.audit_event"]
            if v2:
                private += ["teka_v2.child_grade_enrollment", "teka_v2_pilot.lesson_attempt", "teka_v2_pilot.attempt_event", "teka_v2_release.pilot_household"]
            check("TD-85: no access to family, child, learning or auth data (%d private tables: no privilege at all)" % len(private),
                  q("SELECT count(*) FROM unnest(ARRAY[%s]) t WHERE has_table_privilege('teka_preflight', t::regclass, 'SELECT, INSERT, UPDATE, DELETE') "
                    "OR has_any_column_privilege('teka_preflight', t::regclass, 'SELECT, INSERT, UPDATE')" % ",".join("'%s'" % t for t in private)) == "0")
            as_pf = "BEGIN; SET LOCAL ROLE teka_preflight; %s; ROLLBACK;"
            check("TD-85 behaviour (SET ROLE as the owner): reads a reference table, is denied a child table and any write",
                  not q(as_pf % "SELECT count(*) FROM public.published_lesson").startswith("ERROR")
                  and q(as_pf % "SELECT count(*) FROM public.child_profile") == "ERROR 42501"
                  and q(as_pf % "INSERT INTO public.academic_year SELECT * FROM public.academic_year LIMIT 0") == "ERROR 42501", )
            if preflight == "base_v2":
                check("TD-85 V2: reads the switches (all OFF) and the approval digest column only, cannot turn a switch on",
                      q(as_pf % ("SELECT " + V2_SWITCHES.split("SELECT ", 1)[1])) == "false|false|false"
                      and not q(as_pf % "SELECT count(media_manifest_sha256) FROM teka_v2_release.edition_approval").startswith("ERROR")
                      and q(as_pf % "SELECT approved_by FROM teka_v2_release.edition_approval") == "ERROR 42501"
                      and q(as_pf % "UPDATE teka_v2.runtime_toggle SET published_read = true") == "ERROR 42501"
                      and q(as_pf % "UPDATE teka_v2_release.runtime_toggle SET family_read = true") == "ERROR 42501")
            write_hba(hba + "local teka_production teka_preflight trust\n")
            r = sh(T.psql_argv(user="teka_preflight") + ["-c", "SELECT 1"])
            write_hba(hba)
            check("TD-85: even with a trust HBA line, teka_preflight cannot log in (NOLOGIN); HBA closed again",
                  r.returncode != 0 and b"not permitted to log in" in r.stderr and not app_can_login(), r.stderr.decode()[-120:])
        if v2:
            if has_programme:
                check("V2: the pilot_programme window arrived unchanged (last_lesson_date %s)" % programme_last,
                      q("SELECT first_lesson_date || '|' || last_lesson_date FROM teka_v2_release.pilot_programme") == "2026-09-01|" + programme_last)
            check("V2: the approved edition and the pilot programme arrived; switches OFF",
                  q("SELECT (SELECT count(*) FROM teka_v2_release.edition_approval) || '|' || (SELECT count(*) FROM teka_v2_release.pilot_programme)")
                  == "1|%s" % ("1" if has_programme else "0") and q(V2_SWITCHES) == "false|false|false")

        # ------------------------------------------------------------------ replay (T5)
        rc, out, ref = adopt(auth_ok, sig_ok)
        check("T5 replay of the consumed authorization refused", rc == 3 and ref == "authorization_already_consumed", ref)
        cdir = os.path.join(root, "state", "consumed")
        os.rename(cdir, cdir + ".aside")
        os.makedirs(cdir, mode=0o700)
        rc, out, ref = adopt(auth_ok, sig_ok)
        check("T5 marker deleted: still refused (single-use preparation used, target not empty)", rc == 3 and ref in ("target_not_prepared", "target_not_preparable"), ref)
        os.rmdir(cdir)
        os.rename(cdir + ".aside", cdir)
        rc, out, ref = prepare()
        check("prepare-target refuses a non-empty target", rc == 3 and ref == "target_not_preparable", ref)

        # ------------------------------------------------------------------ verify / open-check: signed, bound, live
        open_bind = first.get("open_binding", "")
        check("adopt printed the open binding of its committed outcome", isinstance(open_bind, str) and len(open_bind) == 64, open_bind)
        signed = ["--point=" + point, "--point-sig=" + point_sig, "--authorization=" + auth_ok, "--authorization-sig=" + sig_ok, "--bundle=" + bundle]
        rc, out, ref = run_broker(env, "verify", *signed)
        check("verify (standalone): signed S1 + S2 of the committed generation, recomputed live -> PASS", rc == 0 and "RECOVERY_VERIFY=PASS" in out, ref or out[-200:])
        if preflight != "absent":
            for label, bad, undo, want in (
                    ("LOGIN", "ALTER ROLE teka_preflight LOGIN", "ALTER ROLE teka_preflight NOLOGIN", "preflight_role_differs"),
                    ("a password", "ALTER ROLE teka_preflight PASSWORD 'lab-not-a-secret'", "ALTER ROLE teka_preflight PASSWORD NULL", "preflight_role_differs"),
                    ("SELECT on child_profile", "GRANT SELECT ON public.child_profile TO teka_preflight", "REVOKE SELECT ON public.child_profile FROM teka_preflight",
                     "preflight_reach_differs"),
                    ("UPDATE on a switch table", "GRANT UPDATE ON teka_v2.runtime_toggle TO teka_preflight" if v2 else "GRANT UPDATE ON public.staff_guard TO teka_preflight",
                     "REVOKE UPDATE ON teka_v2.runtime_toggle FROM teka_preflight" if v2 else "REVOKE UPDATE ON public.staff_guard FROM teka_preflight", "preflight_reach_differs")):
                T.q("teka_production", bad)
                rc, out, ref = run_broker(env, "verify", *signed)
                T.q("teka_production", undo)
                res = json.loads(out.splitlines()[0]) if out.strip().startswith("{") else {}
                check("TD-85 verify: a restored teka_preflight with %s -> FAIL (%s)" % (label, want), rc == 3 and want in (res.get("problems") or []), res)
            rc, out, ref = run_broker(env, "verify", *signed)
            check("TD-85 verify: PASS again once reverted", rc == 0 and "RECOVERY_VERIFY=PASS" in out, out[-200:])
        rc, out, ref = run_broker(env, "verify", *(signed[:2] + ["--authorization=" + os.path.join(files, "auth-f10.json"),
                                                               "--authorization-sig=" + os.path.join(files, "auth-f10.json.sig")] + signed[4:]))
        check("verify with a ROLLED_BACK generation's authorization refused (old unrelated generation never qualifies)",
              rc == 3 and ref == "generation_not_committed", ref)
        rc, out, ref = run_broker(env, "verify", *(signed[:3] + ["--authorization-sig=" + os.path.join(files, "auth-f10.json.sig"), signed[4]]))
        check("verify with a signature of another record refused", rc == 3 and ref == "signature_invalid", ref)
        rc, out, ref = run_broker(env, "verify", *(signed[:4] + ["--bundle=" + tampered]))
        check("verify with a substituted bundle refused", rc == 3 and ref in ("bundle_file_sha_mismatch", "bundle_not_of_this_generation"), ref)
        oc = signed + ["--t-final=" + t_final, "--t-final-sig=" + t_final_sig]
        rc, out, _ = run_broker(env, "open-check", *oc)
        check("open-check without a T_open fence record -> HOLD", rc == 3 and "t_open_missing_or_invalid:record_missing" in out, out[-200:])
        later = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 25 * 3600))
        env_later = dict(env, TEKA_DBREC_TEST_NOW=later)
        _, _, _, t_wrong, t_wrong_sig = fence("t_open", "t_open-wrong.json", "--binding=" + "0" * 64, e2=env_later)
        rc, out, _ = run_broker(env_later, "open-check", *(oc + ["--t-open=" + t_wrong, "--t-open-sig=" + t_wrong_sig]))
        check("open-check with a T_open bound to another outcome -> HOLD", rc == 3 and "t_open_not_bound_to_this_outcome" in out, out[-200:])
        rc, _, ref, t_open_now, t_open_now_sig = fence("t_open", "t_open-now.json", "--binding=" + open_bind)
        rc, out, _ = run_broker(env, "open-check", *(oc + ["--t-open=" + t_open_now, "--t-open-sig=" + t_open_now_sig]))
        check("open-check before the e-mail verification TTL elapsed since the fence -> HOLD", rc == 3 and "email_verification_ttl_not_elapsed" in out
              and "t_open_" not in out.split('"reasons"')[1].split("]")[0], out[-300:])
        _, _, _, t_open, t_open_sig = fence("t_open", "t_open.json", "--binding=" + open_bind, e2=env_later)
        ed = json.load(open(t_open))
        ed["fence"]["app_login"] = False
        ed["catalog_digest"] = "0" * 64
        t_ed = os.path.join(files, "t_open-edited.json")
        open(t_ed, "wb").write(broker.canonical_json(ed))
        rc, out, _ = run_broker(env_later, "open-check", *(oc + ["--t-open=" + t_ed, "--t-open-sig=" + t_open_sig]))
        check("open-check with an edited T_open (source signature no longer matches) -> HOLD", rc == 3 and "t_open_missing_or_invalid:signature_invalid" in out, out[-200:])
        too_late = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 27 * 3600))
        rc, out, _ = run_broker(dict(env, TEKA_DBREC_TEST_NOW=too_late), "open-check", *(oc + ["--t-open=" + t_open, "--t-open-sig=" + t_open_sig]))
        check("open-check with a stale T_open (> 1 h old) -> HOLD", rc == 3 and "t_open_stale_or_future" in out, out[-200:])
        rc, out, _ = run_broker(env_later, "open-check", *(oc + ["--t-open=" + t_open, "--t-open-sig=" + t_open_sig]))
        res = json.loads(out.splitlines()[0]) if out.strip().startswith("{") else {}
        check("open-check: signed T_open bound to this outcome, fresh, == T_final, TTL elapsed, live verify PASS -> OPEN_READY + binding to compare",
              rc == 0 and "RECOVERY_OPEN=OPEN_READY" in out and res.get("open_binding") == open_bind
              and res.get("authorization_sha256") == broker.sha256_file(auth_ok) and res.get("target_system_identifier") == t_sysid, out[-300:])
        write_hba(hba + "local teka_production teka_app trust\n")
        rc, out, _ = run_broker(env_later, "open-check", *(oc + ["--t-open=" + t_open, "--t-open-sig=" + t_open_sig]))
        check("open-check after the HBA was opened -> HOLD (gate only before opening)", rc == 3 and "hba_already_open" in out, out[-200:])
        check("owner opens HBA (separate act): teka_app logs in, class canonical_production",
              T.q("teka_production", "SELECT teka_database_purpose_class()", user="teka_app") == "canonical_production")

        # ------------------------------------------------------------------ T8 hostile / divergent archives (defence in depth)
        # Even an archive that the (fenced, unchanged) source custodian attested in a T_final is never trusted as
        # SQL: the native TOC inventory and the quarantine content proof still refuse it.
        def hostile_case(n, prep_sql):
            S.q("postgres", "CREATE DATABASE teka_hostile TEMPLATE teka_production;")
            S.q("teka_hostile", prep_sql)
            hostile = os.path.join(files, "hostile-%d.dump" % n)
            open(hostile, "wb").write(subprocess.run(["docker", "exec", S.name, "pg_dump", "-U", "postgres", "-d", "teka_hostile", "-Fc"],
                                                     stdin=subprocess.DEVNULL, capture_output=True).stdout)
            S.q("postgres", "DROP DATABASE teka_hostile;")
            rc, _, ref, tfh, tfh_sig = fence("t_final", "t_final-hostile-%d.json" % n, "--archive=" + hostile)
            assert rc == 0, ref
            hp = dict(json.load(open(point)))
            hp["archive"] = dict(hp["archive"], plaintext_sha256=broker.sha256_file(hostile), plaintext_bytes=os.path.getsize(hostile))
            hp["fence"] = dict(hp["fence"], t_final_sha256=broker.sha256_file(tfh), t_final_captured_at=json.load(open(tfh))["captured_at"])
            hpath = os.path.join(files, "point-hostile-%d.json" % n)
            open(hpath, "wb").write(broker.canonical_json(hp))
            return build(hpath, sign(hpath, broker.NS_POINT), hostile, tfh, tfh_sig, os.path.join(files, "bundle-h%d" % n))
        rc, out, ref = hostile_case(1, "SELECT lo_create(0);")
        check("T8 archive with an extra data category (large object) refused by the native TOC inventory", rc == 3 and ref == "archive_data_entry_refused", ref)
        rc, out, ref = hostile_case(2, "UPDATE child_profile SET preferred_name = 'RCANARY changed', version = version + 1 WHERE id = 'f0000000-0000-4000-8000-000000000002'")
        check("T8 archive whose content differs from the fenced source refused (quarantine manifest != S1)", rc == 3 and ref == "hold_archive_content_differs_from_fenced_source", ref)

        # ------------------------------------------------------------------ after the owner opened: fresh sign-in, RLS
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
        # ------------------------------------------------------------------ T2 source writes after the dump -> HOLD
        def mutate_and_assess(label, sql):
            S.q("postgres", "ALTER ROLE teka_migrator LOGIN;")
            S.q("teka_production", sql)
            S.q("postgres", "ALTER ROLE teka_migrator NOLOGIN;")
            rc, out, ref, p, psig = fence("t_final", "t_final-%s.json" % label, "--archive=" + plain2)
            rc2, out2, _ = run_broker(env, "assess", "--t-dump=" + t_dump, "--t-dump-sig=" + t_dump_sig, "--t-final=" + p, "--t-final-sig=" + psig)
            rc3, out3, ref3 = write_point(os.path.join(files, "p-%s.json" % label), tf=p, tfs=psig, archive=plain2)
            check("T2 post-dump %s -> HOLD (assess) and no recovery point" % label,
                  rc == 0 and rc2 == 3 and "source_changed_between_fences" in out2 and rc3 == 3 and ref3 == "hold_source_changed_between_fences", ref3)
        mutate_and_assess("child-grant-revoke", "UPDATE child_grant SET revoked_at = now(), revoked_by_user_id = 'a0000000-0000-4000-8000-000000000001' WHERE id = '30000000-0000-4000-8000-000000000001'")
        # The same write seen at OPEN time (after an adoption): the signed T_open differs from T_final -> HOLD.
        _, _, _, t_open2, t_open2_sig = fence("t_open", "t_open-after-write.json", "--binding=" + open_bind, e2=env_later)
        rc, out, _ = run_broker(env_later, "open-check", *(oc + ["--t-open=" + t_open2, "--t-open-sig=" + t_open2_sig]))
        check("open-check: a source write after T_final (signed T_open differs) -> HOLD", rc == 3 and "hold_source_changed_after_t_final" in out, out[-200:])
        mutate_and_assess("staff-grant-revoke", "UPDATE staff_role_grant SET revoked_at = now(), revoked_by_operator = 'lab', revoke_reason = 'lab' WHERE id = 'c0000000-0000-4000-8000-000000000005'")
        mutate_and_assess("session-deletion", "DELETE FROM auth_session WHERE id = '40000000-0000-4000-8000-000000000002'")
        mutate_and_assess("child-archive", "UPDATE child_profile SET archived_at = now(), version = version + 1 WHERE id = 'f0000000-0000-4000-8000-000000000003'")
        mutate_and_assess("acl-change", "GRANT SELECT ON public.academic_year TO teka_authz")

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
        if v2:  # Phase 09-A: the restore drill's copy starts with V2 disabled (the source had every family switch ON)
            hv2 = hev.get("v2") or {}
            check("restore drill (HOLD lane): copy restored with V2 switches ON, then every V2 switch OFF before judgement; canonical gate closed",
                  r.returncode == 0 and (hv2.get("restored") or {}).get("switches_on", 0) > 0 and (hv2.get("after") or {}).get("switches_on") == 0
                  and (hv2.get("after") or {}).get("toggle_rows") == 3 and (hv2.get("after") or {}).get("canonical_db") is False
                  and (hv2.get("after") or {}).get("admitted_households") == 2, hv2)
            check("restore drill (HOLD lane): the family gates read closed on the copy (family_open read and write false), "
                  "whatever the restored pilot_programme rows (0032)",
                  (hv2.get("after") or {}).get("family_open_read") is False and (hv2.get("after") or {}).get("family_open_write") is False
                  and (hv2.get("after") or {}).get("pilot_programme_rows") in ((1,) if has_programme else (None,)), hv2)

        # ------------------------------------------------------------------ privacy (T11)
        blob = b"".join(OUTPUTS) + open(os.path.join(root, "state", "receipts.jsonl"), "rb").read()
        check("T11 broker outputs and receipts carry no row content, address, key or credential canary",
              not any(c in blob for c in CANARIES), [c.decode() for c in CANARIES if c in blob])
        check("T11 receipts are codes / counts / digests only", all(set(json.loads(l)) <= {"schema", "at", "verb", "result", "test_mode", "authorization_sha256", "recovery_point_sha256",
                                                                                         "bundle_sha256", "code", "last_phase", "seconds", "workdir_removed", "problems",
                                                                                         "catalog_digest", "reasons", "system_identifier", "open_binding"}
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
    shutil.rmtree(root)
    print("TIMINGS: %s" % json.dumps(TIMINGS, sort_keys=True))
    print("RECOVERY INTEGRATION: %d/%d checks passed" % (len(RESULTS) - len(summary["failed"]), len(RESULTS)))
    return 0 if not summary["failed"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
