# Multi-tenant data isolation and privacy (Phase 2B proposal)

> Proposal for Codex review and owner acceptance. Model: [DATABASE_CONCEPTUAL_MODEL.md](DATABASE_CONCEPTUAL_MODEL.md). Permissions: [RBAC_AND_PERMISSION_MATRIX.md](RBAC_AND_PERMISSION_MATRIX.md). The reference-model checks are consistency checks of the proposal, **not** evidence of real isolation: no backend exists.

## 1. Invariants

1. **Household isolation:** a child-specific record is readable or writable only by an adult with an active membership in **that child's** household and the required permission. For a caregiver, that means an unrevoked grant on that child.
2. **Server-derived scope:** household and child ids from the client (URL, body, "active household" UI state) are hints. The server loads the child, takes **its** `household_id`, and checks membership and grant from current rows. A path naming a household that is not the child's household is `404`, like an unknown child. After authorisation the UI aligns its displayed household, breadcrumb and child selector with the resource's household and clears transient in-memory state; a denied resource changes nothing on screen.
3. **Indistinguishable denial:** unknown, deleted, other-household and non-granted children all return the same `404 not_found`.
4. **Child identity ≠ level:** queries select by `child_id`. A query or cache key built from (household, level) or (level, date) to reach a child's records is a defect.
5. **Global admin ≠ family access:** staff roles carry no household membership. Aggregates are produced server-side, suppressed, and never per child.
6. **Separation of personal and aggregate data:** the analytics API reads only `aggregate_cell`; raw household rows never leave the server through admin endpoints.

## 2. Enforcement layers

| Layer | Mechanism |
|---|---|
| Route | Every `/app`, `/admin`, `/pedagogie` page and `/api/v1/*` handler resolves the actor; no static or cached private pages |
| Service | `can(actor, action, resource)` before every read/write; deny by default |
| Data access | Repository functions take the **authorised** `household_id` and `child_id` and always filter on both |
| Database constraints | Composite keys that include the household on every parent row and **triple** foreign keys on every child row: `(child_id, household_id)`, `(membership_id, household_id)`, `(enrollment_id, child_id, household_id)`, `(session_id, child_id, household_id)`, `(invitation_id, household_id)`, event → `(child_id, actual_local_date, session_id)` binding, observation correction → `(id, child_id, household_id, competency_id)`. Only the constraints listed in [DATABASE_CONCEPTUAL_MODEL.md](DATABASE_CONCEPTUAL_MODEL.md#3-household-zone-tenant-keys-and-composite-constraints) are claimed as database invariants |
| RLS (defence in depth) | Policies on household-zone tables using a transaction-local context; runtime role without ownership or BYPASSRLS ([DATABASE_CONCEPTUAL_MODEL.md](DATABASE_CONCEPTUAL_MODEL.md#9-row-level-security-defence-in-depth-not-the-primary-control)) |
| Caching | `Cache-Control: no-store` on authenticated/admin responses; private data never in shared caches, framework "use cache" stores or service workers (see the Next advisory index noted by Codex: use-cache data-leak issues) |
| Client | In-memory state and live announcements cleared on logout, actor change and household switch; no personal data in `localStorage`/IndexedDB; no offline write queue initially |

## 3. Negative security tests planned for Phase 3

| # | Scenario | Expected |
|---|---|---|
| N1 | Owner B requests Mila's progress, sessions, observations, export (Mila is PS like B's child) | 404 each; no timing or size difference beyond noise |
| N2 | Owner B posts a session with `child_id` = Mila and `household_id` = B | 404; no row written |
| N3 | Caregiver A (grant on Noé only) reads or records for Mila or Imani | 404 |
| N4 | Caregiver with a `read` grant posts an activity event | 403 |
| N5 | Grant revoked, then the same session cookie retries | 404 at the next request |
| N6 | Two same-level siblings: start a session for Mila, then for Noé, same day | Both succeed; separate bindings |
| N7 | Second session for Mila, same actual day, from two devices concurrently | Exactly one 201; the other 409 `day_already_bound` |
| N8 | Same idempotency key replayed with the same and a different payload | Replay returns the stored response; different payload 409 |
| N9 | Superadmin without a membership requests any child endpoint | 404 |
| N10 | Pedagogical admin requests `/api/v1/admin/users` or child endpoints | 403 / 404 |
| N11 | Suspended adult with a still-valid cookie | 403 `account_suspended`; sessions removed |
| N12 | RLS: run a repository query with the wrong `app.user_id` context, and on a reused pooled connection after rollback | 0 rows; no leaked context |
| N13 | Archived child: record attempt | 409 `child_archived` |
| N14 | Invitation link opened signed out, with an unverified address, as another account, expired, revoked, used by another adult, **or with a forged state parameter** | Generic page; no child name, id, household label or grant; acceptance refused and nothing written. The verified intended adult gets only the minimal preview; acceptance creates exactly the invited grants; a same-adult replay returns the same membership |
| N17 | Cross-grain differencing from **both sides** (month containing a small week ∩ month atom, and neighbouring month + boundary week), including a 3-month case where two other month cells are already hidden; cohort straddling week minus the all-household slice | Both months touching the boundary week withheld; the boundary week withheld in every cohort table; the release audit finds no exact subtraction; otherwise the release is blocked |
| N18 | Staff self-deletion, 2FA disable or a password-only step-up through `/api/v1/account/*` **or any native library route called directly** | `409 staff_role_held` / `409 staff_mfa_mandatory` / `401 recent_auth_required` |
| N19 | Displayed household C, then a request for a child of household A the adult may read; then a child the adult may not read | First: authorised against A; UI shows A, the child selector and the child; nothing written under C. Second: 404, nothing about A shown, displayed household unchanged |
| N20 | Two concurrent requests removing the last two qualified Superadmins through different paths (suspend one, revoke the other's role) | Exactly one succeeds; the other 409 `last_superadmin` (shared `staff_guard` lock) |
| N21 | Activity, backfill or completion with an `actualDate` already bound to another session of the same child | 409 `day_already_bound`; no event written |
| N22 | Repeated releases / a late correction to a closed week | Closed cells frozen; a changed cell published only if the union gate over all versions passes |
| N15 | Aggregate endpoint with a filter producing a < 10-household cell, and "all minus cohort" differencing | Cells `suppressed: true`, value null; differencing impossible |
| N16 | Admin CSV and audit log scanned for e-mail-in-learning rows, child names, notes, tokens | None present |

## 4. Aggregates

Owner-required platform statistics come from approved definitions (`aggregate_definition`) executed by a scheduled job. The job builds one **frozen, versioned release** (cutoff, id) and writes **already-suppressed** cells: k ≥ 10 distinct households, the cohort partition relation, cross-grain withholding of both months around an unsafe boundary week, and an exact-subtraction audit that blocks the release if any sensitive cell or atom stays derivable ([SUPERADMIN_DASHBOARD_AND_ANALYTICS.md](../design/SUPERADMIN_DASHBOARD_AND_ANALYTICS.md#5-disclosure-control-for-one-release-proposal)). Later versions pass a joint/delta gate over all published versions. The threshold and audit are a proposed design policy, not a legal certification or anonymisation guarantee.

## 5. Privacy and child-data requirements (production prerequisites)

The following must be confirmed by a qualified review **before production**. They are prerequisites, not compliance claims:
- DRC *Code du numérique* (ordonnance-loi of March 2023; text located by Codex, number to be quoted from the official text in the legal review): declaration/authorisation categories (Arts. 186–187); lawful, transparent, minimised, secure, limited-retention processing (Arts. 192–194); consent for persons lacking capacity refers to common law, so no age is invented here (Art. 193); domestic-hosting rule with controlled transfers and prior authority permission (Art. 201) and its exceptions (Art. 202). **The OVHcloud hosting location must not be presumed permitted.**
- The regulator's current workflow (the ARPTC CADRAN portal advertises personal-data declaration, sensitive-data authorisation and foreign-transfer procedures): competent authority, controller identity, hosting location, legal basis, guardian authority, subprocessors (e-mail provider, Cloudflare) and any other applicable jurisdiction.
- Final privacy notice and terms (the prototype shows **drafts** only).

## 6. Deletion, export, retention and backups (proposals)

| Item | Proposal |
|---|---|
| Account deletion | Holder-initiated, re-auth, typed, 7-day withdrawal period, then deletion. Refused while the adult is the (single) owner of a household whose deletion is not scheduled (transfer ownership or schedule the household's deletion first), and for any staff role. Sessions are revoked at once; withdrawal uses a restricted, holder-authenticated route that opens no data ([DATABASE_CONCEPTUAL_MODEL.md §8a](DATABASE_CONCEPTUAL_MODEL.md#8a-withdrawing-an-account-deletion-after-sessions-are-revoked-production-proposal-not-prototyped); production proposal, not prototyped) |
| Child / household deletion | Owner, re-auth, typed; **hidden at once**: every normal read and write refuses a deleted child (404) or a deletion-scheduled household (caregivers 404, owner 409, no data), and both leave the live statistics population; the owner alone may withdraw during 7 days (explicit withdrawal routes, the only exceptions); then purged |
| Suspension | An adult state: never deletes; the household, its histories and the other adults' grants stay unchanged and usable |
| Export | JSON of the account, owned households, their children's profiles, enrollments, sessions, events and observations; prepared in the background; expiring link (7 days) to the verified address; never includes secrets; data from households the adult does not own is excluded |
| Audit log | 12 months; pseudonymous ids only; IP prefixes 30 days |
| Sessions | Removed on expiry, revocation or account deletion |
| Published aggregates | Frozen release cells (k ≥ 10) are not recomputed after a deletion; retaining them is distinct from raw-data erasure and **requires legal review** |
| Backups | Encrypted, retained ≤ 35 days. A deletion ledger is re-applied after any restore. A restore rehearsal is part of the production phase |
| Idempotency records | 24 h |

These durations are proposals for owner and legal review, not statutory deadlines.

## 7. Static-prototype boundary (Phase 2B)

The prototypes use one namespaced `sessionStorage` key with fictional data, read no other key, make no network call and register no service worker. Self-QA verifies this (`flow.storage_single_namespaced_key`, `flow.no_external_requests`, `flow.pwa_states_no_sw`). The prototype's "server answers" are reference-model simulations.
