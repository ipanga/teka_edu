#!/usr/bin/env python3
"""Tests of scripts/v2/release-candidate/reconcile_candidate.py (stdlib only; python3 -I; fictional fixtures only)."""
import hashlib
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = importlib.util.spec_from_file_location("reconcile_candidate", os.path.join(os.path.dirname(HERE), "reconcile_candidate.py"))
RC = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RC)


def read(path, mode="r"):
    with open(path, mode) as handle:
        return handle.read()


def h(tag):
    return hashlib.sha256(tag.encode()).hexdigest()


def lesson(date, grade, refs, base="include_pending_human_gate", blockers=(), reason=""):
    return {"date": date, "grade": grade, "lessonKey": "pilot.t.%s-%s" % (date, grade), "edition": {"versionNo": 1},
            "media": [{"id": r, "version": 1, "sha256": h(r), "kind": "audio"} for r in refs]
                     + [{"id": "IMG-" + date, "version": 1, "sha256": h("img" + date), "kind": "illustration"}],
            "blockers": list(blockers), "proposedDisposition": base, "dispositionReason": reason}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="teka-rc-test-")
        self.n = 0

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def file(self, doc):
        self.n += 1
        path = os.path.join(self.tmp, "in-%d.json" % self.n)
        with open(path, "w") as handle:
            json.dump(doc, handle)
        return path

    def lessons(self, rows):
        return self.file({"header": {"schema": RC.LESSONS_SCHEMA}, "lessons": rows})

    def results(self, items):
        return self.file({"schema": RC.RESULTS_SCHEMA, "items": items})

    def listening(self, rows, role="owner"):
        return self.file({"schema": RC.LISTENING_SCHEMA, "role": role, "exportedAt": "2026-12-10T00:00:00Z",
                          "files": rows})

    def run_tool(self, lessons, audio=(), listening=(), decisions=(), out="out"):
        argv = ["--lessons", lessons, "--generated-at", "2026-12-10", "--out", os.path.join(self.tmp, out + ".json"),
                "--out-md", os.path.join(self.tmp, out + ".md")]
        for a in audio:
            argv += ["--audio-status", a]
        for li in listening:
            argv += ["--listening", li]
        for d in decisions:
            argv += ["--decisions", d]
        code = RC.main(argv)
        if code != 0:
            return code, None
        with open(os.path.join(self.tmp, out + ".json")) as handle:
            return code, json.load(handle)

    def row(self, doc, date):
        return next(r for r in doc["lessons"] if r["date"] == date)


class RuleTest(Base):
    def test_rules_end_to_end(self):
        L = self.lessons([
            lesson("2026-09-01", "PS", ["A@x"]),                       # plain include (R8)
            lesson("2026-09-02", "PS", ["B@x"]),                       # human refused, no candidate -> exclude (R1/R4)
            lesson("2026-09-03", "PS", ["C@x"]),                       # human refused, correction accepted -> replace ready (R5)
            lesson("2026-09-04", "PS", ["D@x"]),                       # AUTO_FAIL unlistened -> exclude (R2/R4)
            lesson("2026-09-05", "PS", ["E@x"]),                       # AUTO_FAIL + human accept -> include (R3)
            lesson("2026-09-07", "PS", ["F@x"]),                       # regenerate + candidate not yet accepted -> replace not ready
            lesson("2026-09-08", "PS", ["G@x"]),                       # conflicting human decisions -> unresolved
            lesson("2026-09-09", "PS", ["H@x"], base="exclude",
                   blockers=[{"type": "missing_asset", "scope": "lesson", "ref": "REQ-X"}]),  # R6 exclude
            lesson("2026-09-10", "PS", ["I@x"], base="replace",
                   blockers=[{"type": "media_rights", "scope": "lesson", "ref": "REQ-ANIMAL"}]),  # floor replace
            lesson("2026-09-11", "PS", ["J@x"], base="replace",
                   blockers=[{"type": "content_defect", "scope": "lesson", "ref": "A6"}]),  # content defect + AUTO_FAIL
        ])
        A = self.results([
            {"id": "A@x@1", "sha256": h("A@x"), "status": "AUTO_PASS", "corrected": []},
            {"id": "D@x@1", "sha256": h("D@x"), "status": "AUTO_FAIL", "corrected": []},
            {"id": "E@x@1", "sha256": h("E@x"), "status": "AUTO_FAIL", "corrected": []},
            {"id": "J@x@1", "sha256": h("J@x"), "status": "AUTO_FAIL", "corrected": []},
        ])
        H = self.listening([
            {"itemId": "B@x@1", "sha256": h("B@x"), "where": "B@x@1:original", "decision": "refuser"},
            {"itemId": "C@x@1", "sha256": h("C@x"), "where": "C@x@1:original", "decision": "a_regenerer"},
            {"itemId": "C@x@1", "sha256": h("C@x#1"), "where": "C@x@1:corrige#1", "decision": "accepter"},
            {"itemId": "E@x@1", "sha256": h("E@x"), "where": "E@x@1:original", "decision": "accepter"},
            {"itemId": "F@x@1", "sha256": h("F@x"), "where": "F@x@1:original", "decision": "a_regenerer"},
            {"itemId": "F@x@1", "sha256": h("F@x#1"), "where": "F@x@1:corrige#1", "decision": None},
            {"itemId": "G@x@1", "sha256": h("G@x"), "where": "G@x@1:original", "decision": "accepter"},
            {"itemId": "G2@x@1", "sha256": h("G@x"), "where": "G2@x@1:original", "decision": "refuser"},
        ])
        code, doc = self.run_tool(L, [A], [H])
        self.assertEqual(code, 0)
        want = {"2026-09-01": ("include", None), "2026-09-02": ("exclude", None), "2026-09-03": ("replace", True),
                "2026-09-04": ("exclude", None), "2026-09-05": ("include", None), "2026-09-07": ("replace", False),
                "2026-09-08": ("exclude", None), "2026-09-09": ("exclude", None), "2026-09-10": ("replace", False),
                "2026-09-11": ("replace", False)}
        for date, (disp, ready) in want.items():
            with self.subTest(date):
                r = self.row(doc, date)
                self.assertEqual((r["disposition"], r["ready"]), (disp, ready), r["reasons"])
        self.assertEqual(doc["counts"]["candidateSet"], 3)  # 09-01, 09-03 (replace ready), 09-05
        self.assertIn("unresolved_recording_candidate_edition_unverified",
                      [x["code"] for x in self.row(doc, "2026-09-11")["reasons"]])
        self.assertIn("baseline_floor_replace", [x["code"] for x in self.row(doc, "2026-09-10")["reasons"]])
        md = read(os.path.join(self.tmp, "out.md"))
        self.assertIn("PROPOSAL", md)
        self.assertIn("Candidate set (include + replace ready): 3 of 10", md)

    def test_auto_pass_is_never_a_human_acceptance(self):
        L = self.lessons([lesson("2026-09-01", "PS", ["A@x"])])
        code, doc = self.run_tool(L, [self.results([{"id": "A@x@1", "sha256": h("A@x"), "status": "AUTO_PASS"}])])
        r = self.row(doc, "2026-09-01")
        self.assertEqual(r["audioCounts"], {"pending_listening": 1})
        self.assertEqual(r["reasons"][-1]["code"], "pending_global_gates")

    def test_human_decisions_on_lessons(self):
        L = self.lessons([lesson("2026-09-01", "PS", ["A@x"]), lesson("2026-09-02", "PS", ["B@x"]),
                          lesson("2026-09-03", "PS", ["C@x"])])
        H = self.listening([{"itemId": "B@x@1", "sha256": h("B@x"), "where": "B@x@1:original", "decision": "refuser"}])
        D = self.file({"schema": RC.DECISIONS_SCHEMA, "decidedBy": {"role": "owner"}, "decisions": [
            {"date": "2026-09-01", "grade": "PS", "decision": "exclude", "reason": "owner: calendar gap accepted"},
            {"date": "2026-09-02", "grade": "PS", "decision": "include", "reason": "owner wants it"},
            {"date": "2026-09-03", "grade": "PS", "decision": "include", "reason": "fine"}]})
        code, doc = self.run_tool(L, [], [H], [D])
        self.assertEqual(self.row(doc, "2026-09-01")["disposition"], "exclude")
        blocked = self.row(doc, "2026-09-02")
        self.assertEqual(blocked["disposition"], "exclude")  # an unresolved defective recording is never included
        self.assertIn("human_decision_blocked", [x["code"] for x in blocked["reasons"]])
        self.assertIn("human_include", [x["code"] for x in self.row(doc, "2026-09-03")["reasons"]])

    def test_generic_status_schema_links_a_replacement(self):
        L = self.lessons([lesson("2026-09-01", "PS", ["A@x"])])
        S = self.file({"schema": RC.GENERIC_STATUS_SCHEMA, "files": [
            {"sha256": h("A@x"), "ref": "A@x@1", "status": "AUTO_FAIL"},
            {"sha256": h("A@x#2"), "ref": "A@x@1", "newRef": "A@x@2", "status": "AUTO_PASS", "replacesSha256": h("A@x")}]})
        code, doc = self.run_tool(L, [S])
        r = self.row(doc, "2026-09-01")
        self.assertEqual((r["disposition"], r["ready"]), ("replace", False))  # candidate exists, nobody accepted it
        H = self.listening([{"itemId": "A@x@1", "sha256": h("A@x#2"), "where": "A@x@1:corrige#1", "decision": "accepter"}])
        code, doc = self.run_tool(L, [S], [H], out="out2")
        r = self.row(doc, "2026-09-01")
        self.assertEqual((r["disposition"], r["ready"]), ("replace", True))

    def test_most_cautious_status_wins_in_any_order(self):
        L = self.lessons([lesson("2026-09-01", "PS", ["A@x"]), lesson("2026-09-02", "PS", ["B@x"]), lesson("2026-09-03", "PS", ["C@x"])])
        first = self.results([{"id": "A@x@1", "sha256": h("A@x"), "status": "AUTO_FAIL"},
                              {"id": "B@x@1", "sha256": h("B@x"), "status": "AUTO_FAIL"},
                              {"id": "B2@x@1", "sha256": h("B@x"), "status": "AUTO_PASS"},
                              {"id": "C@x@1", "sha256": h("C@x"), "status": "AUTO_PASS"}])
        later = self.results([{"id": "A@x@1", "sha256": h("A@x"), "status": "HUMAN_REVIEW_REQUIRED"},
                              {"id": "C@x@1", "sha256": h("C@x"), "status": "HUMAN_REVIEW_REQUIRED"}])
        docs = []
        for n, order in enumerate(([first, later], [later, first])):
            code, doc = self.run_tool(L, order, out="o%d" % n)
            self.assertEqual(code, 0)
            self.assertEqual(self.row(doc, "2026-09-01")["disposition"], "exclude")  # AUTO_FAIL survives a newer HRR
            self.assertEqual(self.row(doc, "2026-09-02")["disposition"], "exclude")
            self.assertEqual(self.row(doc, "2026-09-03")["audioNeedingAttention"], [])
            self.assertEqual(self.row(doc, "2026-09-03")["disposition"], "include")
            docs.append(doc)
        for doc in docs:
            self.assertEqual(sorted(d["kept"]["status"] for d in doc["automatedStatusDisagreements"]),
                             ["AUTO_FAIL", "AUTO_FAIL", "HUMAN_REVIEW_REQUIRED"])
        strip = lambda d: [dict(r, reasons=r["reasons"]) for r in d["lessons"]]  # noqa: E731
        self.assertEqual(strip(docs[0]), strip(docs[1]))


class RefusalTest(Base):
    def test_refusals(self):
        L = self.lessons([lesson("2026-09-01", "PS", ["A@x"])])
        bad_role = self.listening([], role="agent")
        unknown = self.file({"schema": "something-else/1", "items": []})
        bad_decision = self.listening([{"itemId": "A@x@1", "sha256": h("A@x"), "where": "x:original", "decision": "ok"}])
        agent_lessons = self.file({"schema": RC.DECISIONS_SCHEMA, "decidedBy": {"role": "claude"}, "decisions": []})
        no_reason = self.file({"schema": RC.DECISIONS_SCHEMA, "decidedBy": {"role": "owner"},
                               "decisions": [{"date": "2026-09-01", "grade": "PS", "decision": "exclude", "reason": " "}]})
        for label, kw in (("listening without a human role", {"listening": [bad_role]}),
                          ("unknown audio schema", {"audio": [unknown]}),
                          ("unknown human decision", {"listening": [bad_decision]}),
                          ("lesson decisions by an agent", {"decisions": [agent_lessons]}),
                          ("lesson decision without a reason", {"decisions": [no_reason]})):
            with self.subTest(label):
                code, _doc = self.run_tool(L, out=label.replace(" ", "-"), **kw)
                self.assertEqual(code, 2)
        self.assertEqual(self.run_tool(L, out="once")[0], 0)
        self.assertEqual(self.run_tool(L, out="once")[0], 2)  # never overwrites
        self.assertEqual(self.run_tool(self.file({"header": {"schema": "x"}, "lessons": []}), out="badl")[0], 2)

    def test_deterministic(self):
        L = self.lessons([lesson("2026-09-02", "MS", ["B@x"]), lesson("2026-09-01", "PS", ["A@x"])])
        self.run_tool(L, out="a")
        self.run_tool(L, out="b")
        a = read(os.path.join(self.tmp, "a.json"), "rb")
        b = read(os.path.join(self.tmp, "b.json"), "rb")
        self.assertEqual(a, b)


if __name__ == "__main__":
    unittest.main(verbosity=1)
