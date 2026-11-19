-- OVH production readiness S3 forward migration 0023 (hand-written; its snapshot is 0022's with a
-- new id chained to it: NO drizzle schema delta). Applied by scripts/db/migrate.ts (local) or
-- scripts/db/production/run.ts (production) as teka_migrator inside the single migrator transaction.
-- AUTHORED, NOT APPLIED: Codex reviews this exact SQL before it is executed anywhere (including a
-- rolled-back compile, a disposable database or an integration test). 0000-0022, their snapshots and
-- the 23 journal entries are FROZEN and stay byte-identical.
--
-- WHAT CHANGES (S3_PRODUCTION_PURPOSE_DESIGN_FOR_REVIEW.md as approved with the owner directive of
-- 2026-11-18: separate canonical_production purpose, unchanged role / ACL model, explicit bodies)
--   1. public.database_purpose accepts a THIRD purpose, 'canonical_production', ONLY for the database
--      named exactly teka_production (the dedicated OVH database pinned in
--      src/server/config/production.ts), sealed ONLY by the session AND current role teka_migrator
--      (never a superuser or BYPASSRLS role). The binding is still DERIVED by the seal guard
--      (current_database(), the cluster's pg_control_system().system_identifier), never accepted from
--      the caller; the owner-recorded system identifier is compared by the production operator command
--      in the same transaction (scripts/db/production/purpose-lib.ts). Two CHECK constraints are
--      replaced (DROP + ADD with the extended domains); the immutability triggers are unchanged.
--   2. teka_database_purpose_class() answers 'canonical_production' for a valid production seal (same
--      rule as the others: one row, id 1, name AND system identifier equal HERE, purpose / name
--      pairing). A restore under another name or onto another cluster reads 'closed' exactly as
--      before; nothing re-seals, repairs or re-binds it (no new state machine, no update path).
--   3. teka_manifest_execution_scope() accepts a canonical manifest stating 'canonical_production'.
--   4. Every 0022 rule that branches on 'canonical_local' as "genuine canonical content" gives
--      'canonical_production' the SAME genuine-content rule (no reserved marker, attribution
--      ai_supervisory / human_self_attested, decision kind owner_acceptance) and NEVER a fixture or
--      rehearsal exception. Scope-to-purpose matching stays EXACT everywhere: authoring (package,
--      lesson, descriptor, gate, finding, text guards and the definers), the private preview and the
--      presentation (scope = class, unchanged code paths), the decision (kind of the manifest's scope,
--      in a database of that class), the NEW attestation scope guard (section 6) and the family
--      availability helper (kind AND manifest scope AND current class). A canonical_local,
--      canonical_rehearsal or fictional_fixture decision is never counted as a production one: the
--      manifest scope differs and the class of any one database is exactly one value.
--   5. Month gating (teka_editorial_previous_month_accepted) is the 0022 rule with the production
--      mapping: the prerequisite month is derived from the SEALED accepted curriculum projection
--      (max(lesson_slot.month) < the month, per level) exactly as before, so the first month of the
--      accepted calendar (2026-09) has no prerequisite and October / November require a PRODUCTION
--      owner_acceptance of the previous month bound to a canonical_production manifest. There is NO
--      "earliest imported package" exception and no local decision counts.
--   6. A NEW invoker trigger function on owner_decision_attestation (fires after the 0018 guard): the
--      attested decision's manifest scope equals the database class; in canonical_production the
--      attested decision is an owner_acceptance by the editorial owner with its consumed step-up proof
--      (those columns are already NOT NULL / CHECKed by 0017; restated here for the production class).
--   7. A NEW constant helper public.teka_schema_release() = '0023_production_purpose' (EXECUTE for
--      teka_app only) so the runtime's readiness probe proves the schema level the code expects
--      without any privilege on the drizzle journal. A later migration that changes the schema MUST
--      replace it (readiness then fails closed until it does).
--
-- OWNERSHIP AND PRIVILEGES. Replaced invoker helpers / trigger functions keep their owner (the
-- migrator) and ACL (CREATE OR REPLACE, same signatures). The FIVE replaced definers
-- (create_package, import_revision, decide, declare_gate, record_finding; same signatures) stay owned
-- by teka_editor with their ACL (REVOKE PUBLIC, EXECUTE teka_app) through CREATE OR REPLACE under
-- SET LOCAL ROLE teka_editor, exactly the 0019 / 0021 / 0022 mechanism, with CREATE on schema public
-- granted for those statements only and revoked before the self-check. teka_editorial_present is NOT
-- replaced: its 0022 body already binds scope = class without naming a class. No role, membership,
-- database, bootstrap, cluster or column privilege changes; no catalog UPDATE; no runtime SQL rewriting.
-- The self-check fails the whole migration otherwise.

-- 0. Preconditions: fail the whole migration if the role model or the 0022 base is not as reviewed. --
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'teka_editor' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'teka_authz' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit) THEN
    RAISE EXCEPTION 'roles teka_editor / teka_authz are missing or have unexpected attributes';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'migrations must run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.pg_has_role('teka_app', 'teka_authz', 'MEMBER') OR pg_catalog.pg_has_role('teka_app', 'teka_migrator', 'MEMBER')
     OR pg_catalog.pg_has_role('teka_app', 'teka_editor', 'MEMBER') THEN
    RAISE EXCEPTION 'teka_app must not be a member of teka_authz, teka_editor or teka_migrator';
  END IF;
  IF pg_catalog.to_regclass('public.database_purpose') IS NULL OR pg_catalog.to_regprocedure('public.teka_database_purpose_class()') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text, text, text)') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_schema_release()') IS NOT NULL THEN
    RAISE EXCEPTION 'migration 0023 applies on top of 0022 exactly once';
  END IF;
END
$$;
--> statement-breakpoint

-- 1. The purpose domain (operator infrastructure outside the drizzle schema, like 0022) ----------
-- The two CHECKs are replaced with the extended domains; existing rows (at most one, local or
-- rehearsal) satisfy both and are validated by ADD CONSTRAINT. Nothing else on the table changes.
ALTER TABLE public.database_purpose DROP CONSTRAINT database_purpose_purpose_check;
--> statement-breakpoint
ALTER TABLE public.database_purpose ADD CONSTRAINT database_purpose_purpose_check CHECK (purpose IN ('canonical_local', 'canonical_rehearsal', 'canonical_production'));
--> statement-breakpoint
ALTER TABLE public.database_purpose DROP CONSTRAINT database_purpose_name_check;
--> statement-breakpoint
ALTER TABLE public.database_purpose ADD CONSTRAINT database_purpose_name_check CHECK (database_name ~ '^teka_(dev|production|test_[a-z0-9_]{6,48}|e2e_[a-z0-9_]{6,48})$');
--> statement-breakpoint

-- 2. The SEAL guard: the 0022 body plus the production purpose (name teka_production only; sealed by
-- the session and current role teka_migrator only, never a superuser or BYPASSRLS role). Every other
-- line is the 0022 body: binding refused when supplied, derived here, fresh database required.
CREATE OR REPLACE FUNCTION public.teka_database_purpose_seal_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  sysid text;
  crev text;
BEGIN
  IF NEW.id IS DISTINCT FROM 1 OR NEW.purpose IS NULL OR NEW.purpose NOT IN ('canonical_local', 'canonical_rehearsal', 'canonical_production') THEN
    RAISE EXCEPTION 'a database purpose is canonical_local, canonical_rehearsal or canonical_production' USING ERRCODE = '23514', CONSTRAINT = 'database_purpose_seal';
  END IF;
  IF NEW.database_name IS NOT NULL OR NEW.system_identifier IS NOT NULL OR NEW.curriculum_revision_id IS NOT NULL
     OR NEW.sealed_by IS NOT NULL OR NEW.sealed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a seal names only its purpose; a supplied or copied binding is refused, never re-bound' USING ERRCODE = '23514', CONSTRAINT = 'database_purpose_seal_binding';
  END IF;
  -- 0023: the production purpose is sealed by the trusted migrator itself (session and current role),
  -- never by a superuser, a BYPASSRLS role or any other role.
  IF NEW.purpose = 'canonical_production'
     AND (current_user::text <> 'teka_migrator' OR session_user::text <> 'teka_migrator'
          OR EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname = current_user AND (r.rolsuper OR r.rolbypassrls))) THEN
    RAISE EXCEPTION 'the production purpose is sealed by teka_migrator only' USING ERRCODE = '23514', CONSTRAINT = 'database_purpose_seal';
  END IF;
  LOCK TABLE public.auth_user, public.auth_session, public.staff_role_grant, public.monthly_package, public.package_revision, public.owner_decision,
             public.published_lesson, public.editorial_media, public.editorial_asset_descriptor, public.mail_outbox, public.audit_event IN SHARE MODE;
  SELECT c.system_identifier::text INTO sysid FROM pg_catalog.pg_control_system() AS c;
  NEW.database_name := pg_catalog.current_database();
  NEW.system_identifier := sysid;
  NEW.sealed_by := current_user::text;
  NEW.sealed_at := pg_catalog.clock_timestamp();
  IF (NEW.purpose = 'canonical_local' AND NEW.database_name <> 'teka_dev')
     OR (NEW.purpose = 'canonical_rehearsal' AND NEW.database_name !~ '^teka_(test|e2e)_[a-z0-9_]{6,48}$')
     OR (NEW.purpose = 'canonical_production' AND NEW.database_name <> 'teka_production') THEN
    RAISE EXCEPTION 'this database name cannot carry this purpose' USING ERRCODE = '23514', CONSTRAINT = 'database_purpose_seal';
  END IF;
  SELECT r.id INTO crev FROM public.curriculum_revision r WHERE r.sealed ORDER BY r.imported_at DESC LIMIT 1;
  IF crev IS NULL OR (SELECT count(g.id) FROM public.staff_guard g) <> 1 THEN
    RAISE EXCEPTION 'a purpose is sealed after the accepted curriculum import' USING ERRCODE = '23514', CONSTRAINT = 'database_purpose_fresh';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auth_user) OR EXISTS (SELECT 1 FROM public.auth_session) OR EXISTS (SELECT 1 FROM public.staff_role_grant)
     OR EXISTS (SELECT 1 FROM public.monthly_package) OR EXISTS (SELECT 1 FROM public.package_revision) OR EXISTS (SELECT 1 FROM public.lesson_revision)
     OR EXISTS (SELECT 1 FROM public.owner_decision) OR EXISTS (SELECT 1 FROM public.published_lesson) OR EXISTS (SELECT 1 FROM public.editorial_media)
     OR EXISTS (SELECT 1 FROM public.editorial_asset_descriptor) OR EXISTS (SELECT 1 FROM public.editorial_workflow_event)
     OR EXISTS (SELECT 1 FROM public.mail_outbox) OR EXISTS (SELECT 1 FROM public.audit_event) OR EXISTS (SELECT 1 FROM public.learning_test_clock) THEN
    RAISE EXCEPTION 'a purpose is sealed only on a fresh database' USING ERRCODE = '23514', CONSTRAINT = 'database_purpose_fresh';
  END IF;
  NEW.curriculum_revision_id := crev;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- 3. Class and scope helpers (SECURITY INVOKER; CREATE OR REPLACE keeps owner and ACL) -----------
-- The 0022 body plus ONE branch: a valid production seal on teka_production.
CREATE OR REPLACE FUNCTION public.teka_database_purpose_class() RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  n bigint;
  p record;
  sysid text;
BEGIN
  SELECT count(x.id) INTO n FROM public.database_purpose x;
  IF n = 0 THEN
    RETURN CASE WHEN public.teka_is_disposable_database() THEN 'fictional_fixture' ELSE 'closed' END;
  END IF;
  IF n <> 1 THEN
    RETURN 'closed';
  END IF;
  SELECT x.id, x.purpose, x.database_name, x.system_identifier INTO p FROM public.database_purpose x;
  SELECT c.system_identifier::text INTO sysid FROM pg_catalog.pg_control_system() AS c;
  IF p.id IS DISTINCT FROM 1 OR p.database_name IS DISTINCT FROM pg_catalog.current_database() OR p.system_identifier IS DISTINCT FROM sysid THEN
    RETURN 'closed';
  END IF;
  IF p.purpose = 'canonical_local' AND p.database_name = 'teka_dev' THEN
    RETURN 'canonical_local';
  END IF;
  IF p.purpose = 'canonical_rehearsal' AND p.database_name ~ '^teka_(test|e2e)_[a-z0-9_]{6,48}$' THEN
    RETURN 'canonical_rehearsal';
  END IF;
  IF p.purpose = 'canonical_production' AND p.database_name = 'teka_production' THEN
    RETURN 'canonical_production';
  END IF;
  RETURN 'closed';
END;
$$;
--> statement-breakpoint
-- The 0022 body with the production scope added to the accepted canonical scopes.
CREATE OR REPLACE FUNCTION public.teka_manifest_execution_scope(m jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(m) IS DISTINCT FROM 'object' THEN NULL
    WHEN m->>'contentOrigin' = 'fictional_fixture' AND NOT (m ? 'executionScope') THEN 'fictional_fixture'
    WHEN m->>'contentOrigin' = 'canonical' AND pg_catalog.jsonb_typeof(m->'executionScope') = 'string'
         AND m->>'executionScope' IN ('canonical_local', 'canonical_rehearsal', 'canonical_production') THEN m->>'executionScope'
  END
$$;
--> statement-breakpoint

-- 4. Replaced invoker helpers / trigger functions (CREATE OR REPLACE: owner and ACL kept) --------
-- 4a. Family availability: the 0022 body plus ONE provenance branch, the production triple (an
-- owner_acceptance, a canonical_production manifest, a canonical_production database). The attestation
-- is guaranteed at commit (0018 / 0022 deferred trigger) and scope-checked at insert (section 6), so
-- this helper reads no new table (teka_authz, which calls it, gains no privilege).
CREATE OR REPLACE FUNCTION public.teka_lesson_revision_is_publishable(rev uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.lesson_revision l
      JOIN public.package_revision pr ON pr.id = l.package_revision_id
      JOIN public.owner_decision d ON d.package_revision_id = pr.id
      JOIN public.curriculum_revision cr ON cr.id = l.curriculum_revision_id AND cr.sealed
     WHERE l.id = rev
       AND (d.visibility_scope = 'family_app'
            OR EXISTS (SELECT 1 FROM public.owner_visibility_change v
                        WHERE v.owner_decision_id = d.id AND v.package_revision_id = pr.id AND v.to_scope = 'family_app'))
       AND d.bound_manifest_sha256 = pr.manifest_sha256
       AND (d.decision = 'accepted'
            OR (d.decision = 'accepted_subset' AND EXISTS (
                  SELECT 1 FROM pg_catalog.jsonb_array_elements(d.accepted_scope) s WHERE s->>'level' = l.level AND s->>'date' = l.lesson_date::text)))
       AND ((l.content_origin = 'canonical' AND d.decision_kind = 'owner_acceptance'
             AND public.teka_manifest_execution_scope(pr.manifest) = 'canonical_local' AND public.teka_database_purpose_class() = 'canonical_local')
            OR (l.content_origin = 'canonical' AND d.decision_kind = 'owner_acceptance'
             AND public.teka_manifest_execution_scope(pr.manifest) = 'canonical_production' AND public.teka_database_purpose_class() = 'canonical_production')
            OR (l.content_origin = 'canonical' AND d.decision_kind = 'rehearsal_authorization'
             AND public.teka_manifest_execution_scope(pr.manifest) = 'canonical_rehearsal' AND public.teka_database_purpose_class() = 'canonical_rehearsal')
            OR (l.content_origin = 'fictional_fixture' AND d.decision_kind = 'fixture_authorization'
             AND public.teka_manifest_execution_scope(pr.manifest) = 'fictional_fixture' AND public.teka_database_purpose_class() = 'fictional_fixture'))
       AND NOT EXISTS (SELECT 1 FROM public.package_revision newer WHERE newer.package_id = pr.package_id AND newer.revision_no > pr.revision_no)
       AND l.content_sha256 = public.teka_jsonb_sha256(l.content)
       AND pr.manifest_sha256 = public.teka_jsonb_sha256(pr.manifest)
       AND coalesce((SELECT e.kind FROM public.editorial_publication_event e
                      WHERE e.lesson_revision_id = l.id AND e.kind IN ('withdrawn', 'restored')
                      ORDER BY e.id DESC LIMIT 1), 'restored') <> 'withdrawn'
  )
$$;
--> statement-breakpoint
-- 4b. The actor helper: the 0022 body; the production class is an OPEN class (every other check,
-- the MFA staff session, the roles and the consumed password_totp step-up, is unchanged).
CREATE OR REPLACE FUNCTION public.teka_editorial_actor(p_roles text[], p_proof boolean,
  OUT a_user uuid, OUT a_session uuid, OUT a_role text, OUT a_epoch bigint, OUT a_now timestamptz, OUT a_step_up uuid, OUT a_step_up_verified timestamptz)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  c record;
  f record;
BEGIN
  SELECT * INTO c FROM public.teka_editorial_context();
  IF c.o_user IS NULL THEN
    PERFORM public.teka_editorial_refuse('editorial_unauthenticated');
  END IF;
  IF public.teka_database_purpose_class() NOT IN ('fictional_fixture', 'canonical_rehearsal', 'canonical_local', 'canonical_production') THEN
    PERFORM public.teka_editorial_refuse('editorial_scope_closed');
  END IF;
  a_user := c.o_user;
  a_session := c.o_session;
  a_now := pg_catalog.clock_timestamp();
  SELECT * INTO f FROM public.teka_editorial_session_facts(a_user, a_session, a_now);
  IF f.f_status <> 'ok' THEN
    PERFORM public.teka_editorial_refuse(f.f_status);
  END IF;
  IF NOT (f.f_roles && p_roles) THEN
    PERFORM public.teka_editorial_refuse('editorial_forbidden');
  END IF;
  -- The capability attributed to the row: the pedagogical role when the operation accepts it.
  a_role := CASE WHEN 'pedagogical_admin' = ANY (p_roles) AND 'pedagogical_admin' = ANY (f.f_roles) THEN 'pedagogical_admin' ELSE 'editorial_owner' END;
  a_epoch := f.f_epoch;
  IF p_proof THEN
    UPDATE public.auth_step_up SET consumed_at = a_now
     WHERE id = (SELECT p.id FROM public.auth_step_up p
                  WHERE p.session_id = a_session AND p.user_id = a_user AND p.consumed_at IS NULL AND p.security_epoch = a_epoch
                    AND p.method = 'password_totp' AND p.verified_at <= a_now AND p.verified_at >= a_now - interval '600 seconds'
                  ORDER BY p.verified_at DESC LIMIT 1)
       AND consumed_at IS NULL
    RETURNING id, verified_at INTO a_step_up, a_step_up_verified;
    IF a_step_up IS NULL THEN
      PERFORM public.teka_editorial_refuse('editorial_step_up_required');
    END IF;
  END IF;
END;
$$;
--> statement-breakpoint
-- 4c. Month gating: the 0022 body with the production mapping (want_scope = the class,
-- want_kind = owner_acceptance). The previous month is still derived from the sealed projection.
CREATE OR REPLACE FUNCTION public.teka_editorial_previous_month_accepted(p_origin text, p_year text, p_crev text, p_month text, p_levels text[]) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  lvl text;
  prev text;
  cls text := public.teka_database_purpose_class();
  want_scope text;
  want_kind text;
BEGIN
  want_scope := CASE WHEN p_origin = 'fictional_fixture' AND cls = 'fictional_fixture' THEN 'fictional_fixture'
                     WHEN p_origin = 'canonical' AND cls IN ('canonical_local', 'canonical_rehearsal', 'canonical_production') THEN cls END;
  want_kind := CASE want_scope WHEN 'fictional_fixture' THEN 'fixture_authorization' WHEN 'canonical_rehearsal' THEN 'rehearsal_authorization'
                               WHEN 'canonical_local' THEN 'owner_acceptance' WHEN 'canonical_production' THEN 'owner_acceptance' END;
  FOREACH lvl IN ARRAY p_levels LOOP
    SELECT max(s.month) INTO prev FROM public.lesson_slot s WHERE s.curriculum_revision_id = p_crev AND s.level = lvl AND s.month < p_month;
    CONTINUE WHEN prev IS NULL;
    IF want_kind IS NULL OR NOT EXISTS (
      SELECT 1
        FROM public.monthly_package q
        JOIN LATERAL (SELECT r.id, r.manifest_sha256, r.manifest FROM public.package_revision r WHERE r.package_id = q.id ORDER BY r.revision_no DESC LIMIT 1) lr ON true
        JOIN public.owner_decision d ON d.package_revision_id = lr.id
       WHERE q.academic_year_id = p_year AND q.content_origin = p_origin AND q.month = prev AND lvl = ANY (q.levels)
         AND d.bound_manifest_sha256 = lr.manifest_sha256
         AND d.decision_kind = want_kind
         AND public.teka_manifest_execution_scope(lr.manifest) = want_scope
         AND (d.decision = 'accepted' OR (d.decision = 'accepted_subset'
              AND EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(d.accepted_scope) s WHERE s->>'level' = lvl)))
    ) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;
--> statement-breakpoint
-- 4d. Descriptors: the 0022 body; the genuine-content branch covers canonical_local AND
-- canonical_production (no reserved marker); rehearsal and fixture branches unchanged.
CREATE OR REPLACE FUNCTION public.teka_editorial_descriptor_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cls text := public.teka_database_purpose_class();
BEGIN
  IF NEW.descriptor_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(public.teka_editorial_descriptor_doc(NEW.media_sha256, NEW.media_type, NEW.content_origin,
       NEW.alt_fr, NEW.provenance_kind, NEW.provenance_reference, NEW.licence)) THEN
    RAISE EXCEPTION 'descriptor SHA-256 mismatch' USING ERRCODE = '23514', CONSTRAINT = 'editorial_asset_descriptor_sha_bound';
  END IF;
  IF NEW.content_origin = 'fictional_fixture' THEN
    IF NOT public.teka_is_disposable_database() OR cls <> 'fictional_fixture' THEN
      RAISE EXCEPTION 'fictional fixture content exists only in a strictly disposable database without a sealed purpose' USING ERRCODE = '42501';
    END IF;
    IF NEW.alt_fr !~ '^\[FICTIF\] ' OR NEW.provenance_reference !~ '^\[FICTIF\] ' THEN
      RAISE EXCEPTION 'a fixture asset is labelled [FICTIF]' USING ERRCODE = '23514', CONSTRAINT = 'editorial_asset_descriptor_fixture_label';
    END IF;
  ELSE
    IF public.teka_editorial_marker(NEW.alt_fr, true) OR public.teka_editorial_marker(NEW.provenance_reference, true) OR public.teka_editorial_marker(NEW.licence, true) THEN
      RAISE EXCEPTION 'canonical content never carries the fixture label' USING ERRCODE = '23514', CONSTRAINT = 'editorial_asset_descriptor_fixture_label';
    END IF;
    IF cls = 'canonical_rehearsal' THEN
      IF NEW.alt_fr !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR NEW.provenance_reference !~ '^\[ESSAI SYNTHÉTIQUE\] ' THEN
        RAISE EXCEPTION 'a rehearsal asset is labelled [ESSAI SYNTHÉTIQUE]' USING ERRCODE = '23514', CONSTRAINT = 'editorial_asset_descriptor_rehearsal_label';
      END IF;
    ELSIF cls IN ('canonical_local', 'canonical_production') THEN
      IF public.teka_editorial_marker(NEW.alt_fr, false) OR public.teka_editorial_marker(NEW.provenance_reference, false) OR public.teka_editorial_marker(NEW.licence, false) THEN
        RAISE EXCEPTION 'canonical content carries no reserved provenance marker' USING ERRCODE = '23514', CONSTRAINT = 'editorial_asset_descriptor_reserved_marker';
      END IF;
    ELSE
      RAISE EXCEPTION 'canonical content needs a valid canonical database purpose' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.created_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 4e. QA gates: the 0022 body; the genuine-content branch (stated attribution, no reserved marker)
-- and the stored declared-review document cover canonical_local AND canonical_production.
CREATE OR REPLACE FUNCTION public.teka_editorial_qa_gate_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r record;
  scope text;
BEGIN
  SELECT x.manifest_sha256, x.content_origin, x.manifest INTO r FROM public.package_revision x WHERE x.id = NEW.package_revision_id;
  IF NEW.manifest_sha256 IS DISTINCT FROM r.manifest_sha256 THEN
    RAISE EXCEPTION 'a QA gate is bound to the manifest of its revision' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_manifest_bound';
  END IF;
  scope := public.teka_manifest_execution_scope(r.manifest);
  IF NEW.method = 'computed' THEN
    -- The technical outcome IS the computed report's; the evidence hash IS the report's hash.
    IF NEW.report->>'manifestSha256' IS DISTINCT FROM r.manifest_sha256 OR NEW.evidence_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.report)
       OR (NEW.outcome = 'pass') IS DISTINCT FROM (NEW.report->>'pass' = 'true') THEN
      RAISE EXCEPTION 'a computed gate states its own report' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_computed_bound';
    END IF;
    IF NEW.attribution IS NOT NULL AND NEW.attribution <> 'computed_system' THEN
      RAISE EXCEPTION 'a computed gate is attributed to the system' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_attribution';
    END IF;
    NEW.attribution := 'computed_system';
  ELSIF NEW.method = 'declared' THEN
    IF r.content_origin = 'fictional_fixture' AND NEW.declaration !~ '^\[FICTIF\] ' THEN
      RAISE EXCEPTION 'a declaration on fictional content is labelled [FICTIF]' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_fixture_label';
    END IF;
    IF scope IN ('fictional_fixture', 'canonical_rehearsal') THEN
      IF scope = 'canonical_rehearsal' AND (NEW.declaration !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR public.teka_editorial_marker(NEW.declaration, true)
                                            OR public.teka_editorial_marker(NEW.evidence_reference, true)) THEN
        RAISE EXCEPTION 'a rehearsal declaration is labelled [ESSAI SYNTHÉTIQUE]' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_rehearsal_label';
      END IF;
      NEW.attribution := 'synthetic_simulation';
    ELSIF scope IN ('canonical_local', 'canonical_production') THEN
      IF NEW.attribution IS NULL OR NEW.attribution NOT IN ('ai_supervisory', 'human_self_attested') THEN
        RAISE EXCEPTION 'a canonical declaration states its attribution' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_attribution';
      END IF;
      IF public.teka_editorial_marker(NEW.declaration, false) OR public.teka_editorial_marker(NEW.evidence_reference, false) THEN
        RAISE EXCEPTION 'canonical content carries no reserved provenance marker' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_reserved_marker';
      END IF;
    ELSE
      RAISE EXCEPTION 'a QA gate needs a valid execution scope' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_execution_scope';
    END IF;
    IF scope = 'fictional_fixture' AND NEW.evidence_document IS NOT NULL THEN
      RAISE EXCEPTION 'a fixture declaration cites external evidence only' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_evidence_document';
    END IF;
    IF scope IN ('canonical_rehearsal', 'canonical_local', 'canonical_production') AND (
         NEW.evidence_document IS NULL
         OR NEW.evidence_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.evidence_document)
         OR NEW.evidence_reference IS DISTINCT FROM 'stored:teka-declared-review/1'
         OR NEW.evidence_document->>'schema' IS DISTINCT FROM 'teka-declared-review/1'
         OR NEW.evidence_document->>'packageRevisionId' IS DISTINCT FROM NEW.package_revision_id::text
         OR NEW.evidence_document->>'manifestSha256' IS DISTINCT FROM NEW.manifest_sha256
         OR NEW.evidence_document->>'executionScope' IS DISTINCT FROM scope
         OR NEW.evidence_document->>'gate' IS DISTINCT FROM NEW.gate
         OR NEW.evidence_document->>'outcome' IS DISTINCT FROM NEW.outcome
         OR NEW.evidence_document->>'declaration' IS DISTINCT FROM NEW.declaration
         OR NEW.evidence_document->>'attribution' IS DISTINCT FROM NEW.attribution
         OR NEW.evidence_document->'declarer'->>'userId' IS DISTINCT FROM NEW.actor_user_id::text
         OR NEW.evidence_document->'declarer'->>'role' IS DISTINCT FROM NEW.actor_role
         OR pg_catalog.jsonb_typeof(NEW.evidence_document->'work') IS DISTINCT FROM 'string'
         OR NEW.evidence_document->'externalReferenceVerified' IS DISTINCT FROM 'false'::jsonb
         OR pg_catalog.jsonb_typeof(NEW.evidence_document->'findings') IS DISTINCT FROM 'array'
         OR public.teka_editorial_doc_marker(NEW.evidence_document - 'declaration', scope = 'canonical_rehearsal')) THEN
      RAISE EXCEPTION 'a canonical-shaped declaration carries its stored review document, bound to this row' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_evidence_document';
    END IF;
  ELSE
    -- The method domain is exactly computed / declared (also the 0017 CHECK of the same name).
    RAISE EXCEPTION 'a QA gate method is computed or declared' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_method_check';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 4f. Visibility change: the 0022 body; the owner's words in canonical_production carry no reserved
-- marker (the canonical_local rule).
CREATE OR REPLACE FUNCTION public.teka_editorial_visibility_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  scope text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.owner_decision d JOIN public.package_revision r ON r.id = d.package_revision_id
     WHERE d.id = NEW.owner_decision_id AND d.package_revision_id = NEW.package_revision_id
       AND d.decision IN ('accepted', 'accepted_subset') AND d.visibility_scope = 'hidden'
       AND d.bound_manifest_sha256 = r.manifest_sha256 AND NEW.bound_manifest_sha256 = r.manifest_sha256
  ) THEN
    RAISE EXCEPTION 'only a hidden acceptance of this exact manifest becomes visible' USING ERRCODE = '23514', CONSTRAINT = 'owner_visibility_change_bound';
  END IF;
  SELECT public.teka_manifest_execution_scope(r.manifest) INTO scope FROM public.package_revision r WHERE r.id = NEW.package_revision_id;
  IF (scope = 'canonical_rehearsal' AND (NEW.owner_words !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR public.teka_editorial_marker(NEW.owner_words, true)))
     OR (scope IN ('canonical_local', 'canonical_production') AND public.teka_editorial_marker(NEW.owner_words, false)) OR scope IS NULL THEN
    RAISE EXCEPTION 'the owner''s words carry the label of their scope' USING ERRCODE = '23514', CONSTRAINT = 'owner_visibility_change_scope_label';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 4g. Lessons: the 0022 body; canonical_production content carries no reserved marker anywhere.
CREATE OR REPLACE FUNCTION public.teka_editorial_lesson_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  scope text;
BEGIN
  SELECT public.teka_manifest_execution_scope(r.manifest) INTO scope FROM public.package_revision r WHERE r.id = NEW.package_revision_id;
  IF scope IS NULL
     OR (scope = 'canonical_rehearsal' AND (coalesce(NEW.content->>'title', '') !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR public.teka_editorial_doc_marker(NEW.content, true)))
     OR (scope IN ('canonical_local', 'canonical_production') AND public.teka_editorial_doc_marker(NEW.content, false)) THEN
    RAISE EXCEPTION 'a lesson carries the provenance label of its scope only' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_scope_label';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 4h. Decisions: the 0022 body; a canonical_production manifest takes the owner_acceptance kind in a
-- canonical_production database only, with the genuine-decision label rule.
CREATE OR REPLACE FUNCTION public.teka_editorial_decision_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  scope text;
BEGIN
  SELECT public.teka_manifest_execution_scope(r.manifest) INTO scope FROM public.package_revision r WHERE r.id = NEW.package_revision_id;
  IF scope IS NULL OR scope IS DISTINCT FROM public.teka_database_purpose_class()
     OR NEW.decision_kind IS DISTINCT FROM (CASE scope WHEN 'fictional_fixture' THEN 'fixture_authorization' WHEN 'canonical_rehearsal' THEN 'rehearsal_authorization'
                                                     WHEN 'canonical_local' THEN 'owner_acceptance' WHEN 'canonical_production' THEN 'owner_acceptance' END) THEN
    RAISE EXCEPTION 'a decision has the kind of its execution scope, in a database of that purpose' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_execution_scope';
  END IF;
  IF scope = 'canonical_rehearsal' AND (NEW.owner_words !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR public.teka_editorial_marker(NEW.owner_words, true) OR NEW.recorded_by_label !~ '^rehearsal:') THEN
    RAISE EXCEPTION 'a rehearsal authorisation is labelled as a simulation' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_rehearsal_label';
  END IF;
  IF scope IN ('canonical_local', 'canonical_production') AND (public.teka_editorial_marker(NEW.owner_words, false) OR NEW.recorded_by_label ~ '^(fixture|rehearsal):') THEN
    RAISE EXCEPTION 'a genuine decision carries no reserved provenance marker' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_reserved_marker';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 4i. Findings: the 0022 body; canonical_production states its attribution and carries no marker.
CREATE OR REPLACE FUNCTION public.teka_editorial_finding_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  scope text;
BEGIN
  SELECT public.teka_manifest_execution_scope(r.manifest) INTO scope FROM public.package_revision r WHERE r.id = NEW.package_revision_id;
  IF scope IN ('fictional_fixture', 'canonical_rehearsal') THEN
    IF scope = 'canonical_rehearsal' AND public.teka_editorial_marker(NEW.body, true) THEN
      RAISE EXCEPTION 'rehearsal content never carries the fixture label' USING ERRCODE = '23514', CONSTRAINT = 'editorial_finding_scope_label';
    END IF;
    NEW.attribution := 'synthetic_simulation';
  ELSIF scope IN ('canonical_local', 'canonical_production') THEN
    IF NEW.attribution IS NULL OR NEW.attribution NOT IN ('ai_supervisory', 'human_self_attested') THEN
      RAISE EXCEPTION 'a canonical finding states its attribution' USING ERRCODE = '23514', CONSTRAINT = 'editorial_finding_attribution';
    END IF;
    IF public.teka_editorial_marker(NEW.body, false) THEN
      RAISE EXCEPTION 'canonical content carries no reserved provenance marker' USING ERRCODE = '23514', CONSTRAINT = 'editorial_finding_scope_label';
    END IF;
  ELSE
    RAISE EXCEPTION 'a finding needs a valid execution scope' USING ERRCODE = '23514', CONSTRAINT = 'editorial_finding_scope_label';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 4j. Free text: the 0022 body; no reserved marker in canonical_production.
CREATE OR REPLACE FUNCTION public.teka_editorial_text_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  scope text;
  txt text;
BEGIN
  IF TG_TABLE_NAME = 'editorial_finding_resolution' THEN
    txt := NEW.note;
  ELSIF TG_TABLE_NAME = 'editorial_workflow_event' THEN
    txt := NEW.note;
  ELSIF TG_TABLE_NAME = 'editorial_publication_event' THEN
    txt := NEW.reason;
  ELSE
    RAISE EXCEPTION 'unexpected table %', TG_TABLE_NAME;
  END IF;
  SELECT public.teka_manifest_execution_scope(r.manifest) INTO scope FROM public.package_revision r WHERE r.id = NEW.package_revision_id;
  IF scope IS NULL OR (scope = 'canonical_rehearsal' AND public.teka_editorial_marker(txt, true)) OR (scope IN ('canonical_local', 'canonical_production') AND public.teka_editorial_marker(txt, false)) THEN
    RAISE EXCEPTION 'editorial text carries the provenance label of its scope only' USING ERRCODE = '23514', CONSTRAINT = 'editorial_text_scope_label';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- 5. Readiness schema level (constant; no data, no privilege on the drizzle journal) -------------
CREATE FUNCTION public.teka_schema_release() RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT '0023_production_purpose'::text
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.teka_schema_release() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.teka_schema_release() TO teka_app;
--> statement-breakpoint

-- 6. Attestation scope guard (BEFORE INSERT, invoker; fires after owner_decision_attestation_guard:
-- its name sorts after it). The attested decision's manifest scope equals the database class; in
-- canonical_production the decision is an owner_acceptance attested by the editorial owner with a
-- consumed step-up proof. Only teka_editorial_decide (teka_editor) inserts attestations.
CREATE FUNCTION public.teka_editorial_attestation_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  scope text;
  kind text;
BEGIN
  SELECT public.teka_manifest_execution_scope(r.manifest), d.decision_kind INTO scope, kind
    FROM public.owner_decision d JOIN public.package_revision r ON r.id = d.package_revision_id
   WHERE d.id = NEW.owner_decision_id AND d.package_revision_id = NEW.package_revision_id;
  IF scope IS NULL OR scope IS DISTINCT FROM public.teka_database_purpose_class() THEN
    RAISE EXCEPTION 'an attestation is recorded in a database of its decision''s execution scope' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_attestation_scope';
  END IF;
  IF scope = 'canonical_production'
     AND (kind IS DISTINCT FROM 'owner_acceptance' OR NEW.actor_role IS DISTINCT FROM 'editorial_owner' OR NEW.step_up_id IS NULL OR NEW.step_up_verified_at IS NULL) THEN
    RAISE EXCEPTION 'a production acceptance is attested by the editorial owner with a fresh step-up' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_attestation_scope';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.teka_editorial_attestation_scope_guard() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER owner_decision_attestation_scope_guard BEFORE INSERT ON public.owner_decision_attestation FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_attestation_scope_guard();
--> statement-breakpoint

-- 7. The five replaced definers (owner teka_editor; the 0019 / 0021 / 0022 mechanism) -----------
GRANT CREATE ON SCHEMA public TO teka_editor;
--> statement-breakpoint
SET LOCAL ROLE teka_editor;
--> statement-breakpoint
-- create_package: the 0022 body; the production class derives the canonical origin (package id
-- without suffix, as canonical_local).
CREATE OR REPLACE FUNCTION public.teka_editorial_create_package(p_month text, p_levels text[]) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  origin text;
  cls text;
  cr record;
  lvl text;
  pkg_id text;
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  IF p_month IS NULL OR p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' OR p_levels IS NULL
     OR NOT (p_levels = ARRAY['PS']::text[] OR p_levels = ARRAY['GS']::text[] OR p_levels = ARRAY['PS', 'GS']::text[]) THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  PERFORM public.teka_editorial_lock_key('month:' || p_month);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['pedagogical_admin'], false);
  cls := public.teka_database_purpose_class();
  origin := CASE WHEN cls = 'fictional_fixture' THEN 'fictional_fixture' WHEN cls IN ('canonical_rehearsal', 'canonical_local', 'canonical_production') THEN 'canonical' END;
  IF origin IS NULL THEN
    PERFORM public.teka_editorial_refuse('editorial_scope_closed');
  END IF;
  SELECT r.id, r.academic_year_id INTO cr FROM public.curriculum_revision r
   WHERE r.sealed AND EXISTS (SELECT 1 FROM public.lesson_slot s WHERE s.curriculum_revision_id = r.id AND s.month = p_month)
   ORDER BY r.imported_at DESC LIMIT 1;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_month_not_in_projection');
  END IF;
  FOREACH lvl IN ARRAY p_levels LOOP
    IF NOT EXISTS (SELECT 1 FROM public.lesson_slot s WHERE s.curriculum_revision_id = cr.id AND s.month = p_month AND s.level = lvl) THEN
      PERFORM public.teka_editorial_refuse('editorial_month_not_in_projection');
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.monthly_package p WHERE p.academic_year_id = cr.academic_year_id AND p.month = p_month AND p.content_origin = origin AND p.levels && p_levels) THEN
    PERFORM public.teka_editorial_refuse('editorial_package_exists');
  END IF;
  IF NOT public.teka_editorial_previous_month_accepted(origin, cr.academic_year_id, cr.id, p_month, p_levels) THEN
    PERFORM public.teka_editorial_refuse('editorial_month_not_started');
  END IF;
  pkg_id := 'TK-PKG-' || p_month || CASE WHEN cardinality(p_levels) = 2 THEN '' ELSE '-' || p_levels[1] END
            || CASE WHEN origin = 'fictional_fixture' THEN '-FICTIF' WHEN cls = 'canonical_rehearsal' THEN '-ESSAI' ELSE '' END;
  INSERT INTO public.monthly_package (id, academic_year_id, curriculum_revision_id, month, levels, content_origin)
  VALUES (pkg_id, cr.academic_year_id, cr.id, p_month, p_levels, origin);
  RETURN pg_catalog.jsonb_build_object('packageId', pkg_id, 'month', p_month, 'levels', pg_catalog.to_jsonb(p_levels), 'contentOrigin', origin,
                                       'executionScope', cls, 'academicYear', cr.academic_year_id, 'curriculumRevisionId', cr.id);
END;
$$;
--> statement-breakpoint
-- import_revision: the 0022 body; the production class derives the canonical origin and takes the
-- genuine-content marker rule on assets and lessons; the manifest states executionScope = the class.
CREATE OR REPLACE FUNCTION public.teka_editorial_import_revision(p_package_id text, p_expected_latest integer, p_lessons jsonb, p_assets jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  pkg record;
  origin text;
  cls text;
  latest integer;
  rev_no integer;
  x jsonb;
  l jsonb;
  act jsonb;
  link jsonb;
  b bytea;
  dims integer[];
  agg bigint := 0;
  media_set text[] := ARRAY[]::text[];
  desc_sha text;
  desc_shas text[] := ARRAY[]::text[];
  assets_m jsonb := '[]'::jsonb;
  lessons_m jsonb := '[]'::jsonb;
  manifest jsonb;
  sha text;
  pr_id uuid;
  lr_id uuid;
  report jsonb;
  declaration text;
  rules constant text := 'teka-lesson-rules/2';
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  IF p_package_id IS NULL OR p_package_id !~ '^TK-PKG-[0-9]{4}-(0[1-9]|1[0-2])(-[A-Z0-9]+)*$' THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || p_package_id);
  -- Another package importing the same bytes is waited for HERE, before the fresh clock: the
  -- actor's session lifetime is judged after that wait, and no later statement waits again.
  PERFORM public.teka_editorial_lock_media(p_assets);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['pedagogical_admin'], false);
  cls := public.teka_database_purpose_class();
  origin := CASE WHEN cls = 'fictional_fixture' THEN 'fictional_fixture' WHEN cls IN ('canonical_rehearsal', 'canonical_local', 'canonical_production') THEN 'canonical' END;
  IF origin IS NULL THEN
    PERFORM public.teka_editorial_refuse('editorial_scope_closed');
  END IF;
  SELECT p.id, p.academic_year_id, p.curriculum_revision_id, p.month, p.levels, p.content_origin INTO pkg FROM public.monthly_package p WHERE p.id = p_package_id;
  IF NOT FOUND OR pkg.content_origin <> origin THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  IF NOT public.teka_editorial_previous_month_accepted(origin, pkg.academic_year_id, pkg.curriculum_revision_id, pkg.month, pkg.levels) THEN
    PERFORM public.teka_editorial_refuse('editorial_month_not_started');
  END IF;
  SELECT coalesce(max(r.revision_no), 0) INTO latest FROM public.package_revision r WHERE r.package_id = p_package_id;
  IF p_expected_latest IS DISTINCT FROM latest THEN
    PERFORM public.teka_editorial_refuse('editorial_revision_not_latest');
  END IF;
  rev_no := latest + 1;
  IF pg_catalog.jsonb_typeof(p_lessons) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(p_lessons) NOT BETWEEN 1 AND 64
     OR pg_catalog.jsonb_typeof(p_assets) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(p_assets) > 8 THEN
    PERFORM public.teka_editorial_refuse('editorial_import_invalid');
  END IF;
  -- Assets first: <= 8, <= 512 KiB each, <= 2 MiB together, the hash of the ACTUAL bytes, a
  -- well-formed single-frame header of the declared type and size; the labels of the scope.
  FOR x IN SELECT e FROM pg_catalog.jsonb_array_elements(p_assets) e LOOP
    IF (CASE WHEN pg_catalog.jsonb_typeof(x) = 'object'
            THEN (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(x) k)
                 IS DISTINCT FROM ARRAY['altFr', 'bytesBase64', 'height', 'licence', 'mediaSha256', 'mediaType', 'provenanceKind', 'provenanceReference', 'width']
            ELSE true END)
       OR coalesce(x->>'bytesBase64', '') !~ '^[A-Za-z0-9+/]+={0,2}$' OR pg_catalog.length(x->>'bytesBase64') > 700000
       OR coalesce(x->>'width', '') !~ '^[0-9]{1,4}$' OR coalesce(x->>'height', '') !~ '^[0-9]{1,4}$'
       OR coalesce(x->>'mediaType', '') NOT IN ('image/png', 'image/jpeg', 'image/webp')
       OR pg_catalog.jsonb_typeof(x->'altFr') IS DISTINCT FROM 'string' OR pg_catalog.jsonb_typeof(x->'provenanceReference') IS DISTINCT FROM 'string'
       OR coalesce(x->>'provenanceKind', '') NOT IN ('codex_generated', 'licensed')
       OR pg_catalog.jsonb_typeof(x->'licence') NOT IN ('string', 'null') THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_invalid');
    END IF;
    b := pg_catalog.decode(x->>'bytesBase64', 'base64');
    agg := agg + pg_catalog.octet_length(b);
    IF pg_catalog.octet_length(b) > 524288 OR agg > 2097152 THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_too_large');
    END IF;
    IF pg_catalog.encode(pg_catalog.sha256(b), 'hex') IS DISTINCT FROM x->>'mediaSha256' OR (x->>'mediaSha256') = ANY (media_set) THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_invalid');
    END IF;
    dims := public.teka_editorial_raster_dims(b, x->>'mediaType');
    IF dims IS NULL OR dims[1] <> (x->>'width')::integer OR dims[2] <> (x->>'height')::integer
       OR dims[1] > 2048 OR dims[2] > 2048 OR dims[1]::bigint * dims[2] > 4194304 THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_invalid');
    END IF;
    media_set := media_set || (x->>'mediaSha256');
    -- Its media key is held (teka_editorial_lock_media): this conflict never waits.
    INSERT INTO public.editorial_media (sha256, media_type, byte_size, width, height, bytes)
    VALUES (x->>'mediaSha256', x->>'mediaType', pg_catalog.octet_length(b), dims[1], dims[2], b)
    ON CONFLICT (sha256) DO NOTHING;
    IF NOT EXISTS (SELECT 1 FROM public.editorial_media m WHERE m.sha256 = x->>'mediaSha256' AND m.media_type = x->>'mediaType') THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_invalid');
    END IF;
    IF origin = 'fictional_fixture' AND ((x->>'altFr') !~ '^\[FICTIF\] ' OR (x->>'provenanceReference') !~ '^\[FICTIF\] ') THEN
      PERFORM public.teka_editorial_refuse('editorial_fixture_label_required');
    END IF;
    IF cls = 'canonical_rehearsal' AND ((x->>'altFr') !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR (x->>'provenanceReference') !~ '^\[ESSAI SYNTHÉTIQUE\] '
                                        OR public.teka_editorial_marker(x->>'altFr', true) OR public.teka_editorial_marker(x->>'provenanceReference', true)
                                        OR public.teka_editorial_marker(x->>'licence', true)) THEN
      PERFORM public.teka_editorial_refuse('editorial_rehearsal_label_required');
    END IF;
    IF cls IN ('canonical_local', 'canonical_production') AND (public.teka_editorial_marker(x->>'altFr', false) OR public.teka_editorial_marker(x->>'provenanceReference', false)
                                    OR public.teka_editorial_marker(x->>'licence', false)) THEN
      PERFORM public.teka_editorial_refuse('editorial_reserved_marker');
    END IF;
    IF pg_catalog.char_length(pg_catalog.btrim(x->>'altFr')) NOT BETWEEN 1 AND 300 OR pg_catalog.char_length(pg_catalog.btrim(x->>'provenanceReference')) NOT BETWEEN 1 AND 300
       OR ((x->>'provenanceKind') = 'licensed') <> (x->>'licence' IS NOT NULL)
       OR (x->>'licence' IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(x->>'licence')) NOT BETWEEN 1 AND 300) THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_invalid');
    END IF;
    desc_sha := public.teka_jsonb_sha256(public.teka_editorial_descriptor_doc(x->>'mediaSha256', x->>'mediaType', origin, x->>'altFr', x->>'provenanceKind',
                                                                             x->>'provenanceReference', x->>'licence'));
    INSERT INTO public.editorial_asset_descriptor (media_sha256, media_type, content_origin, alt_fr, provenance_kind, provenance_reference, licence, descriptor_sha256, created_by_user_id)
    VALUES (x->>'mediaSha256', x->>'mediaType', origin, x->>'altFr', x->>'provenanceKind', x->>'provenanceReference', x->>'licence', desc_sha, a.a_user)
    ON CONFLICT (descriptor_sha256) DO NOTHING;
    desc_shas := desc_shas || desc_sha;
    assets_m := assets_m || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('descriptorSha256', desc_sha, 'mediaSha256', x->>'mediaSha256'));
  END LOOP;
  -- Lessons: of this package's month and levels, an eligible slot of its sealed projection,
  -- the server's origin and year, every structural rule, illustrations among these assets, and
  -- the labels of the scope.
  FOR l IN SELECT e FROM pg_catalog.jsonb_array_elements(p_lessons) e LOOP
    IF pg_catalog.jsonb_typeof(l) IS DISTINCT FROM 'object' OR NOT coalesce(l->>'level', '') = ANY (pkg.levels)
       OR coalesce(l->>'date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR pg_catalog.substr(l->>'date', 1, 7) <> pkg.month
       OR l->>'contentOrigin' IS DISTINCT FROM origin OR l->>'academicYear' IS DISTINCT FROM pkg.academic_year_id THEN
      PERFORM public.teka_editorial_refuse('editorial_import_invalid');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.lesson_slot s WHERE s.curriculum_revision_id = pkg.curriculum_revision_id AND s.level = l->>'level' AND s.date::text = l->>'date') THEN
      PERFORM public.teka_editorial_refuse('editorial_import_invalid');
    END IF;
    IF cardinality(public.teka_editorial_lesson_issues(l, pkg.curriculum_revision_id, l->>'level', (l->>'date')::date, rules)) > 0
       OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(coalesce(l->'illustrations', '[]'::jsonb)) i WHERE NOT (i->>'mediaSha256') = ANY (media_set)) THEN
      PERFORM public.teka_editorial_refuse('editorial_import_invalid');
    END IF;
    IF cls = 'canonical_rehearsal' AND (coalesce(l->>'title', '') !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR public.teka_editorial_doc_marker(l, true)) THEN
      PERFORM public.teka_editorial_refuse('editorial_rehearsal_label_required');
    END IF;
    IF cls IN ('canonical_local', 'canonical_production') AND public.teka_editorial_doc_marker(l, false) THEN
      PERFORM public.teka_editorial_refuse('editorial_reserved_marker');
    END IF;
    lessons_m := lessons_m || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('level', l->>'level', 'date', l->>'date', 'contentSha256', public.teka_jsonb_sha256(l)));
  END LOOP;
  IF (SELECT count(*) FROM pg_catalog.jsonb_array_elements(lessons_m)) <> (SELECT count(DISTINCT (e->>'level', e->>'date')) FROM pg_catalog.jsonb_array_elements(lessons_m) e) THEN
    PERFORM public.teka_editorial_refuse('editorial_import_invalid');
  END IF;
  manifest := pg_catalog.jsonb_build_object(
    'packageId', p_package_id, 'revisionNo', rev_no, 'contentOrigin', origin, 'curriculumRevisionId', pkg.curriculum_revision_id,
    'month', pkg.month, 'levels', pg_catalog.to_jsonb(pkg.levels), 'lessonRules', rules,
    'lessons', (SELECT pg_catalog.jsonb_agg(e ORDER BY e->>'level', e->>'date') FROM pg_catalog.jsonb_array_elements(lessons_m) e),
    'assets', (SELECT coalesce(pg_catalog.jsonb_agg(e ORDER BY e->>'descriptorSha256'), '[]'::jsonb) FROM pg_catalog.jsonb_array_elements(assets_m) e))
    || CASE WHEN origin = 'canonical' THEN pg_catalog.jsonb_build_object('executionScope', cls) ELSE '{}'::jsonb END;
  sha := public.teka_jsonb_sha256(manifest);
  INSERT INTO public.package_revision (package_id, content_origin, curriculum_revision_id, academic_year_id, revision_no, manifest, manifest_sha256)
  VALUES (p_package_id, origin, pkg.curriculum_revision_id, pkg.academic_year_id, rev_no, manifest, sha)
  RETURNING id INTO pr_id;
  INSERT INTO public.editorial_revision_asset (package_revision_id, descriptor_id, descriptor_sha256, media_sha256)
  SELECT pr_id, d.id, d.descriptor_sha256, d.media_sha256 FROM public.editorial_asset_descriptor d WHERE d.descriptor_sha256 = ANY (desc_shas);
  FOR l IN SELECT e FROM pg_catalog.jsonb_array_elements(p_lessons) e ORDER BY e->>'level', e->>'date' LOOP
    INSERT INTO public.lesson_revision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, level, lesson_date, content, content_sha256, activity_count)
    VALUES (pr_id, p_package_id, origin, pkg.curriculum_revision_id, pkg.academic_year_id, l->>'level', (l->>'date')::date, l, public.teka_jsonb_sha256(l),
            pg_catalog.jsonb_array_length(l->'activities'))
    RETURNING id INTO lr_id;
    FOR act IN SELECT e FROM pg_catalog.jsonb_array_elements(l->'activities') e LOOP
      INSERT INTO public.lesson_activity (lesson_revision_id, activity_index, kind, optional, minutes)
      VALUES (lr_id, (act->>'index')::smallint, act->>'kind', (act->>'optional')::boolean, (act->>'minutes')::smallint);
      FOR link IN SELECT e FROM pg_catalog.jsonb_array_elements(act->'competencies') e LOOP
        INSERT INTO public.lesson_activity_competency (lesson_revision_id, activity_index, curriculum_revision_id, level, lesson_date, tag_kind, competency_id)
        VALUES (lr_id, (act->>'index')::smallint, pkg.curriculum_revision_id, l->>'level', (l->>'date')::date, link->>'tagKind', link->>'competencyId');
      END LOOP;
    END LOOP;
  END LOOP;
  INSERT INTO public.editorial_workflow_event (package_revision_id, from_state, to_state, manifest_sha256, actor_user_id, actor_role)
  VALUES (pr_id, NULL, 'draft', sha, a.a_user, a.a_role);
  report := public.teka_editorial_technical_report(pr_id);
  declaration := CASE WHEN origin = 'fictional_fixture' THEN '[FICTIF] ' WHEN cls = 'canonical_rehearsal' THEN '[ESSAI SYNTHÉTIQUE] ' ELSE '' END
    || 'Rapport technique calculé par la base de données (schéma, couverture, empreintes, médias) ; ce n’est pas une validation pédagogique.';
  INSERT INTO public.editorial_qa_gate (package_revision_id, manifest_sha256, gate, outcome, method, evidence_sha256, evidence_reference, declaration, report, actor_user_id, actor_role, attribution)
  VALUES (pr_id, sha, 'technical', CASE WHEN report->>'pass' = 'true' THEN 'pass' ELSE 'fail' END, 'computed', public.teka_jsonb_sha256(report),
          'computed:teka_editorial_technical_report/1', declaration, report, a.a_user, a.a_role, 'computed_system');
  RETURN pg_catalog.jsonb_build_object('packageId', p_package_id, 'packageRevisionId', pr_id, 'revisionNo', rev_no, 'manifestSha256', sha,
                                       'contentOrigin', origin, 'executionScope', CASE WHEN origin = 'canonical' THEN cls ELSE 'fictional_fixture' END,
                                       'lessonCount', pg_catalog.jsonb_array_length(lessons_m),
                                       'assetCount', pg_catalog.jsonb_array_length(assets_m), 'technicalGate', report->>'pass' = 'true',
                                       'supersededRevisionNo', CASE WHEN latest > 0 THEN latest END);
END;
$$;
--> statement-breakpoint
-- THE DECISION: the 0022 body; a canonical_production manifest takes the owner_acceptance kind (in a
-- canonical_production database only: scope = class) and the genuine-decision words rule. Lock order,
-- fresh password_totp step-up consumed in the actor helper, stale-presentation and blocking-finding
-- checks, attestation and publication are unchanged.
CREATE OR REPLACE FUNCTION public.teka_editorial_decide(p_presentation uuid, p_sha text, p_decision text, p_scope jsonb, p_visibility text, p_owner_words text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pres record;
  pkg text;
  dec_id uuid;
  published integer := 0;
  op uuid;
  scope text;
  kind text;
BEGIN
  PERFORM public.teka_editorial_lock_actor(true);
  IF p_decision IS NULL OR p_decision NOT IN ('accepted', 'rejected', 'accepted_subset') OR p_visibility IS NULL OR p_visibility NOT IN ('family_app', 'hidden')
     OR (p_decision = 'rejected' AND p_visibility <> 'hidden') OR (p_decision = 'accepted_subset') <> (p_scope IS NOT NULL) THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  PERFORM public.teka_editorial_check_lessons(p_scope);
  IF p_owner_words IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_owner_words)) NOT BETWEEN 1 AND 2000 THEN
    PERFORM public.teka_editorial_refuse('editorial_owner_words_required');
  END IF;
  SELECT r.package_id INTO pkg FROM public.editorial_presentation p JOIN public.package_revision r ON r.id = p.package_revision_id WHERE p.id = p_presentation;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_presentation_invalid');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || pkg);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['editorial_owner'], true);
  SELECT p.id, p.package_revision_id, p.manifest_sha256, p.presented_to_user_id, p.session_id, p.presented_at, p.summary INTO pres
    FROM public.editorial_presentation p WHERE p.id = p_presentation;
  IF pres.presented_to_user_id <> a.a_user OR pres.session_id <> a.a_session THEN
    PERFORM public.teka_editorial_refuse('editorial_presentation_invalid');
  END IF;
  SELECT * INTO t FROM public.teka_editorial_target(pres.package_revision_id, p_sha, true);
  IF pres.manifest_sha256 <> t.t_sha THEN
    PERFORM public.teka_editorial_refuse('editorial_presentation_invalid');
  END IF;
  scope := public.teka_manifest_execution_scope(t.t_manifest);
  kind := CASE scope WHEN 'fictional_fixture' THEN 'fixture_authorization' WHEN 'canonical_rehearsal' THEN 'rehearsal_authorization' WHEN 'canonical_local' THEN 'owner_acceptance'
                     WHEN 'canonical_production' THEN 'owner_acceptance' END;
  IF kind IS NULL OR scope IS DISTINCT FROM public.teka_database_purpose_class() THEN
    PERFORM public.teka_editorial_refuse('editorial_scope_closed');
  END IF;
  IF t.t_state IS DISTINCT FROM 'ready_for_owner' OR EXISTS (SELECT 1 FROM public.owner_decision d WHERE d.package_revision_id = pres.package_revision_id) THEN
    PERFORM public.teka_editorial_refuse('editorial_state_conflict');
  END IF;
  -- What the owner saw must still be the whole story: no gate, finding or resolution since, on
  -- the revision or anywhere in its finding lineage (the review-evidence digest re-computed now
  -- must equal the one shown; the recorded_at checks are kept as a second, independent test).
  IF EXISTS (SELECT 1 FROM public.editorial_qa_gate q WHERE q.package_revision_id = pres.package_revision_id AND q.recorded_at > pres.presented_at)
     OR EXISTS (SELECT 1 FROM public.teka_editorial_lineage_findings(pres.package_revision_id) l JOIN public.editorial_finding f ON f.id = l.finding_id
                 WHERE f.recorded_at > pres.presented_at)
     OR EXISTS (SELECT 1 FROM public.teka_editorial_lineage_findings(pres.package_revision_id) l JOIN public.editorial_finding_resolution x ON x.finding_id = l.finding_id
                 WHERE x.recorded_at > pres.presented_at)
     OR pres.summary->>'reviewEvidenceSha256' IS DISTINCT FROM public.teka_jsonb_sha256(public.teka_editorial_review_evidence(pres.package_revision_id)) THEN
    PERFORM public.teka_editorial_refuse('editorial_presentation_stale');
  END IF;
  -- An acceptance never leaves a blocking finding of the lineage open (a rejection may).
  IF p_decision <> 'rejected' AND EXISTS (SELECT 1 FROM public.teka_editorial_lineage_findings(pres.package_revision_id) l WHERE l.severity = 'blocking' AND l.is_open) THEN
    PERFORM public.teka_editorial_refuse('editorial_open_blocking_findings');
  END IF;
  IF p_scope IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_scope) s
                                       WHERE NOT EXISTS (SELECT 1 FROM public.lesson_revision l WHERE l.package_revision_id = pres.package_revision_id
                                                           AND l.level = s->>'level' AND l.lesson_date::text = s->>'date')) THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  IF t.t_origin = 'fictional_fixture' AND p_owner_words !~ '^\[FICTIF\] ' THEN
    PERFORM public.teka_editorial_refuse('editorial_fixture_label_required');
  END IF;
  IF scope = 'canonical_rehearsal' AND (p_owner_words !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR public.teka_editorial_marker(p_owner_words, true)) THEN
    PERFORM public.teka_editorial_refuse('editorial_rehearsal_label_required');
  END IF;
  IF scope IN ('canonical_local', 'canonical_production') AND public.teka_editorial_marker(p_owner_words, false) THEN
    PERFORM public.teka_editorial_refuse('editorial_reserved_marker');
  END IF;
  INSERT INTO public.owner_decision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, decision_kind, decision, accepted_scope,
                                     owner_words, bound_manifest_sha256, visibility_scope, recorded_by_label, decided_on)
  VALUES (pres.package_revision_id, t.t_package, t.t_origin, t.t_crev, t.t_year, kind,
          p_decision, p_scope, p_owner_words, t.t_sha, p_visibility,
          CASE scope WHEN 'fictional_fixture' THEN 'fixture:editorial_owner' WHEN 'canonical_rehearsal' THEN 'rehearsal:editorial_owner' ELSE 'editorial_owner' END,
          (a.a_now AT TIME ZONE 'Africa/Kinshasa')::date)
  RETURNING id INTO dec_id;
  INSERT INTO public.owner_decision_attestation (owner_decision_id, package_revision_id, presentation_id, actor_user_id, actor_role, session_id, security_epoch,
                                                 step_up_id, step_up_verified_at, decided_at, bound_manifest_sha256)
  VALUES (dec_id, pres.package_revision_id, pres.id, a.a_user, 'editorial_owner', a.a_session, a.a_epoch, a.a_step_up, a.a_step_up_verified, a.a_now, t.t_sha);
  INSERT INTO public.editorial_workflow_event (package_revision_id, from_state, to_state, manifest_sha256, actor_user_id, actor_role)
  VALUES (pres.package_revision_id, 'ready_for_owner', CASE WHEN p_decision = 'rejected' THEN 'owner_rejected' ELSE 'owner_accepted' END, t.t_sha, a.a_user, 'editorial_owner');
  IF p_decision <> 'rejected' AND p_visibility = 'family_app' THEN
    op := pg_catalog.gen_random_uuid();
    published := public.teka_editorial_publish(pres.package_revision_id, dec_id, op, 'published', a.a_user, 'editorial_owner', a.a_session, a.a_step_up, NULL);
    INSERT INTO public.editorial_workflow_event (package_revision_id, from_state, to_state, manifest_sha256, actor_user_id, actor_role)
    VALUES (pres.package_revision_id, 'owner_accepted', 'published_local', t.t_sha, a.a_user, 'editorial_owner');
  END IF;
  RETURN pg_catalog.jsonb_build_object('ownerDecisionId', dec_id, 'packageRevisionId', pres.package_revision_id, 'manifestSha256', t.t_sha, 'decision', p_decision,
                                       'decisionKind', kind, 'executionScope', scope,
                                       'visibility', p_visibility, 'publishedLessons', published, 'operationId', op);
END;
$$;
--> statement-breakpoint
-- declare_gate: the 0022 body (same nine-argument signature, CREATE OR REPLACE keeps its ACL); the
-- genuine-content branch (attribution required, no reserved marker, stored review document) covers
-- canonical_local AND canonical_production.
CREATE OR REPLACE FUNCTION public.teka_editorial_declare_gate(p_rev uuid, p_sha text, p_gate text, p_outcome text, p_evidence_sha text, p_reference text, p_declaration text,
                                                   p_attribution text DEFAULT NULL, p_work text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
  scope text;
  attribution text;
  doc jsonb;
  ev_sha text;
  ev_ref text;
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  IF p_gate IS NULL OR p_gate NOT IN ('pedagogical', 'linguistic', 'media') OR p_outcome IS NULL OR p_outcome NOT IN ('pass', 'fail')
     OR (p_evidence_sha IS NOT NULL AND p_evidence_sha !~ '^[0-9a-f]{64}$')
     OR (p_reference IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(p_reference)) NOT BETWEEN 1 AND 300)
     OR (p_work IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(p_work)) NOT BETWEEN 1 AND 4000)
     OR p_declaration IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_declaration)) NOT BETWEEN 1 AND 1000
     OR (p_attribution IS NOT NULL AND p_attribution NOT IN ('ai_supervisory', 'human_self_attested')) THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  SELECT r.package_id INTO pkg FROM public.package_revision r WHERE r.id = p_rev;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || pkg);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['pedagogical_admin'], false);
  SELECT * INTO t FROM public.teka_editorial_target(p_rev, p_sha, true);
  IF t.t_state NOT IN ('draft', 'in_review') THEN
    PERFORM public.teka_editorial_refuse('editorial_state_conflict');
  END IF;
  IF t.t_origin = 'fictional_fixture' AND p_declaration !~ '^\[FICTIF\] ' THEN
    PERFORM public.teka_editorial_refuse('editorial_fixture_label_required');
  END IF;
  scope := public.teka_manifest_execution_scope(t.t_manifest);
  IF scope IN ('fictional_fixture', 'canonical_rehearsal') THEN
    IF scope = 'canonical_rehearsal' AND (p_declaration !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR public.teka_editorial_marker(p_declaration, true)
                                          OR public.teka_editorial_marker(p_reference, true) OR public.teka_editorial_marker(p_work, true)) THEN
      PERFORM public.teka_editorial_refuse('editorial_rehearsal_label_required');
    END IF;
    attribution := 'synthetic_simulation';
  ELSIF scope IN ('canonical_local', 'canonical_production') THEN
    IF p_attribution IS NULL THEN
      PERFORM public.teka_editorial_refuse('editorial_attribution_required');
    END IF;
    IF public.teka_editorial_marker(p_declaration, false) OR public.teka_editorial_marker(p_reference, false) OR public.teka_editorial_marker(p_work, false) THEN
      PERFORM public.teka_editorial_refuse('editorial_reserved_marker');
    END IF;
    attribution := p_attribution;
  ELSE
    PERFORM public.teka_editorial_refuse('editorial_scope_closed');
  END IF;
  IF scope = 'fictional_fixture' THEN
    -- The legacy citation of external evidence (unchanged): both fields required, no stored document.
    IF p_evidence_sha IS NULL OR p_reference IS NULL OR p_work IS NOT NULL THEN
      PERFORM public.teka_editorial_refuse('editorial_invalid_request');
    END IF;
    ev_sha := p_evidence_sha;
    ev_ref := p_reference;
  ELSE
    -- The stored review document: no caller digest; the declarer's description of the work required.
    IF p_evidence_sha IS NOT NULL OR p_work IS NULL THEN
      PERFORM public.teka_editorial_refuse('editorial_invalid_request');
    END IF;
    doc := pg_catalog.jsonb_build_object(
      'schema', 'teka-declared-review/1',
      'packageId', t.t_package, 'packageRevisionId', p_rev, 'revisionNo', t.t_revision_no, 'manifestSha256', t.t_sha,
      'executionScope', scope, 'month', t.t_month, 'levels', pg_catalog.to_jsonb(t.t_levels),
      'gate', p_gate, 'outcome', p_outcome, 'declaration', p_declaration,
      -- The RESOLVED attribution (a synthetic scope already forced it above, before hashing).
      'attribution', attribution,
      'declarer', pg_catalog.jsonb_build_object('userId', a.a_user, 'role', a.a_role),
      'work', p_work,
      -- Named by the declarer; no bytes were uploaded or hashed: never presented as verified.
      'externalReference', p_reference,
      'externalReferenceVerified', false,
      'technicalGate', (SELECT pg_catalog.jsonb_build_object('outcome', q.outcome, 'reportSha256', q.evidence_sha256)
                          FROM public.editorial_qa_gate q WHERE q.package_revision_id = p_rev AND q.gate = 'technical' ORDER BY q.id DESC LIMIT 1),
      -- The structured findings of the lineage, with their resolutions, as they stand now.
      'findings', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                     'findingId', f.id, 'revisionNo', l.finding_revision_no, 'severity', f.severity, 'category', f.category,
                     'level', f.level, 'date', f.lesson_date::text, 'activityIndex', f.activity_index, 'body', f.body, 'attribution', f.attribution,
                     'open', l.is_open, 'resolution', x.resolution, 'resolutionNote', x.note, 'resolvedInRevisionNo', b.revision_no)
                     ORDER BY l.finding_revision_no, f.recorded_at, f.id), '[]'::jsonb)
                     FROM public.teka_editorial_lineage_findings(p_rev) l
                     JOIN public.editorial_finding f ON f.id = l.finding_id
                     LEFT JOIN public.editorial_finding_resolution x ON x.finding_id = f.id
                     LEFT JOIN public.package_revision b ON b.id = x.resolved_in_package_revision_id),
      'declaredAt', a.a_now);
    ev_sha := public.teka_jsonb_sha256(doc);
    ev_ref := 'stored:teka-declared-review/1';
  END IF;
  INSERT INTO public.editorial_qa_gate (package_revision_id, manifest_sha256, gate, outcome, method, evidence_sha256, evidence_reference, declaration, report, actor_user_id, actor_role,
                                        attribution, evidence_document)
  VALUES (p_rev, t.t_sha, p_gate, p_outcome, 'declared', ev_sha, ev_ref, p_declaration, NULL, a.a_user, a.a_role, attribution, doc);
  RETURN pg_catalog.jsonb_build_object('packageRevisionId', p_rev, 'gate', p_gate, 'outcome', p_outcome, 'method', 'declared', 'attribution', attribution,
                                       'evidenceSha256', ev_sha, 'storedEvidence', doc IS NOT NULL);
END;
$$;
--> statement-breakpoint
-- record_finding: the 0022 body (same signature); canonical_production states its attribution and
-- carries no reserved marker.
CREATE OR REPLACE FUNCTION public.teka_editorial_record_finding(p_rev uuid, p_sha text, p_severity text, p_category text, p_level text, p_date date, p_activity smallint, p_body text,
                                                     p_attribution text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
  fid uuid;
  scope text;
  attribution text;
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  IF p_severity IS NULL OR p_severity NOT IN ('blocking', 'minor') OR p_category IS NULL OR p_category NOT IN ('content', 'competency', 'language', 'media', 'safety', 'technical', 'other')
     OR p_body IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_body)) NOT BETWEEN 1 AND 2000
     OR (p_level IS NULL) <> (p_date IS NULL) OR (p_level IS NOT NULL AND p_level NOT IN ('PS', 'GS'))
     OR (p_activity IS NOT NULL AND (p_level IS NULL OR p_activity NOT BETWEEN 1 AND 4))
     OR (p_attribution IS NOT NULL AND p_attribution NOT IN ('ai_supervisory', 'human_self_attested')) THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  SELECT r.package_id INTO pkg FROM public.package_revision r WHERE r.id = p_rev;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || pkg);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['pedagogical_admin', 'editorial_owner'], false);
  SELECT * INTO t FROM public.teka_editorial_target(p_rev, p_sha, true);
  IF p_level IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.lesson_revision l WHERE l.package_revision_id = p_rev AND l.level = p_level AND l.lesson_date = p_date
                                          AND (p_activity IS NULL OR p_activity <= l.activity_count)) THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  scope := public.teka_manifest_execution_scope(t.t_manifest);
  IF scope IN ('fictional_fixture', 'canonical_rehearsal') THEN
    attribution := 'synthetic_simulation';
  ELSIF scope IN ('canonical_local', 'canonical_production') THEN
    IF p_attribution IS NULL THEN
      PERFORM public.teka_editorial_refuse('editorial_attribution_required');
    END IF;
    IF public.teka_editorial_marker(p_body, false) THEN
      PERFORM public.teka_editorial_refuse('editorial_reserved_marker');
    END IF;
    attribution := p_attribution;
  ELSE
    PERFORM public.teka_editorial_refuse('editorial_scope_closed');
  END IF;
  INSERT INTO public.editorial_finding (package_revision_id, manifest_sha256, severity, category, level, lesson_date, activity_index, body, actor_user_id, actor_role, attribution)
  VALUES (p_rev, t.t_sha, p_severity, p_category, p_level, p_date, p_activity, p_body, a.a_user, a.a_role, attribution)
  RETURNING id INTO fid;
  RETURN pg_catalog.jsonb_build_object('findingId', fid, 'packageRevisionId', p_rev, 'attribution', attribution);
END;
$$;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM teka_editor;
--> statement-breakpoint

-- 8. Self-check (as the migrator again) -------------------------------------------------------
DO $$
DECLARE
  bad int;
  helper_owner oid := (SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid = 'public.teka_editorial_lesson_issues(jsonb, text, text, date)'::pg_catalog.regprocedure);
  replaced_definers oid[] := ARRAY[
    'public.teka_editorial_create_package(text, text[])'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_import_revision(text, integer, jsonb, jsonb)'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_decide(uuid, text, text, jsonb, text, text)'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text, text, text)'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text, text)'::pg_catalog.regprocedure::oid];
  replaced_invokers oid[] := ARRAY[
    'public.teka_database_purpose_seal_guard()'::pg_catalog.regprocedure::oid,
    'public.teka_database_purpose_class()'::pg_catalog.regprocedure::oid,
    'public.teka_manifest_execution_scope(jsonb)'::pg_catalog.regprocedure::oid,
    'public.teka_lesson_revision_is_publishable(uuid)'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_actor(text[], boolean)'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_previous_month_accepted(text, text, text, text, text[])'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_descriptor_guard()'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_qa_gate_guard()'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_visibility_guard()'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_lesson_scope_guard()'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_decision_scope_guard()'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_finding_scope_guard()'::pg_catalog.regprocedure::oid,
    'public.teka_editorial_text_scope_guard()'::pg_catalog.regprocedure::oid];
  att oid := 'public.teka_editorial_attestation_scope_guard()'::pg_catalog.regprocedure::oid;
  rel oid := 'public.teka_schema_release()'::pg_catalog.regprocedure::oid;
BEGIN
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'the migration must end the replacement as the session role';
  END IF;
  IF pg_catalog.has_schema_privilege('teka_editor', 'public', 'CREATE') OR pg_catalog.has_schema_privilege('teka_authz', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'teka_editor / teka_authz must not keep CREATE on schema public';
  END IF;
  -- The definer inventory is unchanged: teka_editor owns exactly thirteen, all SECURITY DEFINER,
  -- VOLATILE, pinned search_path, no PUBLIC EXECUTE, EXECUTE for teka_app (0022's check, verbatim).
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor';
  IF bad <> 13 OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor'
                           AND (NOT p.prosecdef OR p.proname !~ '^teka_editorial_' OR p.provolatile <> 'v' OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
                                OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') OR NOT pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE'))) THEN
    RAISE EXCEPTION 'teka_editor function inventory check failed';
  END IF;
  -- The five replaced definers: owner teka_editor, one signature each, EXECUTE for teka_app only
  -- among the runtime roles, defaults kept (declare_gate 2, record_finding 1).
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.oid = ANY (replaced_definers) AND pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor' AND p.prosecdef) <> 5
     OR (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.proname IN ('teka_editorial_create_package', 'teka_editorial_import_revision', 'teka_editorial_decide',
                                                                       'teka_editorial_declare_gate', 'teka_editorial_record_finding')) <> 5
     OR (SELECT p.pronargdefaults FROM pg_catalog.pg_proc p WHERE p.oid = replaced_definers[4]) <> 2
     OR (SELECT p.pronargdefaults FROM pg_catalog.pg_proc p WHERE p.oid = replaced_definers[5]) <> 1
     OR EXISTS (SELECT 1 FROM pg_catalog.unnest(replaced_definers) d(oid) CROSS JOIN pg_catalog.unnest(ARRAY['teka_authz', 'teka_editor', 'teka_migrator']) r(role)
                 WHERE r.role <> 'teka_editor' AND pg_catalog.has_function_privilege(r.role, d.oid, 'EXECUTE')
                   AND NOT (r.role = 'teka_migrator' AND pg_catalog.pg_has_role('teka_migrator', 'teka_editor', 'USAGE'))) THEN
    RAISE EXCEPTION 're-created editorial definer check failed';
  END IF;
  SELECT count(*) INTO bad
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND (pg_catalog.pg_get_userbyid(p.proowner) NOT IN ('teka_authz', 'teka_editor')
         OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
         OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE'));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER inventory check failed (% function(s))', bad;
  END IF;
  -- No internal teka_editorial_* helper is executable by the runtime role.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'teka\_editorial\_%' AND NOT p.prosecdef AND pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'an internal editorial helper is executable by teka_app';
  END IF;
  -- The replaced invokers and the two new functions: owned by the migrator, invoker, pinned search_path, no PUBLIC EXECUTE.
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p
   WHERE p.oid = ANY (replaced_invokers || att || rel)
     AND p.proowner = helper_owner AND NOT p.prosecdef AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
     AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE');
  IF bad <> 15 THEN
    RAISE EXCEPTION 'replaced / new invoker function check failed';
  END IF;
  -- The ACLs that CREATE OR REPLACE must have kept (0022 section 6): class and scope helpers for the
  -- three runtime roles, the availability helper for teka_app / teka_authz / teka_editor (0012 / 0018),
  -- no runtime role on any trigger function; the new readiness constant for teka_app only.
  IF NOT (pg_catalog.has_function_privilege('teka_app', 'public.teka_database_purpose_class()', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_authz', 'public.teka_database_purpose_class()', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_editor', 'public.teka_database_purpose_class()', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_app', 'public.teka_manifest_execution_scope(jsonb)', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_authz', 'public.teka_manifest_execution_scope(jsonb)', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_editor', 'public.teka_manifest_execution_scope(jsonb)', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_app', 'public.teka_lesson_revision_is_publishable(uuid)', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_authz', 'public.teka_lesson_revision_is_publishable(uuid)', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_editor', 'public.teka_lesson_revision_is_publishable(uuid)', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_app', rel, 'EXECUTE'))
     OR pg_catalog.has_function_privilege('teka_authz', rel, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_editor', rel, 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p CROSS JOIN pg_catalog.unnest(ARRAY['teka_app', 'teka_authz', 'teka_editor']) AS r(role)
                 WHERE p.oid IN ('public.teka_database_purpose_seal_guard()'::pg_catalog.regprocedure, att,
                                 'public.teka_editorial_descriptor_guard()'::pg_catalog.regprocedure, 'public.teka_editorial_qa_gate_guard()'::pg_catalog.regprocedure,
                                 'public.teka_editorial_visibility_guard()'::pg_catalog.regprocedure, 'public.teka_editorial_lesson_scope_guard()'::pg_catalog.regprocedure,
                                 'public.teka_editorial_decision_scope_guard()'::pg_catalog.regprocedure, 'public.teka_editorial_finding_scope_guard()'::pg_catalog.regprocedure,
                                 'public.teka_editorial_text_scope_guard()'::pg_catalog.regprocedure)
                   AND pg_catalog.has_function_privilege(r.role, p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'function ACL check failed';
  END IF;
  -- The purpose table: the two replaced CHECKs carry exactly the extended domains; owner, privileges
  -- and the immutability triggers are the 0022 ones.
  IF (SELECT count(*) FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.database_purpose'::pg_catalog.regclass AND c.contype = 'c'
        AND ((c.conname = 'database_purpose_purpose_check' AND pg_catalog.pg_get_constraintdef(c.oid) ~ 'canonical_production')
             OR (c.conname = 'database_purpose_name_check' AND pg_catalog.pg_get_constraintdef(c.oid) ~ 'dev\|production\|test_'))) <> 2
     OR pg_catalog.pg_get_userbyid((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = 'public.database_purpose'::pg_catalog.regclass)) <> session_user
     OR EXISTS (SELECT 1 FROM pg_catalog.unnest(ARRAY['teka_app', 'teka_authz', 'teka_editor']) AS r(role)
                 CROSS JOIN pg_catalog.unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
                 WHERE pg_catalog.has_table_privilege(r.role, 'public.database_purpose', p.priv)
                    OR pg_catalog.has_any_column_privilege(r.role, 'public.database_purpose', 'INSERT')
                    OR pg_catalog.has_any_column_privilege(r.role, 'public.database_purpose', 'UPDATE')
                    OR pg_catalog.has_column_privilege(r.role, 'public.database_purpose', 'sealed_by', 'SELECT')
                    OR NOT pg_catalog.has_column_privilege(r.role, 'public.database_purpose', 'system_identifier', 'SELECT'))
     OR pg_catalog.has_table_privilege('public', 'public.database_purpose', 'SELECT') THEN
    RAISE EXCEPTION 'database_purpose check failed';
  END IF;
  -- Triggers: the 0022 inventory unchanged and enabled, plus the new attestation scope guard.
  IF (SELECT count(*) FROM pg_catalog.pg_trigger g
       WHERE NOT g.tgisinternal AND g.tgenabled = 'O'
         AND (g.tgrelid, g.tgname, g.tgtype) IN (('public.database_purpose'::pg_catalog.regclass, 'database_purpose_seal_guard', 7::smallint),
                                                 ('public.database_purpose'::pg_catalog.regclass, 'database_purpose_immutable', 27::smallint),
                                                 ('public.database_purpose'::pg_catalog.regclass, 'database_purpose_no_truncate', 34::smallint),
                                                 ('public.package_revision'::pg_catalog.regclass, 'package_revision_scope_guard', 7::smallint),
                                                 ('public.lesson_revision'::pg_catalog.regclass, 'lesson_revision_scope_guard', 7::smallint),
                                                 ('public.owner_decision'::pg_catalog.regclass, 'owner_decision_scope_guard', 7::smallint),
                                                 ('public.editorial_finding'::pg_catalog.regclass, 'editorial_finding_scope_guard', 7::smallint),
                                                 ('public.editorial_finding_resolution'::pg_catalog.regclass, 'editorial_finding_resolution_scope_guard', 7::smallint),
                                                 ('public.editorial_workflow_event'::pg_catalog.regclass, 'editorial_workflow_event_scope_guard', 7::smallint),
                                                 ('public.editorial_publication_event'::pg_catalog.regclass, 'editorial_publication_event_scope_guard', 7::smallint),
                                                 ('public.owner_decision_attestation'::pg_catalog.regclass, 'owner_decision_attestation_guard', 7::smallint),
                                                 ('public.owner_decision_attestation'::pg_catalog.regclass, 'owner_decision_attestation_scope_guard', 7::smallint))) <> 12 THEN
    RAISE EXCEPTION 'trigger inventory check failed';
  END IF;
  -- teka_editor's UPDATE columns are exactly the reviewed ones (0018), unchanged.
  IF (SELECT pg_catalog.array_agg(c.relname::text || '.' || a.attname::text ORDER BY c.relname, a.attname)
        FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
         AND pg_catalog.has_column_privilege('teka_editor', c.oid, a.attnum, 'UPDATE'))
     IS DISTINCT FROM ARRAY['auth_session.teka_last_activity_at', 'auth_step_up.consumed_at', 'auth_user.updated_at', 'published_lesson.content_origin',
                            'published_lesson.lesson_revision_id', 'published_lesson.owner_decision_id', 'published_lesson.package_revision_id', 'published_lesson.published_at'] THEN
    RAISE EXCEPTION 'teka_editor UPDATE privileges are not exactly the reviewed ones';
  END IF;
  -- The runtime role still writes no content or editorial record (0022's check, plus the attestation).
  IF EXISTS (
    SELECT 1 FROM pg_catalog.unnest(ARRAY['monthly_package', 'package_revision', 'lesson_revision', 'owner_decision', 'published_lesson', 'editorial_qa_gate', 'editorial_finding',
                                          'owner_decision_attestation', 'database_purpose']) AS t(name)
      CROSS JOIN pg_catalog.unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS p(priv)
     WHERE pg_catalog.has_table_privilege('teka_app', 'public.' || t.name, p.priv)
        OR pg_catalog.has_any_column_privilege('teka_app', 'public.' || t.name, 'UPDATE')
        OR pg_catalog.has_any_column_privilege('teka_app', 'public.' || t.name, 'INSERT')) THEN
    RAISE EXCEPTION 'teka_app must not write content, editorial records or the database purpose';
  END IF;
  -- teka_authz gained nothing on the attestation table (the availability helper does not read it).
  IF pg_catalog.has_any_column_privilege('teka_authz', 'public.owner_decision_attestation', 'SELECT') THEN
    RAISE EXCEPTION 'teka_authz must not read owner_decision_attestation';
  END IF;
  -- pg_control_system keeps its default ACL (PUBLIC EXECUTE): nothing was granted or revoked on it.
  IF (SELECT p.proacl FROM pg_catalog.pg_proc p WHERE p.oid = 'pg_catalog.pg_control_system()'::pg_catalog.regprocedure) IS NOT NULL THEN
    RAISE EXCEPTION 'pg_control_system ACL changed';
  END IF;
  -- The owner_decision CHECKs are the 0022 ones (no new decision kind: production uses owner_acceptance).
  IF (SELECT count(*) FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.owner_decision'::pg_catalog.regclass
        AND c.conname IN ('owner_decision_kind_check', 'owner_decision_origin_pairing') AND pg_catalog.pg_get_constraintdef(c.oid) ~ 'rehearsal_authorization|fixture_authorization') <> 2
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.owner_decision'::pg_catalog.regclass AND pg_catalog.pg_get_constraintdef(c.oid) ~ 'production') THEN
    RAISE EXCEPTION 'owner_decision constraint check failed';
  END IF;
END
$$;
