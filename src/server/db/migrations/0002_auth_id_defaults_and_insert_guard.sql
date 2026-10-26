-- Phase 3A reviewed migration 0002.
-- (a) Better Auth with advanced.database.generateId = "uuid" lets PostgreSQL generate the
--     ids of its tables (verified on 1.7.13: the adapter inserts "id" as DEFAULT).
-- (b) Drizzle names every column in INSERT statements (unset ones as DEFAULT), so the
--     column-level INSERT grant of 0001 on auth_user cannot work. It is replaced by a
--     table-level INSERT grant plus a trigger that REJECTS any insert by the runtime role
--     that does not keep the protected Teka columns at their defaults. The runtime still
--     cannot UPDATE those columns (column-level UPDATE grant of 0001 unchanged).
ALTER TABLE "auth_account" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();--> statement-breakpoint
ALTER TABLE "auth_rate_limit" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();--> statement-breakpoint
ALTER TABLE "auth_session" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();--> statement-breakpoint
ALTER TABLE "auth_user" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();--> statement-breakpoint
ALTER TABLE "auth_verification" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();--> statement-breakpoint
CREATE FUNCTION teka_auth_user_runtime_insert_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF current_user = 'teka_app' THEN
    IF NEW.status <> 'active' OR NEW.registration_origin <> 'public_signup'
       OR NEW.version <> 1 OR NEW.status_changed_at IS NOT NULL OR NEW.email_verified THEN
      RAISE EXCEPTION 'the runtime role cannot set protected account columns'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_user_runtime_insert_guard
  BEFORE INSERT ON auth_user
  FOR EACH ROW EXECUTE FUNCTION teka_auth_user_runtime_insert_guard();
--> statement-breakpoint
REVOKE ALL ON FUNCTION teka_auth_user_runtime_insert_guard() FROM PUBLIC;
--> statement-breakpoint
REVOKE INSERT ON auth_user FROM teka_app;
--> statement-breakpoint
GRANT INSERT ON auth_user TO teka_app;
