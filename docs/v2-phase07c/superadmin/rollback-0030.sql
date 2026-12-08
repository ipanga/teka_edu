-- TEKA V2 Phase 07-C: emergency down script for migration 0030 (local Superadmin console). Disposable / local databases
-- only; production never received 0030. The 4 teka_authz-owned helpers live in the schema and go with it. Run as teka_migrator. Removes exactly what 0030 added, and its journal row.
-- The review records (teka_superadmin.media_review_event) are DROPPED with the schema: export them first if they matter
-- (their audit_event rows stay: audit_event is append-only).
-- Guards (07-C fresh review MINOR-2, same as rollback-0029.sql): non-superuser migrator, database EXACTLY at 0030, and
-- the recorded 0030 is the reviewed file (journal hash literal = SHA-256 of 0030, kept equal by a unit test). Nothing
-- outside teka_superadmin may depend on its objects (CASCADE would otherwise drop it silently).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regnamespace('teka_superadmin') IS NULL
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797400000000) <> 1
     OR (SELECT max(created_at) FROM drizzle.__drizzle_migrations) <> 1797400000000 THEN
    RAISE EXCEPTION 'this database is not exactly at migration 0030';
  END IF;
  IF (SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at = 1797400000000)
     IS DISTINCT FROM 'af1283d7fc9dce24091208af3da4f2198a8db7a19b4ae92241c418f59f07c0e1' THEN
    RAISE EXCEPTION 'refused: the recorded 0030 is not the reviewed 0030 file (journal hash differs)';
  END IF;
  -- Any dependent object (view, policy, trigger, default, constraint, column type, function…) outside the schema,
  -- except the one policy dropped explicitly below (07-C fresh review of fixes, m-2: functions only before).
  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_depend d
      CROSS JOIN LATERAL pg_catalog.pg_identify_object(d.classid, d.objid, d.objsubid) o
     WHERE d.deptype IN ('n', 'a')
       AND (d.refclassid, d.refobjid) IN (
             SELECT 'pg_catalog.pg_proc'::regclass, oid FROM pg_catalog.pg_proc WHERE pronamespace = 'teka_superadmin'::regnamespace
             UNION ALL SELECT 'pg_catalog.pg_class'::regclass, oid FROM pg_catalog.pg_class WHERE relnamespace = 'teka_superadmin'::regnamespace
             UNION ALL SELECT 'pg_catalog.pg_type'::regclass, oid FROM pg_catalog.pg_type WHERE typnamespace = 'teka_superadmin'::regnamespace)
       -- pg_identify_object gives no schema for triggers, policies, rules, defaults and constraints: their table's
       -- schema decides. Anything unresolved counts as outside (refused: fail-closed).
       AND coalesce(o.schema, (
             SELECT n.nspname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
              WHERE c.oid = CASE d.classid
                WHEN 'pg_catalog.pg_trigger'::regclass THEN (SELECT tgrelid FROM pg_catalog.pg_trigger WHERE oid = d.objid)
                WHEN 'pg_catalog.pg_policy'::regclass THEN (SELECT polrelid FROM pg_catalog.pg_policy WHERE oid = d.objid)
                WHEN 'pg_catalog.pg_rewrite'::regclass THEN (SELECT ev_class FROM pg_catalog.pg_rewrite WHERE oid = d.objid)
                WHEN 'pg_catalog.pg_attrdef'::regclass THEN (SELECT adrelid FROM pg_catalog.pg_attrdef WHERE oid = d.objid)
                WHEN 'pg_catalog.pg_constraint'::regclass THEN (SELECT conrelid FROM pg_catalog.pg_constraint WHERE oid = d.objid)
              END), '') <> 'teka_superadmin'
       AND NOT (d.classid = 'pg_catalog.pg_policy'::regclass AND o.identity = 'child_grade_enrollment_superadmin_aggregate on teka_v2.child_grade_enrollment')) THEN
    RAISE EXCEPTION 'refused: an object outside teka_superadmin depends on it';
  END IF;
END
$$;
DROP POLICY child_grade_enrollment_superadmin_aggregate ON teka_v2.child_grade_enrollment;
DROP SCHEMA teka_superadmin CASCADE;
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797400000000;
COMMIT;
