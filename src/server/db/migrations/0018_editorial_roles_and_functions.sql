-- Phase 3D.2 reviewed migration 0018 (hand-written; drizzle-kit `generate --custom` made the
-- empty file and its snapshot, identical to 0017's): the editorial workflow's invariants, the
-- narrow forward extension of the effective-availability helper (Root Q7), the authoritative
-- SQL functions of the editorial workflow and their NOLOGIN owner teka_editor, and the grants.
-- Applied by scripts/db/migrate.ts as teka_migrator inside the single migrator transaction.
-- AUTHORED, NOT APPLIED: Root reviews this SQL, the function delta, the role bootstrap, the
-- grants and the lock order before it is applied anywhere. Migrations 0000-0016 are unchanged;
-- 0017/0018 (never applied) were corrected in place after Root's source review 01.
--
-- AUTHORITY. Every editorial write goes through ONE of the SECURITY DEFINER functions of
-- section 6 (owner teka_editor, pinned search_path, schema-qualified objects, no PUBLIC
-- EXECUTE, EXECUTE for teka_app only; two of them write nothing: the role probe and the
-- replay authorisation). The runtime role has no write privilege on any content
-- or editorial table. Each function re-derives the actor from the request context
-- (teka.session_id / teka.user_id bound to the current transaction, as teka_ctx_user()), never
-- from an argument: the session, the adult's status and verification, the credential version,
-- the security epoch, the verified factor, the password_totp staff session within 8 h of its
-- authentication and 30 min of its last activity, and the unrevoked staff grant of the role the
-- operation needs (pedagogical_admin and/or editorial_owner; Superadmin, household owner,
-- caregiver and parent never qualify). Sensitive operations (decision, visibility change,
-- withdrawal, restore) also validate and CONSUME a password_totp step-up proof of the same
-- actor, session and security epoch, 0 <= age <= 600 s, inside SQL, in the same transaction:
-- a direct teka_app call without such a proof fails, and any later refusal rolls the
-- consumption back with everything else.
--
-- ONE LOCK ORDER (every function; the HTTP layer adds only the idempotency lock first):
--   [TS] advisory "teka.idem.v1:<actor>:<operation>:<resource>:<key>", then (HTTP only)
--        teka_editorial_authorize(operation, action): steps 1, 2 and 5 for the capability of
--        THIS operation, BEFORE any stored answer is read (a replay never skips them)
--   1. the actor's auth_user row FOR NO KEY UPDATE         (teka_editorial_lock_actor): the
--      existing 3B per-adult lock L2 (src/server/auth/adult-lock.ts). It conflicts with the
--      FOR UPDATE of operator provisioning / family writes and with itself, so every
--      transaction that later deletes this adult's sessions is serialised with the editorial
--      operation BEFORE any session row is touched; the actor_user_id foreign keys written
--      later only need KEY SHARE, which this transaction's own lock already covers: no late
--      implicit wait on auth_user (finding D2-EDITORIAL-ACTOR-FK-LOCK-ORDER)
--   2. its auth_session row FOR UPDATE
--   3. sensitive only: its unconsumed auth_step_up rows FOR UPDATE (session -> proof: the
--      existing 3B order of consumeStepUp and of the ON DELETE CASCADE of a session delete)
--   4. ONE editorial advisory key: "teka.editorial.v1:package:<id>" (or ":month:<YYYY-MM>"
--      for a package creation); an import then takes "teka.editorial.v1:media:<sha256>" for
--      each distinct asset hash in ascending order (teka_editorial_lock_media), so a wait for
--      another package's import of the same bytes happens HERE, never inside a later
--      ON CONFLICT insert (finding D2-IMPORT-POST-ASSET-WAIT-SESSION)
--   5. clock_timestamp() captured AFTER all of these waits; actor, role, session lifetime and
--      proof age are judged on it (teka_editorial_actor). Inside PL/pgSQL statement_timestamp()
--      stays the OUTER statement's start, so it is never used for these decisions.
--   6. state checks and writes on fresh READ COMMITTED snapshots (every function is VOLATILE).
-- No function takes an actor-level lock after a package or media key, and no function holds
-- such a key while waiting for an actor or a session. A staff-grant revocation, a
-- security-epoch bump or a sign-out deletes the actor's sessions (0008 triggers): it therefore
-- serialises on step 1 (operator provisioning, password / MFA writes: the adult row) or step 2
-- (session deletes). If the revocation committed first, the function finds no session (401). If
-- the function holds the rows first, the revoker WAITS for it: the editorial operation
-- linearises BEFORE the revocation (the revocation then deletes the session). An uncommitted
-- blocked revocation never "wins" and is not reported as having won. Deadlocks are prevented by
-- this order, never caught and retried.
--
-- PROVENANCE (R9, Root Q6). Content origin is decided by the server: in a strictly disposable
-- database (teka_test_* / teka_e2e_*) imports are 'fictional_fixture' (labelled [FICTIF],
-- decided by a 'fixture_authorization'); anywhere else a CANONICAL import is REFUSED in Phase 3D
-- (teka_editorial_refuse('editorial_canonical_import_refused')), so no canonical package,
-- revision, decision or publication can be created by this migration's functions. The shared
-- canonical decision path (decision_kind 'owner_acceptance', attested) exists for a future,
-- separately authorised phase and is NOT exercised: 0012 already refuses an owner acceptance in
-- a disposable database, and canonical content cannot be imported.

-- 0. Preconditions: fail the whole migration if the role model is not as reviewed. ----------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'teka_authz' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
      AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit
  ) THEN
    RAISE EXCEPTION 'role teka_authz is missing or has unexpected attributes';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'teka_editor' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
      AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit
  ) THEN
    RAISE EXCEPTION 'role teka_editor is missing or has unexpected attributes (run npm run db:bootstrap)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'migrations must run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.pg_has_role('teka_app', 'teka_authz', 'MEMBER') OR pg_catalog.pg_has_role('teka_app', 'teka_migrator', 'MEMBER')
     OR pg_catalog.pg_has_role('teka_app', 'teka_editor', 'MEMBER') THEN
    RAISE EXCEPTION 'teka_app must not be a member of teka_authz, teka_editor or teka_migrator';
  END IF;
  -- The function owner inherits nothing: it is a member of no role at all.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members am JOIN pg_catalog.pg_roles r ON r.oid = am.member WHERE r.rolname = 'teka_editor') THEN
    RAISE EXCEPTION 'teka_editor must not be a member of any role';
  END IF;
END
$$;
--> statement-breakpoint

-- Temporary: teka_editor needs CREATE on the schema to receive function ownership. Revoked
-- again in section 9 (USAGE stays: its functions resolve schema-qualified objects).
GRANT USAGE, CREATE ON SCHEMA public TO teka_editor;
--> statement-breakpoint

-- 1. Small helpers (SECURITY INVOKER; EXECUTE for teka_editor only, section 8) ----------------
CREATE FUNCTION public.teka_editorial_refuse(code text) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- One SQLSTATE for every editorial refusal; the reason is the constraint name (mapped to a
  -- problem code by src/server/editorial/errors.ts). The transaction aborts: nothing is kept.
  RAISE EXCEPTION 'editorial request refused (%)', code USING ERRCODE = 'TKE01', CONSTRAINT = code;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_same_set(a text[], b text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT NOT EXISTS (SELECT pg_catalog.unnest(coalesce(a, '{}')) EXCEPT SELECT pg_catalog.unnest(coalesce(b, '{}')))
     AND NOT EXISTS (SELECT pg_catalog.unnest(coalesce(b, '{}')) EXCEPT SELECT pg_catalog.unnest(coalesce(a, '{}')))
$$;
--> statement-breakpoint
-- The canonical descriptor document (its SHA-256 is the descriptor's identity).
CREATE FUNCTION public.teka_editorial_descriptor_doc(media text, mtype text, origin text, alt text, kind text, ref text, licence text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.jsonb_build_object('schema', 'teka-asset-descriptor/1', 'mediaSha256', media, 'mediaType', mtype, 'contentOrigin', origin,
                                       'altFr', alt, 'provenanceKind', kind, 'provenanceReference', ref, 'licence', licence)
$$;
--> statement-breakpoint

-- Width and height read from the raster HEADER, or NULL when the bytes are not a well-formed
-- single-frame PNG / JPEG / WebP of the declared type (APNG, animated WebP and any other
-- format: NULL). The FULL pixel decode is done by the import path in the application
-- (src/server/editorial/assets.ts, sharp, warning-sensitive, pixel-limited) BEFORE this
-- function sees the bytes; SQL cannot decode pixels, so a direct SQL caller is bound by these
-- header, size and hash checks only (documented residual, Root review).
CREATE FUNCTION public.teka_editorial_raster_dims(b bytea, t text) RETURNS integer[]
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  n integer := pg_catalog.octet_length(b);
  o bigint;
  len bigint;
  m integer;
  w integer;
  h integer;
  i integer := 0;
  chunk bytea;
BEGIN
  IF b IS NULL OR n < 24 THEN
    RETURN NULL;
  END IF;
  IF t = 'image/png' THEN
    IF pg_catalog.substring(b, 1, 8) <> '\x89504e470d0a1a0a'::bytea OR pg_catalog.substring(b, 13, 4) <> '\x49484452'::bytea THEN
      RETURN NULL;
    END IF;
    w := (pg_catalog.get_byte(b, 16) << 24) | (pg_catalog.get_byte(b, 17) << 16) | (pg_catalog.get_byte(b, 18) << 8) | pg_catalog.get_byte(b, 19);
    h := (pg_catalog.get_byte(b, 20) << 24) | (pg_catalog.get_byte(b, 21) << 16) | (pg_catalog.get_byte(b, 22) << 8) | pg_catalog.get_byte(b, 23);
    -- Walk the chunks: an animation chunk (APNG) means more than one frame.
    o := 8;
    LOOP
      EXIT WHEN o + 8 > n;
      i := i + 1;
      IF i > 100000 THEN
        RETURN NULL;
      END IF;
      len := (pg_catalog.get_byte(b, o::integer)::bigint << 24) | (pg_catalog.get_byte(b, (o + 1)::integer) << 16) | (pg_catalog.get_byte(b, (o + 2)::integer) << 8) | pg_catalog.get_byte(b, (o + 3)::integer);
      chunk := pg_catalog.substring(b, (o + 5)::integer, 4);
      IF chunk IN ('\x6163544c'::bytea, '\x6663544c'::bytea, '\x66644154'::bytea) THEN
        RETURN NULL;
      END IF;
      EXIT WHEN chunk = '\x49454e44'::bytea;
      o := o + 12 + len;
    END LOOP;
  ELSIF t = 'image/jpeg' THEN
    IF pg_catalog.get_byte(b, 0) <> 255 OR pg_catalog.get_byte(b, 1) <> 216 OR pg_catalog.get_byte(b, 2) <> 255 THEN
      RETURN NULL;
    END IF;
    o := 2;
    LOOP
      i := i + 1;
      IF i > 100000 OR o + 4 > n OR pg_catalog.get_byte(b, o::integer) <> 255 THEN
        RETURN NULL;
      END IF;
      m := pg_catalog.get_byte(b, (o + 1)::integer);
      IF m = 255 THEN
        o := o + 1;
        CONTINUE;
      END IF;
      IF m = 216 OR m = 1 OR m BETWEEN 208 AND 215 THEN
        o := o + 2;
        CONTINUE;
      END IF;
      IF m = 217 OR m = 218 THEN
        RETURN NULL; -- end of image or scan data before any frame header
      END IF;
      IF m BETWEEN 192 AND 207 AND m NOT IN (196, 200, 204) THEN
        IF o + 9 > n THEN
          RETURN NULL;
        END IF;
        h := (pg_catalog.get_byte(b, (o + 5)::integer) << 8) | pg_catalog.get_byte(b, (o + 6)::integer);
        w := (pg_catalog.get_byte(b, (o + 7)::integer) << 8) | pg_catalog.get_byte(b, (o + 8)::integer);
        EXIT;
      END IF;
      len := (pg_catalog.get_byte(b, (o + 2)::integer) << 8) | pg_catalog.get_byte(b, (o + 3)::integer);
      IF len < 2 THEN
        RETURN NULL;
      END IF;
      o := o + 2 + len;
    END LOOP;
  ELSIF t = 'image/webp' THEN
    IF n < 30 OR pg_catalog.substring(b, 1, 4) <> '\x52494646'::bytea OR pg_catalog.substring(b, 9, 4) <> '\x57454250'::bytea THEN
      RETURN NULL;
    END IF;
    chunk := pg_catalog.substring(b, 13, 4);
    IF chunk = '\x56503820'::bytea THEN -- 'VP8 ' (lossy)
      IF pg_catalog.get_byte(b, 23) <> 157 OR pg_catalog.get_byte(b, 24) <> 1 OR pg_catalog.get_byte(b, 25) <> 42 THEN
        RETURN NULL;
      END IF;
      w := (pg_catalog.get_byte(b, 26) | (pg_catalog.get_byte(b, 27) << 8)) & 16383;
      h := (pg_catalog.get_byte(b, 28) | (pg_catalog.get_byte(b, 29) << 8)) & 16383;
    ELSIF chunk = '\x5650384c'::bytea THEN -- 'VP8L' (lossless)
      IF pg_catalog.get_byte(b, 20) <> 47 THEN
        RETURN NULL;
      END IF;
      w := 1 + (((pg_catalog.get_byte(b, 22) & 63) << 8) | pg_catalog.get_byte(b, 21));
      h := 1 + (((pg_catalog.get_byte(b, 24) & 15) << 10) | (pg_catalog.get_byte(b, 23) << 2) | ((pg_catalog.get_byte(b, 22) & 192) >> 6));
    ELSIF chunk = '\x56503858'::bytea THEN -- 'VP8X' (extended): the animation flag means frames
      IF (pg_catalog.get_byte(b, 20) & 2) <> 0 THEN
        RETURN NULL;
      END IF;
      w := 1 + (pg_catalog.get_byte(b, 24) | (pg_catalog.get_byte(b, 25) << 8) | (pg_catalog.get_byte(b, 26) << 16));
      h := 1 + (pg_catalog.get_byte(b, 27) | (pg_catalog.get_byte(b, 28) << 8) | (pg_catalog.get_byte(b, 29) << 16));
    ELSE
      RETURN NULL;
    END IF;
    o := 12;
    LOOP
      EXIT WHEN o + 8 > n;
      i := i + 1;
      IF i > 100000 THEN
        RETURN NULL;
      END IF;
      chunk := pg_catalog.substring(b, (o + 1)::integer, 4);
      IF chunk IN ('\x414e494d'::bytea, '\x414e4d46'::bytea) THEN -- ANIM / ANMF
        RETURN NULL;
      END IF;
      len := pg_catalog.get_byte(b, (o + 4)::integer) | (pg_catalog.get_byte(b, (o + 5)::integer) << 8) | (pg_catalog.get_byte(b, (o + 6)::integer) << 16) | (pg_catalog.get_byte(b, (o + 7)::integer)::bigint << 24);
      o := o + 8 + len + (len & 1);
    END LOOP;
  ELSE
    RETURN NULL;
  END IF;
  IF w IS NULL OR h IS NULL OR w < 1 OR h < 1 THEN
    RETURN NULL;
  END IF;
  RETURN ARRAY[w, h];
END;
$$;
--> statement-breakpoint

-- The structural rules of DAILY_LESSON_SPECIFICATION re-checked IN SQL on the actual stored
-- document (mirror of validateLesson in src/shared/contracts/lesson.ts, plus strict top-level,
-- activity and competencyLinks key sets; the application additionally applies the full strict
-- Zod contract before calling SQL). Returns stable issue codes; '{}' = valid.
CREATE FUNCTION public.teka_editorial_lesson_issues(c jsonb, crev text, lvl text, d date) RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  issues text[] := ARRAY[]::text[];
  allowed constant text[] := ARRAY['schema', 'lessonId', 'academicYear', 'level', 'date', 'contentOrigin', 'fixtureNotice', 'title', 'goals', 'childSentence',
    'competencyLinks', 'entryCheck', 'successIndicators', 'materials', 'preparation', 'segments', 'activities', 'englishParentBridge', 'practice',
    'embeddedRevision', 'observation', 'difficultyVariants', 'printerFreeVariant', 'safety', 'fatigueAndStop', 'screenUse', 'screenAway', 'limitations', 'illustrations'];
  act_keys constant text[] := ARRAY['adultGuided', 'competencies', 'dialogue', 'expectedChildAction', 'index', 'kind', 'minutes', 'optional', 'steps', 'title'];
  acts jsonb;
  segs jsonb;
  links jsonb;
  tags text[];
  linked text[];
  served text[];
  focus text[];
  review text[];
  observe text[];
  kinds text;
  total integer;
  guided integer;
  n integer;
BEGIN
  IF c IS NULL OR pg_catalog.jsonb_typeof(c) <> 'object' THEN
    RETURN ARRAY['schema_types'];
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(c) k WHERE NOT k = ANY (allowed)) THEN
    issues := issues || 'unknown_field'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.unnest(allowed) r WHERE r NOT IN ('fixtureNotice', 'illustrations') AND NOT c ? r) THEN
    issues := issues || 'missing_field'::text;
  END IF;
  IF c->>'schema' IS DISTINCT FROM 'teka-lesson/1' OR c->>'level' IS DISTINCT FROM lvl OR c->>'date' IS DISTINCT FROM d::text THEN
    issues := issues || 'lesson_scope'::text;
  END IF;
  acts := c->'activities';
  segs := c->'segments';
  links := c->'competencyLinks';
  -- Types needed by the rules below (an ill-typed document stops here: no cast can fail).
  IF pg_catalog.jsonb_typeof(acts) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(acts) NOT BETWEEN 3 AND 4
     OR pg_catalog.jsonb_typeof(segs) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(segs) NOT BETWEEN 2 AND 8
     OR pg_catalog.jsonb_typeof(links) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(links->'focus') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_typeof(links->'review') IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_typeof(links->'observe') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_typeof(links->'readinessChecks') IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_typeof(c->'embeddedRevision') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_typeof(c->'successIndicators') IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_typeof(c->'observation') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_typeof(c->'title') IS DISTINCT FROM 'string'
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) a
                 WHERE pg_catalog.jsonb_typeof(a) IS DISTINCT FROM 'object' OR coalesce(a->>'minutes', '') !~ '^[0-9]{1,2}$' OR coalesce(a->>'index', '') !~ '^[1-4]$'
                    OR pg_catalog.jsonb_typeof(a->'optional') IS DISTINCT FROM 'boolean' OR pg_catalog.jsonb_typeof(a->'adultGuided') IS DISTINCT FROM 'boolean'
                    OR pg_catalog.jsonb_typeof(a->'kind') IS DISTINCT FROM 'string' OR pg_catalog.jsonb_typeof(a->'competencies') IS DISTINCT FROM 'array')
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) a, pg_catalog.jsonb_array_elements(a->'competencies') x
                 WHERE pg_catalog.jsonb_typeof(x) IS DISTINCT FROM 'object' OR pg_catalog.jsonb_typeof(x->'tagKind') IS DISTINCT FROM 'string'
                    OR pg_catalog.jsonb_typeof(x->'competencyId') IS DISTINCT FROM 'string')
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(segs) s
                 WHERE pg_catalog.jsonb_typeof(s) IS DISTINCT FROM 'object' OR coalesce(s->>'minutes', '') !~ '^[0-9]{1,2}$'
                    OR pg_catalog.jsonb_typeof(s->'adultGuided') IS DISTINCT FROM 'boolean')
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(links->'readinessChecks') r WHERE pg_catalog.jsonb_typeof(r) IS DISTINCT FROM 'object')
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(c->'embeddedRevision') r WHERE pg_catalog.jsonb_typeof(r) IS DISTINCT FROM 'object')
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(c->'successIndicators') r WHERE pg_catalog.jsonb_typeof(r) IS DISTINCT FROM 'object')
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(c->'observation') r WHERE pg_catalog.jsonb_typeof(r) IS DISTINCT FROM 'object') THEN
    RETURN issues || 'schema_types'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) a, pg_catalog.jsonb_object_keys(a) k WHERE NOT k = ANY (act_keys))
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) a, pg_catalog.unnest(act_keys) r WHERE NOT a ? r) THEN
    issues := issues || 'activity_fields'::text;
  END IF;
  IF (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(links) k) IS DISTINCT FROM ARRAY['focus', 'observe', 'readinessChecks', 'review'] THEN
    issues := issues || 'competency_links_fields'::text;
  END IF;
  -- Illustrations: at most 4, {mediaSha256, activityIndex|null}, an existing activity, once each.
  IF c ? 'illustrations' THEN
    IF pg_catalog.jsonb_typeof(c->'illustrations') IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(c->'illustrations') > 4
       OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(c->'illustrations') x
                   WHERE CASE WHEN pg_catalog.jsonb_typeof(x) = 'object'
                              THEN (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(x) k) IS DISTINCT FROM ARRAY['activityIndex', 'mediaSha256']
                                   OR coalesce(x->>'mediaSha256', '') !~ '^[0-9a-f]{64}$'
                                   OR (pg_catalog.jsonb_typeof(x->'activityIndex') <> 'null'
                                       AND (coalesce(x->>'activityIndex', '') !~ '^[1-4]$' OR (x->>'activityIndex')::integer > pg_catalog.jsonb_array_length(acts)))
                              ELSE true END)
       OR (SELECT count(*) FROM pg_catalog.jsonb_array_elements(c->'illustrations') x)
          <> (SELECT count(DISTINCT (x->>'mediaSha256', coalesce(x->>'activityIndex', '0'))) FROM pg_catalog.jsonb_array_elements(c->'illustrations') x) THEN
      issues := issues || 'illustrations'::text;
    END IF;
  END IF;
  -- Matrix fidelity (§1 rule 2): the links and the served tags are EXACTLY the slot's tags.
  tags := ARRAY(SELECT t.kind || ':' || t.competency_id FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d);
  focus := ARRAY(SELECT pg_catalog.jsonb_array_elements_text(links->'focus'));
  review := ARRAY(SELECT pg_catalog.jsonb_array_elements_text(links->'review'));
  observe := ARRAY(SELECT pg_catalog.jsonb_array_elements_text(links->'observe'));
  linked := ARRAY(SELECT 'focus:' || pg_catalog.unnest(focus)) || ARRAY(SELECT 'review:' || pg_catalog.unnest(review)) || ARRAY(SELECT 'observe:' || pg_catalog.unnest(observe));
  served := ARRAY(SELECT (x->>'tagKind') || ':' || (x->>'competencyId') FROM pg_catalog.jsonb_array_elements(acts) a, pg_catalog.jsonb_array_elements(a->'competencies') x);
  IF NOT public.teka_editorial_same_set(tags, linked) THEN
    issues := issues || 'matrix_links_not_exact'::text;
  END IF;
  IF NOT public.teka_editorial_same_set(tags, served) THEN
    issues := issues || 'matrix_tags_not_served_exactly'::text;
  END IF;
  IF NOT public.teka_editorial_same_set(
       ARRAY(SELECT t.competency_id FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.readiness_check),
       ARRAY(SELECT r->>'competencyId' FROM pg_catalog.jsonb_array_elements(links->'readinessChecks') r)) THEN
    issues := issues || 'readiness_checks_not_exact'::text;
  END IF;
  IF NOT public.teka_editorial_same_set(review, ARRAY(SELECT r->>'competencyId' FROM pg_catalog.jsonb_array_elements(c->'embeddedRevision') r)) THEN
    issues := issues || 'embedded_revision_not_one_per_review'::text;
  END IF;
  IF NOT public.teka_editorial_same_set(focus, ARRAY(SELECT r->>'competencyId' FROM pg_catalog.jsonb_array_elements(c->'successIndicators') r)) THEN
    issues := issues || 'success_indicators_not_one_per_focus'::text;
  END IF;
  -- Observation priorities (DAILY_LESSON_SPECIFICATION §3, accepted rule, STRICT): among the
  -- observe ids or a focus id. Root decision on finding D2-F1 (D2-CONSOLIDATION-CANONICAL-SCOPE):
  -- ONLY for FICTIONAL fixture content in a strictly disposable database, a review-only
  -- consolidation slot may observe one of its review ids, so that the fictional September can
  -- exercise the workflow. Canonical content keeps the accepted rule unchanged (the policy of the
  -- 19 review-only annual slots is reconciled before any real monthly authoring; not an owner
  -- decision). Same rule as validateLesson(..., { fixtureConsolidationFallback }).
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(c->'observation') r
              WHERE NOT coalesce(r->>'competencyId', '') = ANY (CASE WHEN c->>'contentOrigin' = 'fictional_fixture' AND public.teka_is_disposable_database()
                                                                          AND cardinality(tags) > 0 AND NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(tags) x WHERE x NOT LIKE 'review:%')
                                                                     THEN review ELSE observe || focus END)) THEN
    issues := issues || 'observation_not_planned'::text;
  END IF;
  -- Activities 1..n in order; the nominal 45-minute budget; level shapes.
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) WITH ORDINALITY a(v, i) WHERE (a.v->>'index')::integer <> a.i) THEN
    issues := issues || 'activity_order'::text;
  END IF;
  total := (SELECT coalesce(sum((s->>'minutes')::integer), 0) FROM pg_catalog.jsonb_array_elements(segs) s)
         + (SELECT coalesce(sum((a->>'minutes')::integer), 0) FROM pg_catalog.jsonb_array_elements(acts) a);
  IF total NOT BETWEEN 40 AND 45 THEN
    issues := issues || 'nominal_budget_not_about_45'::text;
  END IF;
  n := pg_catalog.jsonb_array_length(acts);
  IF lvl = 'PS' THEN
    kinds := (SELECT pg_catalog.string_agg(a->>'kind', ',' ORDER BY i) FROM pg_catalog.jsonb_array_elements(acts) WITH ORDINALITY x(a, i));
    IF kinds IS DISTINCT FROM 'micro_block,micro_block,play,story' THEN
      issues := issues || 'ps_activity_shape'::text;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) a WHERE (a->>'optional')::boolean) THEN
      issues := issues || 'ps_no_optional_activity'::text;
    END IF;
    guided := (SELECT coalesce(sum((s->>'minutes')::integer), 0) FROM pg_catalog.jsonb_array_elements(segs) s WHERE (s->>'adultGuided')::boolean)
            + (SELECT coalesce(sum((a->>'minutes')::integer), 0) FROM pg_catalog.jsonb_array_elements(acts) a WHERE (a->>'adultGuided')::boolean);
    IF guided NOT BETWEEN 10 AND 15 THEN
      issues := issues || 'ps_guided_time_10_15'::text;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) a WHERE a->>'kind' IN ('micro_block', 'story') AND (a->>'minutes')::integer NOT BETWEEN 3 AND 4) THEN
      issues := issues || 'ps_guided_block_3_4'::text;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) a WHERE a->>'kind' = 'play' AND (a->>'minutes')::integer NOT BETWEEN 8 AND 14) THEN
      issues := issues || 'ps_play_8_14'::text;
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) a WHERE a->>'kind' <> 'block') THEN
      issues := issues || 'gs_activity_shape'::text;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) WITH ORDINALITY x(a, i) WHERE x.i <= 3 AND (x.a->>'optional')::boolean) THEN
      issues := issues || 'gs_blocks_1_3_required'::text;
    END IF;
    IF n = 4 AND (NOT (acts->3->>'optional')::boolean OR (acts->3->>'minutes')::integer NOT BETWEEN 5 AND 6) THEN
      issues := issues || 'gs_block4_optional_5_6'::text;
    END IF;
    IF (SELECT sum((a->>'minutes')::integer) FROM pg_catalog.jsonb_array_elements(acts) a) > 28 THEN
      issues := issues || 'gs_blocks_budget_28'::text;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(acts) WITH ORDINALITY x(a, i) WHERE x.i <= 3 AND (x.a->>'minutes')::integer NOT BETWEEN 5 AND 10) THEN
      issues := issues || 'gs_block_5_10'::text;
    END IF;
  END IF;
  -- Provenance (R9): data-level fixture label.
  IF c->>'contentOrigin' = 'fictional_fixture' THEN
    IF coalesce(c->>'title', '') !~ '^\[FICTIF\] ' THEN
      issues := issues || 'fixture_title_label'::text;
    END IF;
    IF coalesce(pg_catalog.btrim(c->>'fixtureNotice'), '') = '' THEN
      issues := issues || 'fixture_notice_missing'::text;
    END IF;
  ELSIF coalesce(c->>'title', '') ~ 'FICTIF' OR c ? 'fixtureNotice' THEN
    issues := issues || 'canonical_fixture_label'::text;
  END IF;
  IF c->>'lessonId' IS DISTINCT FROM 'TK-LSN-' || lvl || '-' || d::text THEN
    issues := issues || 'lesson_id'::text;
  END IF;
  RETURN issues;
END;
$$;
--> statement-breakpoint

-- 2. Invariants of the editorial tables (SECURITY INVOKER triggers) -----------------------------
CREATE FUNCTION public.teka_editorial_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'editorial records are immutable (%)', TG_TABLE_NAME USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_media_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  dims integer[];
BEGIN
  -- The key is the hash of the ACTUAL stored bytes; the size is their actual length.
  IF NEW.sha256 IS DISTINCT FROM pg_catalog.encode(pg_catalog.sha256(NEW.bytes), 'hex') OR NEW.byte_size IS DISTINCT FROM pg_catalog.octet_length(NEW.bytes) THEN
    RAISE EXCEPTION 'media bytes do not match their hash or size' USING ERRCODE = '23514', CONSTRAINT = 'editorial_media_bytes_bound';
  END IF;
  dims := public.teka_editorial_raster_dims(NEW.bytes, NEW.media_type);
  IF dims IS NULL OR dims[1] IS DISTINCT FROM NEW.width OR dims[2] IS DISTINCT FROM NEW.height THEN
    RAISE EXCEPTION 'media bytes are not a single-frame raster of the declared type and size' USING ERRCODE = '23514', CONSTRAINT = 'editorial_media_raster';
  END IF;
  NEW.created_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_descriptor_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.descriptor_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(public.teka_editorial_descriptor_doc(NEW.media_sha256, NEW.media_type, NEW.content_origin,
       NEW.alt_fr, NEW.provenance_kind, NEW.provenance_reference, NEW.licence)) THEN
    RAISE EXCEPTION 'descriptor SHA-256 mismatch' USING ERRCODE = '23514', CONSTRAINT = 'editorial_asset_descriptor_sha_bound';
  END IF;
  IF NEW.content_origin = 'fictional_fixture' THEN
    IF NOT public.teka_is_disposable_database() THEN
      RAISE EXCEPTION 'fictional fixture content exists only in a strictly disposable database' USING ERRCODE = '42501';
    END IF;
    IF NEW.alt_fr !~ '^\[FICTIF\] ' OR NEW.provenance_reference !~ '^\[FICTIF\] ' THEN
      RAISE EXCEPTION 'a fixture asset is labelled [FICTIF]' USING ERRCODE = '23514', CONSTRAINT = 'editorial_asset_descriptor_fixture_label';
    END IF;
  ELSIF NEW.alt_fr ~ 'FICTIF' OR NEW.provenance_reference ~ 'FICTIF' THEN
    RAISE EXCEPTION 'canonical content never carries the fixture label' USING ERRCODE = '23514', CONSTRAINT = 'editorial_asset_descriptor_fixture_label';
  END IF;
  NEW.created_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_revision_asset_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.package_revision r
      JOIN public.editorial_asset_descriptor d ON d.id = NEW.descriptor_id AND d.content_origin = r.content_origin
     WHERE r.id = NEW.package_revision_id
       AND pg_catalog.jsonb_typeof(r.manifest->'assets') = 'array'
       AND EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(r.manifest->'assets') e
                    WHERE e->>'descriptorSha256' = NEW.descriptor_sha256 AND e->>'mediaSha256' = NEW.media_sha256)
  ) THEN
    RAISE EXCEPTION 'a revision asset is listed in its manifest, with its provenance origin' USING ERRCODE = '23514', CONSTRAINT = 'editorial_revision_assets_bound';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- At commit (package revision AND each binding): the bindings are EXACTLY the manifest's assets
-- and every lesson illustration names one of them. A binding added to an older revision later
-- would make the set differ, so it is refused at its own commit.
CREATE FUNCTION public.teka_editorial_revision_assets_at_commit() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  rev uuid;
  m jsonb;
BEGIN
  -- (Two statements: a record field that the other table lacks must never be referenced.)
  IF TG_TABLE_NAME = 'package_revision' THEN
    rev := NEW.id;
  ELSE
    rev := NEW.package_revision_id;
  END IF;
  SELECT coalesce(r.manifest->'assets', '[]'::jsonb) INTO m FROM public.package_revision r WHERE r.id = rev;
  IF pg_catalog.jsonb_typeof(m) IS DISTINCT FROM 'array'
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(m) e
                 WHERE CASE WHEN pg_catalog.jsonb_typeof(e) = 'object'
                            THEN (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(e) k) IS DISTINCT FROM ARRAY['descriptorSha256', 'mediaSha256']
                            ELSE true END)
     OR pg_catalog.jsonb_array_length(m) <> (SELECT count(*) FROM public.editorial_revision_asset a WHERE a.package_revision_id = rev)
     OR EXISTS (SELECT e->>'descriptorSha256', e->>'mediaSha256' FROM pg_catalog.jsonb_array_elements(m) e
                EXCEPT SELECT a.descriptor_sha256, a.media_sha256 FROM public.editorial_revision_asset a WHERE a.package_revision_id = rev)
     OR EXISTS (SELECT 1 FROM public.lesson_revision l, pg_catalog.jsonb_array_elements(coalesce(l.content->'illustrations', '[]'::jsonb)) i
                 WHERE l.package_revision_id = rev
                   AND NOT EXISTS (SELECT 1 FROM public.editorial_revision_asset a WHERE a.package_revision_id = rev AND a.media_sha256 = i->>'mediaSha256')) THEN
    RAISE EXCEPTION 'a package revision binds exactly the assets of its manifest' USING ERRCODE = '23514', CONSTRAINT = 'editorial_revision_assets_bound';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

-- The workflow graph, enforced on every event whoever writes it:
--   (none) -> draft -> in_review -> ready_for_owner -> owner_accepted -> published_local
--   in_review | ready_for_owner -> changes_requested ;  ready_for_owner -> owner_rejected
-- changes_requested, owner_rejected and published_local are final for THAT revision (a
-- correction is a NEW immutable revision). Each state at most once (UNIQUE, 0017).
CREATE FUNCTION public.teka_editorial_workflow_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cur text;
  sha text;
BEGIN
  SELECT r.manifest_sha256 INTO sha FROM public.package_revision r WHERE r.id = NEW.package_revision_id;
  IF NEW.manifest_sha256 IS DISTINCT FROM sha THEN
    RAISE EXCEPTION 'a workflow event is bound to the manifest of its revision' USING ERRCODE = '23514', CONSTRAINT = 'editorial_workflow_manifest_bound';
  END IF;
  SELECT e.to_state INTO cur FROM public.editorial_workflow_event e WHERE e.package_revision_id = NEW.package_revision_id ORDER BY e.id DESC LIMIT 1;
  IF NEW.from_state IS DISTINCT FROM cur
     OR NOT ((cur IS NULL AND NEW.to_state = 'draft')
          OR (cur = 'draft' AND NEW.to_state = 'in_review')
          OR (cur = 'in_review' AND NEW.to_state IN ('changes_requested', 'ready_for_owner'))
          OR (cur = 'ready_for_owner' AND NEW.to_state IN ('changes_requested', 'owner_accepted', 'owner_rejected'))
          OR (cur = 'owner_accepted' AND NEW.to_state = 'published_local')) THEN
    RAISE EXCEPTION 'workflow transition not allowed' USING ERRCODE = '23514', CONSTRAINT = 'editorial_workflow_transition';
  END IF;
  IF (NEW.to_state IN ('draft', 'in_review', 'ready_for_owner') AND NEW.actor_role <> 'pedagogical_admin')
     OR (NEW.to_state IN ('owner_accepted', 'owner_rejected', 'published_local') AND NEW.actor_role <> 'editorial_owner') THEN
    RAISE EXCEPTION 'workflow transition by the wrong capability' USING ERRCODE = '23514', CONSTRAINT = 'editorial_workflow_transition';
  END IF;
  IF NEW.to_state IN ('owner_accepted', 'owner_rejected') AND NOT EXISTS (
       SELECT 1 FROM public.owner_decision d WHERE d.package_revision_id = NEW.package_revision_id AND d.bound_manifest_sha256 = sha
          AND (d.decision = 'rejected') = (NEW.to_state = 'owner_rejected')) THEN
    RAISE EXCEPTION 'an owner state follows the recorded decision' USING ERRCODE = '23514', CONSTRAINT = 'editorial_workflow_transition';
  END IF;
  IF NEW.to_state = 'published_local' AND NOT EXISTS (
       SELECT 1 FROM public.editorial_publication_event p WHERE p.package_revision_id = NEW.package_revision_id AND p.kind = 'published') THEN
    RAISE EXCEPTION 'published_local follows an actual local publication' USING ERRCODE = '23514', CONSTRAINT = 'editorial_workflow_transition';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_finding_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.manifest_sha256 IS DISTINCT FROM (SELECT r.manifest_sha256 FROM public.package_revision r WHERE r.id = NEW.package_revision_id) THEN
    RAISE EXCEPTION 'a finding is bound to the manifest of its revision' USING ERRCODE = '23514', CONSTRAINT = 'editorial_finding_manifest_bound';
  END IF;
  IF NEW.level IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.lesson_revision l WHERE l.package_revision_id = NEW.package_revision_id AND l.level = NEW.level AND l.lesson_date = NEW.lesson_date
          AND (NEW.activity_index IS NULL OR NEW.activity_index <= l.activity_count)) THEN
    RAISE EXCEPTION 'a finding names a lesson (and activity) of its revision' USING ERRCODE = '23514', CONSTRAINT = 'editorial_finding_scope_bound';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_resolution_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.resolved_in_package_revision_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.package_revision f JOIN public.package_revision r ON r.package_id = f.package_id AND r.revision_no >= f.revision_no
        WHERE f.id = NEW.package_revision_id AND r.id = NEW.resolved_in_package_revision_id) THEN
    RAISE EXCEPTION 'a correction is a revision of the same package, not older than the finding' USING ERRCODE = '23514', CONSTRAINT = 'editorial_finding_resolution_bound';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_qa_gate_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r record;
BEGIN
  SELECT x.manifest_sha256, x.content_origin INTO r FROM public.package_revision x WHERE x.id = NEW.package_revision_id;
  IF NEW.manifest_sha256 IS DISTINCT FROM r.manifest_sha256 THEN
    RAISE EXCEPTION 'a QA gate is bound to the manifest of its revision' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_manifest_bound';
  END IF;
  IF NEW.method = 'computed' THEN
    -- The technical outcome IS the computed report's; the evidence hash IS the report's hash.
    IF NEW.report->>'manifestSha256' IS DISTINCT FROM r.manifest_sha256 OR NEW.evidence_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.report)
       OR (NEW.outcome = 'pass') IS DISTINCT FROM (NEW.report->>'pass' = 'true') THEN
      RAISE EXCEPTION 'a computed gate states its own report' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_computed_bound';
    END IF;
  ELSIF NEW.method = 'declared' THEN
    IF r.content_origin = 'fictional_fixture' AND NEW.declaration !~ '^\[FICTIF\] ' THEN
      RAISE EXCEPTION 'a declaration on fictional content is labelled [FICTIF]' USING ERRCODE = '23514', CONSTRAINT = 'editorial_qa_gate_fixture_label';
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
CREATE FUNCTION public.teka_editorial_presentation_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.manifest_sha256 IS DISTINCT FROM (SELECT r.manifest_sha256 FROM public.package_revision r WHERE r.id = NEW.package_revision_id)
     OR NEW.summary->>'manifestSha256' IS DISTINCT FROM NEW.manifest_sha256
     OR NEW.summary_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.summary) THEN
    RAISE EXCEPTION 'a presentation is bound to the manifest and summary shown' USING ERRCODE = '23514', CONSTRAINT = 'editorial_presentation_bound';
  END IF;
  NEW.presented_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_attestation_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.owner_decision d
      JOIN public.editorial_presentation p ON p.id = NEW.presentation_id AND p.package_revision_id = d.package_revision_id
     WHERE d.id = NEW.owner_decision_id AND d.bound_manifest_sha256 = NEW.bound_manifest_sha256 AND p.manifest_sha256 = NEW.bound_manifest_sha256
       AND p.presented_to_user_id = NEW.actor_user_id AND p.session_id = NEW.session_id
  ) THEN
    RAISE EXCEPTION 'an attestation binds the decision to the presentation shown to the same actor and session' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_attestation_bound';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- At commit: a (future, canonical) owner acceptance exists only together with its attestation,
-- i.e. only through teka_editorial_decide (fixture authorisations of the 3C seeder unchanged).
CREATE FUNCTION public.teka_editorial_decision_attested_at_commit() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.decision_kind = 'owner_acceptance' AND NOT EXISTS (SELECT 1 FROM public.owner_decision_attestation a WHERE a.owner_decision_id = NEW.id) THEN
    RAISE EXCEPTION 'an owner acceptance is recorded with its attestation' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_attested';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_visibility_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.owner_decision d JOIN public.package_revision r ON r.id = d.package_revision_id
     WHERE d.id = NEW.owner_decision_id AND d.package_revision_id = NEW.package_revision_id
       AND d.decision IN ('accepted', 'accepted_subset') AND d.visibility_scope = 'hidden'
       AND d.bound_manifest_sha256 = r.manifest_sha256 AND NEW.bound_manifest_sha256 = r.manifest_sha256
  ) THEN
    RAISE EXCEPTION 'only a hidden acceptance of this exact manifest becomes visible' USING ERRCODE = '23514', CONSTRAINT = 'owner_visibility_change_bound';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_publication_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.lesson_revision l JOIN public.owner_decision d ON d.package_revision_id = l.package_revision_id
     WHERE l.id = NEW.lesson_revision_id AND l.package_revision_id = NEW.package_revision_id AND d.id = NEW.owner_decision_id
       AND l.level = NEW.level AND l.lesson_date = NEW.lesson_date AND l.academic_year_id = NEW.academic_year_id
       AND d.decision IN ('accepted', 'accepted_subset')
       AND (d.decision = 'accepted' OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(d.accepted_scope) s WHERE s->>'level' = l.level AND s->>'date' = l.lesson_date::text))
  ) THEN
    RAISE EXCEPTION 'a publication event names an accepted lesson of its revision' USING ERRCODE = '23514', CONSTRAINT = 'editorial_publication_event_bound';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER editorial_media_guard BEFORE INSERT ON public.editorial_media FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_media_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_asset_descriptor_guard BEFORE INSERT ON public.editorial_asset_descriptor FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_descriptor_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_revision_asset_guard BEFORE INSERT ON public.editorial_revision_asset FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_revision_asset_guard();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER editorial_revision_asset_at_commit AFTER INSERT ON public.editorial_revision_asset
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_revision_assets_at_commit();
--> statement-breakpoint
-- Additive trigger on the 0011 table (the 0012 triggers are unchanged).
CREATE CONSTRAINT TRIGGER package_revision_assets_at_commit AFTER INSERT ON public.package_revision
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_revision_assets_at_commit();
--> statement-breakpoint
CREATE TRIGGER editorial_workflow_event_guard BEFORE INSERT ON public.editorial_workflow_event FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_workflow_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_finding_guard BEFORE INSERT ON public.editorial_finding FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_finding_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_finding_resolution_guard BEFORE INSERT ON public.editorial_finding_resolution FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_resolution_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_qa_gate_guard BEFORE INSERT ON public.editorial_qa_gate FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_qa_gate_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_presentation_guard BEFORE INSERT ON public.editorial_presentation FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_presentation_guard();
--> statement-breakpoint
CREATE TRIGGER owner_decision_attestation_guard BEFORE INSERT ON public.owner_decision_attestation FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_attestation_guard();
--> statement-breakpoint
-- Additive trigger on the 0011 table (the 0012 owner_decision_guard is unchanged).
CREATE CONSTRAINT TRIGGER owner_decision_attested_at_commit AFTER INSERT ON public.owner_decision
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_decision_attested_at_commit();
--> statement-breakpoint
CREATE TRIGGER owner_visibility_change_guard BEFORE INSERT ON public.owner_visibility_change FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_visibility_guard();
--> statement-breakpoint
CREATE TRIGGER editorial_publication_event_guard BEFORE INSERT ON public.editorial_publication_event FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_publication_guard();
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['editorial_media', 'editorial_asset_descriptor', 'editorial_revision_asset', 'editorial_workflow_event', 'editorial_finding',
                           'editorial_finding_resolution', 'editorial_qa_gate', 'editorial_presentation', 'owner_decision_attestation',
                           'owner_visibility_change', 'editorial_publication_event'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_immutable()', t || '_immutable', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.teka_editorial_immutable()', t || '_no_truncate', t);
  END LOOP;
END;
$$;
--> statement-breakpoint

-- 3. Effective availability: the NARROW forward extension (Root Q7) ---------------------------
-- Replaces the 0012 body (the 0012 file is unchanged; same signature, owner and ACL). Exactly two
-- changes, everything else identical:
--   a. the effective visibility of the decision is 'family_app' when the decision says so OR an
--      owner_visibility_change made that exact hidden acceptance visible;
--   b. a lesson revision whose LATEST withdrawn/restored publication event is 'withdrawn' is not
--      available for NEW starts or catch-up sources (safety withdrawal), until restored.
-- Started sessions do not depend on it (they pin their revision): withdrawal, supersession and
-- restore never touch a historical session. With no editorial event (every 3C fixture), the
-- result is exactly the 0012 result.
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
       AND ((l.content_origin = 'canonical' AND d.decision_kind = 'owner_acceptance')
            OR (l.content_origin = 'fictional_fixture' AND d.decision_kind = 'fixture_authorization' AND public.teka_is_disposable_database()))
       AND NOT EXISTS (SELECT 1 FROM public.package_revision newer WHERE newer.package_id = pr.package_id AND newer.revision_no > pr.revision_no)
       AND l.content_sha256 = public.teka_jsonb_sha256(l.content)
       AND pr.manifest_sha256 = public.teka_jsonb_sha256(pr.manifest)
       AND coalesce((SELECT e.kind FROM public.editorial_publication_event e
                      WHERE e.lesson_revision_id = l.id AND e.kind IN ('withdrawn', 'restored')
                      ORDER BY e.id DESC LIMIT 1), 'restored') <> 'withdrawn'
  )
$$;
--> statement-breakpoint

-- 4. Actor, lock and state helpers (SECURITY INVOKER: they run as the calling definer's owner,
-- teka_editor; EXECUTE for teka_editor only) ---------------------------------------------------
-- The request context bound to THIS transaction (same rules as teka_ctx_user()), or NULLs.
CREATE FUNCTION public.teka_editorial_context(OUT o_user uuid, OUT o_session uuid)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  sid text := pg_catalog.current_setting('teka.session_id', true);
  uid text := pg_catalog.current_setting('teka.user_id', true);
  xid text := pg_catalog.current_setting('teka.ctx_xact', true);
  cur text := pg_catalog.pg_current_xact_id_if_assigned()::text;
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
  IF sid IS NULL OR uid IS NULL OR xid IS NULL OR cur IS NULL OR sid !~ uuid_re OR uid !~ uuid_re OR xid !~ '^[0-9]{1,20}$' OR xid <> cur THEN
    RETURN;
  END IF;
  o_user := uid::uuid;
  o_session := sid::uuid;
END;
$$;
--> statement-breakpoint
-- Lock order steps 1-3: the adult, its session, (sensitive) its proofs. These statements carry
-- NO clock (they may wait).
CREATE FUNCTION public.teka_editorial_lock_actor(need_proof boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  c record;
BEGIN
  SELECT * INTO c FROM public.teka_editorial_context();
  IF c.o_user IS NULL THEN
    PERFORM public.teka_editorial_refuse('editorial_unauthenticated');
  END IF;
  -- The per-adult lock L2 (same mode as lockAdult): BEFORE any session row.
  PERFORM 1 FROM public.auth_user u WHERE u.id = c.o_user FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_unauthenticated');
  END IF;
  PERFORM 1 FROM public.auth_session s WHERE s.id = c.o_session AND s.user_id = c.o_user FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_unauthenticated');
  END IF;
  IF need_proof THEN
    PERFORM 1 FROM public.auth_step_up p WHERE p.session_id = c.o_session AND p.user_id = c.o_user AND p.consumed_at IS NULL FOR UPDATE;
  END IF;
END;
$$;
--> statement-breakpoint
-- Lock order step 4: the ONE editorial key of the operation.
CREATE FUNCTION public.teka_editorial_lock_key(k text) RETURNS void
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('teka.editorial.v1:' || k, 0))
$$;
--> statement-breakpoint
-- Lock order step 4 (import only, after the package key, before the fresh clock): one key per
-- distinct asset hash, ascending (byte order), so two imports sharing images always queue in
-- the same order and the media / descriptor ON CONFLICT inserts below never wait for another
-- transaction (the only writer of these tables is the import, which holds the keys until
-- commit). An array the import will refuse anyway (not an array, more than 8 entries) takes no
-- key; an entry without a well-formed hash takes none either (it is refused before any insert).
CREATE FUNCTION public.teka_editorial_lock_media(p_assets jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  m text;
BEGIN
  IF pg_catalog.jsonb_typeof(p_assets) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(p_assets) > 8 THEN
    RETURN;
  END IF;
  FOR m IN SELECT DISTINCT e->>'mediaSha256' COLLATE "C" AS sha FROM pg_catalog.jsonb_array_elements(p_assets) e
            WHERE pg_catalog.jsonb_typeof(e) = 'object' AND coalesce(e->>'mediaSha256', '') ~ '^[0-9a-f]{64}$'
            ORDER BY 1 LOOP
    PERFORM public.teka_editorial_lock_key('media:' || m);
  END LOOP;
END;
$$;
--> statement-breakpoint
-- The capability of each authoritative operation (and of each transition): ONE map, used by
-- the transitions and by the replay authorisation (finding D2-IDEMPOTENT-REPLAY-FRESH-AUTH);
-- the other entry points name the same roles literally (a unit test pins the equality, and the
-- application's fast pre-check, src/server/authz/policy.ts). NULL = not an operation.
CREATE FUNCTION public.teka_editorial_operation_roles(p_operation text, p_action text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN p_operation = 'editorial.revision.transition' THEN
      CASE p_action
        WHEN 'submit_for_review' THEN ARRAY['pedagogical_admin']
        WHEN 'mark_ready_for_owner' THEN ARRAY['pedagogical_admin']
        WHEN 'request_changes' THEN ARRAY['pedagogical_admin', 'editorial_owner']
      END
    WHEN p_action IS NOT NULL THEN NULL
    WHEN p_operation = 'editorial.package.create' THEN ARRAY['pedagogical_admin']
    WHEN p_operation = 'editorial.revision.import' THEN ARRAY['pedagogical_admin']
    WHEN p_operation = 'editorial.finding.record' THEN ARRAY['pedagogical_admin', 'editorial_owner']
    WHEN p_operation = 'editorial.finding.resolve' THEN ARRAY['pedagogical_admin', 'editorial_owner']
    WHEN p_operation = 'editorial.gate.declare' THEN ARRAY['pedagogical_admin']
    WHEN p_operation = 'editorial.revision.present' THEN ARRAY['editorial_owner']
    WHEN p_operation = 'editorial.revision.decide' THEN ARRAY['editorial_owner']
    WHEN p_operation = 'editorial.revision.make_visible' THEN ARRAY['editorial_owner']
    WHEN p_operation = 'editorial.revision.withdraw' THEN ARRAY['pedagogical_admin', 'editorial_owner']
    WHEN p_operation = 'editorial.revision.restore' THEN ARRAY['editorial_owner']
  END
$$;
--> statement-breakpoint
-- The actor's facts on the given clock: 'ok' or the refusal, the held editorial roles, the epoch.
CREATE FUNCTION public.teka_editorial_session_facts(p_user uuid, p_session uuid, p_now timestamptz, OUT f_status text, OUT f_roles text[], OUT f_epoch bigint)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  s record;
  held text[];
BEGIN
  SELECT x.expires_at, x.teka_assurance, x.teka_lifetime, x.teka_authenticated_at, x.teka_last_activity_at, x.teka_credential_version,
         u.status, u.email_verified, st.credential_version AS cv, st.security_epoch AS ep,
         EXISTS (SELECT 1 FROM public.auth_two_factor f WHERE f.user_id = u.id AND f.verified) AS factor
    INTO s
    FROM public.auth_session x JOIN public.auth_user u ON u.id = x.user_id JOIN public.auth_security_state st ON st.user_id = u.id
   WHERE x.id = p_session AND x.user_id = p_user;
  f_roles := ARRAY[]::text[];
  IF NOT FOUND OR s.expires_at <= p_now OR s.teka_credential_version <> s.cv THEN
    f_status := 'editorial_unauthenticated';
    RETURN;
  END IF;
  IF s.status <> 'active' OR NOT s.email_verified THEN
    f_status := 'editorial_unauthenticated';
    RETURN;
  END IF;
  held := ARRAY(SELECT g.role FROM public.staff_role_grant g WHERE g.user_id = p_user AND g.revoked_at IS NULL ORDER BY g.role);
  -- Order of RBAC_AND_PERMISSION_MATRIX §2 as decideStaffArea: an adult without an editorial
  -- grant (parent, caregiver, household owner, Superadmin only) is forbidden; an editorial
  -- grant without a password_totp staff session needs MFA; then the 8 h / 30 min lifetime.
  IF NOT (held && ARRAY['pedagogical_admin', 'editorial_owner']) THEN
    f_status := 'editorial_forbidden';
    RETURN;
  END IF;
  IF s.teka_assurance <> 'password_totp' OR s.teka_lifetime <> 'staff_absolute' OR NOT s.factor THEN
    f_status := 'editorial_mfa_required';
    RETURN;
  END IF;
  IF p_now >= s.teka_authenticated_at + interval '8 hours' OR p_now - s.teka_last_activity_at > interval '30 minutes' THEN
    f_status := 'editorial_session_expired';
    RETURN;
  END IF;
  f_roles := ARRAY(SELECT r FROM pg_catalog.unnest(held) r WHERE r IN ('pedagogical_admin', 'editorial_owner') ORDER BY r);
  f_epoch := s.ep;
  f_status := 'ok';
END;
$$;
--> statement-breakpoint
-- Lock order step 5: AFTER every wait, the fresh clock; the actor re-derived on it; for a
-- sensitive operation the newest valid proof of THIS session is consumed (single winner).
CREATE FUNCTION public.teka_editorial_actor(p_roles text[], p_proof boolean,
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
CREATE FUNCTION public.teka_editorial_state(rev uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT e.to_state FROM public.editorial_workflow_event e WHERE e.package_revision_id = rev ORDER BY e.id DESC LIMIT 1
$$;
--> statement-breakpoint
-- The target revision: exists, the client's expected manifest hash is the actual one (stale
-- otherwise), and (unless a superseded revision is allowed) it is the package's latest.
CREATE FUNCTION public.teka_editorial_target(p_rev uuid, p_sha text, p_latest boolean,
  OUT t_package text, OUT t_revision_no integer, OUT t_origin text, OUT t_manifest jsonb, OUT t_sha text, OUT t_state text,
  OUT t_year text, OUT t_crev text, OUT t_month text, OUT t_levels text[])
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  SELECT r.package_id, r.revision_no, r.content_origin, r.manifest, r.manifest_sha256, r.academic_year_id, r.curriculum_revision_id, p.month, p.levels
    INTO t_package, t_revision_no, t_origin, t_manifest, t_sha, t_year, t_crev, t_month, t_levels
    FROM public.package_revision r JOIN public.monthly_package p ON p.id = r.package_id WHERE r.id = p_rev;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  IF p_sha IS NULL OR p_sha IS DISTINCT FROM t_sha THEN
    PERFORM public.teka_editorial_refuse('editorial_manifest_mismatch');
  END IF;
  IF p_latest AND EXISTS (SELECT 1 FROM public.package_revision n WHERE n.package_id = t_package AND n.revision_no > t_revision_no) THEN
    PERFORM public.teka_editorial_refuse('editorial_revision_not_latest');
  END IF;
  t_state := public.teka_editorial_state(p_rev);
END;
$$;
--> statement-breakpoint
-- Month gating (MONTHLY_APPROVAL_PROTOCOL §1.4): for each level, the previous month of the SAME
-- sealed projection that has eligible slots must have a current acceptance (accepted, or an
-- accepted subset covering that level) on its package's LATEST revision, of the same origin.
-- 2026-09 has no earlier eligible month: it is the first package (computed, not hard-coded).
CREATE FUNCTION public.teka_editorial_previous_month_accepted(p_origin text, p_year text, p_crev text, p_month text, p_levels text[]) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  lvl text;
  prev text;
BEGIN
  FOREACH lvl IN ARRAY p_levels LOOP
    SELECT max(s.month) INTO prev FROM public.lesson_slot s WHERE s.curriculum_revision_id = p_crev AND s.level = lvl AND s.month < p_month;
    CONTINUE WHEN prev IS NULL;
    IF NOT EXISTS (
      SELECT 1
        FROM public.monthly_package q
        JOIN LATERAL (SELECT r.id, r.manifest_sha256 FROM public.package_revision r WHERE r.package_id = q.id ORDER BY r.revision_no DESC LIMIT 1) lr ON true
        JOIN public.owner_decision d ON d.package_revision_id = lr.id
       WHERE q.academic_year_id = p_year AND q.content_origin = p_origin AND q.month = prev AND lvl = ANY (q.levels)
         AND d.bound_manifest_sha256 = lr.manifest_sha256
         AND d.decision_kind = CASE WHEN p_origin = 'canonical' THEN 'owner_acceptance' ELSE 'fixture_authorization' END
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
-- The technical gate, COMPUTED from the immutable revision (never declared by a client):
-- coverage of every eligible slot of the month per level from the sealed projection, every
-- lesson's structural rules (teka_editorial_lesson_issues), the stored hashes, and the assets
-- (bindings = manifest, media bytes re-hashed, illustrations bound).
CREATE FUNCTION public.teka_editorial_technical_report(rev uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  pr record;
  expected jsonb;
  present jsonb;
  missing jsonb;
  lesson_issues jsonb;
  hash_issues jsonb;
  asset_issues jsonb;
BEGIN
  SELECT r.id, r.package_id, r.manifest, r.manifest_sha256, r.curriculum_revision_id, p.month, p.levels
    INTO pr FROM public.package_revision r JOIN public.monthly_package p ON p.id = r.package_id WHERE r.id = rev;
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
    FROM (SELECT l.level || ':' || l.lesson_date::text AS k, public.teka_editorial_lesson_issues(l.content, l.curriculum_revision_id, l.level, l.lesson_date) AS issues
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
-- Publication (decision, visibility change, restore): for each lesson of the revision in the
-- decision's scope (and in p_lessons when given), append the event FIRST, then point
-- published_lesson at the lesson; the 0012 guard re-checks the effective availability (section
-- 3) of every pointer it writes. Deterministic order (level, date).
CREATE FUNCTION public.teka_editorial_publish(p_rev uuid, p_decision uuid, p_operation uuid, p_kind text, p_user uuid, p_role text, p_session uuid, p_step_up uuid, p_lessons jsonb) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  l record;
  n integer := 0;
BEGIN
  FOR l IN
    SELECT x.id, x.level, x.lesson_date, x.academic_year_id, x.content_origin
      FROM public.lesson_revision x JOIN public.owner_decision d ON d.id = p_decision AND d.package_revision_id = x.package_revision_id
     WHERE x.package_revision_id = p_rev
       AND (d.decision = 'accepted' OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(d.accepted_scope) s WHERE s->>'level' = x.level AND s->>'date' = x.lesson_date::text))
       AND (p_lessons IS NULL OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_lessons) s WHERE s->>'level' = x.level AND s->>'date' = x.lesson_date::text))
     ORDER BY x.level, x.lesson_date
  LOOP
    INSERT INTO public.editorial_publication_event (operation_id, kind, package_revision_id, owner_decision_id, lesson_revision_id, academic_year_id, level, lesson_date,
                                                    reason, actor_user_id, actor_role, session_id, step_up_id)
    VALUES (p_operation, p_kind, p_rev, p_decision, l.id, l.academic_year_id, l.level, l.lesson_date, NULL, p_user, p_role, p_session, p_step_up);
    INSERT INTO public.published_lesson (academic_year_id, level, lesson_date, lesson_revision_id, content_origin, package_revision_id, owner_decision_id)
    VALUES (l.academic_year_id, l.level, l.lesson_date, l.id, l.content_origin, p_rev, p_decision)
    ON CONFLICT (academic_year_id, level, lesson_date) DO UPDATE
      SET lesson_revision_id = EXCLUDED.lesson_revision_id, content_origin = EXCLUDED.content_origin,
          package_revision_id = EXCLUDED.package_revision_id, owner_decision_id = EXCLUDED.owner_decision_id;
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;
--> statement-breakpoint
-- A lessons argument: null (= all) or 1-64 distinct {level, date} objects.
CREATE FUNCTION public.teka_editorial_check_lessons(p_lessons jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF p_lessons IS NULL THEN
    RETURN;
  END IF;
  IF pg_catalog.jsonb_typeof(p_lessons) <> 'array' OR pg_catalog.jsonb_array_length(p_lessons) NOT BETWEEN 1 AND 64
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_lessons) s
                 WHERE CASE WHEN pg_catalog.jsonb_typeof(s) = 'object'
                            THEN (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(s) k) IS DISTINCT FROM ARRAY['date', 'level']
                                 OR coalesce(s->>'level', '') NOT IN ('PS', 'GS') OR coalesce(s->>'date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                            ELSE true END)
     OR (SELECT count(*) FROM pg_catalog.jsonb_array_elements(p_lessons)) <> (SELECT count(DISTINCT (s->>'level', s->>'date')) FROM pg_catalog.jsonb_array_elements(p_lessons) s) THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
END;
$$;
--> statement-breakpoint

-- 5. Effective withdrawal state of a lesson revision (helper of withdraw / restore).
CREATE FUNCTION public.teka_editorial_lesson_withdrawn(lr uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce((SELECT e.kind FROM public.editorial_publication_event e WHERE e.lesson_revision_id = lr AND e.kind IN ('withdrawn', 'restored') ORDER BY e.id DESC LIMIT 1), 'restored') = 'withdrawn'
$$;
--> statement-breakpoint
-- Finding lineage (D2-BLOCKING-FINDING-LINEAGE). The findings that bear on a revision are those
-- of the SAME package recorded on it or on an EARLIER revision: importing a new (even unchanged)
-- revision never closes a correction request. A finding is open for the revision until an
-- explicitly attributed resolution (resolved / wont_fix) applies to it: one bound to no revision,
-- or to this revision or an earlier one (a correction bound to a LATER revision does not close it
-- for this one). History stays immutable: nothing is copied or rewritten.
CREATE FUNCTION public.teka_editorial_lineage_findings(rev uuid)
  RETURNS TABLE (finding_id uuid, finding_revision_id uuid, finding_revision_no integer, severity text, is_open boolean)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT f.id, f.package_revision_id, fr.revision_no, f.severity,
         NOT EXISTS (SELECT 1 FROM public.editorial_finding_resolution x LEFT JOIN public.package_revision b ON b.id = x.resolved_in_package_revision_id
                      WHERE x.finding_id = f.id AND (b.id IS NULL OR b.revision_no <= r.revision_no))
    FROM public.package_revision r
    JOIN public.package_revision fr ON fr.package_id = r.package_id AND fr.revision_no <= r.revision_no
    JOIN public.editorial_finding f ON f.package_revision_id = fr.id
   WHERE r.id = rev
$$;
--> statement-breakpoint
-- The review evidence a presentation is bound to: every QA gate row of the revision and every
-- lineage finding with its resolution (ids included, so ANY later record changes the digest).
CREATE FUNCTION public.teka_editorial_review_evidence(rev uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.jsonb_build_object(
    'schema', 'teka-review-evidence/1',
    'gates', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', q.id, 'gate', q.gate, 'outcome', q.outcome, 'method', q.method,
                                                                                  'evidenceSha256', q.evidence_sha256) ORDER BY q.id), '[]'::jsonb)
                FROM public.editorial_qa_gate q WHERE q.package_revision_id = rev),
    'findings', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                   'findingId', f.id, 'revisionNo', l.finding_revision_no, 'carried', l.finding_revision_id <> rev, 'severity', f.severity, 'category', f.category,
                   'level', f.level, 'date', f.lesson_date::text, 'activityIndex', f.activity_index, 'open', l.is_open,
                   'resolution', x.resolution, 'resolutionRole', x.actor_role, 'resolvedInRevisionNo', b.revision_no)
                   ORDER BY l.finding_revision_no, f.recorded_at, f.id), '[]'::jsonb)
                   FROM public.teka_editorial_lineage_findings(rev) l
                   JOIN public.editorial_finding f ON f.id = l.finding_id
                   LEFT JOIN public.editorial_finding_resolution x ON x.finding_id = f.id
                   LEFT JOIN public.package_revision b ON b.id = x.resolved_in_package_revision_id))
$$;
--> statement-breakpoint

-- 6. The authoritative editorial functions (SECURITY DEFINER, owner teka_editor) --------------
-- The current context adult's VALID editorial roles on the fresh clock (no lock, no write):
-- '{}' for anyone else (no context, a parent, a Superadmin, an expired or non-MFA session).
CREATE FUNCTION public.teka_editorial_roles() RETURNS text[]
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  c record;
  f record;
BEGIN
  SELECT * INTO c FROM public.teka_editorial_context();
  IF c.o_user IS NULL THEN
    RETURN ARRAY[]::text[];
  END IF;
  SELECT * INTO f FROM public.teka_editorial_session_facts(c.o_user, c.o_session, pg_catalog.clock_timestamp());
  RETURN CASE WHEN f.f_status = 'ok' THEN f.f_roles ELSE ARRAY[]::text[] END;
END;
$$;
--> statement-breakpoint
-- The REPLAY authorisation (finding D2-IDEMPOTENT-REPLAY-FRESH-AUTH): called by the HTTP layer
-- AFTER its idempotency wait and BEFORE it reads any stored answer, for EVERY mutation (replay or
-- not). Lock order steps 1-2 (adult, session), then the fresh clock and the actor with the
-- capability of THIS operation and transition action (teka_editorial_operation_roles): the same
-- refusals as the entry points (401 / 403 / session expired). No proof is locked, required or
-- consumed (returning an already committed answer is a read: it needs no NEW step-up; the
-- entry point itself still consumes one when it runs), no package key, no write.
CREATE FUNCTION public.teka_editorial_authorize(p_operation text, p_action text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  roles text[];
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  roles := public.teka_editorial_operation_roles(p_operation, p_action);
  IF roles IS NULL THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  SELECT * INTO a FROM public.teka_editorial_actor(roles, false);
  RETURN pg_catalog.jsonb_build_object('operation', p_operation, 'action', p_action, 'role', a.a_role);
END;
$$;
--> statement-breakpoint
-- Create the monthly package of one month (pedagogical admin). One package per origin, year,
-- month and level; month gating; canonical refused in Phase 3D.
CREATE FUNCTION public.teka_editorial_create_package(p_month text, p_levels text[]) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  origin text;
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
  origin := CASE WHEN public.teka_is_disposable_database() THEN 'fictional_fixture' ELSE 'canonical' END;
  IF origin = 'canonical' THEN
    PERFORM public.teka_editorial_refuse('editorial_canonical_import_refused');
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
  pkg_id := 'TK-PKG-' || p_month || CASE WHEN cardinality(p_levels) = 2 THEN '' ELSE '-' || p_levels[1] END || CASE WHEN origin = 'fictional_fixture' THEN '-FICTIF' ELSE '' END;
  INSERT INTO public.monthly_package (id, academic_year_id, curriculum_revision_id, month, levels, content_origin)
  VALUES (pkg_id, cr.academic_year_id, cr.id, p_month, p_levels, origin);
  RETURN pg_catalog.jsonb_build_object('packageId', pkg_id, 'month', p_month, 'levels', pg_catalog.to_jsonb(p_levels), 'contentOrigin', origin,
                                       'academicYear', cr.academic_year_id, 'curriculumRevisionId', cr.id);
END;
$$;
--> statement-breakpoint
-- Import ONE new immutable revision of a package (pedagogical admin): strict, bounded input;
-- the server decides the origin; the expected latest revision number guards against stale
-- supersession (a newer revision immediately stops NEW starts of an older published one: the
-- UI warns before, D3); assets re-hashed and header-checked; the manifest built by SQL; the
-- technical gate computed and recorded.
CREATE FUNCTION public.teka_editorial_import_revision(p_package_id text, p_expected_latest integer, p_lessons jsonb, p_assets jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  pkg record;
  origin text;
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
  origin := CASE WHEN public.teka_is_disposable_database() THEN 'fictional_fixture' ELSE 'canonical' END;
  IF origin = 'canonical' THEN
    PERFORM public.teka_editorial_refuse('editorial_canonical_import_refused');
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
  -- well-formed single-frame header of the declared type and size; FICTIF labels for fixtures.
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
  -- the server's origin and year, every structural rule, illustrations among these assets.
  FOR l IN SELECT e FROM pg_catalog.jsonb_array_elements(p_lessons) e LOOP
    IF pg_catalog.jsonb_typeof(l) IS DISTINCT FROM 'object' OR NOT coalesce(l->>'level', '') = ANY (pkg.levels)
       OR coalesce(l->>'date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR pg_catalog.substr(l->>'date', 1, 7) <> pkg.month
       OR l->>'contentOrigin' IS DISTINCT FROM origin OR l->>'academicYear' IS DISTINCT FROM pkg.academic_year_id THEN
      PERFORM public.teka_editorial_refuse('editorial_import_invalid');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.lesson_slot s WHERE s.curriculum_revision_id = pkg.curriculum_revision_id AND s.level = l->>'level' AND s.date::text = l->>'date') THEN
      PERFORM public.teka_editorial_refuse('editorial_import_invalid');
    END IF;
    IF cardinality(public.teka_editorial_lesson_issues(l, pkg.curriculum_revision_id, l->>'level', (l->>'date')::date)) > 0
       OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(coalesce(l->'illustrations', '[]'::jsonb)) i WHERE NOT (i->>'mediaSha256') = ANY (media_set)) THEN
      PERFORM public.teka_editorial_refuse('editorial_import_invalid');
    END IF;
    lessons_m := lessons_m || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('level', l->>'level', 'date', l->>'date', 'contentSha256', public.teka_jsonb_sha256(l)));
  END LOOP;
  IF (SELECT count(*) FROM pg_catalog.jsonb_array_elements(lessons_m)) <> (SELECT count(DISTINCT (e->>'level', e->>'date')) FROM pg_catalog.jsonb_array_elements(lessons_m) e) THEN
    PERFORM public.teka_editorial_refuse('editorial_import_invalid');
  END IF;
  manifest := pg_catalog.jsonb_build_object(
    'packageId', p_package_id, 'revisionNo', rev_no, 'contentOrigin', origin, 'curriculumRevisionId', pkg.curriculum_revision_id,
    'month', pkg.month, 'levels', pg_catalog.to_jsonb(pkg.levels),
    'lessons', (SELECT pg_catalog.jsonb_agg(e ORDER BY e->>'level', e->>'date') FROM pg_catalog.jsonb_array_elements(lessons_m) e),
    'assets', (SELECT coalesce(pg_catalog.jsonb_agg(e ORDER BY e->>'descriptorSha256'), '[]'::jsonb) FROM pg_catalog.jsonb_array_elements(assets_m) e));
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
  declaration := CASE WHEN origin = 'fictional_fixture' THEN '[FICTIF] ' ELSE '' END
    || 'Rapport technique calculé par la base de données (schéma, couverture, empreintes, médias) ; ce n’est pas une validation pédagogique.';
  INSERT INTO public.editorial_qa_gate (package_revision_id, manifest_sha256, gate, outcome, method, evidence_sha256, evidence_reference, declaration, report, actor_user_id, actor_role)
  VALUES (pr_id, sha, 'technical', CASE WHEN report->>'pass' = 'true' THEN 'pass' ELSE 'fail' END, 'computed', public.teka_jsonb_sha256(report),
          'computed:teka_editorial_technical_report/1', declaration, report, a.a_user, a.a_role);
  RETURN pg_catalog.jsonb_build_object('packageId', p_package_id, 'packageRevisionId', pr_id, 'revisionNo', rev_no, 'manifestSha256', sha,
                                       'contentOrigin', origin, 'lessonCount', pg_catalog.jsonb_array_length(lessons_m),
                                       'assetCount', pg_catalog.jsonb_array_length(assets_m), 'technicalGate', report->>'pass' = 'true',
                                       'supersededRevisionNo', CASE WHEN latest > 0 THEN latest END);
END;
$$;
--> statement-breakpoint
-- Workflow transitions: submit_for_review (pedagogical admin, draft -> in_review),
-- request_changes (pedagogical admin or editorial owner, needs an open finding of the lineage),
-- mark_ready_for_owner (pedagogical admin: four gates passed on THIS manifest, no open blocking
-- finding in the revision's LINEAGE - an unchanged new revision does not hide the earlier
-- correction request; coverage is part of the computed technical gate).
CREATE FUNCTION public.teka_editorial_transition(p_rev uuid, p_sha text, p_action text, p_note text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
  nxt text;
  roles text[];
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  roles := CASE WHEN p_action IS NOT NULL THEN public.teka_editorial_operation_roles('editorial.revision.transition', p_action) END;
  IF roles IS NULL OR (p_note IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(p_note)) NOT BETWEEN 1 AND 1000) THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  SELECT r.package_id INTO pkg FROM public.package_revision r WHERE r.id = p_rev;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || pkg);
  SELECT * INTO a FROM public.teka_editorial_actor(roles, false);
  SELECT * INTO t FROM public.teka_editorial_target(p_rev, p_sha, true);
  IF p_action = 'submit_for_review' THEN
    IF t.t_state IS DISTINCT FROM 'draft' THEN
      PERFORM public.teka_editorial_refuse('editorial_state_conflict');
    END IF;
    nxt := 'in_review';
  ELSIF p_action = 'request_changes' THEN
    IF t.t_state NOT IN ('in_review', 'ready_for_owner') THEN
      PERFORM public.teka_editorial_refuse('editorial_state_conflict');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.teka_editorial_lineage_findings(p_rev) l WHERE l.is_open) THEN
      PERFORM public.teka_editorial_refuse('editorial_no_open_finding');
    END IF;
    nxt := 'changes_requested';
  ELSE
    IF t.t_state IS DISTINCT FROM 'in_review' THEN
      PERFORM public.teka_editorial_refuse('editorial_state_conflict');
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_catalog.unnest(ARRAY['technical', 'pedagogical', 'linguistic', 'media']) g(gate)
       WHERE coalesce((SELECT q.outcome FROM public.editorial_qa_gate q WHERE q.package_revision_id = p_rev AND q.gate = g.gate AND q.manifest_sha256 = t.t_sha
                        ORDER BY q.id DESC LIMIT 1), 'fail') <> 'pass') THEN
      PERFORM public.teka_editorial_refuse('editorial_gates_not_passed');
    END IF;
    IF EXISTS (SELECT 1 FROM public.teka_editorial_lineage_findings(p_rev) l WHERE l.severity = 'blocking' AND l.is_open) THEN
      PERFORM public.teka_editorial_refuse('editorial_open_blocking_findings');
    END IF;
    nxt := 'ready_for_owner';
  END IF;
  INSERT INTO public.editorial_workflow_event (package_revision_id, from_state, to_state, manifest_sha256, actor_user_id, actor_role, note)
  VALUES (p_rev, t.t_state, nxt, t.t_sha, a.a_user, a.a_role, p_note);
  RETURN pg_catalog.jsonb_build_object('packageRevisionId', p_rev, 'manifestSha256', t.t_sha, 'state', nxt);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_record_finding(p_rev uuid, p_sha text, p_severity text, p_category text, p_level text, p_date date, p_activity smallint, p_body text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
  fid uuid;
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  IF p_severity IS NULL OR p_severity NOT IN ('blocking', 'minor') OR p_category IS NULL OR p_category NOT IN ('content', 'competency', 'language', 'media', 'safety', 'technical', 'other')
     OR p_body IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_body)) NOT BETWEEN 1 AND 2000
     OR (p_level IS NULL) <> (p_date IS NULL) OR (p_level IS NOT NULL AND p_level NOT IN ('PS', 'GS'))
     OR (p_activity IS NOT NULL AND (p_level IS NULL OR p_activity NOT BETWEEN 1 AND 4)) THEN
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
  INSERT INTO public.editorial_finding (package_revision_id, manifest_sha256, severity, category, level, lesson_date, activity_index, body, actor_user_id, actor_role)
  VALUES (p_rev, t.t_sha, p_severity, p_category, p_level, p_date, p_activity, p_body, a.a_user, a.a_role)
  RETURNING id INTO fid;
  RETURN pg_catalog.jsonb_build_object('findingId', fid, 'packageRevisionId', p_rev);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_editorial_resolve_finding(p_finding uuid, p_resolution text, p_note text, p_resolved_in uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  f record;
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  IF p_resolution IS NULL OR p_resolution NOT IN ('resolved', 'wont_fix') OR p_note IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_note)) NOT BETWEEN 1 AND 1000 THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  SELECT x.package_revision_id, r.package_id, r.revision_no INTO f FROM public.editorial_finding x JOIN public.package_revision r ON r.id = x.package_revision_id WHERE x.id = p_finding;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || f.package_id);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['pedagogical_admin', 'editorial_owner'], false);
  IF EXISTS (SELECT 1 FROM public.editorial_finding_resolution x WHERE x.finding_id = p_finding) THEN
    PERFORM public.teka_editorial_refuse('editorial_finding_resolved');
  END IF;
  IF p_resolved_in IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.package_revision r WHERE r.id = p_resolved_in AND r.package_id = f.package_id AND r.revision_no >= f.revision_no) THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  -- Lineage binding: a finding of a SUPERSEDED revision is 'resolved' only by naming the later
  -- revision that carries the correction (wont_fix needs no revision: it is an explicit,
  -- attributed decision not to change anything).
  IF p_resolution = 'resolved' AND EXISTS (SELECT 1 FROM public.package_revision n WHERE n.package_id = f.package_id AND n.revision_no > f.revision_no)
     AND NOT EXISTS (SELECT 1 FROM public.package_revision r WHERE r.id = p_resolved_in AND r.package_id = f.package_id AND r.revision_no > f.revision_no) THEN
    PERFORM public.teka_editorial_refuse('editorial_resolution_revision_required');
  END IF;
  INSERT INTO public.editorial_finding_resolution (finding_id, package_revision_id, resolution, resolved_in_package_revision_id, note, actor_user_id, actor_role)
  VALUES (p_finding, f.package_revision_id, p_resolution, p_resolved_in, p_note, a.a_user, a.a_role);
  RETURN pg_catalog.jsonb_build_object('findingId', p_finding, 'resolution', p_resolution);
END;
$$;
--> statement-breakpoint
-- A HUMAN declaration of the pedagogical, linguistic or media gate (pedagogical admin), citing
-- immutable evidence (SHA-256 + reference, e.g. Root's report). Attributed to the declarer's
-- capability; never a software proof of pedagogy, never a claim that Root validated anything.
CREATE FUNCTION public.teka_editorial_declare_gate(p_rev uuid, p_sha text, p_gate text, p_outcome text, p_evidence_sha text, p_reference text, p_declaration text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  IF p_gate IS NULL OR p_gate NOT IN ('pedagogical', 'linguistic', 'media') OR p_outcome IS NULL OR p_outcome NOT IN ('pass', 'fail')
     OR coalesce(p_evidence_sha, '') !~ '^[0-9a-f]{64}$' OR p_reference IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_reference)) NOT BETWEEN 1 AND 300
     OR p_declaration IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_declaration)) NOT BETWEEN 1 AND 1000 THEN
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
  INSERT INTO public.editorial_qa_gate (package_revision_id, manifest_sha256, gate, outcome, method, evidence_sha256, evidence_reference, declaration, report, actor_user_id, actor_role)
  VALUES (p_rev, t.t_sha, p_gate, p_outcome, 'declared', p_evidence_sha, p_reference, p_declaration, NULL, a.a_user, a.a_role);
  RETURN pg_catalog.jsonb_build_object('packageRevisionId', p_rev, 'gate', p_gate, 'outcome', p_outcome, 'method', 'declared');
END;
$$;
--> statement-breakpoint
-- The decision view (editorial owner): the server computes and stores WHAT is shown, bound to
-- the exact manifest, the owner and the session; the decision must cite it. The findings shown
-- are the revision's LINEAGE (earlier revisions' findings and their resolutions included), and
-- the summary carries the digest of the whole review evidence (gates, lineage findings,
-- resolutions) that the decision re-computes.
CREATE FUNCTION public.teka_editorial_present(p_rev uuid, p_sha text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
  evidence jsonb;
  summary jsonb;
  pid uuid;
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
  evidence := public.teka_editorial_review_evidence(p_rev);
  summary := pg_catalog.jsonb_build_object(
    'schema', 'teka-presentation/1',
    'packageId', t.t_package, 'packageRevisionId', p_rev, 'revisionNo', t.t_revision_no, 'month', t.t_month, 'levels', pg_catalog.to_jsonb(t.t_levels),
    'contentOrigin', t.t_origin, 'fixture', t.t_origin = 'fictional_fixture', 'manifestSha256', t.t_sha,
    'datesPerLevel', (SELECT coalesce(pg_catalog.jsonb_object_agg(x.level, x.dates), '{}'::jsonb)
                        FROM (SELECT l.level, pg_catalog.jsonb_agg(l.lesson_date::text ORDER BY l.lesson_date) AS dates
                                FROM public.lesson_revision l WHERE l.package_revision_id = p_rev GROUP BY l.level) x),
    'lessonCount', (SELECT count(*) FROM public.lesson_revision l WHERE l.package_revision_id = p_rev),
    'gates', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('gate', q.gate, 'outcome', q.outcome, 'method', q.method, 'evidenceSha256', q.evidence_sha256,
                                                                                  'evidenceReference', q.evidence_reference, 'actorRole', q.actor_role) ORDER BY q.gate), '[]'::jsonb)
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
-- THE DECISION (editorial owner only, fresh password_totp proof consumed here): bound to the
-- presentation this owner saw in this session, the still-latest revision in ready_for_owner and
-- its exact manifest, with nothing recorded on the revision since the presentation. The owner's
-- words are stored VERBATIM; the decision and the visibility are explicit choices (no language
-- inference). Fixture content: a 'fixture_authorization' with [FICTIF] words; canonical content:
-- an attested 'owner_acceptance' (not reachable in Phase 3D: canonical imports are refused).
-- Normal local publication follows the visibility in the same transaction (no second approval).
CREATE FUNCTION public.teka_editorial_decide(p_presentation uuid, p_sha text, p_decision text, p_scope jsonb, p_visibility text, p_owner_words text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pres record;
  pkg text;
  dec_id uuid;
  published integer := 0;
  op uuid;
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
  INSERT INTO public.owner_decision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, decision_kind, decision, accepted_scope,
                                     owner_words, bound_manifest_sha256, visibility_scope, recorded_by_label, decided_on)
  VALUES (pres.package_revision_id, t.t_package, t.t_origin, t.t_crev, t.t_year,
          CASE WHEN t.t_origin = 'canonical' THEN 'owner_acceptance' ELSE 'fixture_authorization' END,
          p_decision, p_scope, p_owner_words, t.t_sha, p_visibility,
          CASE WHEN t.t_origin = 'canonical' THEN 'editorial_owner' ELSE 'fixture:editorial_owner' END,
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
                                       'decisionKind', CASE WHEN t.t_origin = 'canonical' THEN 'owner_acceptance' ELSE 'fixture_authorization' END,
                                       'visibility', p_visibility, 'publishedLessons', published, 'operationId', op);
END;
$$;
--> statement-breakpoint
-- A previously accepted HIDDEN revision made family-visible (editorial owner, fresh proof):
-- never accepts anything new (the decision, scope and manifest are those already recorded).
CREATE FUNCTION public.teka_editorial_make_visible(p_rev uuid, p_sha text, p_owner_words text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  d record;
  pkg text;
  published integer;
  op uuid := pg_catalog.gen_random_uuid();
BEGIN
  PERFORM public.teka_editorial_lock_actor(true);
  IF p_owner_words IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_owner_words)) NOT BETWEEN 1 AND 2000 THEN
    PERFORM public.teka_editorial_refuse('editorial_owner_words_required');
  END IF;
  SELECT r.package_id INTO pkg FROM public.package_revision r WHERE r.id = p_rev;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || pkg);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['editorial_owner'], true);
  SELECT * INTO t FROM public.teka_editorial_target(p_rev, p_sha, true);
  SELECT x.id, x.decision, x.visibility_scope INTO d FROM public.owner_decision x WHERE x.package_revision_id = p_rev;
  IF NOT FOUND OR d.decision NOT IN ('accepted', 'accepted_subset') OR d.visibility_scope <> 'hidden' OR t.t_state IS DISTINCT FROM 'owner_accepted'
     OR EXISTS (SELECT 1 FROM public.owner_visibility_change v WHERE v.owner_decision_id = d.id) THEN
    PERFORM public.teka_editorial_refuse('editorial_visibility_not_hidden');
  END IF;
  IF t.t_origin = 'fictional_fixture' AND p_owner_words !~ '^\[FICTIF\] ' THEN
    PERFORM public.teka_editorial_refuse('editorial_fixture_label_required');
  END IF;
  INSERT INTO public.owner_visibility_change (owner_decision_id, package_revision_id, to_scope, owner_words, actor_user_id, actor_role, session_id, step_up_id, bound_manifest_sha256)
  VALUES (d.id, p_rev, 'family_app', p_owner_words, a.a_user, 'editorial_owner', a.a_session, a.a_step_up, t.t_sha);
  published := public.teka_editorial_publish(p_rev, d.id, op, 'published', a.a_user, 'editorial_owner', a.a_session, a.a_step_up, NULL);
  INSERT INTO public.editorial_workflow_event (package_revision_id, from_state, to_state, manifest_sha256, actor_user_id, actor_role)
  VALUES (p_rev, 'owner_accepted', 'published_local', t.t_sha, a.a_user, 'editorial_owner');
  RETURN pg_catalog.jsonb_build_object('packageRevisionId', p_rev, 'ownerDecisionId', d.id, 'publishedLessons', published, 'operationId', op);
END;
$$;
--> statement-breakpoint
-- SAFETY WITHDRAWAL (pedagogical admin or editorial owner, fresh proof, a reason): appends
-- 'withdrawn' events for lessons currently published by THIS revision (all, or the listed ones);
-- they stop being available for new starts at once. Historical sessions are never touched.
-- Allowed on a superseded revision too (its pointers may still exist).
CREATE FUNCTION public.teka_editorial_withdraw(p_rev uuid, p_sha text, p_lessons jsonb, p_reason text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
  dec_id uuid;
  op uuid := pg_catalog.gen_random_uuid();
  n integer := 0;
  l record;
BEGIN
  PERFORM public.teka_editorial_lock_actor(true);
  IF p_reason IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  PERFORM public.teka_editorial_check_lessons(p_lessons);
  SELECT r.package_id INTO pkg FROM public.package_revision r WHERE r.id = p_rev;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || pkg);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['pedagogical_admin', 'editorial_owner'], true);
  SELECT * INTO t FROM public.teka_editorial_target(p_rev, p_sha, false);
  SELECT x.id INTO dec_id FROM public.owner_decision x WHERE x.package_revision_id = p_rev;
  -- Every listed lesson must be currently published by this revision and not withdrawn.
  IF p_lessons IS NOT NULL AND EXISTS (
       SELECT 1 FROM pg_catalog.jsonb_array_elements(p_lessons) s
        WHERE NOT EXISTS (SELECT 1 FROM public.published_lesson p JOIN public.lesson_revision l ON l.id = p.lesson_revision_id
                           WHERE l.package_revision_id = p_rev AND l.level = s->>'level' AND l.lesson_date::text = s->>'date'
                             AND NOT public.teka_editorial_lesson_withdrawn(l.id))) THEN
    PERFORM public.teka_editorial_refuse('editorial_lesson_not_published');
  END IF;
  FOR l IN
    SELECT x.id, x.level, x.lesson_date, x.academic_year_id
      FROM public.published_lesson p JOIN public.lesson_revision x ON x.id = p.lesson_revision_id
     WHERE x.package_revision_id = p_rev AND NOT public.teka_editorial_lesson_withdrawn(x.id)
       AND (p_lessons IS NULL OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_lessons) s WHERE s->>'level' = x.level AND s->>'date' = x.lesson_date::text))
     ORDER BY x.level, x.lesson_date
  LOOP
    INSERT INTO public.editorial_publication_event (operation_id, kind, package_revision_id, owner_decision_id, lesson_revision_id, academic_year_id, level, lesson_date,
                                                    reason, actor_user_id, actor_role, session_id, step_up_id)
    VALUES (op, 'withdrawn', p_rev, dec_id, l.id, l.academic_year_id, l.level, l.lesson_date, p_reason, a.a_user, a.a_role, a.a_session, a.a_step_up);
    n := n + 1;
  END LOOP;
  IF n = 0 THEN
    PERFORM public.teka_editorial_refuse('editorial_lesson_not_published');
  END IF;
  RETURN pg_catalog.jsonb_build_object('packageRevisionId', p_rev, 'withdrawnLessons', n, 'operationId', op, 'superseded', t.t_revision_no IS NOT NULL
                                       AND EXISTS (SELECT 1 FROM public.package_revision r WHERE r.package_id = t.t_package AND r.revision_no > t.t_revision_no));
END;
$$;
--> statement-breakpoint
-- OWNER-CONTROLLED RESTORE (editorial owner only, fresh proof): withdrawn lessons of the still
-- LATEST, still accepted and effectively visible revision become available again (the 0012
-- guard re-checks each pointer). A superseded or changed revision cannot be restored.
CREATE FUNCTION public.teka_editorial_restore(p_rev uuid, p_sha text, p_lessons jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
  dec_id uuid;
  targets jsonb;
  op uuid := pg_catalog.gen_random_uuid();
  n integer;
BEGIN
  PERFORM public.teka_editorial_lock_actor(true);
  PERFORM public.teka_editorial_check_lessons(p_lessons);
  SELECT r.package_id INTO pkg FROM public.package_revision r WHERE r.id = p_rev;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || pkg);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['editorial_owner'], true);
  SELECT * INTO t FROM public.teka_editorial_target(p_rev, p_sha, true);
  SELECT x.id INTO dec_id FROM public.owner_decision x
   WHERE x.package_revision_id = p_rev AND x.decision IN ('accepted', 'accepted_subset')
     AND (x.visibility_scope = 'family_app' OR EXISTS (SELECT 1 FROM public.owner_visibility_change v WHERE v.owner_decision_id = x.id));
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_state_conflict');
  END IF;
  SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', l.level, 'date', l.lesson_date::text) ORDER BY l.level, l.lesson_date) INTO targets
    FROM public.lesson_revision l
   WHERE l.package_revision_id = p_rev AND public.teka_editorial_lesson_withdrawn(l.id)
     AND (p_lessons IS NULL OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_lessons) s WHERE s->>'level' = l.level AND s->>'date' = l.lesson_date::text));
  IF targets IS NULL OR (p_lessons IS NOT NULL AND pg_catalog.jsonb_array_length(targets) <> pg_catalog.jsonb_array_length(p_lessons)) THEN
    PERFORM public.teka_editorial_refuse('editorial_lesson_not_withdrawn');
  END IF;
  n := public.teka_editorial_publish(p_rev, dec_id, op, 'restored', a.a_user, 'editorial_owner', a.a_session, a.a_step_up, targets);
  RETURN pg_catalog.jsonb_build_object('packageRevisionId', p_rev, 'restoredLessons', n, 'operationId', op);
END;
$$;
--> statement-breakpoint

-- 7. Function ACLs and ownership ------------------------------------------------------------
REVOKE ALL ON FUNCTION public.teka_editorial_refuse(text), public.teka_editorial_same_set(text[], text[]),
  public.teka_editorial_descriptor_doc(text, text, text, text, text, text, text), public.teka_editorial_raster_dims(bytea, text),
  public.teka_editorial_lesson_issues(jsonb, text, text, date), public.teka_editorial_immutable(), public.teka_editorial_media_guard(),
  public.teka_editorial_descriptor_guard(), public.teka_editorial_revision_asset_guard(), public.teka_editorial_revision_assets_at_commit(),
  public.teka_editorial_workflow_guard(), public.teka_editorial_finding_guard(), public.teka_editorial_resolution_guard(), public.teka_editorial_qa_gate_guard(),
  public.teka_editorial_presentation_guard(), public.teka_editorial_attestation_guard(), public.teka_editorial_decision_attested_at_commit(),
  public.teka_editorial_visibility_guard(), public.teka_editorial_publication_guard(),
  public.teka_editorial_context(), public.teka_editorial_lock_actor(boolean), public.teka_editorial_lock_key(text),
  public.teka_editorial_session_facts(uuid, uuid, timestamptz), public.teka_editorial_actor(text[], boolean), public.teka_editorial_state(uuid),
  public.teka_editorial_target(uuid, text, boolean), public.teka_editorial_previous_month_accepted(text, text, text, text, text[]),
  public.teka_editorial_technical_report(uuid), public.teka_editorial_publish(uuid, uuid, uuid, text, uuid, text, uuid, uuid, jsonb),
  public.teka_editorial_check_lessons(jsonb), public.teka_editorial_lesson_withdrawn(uuid),
  public.teka_editorial_lock_media(jsonb), public.teka_editorial_operation_roles(text, text), public.teka_editorial_lineage_findings(uuid),
  public.teka_editorial_review_evidence(uuid), public.teka_editorial_authorize(text, text),
  public.teka_editorial_roles(), public.teka_editorial_create_package(text, text[]), public.teka_editorial_import_revision(text, integer, jsonb, jsonb),
  public.teka_editorial_transition(uuid, text, text, text), public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text),
  public.teka_editorial_resolve_finding(uuid, text, text, uuid), public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text),
  public.teka_editorial_present(uuid, text), public.teka_editorial_decide(uuid, text, text, jsonb, text, text),
  public.teka_editorial_make_visible(uuid, text, text), public.teka_editorial_withdraw(uuid, text, jsonb, text), public.teka_editorial_restore(uuid, text, jsonb) FROM PUBLIC;
--> statement-breakpoint
-- The function owner calls the helpers, the 0012 hash / disposable / availability helpers (the
-- 0012 guards fire as the writer, i.e. teka_editor) and its own internal helpers.
GRANT EXECUTE ON FUNCTION public.teka_editorial_refuse(text), public.teka_editorial_same_set(text[], text[]),
  public.teka_editorial_descriptor_doc(text, text, text, text, text, text, text), public.teka_editorial_raster_dims(bytea, text),
  public.teka_editorial_lesson_issues(jsonb, text, text, date), public.teka_editorial_context(), public.teka_editorial_lock_actor(boolean),
  public.teka_editorial_lock_key(text), public.teka_editorial_session_facts(uuid, uuid, timestamptz), public.teka_editorial_actor(text[], boolean),
  public.teka_editorial_state(uuid), public.teka_editorial_target(uuid, text, boolean), public.teka_editorial_previous_month_accepted(text, text, text, text, text[]),
  public.teka_editorial_technical_report(uuid), public.teka_editorial_publish(uuid, uuid, uuid, text, uuid, text, uuid, uuid, jsonb),
  public.teka_editorial_check_lessons(jsonb), public.teka_editorial_lesson_withdrawn(uuid),
  public.teka_editorial_lock_media(jsonb), public.teka_editorial_operation_roles(text, text), public.teka_editorial_lineage_findings(uuid),
  public.teka_editorial_review_evidence(uuid),
  public.teka_is_disposable_database(), public.teka_jsonb_sha256(jsonb), public.teka_lesson_revision_is_publishable(uuid),
  public.teka_current_lesson(text, text, date) TO teka_editor;
--> statement-breakpoint
-- The runtime role: the thirteen definers (eleven authoritative entry points, the role probe and
-- the replay authorisation), nothing else new.
GRANT EXECUTE ON FUNCTION public.teka_editorial_roles(), public.teka_editorial_authorize(text, text),
  public.teka_editorial_create_package(text, text[]), public.teka_editorial_import_revision(text, integer, jsonb, jsonb),
  public.teka_editorial_transition(uuid, text, text, text), public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text),
  public.teka_editorial_resolve_finding(uuid, text, text, uuid), public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text),
  public.teka_editorial_present(uuid, text), public.teka_editorial_decide(uuid, text, text, jsonb, text, text),
  public.teka_editorial_make_visible(uuid, text, text), public.teka_editorial_withdraw(uuid, text, jsonb, text), public.teka_editorial_restore(uuid, text, jsonb) TO teka_app;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_roles() OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_authorize(text, text) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_create_package(text, text[]) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_import_revision(text, integer, jsonb, jsonb) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_transition(uuid, text, text, text) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_record_finding(uuid, text, text, text, text, date, smallint, text) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_resolve_finding(uuid, text, text, uuid) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_declare_gate(uuid, text, text, text, text, text, text) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_present(uuid, text) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_decide(uuid, text, text, jsonb, text, text) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_make_visible(uuid, text, text) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_withdraw(uuid, text, jsonb, text) OWNER TO teka_editor;
--> statement-breakpoint
ALTER FUNCTION public.teka_editorial_restore(uuid, text, jsonb) OWNER TO teka_editor;
--> statement-breakpoint

-- 8. Table and column privileges ----------------------------------------------------------------
-- 8a. teka_editor (owner of the definers): exactly what its functions read, lock and append.
-- Identity facts (never a token, password, secret, recovery code, address or name):
GRANT SELECT (id, user_id, expires_at, teka_assurance, teka_lifetime, teka_authenticated_at, teka_last_activity_at, teka_credential_version) ON public.auth_session TO teka_editor;
--> statement-breakpoint
-- LOCK-ONLY: SELECT ... FOR UPDATE needs an UPDATE privilege on one column. No function
-- updates it (and the 0008 guard only lets the activity time move forward).
GRANT UPDATE (teka_last_activity_at) ON public.auth_session TO teka_editor;
--> statement-breakpoint
GRANT SELECT (id, status, email_verified) ON public.auth_user TO teka_editor;
--> statement-breakpoint
-- LOCK-ONLY as well: the per-adult lock (lock order step 1) is SELECT ... FOR NO KEY UPDATE,
-- which needs an UPDATE privilege on one column. updated_at is a bookkeeping timestamp (no
-- credential, address, name, status or key); no editorial function updates it. Nothing else
-- of auth_user is writable by teka_editor (self-check below).
GRANT UPDATE (updated_at) ON public.auth_user TO teka_editor;
--> statement-breakpoint
GRANT SELECT (user_id, credential_version, security_epoch) ON public.auth_security_state TO teka_editor;
--> statement-breakpoint
GRANT SELECT (user_id, verified) ON public.auth_two_factor TO teka_editor;
--> statement-breakpoint
GRANT SELECT (user_id, role, revoked_at) ON public.staff_role_grant TO teka_editor;
--> statement-breakpoint
-- The step-up proof: read, lock and consume (the 0008 guard keeps it single-use and immutable).
GRANT SELECT (id, session_id, user_id, method, security_epoch, verified_at, consumed_at) ON public.auth_step_up TO teka_editor;
--> statement-breakpoint
GRANT UPDATE (consumed_at) ON public.auth_step_up TO teka_editor;
--> statement-breakpoint
-- The sealed projection (planning data, read only).
GRANT SELECT (id, academic_year_id, sealed, imported_at) ON public.curriculum_revision TO teka_editor;
--> statement-breakpoint
GRANT SELECT ON public.lesson_slot, public.lesson_slot_tag TO teka_editor;
--> statement-breakpoint
-- Publication contracts: append only (they are immutable for every role, 0012), plus the
-- current-publication pointer, whose 0012 guard re-checks every write. No DELETE anywhere.
GRANT SELECT, INSERT ON public.monthly_package, public.package_revision, public.lesson_revision, public.lesson_activity, public.lesson_activity_competency,
  public.owner_decision TO teka_editor;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.published_lesson TO teka_editor;
--> statement-breakpoint
GRANT UPDATE (lesson_revision_id, content_origin, package_revision_id, owner_decision_id, published_at) ON public.published_lesson TO teka_editor;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.editorial_media, public.editorial_asset_descriptor, public.editorial_revision_asset, public.editorial_workflow_event,
  public.editorial_finding, public.editorial_finding_resolution, public.editorial_qa_gate, public.editorial_presentation, public.owner_decision_attestation,
  public.owner_visibility_change, public.editorial_publication_event TO teka_editor;
--> statement-breakpoint
-- 8b. teka_app: reads the global editorial records (no household data); writes NOTHING.
GRANT SELECT ON public.editorial_media, public.editorial_asset_descriptor, public.editorial_revision_asset, public.editorial_workflow_event,
  public.editorial_finding, public.editorial_finding_resolution, public.editorial_qa_gate, public.editorial_presentation, public.owner_decision_attestation,
  public.owner_visibility_change, public.editorial_publication_event TO teka_app;
--> statement-breakpoint
-- 8c. teka_authz: the extended availability helper (section 3) runs inside its definer
-- triggers (learning session start, catch-up source): the two new column sets it reads
-- (owner_decision.id is already granted by 0012).
GRANT SELECT (owner_decision_id, package_revision_id, to_scope) ON public.owner_visibility_change TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, kind, lesson_revision_id) ON public.editorial_publication_event TO teka_authz;
--> statement-breakpoint

-- 9. Close the temporary schema privilege and self-check. ------------------------------------
REVOKE CREATE ON SCHEMA public FROM teka_editor;
--> statement-breakpoint
DO $$
DECLARE
  bad int;
BEGIN
  -- Every SECURITY DEFINER function: a reviewed owner, pinned search_path, no PUBLIC execute.
  SELECT count(*) INTO bad
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND (pg_catalog.pg_get_userbyid(p.proowner) NOT IN ('teka_authz', 'teka_editor')
         OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
         OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE'));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER inventory check failed (% function(s))', bad;
  END IF;
  -- teka_editor owns exactly the thirteen reviewed definers, all executable by teka_app.
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor';
  IF bad <> 13 OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor'
                           AND (NOT p.prosecdef OR p.proname !~ '^teka_editorial_' OR NOT pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE'))) THEN
    RAISE EXCEPTION 'teka_editor function inventory check failed';
  END IF;
  -- No internal helper is executable by the runtime role.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'teka\_editorial\_%' AND NOT p.prosecdef AND pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'an internal editorial helper is executable by teka_app';
  END IF;
  IF pg_catalog.has_schema_privilege('teka_editor', 'public', 'CREATE') OR pg_catalog.has_schema_privilege('teka_authz', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'teka_editor / teka_authz must not keep CREATE on schema public';
  END IF;
  -- The runtime role writes no content and no editorial record.
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY['monthly_package', 'package_revision', 'lesson_revision', 'lesson_activity', 'lesson_activity_competency', 'owner_decision', 'published_lesson',
                               'editorial_media', 'editorial_asset_descriptor', 'editorial_revision_asset', 'editorial_workflow_event', 'editorial_finding',
                               'editorial_finding_resolution', 'editorial_qa_gate', 'editorial_presentation', 'owner_decision_attestation', 'owner_visibility_change',
                               'editorial_publication_event']) AS t(name)
      CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
     WHERE pg_catalog.has_table_privilege('teka_app', 'public.' || t.name, p.priv)
        OR pg_catalog.has_any_column_privilege('teka_app', 'public.' || t.name, 'UPDATE')
        OR pg_catalog.has_any_column_privilege('teka_app', 'public.' || t.name, 'INSERT')) THEN
    RAISE EXCEPTION 'teka_app must not write content or editorial records';
  END IF;
  -- The function owner never deletes or truncates, and has no household-zone or secret access.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
              CROSS JOIN unnest(ARRAY['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
              WHERE n.nspname = 'public' AND c.relkind = 'r' AND pg_catalog.has_table_privilege('teka_editor', c.oid, p.priv)) THEN
    RAISE EXCEPTION 'teka_editor must never delete, truncate, reference or trigger';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['household', 'household_membership', 'child_profile', 'child_enrollment', 'child_grant', 'household_invitation',
                                        'invitation_child_grant', 'learning_session', 'session_day_binding', 'activity_event', 'observation', 'idempotency_record',
                                        'audit_event', 'mail_outbox', 'auth_account', 'auth_verification', 'auth_mfa_challenge', 'auth_mfa_pending_factor',
                                        'auth_session_permit', 'auth_mfa_operator_authorization', 'auth_mfa_state', 'staff_guard', 'learning_test_clock']) AS t(name)
              WHERE pg_catalog.has_any_column_privilege('teka_editor', 'public.' || t.name, 'SELECT')
                 OR pg_catalog.has_any_column_privilege('teka_editor', 'public.' || t.name, 'INSERT')
                 OR pg_catalog.has_any_column_privilege('teka_editor', 'public.' || t.name, 'UPDATE')) THEN
    RAISE EXCEPTION 'teka_editor must have no household-zone, audit, outbox or secret table access';
  END IF;
  IF pg_catalog.has_column_privilege('teka_editor', 'public.auth_session', 'token', 'SELECT')
     OR pg_catalog.has_column_privilege('teka_editor', 'public.auth_two_factor', 'secret', 'SELECT')
     OR pg_catalog.has_column_privilege('teka_editor', 'public.auth_two_factor', 'backup_codes', 'SELECT')
     OR pg_catalog.has_column_privilege('teka_editor', 'public.auth_user', 'email', 'SELECT')
     OR pg_catalog.has_column_privilege('teka_editor', 'public.auth_user', 'name', 'SELECT') THEN
    RAISE EXCEPTION 'teka_editor must never read a token, secret, recovery code, address or name';
  END IF;
  -- Every column teka_editor may UPDATE, exactly: three lock-only / consume-only auth columns and
  -- the publication pointer. It inserts into no auth-zone table at all.
  IF (SELECT pg_catalog.array_agg(c.relname::text || '.' || a.attname::text ORDER BY c.relname, a.attname)
        FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
         AND pg_catalog.has_column_privilege('teka_editor', c.oid, a.attnum, 'UPDATE'))
     IS DISTINCT FROM ARRAY['auth_session.teka_last_activity_at', 'auth_step_up.consumed_at', 'auth_user.updated_at', 'published_lesson.content_origin',
                            'published_lesson.lesson_revision_id', 'published_lesson.owner_decision_id', 'published_lesson.package_revision_id', 'published_lesson.published_at']
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname = 'public' AND c.relkind = 'r' AND (c.relname LIKE 'auth\_%' OR c.relname = 'staff_role_grant')
                   AND pg_catalog.has_any_column_privilege('teka_editor', c.oid, 'INSERT')) THEN
    RAISE EXCEPTION 'teka_editor UPDATE / auth-zone INSERT privileges are not exactly the reviewed ones';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'teka_editor' AND (rolcanlogin OR rolbypassrls OR rolsuper)) THEN
    RAISE EXCEPTION 'teka_editor must stay NOLOGIN without BYPASSRLS';
  END IF;
END
$$;
