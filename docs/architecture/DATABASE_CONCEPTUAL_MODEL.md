# Conceptual database model (Phase 2B proposal)

> **Conceptual only.** No schema, migration or database was created or executed. Names are proposals; library-owned tables follow the pinned authentication library's generated schema (verify names and columns in Phase 3). Metrics on top of this model: [INDIVIDUAL_PROGRESS_AND_STATISTICS.md](../design/INDIVIDUAL_PROGRESS_AND_STATISTICS.md), [SUPERADMIN_DASHBOARD_AND_ANALYTICS.md](../design/SUPERADMIN_DASHBOARD_AND_ANALYTICS.md). Isolation: [MULTI_TENANT_DATA_ISOLATION.md](MULTI_TENANT_DATA_ISOLATION.md).

## 1. Overview

```mermaid
erDiagram
  auth_user ||--o{ auth_session : has
  auth_user ||--o{ auth_account : "credentials"
  auth_user ||--o| auth_two_factor : "TOTP + recovery codes"
  auth_user ||--o{ staff_role_grant : "global roles"
  auth_user ||--o{ household_membership : "member of"
  household ||--o{ household_membership : has
  household ||--o{ household_invitation : issues
  household_invitation ||--o{ invitation_child_grant : proposes
  household ||--o{ child_profile : owns
  household_membership ||--o{ child_grant : "caregiver grants"
  child_profile ||--o{ child_grant : "granted on"
  child_profile ||--o{ child_enrollment : "level + year"
  child_profile ||--o{ learning_session : has
  child_enrollment ||--o{ learning_session : "during"
  learning_session ||--o{ session_day_binding : "bound to actual days"
  learning_session ||--o{ activity_event : "append-only events"
  child_profile ||--o{ observation : has
  competency ||--o{ observation : about
  lesson_revision ||--o{ learning_session : "planned lesson"
  lesson_revision ||--o{ lesson_activity_competency : serves
  monthly_package ||--o{ package_revision : versions
  package_revision ||--o{ lesson_revision : contains
  package_revision ||--o{ owner_decision : "bound decision"
  auth_user ||--o{ audit_event : "actor (pseudonymous)"
```

Three zones with different rules:

| Zone | Tables | Tenancy | Who may read |
|---|---|---|---|
| **Identity** (library + Teka extensions) | `auth_user`, `auth_session`, `auth_account`, `auth_verification`, `auth_two_factor`, (`auth_passkey` later), `auth_step_up`, `staff_role_grant`, `adult_activity_day`, `data_request` | per adult | the adult; Superadmin sees operational metadata only |
| **Household (private)** | `household`, `household_membership`, `household_invitation`, `invitation_child_grant`, `child_profile`, `child_grant`, `child_enrollment`, `learning_session`, `session_day_binding`, `activity_event`, `observation` | **per household**: every row carries `household_id` | authorised members only (owner; caregiver with a grant on that child) |
| **Global** | `academic_year`, `calendar_day`, `competency`, `monthly_package`, `package_revision`, `lesson_revision`, `lesson_activity_competency`, `published_lesson`, `owner_decision`, `production_authorization`, `platform_config(_version)`, `aggregate_definition`, `aggregate_release`, `aggregate_cell`, `staff_guard`, `audit_event`, `idempotency_record`, `ops_daily_metric` | none or staff | published curriculum: authorised families; drafts: editorial staff; the rest: staff by role |

## 2. Identity

| Table | Key columns (proposal) | Notes |
|---|---|---|
| `auth_user` | `id`, `email` (citext, unique), `email_verified`, `name` (optional display name; the library may require a value at sign-up, so verify), `created_at`, **Teka:** `status` (`active` / `suspended` / `deletion_requested`; there is no stored `deleted` status: the row itself is erased at the end of the grace period), `status_changed_at`, immutable `registration_origin` (`public_signup` / `invitation_signup` / `staff_provisioning`), `version` | Library-owned columns plus Teka columns via the library's additional-fields mechanism (verify) |
| `auth_session` | `id`, `user_id` → auth_user, opaque token (stored per library), `expires_at`, `created_at`, `updated_at`, coarse `user_agent`, `ip_address` (see retention) | Cookie cache disabled; deleting a row revokes the session |
| `auth_account` | `user_id`, provider, password hash | Hashing done by the library; never custom crypto |
| `auth_verification` | identifier, value, `expires_at` | E-mail verification and reset tokens, single-use |
| `auth_two_factor` | `user_id`, encrypted secret, recovery codes | 2FA plugin schema |
| `auth_step_up` | `session_id` → auth_session, `method` (`password+totp`, `password`, later `passkey`), `verified_at` | Teka recent-auth proof (valid if 0 ≤ now − verified_at ≤ 10 min); replaced by library session-freshness features only if verified equivalent |
| `staff_role_grant` | `id`, `user_id`, `role` (`superadmin` / `pedagogical_admin` / `editorial_owner`), `granted_by`, `granted_at`, `revoked_at`, `revoked_by`, `reason` | Partial unique index on (`user_id`, `role`) WHERE `revoked_at IS NULL` |
| `adult_activity_day` | (`user_id`, `local_date`) PK | One row per adult per active day: enough for O4, no clickstream |
| `data_request` | `id`, `user_id`, `kind` (`export` / `deletion`), `status` (`pending` / `ready` / `withdrawn` / `executed` / `expired`), `requested_at`, `effective_after`, `ready_at`, `expires_at`, `withdrawn_at`, `executed_at` | Export file kept encrypted until expiry (7 days). Partial UNIQUE (`user_id`) WHERE `kind` = 'deletion' AND `status` = 'pending' |
| `deletion_withdrawal_grant` | `id`, `user_id`, `token_hash` (UNIQUE), `method` (`password` / `password+totp`), `created_at`, `expires_at` (15 min), `used_at` | **Purpose-bound** withdrawal credential for an account in `deletion_requested` (§8): it is not an `auth_session`, carries no household, child, admin or export scope, and is single-use for the withdrawal itself (proposal) |

## 3. Household zone: tenant keys and composite constraints

**NOT NULL convention (conceptual; no migration written):** every column listed below is `NOT NULL` unless the table marks it nullable (for example "(nullable)", `_at` timestamps of events that may not have happened such as `archived_at`, `deleted_at`, `revoked_at`, `ended_at`, `closed_at`, `accepted_at`, `used_at`, and `start_date`, `session_id`, `supersedes_observation_id`, `display_name`, `self_reported_minutes`). In particular primary identifiers, every tenant key (`household_id`, `child_id` where listed), foreign-key columns of required relations, required states and enums (`status`, `role`, `kind`, `permission`) and the copied enrollment bounds `year_start` / `year_end` are `NOT NULL`, so the FK + row-CHECK reasoning below has no NULL escape (a composite FK with a NULL column is not checked under MATCH SIMPLE).

Every household-zone table carries `household_id`. Every parent row that child rows point to exposes an explicit composite key that **includes the household**, and every child row references it with the **full triple** (or an explicit equivalent pair of FKs), so a row can never point to a session, enrollment, invitation or child of another household, even by mistake (Codex DOC-CONSTRAINTS-01). Only the constraints written in this table are claimed as database invariants; rules marked *service* are enforced by the application in the same transaction and must be covered by tests.

| Table | Columns (proposal) | Constraints |
|---|---|---|
| `household` | `id` uuid, `display_name` (nullable, private), `created_by`, `created_at`, `status` (`active` / `deletion_scheduled`), `deletion_scheduled_at`, `deletion_effective_after`, `version` | CHECK (`status` = 'deletion_scheduled') = (`deletion_scheduled_at` IS NOT NULL). There is no `deleted` status: the purge deletes the row. « Propriétaire suspendu » is **not** a household status: it is a label derived from the owner's `auth_user.status` (the household and the caregivers' grants are unchanged by a suspension) |
| `household_membership` | `id`, `household_id`, `user_id`, `role` (`owner` / `caregiver`), `status` (`active` / `removed` / `left`), `invitation_id` (nullable), `created_at`, `ended_at` | UNIQUE (`id`, `household_id`); partial UNIQUE (`household_id`, `user_id`) WHERE active; **exactly one active owner per household**: partial UNIQUE (`household_id`) WHERE `role` = 'owner' AND `status` = 'active' (at most one) plus a deferred constraint trigger (at least one at commit, except when the household row is being purged) |
| `household_ownership_transfer` | `id`, `household_id`, `from_membership_id`, `to_membership_id`, `status` (`pending` / `accepted` / `declined` / `cancelled` / `expired`), `former_owner_outcome` (`leave` / `caregiver_read_all` / `caregiver_record_all`, chosen by the current owner when proposing), `expires_at` (7 days), `created_at`, `decided_at` | FK (`from_membership_id`, `household_id`) and FK (`to_membership_id`, `household_id`) → membership(`id`, `household_id`); CHECK `from_membership_id <> to_membership_id`; partial UNIQUE (`household_id`) WHERE `status` = 'pending' (one open proposal). *Service:* `from` is the active owner, `to` an active caregiver whose account is active and verified (proposal, not prototyped; see §7) |
| `child_profile` | `id` uuid, `household_id`, `preferred_name` (≤ 40), `english_support_step`, `created_at`, `archived_at`, `deleted_at` (grace window), `version` | UNIQUE (`id`, `household_id`) |
| `child_grant` | `membership_id`, `household_id`, `child_id`, `permission` (`read` / `record`), `granted_at`, `revoked_at` | FK (`membership_id`, `household_id`) → membership(`id`, `household_id`); FK (`child_id`, `household_id`) → child_profile(`id`, `household_id`); partial UNIQUE (`membership_id`, `child_id`) WHERE not revoked |
| `household_invitation` | `id`, `household_id`, `invited_email` (citext), `token_hash`, `purpose` (= `household_invitation`), `inviter_membership_id`, `status` (`pending` / `accepted` / `revoked` / `expired`), `expires_at`, `accepted_by_user_id`, `accepted_membership_id`, `accepted_at`, `created_at` | UNIQUE (`id`, `household_id`); UNIQUE (`token_hash`); FK (`inviter_membership_id`, `household_id`) → membership(`id`, `household_id`); FK (`accepted_membership_id`, `household_id`) → membership(`id`, `household_id`); CHECK (`status` = 'accepted') = (`accepted_membership_id` IS NOT NULL). *Service:* the inviter is an active owner at creation; acceptance requires a verified `auth_user.email` equal to `invited_email` |
| `invitation_child_grant` | `invitation_id`, `household_id`, `child_id`, `permission` | PRIMARY KEY (`invitation_id`, `child_id`); FK (`invitation_id`, `household_id`) → household_invitation(`id`, `household_id`); FK (`child_id`, `household_id`) → child_profile(`id`, `household_id`) |
| `child_enrollment` | `id`, `household_id`, `child_id`, `academic_year_id`, `level`, `start_date` (nullable), `opened_at`, `closed_at`, `close_reason` | FK (`child_id`, `household_id`) → child_profile; UNIQUE (`id`, `child_id`, `household_id`); partial UNIQUE (`child_id`) WHERE `closed_at IS NULL`. **`start_date` within the academic year:** an ordinary PostgreSQL CHECK sees only its own row and cannot look up `academic_year` (PostgreSQL 17, *Constraints*: https://www.postgresql.org/docs/17/ddl-constraints.html), so this is **not** a plain CHECK. Proposal: the row carries copies `year_start`, `year_end` with FK (`academic_year_id`, `year_start`, `year_end`) → academic_year(`id`, `start_date`, `end_date`) (UNIQUE on that triple; academic-year bounds immutable once used) and a row CHECK `start_date IS NULL OR start_date BETWEEN year_start AND year_end`; the alternative is a *service* check in the write transaction (or a constraint trigger) against the immutable bounds |
| `learning_session` | `id`, `household_id`, `child_id`, `enrollment_id`, `planned_lesson_revision_id`, `planned_date`, `used_instead_of_date`, `status`, `activity_count`, `self_reported_minutes` (NULL or 1–180), `closed_local_date`, `created_by_user_id`, `created_at`, `version` | FK (`child_id`, `household_id`) → child_profile; FK (`enrollment_id`, `child_id`, `household_id`) → child_enrollment(`id`, `child_id`, `household_id`); UNIQUE (`id`, `child_id`, `household_id`) |
| `session_day_binding` | `child_id`, `actual_local_date`, `session_id`, `household_id` | **PRIMARY KEY (`child_id`, `actual_local_date`)**, the one-session-per-child-per-day guard; UNIQUE (`child_id`, `actual_local_date`, `session_id`); FK (`session_id`, `child_id`, `household_id`) → learning_session(`id`, `child_id`, `household_id`) |
| `activity_event` | `id`, `household_id`, `child_id`, `session_id`, `kind`, `activity_index`, `source_lesson_revision_id`, `source_activity_index`, `actual_local_date`, `ingested_at` (default now()), `recorded_by_user_id`, `idempotency_key` | FK (`session_id`, `child_id`, `household_id`) → learning_session(`id`, `child_id`, `household_id`); **FK (`child_id`, `actual_local_date`, `session_id`) → session_day_binding(`child_id`, `actual_local_date`, `session_id`)**, so no dated event of any kind can exist for a day owned by another session; `actual_local_date` NOT NULL; **partial UNIQUE (`session_id`, `activity_index`) WHERE `kind` = 'activity_done'**: one authoritative completion per activity slot, whichever adult, device or request key recorded it (the session id fixes child and household through the FK above); **append-only** (no UPDATE/DELETE grant to the app role except purge jobs) |
| `observation` | `id`, `household_id`, `child_id`, `competency_id`, `session_id` (nullable), `observed_on`, `kind`, `concept`, `comprehension`, `production`, `help`, `evidence_scope`, `note` (≤ 280, private), `recorded_by_user_id`, `recorded_at`, `supersedes_observation_id` (nullable) | FK (`child_id`, `household_id`) → child_profile; UNIQUE (`id`, `child_id`, `household_id`, `competency_id`); FK (`session_id`, `child_id`, `household_id`) → learning_session(`id`, `child_id`, `household_id`) (not checked when `session_id` is NULL, MATCH SIMPLE); **FK (`supersedes_observation_id`, `child_id`, `household_id`, `competency_id`) → observation(`id`, `child_id`, `household_id`, `competency_id`)**: a correction targets the same child, household and competency; partial UNIQUE (`supersedes_observation_id`) WHERE NOT NULL: a record is superseded at most once, so each chain has one effective head; CHECK `supersedes_observation_id <> id`. These FK/UNIQUE/CHECK rules give *same scope*, *no fork* and *no self-loop*; they do **not** by themselves prove acyclicity: a single multi-row INSERT (or two rows in one transaction) could create A → B and B → A, both satisfying the self-FK. Acyclicity is therefore a **service guarantee**, stated explicitly: a correction is written by one single-row INSERT whose `id` is **newly server-issued**; its target must be an **already committed** observation of the same scope, read with `SELECT … FOR UPDATE` in the same transaction; no bulk import, batch endpoint or migration path writes correction links (a future importer must use the same path); because the new id did not exist before, no committed row can point to it, so no cycle can close. A constraint trigger that walks the chain is the database-level alternative if a bulk path is ever added. Rows are immutable (no UPDATE grant). CHECK at least one dimension observed. *Service:* language and context-limited guards (CHECK only where expressible) |

## 4. Global curriculum zone (immutable revisions)

| Table | Notes |
|---|---|
| `academic_year`, `calendar_day` | From the accepted Phase 1 calendar (213 eligible dates per level, 2026-2027); `calendar_day(date, eligible, reason)` |
| `competency` | 446 records from `docs/pedagogy/competencies.json` (`objective_fr`, level, domain, `context_limited`, linguistic flag) |
| `monthly_package`, `package_revision` | Revision rows are immutable; `manifest_sha256`; state machine draft → in_review → changes_requested → ready_for_owner → owner_accepted → published_local; `superseded` |
| `lesson_revision` | Immutable lesson content (JSON) + `content_sha256`; UNIQUE (`package_revision_id`, `level`, `lesson_date`) |
| `lesson_activity_competency` | (`lesson_revision_id`, `activity_index`, `competency_id`); defines **exposure** for statistics |
| `published_lesson` | (`level`, `lesson_date`) → current published `lesson_revision_id`; one per level-date (no duplicate publication) |
| `owner_decision` | `package_revision_id`, `decided_by_user_id` (must hold `editorial_owner`), `owner_words` (verbatim), `decision`, `visibility_scope`, `decided_at`, `invalidated_by_revision_id` |
| `content_visibility_override` | `package_revision_id` (must have an accepted, non-invalidated `owner_decision`), `hidden` (bool), `reason`, `set_by_user_id` (Superadmin), `set_at`. Emergency hide/restore only; never changes content or the decision |
| `production_authorization` | Separate record of a fresh, explicit owner authorisation for a specific production operation; never created by a content decision |

A learning session references the **lesson revision** it used, so later revisions never rewrite history.

## 5. Platform zone

`platform_config` (`key`, `value` jsonb, `version`) with `platform_config_version` history (who, when, reason); `aggregate_definition` (name, grain, SQL reference, k = 10, dimensions, version, approval); `aggregate_release` (`id`, `cutoff`, `definition_versions`, `previous_release_id`, `gate_result` `pass` / `blocked`, internal `gate_report`, `published_at`; immutable once published); `aggregate_cell` (`release_id`, definition and version, grain, period key, dims, value, `suppressed`, internal `reason`). Only cells of a release whose gate passed are readable by the API, and the API never returns `reason` (see the analytics document). `staff_guard` (exactly one row, `id = 1`): the shared serialization point for every path that can remove a qualified Superadmin (§7). `audit_event` (bigserial, `occurred_at`, actor id + role, action, target type + pseudonymous target, outcome, reason, request id, optional ip prefix): append-only, staff-readable. `idempotency_record` (see below). `ops_daily_metric` (counters from the proxy/app; no user data).

## 6. Indexes (initial proposal)

- `activity_event (household_id, child_id, actual_local_date)`, `activity_event (session_id, activity_index)`, `activity_event (actual_local_date) WHERE kind = 'activity_done'` (aggregate job).
- `learning_session (household_id, child_id, closed_local_date)`, partial `learning_session (child_id) WHERE status IN ('in_progress','paused')`.
- `observation (household_id, child_id, competency_id, observed_on DESC)`.
- `household_membership (user_id) WHERE status = 'active'`, `child_grant (membership_id) WHERE revoked_at IS NULL`.
- `auth_user (lower(email))` via citext unique; `auth_user (created_at)`; `audit_event (occurred_at DESC)`, `audit_event (target_pseudonym)`.
- `idempotency_record (expires_at)` for cleanup.

## 7. Transactions (examples)

| Operation | One transaction containing | Concurrency guard |
|---|---|---|
| **Any dated learning write** (start, resume, activity done/skipped, backfill of an earlier date, pause, close) | the household is `active` and the child not deleted (else 404 / 409 `household_deletion_scheduled`, nothing written); validate `actual_local_date` (not in the future, inside the child's enrollment window and the accepted backfill window); for `activity_done`, the **semantic slot step below runs first**; `INSERT session_day_binding (child, date, session) ON CONFLICT (child_id, actual_local_date) DO NOTHING`, then re-read: if the day is bound to **another** session → 409 `day_already_bound` and nothing is written; then INSERT the `activity_event`; idempotency record; audit | PK on (child, date) **and** the event → binding FK, so the rule holds for every event kind, not only start/resume (Codex DOC-TRANSACTIONS-01) |
| **Record `activity_done` (semantic slot)** | lock the session row (`SELECT … FROM learning_session WHERE id = $s FOR UPDATE`), then read the existing `activity_done` for (`session_id`, `activity_index`). **None:** continue with the dated-write steps (binding, then INSERT; a valid late recording of an unfinished slot is allowed). **Same `actual_local_date` and same source** (`source_lesson_revision_id`, `source_activity_index`, i.e. the same catch-up or none): no new row, no binding, `200` with the existing event (`replayed: true`). **Different date or source:** `409 activity_slot_conflict` (`existingEventId`) and **neither an event nor a day binding is written**, because the slot check precedes the binding INSERT | the partial UNIQUE (`session_id`, `activity_index`) WHERE `activity_done` is the backstop: if two transactions still race, the loser's INSERT fails, the whole transaction (including its binding) rolls back, and the service re-reads to answer replay or 409. This is **independent of the actor-scoped `Idempotency-Key`** (two adults or devices with different keys hit the same slot rule) |
| Start session | the dated-write steps above + INSERT `learning_session` first | as above |
| Close session | the dated-write steps for the close date + UPDATE session status/minutes/closed date with `version` check | `version` + binding |
| Accept invitation | lock the invitation row FOR UPDATE (by `token_hash`, purpose `household_invitation`); check pending, not expired, actor active, e-mail verified and equal to `invited_email`; INSERT membership + every child grant from `invitation_child_grant`; mark accepted with `accepted_membership_id`; replay by the same adult returns the same membership | row lock; all-or-nothing |
| Change enrollment | close current enrollment; INSERT new one; bump child version | partial unique (one open enrollment) |
| Anything that can remove a **qualified** Superadmin: role revoke, suspension, deletion processing, e-mail change that unverifies, second-factor disable or reset, and the library's native admin / self-delete / 2FA endpoints (through hooks) | first `SELECT … FROM staff_guard WHERE id = 1 FOR UPDATE` (one shared lock for **all** these paths); **then** re-read every active `superadmin` grant with its user status, verification and MFA enrolment; count qualified ones; refuse (409 `last_superadmin`) if the change would leave none; apply; revoke sessions; audit | the singleton guard row serializes every path; counting is done after acquiring it (locking only the joined grant rows is not a proof against concurrent paths that touch other tables) |
| **Ownership transfer** (proposal, not prototyped) — propose | owner with fresh re-auth (second factor if enrolled or staff); target is an active caregiver membership of this household whose account is active and verified; INSERT `household_ownership_transfer` (pending, 7 days, `former_owner_outcome`); notify the recipient; audit | partial UNIQUE: one pending proposal per household |
| Ownership transfer — accept | recipient (the intended adult only, own fresh re-auth) on a pending, unexpired proposal: lock the household row FOR UPDATE, re-read both memberships (`from` still the active owner, `to` still active); UPDATE `from` to `caregiver` (with all-children grants of the chosen permission) or `left` **first**, then UPDATE `to` to `owner`; mark accepted; audit both sides. No global staff role is granted or changed | the at-most-one-owner partial UNIQUE plus the deferred at-least-one trigger; household row lock. Decline, cancel by the owner or expiry change nothing else |
| **Schedule household deletion** | owner, fresh re-auth, typed confirmation: lock household; set `deletion_scheduled` + dates; caregiver memberships and grants are left unchanged but unusable while scheduled (the status check refuses them); audit | `version`. From this moment every normal household/child read or write is refused (caregivers 404, owner 409 `household_deletion_scheduled`); the household and its children leave every live population and future aggregate (§8) |
| Withdraw household / child deletion | owner, fresh re-auth, within the grace period: household back to `active` (caregivers' existing grants work again; nothing was deleted) / child `deleted_at` cleared; audit | household row lock; after the purge the row no longer exists (404) |
| Config save | UPDATE `platform_config` WHERE `version` = expected; INSERT version history; audit | optimistic `version` |
| Owner decision | INSERT `owner_decision` bound to the presented `package_revision_id`; set package state | revision immutability |

## 7a. Idempotency records

`idempotency_record(actor_user_id, household_id, operation, resource_key, idempotency_key, request_fingerprint, response_status, response_body, created_at, expires_at)` with `UNIQUE NULLS NOT DISTINCT (actor_user_id, household_id, operation, resource_key, idempotency_key)` (PostgreSQL 15+ syntax; `household_id` is NULL for account-level operations). Same key + same fingerprint → stored response replayed. Same key + different fingerprint → **409 `idempotency_key_reused`**. Records are kept for 24 h (proposal); responses contain no secrets.

## 8. Deletion behaviour

| Event | Effect |
|---|---|
| Child archived | `archived_at` set; read-only; no cascade |
| Child deleted | `deleted_at` set: hidden immediately from every normal read and write (404, also for the owner) and excluded from live populations and future aggregates; during 7 days **only the owner** may withdraw (`child:deletion_cancel`, fresh re-auth); then a purge job deletes enrollments, sessions, bindings, events, observations, grants and the profile in one transaction; audit keeps only the pseudonymous id |
| Household deletion scheduled | `status = deletion_scheduled`: hidden at once (caregivers 404; owner 409 `household_deletion_scheduled`, no data) except the owner's withdrawal route (`household:deletion_cancel`); excluded from live populations (`status = 'active'` filters) and future aggregates; after 7 days the purge deletes all children, their records, invitations, transfers, memberships and the household row |
| Adult suspended | An **adult** state, not a household state: the adult's sessions are revoked and their requests refused (403 `account_suspended`); the households they belong to are unchanged, and other authorised adults keep their access. Owner-only actions of a household whose owner is suspended wait for reactivation (or a controlled support procedure, out of scope) |
| Adult account deleted | Self-service only when the adult holds **no active owner membership** (each household has exactly one owner, so this means: transfer ownership, or schedule the household's deletion first; a household already scheduled does not block, and the account purge waits until that household purge has run) **and holds no global staff role** (409 `staff_role_held`; another administrator removes the role first, under the staff guard). At scheduling: all sessions revoked, `status = deletion_requested`, a pending `data_request`. **Withdrawal stays usable after revocation** through a restricted route (§8a); ordinary sign-in is refused for `deletion_requested`. After 7 days 2FA, step-ups and the account row are deleted. **Records the adult authored in a household they did not own stay with the child** (the child's history belongs to the household); `recorded_by_user_id` is set to NULL |
| Staff role revoked | Grant row kept with `revoked_at` |
| Published aggregates | **Two different things:** raw rows are **erased** by the purges above; already published release cells are **frozen** counts (k ≥ 10, masks) that are never recomputed or republished because of a deletion. Keeping frozen aggregates that included a later-erased child is a retention choice that **requires legal review** before production; if the review refuses it, the affected releases are withdrawn, not silently recomputed |
| Backups | Encrypted backups expire within 35 days (proposal). A deletion ledger (pseudonymous ids + purge date) is re-applied after any restore **before** the restored database serves traffic, so a restore never resurrects erased data; a restore never re-publishes aggregates (releases are frozen) |

All retention numbers are **proposals**, not statutory deadlines, and need legal review before production.

## 8a. Withdrawing an account deletion after sessions are revoked (production proposal, not prototyped)

Scheduling an account deletion revokes every session and sets `deletion_requested`, and the common actor gate refuses that status. The 7-day withdrawal promise therefore needs its own, deliberately narrow, path (Codex DOC-OWNERSHIP-01 withdrawal addendum):

1. A public page « Annuler la suppression de mon compte » posts e-mail + password, and the TOTP code when the account has a second factor (always for staff, though staff cannot reach this state while holding a role), to `POST /api/v1/account/deletion-withdrawal/challenge`. The server verifies them through the pinned library's server-side credential and second-factor verification functions (exact functions verified in Phase 3; never custom crypto), with the same rate limits and enumeration-safe generic errors as sign-in.
2. Success for an account in `deletion_requested` with a pending deletion request issues a **`deletion_withdrawal_grant`** (opaque, hashed, 15 minutes, single-use) in a separate, path-scoped cookie. It is **not** an `auth_session`: the common actor gate never accepts it, so it gives no household, child, admin, export or account-settings access.
3. With that grant only: `GET /api/v1/account/deletion-withdrawal` (status: `effectiveAfter`) and `POST /api/v1/account/deletion-withdrawal` (withdraw). Withdrawal, in one transaction: lock the user row; `deletion_requested` → `active`; `data_request` → `withdrawn`; mark the grant used; audit. Sessions are **not** restored: the adult then signs in normally.
4. Any other status, an expired request or a used/expired grant gives the same generic refusal. Households the adult had scheduled for deletion are not restored by this step; the owner withdraws them separately after signing in, within their own grace period.

This design keeps ordinary login closed for `deletion_requested`; whether the pinned library supports it with hooks or needs a small Teka endpoint is a Phase 3 integration test.

## 9. Row-level security (defence in depth, not the primary control)

Application authorisation runs on every request and is mandatory. PostgreSQL RLS is added on household-zone tables as a second layer:
- The runtime role **does not own** these tables and has neither `BYPASSRLS` nor superuser. Superusers and `BYPASSRLS` roles always bypass RLS, and owners bypass unless `FORCE ROW LEVEL SECURITY` is set. Migrations run as a separate owner role.
- Context: inside each request transaction, `SET LOCAL app.user_id = …` (and the authorised household ids); policies check membership/grant. With a pooled connection, `SET LOCAL` disappears at commit or rollback. **Never** use session-level `SET`. Tests must prove that a rolled-back or reused connection carries no previous context.
- Enabling RLS without a matching policy denies by default, which is the safe failure mode.
- The aggregate job uses a dedicated read role that sees household tables only through approved aggregate queries and writes only `aggregate_cell`.

PostgreSQL 17 documentation is the semantic reference. The installed server version must be re-verified before use.
