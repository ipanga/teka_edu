#!/usr/bin/env python3
"""TD-90: read-only OFFLINE dry run of the LOST-SOURCE lane on ONE real encrypted snapshot set (owner Mac only).

Owner authorization 2026-12-12 (TD-90). Nothing here touches production: the snapshot set (ciphertext, signed
snapshot-identity record, signature) was fetched beforehand with GET only. Everything runs in broker TEST MODE under
a private root on a RAM disk, with offline disposable containers (`--network none`, tmpfs, no published port):

  python3 -I td90_dryrun.py --fetched <dir with set.dump.zst.age, set.snap.json, set.snap.json.sig>
      --work <private dir on a RAM disk> --evidence <dir> --migrations <tree of the deployed release>
      --release-sha <40 hex> --object-key <stem>.dump.zst.age --signer-pub <file> [--stage bundle|full] [--replay yes]

- Real inputs: the archive, the custodian-signed snapshot record (signature verified with --signer-pub), the
  deployed migration tree, the age identity read IN PLACE (`age -d -i`), never copied or printed.
- Disposable stand-ins (test mode): the OWNER recovery key is a throw-away lab key generated here (the real owner key
  is not used); the target is an offline container on this Mac, not a host.
- On a HOLD of the real set: the reference is rebuilt and the differing catalog sections / inventory entries are
  reported; with --replay yes the LAB-PROVENANCE replay (see replay()) continues the lane on the same real content.
- Output: codes, digests, counts and catalog object names only; never a row value. The plaintext archive and the
  bundle stay on the RAM disk given by --work; the caller erases it.
"""
import json
import os
import re
import secrets
import subprocess
import sys
import time

ARGS = {}
RESULTS = []
LOG = None


def opt(n, default=None):
    a = sys.argv
    return a[a.index("--" + n) + 1] if "--" + n in a else default


def sh(args, data=None, env=None, timeout=3600):
    return subprocess.run(args, input=data, stdin=None if data is not None else subprocess.DEVNULL, capture_output=True, env=env, timeout=timeout)


def emit(obj):
    line = json.dumps(obj, sort_keys=True)
    print(line, flush=True)
    LOG.write(line + "\n")
    LOG.flush()


def check(name, cond, detail=""):
    RESULTS.append({"check": name, "ok": bool(cond)})
    emit({"check": name, "ok": bool(cond), "detail": detail})
    return bool(cond)


def main():
    global LOG
    # Review M-1: the driver's own docker calls (and the in-process diagnose) inherit os.environ; refuse a remote daemon.
    if os.environ.get("DOCKER_HOST") or os.environ.get("DOCKER_CONTEXT"):
        sys.exit("refused: DOCKER_HOST / DOCKER_CONTEXT set (local daemon only)")
    fetched, work, ev = (os.path.abspath(opt(k)) for k in ("fetched", "work", "evidence"))
    migrations, release_sha, object_key = os.path.abspath(opt("migrations")), opt("release-sha"), opt("object-key")
    stage = opt("stage", "full")
    repo = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
    broker_path = os.path.join(repo, "deploy", "ovh", "backup", "teka_db_recovery.py")
    sys.path.insert(0, os.path.dirname(broker_path))
    import teka_db_recovery as broker  # noqa: E402
    os.makedirs(ev, mode=0o700, exist_ok=True)
    LOG = open(os.path.join(ev, "10-dryrun.jsonl"), "a")
    identity = os.path.expanduser("~/.config/ovh-db-backup/identity.txt")
    id_sha0 = broker.sha256_file(identity)
    ct, rec, sig = (os.path.join(fetched, "set" + s) for s in (".dump.zst.age", ".snap.json", ".snap.json.sig"))
    emit({"start": broker.utc_text(broker.utc_now()), "broker_sha256": broker.sha256_file(broker_path), "stage": stage,
          "ciphertext_sha256": broker.sha256_file(ct), "snap_record_sha256": broker.sha256_file(rec), "object_key": object_key,
          "migrations": len(broker.migration_chain(migrations)), "release_sha": release_sha})

    ctx = make_ctx(broker, broker_path, work, open(opt("signer-pub")).read().split()[1], None)
    owner = ctx["owner"]

    # ---------------------------------------------------------------- decrypt (identity read in place)
    plain = os.path.join(owner, "teka.dump")
    r = sh(["/bin/bash", "-c", 'set -o pipefail; age -d -i "$1" "$2" | zstd -q -d -o "$3"', "_", identity, ct, plain])
    check("decrypt: age -d (identity read in place) | zstd -d into the RAM disk", r.returncode == 0 and os.path.isfile(plain),
          "rc=%d" % r.returncode)
    arc = broker.archive_attestation(plain)
    srec = json.load(open(rec))
    check("archive plaintext SHA-256 == the one the custodian-signed snapshot record attests", arc == srec["archive"],
          {"plaintext_sha256": arc["plaintext_sha256"], "plaintext_bytes": arc["plaintext_bytes"]})

    rc = lane(broker, ctx, repo, migrations, release_sha, object_key, rec, sig, plain, ct, srec, "real", stage)
    if rc == "hold" and opt("replay") == "yes":
        replay(broker, ctx, repo, migrations, release_sha, object_key, plain, ct, srec, stage)
    return finish(broker, identity, id_sha0)


def lane(broker, ctx, repo, migrations, release_sha, object_key, rec, sig, plain, ct, srec, label, stage):
    env, run, sign, owner = ctx["env"], ctx["run"], ctx["sign"], ctx["owner"]
    point = os.path.join(owner, "point.json")
    rc, js, ref, _ = run("write-lost-recovery-point", "--t-snap=" + rec, "--t-snap-sig=" + sig, "--archive=" + plain, "--ciphertext=" + ct,
                         "--release-sha=" + release_sha, "--declare-source-lost=yes", "--out=" + point, "--object-key=" + object_key)
    check("[%s] write-lost-recovery-point: snapshot record signature verified against --signer-pub (compare its fingerprint with the source key separately); archive attested" % label, rc == 0, ref)
    if rc != 0:
        return "stop"
    point_sig = sign(point, broker.NS_POINT)
    bundle = os.path.join(owner, "bundle")
    t0 = time.monotonic()
    rc, js, ref, out = run("build-lost-bundle", "--point=" + point, "--point-sig=" + point_sig, "--archive=" + plain, "--t-snap=" + rec,
                           "--t-snap-sig=" + sig, "--migrations=" + migrations, "--out=" + bundle)
    detail = [l for l in out.splitlines() if l.startswith("RECOVERY_")]
    check("[%s] build-lost-bundle" % label, rc == 0, {"refused": ref, "lines": detail, "seconds": round(time.monotonic() - t0, 1)})
    if rc != 0:
        if ref.startswith("hold_"):
            diagnose(broker, env, migrations, srec)
            return "hold"
        return "stop"
    b = json.load(open(os.path.join(bundle, "bundle.json")))
    check("selected reference overlay == base_v2", b["reference"]["preflight_overlay"] == "base_v2", b["reference"]["preflight_overlay"])
    check("reference catalog digest == signed snapshot catalog digest (exact)", b["reference"]["catalog_digest"] == srec["catalog_digest"])
    if stage != "full":
        return "stop"

    # ---------------------------------------------------------------- isolated target (offline container)
    tname = "teka-dbrec-td90-tgt-" + secrets.token_hex(3)
    try:
        r = sh(["docker", "run", "-d", "--pull", "never", "--name", tname, "--label", "teka.disposable=dbrec-td90", "--network", "none",
                "--tmpfs", "/var/lib/postgresql/data:rw,size=2g", "--memory", "2g", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", broker.IMAGE_ID])
        assert r.returncode == 0, "target start failed"
        for _ in range(120):
            lg = sh(["docker", "logs", tname])
            if b"init process complete" in lg.stdout + lg.stderr and sh(["docker", "exec", tname, "pg_isready", "-q", "-U", "postgres"]).returncode == 0:
                break
            time.sleep(1)
        ports = sh(["docker", "inspect", "-f", "{{.HostConfig.NetworkMode}}|{{json .HostConfig.PortBindings}}", tname]).stdout.decode().strip()
        check("target container offline, no published port", ports.startswith("none|") and ports.split("|")[1] in ("{}", "null"), ports)

        def tq(sql, db="teka_production", user="postgres"):
            r = sh(["docker", "exec", "-i", tname, "psql", "-U", user, "-d", db, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], data=sql.encode())
            return r.stdout.decode().strip() if r.returncode == 0 else "ERROR"
        check("target: reviewed role model + empty teka_production (PROVISION_SQL)", tq("\n".join(broker.PROVISION_SQL), db="postgres") == "")
        hba = "local all postgres trust\nlocal teka_production teka_migrator trust\n"
        sh(["docker", "exec", "-i", tname, "sh", "-c", 'cat > "$PGDATA/pg_hba.conf"'], data=hba.encode())
        tq("SELECT pg_reload_conf();", db="postgres")
        pf = open(os.path.join(repo, "deploy", "ovh", "db", "provision-teka-recovery-preflight-role.sql"), "rb").read()
        r = sh(["docker", "exec", "-i", tname, "psql", "-U", "postgres", "-d", "teka_production", "-X", "-q", "-v", "ON_ERROR_STOP=1"], data=pf)
        check("target: provision-teka-recovery-preflight-role.sql (bundle says preflight_role present)", r.returncode == 0)
        tsys = tq("SELECT system_identifier FROM pg_control_system()", db="postgres")
        env.update({"TEKA_DBREC_TEST_PSQL_ADMIN": "docker exec -i %s psql -U postgres -d teka_production" % tname,
                    "TEKA_DBREC_TEST_PSQL_MIGRATOR": "docker exec -i %s psql -U teka_migrator -d teka_production" % tname,
                    "TEKA_DBREC_TEST_STAGE_CONTAINER": tname, "TEKA_DBREC_TEST_HOSTNAME": "teka-db-recovery-td90"})
        rc, js, ref, _ = run("prepare-target")
        prep = js[0] if js else {}
        check("prepare-target: preparable, preflight_role reviewed", rc == 0 and prep.get("preflight_role") == "reviewed", ref or prep.get("preflight_role"))
        auth = os.path.join(owner, "auth.json")
        rc, js, ref, _ = run("write-target-authorization", "--point=" + point, "--bundle=" + bundle, "--target-hostname=teka-db-recovery-td90",
                             "--target-system-identifier=" + tsys, "--nonce=" + prep.get("nonce", ""), "--statement=" + broker.TARGET_STATEMENT_LOST,
                             "--out=" + auth)
        check("write-target-authorization (loss declaration, lab owner key)", rc == 0, ref)
        auth_sig = sign(auth, broker.NS_TARGET)
        t0 = time.monotonic()
        rc, js, ref, out = run("adopt", "--point=" + point, "--point-sig=" + point_sig, "--authorization=" + auth, "--authorization-sig=" + auth_sig,
                               "--bundle=" + bundle)
        res = js[0] if js else {}
        check("adopt COMMITTED (one transaction, teka-recovery-lost-reset/2)", res.get("adopt") == "COMMITTED", ref or res.get("adopt"))
        check("verify after adopt: RECOVERY_VERIFY=PASS", rc == 0 and "RECOVERY_VERIFY=PASS" in out, {"seconds": round(time.monotonic() - t0, 1)})
        common = ["--point=" + point, "--point-sig=" + point_sig, "--authorization=" + auth, "--authorization-sig=" + auth_sig, "--bundle=" + bundle]
        rc, js, ref, out = run("verify", *common)
        check("standalone verify: PASS", rc == 0 and "RECOVERY_VERIFY=PASS" in out, ref)
        # ---- assertions
        switches = tq("SELECT concat_ws('|', (SELECT count(*) FROM teka_v2.runtime_toggle), (SELECT count(*) FROM teka_v2_pilot.runtime_toggle), "
                      "(SELECT count(*) FROM teka_v2_release.runtime_toggle))")
        on = 0
        for schema, spec in broker.V2_TOGGLE_COLUMNS:
            cols = [c.split(":")[0] for c in spec.split(",") if c.split(":")[1] == "boolean"]
            n = tq("SELECT count(*) FROM %s.runtime_toggle WHERE %s" % (schema, " OR ".join(cols)))
            on += int(n) if n.isdigit() else 999
        check("V2: every switch OFF after adoption (rows kept)", on == 0, {"rows_per_switch_table": switches, "rows_with_a_switch_on": on})
        role = tq("SELECT concat_ws('|', rolcanlogin, rolpassword IS NULL, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication, rolconnlimit) "
                  "FROM pg_authid WHERE rolname = 'teka_preflight'")
        check("teka_preflight NOLOGIN, no password, no elevated attribute, connection limit 2", role == "f|t|f|f|f|f|f|2", role)
        readable = tq("SELECT string_agg(n.nspname || '.' || c.relname, ',' ORDER BY n.nspname || '.' || c.relname COLLATE \"C\") FROM pg_class c "
                      "JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','p','v','m','f') AND n.nspname NOT IN ('pg_catalog','information_schema') "
                      "AND has_any_column_privilege('teka_preflight', c.oid, 'SELECT')")
        colscope = tq("SELECT string_agg(a.attname, ',' ORDER BY a.attname) FROM pg_attribute a WHERE a.attrelid = 'teka_v2_release.edition_approval'::regclass "
                      "AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege('teka_preflight', a.attrelid, a.attnum, 'SELECT')")
        reviewed = ",".join(sorted(broker.PREFLIGHT_READABLE["base_v2"], key=lambda s: s.encode()))
        write = tq("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','p','v','m','f') "
                   "AND n.nspname NOT IN ('pg_catalog','information_schema') AND (has_table_privilege('teka_preflight', c.oid, 'INSERT') "
                   "OR has_table_privilege('teka_preflight', c.oid, 'UPDATE') OR has_table_privilege('teka_preflight', c.oid, 'DELETE') "
                   "OR has_table_privilege('teka_preflight', c.oid, 'TRUNCATE'))")
        check("teka_preflight readable relation set (table or column SELECT) == PREFLIGHT_READABLE['base_v2'] (reviewed), no write anywhere; "
              "edition_approval readable only through media_manifest_sha256",
              readable == reviewed and write == "0" and colscope == "media_manifest_sha256",
              {"readable_relations": len(readable.split(",")), "reviewed_relations": len(reviewed.split(",")), "write_relations": write,
               "edition_approval_columns": colscope})
        # ---- row counts: target vs the archive's own counts (bundle = quarantine restore of the archive) and the signed record
        counts = {}
        for t in sorted(b["data"]):
            v = tq("SELECT count(*) FROM %s" % broker.qname(t))
            counts[t] = int(v) if v.isdigit() else -1
        arch = {t: b["data"][t]["rows"] for t in b["data"]}
        signed = {t: v[0] for t, v in srec["manifest"]["tables"].items()}
        diff_arch = {t: [arch[t], counts[t]] for t in counts if counts[t] != arch[t]}
        diff_signed = {t: [signed[t], arch.get(t)] for t in signed if signed[t] != arch.get(t)}
        emit({"row_counts": {"tables": len(counts), "rows_target": sum(counts.values()), "rows_archive": sum(arch.values()),
                             "target_differs_from_archive": diff_arch, "archive_differs_from_signed_manifest": diff_signed,
                             "v1_tables": len([t for t in counts if t.split('.')[0] in ('public', 'drizzle')]),
                             "v2_tables": len([t for t in counts if t.split('.')[0] not in ('public', 'drizzle')])}})
        plan_deletes = set(re.findall(r"DELETE FROM (?:public\.)?([a-z_]+)", broker.PLAN_SQL[broker.PLAN_ID_LOST]))
        check("row counts: every target table == the archive's own count, except tables the fixed plan empties",
              all(t.split(".", 1)[1] in plan_deletes or not plan_deletes for t in diff_arch), {"differing": sorted(diff_arch), "plan_deletes": sorted(plan_deletes)})
        check("archive's own counts == the counts of the snapshot record used by this lane (real record: real lane; lab record: replay)", not diff_signed, sorted(diff_signed))
        # ---- open gate
        rc, js, ref, out = run("open-check-lost", *common)
        oc = js[0] if js else {}
        check("open-check-lost now: HOLD (24 h after the committed adoption)", rc == 3 and oc.get("open_check") == "HOLD", oc.get("reasons"))
        if oc.get("open_not_before"):
            later = broker.utc_text(broker.parse_utc(oc["open_not_before"], "x") + broker.dt.timedelta(minutes=1))
            rc, js, ref, out = run("open-check-lost", *common, extra={"TEKA_DBREC_TEST_NOW": later})
            oc2 = js[0] if js else {}
            check("open-check-lost after the TTL (test clock): OPEN_READY", rc == 0 and oc2.get("open_check") == "OPEN_READY", oc2.get("reasons"))
    finally:
        sh(["docker", "rm", "-fv", tname])
        check("target container removed", sh(["docker", "inspect", tname]).returncode != 0)
    return "stop"


def replay(broker, ctx0, repo, migrations, release_sha, object_key, plain, ct, srec_real, stage):
    """LAB-PROVENANCE replay (labelled as such): the real archive restored into an offline source container, then the
    CURRENT broker's own snapshot-identity (as the fixed 15-minute job would run it) signed by a THROW-AWAY lab
    custodian key. Proves the rest of the lane (bundle, adopt, verify, open-check-lost) on the real production
    catalog and content; it proves nothing about provenance (the real custodian key is not used)."""
    work = os.path.dirname(ctx0["root"])
    ctx = make_ctx(broker, os.path.abspath(broker.__file__), work, None, "generate")
    sname = "teka-dbrec-td90-src-" + secrets.token_hex(3)
    try:
        r = sh(["docker", "run", "-d", "--pull", "never", "--name", sname, "--label", "teka.disposable=dbrec-td90", "--network", "none",
                "--tmpfs", "/var/lib/postgresql/data:rw,size=2g", "--tmpfs", "/work:rw,size=1g,mode=0777", "--memory", "2g",
                "-e", "POSTGRES_HOST_AUTH_METHOD=trust", broker.IMAGE_ID])
        assert r.returncode == 0, "source start failed"
        for _ in range(120):
            lg = sh(["docker", "logs", sname])
            if b"init process complete" in lg.stdout + lg.stderr and sh(["docker", "exec", sname, "pg_isready", "-q", "-U", "postgres"]).returncode == 0:
                break
            time.sleep(1)

        def sq(sql, db="teka_production"):
            r = sh(["docker", "exec", "-i", sname, "psql", "-U", "postgres", "-d", db, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], data=sql.encode())
            return r.stdout.decode().strip() if r.returncode == 0 else "ERROR"
        ok = sq("\n".join(broker.PROVISION_SQL), db="postgres") == ""
        ok = ok and sq("CREATE ROLE teka_preflight WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT 2;"
                       "GRANT pg_read_all_stats TO teka_preflight; GRANT CONNECT ON DATABASE teka_production TO teka_preflight;"
                       "ALTER ROLE teka_preflight IN DATABASE teka_production SET default_transaction_read_only = on;"
                       "ALTER ROLE teka_preflight IN DATABASE teka_production SET statement_timeout = '60s';"
                       "ALTER ROLE teka_preflight IN DATABASE teka_production SET idle_in_transaction_session_timeout = '30s';") == ""
        with open(plain, "rb") as fh:
            ok = ok and sh(["docker", "exec", "-i", sname, "sh", "-c", "umask 077; cat > /work/a.dump"], data=fh.read()).returncode == 0
        r = sh(["docker", "exec", sname, "pg_restore", "-U", "postgres", "-d", "teka_production", "--exit-on-error", "/work/a.dump"])
        err = [l.split("ERROR:")[0][:0] + "ERROR" for l in r.stderr.decode("utf-8", "replace").splitlines() if "ERROR" in l]
        sh(["docker", "exec", sname, "rm", "-f", "/work/a.dump"])
        check("[replay] source container: role model + teka_preflight created as on production (role attributes not covered by the globals digest), full pg_restore of the REAL archive",
              ok and r.returncode == 0, {"pg_restore_rc": r.returncode, "error_lines": len(err)})
        if not (ok and r.returncode == 0):
            return
        on = 0
        for schema, spec in broker.V2_TOGGLE_COLUMNS:
            cols = [c.split(":")[0] for c in spec.split(",") if c.split(":")[1] == "boolean"]
            n = sq("SELECT count(*) FROM %s.runtime_toggle WHERE %s" % (schema, " OR ".join(cols)))
            on += int(n) if n.isdigit() else 999
        emit({"replay_source_v2_switch_rows_on_as_archived": on})
        ctx["env"].update({"TEKA_DBREC_TEST_PSQL_SOURCE": "docker exec -i %s psql -U postgres -d teka_production" % sname,
                           "TEKA_DBREC_TEST_PG_DUMP_SOURCE": "docker exec -i %s pg_dump -U postgres -d teka_production" % sname})
        rec2, plain2 = os.path.join(ctx["owner"], "replay.snap.json"), os.path.join(ctx["owner"], "replay.dump")
        rc, js, ref, _ = ctx["run"]("snapshot-identity", "--out=" + rec2, "--archive-out=" + plain2)
        check("[replay] CURRENT broker snapshot-identity on the restored source (lab custodian signature)", rc == 0, ref)
        if rc != 0:
            return
        r2 = json.load(open(rec2))
        v1 = {t: v for t, v in r2["manifest"]["tables"].items() if t in srec_real["manifest"]["tables"]}
        diff = sorted(t for t in srec_real["manifest"]["tables"] if srec_real["manifest"]["tables"][t] != v1.get(t))
        check("[replay] restored source == REAL signed record: catalog, globals, journal; every one of the signed tables' [rows, digest] equal",
              r2["catalog_digest"] == srec_real["catalog_digest"] and r2["globals_digest"] == srec_real["globals_digest"]
              and r2["journal"] == srec_real["journal"] and not diff,
              {"catalog_equal": r2["catalog_digest"] == srec_real["catalog_digest"], "catalog_sections_differing":
               broker.diff_sections(r2["catalog_sections"], srec_real["catalog_sections"]), "globals_equal": r2["globals_digest"] == srec_real["globals_digest"],
               "journal_equal": r2["journal"] == srec_real["journal"], "signed_tables": len(srec_real["manifest"]["tables"]), "tables_differing": diff,
               "current_scope_tables": len(r2["manifest"]["tables"]), "current_scope_sequences": len(r2["manifest"]["sequences"])})
        lane(broker, ctx, repo, migrations, release_sha, object_key, rec2, rec2 + ".sig", plain2, ct, r2, "replay", stage)
    finally:
        sh(["docker", "rm", "-fv", sname])
        check("[replay] source container removed", sh(["docker", "inspect", sname]).returncode != 0)


def make_ctx(broker, broker_path, work, source_pub_b64, source_key):
    """A private test-mode root: lab owner key (S1/S2), the given custodian public key as SOURCE_SIGNERS and, for the
    replay only, the lab custodian private key as SOURCE_FENCE_KEY."""
    root = os.path.join(work, "root-" + secrets.token_hex(3))
    os.makedirs(root, mode=0o700)
    open(os.path.join(root, ".teka-dbrec-disposable"), "w").close()
    owner = os.path.join(root, "owner")
    os.makedirs(owner, mode=0o700)
    key = os.path.join(root, "lab-owner-key")
    assert sh(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "td90-lab-owner", "-f", key]).returncode == 0
    if source_key == "generate":  # replay only: a throw-away lab custodian key inside the private test root
        source_key = os.path.join(root, "lab-custodian")
        assert sh(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "td90-lab-custodian", "-f", source_key]).returncode == 0
        source_pub_b64 = open(source_key + ".pub").read().split()[1]
    signers = os.path.join(root, "allowed_signers")
    open(signers, "w").write('teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1" ssh-ed25519 %s\n'
                             % open(key + ".pub").read().split()[1])
    ssigners = os.path.join(root, "source_signers")
    open(ssigners, "w").write('teka-db-source-custodian namespaces="teka-db-source-fence@v1" ssh-ed25519 %s\n' % source_pub_b64)
    conf = os.path.join(root, "recovery.conf")
    open(conf, "w").write("ALLOWED_SIGNERS=%s\nALLOWED_SIGNERS_SHA256=%s\nSOURCE_SIGNERS=%s\nSOURCE_SIGNERS_SHA256=%s\n"
                          % (signers, broker.sha256_file(signers), ssigners, broker.sha256_file(ssigners)) + ("SOURCE_FENCE_KEY=%s\n" % source_key if source_key else ""))
    os.chmod(conf, 0o600)
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": root, "TEKA_DBREC_TEST_ROOT": root}

    def run(*args, extra=None):
        r = sh([sys.executable, "-I", broker_path] + list(args), env=dict(env, **(extra or {})))
        out = r.stdout.decode("utf-8", "replace")
        refused = [l.split("=", 1)[1] for l in out.splitlines() if l.startswith("RECOVERY_REFUSED=")]
        js = [json.loads(l) for l in out.splitlines() if l.startswith("{")]
        lines = [l for l in out.splitlines() if l.startswith("RECOVERY_")]
        emit({"verb": args[0], "rc": r.returncode, "json": js, "lines": lines})
        return r.returncode, js, (refused[0] if refused else ""), out

    def sign(path, ns):
        assert sh(["ssh-keygen", "-q", "-Y", "sign", "-f", key, "-n", ns, path]).returncode == 0
        return path + ".sig"

    return {"root": root, "owner": owner, "env": env, "run": run, "sign": sign}


def diagnose(broker, env, migrations, srec):
    """After a HOLD: rebuild the SAME trusted reference with the broker's own functions (offline disposable container)
    and report, per overlay, which catalog sections / globals / journal / inventory entries differ from the signed
    record. Names and section digests only; the archive is not read here."""
    e = broker.Env(env)
    dk = broker.Docker(e)
    dk.preflight()
    ref = broker.Disposable(dk, "reference")
    try:
        ref.start()
        ref.provision()
        ref.psql(broker.DATABASE, broker.MIGRATOR).run(broker.reference_migrate_script(broker.migration_chain(migrations)), timeout=1800)
        steps = [("absent", None), ("base", broker.PREFLIGHT_ROLE_SQL + broker.PREFLIGHT_BASE_GRANT_SQL), ("base_v2", broker.PREFLIGHT_V2_GRANT_SQL)]
        sig_tables = sorted(srec["manifest"]["tables"])
        sig_seqs = sorted(srec["manifest"]["sequences"])
        for name, sql in steps:
            if sql:
                ref.psql(broker.DATABASE).run("\n".join(sql) + "\n")
            r = broker.snapshot(ref.psql(broker.DATABASE), with_fence=False)
            tabs, seqs = sorted(r["manifest"]["tables"]), sorted(r["manifest"]["sequences"])
            emit({"diagnose_overlay": name,
                  "catalog_equal": r["catalog_digest"] == srec["catalog_digest"],
                  "catalog_sections_differing": broker.diff_sections(r["catalog_sections"], srec["catalog_sections"]),
                  "globals_equal": r["globals_digest"] == srec["globals_digest"], "journal_equal": r["journal"] == srec["journal"],
                  "inventory": {"reference_tables": len(tabs), "signed_tables": len(sig_tables),
                                "only_in_reference": [t for t in tabs if t not in sig_tables], "only_in_signed": [t for t in sig_tables if t not in tabs],
                                "reference_sequences": len(seqs), "signed_sequences": len(sig_seqs),
                                "sequences_only_in_reference": [t for t in seqs if t not in sig_seqs],
                                "sequences_only_in_signed": [t for t in sig_seqs if t not in seqs]}})
    finally:
        ref.remove()


def finish(broker, identity, id_sha0):
    left = sh(["docker", "ps", "-a", "--filter", "label=teka.disposable", "--format", "{{.Names}}"]).stdout.decode().split()
    check("no disposable container left", not [n for n in left if n.startswith("teka-dbrec-")], left)
    check("age identity unchanged (sha256 before == after)", broker.sha256_file(identity) == id_sha0)
    ok = all(r["ok"] for r in RESULTS)
    emit({"result": "PASS" if ok else "FAIL_OR_HOLD", "checks": len(RESULTS), "passed": sum(r["ok"] for r in RESULTS),
          "end": broker.utc_text(broker.utc_now())})
    return 0 if ok else 3


if __name__ == "__main__":
    sys.exit(main())
