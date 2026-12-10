"""Phase 08.3: teka_v2_backup_coverage.py (static migration/broker drift + pg_restore -l coverage)."""
import os
import shutil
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
        self.assertEqual(r["migrationTables"], 33)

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

    def test_cli_exit_codes(self):
        self.assertEqual(cov.main(["--repo", REPO]), 0)
        self.assertEqual(cov.main(["--repo", REPO, "--toc", os.path.join(self.d, "absent")]), 2)


if __name__ == "__main__":
    unittest.main()
