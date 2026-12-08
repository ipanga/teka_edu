-- TEKA V2 Phase 07-C forward migration 0029 (hand-written, security stream). PREPARED AND TESTED ON DISPOSABLE LOCAL
-- DATABASES ONLY. Production application needs a separate, explicit owner authorization. Design, tests and rollback:
-- docs/v2-phase07c/security/README.md; emergency down script docs/v2-phase07c/security/rollback-0029.sql.
--
-- WHAT IT ADDS OR CHANGES (nothing else changes; no table, column, constraint or table grant is added):
--   0. EXECUTE on public.teka_ctx_user() for teka_migrator (granted by its owner teka_authz): the owner of the definers
--      below must be able to call the context validator. No other grant on teka_authz's functions changes.
--   1. teka_v2_pilot.edition_resumable(uuid): NULL unless public.teka_ctx_user() names a valid request context
--      (0028 review NOTE-1). Same owner, same ACL (CREATE OR REPLACE keeps them), same answer otherwise.
--   2. Step-up for sensitive pilot editorial writes (owner order 07-C D; V1 has it since 0018): trigger
--      edition_event_step_up on teka_v2_pilot.edition_event. When the RUNTIME role inserts a 'published' or
--      'withdrawn' event (owner publication, correction publication = a publication superseding the visible
--      edition, withdrawal), the trigger CONSUMES, inside SQL, the newest valid recent-authentication proof of the
--      context session: password_totp, the adult's current security epoch, verified within the last 600 s on the
--      post-wait clock, unconsumed (single winner). No proof: the insert fails with constraint
--      teka_v2_pilot_step_up_required (the whole request rolls back; nothing is consumed). The actor must be the
--      validated context adult (public.teka_ctx_user()). Operator / migrator writers (signed release tooling,
--      labelled fixtures) are not the runtime role and are not affected. Lock order: the application locks the
--      session row and its proofs BEFORE the insert (src/server/v2/pilot/editorial.ts), and that pre-lock is what
--      keeps the order session -> proof: BEFORE ROW triggers fire in name order, so edition_event_guard (route lock,
--      pointer FOR UPDATE) runs before this trigger. A caller that skipped the pre-lock would still be refused or
--      served correctly, but in the order route -> session -> proof (deadlock risk, aborted cleanly).
--   3. Superadmin security functions (owner order 07-C B, C). SECURITY DEFINER, owner teka_migrator, pinned
--      search_path, EXECUTE for teka_app only. Each first derives the actor from the validated request context
--      (public.teka_ctx_user(): live session of THIS transaction, MFA staff session within 8 h / 30 min) and
--      requires an UNREVOKED 'superadmin' grant plus a password_totp staff session with a verified factor. Editorial
--      roles give nothing here, and nothing here gives an editorial capability. They answer one jsonb with a
--      'status' ('ok' / 'revoked' or a refusal code); refusals of an authenticated adult are recorded in audit_event
--      (outcome 'denied') and commit with the request.
--        public.teka_admin_staff_grants(include_revoked boolean)  -> the staff grants (role administration view)
--        public.teka_admin_revoke_staff_grant(grant uuid, reason text, request_id text)
--             -> step-up consumed in SQL (as above), refuses the last qualified Superadmin (also enforced by the
--                0008 qualification trigger), writes revoked_at / revoked_by_operator ('superadmin:<uuid>') /
--                revoke_reason; the 0008 epoch trigger then bumps the target's security epoch and DELETES EVERY
--                SESSION of the target (revocation takes effect at the target's very next request); audit row.
--        public.teka_admin_audit_page(before_id bigint, page_size integer, action_prefix text, outcome text,
--                                     since timestamptz, until timestamptz, request_id text)
--             -> a keyset page (newest first, <= 100 rows) of audit_event, exactly the stored columns (no join to any
--                household, child or account table); the read itself is audited ('admin.audit.read').
--      Helper public.teka_admin_actor() (owner only, no EXECUTE for anyone else).
--
-- WHAT IT KEEPS: teka_app keeps INSERT-only on audit_event and SELECT-only on staff_role_grant (no broad grant); every
-- table, column, constraint, policy and table grant of 0000-0028; the readiness marker ('0023_production_purpose').

-- 0. Preconditions ---------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'migrations must run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regprocedure('teka_v2_pilot.edition_resumable(uuid)') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_ctx_user()') IS NULL
     OR pg_catalog.to_regprocedure('teka_v2_pilot.edition_event_step_up()') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.teka_admin_actor()') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.teka_admin_staff_grants(boolean)') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.teka_admin_revoke_staff_grant(uuid,text,text)') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.teka_admin_audit_page(bigint,integer,text,text,timestamptz,timestamptz,text)') IS NOT NULL THEN
    RAISE EXCEPTION 'migration 0029 applies on top of 0028 exactly once';
  END IF;
  IF public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose' THEN
    RAISE EXCEPTION 'migration 0029 expects the 0023 readiness marker (unchanged by 0024-0028)';
  END IF;
END
$$;
--> statement-breakpoint

-- 0b. The definers below (owner teka_migrator) derive their actor from public.teka_ctx_user() (owner teka_authz,
-- EXECUTE for teka_app only since 0004). The migrator needs EXECUTE on that ONE function to call it from a definer;
-- granted by its owner. Nothing else changes for teka_authz's functions; teka_app's EXECUTE is unchanged.
SET ROLE teka_authz;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.teka_ctx_user() TO teka_migrator;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint

-- 1. edition_resumable fails closed without a request context (0028 NOTE-1) ---------------------------
CREATE OR REPLACE FUNCTION teka_v2_pilot.edition_resumable(p_edition uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN public.teka_ctx_user() IS NULL THEN NULL
    WHEN NOT teka_v2_pilot.family_open(false) THEN NULL
    WHEN p_edition IS NULL THEN false
    WHEN EXISTS (SELECT 1 FROM teka_v2_pilot.visible_edition v WHERE v.edition_id = p_edition) THEN true
    ELSE coalesce((SELECT x.kind IN ('withdrawn', 'superseded') AND x.resume_policy IS NOT DISTINCT FROM 'resume_allowed'
                     FROM teka_v2_pilot.edition_event x WHERE x.edition_id = p_edition ORDER BY x.seq DESC LIMIT 1), false)
  END
$$;
--> statement-breakpoint
COMMENT ON FUNCTION teka_v2_pilot.edition_resumable(uuid) IS 'Whether an in-progress run on this edition may continue (visible, or terminal event with resume_policy resume_allowed); the 0025 attempt guard rule. One boolean; NULL without a valid request context (0029) or while the family gate is closed (0028).';
--> statement-breakpoint

-- 2. Step-up consumed in SQL for runtime pilot publications and withdrawals ----------------------------
CREATE FUNCTION teka_v2_pilot.edition_event_step_up() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  uid uuid;
  sid uuid;
  ep bigint;
  proof uuid;
  now_ts timestamptz;
BEGIN
  -- Invoker rights on purpose: only the runtime role's inserts are web actions; operator and migrator writers
  -- (signed release tooling, labelled fixtures) keep their own controls.
  IF current_user <> 'teka_app' OR NEW.kind NOT IN ('published', 'withdrawn') THEN
    RETURN NEW;
  END IF;
  uid := public.teka_ctx_user();
  IF uid IS NULL OR uid IS DISTINCT FROM NEW.actor_user_id THEN
    RAISE EXCEPTION 'pilot editorial step-up required' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_step_up_required';
  END IF;
  -- teka_ctx_user() validated teka.session_id for THIS transaction; the cast cannot fail.
  sid := pg_catalog.current_setting('teka.session_id', true)::uuid;
  -- Lock order session -> proof (src/server/account/step-up.ts); these statements carry no clock.
  PERFORM 1 FROM public.auth_session s WHERE s.id = sid AND s.user_id = uid FOR UPDATE OF s;
  PERFORM 1 FROM public.auth_step_up p WHERE p.session_id = sid AND p.user_id = uid AND p.consumed_at IS NULL FOR UPDATE OF p;
  SELECT st.security_epoch INTO ep FROM public.auth_security_state st WHERE st.user_id = uid;
  now_ts := pg_catalog.clock_timestamp(); -- after every wait
  UPDATE public.auth_step_up SET consumed_at = now_ts
   WHERE id = (SELECT p.id FROM public.auth_step_up p
                WHERE p.session_id = sid AND p.user_id = uid AND p.consumed_at IS NULL AND p.security_epoch = ep
                  AND p.method = 'password_totp' AND p.verified_at <= now_ts AND p.verified_at >= now_ts - interval '600 seconds'
                ORDER BY p.verified_at DESC LIMIT 1)
     AND consumed_at IS NULL
  RETURNING id INTO proof;
  IF proof IS NULL THEN
    RAISE EXCEPTION 'pilot editorial step-up required' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_step_up_required';
  END IF;
  -- The consumed proof's id, for the request's own audit row (transaction-local; never an authority).
  PERFORM pg_catalog.set_config('teka.pilot_step_up_id', proof::text, true);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION teka_v2_pilot.edition_event_step_up() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER edition_event_step_up BEFORE INSERT ON teka_v2_pilot.edition_event FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.edition_event_step_up();
--> statement-breakpoint
COMMENT ON FUNCTION teka_v2_pilot.edition_event_step_up() IS 'Runtime publications and withdrawals of a pilot edition consume one fresh password_totp step-up proof of the context session in SQL (0029).';
--> statement-breakpoint

-- 3. Superadmin security functions ------------------------------------------------------------------
-- The actor of a Superadmin function: 'ok' or the refusal; never an error. Owner-only (called by the definers below).
CREATE FUNCTION public.teka_admin_actor(OUT a_status text, OUT a_user uuid, OUT a_session uuid, OUT a_epoch bigint)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  a_user := public.teka_ctx_user();
  IF a_user IS NULL THEN
    a_status := 'unauthenticated';
    RETURN;
  END IF;
  a_session := pg_catalog.current_setting('teka.session_id', true)::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.staff_role_grant g WHERE g.user_id = a_user AND g.role = 'superadmin' AND g.revoked_at IS NULL) THEN
    a_status := 'forbidden';
    RETURN;
  END IF;
  -- teka_ctx_user() already requires this of every grant holder; re-stated here so that this boundary does not depend on it.
  IF NOT EXISTS (SELECT 1 FROM public.auth_session s
                  WHERE s.id = a_session AND s.user_id = a_user AND s.teka_assurance = 'password_totp' AND s.teka_lifetime = 'staff_absolute'
                    AND s.expires_at > pg_catalog.statement_timestamp()
                    AND pg_catalog.statement_timestamp() < s.teka_authenticated_at + interval '8 hours'
                    AND pg_catalog.statement_timestamp() - s.teka_last_activity_at <= interval '30 minutes')
     OR NOT EXISTS (SELECT 1 FROM public.auth_two_factor f WHERE f.user_id = a_user AND f.verified) THEN
    a_status := 'mfa_required';
    RETURN;
  END IF;
  SELECT st.security_epoch INTO a_epoch FROM public.auth_security_state st WHERE st.user_id = a_user;
  a_status := 'ok';
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_admin_staff_grants(p_include_revoked boolean) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  rows jsonb;
BEGIN
  SELECT * INTO a FROM public.teka_admin_actor();
  IF a.a_status <> 'ok' THEN
    IF a.a_status <> 'unauthenticated' THEN
      INSERT INTO public.audit_event (actor_type, actor_user_id, action, outcome, metadata)
      VALUES ('adult', a.a_user, 'admin.staff_roles.read', 'denied', pg_catalog.jsonb_build_object('reason', a.a_status));
    END IF;
    RETURN pg_catalog.jsonb_build_object('status', a.a_status);
  END IF;
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'grantId', g.id, 'userId', g.user_id, 'email', u.email, 'role', g.role, 'grantedAt', g.granted_at,
           'grantedBy', g.granted_by_operator, 'reason', g.reason, 'revokedAt', g.revoked_at, 'revokedBy', g.revoked_by_operator,
           'revokeReason', g.revoke_reason, 'accountStatus', u.status,
           'mfaEnrolled', EXISTS (SELECT 1 FROM public.auth_two_factor f WHERE f.user_id = g.user_id AND f.verified),
           'self', g.user_id = a.a_user)
         ORDER BY g.revoked_at IS NOT NULL, g.role, u.email, g.granted_at), '[]'::jsonb)
    INTO rows
    FROM public.staff_role_grant g JOIN public.auth_user u ON u.id = g.user_id
   WHERE p_include_revoked IS TRUE OR g.revoked_at IS NULL;
  INSERT INTO public.audit_event (actor_type, actor_user_id, action, outcome, metadata)
  VALUES ('adult', a.a_user, 'admin.staff_roles.read', 'success',
          pg_catalog.jsonb_build_object('includeRevoked', p_include_revoked IS TRUE, 'rows', pg_catalog.jsonb_array_length(rows)));
  RETURN pg_catalog.jsonb_build_object('status', 'ok', 'grants', rows);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_admin_revoke_staff_grant(p_grant uuid, p_reason text, p_request_id text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  g record;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  rid text := CASE WHEN p_request_id ~ '^[A-Za-z0-9_-]{1,64}$' THEN p_request_id END;
  target_qualified boolean;
  others integer;
  proof uuid;
  now_ts timestamptz;
  ended integer;
  deny text;
BEGIN
  SELECT * INTO a FROM public.teka_admin_actor();
  IF a.a_status <> 'ok' THEN
    deny := a.a_status;
  ELSIF p_grant IS NULL THEN
    deny := 'not_found';
  ELSIF pg_catalog.char_length(v_reason) NOT BETWEEN 1 AND 300 OR v_reason ~ '[[:cntrl:]]' THEN
    deny := 'invalid_reason';
  END IF;
  IF deny IS NOT NULL THEN
    IF deny <> 'unauthenticated' THEN
      INSERT INTO public.audit_event (actor_type, actor_user_id, action, target_type, target_id, outcome, request_id, metadata)
      VALUES ('adult', a.a_user, 'admin.staff_role.revoke', 'staff_role_grant', p_grant::text, 'denied', rid, pg_catalog.jsonb_build_object('reason', deny));
    END IF;
    RETURN pg_catalog.jsonb_build_object('status', deny);
  END IF;
  -- Lock order: the actor's session, its proofs (session -> proof), then the target adult (L2), the staff guard
  -- (L1: the order of the operator provisioning and of the 0008 qualification trigger), then the grant row.
  PERFORM 1 FROM public.auth_session s WHERE s.id = a.a_session AND s.user_id = a.a_user FOR UPDATE OF s;
  PERFORM 1 FROM public.auth_step_up p WHERE p.session_id = a.a_session AND p.user_id = a.a_user AND p.consumed_at IS NULL FOR UPDATE OF p;
  SELECT x.user_id INTO g FROM public.staff_role_grant x WHERE x.id = p_grant;
  IF NOT FOUND THEN
    INSERT INTO public.audit_event (actor_type, actor_user_id, action, target_type, target_id, outcome, request_id, metadata)
    VALUES ('adult', a.a_user, 'admin.staff_role.revoke', 'staff_role_grant', p_grant::text, 'denied', rid, pg_catalog.jsonb_build_object('reason', 'not_found'));
    RETURN pg_catalog.jsonb_build_object('status', 'not_found');
  END IF;
  PERFORM 1 FROM public.auth_user u WHERE u.id = g.user_id FOR UPDATE OF u;
  PERFORM 1 FROM public.staff_guard sg WHERE sg.id = 1 FOR UPDATE OF sg;
  SELECT x.id, x.user_id, x.role, x.revoked_at INTO g FROM public.staff_role_grant x WHERE x.id = p_grant FOR UPDATE OF x;
  IF g.revoked_at IS NOT NULL THEN
    deny := 'already_revoked';
  ELSIF g.role = 'superadmin' THEN
    -- Never leave zero qualified Superadmins (the 0008 trigger enforces it too; this answers it precisely).
    target_qualified := g.user_id IN (SELECT public.teka_qualified_superadmin_ids());
    SELECT count(*) INTO others FROM public.teka_qualified_superadmin_ids() q WHERE q <> g.user_id;
    IF target_qualified AND others = 0 THEN
      deny := 'last_superadmin';
    END IF;
  END IF;
  IF deny IS NULL THEN
    now_ts := pg_catalog.clock_timestamp(); -- after every wait
    UPDATE public.auth_step_up SET consumed_at = now_ts
     WHERE id = (SELECT p.id FROM public.auth_step_up p
                  WHERE p.session_id = a.a_session AND p.user_id = a.a_user AND p.consumed_at IS NULL AND p.security_epoch = a.a_epoch
                    AND p.method = 'password_totp' AND p.verified_at <= now_ts AND p.verified_at >= now_ts - interval '600 seconds'
                  ORDER BY p.verified_at DESC LIMIT 1)
       AND consumed_at IS NULL
    RETURNING id INTO proof;
    IF proof IS NULL THEN
      deny := 'step_up_required';
    END IF;
  END IF;
  IF deny IS NOT NULL THEN
    INSERT INTO public.audit_event (actor_type, actor_user_id, action, target_type, target_id, outcome, request_id, metadata)
    VALUES ('adult', a.a_user, 'admin.staff_role.revoke', 'staff_role_grant', p_grant::text, 'denied', rid,
            pg_catalog.jsonb_build_object('reason', deny, 'role', g.role, 'self', g.user_id = a.a_user));
    RETURN pg_catalog.jsonb_build_object('status', deny);
  END IF;
  SELECT count(*) INTO ended FROM public.auth_session s WHERE s.user_id = g.user_id;
  -- The 0008 triggers: the target's security epoch +1 and EVERY session of the target deleted (its next request is
  -- unauthenticated; a new sign-in re-reads the grants); the qualification trigger re-checks the last Superadmin.
  UPDATE public.staff_role_grant SET revoked_at = now_ts, revoked_by_operator = 'superadmin:' || a.a_user::text, revoke_reason = v_reason
   WHERE id = g.id AND revoked_at IS NULL;
  INSERT INTO public.audit_event (actor_type, actor_user_id, action, target_type, target_id, outcome, reason, request_id, metadata)
  VALUES ('adult', a.a_user, 'admin.staff_role.revoked', 'adult', g.user_id::text, 'success', v_reason, rid,
          pg_catalog.jsonb_build_object('grantId', g.id, 'role', g.role, 'sessionsEnded', ended, 'self', g.user_id = a.a_user, 'stepUpId', proof));
  RETURN pg_catalog.jsonb_build_object('status', 'revoked', 'grantId', g.id, 'userId', g.user_id, 'role', g.role, 'revokedAt', now_ts,
                                       'sessionsEnded', ended, 'self', g.user_id = a.a_user);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_admin_audit_page(p_before bigint, p_limit integer, p_action_prefix text, p_outcome text, p_since timestamptz, p_until timestamptz, p_request_id text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  n integer := coalesce(p_limit, 50);
  rid text := CASE WHEN p_request_id ~ '^[A-Za-z0-9_-]{1,64}$' THEN p_request_id END;
  rows jsonb;
  cnt integer;
  last_id bigint;
  filters jsonb;
BEGIN
  SELECT * INTO a FROM public.teka_admin_actor();
  filters := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('before', p_before, 'limit', p_limit, 'actionPrefix', p_action_prefix,
               'outcome', p_outcome, 'since', p_since, 'until', p_until));
  IF a.a_status = 'ok' AND (n NOT BETWEEN 1 AND 100 OR (p_before IS NOT NULL AND p_before < 1)
      OR (p_action_prefix IS NOT NULL AND p_action_prefix !~ '^[a-z][a-z_.]{0,79}$')
      OR (p_outcome IS NOT NULL AND p_outcome NOT IN ('success', 'denied', 'failure'))
      OR (p_since IS NOT NULL AND p_until IS NOT NULL AND p_until <= p_since)) THEN
    a.a_status := 'invalid_filter';
  END IF;
  IF a.a_status <> 'ok' THEN
    IF a.a_status <> 'unauthenticated' THEN
      INSERT INTO public.audit_event (actor_type, actor_user_id, action, outcome, request_id, metadata)
      VALUES ('adult', a.a_user, 'admin.audit.read', 'denied', rid, pg_catalog.jsonb_build_object('reason', a.a_status));
    END IF;
    RETURN pg_catalog.jsonb_build_object('status', a.a_status);
  END IF;
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'id', e.id::text, 'occurredAt', e.occurred_at, 'actorType', e.actor_type, 'actorUserId', e.actor_user_id, 'actorLabel', e.actor_label,
           'action', e.action, 'targetType', e.target_type, 'targetId', e.target_id, 'outcome', e.outcome, 'reason', e.reason,
           'requestId', e.request_id, 'metadata', e.metadata) ORDER BY e.id DESC), '[]'::jsonb),
         count(*), min(e.id)
    INTO rows, cnt, last_id
    FROM (SELECT * FROM public.audit_event x
           WHERE (p_before IS NULL OR x.id < p_before)
             AND (p_action_prefix IS NULL OR pg_catalog.starts_with(x.action, p_action_prefix))
             AND (p_outcome IS NULL OR x.outcome = p_outcome)
             AND (p_since IS NULL OR x.occurred_at >= p_since)
             AND (p_until IS NULL OR x.occurred_at < p_until)
           ORDER BY x.id DESC LIMIT n) e;
  -- The read is audited AFTER the page was taken (it is never part of the page it describes).
  INSERT INTO public.audit_event (actor_type, actor_user_id, action, outcome, request_id, metadata)
  VALUES ('adult', a.a_user, 'admin.audit.read', 'success', rid, filters || pg_catalog.jsonb_build_object('rows', cnt));
  RETURN pg_catalog.jsonb_build_object('status', 'ok', 'events', rows, 'nextBefore', CASE WHEN cnt = n THEN last_id::text END);
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.teka_admin_actor(), public.teka_admin_staff_grants(boolean), public.teka_admin_revoke_staff_grant(uuid, text, text),
  public.teka_admin_audit_page(bigint, integer, text, text, timestamptz, timestamptz, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.teka_admin_staff_grants(boolean), public.teka_admin_revoke_staff_grant(uuid, text, text),
  public.teka_admin_audit_page(bigint, integer, text, text, timestamptz, timestamptz, text) TO teka_app;
--> statement-breakpoint
COMMENT ON FUNCTION public.teka_admin_staff_grants(boolean) IS 'Superadmin (MFA staff session) only: the staff grants, read audited (0029).';
--> statement-breakpoint
COMMENT ON FUNCTION public.teka_admin_revoke_staff_grant(uuid, text, text) IS 'Superadmin (MFA staff session + password_totp step-up consumed in SQL) only: revokes one staff grant, never the last qualified Superadmin; the target''s sessions end; audited (0029).';
--> statement-breakpoint
COMMENT ON FUNCTION public.teka_admin_audit_page(bigint, integer, text, text, timestamptz, timestamptz, text) IS 'Superadmin (MFA staff session) only: one keyset page of audit_event (<= 100 rows, stored columns only); the read is audited (0029).';
--> statement-breakpoint

-- 4. Self-check: the authority model is exactly as reviewed, or the whole migration fails. ----------
DO $$
DECLARE
  bad int;
BEGIN
  SELECT count(*) INTO bad
    FROM pg_catalog.pg_proc p
   WHERE p.oid IN ('public.teka_admin_staff_grants(boolean)'::pg_catalog.regprocedure, 'public.teka_admin_revoke_staff_grant(uuid,text,text)'::pg_catalog.regprocedure,
                   'public.teka_admin_audit_page(bigint,integer,text,text,timestamptz,timestamptz,text)'::pg_catalog.regprocedure,
                   'teka_v2_pilot.edition_resumable(uuid)'::pg_catalog.regprocedure)
     AND (pg_catalog.pg_get_userbyid(p.proowner) <> current_user OR NOT p.prosecdef
          OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
          OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
          OR pg_catalog.has_function_privilege('teka_editor', p.oid, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_authz', p.oid, 'EXECUTE')
          OR NOT pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE'));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'migration 0029 definer check failed';
  END IF;
  SELECT count(*) INTO bad
    FROM pg_catalog.pg_proc p
   WHERE p.oid IN ('public.teka_admin_actor()'::pg_catalog.regprocedure, 'teka_v2_pilot.edition_event_step_up()'::pg_catalog.regprocedure)
     AND (p.prosecdef OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')
          OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig)));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'migration 0029 helper check failed';
  END IF;
  -- No broad grant: the runtime role still only INSERTs audit rows and only reads staff grants.
  IF pg_catalog.has_table_privilege('teka_app', 'public.audit_event', 'SELECT') OR pg_catalog.has_table_privilege('teka_app', 'public.audit_event', 'UPDATE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.audit_event', 'DELETE')
     OR pg_catalog.has_any_column_privilege('teka_app', 'public.staff_role_grant', 'UPDATE') OR pg_catalog.has_table_privilege('teka_app', 'public.staff_role_grant', 'INSERT')
     OR pg_catalog.has_table_privilege('teka_editor', 'public.audit_event', 'SELECT') OR pg_catalog.has_table_privilege('teka_authz', 'public.audit_event', 'SELECT') THEN
    RAISE EXCEPTION 'migration 0029 must not widen audit_event or staff_role_grant';
  END IF;
  IF NOT pg_catalog.has_function_privilege('teka_migrator', 'public.teka_ctx_user()', 'EXECUTE')
     OR pg_catalog.has_function_privilege('public', 'public.teka_ctx_user()', 'EXECUTE')
     OR pg_catalog.has_function_privilege('teka_editor', 'public.teka_ctx_user()', 'EXECUTE') THEN
    RAISE EXCEPTION 'migration 0029 teka_ctx_user ACL check failed';
  END IF;
  -- teka_v2_pilot: 16 functions (15 of 0025-0028 + the step-up trigger function), still 6 SECURITY DEFINER ones.
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'teka_v2_pilot'::pg_catalog.regnamespace) <> 16
     OR (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'teka_v2_pilot'::pg_catalog.regnamespace AND p.prosecdef) <> 6 THEN
    RAISE EXCEPTION 'migration 0029 teka_v2_pilot function inventory check failed';
  END IF;
  IF pg_catalog.has_any_column_privilege('teka_app', 'teka_v2_pilot.edition_event', 'UPDATE')
     OR (SELECT count(*) FROM pg_catalog.pg_policies WHERE schemaname = 'teka_v2_pilot' AND tablename = 'edition_event') <> 2 THEN
    RAISE EXCEPTION 'migration 0029 must not widen edition_event';
  END IF;
END
$$;
