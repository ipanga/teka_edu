-- Phase 3A reviewed migration: invariants, append-only rules and least-privilege grants
-- that the Drizzle schema cannot express. Applied by scripts/db/migrate.ts as the
-- migrator role (owner of every object). The runtime role "teka_app" is created by
-- scripts/db/bootstrap.ts (LOGIN, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOBYPASSRLS,
-- not a table owner). Row-level security is NOT enabled in Phase 3A (deferred,
-- see docs/phase3a/DATABASE.md); household isolation is enforced by the application.

-- 1. Schema hygiene ------------------------------------------------------------------
REVOKE ALL ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO teka_app;
--> statement-breakpoint

-- 2. auth_user: immutable identity columns -------------------------------------------
CREATE FUNCTION teka_auth_user_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'auth_user.id is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'auth_user.created_at is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.registration_origin IS DISTINCT FROM OLD.registration_origin THEN
    RAISE EXCEPTION 'auth_user.registration_origin is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_user_immutable_columns
  BEFORE UPDATE ON auth_user
  FOR EACH ROW EXECUTE FUNCTION teka_auth_user_immutable();
--> statement-breakpoint

-- 3. Household: at least one active owner at commit -----------------------------------
-- The partial unique index household_membership_one_active_owner_uq gives "at most one".
-- This deferred constraint trigger gives "at least one" for every household row that
-- still exists at commit (a purge that deletes the household row is therefore allowed).
CREATE FUNCTION teka_household_requires_owner() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  hid uuid;
BEGIN
  IF TG_TABLE_NAME = 'household' THEN
    hid := NEW.id;
  ELSIF TG_OP = 'INSERT' THEN
    hid := NEW.household_id;
  ELSE
    hid := OLD.household_id;
  END IF;
  IF EXISTS (SELECT 1 FROM household h WHERE h.id = hid)
     AND NOT EXISTS (
       SELECT 1 FROM household_membership m
       WHERE m.household_id = hid AND m.role = 'owner' AND m.status = 'active'
     ) THEN
    RAISE EXCEPTION 'household must keep exactly one active owner'
      USING ERRCODE = '23514', CONSTRAINT = 'household_requires_active_owner';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER household_requires_active_owner
  AFTER INSERT OR UPDATE ON household
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION teka_household_requires_owner();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER household_membership_keeps_owner
  AFTER UPDATE OR DELETE ON household_membership
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION teka_household_requires_owner();
--> statement-breakpoint

-- Memberships never move between households or adults.
CREATE FUNCTION teka_membership_immutable_keys() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.household_id IS DISTINCT FROM OLD.household_id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'household_membership keys are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER household_membership_immutable_keys
  BEFORE UPDATE ON household_membership
  FOR EACH ROW EXECUTE FUNCTION teka_membership_immutable_keys();
--> statement-breakpoint

-- 4. Append-only audit log -----------------------------------------------------------
CREATE FUNCTION teka_reject_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_event_append_only
  BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION teka_reject_mutation();
--> statement-breakpoint
CREATE TRIGGER audit_event_no_truncate
  BEFORE TRUNCATE ON audit_event
  FOR EACH STATEMENT EXECUTE FUNCTION teka_reject_mutation();
--> statement-breakpoint

-- 5. Staff grants: rows are never deleted; only a one-time revocation is allowed ------
CREATE FUNCTION teka_staff_grant_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'staff_role_grant rows are never deleted' USING ERRCODE = '42501';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'a revoked staff grant is final' USING ERRCODE = '23514';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.granted_at IS DISTINCT FROM OLD.granted_at OR NEW.granted_by_operator IS DISTINCT FROM OLD.granted_by_operator
     OR NEW.reason IS DISTINCT FROM OLD.reason OR NEW.activation IS DISTINCT FROM OLD.activation THEN
    RAISE EXCEPTION 'only the revocation columns of a staff grant may change' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER staff_role_grant_guard
  BEFORE UPDATE OR DELETE ON staff_role_grant
  FOR EACH ROW EXECUTE FUNCTION teka_staff_grant_guard();
--> statement-breakpoint
CREATE TRIGGER staff_role_grant_no_truncate
  BEFORE TRUNCATE ON staff_role_grant
  FOR EACH STATEMENT EXECUTE FUNCTION teka_reject_mutation();
--> statement-breakpoint

-- Singleton guard row used by every future path that can change staff qualification.
INSERT INTO staff_guard (id) VALUES (1);
--> statement-breakpoint

REVOKE ALL ON FUNCTION teka_auth_user_immutable(), teka_household_requires_owner(), teka_membership_immutable_keys(),
  teka_reject_mutation(), teka_staff_grant_guard() FROM PUBLIC;
--> statement-breakpoint

-- 6. Least-privilege grants for the runtime role -------------------------------------
-- Identity (Better Auth). Column-level INSERT/UPDATE on auth_user: the runtime can never
-- write status, status_changed_at, registration_origin or version (defaults apply).
GRANT SELECT ON auth_user TO teka_app;
--> statement-breakpoint
GRANT INSERT (id, name, email, email_verified, image, created_at, updated_at) ON auth_user TO teka_app;
--> statement-breakpoint
GRANT UPDATE (name, email, email_verified, image, updated_at) ON auth_user TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_session TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON auth_account TO teka_app;
--> statement-breakpoint
GRANT UPDATE (password, updated_at) ON auth_account TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_verification TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_rate_limit TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON auth_email_verification_use TO teka_app;
--> statement-breakpoint
-- Household zone (Phase 3A: creation and reads only).
GRANT SELECT, INSERT ON household TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON household_membership TO teka_app;
--> statement-breakpoint
-- Platform zone. Staff grants are read-only for the runtime (it can never grant a role);
-- the audit log is insert-only; staff_guard is not accessible to the runtime.
GRANT SELECT ON staff_role_grant TO teka_app;
--> statement-breakpoint
GRANT INSERT ON audit_event TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON idempotency_record TO teka_app;
