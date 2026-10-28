/**
 * Per-child statistics C1-C14 (Phase 3C.4; definitions: docs/design/
 * INDIVIDUAL_PROGRESS_AND_STATISTICS.md §3, reference SQL §4, corrections §"Corrections and
 * effective observations"). Read-only.
 *
 * - child:read is decided on CURRENT facts first (authorizeRead: active household, the adult's
 *   own active membership, an unrevoked grant for a caregiver); an unreadable, hidden or
 *   deleted child, or a household scheduled for deletion, is 404, as every 3B read. An archived
 *   child's history stays readable. Staff roles grant nothing (teka_ctx_user + membership).
 * - Every figure then comes from ONE SQL statement (one snapshot, so the tiles, the months, the
 *   lists and the counts can never disagree with each other), filtered on the authorised
 *   household and child (defence in depth over FORCE RLS).
 * - Dates: actual local dates (Africa/Kinshasa) of the events, closed dates of the sessions,
 *   observed_on of the observations; ingestion times (ingested_at, recorded_at) never stand in
 *   for them (they only break exact ties, deterministically, after the dates).
 * - Exposure (C7-C9) = an activity_done slot of the session's PINNED lesson revision (a catch-up
 *   block: its ORIGINAL source revision and activity), joined to that revision's
 *   lesson_activity_competency links. Planning tags, other or newer revisions never count.
 * - Effective as of `asOf` (C10-C14): observed_on <= asOf and not superseded by a correction
 *   DATED (observed_on) <= asOf. All superseded records are removed BEFORE any dimension is
 *   read, so a retraction to not_observed never lets the old value resurrect; a correction
 *   dated after asOf does not suppress its target as of asOf; a back-dated correction does.
 * - Domain: narrows C7-C14 only. C1-C6 are whole-session figures (labelled, never filtered).
 */
import { sql } from "drizzle-orm";
import type { Identity } from "../actor/actor";
import type { ContextTx } from "../db/context";
import { normalizeUuid } from "./ids";
import { authorizeRead, learningToday, refuse } from "./learning";
import type { ChildStats, CompetencyList, StatDomain } from "@/shared/contracts/statistics";

export type StatsQuery = { from: string | null; to: string | null; month: string | null; domain: StatDomain | null };

/** The last day of a "YYYY-MM" month. */
export function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m, 0));
  return `${month}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export async function childStats(tx: ContextTx, actor: Identity, childId: string, q: StatsQuery): Promise<ChildStats> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  const f = await authorizeRead(tx, actor, cid);
  const today = await learningToday(tx);
  const from = q.month ? `${q.month}-01` : q.from;
  const to = q.month ? monthEnd(q.month) : q.to;
  const asOf = to ?? today;
  const hid = f.householdId;
  const dom = q.domain;
  // "In the period": both bounds inclusive, an absent bound is open.
  const inPeriod = (col: ReturnType<typeof sql.raw>) => sql`((${from}::date is null or ${col} >= ${from}::date) and (${to}::date is null or ${col} <= ${to}::date))`;
  const r = await tx.execute<{ doc: Omit<ChildStats, "childId" | "today" | "timeZone" | "period"> }>(sql`
    with
    ev as (
      select e.* from activity_event e where e.household_id = ${hid}::uuid and e.child_id = ${cid}::uuid
    ),
    -- One authoritative DONE per (session, slot) (partial UNIQUE); min date kept as in the reference SQL.
    done as (
      select distinct on (e.session_id, e.activity_index)
             e.session_id, e.activity_index, e.actual_local_date as d,
             coalesce(e.source_lesson_revision_id, e.planned_lesson_revision_id) as rev,
             coalesce(e.source_activity_index, e.activity_index) as slot,
             e.source_lesson_revision_id is not null as catch_up
        from ev e where e.kind = 'activity_done'
       order by e.session_id, e.activity_index, e.actual_local_date, e.ingested_at, e.id
    ),
    sess as (
      select s.id, s.status, s.closed_local_date, s.self_reported_minutes,
             (select max(x.actual_local_date) from ev x where x.session_id = s.id) as last_actual
        from learning_session s where s.household_id = ${hid}::uuid and s.child_id = ${cid}::uuid
    ),
    -- C4-EMPTY-MONTH-RANGE: an explicitly selected month is its one row (up to the current
    -- month). Without a start, the series starts at the child's first actual event or closing
    -- day (none: no row). With a start, at that start but never before the child's own
    -- history or the start of its earliest enrolled academic year, whichever is first
    -- (from=0001-01-01 must not pad centuries of empty months; neither known: no row). It ends at
    -- the requested end, never after the current month. The period's from/to stay as requested.
    hist as (
      select least((select min(actual_local_date) from ev), (select min(closed_local_date) from sess)) as h0,
             (select min(ce.year_start) from child_enrollment ce where ce.household_id = ${hid}::uuid and ce.child_id = ${cid}::uuid) as y0
    ),
    bounds as (
      select date_trunc('month', case when ${q.month}::text is not null then ${from}::date
                                      when ${from}::date is null then h.h0
                                      -- (PostgreSQL greatest/least ignore nulls: the null case is explicit)
                                      when least(h.h0, h.y0) is null then null
                                      else greatest(${from}::date, least(h.h0, h.y0)) end)::date as m0,
             least(date_trunc('month', coalesce(${to}::date, ${today}::date)), date_trunc('month', ${today}::date))::date as m1
        from hist h
    ),
    months as (
      select gs::date as m, (gs + interval '1 month' - interval '1 day')::date as m_end
        from bounds b, generate_series(b.m0, b.m1, interval '1 month') gs
       where b.m0 is not null and b.m0 <= b.m1
    ),
    -- Exposure through the PINNED revision (or the catch-up source) and its activity links.
    expo as (
      select distinct lac.curriculum_revision_id as crev, lac.competency_id, d.d, d.session_id, d.activity_index, d.rev, d.slot, d.catch_up, lr.lesson_date
        from done d
        join lesson_activity_competency lac on lac.lesson_revision_id = d.rev and lac.activity_index = d.slot
        join lesson_revision lr on lr.id = d.rev
    ),
    expo_d as (
      select x.*, k.level, k.domain, k.objective_fr from expo x
        join competency k on k.curriculum_revision_id = x.crev and k.id = x.competency_id
       where (${dom}::text is null or k.domain = ${dom}::text)
    ),
    firsts as (
      select distinct on (crev, competency_id) crev, competency_id, level, domain, objective_fr, d as first_date,
             session_id, activity_index, rev, slot, catch_up, lesson_date
        from expo_d order by crev, competency_id, d, session_id, activity_index
    ),
    eff as (
      select o.* from observation o
       where o.household_id = ${hid}::uuid and o.child_id = ${cid}::uuid and o.observed_on <= ${asOf}::date
         and not exists (select 1 from observation c
                          where c.supersedes_observation_id = o.id and c.household_id = o.household_id and c.child_id = o.child_id
                            and c.curriculum_revision_id = o.curriculum_revision_id and c.competency_id = o.competency_id
                            and c.observed_on <= ${asOf}::date)
    ),
    eff_d as (
      select o.*, k.domain, k.objective_fr from eff o
        join competency k on k.curriculum_revision_id = o.curriculum_revision_id and k.id = o.competency_id
       where (${dom}::text is null or k.domain = ${dom}::text)
    ),
    recs as (
      select o.id, o.observed_on from observation o
        join competency k on k.curriculum_revision_id = o.curriculum_revision_id and k.id = o.competency_id
       where o.household_id = ${hid}::uuid and o.child_id = ${cid}::uuid and (${dom}::text is null or k.domain = ${dom}::text)
         and ${inPeriod(sql.raw("o.observed_on"))}
    ),
    comp_obs as (
      select e.curriculum_revision_id as crev, e.competency_id, e.competency_level as level, e.domain, e.objective_fr, count(*)::int as n,
             count(*) filter (where e.concept <> 'not_observed')::int as n_concept,
             count(*) filter (where e.comprehension <> 'not_observed')::int as n_comp,
             count(*) filter (where e.production <> 'not_observed')::int as n_prod
        from eff_d e group by 1, 2, 3, 4, 5
    ),
    latest as (
      select dim, crev, competency_id, value, observed_on, recorded_at, id from (
        select distinct on (curriculum_revision_id, competency_id) 'concept' as dim, curriculum_revision_id as crev, competency_id, concept as value, observed_on, recorded_at, id
          from eff_d where concept <> 'not_observed' order by curriculum_revision_id, competency_id, observed_on desc, recorded_at desc, id desc) a
      union all select dim, crev, competency_id, value, observed_on, recorded_at, id from (
        select distinct on (curriculum_revision_id, competency_id) 'comprehension' as dim, curriculum_revision_id as crev, competency_id, comprehension as value, observed_on, recorded_at, id
          from eff_d where comprehension <> 'not_observed' order by curriculum_revision_id, competency_id, observed_on desc, recorded_at desc, id desc) b
      union all select dim, crev, competency_id, value, observed_on, recorded_at, id from (
        select distinct on (curriculum_revision_id, competency_id) 'production' as dim, curriculum_revision_id as crev, competency_id, production as value, observed_on, recorded_at, id
          from eff_d where production <> 'not_observed' order by curriculum_revision_id, competency_id, observed_on desc, recorded_at desc, id desc) c
    ),
    latest_j as (
      select l.dim, l.crev, l.competency_id,
             json_build_object('value', l.value, 'observedOn', l.observed_on::text,
                               'recordedAt', to_char(l.recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'observationId', l.id::text,
                               'observedCount', case l.dim when 'concept' then co.n_concept when 'comprehension' then co.n_comp else co.n_prod end) as j
        from latest l join comp_obs co on co.crev = l.crev and co.competency_id = l.competency_id
    )
    select json_build_object(
      'sessions', json_build_object(
        'domainApplies', false,
        'learningDays', json_build_object(
          'count', (select count(distinct d)::int from done where ${inPeriod(sql.raw("d"))}),
          'dates', coalesce((select json_agg(x.d::text order by x.d) from (select distinct d from done where ${inPeriod(sql.raw("d"))}) x), '[]'::json)),
        'completedSessions', (select count(*)::int from sess where status = 'completed' and ${inPeriod(sql.raw("closed_local_date"))}),
        'openSessions', (select count(*)::int from sess where status in ('in_progress', 'paused')
                           and (${from}::date is null and ${to}::date is null or ${inPeriod(sql.raw("last_actual"))})),
        'endedPartialSessions', (select count(*)::int from sess where status = 'ended_partial' and ${inPeriod(sql.raw("closed_local_date"))}),
        'activitiesDone', (select count(*)::int from done where ${inPeriod(sql.raw("d"))}),
        'declaredTime', (select json_build_object('minutes', sum(self_reported_minutes)::int, 'sessionsWithTime', count(self_reported_minutes)::int, 'sessionsClosed', count(*)::int)
                           from sess where closed_local_date is not null and ${inPeriod(sql.raw("closed_local_date"))}),
        'months', coalesce((select json_agg(json_build_object(
            'month', to_char(m.m, 'YYYY-MM'),
            'partial', (${today}::date between m.m and m.m_end and ${today}::date < m.m_end) or (${from}::date is not null and ${from}::date > m.m) or (${to}::date is not null and ${to}::date < m.m_end),
            'learningDays', (select count(distinct d)::int from done where d between m.m and m.m_end and ${inPeriod(sql.raw("d"))}),
            'activitiesDone', (select count(*)::int from done where d between m.m and m.m_end and ${inPeriod(sql.raw("d"))}),
            'completedSessions', (select count(*)::int from sess where status = 'completed' and closed_local_date between m.m and m.m_end and ${inPeriod(sql.raw("closed_local_date"))}),
            'openSessions', (select count(*)::int from sess where status in ('in_progress', 'paused') and last_actual between m.m and m.m_end and ${inPeriod(sql.raw("last_actual"))}),
            'endedPartialSessions', (select count(*)::int from sess where status = 'ended_partial' and closed_local_date between m.m and m.m_end and ${inPeriod(sql.raw("closed_local_date"))})
          ) order by m.m desc) from months m), '[]'::json)
      ),
      'competencies', json_build_object(
        'domainApplies', ${dom}::text is not null,
        'introduced', coalesce((select json_agg(json_build_object(
            'competencyId', f.competency_id, 'curriculumRevisionId', f.crev, 'level', f.level, 'domain', f.domain, 'objectiveFr', f.objective_fr,
            'firstDate', f.first_date::text,
            'firstExposure', json_build_object('date', f.first_date::text, 'sessionId', f.session_id::text, 'activityIndex', f.activity_index,
                                               'lessonRevisionId', f.rev::text, 'lessonActivityIndex', f.slot, 'lessonDate', f.lesson_date::text, 'catchUp', f.catch_up)
          ) order by f.first_date, f.competency_id) from firsts f where ${inPeriod(sql.raw("f.first_date"))}), '[]'::json),
        'revisited', coalesce((select json_agg(json_build_object(
            'competencyId', f.competency_id, 'curriculumRevisionId', f.crev, 'level', f.level, 'domain', f.domain, 'objectiveFr', f.objective_fr,
            'firstDate', f.first_date::text,
            'revisitDates', (select json_agg(distinct x.d::text) from expo_d x where x.crev = f.crev and x.competency_id = f.competency_id and x.d > f.first_date and ${inPeriod(sql.raw("x.d"))}),
            'exposures', (select json_agg(json_build_object('date', x.d::text, 'sessionId', x.session_id::text, 'activityIndex', x.activity_index,
                                                            'lessonRevisionId', x.rev::text, 'lessonActivityIndex', x.slot, 'lessonDate', x.lesson_date::text, 'catchUp', x.catch_up)
                                          order by x.d, x.session_id, x.activity_index)
                            from expo_d x where x.crev = f.crev and x.competency_id = f.competency_id and x.d > f.first_date and ${inPeriod(sql.raw("x.d"))})
          ) order by f.competency_id) from firsts f
           where exists (select 1 from expo_d x where x.crev = f.crev and x.competency_id = f.competency_id and x.d > f.first_date and ${inPeriod(sql.raw("x.d"))})), '[]'::json),
        'workedCount', (select count(distinct (x.crev, x.competency_id))::int from expo_d x where ${inPeriod(sql.raw("x.d"))})
      ),
      'observations', json_build_object(
        'domainApplies', ${dom}::text is not null,
        'asOf', ${asOf}::text,
        'byCompetency', coalesce((select json_agg(json_build_object(
            'competencyId', co.competency_id, 'curriculumRevisionId', co.crev, 'level', co.level, 'domain', co.domain, 'objectiveFr', co.objective_fr,
            'effectiveCount', co.n,
            'concept', (select j from latest_j l where l.dim = 'concept' and l.crev = co.crev and l.competency_id = co.competency_id),
            'comprehension', (select j from latest_j l where l.dim = 'comprehension' and l.crev = co.crev and l.competency_id = co.competency_id),
            'production', (select j from latest_j l where l.dim = 'production' and l.crev = co.crev and l.competency_id = co.competency_id)
          ) order by co.domain, co.competency_id) from comp_obs co), '[]'::json),
        'help', json_build_object(
          'independent', (select count(*)::int from eff_d where help = 'independent' and ${inPeriod(sql.raw("observed_on"))}),
          'prompted', (select count(*)::int from eff_d where help = 'prompted' and ${inPeriod(sql.raw("observed_on"))}),
          'modelled', (select count(*)::int from eff_d where help = 'modelled' and ${inPeriod(sql.raw("observed_on"))}))
      ),
      'observationRecords', json_build_object(
        'domainApplies', ${dom}::text is not null,
        'totalInPeriod', (select count(*)::int from recs),
        'effectiveInPeriod', (select count(*)::int from eff_d where ${inPeriod(sql.raw("observed_on"))}),
        'replacedInPeriod', (select count(*)::int from recs) - (select count(*)::int from eff_d where ${inPeriod(sql.raw("observed_on"))})
      )
    ) as doc`);
  const doc = r.rows[0]!.doc;
  // json_agg(distinct ...) has no order: sort here (plain strings).
  for (const c of doc.competencies.revisited) c.revisitDates.sort();
  return { childId: cid, today, timeZone: "Africa/Kinshasa", period: { from, to, month: q.month, asOf, domain: dom }, ...doc };
}

/** Competencies a NEW observation may name: the open enrollment's level in the sealed revision of its year (all of them). */
export async function childCompetencies(tx: ContextTx, actor: Identity, childId: string): Promise<CompetencyList> {
  const cid = normalizeUuid(childId) ?? refuse(404, "not_found");
  const f = await authorizeRead(tx, actor, cid);
  const enr = f.enrollment;
  if (!enr) return { childId: cid, level: null, curriculumRevisionId: null, competencies: [] };
  const r = await tx.execute<{ rev: string; id: string; level: "PS" | "GS"; domain: string; objective_fr: string; language_guard: boolean; context_guard: boolean }>(sql`
    select c.curriculum_revision_id as rev, c.id, c.level, c.domain, c.objective_fr, c.language_guard, c.context_guard
      from competency c join curriculum_revision r on r.id = c.curriculum_revision_id and r.sealed
     where r.academic_year_id = ${enr.academicYearId} and c.level = ${enr.level}
     order by c.source_position`);
  return {
    childId: cid,
    level: enr.level,
    curriculumRevisionId: r.rows[0]?.rev ?? null,
    competencies: r.rows.map((x) => ({
      competencyId: x.id,
      curriculumRevisionId: x.rev,
      level: x.level,
      domain: x.domain,
      objectiveFr: x.objective_fr,
      languageGuard: x.language_guard,
      contextGuard: x.context_guard,
    })),
  };
}
