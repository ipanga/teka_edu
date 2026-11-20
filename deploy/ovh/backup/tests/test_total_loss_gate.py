#!/usr/bin/env python3
"""Offline unit tests of total_loss_gate.py (the lab's replica-side decision logic). Real ssh-keygen, no Docker."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import total_loss_gate as g  # noqa: E402

SYSID = "7400000000000000001"
ENROL = {"schema": g.SCHEMA_ENROLMENT, "primary_system_identifier": SYSID, "timeline": 1, "start_lsn": "0/2000028",
         "ciphertext_sha256": "a" * 64, "base_tar_sha256": "b" * 64, "manifest_sha256": "c" * 64, "slot": "dr_r1",
         "application_name": "dr_r1", "replica_custodian_pub_sha256": "d" * 64, "issued_at": "2026-11-20T00:00:00Z"}


def chain(genesis, n, sysid=SYSID, timeline=1):
    out, prev = [], genesis
    for i in range(1, n + 1):
        body = {"at": "2026-11-20T00:00:0%dZ" % i, "lsn": "0/%X" % (0x3000000 + i * 0x100), "op": "op%d" % i, "prev": prev, "seq": i,
                "sysid": sysid, "timeline": timeline, "xid": str(800 + i)}
        e = dict(body, h=g.sha256_bytes(g.canonical(body)))
        out.append(g.canonical(e))
        prev = e["h"]
    return out


class T(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.gen = os.path.join(self.d, "gen.json")
        self.esha = g.sha256_bytes(g.canonical(ENROL))
        self.excl = {"schema": g.SCHEMA_EXCLUSION, "primary_system_identifier": SYSID, "enrolment_sha256": self.esha, "statement": g.EXCLUSION_STATEMENT}

    def tearDown(self):
        shutil.rmtree(self.d)

    def w(self, lines, name="w.jsonl"):
        p = os.path.join(self.d, name)
        g.write_bytes(p, b"".join(l + b"\n" for l in lines))
        return p

    def facts(self, **kw):
        f = {"network": "none", "system_identifier": SYSID, "in_recovery": True, "timeline": 1, "replay_lsn": "0/4000000",
             "databases": ["postgres", "teka_production"]}
        f.update(kw)
        return f

    def ok_status(self, entries):
        return {e["xid"]: "committed" for e in entries}

    def test_chain_valid_and_bound_to_genesis(self):
        entries, why = g.verify_witness(self.w(chain(self.esha, 3)), self.esha)
        self.assertEqual((len(entries), why), (3, ""))
        self.assertEqual(g.verify_witness(self.w(chain("0" * 64, 3)), self.esha), ([], "witness_chain_broken"))

    def test_chain_tamper_gap_reorder_truncated_missing_empty(self):
        lines = chain(self.esha, 3)
        self.assertEqual(g.verify_witness(self.w([lines[0], lines[2]]), self.esha)[1], "witness_chain_broken")
        self.assertEqual(g.verify_witness(self.w([lines[1], lines[0], lines[2]]), self.esha)[1], "witness_chain_broken")
        self.assertEqual(g.verify_witness(self.w([lines[0], lines[1].replace(b'"op2"', b'"opX"'), lines[2]]), self.esha)[1], "witness_chain_broken")
        p = os.path.join(self.d, "t.jsonl")
        g.write_bytes(p, lines[0] + b"\n" + lines[1][:20])
        self.assertEqual(g.verify_witness(p, self.esha)[1], "witness_truncated_line")
        self.assertEqual(g.verify_witness(os.path.join(self.d, "absent"), self.esha)[1], "witness_missing")
        self.assertEqual(g.verify_witness(self.w([]), self.esha)[1], "witness_empty")
        self.assertEqual(g.verify_witness(self.w([lines[0].replace(b"{", b"{ ", 1)]), self.esha)[1], "witness_line_shape")

    def test_gate_pass_and_each_hold(self):
        entries, _ = g.verify_witness(self.w(chain(self.esha, 3)), self.esha)
        st = self.ok_status(entries)
        self.assertEqual(g.gate(ENROL, self.esha, entries, self.facts(), st, self.excl, self.gen), ("GATE_PASS", []))
        cases = [
            (dict(network="teka-net"), "candidate_not_isolated"),
            (dict(system_identifier="7400000000000000002"), "wrong_cluster"),
            (dict(in_recovery=False), "candidate_not_in_recovery"),
            (dict(timeline=2), "wrong_timeline"),
            (dict(replay_lsn="0/3000200"), "replay_below_high_water"),
            (dict(replay_lsn=""), "replay_below_high_water"),
            (dict(databases=["postgres", "sister", "teka_production"]), "sibling_database_present"),
        ]
        for kw, code in cases:
            v, why = g.gate(ENROL, self.esha, entries, self.facts(**kw), st, self.excl, self.gen)
            self.assertEqual(v, "HOLD", kw)
            self.assertIn(code, why, kw)
        st2 = dict(st, **{entries[1]["xid"]: "aborted"})
        self.assertIn("acknowledged_xact_not_committed", g.gate(ENROL, self.esha, entries, self.facts(), st2, self.excl, self.gen)[1])
        self.assertIn("witness_missing_or_invalid", g.gate(ENROL, self.esha, [], self.facts(), {}, self.excl, self.gen)[1])
        other, _ = g.verify_witness(self.w(chain(self.esha, 2, sysid="7400000000000000009"), "o.jsonl"), self.esha)
        self.assertIn("witness_other_cluster_or_timeline", g.gate(ENROL, self.esha, other, self.facts(), self.ok_status(other), self.excl, self.gen)[1])
        self.assertEqual(g.gate(ENROL, self.esha, entries, self.facts(), st, None, self.gen)[1], ["old_primary_exclusion_missing"])
        for bad in (dict(self.excl, statement="ok"), dict(self.excl, primary_system_identifier="1234567"), dict(self.excl, enrolment_sha256="e" * 64)):
            self.assertEqual(g.gate(ENROL, self.esha, entries, self.facts(), st, bad, self.gen)[1], ["old_primary_exclusion_invalid"])

    def test_generation_write_once(self):
        g.consume_generation(self.gen, {"enrolment_sha256": self.esha})
        with self.assertRaises(FileExistsError):
            g.consume_generation(self.gen, {"enrolment_sha256": self.esha})
        entries, _ = g.verify_witness(self.w(chain(self.esha, 1)), self.esha)
        self.assertEqual(g.gate(ENROL, self.esha, entries, self.facts(), self.ok_status(entries), self.excl, self.gen)[1], ["generation_already_consumed"])

    def test_enrolment_shape(self):
        self.assertEqual(g.check_enrolment(ENROL), [])
        self.assertEqual(g.check_enrolment(dict(ENROL, extra=1)), ["enrolment_shape"])
        self.assertEqual(g.check_enrolment(dict(ENROL, start_lsn="nope")), ["enrolment_shape"])
        self.assertEqual(g.check_enrolment(dict(ENROL, timeline=0)), ["enrolment_shape"])

    def test_signed_records_namespace_and_key(self):
        key, other = os.path.join(self.d, "k"), os.path.join(self.d, "o")
        for k in (key, other):
            subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "t", "-f", k], check=True)
        signers = os.path.join(self.d, "allowed")
        g.write_bytes(signers, ('%s namespaces="%s,%s" ssh-ed25519 %s\n' % (g.PRINCIPAL_OWNER, g.NS_ENROLMENT, g.NS_EXCLUSION,
                                                                           g.read_bytes(key + ".pub").decode().split()[1])).encode())
        rec = os.path.join(self.d, "e.json")

        def signed(k, ns):
            g.write_bytes(rec, g.canonical(ENROL))
            if os.path.exists(rec + ".sig"):
                os.unlink(rec + ".sig")
            subprocess.run(["ssh-keygen", "-q", "-Y", "sign", "-f", k, "-n", ns, rec], check=True)
        signed(key, g.NS_ENROLMENT)
        r, sha, why = g.load_signed(rec, rec + ".sig", signers, g.NS_ENROLMENT)
        self.assertEqual((why, sha), ("", self.esha))
        self.assertEqual(g.load_signed(rec, rec + ".sig", signers, g.NS_EXCLUSION)[2], "signature_invalid")
        signed(other, g.NS_ENROLMENT)
        self.assertEqual(g.load_signed(rec, rec + ".sig", signers, g.NS_ENROLMENT)[2], "signature_invalid")
        signed(key, g.NS_ENROLMENT)
        g.write_bytes(rec, g.canonical(ENROL) + b" ")
        self.assertEqual(g.load_signed(rec, rec + ".sig", signers, g.NS_ENROLMENT)[2], "record_not_canonical")


if __name__ == "__main__":
    unittest.main(verbosity=1)
