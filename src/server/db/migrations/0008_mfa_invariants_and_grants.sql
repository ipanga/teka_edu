-- Phase 3B.3 reviewed migration 0008 (hand-written): account security and staff MFA
-- invariants, the monotonic security epoch, session assurance stamping, the Superadmin
-- qualification backstop, the replaced request-context function and least-privilege
-- grants. Applied by scripts/db/migrate.ts as teka_migrator inside the single migrator
-- transaction (together with 0007: all statements commit together or not at all).
-- Additive: migrations 0000-0007 are unchanged. Design: docs/phase3b/BETTER_AUTH_2FA_REVIEW.md
-- §§5-7 and its as-built subsection (refinements R1-R4 of codex-batch3-source-final-review).
--
-- Trigger functions are SECURITY INVOKER with a pinned search_path and schema-qualified
-- objects: they run with the privileges of the writer (runtime role, migrator/operator),
-- so the runtime grants below are exactly what its own writes and their triggers need
-- (R1: INSERT on auth_security_state for the registration trigger, no DELETE). Only
-- public.teka_ctx_user() is SECURITY DEFINER (owner teka_authz, read-only, as in 0004).
-- Time-sensitive values use statement_timestamp() (R2): a statement that waited on a row
-- lock never judges or stamps with the transaction start time.

-- 0. Preconditions: fail the whole migration if the role model is not as reviewed. ----
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'teka_authz' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
      AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit
  ) THEN
    RAISE EXCEPTION 'role teka_authz is missing or has unexpected attributes (run npm run db:bootstrap)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'migrations must run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.pg_has_role('teka_app', 'teka_authz', 'MEMBER') OR pg_catalog.pg_has_role('teka_app', 'teka_migrator', 'MEMBER') THEN
    RAISE EXCEPTION 'teka_app must not be a member of teka_authz or teka_migrator';
  END IF;
END
$$;
--> statement-breakpoint

-- 1. Back-fill (before any trigger below exists) ----------------------------------------
-- One security state per existing adult (version 1, epoch 1).
INSERT INTO public.auth_security_state (user_id) SELECT u.id FROM public.auth_user u ON CONFLICT (user_id) DO NOTHING;
--> statement-breakpoint
-- Existing sessions were opened by password sign-in under the Phase 3A/3B.2 rules (staff
-- were refused a session): parent sessions, authenticated at their creation, current
-- credential version and epoch. They stay valid after the upgrade.
UPDATE public.auth_session s SET
  teka_assurance = 'password',
  teka_lifetime = 'parent_sliding',
  teka_authenticated_at = s.created_at,
  teka_last_activity_at = GREATEST(s.created_at, s.updated_at),
  teka_credential_version = 1,
  teka_proof_security_epoch = 1;
--> statement-breakpoint
-- The temporary defaults of 0007 are dropped: from now on only the session hook supplies
-- these values, in the same INSERT that creates the session.
ALTER TABLE public.auth_session ALTER COLUMN teka_assurance DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE public.auth_session ALTER COLUMN teka_lifetime DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE public.auth_session ALTER COLUMN teka_authenticated_at DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE public.auth_session ALTER COLUMN teka_last_activity_at DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE public.auth_session ALTER COLUMN teka_credential_version DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE public.auth_session ALTER COLUMN teka_proof_security_epoch DROP DEFAULT;
--> statement-breakpoint

-- 2. Row CHECKs ---------------------------------------------------------------------------
-- Display name: 1-40 code points, no leading/trailing space, no control or line separator.
ALTER TABLE public.auth_user ADD CONSTRAINT auth_user_display_name_check CHECK (
  display_name IS NULL OR (
    char_length(display_name) BETWEEN 1 AND 40 AND btrim(display_name) = display_name
    AND display_name !~ '[\x01-\x1f\x7f-\x9f\u2028\u2029]'));
--> statement-breakpoint
ALTER TABLE public.auth_session ADD CONSTRAINT auth_session_teka_epoch_positive CHECK (teka_credential_version >= 1 AND teka_proof_security_epoch >= 1);
--> statement-breakpoint

-- 3. Security state: creation, monotonic guard ------------------------------------------
-- Created with every adult (registration by the runtime role, provisioning, fixtures).
CREATE FUNCTION public.teka_security_state_create() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO public.auth_security_state (user_id) VALUES (NEW.id);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_user_security_state_create
  AFTER INSERT ON public.auth_user
  FOR EACH ROW EXECUTE FUNCTION public.teka_security_state_create();
--> statement-breakpoint
-- Each value only stays or grows by exactly one per statement, never decreases: nobody
-- (runtime, operator, migrator) can revive an earlier version or epoch. A credential
-- change is always also a security event (version +1 => epoch +1).
CREATE FUNCTION public.teka_security_state_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.credential_version <> 1 OR NEW.security_epoch <> 1 THEN
      RAISE EXCEPTION 'a security state starts at version 1, epoch 1' USING ERRCODE = '23514';
    END IF;
    NEW.changed_at := pg_catalog.statement_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'auth_security_state.user_id is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.credential_version NOT IN (OLD.credential_version, OLD.credential_version + 1)
     OR NEW.security_epoch NOT IN (OLD.security_epoch, OLD.security_epoch + 1) THEN
    RAISE EXCEPTION 'credential version and security epoch only grow by one' USING ERRCODE = '23514';
  END IF;
  IF NEW.credential_version = OLD.credential_version + 1 AND NEW.security_epoch <> OLD.security_epoch + 1 THEN
    RAISE EXCEPTION 'a credential change is a security event' USING ERRCODE = '23514';
  END IF;
  NEW.changed_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_security_state_guard
  BEFORE INSERT OR UPDATE ON public.auth_security_state
  FOR EACH ROW EXECUTE FUNCTION public.teka_security_state_guard();
--> statement-breakpoint
-- No DELETE privilege for the runtime (section 10); the row goes only with its adult
-- (ON DELETE CASCADE). TRUNCATE is refused for everyone.
CREATE TRIGGER auth_security_state_no_truncate
  BEFORE TRUNCATE ON public.auth_security_state
  FOR EACH STATEMENT EXECUTE FUNCTION public.teka_reject_mutation();
--> statement-breakpoint

-- 4. Security-epoch bumps (AFTER ROW, in the writer's own transaction) --------------------
-- Password: credential_version +1 and security_epoch +1; sessions of an older credential
-- version are deleted (the library also deletes them on reset/change).
CREATE FUNCTION public.teka_bump_on_credential() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cv bigint;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.password IS NOT DISTINCT FROM OLD.password THEN
    RETURN NULL;
  END IF;
  UPDATE public.auth_security_state
    SET credential_version = credential_version + 1, security_epoch = security_epoch + 1
    WHERE user_id = NEW.user_id
    RETURNING credential_version INTO cv;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'missing security state' USING ERRCODE = '23514';
  END IF;
  DELETE FROM public.auth_session WHERE user_id = NEW.user_id AND teka_credential_version < cv;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_account_security_epoch
  AFTER INSERT OR UPDATE OF password ON public.auth_account
  FOR EACH ROW EXECUTE FUNCTION public.teka_bump_on_credential();
--> statement-breakpoint
-- Status, e-mail verification, staff grants, verified factor (insert, secret replacement,
-- deletion): security_epoch +1 and EVERY session of the adult deleted (a session never
-- regains a scope after a flip-back such as reactivation or a regrant).
CREATE FUNCTION public.teka_bump_on_security_event() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  uid uuid;
BEGIN
  IF TG_TABLE_NAME = 'auth_user' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.email_verified IS NOT DISTINCT FROM OLD.email_verified THEN
      RETURN NULL;
    END IF;
    uid := NEW.id;
  ELSIF TG_TABLE_NAME = 'staff_role_grant' THEN
    IF TG_OP = 'UPDATE' AND NEW.revoked_at IS NOT DISTINCT FROM OLD.revoked_at THEN
      RETURN NULL;
    END IF;
    uid := NEW.user_id;
  ELSIF TG_TABLE_NAME = 'auth_two_factor' THEN
    IF TG_OP = 'UPDATE' AND NEW.secret IS NOT DISTINCT FROM OLD.secret THEN
      RETURN NULL;
    END IF;
    uid := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  ELSE
    RAISE EXCEPTION 'unexpected table %', TG_TABLE_NAME;
  END IF;
  UPDATE public.auth_security_state SET security_epoch = security_epoch + 1 WHERE user_id = uid;
  IF NOT FOUND AND EXISTS (SELECT 1 FROM public.auth_user u WHERE u.id = uid) THEN
    RAISE EXCEPTION 'missing security state' USING ERRCODE = '23514';
  END IF;
  DELETE FROM public.auth_session WHERE user_id = uid;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_user_security_epoch
  AFTER UPDATE OF status, email_verified ON public.auth_user
  FOR EACH ROW EXECUTE FUNCTION public.teka_bump_on_security_event();
--> statement-breakpoint
CREATE TRIGGER staff_role_grant_security_epoch
  AFTER INSERT OR UPDATE OF revoked_at ON public.staff_role_grant
  FOR EACH ROW EXECUTE FUNCTION public.teka_bump_on_security_event();
--> statement-breakpoint
-- Deliberately NOT on backup_codes (B3-OWN-TRANSITION-EPOCH): consuming one recovery code
-- never bumps; a regeneration bumps explicitly in its own locked transaction.
CREATE TRIGGER auth_two_factor_security_epoch
  AFTER INSERT OR DELETE OR UPDATE OF secret ON public.auth_two_factor
  FOR EACH ROW EXECUTE FUNCTION public.teka_bump_on_security_event();
--> statement-breakpoint

-- 5. Sessions: stamp/compare on insert, clamp/immutability on update --------------------
-- The issuance proof must carry the CURRENT epoch (read FOR SHARE: a concurrent bump
-- waits for this transaction or makes it refuse); the credential version is stamped from
-- the state, never taken from the caller. TK001 aborts the inserting transaction.
CREATE FUNCTION public.teka_session_insert_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cv bigint;
  ep bigint;
BEGIN
  SELECT st.credential_version, st.security_epoch INTO cv, ep
    FROM public.auth_security_state st WHERE st.user_id = NEW.user_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'session refused: no security state' USING ERRCODE = 'TK001';
  END IF;
  IF NEW.teka_proof_security_epoch IS DISTINCT FROM ep THEN
    RAISE EXCEPTION 'session refused: stale security proof' USING ERRCODE = 'TK001';
  END IF;
  IF NEW.teka_authenticated_at IS NULL OR NEW.teka_authenticated_at > pg_catalog.statement_timestamp() THEN
    RAISE EXCEPTION 'session refused: authentication time in the future' USING ERRCODE = 'TK001';
  END IF;
  NEW.teka_credential_version := cv;
  NEW.teka_last_activity_at := pg_catalog.statement_timestamp();
  IF NEW.teka_lifetime = 'staff_absolute' THEN
    NEW.expires_at := LEAST(NEW.expires_at, NEW.teka_authenticated_at + interval '8 hours');
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_session_insert_guard
  BEFORE INSERT ON public.auth_session
  FOR EACH ROW EXECUTE FUNCTION public.teka_session_insert_guard();
--> statement-breakpoint
-- Library refresh and the staff idle touch are the only updates: assurance, lifetime,
-- authentication time and versions are immutable; the activity time only moves forward;
-- a staff session never ends later than authentication + 8 h.
CREATE FUNCTION public.teka_session_update_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.token IS DISTINCT FROM OLD.token
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.teka_assurance IS DISTINCT FROM OLD.teka_assurance OR NEW.teka_lifetime IS DISTINCT FROM OLD.teka_lifetime
     OR NEW.teka_authenticated_at IS DISTINCT FROM OLD.teka_authenticated_at
     OR NEW.teka_credential_version IS DISTINCT FROM OLD.teka_credential_version
     OR NEW.teka_proof_security_epoch IS DISTINCT FROM OLD.teka_proof_security_epoch THEN
    RAISE EXCEPTION 'session identity and assurance are immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.teka_last_activity_at < OLD.teka_last_activity_at THEN
    NEW.teka_last_activity_at := OLD.teka_last_activity_at;
  END IF;
  IF NEW.teka_lifetime = 'staff_absolute' THEN
    NEW.expires_at := LEAST(NEW.expires_at, OLD.teka_authenticated_at + interval '8 hours');
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_session_update_guard
  BEFORE UPDATE ON public.auth_session
  FOR EACH ROW EXECUTE FUNCTION public.teka_session_update_guard();
--> statement-breakpoint

-- 6. Proof tables: database-set times, single consumption, immutability ------------------
CREATE FUNCTION public.teka_mfa_challenge_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.attempts <> 0 OR NEW.consumed_at IS NOT NULL THEN
      RAISE EXCEPTION 'a challenge is created unused' USING ERRCODE = '23514';
    END IF;
    NEW.created_at := pg_catalog.statement_timestamp();
    NEW.expires_at := NEW.created_at + CASE WHEN NEW.purpose = 'sign_in' THEN interval '10 minutes' ELSE interval '15 minutes' END;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.purpose IS DISTINCT FROM OLD.purpose
     OR NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.security_epoch IS DISTINCT FROM OLD.security_epoch
     OR NEW.operator_authorization_id IS DISTINCT FROM OLD.operator_authorization_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'challenge keys, purpose, binding and expiry are immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.consumed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a consumed challenge is final' USING ERRCODE = '23514';
  END IF;
  IF NEW.attempts NOT IN (OLD.attempts, OLD.attempts + 1) THEN
    RAISE EXCEPTION 'challenge attempts only grow by one' USING ERRCODE = '23514';
  END IF;
  IF NEW.consumed_at IS NOT NULL THEN
    NEW.consumed_at := pg_catalog.statement_timestamp();
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_mfa_challenge_guard
  BEFORE INSERT OR UPDATE ON public.auth_mfa_challenge
  FOR EACH ROW EXECUTE FUNCTION public.teka_mfa_challenge_guard();
--> statement-breakpoint
CREATE FUNCTION public.teka_mfa_pending_factor_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.starts <> 1 OR NEW.last_totp_counter IS NOT NULL THEN
      RAISE EXCEPTION 'pending factor material starts fresh' USING ERRCODE = '23514';
    END IF;
    NEW.created_at := pg_catalog.statement_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.challenge_id IS DISTINCT FROM OLD.challenge_id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'pending factor keys are immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.secret_ciphertext IS DISTINCT FROM OLD.secret_ciphertext THEN
    IF NEW.starts <> OLD.starts + 1 OR NEW.last_totp_counter IS NOT NULL THEN
      RAISE EXCEPTION 'a restarted enrolment counts one start and resets its counter' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.starts <> OLD.starts OR (OLD.last_totp_counter IS NOT NULL AND (NEW.last_totp_counter IS NULL OR NEW.last_totp_counter <= OLD.last_totp_counter)) THEN
    RAISE EXCEPTION 'pending factor counter only moves forward' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_mfa_pending_factor_guard
  BEFORE INSERT OR UPDATE ON public.auth_mfa_pending_factor
  FOR EACH ROW EXECUTE FUNCTION public.teka_mfa_pending_factor_guard();
--> statement-breakpoint
CREATE FUNCTION public.teka_session_permit_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  NEW.created_at := pg_catalog.statement_timestamp();
  NEW.expires_at := NEW.created_at + interval '60 seconds';
  IF NEW.authenticated_at > NEW.created_at THEN
    RAISE EXCEPTION 'a permit cannot carry a future authentication time' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_session_permit_guard
  BEFORE INSERT ON public.auth_session_permit
  FOR EACH ROW EXECUTE FUNCTION public.teka_session_permit_guard();
--> statement-breakpoint
CREATE TRIGGER auth_session_permit_immutable
  BEFORE UPDATE ON public.auth_session_permit
  FOR EACH ROW EXECUTE FUNCTION public.teka_reject_mutation();
--> statement-breakpoint
CREATE FUNCTION public.teka_step_up_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.consumed_at IS NOT NULL THEN
      RAISE EXCEPTION 'a step-up proof is created unused' USING ERRCODE = '23514';
    END IF;
    NEW.verified_at := pg_catalog.statement_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.session_id IS DISTINCT FROM OLD.session_id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.method IS DISTINCT FROM OLD.method OR NEW.security_epoch IS DISTINCT FROM OLD.security_epoch
     OR NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
    RAISE EXCEPTION 'a step-up proof is immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.consumed_at IS NOT NULL OR NEW.consumed_at IS NULL THEN
    RAISE EXCEPTION 'a step-up proof is consumed once' USING ERRCODE = '23514';
  END IF;
  NEW.consumed_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_step_up_guard
  BEFORE INSERT OR UPDATE ON public.auth_step_up
  FOR EACH ROW EXECUTE FUNCTION public.teka_step_up_guard();
--> statement-breakpoint
CREATE FUNCTION public.teka_operator_authorization_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.consumed_at IS NOT NULL THEN
      RAISE EXCEPTION 'an authorisation is created unused' USING ERRCODE = '23514';
    END IF;
    NEW.created_at := pg_catalog.statement_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.security_epoch IS DISTINCT FROM OLD.security_epoch OR NEW.operator_label IS DISTINCT FROM OLD.operator_label
     OR NEW.reason IS DISTINCT FROM OLD.reason OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'an operator authorisation is immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.consumed_at IS NOT NULL OR NEW.consumed_at IS NULL THEN
    RAISE EXCEPTION 'an operator authorisation is consumed once' USING ERRCODE = '23514';
  END IF;
  NEW.consumed_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_mfa_operator_authorization_guard
  BEFORE INSERT OR UPDATE ON public.auth_mfa_operator_authorization
  FOR EACH ROW EXECUTE FUNCTION public.teka_operator_authorization_guard();
--> statement-breakpoint
CREATE FUNCTION public.teka_mfa_state_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'auth_mfa_state.user_id is immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD.last_totp_counter IS NOT NULL AND (NEW.last_totp_counter IS NULL OR NEW.last_totp_counter < OLD.last_totp_counter) THEN
      RAISE EXCEPTION 'the TOTP replay counter never moves back' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.updated_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_mfa_state_guard
  BEFORE INSERT OR UPDATE ON public.auth_mfa_state
  FOR EACH ROW EXECUTE FUNCTION public.teka_mfa_state_guard();
--> statement-breakpoint
-- The verified factor: identity immutable (verified stays true by CHECK).
CREATE FUNCTION public.teka_two_factor_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'auth_two_factor keys are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_two_factor_guard
  BEFORE UPDATE ON public.auth_two_factor
  FOR EACH ROW EXECUTE FUNCTION public.teka_two_factor_guard();
--> statement-breakpoint
-- Profile version: +1 per change, never back (the 3A `version` column stays runtime-protected).
CREATE FUNCTION public.teka_auth_user_profile_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.profile_version NOT IN (OLD.profile_version, OLD.profile_version + 1) THEN
    RAISE EXCEPTION 'the profile version advances by exactly one' USING ERRCODE = '23514';
  END IF;
  IF NEW.display_name IS DISTINCT FROM OLD.display_name AND NEW.profile_version <> OLD.profile_version + 1 THEN
    RAISE EXCEPTION 'a profile change increments the profile version' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auth_user_profile_guard
  BEFORE UPDATE ON public.auth_user
  FOR EACH ROW EXECUTE FUNCTION public.teka_auth_user_profile_guard();
--> statement-breakpoint

-- 7. two_factor_enabled <=> a verified factor exists (checked at commit) ---------------
CREATE FUNCTION public.teka_two_factor_enabled_consistent() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  uid uuid;
  enabled boolean;
BEGIN
  IF TG_TABLE_NAME = 'auth_user' THEN
    uid := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    uid := OLD.user_id;
  ELSE
    uid := NEW.user_id;
  END IF;
  SELECT u.two_factor_enabled INTO enabled FROM public.auth_user u WHERE u.id = uid;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF enabled IS DISTINCT FROM EXISTS (SELECT 1 FROM public.auth_two_factor f WHERE f.user_id = uid AND f.verified) THEN
    RAISE EXCEPTION 'two_factor_enabled must equal the presence of a verified factor'
      USING ERRCODE = '23514', CONSTRAINT = 'auth_user_two_factor_enabled_consistent';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER auth_user_two_factor_enabled_consistent
  AFTER INSERT OR UPDATE OF two_factor_enabled ON public.auth_user
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.teka_two_factor_enabled_consistent();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER auth_two_factor_enabled_consistent
  AFTER INSERT OR UPDATE OR DELETE ON public.auth_two_factor
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.teka_two_factor_enabled_consistent();
--> statement-breakpoint

-- 8. Superadmin qualification backstop (R3: early guard, recount under staff_guard) ------
-- Qualified Superadmin <=> unrevoked superadmin grant AND active AND e-mail verified AND a
-- verified factor. A BEFORE ROW trigger on EVERY change that can remove one of these
-- conditions (grant revocation/deletion, status or verification change, adult deletion,
-- factor deletion or re-keying) evaluates, at the time of that row change and with the
-- transaction's own earlier changes visible, whether the adult is qualified RIGHT NOW. A
-- transaction removing two conditions (or two adults) is therefore caught at its FIRST
-- removal, not reconstructed from the final state. Then:
--   * the runtime role never removes a qualification: 42501;
--   * any other writer (operator/migrator) locks staff_guard (L1; a no-op for operator
--     commands that already hold it) and recounts the OTHER qualified Superadmins with a
--     fresh READ COMMITTED snapshot taken after the lock wait; zero -> last_superadmin.
CREATE FUNCTION public.teka_qualified_superadmin_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT u.id FROM public.auth_user u
  WHERE u.status = 'active' AND u.email_verified
    AND EXISTS (SELECT 1 FROM public.staff_role_grant g WHERE g.user_id = u.id AND g.role = 'superadmin' AND g.revoked_at IS NULL)
    AND EXISTS (SELECT 1 FROM public.auth_two_factor f WHERE f.user_id = u.id AND f.verified);
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_superadmin_qualification_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  uid uuid;
  removing boolean;
  others integer;
BEGIN
  IF TG_TABLE_NAME = 'staff_role_grant' THEN
    uid := OLD.user_id;
    removing := OLD.role = 'superadmin' AND OLD.revoked_at IS NULL
      AND (TG_OP = 'DELETE' OR NEW.revoked_at IS NOT NULL OR NEW.role IS DISTINCT FROM OLD.role OR NEW.user_id IS DISTINCT FROM OLD.user_id);
  ELSIF TG_TABLE_NAME = 'auth_user' THEN
    uid := OLD.id;
    removing := TG_OP = 'DELETE'
      OR (OLD.status = 'active' AND NEW.status IS DISTINCT FROM 'active')
      OR (OLD.email_verified AND NEW.email_verified IS NOT TRUE)
      OR NEW.id IS DISTINCT FROM OLD.id;
  ELSIF TG_TABLE_NAME = 'auth_two_factor' THEN
    uid := OLD.user_id;
    removing := TG_OP = 'DELETE' OR NEW.verified IS NOT TRUE OR NEW.user_id IS DISTINCT FROM OLD.user_id;
  ELSE
    RAISE EXCEPTION 'unexpected table %', TG_TABLE_NAME;
  END IF;
  IF removing AND EXISTS (
       SELECT 1 FROM public.auth_user u
       WHERE u.id = uid AND u.status = 'active' AND u.email_verified
         AND EXISTS (SELECT 1 FROM public.staff_role_grant g WHERE g.user_id = u.id AND g.role = 'superadmin' AND g.revoked_at IS NULL)
         AND EXISTS (SELECT 1 FROM public.auth_two_factor f WHERE f.user_id = u.id AND f.verified)) THEN
    IF current_user = 'teka_app' THEN
      RAISE EXCEPTION 'the runtime role never removes a Superadmin qualification' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.staff_guard WHERE id = 1 FOR UPDATE;
    SELECT count(*) INTO others FROM public.auth_user u
    WHERE u.id <> uid AND u.status = 'active' AND u.email_verified
      AND EXISTS (SELECT 1 FROM public.staff_role_grant g WHERE g.user_id = u.id AND g.role = 'superadmin' AND g.revoked_at IS NULL)
      AND EXISTS (SELECT 1 FROM public.auth_two_factor f WHERE f.user_id = u.id AND f.verified);
    IF others = 0 THEN
      RAISE EXCEPTION 'the last qualified Superadmin cannot lose the qualification'
        USING ERRCODE = '23514', CONSTRAINT = 'last_superadmin';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER staff_role_grant_qualification_guard
  BEFORE UPDATE OR DELETE ON public.staff_role_grant
  FOR EACH ROW EXECUTE FUNCTION public.teka_superadmin_qualification_guard();
--> statement-breakpoint
CREATE TRIGGER auth_user_qualification_guard
  BEFORE UPDATE OR DELETE ON public.auth_user
  FOR EACH ROW EXECUTE FUNCTION public.teka_superadmin_qualification_guard();
--> statement-breakpoint
CREATE TRIGGER auth_two_factor_qualification_guard
  BEFORE UPDATE OR DELETE ON public.auth_two_factor
  FOR EACH ROW EXECUTE FUNCTION public.teka_superadmin_qualification_guard();
--> statement-breakpoint
CREATE TRIGGER auth_two_factor_no_truncate
  BEFORE TRUNCATE ON public.auth_two_factor
  FOR EACH STATEMENT EXECUTE FUNCTION public.teka_reject_mutation();
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.teka_security_state_create(), public.teka_security_state_guard(), public.teka_bump_on_credential(),
  public.teka_bump_on_security_event(), public.teka_session_insert_guard(), public.teka_session_update_guard(),
  public.teka_mfa_challenge_guard(), public.teka_mfa_pending_factor_guard(), public.teka_session_permit_guard(),
  public.teka_step_up_guard(), public.teka_operator_authorization_guard(), public.teka_mfa_state_guard(),
  public.teka_two_factor_guard(), public.teka_auth_user_profile_guard(), public.teka_two_factor_enabled_consistent(),
  public.teka_qualified_superadmin_ids(), public.teka_superadmin_qualification_guard() FROM PUBLIC;
--> statement-breakpoint

-- 9. Validated request context, now assurance-aware (replaces the 0004 body; the 0004
-- file is unchanged). In addition to the 0004 checks (a-e), at the calling statement:
--   f. the session was issued for the CURRENT credential version (a password change or
--      reset invalidates every older session even before the trigger deleted it);
--   g. an adult with a staff grant or a verified factor needs a password_totp session;
--   h. an adult with a staff grant also needs a verified factor and a staff_absolute
--      session within 8 h of its authentication and 30 min of its last activity.
-- Staff grant holders now get a context (their own households only: a staff role gives no
-- household membership); staff functions themselves stay unavailable in the application.
-- Replaced as its owner teka_authz (temporary schema CREATE, revoked in section 11).
GRANT USAGE, CREATE ON SCHEMA public TO teka_authz;
--> statement-breakpoint
GRANT SELECT (teka_assurance, teka_lifetime, teka_authenticated_at, teka_last_activity_at, teka_credential_version) ON public.auth_session TO teka_authz;
--> statement-breakpoint
GRANT SELECT (user_id, credential_version) ON public.auth_security_state TO teka_authz;
--> statement-breakpoint
GRANT SELECT (user_id, verified) ON public.auth_two_factor TO teka_authz;
--> statement-breakpoint
SET LOCAL ROLE teka_authz;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.teka_ctx_user() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  sid text := pg_catalog.current_setting('teka.session_id', true);
  uid text := pg_catalog.current_setting('teka.user_id', true);
  xid text := pg_catalog.current_setting('teka.ctx_xact', true);
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  cur text := pg_catalog.pg_current_xact_id_if_assigned()::text;
  s_assurance text;
  s_lifetime text;
  s_authenticated timestamptz;
  s_activity timestamptz;
  s_version bigint;
  has_grant boolean;
  has_factor boolean;
BEGIN
  IF sid IS NULL OR uid IS NULL OR xid IS NULL OR cur IS NULL THEN
    RETURN NULL;
  END IF;
  IF sid !~ uuid_re OR uid !~ uuid_re OR xid !~ '^[0-9]{1,20}$' OR xid <> cur THEN
    RETURN NULL;
  END IF;
  SELECT s.teka_assurance, s.teka_lifetime, s.teka_authenticated_at, s.teka_last_activity_at, s.teka_credential_version
    INTO s_assurance, s_lifetime, s_authenticated, s_activity, s_version
    FROM public.auth_session s
    WHERE s.id = sid::uuid AND s.user_id = uid::uuid AND s.expires_at > pg_catalog.statement_timestamp();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auth_user u WHERE u.id = uid::uuid AND u.status = 'active' AND u.email_verified) THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auth_security_state st WHERE st.user_id = uid::uuid AND st.credential_version = s_version) THEN
    RETURN NULL;
  END IF;
  has_grant := EXISTS (SELECT 1 FROM public.staff_role_grant g WHERE g.user_id = uid::uuid AND g.revoked_at IS NULL);
  has_factor := EXISTS (SELECT 1 FROM public.auth_two_factor f WHERE f.user_id = uid::uuid AND f.verified);
  IF (has_grant OR has_factor) AND s_assurance IS DISTINCT FROM 'password_totp' THEN
    RETURN NULL;
  END IF;
  IF has_grant AND NOT (
       has_factor AND s_lifetime = 'staff_absolute'
       AND pg_catalog.statement_timestamp() < s_authenticated + interval '8 hours'
       AND pg_catalog.statement_timestamp() - s_activity <= interval '30 minutes') THEN
    RETURN NULL;
  END IF;
  RETURN uid::uuid;
END;
$$;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint

-- 10. Least-privilege runtime grants (never TRUNCATE, REFERENCES or TRIGGER) -----------
-- Identity: the profile name and its version; the plugin's enabled flag (kept equal to a
-- verified factor by section 7). status, verification-by-runtime rules and `version` stay
-- as in 0001.
GRANT UPDATE (two_factor_enabled, display_name, profile_version) ON public.auth_user TO teka_app;
--> statement-breakpoint
-- The verified factor: insert (enrolment) and re-key/codes (replacement, recovery-code
-- consumption and regeneration). No DELETE: the runtime cannot remove a factor.
GRANT SELECT, INSERT ON public.auth_two_factor TO teka_app;
--> statement-breakpoint
GRANT UPDATE (secret, backup_codes, failed_verification_count, locked_until) ON public.auth_two_factor TO teka_app;
--> statement-breakpoint
-- R1: INSERT is needed by the registration trigger (section 3) running as the runtime
-- role; the guard only accepts (1, 1). UPDATE can only invalidate (grow by one). No DELETE.
GRANT SELECT, INSERT ON public.auth_security_state TO teka_app;
--> statement-breakpoint
GRANT UPDATE (credential_version, security_epoch, changed_at) ON public.auth_security_state TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.auth_mfa_state TO teka_app;
--> statement-breakpoint
GRANT UPDATE (last_totp_counter, failed_count, locked_until, updated_at) ON public.auth_mfa_state TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.auth_mfa_challenge TO teka_app;
--> statement-breakpoint
GRANT UPDATE (attempts, consumed_at) ON public.auth_mfa_challenge TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.auth_mfa_pending_factor TO teka_app;
--> statement-breakpoint
GRANT UPDATE (secret_ciphertext, last_totp_counter, starts) ON public.auth_mfa_pending_factor TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.auth_session_permit TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.auth_step_up TO teka_app;
--> statement-breakpoint
GRANT UPDATE (consumed_at) ON public.auth_step_up TO teka_app;
--> statement-breakpoint
-- Operator authorisations are created by the operator command only (migrator connection).
GRANT SELECT ON public.auth_mfa_operator_authorization TO teka_app;
--> statement-breakpoint
GRANT UPDATE (consumed_at) ON public.auth_mfa_operator_authorization TO teka_app;
--> statement-breakpoint

-- 11. Close the temporary schema privilege and self-check. -------------------------------
REVOKE CREATE ON SCHEMA public FROM teka_authz;
--> statement-breakpoint
DO $$
DECLARE
  bad int;
BEGIN
  SELECT count(*) INTO bad
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND (pg_catalog.pg_get_userbyid(p.proowner) <> 'teka_authz'
         OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
         OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE'));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER inventory check failed (% function(s))', bad;
  END IF;
  IF pg_catalog.has_schema_privilege('teka_authz', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'teka_authz must not keep CREATE on schema public';
  END IF;
  IF pg_catalog.has_table_privilege('teka_app', 'public.auth_two_factor', 'DELETE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.auth_security_state', 'DELETE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.auth_mfa_operator_authorization', 'INSERT')
     OR pg_catalog.has_table_privilege('teka_app', 'public.staff_role_grant', 'INSERT')
     OR pg_catalog.has_table_privilege('teka_app', 'public.staff_role_grant', 'UPDATE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.staff_guard', 'SELECT')
     OR pg_catalog.has_table_privilege('teka_app', 'public.staff_guard', 'UPDATE') THEN
    RAISE EXCEPTION 'unexpected runtime privilege on the MFA / staff tables';
  END IF;
  IF pg_catalog.has_column_privilege('teka_authz', 'public.auth_two_factor', 'secret', 'SELECT')
     OR pg_catalog.has_column_privilege('teka_authz', 'public.auth_two_factor', 'backup_codes', 'SELECT')
     OR pg_catalog.has_column_privilege('teka_authz', 'public.auth_session', 'token', 'SELECT') THEN
    RAISE EXCEPTION 'teka_authz must never read secrets or tokens';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auth_user u WHERE NOT EXISTS (SELECT 1 FROM public.auth_security_state st WHERE st.user_id = u.id)) THEN
    RAISE EXCEPTION 'every adult needs a security state';
  END IF;
END
$$;
