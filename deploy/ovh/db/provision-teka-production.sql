-- Teka Edu: dedicated production database and least-privilege roles (OVH DB VPS, PostgreSQL 17).
-- STATUS: PREPARED AND REHEARSED ON DISPOSABLE CLUSTERS ONLY. Running it on the DB VPS needs the owner's explicit,
-- separate authorisation (it creates cluster-global roles and one database; it modifies NO existing database, role,
-- setting or file).
--
-- Run ONCE, by the owner, on the DB VPS, as the local superuser through peer authentication:
--   sudo -u postgres psql -X -v ON_ERROR_STOP=1 -f provision-teka-production.sql
-- psql then asks twice for a password (\password: hashed to SCRAM in psql, never sent or logged in clear).
--
-- Role model (mirrors scripts/db/roles.ts, verified against the migrations: GRANT ... TO teka_app, SET ROLE teka_editor
-- in 0008/0019/0021/0022, no CREATE EXTENSION / CREATE ROLE / ALTER SYSTEM in any migration):
--   teka_migrator  LOGIN, owns the database and schema objects, CONNECTION LIMIT 3, member (SET only) of the two owners
--   teka_app       LOGIN NOINHERIT, runtime DML under RLS, CONNECTION LIMIT 12 (pool 8 + headroom)
--   teka_authz     NOLOGIN NOINHERIT, owner of the reviewed SECURITY DEFINER helpers (0004+)
--   teka_editor    NOLOGIN NOINHERIT, owner of the editorial SECURITY DEFINER functions (0018+)
-- None is SUPERUSER, CREATEDB, CREATEROLE, REPLICATION or BYPASSRLS. teka_app is a member of no role.

\set ON_ERROR_STOP on
\set dbname teka_production

-- 0. Preflight: refuse anything unexpected, before any change.
DO $preflight$
DECLARE
  existing int;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'run as the postgres superuser through peer authentication'; END IF;
  IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'PostgreSQL 17 expected'; END IF;
  SELECT count(*) INTO existing FROM pg_catalog.pg_roles WHERE rolname IN ('teka_app', 'teka_migrator', 'teka_authz', 'teka_editor');
  IF existing <> 0 THEN RAISE EXCEPTION 'a Teka role already exists: refusing (no realignment on production)'; END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_database WHERE datname = 'teka_production') THEN RAISE EXCEPTION 'teka_production already exists: refusing'; END IF;
  -- Migration 0022 (purpose seal) reads pg_control_system() as an unprivileged role and asserts its default ACL.
  IF (SELECT p.proacl FROM pg_catalog.pg_proc p WHERE p.oid = 'pg_catalog.pg_control_system()'::pg_catalog.regprocedure) IS NOT NULL THEN
    RAISE EXCEPTION 'pg_control_system() ACL is not the default: owner decision needed before provisioning';
  END IF;
  IF current_setting('password_encryption') <> 'scram-sha-256' THEN RAISE EXCEPTION 'password_encryption must be scram-sha-256'; END IF;
  IF current_setting('ssl') <> 'on' THEN RAISE EXCEPTION 'ssl must be on'; END IF;
END
$preflight$;

-- 1. Roles (no password yet; set interactively in step 4).
CREATE ROLE teka_migrator WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT 3;
CREATE ROLE teka_app      WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 12;
CREATE ROLE teka_authz    WITH NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE teka_editor   WITH NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT teka_authz  TO teka_migrator WITH INHERIT FALSE, SET TRUE, ADMIN FALSE;
GRANT teka_editor TO teka_migrator WITH INHERIT FALSE, SET TRUE, ADMIN FALSE;

-- 2. The dedicated database (owned by the migrator; nobody else may connect by default).
CREATE DATABASE teka_production OWNER teka_migrator ENCODING 'UTF8' TEMPLATE template0 CONNECTION LIMIT 16;
REVOKE ALL ON DATABASE teka_production FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE teka_production TO teka_migrator;
GRANT CONNECT ON DATABASE teka_production TO teka_app;

-- 3. Per-role limits inside this database only (no cluster-wide setting is changed).
ALTER ROLE teka_app IN DATABASE teka_production SET statement_timeout = '15s';
ALTER ROLE teka_app IN DATABASE teka_production SET lock_timeout = '5s';
ALTER ROLE teka_app IN DATABASE teka_production SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE teka_migrator IN DATABASE teka_production SET lock_timeout = '30s';
ALTER ROLE teka_migrator IN DATABASE teka_production SET idle_in_transaction_session_timeout = '5min';

-- 4. Passwords (interactive; at least 32 random characters each, generated and stored by the owner, see RUNBOOK §3).
\echo 'Enter the teka_migrator password (twice):'
\password teka_migrator
\echo 'Enter the teka_app password (twice):'
\password teka_app

-- 5. Receipt (names and attributes only).
SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit, rolconnlimit,
       (rolpassword IS NOT NULL) AS has_password
  FROM pg_catalog.pg_authid WHERE rolname LIKE 'teka\_%' ORDER BY 1;
SELECT r.rolname AS role, m.rolname AS member, am.inherit_option, am.set_option, am.admin_option
  FROM pg_catalog.pg_auth_members am JOIN pg_catalog.pg_roles r ON r.oid = am.roleid JOIN pg_catalog.pg_roles m ON m.oid = am.member
 WHERE r.rolname LIKE 'teka\_%' OR m.rolname LIKE 'teka\_%' ORDER BY 1, 2;
SELECT datname, pg_catalog.pg_get_userbyid(datdba) AS owner, datconnlimit, datacl FROM pg_catalog.pg_database WHERE datname = 'teka_production';
