"""Phase 08.3: teka_v2_backup_coverage.py (static migration/broker drift + pg_restore -l coverage)."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import teka_db_recovery as broker  # noqa: E402
import teka_v2_backup_coverage as cov  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))


class CoverageTest(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-p083-cov-")
        self.mig = os.path.join(self.d, "src", "server", "db", "migrations")
        shutil.copytree(os.path.join(REPO, "src", "server", "db", "migrations"), self.mig)

    def tearDown(self):
        shutil.rmtree(self.d)

    def toc(self, tables):
        p = os.path.join(self.d, "toc.txt")
        with open(p, "w") as f:
            f.write(";\n; Archive created at 2026-12-10\n")
            for i, t in enumerate(tables):
                s, n = t.split(".")
                f.write("%d; 0 %d TABLE DATA %s %s teka_owner\n" % (4000 + i, 16000 + i, s, n))
            f.write("4999; 0 0 TABLE DATA public user teka_owner\n")
        return p

    def test_repository_is_covered(self):
        r = cov.check(REPO)
        self.assertTrue(r["covered"], r)
        # Derived, not pinned (review #14 N6): every classified V2 table whose creating migration is in this tree's
        # journal (33 at 0031, 34 with 0032_v2_pilot_programme).
        tags = {c[0] for c in broker.migration_chain(os.path.join(REPO, "src", "server", "db", "migrations"))}
        classified = set(broker.V2_KEPT_TABLES) | set(broker.V2_TOGGLE_TABLES)
        expected = {t for t in classified if getattr(broker, "V2_TABLE_SINCE", {}).get(t, next(iter(tags))) in tags}
        self.assertEqual(r["migrationTables"], len(expected))
        self.assertGreaterEqual(len(expected), 33)

    def test_new_unclassified_table_is_a_gap(self):
        with open(os.path.join(self.mig, "0032_v2_new.sql"), "w") as f:
            f.write("CREATE TABLE teka_v2_pilot.new_thing (id int);\n")
        r = cov.check(self.d)
        self.assertEqual(r["gaps"]["created_not_classified"], ["teka_v2_pilot.new_thing"])

    def test_new_schema_is_a_gap(self):
        with open(os.path.join(self.mig, "0032_v2_new.sql"), "w") as f:
            f.write('CREATE SCHEMA "teka_v3";\nCREATE TABLE teka_v3.x (id int);\n')
        r = cov.check(self.d)
        self.assertEqual(r["gaps"]["schema_not_in_broker"], ["teka_v3"])
        self.assertIn("teka_v3.x", r["gaps"]["created_not_classified"])

    def test_toc_complete_missing_and_extra(self):
        allv2 = sorted(set(broker.V2_KEPT_TABLES) | set(broker.V2_TOGGLE_TABLES))
        self.assertTrue(cov.check(REPO, self.toc(allv2))["covered"])
        r = cov.check(REPO, self.toc(allv2[1:] + ["teka_v2.unknown", allv2[2]]))
        self.assertEqual(r["gaps"]["classified_without_table_data"], [allv2[0]])
        self.assertEqual(r["gaps"]["table_data_not_classified"], ["teka_v2.unknown"])
        self.assertEqual(r["gaps"]["table_data_duplicated"], [allv2[2]])

    def test_table_classified_ahead_of_its_migration(self):
        """pilot_programme (0032, APP stream) is classified ahead of the merge: expected only where 0032 is present."""
        allv2 = sorted(set(broker.V2_KEPT_TABLES) | set(broker.V2_TOGGLE_TABLES))
        without = [t for t in allv2 if t != "teka_v2_release.pilot_programme"]
        has0032 = os.path.exists(os.path.join(self.mig, "0032_v2_pilot_programme.sql"))
        if not has0032:
            r = cov.check(self.d, self.toc(without))
            self.assertTrue(r["covered"], r)
            self.assertEqual(r["classifiedAheadOfTree"], ["teka_v2_release.pilot_programme"])
            for rel in ("0032_v2_pilot_programme.sql", "meta/0032_snapshot.json", "meta/_journal.json"):
                g = subprocess.run(["git", "-C", REPO, "show", "59bdd19:src/server/db/migrations/" + rel], capture_output=True)
                if g.returncode != 0:
                    self.skipTest("APP commit 59bdd19 not reachable: merged-tree part not run")
                with open(os.path.join(self.mig, rel), "wb") as fh:
                    fh.write(g.stdout)
        r = cov.check(self.d)  # merged tree: the table is created by a migration and classified
        self.assertTrue(r["covered"], r)
        self.assertEqual(r["classifiedAheadOfTree"], [])
        r = cov.check(self.d, self.toc(without))  # a dump of a 0032 database without its table data: a gap
        self.assertIn("teka_v2_release.pilot_programme", r["gaps"]["classified_without_table_data"])

    def test_cli_exit_codes(self):
        self.assertEqual(cov.main(["--repo", REPO]), 0)
        self.assertEqual(cov.main(["--repo", REPO, "--toc", os.path.join(self.d, "absent")]), 2)


class MediaCoverageTest(unittest.TestCase):
    """Phase 09-A: approved media manifests must be backed-up and pinned directories of a media snapshot."""

    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="teka-p09a-cov-")
        self.a, self.b, self.c = "a" * 64, "b" * 64, "c" * 64

    def tearDown(self):
        shutil.rmtree(self.d)

    def snap(self, dirs, required):
        import json
        p = os.path.join(self.d, "snap.json")
        with open(p, "w") as f:
            json.dump({"schema": "x", "encryption": "age", "db": {"sha256": "0" * 64}, "requiredDigests": required,
                       "manifestDirs": [{"digest": x} for x in dirs]}, f)
        return p

    def req(self, digests):
        p = os.path.join(self.d, "req.txt")
        with open(p, "w") as f:
            f.write("".join(x + "\n" for x in digests))
        return p

    def test_covered_and_gaps(self):
        r = cov.check(REPO, media_snapshot=self.snap([self.a, self.b], [self.a, self.b]), required_media=[self.a, self.b])
        self.assertTrue(r["covered"], r)
        r = cov.check(REPO, media_snapshot=self.snap([self.a], [self.a]), required_media=[self.a, self.b])
        self.assertEqual(r["gaps"]["required_media_not_in_snapshot"], [self.b])
        self.assertEqual(r["gaps"]["required_media_not_pinned_by_snapshot"], [self.b])
        r = cov.check(REPO, media_snapshot=self.snap([self.a, self.b], [self.a]), required_media=[self.a, self.b])
        self.assertEqual(list(r["gaps"]), ["required_media_not_pinned_by_snapshot"])

    def test_cli(self):
        import contextlib
        import io
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(cov.main(["--repo", REPO, "--required-media", self.req([self.a, self.c]),
                                       "--media-snapshot", self.snap([self.a], [self.a])]), 1)
            self.assertEqual(cov.main(["--repo", REPO, "--required-media", self.req(["not-a-digest"])]), 2)
            self.assertEqual(cov.main(["--repo", REPO, "--emit-required-media", os.path.join(self.d, "o.txt")]), 2)
            self.assertEqual(cov.main(["--repo", REPO, "--media-snapshot", os.path.join(self.d, "missing.json")]), 2)
            self.assertEqual(cov.main(["--repo", REPO, "--media-snapshot", self.snap([self.a], [self.a])]), 2)  # no required source

    def test_db_sql_is_read_only(self):
        self.assertIn("default_transaction_read_only = on", cov.DB_SQL)
        for f in ("INSERT ", "UPDATE ", "DELETE ", "ALTER ", "DROP ", "CREATE ", "GRANT ", "TRUNCATE"):
            self.assertNotIn(f, cov.DB_SQL.upper(), f)


if __name__ == "__main__":
    unittest.main()
