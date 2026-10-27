-- Phase 3C.1 reviewed migration (hand-written): invariants of the curriculum projection
-- (migration 0009) that the Drizzle schema cannot express, and its grants.
--
-- The projection is written ONLY by the curriculum importer (scripts/curriculum/import.ts),
-- as the migrator role, in ONE transaction: INSERT an unsealed curriculum_revision, INSERT
-- every row, then UPDATE the revision to sealed. This migration makes that the only
-- possible life cycle, for EVERY role including the table owner:
--   - rows of the seven projection tables can only be inserted into an UNSEALED revision;
--   - no projection row is ever updated, deleted or truncated (the revision row changes
--     exactly once: unsealed -> sealed);
--   - sealing re-validates the whole projection in SQL (counts, calendar coverage and
--     order, slot coverage, every prerequisite / shared-rule / schedule relationship
--     against the verbatim source records, references to the source root, acyclic
--     prerequisites) and requires the caller's projection digest to equal the digest
--     recomputed here;
--   - a revision that is still unsealed at COMMIT aborts the transaction (deferred
--     constraint trigger): no partial projection can ever be committed.
-- The runtime role teka_app may only SELECT. The accepted data itself is NOT copied into
-- any migration: the importer reads the accepted files (pinned SHA-256) at import time.
-- (Owner-level DDL, e.g. disabling a trigger, is outside every runtime path and requires a
-- reviewed migration.)

-- 1. Identifier shape: TK-<PS|GS|GSB>-<domain>-<subdomain>-<nn>, consistent with the typed columns.
ALTER TABLE public.competency ADD CONSTRAINT competency_id_format CHECK (
  id ~ '^TK-(PS|GS|GSB)-[A-Z]{3}-[A-Z]{3}-[0-9]{2}$'
  AND split_part(id, '-', 2) = CASE WHEN record_type = 'bridge' THEN 'GSB' ELSE level END
  AND split_part(id, '-', 3) = domain
  AND split_part(id, '-', 4) = subdomain_code
);
--> statement-breakpoint

-- 2. Immutability of every projection row ---------------------------------------------
CREATE FUNCTION public.teka_curriculum_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'curriculum projection rows are immutable (%)', TG_TABLE_NAME USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_curriculum_insert_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.curriculum_revision r WHERE r.id = NEW.curriculum_revision_id AND NOT r.sealed) THEN
    RAISE EXCEPTION 'curriculum rows can only be added to an unsealed revision (%)', TG_TABLE_NAME USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- 3. Projection digest: SHA-256 over a canonical, ordered serialisation of the revision
-- metadata and of every row (jsonb text form; text keys ordered with COLLATE "C").
CREATE FUNCTION public.teka_curriculum_projection_sha256(rev text) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT encode(sha256(convert_to(concat_ws(E'\n',
    'curriculum_revision:' || coalesce((SELECT jsonb_build_array(r.id, r.academic_year_id, r.source_manifest_sha256, r.source_git_witness, r.source_files,
                                                                 r.competencies_root, r.importer_version, r.expected_counts)::text
                                         FROM public.curriculum_revision r WHERE r.id = rev), ''),
    'calendar_day:' || coalesce((SELECT string_agg((to_jsonb(t) - 'curriculum_revision_id')::text, E'\n' ORDER BY t.date)
                                  FROM public.calendar_day t WHERE t.curriculum_revision_id = rev), ''),
    'competency:' || coalesce((SELECT string_agg((to_jsonb(t) - 'curriculum_revision_id')::text, E'\n' ORDER BY t.source_position)
                                FROM public.competency t WHERE t.curriculum_revision_id = rev), ''),
    'competency_prerequisite:' || coalesce((SELECT string_agg((to_jsonb(t) - 'curriculum_revision_id')::text, E'\n' ORDER BY t.competency_id COLLATE "C", t.position)
                                             FROM public.competency_prerequisite t WHERE t.curriculum_revision_id = rev), ''),
    'shared_rule:' || coalesce((SELECT string_agg((to_jsonb(t) - 'curriculum_revision_id')::text, E'\n' ORDER BY t.position)
                                 FROM public.shared_rule t WHERE t.curriculum_revision_id = rev), ''),
    'competency_shared_rule:' || coalesce((SELECT string_agg((to_jsonb(t) - 'curriculum_revision_id')::text, E'\n' ORDER BY t.competency_id COLLATE "C", t.position)
                                            FROM public.competency_shared_rule t WHERE t.curriculum_revision_id = rev), ''),
    'lesson_slot:' || coalesce((SELECT string_agg((to_jsonb(t) - 'curriculum_revision_id')::text, E'\n' ORDER BY t.source_row)
                                 FROM public.lesson_slot t WHERE t.curriculum_revision_id = rev), ''),
    'lesson_slot_tag:' || coalesce((SELECT string_agg((to_jsonb(t) - 'curriculum_revision_id')::text, E'\n'
                                                      ORDER BY t.level COLLATE "C", t.date, t.kind COLLATE "C", t.position)
                                     FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = rev), '')
  ), 'UTF8')), 'hex')
$$;
--> statement-breakpoint

-- 4. Whole-projection validation (raises 23514 naming the first failed invariant).
CREATE FUNCTION public.teka_curriculum_validate(rev text) RETURNS void
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r public.curriculum_revision%ROWTYPE;
  y public.academic_year%ROWTYPE;
  actual jsonb;
  n bigint;
  first_day date;
  last_day date;
  eligible_days bigint;
BEGIN
  SELECT * INTO r FROM public.curriculum_revision WHERE id = rev;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown curriculum revision' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO y FROM public.academic_year WHERE id = r.academic_year_id;

  -- Counts (computed by the importer from the accepted files; re-counted here).
  actual := jsonb_build_object(
    'calendar_days', (SELECT count(*) FROM public.calendar_day t WHERE t.curriculum_revision_id = rev),
    'eligible_days', (SELECT count(*) FROM public.calendar_day t WHERE t.curriculum_revision_id = rev AND t.eligible),
    'competencies', (SELECT count(*) FROM public.competency t WHERE t.curriculum_revision_id = rev),
    'targets_ps', (SELECT count(*) FROM public.competency t WHERE t.curriculum_revision_id = rev AND t.record_type = 'target' AND t.level = 'PS'),
    'targets_gs', (SELECT count(*) FROM public.competency t WHERE t.curriculum_revision_id = rev AND t.record_type = 'target' AND t.level = 'GS'),
    'bridges_gs', (SELECT count(*) FROM public.competency t WHERE t.curriculum_revision_id = rev AND t.record_type = 'bridge' AND t.level = 'GS'),
    'prerequisite_entries', (SELECT count(*) FROM public.competency_prerequisite t WHERE t.curriculum_revision_id = rev),
    'prerequisite_edges', (SELECT count(t.prerequisite_id) FROM public.competency_prerequisite t WHERE t.curriculum_revision_id = rev),
    'prerequisite_entry_texts', (SELECT count(t.entry_text) FROM public.competency_prerequisite t WHERE t.curriculum_revision_id = rev),
    'shared_rules', (SELECT count(*) FROM public.shared_rule t WHERE t.curriculum_revision_id = rev),
    'competency_shared_rules', (SELECT count(*) FROM public.competency_shared_rule t WHERE t.curriculum_revision_id = rev),
    'lesson_slots', (SELECT count(*) FROM public.lesson_slot t WHERE t.curriculum_revision_id = rev),
    'lesson_slots_ps', (SELECT count(*) FROM public.lesson_slot t WHERE t.curriculum_revision_id = rev AND t.level = 'PS'),
    'lesson_slots_gs', (SELECT count(*) FROM public.lesson_slot t WHERE t.curriculum_revision_id = rev AND t.level = 'GS'),
    'lesson_slot_tags', (SELECT count(*) FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = rev),
    'readiness_checks', (SELECT count(*) FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = rev AND t.readiness_check)
  );
  IF actual IS DISTINCT FROM r.expected_counts THEN
    RAISE EXCEPTION 'curriculum counts differ from the expected counts' USING ERRCODE = '23514';
  END IF;

  -- Calendar: every day of the academic year exactly once, rows and eligible indexes in date order.
  SELECT count(*), min(t.date), max(t.date), count(*) FILTER (WHERE t.eligible) INTO n, first_day, last_day, eligible_days
    FROM public.calendar_day t WHERE t.curriculum_revision_id = rev;
  IF first_day IS DISTINCT FROM y.start_date OR last_day IS DISTINCT FROM y.end_date OR n <> (last_day - first_day + 1) THEN
    RAISE EXCEPTION 'the calendar does not cover the academic year day by day' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM (SELECT t.source_row, row_number() OVER (ORDER BY t.date) AS k FROM public.calendar_day t WHERE t.curriculum_revision_id = rev) s WHERE s.source_row <> s.k)
     OR EXISTS (SELECT 1 FROM (SELECT t.eligible_index, row_number() OVER (ORDER BY t.date) AS k FROM public.calendar_day t WHERE t.curriculum_revision_id = rev AND t.eligible) s WHERE s.eligible_index <> s.k) THEN
    RAISE EXCEPTION 'calendar rows or eligible indexes are not in date order' USING ERRCODE = '23514';
  END IF;

  -- Slots: one per level and eligible date (the FK already refuses excluded dates), source rows 1..N.
  IF (SELECT count(*) FROM public.lesson_slot t WHERE t.curriculum_revision_id = rev AND t.level = 'PS') <> eligible_days
     OR (SELECT count(*) FROM public.lesson_slot t WHERE t.curriculum_revision_id = rev AND t.level = 'GS') <> eligible_days
     OR (SELECT coalesce(max(t.source_row), 0) <> count(*) FROM public.lesson_slot t WHERE t.curriculum_revision_id = rev) THEN
    RAISE EXCEPTION 'lesson slots do not cover every eligible date once per level' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM (SELECT count(*) AS c, max(t.position) AS m FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = rev GROUP BY t.level, t.date, t.kind) s WHERE s.c <> s.m) THEN
    RAISE EXCEPTION 'slot tag positions are not contiguous' USING ERRCODE = '23514';
  END IF;

  -- Prerequisites = the verbatim "prerequisites" arrays (position, value); an id-valued entry is an edge.
  IF EXISTS (
    (SELECT c.id, e.ord::int, e.val FROM public.competency c CROSS JOIN LATERAL jsonb_array_elements_text(c.record -> 'prerequisites') WITH ORDINALITY AS e(val, ord)
      WHERE c.curriculum_revision_id = rev
     EXCEPT ALL
     SELECT t.competency_id, t.position, coalesce(t.prerequisite_id, t.entry_text) FROM public.competency_prerequisite t WHERE t.curriculum_revision_id = rev)
    UNION ALL
    (SELECT t.competency_id, t.position, coalesce(t.prerequisite_id, t.entry_text) FROM public.competency_prerequisite t WHERE t.curriculum_revision_id = rev
     EXCEPT ALL
     SELECT c.id, e.ord::int, e.val FROM public.competency c CROSS JOIN LATERAL jsonb_array_elements_text(c.record -> 'prerequisites') WITH ORDINALITY AS e(val, ord)
      WHERE c.curriculum_revision_id = rev)
  ) OR EXISTS (
    SELECT 1 FROM public.competency_prerequisite t JOIN public.competency c ON c.curriculum_revision_id = rev AND c.id = t.entry_text
     WHERE t.curriculum_revision_id = rev
  ) THEN
    RAISE EXCEPTION 'prerequisites differ from the source records' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    WITH RECURSIVE edge AS (
      SELECT t.competency_id AS src, t.prerequisite_id AS dst FROM public.competency_prerequisite t
       WHERE t.curriculum_revision_id = rev AND t.prerequisite_id IS NOT NULL
    ), walk(origin, node) AS (
      SELECT src, dst FROM edge
      UNION
      SELECT w.origin, e.dst FROM walk w JOIN edge e ON e.src = w.node
    )
    SELECT 1 FROM walk WHERE origin = node
  ) THEN
    RAISE EXCEPTION 'the prerequisite graph has a cycle' USING ERRCODE = '23514';
  END IF;

  -- Shared rules = the root "shared_rules" object; record references = the verbatim "shared_rule_refs".
  IF EXISTS (
    (SELECT t.code, t.text FROM public.shared_rule t WHERE t.curriculum_revision_id = rev
     EXCEPT ALL SELECT k.key, k.value FROM jsonb_each_text(r.competencies_root -> 'shared_rules') AS k)
    UNION ALL
    (SELECT k.key, k.value FROM jsonb_each_text(r.competencies_root -> 'shared_rules') AS k
     EXCEPT ALL SELECT t.code, t.text FROM public.shared_rule t WHERE t.curriculum_revision_id = rev)
  ) OR (SELECT coalesce(max(t.position), 0) <> count(*) FROM public.shared_rule t WHERE t.curriculum_revision_id = rev) THEN
    RAISE EXCEPTION 'shared rules differ from the source root' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    (SELECT c.id, e.ord::int, e.val FROM public.competency c CROSS JOIN LATERAL jsonb_array_elements_text(c.record -> 'shared_rule_refs') WITH ORDINALITY AS e(val, ord)
      WHERE c.curriculum_revision_id = rev
     EXCEPT ALL
     SELECT t.competency_id, t.position, t.rule_code FROM public.competency_shared_rule t WHERE t.curriculum_revision_id = rev)
    UNION ALL
    (SELECT t.competency_id, t.position, t.rule_code FROM public.competency_shared_rule t WHERE t.curriculum_revision_id = rev
     EXCEPT ALL
     SELECT c.id, e.ord::int, e.val FROM public.competency c CROSS JOIN LATERAL jsonb_array_elements_text(c.record -> 'shared_rule_refs') WITH ORDINALITY AS e(val, ord)
      WHERE c.curriculum_revision_id = rev)
  ) THEN
    RAISE EXCEPTION 'shared-rule references differ from the source records' USING ERRCODE = '23514';
  END IF;

  -- Slot tags = the per-record schedules (targets: focus/review/observe dates; bridges: readiness
  -- check dates as review tags), in both directions; first_focus = the earliest focus date.
  IF EXISTS (
    WITH expected AS (
      SELECT c.id, k.kind, d.val::date AS date FROM public.competency c
        CROSS JOIN LATERAL (VALUES ('focus', 'focus_dates'), ('review', 'review_dates'), ('observe', 'observe_dates')) AS k(kind, field)
        CROSS JOIN LATERAL jsonb_array_elements_text(c.record -> 'schedule' -> k.field) AS d(val)
       WHERE c.curriculum_revision_id = rev AND c.record_type = 'target'
      UNION ALL
      SELECT c.id, 'review', d.val::date FROM public.competency c
        CROSS JOIN LATERAL jsonb_array_elements_text(c.record -> 'readiness_check_dates') AS d(val)
       WHERE c.curriculum_revision_id = rev AND c.record_type = 'bridge'
    ), tagged AS (
      SELECT t.competency_id AS id, t.kind, t.date FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = rev
    )
    (SELECT * FROM expected EXCEPT ALL SELECT * FROM tagged) UNION ALL (SELECT * FROM tagged EXCEPT ALL SELECT * FROM expected)
  ) OR EXISTS (
    SELECT 1 FROM public.competency c
     WHERE c.curriculum_revision_id = rev AND c.record_type = 'target'
       AND (c.record -> 'schedule' ->> 'first_focus')::date IS DISTINCT FROM
           (SELECT min(v.val::date) FROM jsonb_array_elements_text(c.record -> 'schedule' -> 'focus_dates') AS v(val))
  ) THEN
    RAISE EXCEPTION 'slot tags differ from the per-record schedules' USING ERRCODE = '23514';
  END IF;

  -- References to the source root: domains (ref and labels), age bands (label), sources;
  -- bridges are used by GS targets; per-domain counts equal the root "counts".
  IF EXISTS (
    SELECT 1 FROM public.competency c
     WHERE c.curriculum_revision_id = rev
       AND NOT (r.competencies_root -> 'domains' ? c.domain
                AND r.competencies_root -> 'domains' -> c.domain ->> 'ref' = c.domain_ref
                AND r.competencies_root -> 'domains' -> c.domain ->> 'en' = c.record ->> 'domain_label_en'
                AND r.competencies_root -> 'domains' -> c.domain ->> 'fr' = c.record ->> 'domain_label_fr'
                AND r.competencies_root -> 'age_bands' ->> c.age_band = c.record ->> 'age_band_label'
                AND r.competencies_root -> 'sources' ? c.source_id)
  ) OR EXISTS (
    SELECT 1 FROM public.competency b CROSS JOIN LATERAL jsonb_array_elements_text(b.record -> 'used_by') AS u(id)
     WHERE b.curriculum_revision_id = rev AND b.record_type = 'bridge'
       AND NOT EXISTS (SELECT 1 FROM public.competency t WHERE t.curriculum_revision_id = rev AND t.id = u.id AND t.record_type = 'target' AND t.level = 'GS')
  ) OR (
    SELECT jsonb_object_agg(g.k, g.v) FROM (
      SELECT a.level || '-' || a.record_type AS k, jsonb_object_agg(a.domain, a.c) AS v
        FROM (SELECT t.level, t.record_type, t.domain, count(*) AS c FROM public.competency t WHERE t.curriculum_revision_id = rev GROUP BY 1, 2, 3) a
       GROUP BY 1
    ) g
  ) IS DISTINCT FROM r.competencies_root -> 'counts' THEN
    RAISE EXCEPTION 'competencies differ from the source root references or counts' USING ERRCODE = '23514';
  END IF;
END;
$$;
--> statement-breakpoint

-- 5. Revision life cycle: inserted unsealed, sealed once (validated + digest), never deleted.
CREATE FUNCTION public.teka_curriculum_revision_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.sealed OR NEW.projection_sha256 IS NOT NULL OR NEW.sealed_at IS NOT NULL THEN
      RAISE EXCEPTION 'a curriculum revision is inserted unsealed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'curriculum revisions are never deleted' USING ERRCODE = '42501';
  END IF;
  IF OLD.sealed OR NOT NEW.sealed
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.academic_year_id IS DISTINCT FROM OLD.academic_year_id
     OR NEW.source_manifest_sha256 IS DISTINCT FROM OLD.source_manifest_sha256 OR NEW.source_git_witness IS DISTINCT FROM OLD.source_git_witness
     OR NEW.source_files IS DISTINCT FROM OLD.source_files OR NEW.competencies_root IS DISTINCT FROM OLD.competencies_root
     OR NEW.importer_version IS DISTINCT FROM OLD.importer_version OR NEW.expected_counts IS DISTINCT FROM OLD.expected_counts
     OR NEW.imported_at IS DISTINCT FROM OLD.imported_at THEN
    RAISE EXCEPTION 'a curriculum revision changes only once, from unsealed to sealed' USING ERRCODE = '42501';
  END IF;
  NEW.sealed_at := statement_timestamp();
  PERFORM public.teka_curriculum_validate(NEW.id);
  IF NEW.projection_sha256 IS DISTINCT FROM public.teka_curriculum_projection_sha256(NEW.id) THEN
    RAISE EXCEPTION 'curriculum projection digest mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_curriculum_revision_sealed_at_commit() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.curriculum_revision r WHERE r.id = NEW.id AND r.sealed) THEN
    RAISE EXCEPTION 'an unsealed curriculum revision cannot be committed'
      USING ERRCODE = '23514', CONSTRAINT = 'curriculum_revision_sealed_at_commit';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER curriculum_revision_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.curriculum_revision
  FOR EACH ROW EXECUTE FUNCTION public.teka_curriculum_revision_guard();
--> statement-breakpoint
CREATE TRIGGER curriculum_revision_no_truncate
  BEFORE TRUNCATE ON public.curriculum_revision
  FOR EACH STATEMENT EXECUTE FUNCTION public.teka_curriculum_immutable();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER curriculum_revision_sealed_at_commit
  AFTER INSERT ON public.curriculum_revision
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.teka_curriculum_revision_sealed_at_commit();
--> statement-breakpoint

-- 6. The same three triggers on each of the seven projection tables.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['calendar_day', 'competency', 'competency_prerequisite', 'shared_rule', 'competency_shared_rule', 'lesson_slot', 'lesson_slot_tag'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.teka_curriculum_insert_guard()', t || '_insert_guard', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.teka_curriculum_immutable()', t || '_immutable', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.teka_curriculum_immutable()', t || '_no_truncate', t);
  END LOOP;
END;
$$;
--> statement-breakpoint

-- 7. Grants: functions are private to the owner; the runtime role reads the projection only.
REVOKE ALL ON FUNCTION public.teka_curriculum_immutable(), public.teka_curriculum_insert_guard(), public.teka_curriculum_projection_sha256(text),
  public.teka_curriculum_validate(text), public.teka_curriculum_revision_guard(), public.teka_curriculum_revision_sealed_at_commit() FROM PUBLIC;
--> statement-breakpoint
GRANT SELECT ON public.curriculum_revision, public.calendar_day, public.competency, public.competency_prerequisite, public.shared_rule,
  public.competency_shared_rule, public.lesson_slot, public.lesson_slot_tag TO teka_app;
--> statement-breakpoint

-- 8. Self-check: the runtime role holds SELECT and nothing else on the projection.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY['curriculum_revision', 'calendar_day', 'competency', 'competency_prerequisite', 'shared_rule', 'competency_shared_rule', 'lesson_slot', 'lesson_slot_tag']) AS t(name)
      CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
     WHERE pg_catalog.has_table_privilege('teka_app', 'public.' || t.name, p.priv)
  ) OR EXISTS (
    SELECT 1 FROM unnest(ARRAY['curriculum_revision', 'calendar_day', 'competency', 'competency_prerequisite', 'shared_rule', 'competency_shared_rule', 'lesson_slot', 'lesson_slot_tag']) AS t(name)
     WHERE NOT pg_catalog.has_table_privilege('teka_app', 'public.' || t.name, 'SELECT')
  ) THEN
    RAISE EXCEPTION 'teka_app must have SELECT only on the curriculum projection';
  END IF;
END;
$$;
