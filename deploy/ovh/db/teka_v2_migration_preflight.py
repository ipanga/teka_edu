#!/usr/bin/env python3
"""Teka Edu Phase 09-A: V2 database migration PREFLIGHT (READ-ONLY; prepared for the owner-authorized session).

Compares a target database with the migration journal of a release tree, before `teka-dbops.sh … migrate`:

  python3 -I teka_v2_migration_preflight.py --dbname <conninfo or name> [--repo DIR]
      [--expect-applied <tag>] [--expect-final-tag <tag>] [--expect-purpose <class>] [--out FILE]
  python3 -I teka_v2_migration_preflight.py --compare BEFORE.json AFTER.json

The migration list is GENERIC: it is read from <repo>/src/server/db/migrations/meta/_journal.json and the .sql files
(drizzle's hash = sha256 of the file bytes), so a later migration (0032, …) is handled without a code change.

Checks (one JSON document; exit 0 = no blocker, 1 = a blocker is listed, 2 = usage or connection failure):
  journal   applied count / hashes on the target vs the tree; a changed applied file, a database AHEAD of the tree, or
            an applied count that is not a prefix of the tree are blockers. Pending tags are listed in order.
  expect    --expect-applied (e.g. 0023_production_purpose): the target's head must be exactly that tag.
            --expect-final-tag (e.g. 0031_v2_not_assessed): the tree's last tag must be exactly that tag (the same
            rule as `migrate --expect-final-tag`). --expect-purpose: public.teka_database_purpose_class() must match.
  locks     ungranted locks, sessions idle in transaction, prepared transactions, other sessions on the database
            (counts only, never a query text or a user name), the longest open transaction age.
  sizes     database size, per-schema relation sizes (bytes).
  v1        a fingerprint of the V1 schema (public + drizzle): a digest of every column, constraint, index, trigger,
            policy, RLS flag, relation owner/ACL, column ACL, view definition and enum value, an md5 of every public
            table's rows (text form, ordered), a per-function digest of public functions (body, config, security definer,
            volatility, owner, ACL) and the exact row count of each public table. `--compare` of two runs (before /
            after the migration) proves the V1 tables, rows and existing functions unchanged; public functions ADDED
            by a migration are listed (additive), a changed or removed one is a problem, and a privilege-only change
            is a problem unless named by --accept-privilege-change (0029 grants EXECUTE on teka_ctx_user() to
            teka_migrator: the one reviewed case on the 0024-0031 path).
  static    every pending migration is scanned for statements that change a V1 object (ALTER/DROP/TRUNCATE/
            UPDATE/DELETE/INSERT on public.* or an unqualified table, CREATE TRIGGER/POLICY ON public.*). Listed as
            `v1Touches` for review; reviewed exceptions are not blockers (warnings).

It runs ONE read-only transaction (statement_timeout 15 s, lock_timeout 2 s, default_transaction_read_only) through
psql. It never prints the connection string, a row, a query text or a role name. It writes nothing to the database.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCHEMA = "teka-v2-migration-preflight/1"
TAG_RE = re.compile(r"^[0-9]{4}_[a-z0-9_]{1,80}\Z")

STATE_SQL = r"""\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
\pset pager off
SET default_transaction_read_only = on;
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '2s';
SELECT (pg_catalog.to_regclass('drizzle.__drizzle_migrations') IS NOT NULL) AS has_journal,
       (pg_catalog.to_regprocedure('public.teka_database_purpose_class()') IS NOT NULL) AS has_class \gset
\if :has_journal
SELECT coalesce(pg_catalog.json_agg(pg_catalog.json_build_object('hash', m.hash, 'when', m.created_at) ORDER BY m.id), '[]')::text AS journal
  FROM drizzle.__drizzle_migrations m \gset
\else
\set journal '[]'
\endif
\if :has_class
SELECT public.teka_database_purpose_class() AS purpose_class \gset
\else
\set purpose_class ''
\endif
SELECT pg_catalog.json_build_object(
  'database', pg_catalog.current_database(),
  'serverVersionNum', pg_catalog.current_setting('server_version_num')::int,
  'readOnlyTransaction', pg_catalog.current_setting('transaction_read_only'),
  'purposeClass', NULLIF(:'purpose_class', ''),
  'journal', (:'journal')::json,
  'locks', pg_catalog.json_build_object(
     'ungranted', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_locks l WHERE NOT l.granted),
     'otherSessions', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_stat_activity a
                        WHERE a.datname = pg_catalog.current_database() AND a.pid <> pg_catalog.pg_backend_pid() AND a.backend_type = 'client backend'),
     'idleInTransaction', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_stat_activity a
                            WHERE a.datname = pg_catalog.current_database() AND a.state LIKE 'idle in transaction%'),
     'longestXactSeconds', (SELECT coalesce(pg_catalog.max(EXTRACT(EPOCH FROM (pg_catalog.clock_timestamp() - a.xact_start)))::int, 0)
                             FROM pg_catalog.pg_stat_activity a WHERE a.datname = pg_catalog.current_database()
                              AND a.pid <> pg_catalog.pg_backend_pid() AND a.xact_start IS NOT NULL),
     'preparedXacts', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_prepared_xacts p WHERE p.database = pg_catalog.current_database())),
  'sizes', pg_catalog.json_build_object(
     'databaseBytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
     'schemas', (SELECT coalesce(pg_catalog.json_object_agg(s.nspname, s.bytes ORDER BY s.nspname), '{}')
                  FROM (SELECT n.nspname::text AS nspname, pg_catalog.sum(pg_catalog.pg_total_relation_size(c.oid))::bigint AS bytes
                          FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                         WHERE c.relkind IN ('r', 'p', 'm') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
                         GROUP BY n.nspname) s)),
  'schemas', (SELECT coalesce(pg_catalog.json_agg(n.nspname::text ORDER BY n.nspname), '[]') FROM pg_catalog.pg_namespace n
               WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast') AND n.nspname NOT LIKE 'pg_temp%' AND n.nspname NOT LIKE 'pg_toast_temp%'),
  'v1', pg_catalog.json_build_object(
     'schemaDigest', (SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(pg_catalog.string_agg(x.d, E'\n' ORDER BY x.d), ''), 'UTF8')), 'hex') FROM (
         SELECT pg_catalog.format('col %s.%s.%s %s %s %s', c.table_schema, c.table_name, c.column_name, c.data_type, c.is_nullable, coalesce(c.column_default, '')) AS d
           FROM information_schema.columns c WHERE c.table_schema IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('con %s.%s %s', n.nspname, r.relname, pg_catalog.pg_get_constraintdef(k.oid))
           FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_class r ON r.oid = k.conrelid JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('idx %s', pg_catalog.pg_get_indexdef(i.indexrelid))
           FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class r ON r.oid = i.indrelid JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('trg %s', pg_catalog.pg_get_triggerdef(t.oid))
           FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class r ON r.oid = t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle') AND NOT t.tgisinternal
         UNION ALL SELECT pg_catalog.format('pol %s.%s %s %s %s %s', p.schemaname, p.tablename, p.policyname, p.cmd, coalesce(p.qual, ''), coalesce(p.with_check, ''))
           FROM pg_catalog.pg_policies p WHERE p.schemaname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('rls %s.%s %s %s', n.nspname, r.relname, r.relrowsecurity, r.relforcerowsecurity)
           FROM pg_catalog.pg_class r JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle') AND r.relkind IN ('r', 'p')
         UNION ALL SELECT pg_catalog.format('rel %s.%s %s %s %s', n.nspname, r.relname, r.relkind, pg_catalog.pg_get_userbyid(r.relowner), coalesce(r.relacl::text, ''))
           FROM pg_catalog.pg_class r JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle') AND r.relkind IN ('r', 'p', 'v', 'm', 'S')
         UNION ALL SELECT pg_catalog.format('colacl %s.%s.%s %s', n.nspname, r.relname, a.attname, a.attacl::text)
           FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class r ON r.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle') AND a.attacl IS NOT NULL AND NOT a.attisdropped
         UNION ALL SELECT pg_catalog.format('view %s.%s %s', v.schemaname, v.viewname, pg_catalog.md5(v.definition))
           FROM pg_catalog.pg_views v WHERE v.schemaname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('enum %s.%s %s %s', n.nspname, t.typname, e.enumsortorder, e.enumlabel)
           FROM pg_catalog.pg_enum e JOIN pg_catalog.pg_type t ON t.oid = e.enumtypid JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname IN ('public', 'drizzle')) x),
     'publicTables', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_tables WHERE schemaname = 'public'),
     'functions', (SELECT coalesce(pg_catalog.json_object_agg(p.oid::regprocedure::text,
                           pg_catalog.md5(p.prosrc || '|' || coalesce(pg_catalog.array_to_string(p.proconfig, ','), '') || '|' || p.prosecdef::text
                                          || '|' || p.provolatile::text || '|' || pg_catalog.pg_get_userbyid(p.proowner)::text
                                          || '|' || p.prorettype::regtype::text || '|' || p.proisstrict::text || '|' || p.proparallel::text || '|' || p.prolang::text)
                           || ' acl:' || pg_catalog.md5(coalesce(p.proacl::text, '')) ORDER BY p.oid::regprocedure::text), '{}')
                    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public')),
  'capturedAt', pg_catalog.to_char(pg_catalog.clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
COMMIT;
"""
# Exact public row counts: a second read-only transaction with the generated, quoted statements (no row content).
COUNTS_PREFIX = r"""\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
\pset pager off
\pset fieldsep '|'
SET default_transaction_read_only = on;
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL lock_timeout = '2s';
"""
LIST_SQL = r"""\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
SET default_transaction_read_only = on;
SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = 'public' ORDER BY tablename;
"""

V1_WRITE = re.compile(
    r"^\s*(?:ALTER\s+TABLE\s+(?:ONLY\s+)?(?:IF\s+EXISTS\s+)?|DROP\s+(?:TABLE|FUNCTION|TRIGGER|POLICY|INDEX|VIEW)\s+(?:IF\s+EXISTS\s+)?|"
    r"TRUNCATE\s+(?:TABLE\s+)?|UPDATE\s+(?:ONLY\s+)?|DELETE\s+FROM\s+(?:ONLY\s+)?|INSERT\s+INTO\s+|"
    r"CREATE\s+(?:OR\s+REPLACE\s+)?(?:TRIGGER|POLICY)\s+\S+\s+(?:.*?\s)?ON\s+|CREATE\s+OR\s+REPLACE\s+FUNCTION\s+|"
    r"(?:GRANT|REVOKE)\s+.*?\s+ON\s+(?:TABLE\s+|FUNCTION\s+)?)"
    r"\"?([a-z_][a-z0-9_]*)\"?(?:\.\"?([a-z_][a-z0-9_]*)\"?)?", re.I | re.S)


def chain(repo):
    mig = os.path.join(repo, "src", "server", "db", "migrations")
    with open(os.path.join(mig, "meta", "_journal.json"), "rb") as fh:
        j = json.loads(fh.read())
    out = []
    for ent in j["entries"]:
        tag = ent["tag"]
        if not TAG_RE.match(tag):
            raise ValueError("migration_tag_shape")
        with open(os.path.join(mig, tag + ".sql"), "rb") as fh:
            text = fh.read()
        out.append({"tag": tag, "hash": hashlib.sha256(text).hexdigest(), "when": int(ent["when"]), "text": text.decode("utf-8")})
    return out


def strip_sql(text):
    text = re.sub(r"--[^\n]*", "", text)
    return re.sub(r"\$([a-z_0-9]*)\$[\s\S]*?\$\1\$", "$$", text, flags=re.I)  # bodies of functions / DO blocks


def v1_touches(text):
    """Statements of one migration that name a public (V1) object or an unqualified one. Dollar-quoted bodies are not
    scanned (they run later, under their own guards); the statement heads are."""
    hits = []
    for stmt in strip_sql(text).split(";"):
        m = V1_WRITE.match(stmt)
        if not m:
            continue
        schema, name = (m.group(1), m.group(2)) if m.group(2) else (None, m.group(1))
        if re.match(r"^\s*(GRANT|REVOKE)\b", stmt, re.I) and re.search(r"\sON\s+(SCHEMA|DATABASE|SEQUENCE|ALL\s+\w+\s+IN\s+SCHEMA)\s", stmt, re.I):
            continue  # a privilege on a schema / database / sequence set: not a V1 table or function
        if schema is None or schema.lower() == "public":
            hits.append(re.sub(r"\s+", " ", stmt.strip())[:140])
    return hits


def psql(dbname, script, timeout=120):
    r = subprocess.run(["psql", "-X", "-q", "-w", "-d", dbname], input=script, capture_output=True, text=True, timeout=timeout,
                       env=dict(os.environ, PGAPPNAME="teka-v2-migration-preflight", PGOPTIONS="-c default_transaction_read_only=on"))
    if r.returncode != 0:
        raise RuntimeError("psql_failed")  # the stderr may hold the connection string: never printed
    return r.stdout


def capture(dbname):
    out = psql(dbname, STATE_SQL)
    lines = [l for l in out.splitlines() if l.startswith("{")]
    if len(lines) != 1:
        raise RuntimeError("state_shape")
    state = json.loads(lines[0])
    tables = [l.strip() for l in psql(dbname, LIST_SQL).splitlines() if l.strip()]
    for t in tables:
        if not re.match(r"^[a-z_][a-z0-9_]*\Z", t):
            raise RuntimeError("table_name_shape")
    counts, digests = {}, {}
    if tables:
        script = COUNTS_PREFIX + "".join(
            "SELECT 'public.%s', pg_catalog.count(*), pg_catalog.md5(coalesce(pg_catalog.string_agg(x::text, E'\\n' ORDER BY x::text), '')) FROM public.\"%s\" x;\n"
            % (t, t) for t in tables) + "COMMIT;\n"
        for l in psql(dbname, script, timeout=600).splitlines():
            if l.count("|") == 2:
                k, v, d = l.split("|")
                counts[k] = int(v)
                digests[k] = d
    state["v1"]["rowCounts"] = counts
    state["v1"]["rowDigests"] = digests  # md5 of every row's text form, per table: content, not only counts
    return state


def judge(state, tree, opts):
    blockers, warnings = [], []
    applied = state.get("journal") or []
    n = len(applied)
    tree_hashes = [c["hash"] for c in tree]
    if n > len(tree):
        blockers.append("database_ahead_of_tree")
    changed = [tree[i]["tag"] for i in range(min(n, len(tree))) if applied[i]["hash"] != tree_hashes[i]]
    if changed:
        blockers.append("applied_migration_changed:" + ",".join(changed))
    whens = [tree[i]["when"] for i in range(min(n, len(tree))) if applied[i].get("when") != tree[i]["when"]]
    if whens:
        warnings.append("applied_when_differs:%d" % len(whens))
    if n == 0 and not getattr(opts, "allow_empty", False):
        blockers.append("target_has_no_migration_journal")
    head = tree[n - 1]["tag"] if 0 < n <= len(tree) else None
    pending = [c for c in tree[n:]] if n <= len(tree) else []
    if opts.expect_applied and head != opts.expect_applied:
        blockers.append("applied_head_is_not_expected:%s" % head)
    if opts.expect_final_tag and tree[-1]["tag"] != opts.expect_final_tag:
        blockers.append("tree_final_tag_is_not_expected:%s" % tree[-1]["tag"])
    if opts.expect_purpose and state.get("purposeClass") != opts.expect_purpose:
        blockers.append("purpose_class_is_not_expected:%s" % state.get("purposeClass"))
    lk = state.get("locks") or {}
    for k in ("ungranted", "idleInTransaction", "preparedXacts"):
        if lk.get(k):
            blockers.append("locks_%s:%s" % (k, lk[k]))
    if lk.get("longestXactSeconds", 0) > 60:
        blockers.append("long_open_transaction:%ss" % lk["longestXactSeconds"])
    if lk.get("otherSessions"):
        warnings.append("other_sessions:%s (the running application holds idle pool connections; expected)" % lk["otherSessions"])
    touches = {c["tag"]: v1_touches(c["text"]) for c in pending}
    touches = {k: v for k, v in touches.items() if v}
    if touches:
        warnings.append("pending_migrations_name_v1_objects:" + ",".join(sorted(touches)))
    return {"appliedCount": n, "appliedHead": head, "treeCount": len(tree), "treeFinalTag": tree[-1]["tag"],
            "pending": [c["tag"] for c in pending], "v1Touches": touches, "blockers": blockers, "warnings": warnings}


def compare(before, after, accept_acl=()):
    """V1 unchanged between two captures (before / after a migration): schema digest, function digest and every public
    table's row count; the drizzle journal may only GROW by appending."""
    b, a = before["state"], after["state"]
    problems = []
    if b["v1"]["schemaDigest"] != a["v1"]["schemaDigest"]:
        problems.append("v1_schema_changed")
    fb, fa = b["v1"]["functions"], a["v1"]["functions"]
    changed = sorted(f for f in fb if f in fa and fb[f].split(" acl:")[0] != fa[f].split(" acl:")[0])
    acl = sorted(f for f in fb if f in fa and f not in changed and fb[f] != fa[f])
    unaccepted = [f for f in acl if f not in accept_acl]
    if unaccepted:
        problems.append("v1_function_privileges_changed:" + ",".join(unaccepted))
    removed = sorted(f for f in fb if f not in fa)
    added = sorted(f for f in fa if f not in fb)
    if changed:
        problems.append("v1_functions_changed:" + ",".join(changed))
    if removed:
        problems.append("v1_functions_removed:" + ",".join(removed))
    rb, ra = b["v1"]["rowCounts"], a["v1"]["rowCounts"]
    diff = sorted(t for t in set(rb) | set(ra) if rb.get(t) != ra.get(t))
    if diff:
        problems.append("v1_row_counts_changed:" + ",".join(diff))
    db_, da_ = b["v1"].get("rowDigests"), a["v1"].get("rowDigests")
    if db_ is None or da_ is None:
        problems.append("row_digests_missing")
    else:
        cd = sorted(t for t in set(db_) | set(da_) if db_.get(t) != da_.get(t))
        if cd:
            problems.append("v1_row_content_changed:" + ",".join(cd))
    if b.get("database") != a.get("database"):
        problems.append("different_databases")
    if not (b.get("capturedAt", "") < a.get("capturedAt", "")):
        problems.append("before_is_not_earlier_than_after")
    jb, ja = b.get("journal") or [], a.get("journal") or []
    if ja[:len(jb)] != jb:
        problems.append("journal_prefix_changed")
    return {"schema": SCHEMA + "#compare", "v1Unchanged": not problems, "journalAppended": len(ja) - len(jb),
            "newSchemas": sorted(set(a["schemas"]) - set(b["schemas"])),
            "publicFunctionsAdded": added, "publicFunctionPrivilegesChanged": acl, "acceptedPrivilegeChanges": sorted(set(acl) & set(accept_acl)),
            "problems": problems}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dbname")
    ap.add_argument("--repo", default=os.path.abspath(os.path.join(HERE, "..", "..", "..")))
    ap.add_argument("--expect-applied")
    ap.add_argument("--expect-final-tag")
    ap.add_argument("--expect-purpose")
    ap.add_argument("--out")
    ap.add_argument("--allow-empty", action="store_true", help="a target without any migration journal (a fresh database)")
    ap.add_argument("--compare", nargs=2, metavar=("BEFORE", "AFTER"))
    ap.add_argument("--accept-privilege-change", action="append", default=[],
                    help="a public function whose privileges (only) a reviewed migration changes, e.g. 'teka_ctx_user()' (0029)")
    a = ap.parse_args(argv)
    if a.compare:
        res = compare(*[json.load(open(p)) for p in a.compare], accept_acl=tuple(a.accept_privilege_change))
        print(json.dumps(res, sort_keys=True))
        return 0 if res["v1Unchanged"] else 1
    if not a.dbname:
        ap.print_usage(sys.stderr)
        return 2
    try:
        tree = chain(a.repo)
        if not tree:
            raise ValueError("empty_journal")
        state = capture(a.dbname)
    except (RuntimeError, ValueError, OSError, KeyError, IndexError, subprocess.TimeoutExpired) as e:
        print(json.dumps({"schema": SCHEMA, "error": str(e) if isinstance(e, (RuntimeError, ValueError)) else type(e).__name__}))
        return 2
    res = {"schema": SCHEMA, "state": state, "result": judge(state, tree, a)}
    res["go"] = not res["result"]["blockers"]
    doc = json.dumps(res, sort_keys=True)
    if a.out:
        fd = os.open(a.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as fh:
            fh.write(doc + "\n")
    summary = dict(res["result"], database=state["database"], purposeClass=state.get("purposeClass"), go=res["go"],
                   sizes=state["sizes"]["databaseBytes"], locks=state["locks"])
    print(json.dumps(summary, sort_keys=True))
    return 0 if res["go"] else 1


if __name__ == "__main__":
    sys.exit(main())
