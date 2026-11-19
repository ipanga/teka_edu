#!/usr/bin/env python3
"""Teka Edu: cross-cluster PostgreSQL recovery broker, FENCED lane only (python3 -I, stdlib only).

PREPARED AND LAB-TESTED ONLY. Every real use needs the owner's separate authorisation for that incident. The bounded
claim is: a FENCED source (write-excluded and machine-attested before AND after its custom-format dump, with equal
digests) can be adopted into a NEW, EMPTY teka_production on another PostgreSQL 17 cluster with its exact content,
schema, ACLs, RLS and history, a FRESH seal derived by the unchanged 0023 guard, and every bearer session, step-up,
challenge and reset invalidated. Anything else (unplanned total loss, unknown interval, missing / unequal / attested-
only evidence) is HOLD: no adoption; the existing closed quarantine rehearsal (teka_restore_rehearsal.py) is the only
supported use of such a backup. Nothing here claims that an unplanned total loss is recoverable without data loss.

Verbs (deploy/ovh/backup/RECOVERY_RUNBOOK.md has the full procedure):
  fence-identity   SOURCE DB VPS, root -> `runuser -u postgres -- psql` (peer), READ ONLY: fence state, catalog,
                   globals, journal and content digests. Run at T_dump, T_final (and T_open). Counts/digests only.
  write-recovery-point   OWNER MAC: unsigned S1 record from two fence records + the plaintext custom archive + the
                   ciphertext. Refuses unless both are fenced and every digest is equal (HOLD otherwise).
  decrypt          OWNER MAC: ciphertext SHA-256 == S1 BEFORE `age -d`; `zstd -d`; plaintext SHA-256 == S1.
  build-bundle     OWNER MAC (local Docker, offline containers): trusted reference schema from the exact migrations,
                   archive inventory check, data-only quarantine restore as a non-superuser, data extraction.
  prepare-target   TARGET DB host, root: empty teka_production, role model, closed HBA; emits sysid + fresh nonce.
  write-target-authorization   OWNER MAC: unsigned S2 record (single use, <= 6 h, bound to everything above).
  adopt            TARGET DB host, root: verifies S1 + S2 (pinned owner Ed25519, dedicated namespaces), private
                   copy of the bundle, consumes S2 durably, then ONE psql transaction as teka_migrator.
  verify           TARGET, read-only: committed digests, seal binding, RLS probe without context, closed HBA.
  open-check       TARGET, read-only: verify PASS + a T_open fence record equal to T_final + token TTLs elapsed.
                   It only prints OPEN_READY or HOLD; opening the HBA line / switching the web is the owner's act.
  status           read-only: receipts, consumed markers and the committed / empty state of the target.

Exit: 0 PASS / ADOPTABLE / OPEN_READY | 2 usage | 3 refused, FAIL or HOLD.
Test mode (disposable only): TEKA_DBREC_TEST_ROOT=<dir holding .teka-dbrec-disposable> allows non-root, a state dir
and config under that root, injected psql runners and fault injection; every receipt says test_mode=true.
"""
from __future__ import annotations

import base64
import datetime as dt
import errno
import fcntl
import hashlib
import json
import os
import re
import secrets
import shlex
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import time
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

# --------------------------------------------------------------------------------------------------- constants
TOOL = "teka-db-recovery/1"
DATABASE = "teka_production"
MIGRATOR = "teka_migrator"
ROLES = ("teka_app", "teka_authz", "teka_editor", "teka_migrator")
PRINCIPAL = "teka-db-recovery-owner"
NS_POINT = "teka-db-recovery-point@v1"
NS_TARGET = "teka-db-recovery-target@v1"
SCHEMA_FENCE = "teka-db-fence-identity/1"
SCHEMA_POINT = "teka-db-recovery-point/1"
SCHEMA_TARGET = "teka-db-recovery-target/1"
SCHEMA_BUNDLE = "teka-db-recovery-bundle/1"
SCHEMA_PREPARED = "teka-db-recovery-prepared/1"
SCHEMA_RECEIPT = "teka-db-recovery-receipt/1"
PLAN_ID = "teka-recovery-reconcile/1"
INTERVAL_FENCED = "fenced_equal"
TARGET_STATEMENT = "I authorise one adoption of this fenced recovery point into this empty target."
IMAGE = "postgres:17.11-bookworm"
IMAGE_ID = "sha256:858bb5e98eed02eb8cafbcdc007f9a65d1b613972028944a8ec2133ccaf80d27"
STATE_DIR = "/var/lib/teka-db-recovery"
CONF_PATH = "/etc/teka-db-recovery/recovery.conf"
SSH_KEYGEN = "/usr/bin/ssh-keygen"
MAX_AUTH_HOURS = 6
# Pinned to src/server/auth/auth.ts (VERIFICATION_EXPIRES_IN_SECONDS, RESET_EXPIRES_IN_SECONDS) by the unit tests.
EMAIL_VERIFICATION_TTL_SECONDS = 24 * 60 * 60
RESET_TTL_SECONDS = 30 * 60
TEST_MARKER = ".teka-dbrec-disposable"
ADVISORY_KEY = 7350917240183  # constant, recovery transaction only
SYSTEM_SCHEMAS_SQL = "('pg_catalog', 'information_schema', 'pg_toast')"

HEX64 = re.compile(r"^[0-9a-f]{64}\Z")
HEX32 = re.compile(r"^[0-9a-f]{32}\Z")
SYSID = re.compile(r"^[1-9][0-9]{0,19}\Z")
IDENT = re.compile(r"^[a-z_][a-z0-9_]{0,62}\Z")
QUALIFIED = re.compile(r"^(public|drizzle)\.[a-z_][a-z0-9_]{0,62}\Z")
INT = re.compile(r"^-?[0-9]{1,19}\Z")
HOSTNAME = re.compile(r"^[a-z0-9][a-z0-9.-]{0,252}\Z")
UTC_TS = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\Z")
TOC_LINE = re.compile(r"^(\d+); (\d+) (\d+) (.+)\Z")
TOC_DATA = re.compile(r"^(TABLE DATA|SEQUENCE SET) (public|drizzle) ([a-z_][a-z0-9_]{0,62}) ([a-z_][a-z0-9_]{0,62})\Z")
DATA_LIKE = re.compile(r"^(TABLE DATA|SEQUENCE SET|BLOB|BLOBS|BLOB DATA|LARGE OBJECT|LARGE OBJECTS|MATERIALIZED VIEW DATA) ")
ALLOWED_SIGNERS_RE = re.compile(r'^teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1" '
                                r'ssh-ed25519 ([A-Za-z0-9+/]{68})(?: [A-Za-z0-9@._-]{1,64})?\n?\Z')
ED25519_BLOB_PREFIX = b"\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20"
SIGNATURE_RE = re.compile(r"^-----BEGIN SSH SIGNATURE-----\n(?:[A-Za-z0-9+/=]{1,76}\n){1,40}-----END SSH SIGNATURE-----\n?\Z")
SIG_LIMIT = 8 * 1024
RECORD_LIMIT = 4 * 1024 * 1024

# Owners that a trusted reference TOC entry may have, and the role the recovery session takes to replay it.
OWNER_ROLE = {"teka_migrator": None, "pg_database_owner": None, "teka_authz": "teka_authz", "teka_editor": "teka_editor"}

# Tables whose data enters BEFORE the seal (the 0023 guard requires the accepted curriculum and the staff_guard
# singleton and refuses any account, session, grant, content, decision, mail or audit row).
PRE_SEAL_TABLES = ("public.curriculum_revision", "public.staff_guard")
SEAL_TABLE = "public.database_purpose"
# The fixed reconciliation plan teka-recovery-reconcile/1 (parameter-free; runs BEFORE any trigger, policy or FK
# exists, after the loaded content was proven equal to the signed recovery point).
EMPTIED_TABLES = ("public.auth_mfa_pending_factor", "public.auth_session_permit", "public.auth_step_up",
                  "public.auth_mfa_challenge", "public.auth_session", "public.auth_verification")
MUST_BE_EMPTY = ("public.auth_mfa_operator_authorization", "public.learning_test_clock")
RECONCILED_TABLES = EMPTIED_TABLES + ("public.household_invitation",)
RECONCILE_SQL = """-- teka-recovery-reconcile/1 (fixed; no parameter; reviewed with the broker)
DO $teka_reconcile$
BEGIN
  IF EXISTS (SELECT 1 FROM public.auth_mfa_operator_authorization) OR EXISTS (SELECT 1 FROM public.learning_test_clock) THEN
    RAISE EXCEPTION USING ERRCODE = 'TR030', MESSAGE = 'teka_recovery:TR030';
  END IF;
END
$teka_reconcile$;
DELETE FROM public.auth_mfa_pending_factor;
DELETE FROM public.auth_session_permit;
DELETE FROM public.auth_step_up;
DELETE FROM public.auth_mfa_challenge;
DELETE FROM public.auth_session;
DELETE FROM public.auth_verification;
UPDATE public.household_invitation SET status = 'expired', retired_at = pg_catalog.now() WHERE status = 'pending';
"""

# Provisioning statements replayed in the disposable reference / quarantine clusters. Each line is asserted (unit
# test) to appear verbatim in deploy/ovh/db/provision-teka-production.sql, so the reference role model IS the
# reviewed production one (passwords, SSL and the interactive steps are not reproduced).
PROVISION_SQL = [
    "CREATE ROLE teka_migrator WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT 3;",
    "CREATE ROLE teka_app      WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 12;",
    "CREATE ROLE teka_authz    WITH NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;",
    "CREATE ROLE teka_editor   WITH NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;",
    "GRANT teka_authz  TO teka_migrator WITH INHERIT FALSE, SET TRUE, ADMIN FALSE;",
    "GRANT teka_editor TO teka_migrator WITH INHERIT FALSE, SET TRUE, ADMIN FALSE;",
    "CREATE DATABASE teka_production OWNER teka_migrator ENCODING 'UTF8' TEMPLATE template0 CONNECTION LIMIT 16;",
    "REVOKE ALL ON DATABASE teka_production FROM PUBLIC;",
    "GRANT CONNECT, TEMPORARY ON DATABASE teka_production TO teka_migrator;",
    "GRANT CONNECT ON DATABASE teka_production TO teka_app;",
    "ALTER ROLE teka_app IN DATABASE teka_production SET statement_timeout = '15s';",
    "ALTER ROLE teka_app IN DATABASE teka_production SET lock_timeout = '5s';",
    "ALTER ROLE teka_app IN DATABASE teka_production SET idle_in_transaction_session_timeout = '30s';",
    "ALTER ROLE teka_migrator IN DATABASE teka_production SET lock_timeout = '30s';",
    "ALTER ROLE teka_migrator IN DATABASE teka_production SET idle_in_transaction_session_timeout = '5min';",
]

# Session settings that make row text canonical (digest inputs). Used by every manifest computation.
CANONICAL_SETTINGS = ("DateStyle = 'ISO, YMD'", "IntervalStyle = 'postgres'", "TimeZone = 'UTC'", "extra_float_digits = 3",
                      "bytea_output = 'hex'", "search_path = pg_catalog")


def _acl(expr: str, kind: str, owner: str) -> str:
    """Effective-privilege text of an ACL (grant order independent; NULL = the kind's default)."""
    return ("(SELECT coalesce(pg_catalog.string_agg(z.t, ',' ORDER BY z.t), '') FROM (SELECT pg_catalog.format('%%s>%%s:%%s:%%s', "
            "CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(e.grantee)::text END, "
            "pg_catalog.pg_get_userbyid(e.grantor), e.privilege_type, e.is_grantable) AS t "
            "FROM pg_catalog.aclexplode(coalesce(%s, pg_catalog.acldefault('%s', %s))) e) z)" % (expr, kind, owner))


# The catalog sections. Each yields one text line per object; the section digest is sha256 over its sorted lines.
# Fence knobs (rolcanlogin, rolconnlimit, datconnlimit) are deliberately NOT part of the digests.
_NS = "(SELECT n.oid FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('public', 'drizzle'))"
CATALOG_SECTIONS: List[Tuple[str, str]] = [
    ("schemas", "SELECT pg_catalog.concat_ws('|', n.nspname, pg_catalog.pg_get_userbyid(n.nspowner), %s) FROM pg_catalog.pg_namespace n "
                "WHERE n.nspname NOT IN %s AND n.nspname !~ '^pg_(toast_)?temp_'" % (_acl("n.nspacl", "n", "n.nspowner"), SYSTEM_SCHEMAS_SQL)),
    ("relations", "SELECT pg_catalog.concat_ws('|', n.nspname, c.relname, c.relkind, pg_catalog.pg_get_userbyid(c.relowner), c.relpersistence, "
                  "c.relrowsecurity, c.relforcerowsecurity, coalesce(pg_catalog.array_to_string(c.reloptions, ','), ''), c.relreplident, c.relispartition, "
                  "%s) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
                  "WHERE n.nspname NOT IN %s AND n.nspname !~ '^pg_(toast_)?temp_' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'c')"
                  % (_acl("c.relacl", "r", "c.relowner"), SYSTEM_SCHEMAS_SQL)),
    ("columns", "SELECT pg_catalog.concat_ws('|', n.nspname, c.relname, pg_catalog.row_number() OVER (PARTITION BY a.attrelid ORDER BY a.attnum), a.attname, "
                "pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull, coalesce(pg_catalog.pg_get_expr(d.adbin, d.adrelid), ''), a.attidentity, "
                "a.attgenerated, coalesce((SELECT co.collname FROM pg_catalog.pg_collation co WHERE co.oid = a.attcollation), ''), "
                "(SELECT coalesce(pg_catalog.string_agg(z.t, ',' ORDER BY z.t), '') FROM (SELECT pg_catalog.format('%%s>%%s:%%s:%%s', "
                "CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(e.grantee)::text END, pg_catalog.pg_get_userbyid(e.grantor), "
                "e.privilege_type, e.is_grantable) AS t FROM pg_catalog.aclexplode(a.attacl) e) z)) "
                "FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
                "LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum "
                "WHERE n.nspname NOT IN %s AND n.nspname !~ '^pg_(toast_)?temp_' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'c') AND a.attnum > 0 AND NOT a.attisdropped"
                % SYSTEM_SCHEMAS_SQL),
    ("sequences", "SELECT pg_catalog.concat_ws('|', n.nspname, c.relname, pg_catalog.format_type(s.seqtypid, NULL), s.seqstart, s.seqincrement, s.seqmax, "
                  "s.seqmin, s.seqcache, s.seqcycle, coalesce((SELECT dc.relname || '.' || da.attname FROM pg_catalog.pg_depend dp "
                  "JOIN pg_catalog.pg_class dc ON dc.oid = dp.refobjid JOIN pg_catalog.pg_attribute da ON da.attrelid = dp.refobjid AND da.attnum = dp.refobjsubid "
                  "WHERE dp.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND dp.objid = c.oid AND dp.deptype IN ('a', 'i') "
                  "AND dp.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass LIMIT 1), '')) "
                  "FROM pg_catalog.pg_sequence s JOIN pg_catalog.pg_class c ON c.oid = s.seqrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace"),
    ("constraints", "SELECT pg_catalog.concat_ws('|', n.nspname, coalesce(rc.relname, ''), coalesce(ty.typname, ''), k.conname, k.contype, "
                    "pg_catalog.pg_get_constraintdef(k.oid, true), k.condeferrable, k.condeferred, k.convalidated, k.connoinherit) "
                    "FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_namespace n ON n.oid = k.connamespace "
                    "LEFT JOIN pg_catalog.pg_class rc ON rc.oid = k.conrelid LEFT JOIN pg_catalog.pg_type ty ON ty.oid = k.contypid "
                    "WHERE n.nspname NOT IN %s AND n.nspname !~ '^pg_(toast_)?temp_'" % SYSTEM_SCHEMAS_SQL),
    ("indexes", "SELECT pg_catalog.pg_get_indexdef(i.indexrelid) FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid "
                "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname NOT IN %s AND n.nspname !~ '^pg_(toast_)?temp_'" % SYSTEM_SCHEMAS_SQL),
    ("triggers", "SELECT pg_catalog.concat_ws('|', c.relname, t.tgname, pg_catalog.pg_get_triggerdef(t.oid, false), t.tgenabled) "
                 "FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
                 "WHERE NOT t.tgisinternal AND n.nspname NOT IN %s" % SYSTEM_SCHEMAS_SQL),
    ("policies", "SELECT pg_catalog.concat_ws('|', c.relname, p.polname, p.polcmd, p.polpermissive, "
                 "(SELECT pg_catalog.string_agg(CASE WHEN r = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(r)::text END, ',' ORDER BY 1) FROM pg_catalog.unnest(p.polroles) r), "
                 "coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), ''), coalesce(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), '')) "
                 "FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid = p.polrelid"),
    ("functions", "SELECT pg_catalog.concat_ws('|', n.nspname, p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid), "
                  "pg_catalog.pg_get_function_result(p.oid), p.prokind, p.prosecdef, p.provolatile, p.proisstrict, p.proleakproof, p.proparallel, "
                  "coalesce(pg_catalog.array_to_string(p.proconfig, ','), ''), l.lanname, pg_catalog.pg_get_userbyid(p.proowner), %s, "
                  "pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(p.prosrc, ''), 'UTF8')), 'hex')) "
                  "FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace JOIN pg_catalog.pg_language l ON l.oid = p.prolang "
                  "WHERE n.nspname NOT IN %s AND n.nspname !~ '^pg_(toast_)?temp_'" % (_acl("p.proacl", "f", "p.proowner"), SYSTEM_SCHEMAS_SQL)),
    ("types", "SELECT pg_catalog.concat_ws('|', n.nspname, t.typname, t.typtype, pg_catalog.pg_get_userbyid(t.typowner), "
              "coalesce(pg_catalog.format_type(nullif(t.typbasetype, 0), NULL), ''), t.typnotnull, coalesce(t.typdefault, ''), "
              "coalesce((SELECT pg_catalog.string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) FROM pg_catalog.pg_enum e WHERE e.enumtypid = t.oid), '')) "
              "FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace "
              "WHERE n.nspname NOT IN %s AND n.nspname !~ '^pg_(toast_)?temp_' AND t.typrelid = 0 AND t.typcategory <> 'A'" % SYSTEM_SCHEMAS_SQL),
    ("views", "SELECT pg_catalog.concat_ws('|', n.nspname, c.relname, pg_catalog.pg_get_viewdef(c.oid)) FROM pg_catalog.pg_class c "
              "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('v', 'm') AND n.nspname NOT IN %s" % SYSTEM_SCHEMAS_SQL),
    ("rules", "SELECT pg_catalog.concat_ws('|', c.relname, r.rulename, pg_catalog.pg_get_ruledef(r.oid)) FROM pg_catalog.pg_rewrite r "
              "JOIN pg_catalog.pg_class c ON c.oid = r.ev_class JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
              "WHERE r.rulename <> '_RETURN' AND n.nspname NOT IN %s" % SYSTEM_SCHEMAS_SQL),
    ("other_objects", "SELECT pg_catalog.concat_ws('|', 'operator', o.oprname) FROM pg_catalog.pg_operator o WHERE o.oprnamespace IN %s "
                      "UNION ALL SELECT pg_catalog.concat_ws('|', 'collation', co.collname) FROM pg_catalog.pg_collation co WHERE co.collnamespace IN %s "
                      "UNION ALL SELECT pg_catalog.concat_ws('|', 'statistics', s.stxname) FROM pg_catalog.pg_statistic_ext s WHERE s.stxnamespace IN %s "
                      "UNION ALL SELECT pg_catalog.concat_ws('|', 'conversion', cv.conname) FROM pg_catalog.pg_conversion cv WHERE cv.connamespace IN %s "
                      "UNION ALL SELECT pg_catalog.concat_ws('|', 'ts_config', tc.cfgname) FROM pg_catalog.pg_ts_config tc WHERE tc.cfgnamespace IN %s "
                      "UNION ALL SELECT pg_catalog.concat_ws('|', 'fdw', w.fdwname) FROM pg_catalog.pg_foreign_data_wrapper w "
                      "UNION ALL SELECT pg_catalog.concat_ws('|', 'server', fs.srvname) FROM pg_catalog.pg_foreign_server fs "
                      "UNION ALL SELECT pg_catalog.concat_ws('|', 'publication', pb.pubname) FROM pg_catalog.pg_publication pb "
                      "UNION ALL SELECT pg_catalog.concat_ws('|', 'event_trigger', et.evtname, et.evtevent, et.evtenabled) FROM pg_catalog.pg_event_trigger et "
                      "UNION ALL SELECT pg_catalog.concat_ws('|', 'large_objects', pg_catalog.count(*)) FROM pg_catalog.pg_largeobject_metadata "
                      "UNION ALL SELECT pg_catalog.concat_ws('|', 'extension', x.extname, x.extversion, xn.nspname) FROM pg_catalog.pg_extension x "
                      "JOIN pg_catalog.pg_namespace xn ON xn.oid = x.extnamespace"
                      % (_NS, _NS, _NS, _NS, _NS)),
    ("default_acls", "SELECT pg_catalog.concat_ws('|', pg_catalog.pg_get_userbyid(d.defaclrole), coalesce(dn.nspname, ''), d.defaclobjtype, "
                     "pg_catalog.array_to_string(d.defaclacl, ',')) FROM pg_catalog.pg_default_acl d LEFT JOIN pg_catalog.pg_namespace dn ON dn.oid = d.defaclnamespace"),
    ("comments", "SELECT pg_catalog.concat_ws('|', pg_catalog.pg_describe_object(d.classoid, d.objoid, d.objsubid), "
                 "pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(d.description, 'UTF8')), 'hex')) "
                 "FROM pg_catalog.pg_description d WHERE d.objoid >= 16384"),
    ("database", "SELECT pg_catalog.concat_ws('|', db.datname, pg_catalog.pg_get_userbyid(db.datdba), pg_catalog.pg_encoding_to_char(db.encoding), "
                 "%s) FROM pg_catalog.pg_database db WHERE db.datname = pg_catalog.current_database() "
                 "UNION ALL SELECT pg_catalog.concat_ws('|', 'role_setting', pg_catalog.pg_get_userbyid(s.setrole), "
                 "(SELECT pg_catalog.string_agg(x, ',' ORDER BY x) FROM pg_catalog.unnest(s.setconfig) x)) FROM pg_catalog.pg_db_role_setting s "
                 "WHERE s.setdatabase = (SELECT oid FROM pg_catalog.pg_database WHERE datname = pg_catalog.current_database())"
                 % _acl("db.datacl", "d", "db.datdba")),
]
GLOBALS_SECTIONS: List[Tuple[str, str]] = [
    ("roles", "SELECT pg_catalog.concat_ws('|', r.rolname, r.rolsuper, r.rolinherit, r.rolcreaterole, r.rolcreatedb, r.rolreplication, r.rolbypassrls) "
              "FROM pg_catalog.pg_roles r WHERE r.rolname IN ('teka_app', 'teka_authz', 'teka_editor', 'teka_migrator')"),
    ("memberships", "SELECT pg_catalog.concat_ws('|', pg_catalog.pg_get_userbyid(m.roleid), pg_catalog.pg_get_userbyid(m.member), m.inherit_option, "
                    "m.set_option, m.admin_option) FROM pg_catalog.pg_auth_members m WHERE pg_catalog.pg_get_userbyid(m.roleid) IN "
                    "('teka_app', 'teka_authz', 'teka_editor', 'teka_migrator') OR pg_catalog.pg_get_userbyid(m.member) IN "
                    "('teka_app', 'teka_authz', 'teka_editor', 'teka_migrator')"),
]


def sections_sql(sections: Sequence[Tuple[str, str]]) -> str:
    """One query returning (section, digest) rows; digest = sha256 over the section's lines sorted bytewise."""
    parts = []
    for name, body in sections:
        parts.append("SELECT %s::text AS section, pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(pg_catalog.string_agg(q.l, "
                     "E'\\n' ORDER BY q.l COLLATE \"C\"), ''), 'UTF8')), 'hex') AS digest FROM (%s) AS q(l)" % (sql_literal(name), body))
    return " UNION ALL ".join(parts)


def overall_sql(sections: Sequence[Tuple[str, str]]) -> str:
    return ("SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.string_agg(s.section || '=' || s.digest, ';' "
            "ORDER BY s.section COLLATE \"C\"), 'UTF8')), 'hex') FROM (%s) s" % sections_sql(sections))


def overall_digest(section_digests: Dict[str, str]) -> str:
    return sha256_bytes(";".join("%s=%s" % (k, section_digests[k]) for k in sorted(section_digests)).encode())


def sql_literal(s: str) -> str:
    if "\x00" in s:
        raise Refused("NUL in literal")
    return "'" + s.replace("'", "''") + "'"


def qident(name: str) -> str:
    if not IDENT.match(name):
        raise Refused("unexpected identifier shape")
    return '"' + name + '"'


def qname(qualified: str) -> str:
    if not QUALIFIED.match(qualified):
        raise Refused("unexpected relation name shape")
    s, t = qualified.split(".")
    return "%s.%s" % (qident(s), qident(t))


def table_digest_select(qualified: str) -> str:
    """count + sha256 over the bytewise-sorted sha256 of each row's canonical text (settings: CANONICAL_SETTINGS)."""
    return ("SELECT pg_catalog.count(*)::bigint, pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(pg_catalog.string_agg(s.h, '' "
            "ORDER BY s.h COLLATE \"C\"), ''), 'UTF8')), 'hex') FROM (SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(x::text, 'UTF8')), "
            "'hex') AS h FROM %s x) s" % qname(qualified))


def sequence_select(qualified: str) -> str:
    return "SELECT coalesce(pg_catalog.pg_sequence_last_value(%s::pg_catalog.regclass)::text, 'null')" % sql_literal(qname(qualified))


INVENTORY_SQL = ("SELECT pg_catalog.concat_ws('|', c.relkind, n.nspname || '.' || c.relname) FROM pg_catalog.pg_class c "
                 "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname IN ('public', 'drizzle') AND c.relkind IN ('r', 'p', 'S') "
                 "ORDER BY 1")
COLUMNS_SQL = ("SELECT pg_catalog.concat_ws('|', n.nspname || '.' || c.relname, a.attname, (a.attgenerated <> '')::text) FROM pg_catalog.pg_attribute a "
               "JOIN pg_catalog.pg_class c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
               "WHERE n.nspname IN ('public', 'drizzle') AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped ORDER BY n.nspname, c.relname, a.attnum")
JOURNAL_SQL = ("SELECT coalesce(pg_catalog.string_agg(j.hash || ':' || j.created_at::text, ',' ORDER BY j.created_at, j.id), '') "
               "FROM drizzle.__drizzle_migrations j")
FENCE_SQL = ("SELECT pg_catalog.json_build_object("
             "'datconnlimit', (SELECT d.datconnlimit FROM pg_catalog.pg_database d WHERE d.datname = pg_catalog.current_database()), "
             "'datallowconn', (SELECT d.datallowconn FROM pg_catalog.pg_database d WHERE d.datname = pg_catalog.current_database()), "
             "'app_login', (SELECT r.rolcanlogin FROM pg_catalog.pg_roles r WHERE r.rolname = 'teka_app'), "
             "'migrator_login', (SELECT r.rolcanlogin FROM pg_catalog.pg_roles r WHERE r.rolname = 'teka_migrator'), "
             "'other_backends', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_stat_activity a WHERE a.datname = pg_catalog.current_database() "
             "AND a.pid <> pg_catalog.pg_backend_pid() AND a.backend_type = 'client backend'), "
             "'non_admin_backends_cluster', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_stat_activity a WHERE a.usename IN ('teka_app', 'teka_migrator')), "
             "'prepared_xacts', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_prepared_xacts p WHERE p.database = pg_catalog.current_database()), "
             "'logical_slots', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_replication_slots s WHERE s.database = pg_catalog.current_database()), "
             "'transaction_read_only', pg_catalog.current_setting('transaction_read_only'), "
             "'system_identifier', (SELECT c.system_identifier::text FROM pg_catalog.pg_control_system() c), "
             "'server_version_num', pg_catalog.current_setting('server_version_num')::int, "
             "'database', pg_catalog.current_database(), "
             "'captured_at', pg_catalog.to_char(pg_catalog.clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'))")


class Refused(Exception):
    """A refusal with a stable, non-secret code."""

    def __init__(self, code: str, detail: str = ""):
        super().__init__(code)
        self.code = code
        self.detail = detail


def need(cond: bool, code: str, detail: str = "") -> None:
    if not cond:
        raise Refused(code, detail)


def utc_now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0)


def utc_text(t: dt.datetime) -> str:
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_utc(s: object, code: str) -> dt.datetime:
    need(isinstance(s, str) and bool(UTC_TS.match(s)), code)
    return dt.datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)  # type: ignore[arg-type]


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for b in iter(lambda: fh.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def canonical_json(obj: object) -> bytes:
    return (json.dumps(obj, indent=2, sort_keys=True, ensure_ascii=True) + "\n").encode("ascii")


def broker_sha256() -> str:
    return sha256_file(os.path.abspath(__file__))


def plan_sha256() -> str:
    return sha256_bytes(RECONCILE_SQL.encode("utf-8"))


# --------------------------------------------------------------------------------------------------- environment
class Env:
    """Production vs disposable test mode. Test mode can only be entered with a marker file in a test root."""

    def __init__(self, env: Dict[str, str]):
        self.env = env
        root = env.get("TEKA_DBREC_TEST_ROOT", "")
        self.test = bool(root)
        if self.test:
            need(os.path.isabs(root) and os.path.isfile(os.path.join(root, TEST_MARKER)), "test_root_without_marker")
            self.state_dir = os.path.join(root, "state")
            self.conf_path = os.path.join(root, "recovery.conf")
        else:
            bad = sorted(k for k in env if k.startswith("TEKA_DBREC_TEST_"))
            need(not bad, "test_variables_refused", ",".join(bad))
            self.state_dir = STATE_DIR
            self.conf_path = CONF_PATH
        self.root = root

    def require_root(self) -> None:
        if not self.test:
            need(os.geteuid() == 0, "root_required")

    def argv(self, key: str, default: Sequence[str]) -> List[str]:
        """An injected command prefix (test mode only)."""
        if self.test and self.env.get(key):
            return shlex.split(self.env[key])
        return list(default)

    def hostname(self) -> str:
        if self.test and self.env.get("TEKA_DBREC_TEST_HOSTNAME"):
            return self.env["TEKA_DBREC_TEST_HOSTNAME"]
        return socket.gethostname().lower()

    def now(self) -> dt.datetime:
        if self.test and self.env.get("TEKA_DBREC_TEST_NOW"):
            return parse_utc(self.env["TEKA_DBREC_TEST_NOW"], "bad_test_now")
        return utc_now()

    def injection(self) -> Tuple[str, int, int]:
        """('fail'|'sleep'|'', phase, seconds) — test mode only."""
        spec = self.env.get("TEKA_DBREC_TEST_INJECT", "") if self.test else ""
        m = re.match(r"^(fail|sleep):([0-9]{1,3})(?::([0-9]{1,3}))?\Z", spec)
        if not m:
            return ("", -1, 0)
        return (m.group(1), int(m.group(2)), int(m.group(3) or 0))


def read_conf(e: Env) -> Dict[str, str]:
    """recovery.conf: KEY=VALUE lines, root-owned 0600 in production."""
    info = os.lstat(e.conf_path) if os.path.lexists(e.conf_path) else None
    need(info is not None and stat.S_ISREG(info.st_mode), "conf_missing")
    if not e.test:
        need(info.st_uid == 0 and (info.st_mode & 0o077) == 0, "conf_permissions")  # type: ignore[union-attr]
    out: Dict[str, str] = {}
    with open(e.conf_path, "r", encoding="ascii") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            k, _, v = line.partition("=")
            need(re.match(r"^[A-Z][A-Z0-9_]{0,39}\Z", k) is not None and k not in out, "conf_syntax")
            out[k] = v
    for k in ("ALLOWED_SIGNERS", "ALLOWED_SIGNERS_SHA256"):
        need(k in out, "conf_incomplete", k)
    need(bool(HEX64.match(out["ALLOWED_SIGNERS_SHA256"])), "conf_pin")
    return out


# --------------------------------------------------------------------------------------------------- signatures
def read_allowed_signers(path: str, pin: str, e: Env) -> str:
    need(bool(HEX64.match(pin)), "signers_pin_shape")
    info = os.lstat(path) if os.path.lexists(path) else None
    need(info is not None and stat.S_ISREG(info.st_mode) and info.st_size <= 4096, "signers_missing")
    if not e.test:
        parent = os.lstat(os.path.dirname(os.path.abspath(path)))
        need(info.st_uid == 0 and info.st_mode & 0o022 == 0 and parent.st_uid == 0 and parent.st_mode & 0o022 == 0,  # type: ignore[union-attr]
             "signers_permissions")
    with open(path, "rb") as fh:
        data = fh.read(4097)
    need(sha256_bytes(data) == pin, "signers_pin_mismatch")
    try:
        text = data.decode("ascii")
    except UnicodeDecodeError:
        raise Refused("signers_not_ascii")
    m = ALLOWED_SIGNERS_RE.match(text)
    need(m is not None, "signers_shape")
    try:
        blob = base64.b64decode(m.group(1), validate=True)  # type: ignore[union-attr]
    except (ValueError, TypeError):
        raise Refused("signers_base64")
    need(len(blob) == len(ED25519_BLOB_PREFIX) + 32 and blob.startswith(ED25519_BLOB_PREFIX), "signers_not_ed25519")
    return "SHA256:" + base64.b64encode(hashlib.sha256(blob).digest()).decode("ascii").rstrip("=")


def verify_signature(data: bytes, sig_path: str, signers: str, fingerprint: str, namespace: str) -> None:
    need(namespace in (NS_POINT, NS_TARGET), "namespace_unknown")
    info = os.lstat(sig_path) if os.path.lexists(sig_path) else None
    need(info is not None and stat.S_ISREG(info.st_mode) and info.st_size <= SIG_LIMIT, "signature_missing")
    with open(sig_path, "rb") as fh:
        sig = fh.read(SIG_LIMIT + 1)
    try:
        sig_text = sig.decode("ascii")
    except UnicodeDecodeError:
        raise Refused("signature_not_ascii")
    need(SIGNATURE_RE.match(sig_text) is not None and sig_text.count("-----BEGIN") == 1, "signature_shape")
    need(os.path.isfile(SSH_KEYGEN) and not os.path.islink(SSH_KEYGEN), "ssh_keygen_missing")
    try:
        p = subprocess.run([SSH_KEYGEN, "-Y", "verify", "-f", signers, "-I", PRINCIPAL, "-n", namespace, "-s", sig_path],
                           input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
                           timeout=30, check=False)
    except (OSError, subprocess.SubprocessError):
        raise Refused("signature_verify_error")
    report = (p.stdout + p.stderr).decode("utf-8", "replace")
    need(p.returncode == 0 and ("key " + fingerprint) in report, "signature_invalid")


def load_record(path: str) -> Tuple[bytes, Dict[str, object]]:
    info = os.lstat(path) if os.path.lexists(path) else None
    need(info is not None and stat.S_ISREG(info.st_mode) and info.st_size <= RECORD_LIMIT, "record_missing")
    with open(path, "rb") as fh:
        data = fh.read(RECORD_LIMIT + 1)
    try:
        obj = json.loads(data.decode("ascii"))
    except (UnicodeDecodeError, ValueError):
        raise Refused("record_not_json")
    need(isinstance(obj, dict), "record_not_object")
    need(canonical_json(obj) == data, "record_not_canonical")
    return data, obj


def exact_keys(obj: object, keys: Iterable[str], code: str) -> Dict[str, object]:
    need(isinstance(obj, dict) and set(obj.keys()) == set(keys), code)  # type: ignore[union-attr]
    return obj  # type: ignore[return-value]


def verified_record(path: str, sig_path: str, namespace: str, e: Env, conf: Dict[str, str]) -> Tuple[str, Dict[str, object]]:
    data, obj = load_record(path)
    fp = read_allowed_signers(conf["ALLOWED_SIGNERS"], conf["ALLOWED_SIGNERS_SHA256"], e)
    verify_signature(data, sig_path, conf["ALLOWED_SIGNERS"], fp, namespace)
    return sha256_bytes(data), obj


# --------------------------------------------------------------------------------------------------- record checks
FENCE_KEYS = ("schema", "phase", "tool", "database", "system_identifier", "server_version_num", "captured_at", "fence", "fenced",
              "catalog_digest", "catalog_sections", "globals_digest", "journal", "manifest", "manifest_digest")
FENCE_STATE_KEYS = ("datconnlimit", "datallowconn", "app_login", "migrator_login", "other_backends", "non_admin_backends_cluster",
                    "prepared_xacts", "logical_slots", "transaction_read_only", "system_identifier", "server_version_num", "database", "captured_at")


def fence_predicate(f: Dict[str, object]) -> bool:
    """The machine-verified write exclusion: no non-superuser can connect (database CONNECTION LIMIT 0 AND both Teka
    login roles NOLOGIN), nobody else is connected, nothing is prepared or replicating out of this database."""
    return (f.get("datconnlimit") == 0 and f.get("app_login") is False and f.get("migrator_login") is False
            and f.get("other_backends") == 0 and f.get("non_admin_backends_cluster") == 0 and f.get("prepared_xacts") == 0
            and f.get("logical_slots") == 0 and f.get("transaction_read_only") == "on")


def check_manifest_shape(m: object) -> Dict[str, object]:
    m = exact_keys(m, ("tables", "sequences"), "manifest_shape")
    tables = m["tables"]
    need(isinstance(tables, dict) and len(tables) > 0, "manifest_shape")
    for k, v in tables.items():  # type: ignore[union-attr]
        need(bool(QUALIFIED.match(k)) and isinstance(v, list) and len(v) == 2 and isinstance(v[0], int) and v[0] >= 0
             and isinstance(v[1], str) and bool(HEX64.match(v[1])), "manifest_shape")
    seqs = m["sequences"]
    need(isinstance(seqs, dict), "manifest_shape")
    for k, v in seqs.items():  # type: ignore[union-attr]
        need(bool(QUALIFIED.match(k)) and isinstance(v, str) and (v == "null" or bool(INT.match(v))), "manifest_shape")
    return m


def check_fence(rec: Dict[str, object], phase: str) -> None:
    exact_keys(rec, FENCE_KEYS, "fence_shape")
    need(rec["schema"] == SCHEMA_FENCE and rec["phase"] == phase and rec["tool"] == TOOL, "fence_shape")
    need(rec["database"] == DATABASE and isinstance(rec["system_identifier"], str) and bool(SYSID.match(rec["system_identifier"])), "fence_shape")  # type: ignore[arg-type]
    exact_keys(rec["fence"], FENCE_STATE_KEYS, "fence_shape")
    for k in ("catalog_digest", "globals_digest", "manifest_digest"):
        need(isinstance(rec[k], str) and bool(HEX64.match(rec[k])), "fence_shape")  # type: ignore[arg-type]
    check_manifest_shape(rec["manifest"])
    need(sha256_bytes(canonical_json(rec["manifest"])) == rec["manifest_digest"], "fence_manifest_digest")
    need(rec["fenced"] is True and fence_predicate(rec["fence"]), "source_not_fenced")  # type: ignore[arg-type]
    need(rec["fence"]["system_identifier"] == rec["system_identifier"], "fence_shape")  # type: ignore[index]


def equal_states(a: Dict[str, object], b: Dict[str, object]) -> bool:
    return all(a[k] == b[k] for k in ("system_identifier", "catalog_digest", "catalog_sections", "globals_digest", "journal", "manifest_digest"))


POINT_KEYS = ("schema", "kind", "interval_evidence", "recovery_point_id", "source", "archive", "fence", "manifest_digest", "catalog_digest",
              "globals_digest", "journal", "release_sha", "issued_at")


def check_point(p: Dict[str, object]) -> None:
    exact_keys(p, POINT_KEYS, "point_shape")
    need(p["schema"] == SCHEMA_POINT and p["kind"] == "recovery_point", "point_shape")
    need(p["interval_evidence"] == INTERVAL_FENCED, "hold_interval_evidence_not_fenced")
    need(isinstance(p["recovery_point_id"], str) and bool(HEX32.match(p["recovery_point_id"])), "point_shape")  # type: ignore[arg-type]
    src = exact_keys(p["source"], ("database", "system_identifier"), "point_shape")
    need(src["database"] == DATABASE and isinstance(src["system_identifier"], str) and bool(SYSID.match(src["system_identifier"])), "point_shape")  # type: ignore[arg-type]
    arc = exact_keys(p["archive"], ("format", "plaintext_sha256", "plaintext_bytes", "ciphertext_sha256", "ciphertext_bytes", "object_key"), "point_shape")
    need(arc["format"] == "custom", "archive_format_not_custom")
    for k in ("plaintext_sha256", "ciphertext_sha256"):
        need(isinstance(arc[k], str) and bool(HEX64.match(arc[k])), "point_shape")  # type: ignore[arg-type]
    fen = exact_keys(p["fence"], ("t_dump_sha256", "t_final_sha256", "t_dump_captured_at", "t_final_captured_at"), "point_shape")
    for k in ("t_dump_sha256", "t_final_sha256"):
        need(isinstance(fen[k], str) and bool(HEX64.match(fen[k])), "point_shape")  # type: ignore[arg-type]
    need(parse_utc(fen["t_dump_captured_at"], "point_shape") < parse_utc(fen["t_final_captured_at"], "point_shape"), "fence_order")
    for k in ("manifest_digest", "catalog_digest", "globals_digest"):
        need(isinstance(p[k], str) and bool(HEX64.match(p[k])), "point_shape")  # type: ignore[arg-type]
    parse_utc(p["issued_at"], "point_shape")


TARGET_KEYS = ("schema", "kind", "operation", "recovery_point_sha256", "bundle_sha256", "broker_sha256", "plan_id", "plan_sha256", "target",
               "issued_at", "expires_at", "statement")


def check_target_record(t: Dict[str, object], now: dt.datetime) -> None:
    exact_keys(t, TARGET_KEYS, "target_shape")
    need(t["schema"] == SCHEMA_TARGET and t["kind"] == "target_authorization" and t["operation"] == "adopt", "target_shape")
    for k in ("recovery_point_sha256", "bundle_sha256", "broker_sha256", "plan_sha256"):
        need(isinstance(t[k], str) and bool(HEX64.match(t[k])), "target_shape")  # type: ignore[arg-type]
    need(t["plan_id"] == PLAN_ID and t["statement"] == TARGET_STATEMENT, "target_shape")
    tg = exact_keys(t["target"], ("hostname", "system_identifier", "database", "nonce"), "target_shape")
    need(isinstance(tg["hostname"], str) and bool(HOSTNAME.match(tg["hostname"])) and tg["database"] == DATABASE, "target_shape")  # type: ignore[arg-type]
    need(isinstance(tg["system_identifier"], str) and bool(SYSID.match(tg["system_identifier"])), "target_shape")  # type: ignore[arg-type]
    need(isinstance(tg["nonce"], str) and bool(HEX32.match(tg["nonce"])), "target_shape")  # type: ignore[arg-type]
    issued = parse_utc(t["issued_at"], "target_shape")
    expires = parse_utc(t["expires_at"], "target_shape")
    need(issued < expires <= issued + dt.timedelta(hours=MAX_AUTH_HOURS), "target_validity_window")
    need(issued - dt.timedelta(minutes=5) <= now < expires, "target_expired_or_future")


# --------------------------------------------------------------------------------------------------- psql runner
class Psql:
    """psql with a fixed argv prefix. Output text is returned; stderr is NEVER returned raw: only SQLSTATE codes."""

    def __init__(self, argv: List[str], env: Optional[Dict[str, str]] = None):
        self.argv = argv
        self.env = env

    def run(self, script: str, timeout: int = 600) -> str:
        p = subprocess.run(self.argv + ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=sqlstate"],
                           input=script.encode("utf-8"), stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=self.env, timeout=timeout)
        if p.returncode != 0:
            raise Refused("psql_failed", ",".join(sqlstates(p.stderr)) or "rc=%d" % p.returncode)
        return p.stdout.decode("utf-8")


def sqlstates(stderr: bytes) -> List[str]:
    """SQLSTATE codes only (VERBOSITY sqlstate); nothing else of stderr is ever kept."""
    out = []
    for line in stderr.decode("utf-8", "replace").splitlines():
        m = re.search(r"ERROR:  ([0-9A-Z]{5})(?:\s*\Z|: )", line)
        if m:
            out.append(m.group(1))
    return out


def ro_wrap(body: str) -> str:
    sets = "".join("SET LOCAL %s;\n" % s for s in CANONICAL_SETTINGS)
    return ("\\set ON_ERROR_STOP on\n\\set VERBOSITY sqlstate\nBEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;\n"
            "SET LOCAL statement_timeout = '600s';\nSET LOCAL lock_timeout = '10s';\n" + sets + body + "\nCOMMIT;\n")


def lines_of(out: str) -> List[str]:
    return [l for l in out.splitlines() if l != ""]


def snapshot(ps: Psql, with_fence: bool) -> Dict[str, object]:
    """Catalog, globals, journal and content digests in ONE read-only repeatable-read snapshot (two round trips:
    the inventory first, then the per-table digests built from it; the catalog digest is re-taken in the second
    snapshot and must be equal, so a DDL between them is detected)."""
    inv = lines_of(ps.run(ro_wrap(INVENTORY_SQL + ";\n")))
    tables, seqs = [], []
    for l in inv:
        kind, _, name = l.partition("|")
        need(bool(QUALIFIED.match(name)), "inventory_name_shape")
        (seqs if kind == "S" else tables).append(name)
    need(len(tables) > 0, "inventory_empty")
    body = []
    body.append("\\echo @catalog\n" + sections_sql(CATALOG_SECTIONS) + ";")
    body.append("\\echo @globals\n" + sections_sql(GLOBALS_SECTIONS) + ";")
    body.append("\\echo @inventory\n" + INVENTORY_SQL + ";")
    body.append("\\echo @journal\n" + JOURNAL_SQL + ";")
    for t in tables:
        body.append("\\echo @table %s\n%s;" % (t, table_digest_select(t)))
    for s in seqs:
        body.append("\\echo @seq %s\n%s;" % (s, sequence_select(s)))
    if with_fence:
        body.append("\\echo @fence\n" + FENCE_SQL + ";")
    out = ps.run(ro_wrap("\n".join(body) + "\n"))
    cur = ""
    cat: Dict[str, str] = {}
    glo: Dict[str, str] = {}
    inv2: List[str] = []
    journal = None
    mt: Dict[str, object] = {}
    ms: Dict[str, str] = {}
    fence = None
    for l in lines_of(out):
        if l.startswith("@"):
            cur = l
            continue
        if cur == "@catalog" or cur == "@globals":
            k, _, v = l.partition("|")
            need(bool(HEX64.match(v)), "catalog_output_shape")
            (cat if cur == "@catalog" else glo)[k] = v
        elif cur == "@inventory":
            inv2.append(l)
        elif cur == "@journal":
            journal = l
        elif cur.startswith("@table "):
            n, _, h = l.partition("|")
            need(bool(INT.match(n)) and bool(HEX64.match(h)), "table_output_shape")
            mt[cur[7:]] = [int(n), h]
        elif cur.startswith("@seq "):
            need(l == "null" or bool(INT.match(l)), "sequence_output_shape")
            ms[cur[5:]] = l
        elif cur == "@fence":
            fence = json.loads(l)
    need(inv2 == inv, "inventory_changed_between_snapshots")
    need(set(cat) == {n for n, _ in CATALOG_SECTIONS} and set(glo) == {n for n, _ in GLOBALS_SECTIONS}, "catalog_output_shape")
    need(set(mt) == set(tables) and set(ms) == set(seqs), "manifest_output_shape")
    manifest = {"tables": mt, "sequences": ms}
    snap: Dict[str, object] = {"catalog_sections": cat, "catalog_digest": overall_digest(cat), "globals_digest": overall_digest(glo),
                               "journal": journal if journal is not None else "", "manifest": manifest,
                               "manifest_digest": sha256_bytes(canonical_json(manifest))}
    if with_fence:
        snap["fence_state"] = fence
    return snap


# psql prints rows as "a|b" with -A; the section queries return (section, digest) rows.
# --------------------------------------------------------------------------------------------------- verbs: source
def cmd_fence_identity(e: Env, opts: Dict[str, str]) -> int:
    """SOURCE, root -> postgres peer, read only. Output: the fence record (stdout, or --out new file 0600)."""
    e.require_root()
    phase = opts.get("phase", "")
    need(phase in ("t_dump", "t_final", "t_open"), "usage_phase")
    ps = Psql(e.argv("TEKA_DBREC_TEST_PSQL_SOURCE", ["runuser", "-u", "postgres", "--", "psql", "-d", DATABASE]))
    snap = snapshot(ps, with_fence=True)
    fs = snap.pop("fence_state")
    need(isinstance(fs, dict), "fence_output_shape")
    exact_keys(fs, FENCE_STATE_KEYS, "fence_output_shape")
    rec = {"schema": SCHEMA_FENCE, "phase": phase, "tool": TOOL, "database": fs["database"],  # type: ignore[index]
           "system_identifier": fs["system_identifier"], "server_version_num": fs["server_version_num"],  # type: ignore[index]
           "captured_at": fs["captured_at"], "fence": fs, "fenced": fence_predicate(fs),  # type: ignore[index, arg-type]
           **snap}
    data = canonical_json(rec)
    if opts.get("out"):
        write_new(opts["out"], data)
    sys.stdout.write(json.dumps({"fence_identity": phase, "fenced": rec["fenced"], "sha256": sha256_bytes(data),
                                 "manifest_digest": rec["manifest_digest"], "catalog_digest": rec["catalog_digest"],
                                 "tables": len(snap["manifest"]["tables"])}, sort_keys=True) + "\n")  # type: ignore[index]
    return 0 if rec["fenced"] else 3


def write_new(path: str, data: bytes, mode: int = 0o600) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    with os.fdopen(fd, "wb") as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())


# --------------------------------------------------------------------------------------------------- verbs: owner Mac
def cmd_write_recovery_point(e: Env, opts: Dict[str, str]) -> int:
    """Unsigned S1. The interval evidence is DERIVED: fenced_equal only when both fence records are fenced, of the
    same cluster, with equal catalog / globals / journal / content digests; otherwise it refuses (HOLD)."""
    _, d = load_record(opts["t-dump"])
    _, f = load_record(opts["t-final"])
    check_fence(d, "t_dump")
    check_fence(f, "t_final")
    need(equal_states(d, f), "hold_source_changed_between_fences")
    need(parse_utc(d["captured_at"], "fence_shape") < parse_utc(f["captured_at"], "fence_shape"), "fence_order")
    arch = opts["archive"]
    with open(arch, "rb") as fh:
        need(fh.read(5) == b"PGDMP", "archive_format_not_custom")
    rec = {"schema": SCHEMA_POINT, "kind": "recovery_point", "interval_evidence": INTERVAL_FENCED, "recovery_point_id": secrets.token_hex(16),
           "source": {"database": DATABASE, "system_identifier": d["system_identifier"]},
           "archive": {"format": "custom", "plaintext_sha256": sha256_file(arch), "plaintext_bytes": os.path.getsize(arch),
                       "ciphertext_sha256": sha256_file(opts["ciphertext"]), "ciphertext_bytes": os.path.getsize(opts["ciphertext"]),
                       "object_key": opts.get("object-key", "")},
           "fence": {"t_dump_sha256": sha256_file(opts["t-dump"]), "t_final_sha256": sha256_file(opts["t-final"]),
                     "t_dump_captured_at": d["captured_at"], "t_final_captured_at": f["captured_at"]},
           "manifest_digest": d["manifest_digest"], "catalog_digest": d["catalog_digest"], "globals_digest": d["globals_digest"],
           "journal": d["journal"], "release_sha": opts["release-sha"], "issued_at": utc_text(e.now())}
    need(bool(re.match(r"^[0-9a-f]{40}\Z", opts["release-sha"])), "usage_release_sha")
    check_point(rec)
    write_new(opts["out"], canonical_json(rec))
    print(json.dumps({"recovery_point": "written_unsigned", "sha256": sha256_file(opts["out"]),
                      "sign_with": "ssh-keygen -Y sign -f <owner recovery key> -n %s <file>" % NS_POINT}, sort_keys=True))
    return 0


def cmd_decrypt(e: Env, opts: Dict[str, str]) -> int:
    """Owner Mac: the ciphertext must match S1 BEFORE decryption; the plaintext must match S1 after. The identity is
    read in place by `age -d -i`, never copied or printed."""
    conf = read_conf(e)
    _, point = verified_record(opts["point"], opts["point-sig"], NS_POINT, e, conf)
    check_point(point)
    arc = point["archive"]
    need(sha256_file(opts["encrypted"]) == arc["ciphertext_sha256"], "ciphertext_sha_mismatch")  # type: ignore[index]
    out = opts["out"]
    need(not os.path.lexists(out), "out_exists")
    age = e.argv("TEKA_DBREC_TEST_AGE", ["age"])
    zstd = e.argv("TEKA_DBREC_TEST_ZSTD", ["zstd"])
    fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as fh:
        a = subprocess.Popen(age + ["-d", "-i", opts["identity"], opts["encrypted"]], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL)
        z = subprocess.Popen(zstd + ["-dcq"], stdin=a.stdout, stdout=fh, stderr=subprocess.DEVNULL)
        assert a.stdout is not None
        a.stdout.close()
        zrc, arc_rc = z.wait(), a.wait()
    if zrc != 0 or arc_rc != 0 or sha256_file(out) != arc["plaintext_sha256"]:  # type: ignore[index]
        os.unlink(out)
        raise Refused("decrypt_or_plaintext_mismatch")
    print(json.dumps({"decrypt": "PASS", "plaintext_sha256": arc["plaintext_sha256"]}, sort_keys=True))  # type: ignore[index]
    return 0


class Docker:
    def __init__(self, e: Env):
        self.e = e
        self.argv0 = ["docker"]

    def run(self, args: Sequence[str], data: Optional[bytes] = None, timeout: int = 900) -> subprocess.CompletedProcess:
        return subprocess.run(self.argv0 + list(args), input=data, stdin=None if data is not None else subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)

    def preflight(self) -> None:
        need(not self.e.env.get("DOCKER_HOST"), "docker_host_set")
        ctx = self.run(["context", "show"]).stdout.decode().strip()
        ep = self.run(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}", ctx]).stdout.decode().strip()
        need(ep.startswith("unix://"), "docker_not_local")
        iid = self.run(["image", "inspect", "--format", "{{.Id}}", IMAGE]).stdout.decode().strip()
        need(iid == IMAGE_ID, "image_not_pinned")


class Disposable:
    """An offline, tmpfs-only PostgreSQL 17.11 container with the reviewed role model (no network, no mount)."""

    def __init__(self, d: Docker, label: str):
        self.d = d
        self.name = "teka-dbrec-%s-%s" % (label, secrets.token_hex(4))
        self.label = label

    def start(self) -> None:
        r = self.d.run(["run", "-d", "--pull", "never", "--name", self.name, "--label", "teka.disposable=dbrec-" + self.label,
                        "--network", "none", "--tmpfs", "/var/lib/postgresql/data:rw,size=2g", "--tmpfs", "/work:rw,size=2g,mode=0777",
                        "--memory", "2g", "--cpus", "2", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE_ID])
        need(r.returncode == 0, "disposable_start_failed")
        deadline = time.monotonic() + 120
        while time.monotonic() < deadline:
            logs = self.d.run(["logs", self.name])
            if b"PostgreSQL init process complete; ready for start up." in logs.stdout + logs.stderr:
                if self.d.run(["exec", self.name, "pg_isready", "-q", "-U", "postgres"]).returncode == 0:
                    break
            time.sleep(1)
        else:
            raise Refused("disposable_not_ready")
        insp = self.d.run(["inspect", "-f", "{{.HostConfig.NetworkMode}} {{len .Mounts}}", self.name]).stdout.decode().strip()
        need(insp == "none 0", "disposable_not_offline")

    def psql(self, db: str, user: str = "postgres") -> Psql:
        return Psql(["docker", "exec", "-i", self.name, "psql", "-U", user, "-d", db])

    def exec(self, args: Sequence[str], data: Optional[bytes] = None, timeout: int = 900) -> subprocess.CompletedProcess:
        return self.d.run(["exec", "-i", self.name] + list(args), data=data, timeout=timeout)

    def put(self, path: str, data: bytes) -> None:
        r = self.exec(["sh", "-c", 'umask 077 && cat > "$0"', path], data=data)
        need(r.returncode == 0, "disposable_copy_failed")

    def provision(self) -> None:
        self.psql("postgres").run("\n".join(PROVISION_SQL) + "\n")

    def remove(self) -> None:
        self.d.run(["rm", "-fv", self.name])


def migration_chain(migrations_dir: str) -> List[Tuple[str, str, int, bytes]]:
    """(tag, sha256, when, text) from the release journal, exactly as drizzle's readMigrationFiles computes them."""
    with open(os.path.join(migrations_dir, "meta", "_journal.json"), "rb") as fh:
        j = json.loads(fh.read())
    out = []
    for ent in j["entries"]:
        tag = ent["tag"]
        need(bool(re.match(r"^[0-9]{4}_[a-z0-9_]{1,80}\Z", tag)), "migration_tag_shape")
        with open(os.path.join(migrations_dir, tag + ".sql"), "rb") as fh:
            text = fh.read()
        out.append((tag, sha256_bytes(text), int(ent["when"]), text))
    return out


def journal_text(chain: List[Tuple[str, str, int, bytes]]) -> str:
    return ",".join("%s:%d" % (h, w) for _, h, w, _ in chain)


def reference_migrate_script(chain: List[Tuple[str, str, int, bytes]]) -> str:
    """drizzle-orm 0.45 pg migrate(): schema + journal table, then ONE transaction: every statement chunk of every
    migration (split on the breakpoint marker) followed by its journal row. Fidelity is not assumed: the resulting
    catalog must equal the source's catalog digest (built by the real migrator) or the bundle is refused."""
    parts = ["\\set ON_ERROR_STOP on", "\\set VERBOSITY sqlstate", 'CREATE SCHEMA IF NOT EXISTS "drizzle";',
             'CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (\n\t\t\t\tid SERIAL PRIMARY KEY,\n\t\t\t\thash text NOT NULL,\n\t\t\t\tcreated_at bigint\n\t\t\t);',
             "BEGIN;"]
    for tag, h, when, text in chain:
        for chunk in text.decode("utf-8").split("--> statement-breakpoint"):
            for line in chunk.splitlines():
                need(not line.lstrip().startswith("\\"), "migration_has_meta_command")
            parts.append(chunk.rstrip() + "\n;")
        parts.append('INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES (%s, %d);' % (sql_literal(h), when))
    parts.append("COMMIT;")
    return "\n".join(parts) + "\n"


def parse_toc(listing: str) -> List[Tuple[int, str, str]]:
    """Native `pg_restore -l` listing -> (dump id, description text, owner). The owner is the last field."""
    out = []
    for line in listing.splitlines():
        if not line or line.startswith(";"):
            continue
        m = TOC_LINE.match(line)
        need(m is not None, "toc_line_shape")
        rest = m.group(4)  # type: ignore[union-attr]
        owner = rest.rsplit(" ", 1)[-1]
        out.append((int(m.group(1)), rest, owner))  # type: ignore[union-attr]
    return out


def owner_runs(entries: List[Tuple[int, str, str]]) -> List[Tuple[Optional[str], List[int]]]:
    """Consecutive TOC entries grouped by the role the session must take (SET ROLE) to replay them as their owner."""
    runs: List[Tuple[Optional[str], List[int]]] = []
    for did, _, owner in entries:
        need(owner in OWNER_ROLE, "reference_owner_unexpected", owner)
        role = OWNER_ROLE[owner]
        if runs and runs[-1][0] == role:
            runs[-1][1].append(did)
        else:
            runs.append((role, [did]))
    return runs


def select_archive_data(listing: str, tables: Sequence[str], sequences: Sequence[str]) -> List[str]:
    """The suspect archive's TABLE DATA / SEQUENCE SET entries must be EXACTLY the reference inventory (once each);
    any other data-bearing entry (large objects, materialized view data, unknown schema) refuses. Returns the list
    lines to feed `pg_restore -L` (native TOC selection; nothing of the archive's SQL text is interpreted here)."""
    want_t = set(tables)
    want_s = set(sequences)
    seen_t, seen_s = set(), set()
    keep = []
    for line in listing.splitlines():
        if not line or line.startswith(";"):
            continue
        m = TOC_LINE.match(line)
        need(m is not None, "archive_toc_line_shape")
        rest = m.group(4)  # type: ignore[union-attr]
        if not DATA_LIKE.match(rest):
            continue
        d = TOC_DATA.match(rest)
        need(d is not None, "archive_data_entry_refused")
        kind, schema, name = d.group(1), d.group(2), d.group(3)  # type: ignore[union-attr]
        q = "%s.%s" % (schema, name)
        if kind == "TABLE DATA":
            need(q in want_t and q not in seen_t, "archive_table_data_not_in_reference")
            seen_t.add(q)
        else:
            need(q in want_s and q not in seen_s, "archive_sequence_not_in_reference")
            seen_s.add(q)
        keep.append(line)
    need(seen_t == want_t and seen_s == want_s, "archive_inventory_incomplete")
    return keep


def cmd_build_bundle(e: Env, opts: Dict[str, str]) -> int:
    """Owner Mac, local Docker only. See module docstring. Writes --out (new directory) + prints its SHA-256."""
    t0 = time.monotonic()
    conf = read_conf(e)
    point_sha, point = verified_record(opts["point"], opts["point-sig"], NS_POINT, e, conf)
    check_point(point)
    arch = opts["archive"]
    need(sha256_file(arch) == point["archive"]["plaintext_sha256"], "archive_sha_mismatch")  # type: ignore[index]
    for k, phase in (("t-dump", "t_dump"), ("t-final", "t_final")):
        need(sha256_file(opts[k]) == point["fence"][k.replace("-", "_") + "_sha256"], "fence_record_sha_mismatch")  # type: ignore[index]
    _, fd_ = load_record(opts["t-dump"])
    _, ff_ = load_record(opts["t-final"])
    check_fence(fd_, "t_dump")
    check_fence(ff_, "t_final")
    need(equal_states(fd_, ff_), "hold_source_changed_between_fences")
    need(fd_["manifest_digest"] == point["manifest_digest"] and fd_["catalog_digest"] == point["catalog_digest"], "point_fence_mismatch")
    chain = migration_chain(opts["migrations"])
    need(journal_text(chain) == point["journal"], "hold_release_journal_differs")
    out = opts["out"]
    need(not os.path.lexists(out), "out_exists")
    os.mkdir(out, 0o700)
    os.mkdir(os.path.join(out, "schema"), 0o700)
    os.mkdir(os.path.join(out, "data"), 0o700)
    dk = Docker(e)
    dk.preflight()
    ref = Disposable(dk, "reference")
    qua = Disposable(dk, "quarantine")
    timings: Dict[str, float] = {}
    try:
        # 1. Trusted reference: reviewed role model + exact migrations; never touched by the archive.
        ref.start()
        ref.provision()
        ref.psql(DATABASE, MIGRATOR).run(reference_migrate_script(chain), timeout=1800)
        rsnap = snapshot(ref.psql(DATABASE), with_fence=False)
        need(rsnap["catalog_digest"] == point["catalog_digest"], "hold_catalog_differs_from_reference", diff_sections(rsnap["catalog_sections"], fd_["catalog_sections"]))  # type: ignore[arg-type]
        need(rsnap["globals_digest"] == point["globals_digest"], "hold_globals_differ_from_reference")
        need(rsnap["journal"] == point["journal"], "hold_release_journal_differs")
        ref_tables = sorted(rsnap["manifest"]["tables"])  # type: ignore[index]
        ref_seqs = sorted(rsnap["manifest"]["sequences"])  # type: ignore[index]
        need(sorted(fd_["manifest"]["tables"]) == ref_tables and sorted(fd_["manifest"]["sequences"]) == ref_seqs, "hold_inventory_differs")  # type: ignore[index]
        release = lines_of(ref.psql(DATABASE).run("SELECT public.teka_schema_release();\n"))[0]
        need(bool(re.match(r"^[0-9]{4}_[a-z0-9_]{1,80}\Z", release)), "schema_release_shape")
        cols: Dict[str, List[str]] = {}
        copy_cols: Dict[str, List[str]] = {}
        for l in lines_of(ref.psql(DATABASE).run(ro_wrap(COLUMNS_SQL + ";\n"))):
            t, c, gen = l.split("|")
            need(bool(QUALIFIED.match(t)) and bool(IDENT.match(c)), "column_shape")
            cols.setdefault(t, []).append(c)
            if gen == "false":
                copy_cols.setdefault(t, []).append(c)
        r = ref.exec(["pg_dump", "-U", "postgres", "-d", DATABASE, "-Fc", "--schema-only", "-f", "/work/ref.dump"])
        need(r.returncode == 0, "reference_dump_failed")
        pre = parse_toc(ref.exec(["pg_restore", "-l", "--section=pre-data", "/work/ref.dump"]).stdout.decode())
        post = parse_toc(ref.exec(["pg_restore", "-l", "--section=post-data", "/work/ref.dump"]).stdout.decode())
        need(not parse_toc(ref.exec(["pg_restore", "-l", "--section=data", "/work/ref.dump"]).stdout.decode()), "reference_has_data_entries")
        purpose_trg = [x for x in post if re.match(r"^TRIGGER public database_purpose [a-z_]+ ", x[1])]
        need(len(purpose_trg) == 3, "reference_purpose_triggers")
        rest_post = [x for x in post if x not in purpose_trg]
        need(not [x for x in post if x[1].startswith("ACL ")], "reference_acl_in_post_data")
        # Privileges are replayed LAST (same transaction): the non-superuser table owner must still be able to create
        # the triggers whose functions belong to teka_authz / teka_editor before their EXECUTE is revoked from PUBLIC.
        acl = [x for x in pre if x[1].startswith("ACL ")]
        pre = [x for x in pre if not x[1].startswith("ACL ")]
        segments: Dict[str, List[Dict[str, object]]] = {}
        n = 0
        for group, entries in (("pre", pre), ("purpose_triggers", purpose_trg), ("post", rest_post), ("acl", acl)):
            segments[group] = []
            for role, ids in owner_runs(entries):
                n += 1
                lst = "".join("%d; 0 0 x\n" % i for i in ids)
                ref.put("/work/seg.list", lst.encode())
                r = ref.exec(["pg_restore", "-L", "/work/seg.list", "-f", "-", "/work/ref.dump"])
                need(r.returncode == 0, "reference_segment_failed")
                text = r.stdout
                need(b"SESSION AUTHORIZATION" not in text and b"\\connect" not in text, "reference_segment_shape")
                fn = "schema/%03d_%s.sql" % (n, group)
                write_new(os.path.join(out, fn), text)
                segments[group].append({"file": fn, "sha256": sha256_bytes(text), "role": role or ""})
        timings["reference_seconds"] = round(time.monotonic() - t0, 1)
        # 2. Quarantine: trusted pre-data, then ONLY the archive's TABLE DATA / SEQUENCE SET entries, restored as the
        #    non-superuser migrator into teka_quarantine_<hex> (never a production or disposable-class name).
        t1 = time.monotonic()
        qua.start()
        qua.provision()
        qdb = "teka_quarantine_" + secrets.token_hex(4)
        qua.psql("postgres").run("CREATE DATABASE %s OWNER teka_migrator ENCODING 'UTF8' TEMPLATE template0;\n" % qident(qdb))
        qps = qua.psql(qdb, MIGRATOR)
        qps.run("\\set ON_ERROR_STOP on\nGRANT USAGE, CREATE ON SCHEMA public TO teka_authz, teka_editor;\n"
                + trusted_segments_script(out, segments["pre"]) + "\nREVOKE CREATE ON SCHEMA public FROM teka_authz, teka_editor;\n")
        before = snapshot(qua.psql(qdb), with_fence=False)
        with open(arch, "rb") as fh:
            qua.put("/work/archive.dump", fh.read())
        listing = qua.exec(["pg_restore", "-l", "/work/archive.dump"])
        need(listing.returncode == 0, "archive_not_readable_custom")
        keep = select_archive_data(listing.stdout.decode("utf-8", "strict"), ref_tables, ref_seqs)
        qua.put("/work/data.list", ("\n".join(keep) + "\n").encode())
        r = qua.exec(["pg_restore", "--data-only", "--single-transaction", "--exit-on-error", "--no-owner", "--no-privileges",
                      "-U", MIGRATOR, "-d", qdb, "-L", "/work/data.list", "/work/archive.dump"], timeout=3600)
        need(r.returncode == 0, "quarantine_data_restore_failed")
        after = snapshot(qua.psql(qdb), with_fence=False)
        need(after["catalog_digest"] == before["catalog_digest"] and after["globals_digest"] == before["globals_digest"], "archive_changed_quarantine_schema")
        need(after["manifest_digest"] == point["manifest_digest"], "hold_archive_content_differs_from_fenced_source")
        # 3. Extraction: broker-built binary COPY statements (identifiers from the reference only).
        data_files: Dict[str, Dict[str, object]] = {}
        for i, t in enumerate(ref_tables):
            sel = "COPY (SELECT %s FROM %s) TO STDOUT WITH (FORMAT binary)" % (", ".join(qident(c) for c in copy_cols[t]), qname(t))
            r = qua.exec(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-U", MIGRATOR, "-d", qdb, "-c", sel], timeout=3600)
            need(r.returncode == 0, "quarantine_extract_failed")
            fn = "data/%03d.bin" % i
            write_new(os.path.join(out, fn), r.stdout)
            data_files[t] = {"file": fn, "sha256": sha256_bytes(r.stdout), "rows": after["manifest"]["tables"][t][0]}  # type: ignore[index]
        timings["quarantine_seconds"] = round(time.monotonic() - t1, 1)
    finally:
        ref.remove()
        qua.remove()
    bundle = {"schema": SCHEMA_BUNDLE, "recovery_point_sha256": point_sha, "manifest_digest": point["manifest_digest"],
              "reference": {"catalog_digest": rsnap["catalog_digest"], "catalog_sections": rsnap["catalog_sections"],
                            "globals_digest": rsnap["globals_digest"], "journal": rsnap["journal"],
                            "schema_release": release, "image_id": IMAGE_ID},
              "inventory": {"tables": ref_tables, "sequences": ref_seqs, "copy_columns": copy_cols},
              "segments": segments, "data": data_files, "sequences": after["manifest"]["sequences"],  # type: ignore[index]
              "expected": fd_["manifest"], "plan_id": PLAN_ID, "plan_sha256": plan_sha256(), "timings": timings}
    data = canonical_json(bundle)
    write_new(os.path.join(out, "bundle.json"), data)
    print(json.dumps({"bundle": "PASS", "bundle_sha256": sha256_bytes(data), "tables": len(ref_tables), "segments": n,
                      "timings": timings}, sort_keys=True))
    return 0


def diff_sections(a: Dict[str, str], b: Dict[str, str]) -> str:
    return ",".join(sorted(k for k in set(a) | set(b) if a.get(k) != b.get(k)))


def trusted_segments_script(root: str, segs: List[Dict[str, object]]) -> str:
    """Concatenates trusted reference segments, each replayed under its owner's role (SET ROLE / RESET ROLE)."""
    parts = []
    for s in segs:
        with open(os.path.join(root, s["file"]), "rb") as fh:  # type: ignore[arg-type]
            text = fh.read()
        need(sha256_bytes(text) == s["sha256"], "segment_sha_mismatch")
        role = s["role"]
        if role:
            need(role in ("teka_authz", "teka_editor"), "segment_role_unexpected")
            parts.append("SET ROLE %s;" % role)
        parts.append(text.decode("utf-8"))
        parts.append("RESET ROLE;")
    return "\n".join(parts)


# --------------------------------------------------------------------------------------------------- verbs: target
def target_admin(e: Env) -> Psql:
    return Psql(e.argv("TEKA_DBREC_TEST_PSQL_ADMIN", ["runuser", "-u", "postgres", "--", "psql", "-d", DATABASE]))


PREPARE_SQL = ("SELECT pg_catalog.json_build_object("
               "'system_identifier', (SELECT c.system_identifier::text FROM pg_catalog.pg_control_system() c), "
               "'server_version_num', pg_catalog.current_setting('server_version_num')::int, "
               "'database', pg_catalog.current_database(), "
               "'user_relations', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
               "WHERE n.nspname NOT IN " + SYSTEM_SCHEMAS_SQL + " AND n.nspname !~ '^pg_(toast_)?temp_'), "
               "'user_functions', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace "
               "WHERE n.nspname NOT IN " + SYSTEM_SCHEMAS_SQL + "), "
               "'extra_schemas', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_namespace n WHERE n.nspname NOT IN " + SYSTEM_SCHEMAS_SQL +
               " AND n.nspname <> 'public' AND n.nspname !~ '^pg_(toast_)?temp_'), "
               "'roles_ok', (SELECT pg_catalog.count(*) = 4 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('teka_app', 'teka_authz', 'teka_editor', 'teka_migrator') "
               "AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication), "
               "'app_member_of', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_auth_members m WHERE m.member = 'teka_app'::regrole), "
               "'migrator_sets', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_auth_members m WHERE m.member = 'teka_migrator'::regrole "
               "AND m.roleid IN ('teka_authz'::regrole, 'teka_editor'::regrole) AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option), "
               "'db_owner', (SELECT pg_catalog.pg_get_userbyid(d.datdba) FROM pg_catalog.pg_database d WHERE d.datname = pg_catalog.current_database()), "
               "'hba_open_for_app', (SELECT pg_catalog.count(*) > 0 FROM pg_catalog.pg_hba_file_rules h WHERE h.error IS NULL AND h.auth_method <> 'reject' "
               "AND (h.user_name && ARRAY['teka_app', 'all']::text[]) AND (h.database && ARRAY['teka_production', 'all', 'sameuser', 'samerole']::text[])), "
               "'hba_errors', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_hba_file_rules h WHERE h.error IS NOT NULL), "
               "'app_backends', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_stat_activity a WHERE a.usename = 'teka_app'), "
               "'extensions', (SELECT pg_catalog.string_agg(x.extname, ',' ORDER BY x.extname) FROM pg_catalog.pg_extension x))")


def target_facts(e: Env) -> Dict[str, object]:
    out = lines_of(target_admin(e).run(ro_wrap(PREPARE_SQL + ";\n")))
    need(len(out) == 1, "target_facts_shape")
    return json.loads(out[0])


def target_is_preparable(f: Dict[str, object]) -> List[str]:
    problems = []
    if not (isinstance(f.get("server_version_num"), int) and 170000 <= f["server_version_num"] < 180000):  # type: ignore[operator]
        problems.append("not_postgresql_17")
    if f.get("database") != DATABASE or f.get("db_owner") != MIGRATOR:
        problems.append("database_not_dedicated")
    if f.get("user_relations") != 0 or f.get("user_functions") != 0 or f.get("extra_schemas") != 0:
        problems.append("target_not_empty")
    if f.get("roles_ok") is not True or f.get("app_member_of") != 0 or f.get("migrator_sets") != 2:
        problems.append("role_model_unexpected")
    if f.get("hba_open_for_app") is not False or f.get("hba_errors") != 0 or f.get("app_backends") != 0:
        problems.append("hba_open_for_app")
    if f.get("extensions") != "plpgsql":
        problems.append("extensions_unexpected")
    return problems


def cmd_prepare_target(e: Env, opts: Dict[str, str]) -> int:
    e.require_root()
    f = target_facts(e)
    problems = target_is_preparable(f)
    need(not problems, "target_not_preparable", ",".join(problems))
    os.makedirs(e.state_dir, mode=0o700, exist_ok=True)
    os.makedirs(os.path.join(e.state_dir, "consumed"), mode=0o700, exist_ok=True)
    with StateLock(e):
        path = os.path.join(e.state_dir, "prepared.json")
        need(not os.path.lexists(path), "already_prepared_use_status")
        rec = {"schema": SCHEMA_PREPARED, "hostname": e.hostname(), "system_identifier": f["system_identifier"], "database": DATABASE,
               "nonce": secrets.token_hex(16), "prepared_at": utc_text(e.now())}
        write_new(path, canonical_json(rec))
        fsync_dir(e.state_dir)
    receipt(e, "prepare-target", "PASS", {"system_identifier": rec["system_identifier"]})
    print(json.dumps({"prepared": True, "hostname": rec["hostname"], "system_identifier": rec["system_identifier"], "nonce": rec["nonce"],
                      "database": DATABASE}, sort_keys=True))
    return 0


def cmd_write_target_authorization(e: Env, opts: Dict[str, str]) -> int:
    issued = e.now()
    hours = int(opts.get("valid-hours", "2"))
    need(1 <= hours <= MAX_AUTH_HOURS, "usage_valid_hours")
    rec = {"schema": SCHEMA_TARGET, "kind": "target_authorization", "operation": "adopt",
           "recovery_point_sha256": sha256_file(opts["point"]), "bundle_sha256": sha256_file(os.path.join(opts["bundle"], "bundle.json")),
           "broker_sha256": broker_sha256(), "plan_id": PLAN_ID, "plan_sha256": plan_sha256(),
           "target": {"hostname": opts["target-hostname"], "system_identifier": opts["target-system-identifier"], "database": DATABASE,
                      "nonce": opts["nonce"]},
           "issued_at": utc_text(issued), "expires_at": utc_text(issued + dt.timedelta(hours=hours)), "statement": opts["statement"]}
    check_target_record(rec, issued)
    write_new(opts["out"], canonical_json(rec))
    print(json.dumps({"target_authorization": "written_unsigned", "sha256": sha256_file(opts["out"]),
                      "sign_with": "ssh-keygen -Y sign -f <owner recovery key> -n %s <file>" % NS_TARGET}, sort_keys=True))
    return 0


class StateLock:
    def __init__(self, e: Env):
        os.makedirs(e.state_dir, mode=0o700, exist_ok=True)
        self.path = os.path.join(e.state_dir, ".lock")
        self.fd = -1

    def __enter__(self) -> "StateLock":
        self.fd = os.open(self.path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        try:
            fcntl.flock(self.fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(self.fd)
            raise Refused("another_broker_holds_the_lock")
        return self

    def __exit__(self, *a: object) -> None:
        fcntl.flock(self.fd, fcntl.LOCK_UN)
        os.close(self.fd)


def fsync_dir(path: str) -> None:
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def receipt(e: Env, verb: str, result: str, fields: Dict[str, object]) -> None:
    """Append-only JSON line: codes, counts, digests, durations. Never row content, SQL text or stderr."""
    os.makedirs(e.state_dir, mode=0o700, exist_ok=True)
    rec = {"schema": SCHEMA_RECEIPT, "at": utc_text(utc_now()), "verb": verb, "result": result, "test_mode": e.test, **fields}
    line = (json.dumps(rec, sort_keys=True) + "\n").encode("ascii")
    fd = os.open(os.path.join(e.state_dir, "receipts.jsonl"), os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        os.write(fd, line)
        os.fsync(fd)
    finally:
        os.close(fd)


def private_bundle_copy(src: str, work: str) -> Dict[str, object]:
    """Copies bundle.json and every file it names into the broker's private 0700 work dir (no symlink followed),
    verifying each SHA-256 ON THE COPY: later changes of the source files cannot reach the transaction."""
    os.makedirs(os.path.join(work, "schema"), mode=0o700)
    os.makedirs(os.path.join(work, "data"), mode=0o700)

    def copy(rel: str) -> str:
        need(bool(re.match(r"^(bundle\.json|schema/[0-9]{3}_(pre|purpose_triggers|post|acl)\.sql|data/[0-9]{3}\.bin)\Z", rel)), "bundle_path_shape")
        fd = os.open(os.path.join(src, rel), os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, "rb") as fh:
            need(stat.S_ISREG(os.fstat(fh.fileno()).st_mode), "bundle_file_not_regular")
            dst = os.path.join(work, rel)
            out = os.open(dst, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
            with os.fdopen(out, "wb") as oh:
                shutil.copyfileobj(fh, oh, 1 << 20)
        return sha256_file(dst)

    copy("bundle.json")
    with open(os.path.join(work, "bundle.json"), "rb") as fh:
        raw = fh.read()
    bundle = json.loads(raw)
    need(canonical_json(bundle) == raw and bundle.get("schema") == SCHEMA_BUNDLE, "bundle_shape")
    need(set(bundle["segments"]) == {"pre", "purpose_triggers", "post", "acl"}, "bundle_shape")
    for group in ("pre", "purpose_triggers", "post", "acl"):
        for s in bundle["segments"][group]:
            need(copy(s["file"]) == s["sha256"], "bundle_file_sha_mismatch")
    for t, d in bundle["data"].items():
        need(copy(d["file"]) == d["sha256"], "bundle_file_sha_mismatch")
    bundle["_sha256"] = sha256_bytes(raw)
    return bundle


def tr(code: str) -> str:
    return "RAISE EXCEPTION USING ERRCODE = '%s', MESSAGE = 'teka_recovery:%s';" % (code, code)


def adopt_script(bundle: Dict[str, object], work: str, stage: str, target_sysid: str, issued_at: str, e: Env, app_name: str = "teka-db-recovery") -> str:
    """The single recovery transaction (psql, ON_ERROR_STOP, explicit BEGIN/COMMIT). Every SQL text is either the
    trusted reference's native pg_restore output, a fixed statement of this file, or a statement built here from
    reference identifiers and integer / hex values validated above. Nothing comes from the suspect archive or from
    an owner-supplied string."""
    need(bool(SYSID.match(target_sysid)), "sysid_shape")
    parse_utc(issued_at, "issued_shape")
    inv = bundle["inventory"]
    tables: List[str] = inv["tables"]  # type: ignore[index]
    sequences: List[str] = inv["sequences"]  # type: ignore[index]
    copy_cols: Dict[str, List[str]] = inv["copy_columns"]  # type: ignore[index]
    expected = check_manifest_shape(bundle["expected"])
    ref = bundle["reference"]
    need(set(PRE_SEAL_TABLES) <= set(tables) and SEAL_TABLE in tables and set(RECONCILED_TABLES) <= set(tables) and set(MUST_BE_EMPTY) <= set(tables),
         "inventory_missing_required_tables")
    need(set(expected["tables"]) == set(tables) and set(expected["sequences"]) == set(sequences), "bundle_inventory_mismatch")  # type: ignore[arg-type]
    for k in ("catalog_digest", "globals_digest"):
        need(bool(HEX64.match(ref[k])), "bundle_shape")  # type: ignore[index]
    need(bool(re.match(r"^[0-9]{4}_[a-z0-9_]{1,80}\Z", ref["schema_release"])), "bundle_shape")  # type: ignore[index]
    need(bool(re.match(r"^[A-Za-z0-9/_.-]{1,200}\Z", stage)), "stage_path_shape")
    inj_kind, inj_phase, inj_secs = e.injection()

    need(bool(re.match(r"^teka-db-recovery(-[0-9a-f]{12})?\Z", app_name)), "app_name_shape")
    lab_diag = e.test and e.env.get("TEKA_DBREC_TEST_KEEP_STDERR") == "1"
    out: List[str] = ["\\set ON_ERROR_STOP on", "\\set VERBOSITY %s" % ("verbose" if lab_diag else "sqlstate"),
                      "\\set SHOW_CONTEXT %s" % ("errors" if lab_diag else "never"),
                      "SET application_name = %s;" % sql_literal(app_name)]

    def phase(n: int) -> None:
        out.append("\\echo teka_phase:%d" % n)
        if inj_kind == "fail" and inj_phase == n:
            out.append("DO $teka_inject$ BEGIN RAISE EXCEPTION USING ERRCODE = 'TR099', MESSAGE = 'teka_recovery:TR099'; END $teka_inject$;")
        if inj_kind == "sleep" and inj_phase == n:
            out.append("SELECT pg_catalog.pg_sleep(%d);" % inj_secs)

    def copy_in(t: str) -> None:
        f = bundle["data"][t]["file"]  # type: ignore[index]
        need(bool(re.match(r"^data/[0-9]{3}\.bin\Z", f)), "bundle_path_shape")
        cols = copy_cols[t]
        out.append("\\copy %s (%s) FROM '%s/%s' WITH (FORMAT binary)" % (qname(t), ", ".join(qident(c) for c in cols), stage, f))

    def segments(group: str) -> None:
        out.append(trusted_segments_script(work, bundle["segments"][group]))  # type: ignore[index]
        out.append("RESET ROLE;")

    phase(0)
    out.append("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ;")
    out.append("SET LOCAL lock_timeout = '30s';")
    out.append("SELECT pg_catalog.pg_advisory_xact_lock(%d);" % ADVISORY_KEY)
    out.append("""DO $teka_g0$
BEGIN
  IF session_user::text <> 'teka_migrator' OR current_user::text <> 'teka_migrator'
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname = current_user AND (r.rolsuper OR r.rolbypassrls)) THEN
    %s
  END IF;
  IF pg_catalog.current_database() <> 'teka_production' OR (SELECT c.system_identifier::text FROM pg_catalog.pg_control_system() c) <> %s THEN
    %s
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname NOT IN %s AND n.nspname !~ '^pg_(toast_)?temp_')
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname NOT IN %s)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname NOT IN %s AND n.nspname <> 'public' AND n.nspname !~ '^pg_(toast_)?temp_') THEN
    %s
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_stat_activity a WHERE a.datname = pg_catalog.current_database() AND a.pid <> pg_catalog.pg_backend_pid()
              AND a.backend_type = 'client backend') THEN
    %s
  END IF;
END
$teka_g0$;""" % (tr("TR001"), sql_literal(target_sysid), tr("TR002"), SYSTEM_SCHEMAS_SQL, SYSTEM_SCHEMAS_SQL, SYSTEM_SCHEMAS_SQL, tr("TR003"), tr("TR004")))
    # Temporary: the two definer owners may create in public while their objects are replayed (0019-0023 precedent).
    out.append("GRANT USAGE, CREATE ON SCHEMA public TO teka_authz, teka_editor;")
    phase(10)
    segments("pre")
    phase(20)
    for t in PRE_SEAL_TABLES:
        copy_in(t)
    phase(30)
    segments("purpose_triggers")
    out.append("INSERT INTO public.database_purpose (id, purpose) VALUES (1, 'canonical_production');")
    out.append("""DO $teka_seal$
BEGIN
  IF (SELECT pg_catalog.count(*) FROM public.database_purpose) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.database_purpose p WHERE p.id = 1 AND p.purpose = 'canonical_production' AND p.database_name = 'teka_production'
                    AND p.system_identifier = %s AND p.sealed_by = 'teka_migrator' AND p.sealed_at > %s::timestamptz) THEN
    %s
  END IF;
  IF public.teka_database_purpose_class() IS DISTINCT FROM 'canonical_production' THEN
    %s
  END IF;
END
$teka_seal$;""" % (sql_literal(target_sysid), sql_literal(issued_at), tr("TR010"), tr("TR011")))
    phase(40)
    for t in tables:
        if t not in PRE_SEAL_TABLES and t != SEAL_TABLE:
            copy_in(t)
    seq_values: Dict[str, str] = bundle["sequences"]  # type: ignore[assignment]
    need(seq_values == expected["sequences"], "bundle_sequences_mismatch")
    for s in sequences:
        v = seq_values[s]
        if v != "null":
            need(bool(INT.match(v)), "sequence_value_shape")
            out.append("SELECT pg_catalog.setval(%s::pg_catalog.regclass, %s::bigint, true);" % (sql_literal(qname(s)), v))
    phase(50)
    for s in CANONICAL_SETTINGS:
        out.append("SET LOCAL %s;" % s)
    for t in tables:
        if t == SEAL_TABLE:
            continue
        n, h = expected["tables"][t]  # type: ignore[index]
        need(isinstance(n, int) and bool(HEX64.match(h)), "manifest_shape")
        out.append("DO $teka_m$ DECLARE n bigint; h text; BEGIN %s INTO n, h; IF n <> %d OR h <> %s THEN %s END IF; END $teka_m$;"
                   % (table_digest_select(t), n, sql_literal(h), tr("TR020")))
    for s in sequences:
        out.append("DO $teka_s$ BEGIN IF (%s) <> %s THEN %s END IF; END $teka_s$;" % (sequence_select(s), sql_literal(expected["sequences"][s]), tr("TR021")))  # type: ignore[index]
    out.append("DO $teka_j$ BEGIN IF (%s) <> %s THEN %s END IF; END $teka_j$;" % (JOURNAL_SQL, sql_literal(ref["journal"]), tr("TR022")))  # type: ignore[index]
    phase(60)
    out.append(RECONCILE_SQL)
    # Post-reconcile invariants are proven HERE, before ENABLE RLS exists: afterwards the owner's reads of FORCE-RLS
    # tables fail closed (row_security = off from the trusted segments), and no later step writes any row.
    out.append("""DO $teka_inv$
BEGIN
  IF EXISTS (SELECT 1 FROM public.auth_session) OR EXISTS (SELECT 1 FROM public.auth_step_up) OR EXISTS (SELECT 1 FROM public.auth_session_permit)
     OR EXISTS (SELECT 1 FROM public.auth_mfa_challenge) OR EXISTS (SELECT 1 FROM public.auth_mfa_pending_factor) OR EXISTS (SELECT 1 FROM public.auth_verification)
     OR EXISTS (SELECT 1 FROM public.household_invitation WHERE status = 'pending') THEN %s END IF;
END
$teka_inv$;""" % tr("TR050"))
    phase(70)
    segments("post")
    phase(75)
    segments("acl")
    phase(80)
    out.append("REVOKE CREATE ON SCHEMA public FROM teka_authz, teka_editor;")
    out.append("SET LOCAL search_path = pg_catalog;")
    out.append("""DO $teka_final$
BEGIN
  IF (%s) <> %s THEN %s END IF;
  IF (%s) <> %s THEN %s END IF;
  IF public.teka_schema_release() IS DISTINCT FROM %s THEN %s END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname IN ('public', 'drizzle') AND NOT t.tgisinternal AND t.tgenabled <> 'O') THEN %s END IF;
  IF pg_catalog.has_schema_privilege('teka_authz', 'public', 'CREATE') OR pg_catalog.has_schema_privilege('teka_editor', 'public', 'CREATE')
     OR pg_catalog.has_schema_privilege('teka_app', 'public', 'CREATE') THEN %s END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname = 'teka_app' AND (r.rolsuper OR r.rolbypassrls))
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member = 'teka_app'::pg_catalog.regrole) THEN %s END IF;
  IF public.teka_database_purpose_class() IS DISTINCT FROM 'canonical_production' THEN %s END IF;
END
$teka_final$;""" % (overall_sql(CATALOG_SECTIONS), sql_literal(ref["catalog_digest"]), tr("TR040"),  # type: ignore[index]
                     overall_sql(GLOBALS_SECTIONS), sql_literal(ref["globals_digest"]), tr("TR041"),  # type: ignore[index]
                     sql_literal(ref["schema_release"]), tr("TR042"), tr("TR043"), tr("TR044"), tr("TR045"), tr("TR011")))  # type: ignore[index]
    phase(90)
    out.append("COMMIT;")
    out.append("\\echo teka_phase:100")
    return "\n".join(out) + "\n"


def cmd_adopt(e: Env, opts: Dict[str, str]) -> int:
    e.require_root()
    t0 = time.monotonic()
    conf = read_conf(e)
    now = e.now()
    point_sha, point = verified_record(opts["point"], opts["point-sig"], NS_POINT, e, conf)
    check_point(point)
    auth_sha, auth = verified_record(opts["authorization"], opts["authorization-sig"], NS_TARGET, e, conf)
    check_target_record(auth, now)
    need(auth["recovery_point_sha256"] == point_sha, "authorization_binds_other_point")
    need(auth["broker_sha256"] == broker_sha256(), "authorization_binds_other_broker")
    need(auth["plan_sha256"] == plan_sha256(), "authorization_binds_other_plan")
    tg = auth["target"]
    marker = os.path.join(e.state_dir, "consumed", auth_sha)
    need(not os.path.lexists(marker), "authorization_already_consumed")
    need(tg["hostname"] == e.hostname(), "authorization_binds_other_host")  # type: ignore[index]
    prepared_path = os.path.join(e.state_dir, "prepared.json")
    need(os.path.isfile(prepared_path), "target_not_prepared")
    _, prepared = load_record(prepared_path)
    need(prepared.get("nonce") == tg["nonce"] and prepared.get("system_identifier") == tg["system_identifier"]  # type: ignore[index]
         and prepared.get("hostname") == tg["hostname"], "authorization_binds_other_preparation")  # type: ignore[index]
    facts = target_facts(e)
    need(facts["system_identifier"] == tg["system_identifier"], "authorization_binds_other_cluster")  # type: ignore[index]
    problems = target_is_preparable(facts)
    need(not problems, "target_not_preparable", ",".join(problems))
    work =tempfile.mkdtemp(prefix="teka-dbrec.", dir=conf.get("WORK_PARENT") or None)
    os.chmod(work, 0o700)
    result, code, last_phase = "FAIL", "", -1
    try:
        bundle = private_bundle_copy(opts["bundle"], work)
        need(bundle["_sha256"] == auth["bundle_sha256"], "authorization_binds_other_bundle")
        need(bundle["recovery_point_sha256"] == point_sha and bundle["manifest_digest"] == point["manifest_digest"], "bundle_binds_other_point")
        need(bundle["plan_sha256"] == plan_sha256() and bundle["plan_id"] == PLAN_ID, "bundle_binds_other_plan")
        stage = work
        if e.test and e.env.get("TEKA_DBREC_TEST_STAGE_CONTAINER"):
            stage = "/tmp/teka-dbrec-stage"
        script = adopt_script(bundle, work, stage, str(tg["system_identifier"]), str(auth["issued_at"]), e,  # type: ignore[index]
                              app_name="teka-db-recovery-" + auth_sha[:12])
        # Durable single use BEFORE any mutation: atomic mkdir + receipt + fsync (never removed by this tool).
        with StateLock(e):
            need(not os.path.lexists(marker), "authorization_already_consumed")
            os.mkdir(marker, 0o700)
            write_new(os.path.join(marker, "consumed.json"), canonical_json({"authorization_sha256": auth_sha, "at": utc_text(utc_now()),
                                                                             "nonce": tg["nonce"]}))  # type: ignore[index]
            fsync_dir(marker)
            fsync_dir(os.path.dirname(marker))
            os.rename(prepared_path, os.path.join(e.state_dir, "prepared.used." + str(tg["nonce"])))  # type: ignore[index]
            fsync_dir(e.state_dir)
        receipt(e, "adopt", "STARTED", {"authorization_sha256": auth_sha, "recovery_point_sha256": point_sha, "bundle_sha256": bundle["_sha256"]})
        if stage != work:
            stage_into_test_container(e, work, stage)
        mig = e.argv("TEKA_DBREC_TEST_PSQL_MIGRATOR", ["psql", "-h", conf.get("TARGET_SOCKET_DIR", "/var/run/postgresql"), "-U", MIGRATOR, "-d", DATABASE])
        env = {"PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin", "LC_ALL": "C", "PGAPPNAME": "teka-db-recovery-" + auth_sha[:12]}
        if not e.test:
            env["PGPASSFILE"] = conf.get("MIGRATOR_PASSFILE", "")
            need(os.path.isfile(env["PGPASSFILE"]), "migrator_passfile_missing")
        max_s = int(opts.get("max-seconds", "3600"))
        need(10 <= max_s <= 86400, "usage_max_seconds")
        with open(os.path.join(work, "psql.err"), "wb") as err, open(os.path.join(work, "psql.out"), "wb") as so:
            p = subprocess.Popen(mig + ["-X", "-q", "-A", "-t"], stdin=subprocess.PIPE, stdout=so, stderr=err, env=env)
            assert p.stdin is not None
            timed_out = False
            try:
                p.stdin.write(script.encode("utf-8"))
                p.stdin.close()
                p.wait(timeout=max(1, max_s - int(time.monotonic() - t0)))
            except subprocess.TimeoutExpired:
                timed_out = True
                p.kill()
                p.wait()
            except BrokenPipeError:
                p.wait()
        with open(os.path.join(work, "psql.out"), "rb") as fh:
            phases = [int(m) for m in re.findall(rb"^teka_phase:([0-9]{1,3})$", fh.read(), flags=re.M)]
        last_phase = phases[-1] if phases else -1
        with open(os.path.join(work, "psql.err"), "rb") as fh:
            err_bytes = fh.read()
            codes = sqlstates(err_bytes)
        if e.test and e.env.get("TEKA_DBREC_TEST_KEEP_STDERR") == "1":
            # Disposable lab diagnostics only (synthetic data): never available outside test mode.
            write_new(os.path.join(e.root, "psql-stderr-%s.txt" % secrets.token_hex(3)), err_bytes)
        if timed_out:
            terminate_recovery_backend(e, auth_sha)
            state = committed_state(e)
            result, code = ("COMMITTED_AFTER_TIMEOUT" if state == "committed" else "ROLLED_BACK"), "timeout"
        elif p.returncode == 0 and last_phase == 100:
            result, code = "COMMITTED", ""
        else:
            state = committed_state(e)
            result = "COMMITTED_AMBIGUOUS" if state == "committed" else "ROLLED_BACK"
            code = codes[-1] if codes else "rc=%d" % p.returncode
    except Refused as r:
        code = r.code
        result = "REFUSED"
        raise
    finally:
        shutil.rmtree(work, ignore_errors=True)
        if e.test and e.env.get("TEKA_DBREC_TEST_STAGE_CONTAINER"):
            subprocess.run(["docker", "exec", e.env["TEKA_DBREC_TEST_STAGE_CONTAINER"], "rm", "-rf", "/tmp/teka-dbrec-stage"],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if os.path.lexists(marker):
            receipt(e, "adopt", result, {"authorization_sha256": auth_sha, "code": code, "last_phase": last_phase,
                                         "seconds": round(time.monotonic() - t0, 1), "workdir_removed": not os.path.exists(work)})
    print(json.dumps({"adopt": result, "code": code, "last_phase": last_phase, "seconds": round(time.monotonic() - t0, 1)}, sort_keys=True))
    if result != "COMMITTED":
        return 3
    return cmd_verify(e, {"bundle": opts["bundle"], "point": opts["point"], "point-sig": opts["point-sig"]})


def stage_into_test_container(e: Env, work: str, stage: str) -> None:
    c = e.env["TEKA_DBREC_TEST_STAGE_CONTAINER"]
    r = subprocess.run(["docker", "exec", c, "mkdir", "-p", stage], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    need(r.returncode == 0, "test_stage_failed")
    for sub in ("data",):
        r = subprocess.run(["docker", "cp", os.path.join(work, sub), "%s:%s/" % (c, stage)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        need(r.returncode == 0, "test_stage_failed")


def terminate_recovery_backend(e: Env, auth_sha: str) -> None:
    """After a wall-clock timeout: the server must not keep the transaction; terminate the recovery backend (by its
    unique application_name) and wait until it is gone, so the committed / empty state is then unambiguous."""
    adm = target_admin(e)
    app = "teka-db-recovery-" + auth_sha[:12]
    for _ in range(60):
        out = lines_of(adm.run("SELECT pg_catalog.count(*) FROM pg_catalog.pg_stat_activity WHERE application_name = %s;\n" % sql_literal(app)))
        if out and out[0] == "0":
            return
        adm.run("SELECT pg_catalog.pg_terminate_backend(pid) FROM pg_catalog.pg_stat_activity WHERE application_name = %s;\n" % sql_literal(app))
        time.sleep(1)
    raise Refused("recovery_backend_still_running")


def committed_state(e: Env) -> str:
    """'committed' when the target holds a valid production seal of THIS cluster; 'empty' when it holds no user
    relation; anything else is 'inconsistent' (never expected: the recovery is one transaction)."""
    adm = target_admin(e)
    # Two statements: the class function is only referenced once it is known to exist (parse-time resolution).
    out = lines_of(adm.run(ro_wrap(
        "SELECT CASE WHEN pg_catalog.to_regprocedure('public.teka_database_purpose_class()') IS NOT NULL THEN 'has_class' "
        "WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname NOT IN "
        + SYSTEM_SCHEMAS_SQL + " AND n.nspname !~ '^pg_(toast_)?temp_') THEN 'inconsistent' ELSE 'empty' END;\n")))
    if not out or out[0] != "has_class":
        return out[0] if out else "unknown"
    out = lines_of(adm.run(ro_wrap("SELECT CASE WHEN public.teka_database_purpose_class() = 'canonical_production' THEN 'committed' "
                                   "ELSE 'inconsistent' END;\n")))
    return out[0] if out else "unknown"


def cmd_verify(e: Env, opts: Dict[str, str]) -> int:
    """Read-only, after COMMIT (also usable alone): catalog / globals == the reference; content == the signed point
    except the reconciled tables (their invariants instead) and the new seal; RLS denies teka_app without context."""
    e.require_root()
    t0 = time.monotonic()
    with open(os.path.join(opts["bundle"], "bundle.json"), "rb") as fh:
        raw = fh.read()
    bundle = json.loads(raw)
    need(canonical_json(bundle) == raw, "bundle_shape")
    adm = target_admin(e)
    snap = snapshot(adm, with_fence=False)
    ref = bundle["reference"]
    problems = []
    if snap["catalog_digest"] != ref["catalog_digest"]:
        problems.append("catalog_differs:" + diff_sections(snap["catalog_sections"], ref.get("catalog_sections") or {}))  # type: ignore[arg-type]
    if snap["globals_digest"] != ref["globals_digest"]:
        problems.append("globals_differ")
    if snap["journal"] != ref["journal"]:
        problems.append("journal_differs")
    exp = bundle["expected"]["tables"]
    got = snap["manifest"]["tables"]  # type: ignore[index]
    for t in sorted(exp):
        if t == SEAL_TABLE or t in RECONCILED_TABLES:
            continue
        if got.get(t) != exp[t]:
            problems.append("content_differs:" + t)
    if snap["manifest"]["sequences"] != bundle["expected"]["sequences"]:  # type: ignore[index]
        problems.append("sequences_differ")
    for t in EMPTIED_TABLES:
        if got.get(t, [None])[0] != 0:
            problems.append("not_emptied:" + t)
    if got.get("public.household_invitation", [None])[0] != exp["public.household_invitation"][0]:
        problems.append("invitations_count_differs")
    probe = lines_of(adm.run(ro_wrap(
        "SELECT public.teka_database_purpose_class();\n"
        "SELECT (SELECT p.system_identifier = (SELECT c.system_identifier::text FROM pg_catalog.pg_control_system() c) AND p.sealed_by = 'teka_migrator' "
        "AND p.database_name = 'teka_production' FROM public.database_purpose p);\n"
        "SELECT pg_catalog.count(*) FROM public.household_invitation WHERE status = 'pending';\n"
        "SET LOCAL ROLE teka_app;\n"
        "SELECT (SELECT pg_catalog.count(*) FROM public.child_profile) + (SELECT pg_catalog.count(*) FROM public.household) "
        "+ (SELECT pg_catalog.count(*) FROM public.household_membership) + (SELECT pg_catalog.count(*) FROM public.learning_session);\n"
        "RESET ROLE;\n")))
    if probe != ["canonical_production", "t", "0", "0"]:
        problems.append("probe_failed:" + ",".join(probe[:1]))
    f = target_facts(e)
    if f.get("hba_open_for_app") is not False:
        problems.append("hba_open_before_owner_open")
    result = "PASS" if not problems else "FAIL"
    receipt(e, "verify", result, {"problems": problems, "seconds": round(time.monotonic() - t0, 1), "catalog_digest": snap["catalog_digest"],
                                  "bundle_sha256": sha256_bytes(raw)})
    print(json.dumps({"verify": result, "problems": problems, "seconds": round(time.monotonic() - t0, 1)}, sort_keys=True))
    print("RECOVERY_VERIFY=%s" % result)
    return 0 if result == "PASS" else 3


def last_receipt(e: Env, verb: str) -> Optional[Dict[str, object]]:
    path = os.path.join(e.state_dir, "receipts.jsonl")
    if not os.path.isfile(path):
        return None
    last = None
    with open(path, "rb") as fh:
        for line in fh:
            r = json.loads(line)
            if r.get("verb") == verb:
                last = r
    return last


def cmd_open_check(e: Env, opts: Dict[str, str]) -> int:
    """Read-only readiness to OPEN the target (the owner opens it; nothing is changed here)."""
    e.require_root()
    reasons = []
    v = last_receipt(e, "verify")
    a = last_receipt(e, "adopt")
    if not v or v.get("result") != "PASS":
        reasons.append("verify_not_passed")
    if not a or a.get("result") != "COMMITTED":
        reasons.append("adopt_not_committed")
    if committed_state(e) != "committed":
        reasons.append("target_not_committed")
    _, point = load_record(opts["point"])
    check_point(point)
    _, final = load_record(opts["t-final"])
    need(sha256_file(opts["t-final"]) == point["fence"]["t_final_sha256"], "fence_record_sha_mismatch")  # type: ignore[index]
    try:
        need(bool(opts.get("t-open")), "record_missing")
        _, op = load_record(opts["t-open"])
        check_fence(op, "t_open")
        if not equal_states(final, op):
            reasons.append("hold_source_changed_after_t_final")
        if parse_utc(op["captured_at"], "fence_shape") <= parse_utc(final["captured_at"], "fence_shape"):
            reasons.append("t_open_not_after_t_final")
    except Refused as r:
        reasons.append("t_open_missing_or_not_fenced:" + r.code)
    t_dump = parse_utc(point["fence"]["t_dump_captured_at"], "point_shape")  # type: ignore[index]
    if e.now() < t_dump + dt.timedelta(seconds=EMAIL_VERIFICATION_TTL_SECONDS):
        reasons.append("email_verification_ttl_not_elapsed_since_fence")
    f = target_facts(e)
    if f.get("hba_open_for_app") is not False:
        reasons.append("hba_already_open")
    verdict = "OPEN_READY" if not reasons else "HOLD"
    receipt(e, "open-check", verdict, {"reasons": reasons})
    print(json.dumps({"open_check": verdict, "reasons": reasons}, sort_keys=True))
    print("RECOVERY_OPEN=%s" % verdict)
    return 0 if verdict == "OPEN_READY" else 3


def cmd_status(e: Env, opts: Dict[str, str]) -> int:
    consumed = sorted(os.listdir(os.path.join(e.state_dir, "consumed"))) if os.path.isdir(os.path.join(e.state_dir, "consumed")) else []
    state = committed_state(e)
    a = last_receipt(e, "adopt")
    v = last_receipt(e, "verify")
    print(json.dumps({"status": state, "consumed_authorizations": len(consumed), "last_adopt": a and {k: a.get(k) for k in ("result", "code", "last_phase")},
                      "last_verify": v and v.get("result")}, sort_keys=True))
    return 0


def cmd_assess(e: Env, opts: Dict[str, str]) -> int:
    """Classifies the available evidence: ADOPTABLE (fenced_equal) or HOLD with the precise reason. Never mutates."""
    reasons = []
    recs = {}
    for k, phase in (("t-dump", "t_dump"), ("t-final", "t_final")):
        if not opts.get(k):
            reasons.append("missing_" + phase)
            continue
        try:
            _, r = load_record(opts[k])
            check_fence(r, phase)
            recs[phase] = r
        except Refused as x:
            reasons.append("%s_%s" % (phase, x.code))
    if len(recs) == 2 and not equal_states(recs["t_dump"], recs["t_final"]):
        reasons.append("source_changed_between_fences")
    verdict = "ADOPTABLE" if not reasons else "HOLD"
    print(json.dumps({"assess": verdict, "reasons": reasons, "hold_means": "no adoption; closed quarantine rehearsal only"}, sort_keys=True))
    return 0 if verdict == "ADOPTABLE" else 3


VERBS = {
    "fence-identity": (cmd_fence_identity, ("phase",), ("out",)),
    "assess": (cmd_assess, (), ("t-dump", "t-final")),
    "write-recovery-point": (cmd_write_recovery_point, ("t-dump", "t-final", "archive", "ciphertext", "release-sha", "out"), ("object-key",)),
    "decrypt": (cmd_decrypt, ("point", "point-sig", "encrypted", "identity", "out"), ()),
    "build-bundle": (cmd_build_bundle, ("point", "point-sig", "archive", "t-dump", "t-final", "migrations", "out"), ()),
    "prepare-target": (cmd_prepare_target, (), ()),
    "write-target-authorization": (cmd_write_target_authorization, ("point", "bundle", "target-hostname", "target-system-identifier", "nonce",
                                                                    "statement", "out"), ("valid-hours",)),
    "adopt": (cmd_adopt, ("point", "point-sig", "authorization", "authorization-sig", "bundle"), ("max-seconds",)),
    "verify": (cmd_verify, ("bundle",), ("point", "point-sig")),
    "open-check": (cmd_open_check, ("point", "t-final"), ("t-open",)),
    "status": (cmd_status, (), ()),
}


def main(argv: Sequence[str], environ: Optional[Dict[str, str]] = None) -> int:
    env = dict(os.environ if environ is None else environ)
    args = list(argv)
    if not args or args[0] not in VERBS:
        print(__doc__, file=sys.stderr)
        return 2
    verb = args.pop(0)
    fn, required, optional = VERBS[verb]
    opts: Dict[str, str] = {}
    while args:
        a = args.pop(0)
        if not a.startswith("--") or "=" not in a:
            print("options are --name=value", file=sys.stderr)
            return 2
        k, v = a[2:].split("=", 1)
        if (k not in required and k not in optional) or k in opts:
            print("unknown or duplicate option --%s" % k, file=sys.stderr)
            return 2
        opts[k] = v
    missing = [k for k in required if k not in opts]
    if missing:
        print("missing --%s" % missing[0], file=sys.stderr)
        return 2
    try:
        e = Env(env)
        return fn(e, opts)
    except Refused as r:
        print(json.dumps({"refused": r.code, "detail": r.detail[:200]}, sort_keys=True))
        print("RECOVERY_REFUSED=%s" % r.code)
        return 3


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
