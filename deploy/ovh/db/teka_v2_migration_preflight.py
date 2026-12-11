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
  role      what this session can see: superuser / BYPASSRLS / pg_read_all_stats. Without pg_read_all_stats the
            open transactions of other roles are hidden: a BLOCKER (the lock checks would read 0). Tables whose rows
            this role cannot fully read (RLS, no SELECT) are listed and never compared empty-to-empty.
  v1        (a) the catalog items of the V1 schema (public + drizzle), one md5 per item: columns, constraints, indexes,
            triggers WITH their enabled state, rules, policies, RLS flags, relation owners/ACLs, column ACLs, views,
            enum values, schema owner/ACL, default privileges, Teka role attributes and memberships, event triggers,
            the database ACL, database and role settings (pg_db_role_setting: ALTER DATABASE / ALTER ROLE … SET, incl.
            search_path); (b) a per-function digest of public functions (body, config, security definer,
            volatility, owner, return type, strictness, parallel, language) + ACL; (c) per public table: storage
            (relfilenode) and the cumulative insert/update/delete counters (pg_stat_all_tables, not filtered by RLS);
            (d) where this role can read every row: the row count of `retained` tables and the content md5 of
            `reference` tables (TABLE_CLASS). Every public table must be classified (else a blocker).
  compare   `--compare BEFORE AFTER`: the schema/security part is the HARD stop line (any item added, removed or
            changed is a problem unless named by --accept-change / --accept-privilege-change after review); the data
            part is what is meaningful while V1 serves (see compare()). Both captures must come from the same server
            run (no restart, no stats reset), so BEFORE is taken right before `migrate`, not days earlier. A new public
            function that shares its name with a V1 function (an overload) is a problem (--accept-change 'overload NAME').
            STATED LIMIT (review #14 N3): INSERT / UPDATE of `retained` tables (staff_role_grant, household, …) is NOT
            detectable under traffic (V1 itself inserts and updates them); only deletes, a lower row count, rewrites and
            the catalog are. The static scan below and the review of every pending migration cover that case.
  tree      treeDigest = sha256 of the ordered `tag sha256` lines of the journal; --expect-tree-digest pins every
            migration file, pending ones included, to the reviewed release.
  static    every pending migration is scanned for statements that may change V1 objects or V1 security (writes / DDL
            on public.*, rules, triggers, policies, GRANT/REVOKE on schema public/drizzle or the database, default
            privileges, role memberships and attributes, event triggers, MERGE, data-modifying WITH, COPY, DROP /
            REASSIGN OWNED, new tables or indexes in public), DO-block bodies included (dynamic SQL inside EXECUTE
            strings is not parsed). Calls of public or unqualified functions at migration time (SELECT f() / PERFORM /
            CALL, and public-qualified calls inside V2 writes) are listed with a « call: » prefix (the function may
            write); new views / sequences / functions / procedures in public with « create: ». Listed as `v1Touches`
            (warnings) for review.

Production role: `teka_preflight` (deploy/ovh/db/provision-teka-preflight-role.sql, PREPARED-NOT-EXECUTED): LOGIN,
NOBYPASSRLS, member of pg_read_all_stats, SELECT on the journal and the reference tables only (no family data).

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
  'role', pg_catalog.json_build_object(
     'superuser', (SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = current_user),
     'bypassRls', (SELECT r.rolbypassrls FROM pg_catalog.pg_roles r WHERE r.rolname = current_user),
     'readAllStats', pg_catalog.pg_has_role(current_user, 'pg_read_all_stats', 'USAGE')),
  'stats', pg_catalog.json_build_object(
     'postmasterStart', pg_catalog.to_char(pg_catalog.pg_postmaster_start_time() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
     'statsReset', (SELECT coalesce(pg_catalog.to_char(d.stats_reset AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '')
                      FROM pg_catalog.pg_stat_database d WHERE d.datname = pg_catalog.current_database())),
  'tables', (SELECT coalesce(pg_catalog.json_object_agg(r.relname, pg_catalog.json_build_object(
                 'rls', r.relrowsecurity, 'force', r.relforcerowsecurity, 'filenode', r.relfilenode,
                 'select', pg_catalog.has_table_privilege(r.oid, 'SELECT'),
                 'ins', coalesce(st.n_tup_ins, 0), 'upd', coalesce(st.n_tup_upd, 0), 'del', coalesce(st.n_tup_del, 0)) ORDER BY r.relname), '{}')
               FROM pg_catalog.pg_class r JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
               LEFT JOIN pg_catalog.pg_stat_all_tables st ON st.relid = r.oid
              WHERE n.nspname = 'public' AND r.relkind IN ('r', 'p')),
  'v1', pg_catalog.json_build_object(
     'items', (SELECT coalesce(pg_catalog.json_object_agg(x.k, pg_catalog.md5(x.d) ORDER BY x.k), '{}') FROM (
         SELECT pg_catalog.format('col %s.%s.%s', c.table_schema, c.table_name, c.column_name) AS k,
                pg_catalog.format('%s %s %s', c.data_type, c.is_nullable, coalesce(c.column_default, '')) AS d
           FROM information_schema.columns c WHERE c.table_schema IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('con %s.%s.%s', n.nspname, r.relname, k.conname), pg_catalog.pg_get_constraintdef(k.oid)
           FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_class r ON r.oid = k.conrelid JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('idx %s.%s', n.nspname, ic.relname), pg_catalog.pg_get_indexdef(i.indexrelid)
           FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid JOIN pg_catalog.pg_class r ON r.oid = i.indrelid
           JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('trg %s.%s.%s', n.nspname, r.relname, t.tgname), pg_catalog.pg_get_triggerdef(t.oid) || ' enabled=' || t.tgenabled::text
           FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class r ON r.oid = t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle') AND NOT t.tgisinternal
         UNION ALL SELECT pg_catalog.format('pol %s.%s.%s', p.schemaname, p.tablename, p.policyname),
                pg_catalog.format('%s %s %s %s %s', p.permissive, p.roles, p.cmd, coalesce(p.qual, ''), coalesce(p.with_check, ''))
           FROM pg_catalog.pg_policies p WHERE p.schemaname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('rule %s.%s.%s', ru.schemaname, ru.tablename, ru.rulename), ru.definition
           FROM pg_catalog.pg_rules ru WHERE ru.schemaname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('rel %s.%s', n.nspname, r.relname),
                pg_catalog.format('%s %s %s rls=%s force=%s', r.relkind, pg_catalog.pg_get_userbyid(r.relowner), coalesce(r.relacl::text, ''), r.relrowsecurity, r.relforcerowsecurity)
           FROM pg_catalog.pg_class r JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle') AND r.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
         UNION ALL SELECT pg_catalog.format('colacl %s.%s.%s', n.nspname, r.relname, a.attname), a.attacl::text
           FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class r ON r.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
          WHERE n.nspname IN ('public', 'drizzle') AND a.attacl IS NOT NULL AND NOT a.attisdropped
         UNION ALL SELECT pg_catalog.format('view %s.%s', v.schemaname, v.viewname), v.definition
           FROM pg_catalog.pg_views v WHERE v.schemaname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('enum %s.%s.%s', n.nspname, t.typname, e.enumlabel), e.enumsortorder::text
           FROM pg_catalog.pg_enum e JOIN pg_catalog.pg_type t ON t.oid = e.enumtypid JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('nsp %s', n.nspname), pg_catalog.pg_get_userbyid(n.nspowner) || ' ' || coalesce(n.nspacl::text, '')
           FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('public', 'drizzle')
         UNION ALL SELECT pg_catalog.format('defacl %s.%s.%s', pg_catalog.pg_get_userbyid(da.defaclrole), coalesce(n.nspname, '*'), da.defaclobjtype), da.defaclacl::text
           FROM pg_catalog.pg_default_acl da LEFT JOIN pg_catalog.pg_namespace n ON n.oid = da.defaclnamespace
         UNION ALL SELECT pg_catalog.format('member %s>%s', ro.rolname, me.rolname),
                pg_catalog.format('admin=%s inherit=%s set=%s', am.admin_option, am.inherit_option, am.set_option)
           FROM pg_catalog.pg_auth_members am JOIN pg_catalog.pg_roles ro ON ro.oid = am.roleid JOIN pg_catalog.pg_roles me ON me.oid = am.member
          WHERE (ro.rolname LIKE 'teka\_%' OR me.rolname LIKE 'teka\_%') AND ro.rolname NOT LIKE 'teka\_test\_%' AND me.rolname NOT LIKE 'teka\_test\_%'
         UNION ALL SELECT pg_catalog.format('roleattr %s', ro.rolname),
                pg_catalog.format('super=%s bypassrls=%s createrole=%s createdb=%s replication=%s login=%s inherit=%s', ro.rolsuper, ro.rolbypassrls,
                                  ro.rolcreaterole, ro.rolcreatedb, ro.rolreplication, ro.rolcanlogin, ro.rolinherit)
           FROM pg_catalog.pg_roles ro WHERE ro.rolname LIKE 'teka\_%' AND ro.rolname NOT LIKE 'teka\_test\_%'
         UNION ALL SELECT pg_catalog.format('evt %s', ev.evtname),
                pg_catalog.format('%s %s %s %s', ev.evtevent, ev.evtenabled, ev.evtfoid::regproc, coalesce(ev.evttags::text, ''))
           FROM pg_catalog.pg_event_trigger ev
         UNION ALL SELECT 'db ' || d.datname, pg_catalog.pg_get_userbyid(d.datdba) || ' ' || coalesce(d.datacl::text, '')
           FROM pg_catalog.pg_database d WHERE d.datname = pg_catalog.current_database()
         UNION ALL SELECT pg_catalog.format('dbset %s.%s', coalesce(sd.datname, '*'), coalesce(sr.rolname, '*')), pg_catalog.array_to_string(s.setconfig, ',')
           FROM pg_catalog.pg_db_role_setting s LEFT JOIN pg_catalog.pg_database sd ON sd.oid = s.setdatabase
           LEFT JOIN pg_catalog.pg_roles sr ON sr.oid = s.setrole
          WHERE (s.setdatabase = 0 OR sd.datname = pg_catalog.current_database())
            AND (s.setrole = 0 OR (sr.rolname LIKE 'teka\_%' AND sr.rolname NOT LIKE 'teka\_test\_%'))) x),
     'publicTables', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_tables WHERE schemaname = 'public'),
     'functions', (SELECT coalesce(pg_catalog.json_object_agg(p.oid::regprocedure::text,
                           pg_catalog.md5(p.prosrc || '|' || coalesce(pg_catalog.array_to_string(p.proconfig, ','), '') || '|' || p.prosecdef::text
                                          || '|' || p.provolatile::text || '|' || pg_catalog.pg_get_userbyid(p.proowner)::text
                                          || '|' || p.prorettype::regtype::text || '|' || p.proisstrict::text || '|' || p.proparallel::text || '|' || p.prolang::text)
                           || ' acl:' || pg_catalog.md5(coalesce(p.proacl::text, '')) ORDER BY p.oid::regprocedure::text), '{}')
                    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public')),
  'capturedAt', pg_catalog.to_char(pg_catalog.clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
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

# Data class of every V1 (public) table, from the V1 code at 5956c47 (src/server: which statements write or delete it):
#   reference  V1 never writes it while serving (curriculum, editorial, owner, seal): no insert/update/delete at all
#              between the two captures, and identical content when this session can read it. Owner / editor operations
#              are frozen during the migration window (FIRST-RELEASE-PROCEDURE step 8).
#   retained   V1 inserts and updates while serving and never deletes (deleteUser is disabled; no DELETE in src): zero
#              deletes, never truncated or rewritten, row count not lower.
#   volatile   V1 deletes as normal operation (sessions, permits, challenges, rate limits, verifications, two-factor,
#              expired idempotency records): never truncated or rewritten; no row assertion possible under traffic.
# A public table missing from this map is a blocker (a new V1 table must be classified before a production run).
TABLE_CLASS = {}
for _cls, _names in (
        ("reference", "academic_year calendar_day competency competency_prerequisite competency_shared_rule curriculum_revision "
                      "database_purpose editorial_asset_descriptor editorial_finding editorial_finding_resolution editorial_media "
                      "editorial_presentation editorial_publication_event editorial_qa_gate editorial_revision_asset "
                      "editorial_workflow_event learning_test_clock lesson_activity lesson_activity_competency lesson_revision "
                      "lesson_slot lesson_slot_tag monthly_package owner_decision owner_decision_attestation owner_visibility_change "
                      "package_revision published_lesson shared_rule staff_guard"),
        ("retained", "activity_event audit_event auth_account auth_email_verification_use auth_mfa_operator_authorization "
                     "auth_mfa_state auth_security_state auth_step_up auth_user child_enrollment child_grant child_profile household "
                     "household_invitation household_membership invitation_child_grant learning_session mail_outbox observation "
                     "session_day_binding staff_role_grant"),
        ("volatile", "auth_mfa_challenge auth_mfa_pending_factor auth_rate_limit auth_session auth_session_permit auth_two_factor "
                     "auth_verification idempotency_record")):
    for _n in _names.split():
        TABLE_CLASS[_n] = _cls

V1_WRITE = re.compile(
    r"(?:ALTER\s+TABLE\s+(?:ONLY\s+)?(?:IF\s+EXISTS\s+)?|DROP\s+(?:TABLE|FUNCTION|TRIGGER|POLICY|INDEX|VIEW|RULE)\s+(?:IF\s+EXISTS\s+)?(?:\S+\s+ON\s+)?|"
    r"TRUNCATE\s+(?:TABLE\s+)?|UPDATE\s+(?:ONLY\s+)?|DELETE\s+FROM\s+(?:ONLY\s+)?|INSERT\s+INTO\s+|"
    r"CREATE\s+(?:OR\s+REPLACE\s+)?(?:TRIGGER|POLICY)\s+\S+\s+(?:.*?\s)?ON\s+|CREATE\s+(?:OR\s+REPLACE\s+)?RULE\s+\S+\s+AS\s+ON\s+\w+\s+TO\s+|"
    r"CREATE\s+OR\s+REPLACE\s+FUNCTION\s+|ALTER\s+(?:FUNCTION|VIEW|SEQUENCE|TYPE|POLICY\s+\S+\s+ON)\s+|"
    r"(?:GRANT|REVOKE)\s+.*?\s+ON\s+(?:TABLE\s+|FUNCTION\s+)?|"
    # review #14 N3: MERGE, COPY, new tables / indexes in public
    r"MERGE\s+INTO\s+(?:ONLY\s+)?|COPY\s+(?:ONLY\s+)?(?=[\"a-z_])|"
    r"CREATE\s+(?:(?:GLOBAL|LOCAL)\s+)?(?:UNLOGGED\s+|TEMP(?:ORARY)?\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?|"
    r"CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:(?:IF\s+NOT\s+EXISTS\s+)?(?!ON\b)\S+\s+)?ON\s+(?:ONLY\s+)?)"
    r"\"?([a-z_][a-z0-9_]*)\"?(?:\.\"?([a-z_][a-z0-9_]*)\"?)?", re.I | re.S)
# Statements that change V1 security whatever object they name.
V1_ALWAYS = re.compile(r"(?:ALTER\s+DEFAULT\s+PRIVILEGES|CREATE\s+(?:OR\s+REPLACE\s+)?EVENT\s+TRIGGER|ALTER\s+EVENT\s+TRIGGER|ALTER\s+ROLE|"
                       r"ALTER\s+DATABASE|ALTER\s+SCHEMA\s+\"?(?:public|drizzle)\b|SECURITY\s+LABEL|ALTER\s+SYSTEM|"
                       r"DROP\s+OWNED|REASSIGN\s+OWNED)", re.I)
# review #14 N3: data-modifying CTEs (WITH … INSERT/UPDATE/DELETE/MERGE) and calls of public / unqualified functions at
# migration time (SELECT f(…) / PERFORM f(…)): the function may write V1 data. Calls are a warning class (« call: »).
CREATE_IN_PUBLIC = re.compile(r"CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:TEMP|TEMPORARY|RECURSIVE|MATERIALIZED)\s+)*(?:VIEW|SEQUENCE|FUNCTION|PROCEDURE)\s+"
                              r"(?:IF\s+NOT\s+EXISTS\s+)?\"?([a-z_][a-z0-9_]*)\"?(?:\.\"?([a-z_][a-z0-9_]*)\"?)?", re.I)
DML_ANY = re.compile(r"\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM|MERGE\s+INTO)\s+(?:ONLY\s+)?\"?([a-z_][a-z0-9_]*)\"?(?:\.\"?([a-z_][a-z0-9_]*)\"?)?", re.I)
CALL_ANY = re.compile(r"(?<![\w.\"])(?:\"?([a-z_][a-z0-9_]*)\"?\.)?\"?([a-z_][a-z0-9_]*)\"?\s*\(", re.I)
SQL_WORDS = {"select", "perform", "coalesce", "count", "exists", "in", "values", "nullif", "greatest", "least", "cast", "row",
             "array", "any", "all", "not", "and", "or", "from", "where", "on", "as", "case", "when", "then", "else", "filter", "over"}
GRANT_SCHEMA = re.compile(r"(?:GRANT|REVOKE)\s+.*?\s+ON\s+(SCHEMA|DATABASE|ALL\s+\w+\s+IN\s+SCHEMA|SEQUENCE)\s+(.*?)\s+(?:TO|FROM)\s", re.I | re.S)
GRANT_ROLE = re.compile(r"(?:GRANT|REVOKE)\s+(?:(?!\bON\b)[\s\S])*?\s(?:TO|FROM)\s", re.I)
DO_BLOCK = re.compile(r"\bDO\s+(?:LANGUAGE\s+\w+\s+)?\$([a-z_0-9]*)\$([\s\S]*?)\$\1\$", re.I)
PLPGSQL_LEAD = re.compile(r"^(?:\s*(?:BEGIN|DECLARE[\s\S]*?BEGIN|THEN|ELSE|ELSIF[\s\S]*?THEN|LOOP|END\s+IF|END\s+LOOP|EXCEPTION\s+WHEN[\s\S]*?THEN|IF[\s\S]*?THEN)\b)+", re.I)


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


def _stmt_touch(stmt):
    st = stmt.strip()
    if not st:
        return False
    if V1_ALWAYS.match(st):
        return True
    m = GRANT_SCHEMA.match(st)
    if m and re.match(r"^\s*(GRANT|REVOKE)\b", st, re.I):
        kind = m.group(1).upper()
        if kind == "DATABASE":
            return True
        names = [n.strip().strip('"').lower() for n in m.group(2).split(",")]
        if kind == "SEQUENCE":  # an unqualified or public sequence
            return any("." not in n or n.startswith("public.") for n in names)
        # a schema-level privilege on public/drizzle (USAGE / CREATE / ALL … IN SCHEMA) changes V1 security
        return any(n in ("public", "drizzle") for n in names)
    if re.match(r"^\s*(GRANT|REVOKE)\b", st, re.I) and GRANT_ROLE.match(st):
        return True  # GRANT role TO role / REVOKE role FROM role (no ON): a membership change
    if re.match(r"^\s*WITH\b", st, re.I):
        for m in DML_ANY.finditer(st):
            schema = m.group(1) if m.group(2) else None
            if schema is None or schema.lower() == "public":
                return True
        return False
    m = V1_WRITE.match(st)
    if m:
        schema = m.group(1) if m.group(2) else None
        if schema is None or schema.lower() == "public":
            return True
    # review #15: new views / sequences / functions / procedures in public (additive objects in the V1 schema; the catalog
    # compare also sees them): « create: » class.
    m = CREATE_IN_PUBLIC.match(st)
    if m and (m.group(2) is None or m.group(1).lower() == "public"):
        return "create"
    nolit = re.sub(r"'(?:[^']|'')*'", "''", st)
    # CALL proc(): a procedure of public or unqualified (« call: »).
    m = re.match(r"^\s*CALL\s+\"?([a-z_][a-z0-9_]*)\"?(?:\.\"?([a-z_][a-z0-9_]*)\"?)?\s*\(", nolit, re.I)
    if m:
        return "call" if (m.group(2) is None or m.group(1).lower() == "public") else False
    # A write to a V2 table that calls an explicitly public-qualified function (« call: »; unqualified built-ins are
    # too common in V2 writes to list).
    if re.match(r"^\s*(?:INSERT|UPDATE|DELETE|MERGE)\b", nolit, re.I) and re.search(r"(?<![\w.\"])\"?public\"?\.\"?[a-z_][a-z0-9_]*\"?\s*\(", nolit, re.I):
        return "call"
    if re.match(r"^\s*(?:SELECT|PERFORM)\b", st, re.I):
        for c in CALL_ANY.finditer(re.sub(r"'(?:[^']|'')*'", "''", st)):  # not inside string literals
            schema, name = c.group(1), c.group(2).lower()
            if schema is None and name in SQL_WORDS:
                continue
            if schema is None or schema.lower() == "public":
                return "call"
    return False


def v1_touches(text):
    """Statements of one migration that may change a public (V1) object or V1 security: writes / DDL on public.* or an
    unqualified table, rules, triggers, policies, schema / database privileges on public or drizzle, default privileges,
    role memberships and attributes, event triggers. DO blocks run AT MIGRATION TIME: their bodies are scanned too
    (statement heads, best effort; dynamic SQL in EXECUTE strings is not parsed). Function bodies run later, under their
    own guards, and are not scanned."""
    text = re.sub(r"--[^\n]*", "", text)
    hits = []
    for m in DO_BLOCK.finditer(text):
        for stmt in m.group(2).split(";"):
            st = PLPGSQL_LEAD.sub("", stmt.strip())
            t = _stmt_touch(st)
            if t:
                hits.append(("DO %s: " % t if isinstance(t, str) else "DO: ") + re.sub(r"\s+", " ", st.strip())[:132])
    heads = re.sub(r"\$([a-z_0-9]*)\$[\s\S]*?\$\1\$", "$$", text, flags=re.I)
    for stmt in heads.split(";"):
        t = _stmt_touch(stmt)
        if t:
            hits.append((t + ": " if isinstance(t, str) else "") + re.sub(r"\s+", " ", stmt.strip())[:140])
    return hits


def psql(dbname, script, timeout=120):
    r = subprocess.run(["psql", "-X", "-q", "-w", "-d", dbname], input=script, capture_output=True, text=True, timeout=timeout,
                       env=dict(os.environ, PGAPPNAME="teka-v2-migration-preflight", PGOPTIONS="-c default_transaction_read_only=on"))
    if r.returncode != 0:
        raise RuntimeError("psql_failed")  # the stderr may hold the connection string: never printed
    return r.stdout


def visible(state, t):
    """Can this session read every row of public.<t>? (SELECT privilege, and RLS does not filter it for this role.)"""
    info = state["tables"].get(t) or {}
    role = state.get("role") or {}
    return bool(info.get("select")) and (bool(role.get("superuser")) or bool(role.get("bypassRls")) or not info.get("rls"))


def capture(dbname):
    out = psql(dbname, STATE_SQL)
    lines = [l for l in out.splitlines() if l.startswith("{")]
    if len(lines) != 1:
        raise RuntimeError("state_shape")
    state = json.loads(lines[0])
    for t in state["tables"]:
        if not re.match(r"^[a-z_][a-z0-9_]*\Z", t):
            raise RuntimeError("table_name_shape")
    state["v1"]["schemaDigest"] = hashlib.sha256("\n".join("%s %s" % kv for kv in sorted(state["v1"]["items"].items())).encode()).hexdigest()
    counts, digests, hidden = {}, {}, []
    stmts = []
    for t in sorted(state["tables"]):
        if not visible(state, t):
            hidden.append(t)
            continue
        if TABLE_CLASS.get(t) == "reference":  # exact content: V1 never writes these while serving
            stmts.append("SELECT 'public.%s', pg_catalog.count(*), pg_catalog.md5(coalesce(pg_catalog.string_agg(x::text, E'\\n' ORDER BY x::text), '')) FROM public.\"%s\" x;\n" % (t, t))
        elif TABLE_CLASS.get(t) == "retained":  # under traffic: the count only (no content)
            stmts.append("SELECT 'public.%s', pg_catalog.count(*), '' FROM public.\"%s\";\n" % (t, t))
    if stmts:
        for l in psql(dbname, COUNTS_PREFIX + "".join(stmts) + "COMMIT;\n", timeout=600).splitlines():
            if l.count("|") == 2:
                k, v, d = l.split("|")
                counts[k] = int(v)
                if d:
                    digests[k] = d
    state["v1"]["rowCounts"] = counts      # retained + reference tables this session can fully read
    state["v1"]["rowDigests"] = digests    # reference tables only
    state["v1"]["rowsNotVisible"] = hidden  # RLS-filtered or not granted: compared through the statistics counters only
    return state


def tree_digest(tree):
    """sha256 over the ordered 'tag sha256' lines of the release tree's journal: pins every pending migration file."""
    return hashlib.sha256("".join("%s %s\n" % (c["tag"], c["hash"]) for c in tree).encode()).hexdigest()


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
    td = tree_digest(tree)
    if getattr(opts, "expect_tree_digest", None) and td != opts.expect_tree_digest:
        blockers.append("tree_digest_is_not_expected")  # a pending (or applied) file differs from the reviewed release
    elif not getattr(opts, "expect_tree_digest", None):
        warnings.append("tree_not_pinned (pass --expect-tree-digest from the reviewed release)")
    if opts.expect_purpose and state.get("purposeClass") != opts.expect_purpose:
        blockers.append("purpose_class_is_not_expected:%s" % state.get("purposeClass"))
    role = state.get("role") or {}
    if not (role.get("superuser") or role.get("readAllStats")):
        blockers.append("session_stats_not_visible (grant pg_read_all_stats: other roles' open transactions are hidden)")
    unclassified = sorted(t for t in (state.get("tables") or {}) if t not in TABLE_CLASS)
    if unclassified:
        blockers.append("v1_table_not_classified:" + ",".join(unclassified))
    hidden = sorted(t for t in (state.get("tables") or {}) if not visible(state, t))
    if hidden:
        warnings.append("rows_not_visible_to_this_role:%d (compared through statistics counters only)" % len(hidden))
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
    return {"appliedCount": n, "appliedHead": head, "treeCount": len(tree), "treeFinalTag": tree[-1]["tag"], "treeDigest": td,
            "pending": [{"tag": c["tag"], "sha256": c["hash"]} for c in pending], "v1Touches": touches, "blockers": blockers,
            "warnings": warnings}


def compare(before, after, accept_acl=(), accept_items=()):
    """Two captures around the migration, while V1 SERVES (FIRST-RELEASE-PROCEDURE step 8).
    HARD (schema / security): every V1 catalog item (columns, constraints, indexes, triggers incl. enabled state, rules,
    policies, RLS, owners and ACLs, schema ACLs, default privileges, Teka role attributes and memberships, event
    triggers, database ACL) and every public function: identical; added public functions are listed (additive); a
    privilege-only function change or a catalog item change is a problem unless named (--accept-privilege-change /
    --accept-change, reviewed list).
    DATA (meaningful under traffic, per TABLE_CLASS, from the statistics counters, which RLS does not filter):
      reference  no insert / update / delete, same storage (no truncate / rewrite), same content where readable
      retained   no delete, same storage, row count not lower where readable
      volatile   same storage
    The counters are only comparable if the server did not restart and the statistics were not reset in between."""
    b, a = before["state"], after["state"]
    problems, data = [], {"checked": 0, "notVisible": []}
    ib, ia = b["v1"].get("items"), a["v1"].get("items")
    if ib is None or ia is None:
        problems.append("catalog_items_missing")
        ib, ia = ib or {}, ia or {}
    item_changes = {"added": sorted(k for k in ia if k not in ib), "removed": sorted(k for k in ib if k not in ia),
                    "changed": sorted(k for k in ib if k in ia and ib[k] != ia[k])}
    unaccepted = sorted(k for v in item_changes.values() for k in v if k not in accept_items)
    if unaccepted:
        problems.append("v1_catalog_changed:" + ",".join(unaccepted[:40]) + (" …(+%d)" % (len(unaccepted) - 40) if len(unaccepted) > 40 else ""))
    fb, fa = b["v1"]["functions"], a["v1"]["functions"]
    changed = sorted(f for f in fb if f in fa and fb[f].split(" acl:")[0] != fa[f].split(" acl:")[0])
    acl = sorted(f for f in fb if f in fa and f not in changed and fb[f] != fa[f])
    unacc = [f for f in acl if f not in accept_acl]
    if unacc:
        problems.append("v1_function_privileges_changed:" + ",".join(unacc))
    removed = sorted(f for f in fb if f not in fa)
    added = sorted(f for f in fa if f not in fb)
    # Review #14 N2: a new public function that shares its NAME with a V1 function is an overload: it can change which
    # function an unqualified V1 call resolves to. Additive functions with new names stay allowed (listed).
    v1_names = {f.split("(")[0] for f in fb}
    overloads = sorted(f for f in added if f.split("(")[0] in v1_names and "overload " + f.split("(")[0] not in accept_items)
    if overloads:
        problems.append("v1_function_overload_added:" + ",".join(overloads))
    if changed:
        problems.append("v1_functions_changed:" + ",".join(changed))
    if removed:
        problems.append("v1_functions_removed:" + ",".join(removed))
    if b.get("database") != a.get("database"):
        problems.append("different_databases")
    if not (b.get("capturedAt", "") < a.get("capturedAt", "")):
        problems.append("before_is_not_earlier_than_after")
    if (b.get("stats") or {}) != (a.get("stats") or {}) or not b.get("stats"):
        problems.append("statistics_not_continuous (server restart or stats reset between the captures: data check impossible)")
    tb, ta = b.get("tables") or {}, a.get("tables") or {}
    for t in sorted(set(tb) | set(ta)):
        cls = TABLE_CLASS.get(t)
        if t not in tb or t not in ta:
            problems.append("v1_table_%s:%s" % ("added" if t in ta else "removed", t))
            continue
        if cls is None:
            problems.append("v1_table_not_classified:" + t)
            continue
        x, y = tb[t], ta[t]
        data["checked"] += 1
        if x["filenode"] != y["filenode"]:
            problems.append("v1_table_rewritten_or_truncated:" + t)
        if cls == "reference" and (y["ins"] - x["ins"] or y["upd"] - x["upd"] or y["del"] - x["del"]):
            problems.append("v1_reference_table_written:%s(+%d ins,+%d upd,+%d del)" % (t, y["ins"] - x["ins"], y["upd"] - x["upd"], y["del"] - x["del"]))
        if cls == "retained" and y["del"] - x["del"]:
            problems.append("v1_retained_rows_deleted:%s(%d)" % (t, y["del"] - x["del"]))
        k = "public." + t
        vb, va = k in b["v1"].get("rowCounts", {}), k in a["v1"].get("rowCounts", {})
        if vb != va:
            problems.append("row_visibility_differs:" + t)
        elif not vb:
            data["notVisible"].append(t)
        else:
            if cls == "retained" and a["v1"]["rowCounts"][k] < b["v1"]["rowCounts"][k]:
                problems.append("v1_retained_row_count_lower:" + t)
            if cls == "reference" and b["v1"].get("rowDigests", {}).get(k) != a["v1"].get("rowDigests", {}).get(k):
                problems.append("v1_reference_content_changed:" + t)
    jb, ja = b.get("journal") or [], a.get("journal") or []
    if ja[:len(jb)] != jb:
        problems.append("journal_prefix_changed")
    return {"schema": SCHEMA + "#compare/2", "v1Unchanged": not problems, "journalAppended": len(ja) - len(jb),
            "newSchemas": sorted(set(a["schemas"]) - set(b["schemas"])), "catalogChanges": item_changes,
            "acceptedCatalogChanges": sorted(k for v in item_changes.values() for k in v if k in accept_items),
            "publicFunctionsAdded": added, "publicFunctionPrivilegesChanged": acl, "acceptedPrivilegeChanges": sorted(set(acl) & set(accept_acl)),
            "data": data, "problems": problems}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dbname")
    ap.add_argument("--repo", default=os.path.abspath(os.path.join(HERE, "..", "..", "..")))
    ap.add_argument("--expect-applied")
    ap.add_argument("--expect-final-tag")
    ap.add_argument("--expect-purpose")
    ap.add_argument("--out")
    ap.add_argument("--allow-empty", action="store_true", help="a target without any migration journal (a fresh database)")
    ap.add_argument("--expect-tree-digest", help="treeDigest of the reviewed release tree (pins every migration file, pending ones included)")
    ap.add_argument("--compare", nargs=2, metavar=("BEFORE", "AFTER"))
    ap.add_argument("--accept-change", action="append", default=[], help="a reviewed V1 catalog item key that the migration changes")
    ap.add_argument("--accept-privilege-change", action="append", default=[],
                    help="a public function whose privileges (only) a reviewed migration changes, e.g. 'teka_ctx_user()' (0029)")
    a = ap.parse_args(argv)
    if a.compare:
        docs = []
        for p in a.compare:
            with open(p, encoding="utf-8") as fh:
                docs.append(json.load(fh))
        res = compare(*docs, accept_acl=tuple(a.accept_privilege_change), accept_items=tuple(a.accept_change))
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
