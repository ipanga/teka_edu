-- Phase 3B.2 reviewed migration 0006 (hand-written): invitations, caregiver memberships
-- and per-child grants. Applied by scripts/db/migrate.ts as teka_migrator inside the
-- single migrator transaction (all statements commit together or not at all). Additive:
-- the applied migrations 0000-0004 are unchanged; the 0004 helpers keep their bodies.
--
-- What this migration adds:
--   1. the membership -> invitation composite foreign key (circular with 0005, so here);
--   2. row invariants: invitation transitions and immutability, membership transitions
--      (an ended membership is historical and never reactivated; version +1 per update),
--      immutable proposed grants, and the "exact grants" check of an acceptance;
--   3. the invitation token context: the server sets teka.invitation_token_hash (SHA-256
--      of the token held in the private handoff cookie) and teka.invitation_xact, both
--      TRANSACTION-LOCAL; the hash only counts when bound to the current top-level
--      transaction AND a valid teka_ctx_user() context (same rule as 0004);
--   4. narrow, purpose-bound SECURITY DEFINER helpers (owner teka_authz, read-only, pinned
--      search_path, no PUBLIC execute, no user-id argument chosen by the caller): they
--      answer questions about the CURRENT context only;
--   5. ENABLE + FORCE row-level security and policies on the two new tables, and the
--      invitation, caregiver-management and leave paths on household_membership and
--      child_grant;
--   6. least-privilege column grants for the runtime role (never the token hash).
--
-- Trust boundary (docs/phase3b/SECURITY.md): unchanged from 0004. RLS is defence in depth
-- behind the application checks; a process able to run arbitrary SQL as teka_app is
-- outside it.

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

-- Temporary: teka_authz needs CREATE on the schema to receive function ownership. It is
-- revoked again at the end of this migration (section 8).
GRANT USAGE, CREATE ON SCHEMA public TO teka_authz;
--> statement-breakpoint

-- 1. A caregiver membership points to the invitation it came from, in the SAME
-- household. NULL = owner bootstrap (or a pre-3B.2 fixture row); the runtime insert
-- policy below requires it for every caregiver membership it allows.
ALTER TABLE public.household_membership ADD CONSTRAINT household_membership_invitation_fk
  FOREIGN KEY (invitation_id, household_id) REFERENCES public.household_invitation (id, household_id);
--> statement-breakpoint

-- 2. Row invariants (SECURITY INVOKER guards compare OLD/NEW only and read no table) ---
-- Invitations: created pending with database-chosen timestamps (created now, expires 7
-- days later; never a client value). Address, token, household, inviter and expiry are
-- immutable. Only a PENDING invitation changes, exactly once, to accepted (before its
-- expiry), revoked, or expired (after its expiry: retirement before a resend).
CREATE FUNCTION public.teka_invitation_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.accepted_by_user_id IS NOT NULL OR NEW.accepted_membership_id IS NOT NULL OR NEW.accepted_at IS NOT NULL
       OR NEW.revoked_at IS NOT NULL OR NEW.revoked_by_user_id IS NOT NULL OR NEW.retired_at IS NOT NULL THEN
      RAISE EXCEPTION 'an invitation is created pending' USING ERRCODE = '23514';
    END IF;
    NEW.created_at := pg_catalog.now();
    NEW.expires_at := pg_catalog.now() + interval '7 days';
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.household_id IS DISTINCT FROM OLD.household_id OR NEW.invited_email IS DISTINCT FROM OLD.invited_email
     OR NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.purpose IS DISTINCT FROM OLD.purpose
     OR NEW.inviter_membership_id IS DISTINCT FROM OLD.inviter_membership_id OR NEW.inviter_role IS DISTINCT FROM OLD.inviter_role
     OR NEW.granted_role IS DISTINCT FROM OLD.granted_role OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'invitation keys, address, token, inviter and expiry are immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'an accepted, revoked or expired invitation is final' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'accepted' THEN
    IF OLD.expires_at <= pg_catalog.statement_timestamp() THEN
      RAISE EXCEPTION 'an expired invitation cannot be accepted' USING ERRCODE = '23514';
    END IF;
    NEW.accepted_at := pg_catalog.now();
  ELSIF NEW.status = 'revoked' THEN
    NEW.revoked_at := pg_catalog.now();
  ELSIF NEW.status = 'expired' THEN
    IF OLD.expires_at > pg_catalog.statement_timestamp() THEN
      RAISE EXCEPTION 'an invitation is retired as expired only after its expiry time' USING ERRCODE = '23514';
    END IF;
    NEW.retired_at := pg_catalog.now();
  ELSE
    RAISE EXCEPTION 'a pending invitation can only become accepted, revoked or expired' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER household_invitation_guard
  BEFORE INSERT OR UPDATE ON public.household_invitation
  FOR EACH ROW EXECUTE FUNCTION public.teka_invitation_guard();
--> statement-breakpoint

-- Memberships: created active at version 1; the invitation link never changes; an ended
-- membership (removed / left) is historical and can never be reactivated or changed; the
-- version advances by exactly one on every update; ended_at is the database clock. (The
-- 0001 trigger keeps household, adult, id and creation time immutable.)
CREATE FUNCTION public.teka_membership_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 OR NEW.status <> 'active' OR NEW.ended_at IS NOT NULL THEN
      RAISE EXCEPTION 'a membership is created active at version 1' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.invitation_id IS DISTINCT FROM OLD.invitation_id THEN
    RAISE EXCEPTION 'the invitation of a membership is immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'active' THEN
    RAISE EXCEPTION 'an ended membership is historical: it is never reactivated or changed' USING ERRCODE = '23514';
  END IF;
  IF NEW.status <> 'active' THEN
    NEW.ended_at := pg_catalog.now();
  END IF;
  NEW.version := OLD.version + 1;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER household_membership_guard
  BEFORE INSERT OR UPDATE ON public.household_membership
  FOR EACH ROW EXECUTE FUNCTION public.teka_membership_guard();
--> statement-breakpoint

-- Proposed grants never change after creation (0001's append-only refusal, 42501).
CREATE TRIGGER invitation_child_grant_immutable
  BEFORE UPDATE ON public.invitation_child_grant
  FOR EACH ROW EXECUTE FUNCTION public.teka_reject_mutation();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.teka_invitation_guard(), public.teka_membership_guard() FROM PUBLIC;
--> statement-breakpoint

-- 3. Invitation token context (internal helpers: executed only by the helpers below) ---
-- The SHA-256 hex of the invitation token, if the server set it in THIS transaction for
-- a currently valid context; otherwise NULL (missing, malformed, stale or unbound).
CREATE FUNCTION public.teka_ctx_invitation_hash() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  h text := pg_catalog.current_setting('teka.invitation_token_hash', true);
  x text := pg_catalog.current_setting('teka.invitation_xact', true);
  cur text := pg_catalog.pg_current_xact_id_if_assigned()::text;
BEGIN
  IF h IS NULL OR x IS NULL OR cur IS NULL OR h !~ '^[0-9a-f]{64}$' OR x <> cur THEN
    RETURN NULL;
  END IF;
  IF public.teka_ctx_user() IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN h;
END;
$$;
--> statement-breakpoint
-- The (verified, lower-case) address of the current context adult, or NULL.
CREATE FUNCTION public.teka_ctx_email() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT u.email FROM public.auth_user u WHERE u.id = public.teka_ctx_user();
$$;
--> statement-breakpoint

-- 4. Narrow read-only predicates and functions (current context only) -----------------
-- The context holds THIS invitation's token and is its addressee (any status: the
-- addressee may learn that their own invitation was revoked, expired or accepted).
CREATE FUNCTION public.teka_rls_invitation_is_mine(iid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.household_invitation i
    WHERE i.id = iid AND i.token_hash = public.teka_ctx_invitation_hash() AND i.invited_email = public.teka_ctx_email()
  );
$$;
--> statement-breakpoint
-- ... and it can be accepted now: pending, not expired at this statement, active household.
CREATE FUNCTION public.teka_rls_invitation_acceptable(iid uuid, hid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.household_invitation i
    JOIN public.household h ON h.id = i.household_id
    WHERE i.id = iid AND i.household_id = hid AND i.status = 'pending' AND i.expires_at > pg_catalog.statement_timestamp()
      AND h.status = 'active'
      AND i.token_hash = public.teka_ctx_invitation_hash() AND i.invited_email = public.teka_ctx_email()
  );
$$;
--> statement-breakpoint
-- The accepted membership named by an acceptance is the context adult's own ACTIVE
-- caregiver membership created from THIS invitation, in THIS household.
CREATE FUNCTION public.teka_rls_invitation_membership_matches(mid uuid, iid uuid, hid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.teka_ctx_invitation_hash() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.household_membership m
    WHERE m.id = mid AND m.household_id = hid AND m.invitation_id = iid AND m.user_id = public.teka_ctx_user()
      AND m.role = 'caregiver' AND m.status = 'active'
  );
$$;
--> statement-breakpoint
-- A grant inserted by the invitee: exactly one of the invitation's proposed grants (same
-- child, same permission, granted by the inviting owner), on the invitee's own new
-- caregiver membership, for an invitation acceptable now, on a child not archived.
CREATE FUNCTION public.teka_rls_invitation_grant_matches(hid uuid, mid uuid, cid uuid, perm text, gby uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.household_membership m
    JOIN public.household_invitation i ON i.id = m.invitation_id AND i.household_id = m.household_id
    JOIN public.invitation_child_grant g ON g.invitation_id = i.id AND g.household_id = i.household_id
    JOIN public.child_profile c ON c.id = g.child_id AND c.household_id = g.household_id
    WHERE m.id = mid AND m.household_id = hid AND m.user_id = public.teka_ctx_user() AND m.role = 'caregiver' AND m.status = 'active'
      AND public.teka_rls_invitation_acceptable(i.id, hid)
      AND g.child_id = cid AND g.permission = perm AND i.created_by_user_id = gby AND c.archived_at IS NULL
  );
$$;
--> statement-breakpoint
-- Owner grant management: the context adult owns the active household, the membership is
-- an ACTIVE caregiver membership of it and the child an active (not archived) child of it.
CREATE FUNCTION public.teka_rls_owner_can_grant(hid uuid, mid uuid, cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.teka_rls_is_owner(hid)
    AND EXISTS (SELECT 1 FROM public.household_membership m WHERE m.id = mid AND m.household_id = hid AND m.role = 'caregiver' AND m.status = 'active')
    AND EXISTS (SELECT 1 FROM public.child_profile c WHERE c.id = cid AND c.household_id = hid AND c.archived_at IS NULL);
$$;
--> statement-breakpoint
-- Proposed grants are written only by the owner, only in the transaction that created the
-- pending invitation (created_at is the transaction timestamp, set by the guard), only
-- for an active child of the same household. Afterwards the set is closed.
CREATE FUNCTION public.teka_rls_invitation_grant_fillable(iid uuid, hid uuid, cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.teka_rls_is_owner(hid)
    AND EXISTS (
      SELECT 1 FROM public.household_invitation i
      WHERE i.id = iid AND i.household_id = hid AND i.status = 'pending' AND i.created_at = pg_catalog.now()
        AND i.created_by_user_id = public.teka_ctx_user()
    )
    AND EXISTS (SELECT 1 FROM public.child_profile c WHERE c.id = cid AND c.household_id = hid AND c.archived_at IS NULL);
$$;
--> statement-breakpoint
-- Which invitation the context's token designates: one row if the token exists at all,
-- with its id ONLY when the context adult is the addressee (else NULL + mine = false, for
-- the generic "wrong account" answer). No row for an unknown token or no valid context.
CREATE FUNCTION public.teka_invitation_lookup() RETURNS TABLE (iid uuid, mine boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN i.invited_email = public.teka_ctx_email() THEN i.id END, i.invited_email = public.teka_ctx_email()
  FROM public.household_invitation i
  WHERE i.token_hash = public.teka_ctx_invitation_hash() AND public.teka_ctx_email() IS NOT NULL;
$$;
--> statement-breakpoint
-- The minimal preview of an acceptable invitation for its verified addressee: preferred
-- name and permission of each proposed child (and whether it was archived since). No id,
-- no household label, nothing about other children. Not a generic child read path: it
-- returns rows only for the invitation designated by the bound token of this context.
CREATE FUNCTION public.teka_invitation_preview() RETURNS TABLE (preferred_name text, permission text, child_archived boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT c.preferred_name, g.permission, c.archived_at IS NOT NULL
  FROM public.household_invitation i
  JOIN public.invitation_child_grant g ON g.invitation_id = i.id AND g.household_id = i.household_id
  JOIN public.child_profile c ON c.id = g.child_id AND c.household_id = g.household_id
  WHERE public.teka_rls_invitation_acceptable(i.id, i.household_id)
  ORDER BY c.preferred_name, c.id;
$$;
--> statement-breakpoint

-- An acceptance grants EXACTLY the proposed access: after the row turns accepted, the
-- accepted membership (created from this invitation) holds one unrevoked grant per
-- proposed child with the proposed permission, and no other. Definer (teka_authz, read
-- only) so the check sees every row whatever the caller's RLS visibility.
CREATE FUNCTION public.teka_invitation_accept_exact() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.household_membership m
    WHERE m.id = NEW.accepted_membership_id AND m.household_id = NEW.household_id AND m.invitation_id = NEW.id
      AND m.role = 'caregiver' AND m.status = 'active'
  ) THEN
    RAISE EXCEPTION 'an invitation is accepted by the caregiver membership created from it' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
       SELECT 1 FROM public.invitation_child_grant g
       WHERE g.invitation_id = NEW.id AND NOT EXISTS (
         SELECT 1 FROM public.child_grant cg
         WHERE cg.membership_id = NEW.accepted_membership_id AND cg.household_id = g.household_id AND cg.child_id = g.child_id
           AND cg.permission = g.permission AND cg.revoked_at IS NULL))
     OR EXISTS (
       SELECT 1 FROM public.child_grant cg
       WHERE cg.membership_id = NEW.accepted_membership_id AND cg.revoked_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM public.invitation_child_grant g
         WHERE g.invitation_id = NEW.id AND g.child_id = cg.child_id AND g.permission = cg.permission)) THEN
    RAISE EXCEPTION 'an accepted invitation grants exactly its proposed access' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER household_invitation_accept_exact
  AFTER UPDATE ON public.household_invitation
  FOR EACH ROW WHEN (NEW.status = 'accepted') EXECUTE FUNCTION public.teka_invitation_accept_exact();
--> statement-breakpoint

-- 5. Function ACLs and ownership ------------------------------------------------------
REVOKE ALL ON FUNCTION public.teka_ctx_invitation_hash(), public.teka_ctx_email(), public.teka_rls_invitation_is_mine(uuid),
  public.teka_rls_invitation_acceptable(uuid, uuid), public.teka_rls_invitation_membership_matches(uuid, uuid, uuid),
  public.teka_rls_invitation_grant_matches(uuid, uuid, uuid, text, uuid), public.teka_rls_owner_can_grant(uuid, uuid, uuid),
  public.teka_rls_invitation_grant_fillable(uuid, uuid, uuid), public.teka_invitation_lookup(), public.teka_invitation_preview(),
  public.teka_invitation_accept_exact() FROM PUBLIC;
--> statement-breakpoint
-- Policy predicates and the two invitee functions only; the token/e-mail context helpers
-- and the trigger function are not executable by the runtime role.
GRANT EXECUTE ON FUNCTION public.teka_rls_invitation_is_mine(uuid), public.teka_rls_invitation_acceptable(uuid, uuid),
  public.teka_rls_invitation_membership_matches(uuid, uuid, uuid), public.teka_rls_invitation_grant_matches(uuid, uuid, uuid, text, uuid),
  public.teka_rls_owner_can_grant(uuid, uuid, uuid), public.teka_rls_invitation_grant_fillable(uuid, uuid, uuid),
  public.teka_invitation_lookup(), public.teka_invitation_preview() TO teka_app;
--> statement-breakpoint
ALTER FUNCTION public.teka_ctx_invitation_hash() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_ctx_email() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_invitation_is_mine(uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_invitation_acceptable(uuid, uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_invitation_membership_matches(uuid, uuid, uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_invitation_grant_matches(uuid, uuid, uuid, text, uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_owner_can_grant(uuid, uuid, uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_invitation_grant_fillable(uuid, uuid, uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_invitation_lookup() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_invitation_preview() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_invitation_accept_exact() OWNER TO teka_authz;
--> statement-breakpoint

-- Read-only column privileges of the helper owner, extended for the invitation helpers
-- only: the context adult's own address (teka_ctx_email), the proposed children's
-- preferred names (preview), the invitation columns the predicates compare (including
-- the token HASH, never a token), the membership's invitation link, the proposed grants.
GRANT SELECT (email) ON public.auth_user TO teka_authz;
--> statement-breakpoint
GRANT SELECT (preferred_name) ON public.child_profile TO teka_authz;
--> statement-breakpoint
GRANT SELECT (invitation_id) ON public.household_membership TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, household_id, invited_email, token_hash, status, created_at, expires_at, created_by_user_id) ON public.household_invitation TO teka_authz;
--> statement-breakpoint
GRANT SELECT (invitation_id, household_id, child_id, permission) ON public.invitation_child_grant TO teka_authz;
--> statement-breakpoint

-- 6. Row-level security ------------------------------------------------------------------
ALTER TABLE public.household_invitation ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.household_invitation FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.invitation_child_grant ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.invitation_child_grant FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- 6a. Context required (restrictive), runtime role.
CREATE POLICY household_invitation_ctx_required ON public.household_invitation AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY invitation_child_grant_ctx_required ON public.invitation_child_grant AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint

-- 6b. household_invitation: the owner manages the household's invitations; the addressee
-- holding the token sees their own invitation and can accept it while acceptable. The
-- direct column predicates (status = 'pending') are re-checked on the latest row version
-- after a lock wait; the application re-checks the locked row as well.
CREATE POLICY household_invitation_owner_select ON public.household_invitation FOR SELECT TO teka_app
  USING (public.teka_rls_is_owner(household_id));
--> statement-breakpoint
CREATE POLICY household_invitation_invitee_select ON public.household_invitation FOR SELECT TO teka_app
  USING (public.teka_rls_invitation_is_mine(id));
--> statement-breakpoint
CREATE POLICY household_invitation_owner_insert ON public.household_invitation FOR INSERT TO teka_app
  WITH CHECK (status = 'pending' AND inviter_role = 'owner' AND created_by_user_id = public.teka_ctx_user()
    AND public.teka_rls_is_owner(household_id) AND public.teka_rls_is_my_active_membership(inviter_membership_id));
--> statement-breakpoint
CREATE POLICY household_invitation_owner_update ON public.household_invitation FOR UPDATE TO teka_app
  USING (status = 'pending' AND public.teka_rls_is_owner(household_id))
  WITH CHECK (public.teka_rls_is_owner(household_id) AND (status = 'expired' OR (status = 'revoked' AND revoked_by_user_id = public.teka_ctx_user())));
--> statement-breakpoint
CREATE POLICY household_invitation_invitee_update ON public.household_invitation FOR UPDATE TO teka_app
  USING (status = 'pending' AND public.teka_rls_invitation_acceptable(id, household_id))
  WITH CHECK (status = 'accepted' AND accepted_by_user_id = public.teka_ctx_user()
    AND public.teka_rls_invitation_membership_matches(accepted_membership_id, id, household_id));
--> statement-breakpoint

-- 6c. invitation_child_grant: the owner reads them and writes them while creating the
-- invitation; the addressee reads those of an acceptable invitation (child ids and
-- permissions, to copy them on acceptance). Never updated or deleted by the runtime.
CREATE POLICY invitation_child_grant_owner_select ON public.invitation_child_grant FOR SELECT TO teka_app
  USING (public.teka_rls_is_owner(household_id));
--> statement-breakpoint
CREATE POLICY invitation_child_grant_invitee_select ON public.invitation_child_grant FOR SELECT TO teka_app
  USING (public.teka_rls_invitation_acceptable(invitation_id, household_id));
--> statement-breakpoint
CREATE POLICY invitation_child_grant_owner_insert ON public.invitation_child_grant FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_invitation_grant_fillable(invitation_id, household_id, child_id));
--> statement-breakpoint

-- 6d. household_membership: the invitee creates exactly one caregiver membership from an
-- acceptable invitation; the owner ends a caregiver membership (or advances its version
-- when replacing its grants); a caregiver ends their own (leave). An owner membership is
-- never updatable by the runtime (no policy matches role = 'owner').
CREATE POLICY household_membership_invitation_insert ON public.household_membership FOR INSERT TO teka_app
  WITH CHECK (user_id = public.teka_ctx_user() AND role = 'caregiver' AND status = 'active' AND invitation_id IS NOT NULL
    AND public.teka_rls_invitation_acceptable(invitation_id, household_id));
--> statement-breakpoint
CREATE POLICY household_membership_owner_update ON public.household_membership FOR UPDATE TO teka_app
  USING (role = 'caregiver' AND status = 'active' AND public.teka_rls_is_owner(household_id))
  WITH CHECK (role = 'caregiver' AND (status = 'active' OR status = 'removed') AND public.teka_rls_is_owner(household_id));
--> statement-breakpoint
CREATE POLICY household_membership_self_leave ON public.household_membership FOR UPDATE TO teka_app
  USING (role = 'caregiver' AND status = 'active' AND user_id = public.teka_ctx_user())
  WITH CHECK (role = 'caregiver' AND status = 'left' AND user_id = public.teka_ctx_user());
--> statement-breakpoint

-- 6e. child_grant: the owner grants (active caregiver, active child of the household)
-- and revokes; the invitee inserts exactly the proposed grants while accepting; a
-- caregiver may revoke their own grants (leaving). Revocation is final (0004 guard).
CREATE POLICY child_grant_owner_insert ON public.child_grant FOR INSERT TO teka_app
  WITH CHECK (granted_by_user_id = public.teka_ctx_user() AND public.teka_rls_owner_can_grant(household_id, membership_id, child_id));
--> statement-breakpoint
CREATE POLICY child_grant_invitation_insert ON public.child_grant FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_invitation_grant_matches(household_id, membership_id, child_id, permission, granted_by_user_id));
--> statement-breakpoint
CREATE POLICY child_grant_revoke ON public.child_grant FOR UPDATE TO teka_app
  USING (revoked_at IS NULL AND (public.teka_rls_is_owner(household_id) OR public.teka_rls_is_my_active_membership(membership_id)))
  WITH CHECK (revoked_by_user_id = public.teka_ctx_user() AND (public.teka_rls_is_owner(household_id) OR public.teka_rls_is_my_active_membership(membership_id)));
--> statement-breakpoint

-- 6f. Helper owner: plain SELECT visibility on the RLS tables its functions read.
CREATE POLICY household_invitation_authz_select ON public.household_invitation FOR SELECT TO teka_authz USING (true);
--> statement-breakpoint
CREATE POLICY invitation_child_grant_authz_select ON public.invitation_child_grant FOR SELECT TO teka_authz USING (true);
--> statement-breakpoint

-- 7. Runtime privileges (never TRUNCATE, REFERENCES, TRIGGER or DELETE; never the token
-- hash column for reading; column-level UPDATE only, the guards limit how).
GRANT SELECT (id, household_id, invited_email, purpose, inviter_membership_id, inviter_role, granted_role, created_by_user_id, status,
  created_at, expires_at, accepted_by_user_id, accepted_membership_id, accepted_at, revoked_at, revoked_by_user_id, retired_at)
  ON public.household_invitation TO teka_app;
--> statement-breakpoint
GRANT INSERT ON public.household_invitation TO teka_app;
--> statement-breakpoint
GRANT UPDATE (status, accepted_by_user_id, accepted_membership_id, accepted_at, revoked_at, revoked_by_user_id, retired_at) ON public.household_invitation TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.invitation_child_grant TO teka_app;
--> statement-breakpoint
GRANT UPDATE (status, ended_at, version) ON public.household_membership TO teka_app;
--> statement-breakpoint
GRANT INSERT ON public.child_grant TO teka_app;
--> statement-breakpoint
GRANT UPDATE (revoked_at, revoked_by_user_id) ON public.child_grant TO teka_app;
--> statement-breakpoint

-- 8. Close the temporary schema privilege and self-check the definer inventory. ---------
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
  IF pg_catalog.has_column_privilege('teka_app', 'public.household_invitation', 'token_hash', 'SELECT') THEN
    RAISE EXCEPTION 'the runtime role must not read invitation token hashes';
  END IF;
  IF pg_catalog.has_function_privilege('teka_app', 'public.teka_ctx_invitation_hash()', 'EXECUTE')
     OR pg_catalog.has_function_privilege('teka_app', 'public.teka_ctx_email()', 'EXECUTE') THEN
    RAISE EXCEPTION 'the token/e-mail context helpers are internal to the definer helpers';
  END IF;
END
$$;
