-- Teka Edu TD-85 (Phase 10-A): the teka_preflight role on a NEW RECOVERY TARGET cluster (PostgreSQL 17), before adoption.
-- STATUS: PREPARED AND LAB-TESTED ONLY (disposable Docker clusters). Running it on a real host is part of a recovery
-- incident and needs the owner's authorization for that incident (RECOVERY_RUNBOOK §4 / §12.3).
--
-- When: ONLY when `build-bundle` / `build-lost-bundle` printed "preflight_role": "present" (every archive taken since
-- AUTH-ROLE, 2026-12-11 16:40Z, carries teka_preflight's grants). Run it on the TARGET right after
-- provision-teka-production.sql and BEFORE `prepare-target`, as the local superuser through peer authentication:
--   sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d teka_production -f provision-teka-recovery-preflight-role.sql
-- For a bundle that printed "absent" do NOT run it: the adoption then requires that the role does not exist.
--
-- Why it exists: the restored catalog must equal the source's exactly (TR040). In production, teka_preflight holds the
-- database CONNECT privilege and three per-database settings (provision-teka-preflight-role.sql); only a superuser can
-- recreate the settings, and the adoption runs as teka_migrator (never a superuser). The object grants themselves
-- (schemas, the drizzle journal, the reference tables, the purpose helpers, and the §9a V2 grants) come from the
-- broker's trusted reference inside the adoption transaction, never from the archive.
--
-- What the restored role is: NOLOGIN (it cannot connect at all; the old cluster's password is never carried over: role
-- passwords are not in a pg_dump archive and this file sets none), NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE,
-- NOREPLICATION, member of pg_read_all_stats only, read-only by default in teka_production. `prepare-target`, `adopt`,
-- `verify` and the open checks refuse any other shape (preflight_role = unexpected). Re-enabling it after the owner has
-- opened the database is a separate owner act: ALTER ROLE teka_preflight LOGIN; \password teka_preflight; its pg_hba
-- line (FIRST-RELEASE-PROCEDURE / provision-teka-preflight-role.sql header).
--
-- Each executable line below is asserted VERBATIM in teka_db_recovery.PREFLIGHT_ROLE_SQL (unit test), which the broker
-- replays in its disposable reference cluster: the reference and the target get the same role model.

\set ON_ERROR_STOP on

DO $recovery_preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND rolsuper) THEN
    RAISE EXCEPTION 'run as a superuser (postgres, peer authentication)';
  END IF;
  IF pg_catalog.current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN
    RAISE EXCEPTION 'PostgreSQL 17 expected';
  END IF;
  IF pg_catalog.current_database() <> 'teka_production' THEN
    RAISE EXCEPTION 'run inside the EMPTY recovery target teka_production';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast') AND n.nspname !~ '^pg_(toast_)?temp_') THEN
    RAISE EXCEPTION 'teka_production is not empty: this file is for a recovery target before adoption only';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'teka_preflight') THEN
    RAISE EXCEPTION 'teka_preflight already exists: refusing (no realignment)';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_roles WHERE rolname IN ('teka_app', 'teka_authz', 'teka_editor', 'teka_migrator')) <> 4 THEN
    RAISE EXCEPTION 'provision-teka-production.sql first';
  END IF;
END
$recovery_preflight$;

BEGIN;
CREATE ROLE teka_preflight WITH NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT 2;
GRANT pg_read_all_stats TO teka_preflight;
GRANT CONNECT ON DATABASE teka_production TO teka_preflight;
ALTER ROLE teka_preflight IN DATABASE teka_production SET default_transaction_read_only = on;
ALTER ROLE teka_preflight IN DATABASE teka_production SET statement_timeout = '60s';
ALTER ROLE teka_preflight IN DATABASE teka_production SET idle_in_transaction_session_timeout = '30s';
COMMIT;

-- Receipt (names and attributes only; `prepare-target` prints "preflight_role": "reviewed").
SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolconnlimit,
       pg_catalog.pg_has_role(rolname, 'pg_read_all_stats', 'USAGE') AS read_all_stats
  FROM pg_catalog.pg_roles WHERE rolname = 'teka_preflight';
