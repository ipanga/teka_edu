# Individual progress and statistics (Phase 2B, draft)

> Draft for Codex review and owner acceptance. Per-child metrics only. Platform aggregates are in [SUPERADMIN_DASHBOARD_AND_ANALYTICS.md](SUPERADMIN_DASHBOARD_AND_ANALYTICS.md). Tables: [DATABASE_CONCEPTUAL_MODEL.md](../architecture/DATABASE_CONCEPTUAL_MODEL.md). The SQL below is **illustrative PostgreSQL**. It was never executed: no database exists.

## 1. Ground rules (inherited from the accepted Phase 1 baseline)

1. **Three dates, never merged.** The *planned lesson date* (the lesson's identity: level + scheduled date), the *actual local date* of each recorded activity (the day it really happened), and the *ingestion time* (when the server received the record). Example: Noé did the 21 Oct lesson on 22 Oct; the caregiver recorded it on 24 Oct.
2. **One session per child per actual day, no stacking.** The unique day binding `(child_id, actual_local_date)` points to at most one session. A paused session resumed on another day binds that day too, unless the child already has another session that day ([ADMIN_API_CONTRACTS.md](../architecture/ADMIN_API_CONTRACTS.md#5-children-enrollments-learning-sessions)).
3. **Completion ≠ mastery.** Closing a session never creates an observation and never changes an observation.
4. **Observations are immutable and multi-dimensional.** Concept, French comprehension, French production, help received and evidence scope are separate values; a correction is a new record. Guards: a *language* objective is « Démontré » only with a French answer (words or a sentence); a *context-limited* objective (aquatic, meeting artists, `SR-COLL`) is « Démontré » only from an authentic setting. Neither the 7-day spacing nor any other rule ever blocks a real observation or a completion.
5. **No punitive or misleading measures.** No streaks, scores, rankings, sibling comparison or mastery percentages. Elapsed dates are never "missed" debts.
6. **Time zone.** Dates are business dates in `Africa/Kinshasa`, the Phase 1 date convention (it says nothing about where the family lives). `actual_local_date` defaults to "today" in that zone. A parent may back-date a record within a proposed 14-day window, never into the future. `ingested_at` is server time (UTC).
7. **Reproducibility.** Every figure below is computed from authoritative PostgreSQL records: sessions, activity events and observations. Nothing is cached in the browser or in a service worker.

## 2. Records behind the figures

`learning_session` (planned lesson revision, planned date, optional `used_instead_of_date`, status, nullable self-reported minutes, `closed_local_date`), `session_day_binding` (child × actual date → session), `activity_event` (append-only: `session_started`, `activity_done`, `activity_skipped`, `session_paused`, `session_resumed`, `session_closed`; `activity_index`; optional `source_lesson_revision_id` / `source_activity_index` for a catch-up block; `actual_local_date`; `ingested_at`), `lesson_activity_competency` (which competencies each activity of an **accepted** lesson revision serves), `observation`.

Session status is derived from events: `completed` = closed with every main activity done; `ended_partial` = closed with at least one activity not done; `paused` / `in_progress` = open.

## 3. Metric catalogue (grain: one child)

Every query runs **after** the server has authorised `child:read` for the current adult (see [MULTI_TENANT_DATA_ISOLATION.md](../architecture/MULTI_TENANT_DATA_ISOLATION.md)). It also filters on the authorised `household_id` as defence in depth. `$1` household, `$2` child, `$3`/`$4` period bounds (local dates, inclusive).

| Id | Indicator (UI label) | Exact definition | Numerator / denominator | Period | Inclusion / exclusion | Dedup |
|---|---|---|---|---|---|---|
| C1 | Journées d'apprentissage | Distinct actual local dates with ≥ 1 `activity_done` for the child | count / not applicable | actual date in [from, to] | Excludes days with only start, pause, resume or skip events. Archived child: history kept. Deleted child: no rows | One per date, however many activities, sessions, retries or replays |
| C2 | Séances terminées | Sessions with status `completed` | count / n.a. | `closed_local_date` in period | Excludes `ended_partial` and open sessions | One per session |
| C3 | En pause ou incomplètes | Open sessions (`paused`/`in_progress`) whose **latest actual event date** (max `actual_local_date` of any of their events, whatever the ingestion order) falls in the period, plus `ended_partial` sessions closed in the period | two counts shown separately / n.a. | latest actual event date; closed date | With no period selected, all open sessions. Late records (backfilled days) never move the attribution to the ingestion date | One per session |
| C4 | Activités faites | Distinct (session, activity slot) with `activity_done` | count / n.a. | first done date in period | Skipped slots excluded. A catch-up block counts for the slot it replaced | Retries and idempotent replays count once. **One authoritative `activity_done` per slot** (partial UNIQUE (`session_id`, `activity_index`) WHERE `activity_done`; a second adult or device recording the same slot with another date or source gets `409 activity_slot_conflict`), so the slot's single date is the one used by C1, C4, C6 and C7–C9 alike |
| C5 | Temps déclaré (facultatif) | Sum of self-reported minutes on sessions closed in the period, plus the number of sessions that reported a time | sum, count / n.a. | closed date | Nullable: shown as « — » when nothing was declared, **never 0**; not an attention measure | Per session |
| C6 | Historique mensuel | C1, C4, C2, C3 per calendar month of the actual date | per month | Africa/Kinshasa calendar months; the current month is labelled partial | as above | as above |
| C7 | Compétences découvertes | Competencies whose **first-ever** exposure date falls in the period. Exposure = an `activity_done` whose activity serves the competency in the accepted lesson revision | count + list / n.a. | first-ever exposure date | Planned matrix tags without a done activity do **not** count; skipped activities give no exposure | Per competency |
| C8 | Compétences reprises | Competencies with an exposure in the period on a date **after** their first-ever exposure | count + dates / n.a. | exposure dates in period | as C7 | Per competency |
| C9 | Travaillées dans la période | Any exposure in the period (C7 ∪ C8), shown as a separate sentence when a period is selected | count / n.a. | — | — | Per competency |
| C10 | La notion (compréhension observée) | Per competency, **as of the period end** (`observed_on ≤ to`, earlier observations included), the latest **effective** observation whose `concept ≠ not_observed`, with its date and the number of effective observations. *Effective* = not superseded by a correction (`supersedes_observation_id`); a retracted value is never resurrected by skipping `not_observed` | per-competency list, no roll-up | as of `to` (all time when no period) | Context-limited and language guards apply at write time | Latest effective per competency |
| C11 | Compréhension du français | Same as C10 for the `comprehension` dimension, independently | list | — | — | Latest per competency |
| C12 | Expression en français | Same for `production` | list | — | — | Latest per competency |
| C13 | Seul / avec aide | Counts of **effective** observations (as of the period end, see C10) by `help` value (independent / prompted / modelled) | counts of effective observations / n.a. | observation date in period | `not_observed` excluded; superseded observations excluded | Per effective observation |
| C14 | Observations et traces | **Complete, immutable** chronological list of observation records in the period: kind (lesson / spontaneous), evidence scope (home / home-preparatory / authentic), note. Superseded records stay visible, labelled « Remplacée par la correction du … · conservée dans l'historique, non comptée »; corrections are labelled « Correction de l'observation du … » | list (records), with the effective count shown beside | observation date in period | none: history is complete | — |

**Corrections and effective observations.** Observations are never edited. A correction is a new record with `supersedes_observation_id` pointing to an earlier record of the **same child, household and competency** that is not already superseded (one effective head per chain, so no fork and no cycle); the server rejects any other link. An observation is *effective as of a date* unless a correction dated on or before that date supersedes it. C10–C13 count and read **effective** observations only; C14 shows **all** records with their correction labels. Because superseded records are removed before skipping `not_observed`, a correction that leaves a dimension unobserved retracts the old value instead of letting it reappear (reference: `M.latestDimension`, check `observations.superseded_not_resurrected`). The per-child statistics expose both `observations` (effective) and `observationRecords` (complete history).

**One date per activity slot.** Actor-scoped idempotency alone would let two adults (different request keys) record the same slot on two dates: SQL C1 would then count both dates while C4's `min()` and the reference model's first-seen slot count one. The semantic slot guard ([ADMIN_API_CONTRACTS.md §5](../architecture/ADMIN_API_CONTRACTS.md#5-children-enrollments-learning-sessions)) removes that case: a slot has at most one `activity_done` row, so the `min()` below is simply that row's date and the queries agree with `M.childStats` (check `sessions.activity_slot_semantic_unique`, which compares a SQL-style C1 with the model after the refused duplicates). Statistics are read through the normal child read, so a deleted child (404) or a deletion-scheduled household (refused) yields no statistics.

**Period semantics.** C1, C2, C4, C5 and C7–C9 count events whose date falls inside [from, to]. C3 attributes an open session to the latest **actual** date of any of its events (out-of-order ingestion test: `stats.late_recording_open_session_attribution`, from Codex's receipt). C10–C12 are values **as of the period end** (`to`), including earlier observations; with no period, as of today.

Fictional values in the prototype (`model_check.mjs` computes them from the fixtures): Mila C1 = 4 (21, 22, 23, 26 Oct; the 22 Oct session was paused and resumed on 23 Oct, so both days count), C2 = 3, C3 = 0, C4 = 12, C5 = 75 min over 2 sessions, C7 = 10, C8 = 1 (`TK-PS-MTH-MOT-02` re-worked in the 26 Oct catch-up block); observations: 4 records in C14, of which 1 (23 Oct) is superseded by the 24 Oct correction, so 3 are effective in C10–C13. For 23–31 Oct: C1 = 2, C7 = 3, C8 = 1, C9 = 4. Noé: C1 = 2, C2 = 0, C3 = 1 paused + 1 ended partially, C4 = 4, C5 = 25 min.

## 4. Illustrative SQL (PostgreSQL; not executed)

```sql
-- C1 distinct actual learning days
SELECT count(DISTINCT e.actual_local_date) AS learning_days
FROM activity_event e
WHERE e.household_id = $1 AND e.child_id = $2
  AND e.kind = 'activity_done'
  AND e.actual_local_date BETWEEN $3 AND $4;

-- C2 / C3 sessions closed in the period, and open sessions active in it
SELECT count(*) FILTER (WHERE s.status = 'completed')     AS completed,
       count(*) FILTER (WHERE s.status = 'ended_partial') AS ended_partial
FROM learning_session s
WHERE s.household_id = $1 AND s.child_id = $2
  AND s.closed_local_date BETWEEN $3 AND $4;

SELECT count(*) AS open_sessions
FROM learning_session s
WHERE s.household_id = $1 AND s.child_id = $2
  AND s.status IN ('in_progress', 'paused')
  AND (SELECT max(e.actual_local_date) FROM activity_event e
       WHERE e.session_id = s.id) BETWEEN $3 AND $4;

-- C4 activities done. The partial UNIQUE index guarantees ONE activity_done per
-- (session, slot), so min() is that row's date; it also collapses legacy retries.
SELECT count(*) AS activities_done
FROM (
  SELECT e.session_id, e.activity_index, min(e.actual_local_date) AS first_done
  FROM activity_event e
  WHERE e.household_id = $1 AND e.child_id = $2 AND e.kind = 'activity_done'
  GROUP BY e.session_id, e.activity_index
) slot
WHERE slot.first_done BETWEEN $3 AND $4;

-- C5 self-reported time: NULL (not 0) when nothing was declared
SELECT sum(s.self_reported_minutes)   AS minutes_declared,
       count(s.self_reported_minutes) AS sessions_with_time
FROM learning_session s
WHERE s.household_id = $1 AND s.child_id = $2
  AND s.closed_local_date BETWEEN $3 AND $4;

-- C6 monthly history (calendar months of the actual date)
WITH slot AS (
  SELECT e.session_id, e.activity_index, min(e.actual_local_date) AS first_done
  FROM activity_event e
  WHERE e.household_id = $1 AND e.child_id = $2 AND e.kind = 'activity_done'
  GROUP BY e.session_id, e.activity_index
)
SELECT date_trunc('month', first_done::timestamp)::date AS month,
       count(*)                              AS activities_done,
       count(DISTINCT first_done)            AS days_with_a_first_completion
FROM slot GROUP BY 1 ORDER BY 1;
-- (learning days per month use C1 grouped by date_trunc('month', actual_local_date::timestamp))

-- C7 / C8 first-ever exposure vs revisits in the period
WITH done AS (
  SELECT DISTINCT ON (e.session_id, e.activity_index)
         e.actual_local_date,
         coalesce(e.source_lesson_revision_id, s.planned_lesson_revision_id) AS lesson_revision_id,
         coalesce(e.source_activity_index, e.activity_index)                 AS activity_slot
  FROM activity_event e
  JOIN learning_session s ON s.id = e.session_id AND s.child_id = e.child_id
  WHERE e.household_id = $1 AND e.child_id = $2 AND e.kind = 'activity_done'
  ORDER BY e.session_id, e.activity_index, e.actual_local_date
), exposure AS (
  SELECT DISTINCT lac.competency_id, d.actual_local_date
  FROM done d
  JOIN lesson_activity_competency lac
    ON lac.lesson_revision_id = d.lesson_revision_id AND lac.activity_index = d.activity_slot
), firsts AS (
  SELECT competency_id, min(actual_local_date) AS first_date FROM exposure GROUP BY 1
)
SELECT
  count(*) FILTER (WHERE f.first_date BETWEEN $3 AND $4) AS introduced,
  count(*) FILTER (WHERE EXISTS (
      SELECT 1 FROM exposure x
      WHERE x.competency_id = f.competency_id
        AND x.actual_local_date BETWEEN $3 AND $4
        AND x.actual_local_date > f.first_date))          AS revisited
FROM firsts f;

-- C10 latest observed value of ONE dimension per competency, as of the period end
-- (repeat per dimension). Superseded observations are removed FIRST, so a
-- correction that sets a dimension to 'not_observed' retracts the old value.
WITH effective AS (
  SELECT o.* FROM observation o
  WHERE o.household_id = $1 AND o.child_id = $2 AND o.observed_on <= $4
    AND NOT EXISTS (SELECT 1 FROM observation c
                    WHERE c.supersedes_observation_id = o.id
                      AND c.child_id = o.child_id AND c.household_id = o.household_id
                      AND c.observed_on <= $4)
)
SELECT DISTINCT ON (e.competency_id)
       e.competency_id, e.concept, e.observed_on,
       count(*) OVER (PARTITION BY e.competency_id) AS effective_observations
FROM effective e
WHERE e.concept <> 'not_observed'
ORDER BY e.competency_id, e.observed_on DESC, e.recorded_at DESC;

-- C13 help received, counted over EFFECTIVE observations only (as of $4)
WITH effective AS (
  SELECT o.* FROM observation o
  WHERE o.household_id = $1 AND o.child_id = $2 AND o.observed_on <= $4
    AND NOT EXISTS (SELECT 1 FROM observation c
                    WHERE c.supersedes_observation_id = o.id
                      AND c.child_id = o.child_id AND c.household_id = o.household_id
                      AND c.observed_on <= $4)
)
SELECT e.help, count(*) AS effective_observations
FROM effective e
WHERE e.help <> 'not_observed' AND e.observed_on BETWEEN $3 AND $4
GROUP BY e.help;

-- C14 complete immutable history with correction labels (nothing filtered out)
SELECT o.id, o.observed_on, o.kind, o.evidence_scope, o.note,
       o.supersedes_observation_id                         AS corrects,
       (SELECT c.id FROM observation c
        WHERE c.supersedes_observation_id = o.id
          AND c.child_id = o.child_id AND c.household_id = o.household_id) AS superseded_by
FROM observation o
WHERE o.household_id = $1 AND o.child_id = $2
  AND o.observed_on BETWEEN $3 AND $4
ORDER BY o.observed_on, o.recorded_at;
```

## 5. UI (view V08)

`famille/index.html#/app/enfants/chd_3MK8`: the header shows identity (avatar initial, preferred name, profile id suffix, enrollment, start date) and a period switch (« Depuis le début », « Octobre 2026 »). Then five tiles (C1–C5), each with a « Définition » disclosure; the monthly table (C6); the session history with planned date, actual date(s), ingestion date when it differs, « à la place de… », activities done/skipped and declared time; discovered and revisited competencies with their approved `objective_fr` labels (C7, C8, C9); observations with the four dimensions side by side (C10–C14); and previous enrollments. A child selector in the top bar switches between authorised children only.

The full lesson flow (overview → activities → observation) stays in the historical Phase 2 prototype and is linked from the sidebar.
