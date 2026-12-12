#!/usr/bin/env python3
"""Teka Edu: cross-cluster PostgreSQL recovery broker, FENCED lane + LOST-SOURCE lane (python3 -I, stdlib only).

PREPARED AND LAB-TESTED ONLY. Every real use needs the owner's separate authorisation for that incident. The bounded
claim is: a FENCED source (write-excluded and machine-attested before AND after its custom-format dump, with equal
digests) can be adopted into a NEW, EMPTY teka_production on another PostgreSQL 17 cluster with its exact content,
schema, ACLs, RLS and history, a FRESH seal derived by the unchanged 0023 guard, and every bearer session, step-up,
challenge and reset invalidated. A COMPLETE loss of the source host uses the separate LOST-SOURCE lane below (signed
snapshot-bound evidence, a fail-safe security reset, an explicit owner loss declaration); anything else (unknown
interval, missing / unequal / attested-only evidence, an unsigned or unattested dump such as a plain nightly copy) is
HOLD: no adoption. Nothing here claims that an unplanned total loss is recoverable without data loss.

Verbs (deploy/ovh/backup/RECOVERY_RUNBOOK.md has the full procedure):
  fence-identity   SOURCE DB VPS, root -> `runuser -u postgres -- psql` (peer), READ ONLY: fence state, catalog,
                   globals, journal and content digests. Run at T_dump, T_final (with --archive: the custom dump
                   taken under the fence is hashed AT SOURCE) and T_open (with --binding: the committed outcome).
                   The record is signed at once by the SOURCE-CUSTODIAN machine key (own principal / namespace,
                   pinned on the owner Mac and the target): the owner never asserts fence evidence.
  write-recovery-point   OWNER MAC: unsigned S1 record from two SIGNED fence records + the plaintext custom archive
                   (its SHA-256 must be the one attested at source in T_final) + the ciphertext. Refuses unless both
                   are fenced and every digest is equal (HOLD otherwise). A nightly dump alone is never eligible.
  decrypt          OWNER MAC: private copy; ciphertext SHA-256 == S1 BEFORE `age -d`; plaintext SHA-256 == S1.
  build-bundle     OWNER MAC (local Docker, offline containers): trusted reference schema from the exact migrations,
                   archive inventory check, data-only quarantine restore as a non-superuser, data extraction.
  prepare-target   TARGET DB host, root: empty teka_production, role model, closed + reloaded HBA; sysid + nonce.
  write-target-authorization   OWNER MAC: unsigned S2 record (single use, <= 6 h, bound to everything above).
  adopt            TARGET DB host, root, under the state lock for its whole run: verifies S1 + S2 (pinned owner
                   Ed25519, dedicated namespaces), private copy of the bundle, consumes S2 durably (generation
                   record), then ONE psql transaction as teka_migrator; writes the generation outcome; verifies.
  verify           TARGET, read-only: signed S1 + S2 of the COMMITTED generation; digests recomputed live.
  open-check       TARGET, read-only: the committed generation re-verified live + a SIGNED T_open bound to its
                   outcome, fresh, equal to T_final + token TTLs elapsed + HBA still closed. Prints OPEN_READY with
                   the binding the owner compares before opening, or HOLD. Opening is the owner's separate act.
  status           read-only: generations (consumed / outcome) and the committed / empty state of the target.

LOST-SOURCE lane (owner decision 2026-11-20, DR option B; RECOVERY_RUNBOOK §12). For a COMPLETE loss of the source
host only. It never claims zero data loss: every write after the recovery point is lost (RPO = time since the last
good 15-minute snapshot), and the fixed plan teka-recovery-lost-reset/1 treats every restored security state as
possibly stale (all passwords cleared, all staff grants revoked, all caregiver memberships ended; factors kept).
  snapshot-identity           SOURCE, root, read only (the 15-minute job): digests + pg_dump -Fc in ONE exported
                              snapshot, signed by the source custodian. Never a fenced point.
  write-lost-recovery-point   OWNER MAC: unsigned S1 (interval evidence snapshot_bound_lost_source) from the signed
                              snapshot record + the archive it attests + the ciphertext; --declare-source-lost=yes.
  build-lost-bundle           OWNER MAC: build-bundle with the snapshot record in place of the fence records.
  prepare-target / write-target-authorization / adopt / verify   unchanged verbs; the lane, plan and the exact owner
                              statement (a loss declaration) are DERIVED from the signed point.
  open-check-lost             TARGET, read-only: committed generation re-verified live + HBA closed + 24 h TTL
                              elapsed since the committed outcome. OPEN_READY or HOLD.

V2 databases (0024-0031, and 0032 once merged; Phase 08.2, gate R61; RECOVERY_RUNBOOK §7a): the data scope is public + drizzle + the
reviewed V2 schemas (DATA_SCHEMAS, V2_SCHEMA_SETS); every V2 table is classified (V2_KEPT_TABLES, V2_TOGGLE_TABLES) and
anything else refuses; V2 content is in the signed manifest; the plan turns every V2 switch off (TR052 proves it). A
V1 database is unaffected (no V2 table in its reference; the V2 plan part is a no-op).

Exit: 0 PASS / ADOPTABLE / OPEN_READY | 2 usage | 3 refused, FAIL or HOLD.
Test mode (disposable only): TEKA_DBREC_TEST_ROOT=<private dir holding .teka-dbrec-disposable>, never as root;
state and config under that root; database runners MUST be `docker exec -i <teka-dbrec-* container>` of an
offline container labelled teka.disposable (verified); fault injection; every receipt says test_mode=true.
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
import signal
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
# The source custodian: a machine key held root-only on the SOURCE DB VPS, provisioned and pinned BEFORE any
# incident. It signs fence records only; it can never sign S1 / S2 and the owner key can never sign a fence.
SOURCE_PRINCIPAL = "teka-db-source-custodian"
NS_FENCE = "teka-db-source-fence@v1"
SCHEMA_FENCE = "teka-db-fence-identity/2"
SCHEMA_POINT = "teka-db-recovery-point/1"
SCHEMA_TARGET = "teka-db-recovery-target/1"
SCHEMA_BUNDLE = "teka-db-recovery-bundle/1"
SCHEMA_PREPARED = "teka-db-recovery-prepared/1"
SCHEMA_RECEIPT = "teka-db-recovery-receipt/1"
SCHEMA_GENERATION = "teka-db-recovery-generation/1"
SCHEMA_OUTCOME = "teka-db-recovery-outcome/1"
COMMITTED_RESULTS = ("COMMITTED", "COMMITTED_AFTER_TIMEOUT", "COMMITTED_AMBIGUOUS")
OUTCOME_RESULTS = COMMITTED_RESULTS + ("ROLLED_BACK", "NOT_STARTED", "AMBIGUOUS")
CLOCK_SKEW_SECONDS = 5 * 60
T_OPEN_MAX_AGE_SECONDS = 60 * 60
RESOLVE_SECONDS = 90  # fixed budget, after the --max-seconds deadline, to kill / terminate / resolve read-only
PLAN_ID = "teka-recovery-reconcile/3"  # /3 (Phase 08.2, R61): /2 + the V2 part (V2_RECONCILE_SQL)
INTERVAL_FENCED = "fenced_equal"
TARGET_STATEMENT = "I authorise one adoption of this fenced recovery point into this empty target."
# LOST-SOURCE lane (owner decision 2026-11-20, DR option B): the source DB host is gone, so it can neither be fenced
# nor attest T_final / T_open. The recovery point is instead SNAPSHOT-BOUND: the 15-minute job computed the digests
# and ran pg_dump inside ONE exported repeatable-read snapshot, and the source custodian signed that record at once.
# Every write after the snapshot is LOST (RPO = the gap between the last good snapshot and the loss; never zero), and
# which security changes it contained is unknowable, so the fixed reset plan below applies fail-safe to EVERY adult.
INTERVAL_LOST = "snapshot_bound_lost_source"
PLAN_ID_LOST = "teka-recovery-lost-reset/2"  # /2 (Phase 08.2, R61): reconcile/3 + the unchanged lost-reset/1 fragment
# Plan ids of earlier broker versions. A record naming one is refused with its own code (never "malformed"): no real
# generation of them exists (the broker was only ever lab-run), and their S2 is bound to the old broker file anyway.
RETIRED_PLAN_IDS = ("teka-recovery-reconcile/2", "teka-recovery-lost-reset/1")
TARGET_STATEMENT_LOST = ("I declare the source database host lost and authorise one adoption of this snapshot-bound recovery point "
                         "into this empty target, accepting that every write after it is lost.")
SCHEMA_SNAPSHOT = "teka-db-snapshot-identity/1"
SNAPSHOT_ID = re.compile(r"^[0-9A-F]{8}-[0-9A-F]{8}-[0-9]{1,10}\Z")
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
# Data / content scope (R61, Phase 08.2): public + drizzle (V1, 0000-0023) and the reviewed V2 schemas of 0024-0031.
# Any other schema is outside the scope: its data entries are refused (TOC_DATA) and its catalog objects make the
# source differ from the trusted reference (HOLD). V2_SCHEMA_SETS are the only V2 sets ever accepted (the same reviewed
# sets as scripts/db/production/production-db.ts V2_REVIEWED_SCHEMA_SETS), plus "none" for a V1 database.
V2_SCHEMAS = ("teka_superadmin", "teka_v2", "teka_v2_pilot", "teka_v2_release")
DATA_SCHEMAS = ("public", "drizzle") + V2_SCHEMAS
V2_SCHEMA_SETS = ((), ("teka_v2", "teka_v2_pilot", "teka_v2_release"), ("teka_superadmin", "teka_v2", "teka_v2_pilot", "teka_v2_release"))
_SCHEMA_ALT = "|".join(DATA_SCHEMAS)
_SCHEMAS_SQL = "(%s)" % ", ".join("'%s'" % n for n in DATA_SCHEMAS)
QUALIFIED = re.compile(r"^(%s)\.[a-z_][a-z0-9_]{0,62}\Z" % _SCHEMA_ALT)
INT = re.compile(r"^-?[0-9]{1,19}\Z")
HOSTNAME = re.compile(r"^[a-z0-9][a-z0-9.-]{0,252}\Z")
UTC_TS = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\Z")
TOC_LINE = re.compile(r"^(\d+); (\d+) (\d+) (.+)\Z")
TOC_DATA = re.compile(r"^(TABLE DATA|SEQUENCE SET) (%s) ([a-z_][a-z0-9_]{0,62}) ([a-z_][a-z0-9_]{0,62})\Z" % _SCHEMA_ALT)
DATA_LIKE = re.compile(r"^(TABLE DATA|SEQUENCE SET|BLOB|BLOBS|BLOB DATA|LARGE OBJECT|LARGE OBJECTS|MATERIALIZED VIEW DATA) ")
ALLOWED_SIGNERS_RE = re.compile(r'^teka-db-recovery-owner namespaces="teka-db-recovery-point@v1,teka-db-recovery-target@v1" '
                                r'ssh-ed25519 ([A-Za-z0-9+/]{68})(?: [A-Za-z0-9@._-]{1,64})?\n?\Z')
SOURCE_SIGNERS_RE = re.compile(r'^teka-db-source-custodian namespaces="teka-db-source-fence@v1" '
                               r'ssh-ed25519 ([A-Za-z0-9+/]{68})(?: [A-Za-z0-9@._-]{1,64})?\n?\Z')
# Which signer file, principal and pattern verify which namespace (never interchangeable).
TRUST = {NS_POINT: ("ALLOWED_SIGNERS", PRINCIPAL, ALLOWED_SIGNERS_RE), NS_TARGET: ("ALLOWED_SIGNERS", PRINCIPAL, ALLOWED_SIGNERS_RE),
         NS_FENCE: ("SOURCE_SIGNERS", SOURCE_PRINCIPAL, SOURCE_SIGNERS_RE)}
DETAIL_SAFE = re.compile(r"^[a-z0-9_.,:=@/-]{0,200}\Z")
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
# The fixed reconciliation plan teka-recovery-reconcile/2 (parameter-free; runs BEFORE any trigger, policy or FK
# exists, after the loaded content was proven equal to the signed recovery point).
EMPTIED_TABLES = ("public.auth_mfa_pending_factor", "public.auth_session_permit", "public.auth_step_up",
                  "public.auth_mfa_challenge", "public.auth_session", "public.auth_verification")
MUST_BE_EMPTY = ("public.auth_mfa_operator_authorization", "public.learning_test_clock")
RECONCILED_TABLES = EMPTIED_TABLES + ("public.household_invitation", "public.mail_outbox")
# Mail: every row (history, ledger, digests) is kept. An outbox job still active at the fence is finished in a
# NATIVE terminal status, never re-sent and never enqueued: a CLAIMED job may have been handed to the provider, so it
# becomes abandoned_unknown (uncertain), exactly the reaper's SMTP rule; a PENDING job becomes the window-expiry
# status (abandoned_unknown if already uncertain, else abandoned_not_accepted), the sweep's own rule. The guard
# triggers do not exist yet at this step, so completion time, lease and claim are set as they would set them; the
# table's CHECK constraints (certainty, completion and lease pairing) are live and enforce the result.
RECONCILE_SQL_V1 = """-- teka-recovery-reconcile/2 (fixed; no parameter; reviewed with the broker)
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
UPDATE public.mail_outbox SET status = 'abandoned_unknown', uncertain = true, claim_token = NULL, lease_until = NULL, last_outcome = 'lease_expired', completed_at = pg_catalog.now() WHERE record_kind = 'outbox' AND status = 'claimed';
UPDATE public.mail_outbox SET status = CASE WHEN uncertain THEN 'abandoned_unknown' ELSE 'abandoned_not_accepted' END, last_outcome = 'window_expired', completed_at = pg_catalog.now() WHERE record_kind = 'outbox' AND status = 'pending';
"""
# V2 (0024-0031; Phase 08.2, R61). Every V2 table is classified here; build-bundle and adopt refuse a reference holding
# any other table in a V2 schema (v2_table_unclassified) or any other V2 schema set (v2_schema_set_unreviewed).
#   keep         : content (curriculum, editions, enrollments, attempts, events, approvals, the pilot allow-list,
#                  review records) is restored exactly and proven equal to the signed point, like every V1 table.
#   switches_off : the three runtime-toggle singletons. A recovered database opens with EVERY V2 switch off: the owner
#                  re-enables V2 through the signed operator path (scripts/v2/release-lib.ts; `off` needs no envelope,
#                  `on` does). Same principle as the sessions above: no bearer of the old state carries over.
# Nothing else in V2 is a session, a token or an unfinished delivery (attempts resume by design; edition events and
# approvals are append-only history), so nothing else is changed.
V2_TOGGLE_TABLES = ("teka_v2.runtime_toggle", "teka_v2_pilot.runtime_toggle", "teka_v2_release.runtime_toggle")
V2_KEPT_TABLES = (
    "teka_superadmin.media_review_event",
    "teka_v2.academic_year", "teka_v2.calendar_profile", "teka_v2.calendar_profile_version", "teka_v2.child_grade_enrollment",
    "teka_v2.curriculum_release", "teka_v2.daily_assignment", "teka_v2.grade", "teka_v2.lesson", "teka_v2.lesson_media",
    "teka_v2.lesson_version", "teka_v2.media_asset", "teka_v2.media_asset_version", "teka_v2.media_review", "teka_v2.objective",
    "teka_v2.objective_prerequisite", "teka_v2.objective_version", "teka_v2.progression_step", "teka_v2.published_release",
    "teka_v2.release_event", "teka_v2.source_edition", "teka_v2.source_reference",
    "teka_v2_pilot.attempt_event", "teka_v2_pilot.attempt_not_assessed", "teka_v2_pilot.edition_event", "teka_v2_pilot.lesson_attempt",
    "teka_v2_pilot.lesson_edition", "teka_v2_pilot.visible_edition",
    "teka_v2_release.edition_approval", "teka_v2_release.pilot_household",
    # Phase 09-A (APP stream, 0032_v2_pilot_programme, sha256 7bc5d0cc…1c23): the optional singleton pilot window. Kept
    # exactly like the other release records; it enables nothing by itself (every gate, the switches first, still applies,
    # and a recovered database opens with every switch off).
    "teka_v2_release.pilot_programme",
)
# Tables that exist only from a later reviewed migration (classified ahead of the merge of that migration): a tool that
# compares the classification with a tree or a database expects such a table only once its migration is present/applied.
V2_TABLE_SINCE = {"teka_v2_release.pilot_programme": "0032_v2_pilot_programme"}
# The V2 part runs only when V2 schemas exist (a V1 database: no-op) and refuses any unreviewed schema set (TR031). The
# UPDATEs name the reviewed switch columns; the invariant V2_INVARIANT_DO then proves that EVERY boolean column of the
# three singletons is false, so a switch added later without a broker review fails closed (TR052) instead of surviving.
V2_RECONCILE_SQL = """-- teka-recovery-reconcile/3 V2 part (fixed; no parameter; reviewed with the broker)
DO $teka_v2$
DECLARE s text[];
BEGIN
  SELECT coalesce(pg_catalog.array_agg(n.nspname::text ORDER BY n.nspname::text), '{}') INTO s FROM pg_catalog.pg_namespace n
   WHERE n.nspname IN ('teka_superadmin', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release');
  IF s = '{}'::text[] THEN
    RETURN;
  END IF;
  IF s <> ARRAY['teka_v2', 'teka_v2_pilot', 'teka_v2_release'] AND s <> ARRAY['teka_superadmin', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release'] THEN
    RAISE EXCEPTION USING ERRCODE = 'TR031', MESSAGE = 'teka_recovery:TR031';
  END IF;
  UPDATE teka_v2.runtime_toggle SET published_read = false, staff_draft_read = false, family_enrollment_write = false, updated_at = pg_catalog.now();
  UPDATE teka_v2_pilot.runtime_toggle SET staff_editorial = false, family_read = false, family_progress = false, updated_at = pg_catalog.now();
  UPDATE teka_v2_release.runtime_toggle SET family_read = false, family_progress = false;
END
$teka_v2$;
"""
# The reviewed shape (column name:type, sorted) of each V2 switch table (0024 / 0025 / 0026). TR053: a table whose
# columns differ (a renamed, added, retyped or non-boolean switch) is refused, never guessed at.
V2_TOGGLE_COLUMNS = (
    ("teka_v2", "family_enrollment_write:boolean,id:smallint,published_read:boolean,staff_draft_read:boolean,updated_at:timestamp with time zone"),
    ("teka_v2_pilot", "family_progress:boolean,family_read:boolean,id:smallint,staff_editorial:boolean,updated_at:timestamp with time zone"),
    ("teka_v2_release", "family_progress:boolean,family_read:boolean,id:smallint"),
)
V2_INVARIANT_DO = """DO $teka_v2inv$
DECLARE r record; v boolean; cols text;
BEGIN
  FOR r IN SELECT x.s, x.want FROM (VALUES @V2_TOGGLE_COLUMNS@) AS x(s, want) WHERE pg_catalog.to_regnamespace(x.s) IS NOT NULL LOOP
    IF pg_catalog.to_regclass(pg_catalog.quote_ident(r.s) || '.runtime_toggle') IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'TR053', MESSAGE = 'teka_recovery:TR053';
    END IF;
    SELECT pg_catalog.string_agg(a.attname::text || ':' || pg_catalog.format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname::text) INTO cols
      FROM pg_catalog.pg_attribute a WHERE a.attrelid = pg_catalog.to_regclass(pg_catalog.quote_ident(r.s) || '.runtime_toggle')
       AND a.attnum > 0 AND NOT a.attisdropped;
    IF cols IS DISTINCT FROM r.want THEN
      RAISE EXCEPTION USING ERRCODE = 'TR053', MESSAGE = 'teka_recovery:TR053';
    END IF;
  END LOOP;
  FOR r IN SELECT n.nspname::text AS s, c.relname::text AS t, a.attname::text AS col FROM pg_catalog.pg_attribute a
             JOIN pg_catalog.pg_class c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE c.relname = 'runtime_toggle' AND n.nspname IN ('teka_v2', 'teka_v2_pilot', 'teka_v2_release')
              AND a.attnum > 0 AND NOT a.attisdropped AND a.atttypid = 'pg_catalog.bool'::pg_catalog.regtype LOOP
    EXECUTE pg_catalog.format('SELECT pg_catalog.bool_or(%I) FROM %I.%I', r.col, r.s, r.t) INTO v;
    IF v IS DISTINCT FROM false THEN
      RAISE EXCEPTION USING ERRCODE = 'TR052', MESSAGE = 'teka_recovery:TR052';
    END IF;
  END LOOP;
END
$teka_v2inv$;""".replace("@V2_TOGGLE_COLUMNS@", ", ".join("('%s', '%s')" % x for x in V2_TOGGLE_COLUMNS))
RECONCILE_SQL = RECONCILE_SQL_V1 + V2_RECONCILE_SQL
# Replaying a reference segment owned by teka_authz / teka_editor needs USAGE + CREATE on the schema it creates in.
# public: granted for the whole transaction and its CREATE revoked at the end (0019-0023 precedent). A V2 schema is
# created BY the pre-data segments, so the grant is repeated (idempotent, only for V2 schemas that exist) before each
# SET ROLE, and both privileges are revoked at the end (0030 grants then revokes them on teka_superadmin the same way;
# no V2 schema grants anything to the two definer owners in the reviewed final state, which TR040 proves).
V2_DEFINER_GRANT_DO = """DO $teka_v2g$
DECLARE n text;
BEGIN
  FOR n IN SELECT x.nspname::text FROM pg_catalog.pg_namespace x WHERE x.nspname IN ('teka_superadmin', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release') LOOP
    EXECUTE pg_catalog.format('GRANT USAGE, CREATE ON SCHEMA %I TO teka_authz, teka_editor', n);
  END LOOP;
END
$teka_v2g$;"""
V2_DEFINER_REVOKE_DO = V2_DEFINER_GRANT_DO.replace("$teka_v2g$", "$teka_v2r$").replace("GRANT USAGE, CREATE ON SCHEMA %I TO", "REVOKE USAGE, CREATE ON SCHEMA %I FROM")


def v2_scope(tables: Sequence[str]) -> Tuple[str, ...]:
    """The V2 schema set of an inventory (a V1 inventory: ()). Refuses an unreviewed set or an unclassified V2 table."""
    present = tuple(sorted({t.split(".", 1)[0] for t in tables} & set(V2_SCHEMAS)))
    need(present in V2_SCHEMA_SETS, "v2_schema_set_unreviewed", ",".join(present))
    unknown = sorted(t for t in tables if t.split(".", 1)[0] in V2_SCHEMAS and t not in V2_KEPT_TABLES and t not in V2_TOGGLE_TABLES)
    need(not unknown, "v2_table_unclassified", ",".join(unknown)[:180])
    if present:
        need(set(V2_TOGGLE_TABLES) <= set(tables), "v2_table_unclassified", "runtime_toggle_missing")
    return present

# The fixed LOST-SOURCE reset teka-recovery-lost-reset/1, appended to RECONCILE_SQL for a snapshot_bound_lost_source
# point only (same phase: before any trigger, policy or FK exists, after the content was proven equal to the signed
# snapshot). A change made after the snapshot (a new password, a replaced factor, a revocation, a deletion request, a
# caregiver removal) is LOST and cannot be known, so each restored security state is treated as possibly stale:
#   - passwords: every credential verifier is cleared. Better Auth 1.7.13 refuses a sign-in on a null password (same
#     timing as a wrong one) and its reset writes a new verifier into the same credential row: access returns only
#     through a fresh single-use e-mail reset after opening. Old, resurrected and stolen passwords all stop working.
#     credential_version +1 and security_epoch +1, exactly what the live teka_bump_on_credential trigger would do.
#   - staff: every active grant is revoked (final, per the 0001 guard), so a resurrected grant or a resurrected
#     factor confers nothing; the owner re-provisions each confirmed grant as a NEW row through the reviewed operator
#     path. security_epoch +1 per affected adult (the staff_role_grant trigger's effect).
#   - caregivers: every active caregiver membership ends ('removed'); RLS requires an active membership for every
#     child read / record (0004), so a resurrected grant reads nothing; household owners re-invite. Grant rows are
#     left as recorded: the reset has no real actor to name as their revoker.
#   - factors (TOTP, A2 bank) are KEPT: all-factor-loss recovery is disabled, so removing them could lock staff out
#     for good; without a password and a grant a resurrected factor opens nothing.
#   - deletion requests made after the snapshot are lost: the account stays inaccessible (no verifier) until the owner
#     re-applies the request from the off-host evidence (RECOVERY_RUNBOOK §12). Nothing is deleted here.
LOST_RESET_SQL = """-- teka-recovery-lost-reset/1 (fixed; no parameter; snapshot_bound_lost_source only; reviewed with the broker)
UPDATE public.auth_security_state s SET credential_version = s.credential_version + 1, security_epoch = s.security_epoch + 1, changed_at = pg_catalog.now()
 WHERE EXISTS (SELECT 1 FROM public.auth_account a WHERE a.user_id = s.user_id AND a.password IS NOT NULL);
UPDATE public.auth_account SET password = NULL, updated_at = pg_catalog.now() WHERE password IS NOT NULL;
UPDATE public.auth_security_state s SET security_epoch = s.security_epoch + 1, changed_at = pg_catalog.now()
 WHERE EXISTS (SELECT 1 FROM public.staff_role_grant g WHERE g.user_id = s.user_id AND g.revoked_at IS NULL);
UPDATE public.staff_role_grant SET revoked_at = pg_catalog.now(), revoked_by_operator = 'teka-db-recovery:lost-source',
       revoke_reason = 'lost-source restore: suspended until the owner re-confirms this grant' WHERE revoked_at IS NULL;
UPDATE public.household_membership SET status = 'removed', ended_at = pg_catalog.now() WHERE role = 'caregiver' AND status = 'active';
"""
LOST_RESET_TABLES = ("public.auth_account", "public.auth_security_state", "public.staff_role_grant", "public.household_membership")
LOST_INVARIANT_SQL = ("NOT EXISTS (SELECT 1 FROM public.auth_account WHERE password IS NOT NULL) "
                      "AND NOT EXISTS (SELECT 1 FROM public.staff_role_grant WHERE revoked_at IS NULL) "
                      "AND NOT EXISTS (SELECT 1 FROM public.household_membership WHERE role = 'caregiver' AND status = 'active')")
# plan id -> the exact SQL its plan_sha256 covers; the lane is DERIVED from the signed point, never chosen freely.
PLAN_SQL = {PLAN_ID: RECONCILE_SQL, PLAN_ID_LOST: RECONCILE_SQL + LOST_RESET_SQL}
LANES = {INTERVAL_FENCED: (PLAN_ID, TARGET_STATEMENT), INTERVAL_LOST: (PLAN_ID_LOST, TARGET_STATEMENT_LOST)}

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

# TD-85 (Phase 10-A). teka_preflight, the read-only PREFLIGHT role created in production by AUTH-ROLE (2026-12-11 16:40Z,
# deploy/ovh/db/provision-teka-preflight-role.sql) and widened by AUTH-GRANT (2026-12-12 07:38Z, FIRST-RELEASE-PROCEDURE
# §9a), holds ACL entries and per-database settings that are part of the source CATALOG digest. The reference built from
# the migrations alone therefore differs from every archive taken since AUTH-ROLE (hold_catalog_differs_from_reference).
# The reference now replays, in its disposable cluster only, ONE of three fixed overlays and accepts the first whose
# catalog equals the signed point EXACTLY (nothing is relaxed: an archive matching none of them is HOLD as before):
#   absent  : no overlay (archives before AUTH-ROLE).
#   base    : PREFLIGHT_ROLE_SQL + PREFLIGHT_BASE_GRANT_SQL (AUTH-ROLE: the role, CONNECT, 3 settings, V1 reference reads).
#   base_v2 : base + PREFLIGHT_V2_GRANT_SQL (AUTH-GRANT §9a; V2 schemas only).
# The overlay is recorded in the bundle (bound by its SHA-256 in S2). The object grants reach the target through the
# reference's own ACL segment; the role, its CONNECT and its settings need a superuser, so the TARGET gets them from the
# owner-run deploy/ovh/db/provision-teka-recovery-preflight-role.sql (same lines as PREFLIGHT_ROLE_SQL, asserted by a unit
# test), and prepare-target / adopt / verify require exactly that shape: NOLOGIN (no password exists on the target),
# no superuser / BYPASSRLS / CREATEDB / CREATEROLE / REPLICATION, member of pg_read_all_stats only, no member of its own.
PREFLIGHT_ROLE = "teka_preflight"
PREFLIGHT_ROLE_SQL = [
    "CREATE ROLE teka_preflight WITH NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT 2;",
    "GRANT pg_read_all_stats TO teka_preflight;",
    "GRANT CONNECT ON DATABASE teka_production TO teka_preflight;",
    "ALTER ROLE teka_preflight IN DATABASE teka_production SET default_transaction_read_only = on;",
    "ALTER ROLE teka_preflight IN DATABASE teka_production SET statement_timeout = '60s';",
    "ALTER ROLE teka_preflight IN DATABASE teka_production SET idle_in_transaction_session_timeout = '30s';",
]
# The settings PREFLIGHT_ROLE_SQL leaves in pg_db_role_setting (sorted), checked live on the target.
PREFLIGHT_SETTINGS = "default_transaction_read_only=on,idle_in_transaction_session_timeout=30s,statement_timeout=60s"
# The REFERENCE tables of provision-teka-preflight-role.sql (no family, child, learning or auth data; the unit test
# asserts the set equals that file's GRANT SELECT list).
PREFLIGHT_BASE_TABLES = (
    "public.academic_year", "public.calendar_day", "public.competency", "public.competency_prerequisite",
    "public.competency_shared_rule", "public.curriculum_revision", "public.database_purpose", "public.editorial_asset_descriptor",
    "public.editorial_finding", "public.editorial_finding_resolution", "public.editorial_media", "public.editorial_presentation",
    "public.editorial_publication_event", "public.editorial_qa_gate", "public.editorial_revision_asset",
    "public.editorial_workflow_event", "public.learning_test_clock", "public.lesson_activity", "public.lesson_activity_competency",
    "public.lesson_revision", "public.lesson_slot", "public.lesson_slot_tag", "public.monthly_package", "public.owner_decision",
    "public.owner_decision_attestation", "public.owner_visibility_change", "public.package_revision", "public.published_lesson",
    "public.shared_rule", "public.staff_guard",
)
PREFLIGHT_BASE_GRANT_SQL = [
    "GRANT USAGE ON SCHEMA drizzle TO teka_preflight;",
    "GRANT SELECT ON drizzle.__drizzle_migrations TO teka_preflight;",
    "GRANT USAGE ON SCHEMA public TO teka_preflight;",
    "GRANT EXECUTE ON FUNCTION public.teka_database_purpose_class(), public.teka_is_disposable_database() TO teka_preflight;",
    "GRANT SELECT ON %s TO teka_preflight;" % ", ".join(PREFLIGHT_BASE_TABLES),
]
# FIRST-RELEASE-PROCEDURE §9a, verbatim (the unit test asserts each line is in that section).
PREFLIGHT_V2_GRANT_SQL = [
    "GRANT USAGE ON SCHEMA teka_v2, teka_v2_pilot, teka_v2_release TO teka_preflight;",
    "GRANT SELECT (media_manifest_sha256) ON teka_v2_release.edition_approval TO teka_preflight;",
    "GRANT SELECT ON teka_v2_release.pilot_programme, teka_v2_release.runtime_toggle, teka_v2_pilot.runtime_toggle, teka_v2.runtime_toggle TO teka_preflight;",
]
PREFLIGHT_V2_TABLES = ("teka_v2_release.pilot_programme", "teka_v2_release.runtime_toggle", "teka_v2_pilot.runtime_toggle", "teka_v2.runtime_toggle")
PREFLIGHT_OVERLAYS = ("absent", "base", "base_v2")
# Every relation teka_preflight may read (table or any column), per overlay; verify proves the LIVE set is exactly this.
PREFLIGHT_READABLE = {"absent": (), "base": tuple(sorted(("drizzle.__drizzle_migrations",) + PREFLIGHT_BASE_TABLES)),
                      "base_v2": tuple(sorted(("drizzle.__drizzle_migrations",) + PREFLIGHT_BASE_TABLES + PREFLIGHT_V2_TABLES
                                              + ("teka_v2_release.edition_approval",)))}
# One read-only probe, run as the superuser admin on the target: 'absent' | 'reviewed' | 'unexpected' for the role itself
# (attributes, no password verifier, memberships, settings, database privileges, ownerships, CREATE anywhere). The role
# is resolved through a subquery, never a ::regrole literal (that would be folded at plan time and fail when absent).
_PF = "(SELECT a.oid FROM pg_catalog.pg_authid a WHERE a.rolname = 'teka_preflight')"
PREFLIGHT_STATE_SQL = (
    "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_authid a WHERE a.rolname = 'teka_preflight') THEN 'absent' "
    "WHEN (SELECT NOT a.rolcanlogin AND NOT a.rolsuper AND NOT a.rolbypassrls AND NOT a.rolcreatedb AND NOT a.rolcreaterole "
    "AND NOT a.rolreplication AND a.rolinherit AND a.rolconnlimit = 2 AND a.rolpassword IS NULL AND a.rolvaliduntil IS NULL "
    "FROM pg_catalog.pg_authid a WHERE a.rolname = 'teka_preflight') "
    "AND (SELECT coalesce(pg_catalog.string_agg(z.t, ',' ORDER BY z.t COLLATE \"C\"), '') FROM (SELECT pg_catalog.pg_get_userbyid(m.roleid)::text "
    "|| ':' || m.admin_option::text AS t FROM pg_catalog.pg_auth_members m WHERE m.member = @PF@) z) = 'pg_read_all_stats:false' "
    "AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.roleid = @PF@) "
    "AND (SELECT coalesce(pg_catalog.string_agg(z.t, ',' ORDER BY z.t COLLATE \"C\"), '') FROM (SELECT coalesce(d.datname::text, '*') "
    "|| '/' || x AS t FROM pg_catalog.pg_db_role_setting s LEFT JOIN pg_catalog.pg_database d ON d.oid = s.setdatabase, "
    "pg_catalog.unnest(s.setconfig) x WHERE s.setrole = @PF@) z) = '@SETTINGS@' "
    "AND (SELECT coalesce(pg_catalog.string_agg(z.t, ',' ORDER BY z.t COLLATE \"C\"), '') FROM (SELECT d.datname::text || ':' || e.privilege_type "
    "|| ':' || e.is_grantable::text AS t FROM pg_catalog.pg_database d, pg_catalog.aclexplode(d.datacl) e WHERE e.grantee = @PF@) z) "
    "= 'teka_production:CONNECT:false' "
    "AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.relowner = @PF@) "
    "AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.proowner = @PF@) "
    "AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_type t WHERE t.typowner = @PF@) "
    "AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_database d WHERE d.datdba = @PF@) "
    "AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_default_acl x WHERE x.defaclrole = @PF@) "
    "AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_largeobject_metadata l WHERE l.lomowner = @PF@) "
    "AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspowner = @PF@ OR pg_catalog.has_schema_privilege(@PF@, n.oid, 'CREATE')) "
    "AND NOT pg_catalog.has_database_privilege(@PF@, pg_catalog.current_database(), 'CREATE, TEMPORARY') "
    "THEN 'reviewed' ELSE 'unexpected' END"
).replace("@PF@", _PF).replace("@SETTINGS@", ",".join("teka_production/" + x for x in PREFLIGHT_SETTINGS.split(",")))
# LIVE reach of teka_preflight on the target (run only when the role is 'reviewed'): every relation of the data schemas
# it can read (table privilege or any column privilege, memberships and PUBLIC included), then the number of ACL entries
# (relation or column) granting it, or PUBLIC, anything other than SELECT. It owns nothing (PREFLIGHT_STATE_SQL), so these
# ACLs are its whole reach; its only membership is pg_read_all_stats (no table privilege).
PREFLIGHT_REACH_SQL = (
    "SELECT (SELECT coalesce(pg_catalog.string_agg(n.nspname || '.' || c.relname, ',' ORDER BY n.nspname || '.' || c.relname COLLATE \"C\"), '') "
    "FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
    "WHERE n.nspname NOT IN @SYS@ AND n.nspname !~ '^pg_(toast_)?temp_' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S') "
    "AND (pg_catalog.has_table_privilege(@PF@, c.oid, 'SELECT') OR pg_catalog.has_any_column_privilege(@PF@, c.oid, 'SELECT'))) "
    "|| '|' || ((SELECT pg_catalog.count(*) FROM pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) e "
    "WHERE (e.grantee = @PF@ OR e.grantee = 0) AND e.privilege_type <> 'SELECT' AND c.relnamespace NOT IN "
    "(SELECT n.oid FROM pg_catalog.pg_namespace n WHERE n.nspname IN @SYS@)) "
    "+ (SELECT pg_catalog.count(*) FROM pg_catalog.pg_attribute a, pg_catalog.aclexplode(a.attacl) e "
    "WHERE (e.grantee = @PF@ OR e.grantee = 0) AND e.privilege_type <> 'SELECT'))::text"
).replace("@PF@", _PF).replace("@SYS@", SYSTEM_SCHEMAS_SQL)


def preflight_required(overlay: object) -> str:
    """The target state of teka_preflight a bundle's overlay requires ('absent' or 'reviewed'); refuses any other."""
    need(overlay in PREFLIGHT_OVERLAYS, "bundle_shape", "preflight_overlay")
    return "absent" if overlay == "absent" else "reviewed"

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
_NS = "(SELECT n.oid FROM pg_catalog.pg_namespace n WHERE n.nspname IN %s)" % _SCHEMAS_SQL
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
                 "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname IN %s AND c.relkind IN ('r', 'p', 'S') "
                 "ORDER BY 1" % _SCHEMAS_SQL)
COLUMNS_SQL = ("SELECT pg_catalog.concat_ws('|', n.nspname || '.' || c.relname, a.attname, (a.attgenerated <> '')::text) FROM pg_catalog.pg_attribute a "
               "JOIN pg_catalog.pg_class c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace "
               "WHERE n.nspname IN %s AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped ORDER BY n.nspname, c.relname, a.attnum" % _SCHEMAS_SQL)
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
    """A refusal with a stable, non-secret code. The detail is kept only when it is an allow-listed token string
    (codes, section / table names, SQLSTATEs); anything else is replaced, so no untrusted text reaches an output."""

    def __init__(self, code: str, detail: str = ""):
        super().__init__(code)
        self.code = code if DETAIL_SAFE.match(code) else "invalid_code"
        self.detail = detail if DETAIL_SAFE.match(detail or "") else "redacted"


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


def sha256_file_once(path: str, copy_to: Optional[str] = None) -> Tuple[str, int]:
    """(sha256, size) from ONE O_NOFOLLOW read; with copy_to, the same bytes are written to a new private file, so
    the caller then uses the copy whose hash it holds (no hash-then-reopen race on an owner-writable path)."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    except OSError:
        raise Refused("input_missing")
    h, n = hashlib.sha256(), 0
    out = os.open(copy_to, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600) if copy_to else -1
    try:
        with os.fdopen(fd, "rb") as fh:
            need(stat.S_ISREG(os.fstat(fh.fileno()).st_mode), "input_missing")
            for b in iter(lambda: fh.read(1 << 20), b""):
                h.update(b)
                n += len(b)
                if out >= 0:
                    os.write(out, b)
    finally:
        if out >= 0:
            os.fsync(out)
            os.close(out)
    return h.hexdigest(), n


def canonical_json(obj: object) -> bytes:
    return (json.dumps(obj, indent=2, sort_keys=True, ensure_ascii=True) + "\n").encode("ascii")


def broker_sha256() -> str:
    return sha256_file(os.path.abspath(__file__))


def plan_sha256(plan_id: str = PLAN_ID) -> str:
    need(plan_id in PLAN_SQL, "unknown_plan")
    return sha256_bytes(PLAN_SQL[plan_id].encode("utf-8"))


def lane_of(point: Dict[str, object]) -> Tuple[str, str]:
    """(plan id, exact owner statement) of a CHECKED recovery point's lane."""
    need(point.get("interval_evidence") in LANES, "hold_interval_evidence_not_fenced")
    return LANES[str(point["interval_evidence"])]


# --------------------------------------------------------------------------------------------------- environment
DISPOSABLE_NAME = re.compile(r"^teka-dbrec-[a-z0-9-]{1,60}\Z")


class Env:
    """Production vs disposable test mode. Test mode can only be entered with a marker file in a private test root,
    never as root, and every database runner it accepts is a verified offline disposable container."""

    def __init__(self, env: Dict[str, str]):
        self.env = env
        root = env.get("TEKA_DBREC_TEST_ROOT", "")
        self.test = bool(root)
        self._verified: Dict[str, bool] = {}
        if self.test:
            need(os.geteuid() != 0, "test_mode_as_root_refused")
            need(not env.get("DOCKER_HOST") and not env.get("DOCKER_CONTEXT"), "docker_host_set")  # local daemon only
            need(os.path.isabs(root), "test_root_without_marker")
            root = os.path.realpath(root)
            info = os.lstat(root) if os.path.isdir(root) else None
            need(info is not None and info.st_uid == os.geteuid() and (info.st_mode & 0o077) == 0, "test_root_not_private")  # type: ignore[union-attr]
            m = os.path.join(root, TEST_MARKER)
            need(os.path.isfile(m) and not os.path.islink(m), "test_root_without_marker")
            self.state_dir = os.path.join(root, "state")
            self.conf_path = os.path.join(root, "recovery.conf")
        else:
            bad = sorted(k for k in env if k.startswith("TEKA_DBREC_TEST_"))
            need(not bad, "test_variables_refused", ",".join(b.lower() for b in bad))
            self.state_dir = STATE_DIR
            self.conf_path = CONF_PATH
        self.root = root

    def require_root(self) -> None:
        if not self.test:
            need(os.geteuid() == 0, "root_required")

    def disposable(self, name: str) -> str:
        """Test mode: `name` must be an offline container labelled teka.disposable=dbrec-* (docker inspect)."""
        need(self.test and bool(DISPOSABLE_NAME.match(name)), "test_runner_not_disposable")
        if name not in self._verified:
            try:
                r = subprocess.run(["docker", "inspect", "-f", '{{index .Config.Labels "teka.disposable"}}|{{.HostConfig.NetworkMode}}', name],
                                   stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30)
            except (OSError, subprocess.SubprocessError):
                raise Refused("test_runner_not_disposable")
            label, _, net = r.stdout.decode("ascii", "replace").strip().partition("|")
            need(r.returncode == 0 and label.startswith("dbrec") and net == "none", "test_runner_not_disposable")
            self._verified[name] = True
        return name

    def argv(self, key: str, default: Sequence[str], tool: str = "psql") -> List[str]:
        """Production: the fixed default. Test mode: an injected `docker exec -i <disposable> <tool> ...` ONLY (tool
        psql, or pg_dump for snapshot-identity); the default (a real local cluster) is refused, so no test-mode run
        can reach a real database."""
        if not self.test:
            return list(default)
        need(tool in ("psql", "pg_dump"), "test_runner_not_disposable")
        raw = self.env.get(key, "")
        need(bool(raw), "test_mode_requires_disposable_runner")
        a = shlex.split(raw)
        need(len(a) >= 5 and a[:3] == ["docker", "exec", "-i"] and a[4] == tool, "test_runner_not_disposable")
        self.disposable(a[3])
        return a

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


def secure_path(e: Env, path: str, kind: str) -> str:
    """Refuses a path an unprivileged user could redirect or alter. Production: every component of the given path
    and of its resolved path is root-owned, directories are not group/world-writable, symlinks only root-owned
    (e.g. macOS /etc), the target is root-owned and (private kinds) not group/world-accessible. Test mode: the
    resolved path lies under the private test root, is owned by the test user and is not a symlink itself.
    kind: file_private | file_readable | dir_private. Returns the resolved path, which callers then use."""
    need(isinstance(path, str) and os.path.isabs(path) and "\x00" not in path, "path_not_absolute")
    real = os.path.realpath(path)
    try:
        info = os.lstat(real)
        if e.test:
            need(os.path.commonpath([real, e.root]) == e.root and not os.path.islink(path), "path_outside_test_root")
            need(info.st_uid == os.geteuid(), "path_owner")
        else:
            for p in (os.path.abspath(path), real):
                cur = "/"
                for comp in [c for c in p.split("/") if c]:
                    cur = os.path.join(cur, comp)
                    ci = os.lstat(cur)
                    need(ci.st_uid == 0, "path_component_not_root_owned")
                    if stat.S_ISDIR(ci.st_mode) and cur != p:
                        need((ci.st_mode & 0o022) == 0, "path_component_writable")
            need(info.st_uid == 0, "path_owner")
    except OSError:
        raise Refused("path_missing")
    if kind == "dir_private":
        need(stat.S_ISDIR(info.st_mode) and (info.st_mode & 0o077) == 0, "path_mode")
    else:
        need(stat.S_ISREG(info.st_mode), "path_not_regular")
        need((info.st_mode & (0o077 if kind == "file_private" else 0o022)) == 0, "path_mode")
    return real


def read_conf(e: Env, required: Sequence[str] = ("ALLOWED_SIGNERS", "ALLOWED_SIGNERS_SHA256", "SOURCE_SIGNERS", "SOURCE_SIGNERS_SHA256")) -> Dict[str, str]:
    """recovery.conf: KEY=VALUE lines, root-owned 0600 in a root-owned path (production)."""
    need(os.path.lexists(e.conf_path), "conf_missing")
    real = secure_path(e, e.conf_path, "file_private")
    out: Dict[str, str] = {}
    fd = os.open(real, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as fh:
        raw = fh.read(65537)
    need(len(raw) <= 65536, "conf_syntax")
    try:
        text = raw.decode("ascii")
    except UnicodeDecodeError:
        raise Refused("conf_syntax")
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        k, _, v = line.partition("=")
        need(re.match(r"^[A-Z][A-Z0-9_]{0,39}\Z", k) is not None and k not in out, "conf_syntax")
        out[k] = v
    for k in required:
        need(k in out, "conf_incomplete", k.lower())
    for k in ("ALLOWED_SIGNERS_SHA256", "SOURCE_SIGNERS_SHA256"):
        if k in out:
            need(bool(HEX64.match(out[k])), "conf_pin")
    return out


# --------------------------------------------------------------------------------------------------- signatures
def read_once(path: str, limit: int, code: str) -> bytes:
    """One O_NOFOLLOW read of a regular file (callers hash and parse THESE bytes; the path is never reopened)."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    except OSError:
        raise Refused(code)
    with os.fdopen(fd, "rb") as fh:
        need(stat.S_ISREG(os.fstat(fh.fileno()).st_mode), code)
        data = fh.read(limit + 1)
    need(len(data) <= limit, code)
    return data


def read_signers(path: str, pin: str, e: Env, pattern: "re.Pattern[str]" = ALLOWED_SIGNERS_RE) -> Tuple[str, bytes]:
    """(fingerprint, exact pinned bytes). The bytes are later given to ssh-keygen from a private copy."""
    need(bool(HEX64.match(pin)), "signers_pin_shape")
    need(os.path.lexists(path), "signers_missing")
    real = secure_path(e, path, "file_readable")
    data = read_once(real, 4096, "signers_missing")
    need(sha256_bytes(data) == pin, "signers_pin_mismatch")
    try:
        text = data.decode("ascii")
    except UnicodeDecodeError:
        raise Refused("signers_not_ascii")
    m = pattern.match(text)
    need(m is not None, "signers_shape")
    try:
        blob = base64.b64decode(m.group(1), validate=True)  # type: ignore[union-attr]
    except (ValueError, TypeError):
        raise Refused("signers_base64")
    need(len(blob) == len(ED25519_BLOB_PREFIX) + 32 and blob.startswith(ED25519_BLOB_PREFIX), "signers_not_ed25519")
    return "SHA256:" + base64.b64encode(hashlib.sha256(blob).digest()).decode("ascii").rstrip("="), data


def read_allowed_signers(path: str, pin: str, e: Env) -> str:
    return read_signers(path, pin, e, ALLOWED_SIGNERS_RE)[0]


def verify_signature(data: bytes, sig_path: str, signers: bytes, fingerprint: str, namespace: str) -> None:
    """ssh-keygen -Y verify over `data` (stdin) with PRIVATE copies of the pinned signers bytes and of the
    signature bytes read once: nothing is reopened from an owner-writable path after it was checked."""
    need(namespace in TRUST, "namespace_unknown")
    principal = TRUST[namespace][1]
    sig = read_once(sig_path, SIG_LIMIT, "signature_missing")
    try:
        sig_text = sig.decode("ascii")
    except UnicodeDecodeError:
        raise Refused("signature_not_ascii")
    need(SIGNATURE_RE.match(sig_text) is not None and sig_text.count("-----BEGIN") == 1, "signature_shape")
    need(os.path.isfile(SSH_KEYGEN) and not os.path.islink(SSH_KEYGEN), "ssh_keygen_missing")
    d = tempfile.mkdtemp(prefix="teka-dbrec-sig.")
    try:
        sp, kp = os.path.join(d, "s.sig"), os.path.join(d, "allowed_signers")
        write_new(sp, sig)
        write_new(kp, signers)
        try:
            p = subprocess.run([SSH_KEYGEN, "-Y", "verify", "-f", kp, "-I", principal, "-n", namespace, "-s", sp],
                               input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
                               timeout=30, check=False)
        except (OSError, subprocess.SubprocessError):
            raise Refused("signature_verify_error")
    finally:
        shutil.rmtree(d, ignore_errors=True)
    report = (p.stdout + p.stderr).decode("utf-8", "replace")
    need(p.returncode == 0 and ("key " + fingerprint) in report, "signature_invalid")


def parse_record(data: bytes) -> Dict[str, object]:
    try:
        obj = json.loads(data.decode("ascii"))
    except (UnicodeDecodeError, ValueError):
        raise Refused("record_not_json")
    need(isinstance(obj, dict), "record_not_object")
    need(canonical_json(obj) == data, "record_not_canonical")
    return obj


def load_record(path: str) -> Tuple[bytes, Dict[str, object]]:
    data = read_once(path, RECORD_LIMIT, "record_missing")
    return data, parse_record(data)


def exact_keys(obj: object, keys: Iterable[str], code: str) -> Dict[str, object]:
    need(isinstance(obj, dict) and set(obj.keys()) == set(keys), code)  # type: ignore[union-attr]
    return obj  # type: ignore[return-value]


def verified_record(path: str, sig_path: str, namespace: str, e: Env, conf: Dict[str, str]) -> Tuple[str, Dict[str, object]]:
    """Reads the record ONCE, verifies the signature over exactly those bytes with the namespace's own pinned trust
    anchor (owner key for S1 / S2, source-custodian key for fence records), returns (sha256 of those bytes, record)."""
    need(namespace in TRUST, "namespace_unknown")
    key = TRUST[namespace][0]
    need(key in conf and key + "_SHA256" in conf, "conf_incomplete", key.lower())
    data, obj = load_record(path)
    fp, signers = read_signers(conf[key], conf[key + "_SHA256"], e, TRUST[namespace][2])
    verify_signature(data, sig_path, signers, fp, namespace)
    return sha256_bytes(data), obj


def verified_fence(path: str, sig_path: str, phase: str, e: Env, conf: Dict[str, str]) -> Tuple[str, Dict[str, object]]:
    sha, rec = verified_record(path, sig_path, NS_FENCE, e, conf)
    check_fence(rec, phase)
    return sha, rec


# --------------------------------------------------------------------------------------------------- record checks
FENCE_KEYS = ("schema", "phase", "tool", "database", "system_identifier", "server_version_num", "captured_at", "fence", "fenced",
              "catalog_digest", "catalog_sections", "globals_digest", "journal", "manifest", "manifest_digest", "archive", "binding")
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
    parse_utc(rec["captured_at"], "fence_shape")
    # T_final attests, AT SOURCE, the custom archive dumped under the fence; T_open carries the committed outcome's
    # binding (so it cannot predate the adoption); T_dump carries neither.
    if phase == "t_final":
        arc = exact_keys(rec["archive"], ("plaintext_sha256", "plaintext_bytes"), "fence_archive_missing")
        need(isinstance(arc["plaintext_sha256"], str) and bool(HEX64.match(arc["plaintext_sha256"]))  # type: ignore[arg-type]
             and isinstance(arc["plaintext_bytes"], int) and arc["plaintext_bytes"] > 0, "fence_archive_missing")  # type: ignore[operator]
    else:
        need(rec["archive"] is None, "fence_shape")
    if phase == "t_open":
        need(isinstance(rec["binding"], str) and bool(HEX64.match(rec["binding"])), "fence_binding_missing")  # type: ignore[arg-type]
    else:
        need(rec["binding"] == "", "fence_shape")


SNAPSHOT_KEYS = ("schema", "phase", "tool", "database", "system_identifier", "server_version_num", "captured_at", "snapshot_bound",
                 "catalog_digest", "catalog_sections", "globals_digest", "journal", "manifest", "manifest_digest", "archive")


def check_snapshot_record(rec: Dict[str, object]) -> None:
    """A snapshot-identity record: digests and the custom archive's SHA-256 taken in ONE exported snapshot, signed
    by the source custodian. Its schema differs from every fence record, so neither can stand in for the other."""
    exact_keys(rec, SNAPSHOT_KEYS, "snapshot_shape")
    need(rec["schema"] == SCHEMA_SNAPSHOT and rec["phase"] == "t_snap" and rec["tool"] == TOOL and rec["snapshot_bound"] is True, "snapshot_shape")
    need(rec["database"] == DATABASE and isinstance(rec["system_identifier"], str) and bool(SYSID.match(rec["system_identifier"])), "snapshot_shape")  # type: ignore[arg-type]
    for k in ("catalog_digest", "globals_digest", "manifest_digest"):
        need(isinstance(rec[k], str) and bool(HEX64.match(rec[k])), "snapshot_shape")  # type: ignore[arg-type]
    need(isinstance(rec["catalog_sections"], dict) and overall_digest(rec["catalog_sections"]) == rec["catalog_digest"], "snapshot_shape")  # type: ignore[arg-type]
    check_manifest_shape(rec["manifest"])
    need(sha256_bytes(canonical_json(rec["manifest"])) == rec["manifest_digest"], "snapshot_manifest_digest")
    arc = exact_keys(rec["archive"], ("plaintext_sha256", "plaintext_bytes"), "snapshot_archive_missing")
    need(isinstance(arc["plaintext_sha256"], str) and bool(HEX64.match(arc["plaintext_sha256"]))  # type: ignore[arg-type]
         and isinstance(arc["plaintext_bytes"], int) and arc["plaintext_bytes"] > 0, "snapshot_archive_missing")  # type: ignore[operator]
    parse_utc(rec["captured_at"], "snapshot_shape")


def verified_snapshot(path: str, sig_path: str, e: "Env", conf: Dict[str, str]) -> Tuple[str, Dict[str, object]]:
    sha, rec = verified_record(path, sig_path, NS_FENCE, e, conf)
    check_snapshot_record(rec)
    return sha, rec


def equal_states(a: Dict[str, object], b: Dict[str, object]) -> bool:
    return all(a[k] == b[k] for k in ("system_identifier", "catalog_digest", "catalog_sections", "globals_digest", "journal", "manifest_digest"))


POINT_KEYS = ("schema", "kind", "interval_evidence", "recovery_point_id", "source", "archive", "fence", "manifest_digest", "catalog_digest",
              "globals_digest", "journal", "release_sha", "issued_at")


def check_point(p: Dict[str, object]) -> None:
    exact_keys(p, POINT_KEYS, "point_shape")
    need(p["schema"] == SCHEMA_POINT and p["kind"] == "recovery_point", "point_shape")
    need(p["interval_evidence"] in (INTERVAL_FENCED, INTERVAL_LOST), "hold_interval_evidence_not_fenced")
    need(isinstance(p["recovery_point_id"], str) and bool(HEX32.match(p["recovery_point_id"])), "point_shape")  # type: ignore[arg-type]
    src = exact_keys(p["source"], ("database", "system_identifier"), "point_shape")
    need(src["database"] == DATABASE and isinstance(src["system_identifier"], str) and bool(SYSID.match(src["system_identifier"])), "point_shape")  # type: ignore[arg-type]
    arc = exact_keys(p["archive"], ("format", "plaintext_sha256", "plaintext_bytes", "ciphertext_sha256", "ciphertext_bytes", "object_key"), "point_shape")
    need(arc["format"] == "custom", "archive_format_not_custom")
    need(isinstance(arc["object_key"], str) and bool(re.match(r"^[A-Za-z0-9/_.-]{0,200}\Z", arc["object_key"])), "point_shape")  # type: ignore[arg-type]
    for k in ("plaintext_sha256", "ciphertext_sha256"):
        need(isinstance(arc[k], str) and bool(HEX64.match(arc[k])), "point_shape")  # type: ignore[arg-type]
    if p["interval_evidence"] == INTERVAL_LOST:
        fen = exact_keys(p["fence"], ("t_snap_sha256", "t_snap_captured_at"), "point_shape")
        need(isinstance(fen["t_snap_sha256"], str) and bool(HEX64.match(fen["t_snap_sha256"])), "point_shape")  # type: ignore[arg-type]
        parse_utc(fen["t_snap_captured_at"], "point_shape")
    else:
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
    need(t["plan_id"] not in RETIRED_PLAN_IDS, "authorization_of_retired_plan", str(t["plan_id"]))
    need((t["plan_id"], t["statement"]) in LANES.values(), "target_shape")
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
        try:
            p = subprocess.run(self.argv + ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=sqlstate"],
                               input=script.encode("utf-8"), stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=self.env,
                               timeout=max(1, int(timeout)))
        except subprocess.TimeoutExpired:
            raise Refused("psql_timeout")
        except OSError:
            raise Refused("psql_unavailable")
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


def ro_wrap(body: str, snapshot_id: str = "") -> str:
    """Read-only repeatable-read transaction; with snapshot_id it first IMPORTS that exported snapshot (it must be
    the first statement), so several round trips and pg_dump --snapshot all see one and the same database state."""
    sets = "".join("SET LOCAL %s;\n" % s for s in CANONICAL_SETTINGS)
    imp = ""
    if snapshot_id:
        need(bool(SNAPSHOT_ID.match(snapshot_id)), "snapshot_id_shape")
        imp = "SET TRANSACTION SNAPSHOT %s;\n" % sql_literal(snapshot_id)
    return ("\\set ON_ERROR_STOP on\n\\set VERBOSITY sqlstate\nBEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;\n" + imp +
            "SET LOCAL statement_timeout = '600s';\nSET LOCAL lock_timeout = '10s';\n" + sets + body + "\nCOMMIT;\n")


def lines_of(out: str) -> List[str]:
    return [l for l in out.splitlines() if l != ""]


def snapshot(ps: Psql, with_fence: bool, snapshot_id: str = "") -> Dict[str, object]:
    """Catalog, globals, journal and content digests in ONE read-only repeatable-read snapshot (two round trips:
    the inventory first, then the per-table digests built from it; the catalog digest is re-taken in the second
    snapshot and must be equal, so a DDL between them is detected). With snapshot_id both round trips import the
    same exported snapshot, i.e. they see exactly the state pg_dump --snapshot=<id> dumps."""
    inv = lines_of(ps.run(ro_wrap(INVENTORY_SQL + ";\n", snapshot_id)))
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
    out = ps.run(ro_wrap("\n".join(body) + "\n", snapshot_id))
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
def archive_attestation(path: str) -> Dict[str, object]:
    """SOURCE: SHA-256 and size of the custom-format dump taken under the fence, from ONE O_NOFOLLOW read."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    except OSError:
        raise Refused("archive_missing")
    h, n = hashlib.sha256(), 0
    with os.fdopen(fd, "rb") as fh:
        need(stat.S_ISREG(os.fstat(fh.fileno()).st_mode), "archive_missing")
        first = True
        for b in iter(lambda: fh.read(1 << 20), b""):
            if first:
                need(b[:5] == b"PGDMP", "archive_format_not_custom")
                first = False
            h.update(b)
            n += len(b)
    need(n > 0, "archive_format_not_custom")
    return {"plaintext_sha256": h.hexdigest(), "plaintext_bytes": n}


def sign_fence(e: Env, conf: Dict[str, str], out: str) -> None:
    """The source-custodian machine key signs the fence record in place (out + '.sig'). Root-only key, no prompt."""
    key = secure_path(e, conf["SOURCE_FENCE_KEY"], "file_private")
    need(os.path.isfile(SSH_KEYGEN) and not os.path.islink(SSH_KEYGEN), "ssh_keygen_missing")
    need(not os.path.lexists(out + ".sig"), "out_exists")
    try:
        p = subprocess.run([SSH_KEYGEN, "-q", "-Y", "sign", "-f", key, "-n", NS_FENCE, out], stdin=subprocess.DEVNULL,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"}, timeout=30)
    except (OSError, subprocess.SubprocessError):
        raise Refused("fence_sign_failed")
    need(p.returncode == 0 and os.path.isfile(out + ".sig"), "fence_sign_failed")


def cmd_fence_identity(e: Env, opts: Dict[str, str]) -> int:
    """SOURCE, root -> postgres peer, read only. Writes the fence record (--out, new file 0600) and its source-
    custodian signature (--out + '.sig'). --archive (t_final only, required) attests the dump taken under the fence;
    --binding (t_open only, required) is the open binding printed by the target's adopt / status."""
    e.require_root()
    phase = opts.get("phase", "")
    need(phase in ("t_dump", "t_final", "t_open"), "usage_phase")
    need(bool(opts.get("archive")) == (phase == "t_final"), "usage_archive_only_at_t_final")
    need(bool(opts.get("binding")) == (phase == "t_open"), "usage_binding_only_at_t_open")
    if phase == "t_open":
        need(bool(HEX64.match(opts["binding"])), "usage_binding")
    conf = read_conf(e, ("SOURCE_FENCE_KEY",))
    out = opts["out"]
    need(not os.path.lexists(out), "out_exists")
    ps = Psql(e.argv("TEKA_DBREC_TEST_PSQL_SOURCE", ["runuser", "-u", "postgres", "--", "psql", "-d", DATABASE]))
    snap = snapshot(ps, with_fence=True)
    fs = snap.pop("fence_state")
    need(isinstance(fs, dict), "fence_output_shape")
    exact_keys(fs, FENCE_STATE_KEYS, "fence_output_shape")
    if e.test and e.env.get("TEKA_DBREC_TEST_NOW"):
        fs["captured_at"] = utc_text(e.now())  # type: ignore[index]  # disposable lab clock only (test key, test receipts)
    arc = archive_attestation(opts["archive"]) if phase == "t_final" else None
    rec = {"schema": SCHEMA_FENCE, "phase": phase, "tool": TOOL, "database": fs["database"],  # type: ignore[index]
           "system_identifier": fs["system_identifier"], "server_version_num": fs["server_version_num"],  # type: ignore[index]
           "captured_at": fs["captured_at"], "fence": fs, "fenced": fence_predicate(fs),  # type: ignore[index, arg-type]
           "archive": arc, "binding": opts.get("binding", ""), **snap}
    data = canonical_json(rec)
    write_new(out, data)
    sign_fence(e, conf, out)
    sys.stdout.write(json.dumps({"fence_identity": phase, "fenced": rec["fenced"], "sha256": sha256_bytes(data), "signed": True,
                                 "manifest_digest": rec["manifest_digest"], "catalog_digest": rec["catalog_digest"],
                                 "tables": len(snap["manifest"]["tables"])}, sort_keys=True) + "\n")  # type: ignore[index]
    return 0 if rec["fenced"] else 3


SNAPSHOT_HOLD_SQL = ("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;\n"
                     "SELECT pg_catalog.pg_export_snapshot() || '|' || (SELECT c.system_identifier::text FROM pg_catalog.pg_control_system() c)"
                     " || '|' || pg_catalog.current_setting('server_version_num') || '|' || pg_catalog.current_database()"
                     " || '|' || pg_catalog.to_char(pg_catalog.statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"');\n")


def read_line_within(fh: object, seconds: float) -> bytes:
    """One line from a pipe, or Refused after `seconds` (the holder must answer; never block the job)."""
    import select
    fd = fh.fileno()  # type: ignore[attr-defined]
    buf = b""
    end = time.monotonic() + seconds
    while not buf.endswith(b"\n"):
        left = end - time.monotonic()
        need(left > 0, "snapshot_holder_timeout")
        r, _, _ = select.select([fd], [], [], left)
        if r:
            b = os.read(fd, 4096)
            need(bool(b), "snapshot_holder_failed")
            buf += b
            need(len(buf) < 4096, "snapshot_holder_failed")
    return buf


def cmd_snapshot_identity(e: Env, opts: Dict[str, str]) -> int:
    """SOURCE (the Teka 15-minute backup job), root -> postgres peer, READ ONLY. One holder transaction exports a
    repeatable-read snapshot and stays open while (1) the digests are computed in two round trips that IMPORT it and
    (2) pg_dump -Fc --snapshot=<id> dumps teka_production into --archive-out (new file, 0600). Concurrent writes go on
    (no fence, no outage) but are, by construction, in neither the digests nor the archive. The source custodian then
    signs the record (--out + '.sig'). This is evidence for the LOST-SOURCE lane only: it never makes a fenced point."""
    e.require_root()
    conf = read_conf(e, ("SOURCE_FENCE_KEY",))
    out, arc_out = opts["out"], opts["archive-out"]
    need(not os.path.lexists(out) and not os.path.lexists(out + ".sig") and not os.path.lexists(arc_out), "out_exists")
    base = e.argv("TEKA_DBREC_TEST_PSQL_SOURCE", ["runuser", "-u", "postgres", "--", "psql", "-d", DATABASE])
    dump = e.argv("TEKA_DBREC_TEST_PG_DUMP_SOURCE", ["runuser", "-u", "postgres", "--", "pg_dump", "-d", DATABASE], tool="pg_dump")
    try:
        holder = subprocess.Popen(base + ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=sqlstate"],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    except OSError:
        raise Refused("psql_unavailable")
    try:
        holder.stdin.write(SNAPSHOT_HOLD_SQL.encode("ascii"))  # type: ignore[union-attr]
        holder.stdin.flush()  # type: ignore[union-attr]
        parts = read_line_within(holder.stdout, 60).decode("ascii", "replace").strip().split("|")
        need(len(parts) == 5 and bool(SNAPSHOT_ID.match(parts[0])) and bool(SYSID.match(parts[1])) and bool(INT.match(parts[2]))
             and parts[3] == DATABASE and bool(UTC_TS.match(parts[4])), "snapshot_holder_shape")
        sid, sysid, version, _, captured = parts
        if e.test and e.env.get("TEKA_DBREC_TEST_SNAPSHOT_PAUSE"):
            time.sleep(min(30, int(e.env["TEKA_DBREC_TEST_SNAPSHOT_PAUSE"])))  # disposable lab: lets writes race the snapshot
        snap = snapshot(Psql(base), with_fence=False, snapshot_id=sid)
        fd = os.open(arc_out, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "wb") as fh:
            try:
                r = subprocess.run(dump + ["-Fc", "--snapshot=" + sid], stdin=subprocess.DEVNULL, stdout=fh, stderr=subprocess.DEVNULL, timeout=3600)
            except (OSError, subprocess.SubprocessError):
                raise Refused("snapshot_dump_failed")
            need(r.returncode == 0, "snapshot_dump_failed")
            fh.flush()
            os.fsync(fh.fileno())
        need(holder.poll() is None, "snapshot_holder_failed")  # the snapshot was held for the whole dump
        holder.stdin.write(b"COMMIT;\n")  # type: ignore[union-attr]
        holder.stdin.close()  # type: ignore[union-attr]
        need(holder.wait(timeout=60) == 0, "snapshot_holder_failed")
    finally:
        if holder.poll() is None:
            holder.kill()
            holder.wait(timeout=10)
    arc = archive_attestation(arc_out)
    rec = {"schema": SCHEMA_SNAPSHOT, "phase": "t_snap", "tool": TOOL, "database": DATABASE, "system_identifier": sysid,
           "server_version_num": version, "captured_at": captured, "snapshot_bound": True, "archive": arc, **snap}
    check_snapshot_record(rec)
    data = canonical_json(rec)
    write_new(out, data)
    sign_fence(e, conf, out)
    sys.stdout.write(json.dumps({"snapshot_identity": "t_snap", "sha256": sha256_bytes(data), "signed": True, "captured_at": captured,
                                 "manifest_digest": rec["manifest_digest"], "archive_sha256": arc["plaintext_sha256"],
                                 "tables": len(snap["manifest"]["tables"])}, sort_keys=True) + "\n")  # type: ignore[index]
    return 0


def cmd_write_lost_recovery_point(e: Env, opts: Dict[str, str]) -> int:
    """OWNER MAC, after the source host is LOST: unsigned S1 of the snapshot_bound_lost_source lane from a SIGNED
    snapshot-identity record + the decrypted archive it attests + the ciphertext. Writes after the snapshot are lost;
    --declare-source-lost=yes is the explicit acknowledgement (the S2 statement repeats it under the owner's key)."""
    need(opts.get("declare-source-lost") == "yes", "usage_declare_source_lost")
    conf = read_conf(e)
    s_sha, s = verified_snapshot(opts["t-snap"], opts["t-snap-sig"], e, conf)
    arc = archive_attestation(opts["archive"])
    need(arc == s["archive"], "archive_not_attested_by_source_snapshot")
    ct_sha, ct_n = sha256_file_once(opts["ciphertext"])
    need(bool(re.match(r"^[0-9a-f]{40}\Z", opts["release-sha"])), "usage_release_sha")
    rec = {"schema": SCHEMA_POINT, "kind": "recovery_point", "interval_evidence": INTERVAL_LOST, "recovery_point_id": secrets.token_hex(16),
           "source": {"database": DATABASE, "system_identifier": s["system_identifier"]},
           "archive": {"format": "custom", "plaintext_sha256": arc["plaintext_sha256"], "plaintext_bytes": arc["plaintext_bytes"],
                       "ciphertext_sha256": ct_sha, "ciphertext_bytes": ct_n, "object_key": opts.get("object-key", "")},
           "fence": {"t_snap_sha256": s_sha, "t_snap_captured_at": s["captured_at"]},
           "manifest_digest": s["manifest_digest"], "catalog_digest": s["catalog_digest"], "globals_digest": s["globals_digest"],
           "journal": s["journal"], "release_sha": opts["release-sha"], "issued_at": utc_text(e.now())}
    check_point(rec)
    write_new(opts["out"], canonical_json(rec))
    print(json.dumps({"recovery_point": "written_unsigned", "interval_evidence": INTERVAL_LOST, "sha256": sha256_file(opts["out"]),
                      "recovery_point_captured_at": s["captured_at"],
                      "sign_with": "ssh-keygen -Y sign -f <owner recovery key> -n %s <file>" % NS_POINT}, sort_keys=True))
    return 0


def write_new(path: str, data: bytes, mode: int = 0o600) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    with os.fdopen(fd, "wb") as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())


# --------------------------------------------------------------------------------------------------- verbs: owner Mac
def cmd_write_recovery_point(e: Env, opts: Dict[str, str]) -> int:
    """Unsigned S1. The interval evidence is DERIVED: fenced_equal only when both fence records are fenced, of the
    same cluster, with equal catalog / globals / journal / content digests, both signed by the pinned source
    custodian, and the archive is byte-identical to the one T_final attested at source; otherwise it refuses."""
    conf = read_conf(e)
    d_sha, d = verified_fence(opts["t-dump"], opts["t-dump-sig"], "t_dump", e, conf)
    f_sha, f = verified_fence(opts["t-final"], opts["t-final-sig"], "t_final", e, conf)
    need(equal_states(d, f), "hold_source_changed_between_fences")
    need(parse_utc(d["captured_at"], "fence_shape") < parse_utc(f["captured_at"], "fence_shape"), "fence_order")
    arc = archive_attestation(opts["archive"])
    need(arc == f["archive"], "archive_not_attested_by_source_fence")
    ct_sha, ct_n = sha256_file_once(opts["ciphertext"])
    rec = {"schema": SCHEMA_POINT, "kind": "recovery_point", "interval_evidence": INTERVAL_FENCED, "recovery_point_id": secrets.token_hex(16),
           "source": {"database": DATABASE, "system_identifier": d["system_identifier"]},
           "archive": {"format": "custom", "plaintext_sha256": arc["plaintext_sha256"], "plaintext_bytes": arc["plaintext_bytes"],
                       "ciphertext_sha256": ct_sha, "ciphertext_bytes": ct_n, "object_key": opts.get("object-key", "")},
           "fence": {"t_dump_sha256": d_sha, "t_final_sha256": f_sha,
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
    out = opts["out"]
    need(not os.path.lexists(out), "out_exists")
    priv = tempfile.mkdtemp(prefix="teka-dbrec-dec.")
    try:
        ct = os.path.join(priv, "ct.age")
        sha, _ = sha256_file_once(opts["encrypted"], copy_to=ct)  # decrypt exactly the bytes that were hashed
        need(sha == arc["ciphertext_sha256"], "ciphertext_sha_mismatch")  # type: ignore[index]
        fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "wb") as fh:
            try:
                a = subprocess.Popen(["age", "-d", "-i", opts["identity"], ct], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                     stderr=subprocess.DEVNULL)
                z = subprocess.Popen(["zstd", "-dcq"], stdin=a.stdout, stdout=fh, stderr=subprocess.DEVNULL)
            except OSError:
                raise Refused("decrypt_tools_missing")
            assert a.stdout is not None
            a.stdout.close()
            try:
                zrc, arc_rc = z.wait(timeout=3600), a.wait(timeout=60)
            except subprocess.TimeoutExpired:
                a.kill()
                z.kill()
                zrc, arc_rc = 1, 1
    finally:
        shutil.rmtree(priv, ignore_errors=True)
    if zrc != 0 or arc_rc != 0 or sha256_file_once(out)[0] != arc["plaintext_sha256"]:  # type: ignore[index]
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
    need(point["interval_evidence"] == INTERVAL_FENCED, "point_lane_mismatch")
    # The archive is read ONCE; these exact bytes are hashed and later handed to the quarantine (no reopen).
    archive_bytes = read_once(opts["archive"], 1 << 34, "archive_missing")
    need(sha256_bytes(archive_bytes) == point["archive"]["plaintext_sha256"], "archive_sha_mismatch")  # type: ignore[index]
    dsha, fd_ = verified_fence(opts["t-dump"], opts["t-dump-sig"], "t_dump", e, conf)
    fsha, ff_ = verified_fence(opts["t-final"], opts["t-final-sig"], "t_final", e, conf)
    need(dsha == point["fence"]["t_dump_sha256"] and fsha == point["fence"]["t_final_sha256"], "fence_record_sha_mismatch")  # type: ignore[index]
    need(ff_["archive"] == {"plaintext_sha256": point["archive"]["plaintext_sha256"],  # type: ignore[index]
                            "plaintext_bytes": point["archive"]["plaintext_bytes"]}, "archive_not_attested_by_source_fence")  # type: ignore[index]
    need(equal_states(fd_, ff_), "hold_source_changed_between_fences")
    need(fd_["manifest_digest"] == point["manifest_digest"] and fd_["catalog_digest"] == point["catalog_digest"], "point_fence_mismatch")
    return build_bundle_core(e, opts, t0, point_sha, point, archive_bytes, fd_)


def cmd_build_lost_bundle(e: Env, opts: Dict[str, str]) -> int:
    """Owner Mac, LOST-SOURCE lane: as build-bundle, with the signed snapshot-identity record (bound by S1, attesting
    these exact archive bytes) in place of the two fence records. Every later check is the same."""
    t0 = time.monotonic()
    conf = read_conf(e)
    point_sha, point = verified_record(opts["point"], opts["point-sig"], NS_POINT, e, conf)
    check_point(point)
    need(point["interval_evidence"] == INTERVAL_LOST, "point_lane_mismatch")
    archive_bytes = read_once(opts["archive"], 1 << 34, "archive_missing")
    need(sha256_bytes(archive_bytes) == point["archive"]["plaintext_sha256"], "archive_sha_mismatch")  # type: ignore[index]
    ssha, s = verified_snapshot(opts["t-snap"], opts["t-snap-sig"], e, conf)
    need(ssha == point["fence"]["t_snap_sha256"], "snapshot_record_sha_mismatch")  # type: ignore[index]
    need(s["archive"] == {"plaintext_sha256": point["archive"]["plaintext_sha256"],  # type: ignore[index]
                          "plaintext_bytes": point["archive"]["plaintext_bytes"]}, "archive_not_attested_by_source_snapshot")  # type: ignore[index]
    need(all(s[k] == point[k] for k in ("manifest_digest", "catalog_digest", "globals_digest", "journal"))
         and s["system_identifier"] == point["source"]["system_identifier"], "point_snapshot_mismatch")  # type: ignore[index]
    return build_bundle_core(e, opts, t0, point_sha, point, archive_bytes, s)


def build_bundle_core(e: Env, opts: Dict[str, str], t0: float, point_sha: str, point: Dict[str, object], archive_bytes: bytes,
                      fd_: Dict[str, object]) -> int:
    """Shared by both lanes once the source evidence (fd_: a T_dump fence record or a snapshot-identity record, both
    proven equal to the signed point) is established."""
    plan_id = lane_of(point)[0]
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
        # TD-85: the teka_preflight overlays, in a fixed order, each one fixed reviewed SQL (PREFLIGHT_*); the first
        # whose catalog equals the signed point EXACTLY is kept. No overlay matching: HOLD, exactly as before.
        overlay = "absent"
        if rsnap["catalog_digest"] != point["catalog_digest"]:
            ref.psql(DATABASE).run("\n".join(PREFLIGHT_ROLE_SQL + PREFLIGHT_BASE_GRANT_SQL) + "\n")
            rsnap, overlay = snapshot(ref.psql(DATABASE), with_fence=False), "base"
            if rsnap["catalog_digest"] != point["catalog_digest"] and {"teka_v2", "teka_v2_pilot", "teka_v2_release"} <= {t.split(".", 1)[0] for t in rsnap["manifest"]["tables"]}:  # type: ignore[index]
                ref.psql(DATABASE).run("\n".join(PREFLIGHT_V2_GRANT_SQL) + "\n")
                rsnap, overlay = snapshot(ref.psql(DATABASE), with_fence=False), "base_v2"
        need(rsnap["catalog_digest"] == point["catalog_digest"], "hold_catalog_differs_from_reference", diff_sections(rsnap["catalog_sections"], fd_["catalog_sections"]))  # type: ignore[arg-type]
        need(rsnap["globals_digest"] == point["globals_digest"], "hold_globals_differ_from_reference")
        need(rsnap["journal"] == point["journal"], "hold_release_journal_differs")
        ref_tables = sorted(rsnap["manifest"]["tables"])  # type: ignore[index]
        ref_seqs = sorted(rsnap["manifest"]["sequences"])  # type: ignore[index]
        need(sorted(fd_["manifest"]["tables"]) == ref_tables and sorted(fd_["manifest"]["sequences"]) == ref_seqs, "hold_inventory_differs")  # type: ignore[index]
        v2_scope(ref_tables)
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
        qua.put("/work/archive.dump", archive_bytes)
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
                            "schema_release": release, "image_id": IMAGE_ID, "preflight_overlay": overlay},
              "inventory": {"tables": ref_tables, "sequences": ref_seqs, "copy_columns": copy_cols},
              "segments": segments, "data": data_files, "sequences": after["manifest"]["sequences"],  # type: ignore[index]
              "expected": fd_["manifest"], "plan_id": plan_id, "plan_sha256": plan_sha256(plan_id), "timings": timings}
    data = canonical_json(bundle)
    write_new(os.path.join(out, "bundle.json"), data)
    print(json.dumps({"bundle": "PASS", "bundle_sha256": sha256_bytes(data), "tables": len(ref_tables), "segments": n,
                      "preflight_overlay": overlay, "preflight_role": "absent" if overlay == "absent" else "present",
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
            parts.append(V2_DEFINER_GRANT_DO)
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
               # Fail closed: while the target is not opened, EVERY non-reject rule must be a `local` (Unix socket)
               # rule naming only postgres or teka_migrator, literally. 'all', '+group', '@file', '/regex', teka_app,
               # any other role and every host/hostssl/hostgssenc/hostnossl path count as OPEN.
               "'hba_open_for_app', (SELECT pg_catalog.count(*) > 0 FROM pg_catalog.pg_hba_file_rules h WHERE h.error IS NULL AND h.auth_method <> 'reject' "
               "AND NOT (h.type = 'local' AND h.user_name <@ ARRAY['postgres', 'teka_migrator']::text[] AND pg_catalog.cardinality(h.user_name) > 0)), "
               "'hba_rules', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_hba_file_rules h WHERE h.error IS NULL), "
               "'hba_errors', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_hba_file_rules h WHERE h.error IS NOT NULL), "
               "'conf_load_time', pg_catalog.to_char(pg_catalog.pg_conf_load_time() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US'), "
               "'app_backends', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_stat_activity a WHERE a.usename = 'teka_app'), "
               "'other_db_backends', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_stat_activity a WHERE a.datname = 'teka_production' "
               "AND a.pid <> pg_catalog.pg_backend_pid() AND a.backend_type = 'client backend'), "
               "'non_admin_backends', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_stat_activity a WHERE a.backend_type = 'client backend' "
               "AND a.usename IS DISTINCT FROM 'postgres'), "
               "'extensions', (SELECT pg_catalog.string_agg(x.extname, ',' ORDER BY x.extname) FROM pg_catalog.pg_extension x), "
               # TD-85: 'absent' | 'reviewed' | 'unexpected' (PREFLIGHT_STATE_SQL); adopt / verify compare it with the bundle.
               "'preflight_role', (" + PREFLIGHT_STATE_SQL + "))")


def target_facts(e: Env, timeout: int = 120) -> Dict[str, object]:
    out = lines_of(target_admin(e).run(ro_wrap(PREPARE_SQL + ";\n"), timeout=timeout))
    need(len(out) == 1, "target_facts_shape")
    try:
        f = json.loads(out[0])
    except ValueError:
        raise Refused("target_facts_shape")
    need(isinstance(f, dict), "target_facts_shape")
    return f


def hba_closed(f: Dict[str, object]) -> bool:
    return (f.get("hba_open_for_app") is False and f.get("hba_errors") == 0 and isinstance(f.get("hba_rules"), int)
            and f["hba_rules"] > 0 and f.get("app_backends") == 0)  # type: ignore[operator]


def close_hba(e: Env) -> Dict[str, object]:
    """pg_hba_file_rules shows the FILE; the server uses what it LOADED at the last reload. When the file is closed
    and error-free, reload it and wait until a new session reports a newer pg_conf_load_time: from then on the
    loaded rules are the closed ones. Then no teka_app / non-admin client may remain connected. Refuses otherwise."""
    f = target_facts(e)
    need(hba_closed(f), "hba_not_closed")
    t0 = f.get("conf_load_time")
    target_admin(e).run("SELECT pg_catalog.pg_reload_conf();\n", timeout=30)
    deadline = time.monotonic() + 20
    while True:
        f = target_facts(e, timeout=30)
        if f.get("conf_load_time") != t0:
            break
        need(time.monotonic() < deadline, "hba_reload_not_observed")
        time.sleep(0.5)
    need(hba_closed(f), "hba_not_closed")
    need(f.get("non_admin_backends") == 0 and f.get("other_db_backends") == 0, "target_has_connections")
    return f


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
    if not hba_closed(f):
        problems.append("hba_open_for_app")
    if f.get("other_db_backends") != 0 or f.get("non_admin_backends") != 0:
        problems.append("target_has_connections")
    if f.get("extensions") != "plpgsql":
        problems.append("extensions_unexpected")
    if f.get("preflight_role") not in ("absent", "reviewed"):
        problems.append("preflight_role_unexpected")
    return problems


def cmd_prepare_target(e: Env, opts: Dict[str, str]) -> int:
    e.require_root()
    with StateLock(e):
        f = target_facts(e)
        problems = target_is_preparable(f)
        need(not problems, "target_not_preparable", ",".join(problems))
        f = close_hba(e)
        need(not target_is_preparable(f), "target_not_preparable")
        os.makedirs(os.path.join(e.state_dir, "consumed"), mode=0o700, exist_ok=True)
        secure_path(e, os.path.join(e.state_dir, "consumed"), "dir_private")
        path = os.path.join(e.state_dir, "prepared.json")
        need(not os.path.lexists(path), "already_prepared_use_status")
        rec = {"schema": SCHEMA_PREPARED, "hostname": e.hostname(), "system_identifier": f["system_identifier"], "database": DATABASE,
               "nonce": secrets.token_hex(16), "prepared_at": utc_text(e.now())}
        write_new(path, canonical_json(rec))
        fsync_dir(e.state_dir)
    receipt(e, "prepare-target", "PASS", {"system_identifier": rec["system_identifier"]})
    # preflight_role (TD-85): must be what the bundle requires ('reviewed' for an overlay base / base_v2, else 'absent');
    # adopt refuses a mismatch BEFORE consuming the authorization.
    print(json.dumps({"prepared": True, "hostname": rec["hostname"], "system_identifier": rec["system_identifier"], "nonce": rec["nonce"],
                      "database": DATABASE, "preflight_role": f.get("preflight_role")}, sort_keys=True))
    return 0


def cmd_write_target_authorization(e: Env, opts: Dict[str, str]) -> int:
    issued = e.now()
    hours = int(opts.get("valid-hours", "2"))
    need(1 <= hours <= MAX_AUTH_HOURS, "usage_valid_hours")
    _, point = load_record(opts["point"])  # unsigned here: it only selects the lane; adopt verifies S1 and binds it by SHA
    check_point(point)
    plan_id = lane_of(point)[0]
    rec = {"schema": SCHEMA_TARGET, "kind": "target_authorization", "operation": "adopt",
           "recovery_point_sha256": sha256_file(opts["point"]), "bundle_sha256": sha256_file(os.path.join(opts["bundle"], "bundle.json")),
           "broker_sha256": broker_sha256(), "plan_id": plan_id, "plan_sha256": plan_sha256(plan_id),
           "target": {"hostname": opts["target-hostname"], "system_identifier": opts["target-system-identifier"], "database": DATABASE,
                      "nonce": opts["nonce"]},
           "issued_at": utc_text(issued), "expires_at": utc_text(issued + dt.timedelta(hours=hours)), "statement": opts["statement"]}
    check_target_record(rec, issued)
    write_new(opts["out"], canonical_json(rec))
    print(json.dumps({"target_authorization": "written_unsigned", "sha256": sha256_file(opts["out"]),
                      "sign_with": "ssh-keygen -Y sign -f <owner recovery key> -n %s <file>" % NS_TARGET}, sort_keys=True))
    return 0


class StateLock:
    """Exclusive, non-blocking lock of the state dir (root-owned 0700, no symlink in its path). Every verb that
    reads or changes recovery state holds it for its WHOLE run, so gate checks, consumption, the transaction, the
    outcome and the verification cannot interleave with a parallel broker."""

    def __init__(self, e: Env):
        if not os.path.lexists(e.state_dir):
            os.makedirs(e.state_dir, mode=0o700)
        secure_path(e, e.state_dir, "dir_private")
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


RECEIPT_FIELDS = ("authorization_sha256", "recovery_point_sha256", "bundle_sha256", "code", "last_phase", "seconds", "workdir_removed",
                  "problems", "catalog_digest", "reasons", "system_identifier", "open_binding")


def safe_value(v: object) -> bool:
    if isinstance(v, bool) or v is None:
        return True
    if isinstance(v, (int, float)):
        return True
    if isinstance(v, str):
        return bool(DETAIL_SAFE.match(v))
    if isinstance(v, list):
        return all(isinstance(x, str) and bool(DETAIL_SAFE.match(x)) for x in v)
    return False


def receipt(e: Env, verb: str, result: str, fields: Dict[str, object]) -> None:
    """Append-only JSON line: allow-listed keys whose values are codes, counts, digests, durations (checked here).
    Never row content, SQL text, stderr or any other untrusted text."""
    need(set(fields) <= set(RECEIPT_FIELDS) and all(safe_value(v) for v in fields.values())
         and bool(re.match(r"^[a-z-]{1,40}\Z", verb)) and bool(re.match(r"^[A-Z_]{1,40}\Z", result)),
         "receipt_field_refused")
    if not os.path.lexists(e.state_dir):
        os.makedirs(e.state_dir, mode=0o700)
    secure_path(e, e.state_dir, "dir_private")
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


def adopt_script(bundle: Dict[str, object], work: str, stage: str, target_sysid: str, issued_at: str, e: Env, app_name: str = "teka-db-recovery",
                 plan_id: str = PLAN_ID) -> str:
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
    v2 = v2_scope(tables)
    for k in ("catalog_digest", "globals_digest"):
        need(bool(HEX64.match(ref[k])), "bundle_shape")  # type: ignore[index]
    need(bool(re.match(r"^[0-9]{4}_[a-z0-9_]{1,80}\Z", ref["schema_release"])), "bundle_shape")  # type: ignore[index]
    preflight_required(ref.get("preflight_overlay"))  # type: ignore[union-attr]
    need(bool(re.match(r"^[A-Za-z0-9/_.-]{1,200}\Z", stage)), "stage_path_shape")
    inj_kind, inj_phase, inj_secs = e.injection()

    need(bool(re.match(r"^teka-db-recovery(-[0-9a-f]{12}-[0-9a-f]{8})?\Z", app_name)), "app_name_shape")
    out: List[str] = ["\\set ON_ERROR_STOP on", "\\set VERBOSITY sqlstate", "\\set SHOW_CONTEXT never",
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
    need(plan_id in PLAN_SQL, "unknown_plan")
    out.append(PLAN_SQL[plan_id])
    if plan_id == PLAN_ID_LOST:
        out.append("DO $teka_lost$ BEGIN IF NOT (%s) THEN %s END IF; END $teka_lost$;" % (LOST_INVARIANT_SQL, tr("TR051")))
    if v2:
        out.append(V2_INVARIANT_DO)
    # Post-reconcile invariants are proven HERE, before ENABLE RLS exists: afterwards the owner's reads of FORCE-RLS
    # tables fail closed (row_security = off from the trusted segments), and no later step writes any row.
    out.append("""DO $teka_inv$
BEGIN
  IF EXISTS (SELECT 1 FROM public.auth_session) OR EXISTS (SELECT 1 FROM public.auth_step_up) OR EXISTS (SELECT 1 FROM public.auth_session_permit)
     OR EXISTS (SELECT 1 FROM public.auth_mfa_challenge) OR EXISTS (SELECT 1 FROM public.auth_mfa_pending_factor) OR EXISTS (SELECT 1 FROM public.auth_verification)
     OR EXISTS (SELECT 1 FROM public.household_invitation WHERE status = 'pending')
     OR EXISTS (SELECT 1 FROM public.mail_outbox WHERE status IN ('pending', 'claimed')) THEN %s END IF;
END
$teka_inv$;""" % tr("TR050"))
    phase(70)
    segments("post")
    phase(75)
    segments("acl")
    phase(80)
    out.append("REVOKE CREATE ON SCHEMA public FROM teka_authz, teka_editor;")
    out.append(V2_DEFINER_REVOKE_DO)
    out.append("SET LOCAL search_path = pg_catalog;")
    out.append("""DO $teka_final$
BEGIN
  IF (%s) <> %s THEN %s END IF;
  IF (%s) <> %s THEN %s END IF;
  IF public.teka_schema_release() IS DISTINCT FROM %s THEN %s END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname IN %s AND NOT t.tgisinternal AND t.tgenabled <> 'O') THEN %s END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace n, (VALUES ('teka_authz'), ('teka_editor'), ('teka_app')) AS r(role)
              WHERE n.nspname IN %s AND pg_catalog.has_schema_privilege(r.role, n.oid, 'CREATE')) THEN %s END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname = 'teka_app' AND (r.rolsuper OR r.rolbypassrls))
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member = 'teka_app'::pg_catalog.regrole) THEN %s END IF;
  IF public.teka_database_purpose_class() IS DISTINCT FROM 'canonical_production' THEN %s END IF;
END
$teka_final$;""" % (overall_sql(CATALOG_SECTIONS), sql_literal(ref["catalog_digest"]), tr("TR040"),  # type: ignore[index]
                     overall_sql(GLOBALS_SECTIONS), sql_literal(ref["globals_digest"]), tr("TR041"),  # type: ignore[index]
                     sql_literal(ref["schema_release"]), tr("TR042"), _SCHEMAS_SQL, tr("TR043"), _SCHEMAS_SQL, tr("TR044"), tr("TR045"), tr("TR011")))  # type: ignore[index]
    phase(90)
    out.append("COMMIT;")
    out.append("\\echo teka_phase:100")
    return "\n".join(out) + "\n"


# --------------------------------------------------------------------------------------------------- generations
# A generation is one consumed S2: consumed/<S2 sha>/consumed.json (written BEFORE any mutation) and outcome.json
# (written once, after the transaction resolved). verify / open-check / status trust nothing else: never a receipt
# line, never a record handed in by the operator without its signature.
GEN_KEYS = ("schema", "authorization_sha256", "recovery_point_sha256", "bundle_sha256", "broker_sha256", "plan_id", "plan_sha256", "target",
            "authorization_issued_at", "consumed_at")
OUTCOME_KEYS = ("schema", "authorization_sha256", "generation_sha256", "result", "code", "last_phase", "resolved_at")
PREPARED_KEYS = ("schema", "hostname", "system_identifier", "database", "nonce", "prepared_at")


def generation_dir(e: Env, auth_sha: str) -> str:
    need(bool(HEX64.match(auth_sha)), "generation_name_shape")
    return os.path.join(e.state_dir, "consumed", auth_sha)


def load_generation(e: Env, auth_sha: str) -> Tuple[Dict[str, object], str, Optional[Dict[str, object]], Optional[str]]:
    """(generation, its sha256, outcome or None, outcome sha256 or None), every field checked; malformed refuses."""
    d = generation_dir(e, auth_sha)
    need(os.path.isdir(d) and not os.path.islink(d), "generation_missing")
    secure_path(e, d, "dir_private")
    try:
        gdata, gen = load_record(os.path.join(d, "consumed.json"))
    except Refused:
        raise Refused("generation_malformed")
    exact_keys(gen, GEN_KEYS, "generation_malformed")
    need(gen.get("plan_id") not in RETIRED_PLAN_IDS, "generation_of_retired_plan", str(gen.get("plan_id")))
    need(gen["schema"] == SCHEMA_GENERATION and gen["authorization_sha256"] == auth_sha and gen["plan_id"] in PLAN_SQL, "generation_malformed")
    for k in ("recovery_point_sha256", "bundle_sha256", "broker_sha256", "plan_sha256"):
        need(isinstance(gen[k], str) and bool(HEX64.match(gen[k])), "generation_malformed")  # type: ignore[arg-type]
    tg = exact_keys(gen["target"], ("hostname", "system_identifier", "nonce"), "generation_malformed")
    need(isinstance(tg["system_identifier"], str) and bool(SYSID.match(tg["system_identifier"]))  # type: ignore[arg-type]
         and isinstance(tg["nonce"], str) and bool(HEX32.match(tg["nonce"])), "generation_malformed")  # type: ignore[arg-type]
    issued = parse_utc(gen["authorization_issued_at"], "generation_malformed")
    consumed = parse_utc(gen["consumed_at"], "generation_malformed")
    need(issued - dt.timedelta(seconds=CLOCK_SKEW_SECONDS) <= consumed <= e.now() + dt.timedelta(seconds=CLOCK_SKEW_SECONDS), "generation_time")
    op = os.path.join(d, "outcome.json")
    if not os.path.lexists(op):
        return gen, sha256_bytes(gdata), None, None
    try:
        odata, out = load_record(op)
    except Refused:
        raise Refused("outcome_malformed")
    exact_keys(out, OUTCOME_KEYS, "outcome_malformed")
    need(out["schema"] == SCHEMA_OUTCOME and out["authorization_sha256"] == auth_sha and out["generation_sha256"] == sha256_bytes(gdata)
         and out["result"] in OUTCOME_RESULTS and isinstance(out["code"], str) and bool(DETAIL_SAFE.match(out["code"]))  # type: ignore[arg-type]
         and isinstance(out["last_phase"], int), "outcome_malformed")
    resolved = parse_utc(out["resolved_at"], "outcome_malformed")
    need(consumed <= resolved <= e.now() + dt.timedelta(seconds=CLOCK_SKEW_SECONDS), "outcome_time")
    return gen, sha256_bytes(gdata), out, sha256_bytes(odata)


def other_generations(e: Env, auth_sha: str) -> List[str]:
    """Other generations that are committed, unresolved or malformed (any of them forbids a new adoption and
    makes a verification of this one ambiguous)."""
    base = os.path.join(e.state_dir, "consumed")
    if not os.path.isdir(base):
        return []
    bad = []
    for name in sorted(os.listdir(base)):
        if name == auth_sha:
            continue
        try:
            _, _, out, _ = load_generation(e, name)
            if out is None or out["result"] in COMMITTED_RESULTS or out["result"] == "AMBIGUOUS":
                bad.append(name[:12])
        except Refused:
            bad.append(name[:12])
    return bad


def write_outcome(e: Env, auth_sha: str, gen_sha: str, result: str, code: str, last_phase: int) -> str:
    d = generation_dir(e, auth_sha)
    rec = {"schema": SCHEMA_OUTCOME, "authorization_sha256": auth_sha, "generation_sha256": gen_sha, "result": result,
           "code": code if DETAIL_SAFE.match(code) else "redacted", "last_phase": int(last_phase), "resolved_at": utc_text(utc_now())}
    data = canonical_json(rec)
    write_new(os.path.join(d, "outcome.json"), data)
    fsync_dir(d)
    return sha256_bytes(data)


def open_binding(outcome_sha: str) -> str:
    """The value fence-identity --phase=t_open --binding=<this> must carry: it exists only after the outcome."""
    return outcome_sha


def check_target_shape(t: Dict[str, object]) -> None:
    exact_keys(t, TARGET_KEYS, "target_shape")
    need(t["schema"] == SCHEMA_TARGET and t["kind"] == "target_authorization" and t["operation"] == "adopt", "target_shape")
    need(t["plan_id"] not in RETIRED_PLAN_IDS, "authorization_of_retired_plan", str(t["plan_id"]))


def generation_binds(gen: Dict[str, object], auth_sha: str, auth: Dict[str, object], point_sha: str) -> None:
    tg = auth["target"]
    need(gen["authorization_sha256"] == auth_sha and gen["recovery_point_sha256"] == point_sha == auth["recovery_point_sha256"]
         and gen["bundle_sha256"] == auth["bundle_sha256"]
         and gen["plan_id"] == auth["plan_id"] and gen["plan_sha256"] == auth["plan_sha256"] == plan_sha256(str(gen["plan_id"]))
         and gen["broker_sha256"] == auth["broker_sha256"] == broker_sha256() and gen["authorization_issued_at"] == auth["issued_at"]
         and gen["target"] == {"hostname": tg["hostname"], "system_identifier": tg["system_identifier"], "nonce": tg["nonce"]},  # type: ignore[index]
         "generation_binding_mismatch")


def work_dir(e: Env, conf: Dict[str, str]) -> str:
    parent = conf.get("WORK_PARENT", "")
    if not e.test:
        need(bool(parent), "conf_incomplete", "work_parent")
    if parent:
        parent = secure_path(e, parent, "dir_private")
    work = tempfile.mkdtemp(prefix="teka-dbrec.", dir=parent or None)
    os.chmod(work, 0o700)
    return work


# --------------------------------------------------------------------------------------------------- adopt
def cmd_adopt(e: Env, opts: Dict[str, str]) -> int:
    e.require_root()
    t0 = time.monotonic()
    need(bool(re.match(r"^[0-9]{2,5}\Z", opts.get("max-seconds", "3600"))), "usage_max_seconds")
    max_s = int(opts.get("max-seconds", "3600"))
    need(10 <= max_s <= 86400, "usage_max_seconds")
    conf = read_conf(e)
    with StateLock(e):
        return adopt_locked(e, opts, conf, t0, t0 + max_s)


def adopt_locked(e: Env, opts: Dict[str, str], conf: Dict[str, str], t0: float, deadline: float) -> int:
    now = e.now()
    point_sha, point = verified_record(opts["point"], opts["point-sig"], NS_POINT, e, conf)
    check_point(point)
    auth_sha, auth = verified_record(opts["authorization"], opts["authorization-sig"], NS_TARGET, e, conf)
    check_target_record(auth, now)
    need(auth["recovery_point_sha256"] == point_sha, "authorization_binds_other_point")
    need(auth["broker_sha256"] == broker_sha256(), "authorization_binds_other_broker")
    plan_id, statement = lane_of(point)
    need(auth["plan_id"] == plan_id and auth["statement"] == statement and auth["plan_sha256"] == plan_sha256(plan_id), "authorization_binds_other_plan")
    tg = auth["target"]
    gdir = generation_dir(e, auth_sha)
    need(not os.path.lexists(gdir), "authorization_already_consumed")
    need(tg["hostname"] == e.hostname(), "authorization_binds_other_host")  # type: ignore[index]
    need(not other_generations(e, auth_sha), "another_generation_committed_or_unresolved")
    prepared_path = os.path.join(e.state_dir, "prepared.json")
    need(os.path.isfile(prepared_path) and not os.path.islink(prepared_path), "target_not_prepared")
    _, prepared = load_record(prepared_path)
    exact_keys(prepared, PREPARED_KEYS, "prepared_malformed")
    need(prepared.get("nonce") == tg["nonce"] and prepared.get("system_identifier") == tg["system_identifier"]  # type: ignore[index]
         and prepared.get("hostname") == tg["hostname"], "authorization_binds_other_preparation")  # type: ignore[index]
    facts = target_facts(e)
    need(facts["system_identifier"] == tg["system_identifier"], "authorization_binds_other_cluster")  # type: ignore[index]
    problems = target_is_preparable(facts)
    need(not problems, "target_not_preparable", ",".join(problems))
    close_hba(e)  # the LOADED rules are the closed ones, nobody else is connected (gate, under the lock)
    if not e.test:
        need(bool(conf.get("MIGRATOR_PASSFILE")), "conf_incomplete", "migrator_passfile")
        passfile = secure_path(e, conf["MIGRATOR_PASSFILE"], "file_private")
    work = work_dir(e, conf)
    app = "teka-db-recovery-%s-%s" % (auth_sha[:12], secrets.token_hex(4))
    consumed, started, written = False, False, False
    gen_sha = ""
    result, code, last_phase = "NOT_STARTED", "", -1
    stage_container = ""
    try:
        bundle = private_bundle_copy(opts["bundle"], work)
        need(bundle["_sha256"] == auth["bundle_sha256"], "authorization_binds_other_bundle")
        need(bundle["recovery_point_sha256"] == point_sha and bundle["manifest_digest"] == point["manifest_digest"], "bundle_binds_other_point")
        need(bundle["plan_sha256"] == plan_sha256(plan_id) and bundle["plan_id"] == plan_id, "bundle_binds_other_plan")
        # TD-85: the target's teka_preflight must be exactly what this bundle's reference requires (checked before the
        # authorization is consumed; the transaction's TR040 then proves the whole catalog, its settings included).
        need(facts.get("preflight_role") == preflight_required(bundle["reference"].get("preflight_overlay")),  # type: ignore[union-attr]
             "target_preflight_role_differs_from_bundle", str(facts.get("preflight_role")))
        stage = work
        if e.test and e.env.get("TEKA_DBREC_TEST_STAGE_CONTAINER"):
            stage_container = e.disposable(e.env["TEKA_DBREC_TEST_STAGE_CONTAINER"])
            stage = "/tmp/teka-dbrec-stage"
        script = adopt_script(bundle, work, stage, str(tg["system_identifier"]), str(auth["issued_at"]), e, app_name=app, plan_id=plan_id)  # type: ignore[index]
        script_path = os.path.join(work, "script.sql")
        write_new(script_path, script.encode("utf-8"))
        mig = e.argv("TEKA_DBREC_TEST_PSQL_MIGRATOR", ["psql", "-h", conf.get("TARGET_SOCKET_DIR", "/var/run/postgresql"), "-U", MIGRATOR, "-d", DATABASE])
        env = {"PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin", "LC_ALL": "C", "PGAPPNAME": app}
        if e.test:
            mig = mig[:2] + ["-e", "PGAPPNAME=" + app] + mig[2:]  # the disposable's psql gets the tag from its first byte
        else:
            env["PGPASSFILE"] = passfile
        # Durable single use BEFORE any mutation: generation record + fsync (never removed by this tool); the
        # preparation's nonce is retired at the same moment.
        os.mkdir(gdir, 0o700)
        consumed = True
        gen = {"schema": SCHEMA_GENERATION, "authorization_sha256": auth_sha, "recovery_point_sha256": point_sha, "bundle_sha256": bundle["_sha256"],
               "broker_sha256": broker_sha256(), "plan_id": plan_id, "plan_sha256": plan_sha256(plan_id),
               "target": {"hostname": tg["hostname"], "system_identifier": tg["system_identifier"], "nonce": tg["nonce"]},  # type: ignore[index]
               "authorization_issued_at": auth["issued_at"], "consumed_at": utc_text(utc_now())}
        gdata = canonical_json(gen)
        write_new(os.path.join(gdir, "consumed.json"), gdata)
        gen_sha = sha256_bytes(gdata)
        fsync_dir(gdir)
        fsync_dir(os.path.dirname(gdir))
        os.rename(prepared_path, os.path.join(e.state_dir, "prepared.used." + str(tg["nonce"])))  # type: ignore[index]
        fsync_dir(e.state_dir)
        receipt(e, "adopt", "STARTED", {"authorization_sha256": auth_sha, "recovery_point_sha256": point_sha, "bundle_sha256": bundle["_sha256"]})
        if stage_container:
            stage_into_test_container(e, stage_container, work, stage)
        need(time.monotonic() < deadline - 5, "deadline_before_start")
        # psql reads the script from a FILE (no pipe that could block a writer); its own process group is killed on
        # the deadline; stdout / stderr go to private files (phase markers and SQLSTATEs are the only things read).
        with open(script_path, "rb") as sin, open(os.path.join(work, "psql.out"), "wb") as so, open(os.path.join(work, "psql.err"), "wb") as err:
            try:
                p = subprocess.Popen(mig + ["-X", "-q", "-A", "-t"], stdin=sin, stdout=so, stderr=err, env=env, start_new_session=True)
            except OSError:
                raise Refused("psql_unavailable")
            started = True
            timed_out = False
            try:
                p.wait(timeout=max(1.0, deadline - time.monotonic()))
            except subprocess.TimeoutExpired:
                timed_out = True
                kill_group(p)
        with open(os.path.join(work, "psql.out"), "rb") as fh:
            phases = [int(m) for m in re.findall(rb"^teka_phase:([0-9]{1,3})$", fh.read(), flags=re.M)]
        last_phase = phases[-1] if phases else -1
        with open(os.path.join(work, "psql.err"), "rb") as fh:
            codes = sqlstates(fh.read())
        resolve_by = time.monotonic() + RESOLVE_SECONDS
        if not timed_out and p.returncode == 0 and last_phase == 100:
            result, code = "COMMITTED", ""
        else:
            code = "timeout" if timed_out else (codes[-1] if codes else "rc=%d" % (p.returncode or 0))
            try:
                terminate_recovery_backend(e, app, resolve_by)
                state = committed_state(e, max(1, int(resolve_by - time.monotonic())))
                if state == "committed":
                    result = "COMMITTED_AFTER_TIMEOUT" if timed_out else "COMMITTED_AMBIGUOUS"
                elif state == "empty":
                    result = "ROLLED_BACK"
                else:
                    result = "AMBIGUOUS"
            except Refused as r:
                result, code = "AMBIGUOUS", code + ":" + r.code
        write_outcome(e, auth_sha, gen_sha, result, code, last_phase)
        written = True
    except Refused as r:
        code = r.code
        if started:
            result = "AMBIGUOUS"
        raise
    except Exception:
        code = "internal_error"
        if started:
            result = "AMBIGUOUS"
        raise
    finally:
        shutil.rmtree(work, ignore_errors=True)
        if stage_container:
            subprocess.run(["docker", "exec", stage_container, "rm", "-rf", "/tmp/teka-dbrec-stage"], stdin=subprocess.DEVNULL,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
        if consumed and not written:
            try:
                write_outcome(e, auth_sha, gen_sha, result, code, last_phase)
            except (Refused, OSError):
                pass  # status then reports the generation as UNRESOLVED (fail closed)
        if consumed:
            receipt(e, "adopt", result, {"authorization_sha256": auth_sha, "code": code if DETAIL_SAFE.match(code) else "redacted",
                                         "last_phase": last_phase, "seconds": round(time.monotonic() - t0, 1),
                                         "workdir_removed": not os.path.exists(work)})
    _, _, _, osha = load_generation(e, auth_sha)
    print(json.dumps({"adopt": result, "code": code, "last_phase": last_phase, "seconds": round(time.monotonic() - t0, 1),
                      "open_binding": open_binding(osha) if result in COMMITTED_RESULTS else ""}, sort_keys=True))  # type: ignore[arg-type]
    if result != "COMMITTED":
        return 3
    # Verified against the SAME bundle object the transaction used (proven from the private copy), never re-read
    # from the operator's path.
    gen, _, _, _ = load_generation(e, auth_sha)
    return report_verify(e, gen, auth, point_sha, bundle, t0)


def kill_group(p: "subprocess.Popen[bytes]") -> None:
    try:
        os.killpg(p.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        pass
    try:
        p.wait(timeout=10)
    except subprocess.TimeoutExpired:
        pass


def stage_into_test_container(e: Env, c: str, work: str, stage: str) -> None:
    r = subprocess.run(["docker", "exec", c, "mkdir", "-p", stage], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
    need(r.returncode == 0, "test_stage_failed")
    r = subprocess.run(["docker", "cp", os.path.join(work, "data"), "%s:%s/" % (c, stage)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=600)
    need(r.returncode == 0, "test_stage_failed")


def terminate_recovery_backend(e: Env, app: str, resolve_by: float) -> None:
    """The server must not keep the transaction: terminate the recovery backend(s) carrying this run's EXACT tag in
    teka_production as teka_migrator, until none is left; bounded by resolve_by (then AMBIGUOUS, target closed)."""
    need(bool(re.match(r"^teka-db-recovery-[0-9a-f]{12}-[0-9a-f]{8}\Z", app)), "app_name_shape")
    adm = target_admin(e)
    where = ("FROM pg_catalog.pg_stat_activity WHERE application_name = %s AND datname = 'teka_production' AND usename = 'teka_migrator'"
             % sql_literal(app))
    while True:
        left = max(1, int(resolve_by - time.monotonic()))
        out = lines_of(adm.run("SELECT pg_catalog.count(*) %s;\n" % where, timeout=min(30, left)))
        if out and out[0] == "0":
            return
        need(time.monotonic() < resolve_by, "recovery_backend_still_running")
        adm.run("SELECT pg_catalog.pg_terminate_backend(pid, 5000) %s;\n" % where, timeout=min(30, left))
        time.sleep(0.5)


def committed_state(e: Env, timeout: int = 120) -> str:
    """'committed' when the target holds a valid production seal of THIS cluster; 'empty' when it holds no user
    relation; anything else is 'inconsistent' (never expected: the recovery is one transaction)."""
    adm = target_admin(e)
    # Two statements: the class function is only referenced once it is known to exist (parse-time resolution).
    out = lines_of(adm.run(ro_wrap(
        "SELECT CASE WHEN pg_catalog.to_regprocedure('public.teka_database_purpose_class()') IS NOT NULL THEN 'has_class' "
        "WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname NOT IN "
        + SYSTEM_SCHEMAS_SQL + " AND n.nspname !~ '^pg_(toast_)?temp_') THEN 'inconsistent' ELSE 'empty' END;\n"), timeout=timeout))
    if not out or out[0] != "has_class":
        return out[0] if out and out[0] in ("empty", "inconsistent") else "unknown"
    out = lines_of(adm.run(ro_wrap("SELECT CASE WHEN public.teka_database_purpose_class() = 'canonical_production' THEN 'committed' "
                                   "ELSE 'inconsistent' END;\n"), timeout=timeout))
    return out[0] if out and out[0] in ("committed", "inconsistent") else "unknown"


# --------------------------------------------------------------------------------------------------- verify
def verify_core(e: Env, gen: Dict[str, object], auth: Dict[str, object], point_sha: str, bundle: Dict[str, object]) -> List[str]:
    """Recomputed LIVE against the committed generation: catalog / globals / journal == the reference; content ==
    the signed point except the reconciled tables (their invariants instead) and the new seal; the seal is bound to
    THIS cluster after the authorization was issued; RLS denies teka_app without context; HBA still closed."""
    plan_id = str(gen["plan_id"])
    need(bundle["_sha256"] == gen["bundle_sha256"] and bundle["recovery_point_sha256"] == point_sha == gen["recovery_point_sha256"]
         and bundle["plan_sha256"] == plan_sha256(plan_id) and bundle["plan_id"] == plan_id, "bundle_not_of_this_generation")
    lost = plan_id == PLAN_ID_LOST
    sysid = str(gen["target"]["system_identifier"])  # type: ignore[index]
    need(bool(SYSID.match(sysid)), "generation_malformed")
    issued = utc_text(parse_utc(auth["issued_at"], "target_shape"))
    adm = target_admin(e)
    snap = snapshot(adm, with_fence=False)
    ref = bundle["reference"]
    problems = []
    if snap["catalog_digest"] != ref["catalog_digest"]:  # type: ignore[index]
        problems.append("catalog_differs:" + diff_sections(snap["catalog_sections"], ref.get("catalog_sections") or {}))  # type: ignore[arg-type, union-attr]
    if snap["globals_digest"] != ref["globals_digest"]:  # type: ignore[index]
        problems.append("globals_differ")
    if snap["journal"] != ref["journal"]:  # type: ignore[index]
        problems.append("journal_differs")
    exp = bundle["expected"]["tables"]  # type: ignore[index]
    got = snap["manifest"]["tables"]  # type: ignore[index]
    v2 = v2_scope(sorted(exp))
    for t in sorted(exp):
        if t == SEAL_TABLE or t in RECONCILED_TABLES:
            continue
        if t in V2_TOGGLE_TABLES:  # switched off by the fixed plan: same row count, invariant below instead
            if got.get(t, [None])[0] != exp[t][0]:
                problems.append("row_count_differs:" + t)
            continue
        if lost and t in LOST_RESET_TABLES:  # reset by the fixed plan: same row count, invariants below instead
            if got.get(t, [None])[0] != exp[t][0]:
                problems.append("row_count_differs:" + t)
            continue
        if got.get(t) != exp[t]:
            problems.append("content_differs:" + t)
    if lost and lines_of(adm.run(ro_wrap("SELECT (%s)::text;\n" % LOST_INVARIANT_SQL))) != ["true"]:
        problems.append("lost_reset_invariant_failed")
    if v2:
        try:
            adm.run(ro_wrap(V2_INVARIANT_DO + "\n"))
        except Refused:
            problems.append("v2_switches_not_off")
    if snap["manifest"]["sequences"] != bundle["expected"]["sequences"]:  # type: ignore[index]
        problems.append("sequences_differ")
    for t in EMPTIED_TABLES:
        if got.get(t, [None])[0] != 0:
            problems.append("not_emptied:" + t)
    for t in ("public.household_invitation", "public.mail_outbox"):
        if got.get(t, [None])[0] != exp[t][0]:
            problems.append("row_count_differs:" + t)
    probe = lines_of(adm.run(ro_wrap(
        "SELECT public.teka_database_purpose_class();\n"
        "SELECT (SELECT p.system_identifier = (SELECT c.system_identifier::text FROM pg_catalog.pg_control_system() c) AND p.system_identifier = %s "
        "AND p.sealed_by = 'teka_migrator' AND p.database_name = 'teka_production' AND p.sealed_at > %s::timestamptz FROM public.database_purpose p);\n"
        "SELECT pg_catalog.count(*) FROM public.household_invitation WHERE status = 'pending';\n"
        "SELECT pg_catalog.count(*) FROM public.mail_outbox WHERE status IN ('pending', 'claimed');\n"
        "SET LOCAL ROLE teka_app;\n"
        "SELECT (SELECT pg_catalog.count(*) FROM public.child_profile) + (SELECT pg_catalog.count(*) FROM public.household) "
        "+ (SELECT pg_catalog.count(*) FROM public.household_membership) + (SELECT pg_catalog.count(*) FROM public.learning_session);\n"
        "RESET ROLE;\n" % (sql_literal(sysid), sql_literal(issued)))))
    if probe != ["canonical_production", "t", "0", "0", "0"]:
        problems.append("probe_failed")
    # TD-85: teka_preflight exactly as the bundle requires (NOLOGIN, no verifier, no elevated attribute, stats reader
    # only, the reviewed settings) and, when present, its LIVE reach exactly the reviewed read set, no write anywhere.
    overlay = ref.get("preflight_overlay")  # type: ignore[union-attr]
    required = preflight_required(overlay)
    f = target_facts(e)
    if f.get("preflight_role") != required:
        problems.append("preflight_role_differs")
    elif required == "reviewed":
        reach = lines_of(adm.run(ro_wrap(PREFLIGHT_REACH_SQL + ";\n")))
        if reach != ["%s|0" % ",".join(PREFLIGHT_READABLE[str(overlay)])]:
            problems.append("preflight_reach_differs")
    if f.get("system_identifier") != sysid:
        problems.append("cluster_differs")
    if not hba_closed(f):
        problems.append("hba_open_before_owner_open")
    return problems


def report_verify(e: Env, gen: Dict[str, object], auth: Dict[str, object], point_sha: str, bundle: Dict[str, object], t0: float) -> int:
    problems = verify_core(e, gen, auth, point_sha, bundle)
    result = "PASS" if not problems else "FAIL"
    receipt(e, "verify", result, {"authorization_sha256": str(gen["authorization_sha256"]), "problems": problems,
                                  "seconds": round(time.monotonic() - t0, 1), "bundle_sha256": str(bundle["_sha256"])})
    print(json.dumps({"verify": result, "problems": problems, "seconds": round(time.monotonic() - t0, 1)}, sort_keys=True))
    print("RECOVERY_VERIFY=%s" % result)
    return 0 if result == "PASS" else 3


def committed_generation(e: Env, opts: Dict[str, str], conf: Dict[str, str]) -> Tuple[str, Dict[str, object], str, Dict[str, object], Dict[str, object], str]:
    """Signed S1 + S2 (each in its own namespace), the consumed generation they bind and its COMMITTED outcome;
    no other generation may be committed or unresolved. Returns (point_sha, point, auth_sha, auth, gen, outcome_sha)."""
    point_sha, point = verified_record(opts["point"], opts["point-sig"], NS_POINT, e, conf)
    check_point(point)
    auth_sha, auth = verified_record(opts["authorization"], opts["authorization-sig"], NS_TARGET, e, conf)
    check_target_shape(auth)
    gen, _, out, osha = load_generation(e, auth_sha)
    generation_binds(gen, auth_sha, auth, point_sha)
    need(out is not None and out["result"] in COMMITTED_RESULTS and osha is not None, "generation_not_committed")
    need(not other_generations(e, auth_sha), "another_generation_committed_or_unresolved")
    return point_sha, point, auth_sha, auth, gen, osha  # type: ignore[return-value]


def cmd_verify(e: Env, opts: Dict[str, str]) -> int:
    e.require_root()
    t0 = time.monotonic()
    conf = read_conf(e)
    with StateLock(e):
        point_sha, _, _, auth, gen, _ = committed_generation(e, opts, conf)
        work = work_dir(e, conf)
        try:
            bundle = private_bundle_copy(opts["bundle"], work)
            return report_verify(e, gen, auth, point_sha, bundle, t0)
        finally:
            shutil.rmtree(work, ignore_errors=True)


# --------------------------------------------------------------------------------------------------- open-check
def cmd_open_check(e: Env, opts: Dict[str, str]) -> int:
    """Read-only readiness to OPEN the target (the owner opens it; nothing is changed here). Every input is signed
    and bound: S1 / S2 of the committed generation, T_final (bound by S1) and T_open (source custodian, bound to
    THIS generation's outcome, fresh). The verification is recomputed live; no earlier PASS counts."""
    e.require_root()
    t0 = time.monotonic()
    conf = read_conf(e)
    with StateLock(e):
        point_sha, point, auth_sha, auth, gen, osha = committed_generation(e, opts, conf)
        now = e.now()
        reasons: List[str] = []
        fsha, final = verified_fence(opts["t-final"], opts["t-final-sig"], "t_final", e, conf)
        need(fsha == point["fence"]["t_final_sha256"], "fence_record_sha_mismatch")  # type: ignore[index]
        binding = open_binding(osha)
        _, _, out, _ = load_generation(e, auth_sha)
        resolved = parse_utc(out["resolved_at"], "outcome_malformed")  # type: ignore[index]
        try:
            need(bool(opts.get("t-open")) and bool(opts.get("t-open-sig")), "record_missing")
            _, op = verified_fence(opts["t-open"], opts["t-open-sig"], "t_open", e, conf)
            if op["binding"] != binding:
                reasons.append("t_open_not_bound_to_this_outcome")
            if op["system_identifier"] != point["source"]["system_identifier"] or not equal_states(final, op):  # type: ignore[index]
                reasons.append("hold_source_changed_after_t_final")
            t_open = parse_utc(op["captured_at"], "fence_shape")
            if t_open <= parse_utc(final["captured_at"], "fence_shape") or t_open < resolved - dt.timedelta(seconds=CLOCK_SKEW_SECONDS):
                reasons.append("t_open_not_after_commit")
            if t_open > now + dt.timedelta(seconds=CLOCK_SKEW_SECONDS) or now - t_open > dt.timedelta(seconds=T_OPEN_MAX_AGE_SECONDS):
                reasons.append("t_open_stale_or_future")
        except Refused as r:
            reasons.append("t_open_missing_or_invalid:" + r.code)
        t_dump = parse_utc(point["fence"]["t_dump_captured_at"], "point_shape")  # type: ignore[index]
        if now < t_dump + dt.timedelta(seconds=EMAIL_VERIFICATION_TTL_SECONDS):
            reasons.append("email_verification_ttl_not_elapsed_since_fence")
        if committed_state(e) != "committed":
            reasons.append("target_not_committed")
        work = work_dir(e, conf)
        try:
            bundle = private_bundle_copy(opts["bundle"], work)
            problems = verify_core(e, gen, auth, point_sha, bundle)
        finally:
            shutil.rmtree(work, ignore_errors=True)
        if problems:
            reasons.append("verify_failed")
            reasons.extend(problems)
        f = target_facts(e)
        if not hba_closed(f):
            reasons.append("hba_already_open")
        if f.get("non_admin_backends") != 0:
            reasons.append("target_has_connections")
        verdict = "OPEN_READY" if not reasons else "HOLD"
        receipt(e, "open-check", verdict, {"reasons": reasons, "authorization_sha256": auth_sha, "recovery_point_sha256": point_sha,
                                           "bundle_sha256": str(gen["bundle_sha256"]), "open_binding": binding,
                                           "seconds": round(time.monotonic() - t0, 1)})
    # What the owner compares with the S2 they signed BEFORE adding the teka_app HBA line.
    print(json.dumps({"open_check": verdict, "reasons": reasons, "authorization_sha256": auth_sha, "recovery_point_sha256": point_sha,
                      "bundle_sha256": gen["bundle_sha256"], "target_system_identifier": gen["target"]["system_identifier"],  # type: ignore[index]
                      "open_binding": binding}, sort_keys=True))
    print("RECOVERY_OPEN=%s" % verdict)
    return 0 if verdict == "OPEN_READY" else 3


def cmd_open_check_lost(e: Env, opts: Dict[str, str]) -> int:
    """LOST-SOURCE lane, read-only readiness to OPEN (the owner opens it). No source can sign T_open, so in its place:
    the committed generation re-verified live (incl. the lost-reset invariants), the HBA still closed with nobody
    connected, and the 24 h e-mail verification TTL elapsed since the COMMITTED OUTCOME. Stateless verification links
    could still be minted until the source actually disappeared (after the snapshot, at an unknown time), and the
    outcome is machine-recorded after the loss, so it is the earliest instant that bounds every one of them."""
    e.require_root()
    t0 = time.monotonic()
    conf = read_conf(e)
    with StateLock(e):
        point_sha, point, auth_sha, auth, gen, osha = committed_generation(e, opts, conf)
        need(point["interval_evidence"] == INTERVAL_LOST and gen["plan_id"] == PLAN_ID_LOST, "point_lane_mismatch")
        now = e.now()
        reasons: List[str] = []
        _, _, out, _ = load_generation(e, auth_sha)
        resolved = parse_utc(out["resolved_at"], "outcome_malformed")  # type: ignore[index]
        if now < resolved + dt.timedelta(seconds=EMAIL_VERIFICATION_TTL_SECONDS):
            reasons.append("email_verification_ttl_not_elapsed_since_adoption")
        if committed_state(e) != "committed":
            reasons.append("target_not_committed")
        work = work_dir(e, conf)
        try:
            bundle = private_bundle_copy(opts["bundle"], work)
            problems = verify_core(e, gen, auth, point_sha, bundle)
        finally:
            shutil.rmtree(work, ignore_errors=True)
        if problems:
            reasons.append("verify_failed")
            reasons.extend(problems)
        f = target_facts(e)
        if not hba_closed(f):
            reasons.append("hba_already_open")
        if f.get("non_admin_backends") != 0:
            reasons.append("target_has_connections")
        verdict = "OPEN_READY" if not reasons else "HOLD"
        binding = open_binding(osha)
        receipt(e, "open-check-lost", verdict, {"reasons": reasons, "authorization_sha256": auth_sha, "recovery_point_sha256": point_sha,
                                                "bundle_sha256": str(gen["bundle_sha256"]), "open_binding": binding,
                                                "seconds": round(time.monotonic() - t0, 1)})
    print(json.dumps({"open_check": verdict, "reasons": reasons, "authorization_sha256": auth_sha, "recovery_point_sha256": point_sha,
                      "bundle_sha256": gen["bundle_sha256"], "target_system_identifier": gen["target"]["system_identifier"],  # type: ignore[index]
                      "recovery_point_captured_at": point["fence"]["t_snap_captured_at"], "open_binding": binding,  # type: ignore[index]
                      "open_not_before": utc_text(resolved + dt.timedelta(seconds=EMAIL_VERIFICATION_TTL_SECONDS))}, sort_keys=True))
    print("RECOVERY_OPEN=%s" % verdict)
    return 0 if verdict == "OPEN_READY" else 3


def cmd_status(e: Env, opts: Dict[str, str]) -> int:
    """Read-only: every generation (its outcome, or UNRESOLVED / MALFORMED) and the target's committed / empty state."""
    with StateLock(e):
        gens = []
        base = os.path.join(e.state_dir, "consumed")
        for name in (sorted(os.listdir(base)) if os.path.isdir(base) else []):
            try:
                _, _, out, osha = load_generation(e, name)
                res = out["result"] if out else "UNRESOLVED"
                gens.append({"authorization": name[:12], "result": res, "open_binding": osha if out and res in COMMITTED_RESULTS else ""})
            except Refused:
                gens.append({"authorization": name[:12] if HEX64.match(name) else "invalid", "result": "MALFORMED", "open_binding": ""})
        state = committed_state(e)
    print(json.dumps({"status": state, "generations": gens}, sort_keys=True))
    return 0


def cmd_assess(e: Env, opts: Dict[str, str]) -> int:
    """Classifies the available evidence: ADOPTABLE (fenced_equal) or HOLD with the precise reason. Never mutates."""
    reasons = []
    recs = {}
    conf = read_conf(e, ("SOURCE_SIGNERS", "SOURCE_SIGNERS_SHA256"))
    for k, phase in (("t-dump", "t_dump"), ("t-final", "t_final")):
        if not opts.get(k) or not opts.get(k + "-sig"):
            reasons.append("missing_" + phase)
            continue
        try:
            _, r = verified_fence(opts[k], opts[k + "-sig"], phase, e, conf)
            recs[phase] = r
        except Refused as x:
            reasons.append("%s_%s" % (phase, x.code))
    if len(recs) == 2 and not equal_states(recs["t_dump"], recs["t_final"]):
        reasons.append("source_changed_between_fences")
    verdict = "ADOPTABLE" if not reasons else "HOLD"
    print(json.dumps({"assess": verdict, "reasons": reasons, "hold_means": "no adoption; closed quarantine rehearsal only"}, sort_keys=True))
    return 0 if verdict == "ADOPTABLE" else 3


VERBS = {
    "fence-identity": (cmd_fence_identity, ("phase", "out"), ("archive", "binding")),
    "assess": (cmd_assess, (), ("t-dump", "t-dump-sig", "t-final", "t-final-sig")),
    "write-recovery-point": (cmd_write_recovery_point, ("t-dump", "t-dump-sig", "t-final", "t-final-sig", "archive", "ciphertext", "release-sha", "out"),
                             ("object-key",)),
    "decrypt": (cmd_decrypt, ("point", "point-sig", "encrypted", "identity", "out"), ()),
    "build-bundle": (cmd_build_bundle, ("point", "point-sig", "archive", "t-dump", "t-dump-sig", "t-final", "t-final-sig", "migrations", "out"), ()),
    "prepare-target": (cmd_prepare_target, (), ()),
    "write-target-authorization": (cmd_write_target_authorization, ("point", "bundle", "target-hostname", "target-system-identifier", "nonce",
                                                                    "statement", "out"), ("valid-hours",)),
    "adopt": (cmd_adopt, ("point", "point-sig", "authorization", "authorization-sig", "bundle"), ("max-seconds",)),
    "verify": (cmd_verify, ("point", "point-sig", "authorization", "authorization-sig", "bundle"), ()),
    "open-check": (cmd_open_check, ("point", "point-sig", "authorization", "authorization-sig", "bundle", "t-final", "t-final-sig"),
                   ("t-open", "t-open-sig")),
    "status": (cmd_status, (), ()),
    # LOST-SOURCE lane (DR option B): snapshot-bound evidence from the 15-minute job; see RECOVERY_RUNBOOK §12.
    "snapshot-identity": (cmd_snapshot_identity, ("out", "archive-out"), ()),
    "write-lost-recovery-point": (cmd_write_lost_recovery_point, ("t-snap", "t-snap-sig", "archive", "ciphertext", "release-sha", "declare-source-lost",
                                                                  "out"), ("object-key",)),
    "build-lost-bundle": (cmd_build_lost_bundle, ("point", "point-sig", "archive", "t-snap", "t-snap-sig", "migrations", "out"), ()),
    "open-check-lost": (cmd_open_check_lost, ("point", "point-sig", "authorization", "authorization-sig", "bundle"), ()),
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
            print("unknown or duplicate option", file=sys.stderr)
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
    except Exception as x:  # fail closed with a structured, text-free answer (no traceback, path or value)
        code = "internal_error_" + type(x).__name__.lower()
        code = code if DETAIL_SAFE.match(code) else "internal_error"
        print(json.dumps({"refused": code, "detail": ""}, sort_keys=True))
        print("RECOVERY_REFUSED=%s" % code)
        return 3


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
