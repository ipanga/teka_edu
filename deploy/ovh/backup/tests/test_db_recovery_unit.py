#!/usr/bin/env python3
"""Offline unit tests of teka_db_recovery.py (no Docker, no database, no network). Real ssh-keygen for signatures."""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
BK = os.path.dirname(HERE)
REPO = os.path.abspath(os.path.join(BK, "..", "..", ".."))
sys.path.insert(0, BK)
import teka_db_recovery as b  # noqa: E402

def rd(path, mode="r"):
    with open(path, mode, **({} if "b" in mode else {"encoding": "utf-8"})) as fh:
        return fh.read()


def wr(path, data):
    with open(path, "wb" if isinstance(data, bytes) else "w") as fh:
        fh.write(data)


BROKER_SRC = rd(os.path.join(BK, "teka_db_recovery.py"))

# R61 (Phase 08.2): reviewed allowlist replacing the bare 46b9e7d pin. See test_frozen_migrations_unchanged_by_this_branch.
FROZEN_COMMIT = "46b9e7d658ce1d95723aea5e09be4308e3840384"
FROZEN_46B9E7D_COUNT = 48  # every file under src/server/db/migrations at 46b9e7d except meta/_journal.json
FROZEN_46B9E7D_DIGEST = "d49719f238ab7abde9f1237f861e6e4b13d9a6143707b358e75e0fc0fe1d9a79"  # sha256 of sorted "<sha256> <path>\n"
FROZEN_46B9E7D_JOURNAL_ENTRIES = 24
FROZEN_46B9E7D_JOURNAL_DIGEST = "5a6a4d8c57b6006db21321179ef334e6c5aba0952a8e8b0535e7e1426036283e"  # compact sorted JSON of entries[:24]
FROZEN_V2_ALLOWLIST = {
    "0024_v2_foundations.sql": "ed142241b7a12394480858e7ad027fcef33b7d608d4045b2b6d253a83708e00e",
    "0025_v2_pilot.sql": "76d5bdb2a2afc65c758778f637071670d4e365deb6137f30ccc406e01058eeb0",
    "0026_v2_release.sql": "cfd6a59128d79508d48f7f3c8c60bacdb9824c7fd79bbd38c55e16d05526d147",
    "0027_v2_calendar_learning_days.sql": "234eded089abcbc3331e6431fc95eb5c6053199c994d2ad96905a48a48b92fab",
    "0028_v2_resume_and_history.sql": "3d778a768ba19e01b9bbee36a555dc1165b8ed26b22bb922d16b80c820bd44e9",
    "0029_v2_security_admin.sql": "4866d740ad9db9378c3d87839bd03917f16d9b6a35f05f4e07b4bee62576bb7d",
    "0030_v2_superadmin_console.sql": "af1283d7fc9dce24091208af3da4f2198a8db7a19b4ae92241c418f59f07c0e1",
    "0031_v2_not_assessed.sql": "d436cf7c8a191477db9af71436e95079370920cd4de88ad662c57f4abe86034d",
    "meta/0024_snapshot.json": "077e03a7e69289e86a9d4084cbf7a723585329989ccf7e3c87814bc16d2527a5",
    "meta/0025_snapshot.json": "825310d716ca5b471c979f810c46e443a15b6f8f00ea39a5b63430ccc2787f00",
    "meta/0026_snapshot.json": "93b7b22049e14cbea6914e1c4af8baa6021e5d8f6124769e6109ccfb4e845f20",
    "meta/0027_snapshot.json": "f6b52f3a34e9c7a91c0502be2ddeb3bdd6d7f6ffa30b756c820a6779f8078403",
    "meta/0028_snapshot.json": "811e304d1322ba5f227467818d8bd3655c44069c9107255bdf6b78763e62d36a",
    "meta/0029_snapshot.json": "a0039c25fbbe41d9d8e38ce6e13c5e2b19788e6d0e9842f3334e53306aa47c64",
    "meta/0030_snapshot.json": "f9bf39fd5d1f7ff9062dd2c592d822e508ea90266aa8464887e91018c53e58d7",
    "meta/0031_snapshot.json": "5dd1933d43b2444fe234274aeba4fee879cc67db66f51a6b89fb020c2f9bb96f",
    "meta/_journal.json": "9a90af6bcb5952bcb6e4840fcd2f16f5a7535ca8ebf6cc3f6415b5528b6116f3",
}
# Phase 09-A: the APP stream's reviewed 0032 (branch claude/v2-p09a-app, commit 59bdd19). Two tree states are accepted:
# the 0031 state above, or exactly that state + these two files with the 0032 journal. Nothing else.
APP_0032_COMMIT = "59bdd19"
FROZEN_V2_0032 = {
    "0032_v2_pilot_programme.sql": "7bc5d0cc4d2469d596ef3171c87c6361ebc7d85b3af412fc18f3febba1931c23",
    "meta/0032_snapshot.json": "fcbbdac23ee834fe1b80a8a104f17e370bc7fe708ff0783588128046788b8575",
}
FROZEN_JOURNAL_0032 = "7435ff27829b717b168374d0a4498f0d4480a3e7c3ceace5982a1395670525f7"
# Phase 10-A: the reviewed 0033 (pilot programme window up to one school year; a CHECK change only, no table). A third
# accepted tree state: exactly the 0032 state + these two files with the 0033 journal.
FROZEN_V2_0033 = {
    "0033_v2_programme_school_year.sql": "6f4d7da2488aac57a91ac080c7732a6466baa4d049e8f8349c5f00ef47f73f63",
    "meta/0033_snapshot.json": "7794752db3f63d49b1f6927cd05f6f2388a89522fe5f788066e8bcf4a90715c5",
}
FROZEN_JOURNAL_0033 = "5cafc480e1ec2206c3e787b58041726ed255ef3729db510254c253212512571c"


def reviewed_allowlist(have):
    """The reviewed V2 allowlist for the state this tree claims: with 0032 present, the 0032 pins and journal; with 0033
    present too, the 0033 pins and journal."""
    if any(k in have for k in FROZEN_V2_0033):
        allow = dict(FROZEN_V2_ALLOWLIST, **FROZEN_V2_0032, **FROZEN_V2_0033)
        allow["meta/_journal.json"] = FROZEN_JOURNAL_0033
        return allow
    if any(k in have for k in FROZEN_V2_0032):
        allow = dict(FROZEN_V2_ALLOWLIST, **FROZEN_V2_0032)
        allow["meta/_journal.json"] = FROZEN_JOURNAL_0032
        return allow
    return dict(FROZEN_V2_ALLOWLIST)


def migration_tree_digests(mig):
    have = {}
    for root, _dirs, files in os.walk(mig):
        for name in files:
            path = os.path.join(root, name)
            have[os.path.relpath(path, mig).replace(os.sep, "/")] = hashlib.sha256(rd(path, "rb")).hexdigest()
    have["@journal"] = rd(os.path.join(mig, "meta", "_journal.json")) if "meta/_journal.json" in have else ""
    return have


def frozen_migration_problems(have):
    problems = []
    allow = reviewed_allowlist(have)
    frozen = {k: v for k, v in have.items() if k not in allow and k != "@journal"}
    lines = "".join("%s %s\n" % (frozen[k], k) for k in sorted(frozen))
    if len(frozen) != FROZEN_46B9E7D_COUNT or hashlib.sha256(lines.encode()).hexdigest() != FROZEN_46B9E7D_DIGEST:
        problems.append("frozen_set_changed")
    for rel, sha in sorted(allow.items()):
        if have.get(rel) != sha:
            problems.append("v2_changed:" + rel)
    try:
        entries = json.loads(have["@journal"])["entries"]
    except (ValueError, KeyError, TypeError):
        return problems + ["journal_unreadable"]
    prefix = json.dumps(entries[:FROZEN_46B9E7D_JOURNAL_ENTRIES], sort_keys=True, separators=(",", ":"))
    if hashlib.sha256(prefix.encode()).hexdigest() != FROZEN_46B9E7D_JOURNAL_DIGEST:
        problems.append("journal_prefix_changed")
    if [e.get("tag") for e in entries[FROZEN_46B9E7D_JOURNAL_ENTRIES:]] != sorted(k[:-4] for k in allow if k.endswith(".sql")):
        problems.append("journal_v2_tags_changed")
    return problems


def toc(*entries):
    return "\n".join([";", "; Archive created at 2026-11-19 10:00:00 UTC", ";"] + list(entries)) + "\n"




def app_0032_into(mig_dir):
    """Write the APP stream's reviewed 0032 files (from the shared Git objects of commit 59bdd19) into a COPY of the
    migrations; False (test skipped for that part) when this tree already has 0032 or the commit is not reachable."""
    if os.path.exists(os.path.join(mig_dir, "0032_v2_pilot_programme.sql")):
        return False
    for rel in ("0032_v2_pilot_programme.sql", "meta/0032_snapshot.json", "meta/_journal.json"):
        r = subprocess.run(["git", "-C", REPO, "show", "%s:src/server/db/migrations/%s" % (APP_0032_COMMIT, rel)], capture_output=True)
        if r.returncode != 0:
            return False
        wr(os.path.join(mig_dir, rel), r.stdout)
    return True


def checkout_is_shallow(repo):
    """True only when Git itself reports a shallow repository (review N2)."""
    r = subprocess.run(["git", "-C", repo, "rev-parse", "--is-shallow-repository"], capture_output=True, text=True)
    return r.returncode == 0 and r.stdout.strip() == "true"

class TestStaticSafety(unittest.TestCase):
    """T10: no standing power, no bypass. The broker text never disables a guard or edits the seal."""

    FORBIDDEN = (r"DISABLE\s+TRIGGER", r"NO\s+FORCE\s+ROW", r"DISABLE\s+ROW\s+LEVEL", r"session_replication_role", r"ALTER\s+SYSTEM",
                 r"SESSION\s+AUTHORIZATION\s+[a-z\"']", r"UPDATE\s+public\.database_purpose", r"DELETE\s+FROM\s+public\.database_purpose",
                 r"TRUNCATE", r"PROGRAM\s+'", r"CREATE\s+(OR\s+REPLACE\s+)?FUNCTION", r"CREATE\s+ROLE\s+(?!teka_)", r"ALTER\s+ROLE\s+\w+\s+(WITH\s+)?(SUPERUSER|BYPASSRLS)",
                 r"CREATE\s+EXTENSION", r"pg_read_server_files|pg_execute_server_program")

    def test_forbidden_constructs_absent(self):
        for pat in self.FORBIDDEN:
            self.assertIsNone(re.search(pat, BROKER_SRC), pat)
        # The only occurrences of these tokens are the refusal of a reference segment that would contain them.
        self.assertEqual([l.strip() for l in BROKER_SRC.splitlines() if "connect" in l and "\\\\" in l],
                         ['need(b"SESSION AUTHORIZATION" not in text and b"\\\\connect" not in text, "reference_segment_shape")'])

    def test_role_provisioning_only_in_disposable_clusters(self):
        uses = [l.strip() for l in BROKER_SRC.splitlines() if "PROVISION_SQL" in l and not l.startswith("PROVISION_SQL")]
        self.assertEqual(uses, ['self.psql("postgres").run("\\n".join(PROVISION_SQL) + "\\n")'])
        self.assertIn("class Disposable:", BROKER_SRC.split("def provision(self)")[0])

    def test_only_reviewed_temporary_grant_and_its_revoke(self):
        grants = re.findall(r"GRANT [A-Z, ]+ ON SCHEMA public TO [a-z_, ]+;", BROKER_SRC)
        # TD-85: the production USAGE grant of teka_preflight is part of a reference-only overlay constant, replayed
        # only in the disposable reference cluster (TestPreflightRoleTD85.test_role_overlay_only_in_the_disposable_reference).
        overlay = {g for g in grants if g in b.PREFLIGHT_BASE_GRANT_SQL}
        self.assertEqual(overlay, {"GRANT USAGE ON SCHEMA public TO teka_preflight;"})
        self.assertEqual(set(grants) - overlay, {"GRANT USAGE, CREATE ON SCHEMA public TO teka_authz, teka_editor;"})
        self.assertIn("REVOKE CREATE ON SCHEMA public FROM teka_authz, teka_editor;", BROKER_SRC)

    def test_seal_insert_names_only_id_and_purpose(self):
        ins = re.findall(r"INSERT INTO public\.database_purpose[^;]*;", BROKER_SRC)
        self.assertEqual(ins, ["INSERT INTO public.database_purpose (id, purpose) VALUES (1, 'canonical_production');"])

    def test_reconcile_plan_touches_only_listed_tables(self):
        targets = set(re.findall(r"(?:DELETE FROM|UPDATE) (public\.[a-z_]+)", b.RECONCILE_SQL))
        self.assertEqual(targets, set(b.RECONCILED_TABLES))
        self.assertNotIn("audit_event", b.RECONCILE_SQL)
        self.assertNotIn("auth_two_factor", b.RECONCILE_SQL)
        self.assertNotIn("staff_role_grant", b.RECONCILE_SQL)

    def test_mail_outbox_is_finished_natively_never_sent_or_deleted(self):
        """Claimed -> abandoned_unknown + uncertain (may have been handed to the provider); pending -> the sweep's
        window-expiry status; no row deleted, inserted, re-queued or marked accepted; ledger rows untouched."""
        mail = [l for l in b.RECONCILE_SQL.splitlines() if "mail_outbox" in l]
        self.assertEqual(len(mail), 2)
        self.assertTrue(all(l.startswith("UPDATE public.mail_outbox SET ") and "WHERE record_kind = 'outbox' AND status = " in l for l in mail))
        claimed = [l for l in mail if l.endswith("status = 'claimed';")][0]
        for frag in ("status = 'abandoned_unknown'", "uncertain = true", "claim_token = NULL", "lease_until = NULL", "completed_at = pg_catalog.now()"):
            self.assertIn(frag, claimed)
        pending = [l for l in mail if l.endswith("status = 'pending';")][0]
        self.assertIn("CASE WHEN uncertain THEN 'abandoned_unknown' ELSE 'abandoned_not_accepted' END", pending)
        self.assertIn("completed_at = pg_catalog.now()", pending)
        for bad in ("DELETE FROM public.mail_outbox", "INSERT INTO public.mail_outbox", "'accepted'", "status = 'pending',", "not_before"):
            self.assertNotIn(bad, b.RECONCILE_SQL)
        # Claimed first: the pending rule never sees a row the claimed rule just finished (disjoint WHERE clauses).
        self.assertLess(b.RECONCILE_SQL.index("record_kind = 'outbox' AND status = 'claimed'"), b.RECONCILE_SQL.index("record_kind = 'outbox' AND status = 'pending'"))
        # Never-sent semantics come from the application's own rules (outbox.ts reaper and expiry statements).
        src = rd(os.path.join(REPO, "src/server/mail/outbox.ts"))
        self.assertIn("else 'abandoned_unknown' end", src)
        self.assertIn("set status = case when uncertain then 'abandoned_unknown' else 'abandoned_not_accepted' end, last_outcome = 'window_expired'", src)

    def test_hba_predicate_fails_closed(self):
        """Every non-reject rule must be `local` and name only postgres / teka_migrator; anything else is OPEN."""
        self.assertIn("NOT (h.type = 'local' AND h.user_name <@ ARRAY['postgres', 'teka_migrator']::text[]", b.PREPARE_SQL)
        ok = {"hba_open_for_app": False, "hba_errors": 0, "hba_rules": 2, "app_backends": 0}
        self.assertTrue(b.hba_closed(ok))
        for k, v in (("hba_open_for_app", True), ("hba_errors", 1), ("hba_rules", 0), ("app_backends", 1), ("hba_open_for_app", None)):
            self.assertFalse(b.hba_closed(dict(ok, **{k: v})), k)
        self.assertIn("pg_reload_conf", BROKER_SRC.split("def close_hba")[1].split("def target_is_preparable")[0])

    def test_adopt_runner_has_no_pipe_and_a_process_group(self):
        body = BROKER_SRC.split("def adopt_locked")[1].split("def kill_group")[0]
        self.assertIn("stdin=sin", body)
        self.assertIn("start_new_session=True", body)
        self.assertNotIn("stdin=subprocess.PIPE", body)
        self.assertIn("os.killpg(p.pid, signal.SIGKILL)", BROKER_SRC)
        self.assertIn("application_name = %s AND datname = 'teka_production' AND usename = 'teka_migrator'", BROKER_SRC)

    def test_no_raw_stderr_switch(self):
        self.assertNotIn("KEEP_STDERR", BROKER_SRC)
        self.assertNotIn("VERBOSITY verbose", BROKER_SRC)

    def test_plan_sha_is_stable_and_bound(self):
        self.assertEqual(b.plan_sha256(), b.sha256_bytes(b.RECONCILE_SQL.encode()))

    def test_provisioning_lines_are_the_reviewed_ones(self):
        text = rd(os.path.join(REPO, "deploy/ovh/db/provision-teka-production.sql"))
        for line in b.PROVISION_SQL:
            self.assertIn(line, text)

    def test_token_ttls_pinned_to_auth(self):
        src = rd(os.path.join(REPO, "src/server/auth/auth.ts"))
        self.assertIn("VERIFICATION_EXPIRES_IN_SECONDS = 24 * 60 * 60;", src)
        self.assertIn("RESET_EXPIRES_IN_SECONDS = 30 * 60;", src)
        self.assertIn("cookieCache: { enabled: false }", src)
        self.assertEqual(b.EMAIL_VERIFICATION_TTL_SECONDS, 86400)
        self.assertEqual(b.RESET_TTL_SECONDS, 1800)

    def test_frozen_migrations_unchanged_by_this_branch(self):
        """The broker (d3ac6c4) builds its trusted reference from the exact migrations and claims "no new migration".
        Introduced as `git diff 46b9e7d -- src/server/db/migrations` must be empty. Phase 08.2 (R61) replaces the pin
        with an explicit, reviewed allowlist: the 46b9e7d set byte-for-byte (48 files, 0000-0023 + snapshots), the
        46b9e7d journal entries unchanged as a prefix, and ONLY the reviewed V2 migrations 0024-0031 (+ snapshots and
        the journal) pinned by sha256. Any other change, addition or removal still fails. The 0030 / 0031 pins equal
        V2_SUPERADMIN_MIGRATION / V2_NOT_ASSESSED_MIGRATION in scripts/db/production/production-db.ts; all 17 pins
        are identical at v2-phase07d1-candidate (79bbfdf) and v2-phase08.1-candidate (ddd2baf)."""
        have = migration_tree_digests(os.path.join(REPO, "src", "server", "db", "migrations"))
        self.assertEqual(frozen_migration_problems(have), [])
        # Git cross-check: only the allowlisted paths differ from the frozen commit. It must run, unless the checkout is
        # declared shallow (TEKA_MIGRATIONS_GUARD_SHALLOW_CLONE=1, set by the CI job); then it is reported as skipped,
        # never silently passed. The allowlist above does not depend on Git and always runs.
        r = subprocess.run(["git", "-C", REPO, "diff", "--name-only", FROZEN_COMMIT, "--", "src/server/db/migrations"],
                           capture_output=True, text=True)
        if r.returncode != 0:
            if os.environ.get("TEKA_MIGRATIONS_GUARD_SHALLOW_CLONE") == "1":
                # Phase 08.3 (review N2): the declaration is honoured only when the checkout IS shallow.
                self.assertTrue(checkout_is_shallow(REPO), "TEKA_MIGRATIONS_GUARD_SHALLOW_CLONE=1 on a checkout that is not shallow")
                self.skipTest("Git cross-check skipped: shallow clone declared (TEKA_MIGRATIONS_GUARD_SHALLOW_CLONE=1) and verified; allowlist checked")
            self.fail("frozen commit %s not reachable; set TEKA_MIGRATIONS_GUARD_SHALLOW_CLONE=1 only for a declared shallow clone" % FROZEN_COMMIT[:12])
        changed = {p[len("src/server/db/migrations/"):] for p in r.stdout.split()}
        self.assertLessEqual(changed, set(FROZEN_V2_ALLOWLIST) | set(FROZEN_V2_0032) | set(FROZEN_V2_0033))

    def test_shallow_declaration_is_verified(self):
        """Review N2: checkout_is_shallow reads `git rev-parse --is-shallow-repository`; a full checkout is not shallow."""
        r = subprocess.run(["git", "-C", REPO, "rev-parse", "--is-shallow-repository"], capture_output=True, text=True)
        self.assertEqual(checkout_is_shallow(REPO), r.returncode == 0 and r.stdout.strip() == "true")
        self.assertFalse(checkout_is_shallow(os.path.join(REPO, "no-such-dir-p083")))

    def test_frozen_migrations_allowlist_refuses_other_changes(self):
        """The allowlist check itself, on a copy: a tampered V2 file, an unlisted extra migration, a changed frozen
        file, a removed V2 file and a rewritten 46b9e7d journal entry are each refused."""
        mig = os.path.join(REPO, "src", "server", "db", "migrations")
        self.assertEqual(len(FROZEN_V2_ALLOWLIST), 17)
        self.assertEqual(len(FROZEN_V2_0032), 2)
        self.assertEqual(len(FROZEN_V2_0033), 2)
        prod = rd(os.path.join(REPO, "scripts", "db", "production", "production-db.ts"))
        self.assertIn('hash: "%s"' % FROZEN_V2_0033["0033_v2_programme_school_year.sql"], prod)
        for tag in ("0030_v2_superadmin_console.sql", "0031_v2_not_assessed.sql"):
            self.assertIn('hash: "%s"' % FROZEN_V2_ALLOWLIST[tag], prod)
        d = tempfile.mkdtemp(prefix="teka-dbrec-mig.")
        try:
            def fresh():
                t = os.path.join(d, "m")
                shutil.rmtree(t, ignore_errors=True)
                shutil.copytree(mig, t)
                return t
            self.assertEqual(frozen_migration_problems(migration_tree_digests(fresh())), [])
            t = fresh()
            with open(os.path.join(t, "0031_v2_not_assessed.sql"), "a") as fh:
                fh.write("\n-- x\n")
            self.assertIn("v2_changed:0031_v2_not_assessed.sql", frozen_migration_problems(migration_tree_digests(t)))
            t = fresh()
            wr(os.path.join(t, "0032_extra.sql"), "SELECT 1;\n")
            self.assertIn("frozen_set_changed", frozen_migration_problems(migration_tree_digests(t)))
            # the reviewed 0032 state (files from the APP commit's objects): accepted exactly; altered: refused
            t = fresh()
            if app_0032_into(t):
                self.assertEqual(frozen_migration_problems(migration_tree_digests(t)), [])
                with open(os.path.join(t, "0032_v2_pilot_programme.sql"), "a") as fh:
                    fh.write("-- x\n")
                self.assertIn("v2_changed:0032_v2_pilot_programme.sql", frozen_migration_problems(migration_tree_digests(t)))
                t = fresh()
                app_0032_into(t)
                os.remove(os.path.join(t, "meta", "0032_snapshot.json"))
                self.assertIn("v2_changed:meta/0032_snapshot.json", frozen_migration_problems(migration_tree_digests(t)))
            # Phase 10-A: the reviewed 0033 state (this tree): an altered 0033 is refused.
            t = fresh()
            if os.path.exists(os.path.join(t, "0033_v2_programme_school_year.sql")):
                with open(os.path.join(t, "0033_v2_programme_school_year.sql"), "a") as fh:
                    fh.write("-- x\n")
                self.assertIn("v2_changed:0033_v2_programme_school_year.sql", frozen_migration_problems(migration_tree_digests(t)))
            t = fresh()
            with open(os.path.join(t, "0023_production_purpose.sql"), "a") as fh:
                fh.write(" ")
            self.assertIn("frozen_set_changed", frozen_migration_problems(migration_tree_digests(t)))
            t = fresh()
            os.remove(os.path.join(t, "0027_v2_calendar_learning_days.sql"))
            self.assertIn("v2_changed:0027_v2_calendar_learning_days.sql", frozen_migration_problems(migration_tree_digests(t)))
            t = fresh()
            j = json.loads(rd(os.path.join(t, "meta", "_journal.json")))
            j["entries"][3]["when"] += 1
            wr(os.path.join(t, "meta", "_journal.json"), json.dumps(j, indent=2))
            probs = frozen_migration_problems(migration_tree_digests(t))
            self.assertIn("journal_prefix_changed", probs)
            self.assertIn("v2_changed:meta/_journal.json", probs)
        finally:
            shutil.rmtree(d)


class TestRecords(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-dbrec-unit.")

    def tearDown(self):
        shutil.rmtree(self.d)

    def write(self, name, data):
        p = os.path.join(self.d, name)
        with open(p, "wb") as fh:
            fh.write(data)
        return p

    def test_non_canonical_record_refused(self):
        p = self.write("r.json", json.dumps({"a": 1}).encode())
        with self.assertRaises(b.Refused) as c:
            b.load_record(p)
        self.assertEqual(c.exception.code, "record_not_canonical")

    def test_symlink_record_refused(self):
        p = self.write("r.json", b.canonical_json({"a": 1}))
        os.symlink(p, os.path.join(self.d, "l.json"))
        with self.assertRaises(b.Refused):
            b.load_record(os.path.join(self.d, "l.json"))

    def fence(self, **over):
        f = {"datconnlimit": 0, "datallowconn": True, "app_login": False, "migrator_login": False, "other_backends": 0,
             "non_admin_backends_cluster": 0, "prepared_xacts": 0, "logical_slots": 0, "transaction_read_only": "on",
             "system_identifier": "7700000000000000001", "server_version_num": 170011, "database": "teka_production", "captured_at": "2026-11-19T10:00:00Z"}
        f.update(over)
        return f

    def test_fence_predicate_requires_every_exclusion(self):
        self.assertTrue(b.fence_predicate(self.fence()))
        for k, v in (("datconnlimit", 16), ("app_login", True), ("migrator_login", True), ("other_backends", 1),
                     ("non_admin_backends_cluster", 2), ("prepared_xacts", 1), ("logical_slots", 1), ("transaction_read_only", "off")):
            self.assertFalse(b.fence_predicate(self.fence(**{k: v})), k)

    def fence_record(self, ph, **over):
        phase = ph
        manifest = {"tables": {"public.a": [1, "a" * 64]}, "sequences": {}}
        r = {"schema": b.SCHEMA_FENCE, "phase": phase, "tool": b.TOOL, "database": "teka_production", "system_identifier": "7700000000000000001",
             "server_version_num": 170011, "captured_at": "2026-11-19T10:00:00Z", "fence": self.fence(), "fenced": True, "catalog_digest": "1" * 64,
             "catalog_sections": {}, "globals_digest": "2" * 64, "journal": "j", "manifest": manifest,
             "manifest_digest": b.sha256_bytes(b.canonical_json(manifest)),
             "archive": {"plaintext_sha256": "3" * 64, "plaintext_bytes": 9} if phase == "t_final" else None,
             "binding": "4" * 64 if phase == "t_open" else ""}
        r.update(over)
        return r

    def test_fence_phase_fields(self):
        """T_final must attest the archive at source; T_open must carry a binding; T_dump neither."""
        for ph in ("t_dump", "t_final", "t_open"):
            b.check_fence(self.fence_record(ph), ph)
        cases = [("t_final", {"archive": None}, "fence_archive_missing"), ("t_dump", {"archive": {"plaintext_sha256": "3" * 64, "plaintext_bytes": 9}}, "fence_shape"),
                 ("t_open", {"binding": ""}, "fence_binding_missing"), ("t_final", {"binding": "4" * 64}, "fence_shape"),
                 ("t_dump", {"fenced": False}, "source_not_fenced"), ("t_open", {"phase": "t_final"}, "fence_shape")]
        for ph, over, code in cases:
            with self.assertRaises(b.Refused) as c:
                b.check_fence(self.fence_record(ph, **over), ph)
            self.assertEqual(c.exception.code, code, (ph, over))

    def test_archive_attestation_is_custom_format_and_single_read(self):
        p = self.write("a.dump", b"PGDMP" + b"x" * 100)
        self.assertEqual(b.archive_attestation(p), {"plaintext_sha256": b.sha256_bytes(b"PGDMP" + b"x" * 100), "plaintext_bytes": 105})
        with self.assertRaises(b.Refused) as c:
            b.archive_attestation(self.write("plain.sql", b"-- plain SQL dump\n"))
        self.assertEqual(c.exception.code, "archive_format_not_custom")
        os.symlink(p, os.path.join(self.d, "l.dump"))
        with self.assertRaises(b.Refused):
            b.archive_attestation(os.path.join(self.d, "l.dump"))

    def point(self, **over):
        p = {"schema": b.SCHEMA_POINT, "kind": "recovery_point", "interval_evidence": "fenced_equal", "recovery_point_id": "a" * 32,
             "source": {"database": "teka_production", "system_identifier": "7700000000000000001"},
             "archive": {"format": "custom", "plaintext_sha256": "1" * 64, "plaintext_bytes": 10, "ciphertext_sha256": "2" * 64,
                         "ciphertext_bytes": 20, "object_key": ""},
             "fence": {"t_dump_sha256": "3" * 64, "t_final_sha256": "4" * 64, "t_dump_captured_at": "2026-11-19T10:00:00Z",
                       "t_final_captured_at": "2026-11-19T10:05:00Z"},
             "manifest_digest": "5" * 64, "catalog_digest": "6" * 64, "globals_digest": "7" * 64, "journal": "x", "release_sha": "8" * 40,
             "issued_at": "2026-11-19T10:06:00Z"}
        p.update(over)
        return p

    def test_point_only_fenced_equal_is_adoptable(self):
        b.check_point(self.point())
        for ev in ("owner_attested", "unknown", "unplanned_snapshot", ""):
            with self.assertRaises(b.Refused) as c:
                b.check_point(self.point(interval_evidence=ev))
            self.assertEqual(c.exception.code, "hold_interval_evidence_not_fenced")

    def test_plain_archive_lane_refused(self):
        p = self.point()
        p["archive"] = dict(p["archive"], format="plain")
        with self.assertRaises(b.Refused) as c:
            b.check_point(p)
        self.assertEqual(c.exception.code, "archive_format_not_custom")

    def test_fence_order_required(self):
        p = self.point()
        p["fence"] = dict(p["fence"], t_final_captured_at="2026-11-19T09:00:00Z")
        with self.assertRaises(b.Refused):
            b.check_point(p)

    def target(self, **over):
        t = {"schema": b.SCHEMA_TARGET, "kind": "target_authorization", "operation": "adopt", "recovery_point_sha256": "1" * 64,
             "bundle_sha256": "2" * 64, "broker_sha256": "3" * 64, "plan_id": b.PLAN_ID, "plan_sha256": "4" * 64,
             "target": {"hostname": "db2.example", "system_identifier": "7711111111111111111", "database": "teka_production", "nonce": "c" * 32},
             "issued_at": "2026-11-19T10:00:00Z", "expires_at": "2026-11-19T12:00:00Z", "statement": b.TARGET_STATEMENT}
        t.update(over)
        return t

    def test_target_window_and_statement(self):
        now = b.parse_utc("2026-11-19T10:30:00Z", "x")
        b.check_target_record(self.target(), now)
        bad = [self.target(expires_at="2026-11-19T17:00:01Z"), self.target(statement="ok"), self.target(operation="restore"),
               self.target(plan_id="other/1")]
        for t in bad:
            with self.assertRaises(b.Refused):
                b.check_target_record(t, now)
        with self.assertRaises(b.Refused) as c:
            b.check_target_record(self.target(), b.parse_utc("2026-11-19T12:00:00Z", "x"))
        self.assertEqual(c.exception.code, "target_expired_or_future")


class TestSignatures(unittest.TestCase):
    """Real ssh-keygen: dedicated principal and namespaces; P3 namespace and other keys refused."""

    def setUp(self):
        if not os.path.isfile(b.SSH_KEYGEN):
            self.skipTest("ssh-keygen absent")
        self.d = os.path.realpath(tempfile.mkdtemp(prefix="teka-dbrec-unit."))
        self.root = os.path.join(self.d, "root")
        os.makedirs(self.root, mode=0o700)
        wr(os.path.join(self.root, b.TEST_MARKER), "")
        self.e = b.Env({"TEKA_DBREC_TEST_ROOT": self.root})
        self.key = self.keygen("k")
        self.skey = self.keygen("source")
        self.signers = os.path.join(self.root, "allowed_signers")
        wr(self.signers, 'teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1" ssh-ed25519 %s\n' % self.pub(self.key))
        self.ssigners = os.path.join(self.root, "source_signers")
        wr(self.ssigners, 'teka-db-source-custodian namespaces="teka-db-source-fence@v1" ssh-ed25519 %s\n' % self.pub(self.skey))
        self.pin = b.sha256_file(self.signers)
        self.conf = {"ALLOWED_SIGNERS": self.signers, "ALLOWED_SIGNERS_SHA256": self.pin, "SOURCE_SIGNERS": self.ssigners,
                     "SOURCE_SIGNERS_SHA256": b.sha256_file(self.ssigners)}
        self.rec = os.path.join(self.d, "rec.json")
        wr(self.rec, b.canonical_json({"x": 1}))

    def keygen(self, name):
        p = os.path.join(self.d, name)
        subprocess.run([b.SSH_KEYGEN, "-q", "-t", "ed25519", "-N", "", "-C", "unit", "-f", p], check=True)
        return p

    def pub(self, key):
        return rd(key + ".pub").split()[1]

    def tearDown(self):
        shutil.rmtree(self.d)

    def sign(self, ns, key=None):
        sig = self.rec + ".sig"
        if os.path.exists(sig):
            os.unlink(sig)
        subprocess.run([b.SSH_KEYGEN, "-q", "-Y", "sign", "-f", key or self.key, "-n", ns, self.rec], check=True)
        return sig

    def test_valid_and_namespace_separation(self):
        fp, signers = b.read_signers(self.signers, self.pin, self.e)
        data = rd(self.rec, "rb")
        b.verify_signature(data, self.sign(b.NS_POINT), signers, fp, b.NS_POINT)
        with self.assertRaises(b.Refused):
            b.verify_signature(data, self.sign(b.NS_POINT), signers, fp, b.NS_TARGET)
        with self.assertRaises(b.Refused):
            b.verify_signature(data, self.sign("teka-release-approval@v1"), signers, fp, b.NS_POINT)
        with self.assertRaises(b.Refused):
            b.verify_signature(data + b" ", self.sign(b.NS_POINT), signers, fp, b.NS_POINT)

    def test_pin_and_p3_signers_refused(self):
        with self.assertRaises(b.Refused):
            b.read_allowed_signers(self.signers, "0" * 64, self.e)
        p3 = os.path.join(self.root, "p3")
        wr(p3, rd(self.signers).replace('teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1"',
                                        'teka-release-owner namespaces="teka-release-approval@v1"'))
        with self.assertRaises(b.Refused) as c:
            b.read_allowed_signers(p3, b.sha256_file(p3), self.e)
        self.assertEqual(c.exception.code, "signers_shape")

    def test_source_custodian_and_owner_are_separate_trust_anchors(self):
        """Fence evidence verifies ONLY against the pinned source custodian; S1 / S2 ONLY against the owner key.
        The owner cannot sign a fence record and the source key cannot sign S1 / S2."""
        sha, _ = b.verified_record(self.rec, self.sign(b.NS_FENCE, self.skey), b.NS_FENCE, self.e, self.conf)
        self.assertEqual(sha, b.sha256_file(self.rec))
        for ns, key in ((b.NS_FENCE, self.key), (b.NS_POINT, self.skey), (b.NS_TARGET, self.skey)):
            with self.assertRaises(b.Refused) as c:
                b.verified_record(self.rec, self.sign(ns, key), ns, self.e, self.conf)
            self.assertEqual(c.exception.code, "signature_invalid", ns)
        # A source-signers file naming the owner principal (or the owner namespaces) is not a source trust anchor.
        with self.assertRaises(b.Refused) as c:
            b.read_signers(self.signers, self.pin, self.e, b.SOURCE_SIGNERS_RE)
        self.assertEqual(c.exception.code, "signers_shape")
        with self.assertRaises(b.Refused):
            b.verified_record(self.rec, self.sign(b.NS_FENCE, self.skey), "teka-other@v1", self.e, self.conf)

    def test_signers_path_outside_test_root_or_symlink_refused(self):
        outside = os.path.join(self.d, "outside_signers")
        shutil.copy(self.signers, outside)
        with self.assertRaises(b.Refused) as c:
            b.read_signers(outside, self.pin, self.e)
        self.assertEqual(c.exception.code, "path_outside_test_root")
        link = os.path.join(self.root, "link_signers")
        os.symlink(self.signers, link)
        with self.assertRaises(b.Refused):
            b.read_signers(link, self.pin, self.e)


class TestArchiveInventory(unittest.TestCase):
    T = ["public.a", "public.b", "drizzle.__drizzle_migrations"]
    S = ["public.a_id_seq"]

    def good(self):
        return ["10; 0 16400 TABLE DATA public a teka_migrator", "11; 0 16401 TABLE DATA public b teka_migrator",
                "12; 0 16402 TABLE DATA drizzle __drizzle_migrations teka_migrator", "13; 0 0 SEQUENCE SET public a_id_seq teka_migrator"]

    def test_exact_inventory_selected(self):
        sel = b.select_archive_data(toc("5; 1259 16390 TABLE public a teka_migrator", *self.good(), "20; 2620 1 TRIGGER public a t teka_migrator"), self.T, self.S)
        self.assertEqual(sel, self.good())

    def test_refusals(self):
        cases = {
            "archive_table_data_not_in_reference": self.good() + ["14; 0 16403 TABLE DATA public evil teka_migrator"],
            "archive_inventory_incomplete": self.good()[1:],
            "archive_data_entry_refused": self.good() + ["15; 0 0 BLOB METADATA - 16500 postgres"],
            "archive_toc_line_shape": self.good() + ["garbage line"],
        }
        for code, lines in cases.items():
            with self.assertRaises(b.Refused) as c:
                b.select_archive_data(toc(*lines), self.T, self.S)
            self.assertEqual(c.exception.code, code, code)
        with self.assertRaises(b.Refused) as c:
            b.select_archive_data(toc(*(self.good() + [self.good()[0]])), self.T, self.S)
        self.assertEqual(c.exception.code, "archive_table_data_not_in_reference")
        with self.assertRaises(b.Refused) as c:
            b.select_archive_data(toc(*(self.good() + ["16; 0 1 MATERIALIZED VIEW DATA public mv teka_migrator"])), self.T, self.S)
        self.assertEqual(c.exception.code, "archive_data_entry_refused")
        with self.assertRaises(b.Refused):
            b.select_archive_data(toc(*(self.good() + ["17; 0 1 TABLE DATA other x teka_migrator"])), self.T, self.S)

    def test_v2_archive_entries_against_v1_and_v2_references(self):
        """R61 (Phase 08.2): the data scope now includes the reviewed V2 schemas. A V1 reference still refuses every V2
        entry (it is not in the reference inventory: V1 archives keep every refusal); a V2 reference accepts exactly its
        V2 entries; a schema outside the reviewed scope stays refused by the native TOC filter."""
        for schema in b.V2_SCHEMAS:
            with self.subTest(schema):
                with self.assertRaises(b.Refused) as c:
                    b.select_archive_data(toc(*(self.good() + ["18; 0 16500 TABLE DATA %s t teka_migrator" % schema])), self.T, self.S)
                self.assertEqual(c.exception.code, "archive_table_data_not_in_reference")
                with self.assertRaises(b.Refused) as c:
                    b.select_archive_data(toc(*(self.good() + ["19; 0 0 SEQUENCE SET %s s_id_seq teka_migrator" % schema])), self.T, self.S)
                self.assertEqual(c.exception.code, "archive_sequence_not_in_reference")
        v2 = ["18; 0 16500 TABLE DATA teka_v2_pilot lesson_attempt teka_migrator", "19; 0 0 SEQUENCE SET teka_v2 s_id_seq teka_migrator"]
        self.assertEqual(b.select_archive_data(toc(*(self.good() + v2)), self.T + ["teka_v2_pilot.lesson_attempt"], self.S + ["teka_v2.s_id_seq"]),
                         self.good() + v2)
        for bad in ("18; 0 16500 TABLE DATA teka_v3 x teka_migrator", "18; 0 16500 TABLE DATA teka_v2x x teka_migrator",
                    "18; 0 16500 TABLE DATA Teka_v2 x teka_migrator"):
            with self.assertRaises(b.Refused) as c:
                b.select_archive_data(toc(*(self.good() + [bad])), self.T, self.S)
            self.assertEqual(c.exception.code, "archive_data_entry_refused", bad)
        for name in ("teka_v2.x", "teka_superadmin.x", "public.x"):
            self.assertTrue(b.QUALIFIED.match(name), name)
        for name in ("teka_v3.x", "teka_v2x.x", "pg_catalog.x", "teka_v2.X"):
            self.assertFalse(b.QUALIFIED.match(name), name)

    def test_owner_runs(self):
        e = [(1, "FUNCTION public f() teka_migrator", "teka_migrator"), (2, "FUNCTION public g() teka_authz", "teka_authz"),
             (3, "ACL public FUNCTION g() teka_authz", "teka_authz"), (4, "ACL - SCHEMA public pg_database_owner", "pg_database_owner"),
             (5, "FUNCTION public h() teka_editor", "teka_editor")]
        self.assertEqual(b.owner_runs(e), [(None, [1]), ("teka_authz", [2, 3]), (None, [4]), ("teka_editor", [5])])
        with self.assertRaises(b.Refused):
            b.owner_runs([(9, "FUNCTION public x() postgres", "postgres")])


class TestAdoptScript(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-dbrec-unit.")
        os.makedirs(os.path.join(self.d, "schema"))
        segs = {}
        for i, (g, role) in enumerate((("pre", ""), ("pre", "teka_authz"), ("purpose_triggers", ""), ("post", ""), ("acl", "teka_editor"))):
            fn = "schema/%03d_%s.sql" % (i, g)
            text = ("-- trusted %s\n" % g).encode()
            wr(os.path.join(self.d, fn), text)
            segs.setdefault(g, []).append({"file": fn, "sha256": b.sha256_bytes(text), "role": role})
        tables = sorted(set(b.PRE_SEAL_TABLES + (b.SEAL_TABLE,) + b.RECONCILED_TABLES + b.MUST_BE_EMPTY + ("public.child_profile", "drizzle.__drizzle_migrations")))
        self.bundle = {"inventory": {"tables": tables, "sequences": ["public.audit_event_id_seq"], "copy_columns": {t: ["id"] for t in tables}},
                       "expected": {"tables": {t: [1, "a" * 64] for t in tables}, "sequences": {"public.audit_event_id_seq": "7"}},
                       "sequences": {"public.audit_event_id_seq": "7"},
                       "reference": {"catalog_digest": "b" * 64, "globals_digest": "c" * 64, "journal": "h:1", "schema_release": "0023_production_purpose",
                                     "preflight_overlay": "absent"},
                       "segments": segs, "data": {t: {"file": "data/%03d.bin" % i} for i, t in enumerate(tables)}}
        self.e = b.Env({})

    def tearDown(self):
        shutil.rmtree(self.d)

    def script(self, **kw):
        return b.adopt_script(self.bundle, self.d, "/stage", "7711111111111111111", "2026-11-19T10:00:00Z", self.e, **kw)

    def test_order_and_single_transaction(self):
        s = self.script()
        self.assertEqual(s.count("\nBEGIN TRANSACTION"), 1)
        self.assertEqual(s.count("COMMIT;"), 1)
        self.assertTrue(s.rstrip().endswith("COMMIT;\n\\echo teka_phase:100".rstrip()))
        pos = lambda needle: s.index(needle)  # noqa: E731
        self.assertLess(pos("BEGIN TRANSACTION"), pos("$teka_g0$"))
        self.assertLess(pos("$teka_g0$"), pos("GRANT USAGE, CREATE ON SCHEMA public"))
        self.assertLess(pos("-- trusted pre"), pos("\\copy \"public\".\"staff_guard\""))
        self.assertLess(pos("\\copy \"public\".\"staff_guard\""), pos("-- trusted purpose_triggers"))
        self.assertLess(pos("-- trusted purpose_triggers"), pos("INSERT INTO public.database_purpose"))
        self.assertLess(pos("INSERT INTO public.database_purpose"), pos("\\copy \"public\".\"child_profile\""))
        self.assertLess(pos("\\copy \"public\".\"child_profile\""), pos("$teka_m$"))
        self.assertLess(pos("$teka_m$"), pos("teka-recovery-reconcile/2"))
        self.assertLess(pos("teka-recovery-reconcile/2"), pos("teka-recovery-reconcile/3 V2 part"))
        self.assertLess(pos("teka-recovery-reconcile/3 V2 part"), pos("$teka_inv$"))
        self.assertNotIn("$teka_v2inv$", s)  # a V1 inventory: no V2 invariant (the V2 part is a no-op there)
        self.assertLess(pos("$teka_v2g$"), pos("SET ROLE teka_authz;"))
        self.assertLess(pos("REVOKE CREATE ON SCHEMA public"), pos("$teka_v2r$"))
        self.assertLess(pos("$teka_v2r$"), pos("$teka_final$"))
        self.assertLess(pos("$teka_inv$"), pos("-- trusted post"))  # invariants proven before ENABLE RLS exists
        self.assertLess(pos("-- trusted post"), pos("-- trusted acl"))
        self.assertLess(pos("-- trusted acl"), pos("REVOKE CREATE ON SCHEMA public"))
        self.assertIn("SET ROLE teka_editor;\n-- trusted acl", s)
        self.assertLess(pos("REVOKE CREATE ON SCHEMA public"), pos("$teka_final$"))
        self.assertLess(pos("$teka_final$"), pos("COMMIT;"))
        self.assertNotIn("\\copy \"public\".\"database_purpose\"", s)
        self.assertIn("SET ROLE teka_authz;", s)
        self.assertIn("setval('\"public\".\"audit_event_id_seq\"'::pg_catalog.regclass, 7::bigint, true)", s)
        for line in s.splitlines():
            if line.startswith("\\"):
                self.assertTrue(line.startswith(("\\set ", "\\echo teka_phase:", "\\copy \"")), line)
            if line.startswith("\\copy"):
                self.assertRegex(line, r"FROM '/stage/data/[0-9]{3}\.bin' WITH \(FORMAT binary\)$")

    def test_tampered_segment_refused(self):
        wr(os.path.join(self.d, self.bundle["segments"]["post"][0]["file"]), b"DROP TABLE x;")
        with self.assertRaises(b.Refused) as c:
            self.script()
        self.assertEqual(c.exception.code, "segment_sha_mismatch")

    def test_values_are_validated_not_interpolated(self):
        self.bundle["sequences"]["public.audit_event_id_seq"] = "7); DROP TABLE x; --"
        with self.assertRaises(b.Refused):
            self.script()
        self.bundle["sequences"]["public.audit_event_id_seq"] = "7"
        self.bundle["expected"]["tables"]["public.child_profile"] = [1, "x' OR '1'='1"]
        with self.assertRaises(b.Refused):
            self.script()
        self.bundle["expected"]["tables"]["public.child_profile"] = [1, "a" * 64]
        self.bundle["inventory"]["copy_columns"]["public.child_profile"] = ['id"; DROP']
        with self.assertRaises(b.Refused):
            self.script()

    def test_injection_only_in_test_mode(self):
        prod = self.script()
        self.assertNotIn("TR099", prod)
        self.assertNotIn("pg_sleep", prod)
        self.assertEqual(b.Env({"TEKA_DBREC_TEST_INJECT": "fail:10"}.copy() if False else {}).injection(), ("", -1, 0))


class TestV2Scope(unittest.TestCase):
    """R61 (Phase 08.2): V2 tables are adopted, classified exhaustively, and the V2 switches are always turned off."""
    MIG = os.path.join(REPO, "src", "server", "db", "migrations")
    FULL = tuple(sorted(b.V2_KEPT_TABLES + b.V2_TOGGLE_TABLES))

    def v2_tables_from_migrations(self):
        out = set()
        for name in sorted(os.listdir(self.MIG)):
            if re.match(r"^00(2[4-9]|3[0-9])_.*\.sql$", name):
                for m in re.finditer(r'CREATE TABLE (?:IF NOT EXISTS )?"?([a-z_0-9]+)"?\."?([a-z_0-9]+)"?', rd(os.path.join(self.MIG, name))):
                    out.add("%s.%s" % m.groups())
        return out

    def test_classification_is_exactly_the_v2_migrations(self):
        tags = {n[:-4] for n in os.listdir(self.MIG) if n.endswith(".sql")}
        ahead = {t for t, tag in b.V2_TABLE_SINCE.items() if tag not in tags}  # classified ahead of the 0032 merge
        self.assertEqual(set(self.FULL) - ahead, self.v2_tables_from_migrations())
        self.assertEqual(ahead & self.v2_tables_from_migrations(), set())
        self.assertEqual(b.V2_TABLE_SINCE, {"teka_v2_release.pilot_programme": "0032_v2_pilot_programme"})
        r = subprocess.run(["git", "-C", REPO, "show", "%s:src/server/db/migrations/0032_v2_pilot_programme.sql" % APP_0032_COMMIT], capture_output=True)
        if r.returncode == 0 and ahead:  # the APP file pinned above creates exactly the table classified ahead
            self.assertEqual(hashlib.sha256(r.stdout).hexdigest(), FROZEN_V2_0032["0032_v2_pilot_programme.sql"])
            self.assertEqual(set("%s.%s" % m for m in re.findall(r'CREATE TABLE (?:IF NOT EXISTS )?"?([a-z_0-9]+)"?\."?([a-z_0-9]+)"?', r.stdout.decode())), ahead)
        self.assertEqual(len(self.FULL), len(set(self.FULL)))
        self.assertFalse(set(b.V2_KEPT_TABLES) & set(b.V2_TOGGLE_TABLES))

    def test_switches_off_names_every_reviewed_boolean_switch(self):
        """Every boolean column of the three runtime_toggle tables (as created by 0024-0026) is set false by the plan.
        A later added switch is caught at run time by V2_INVARIANT_DO (TR052), never left on."""
        for t in b.V2_TOGGLE_TABLES:
            schema = t.split(".")[0]
            body = None
            for name in sorted(os.listdir(self.MIG)):
                m = re.search(r"CREATE TABLE %s\.runtime_toggle \((.*?)\n\);" % schema, rd(os.path.join(self.MIG, name)), re.S) if name.endswith(".sql") else None
                if m:
                    body = m.group(1)
            self.assertIsNotNone(body, t)
            cols = re.findall(r"^\s+([a-z_]+) boolean ", body, re.M)
            self.assertTrue(cols, t)
            upd = re.search(r"UPDATE %s SET ([^;]*);" % re.escape(t), b.V2_RECONCILE_SQL).group(1)
            self.assertEqual(sorted(re.findall(r"([a-z_]+) = false", upd)), sorted(cols), t)
        self.assertIn("TR052", b.V2_INVARIANT_DO)
        self.assertIn("atttypid = 'pg_catalog.bool'::pg_catalog.regtype", b.V2_INVARIANT_DO)

    def test_switch_table_shape_is_the_reviewed_one(self):
        """Review MINOR-4: TR053 refuses a switch table whose columns (name:type) differ from the reviewed shape, so a
        renamed, retyped or non-boolean switch is never left on. The reviewed shapes equal the migrations."""
        types = {"boolean": "boolean", "smallint": "smallint", "timestamp with time zone": "timestamp with time zone"}
        for schema, want in b.V2_TOGGLE_COLUMNS:
            body = None
            for name in sorted(os.listdir(self.MIG)):
                if name.endswith(".sql"):
                    m = re.search(r"CREATE TABLE %s\.runtime_toggle \((.*?)\n\);" % schema, rd(os.path.join(self.MIG, name)), re.S)
                    body = m.group(1) if m else body
            cols = sorted("%s:%s" % (c, types[t]) for c, t in re.findall(r"^\s+([a-z_]+) (boolean|smallint|timestamp with time zone)\b", body, re.M))
            self.assertEqual(",".join(cols), want, schema)
        self.assertEqual(sorted(x[0] for x in b.V2_TOGGLE_COLUMNS), sorted(t.split(".")[0] for t in b.V2_TOGGLE_TABLES))
        self.assertIn("ERRCODE = 'TR053'", b.V2_INVARIANT_DO)
        self.assertNotIn("@V2_TOGGLE_COLUMNS@", b.V2_INVARIANT_DO)
        self.assertLess(b.V2_INVARIANT_DO.index("TR053"), b.V2_INVARIANT_DO.index("TR052"))
        self.assertIn("format_type(a.atttypid, a.atttypmod)", b.V2_INVARIANT_DO)

    def test_scope_sets_and_fail_closed(self):
        v1 = ["public.child_profile", "drizzle.__drizzle_migrations"]
        self.assertEqual(b.v2_scope(v1), ())
        no_sa = [t for t in self.FULL if not t.startswith("teka_superadmin.")]
        self.assertEqual(b.v2_scope(v1 + no_sa), ("teka_v2", "teka_v2_pilot", "teka_v2_release"))
        self.assertEqual(b.v2_scope(v1 + list(self.FULL)), b.V2_SCHEMA_SETS[2])
        cases = {
            "v2_schema_set_unreviewed": v1 + [t for t in self.FULL if not t.startswith("teka_v2_release.")],
            "v2_table_unclassified": v1 + list(self.FULL) + ["teka_v2_pilot.session_token"],
        }
        for code, tables in cases.items():
            with self.assertRaises(b.Refused) as c:
                b.v2_scope(tables)
            self.assertEqual(c.exception.code, code)
        with self.assertRaises(b.Refused) as c:
            b.v2_scope(v1 + [t for t in self.FULL if t != "teka_v2.runtime_toggle"])
        self.assertEqual((c.exception.code, c.exception.detail), ("v2_table_unclassified", "runtime_toggle_missing"))

    def test_plan_part_is_conditional_and_refuses_unreviewed_sets(self):
        sql = b.V2_RECONCILE_SQL
        self.assertIn("IF s = '{}'::text[] THEN\n    RETURN;", sql)
        self.assertIn("ERRCODE = 'TR031'", sql)
        for t in b.V2_TOGGLE_TABLES:
            self.assertIn("UPDATE %s SET" % t, sql)
        self.assertEqual(len(re.findall(r"^\s*(UPDATE|DELETE|INSERT|TRUNCATE)\b", sql, re.M)), 3)  # only the three switch rows
        self.assertTrue(b.PLAN_SQL[b.PLAN_ID_LOST].startswith(b.RECONCILE_SQL_V1 + b.V2_RECONCILE_SQL))

    def test_definer_grants_are_scoped_and_revoked(self):
        self.assertIn("GRANT USAGE, CREATE ON SCHEMA %I TO teka_authz, teka_editor", b.V2_DEFINER_GRANT_DO)
        self.assertIn("REVOKE USAGE, CREATE ON SCHEMA %I FROM teka_authz, teka_editor", b.V2_DEFINER_REVOKE_DO)
        for d in (b.V2_DEFINER_GRANT_DO, b.V2_DEFINER_REVOKE_DO):
            self.assertIn("('teka_superadmin', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release')", d)
            self.assertNotIn("public", d)


class TestAdoptScriptV2(TestAdoptScript):
    def setUp(self):
        super().setUp()
        inv = self.bundle["inventory"]
        tables = sorted(inv["tables"] + list(TestV2Scope.FULL))
        inv["tables"] = tables
        inv["copy_columns"] = {t: ["id"] for t in tables}
        self.bundle["expected"]["tables"] = {t: [1, "a" * 64] for t in tables}
        self.bundle["data"] = {t: {"file": "data/%03d.bin" % i} for i, t in enumerate(tables)}

    def test_v2_order(self):
        s = self.script()
        pos = lambda needle: s.index(needle)  # noqa: E731
        self.assertLess(pos("INSERT INTO public.database_purpose"), pos('\\copy "teka_v2_pilot"."lesson_attempt"'))
        self.assertLess(pos('\\copy "teka_v2_pilot"."lesson_attempt"'), pos("$teka_m$"))
        self.assertLess(pos("teka-recovery-reconcile/3 V2 part"), pos("$teka_v2inv$"))
        self.assertLess(pos("$teka_v2inv$"), pos("$teka_inv$"))
        self.assertLess(pos("$teka_v2inv$"), pos("-- trusted post"))
        self.assertIn('DO $teka_m$ DECLARE n bigint; h text; BEGIN SELECT pg_catalog.count(*)::bigint', s)
        self.assertIn('FROM "teka_v2_release"."runtime_toggle" x', s)  # content of the switches is proven BEFORE the plan

    def test_v2_unclassified_or_partial_refused(self):
        for extra, code in ((["teka_v2.unknown_table"], "v2_table_unclassified"),):
            t = sorted(self.bundle["inventory"]["tables"] + extra)
            self.bundle["inventory"]["tables"] = t
            self.bundle["inventory"]["copy_columns"] = {x: ["id"] for x in t}
            self.bundle["expected"]["tables"] = {x: [1, "a" * 64] for x in t}
            self.bundle["data"] = {x: {"file": "data/%03d.bin" % i} for i, x in enumerate(t)}
            with self.assertRaises(b.Refused) as c:
                self.script()
            self.assertEqual(c.exception.code, code)

    def test_order_and_single_transaction(self):
        s = self.script()
        self.assertIn("$teka_v2inv$", s)
        self.assertEqual(s.count("\nBEGIN TRANSACTION"), 1)
        self.assertEqual(s.count("COMMIT;"), 1)


class TestEnvAndPrivacy(unittest.TestCase):
    def test_test_variables_refused_in_production(self):
        with self.assertRaises(b.Refused) as c:
            b.Env({"TEKA_DBREC_TEST_PSQL_ADMIN": "sh -c evil"})
        self.assertEqual(c.exception.code, "test_variables_refused")

    def test_test_root_requires_marker_and_privacy(self):
        d = os.path.realpath(tempfile.mkdtemp(prefix="teka-dbrec-unit."))
        try:
            os.chmod(d, 0o700)
            with self.assertRaises(b.Refused) as c:
                b.Env({"TEKA_DBREC_TEST_ROOT": d})
            self.assertEqual(c.exception.code, "test_root_without_marker")
            wr(os.path.join(d, b.TEST_MARKER), "")
            b.Env({"TEKA_DBREC_TEST_ROOT": d})
            os.chmod(d, 0o755)
            with self.assertRaises(b.Refused) as c:
                b.Env({"TEKA_DBREC_TEST_ROOT": d})
            self.assertEqual(c.exception.code, "test_root_not_private")
        finally:
            shutil.rmtree(d)

    def test_test_mode_never_as_root(self):
        d = os.path.realpath(tempfile.mkdtemp(prefix="teka-dbrec-unit."))
        real = os.geteuid
        try:
            os.chmod(d, 0o700)
            wr(os.path.join(d, b.TEST_MARKER), "")
            b.os.geteuid = lambda: 0
            with self.assertRaises(b.Refused) as c:
                b.Env({"TEKA_DBREC_TEST_ROOT": d})
            self.assertEqual(c.exception.code, "test_mode_as_root_refused")
        finally:
            b.os.geteuid = real
            shutil.rmtree(d)

    def test_test_runners_must_be_verified_disposables(self):
        """Test mode never falls back to the real runuser/psql default, and only accepts
        `docker exec -i teka-dbrec-* psql` (the container is then inspected: label + offline)."""
        d = os.path.realpath(tempfile.mkdtemp(prefix="teka-dbrec-unit."))
        try:
            os.chmod(d, 0o700)
            wr(os.path.join(d, b.TEST_MARKER), "")
            base = {"TEKA_DBREC_TEST_ROOT": d}
            with self.assertRaises(b.Refused) as c:
                b.Env(base).argv("TEKA_DBREC_TEST_PSQL_ADMIN", ["runuser", "-u", "postgres", "--", "psql"])
            self.assertEqual(c.exception.code, "test_mode_requires_disposable_runner")
            for raw in ("psql -h /var/run/postgresql -U postgres", "sh -c psql", "docker exec -i prod-db psql -U postgres",
                        "docker exec -i teka-dbrec-x sh -c psql", "docker -H tcp://x exec -i teka-dbrec-x psql"):
                with self.assertRaises(b.Refused) as c:
                    b.Env(dict(base, TEKA_DBREC_TEST_PSQL_ADMIN=raw)).argv("TEKA_DBREC_TEST_PSQL_ADMIN", ["psql"])
                self.assertEqual(c.exception.code, "test_runner_not_disposable", raw)
            # Production ignores nothing silently: any TEKA_DBREC_TEST_* variable is refused outright.
            with self.assertRaises(b.Refused):
                b.Env({"TEKA_DBREC_TEST_NOW": "2030-01-01T00:00:00Z"})
            self.assertEqual(b.Env({}).argv("X", ["runuser", "psql"]), ["runuser", "psql"])
        finally:
            shutil.rmtree(d)

    def test_refusal_detail_and_cli_output_are_text_free(self):
        self.assertEqual(b.Refused("x", "rcanary@x.invalid has 'quotes'").detail, "redacted")
        self.assertEqual(b.Refused("x", "catalog_differs:relations,policies").detail, "catalog_differs:relations,policies")
        self.assertEqual(b.Refused("Bad Code").code, "invalid_code")
        import io
        import contextlib
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = b.main(["status"], {"TEKA_DBREC_TEST_ROOT": "relative/path"})
        self.assertEqual(rc, 3)
        self.assertIn("RECOVERY_REFUSED=test_root_without_marker", buf.getvalue())

    def test_unexpected_exception_is_structured(self):
        import io
        import contextlib
        real = b.cmd_status
        b.VERBS["status"] = (lambda e, o: (_ for _ in ()).throw(KeyError("rcanary@x.invalid")), (), ())
        try:
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = b.main(["status"], {})
        finally:
            b.VERBS["status"] = (real, (), ())
        self.assertEqual(rc, 3)
        self.assertIn("RECOVERY_REFUSED=internal_error_keyerror", buf.getvalue())
        self.assertNotIn("rcanary", buf.getvalue())

    def test_sqlstates_only(self):
        err = (b"psql:<stdin>:12: ERROR:  23505\nDETAIL:  Key (email)=(rcanary@x.invalid) already exists.\n"
               b"psql:<stdin>:40: ERROR:  TR020\n")
        self.assertEqual(b.sqlstates(err), ["23505", "TR020"])

    def test_cli_usage(self):
        self.assertEqual(b.main([], {}), 2)
        self.assertEqual(b.main(["adopt", "--bogus=1"], {}), 2)
        self.assertEqual(b.main(["adopt", "--point=x"], {}), 2)


class TestGenerationsAndReceipts(unittest.TestCase):
    """The committed generation is the only thing verify / open-check / status trust; every field is checked."""

    def setUp(self):
        self.d = os.path.realpath(tempfile.mkdtemp(prefix="teka-dbrec-unit."))
        os.chmod(self.d, 0o700)
        wr(os.path.join(self.d, b.TEST_MARKER), "")
        self.e = b.Env({"TEKA_DBREC_TEST_ROOT": self.d})
        os.makedirs(os.path.join(self.e.state_dir, "consumed"), mode=0o700)
        os.chmod(self.e.state_dir, 0o700)
        self.auth = {"schema": b.SCHEMA_TARGET, "kind": "target_authorization", "operation": "adopt", "recovery_point_sha256": "1" * 64,
                     "bundle_sha256": "2" * 64, "broker_sha256": b.broker_sha256(), "plan_id": b.PLAN_ID, "plan_sha256": b.plan_sha256(),
                     "target": {"hostname": "db2.example", "system_identifier": "7711111111111111111", "database": "teka_production", "nonce": "c" * 32},
                     "issued_at": "2026-11-19T10:00:00Z", "expires_at": "2026-11-19T12:00:00Z", "statement": b.TARGET_STATEMENT}
        self.auth_sha = "a" * 64

    def tearDown(self):
        shutil.rmtree(self.d)

    def make(self, name=None, result="COMMITTED", **over):
        name = name or self.auth_sha
        g = os.path.join(self.e.state_dir, "consumed", name)
        os.mkdir(g, 0o700)
        gen = {"schema": b.SCHEMA_GENERATION, "authorization_sha256": name, "recovery_point_sha256": "1" * 64, "bundle_sha256": "2" * 64,
               "broker_sha256": b.broker_sha256(), "plan_id": b.PLAN_ID, "plan_sha256": b.plan_sha256(),
               "target": {"hostname": "db2.example", "system_identifier": "7711111111111111111", "nonce": "c" * 32},
               "authorization_issued_at": "2026-11-19T10:00:00Z", "consumed_at": "2026-11-19T10:10:00Z"}
        gen.update(over)
        gdata = b.canonical_json(gen)
        wr(os.path.join(g, "consumed.json"), gdata)
        if result:
            b.write_outcome(self.e, name, b.sha256_bytes(gdata), result, "", 100)
        return g

    def test_committed_generation_binds_exactly(self):
        self.make()
        gen, gsha, out, osha = b.load_generation(self.e, self.auth_sha)
        self.assertEqual(out["result"], "COMMITTED")
        self.assertEqual(osha, b.sha256_file(os.path.join(self.e.state_dir, "consumed", self.auth_sha, "outcome.json")))
        b.generation_binds(gen, self.auth_sha, self.auth, "1" * 64)
        for k, v in (("bundle_sha256", "9" * 64), ("recovery_point_sha256", "9" * 64), ("issued_at", "2026-11-19T10:00:01Z")):
            with self.assertRaises(b.Refused) as c:
                b.generation_binds(gen, self.auth_sha, dict(self.auth, **{k: v}), "1" * 64)
            self.assertEqual(c.exception.code, "generation_binding_mismatch", k)
        with self.assertRaises(b.Refused):
            b.generation_binds(gen, self.auth_sha, dict(self.auth, target=dict(self.auth["target"], nonce="d" * 32)), "1" * 64)
        with self.assertRaises(b.Refused):
            b.generation_binds(gen, "b" * 64, self.auth, "1" * 64)

    def test_retired_plan_ids_fail_closed_with_their_own_code(self):
        """Review MINOR-3 (Phase 08.2): a generation or an S2 naming a pre-08.2 plan id is refused as retired; a retired
        generation still counts as blocking for any new adoption (fail closed)."""
        for retired in b.RETIRED_PLAN_IDS:
            with self.subTest(retired):
                shutil.rmtree(os.path.join(self.e.state_dir, "consumed"), ignore_errors=True)
                os.makedirs(os.path.join(self.e.state_dir, "consumed"), 0o700)
                self.make(plan_id=retired, plan_sha256="5" * 64)
                with self.assertRaises(b.Refused) as c:
                    b.load_generation(self.e, self.auth_sha)
                self.assertEqual(c.exception.code, "generation_of_retired_plan")
                self.assertEqual(b.other_generations(self.e, "b" * 64), [self.auth_sha[:12]])
                for check in (lambda t: b.check_target_record(t, b.parse_utc("2026-11-19T10:30:00Z", "x")), b.check_target_shape):
                    with self.assertRaises(b.Refused) as c:
                        check(dict(self.auth, plan_id=retired))
                    self.assertEqual(c.exception.code, "authorization_of_retired_plan")
        self.assertNotIn(b.PLAN_ID, b.RETIRED_PLAN_IDS)
        self.assertNotIn(b.PLAN_ID_LOST, b.RETIRED_PLAN_IDS)

    def test_outcome_must_belong_to_its_generation(self):
        g = self.make()
        op = os.path.join(g, "outcome.json")
        o = json.loads(rd(op))
        os.unlink(op)
        wr(op, b.canonical_json(dict(o, generation_sha256="0" * 64)))
        with self.assertRaises(b.Refused) as c:
            b.load_generation(self.e, self.auth_sha)
        self.assertEqual(c.exception.code, "outcome_malformed")
        os.unlink(op)
        wr(op, b.canonical_json(dict(o, result="PASS")))
        with self.assertRaises(b.Refused):
            b.load_generation(self.e, self.auth_sha)
        os.unlink(op)
        wr(op, b.canonical_json(dict(o, resolved_at="2026-11-19T10:09:59Z")))  # before consumption
        with self.assertRaises(b.Refused) as c:
            b.load_generation(self.e, self.auth_sha)
        self.assertEqual(c.exception.code, "outcome_time")

    def test_other_generations_block_adoption_and_verification(self):
        self.make()
        self.assertEqual(b.other_generations(self.e, self.auth_sha), [])
        self.make(name="b" * 64, result="ROLLED_BACK")
        self.assertEqual(b.other_generations(self.e, self.auth_sha), [])
        self.make(name="c" * 64, result="")  # consumed, never resolved (crash): unresolved blocks
        self.assertEqual(b.other_generations(self.e, self.auth_sha), ["c" * 12])
        self.make(name="d" * 64, result="AMBIGUOUS")
        self.assertEqual(b.other_generations(self.e, self.auth_sha), ["c" * 12, "d" * 12])

    def test_outcome_written_once(self):
        g = self.make()
        with self.assertRaises(OSError):
            b.write_outcome(self.e, self.auth_sha, "0" * 64, "ROLLED_BACK", "", -1)
        self.assertEqual(json.loads(rd(os.path.join(g, "outcome.json")))["result"], "COMMITTED")

    def test_receipts_are_allow_listed(self):
        b.receipt(self.e, "verify", "PASS", {"problems": ["content_differs:public.a"], "seconds": 1.5})
        for fields in ({"row": "x"}, {"code": "rcanary@x.invalid has spaces"}, {"problems": ["DETAIL: Key (email)=(a@b)"]}, {"code": {"a": 1}}):
            with self.assertRaises(b.Refused) as c:
                b.receipt(self.e, "verify", "PASS", fields)
            self.assertEqual(c.exception.code, "receipt_field_refused", fields)
        with self.assertRaises(b.Refused):
            b.receipt(self.e, "verify", "pass; rm", {})


class TestPrivateCopy(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-dbrec-unit.")
        self.src = os.path.join(self.d, "bundle")
        os.makedirs(os.path.join(self.src, "schema"))
        os.makedirs(os.path.join(self.src, "data"))
        seg = b"-- seg\n"
        dat = b"PGCOPY\n\xff\r\n\x00rows"
        wr(os.path.join(self.src, "schema", "001_pre.sql"), seg)
        wr(os.path.join(self.src, "data", "000.bin"), dat)
        self.doc = {"schema": b.SCHEMA_BUNDLE, "segments": {"pre": [{"file": "schema/001_pre.sql", "sha256": b.sha256_bytes(seg), "role": ""}],
                                                            "purpose_triggers": [], "post": [], "acl": []},
                    "data": {"public.a": {"file": "data/000.bin", "sha256": b.sha256_bytes(dat), "rows": 1}}}
        wr(os.path.join(self.src, "bundle.json"), b.canonical_json(self.doc))

    def tearDown(self):
        shutil.rmtree(self.d)

    def test_copy_and_verify(self):
        work = os.path.join(self.d, "w1")
        out = b.private_bundle_copy(self.src, work)
        self.assertEqual(out["_sha256"], b.sha256_file(os.path.join(self.src, "bundle.json")))
        self.assertEqual(oct(os.stat(os.path.join(work, "data", "000.bin")).st_mode & 0o777), "0o600")

    def test_symlink_and_mismatch_refused(self):
        os.unlink(os.path.join(self.src, "data", "000.bin"))
        wr(os.path.join(self.d, "elsewhere"), b"x")
        os.symlink(os.path.join(self.d, "elsewhere"), os.path.join(self.src, "data", "000.bin"))
        with self.assertRaises(OSError):
            b.private_bundle_copy(self.src, os.path.join(self.d, "w2"))
        os.unlink(os.path.join(self.src, "data", "000.bin"))
        wr(os.path.join(self.src, "data", "000.bin"), b"other")
        with self.assertRaises(b.Refused) as c:
            b.private_bundle_copy(self.src, os.path.join(self.d, "w3"))
        self.assertEqual(c.exception.code, "bundle_file_sha_mismatch")


class TestPreflightRoleTD85(unittest.TestCase):
    """TD-85 (Phase 10-A): teka_preflight in every archive since AUTH-ROLE. The reference replays a fixed overlay, the
    target holds a NOLOGIN, password-less, read-only copy of the role, and nothing is relaxed."""

    PROD = rd(os.path.join(REPO, "deploy/ovh/db/provision-teka-preflight-role.sql"))
    TARGET = rd(os.path.join(REPO, "deploy/ovh/db/provision-teka-recovery-preflight-role.sql"))
    PROC = rd(os.path.join(REPO, "docs/v2-phase09a/FIRST-RELEASE-PROCEDURE.md"))

    @staticmethod
    def norm(sql):
        return re.sub(r"\s+", " ", sql.replace(':"role"', "teka_preflight").replace(':"dbname"', "teka_production")).strip()

    def code(self, text):
        return "\n".join(l for l in text.splitlines() if not l.lstrip().startswith("--"))

    def test_target_file_is_the_reference_role_model(self):
        for line in b.PREFLIGHT_ROLE_SQL:
            self.assertIn(line, self.TARGET)
        body = self.code(self.TARGET).split("$recovery_preflight$;", 1)[1]
        stmts = [x.strip() for x in body.split("COMMIT;")[0].split(";") if x.strip()]
        self.assertEqual(stmts, ["BEGIN"] + [l.rstrip(";") for l in b.PREFLIGHT_ROLE_SQL])
        self.assertRegex(body.split("COMMIT;")[1].strip(), r"^SELECT rolname, [^;]*;$")  # the read-only receipt only
        self.assertNotRegex(self.code(self.TARGET), r"(?i)\bPASSWORD\b|\\password|\bLOGIN\b(?<!NOLOGIN)")

    def test_role_attributes_are_production_minus_login(self):
        prod = re.search(r'CREATE ROLE :"role" WITH ([^;]*);', self.PROD).group(1).split()
        mine = re.search(r"CREATE ROLE teka_preflight WITH ([^;]*);", b.PREFLIGHT_ROLE_SQL[0]).group(1).split()
        self.assertEqual(mine, ["NOLOGIN"] + prod[1:])
        self.assertEqual(prod[0], "LOGIN")
        for attr in ("NOSUPERUSER", "NOCREATEDB", "NOCREATEROLE", "NOREPLICATION", "NOBYPASSRLS"):
            self.assertIn(attr, mine)
        self.assertFalse(any("PASSWORD" in l.upper() for l in b.PREFLIGHT_ROLE_SQL + b.PREFLIGHT_BASE_GRANT_SQL + b.PREFLIGHT_V2_GRANT_SQL))
        # same membership, database privilege and settings as production
        for frag in ("GRANT pg_read_all_stats TO", "GRANT CONNECT ON DATABASE", "SET default_transaction_read_only = on",
                     "SET statement_timeout = '60s'", "SET idle_in_transaction_session_timeout = '30s'"):
            self.assertIn(frag, self.PROD)
            self.assertEqual(sum(frag in l for l in b.PREFLIGHT_ROLE_SQL), 1, frag)
        self.assertEqual(b.PREFLIGHT_SETTINGS.split(","), sorted(b.PREFLIGHT_SETTINGS.split(",")))

    def test_base_grants_are_the_production_ones(self):
        prod = self.norm(self.code(self.PROD).split("BEGIN;", 1)[1].split("COMMIT;", 1)[0])
        prod_stmts = [x.strip() + ";" for x in prod.split(";") if x.strip()]
        self.assertEqual(prod_stmts, [self.norm(l) for l in b.PREFLIGHT_BASE_GRANT_SQL])
        tables = re.search(r"GRANT SELECT ON (public\.academic_year[^;]*) TO", prod).group(1)
        self.assertEqual(tuple(t.strip() for t in tables.split(",")), b.PREFLIGHT_BASE_TABLES)

    def test_v2_grants_are_section_9a_verbatim(self):
        sec = self.PROC.split("## 9a.", 1)[1].split("\n## ", 1)[0]
        for line in b.PREFLIGHT_V2_GRANT_SQL:
            self.assertIn(line, sec)
        self.assertEqual(len([l for l in sec.splitlines() if l.startswith("GRANT ")]), len(b.PREFLIGHT_V2_GRANT_SQL))

    def test_overlays_never_grant_writes_or_private_data(self):
        for l in b.PREFLIGHT_BASE_GRANT_SQL + b.PREFLIGHT_V2_GRANT_SQL:
            self.assertRegex(l, r"^GRANT (USAGE ON SCHEMA|SELECT|SELECT \(media_manifest_sha256\)|EXECUTE ON FUNCTION) .* TO teka_preflight;$")
            self.assertNotRegex(l, r"(?i)\b(INSERT|UPDATE|DELETE|TRUNCATE|CREATE|TEMP|ALL|REFERENCES|TRIGGER|MAINTAIN|WITH GRANT)\b")
        private = re.compile(r"household|child|auth_|session|staff_role|learning_session|attempt|enrollment|mail|audit|invitation|membership|caregiver|account|user")
        for ov, rel in b.PREFLIGHT_READABLE.items():
            self.assertEqual(list(rel), sorted(rel), ov)
            self.assertEqual([r for r in rel if private.search(r.split(".", 1)[1])], [], ov)
        self.assertEqual(b.PREFLIGHT_READABLE["absent"], ())
        self.assertEqual(set(b.PREFLIGHT_READABLE["base_v2"]) - set(b.PREFLIGHT_READABLE["base"]),
                         set(b.PREFLIGHT_V2_TABLES) | {"teka_v2_release.edition_approval"})

    def test_role_overlay_only_in_the_disposable_reference(self):
        uses = [l.strip() for l in BROKER_SRC.splitlines() if "PREFLIGHT_ROLE_SQL" in l and not l.startswith(("PREFLIGHT_ROLE_SQL", "#"))]
        self.assertEqual(uses, ['ref.psql(DATABASE).run("\\n".join(PREFLIGHT_ROLE_SQL + PREFLIGHT_BASE_GRANT_SQL) + "\\n")'])
        uses = [l.strip() for l in BROKER_SRC.splitlines() if "PREFLIGHT_V2_GRANT_SQL" in l and not l.startswith(("PREFLIGHT_V2_GRANT_SQL", "#"))]
        self.assertEqual(uses, ['ref.psql(DATABASE).run("\\n".join(PREFLIGHT_V2_GRANT_SQL) + "\\n")'])
        core = BROKER_SRC.split("def build_bundle_core")[1].split("def diff_sections")[0]
        # the overlays sit between the reference migration and the UNCHANGED exact catalog gate
        a, o, g = core.index("reference_migrate_script(chain)"), core.index("PREFLIGHT_ROLE_SQL"), core.index('"hold_catalog_differs_from_reference"')
        self.assertLess(a, o)
        self.assertLess(o, g)
        self.assertIn('need(rsnap["catalog_digest"] == point["catalog_digest"], "hold_catalog_differs_from_reference"', core)
        self.assertIn('need(rsnap["globals_digest"] == point["globals_digest"], "hold_globals_differ_from_reference")', core)
        # no role is ever created, altered or granted on a real cluster by the broker (adopt runs as teka_migrator)
        self.assertNotIn("PREFLIGHT_ROLE_SQL", BROKER_SRC.split("def adopt_script")[1].split("def generation_dir")[0])
        self.assertIsNone(re.search(r"(?i)ALTER\s+ROLE\s+teka_preflight\s+(WITH\s+)?LOGIN", BROKER_SRC))

    def test_globals_digest_unchanged(self):
        """The source-side records (fence / snapshot identity) are unchanged: the installed source broker and every
        signed record stay valid. teka_preflight is checked on the TARGET instead."""
        self.assertNotIn("teka_preflight", " ".join(q for _, q in b.GLOBALS_SECTIONS))
        self.assertNotIn("teka_preflight", b.FENCE_SQL)

    def test_required_state_per_overlay(self):
        self.assertEqual(b.preflight_required("absent"), "absent")
        self.assertEqual(b.preflight_required("base"), "reviewed")
        self.assertEqual(b.preflight_required("base_v2"), "reviewed")
        for bad in (None, "", "present", "BASE", ["base"]):
            with self.assertRaises(b.Refused) as c:
                b.preflight_required(bad)
            self.assertEqual(c.exception.code, "bundle_shape")

    def test_state_probe_checks_every_attribute(self):
        sql = b.PREFLIGHT_STATE_SQL
        for frag in ("NOT a.rolcanlogin", "NOT a.rolsuper", "NOT a.rolbypassrls", "NOT a.rolcreatedb", "NOT a.rolcreaterole",
                     "NOT a.rolreplication", "a.rolpassword IS NULL", "a.rolvaliduntil IS NULL", "= 'pg_read_all_stats:false'",
                     "m.roleid = ", "= 'teka_production:CONNECT:false'", "has_schema_privilege", "'CREATE, TEMPORARY'",
                     "c.relowner", "p.proowner", "t.typowner", "n.nspowner", "d.datdba", "x.defaclrole", "l.lomowner",

                     "teka_production/default_transaction_read_only=on,teka_production/idle_in_transaction_session_timeout=30s,"
                     "teka_production/statement_timeout=60s"):
            self.assertIn(frag, sql)
        self.assertNotIn("::pg_catalog.regrole", sql)  # never folded at plan time (fails when the role is absent)
        self.assertIn("e.privilege_type <> 'SELECT'", b.PREFLIGHT_REACH_SQL)
        self.assertEqual(b.PREFLIGHT_REACH_SQL.count("aclexplode"), 2)  # relation ACLs and column ACLs
        self.assertIn("'preflight_role', (" + b.PREFLIGHT_STATE_SQL + ")", b.PREPARE_SQL)

    def test_target_preparable_refuses_an_unexpected_role(self):
        ok = {"server_version_num": 170011, "database": b.DATABASE, "db_owner": b.MIGRATOR, "user_relations": 0, "user_functions": 0,
              "extra_schemas": 0, "roles_ok": True, "app_member_of": 0, "migrator_sets": 2, "hba_open_for_app": False, "hba_errors": 0,
              "hba_rules": 2, "app_backends": 0, "other_db_backends": 0, "non_admin_backends": 0, "extensions": "plpgsql"}
        for st in ("absent", "reviewed"):
            self.assertEqual(b.target_is_preparable(dict(ok, preflight_role=st)), [], st)
        for st in ("unexpected", None, "present"):
            self.assertEqual(b.target_is_preparable(dict(ok, preflight_role=st)), ["preflight_role_unexpected"], st)

    def test_adopt_and_verify_bind_the_role_to_the_bundle(self):
        adopt = BROKER_SRC.split("def adopt_locked")[1].split("def kill_group")[0]
        i, c = adopt.index('"target_preflight_role_differs_from_bundle"'), adopt.index("os.mkdir(gdir, 0o700)")
        self.assertLess(i, c)  # refused BEFORE the authorization is consumed
        ver = BROKER_SRC.split("def verify_core")[1].split("def report_verify")[0]
        for frag in ('problems.append("preflight_role_differs")', 'problems.append("preflight_reach_differs")',
                     'PREFLIGHT_READABLE[str(overlay)]', '"%s|0"'):
            self.assertIn(frag, ver)
        # open-check and open-check-lost both go through verify_core
        for verb in ("def cmd_open_check(", "def cmd_open_check_lost("):
            self.assertIn("verify_core(e, gen, auth, point_sha, bundle)", BROKER_SRC.split(verb)[1].split("\ndef ")[0])

    def test_adopt_script_refuses_a_bundle_without_overlay(self):
        t = TestAdoptScript("test_order_and_single_transaction")
        t.setUp()
        try:
            for bad in (None, "present"):
                if bad is None:
                    t.bundle["reference"].pop("preflight_overlay", None)
                else:
                    t.bundle["reference"]["preflight_overlay"] = bad
                with self.assertRaises(b.Refused) as c:
                    t.script()
                self.assertEqual(c.exception.code, "bundle_shape")
            for ok in b.PREFLIGHT_OVERLAYS:
                t.bundle["reference"]["preflight_overlay"] = ok
                self.assertNotIn("teka_preflight", t.script())  # nothing of the role in the transaction text itself
        finally:
            t.tearDown()


if __name__ == "__main__":
    unittest.main()
