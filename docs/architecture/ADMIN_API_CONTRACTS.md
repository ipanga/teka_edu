# API contracts `/api/v1`: family, account and administration (Phase 2B proposal)

> Proposal for Codex review and owner acceptance. Despite its required file name, this document covers **all** domain endpoints: parent, children, enrollments, sessions, completion, statistics, invitations, account export and deletion, plus Superadmin and editorial workflows. No server, OpenAPI document or handler was implemented. Examples use fictional ids. Authorisation rules: [RBAC_AND_PERMISSION_MATRIX.md](RBAC_AND_PERMISSION_MATRIX.md).

## 1. Conventions

| Topic | Rule |
|---|---|
| Base | `/api/v1` (domain). Authentication library native routes under `/api/v1/auth/*` (basePath; route names from the pinned version, not listed here) |
| Format | JSON UTF-8; request bodies validated by shared Zod schemas; **unknown fields rejected** (`422 unknown_field`) |
| Ids | Opaque strings (UUID in production; prefixed short ids only in the prototype) |
| Dates | `YYYY-MM-DD` business dates in `Africa/Kinshasa` (`actualDate`, `plannedDate`); timestamps RFC 3339 UTC (`ingestedAt`) |
| Auth (browser) | Session cookie; same-origin; state-changing requests require a matching `Origin`/`Sec-Fetch-Site` and JSON content type |
| Caching | `Cache-Control: no-store` on every response except public static assets |
| Errors | RFC 9457 `application/problem+json` with a stable `code` (see §9) and optional `errors[]` per field; French UI copy is chosen by the client from `code` |
| Idempotency | `Idempotency-Key` header (UUID) **required** on creation/recording POSTs marked "Idem" below. Scope = (actor, household, operation, resource, key); 24 h. Same key + same payload → stored status/body replayed with `Idempotent-Replay: true`. Same key + different payload → `409 idempotency_key_reused` |
| Concurrency | Mutable resources expose `version` (and `ETag: "v3"`). Updates send `expectedVersion`; a mismatch → `409 version_conflict` with `currentVersion`; nothing is applied |
| Step-up | Sensitive operations need a recent-auth proof (≤ 10 min) else `401 recent_auth_required`; staff also need MFA in session else `403 mfa_required`. The required assurance is **inferred from the current actor**: for any account holding a global staff role, only a proof that included the second factor counts, on every route (account routes included); no parameter or route lowers it. The window is a **fixed proposed 10 minutes** (`M.RECENT_AUTH_MS`); it is not an admin setting in Phase 2B (`PATCH /admin/config` refuses it as `locked_setting`) |
| Resource paths | The server resolves the **resource itself** (child, session, observation, invitation) and authorises it against its real household. When a path names both a household and a child (`/households/{hid}/children/{cid}…`), a `hid` that is not the child's household is `404 not_found`, identical to an unknown child; the client's displayed household is never used for authorisation (reference: check `isolation.mismatched_parent_path_404`) |
| Pagination | Family histories: cursor (`limit` ≤ 50, `cursor`). Admin lists: `page`, `pageSize` (≤ 100) + `total` |
| Rate limits | `429 rate_limited` with `Retry-After` |

Example error:
```json
HTTP/1.1 409 Conflict
Content-Type: application/problem+json
{ "type": "https://teka.example/problems/day_already_bound", "title": "Une seule séance par jour",
  "status": 409, "code": "day_already_bound",
  "detail": "This child already has a session on this actual day.",
  "existingSessionId": "ses_M3", "requestId": "req_01J…" }
```

## 2. Actor

`GET /api/v1/me` → `200`
```json
{ "id": "usr_A01", "email": "parent.a@exemple.test", "emailVerified": true, "status": "active",
  "globalRoles": [], "session": { "mfa": false, "recentAuthUntil": null },
  "memberships": [ { "householdId": "hh_A7Q2", "role": "owner" } ] }
```
The client may remember an "active household" for display. The server never trusts it.

## 3. Account and authentication domain endpoints

| Method / path | Purpose | Body → response | Errors |
|---|---|---|---|
| `POST /account/step-up` | Recent re-authentication | `{ "password": "…", "totpCode": "123456" }` → `204` (proof stored server-side with its `method`; nothing returned). `totpCode` is **required** when the actor holds any staff role or has 2FA enrolled. Verification uses the library's own credential and TOTP checks | `401 invalid_credentials` (generic), `422 second_factor_required`, `429` |
| `GET /account` / `PATCH /account` | Profile (display name) | `{ "displayName": "…", "expectedVersion": 2 }` → `200` | `409 version_conflict` |
| `POST /account/email-change` | Change e-mail (step-up) | `{ "newEmail": "…" }` → `202` (link sent to new address; old one notified) | `401 recent_auth_required`, `422` |
| `GET /account/sessions` | Own sessions | → `{ "items": [ { "id": "dev_2", "label": "Chrome · ordinateur Windows", "lastActiveDate": "2026-10-24", "current": false } ] }` | — |
| `DELETE /account/sessions/{id}` / `POST /account/sessions/revoke-others` | Revoke | → `204` | `404` (not own) |
| `POST /account/exports` (Idem, step-up) | Personal-data export | `{}` → `202 { "exportId": "exp_…", "status": "preparing" }` | `401`, `429` |
| `GET /account/exports/{id}` | Status | → `{ "status": "ready", "expiresAt": "2026-11-02T…Z", "downloadUrl": "/api/v1/account/exports/exp_…/file" }` | `404`, `410 export_expired` |
| `POST /account/deletion` (step-up) | Schedule account deletion | `{ "confirm": "SUPPRIMER" }` → `202 { "effectiveAfter": "2026-11-02" }`: every session revoked now, status `deletion_requested`, 7-day grace during which the adult can withdraw **through the restricted routes below** (ordinary sign-in is refused for this status); then the account is erased; encrypted backups expire within 35 days and the deletion ledger is re-applied after any restore | `409 staff_role_held` (checked **first**, for any global staff role, before credentials or ownership), `409 sole_household_owner` (`householdIds`: every household where the adult is the active owner and whose deletion is not already scheduled; each household has exactly one owner, so transfer ownership or schedule the household's deletion first), `422 confirmation_mismatch` |
| `POST /account/deletion-withdrawal/challenge` (public, rate-limited) | Prove the holder after sessions were revoked | `{ "email", "password", "totpCode"? }` (code required when 2FA is enrolled) → `204` + a path-scoped, 15-minute, single-use **withdrawal grant** cookie (not a session) | `401 invalid_credentials` (generic: also for any account not in `deletion_requested`), `422 second_factor_required`, `429` |
| `GET /account/deletion-withdrawal` (withdrawal grant only) | Status | → `{ "status": "deletion_requested", "effectiveAfter": "2026-11-02" }`; nothing else about the account, its households or children | `401 withdrawal_grant_invalid` |
| `POST /account/deletion-withdrawal` (withdrawal grant only) | Withdraw | → `204`: account `active`, request `withdrawn`, grant consumed, audited; **no session is created** (the adult then signs in normally) | `401 withdrawal_grant_invalid`, `409 nothing_to_withdraw` |

Password change, reset, verification and sign-in/out use the library's native routes, configured for the proposed password policy: **15–128 characters**, Unicode code points, local common/context blocklist (`422 password_too_short`, `422 password_too_long`, `422 password_blocklisted`), no composition rule. Password change and reset close other sessions (`revokeOtherSessions` behaviour configured at Phase 3). The library's **native** self-delete, 2FA disable/reset, recovery-code regeneration, e-mail change and password change routes are disabled or wrapped by server hooks that apply exactly the rules of this table and of [AUTHENTICATION_SECURITY.md](AUTHENTICATION_SECURITY.md#6-accounts-tokens-and-e-mail): self-delete for staff → 409 `staff_role_held`; 2FA **disable or reset** (which would remove the staff qualification) for staff → 409 `staff_mfa_mandatory`; **regenerating recovery codes** keeps the factor and is allowed for staff with a fresh proof that included the second factor (old codes revoked, audited), as the active button of the prototype shows; actor-inferred recent proof everywhere. Phase 3 tests call them directly.

## 4. Households, members, invitations

| Method / path | Who | Request → response | Errors |
|---|---|---|---|
| `POST /households` (Idem) | verified adult | `{ "displayName": "Notre famille" }` → `201 { "id": "hh_…", "role": "owner", "version": 1 }` | `403 email_unverified` |
| `GET /households/{hid}` | member | → `{ "id", "displayName", "createdAt", "myRole", "version" }` | `404` |
| `PATCH /households/{hid}` | owner | `{ "displayName", "expectedVersion" }` → `200` | `403`, `409` |
| `DELETE /households/{hid}` | owner, step-up | `{ "confirm": "SUPPRIMER" }` → `202 { "purgeAfter": "2026-11-02" }`: status `deletion_scheduled`, hidden at once | `401`, `403`, `409 household_deletion_scheduled` |
| `POST /households/{hid}/deletion/withdraw` | owner, step-up, during the grace period | → `200 { "status": "active" }`: the household and existing grants work again | `404` (caregiver, or purged), `409 nothing_to_withdraw` |
| `POST /households/{hid}/ownership-transfers` (Idem, **proposal, not prototyped**) | owner, step-up | `{ "toMembershipId": "mem_2", "formerOwnerOutcome": "leave" \| "caregiver_read_all" \| "caregiver_record_all" }` → `201 { "id": "otr_…", "status": "pending", "expiresAt": "2026-11-02" }` | `404` (not an active caregiver of this household), `403 email_unverified` (recipient), `409 transfer_pending`, `409 household_deletion_scheduled` |
| `GET /ownership-transfers/{tid}` (proposal) | the named recipient or the current owner | → `200 { "id", "status", "expiresAt", "scope": "full_household_owner", "formerOwnerOutcome" }`: what accepting would mean (full owner rights over the household and all its children; what the former owner keeps), shown **before** consent. It exposes no child name or learning record that the recipient is not already granted | `404` (anyone else), `410 transfer_expired` |
| `POST /ownership-transfers/{tid}/accept` (proposal) | the **named recipient** only, own step-up | → `200 { "householdId", "role": "owner" }`: in one transaction the former owner becomes the chosen outcome **first**, then the recipient becomes owner; audited; **no global role** is granted | `404` (anyone else), `410 transfer_expired`, `409 transfer_not_pending`, `409 version_conflict` |
| `POST /ownership-transfers/{tid}/decline` (proposal) | the **named recipient** only | → `200 { "status": "declined" }`: **no role or membership changes**; audited | `404` (anyone else), `410 transfer_expired`, `409 transfer_not_pending` |
| `POST /ownership-transfers/{tid}/cancel` (proposal) | the proposing owner | → `200` | `409 transfer_not_pending` |
| `GET /households/{hid}/members` | member | owner sees e-mails and grants; caregivers see members with masked e-mails and their own grants | `404` |
| `PUT /households/{hid}/members/{mid}/grants` | owner | `{ "grants": [ { "childId": "chd_9PX2", "permission": "record" }, { "childId": "chd_3MK8", "permission": null } ], "expectedVersion": 4 }` → `200` | `404 child` (not in this household), `409` |
| `DELETE /households/{hid}/members/{mid}` | owner (not the last owner) | → `204` | `409 last_owner` |
| `POST /households/{hid}/members/me/leave` | caregiver | → `204` | `409 last_owner` |
| `POST /households/{hid}/invitations` (Idem) | owner | `{ "email": "tante.a@exemple.test", "grants": [ { "childId": "chd_5GT4", "permission": "read" } ] }` (grants may be empty) → `201 { "id": "inv_…", "status": "pending", "expiresAt": "2026-11-02" }` | `422 self_invitation`, `409 already_member`, `429` |
| `GET /households/{hid}/invitations` | owner | → `{ "items": [ { "id", "email", "status": "pending\|accepted\|revoked\|expired", "grants", "expiresAt" } ] }` | — |
| `POST /households/{hid}/invitations/{iid}/revoke` | owner | → `200 { "status": "revoked" }` | `409 not_pending` |
| `POST /invitations/preview` | capability **`invitation:preview`**: holder of a purpose-bound (`household_invitation`), single-use, unexpired token **and** signed-in, active adult whose e-mail is **verified and equal** to the invited address | `{ "token": "…" }` → `200 { "grants": [ { "preferredName": "Imani", "permission": "read" } ], "expiresAt": "2026-11-02" }`: no household id or label, no child id, nothing about other children. The link page itself is generic and calls nothing before sign-in | `401 sign_in_required`, `403 email_unverified`, `403 invitation_wrong_account` (no detail), `410 invitation_expired`, `410 invitation_revoked`, `410 invitation_used` (another adult), `404 invitation_invalid` (unknown or wrong-purpose token) |
| `POST /invitations/accept` (Idem) | capability **`invitation:accept`**: same checks as preview, re-run inside the transaction | `{ "token": "…" }` → `201 { "householdId", "membershipId", "grants": [ … ] }`; replay by the **same** adult → `200` with the same `membershipId` (nothing duplicated). Learning records become readable only after this commit | same as preview, plus `409 already_member`, `409 invitation_grants_stale` (a granted child was deleted or moved). Reference: `M.invitationView`, `M.acceptInvitation`; checks `invitations.*` |

## 5. Children, enrollments, learning sessions

| Method / path | Who | Request → response | Errors |
|---|---|---|---|
| `GET /households/{hid}/children?archived=false` | member | only children the actor may read | `404` |
| `POST /households/{hid}/children` (Idem) | owner | `{ "preferredName": "Mila", "level": "PS", "academicYear": "2026-2027", "startDate": "2026-10-19" }` → `201 { "child": { "id": "chd_…", "version": 1 }, "enrollment": { "id": "enr_…", "level": "PS" } }` | `422 invalid_name`, `422 date_outside_year` |
| `GET /children/{cid}` | owner / granted | → `{ "id", "preferredName", "englishSupportStep", "archivedAt", "version", "activeEnrollment": { … }, "previousEnrollments": [ … ] }` | `404` |
| `PATCH /children/{cid}` | owner | `{ "preferredName", "startDate", "englishSupportStep", "expectedVersion": 3 }` → `200 { "version": 4 }` | `409 version_conflict`, `409 child_archived` |
| `POST /children/{cid}/enrollments` | owner | `{ "level": "GS", "academicYear": "2026-2027", "startDate": null, "expectedVersion": 4 }` → `201` (previous closed, history kept) | `409`, `422 same_level` |
| `POST /children/{cid}/archive` / `/restore` | owner | `{ "expectedVersion" }` → `200` | `409` |
| `DELETE /children/{cid}` | owner, step-up | `{ "confirmName": "Mila" }` → `202 { "purgeAfter": "2026-11-02" }`: hidden at once from every normal read and write (404, owner included) | `401`, `422 confirmation_mismatch` |
| `POST /children/{cid}/deletion/withdraw` | **owner only**, step-up, during the grace period (the only route that accepts a deleted, not yet purged child) | → `200 { "id", "version" }` | `404` (caregiver, unknown or purged), `409 nothing_to_withdraw`. Reference: `child:deletion_cancel`, check `lifecycle.child_deleted_hidden_owner_cancel` |
| `GET /children/{cid}/today` | owner / granted | → `{ "date": "2026-10-26", "plannedLesson": { "level": "PS", "date": "2026-10-26", "available": true }, "binding": { "sessionId": "ses_N2", "status": "paused" } }` | `404` |
| `POST /children/{cid}/sessions` (Idem) | owner / grant `record` | `{ "plannedLesson": { "level": "PS", "date": "2026-10-22" }, "actualDate": "2026-10-26" }` → `201 { "sessionId": "ses_…", "usedInsteadOf": "2026-10-26", "status": "in_progress" }` | `409 day_already_bound` (`existingSessionId`), `409 lesson_not_available` (unpublished or not yet accepted), `422 actual_date_out_of_window` (future, or > 14 days back), `409 child_archived`, `403` (read-only grant) |
| `POST /sessions/{sid}/events` (Idem) | same | `{ "kind": "activity_done", "activityIndex": 3, "actualDate": "2026-10-26", "catchUp": { "plannedLesson": { "level": "PS", "date": "2026-10-21" }, "activityIndex": 2 } }` → `201 { "eventId", "ingestedAt": "2026-10-26T15:47:02Z", "sessionStatus": "in_progress" }`. Kinds: `activity_done`, `activity_skipped`, `session_paused`. A backfill sends an earlier `actualDate`. **`activity_done` for a slot that already has one** (any adult, device or request key): same `actualDate` and same source (`catchUp` or none) → `200` with the existing `eventId` and `"replayed": true`, nothing written | `409 activity_slot_conflict` (`existingEventId`; same slot with another date or source: no event **and no day binding** written), `409 day_already_bound` (that date belongs to another session of the child), `422 actual_date_out_of_window`, `409 session_closed`, `422 activity_index`, `404` (unknown session) |
| `POST /sessions/{sid}/resume` (Idem) | same | `{ "actualDate": "2026-10-23" }` → `200 { "boundDates": ["2026-10-22","2026-10-23"] }` | `409 day_already_bound` |
| `POST /sessions/{sid}/complete` (Idem) | same | `{ "actualDate": "2026-10-23", "selfReportedMinutes": null, "expectedVersion": 5 }` → `200 { "status": "completed" \| "ended_partial", "observationsCreated": 0 }` | `409 day_already_bound`, `409 version_conflict`, `422 minutes_range` (1–180 or null) |
| `GET /children/{cid}/sessions?from&to&cursor` | owner / granted | items with `plannedDate`, `actualDates[]`, `ingestedAt` range, `usedInsteadOf`, activities done/skipped, `selfReportedMinutes` | `404` |

**Atomic day guard on every dated write:** start, resume, activity done/skipped, backfill, pause and complete all carry an `actualDate`. Each one validates the date (not in the future, within the window), binds `(child, actualDate)` to **this** session in the same transaction as the write (no-op if already bound to it), and fails with `409 day_already_bound` without writing anything if another session owns that day. The binding primary key and the event → binding foreign key make this a database invariant, not only a service check ([DATABASE_CONCEPTUAL_MODEL.md](DATABASE_CONCEPTUAL_MODEL.md#7-transactions-examples)). Retrying the same request (same Idempotency-Key) replays the original response. **Semantic slot rule, independent of the key:** the actor-scoped `Idempotency-Key` alone would let two adults (or two devices with different keys) record the same activity on different dates, so SQL C1 would count two days while the slot counts once. One authoritative `activity_done` per (session, activity index) is therefore enforced by a partial UNIQUE index plus the session-row lock, and checked **before** the day binding ([DATABASE_CONCEPTUAL_MODEL.md](DATABASE_CONCEPTUAL_MODEL.md#7-transactions-examples), « Record `activity_done` »). A valid late recording of an **unfinished** slot remains allowed. Reference: `M.recordDatedEvent`, checks `sessions.every_dated_write_binds_day`, `sessions.activity_slot_semantic_unique`.

**Household and child lifecycle on every route of §4–§6:** a deletion-scheduled household refuses every normal read and write (caregivers `404`, owner `409 household_deletion_scheduled` with no data); a deleted, not yet purged child is `404` for everyone; the withdrawal routes above are the only exceptions. A **suspended adult** is refused (`403 account_suspended`), but the household and the other adults' grants are unchanged. Reference: checks `lifecycle.*`.

## 6. Observations and statistics

`POST /children/{cid}/observations` (Idem; owner or grant `record`)
```json
{ "competencyId": "TK-PS-MTH-QTY-03", "observedOn": "2026-10-23", "kind": "spontaneous",
  "sessionId": null, "concept": "demonstrated", "comprehension": "gist", "production": "mixed",
  "help": "independent", "evidenceScope": "home", "note": "…", "supersedesObservationId": null }
```
→ `201 { "id": "obs_…", "recordedAt": "…" }`. Errors: `422 all_not_observed`, `422 language_objective_needs_french_answer`, `422 context_limited_needs_authentic_setting`, `422 observed_on_in_future`, `422 correction_other_child`, `422 correction_other_competency`, `409 correction_target_already_superseded`. Observations are never updated; a correction is a new record with `supersedesObservationId` pointing to an observation of the same child, household and competency that is not already superseded.

`GET /children/{cid}/stats?from=2026-10-01&to=2026-10-31` → definitions C1–C14 of [INDIVIDUAL_PROGRESS_AND_STATISTICS.md](../design/INDIVIDUAL_PROGRESS_AND_STATISTICS.md):
```json
{ "childId": "chd_3MK8", "period": { "from": "2026-10-01", "to": "2026-10-31", "timeZone": "Africa/Kinshasa" },
  "learningDays": 4, "learningDates": ["2026-10-21","2026-10-22","2026-10-23","2026-10-26"],
  "sessions": { "completed": 3, "endedPartial": 0, "open": 0 },
  "activitiesDone": 12, "selfReportedMinutes": { "sum": 75, "sessionsWithTime": 2 },
  "competencies": { "introduced": 10, "revisited": 1, "practised": 10 },
  "months": [ { "month": "2026-10", "learningDays": 4, "activitiesDone": 12, "sessionsCompleted": 3, "sessionsIncomplete": 0, "partial": true } ],
  "observations": { "effective": 3, "records": 4, "superseded": 1 },
  "observationSummary": { "concept": [ { "competencyId": "TK-PS-MTH-QTY-03", "value": "developing", "on": "2026-10-24", "observationId": "obs_M4", "effectiveCount": 1 } ] } }
```
Summaries (`observationSummary`, C10–C13) use **effective** observations as of `to`; `GET /children/{cid}/observations` returns the complete immutable history with `supersedes` / `supersededBy` links (C14).
`selfReportedMinutes.sum` is `null` when nothing was declared. No percentage or score fields exist.

Published curriculum (family read): `GET /calendar?level=PS&month=2026-10` (date facets), `GET /lessons/{level}/{date}` (published accepted revision only; otherwise `404 lesson_not_available`).

## 7. Superadmin endpoints

All require the `superadmin` role and MFA in session. "Step-up" = recent re-auth. Every state change requires `reason` (1–300 characters) and is audited.

| Method / path | Request → response | Errors |
|---|---|---|
| `GET /admin/dashboard` | → `{ "asOf": "2026-10-26", "operational": { "parentAccounts": 125, … }, "learning": { "release": "rel-2026-S43-v1", "week": "2026-S43", "cells": [ { "level": "PS", "learningDays": 166, "suppressed": false }, … ] } }` | `403 mfa_required` |
| `GET /admin/users?q=&status=&role=&sort=created_desc&page=1&pageSize=20` | → `{ "total": 128, "items": [ { "id", "email", "createdAt": "2026-10-18", "status", "emailVerified", "mfaEnrolled", "globalRoles", "householdCount", "accessibleChildProfiles", "lastActiveDate" } ] }` | `422 page_size` |
| `GET /admin/users/{uid}` | → the same fields + `sessionCount`, `pendingRequests`, `version`, `events[]` (pseudonymous). **No** child names, hashes, secrets or tokens | `404` |
| `POST /admin/users/{uid}/suspend` (step-up) | `{ "reason": "…", "expectedVersion": 1 }` → `200 { "status": "suspended", "sessionsRevoked": 2, "version": 2 }` | `409 self_suspension_forbidden`, `409 last_superadmin`, `409 version_conflict` |
| `POST /admin/users/{uid}/reactivate` (step-up) | `{ "reason", "expectedVersion" }` → `200` | `409` |
| `POST /admin/users/{uid}/sessions/revoke` (step-up) | `{ "reason" }` → `200 { "sessionsRevoked": 3 }` | — |
| `POST /admin/users/{uid}/verification-email` | `{ "reason" }` → `202` | `409 already_verified` |
| `POST /admin/users/{uid}/password-reset-email` (step-up) | `{ "reason" }` → `202` (the link goes to the user only) | — |
| `POST /admin/users/{uid}/exports` (step-up) | `{ "reason" }` → `202` (sent to the holder) | `409 no_request` |
| `POST /admin/users/{uid}/deletion/execute` (step-up) | `{ "reason", "expectedVersion" }` → `202` | `409 withdrawal_period_running` (`availableOn`), `409 last_superadmin` |
| `POST /admin/users/{uid}/roles` (step-up) | `{ "role": "pedagogical_admin", "action": "grant" \| "revoke", "reason", "expectedVersion" }` → `200` | `403 provisioning_only` (role `superadmin`/`editorial_owner` grant), `409 self_demotion_forbidden`, `409 last_superadmin`, `409 version_conflict` |
| `GET /admin/households?q=&status=&page=` | → `{ "items": [ { "id": "hh_A7Q2", "owner": { "id": "usr_A01", "email": "…" }, "createdAt", "adultCount", "childProfiles": { "active": 3, "archived": 1 }, "status" } ] }` | — |
| `GET /admin/households/{hid}` | → the same + `events[]`. **No** child names, levels, sessions or observations | `404` |
| `GET /admin/analytics/{definition}?release=rel-2026-S43-v1&grain=week&range=w8&level=GS&cohort=2026-10` | → `{ "definition": "learning_days", "release": "rel-2026-S43-v1", "cutoff": "2026-10-25T22:59:59Z", "k": 10, "cells": [ { "period": "2026-S41", "level": "GS", "value": null, "suppressed": true }, { "period": "2026-S43", "level": "GS", "value": 63, "suppressed": false } ] }`: cells of ONE frozen release whose gate passed; a range only slices it; **no `reason`** is returned. `grain=month` ignores `cohort` and `range` (the response says `"filtersApplied": ["level"]`) | `422 filter_not_allowed` (any non-catalogue filter), `404 release_not_found` |
| `POST /admin/analytics/exports` (step-up with second factor) | `{ "release": "rel-2026-S43-v1", "definitions": ["learning_days", "sessions_completed"], "range": "w8", "level": "GS", "cohort": "2026-10" }` → `200 text/csv`, header `version_publication,grain,periode,niveau,cohorte,indicateur,valeur,statut`: the weekly cells of the same filtered view plus the calendar-month cells for the level (cohort `toutes`), same release and masks; masked rows have an empty value and `masqué (confidentialité)`, no reason | `422 filter_not_allowed` |
| `GET /admin/audit?category=&outcome=&q=&page=` | → events (pseudonymous); the read itself is audited | — |
| `POST /admin/content/{month}/visibility` (step-up with second factor) | `{ "revision": 2, "hidden": true, "reason": "…" }` → `200 { "hidden": true }`. Emergency hide/restore of an **immutable revision that already has the editorial owner's acceptance** only; never edits, accepts or publishes, never changes the decision; audited (`content.emergency_hide` / `content.emergency_restore`) | `409 revision_not_owner_accepted`, `409 revision_not_current` |
| `GET /admin/config` / `PATCH /admin/config` (step-up) | `{ "changes": { "features.passkeys": false }, "reason", "expectedVersion": 7 }` → `200 { "version": 8 }` | `409 version_conflict` (`currentVersion`), `422 locked_setting` (MFA required, impersonation, the 10-minute re-authentication window) |

No endpoint exists to read a password or token, set a user's password, impersonate a user, grant Superadmin, or read child-level learning data.

## 8. Editorial endpoints (`/editorial`)

| Method / path | Role | Request → response | Errors |
|---|---|---|---|
| `GET /editorial/packages` | pedagogical admin, editorial owner (MFA) | months with state, revision, slots | `403 mfa_required` |
| `POST /editorial/packages/{month}/revisions` | pedagogical admin | `{ "manifest": … }` → `201 { "revision": 3, "manifestSha256": "…", "invalidatedDecisionId": "dec_…" \| null }` | `409 month_not_started` (no automatic next month) |
| `POST /editorial/packages/{month}/changes-requests` | pedagogical admin, editorial owner | `{ "revision": 2, "text": "…" }` → `201` | `422 empty_text` |
| `POST /editorial/packages/{month}/submit` | pedagogical admin | `{ "revision": 2 }` → `200 { "state": "ready_for_owner" }` | `409 gates_not_passed` |
| `POST /editorial/packages/{month}/decisions` | **editorial owner**, step-up | `{ "presentedRevision": 2, "ownerWords": "Oui, septembre est approuvé.", "decision": "accepted", "visibilityScope": "family_app" }` → `201 { "decisionId": "dec_…", "boundRevision": { "revision": 2, "manifestSha256": "…" }, "productionAuthorized": false }` | `409 revision_not_presented` (state changed since display), `403 forbidden` (any other role), `422 empty_words` |

Production deployment has **no** API: it requires a separate, fresh, explicit owner authorisation outside the application.

## 9. Error code catalogue

`unauthenticated` 401 · `sign_in_required` 401 · `session_invalid` 401 · `recent_auth_required` 401 · `invalid_credentials` 401 · `email_unverified` 403 · `account_suspended` 403 · `mfa_required` 403 · `forbidden` 403 · `provisioning_only` 403 · `invitation_wrong_account` 403 · `not_found` 404 · `invitation_invalid` 404 · `release_not_found` 404 · `day_already_bound` 409 · `version_conflict` 409 · `idempotency_key_reused` 409 · `child_archived` 409 · `last_owner` 409 · `sole_household_owner` 409 · `household_deletion_scheduled` 409 · `nothing_to_withdraw` 409 · `activity_slot_conflict` 409 · `transfer_pending` 409 · `transfer_not_pending` 409 · `last_superadmin` 409 · `self_demotion_forbidden` 409 · `self_suspension_forbidden` 409 · `staff_mfa_mandatory` 409 · `withdrawal_period_running` 409 · `staff_role_held` 409 · `revision_not_owner_accepted` 409 · `lesson_not_available` 409 · `revision_not_presented` 409 · `already_member` 409 · `invitation_grants_stale` 409 · `correction_target_already_superseded` 409 · `invitation_used` 410 · `invitation_expired` 410 · `invitation_revoked` 410 · `export_expired` 410 · `transfer_expired` 410 · `withdrawal_grant_invalid` 401 · `unknown_field` 422 · `second_factor_required` 422 · `password_too_short` / `password_too_long` / `password_blocklisted` 422 · validation codes 422 · `rate_limited` 429.
