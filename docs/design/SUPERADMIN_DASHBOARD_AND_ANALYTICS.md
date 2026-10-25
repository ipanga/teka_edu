# Superadmin dashboard and analytics (Phase 2B, draft)

> Draft for Codex review and owner acceptance. All figures in the prototype are **fictional**. The SQL is illustrative PostgreSQL that was never executed. The suppression threshold is a **proposed design policy, not a statutory certification** and not an anonymisation guarantee.

## 1. Two families of metrics

| Family | About | Privacy treatment |
|---|---|---|
| **Operational (adult/platform)** | Accounts, verification, adult activity, households, child-profile counts, availability, errors, security events, content status | No per-person drill-down; counts only; no small-cell rule needed for adult account counts |
| **Learning outcomes (child-derived)** | Learning days, sessions, engagement, level adoption by period/cohort | Published only as **suppressed aggregate cells** produced server-side; never per child; API, UI and CSV all use the same suppressed cells |

## 2. Common conventions

- **Time zone:** `Africa/Kinshasa` for every date boundary. Weeks are ISO weeks (Monday–Sunday); months are calendar months.
- **Fixed periods only:** complete ISO weeks (the current week is never published) and calendar months (the current month is labelled *provisional*). No free day-range picker for learning data.
- **Distinct counting:** each metric states its distinct unit (adult, household, child, child × date, session).
- **Fixed, versioned releases** (Codex ANALYTICS-02, DOC-METRICS-01). Learning aggregates are published only as an immutable **release**: one fixed set of tables (weekly cells for all households and per start cohort, calendar-month cells), identified as `rel-<last ISO week>-v<n>` (prototype: `rel-2026-S43-v1`). Its **cutoff** is the end of the last complete ISO week (Kinshasa) and it is computed from rows **ingested before the cutoff**. Dashboard, analytics screen, API and CSV read the same release; a 4- or 8-week view only slices it; every CSV row carries the release id.
- **Late records, corrections, deletions:** a release is never recomputed in place. Late or backfilled records with earlier actual dates, corrections and deletions only reach **later** releases. A new version that changes an already published cell (or a provisional current-month cell that becomes final) is published only after the **joint/delta disclosure gate**: the exact-subtraction audit of §5 is run over the union of every previously published version and the candidate, treated as one release set, because the difference between two versions is itself a disclosure. If the gate finds an exposure, the changed cell keeps its frozen value with a « version précédente » mark or is withheld; nothing is silently republished. Two things must not be confused. **Raw-data erasure:** a child deleted (`deleted_at` set) or a household whose deletion is scheduled (`status = 'deletion_scheduled'`) leaves the live population **at once** (every future computation excludes it), and its raw rows are erased by the purge after the 7-day grace. **Frozen aggregate retention:** cells already published in an earlier release are k ≥ 10 counts that are not recomputed or republished because of a deletion; keeping them is a retention choice that **requires legal review** before production (if refused, the affected releases are withdrawn, never silently recomputed). A definition change publishes a complete new version under the same gate and withdraws the old one.
- **Account populations** (operational metrics): every operational query starts from one named base population (§6). Snapshot counts of "parents" use the current role on purpose and are labelled as snapshots. **Historical** registration trends never use the current role: they use the immutable `registration_origin` set at account creation (`public_signup`, `invitation_signup`, `staff_provisioning`), so promoting an existing parent to staff later does not move them out of past weeks. Registration values of a closed week are frozen in the release like learning cells (a later deletion does not rewrite them).

## 3. Operational metric definitions

| Id | Metric | Numerator | Denominator | Period | Inclusion / exclusion · dedup |
|---|---|---|---|---|---|
| O1 | Comptes parents (instantané) | existing adult accounts (`status` in `active`, `suspended`, `deletion_requested`; erased accounts no longer exist), without an active staff role **at the snapshot time** | n.a. | snapshot | Includes suspended and deletion-requested; one per `user_id`; labelled « instantané » |
| O2 | Nouvelles inscriptions | adult accounts whose immutable `registration_origin` is `public_signup` or `invitation_signup` and whose `created_at` (Kinshasa date) is in the period, **whatever their role today**; staff-provisioned accounts never count | n.a. | week / month | One per account; computed at the release cutoff and frozen with the release |
| O3 | Adresses vérifiées | O1 accounts with a verified e-mail | O1 | snapshot | — |
| O4 | Adultes actifs 7 j / 30 j | distinct **O1** accounts with ≥ 1 successful authenticated request in the period (`adult_activity_day`, one row per adult per day, no page tracking) | n.a. (O1 shown beside) | last complete 7 / 30 days | One per adult; same base population as O1 |
| O5 | Foyers | existing household rows (`status` `active` or `deletion_scheduled`; purged households no longer exist), shown with the scheduled ones as a separate count | n.a. | snapshot | « Propriétaire suspendu » is a label derived from the owner's account status, not a household status; such households stay `active` |
| O6 | Profils enfants | child profiles with `deleted_at IS NULL` in households with `status = 'active'` (the live population, as for learning metrics), by level of the **active** enrollment; archived counted separately | n.a. | snapshot | One per `child_id` |
| O7 | Disponibilité | successful external health probes | all probes (1/min) | week | From the ops monitor (`ops_daily_metric`), not PostgreSQL business data |
| O8 | Erreurs serveur | 5xx responses of the app | all app requests, static files excluded (per 1 000) | week | From proxy/app counters; no user data |
| O9 | Latence p95 | 95th percentile of `/api/v1` response time | n.a. | week | Counters only |
| O10 | Alertes de sécurité | audit events in categories `failure` + `ops` | n.a. | since a date / week | One per event |
| O11 | Publication des contenus | monthly packages by state; slots per month | n.a. | snapshot | From `monthly_package` / `package_revision` |

## 4. Learning metric definitions (child-derived, suppressed)

All learning metrics use the same **live** base population: children with `deleted_at IS NULL` in households with `status = 'active'` (a deletion-scheduled household is excluded from the moment it is scheduled; archived children stay in history), and the same release cutoff.

| Id | Metric | Exact definition | Distinct unit | Cell dimensions | Contributing households (for suppression) |
|---|---|---|---|---|---|
| L1 | Journées d'apprentissage | distinct (child, actual local date) with ≥ 1 `activity_done` | child × date | period × level (× start cohort) | distinct households with ≥ 1 such day in the cell |
| L2 | Séances terminées | sessions with status `completed`, by `closed_local_date` | session | period × level (× cohort) | distinct households with ≥ 1 such session in the cell (a household with only partial days does not contribute to L2) |
| L3 | Foyers engagés | distinct households with ≥ 1 L1 day in the period | household | period (× cohort) | the value itself (≥ 10, and if any cohort is 1–9 that week, every cohort is masked) |
| L4 | Activation des foyers | households created → with ≥ 1 child profile → with ≥ 1 actual learning day (one unit: household; snapshot). Adult registration → verification is shown separately at adult grain | household | snapshot, **no filter** | ≥ 10 required per published step |
| L5 | Adoption PS / GS | active child profiles by level and households having ≥ 1 such child | child / household | level, snapshot, **no filter** | ≥ 10 households per level |

**Filter scope is stated on screen:** weekly charts use period + level + cohort; the calendar-month table uses **level only** (all cohorts, independent of the week range); activation, adoption and the account funnel are snapshots with **no filter**.

## 5. Disclosure control for one release (proposal)

This is a design policy against **exact subtraction between the published cells of one release set** (and, with the delta gate, between versions). It is **not** a formal anonymisation guarantee: it does not model bounds or inference from non-negativity, outside knowledge, or other releases not declared to the gate.

1. **Threshold (primary suppression):** a learning cell is published only if **≥ 10 distinct households** contribute. A cell with 1–9 households is *sensitive* and hidden. A cell with 0 contributors is also hidden (never shown as a zero that could hide a small value) but needs no protection.
2. **Partition relation:** the "all households" weekly table equals the sum of the start-cohort tables. For every week × level, a single hidden non-zero cell among {all, September cohort, October cohort} is never left alone: the next-smallest visible one is hidden as well, iteratively (« toutes » minus « septembre » cannot reveal « octobre »).
3. **Cross-grain, both sides:** a week that straddles two calendar months splits into week ∩ month **atoms**. An atom can be isolated from **either side**: the month containing it minus its whole weeks, **or** the boundary week minus the other month's atom (itself the neighbouring month minus its whole weeks). So if any all-household atom of a week has 1–9 households, **every calendar month that week touches is withheld** for that level, not only the month that contains the atom. Codex's 3-month counterexample: June 2026 starts on Monday; four whole June weeks of 100, June 460, boundary week (29 Jun–5 Jul) 80. With May already suppressed and only July forced, June stayed visible and 80 − (460 − 400) = 20 July days of 5 households were exposed. Now June and July are both withheld (`model_check`: `aggregates.codex_3month_opposite_side`; Codex's own receipt `codex-cross-grain-3month.json` reads `pass: true` against the corrected model; a separate Claude re-run of the same script also passes and is not counted as Codex execution).
4. **Cross-grain × cohort:** months are not published per cohort, so an unsafe **cohort** atom withholds that boundary week in **every** cohort table (the all-household week stays, protected by rules 2–3 and the audit). Codex's cohort counterexample (10 September-cohort households on 28–30 Sep, only 5 of them on 1–4 Oct) is reproduced end to end (`aggregates.codex_cohort_partition_counterexample`). The fictional fixture has such a case (one October-cohort household in S40 ∩ October), so S40 is withheld in both cohort tables.
5. **Audit gate (fail closed):** after rules 1–4, an exact-subtraction audit treats each (level, cohort, week ∩ month piece or month remainder) value as an unknown, takes every visible cell as an equation (plus every declared published total, and every piece with no contributor as a known zero, conservatively) and checks by Gaussian elimination that **no sensitive cell or atom** is a linear combination of them. If one is, the smallest visible overlapping cell is hidden and the audit repeats. If the release still fails, it is **blocked** and every child-derived cell is withheld. Example from the fixture: the small S37 cells forced the September month to be withheld, because September − S38 − S39 − (S40 − (October − S41 − S42 − S43)) would have recovered S37. A PS + GS total is shown only when both of its cells are published; no multi-period total is published; adding any other total means declaring it to the gate.
6. **Computed once, server-side:** masks are computed for the whole release and stored as published cells (`aggregate_cell` with `release_id`). Choosing a shorter range only slices them, so no filter changes what is hidden. Clients receive `{"value": null, "suppressed": true}` with **no reason**: the reason (primary, complementary, cross-grain, empty) would itself say something about the hidden value. Reasons stay in the internal release audit only. Suppression is never left to CSS.
7. **No drill-down:** no per-child, per-household or per-day learning view. Filters are limited to the fixed set above, each served from the same release.
8. **CSV export** (recent re-authentication with second factor, audited) contains **exactly the cells on screen** from the same release: weekly rows for the chosen range, level and cohort; calendar-month rows for the chosen level (all cohorts, as on screen). Columns: `version_publication, grain, periode, niveau, cohorte, indicateur, valeur, statut`. A masked row has an empty value and reads only `masqué (confidentialité)`; it never claims "< 10 households", which would be false for complementary cells. No e-mail, household or child id, name, observation or timestamp finer than the period. Evidence: an actual file downloaded by Claude's Playwright self-QA in local Chromium (GS, October cohort, 8 weeks), byte-identical to the on-screen preview and cell-identical to the on-screen table: `evidence/phase2b/self/downloads/teka-agregats-fictifs_rel-2026-S43-v1_GS_cohorte-2026-10_8-semaines.csv`. Codex reviewed the visible preview; Codex's own browser download stalled, so **no Codex download verification is claimed**.

The reference model implements rules 1–6 and the CSV (`prototypes/phase2b/shared/model.js`: `buildRelease`, `auditRelease`, `crossGrainForced`, `crossGrainForcedWeeks`, `aggregateCsv`); `tools/design2b/model_check.mjs` checks them (part of its 75 checks); Codex's independent release cases: `codex-release-final.json` 5/5 (copied in `evidence/phase2b/codex/receipts/`). Phase 3 must re-validate the policy with real volumes, add the version/delta gate to the release job, and have it reviewed; at small scale the protection withholds a lot.

## 6. Illustrative SQL (PostgreSQL; never executed)

```sql
-- One base population per family of metrics (Codex DOC-METRICS-01).
-- registration_origin is immutable: 'public_signup' | 'invitation_signup' |
-- 'staff_provisioning'. Role changes never rewrite historical registrations.
-- $cutoff = end of the release's last complete ISO week (Kinshasa).

-- O1 / O3 (snapshot): existing adults without an active staff role NOW.
WITH family_adult AS (
  SELECT u.id, u.email_verified
  FROM auth_user u
  WHERE u.status IN ('active', 'suspended', 'deletion_requested')   -- no stored 'deleted' status
    AND NOT EXISTS (SELECT 1 FROM staff_role_grant g
                    WHERE g.user_id = u.id AND g.revoked_at IS NULL)
)
SELECT count(*)                               AS parent_accounts,      -- O1
       count(*) FILTER (WHERE email_verified) AS verified_accounts     -- O3
FROM family_adult;

-- O2 (computed once per release, then frozen): registrations by origin,
-- whatever the account's role today; staff-provisioned accounts excluded.
WITH signup AS (
  SELECT u.id, (u.created_at AT TIME ZONE 'Africa/Kinshasa')::date AS local_day
  FROM auth_user u
  WHERE u.registration_origin IN ('public_signup', 'invitation_signup')
    AND u.created_at < $cutoff
)
SELECT date_trunc('week', local_day::timestamp)::date AS week_start, count(*) AS registrations
FROM signup
WHERE local_day BETWEEN $1 AND $2
GROUP BY 1 ORDER BY 1;

-- O4: active adults, restricted to the SAME O1 population.
WITH family_adult AS (
  SELECT u.id FROM auth_user u
  WHERE u.status IN ('active', 'suspended', 'deletion_requested')   -- no stored 'deleted' status
    AND NOT EXISTS (SELECT 1 FROM staff_role_grant g WHERE g.user_id = u.id AND g.revoked_at IS NULL)
)
SELECT count(DISTINCT a.user_id) AS active_adults
FROM adult_activity_day a
JOIN family_adult f ON f.id = a.user_id
WHERE a.local_date BETWEEN $1 AND $2;   -- $2 = last complete day, $1 = $2 - 6

-- Learning base population: live children (deleted_at IS NULL) in ACTIVE households
-- (household.status has only 'active' | 'deletion_scheduled'; a scheduled household
-- is excluded at once, the purge later removes its rows); rows
-- ingested before the release cutoff. Shared by L1, L2 and L3.
WITH live_child AS (
  SELECT c.id, c.household_id, date_trunc('month', h.created_at AT TIME ZONE 'Africa/Kinshasa')::date AS start_cohort
  FROM child_profile c
  JOIN household h ON h.id = c.household_id
  WHERE c.deleted_at IS NULL AND h.status = 'active'
),
done_event AS (
  SELECT e.child_id, lc.household_id, lc.start_cohort, e.actual_local_date, en.level
  FROM activity_event e
  JOIN live_child lc       ON lc.id = e.child_id AND lc.household_id = e.household_id
  JOIN learning_session s  ON s.id = e.session_id AND s.child_id = e.child_id AND s.household_id = e.household_id
  JOIN child_enrollment en ON en.id = s.enrollment_id AND en.child_id = s.child_id
  WHERE e.kind = 'activity_done' AND e.ingested_at < $cutoff
)
-- L1 raw cells (server-side only; input of the release job, never returned as is)
SELECT date_trunc('week', actual_local_date::timestamp)::date AS week_start, level, start_cohort,
       count(DISTINCT (child_id, actual_local_date)) AS learning_days,
       count(DISTINCT household_id)                  AS contributing_households
FROM done_event
WHERE actual_local_date BETWEEN $1 AND $2
GROUP BY GROUPING SETS ((1, 2, 3), (1, 2));     -- per cohort and all cohorts

-- L3 engaged households per calendar month: same base population and cutoff.
-- (Re-declare live_child / done_event as above.)
SELECT date_trunc('month', actual_local_date::timestamp)::date AS month,
       count(DISTINCT household_id) AS engaged_households
FROM done_event
WHERE actual_local_date BETWEEN $1 AND $2
GROUP BY 1;

-- What the API and CSV read: the published cells of ONE frozen release.
SELECT c.grain, c.period_key, c.dims, c.value, c.suppressed     -- no reason column
FROM aggregate_cell c
JOIN aggregate_release r ON r.id = c.release_id
WHERE r.id = $1 AND r.gate_result = 'pass' AND c.definition_id = $2
ORDER BY c.grain, c.period_key;
```

`aggregate_release` (proposal): `id`, `cutoff`, `definition_versions`, `previous_release_id`, `gate_result` (`pass` / `blocked`), `gate_report` (internal: targets checked, exposures, reasons), `published_at`, immutable once published.

## 7. Dashboard layout (V11) and analytics (V15)

- **Release line:** dashboard and analytics show the release id, its cutoff and the gate result above the figures.
- **Dashboard:** three KPI groups: « Comptes et foyers » (O1–O6), « Usage pédagogique agrégé » (L2, L1 for the last complete week, plus published monthly packages, honestly 0 in the real project), « Exploitation et sécurité » (O7–O10 + recent alerts). Each KPI has a « Définition » disclosure. Charts: learning days per week and per calendar month (October provisional), registrations per week.
- **Analytics:** fixed filters (8 or 4 complete weeks, level, start cohort), the privacy rule in plain words, the count of masked cells, learning days and completed sessions per week, a calendar-month table and chart, household activation (household grain) with account verification shown separately, engaged households, PS/GS adoption, availability/errors (fictional), content publication status, and CSV export.
- **Accessible charts:** each SVG chart has `role="img"` with a full text summary (masked values named), a legend including the hatched « Masqué (confidentialité) » swatch, and a « Voir les données (tableau) » disclosure with a captioned table.
