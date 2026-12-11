-- Teka Edu Phase 09-A: read-only PREFLIGHT role for teka_v2_migration_preflight.py (DB VPS, PostgreSQL 17).
-- STATUS: PREPARED-NOT-EXECUTED on any real host. Rehearsed only on local disposable teka_test_* databases with a
-- throw-away role name. Running it on the DB VPS needs the owner's explicit, separate authorization: it creates one
-- cluster-global role, grants it read access listed below and changes the ACLs of the objects it is granted on.
--
-- Run it BEFORE the first preflight capture (the grants it adds change ACLs, so they must already be in place when the
-- BEFORE capture is taken). Run it ONCE, as the local superuser through peer authentication:
--   sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d teka_production -f provision-teka-preflight-role.sql
-- then set the password interactively (hashed to SCRAM in psql, never sent or logged in clear):
--   sudo -u postgres psql -X -c '\password teka_preflight'
-- and add ONE pg_hba line (owner-reviewed config change, same authorization), local socket only:
--   local   teka_production   teka_preflight   scram-sha-256
--
-- What the role can see (and why it is enough):
--   * pg_read_all_stats: the open transactions of other roles (pg_stat_activity state / xact_start). Without it the
--     lock checks read 0, and the tool refuses (blocker `session_stats_not_visible`).
--   * the catalogs (readable by any role): the schema / security fingerprint, the relfilenode and the cumulative
--     insert / update / delete counters of every table (pg_stat_all_tables is NOT filtered by RLS).
--   * SELECT on the drizzle journal and on the REFERENCE tables only (curriculum, editorial, owner, seal: no family or
--     child data), EXECUTE on the purpose-class helpers.
-- It is NOT SUPERUSER, NOT BYPASSRLS and has no SELECT on any family, child, learning or auth table: those rows stay
-- invisible to it (the tool lists them as `rowsNotVisible` and checks them through the statistics counters only).
-- Removal after the release (owner, separate authorization): REASSIGN nothing (it owns nothing); REVOKE the grants
-- below, then DROP ROLE teka_preflight, and remove the pg_hba line.

\set ON_ERROR_STOP on
\if :{?role}
\else
\set role teka_preflight
\endif

DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND rolsuper) THEN
    RAISE EXCEPTION 'run as a superuser (postgres, peer authentication)';
  END IF;
  IF pg_catalog.current_database() !~ '^(teka_production|teka_test_[a-z0-9_]{6,48})$' THEN
    RAISE EXCEPTION 'run inside teka_production (or a disposable teka_test_* rehearsal database)';
  END IF;
  IF pg_catalog.to_regclass('drizzle.__drizzle_migrations') IS NULL OR pg_catalog.to_regclass('public.database_purpose') IS NULL THEN
    RAISE EXCEPTION 'not a migrated Teka database';
  END IF;
END
$preflight$;

SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = :'role') AS role_exists \gset
\if :role_exists
\echo 'the preflight role already exists: refusing (no realignment)'
\quit 3
\endif

CREATE ROLE :"role" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT 2;
GRANT pg_read_all_stats TO :"role";
SELECT pg_catalog.current_database() AS dbname \gset
GRANT CONNECT ON DATABASE :"dbname" TO :"role";
ALTER ROLE :"role" IN DATABASE :"dbname" SET default_transaction_read_only = on;
ALTER ROLE :"role" IN DATABASE :"dbname" SET statement_timeout = '60s';
ALTER ROLE :"role" IN DATABASE :"dbname" SET idle_in_transaction_session_timeout = '30s';

BEGIN;
GRANT USAGE ON SCHEMA drizzle TO :"role";
GRANT SELECT ON drizzle.__drizzle_migrations TO :"role";
GRANT USAGE ON SCHEMA public TO :"role";
GRANT EXECUTE ON FUNCTION public.teka_database_purpose_class(), public.teka_is_disposable_database() TO :"role";
-- The REFERENCE tables of teka_v2_migration_preflight.TABLE_CLASS (no family, child, learning or auth data).
GRANT SELECT ON public.academic_year, public.calendar_day, public.competency, public.competency_prerequisite,
  public.competency_shared_rule, public.curriculum_revision, public.database_purpose, public.editorial_asset_descriptor,
  public.editorial_finding, public.editorial_finding_resolution, public.editorial_media, public.editorial_presentation,
  public.editorial_publication_event, public.editorial_qa_gate, public.editorial_revision_asset,
  public.editorial_workflow_event, public.learning_test_clock, public.lesson_activity, public.lesson_activity_competency,
  public.lesson_revision, public.lesson_slot, public.lesson_slot_tag, public.monthly_package, public.owner_decision,
  public.owner_decision_attestation, public.owner_visibility_change, public.package_revision, public.published_lesson,
  public.shared_rule, public.staff_guard
  TO :"role";
COMMIT;

-- Receipt (names and attributes only).
SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolconnlimit,
       pg_catalog.pg_has_role(rolname, 'pg_read_all_stats', 'USAGE') AS read_all_stats
  FROM pg_catalog.pg_roles WHERE rolname = :'role';
