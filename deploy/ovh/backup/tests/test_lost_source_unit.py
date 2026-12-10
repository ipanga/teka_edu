#!/usr/bin/env python3
"""Offline unit tests for the LOST-SOURCE lane (DR option B) of teka_db_recovery.py. No database, Docker or network.
The end-to-end proof (job, total source loss, restore, security outcome) is integration_lost_source_docker.py."""
import os
import re
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
BK = os.path.dirname(HERE)
sys.path.insert(0, BK)
import teka_db_recovery as b  # noqa: E402

# The V1 part (teka-recovery-reconcile/2) is pinned UNCHANGED since 2c308db; Phase 08.2 (R61) appends the V2 part
# (a no-op on a V1 database) and the whole fenced plan becomes teka-recovery-reconcile/3.
FENCED_PLAN_V1_SHA = "8684b43f3d3fdad050af68ce78cf688f145ae29ed606777e822cf224dfe7387a"
FENCED_PLAN_SHA = "7349cfe414f9a29ee1ffbd2b34869e92bf69e7d445627c727958dd2d415dbdf4"
# teka-recovery-lost-reset/2 (review MINOR-3) = reconcile/3 + the lost-reset/1 fragment, byte-identical to ddd2baf.
LOST_PLAN_SHA = "c382b3d10a74c1721e622af57d2e8d04c44b8202471937c6188af2a71c90bdab"
LOST_RESET_FRAGMENT_SHA = "ba9fe6972868042f0c1384fb051dc7bc17e2c957f7a6534c45f64fbf73a13aea"
H = "ab" * 32


def point(evidence=b.INTERVAL_LOST):
    fence = ({"t_snap_sha256": H, "t_snap_captured_at": "2026-11-20T10:00:00Z"} if evidence == b.INTERVAL_LOST else
             {"t_dump_sha256": H, "t_final_sha256": H, "t_dump_captured_at": "2026-11-20T10:00:00Z", "t_final_captured_at": "2026-11-20T10:01:00Z"})
    return {"schema": b.SCHEMA_POINT, "kind": "recovery_point", "interval_evidence": evidence, "recovery_point_id": "cd" * 16,
            "source": {"database": "teka_production", "system_identifier": "7697312740553973564"},
            "archive": {"format": "custom", "plaintext_sha256": H, "plaintext_bytes": 10, "ciphertext_sha256": H, "ciphertext_bytes": 20,
                        "object_key": "teka_production/snap15/teka_production_20261120T100000Z.dump.zst.age"},
            "fence": fence, "manifest_digest": H, "catalog_digest": H, "globals_digest": H, "journal": "", "release_sha": "a" * 40,
            "issued_at": "2026-11-20T11:00:00Z"}


def snap_record():
    manifest = {"tables": {"public.auth_user": [1, H]}, "sequences": {}}
    sections = {"tables": H}
    return {"schema": b.SCHEMA_SNAPSHOT, "phase": "t_snap", "tool": b.TOOL, "database": "teka_production", "system_identifier": "7697312740553973564",
            "server_version_num": "170011", "captured_at": "2026-11-20T10:00:00Z", "snapshot_bound": True,
            "catalog_sections": sections, "catalog_digest": b.overall_digest(sections), "globals_digest": H, "journal": "",
            "manifest": manifest, "manifest_digest": b.sha256_bytes(b.canonical_json(manifest)), "archive": {"plaintext_sha256": H, "plaintext_bytes": 10}}


class TestPlans(unittest.TestCase):
    def test_fenced_lane_unchanged(self):
        self.assertEqual(b.plan_sha256(), FENCED_PLAN_SHA)
        self.assertEqual(b.plan_sha256(b.PLAN_ID), FENCED_PLAN_SHA)
        self.assertEqual(b.PLAN_SQL[b.PLAN_ID], b.RECONCILE_SQL)
        self.assertEqual(b.sha256_bytes(b.RECONCILE_SQL_V1.encode("utf-8")), FENCED_PLAN_V1_SHA)
        self.assertEqual(b.RECONCILE_SQL, b.RECONCILE_SQL_V1 + b.V2_RECONCILE_SQL)
        self.assertEqual(b.PLAN_ID, "teka-recovery-reconcile/3")
        self.assertEqual(b.TARGET_STATEMENT, "I authorise one adoption of this fenced recovery point into this empty target.")

    def test_lost_plan_is_reconcile_plus_fixed_reset(self):
        self.assertEqual(b.PLAN_ID_LOST, "teka-recovery-lost-reset/2")
        self.assertEqual(b.plan_sha256(b.PLAN_ID_LOST), LOST_PLAN_SHA)
        self.assertEqual(b.PLAN_SQL[b.PLAN_ID_LOST], b.RECONCILE_SQL + b.LOST_RESET_SQL)
        self.assertEqual(b.sha256_bytes(b.LOST_RESET_SQL.encode("utf-8")), LOST_RESET_FRAGMENT_SHA)  # the /1 fragment, unchanged
        self.assertTrue(b.PLAN_SQL[b.PLAN_ID_LOST].startswith(b.RECONCILE_SQL))
        self.assertNotEqual(b.plan_sha256(b.PLAN_ID_LOST), FENCED_PLAN_SHA)
        with self.assertRaises(b.Refused):
            b.plan_sha256("teka-recovery-made-up/1")

    def test_reset_covers_every_stale_security_state_and_keeps_factors(self):
        sql = b.LOST_RESET_SQL
        self.assertIn("SET password = NULL", sql)
        self.assertIn("credential_version = s.credential_version + 1, security_epoch = s.security_epoch + 1", sql)
        self.assertTrue(re.search(r"UPDATE public\.staff_role_grant SET revoked_at = .*? WHERE revoked_at IS NULL;", sql, re.S))
        self.assertIn("SET status = 'removed', ended_at = pg_catalog.now() WHERE role = 'caregiver' AND status = 'active'", sql)
        for forbidden in ("auth_two_factor", "auth_mfa_state", "DELETE", "TRUNCATE", "child_grant", "auth_user"):
            self.assertNotIn(forbidden, sql.split("\n", 1)[1], forbidden)  # factors, A2 bank, rows and adults untouched
        self.assertIsNone(re.search(r"(^|[\s(=,])[:$][A-Za-z_]", sql))  # parameter-free (no psql :var or $n placeholder)

    def test_lane_derives_plan_and_statement(self):
        self.assertEqual(b.lane_of(point()), (b.PLAN_ID_LOST, b.TARGET_STATEMENT_LOST))
        self.assertEqual(b.lane_of(point(b.INTERVAL_FENCED)), (b.PLAN_ID, b.TARGET_STATEMENT))
        with self.assertRaises(b.Refused) as c:
            b.lane_of(dict(point(), interval_evidence="attested_only"))
        self.assertEqual(c.exception.code, "hold_interval_evidence_not_fenced")


class TestRecords(unittest.TestCase):
    def test_points_of_both_lanes_and_crossed_shapes(self):
        b.check_point(point())
        b.check_point(point(b.INTERVAL_FENCED))
        crossed = point()
        crossed["fence"] = point(b.INTERVAL_FENCED)["fence"]
        with self.assertRaises(b.Refused):
            b.check_point(crossed)
        for ev in ("attested_only", "nightly", ""):
            with self.assertRaises(b.Refused) as c:
                b.check_point(dict(point(), interval_evidence=ev))
            self.assertEqual(c.exception.code, "hold_interval_evidence_not_fenced")

    def test_target_record_needs_an_exact_lane_pair(self):
        now = b.parse_utc("2026-11-20T11:00:00Z", "x")
        rec = {"schema": b.SCHEMA_TARGET, "kind": "target_authorization", "operation": "adopt", "recovery_point_sha256": H, "bundle_sha256": H,
               "broker_sha256": H, "plan_sha256": H, "target": {"hostname": "vps-new", "system_identifier": "7000000000000000002",
               "database": "teka_production", "nonce": "ef" * 16}, "issued_at": "2026-11-20T11:00:00Z", "expires_at": "2026-11-20T13:00:00Z"}
        for plan, statement, ok in ((b.PLAN_ID, b.TARGET_STATEMENT, True), (b.PLAN_ID_LOST, b.TARGET_STATEMENT_LOST, True),
                                    (b.PLAN_ID_LOST, b.TARGET_STATEMENT, False), (b.PLAN_ID, b.TARGET_STATEMENT_LOST, False),
                                    (b.PLAN_ID_LOST, "I approve.", False)):
            r = dict(rec, plan_id=plan, statement=statement)
            if ok:
                b.check_target_record(r, now)
            else:
                with self.assertRaises(b.Refused):
                    b.check_target_record(r, now)

    def test_snapshot_record_shape(self):
        b.check_snapshot_record(snap_record())
        for k, v in (("snapshot_bound", False), ("phase", "t_final"), ("schema", b.SCHEMA_FENCE), ("archive", None),
                     ("manifest_digest", H), ("catalog_digest", H), ("database", "footrdc_production")):
            with self.assertRaises(b.Refused, msg=k):
                b.check_snapshot_record(dict(snap_record(), **{k: v}))
        with self.assertRaises(b.Refused):
            b.check_fence(snap_record(), "t_dump")  # a snapshot record never passes as a fence record

    def test_snapshot_import_statement_shape(self):
        w = b.ro_wrap("SELECT 1;", "00000003-0000001B-1")
        lines = w.splitlines()
        self.assertEqual(lines[3], "SET TRANSACTION SNAPSHOT '00000003-0000001B-1';")  # first statement after BEGIN
        self.assertIn("READ ONLY", lines[2])
        self.assertEqual(b.ro_wrap("SELECT 1;"), b.ro_wrap("SELECT 1;", ""))
        for bad in ("x'; DROP TABLE t; --", "1-2-3", "00000003-0000001B-1;"):
            with self.assertRaises(b.Refused):
                b.ro_wrap("SELECT 1;", bad)


class TestCliAndModes(unittest.TestCase):
    def test_new_verbs_require_their_evidence(self):
        self.assertEqual(b.VERBS["write-lost-recovery-point"][1],
                         ("t-snap", "t-snap-sig", "archive", "ciphertext", "release-sha", "declare-source-lost", "out"))
        self.assertIn("t-snap", b.VERBS["build-lost-bundle"][1])
        self.assertNotIn("t-open", b.VERBS["open-check-lost"][1] + b.VERBS["open-check-lost"][2])
        self.assertEqual(b.VERBS["open-check"][1][-2:], ("t-final", "t-final-sig"))  # the fenced gate is unchanged

    def test_production_mode_refuses_test_variables_and_pg_dump_runner_shape(self):
        with self.assertRaises(b.Refused):
            b.Env({"TEKA_DBREC_TEST_PG_DUMP_SOURCE": "docker exec -i teka-dbrec-x pg_dump"})
        e = b.Env({})
        self.assertEqual(e.argv("K", ["runuser", "-u", "postgres", "--", "pg_dump"], tool="pg_dump")[-1], "pg_dump")

    def test_job_script_syntax_and_teka_only_scope(self):
        job = os.path.join(BK, "teka-db-snapshot-job.sh")
        self.assertEqual(subprocess.run(["bash", "-n", job], capture_output=True).returncode, 0)
        text = open(job).read()
        code = "\n".join(l for l in text.splitlines() if not l.lstrip().startswith("#"))
        for forbidden in ("ovh-db-backup", "delete-object", "rm -rf /", "pg_dumpall", "--no-verify", "--only-show-errors"):
            self.assertNotIn(forbidden, code)
        self.assertIn("--object-lock-mode COMPLIANCE", code)
        self.assertTrue(re.search(r"snapshot-identity --out=", code))

    def test_units_reuse_shared_hook_and_avoid_the_nightly_window(self):
        d = os.path.join(BK, "systemd")
        timer = open(os.path.join(d, "teka-db-snapshot.timer")).read()
        self.assertIn("OnCalendar=*:07/15\n", timer)  # :07/:22/:37/:52, never 02:00
        unit = open(os.path.join(d, "teka-db-snapshot.service")).read()
        self.assertNotIn("flock", unit)
        self.assertNotRegex(unit, r"(?m)^User=")  # User=root + NoNewPrivileges + RestrictSUIDSGID breaks runuser
        self.assertIn("ProtectHome=read-only", unit)  # reads the shared /root/.aws profile, writes nothing there
        hb = open(os.path.join(d, "teka-db-snapshot.service.d", "heartbeat.conf")).read()
        self.assertIn("ExecStopPost=-/usr/local/sbin/ovh-heartbeat teka-db-snapshot", hb)


if __name__ == "__main__":
    unittest.main()
