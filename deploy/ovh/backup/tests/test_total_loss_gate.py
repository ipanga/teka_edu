#!/usr/bin/env python3
"""Offline unit tests of total_loss_gate.py + total_loss_witness.py (the lab's independent witness and replica-side
decision logic). Real ssh-keygen and SQLite, no Docker."""
import os
import shutil
import sqlite3
import stat
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import total_loss_gate as g  # noqa: E402
import total_loss_witness as tw  # noqa: E402

SYSID = "7400000000000000001"
ENROL = {"schema": g.SCHEMA_ENROLMENT, "primary_system_identifier": SYSID, "timeline": 1, "start_lsn": "0/2000028",
         "ciphertext_sha256": "a" * 64, "base_tar_sha256": "b" * 64, "manifest_sha256": "c" * 64, "slot": "dr_r1",
         "application_name": "dr_r1", "replica_custodian_pub_sha256": "d" * 64, "issued_at": "2026-11-20T00:00:00Z"}


def keygen(path):
    subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "t", "-f", path], check=True)
    return path


class T(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.kd = tempfile.mkdtemp()
        cls.wkey, cls.okey, cls.xkey = keygen(os.path.join(cls.kd, "w")), keygen(os.path.join(cls.kd, "o")), keygen(os.path.join(cls.kd, "x"))
        pub = lambda k: g.read_bytes(k + ".pub").decode().split()[1]  # noqa: E731
        cls.wsigners = os.path.join(cls.kd, "witness_signers")
        g.write_bytes(cls.wsigners, ('%s namespaces="%s" ssh-ed25519 %s\n' % (g.PRINCIPAL_WITNESS, g.NS_TIP, pub(cls.wkey))).encode())
        cls.osigners = os.path.join(cls.kd, "owner_signers")
        g.write_bytes(cls.osigners, ('%s namespaces="%s,%s" ssh-ed25519 %s\n' % (g.PRINCIPAL_OWNER, g.NS_ENROLMENT, g.NS_EXCLUSION, pub(cls.okey))).encode())

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.kd)

    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.gen = os.path.join(self.d, "gen", "g.json")
        os.makedirs(os.path.dirname(self.gen))
        self.esha = g.sha256_bytes(g.canonical(ENROL))
        self.excl = {"schema": g.SCHEMA_EXCLUSION, "primary_system_identifier": SYSID, "enrolment_sha256": self.esha, "statement": g.EXCLUSION_STATEMENT}
        self.w = tw.Witness.create(os.path.join(self.d, "w.db"), os.path.join(self.d, "tip"), self.wkey, self.esha, SYSID, 1)

    def tearDown(self):
        shutil.rmtree(self.d)

    # -------------------------------------------------------------------------------------------- helpers
    def acked(self, w, n, start=1, kind="ack"):
        for i in range(start, start + n):
            a = "a%02d" % i
            w.append("intent", a, "op%d" % i, publish=False)
            w.append("bound", a, "op%d" % i, xid=str(800 + i), publish=False)
            w.append("applied", a, "op%d" % i, xid=str(800 + i), lsn="0/%X" % (0x3000000 + i * 0x100), reason=kind)

    def assess(self, w=None, tip_dir=None, epoch=1):
        w = w or self.w
        tp, ts = w.tip_paths(tip_dir)
        return g.assess_witness(w.db_path, self.esha, tp, ts, self.wsigners, epoch)

    def facts(self, **kw):
        f = {"network": "none", "system_identifier": SYSID, "in_recovery": True, "timeline": 1, "replay_lsn": "0/4000000",
             "databases": ["postgres", "teka_production"]}
        f.update(kw)
        return f

    def decide(self, applied, reasons, status=None, facts=None, excl="default"):
        st = status if status is not None else {str(e["xid"]): "committed" for e in applied}
        return g.gate(ENROL, self.esha, applied, reasons, facts or self.facts(), st, self.excl if excl == "default" else excl, self.gen)

    # -------------------------------------------------------------------------------------------- journal + tip
    def test_valid_resolved_journal_passes(self):
        self.acked(self.w, 3)
        applied, why = self.assess()
        self.assertEqual((len(applied), why), (3, []))
        self.assertEqual(self.decide(applied, why), ("GATE_PASS", []))

    def test_removed_complete_tail_line_with_consistent_head_hold(self):
        self.acked(self.w, 3)
        self.w.drop_last_event_reheaded()  # a perfectly valid shorter prefix (complete lines, intact chain, head rewritten)
        events, why = g.read_journal(self.w.db_path, self.esha)
        self.assertEqual((len(events), why), (8, ""))
        applied, why = self.assess()
        self.assertIn("witness_tip_mismatch", why)
        self.assertIn("unresolved_intent", why)  # a03 lost its terminal event
        self.assertEqual(self.decide(applied, why)[0], "HOLD")

    def test_removed_tail_without_head_rewrite_hold(self):
        self.acked(self.w, 2)
        con = sqlite3.connect(self.w.db_path)
        con.execute("DELETE FROM event WHERE seq = (SELECT max(seq) FROM event)")
        con.commit()
        con.close()
        self.assertEqual(g.read_journal(self.w.db_path, self.esha), ([], "witness_head_mismatch"))
        self.assertEqual(self.decide(*self.assess())[0], "HOLD")

    def test_rehashed_history_hold(self):
        """Attacker rewrites an event, recomputes every later h/prev and the head: chain valid, tip says otherwise."""
        self.acked(self.w, 2)
        con = sqlite3.connect(self.w.db_path)
        rows = con.execute("SELECT seq, line FROM event ORDER BY seq").fetchall()
        prev, out = self.esha, []
        for seq, line in rows:
            e = g.json.loads(line)
            if seq == 3:
                e["lsn"] = "0/1"
            e["prev"] = prev
            e["h"] = g.event_hash(e)
            prev = e["h"]
            out.append((g.canonical(e).decode(), seq))
        con.executemany("UPDATE event SET line = ? WHERE seq = ?", out)
        con.execute("UPDATE head SET h = ? WHERE id = 1", (prev,))
        con.commit()
        con.close()
        self.assertEqual(len(g.read_journal(self.w.db_path, self.esha)[0]), 6)
        applied, why = self.assess()
        self.assertEqual(why, ["witness_tip_mismatch"])
        self.assertEqual(self.decide(applied, why), ("HOLD", ["witness_tip_mismatch"]))

    def test_edited_line_without_rehash_and_genesis(self):
        self.acked(self.w, 1)
        con = sqlite3.connect(self.w.db_path)
        line = con.execute("SELECT line FROM event WHERE seq = 2").fetchone()[0]
        con.execute("UPDATE event SET line = ? WHERE seq = 2", (line.replace('"801"', '"802"'),))
        con.commit()
        con.close()
        self.assertEqual(g.read_journal(self.w.db_path, self.esha)[1], "witness_chain_broken")
        w2 = tw.Witness.create(os.path.join(self.d, "w2.db"), os.path.join(self.d, "tip2"), self.wkey, "0" * 64, SYSID, 1)
        self.acked(w2, 1)
        self.assertEqual(g.read_journal(w2.db_path, self.esha)[1], "witness_chain_broken")
        self.assertEqual(g.read_journal(os.path.join(self.d, "absent.db"), self.esha)[1], "witness_missing")
        self.assertEqual(g.read_journal(self.w.db_path + "x", self.esha)[1], "witness_missing")
        empty = tw.Witness.create(os.path.join(self.d, "e.db"), os.path.join(self.d, "tipe"), self.wkey, self.esha, SYSID, 1)
        self.assertEqual(g.read_journal(empty.db_path, self.esha)[1], "witness_empty")

    def test_non_canonical_or_malformed_event_hold(self):
        self.acked(self.w, 1)
        con = sqlite3.connect(self.w.db_path)
        line = con.execute("SELECT line FROM event WHERE seq = 1").fetchone()[0]
        con.execute("UPDATE event SET line = ? WHERE seq = 1", (line.replace("{", "{ ", 1),))
        con.commit()
        con.close()
        self.assertEqual(g.read_journal(self.w.db_path, self.esha)[1], "witness_line_shape")
        base = {"at": "2026-11-20T00:00:00Z", "attempt": "a1", "kind": "applied", "lsn": "0/1", "op": "x", "prev": "0" * 64,
                "reason": "ack", "seq": 1, "sysid": SYSID, "timeline": 1, "xid": "5", "h": "0" * 64}
        self.assertTrue(g.event_shape(base))
        for bad in (dict(base, seq=True), dict(base, timeline="1"), dict(base, reason="rollback"), dict(base, kind="aborted"),
                    dict(base, lsn=""), dict(base, extra=1), dict(base, kind="intent"), dict(base, kind="bound", reason="")):
            self.assertFalse(g.event_shape(bad), bad)

    def test_hot_journal_file_hold(self):
        self.acked(self.w, 1)
        g.write_bytes(self.w.db_path + "-journal", b"x")
        self.assertEqual(g.read_journal(self.w.db_path, self.esha), ([], "witness_unfinished_transaction"))

    def test_crash_between_journal_commit_and_tip_publication_hold(self):
        self.acked(self.w, 2)
        self.w.append("intent", "a09", "op9", publish=False)  # committed in the journal, tip never published
        applied, why = self.assess()
        self.assertIn("witness_tip_mismatch", why)
        self.assertEqual(self.decide(applied, why)[0], "HOLD")

    def test_stale_tip_vs_current_journal_hold(self):
        self.acked(self.w, 1)
        stale = os.path.join(self.d, "stale")
        self.w.copy_tip_to(stale)  # validly signed, but older than the current reference
        self.acked(self.w, 1, start=2)
        self.assertEqual(self.assess()[1], [])
        applied, why = self.assess(tip_dir=stale)
        self.assertEqual(why, ["witness_tip_mismatch"])
        self.assertEqual(self.decide(applied, why)[0], "HOLD")

    def test_invalid_tip_signature_missing_tip_and_edited_tip_hold(self):
        self.acked(self.w, 2)
        rec = self.w.tip_record()
        for key in (self.xkey, self.okey):  # an unknown key, and the OWNER key (wrong principal for tips)
            self.w.publish_tip(rec, tip_dir=os.path.join(self.d, "bad"), key=key)
            self.assertIn("tip_signature_invalid", self.assess(tip_dir=os.path.join(self.d, "bad"))[1])
        tp, _ = self.w.tip_paths()
        g.write_bytes(tp, g.canonical(dict(rec, count=1, seq=1)))
        self.assertIn("tip_signature_invalid", self.assess()[1])
        self.assertIn("tip_missing", self.assess(tip_dir=os.path.join(self.d, "nowhere"))[1])
        g.write_bytes(tp, b"not json")
        self.assertIn("tip_shape", self.assess()[1])

    def test_tip_strict_validation_role_epoch_enrolment(self):
        self.acked(self.w, 1)
        rec = self.w.tip_record()
        cases = [(dict(rec, epoch=2), "tip_epoch_unsupported"), (dict(rec, role="writer"), "tip_role_unsupported"),
                 (dict(rec, epoch=True), "tip_shape"), (dict(rec, extra="x"), "tip_shape"), (dict(rec, count=2), "tip_shape"),
                 (dict(rec, issued_at="yesterday"), "tip_shape"), (dict(rec, h="Z" * 64), "tip_shape"), (dict(rec, count="3"), "tip_shape"),
                 (dict(rec, enrolment_sha256="e" * 64), "tip_other_enrolment")]
        for i, (bad, code) in enumerate(cases):
            d = os.path.join(self.d, "t%d" % i)
            self.w.publish_tip(bad, tip_dir=d)  # validly signed by the witness key
            applied, why = self.assess(tip_dir=d)
            self.assertIn(code, why, bad)
            self.assertEqual(self.decide(applied, why)[0], "HOLD")
        self.assertIn("tip_epoch_unsupported", self.assess(epoch=2)[1])

    # -------------------------------------------------------------------------------------------- attempts
    def test_unknown_unfinished_intent_hold(self):
        self.acked(self.w, 2)
        self.w.append("intent", "a09", "password_p1_x")  # dispatcher died before any xid was bound
        applied, why = self.assess()
        self.assertEqual(why, ["unresolved_intent", "unresolved_intent_without_xid"])
        self.assertEqual(len(applied), 2)
        v, why = self.decide(applied, why)
        self.assertEqual(v, "HOLD")
        self.assertFalse(os.path.lexists(self.gen))

    def test_uncertain_attempt_applied_on_candidate_later_still_hold_then_resolved_pass(self):
        """A cancelled synchronous wait: COMMIT reached the standby later. The candidate says committed, the
        journal has no terminal disposition -> HOLD. Only a witness-verified `resolved` disposition clears it."""
        self.acked(self.w, 1)
        self.w.append("intent", "a02", "password_p1_cancel")
        self.w.append("bound", "a02", "password_p1_cancel", xid="900")
        self.w.append("uncertain", "a02", "password_p1_cancel", xid="900", reason="commit_warning")
        applied, why = self.assess()
        self.assertEqual(why, ["unresolved_intent"])
        st = {"801": "committed", "900": "committed"}
        self.assertEqual(self.decide(applied, why, status=st), ("HOLD", ["unresolved_intent"]))
        self.w.append("applied", "a02", "password_p1_cancel", xid="900", lsn="0/3000400", reason="resolved")
        applied, why = self.assess()
        self.assertEqual((why, len(applied)), ([], 2))
        self.assertEqual(self.decide(applied, why, status=st), ("GATE_PASS", []))
        self.assertIn("acknowledged_xact_not_committed", self.decide(applied, why, status={"801": "committed", "900": "in progress"})[1])

    def test_attempt_order_violations_hold(self):
        cases = [
            [("applied", "a1", "x", "5", "0/1", "ack")],                                   # terminal without intent
            [("intent", "a1", "x", "", "", ""), ("applied", "a1", "x", "5", "0/1", "ack")],  # terminal without bound xid
            [("intent", "a1", "x", "", "", ""), ("intent", "a1", "x", "", "", "")],          # duplicate intent
            [("intent", "a1", "x", "", "", ""), ("bound", "a1", "x", "5", "", ""), ("bound", "a1", "x", "6", "", "")],
            [("intent", "a1", "x", "", "", ""), ("bound", "a1", "x", "5", "", ""), ("applied", "a1", "x", "6", "0/1", "ack")],
            [("intent", "a1", "x", "", "", ""), ("bound", "a1", "y", "5", "", "")],          # op changed
            [("intent", "a1", "x", "", "", ""), ("bound", "a1", "x", "5", "", ""), ("applied", "a1", "x", "5", "0/1", "ack"),
             ("uncertain", "a1", "x", "5", "", "late")],                                    # event after terminal
        ]
        for i, evs in enumerate(cases):
            w = tw.Witness.create(os.path.join(self.d, "o%d.db" % i), os.path.join(self.d, "ot%d" % i), self.wkey, self.esha, SYSID, 1)
            for k, a, op, xid, lsn, reason in evs:
                w.append(k, a, op, xid=xid, lsn=lsn, reason=reason)
            applied, why = self.assess(w)
            self.assertIn("witness_attempt_order", why, evs)
            self.assertEqual(self.decide(applied, why)[0], "HOLD")

    def test_other_cluster_events_hold(self):
        w = tw.Witness.create(os.path.join(self.d, "c.db"), os.path.join(self.d, "ct"), self.wkey, self.esha, "7400000000000000009", 1)
        self.acked(w, 1)
        applied, why = self.assess(w)
        self.assertIn("witness_other_cluster_or_timeline", self.decide(applied, why)[1])

    # -------------------------------------------------------------------------------------------- candidate facts
    def test_gate_each_candidate_hold(self):
        self.acked(self.w, 3)
        applied, wr = self.assess()
        cases = [
            (dict(network="teka-net"), "candidate_not_isolated"),
            (dict(system_identifier="7400000000000000002"), "wrong_cluster"),
            (dict(in_recovery=False), "candidate_not_in_recovery"),
            (dict(timeline=2), "wrong_timeline"),
            (dict(replay_lsn="0/3000200"), "replay_below_high_water"),
            (dict(replay_lsn=""), "replay_below_high_water"),
            (dict(databases=["postgres", "sister", "teka_production"]), "sibling_database_present"),
            (dict(in_recovery="true"), "candidate_facts_malformed"),
            (dict(timeline="1"), "candidate_facts_malformed"),
        ]
        for kw, code in cases:
            v, why = self.decide(applied, wr, facts=self.facts(**kw))
            self.assertEqual(v, "HOLD", kw)
            self.assertIn(code, why, kw)
        self.assertIn("acknowledged_xact_not_committed", self.decide(applied, wr, status={str(applied[0]["xid"]): "aborted"})[1])
        self.assertIn("witness_missing_or_invalid", self.decide([], [])[1])
        self.assertEqual(self.decide(applied, wr, excl=None)[1], ["old_primary_exclusion_missing"])
        for bad in (dict(self.excl, statement="ok"), dict(self.excl, primary_system_identifier="1234567"), dict(self.excl, enrolment_sha256="e" * 64),
                    dict(self.excl, extra=1)):
            self.assertEqual(self.decide(applied, wr, excl=bad)[1], ["old_primary_exclusion_invalid"])

    # -------------------------------------------------------------------------------------------- generation marker
    def gen_record(self):
        return {"enrolment_sha256": self.esha, "candidate": "isolated-standby", "replay_lsn": "0/4000000", "witness_high_water": "0/3000300",
                "witness_count": 3, "tip_h": "f" * 64, "consumed_at": "2026-11-20T00:00:00Z"}

    def test_generation_lock_recheck_fsync_dir_and_write_once(self):
        self.acked(self.w, 1)
        applied, wr = self.assess()
        recheck = lambda: self.decide(applied, wr)  # noqa: E731
        synced = []
        real = os.fsync

        def spy(fd):
            synced.append(stat.S_ISDIR(os.fstat(fd).st_mode))
            return real(fd)
        g.os.fsync = spy
        try:
            g.consume_generation(self.gen, self.gen_record(), recheck)
        finally:
            g.os.fsync = real
        self.assertEqual(synced, [False, True])  # the marker file, THEN its containing directory
        self.assertEqual(oct(os.stat(self.gen).st_mode & 0o777), "0o600")
        with self.assertRaises(FileExistsError):
            g.consume_generation(self.gen, self.gen_record(), recheck)
        self.assertEqual(self.decide(applied, wr)[1], ["generation_already_consumed"])

    def test_generation_refused_on_hold_recheck_and_bad_record(self):
        hold = lambda: ("HOLD", ["unresolved_intent"])  # noqa: E731
        with self.assertRaises(g.GateHold):
            g.consume_generation(self.gen, self.gen_record(), hold)
        self.assertFalse(os.path.lexists(self.gen))
        for bad in (dict(self.gen_record(), witness_count=True), dict(self.gen_record(), extra=1), dict(self.gen_record(), replay_lsn="x")):
            with self.assertRaises(ValueError):
                g.consume_generation(self.gen, bad, lambda: ("GATE_PASS", []))
        self.assertFalse(os.path.lexists(self.gen))

    def test_generation_lock_is_exclusive(self):
        import fcntl
        lock = os.open(os.path.join(os.path.dirname(self.gen), ".generation.lock"), os.O_RDWR | os.O_CREAT, 0o600)
        try:
            fcntl.flock(lock, fcntl.LOCK_EX)
            pid = os.fork()
            if pid == 0:  # the child must block on the lock: prove it cannot get it non-blocking
                fd = os.open(os.path.join(os.path.dirname(self.gen), ".generation.lock"), os.O_RDWR)
                try:
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    os._exit(1)
                except OSError:
                    os._exit(0)
            _, status = os.waitpid(pid, 0)
            self.assertEqual(os.waitstatus_to_exitcode(status), 0)
        finally:
            os.close(lock)

    # -------------------------------------------------------------------------------------------- records
    def test_enrolment_shape(self):
        self.assertEqual(g.check_enrolment(ENROL), [])
        self.assertEqual(g.check_enrolment(dict(ENROL, extra=1)), ["enrolment_shape"])
        self.assertEqual(g.check_enrolment(dict(ENROL, start_lsn="nope")), ["enrolment_shape"])
        self.assertEqual(g.check_enrolment(dict(ENROL, timeline=0)), ["enrolment_shape"])
        self.assertEqual(g.check_enrolment(dict(ENROL, timeline=True)), ["enrolment_shape"])

    def test_signed_records_namespace_and_key(self):
        rec = os.path.join(self.d, "e.json")

        def signed(k, ns):
            g.write_bytes(rec, g.canonical(ENROL))
            if os.path.exists(rec + ".sig"):
                os.unlink(rec + ".sig")
            subprocess.run(["ssh-keygen", "-q", "-Y", "sign", "-f", k, "-n", ns, rec], check=True)
        signed(self.okey, g.NS_ENROLMENT)
        r, sha, why = g.load_signed(rec, rec + ".sig", self.osigners, g.NS_ENROLMENT)
        self.assertEqual((why, sha), ("", self.esha))
        self.assertEqual(g.load_signed(rec, rec + ".sig", self.osigners, g.NS_EXCLUSION)[2], "signature_invalid")
        self.assertEqual(g.load_signed(rec, rec + ".sig", self.osigners, g.NS_ENROLMENT, g.PRINCIPAL_WITNESS)[2], "signature_invalid")
        signed(self.xkey, g.NS_ENROLMENT)
        self.assertEqual(g.load_signed(rec, rec + ".sig", self.osigners, g.NS_ENROLMENT)[2], "signature_invalid")
        signed(self.okey, g.NS_ENROLMENT)
        g.write_bytes(rec, g.canonical(ENROL) + b" ")
        self.assertEqual(g.load_signed(rec, rec + ".sig", self.osigners, g.NS_ENROLMENT)[2], "record_not_canonical")


if __name__ == "__main__":
    unittest.main(verbosity=1)
