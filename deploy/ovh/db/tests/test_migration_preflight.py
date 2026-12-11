"""Unit tests (no database): teka_v2_migration_preflight.py journal reading, V1-touch scan, judgement and compare."""
import argparse
import importlib.util
import os
import re
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("pf", os.path.join(HERE, "..", "teka_v2_migration_preflight.py"))
pf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pf)
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))


def opts(**kw):
    return argparse.Namespace(**dict({"expect_applied": None, "expect_final_tag": None, "expect_purpose": None, "allow_empty": False,
                                    "expect_tree_digest": None}, **kw))


def state(n, tree, **kw):
    s = {"journal": [{"hash": c["hash"], "when": c["when"]} for c in tree[:n]], "purposeClass": "canonical_production",
         "locks": {"ungranted": 0, "idleInTransaction": 0, "preparedXacts": 0, "longestXactSeconds": 0, "otherSessions": 3},
         "role": {"superuser": False, "bypassRls": False, "readAllStats": True},
         "tables": {t: {"rls": False, "select": True} for t in pf.TABLE_CLASS}}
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
        self.assertEqual([p["tag"] for p in r["pending"]], [c["tag"] for c in self.tree[24:]])
        self.assertEqual([p["sha256"] for p in r["pending"]], [c["hash"] for c in self.tree[24:]])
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
        s = self.cap("2026-01-01T00:00:00Z")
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
        writes = {k: [h for h in v if "call: " not in h and not h.startswith("create: ")] for k, v in flagged.items()}
        writes = {k: v for k, v in writes.items() if v}
        self.assertEqual(sorted(writes), ["0029_v2_security_admin"], flagged)
        self.assertTrue(all(h.upper().startswith(("GRANT ", "REVOKE ")) for h in writes["0029_v2_security_admin"]))
        # review #14 N3 warning class: 0027's migration-time checks call public.teka_jsonb_sha256 (read-only digest)
        calls = sorted(k for k, v in flagged.items() if any("call: " in h for h in v))
        self.assertEqual(calls, ["0027_v2_calendar_learning_days"], flagged)
        # review #15 « create: » class: 0029 adds four new public functions (the reviewed staff-admin definers)
        creates = {k: sum(h.startswith("create: ") for h in v) for k, v in flagged.items() if any(h.startswith("create: ") for h in v)}
        self.assertEqual(creates, {"0029_v2_security_admin": 4}, flagged)

    def test_visibility_tree_pin_and_classification(self):
        t = self.tree
        s = state(24, t, role={"superuser": False, "bypassRls": False, "readAllStats": False})
        self.assertTrue(any(x.startswith("session_stats_not_visible") for x in pf.judge(s, t, opts())["blockers"]))
        s = state(24, t)
        s["tables"]["p09a_new_table"] = {"rls": False, "select": True}
        self.assertIn("v1_table_not_classified:p09a_new_table", pf.judge(s, t, opts())["blockers"])
        td = pf.tree_digest(t)
        self.assertEqual(pf.judge(state(24, t), t, opts(expect_tree_digest=td))["blockers"], [])
        self.assertIn("tree_digest_is_not_expected", pf.judge(state(24, t), t, opts(expect_tree_digest="0" * 64))["blockers"])
        edited = [dict(c) for c in t]
        edited[-1]["hash"] = "f" * 64  # a PENDING file altered after review
        self.assertNotEqual(pf.tree_digest(edited), td)
        s = state(24, t)
        s["tables"]["household"] = {"rls": True, "select": True}
        self.assertFalse(pf.visible(s, "household"))
        s["role"]["bypassRls"] = True
        self.assertTrue(pf.visible(s, "household"))

    def test_role_sql_grants_exactly_the_reference_tables(self):
        with open(os.path.join(HERE, "..", "provision-teka-preflight-role.sql")) as fh:
            sql = fh.read()
        body = sql[sql.index("GRANT SELECT ON public.academic_year"):]
        body = body[:body.index("TO :")]
        granted = set(re.findall(r"public\.([a-z_]+)", body))
        self.assertEqual(granted, {k for k, v in pf.TABLE_CLASS.items() if v == "reference"})
        for bad in ("SUPERUSER ", "BYPASSRLS ", "CREATEROLE ", "CREATEDB ", "REPLICATION "):
            self.assertIn("NO" + bad, sql.split("CREATE ROLE", 1)[1].split(";", 1)[0] + " ")
        self.assertNotRegex(sql, r"GRANT\s+(INSERT|UPDATE|DELETE|TRUNCATE|ALL)")

    def test_v1_touch_scan_reviewer_statements(self):
        sql = ("CREATE RULE r AS ON INSERT TO public.household DO INSTEAD NOTHING;\nGRANT CREATE ON SCHEMA public TO x;\n"
               "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO x;\nGRANT teka_app TO x;\n"
               "DO $$ BEGIN UPDATE public.household SET id = id; END $$;\nALTER TABLE public.household DISABLE TRIGGER t;\n"
               "GRANT USAGE ON SCHEMA teka_v2 TO teka_app;\nGRANT SELECT ON teka_v2.x TO teka_app;\n")
        hits = pf.v1_touches(sql)
        self.assertEqual(len(hits), 6, hits)
        self.assertTrue(any(h.startswith("DO: UPDATE public.household") for h in hits))

    def test_v1_touch_scan_review14_statements(self):
        sql = ("MERGE INTO public.household h USING x ON true WHEN MATCHED THEN DELETE;\n"
               "WITH d AS (DELETE FROM public.staff_role_grant RETURNING 1) SELECT count(*) FROM d;\n"
               "COPY public.household FROM STDIN;\nDROP OWNED BY teka_app;\nREASSIGN OWNED BY teka_app TO teka_migrator;\n"
               "CREATE INDEX hx ON public.household (id);\nCREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS hy ON household (id);\n"
               "CREATE TABLE public.newt (id int);\nCREATE TABLE IF NOT EXISTS stray (id int);\nSELECT teka_do_something();\n"
               "DO $$ BEGIN PERFORM public.teka_x(); END $$;\n"
               # not V1: V2 objects, pg_catalog calls, a copy of a query, function names inside string literals
               "WITH d AS (DELETE FROM teka_v2.x RETURNING 1) SELECT count(*) FROM d;\nCOPY (SELECT 1) TO STDOUT;\n"
               "CREATE INDEX v2x ON teka_v2.t (id);\nCREATE TABLE teka_v2.ok (id int);\nSELECT pg_catalog.set_config('a', 'b', false);\n"
               "SELECT teka_v2.f();\nSELECT count(*) FROM teka_v2.t WHERE p IN ('public.f(text)');\n")
        hits = pf.v1_touches(sql)
        self.assertEqual(len(hits), 11, hits)
        self.assertEqual(sum(h.startswith(("call: ", "DO call: ")) for h in hits), 2, hits)

    def test_v1_touch_scan_review15_statements(self):
        sql = ("CALL public.p(1);\nCALL q();\nCREATE VIEW public.v AS SELECT 1;\nCREATE SEQUENCE s;\n"
               "CREATE OR REPLACE PROCEDURE public.pr() LANGUAGE sql AS 'select 1';\nCREATE FUNCTION public.g() RETURNS int LANGUAGE sql AS 'select 1';\n"
               "INSERT INTO teka_v2.x SELECT public.f();\n"
               # not V1
               "CALL teka_v2.p();\nCREATE VIEW teka_v2.v AS SELECT 1;\nCREATE FUNCTION teka_v2.f() RETURNS int LANGUAGE sql AS 'select 1';\n"
               "INSERT INTO teka_v2.x VALUES (now(), 'public.f()');\n")
        hits = pf.v1_touches(sql)
        self.assertEqual(len(hits), 7, hits)
        self.assertEqual(sorted(h.split(":")[0] for h in hits), ["call", "call", "call", "create", "create", "create", "create"], hits)

    @staticmethod
    def cap(ts, **kw):
        tables = {t: {"filenode": 1, "ins": 10, "upd": 10, "del": 10, "rls": False, "select": True} for t in pf.TABLE_CLASS}
        v1 = {"items": {"trg public.household.g": "a", "nsp public": "b"}, "functions": {"f()": "x acl:1", "g()": "y acl:1"},
              "rowCounts": {"public.academic_year": 2, "public.auth_user": 5}, "rowDigests": {"public.academic_year": "m"}, "rowsNotVisible": []}
        st = {"journal": [{"hash": "a", "when": 1}], "schemas": ["public"], "database": "x", "capturedAt": ts,
              "stats": {"postmasterStart": "p", "statsReset": ""}, "tables": tables, "v1": v1}
        st.update(kw)
        return st

    def test_compare(self):
        import copy
        base = self.cap("2026-01-01T00:00:00Z")
        after = self.cap("2026-01-01T00:01:00Z", journal=[{"hash": "a", "when": 1}, {"hash": "b", "when": 2}], schemas=["public", "teka_v2"])
        after["v1"]["functions"].update({"f()": "x acl:2", "h()": "z acl:1"})
        # traffic: volatile deletes, retained inserts / updates, a higher retained count: all normal
        after["tables"]["auth_session"].update({"ins": 50, "del": 40})
        after["tables"]["auth_user"].update(ins=12, upd=30)
        after["v1"]["rowCounts"]["public.auth_user"] = 7
        r = pf.compare({"state": base}, {"state": after})
        self.assertEqual(r["problems"], ["v1_function_privileges_changed:f()"])
        self.assertEqual(r["publicFunctionsAdded"], ["h()"])
        self.assertTrue(pf.compare({"state": base}, {"state": after}, accept_acl=("f()",))["v1Unchanged"])
        muts = {
            "v1_catalog_changed": lambda a: a["v1"]["items"].update({"trg public.household.g": "disabled"}),
            "v1_catalog_changed:rule": lambda a: a["v1"]["items"].update({"rule public.household.r": "x"}),
            "v1_functions_changed": lambda a: a["v1"]["functions"].update({"g()": "w acl:1"}),
            "v1_functions_removed": lambda a: a["v1"]["functions"].pop("g()"),
            "v1_retained_rows_deleted": lambda a: a["tables"]["audit_event"].update({"del": 11}),
            "v1_retained_row_count_lower": lambda a: a["v1"]["rowCounts"].update({"public.auth_user": 4}),
            "v1_reference_table_written": lambda a: a["tables"]["competency"].update(upd=11),
            "v1_reference_content_changed": lambda a: a["v1"]["rowDigests"].update({"public.academic_year": "n"}),
            "v1_table_rewritten_or_truncated": lambda a: a["tables"]["auth_rate_limit"].update(filenode=2),
            "statistics_not_continuous": lambda a: a["stats"].update(postmasterStart="q"),
            "row_visibility_differs": lambda a: a["v1"]["rowCounts"].pop("public.auth_user"),
            "v1_table_not_classified": lambda a: (a["tables"].update({"zz": dict(a["tables"]["auth_user"])}),),
            # review #14 N2: database / role settings (ALTER DATABASE … SET search_path) and an overload beside a V1 function
            "v1_catalog_changed:dbset": lambda a: a["v1"]["items"].update({"dbset teka_production.*": "search_path=teka_v2, public"}),
            "v1_function_overload_added": lambda a: a["v1"]["functions"].update({"g(text)": "q acl:1"}),
        }
        for name, mut in muts.items():
            a2 = copy.deepcopy(after)
            mut(a2)
            b2 = copy.deepcopy(base)
            if name == "v1_table_not_classified":
                b2["tables"]["zz"] = dict(b2["tables"]["auth_user"])
            r = pf.compare({"state": b2}, {"state": a2}, accept_acl=("f()",))
            self.assertFalse(r["v1Unchanged"], name)
            self.assertTrue(any(p.startswith(name) for p in r["problems"]), (name, r["problems"]))
        # two captures in the same second stay ordered (sub-second capturedAt)
        b3, a3 = copy.deepcopy(base), copy.deepcopy(after)
        b3["capturedAt"], a3["capturedAt"] = "2026-01-01T00:00:00.100000Z", "2026-01-01T00:00:00.200000Z"
        self.assertTrue(pf.compare({"state": b3}, {"state": a3}, accept_acl=("f()",))["v1Unchanged"])
        self.assertIn('HH24:MI:SS.US"Z"\'));', pf.STATE_SQL)
        a2 = copy.deepcopy(after)
        a2["v1"]["functions"]["g(text)"] = "q acl:1"
        self.assertTrue(pf.compare({"state": base}, {"state": a2}, accept_acl=("f()",), accept_items=("overload g",))["v1Unchanged"])
        a2 = copy.deepcopy(after)
        a2["v1"]["items"]["nsp public"] = "c"
        self.assertTrue(pf.compare({"state": base}, {"state": a2}, accept_acl=("f()",), accept_items=("nsp public",))["v1Unchanged"])

    def test_read_only_sql(self):
        for text in (pf.STATE_SQL, pf.COUNTS_PREFIX):
            self.assertIn("default_transaction_read_only = on", text)
            for f in ("INSERT ", "UPDATE ", "DELETE ", "ALTER ", "DROP ", "CREATE ", "GRANT ", "TRUNCATE"):
                self.assertNotIn(f, text.upper().replace("CREATED_AT", ""), f)


if __name__ == "__main__":
    unittest.main(verbosity=2)
