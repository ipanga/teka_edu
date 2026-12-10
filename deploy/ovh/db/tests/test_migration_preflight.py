"""Unit tests (no database): teka_v2_migration_preflight.py journal reading, V1-touch scan, judgement and compare."""
import argparse
import importlib.util
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("pf", os.path.join(HERE, "..", "teka_v2_migration_preflight.py"))
pf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pf)
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))


def opts(**kw):
    return argparse.Namespace(**dict({"expect_applied": None, "expect_final_tag": None, "expect_purpose": None, "allow_empty": False}, **kw))


def state(n, tree, **kw):
    s = {"journal": [{"hash": c["hash"], "when": c["when"]} for c in tree[:n]], "purposeClass": "canonical_production",
         "locks": {"ungranted": 0, "idleInTransaction": 0, "preparedXacts": 0, "longestXactSeconds": 0, "otherSessions": 3}}
    s.update(kw)
    return s


class PreflightTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tree = pf.chain(REPO)

    def test_chain_is_the_journal_in_order(self):
        tags = [c["tag"] for c in self.tree]
        self.assertEqual(tags[23], "0023_production_purpose")
        self.assertEqual(tags, sorted(tags))
        self.assertTrue(all(len(c["hash"]) == 64 for c in self.tree))

    def test_production_upgrade_shape(self):
        r = pf.judge(state(24, self.tree), self.tree, opts(expect_applied="0023_production_purpose", expect_final_tag=self.tree[-1]["tag"],
                                                          expect_purpose="canonical_production"))
        self.assertEqual(r["blockers"], [])
        self.assertEqual(r["pending"], [c["tag"] for c in self.tree[24:]])
        self.assertTrue(any(w.startswith("other_sessions") for w in r["warnings"]))

    def test_blockers(self):
        t = self.tree
        bad = state(24, t)
        bad["journal"][3] = dict(bad["journal"][3], hash="0" * 64)
        self.assertIn("applied_migration_changed:" + t[3]["tag"], pf.judge(bad, t, opts())["blockers"])
        self.assertIn("database_ahead_of_tree", pf.judge(state(len(t), t), t[:-1], opts())["blockers"])
        self.assertTrue(pf.judge(state(24, t), t, opts(expect_applied="0031_v2_not_assessed"))["blockers"])
        self.assertTrue(pf.judge(state(24, t), t, opts(expect_final_tag="0030_v2_superadmin_console"))["blockers"])
        self.assertTrue(pf.judge(state(24, t, purposeClass="closed"), t, opts(expect_purpose="canonical_production"))["blockers"])
        for k in ("ungranted", "idleInTransaction", "preparedXacts"):
            s = state(24, t)
            s["locks"][k] = 1
            self.assertTrue(pf.judge(s, t, opts())["blockers"], k)

    def test_empty_journal_and_same_file_compare(self):
        self.assertIn("target_has_no_migration_journal", pf.judge(state(0, self.tree), self.tree, opts())["blockers"])
        self.assertNotIn("target_has_no_migration_journal", pf.judge(state(0, self.tree), self.tree, opts(allow_empty=True))["blockers"])
        s = {"journal": [], "schemas": [], "database": "x", "capturedAt": "2026-01-01T00:00:00Z",
             "v1": {"schemaDigest": "d", "functions": {}, "rowCounts": {}, "rowDigests": {}}}
        self.assertIn("before_is_not_earlier_than_after", pf.compare({"state": s}, {"state": s})["problems"])

    def test_v1_touch_scan(self):
        sql = ("CREATE TABLE teka_v2.x (id int);\n--> statement-breakpoint\nALTER TABLE public.household ADD COLUMN y int;\n"
               "GRANT USAGE ON SCHEMA teka_v2 TO teka_app;\nUPDATE auth_user SET name = 'x';\nCREATE FUNCTION teka_v2.f() RETURNS int "
               "LANGUAGE sql AS $$ UPDATE public.household SET id = id $$;\nCREATE TRIGGER t BEFORE UPDATE ON public.household FOR EACH ROW EXECUTE FUNCTION f();\n"
               "INSERT INTO teka_v2.x VALUES (1);\n")
        hits = pf.v1_touches(sql)
        self.assertEqual(len(hits), 3, hits)
        self.assertTrue(hits[0].startswith("ALTER TABLE public.household"))
        self.assertTrue(hits[1].startswith("UPDATE auth_user"))
        self.assertTrue(hits[2].startswith("CREATE TRIGGER t"))

    def test_v2_migrations_touch_v1_only_through_reviewed_function_privileges(self):
        t = {c["tag"]: pf.v1_touches(c["text"]) for c in self.tree[24:]}
        flagged = {k: v for k, v in t.items() if v}
        self.assertEqual(sorted(flagged), ["0029_v2_security_admin"], flagged)
        self.assertTrue(all(h.upper().startswith(("GRANT ", "REVOKE ")) for h in flagged["0029_v2_security_admin"]))

    def test_compare(self):
        base = {"journal": [{"hash": "a", "when": 1}], "schemas": ["public"], "database": "x", "capturedAt": "2026-01-01T00:00:00Z",
                "v1": {"schemaDigest": "d", "functions": {"f()": "x acl:1", "g()": "y acl:1"}, "rowCounts": {"public.t": 3}, "rowDigests": {"public.t": "m"}}}
        after = {"journal": [{"hash": "a", "when": 1}, {"hash": "b", "when": 2}], "schemas": ["public", "teka_v2"], "database": "x",
                 "capturedAt": "2026-01-01T00:01:00Z",
                 "v1": {"schemaDigest": "d", "functions": {"f()": "x acl:2", "g()": "y acl:1", "h()": "z acl:1"}, "rowCounts": {"public.t": 3},
                        "rowDigests": {"public.t": "m"}}}
        r = pf.compare({"state": base}, {"state": after})
        self.assertFalse(r["v1Unchanged"])
        self.assertEqual(r["publicFunctionsAdded"], ["h()"])
        r = pf.compare({"state": base}, {"state": after}, accept_acl=("f()",))
        self.assertTrue(r["v1Unchanged"], r)
        for mut in (lambda v: v.update(schemaDigest="e"), lambda v: v["functions"].update({"g()": "w acl:1"}),
                    lambda v: v["functions"].pop("g()"), lambda v: v["rowCounts"].update({"public.t": 4}),
                    lambda v: v["rowDigests"].update({"public.t": "n"})):
            import copy
            a2 = copy.deepcopy(after)
            mut(a2["v1"])
            self.assertFalse(pf.compare({"state": base}, {"state": a2}, accept_acl=("f()",))["v1Unchanged"])

    def test_read_only_sql(self):
        for text in (pf.STATE_SQL, pf.COUNTS_PREFIX, pf.LIST_SQL):
            self.assertIn("default_transaction_read_only = on", text)
            for f in ("INSERT ", "UPDATE ", "DELETE ", "ALTER ", "DROP ", "CREATE ", "GRANT ", "TRUNCATE"):
                self.assertNotIn(f, text.upper().replace("CREATED_AT", ""), f)


if __name__ == "__main__":
    unittest.main(verbosity=2)
