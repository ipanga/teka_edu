-- Phase 3E B/C/D forward migration 0022 (hand-written; its snapshot is 0021's plus the drizzle
-- schema deltas of section 1, chained to 0021): canonical editorial READINESS. Applied by
-- scripts/db/migrate.ts as teka_migrator inside the single migrator transaction.
-- AUTHORED, NOT APPLIED: Root reviews this exact SQL before it is executed anywhere (including a
-- rolled-back compile or an integration test). 0000-0021, their snapshots and the 22 journal
-- entries are FROZEN and stay byte-identical. Amended in place (never executed) under Root's
-- Native05b correction gate: items 1-4 of root-native05b-draft-gate.md (see 2, 4a', 4g, 4h, 4j, 4k
-- and the definers below).
--
-- WHAT CHANGES (root-bcd-final-design.md; Root gate 05)
--   1. Drizzle-shaped DDL (src/server/db/schema/editorial.ts, learning.ts): a nullable
--      `attribution` on editorial_qa_gate and editorial_finding (NULL = legacy / unattributed:
--      every row written before 0022; never relabelled), a nullable `evidence_document` on
--      editorial_qa_gate (the STORED declared-review document of a canonical-shaped declaration,
--      built and hashed by SQL; NULL for computed gates, fixture declarations and every row written
--      before 0022), and the owner_decision kind domain extended with 'rehearsal_authorization'
--      (the origin pairing becomes "fixture kind <=> fictional origin"; it is equivalent to the
--      0011 pairing for every existing row).
--   2. ONE immutable, once-sealed database purpose (public.database_purpose, operator
--      infrastructure outside the drizzle schema like 0012's learning_test_clock): purpose
--      'canonical_local' (only the isolated local database teka_dev) or 'canonical_rehearsal'
--      (only a strictly disposable teka_test_* / teka_e2e_* database). Sealed by an INSERT of the
--      trusted migrator on a FRESH database (accepted sealed curriculum, the staff_guard
--      singleton, zero accounts, sessions, staff grants, content, decisions, editorial rows, mail
--      or audit). The INSERT names ONLY (id, purpose): a supplied or copied binding value (database
--      name, system identifier, curriculum revision, sealing role or time) is REFUSED, never
--      overwritten, so a dumped row replayed into a schema whose seal trigger is enabled is never
--      silently re-bound (no automatic repair or re-seal). The seal guard then DERIVES the
--      database name and the cluster's actual pg_control_system().system_identifier itself (never
--      an argument, GUC or copied marker), and every row is immutable for every role (UPDATE /
--      DELETE / TRUNCATE refused). There is no activation / deactivation state machine, no runtime
--      grant and no public endpoint. Restore bounds (stated, not overclaimed): a row restored with
--      the trigger disabled (pg_dump's default ordering creates triggers after the data) keeps its
--      ORIGINAL binding and reads closed under another name or cluster; a logical restore under the
--      SAME name into the SAME cluster, and a physical copy of the whole cluster, keep a valid
--      binding; the trusted migrator (table owner) and a superuser can disable triggers and write
--      any row: they are trusted operators, not a boundary this table defends against.
--   3. INVOKER class helper public.teka_database_purpose_class(): 'canonical_local' /
--      'canonical_rehearsal' when the sealed row is valid HERE (name and system identifier
--      equal, purpose / name pairing respected); no row on a strictly disposable database =
--      'fictional_fixture' (the legacy Phase 3D fixture mode, unchanged); everything else =
--      'closed' (no row elsewhere; a present but invalid or mismatched row is ALWAYS closed,
--      never the legacy fallback). Narrow non-secret SELECT on the purpose metadata and EXECUTE
--      for teka_app, teka_authz and teka_editor. pg_control_system() keeps its default PUBLIC
--      EXECUTE (verified on E, Native04b): no grant, pg_monitor, superuser or BYPASSRLS. No new
--      SECURITY DEFINER: teka_editor still owns exactly the thirteen reviewed definers.
--   4. Provenance: every NEW canonical manifest states its `executionScope` (bound by the
--      manifest SHA-256); a fictional manifest has none (legacy, honest). public.
--      teka_manifest_execution_scope(m) reads it (NULL = invalid). New BEFORE INSERT guards: a
--      package revision's scope equals the database class; rehearsal lessons, descriptors,
--      declarations, owner words and visibility words carry the reserved [ESSAI SYNTHÉTIQUE]
--      label and never [FICTIF]; canonical_local content, descriptors, declarations, findings,
--      notes, reasons and words carry NO reserved bracketed marker ([FICTIF] / [ESSAI
--      SYNTHÉTIQUE]; the ordinary French word "fictif", in ANY case, stays allowed). The effective
--      canonical label rules follow the same BRACKETED policy: the rules/2 lesson helper (its
--      canonical_fixture_label), the lesson-revision guard of 0012 and the descriptor guard no longer
--      refuse an unbracketed uppercase FICTIF in canonical content (the frozen four-argument rules/1
--      helper and every fixture rule are unchanged: historical controls).
--   5. Decisions: owner_acceptance ONLY in a valid canonical_local database, rehearsal_
--      authorization ONLY for canonical_rehearsal content, fixture_authorization ONLY in the legacy
--      fixture class (the 0012 refusal of an owner acceptance in a disposable database is
--      unchanged and still fires first). A rehearsal authorisation is attested at commit like an
--      owner acceptance. Availability and the previous-month gate require the matching kind AND
--      the matching manifest scope AND the current database class.
--   6. Attribution (D): computed_system / ai_supervisory / human_self_attested /
--      synthetic_simulation; NULL = legacy. Synthetic classes FORCE synthetic_simulation; a
--      canonical_local declaration or finding must state ai_supervisory or human_self_attested
--      (the declarer is always the authenticated actor SQL derives; nobody can name another
--      human). The review evidence digest (teka-review-evidence/2) and the presentation
--      (teka-presentation/2) include attribution and scope.
--      Declared review evidence of a canonical-shaped scope (canonical_rehearsal, canonical_local)
--      is a STORED document (teka-declared-review/1), built by the declare_gate definer inside its
--      lock and authorisation boundary from the target revision / manifest, the gate, outcome and
--      declaration, the authenticated declarer, the RESOLVED attribution (synthetic forced before
--      hashing), the declarer's own description of the work and the structured findings and
--      resolutions of the lineage at that moment; its SHA-256 is computed by SQL (no caller digest,
--      scope or name). An optional external reference is kept as text the declarer named, marked
--      unverified (no bytes were uploaded or hashed). The fixture scope keeps the legacy
--      external-SHA declaration unchanged; rows written before 0022 are unchanged.
--   7. Entry points: the internal actor helper refuses a CLOSED database (editorial_scope_closed)
--      after every lock wait; create_package / import_revision derive the origin from the class
--      (the Phase 3D canonical refusal is replaced by the sealed-purpose rule); present / decide
--      bind the scope; declare_gate gains OPTIONAL trailing p_attribution and p_work, and
--      record_finding an OPTIONAL trailing p_attribution (DEFAULT NULL: every existing fixture call
--      keeps working; DROP + CREATE keeps the definer count).
--
-- OWNERSHIP AND PRIVILEGES. New tables and invoker helpers / trigger functions are owned by the
-- migrator; the replaced invoker helpers (including 0012's teka_lesson_revision_guard and 0020's
-- five-argument teka_editorial_lesson_issues) keep their owner and ACL (CREATE OR REPLACE). The six
-- replaced definers stay owned by teka_editor: the migrator SET ROLEs to teka_editor (INHERIT
-- FALSE, SET TRUE) for those statements only, exactly as 0019 / 0021, with CREATE on schema
-- public granted for them and revoked before the self-check. The two re-created definers get
-- REVOKE ... FROM PUBLIC and EXECUTE for teka_app only, as in 0018. No role, membership,
-- bootstrap or cluster privilege changes. The self-check fails the whole migration otherwise.

-- 0. Preconditions: fail the whole migration if the role model is not as reviewed. ----------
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
END
$$;
--> statement-breakpoint

-- 1. Drizzle-shaped DDL (schema/editorial.ts, schema/learning.ts; CHECK values = the snapshot's) --
ALTER TABLE "editorial_finding" ADD COLUMN "attribution" text;--> statement-breakpoint
ALTER TABLE "editorial_qa_gate" ADD COLUMN "attribution" text;--> statement-breakpoint
ALTER TABLE "editorial_qa_gate" ADD COLUMN "evidence_document" jsonb;--> statement-breakpoint
ALTER TABLE "owner_decision" DROP CONSTRAINT "owner_decision_origin_pairing";--> statement-breakpoint
ALTER TABLE "owner_decision" DROP CONSTRAINT "owner_decision_kind_check";--> statement-breakpoint
ALTER TABLE "editorial_finding" ADD CONSTRAINT "editorial_finding_attribution_check" CHECK ("editorial_finding"."attribution" is null or "editorial_finding"."attribution" in ('ai_supervisory', 'human_self_attested', 'synthetic_simulation'));--> statement-breakpoint
ALTER TABLE "editorial_qa_gate" ADD CONSTRAINT "editorial_qa_gate_attribution_check" CHECK ("editorial_qa_gate"."attribution" is null or "editorial_qa_gate"."attribution" in ('computed_system', 'ai_supervisory', 'human_self_attested', 'synthetic_simulation'));--> statement-breakpoint
ALTER TABLE "editorial_qa_gate" ADD CONSTRAINT "editorial_qa_gate_attribution_method" CHECK ("editorial_qa_gate"."attribution" is null or ("editorial_qa_gate"."method" = 'computed') = ("editorial_qa_gate"."attribution" = 'computed_system'));--> statement-breakpoint
ALTER TABLE "editorial_qa_gate" ADD CONSTRAINT "editorial_qa_gate_evidence_document" CHECK ("editorial_qa_gate"."evidence_document" is null or ("editorial_qa_gate"."method" = 'declared' and jsonb_typeof("editorial_qa_gate"."evidence_document") = 'object'));--> statement-breakpoint
ALTER TABLE "owner_decision" ADD CONSTRAINT "owner_decision_origin_pairing" CHECK (("owner_decision"."decision_kind" = 'fixture_authorization') = ("owner_decision"."content_origin" = 'fictional_fixture'));--> statement-breakpoint
ALTER TABLE "owner_decision" ADD CONSTRAINT "owner_decision_kind_check" CHECK ("owner_decision"."decision_kind" in ('owner_acceptance', 'fixture_authorization', 'rehearsal_authorization'));--> statement-breakpoint

-- 2. The once-sealed database purpose (operator infrastructure; never written by the runtime) --
CREATE TABLE public.database_purpose (
  id smallint PRIMARY KEY CONSTRAINT database_purpose_singleton CHECK (id = 1),
  purpose text NOT NULL CONSTRAINT database_purpose_purpose_check CHECK (purpose IN ('canonical_local', 'canonical_rehearsal')),
  database_name text NOT NULL CONSTRAINT database_purpose_name_check CHECK (database_name ~ '^teka_(dev|test_[a-z0-9_]{6,48}|e2e_[a-z0-9_]{6,48})$'),
  system_identifier text NOT NULL CONSTRAINT database_purpose_sysid_check CHECK (system_identifier ~ '^[0-9]{1,20}$'),
  curriculum_revision_id text NOT NULL,
  sealed_by text NOT NULL CONSTRAINT database_purpose_sealed_by_check CHECK (char_length(sealed_by) BETWEEN 1 AND 63),
  sealed_at timestamp with time zone NOT NULL
);
--> statement-breakpoint
-- The SEAL (BEFORE INSERT, invoker, run as the inserting trusted operator): an INSERT of ONLY
-- (id, purpose); any supplied binding value is REFUSED before anything is derived (a dumped or
-- copied row is never re-bound to this database); the binding is derived here, never accepted from
-- the caller; the purpose / name pairing; a FRESH database. The key tables
-- are locked in SHARE mode first, so no concurrent insert can commit between the emptiness check and
-- the seal (each later statement of this volatile trigger takes a fresh READ COMMITTED snapshot).
-- Household-zone tables are under FORCE row-level security (invisible to the migrator); none of
-- them can hold a row without an auth_user row, which is checked to be absent.
CREATE FUNCTION public.teka_database_purpose_seal_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  sysid text;
  crev text;
BEGIN
  IF NEW.id IS DISTINCT FROM 1 OR NEW.purpose IS NULL OR NEW.purpose NOT IN ('canonical_local', 'canonical_rehearsal') THEN
    RAISE EXCEPTION 'a database purpose is canonical_local or canonical_rehearsal' USING ERRCODE = '23514', CONSTRAINT = 'database_purpose_seal';
  END IF;
  IF NEW.database_name IS NOT NULL OR NEW.system_identifier IS NOT NULL OR NEW.curriculum_revision_id IS NOT NULL
     OR NEW.sealed_by IS NOT NULL OR NEW.sealed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a seal names only its purpose; a supplied or copied binding is refused, never re-bound' USING ERRCODE = '23514', CONSTRAINT = 'database_purpose_seal_binding';
  END IF;
  LOCK TABLE public.auth_user, public.auth_session, public.staff_role_grant, public.monthly_package, public.package_revision, public.owner_decision,
             public.published_lesson, public.editorial_media, public.editorial_asset_descriptor, public.mail_outbox, public.audit_event IN SHARE MODE;
  SELECT c.system_identifier::text INTO sysid FROM pg_catalog.pg_control_system() AS c;
  NEW.database_name := pg_catalog.current_database();
  NEW.system_identifier := sysid;
  NEW.sealed_by := current_user::text;
  NEW.sealed_at := pg_catalog.clock_timestamp();
  IF (NEW.purpose = 'canonical_local' AND NEW.database_name <> 'teka_dev')
     OR (NEW.purpose = 'canonical_rehearsal' AND NEW.database_name !~ '^teka_(test|e2e)_[a-z0-9_]{6,48}$') THEN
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
CREATE FUNCTION public.teka_database_purpose_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'the database purpose is sealed once and never changed' USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER database_purpose_seal_guard BEFORE INSERT ON public.database_purpose FOR EACH ROW EXECUTE FUNCTION public.teka_database_purpose_seal_guard();
--> statement-breakpoint
CREATE TRIGGER database_purpose_immutable BEFORE UPDATE OR DELETE ON public.database_purpose FOR EACH ROW EXECUTE FUNCTION public.teka_database_purpose_immutable();
--> statement-breakpoint
CREATE TRIGGER database_purpose_no_truncate BEFORE TRUNCATE ON public.database_purpose FOR EACH STATEMENT EXECUTE FUNCTION public.teka_database_purpose_immutable();
--> statement-breakpoint

-- 3. Class, scope and marker helpers (SECURITY INVOKER) --------------------------------------
-- The class of THIS database, re-derived on every call (never cached by the application).
CREATE FUNCTION public.teka_database_purpose_class() RETURNS text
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
  RETURN 'closed';
END;
$$;
--> statement-breakpoint
-- The execution scope of a stored manifest, or NULL (invalid): a fictional manifest has no key
-- (legacy, honest); a canonical one states canonical_local or canonical_rehearsal. Never raises:
-- the guards below turn NULL into a refusal, the readers into "not available".
CREATE FUNCTION public.teka_manifest_execution_scope(m jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(m) IS DISTINCT FROM 'object' THEN NULL
    WHEN m->>'contentOrigin' = 'fictional_fixture' AND NOT (m ? 'executionScope') THEN 'fictional_fixture'
    WHEN m->>'contentOrigin' = 'canonical' AND pg_catalog.jsonb_typeof(m->'executionScope') = 'string'
         AND m->>'executionScope' IN ('canonical_local', 'canonical_rehearsal') THEN m->>'executionScope'
  END
$$;
--> statement-breakpoint
-- A reserved bracketed provenance marker in a text: [FICTIF] (fixture_only) or also [ESSAI
-- SYNTHÉTIQUE]; case-insensitive, inner spaces tolerated. The ordinary word "fictif" is NOT one.
CREATE FUNCTION public.teka_editorial_marker(t text, fixture_only boolean) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN fixture_only THEN coalesce(t, '') ~* '\[\s*fictif\s*\]'
              ELSE coalesce(t, '') ~* '\[\s*(fictif|essai\s+synth[éÉeE]tique)\s*\]' END
$$;
--> statement-breakpoint
-- The same test on EVERY string value of a JSON document (all depths).
CREATE FUNCTION public.teka_editorial_doc_marker(doc jsonb, fixture_only boolean) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM pg_catalog.jsonb_path_query(coalesce(doc, 'null'::jsonb), 'strict $.**') AS v(x)
                  WHERE pg_catalog.jsonb_typeof(v.x) = 'string' AND public.teka_editorial_marker(v.x #>> '{}', fixture_only))
$$;
--> statement-breakpoint

-- 4. Replaced invoker helpers (CREATE OR REPLACE: owner and ACL kept) -------------------------
-- 4a. Availability: the 0018 body with ONE change, the provenance condition: the decision kind,
-- the manifest's execution scope and the CURRENT database class must agree (a copied, restored or
-- re-purposed database is closed: nothing becomes available there).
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
-- 4b. Lock order step 5 (the 0018 body plus ONE check): AFTER every wait, a CLOSED database refuses
-- every editorial entry point (and the replay authorisation) before the actor's facts are read.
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
  IF public.teka_database_purpose_class() NOT IN ('fictional_fixture', 'canonical_rehearsal', 'canonical_local') THEN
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
-- 4c. Month gating: the previous month's acceptance must be of the decision kind of THIS class and
-- bound to a manifest of the same execution scope (no synthetic or other-scope acceptance counts).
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
                     WHEN p_origin = 'canonical' AND cls IN ('canonical_local', 'canonical_rehearsal') THEN cls END;
  want_kind := CASE want_scope WHEN 'fictional_fixture' THEN 'fixture_authorization' WHEN 'canonical_rehearsal' THEN 'rehearsal_authorization'
                               WHEN 'canonical_local' THEN 'owner_acceptance' END;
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
-- 4d. The computed technical gate (the 0021 body) also states the revision's execution scope.
CREATE OR REPLACE FUNCTION public.teka_editorial_technical_report(rev uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  pr record;
  expected jsonb;
  present jsonb;
  missing jsonb;
  lesson_issues jsonb;
  hash_issues jsonb;
  asset_issues jsonb;
  rules text;
BEGIN
  SELECT r.id, r.package_id, r.manifest, r.manifest_sha256, r.curriculum_revision_id, p.month, p.levels
    INTO pr FROM public.package_revision r JOIN public.monthly_package p ON p.id = r.package_id WHERE r.id = rev;
  rules := public.teka_editorial_manifest_rules(pr.manifest);
  SELECT coalesce(pg_catalog.jsonb_object_agg(x.level, x.n), '{}'::jsonb) INTO expected
    FROM (SELECT s.level, count(*) AS n FROM public.lesson_slot s
           WHERE s.curriculum_revision_id = pr.curriculum_revision_id AND s.month = pr.month AND s.level = ANY (pr.levels) GROUP BY s.level) x;
  SELECT coalesce(pg_catalog.jsonb_object_agg(x.level, x.n), '{}'::jsonb) INTO present
    FROM (SELECT l.level, count(*) AS n FROM public.lesson_revision l WHERE l.package_revision_id = rev GROUP BY l.level) x;
  SELECT coalesce(pg_catalog.jsonb_agg(s.level || ':' || s.date::text ORDER BY s.level, s.date), '[]'::jsonb) INTO missing
    FROM public.lesson_slot s
   WHERE s.curriculum_revision_id = pr.curriculum_revision_id AND s.month = pr.month AND s.level = ANY (pr.levels)
     AND NOT EXISTS (SELECT 1 FROM public.lesson_revision l WHERE l.package_revision_id = rev AND l.level = s.level AND l.lesson_date = s.date);
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('lesson', x.k, 'issues', pg_catalog.to_jsonb(x.issues)) ORDER BY x.k), '[]'::jsonb) INTO lesson_issues
    FROM (SELECT l.level || ':' || l.lesson_date::text AS k,
                 CASE WHEN rules = 'teka-lesson-rules/2' THEN public.teka_editorial_lesson_issues(l.content, l.curriculum_revision_id, l.level, l.lesson_date, rules)
                      ELSE public.teka_editorial_lesson_issues(l.content, l.curriculum_revision_id, l.level, l.lesson_date) END AS issues
            FROM public.lesson_revision l WHERE l.package_revision_id = rev) x
   WHERE cardinality(x.issues) > 0;
  SELECT coalesce(pg_catalog.jsonb_agg(x.k ORDER BY x.k), '[]'::jsonb) INTO hash_issues
    FROM (SELECT 'lesson:' || l.level || ':' || l.lesson_date::text AS k FROM public.lesson_revision l
           WHERE l.package_revision_id = rev AND l.content_sha256 <> public.teka_jsonb_sha256(l.content)
          UNION ALL
          SELECT 'manifest' WHERE pr.manifest_sha256 <> public.teka_jsonb_sha256(pr.manifest)) x;
  SELECT coalesce(pg_catalog.jsonb_agg(x.k ORDER BY x.k), '[]'::jsonb) INTO asset_issues
    FROM (SELECT 'media:' || m.sha256 AS k FROM public.editorial_revision_asset a JOIN public.editorial_media m ON m.sha256 = a.media_sha256
           WHERE a.package_revision_id = rev AND m.sha256 <> pg_catalog.encode(pg_catalog.sha256(m.bytes), 'hex')
          UNION ALL
          SELECT 'illustration:' || l.level || ':' || l.lesson_date::text || ':' || (i->>'mediaSha256')
            FROM public.lesson_revision l, pg_catalog.jsonb_array_elements(coalesce(l.content->'illustrations', '[]'::jsonb)) i
           WHERE l.package_revision_id = rev
             AND NOT EXISTS (SELECT 1 FROM public.editorial_revision_asset a WHERE a.package_revision_id = rev AND a.media_sha256 = i->>'mediaSha256')) x;
  RETURN pg_catalog.jsonb_build_object(
    'schema', 'teka-technical-gate/1',
    'packageId', pr.package_id,
    'manifestSha256', pr.manifest_sha256,
    'curriculumRevisionId', pr.curriculum_revision_id,
    'month', pr.month,
    'levels', pg_catalog.to_jsonb(pr.levels),
    'lessonRules', rules,
    'lessonRulesSource', CASE WHEN pr.manifest ? 'lessonRules' THEN 'manifest' ELSE 'legacy_default' END,
    'executionScope', public.teka_manifest_execution_scope(pr.manifest),
    'executionScopeSource', CASE WHEN pr.manifest ? 'executionScope' THEN 'manifest' ELSE 'legacy_default' END,
    'expectedPerLevel', expected,
    'presentPerLevel', present,
    'missing', missing,
    'lessonIssues', lesson_issues,
    'hashIssues', hash_issues,
    'assetIssues', asset_issues,
    'pass', pg_catalog.jsonb_array_length(missing) = 0 AND pg_catalog.jsonb_array_length(lesson_issues) = 0
            AND pg_catalog.jsonb_array_length(hash_issues) = 0 AND pg_catalog.jsonb_array_length(asset_issues) = 0
            AND expected = present);
END;
$$;
--> statement-breakpoint
-- 4e. The review evidence a presentation is bound to (version 2): the 0018 content plus every
-- gate's and finding's attribution (NULL = legacy), so ANY later record still changes the digest.
CREATE OR REPLACE FUNCTION public.teka_editorial_review_evidence(rev uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.jsonb_build_object(
    'schema', 'teka-review-evidence/2',
    'gates', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', q.id, 'gate', q.gate, 'outcome', q.outcome, 'method', q.method,
                                                                                  'attribution', q.attribution, 'evidenceSha256', q.evidence_sha256) ORDER BY q.id), '[]'::jsonb)
                FROM public.editorial_qa_gate q WHERE q.package_revision_id = rev),
    'findings', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                   'findingId', f.id, 'revisionNo', l.finding_revision_no, 'carried', l.finding_revision_id <> rev, 'severity', f.severity, 'category', f.category,
                   'level', f.level, 'date', f.lesson_date::text, 'activityIndex', f.activity_index, 'attribution', f.attribution, 'open', l.is_open,
                   'resolution', x.resolution, 'resolutionRole', x.actor_role, 'resolvedInRevisionNo', b.revision_no)
                   ORDER BY l.finding_revision_no, f.recorded_at, f.id), '[]'::jsonb)
                   FROM public.teka_editorial_lineage_findings(rev) l
                   JOIN public.editorial_finding f ON f.id = l.finding_id
                   LEFT JOIN public.editorial_finding_resolution x ON x.finding_id = f.id
                   LEFT JOIN public.package_revision b ON b.id = x.resolved_in_package_revision_id))
$$;
--> statement-breakpoint
-- 4f. At commit: an owner acceptance AND a rehearsal authorisation exist only with their attestation.
CREATE OR REPLACE FUNCTION public.teka_editorial_decision_attested_at_commit() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.decision_kind IN ('owner_acceptance', 'rehearsal_authorization') AND NOT EXISTS (SELECT 1 FROM public.owner_decision_attestation a WHERE a.owner_decision_id = NEW.id) THEN
    RAISE EXCEPTION 'an owner acceptance or rehearsal authorisation is recorded with its attestation' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_attested';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
-- 4g. Descriptors: the 0018 rules plus the class rules (a descriptor carries no manifest; the
-- class of the database is immutable, so it decides). The 0018 canonical refusal of ANY uppercase
-- FICTIF substring becomes the reserved BRACKETED fixture marker in the alt text, provenance or
-- licence (Native05b gate item 3): ordinary words stay allowed in any case.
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
    ELSIF cls = 'canonical_local' THEN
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
-- 4h. QA gates: the 0018 rules plus attribution (computed -> computed_system; a declaration in a
-- synthetic scope is FORCED to synthetic_simulation whatever was asked; canonical_local requires
-- ai_supervisory or human_self_attested) and the scope labels. The stored declared-review document
-- (Native05b gate item 4): a canonical-shaped declaration (canonical_rehearsal / canonical_local)
-- carries one, bound to THIS row (revision, manifest, scope, gate, outcome, declaration, the
-- attribution AFTER forcing, the actor and role) and hashed into evidence_sha256 by SQL; a fixture
-- declaration and a computed gate carry none (the legacy external-SHA path, unchanged).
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
    ELSIF scope = 'canonical_local' THEN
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
    IF scope IN ('canonical_rehearsal', 'canonical_local') AND (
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
-- 4i. Visibility change: the 0018 rule plus the scope labels of the owner's words.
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
     OR (scope = 'canonical_local' AND public.teka_editorial_marker(NEW.owner_words, false)) OR scope IS NULL THEN
    RAISE EXCEPTION 'the owner''s words carry the label of their scope' USING ERRCODE = '23514', CONSTRAINT = 'owner_visibility_change_scope_label';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 4j. The lesson-revision guard (the 0012 body with ONE change, Native05b gate item 3): canonical
-- content is refused for the reserved BRACKETED fixture marker in its title (case-insensitive, inner
-- spaces tolerated) or a fixture notice, no longer for any uppercase FICTIF substring, so an ordinary
-- French title in capitals stays possible. The fixture branch (title prefix [FICTIF] + notice) is
-- unchanged; the 0022 scope guard adds the per-scope rules on every string of the content.
CREATE OR REPLACE FUNCTION public.teka_lesson_revision_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  pkg record;
BEGIN
  SELECT p.month, p.levels INTO pkg FROM public.monthly_package p WHERE p.id = NEW.package_id;
  IF NEW.content_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.content) THEN
    RAISE EXCEPTION 'lesson revision content SHA-256 mismatch' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_content_sha_bound';
  END IF;
  IF NEW.content->>'schema' IS DISTINCT FROM 'teka-lesson/1'
     OR NEW.content->>'level' IS DISTINCT FROM NEW.level
     OR NEW.content->>'date' IS DISTINCT FROM NEW.lesson_date::text
     OR NEW.content->>'academicYear' IS DISTINCT FROM NEW.academic_year_id
     OR NEW.content->>'contentOrigin' IS DISTINCT FROM NEW.content_origin
     OR pg_catalog.jsonb_typeof(NEW.content->'activities') IS DISTINCT FROM 'array'
     OR NEW.activity_count <> pg_catalog.jsonb_array_length(NEW.content->'activities') THEN
    RAISE EXCEPTION 'lesson revision content does not describe this lesson' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_content_scope';
  END IF;
  IF pg_catalog.to_char(NEW.lesson_date, 'YYYY-MM') <> pkg.month OR NOT (NEW.level = ANY (pkg.levels)) THEN
    RAISE EXCEPTION 'a lesson belongs to the month and levels of its package' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_package_scope';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.package_revision r, pg_catalog.jsonb_array_elements(r.manifest->'lessons') e
     WHERE r.id = NEW.package_revision_id AND e->>'level' = NEW.level AND e->>'date' = NEW.lesson_date::text AND e->>'contentSha256' = NEW.content_sha256
  ) THEN
    RAISE EXCEPTION 'a lesson revision is listed with its content SHA-256 in its package manifest' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_manifest_bound';
  END IF;
  -- Data-level provenance (R9): a fixture is labelled in its title and carries its notice;
  -- canonical content never carries the fixture label.
  IF NEW.content_origin = 'fictional_fixture' THEN
    IF NEW.content->>'title' !~ '^\[FICTIF\] ' OR coalesce(pg_catalog.btrim(NEW.content->>'fixtureNotice'), '') = '' THEN
      RAISE EXCEPTION 'a fictional fixture lesson is labelled [FICTIF] and carries its notice' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_fixture_label';
    END IF;
  ELSIF coalesce(NEW.content->>'title', '') ~* '\[\s*fictif\s*\]' OR NEW.content ? 'fixtureNotice' THEN
    RAISE EXCEPTION 'canonical content never carries the fixture label' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_fixture_label';
  END IF;
  NEW.created_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 4k. teka-lesson-rules/2 (the 0020 body with ONE change, Native05b gate item 3): the frozen
-- four-argument rules/1 helper still answers canonical_fixture_label for ANY uppercase FICTIF in a
-- canonical title (historical control, unchanged); rules/2 drops that legacy answer and re-decides
-- it with the reserved BRACKETED marker (case-insensitive) or a fixture notice, mirroring
-- validateLesson rules/2 (src/shared/contracts/lesson.ts). Every other code, the multiplicity and the
-- observation rule are the 0020 body's; issue order is not part of the contract (callers compare sets).
CREATE OR REPLACE FUNCTION public.teka_editorial_lesson_issues(c jsonb, crev text, lvl text, d date, rules text) RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  legacy text[];
  issues text[];
  links jsonb;
  kinds text[];
  eligible text[];
  ids text[];
BEGIN
  IF rules IS DISTINCT FROM 'teka-lesson-rules/2' THEN
    RETURN ARRAY['lesson_rules_version'];
  END IF;
  legacy := public.teka_editorial_lesson_issues(c, crev, lvl, d);
  -- An ill-typed document stops where the legacy helper stops (no cast below can fail).
  IF 'schema_types' = ANY (legacy) THEN
    RETURN legacy;
  END IF;
  -- Every legacy issue except its observation-membership result and its broad canonical label
  -- result (both re-decided below).
  issues := pg_catalog.array_remove(pg_catalog.array_remove(legacy, 'observation_not_planned'), 'canonical_fixture_label');
  IF c->>'contentOrigin' IS DISTINCT FROM 'fictional_fixture' AND (coalesce(c->>'title', '') ~* '\[\s*fictif\s*\]' OR c ? 'fixtureNotice') THEN
    issues := issues || 'canonical_fixture_label'::text;
  END IF;
  -- Exact one-per-id multiplicity (Root finding E-A-MULTIPLICITY): the four records compared with
  -- the TRUSTED slot tags as MULTISETS (sorted lists; order stays free); a code the legacy set
  -- comparison already answered is not repeated. The served tags stay a set (legacy).
  links := c->'competencyLinks';
  IF NOT 'matrix_links_not_exact' = ANY (issues)
     AND ARRAY(SELECT s.x FROM (SELECT t.kind || ':' || t.competency_id AS x FROM public.lesson_slot_tag t
                                 WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d) s ORDER BY s.x COLLATE "C")
         IS DISTINCT FROM
         ARRAY(SELECT s.x FROM (SELECT 'focus:' || e.v AS x FROM pg_catalog.jsonb_array_elements_text(links->'focus') AS e(v)
                                UNION ALL SELECT 'review:' || e.v FROM pg_catalog.jsonb_array_elements_text(links->'review') AS e(v)
                                UNION ALL SELECT 'observe:' || e.v FROM pg_catalog.jsonb_array_elements_text(links->'observe') AS e(v)) s ORDER BY s.x COLLATE "C") THEN
    issues := issues || 'matrix_links_not_exact'::text;
  END IF;
  IF NOT 'readiness_checks_not_exact' = ANY (issues)
     AND ARRAY(SELECT s.x FROM (SELECT t.competency_id AS x FROM public.lesson_slot_tag t
                                 WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.readiness_check) s ORDER BY s.x COLLATE "C")
         IS DISTINCT FROM
         ARRAY(SELECT s.x FROM (SELECT r->>'competencyId' AS x FROM pg_catalog.jsonb_array_elements(links->'readinessChecks') r) s ORDER BY s.x COLLATE "C") THEN
    issues := issues || 'readiness_checks_not_exact'::text;
  END IF;
  IF NOT 'embedded_revision_not_one_per_review' = ANY (issues)
     AND ARRAY(SELECT s.x FROM (SELECT t.competency_id AS x FROM public.lesson_slot_tag t
                                 WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.kind = 'review') s ORDER BY s.x COLLATE "C")
         IS DISTINCT FROM
         ARRAY(SELECT s.x FROM (SELECT r->>'competencyId' AS x FROM pg_catalog.jsonb_array_elements(c->'embeddedRevision') r) s ORDER BY s.x COLLATE "C") THEN
    issues := issues || 'embedded_revision_not_one_per_review'::text;
  END IF;
  IF NOT 'success_indicators_not_one_per_focus' = ANY (issues)
     AND ARRAY(SELECT s.x FROM (SELECT t.competency_id AS x FROM public.lesson_slot_tag t
                                 WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.kind = 'focus') s ORDER BY s.x COLLATE "C")
         IS DISTINCT FROM
         ARRAY(SELECT s.x FROM (SELECT r->>'competencyId' AS x FROM pg_catalog.jsonb_array_elements(c->'successIndicators') r) s ORDER BY s.x COLLATE "C") THEN
    issues := issues || 'success_indicators_not_one_per_focus'::text;
  END IF;
  kinds := ARRAY(SELECT DISTINCT t.kind FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d);
  IF kinds = ARRAY['review']::text[] THEN
    eligible := ARRAY(SELECT t.competency_id FROM public.lesson_slot_tag t
                       WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.kind = 'review');
  ELSE
    eligible := ARRAY(SELECT t.competency_id FROM public.lesson_slot_tag t
                       WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.kind IN ('focus', 'observe'));
  END IF;
  ids := ARRAY(SELECT coalesce(r->>'competencyId', '') FROM pg_catalog.jsonb_array_elements(c->'observation') r);
  IF pg_catalog.cardinality(ids) NOT BETWEEN 1 AND 2 THEN
    issues := issues || 'observation_count'::text;
  END IF;
  IF pg_catalog.cardinality(ids) <> (SELECT count(DISTINCT x)::integer FROM pg_catalog.unnest(ids) x) THEN
    issues := issues || 'observation_duplicate'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.unnest(ids) x WHERE NOT x = ANY (eligible)) THEN
    issues := issues || 'observation_not_planned'::text;
  END IF;
  RETURN issues;
END;
$$;
--> statement-breakpoint
COMMENT ON FUNCTION public.teka_editorial_lesson_issues(jsonb, text, text, date, text) IS
  'teka-lesson-rules/2 (TK-PED-ADD-0001 v1): the frozen 0018 rules with the consolidation-session observation priorities, exact one-per-id multiplicity and (migration 0022) the bracketed canonical fixture-label rule; called by the import and by the technical report of every revision whose manifest states teka-lesson-rules/2';
--> statement-breakpoint

-- 5. New guards (BEFORE INSERT, invoker; each fires AFTER the existing guard of its table: names
-- sort after it) ----------------------------------------------------------------------------
-- 5a. Package revisions: the manifest's execution scope is valid and equals the database class.
CREATE FUNCTION public.teka_editorial_revision_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  scope text := public.teka_manifest_execution_scope(NEW.manifest);
BEGIN
  IF scope IS NULL OR scope IS DISTINCT FROM public.teka_database_purpose_class() THEN
    RAISE EXCEPTION 'a package revision states the execution scope of this database' USING ERRCODE = '23514', CONSTRAINT = 'package_revision_execution_scope';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 5b. Lessons: rehearsal titles carry [ESSAI SYNTHÉTIQUE] and no [FICTIF] anywhere; canonical_local
-- content carries no reserved marker anywhere (every string value, every depth).
CREATE FUNCTION public.teka_editorial_lesson_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  scope text;
BEGIN
  SELECT public.teka_manifest_execution_scope(r.manifest) INTO scope FROM public.package_revision r WHERE r.id = NEW.package_revision_id;
  IF scope IS NULL
     OR (scope = 'canonical_rehearsal' AND (coalesce(NEW.content->>'title', '') !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR public.teka_editorial_doc_marker(NEW.content, true)))
     OR (scope = 'canonical_local' AND public.teka_editorial_doc_marker(NEW.content, false)) THEN
    RAISE EXCEPTION 'a lesson carries the provenance label of its scope only' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_scope_label';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 5c. Decisions: the kind of the manifest's scope, in a database of that class; scope labels.
CREATE FUNCTION public.teka_editorial_decision_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  scope text;
BEGIN
  SELECT public.teka_manifest_execution_scope(r.manifest) INTO scope FROM public.package_revision r WHERE r.id = NEW.package_revision_id;
  IF scope IS NULL OR scope IS DISTINCT FROM public.teka_database_purpose_class()
     OR NEW.decision_kind IS DISTINCT FROM (CASE scope WHEN 'fictional_fixture' THEN 'fixture_authorization' WHEN 'canonical_rehearsal' THEN 'rehearsal_authorization'
                                                     WHEN 'canonical_local' THEN 'owner_acceptance' END) THEN
    RAISE EXCEPTION 'a decision has the kind of its execution scope, in a database of that purpose' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_execution_scope';
  END IF;
  IF scope = 'canonical_rehearsal' AND (NEW.owner_words !~ '^\[ESSAI SYNTHÉTIQUE\] ' OR public.teka_editorial_marker(NEW.owner_words, true) OR NEW.recorded_by_label !~ '^rehearsal:') THEN
    RAISE EXCEPTION 'a rehearsal authorisation is labelled as a simulation' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_rehearsal_label';
  END IF;
  IF scope = 'canonical_local' AND (public.teka_editorial_marker(NEW.owner_words, false) OR NEW.recorded_by_label ~ '^(fixture|rehearsal):') THEN
    RAISE EXCEPTION 'a genuine decision carries no reserved provenance marker' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_reserved_marker';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 5d. Findings: attribution (forced synthetic in synthetic scopes; stated in canonical_local) and markers.
CREATE FUNCTION public.teka_editorial_finding_scope_guard() RETURNS trigger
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
  ELSIF scope = 'canonical_local' THEN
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
-- 5e. Free text of resolutions, workflow notes and publication reasons: no [FICTIF] in rehearsal,
-- no reserved marker in canonical_local. (One branch per table: a field another table lacks is
-- never referenced.)
CREATE FUNCTION public.teka_editorial_text_scope_guard() RETURNS trigger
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
  IF scope IS NULL OR (scope = 'canonical_rehearsal' AND public.teka_editorial_marker(txt, true)) OR (scope = 'canonical_local' AND public.teka_editorial_marker(txt, false)) THEN
    RAISE EXCEPTION 'editorial text carries the provenance label of its scope only' USING ERRCODE = '23514', CONSTRAINT = 'editorial_text_scope_label';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER package_revision_scope_guard BEFORE INSERT ON public.package_revision FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_revision_scope_guard();
--> statement-breakpoint
CREATE TRIGGER lesson_revision_scope_guard BEFORE INSERT ON public.lesson_revision FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_lesson_scope_guard();
--> statement-breakpoint
CREATE TRIGGER owner_decision_scope_guard BEFORE INSERT ON public.owner_decision FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_decision_scope_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_finding_scope_guard BEFORE INSERT ON public.editorial_finding FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_finding_scope_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_finding_resolution_scope_guard BEFORE INSERT ON public.editorial_finding_resolution FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_text_scope_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_workflow_event_scope_guard BEFORE INSERT ON public.editorial_workflow_event FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_text_scope_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_publication_event_scope_guard BEFORE INSERT ON public.editorial_publication_event FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_text_scope_guard();
--> statement-breakpoint

-- 6. Function and table privileges of the new objects ---------------------------------------
REVOKE ALL ON FUNCTION public.teka_database_purpose_seal_guard(), public.teka_database_purpose_immutable(), public.teka_database_purpose_class(),
  public.teka_manifest_execution_scope(jsonb), public.teka_editorial_marker(text, boolean), public.teka_editorial_doc_marker(jsonb, boolean),
  public.teka_editorial_revision_scope_guard(), public.teka_editorial_lesson_scope_guard(), public.teka_editorial_decision_scope_guard(),
  public.teka_editorial_finding_scope_guard(), public.teka_editorial_text_scope_guard() FROM PUBLIC;
--> statement-breakpoint
-- The class and the manifest scope are read by the runtime (route / page gate, availability), by
-- teka_authz (its learning definers call the availability helper) and by teka_editor.
GRANT EXECUTE ON FUNCTION public.teka_database_purpose_class(), public.teka_manifest_execution_scope(jsonb) TO teka_app, teka_authz, teka_editor;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.teka_editorial_marker(text, boolean), public.teka_editorial_doc_marker(jsonb, boolean) TO teka_editor;
--> statement-breakpoint
REVOKE ALL ON TABLE public.database_purpose FROM PUBLIC;
--> statement-breakpoint
-- Non-secret metadata only (no sealing role, no timestamp); no write of any kind.
GRANT SELECT (id, purpose, database_name, system_identifier) ON public.database_purpose TO teka_app, teka_authz, teka_editor;
--> statement-breakpoint
-- (The new attribution columns need no grant: teka_app's table-level SELECT and teka_editor's
-- table-level SELECT, INSERT on editorial_qa_gate / editorial_finding (0018 section 8) cover them.)

-- 7. The replaced definers (owner teka_editor; the 0019 / 0021 mechanism) ---------------------
GRANT CREATE ON SCHEMA public TO teka_editor;
--> statement-breakpoint
SET LOCAL ROLE teka_editor;
--> statement-breakpoint
-- Create the monthly package of one month (pedagogical admin). One package per origin, year,
-- month and level; month gating; the origin is the database class's (the Phase 3D canonical
-- refusal is replaced by the sealed-purpose rule; a closed database refuses in the actor helper).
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
  origin := CASE WHEN cls = 'fictional_fixture' THEN 'fictional_fixture' WHEN cls IN ('canonical_rehearsal', 'canonical_local') THEN 'canonical' END;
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
-- Import ONE new immutable revision of a package (pedagogical admin): the 0021 body; the origin is
-- the class's; rehearsal / canonical_local label rules on assets and lessons (refusals before any
-- write); a canonical manifest states its executionScope next to its lessonRules.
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
  origin := CASE WHEN cls = 'fictional_fixture' THEN 'fictional_fixture' WHEN cls IN ('canonical_rehearsal', 'canonical_local') THEN 'canonical' END;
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
    IF cls = 'canonical_local' AND (public.teka_editorial_marker(x->>'altFr', false) OR public.teka_editorial_marker(x->>'provenanceReference', false)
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
    IF cls = 'canonical_local' AND public.teka_editorial_doc_marker(l, false) THEN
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
-- The decision view (editorial owner): the 0021 body; the summary (teka-presentation/2) also
-- states the execution scope, the rehearsal flag, each gate's attribution and whether its evidence is
-- a stored review document, and is bound to the version-2 review evidence. A presentation outside
-- the database's class is refused.
CREATE OR REPLACE FUNCTION public.teka_editorial_present(p_rev uuid, p_sha text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
  evidence jsonb;
  summary jsonb;
  pid uuid;
  rules text;
  scope text;
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  SELECT r.package_id INTO pkg FROM public.package_revision r WHERE r.id = p_rev;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || pkg);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['editorial_owner'], false);
  SELECT * INTO t FROM public.teka_editorial_target(p_rev, p_sha, true);
  IF t.t_state IS DISTINCT FROM 'ready_for_owner' THEN
    PERFORM public.teka_editorial_refuse('editorial_state_conflict');
  END IF;
  scope := public.teka_manifest_execution_scope(t.t_manifest);
  IF scope IS NULL OR scope IS DISTINCT FROM public.teka_database_purpose_class() THEN
    PERFORM public.teka_editorial_refuse('editorial_scope_closed');
  END IF;
  evidence := public.teka_editorial_review_evidence(p_rev);
  rules := public.teka_editorial_manifest_rules(t.t_manifest);
  summary := pg_catalog.jsonb_build_object(
    'schema', 'teka-presentation/2',
    'packageId', t.t_package, 'packageRevisionId', p_rev, 'revisionNo', t.t_revision_no, 'month', t.t_month, 'levels', pg_catalog.to_jsonb(t.t_levels),
    'contentOrigin', t.t_origin, 'fixture', t.t_origin = 'fictional_fixture', 'executionScope', scope, 'rehearsal', scope = 'canonical_rehearsal',
    'manifestSha256', t.t_sha,
    'lessonRules', rules, 'lessonRulesSource', CASE WHEN t.t_manifest ? 'lessonRules' THEN 'manifest' ELSE 'legacy_default' END,
    'datesPerLevel', (SELECT coalesce(pg_catalog.jsonb_object_agg(x.level, x.dates), '{}'::jsonb)
                        FROM (SELECT l.level, pg_catalog.jsonb_agg(l.lesson_date::text ORDER BY l.lesson_date) AS dates
                                FROM public.lesson_revision l WHERE l.package_revision_id = p_rev GROUP BY l.level) x),
    'lessonCount', (SELECT count(*) FROM public.lesson_revision l WHERE l.package_revision_id = p_rev),
    'gates', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('gate', q.gate, 'outcome', q.outcome, 'method', q.method, 'attribution', q.attribution,
                                                                                  'evidenceSha256', q.evidence_sha256, 'evidenceReference', q.evidence_reference,
                                                                                  'storedEvidence', q.evidence_document IS NOT NULL,
                                                                                  'actorRole', q.actor_role) ORDER BY q.gate), '[]'::jsonb)
                FROM (SELECT DISTINCT ON (g.gate) g.* FROM public.editorial_qa_gate g WHERE g.package_revision_id = p_rev ORDER BY g.gate, g.id DESC) q),
    'findings', (SELECT pg_catalog.jsonb_build_object('total', count(*), 'open', count(*) FILTER (WHERE l.is_open),
                          'openBlocking', count(*) FILTER (WHERE l.severity = 'blocking' AND l.is_open),
                          'fromEarlierRevisions', count(*) FILTER (WHERE l.finding_revision_id <> p_rev))
                   FROM public.teka_editorial_lineage_findings(p_rev) l),
    'lineageFindings', evidence->'findings',
    'reviewEvidenceSha256', public.teka_jsonb_sha256(evidence),
    'assets', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('mediaSha256', d.media_sha256, 'descriptorSha256', d.descriptor_sha256, 'altFr', d.alt_fr,
                                                                                   'provenanceKind', d.provenance_kind, 'provenanceReference', d.provenance_reference, 'licence', d.licence)
                                                   ORDER BY d.descriptor_sha256), '[]'::jsonb)
                 FROM public.editorial_revision_asset ra JOIN public.editorial_asset_descriptor d ON d.id = ra.descriptor_id WHERE ra.package_revision_id = p_rev),
    'presentedAt', a.a_now);
  INSERT INTO public.editorial_presentation (package_revision_id, manifest_sha256, presented_to_user_id, session_id, summary, summary_sha256)
  VALUES (p_rev, t.t_sha, a.a_user, a.a_session, summary, public.teka_jsonb_sha256(summary))
  RETURNING id INTO pid;
  RETURN summary || pg_catalog.jsonb_build_object('presentationId', pid, 'summarySha256', public.teka_jsonb_sha256(summary));
END;
$$;
--> statement-breakpoint
-- THE DECISION (editorial owner only, fresh password_totp proof consumed here): the 0018 body; the
-- decision kind is the one of the manifest's execution scope in a database of that class
-- (fixture_authorization / rehearsal_authorization / owner_acceptance), the owner's words carry the
-- label of the scope (verbatim, never rewritten) and the answer states the scope.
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
  kind := CASE scope WHEN 'fictional_fixture' THEN 'fixture_authorization' WHEN 'canonical_rehearsal' THEN 'rehearsal_authorization' WHEN 'canonical_local' THEN 'owner_acceptance' END;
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
  IF scope = 'canonical_local' AND public.teka_editorial_marker(p_owner_words, false) THEN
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
-- A declaration of the pedagogical, linguistic or media gate (pedagogical admin): the 0018 body
-- plus an OPTIONAL attribution and an OPTIONAL description of the work (DEFAULT NULL keeps every
-- existing fixture call). Synthetic scopes record synthetic_simulation whatever is asked;
-- canonical_local requires ai_supervisory (Codex's supervisory QA recorded by this account) or
-- human_self_attested (work this authenticated adult states they performed personally: a
-- self-declaration, not a proof of identity or expertise). Never names another person.
-- Evidence (Native05b gate item 4): the FIXTURE scope keeps the legacy citation of external
-- evidence (p_evidence_sha + p_reference, required; no p_work). A canonical-shaped scope
-- (canonical_rehearsal, canonical_local) takes NO caller digest: it requires p_work, accepts an
-- optional external reference (kept as text the declarer named, marked unverified) and stores the
-- teka-declared-review/1 document built HERE, after the locks and the actor check, from server
-- facts only; its SHA-256 is computed here (evidence_sha256).
DROP FUNCTION public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text);
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_declare_gate(p_rev uuid, p_sha text, p_gate text, p_outcome text, p_evidence_sha text, p_reference text, p_declaration text,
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
  ELSIF scope = 'canonical_local' THEN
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
REVOKE ALL ON FUNCTION public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text, text, text) TO teka_app;
--> statement-breakpoint
-- A finding: the 0018 body plus the same OPTIONAL attribution rule as the declarations.
DROP FUNCTION public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text);
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_record_finding(p_rev uuid, p_sha text, p_severity text, p_category text, p_level text, p_date date, p_activity smallint, p_body text,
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
  ELSIF scope = 'canonical_local' THEN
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
REVOKE ALL ON FUNCTION public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text, text) TO teka_app;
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
  dg oid := 'public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text, text, text)'::pg_catalog.regprocedure::oid;
  v2 oid := 'public.teka_editorial_lesson_issues(jsonb, text, text, date, text)'::pg_catalog.regprocedure::oid;
  lg oid := 'public.teka_lesson_revision_guard()'::pg_catalog.regprocedure::oid;
  rf oid := 'public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text, text)'::pg_catalog.regprocedure::oid;
BEGIN
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'the migration must end the replacement as the session role';
  END IF;
  IF pg_catalog.has_schema_privilege('teka_editor', 'public', 'CREATE') OR pg_catalog.has_schema_privilege('teka_authz', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'teka_editor / teka_authz must not keep CREATE on schema public';
  END IF;
  -- The definer inventory: teka_editor owns exactly thirteen, all SECURITY DEFINER, VOLATILE,
  -- pinned search_path, no PUBLIC EXECUTE, EXECUTE for teka_app; the two re-created ones keep one
  -- signature each, with their trailing optional arguments (declare_gate: attribution and work;
  -- record_finding: attribution).
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor';
  IF bad <> 13 OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor'
                           AND (NOT p.prosecdef OR p.proname !~ '^teka_editorial_' OR p.provolatile <> 'v' OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']
                                OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') OR NOT pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE'))) THEN
    RAISE EXCEPTION 'teka_editor function inventory check failed';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.proname IN ('teka_editorial_declare_gate', 'teka_editorial_record_finding')) <> 2
     OR (SELECT p.pronargdefaults FROM pg_catalog.pg_proc p WHERE p.oid = dg) <> 2 OR (SELECT p.pronargdefaults FROM pg_catalog.pg_proc p WHERE p.oid = rf) <> 1
     OR pg_catalog.pg_get_userbyid((SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid = dg)) <> 'teka_editor'
     OR pg_catalog.pg_get_userbyid((SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid = rf)) <> 'teka_editor' THEN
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
  -- The new invoker functions: owned by the migrator, no SECURITY DEFINER, pinned search_path, no PUBLIC EXECUTE.
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p
   WHERE p.oid IN ('public.teka_database_purpose_seal_guard()'::pg_catalog.regprocedure, 'public.teka_database_purpose_immutable()'::pg_catalog.regprocedure,
                   'public.teka_database_purpose_class()'::pg_catalog.regprocedure, 'public.teka_manifest_execution_scope(jsonb)'::pg_catalog.regprocedure,
                   'public.teka_editorial_marker(text, boolean)'::pg_catalog.regprocedure, 'public.teka_editorial_doc_marker(jsonb, boolean)'::pg_catalog.regprocedure,
                   'public.teka_editorial_revision_scope_guard()'::pg_catalog.regprocedure, 'public.teka_editorial_lesson_scope_guard()'::pg_catalog.regprocedure,
                   'public.teka_editorial_decision_scope_guard()'::pg_catalog.regprocedure, 'public.teka_editorial_finding_scope_guard()'::pg_catalog.regprocedure,
                   'public.teka_editorial_text_scope_guard()'::pg_catalog.regprocedure)
     AND p.proowner = helper_owner AND NOT p.prosecdef AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
     AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE');
  IF bad <> 11 THEN
    RAISE EXCEPTION 'new invoker function check failed';
  END IF;
  -- Exact EXECUTE of the class and scope helpers (runtime, authz, editor), the markers (editor only),
  -- and no grant at all on the trigger functions.
  IF NOT (pg_catalog.has_function_privilege('teka_app', 'public.teka_database_purpose_class()', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_authz', 'public.teka_database_purpose_class()', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_editor', 'public.teka_database_purpose_class()', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_app', 'public.teka_manifest_execution_scope(jsonb)', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_authz', 'public.teka_manifest_execution_scope(jsonb)', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_editor', 'public.teka_manifest_execution_scope(jsonb)', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_editor', 'public.teka_editorial_marker(text, boolean)', 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_editor', 'public.teka_editorial_doc_marker(jsonb, boolean)', 'EXECUTE'))
     OR pg_catalog.has_function_privilege('teka_app', 'public.teka_editorial_marker(text, boolean)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('teka_authz', 'public.teka_editorial_marker(text, boolean)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p CROSS JOIN unnest(ARRAY['teka_app', 'teka_authz', 'teka_editor']) AS r(role)
                 WHERE p.oid IN ('public.teka_database_purpose_seal_guard()'::pg_catalog.regprocedure, 'public.teka_database_purpose_immutable()'::pg_catalog.regprocedure,
                                 'public.teka_editorial_revision_scope_guard()'::pg_catalog.regprocedure, 'public.teka_editorial_lesson_scope_guard()'::pg_catalog.regprocedure,
                                 'public.teka_editorial_decision_scope_guard()'::pg_catalog.regprocedure, 'public.teka_editorial_finding_scope_guard()'::pg_catalog.regprocedure,
                                 'public.teka_editorial_text_scope_guard()'::pg_catalog.regprocedure)
                   AND pg_catalog.has_function_privilege(r.role, p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'new function ACL check failed';
  END IF;
  -- The purpose table: owned by the migrator, no RLS needed (no tenant), read-only non-secret
  -- columns for the three roles, no write privilege for anyone but its owner.
  IF pg_catalog.pg_get_userbyid((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = 'public.database_purpose'::pg_catalog.regclass)) <> session_user
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['teka_app', 'teka_authz', 'teka_editor']) AS r(role)
                 CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
                 WHERE pg_catalog.has_table_privilege(r.role, 'public.database_purpose', p.priv)
                    OR pg_catalog.has_any_column_privilege(r.role, 'public.database_purpose', 'INSERT')
                    OR pg_catalog.has_any_column_privilege(r.role, 'public.database_purpose', 'UPDATE')
                    OR pg_catalog.has_column_privilege(r.role, 'public.database_purpose', 'sealed_by', 'SELECT')
                    OR NOT pg_catalog.has_column_privilege(r.role, 'public.database_purpose', 'system_identifier', 'SELECT'))
     OR pg_catalog.has_table_privilege('public', 'public.database_purpose', 'SELECT') THEN
    RAISE EXCEPTION 'database_purpose privilege check failed';
  END IF;
  -- The new triggers, each BEFORE INSERT FOR EACH ROW (tgtype 7) / immutability (27 and 34), enabled.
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
                                                 ('public.editorial_publication_event'::pg_catalog.regclass, 'editorial_publication_event_scope_guard', 7::smallint))) <> 10 THEN
    RAISE EXCEPTION 'new trigger inventory check failed';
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
  -- The runtime role still writes no content or editorial record.
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY['monthly_package', 'package_revision', 'lesson_revision', 'owner_decision', 'published_lesson', 'editorial_qa_gate', 'editorial_finding',
                               'owner_decision_attestation', 'database_purpose']) AS t(name)
      CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS p(priv)
     WHERE pg_catalog.has_table_privilege('teka_app', 'public.' || t.name, p.priv)
        OR pg_catalog.has_any_column_privilege('teka_app', 'public.' || t.name, 'UPDATE')
        OR pg_catalog.has_any_column_privilege('teka_app', 'public.' || t.name, 'INSERT')) THEN
    RAISE EXCEPTION 'teka_app must not write content, editorial records or the database purpose';
  END IF;
  -- pg_control_system keeps its default ACL (PUBLIC EXECUTE): nothing was granted or revoked on it.
  IF (SELECT p.proacl FROM pg_catalog.pg_proc p WHERE p.oid = 'pg_catalog.pg_control_system()'::pg_catalog.regprocedure) IS NOT NULL THEN
    RAISE EXCEPTION 'pg_control_system ACL changed';
  END IF;
  -- The two extra replaced invokers (Native05b item 3) keep their owner, invoker shape, pinned
  -- search_path and ACL: the rules/2 helper EXECUTE for teka_editor only (0020), the 0012 trigger
  -- function executable by no runtime role.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid IN (v2, lg)
              AND (p.proowner <> helper_owner OR p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, pg_temp']))
     OR (SELECT p.provolatile FROM pg_catalog.pg_proc p WHERE p.oid = v2) <> 's'
     OR pg_catalog.has_function_privilege('public', v2, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_app', v2, 'EXECUTE')
     OR pg_catalog.has_function_privilege('teka_authz', v2, 'EXECUTE') OR NOT pg_catalog.has_function_privilege('teka_editor', v2, 'EXECUTE')
     OR pg_catalog.has_function_privilege('public', lg, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_app', lg, 'EXECUTE')
     OR (SELECT count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'teka_editorial_lesson_issues') <> 2 THEN
    RAISE EXCEPTION 'replaced lesson-rule invoker check failed';
  END IF;
  -- The stored review evidence column: its CHECK exists; no new grant was needed (table-level
  -- SELECT for teka_app, SELECT and INSERT for teka_editor, as for attribution).
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.editorial_qa_gate'::pg_catalog.regclass AND c.conname = 'editorial_qa_gate_evidence_document')
     OR pg_catalog.has_any_column_privilege('teka_app', 'public.editorial_qa_gate', 'INSERT') OR pg_catalog.has_any_column_privilege('teka_app', 'public.editorial_qa_gate', 'UPDATE') THEN
    RAISE EXCEPTION 'evidence_document check failed';
  END IF;
  -- The owner_decision CHECKs: exactly the new domain and pairing.
  IF (SELECT count(*) FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.owner_decision'::pg_catalog.regclass
        AND c.conname IN ('owner_decision_kind_check', 'owner_decision_origin_pairing') AND pg_catalog.pg_get_constraintdef(c.oid) ~ 'rehearsal_authorization|fixture_authorization') <> 2 THEN
    RAISE EXCEPTION 'owner_decision constraint check failed';
  END IF;
END
$$;
