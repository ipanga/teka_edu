# RBAC and permission matrix (Phase 2B proposal)

> Proposal for Codex review and owner acceptance. The executable reference is `M.can()` in `prototypes/phase2b/shared/model.js`. It is checked by `tools/design2b/model_check.mjs`, a design-consistency check that is **not** a backend security test. Production implements the same rules server-side.

## 1. Roles and scopes

| Role | Scope | How obtained | Second factor |
|---|---|---|---|
| **Superadmin** | Global (platform) | Out-of-band provisioning procedure only | Mandatory, every session |
| **Pedagogical administrator** | Global (curriculum content) | Granted by a Superadmin (re-auth, reason, audit) | Mandatory |
| **Editorial owner** (capability) | Global (final acceptance of monthly packages) | Provisioning procedure; held by the project owner | Mandatory, plus fresh re-auth for the decision |
| **Household owner** | One household (tenant); **exactly one active owner per household** | Creating a household, or an accepted ownership transfer (production proposal, not prototyped: [ADMIN_API_CONTRACTS.md §4](ADMIN_API_CONTRACTS.md#4-households-members-invitations)) | Optional |
| **Household caregiver** | One household, **only explicitly granted children** (read or read + record; default none) | Accepting an invitation bound to their verified e-mail | Optional |

Global roles live in `staff_role_grant`; household roles live in `household_membership` + `child_grant`. One adult can hold several roles, and each action is evaluated **in its own scope**. Owning household A gives nothing in B; being a Superadmin gives no household membership; being the editorial owner gives no family data.

## 2. Decision order (every request; deny by default)

1. Authenticated adult with a valid session → else `401 unauthenticated` / `session_invalid`.
2. Account `active` → else `403 account_suspended` / `account_deletion_requested`. The only route open to a `deletion_requested` holder is the restricted withdrawal challenge, which issues a purpose-bound withdrawal grant that this gate never accepts as a session ([DATABASE_CONCEPTUAL_MODEL.md §8a](DATABASE_CONCEPTUAL_MODEL.md#8a-withdrawing-an-account-deletion-after-sessions-are-revoked-production-proposal-not-prototyped)).
3. E-mail verified → else `403 email_unverified`.
4. Global actions: the required staff role → `403 forbidden`; second factor in this session → `403 mfa_required`; recent re-auth for sensitive actions (0 ≤ age ≤ 10 min) → `401 recent_auth_required`; guards (self-demotion, self-suspension, last **qualified** Superadmin, emergency visibility only on an owner-accepted revision) → `409`.
   *Recent re-auth assurance is inferred from the actor:* if the adult holds **any** global staff role, a proof counts only if it included the second factor, on every route (account routes included). Callers cannot pass a weaker requirement.
   *Qualified Superadmin* = role held, account active, e-mail verified **and** second factor enrolled, each as an explicit true value (a record missing any of them is not qualified).
5. Household actions: the resource's **own** household from the database (the client hint is ignored) → an active membership → the role permits it → for caregivers, an unrevoked grant on that child with the needed permission. A child that is unknown, deleted, in another household or not granted always answers **`404 not_found`**. **Household lifecycle:** if the household is `deletion_scheduled`, caregivers get `404` and the owner `409 household_deletion_scheduled` (no data) on every normal action; only `household:deletion_cancel` (owner, re-auth) and, for a deleted child, `child:deletion_cancel` (owner only) are exceptions. Suspension is an adult state and changes nothing for the household's other adults (no existence leak). If the request path also names a household and it is not the child's household, the answer is the same `404`. A permitted adult lacking the right role or permission gets `403 forbidden`. The UI then **aligns** its displayed household, breadcrumb and child selector with the authorised resource's household (clearing transient in-memory state); a denied resource changes nothing on screen.
6. State guards: archived child → record/update `409 child_archived`; stale version → `409 version_conflict`; day already bound → `409 day_already_bound`; activity slot already recorded with another date or source → `409 activity_slot_conflict` (same date and source → replay).
7. Unknown action → deny (`unknown_action`).

## 3. Household resources

R = read · C = create · U = update · D = delete (privacy deletion) · X = export · A = administer (members, grants, invitations). "—" = denied.

| Resource / action | Household owner | Caregiver (grant `record`) | Caregiver (grant `read`) | Caregiver (no grant) | Superadmin | Pedagogical admin | Editorial owner |
|---|---|---|---|---|---|---|---|
| Household (name, dates) | R U | R | R | R | — (counts only via admin) | — | — |
| Household deletion | D (re-auth); withdraw during 7 days (`household:deletion_cancel`, re-auth) | — | — | — | — (process holder requests only) | — | — |
| Ownership transfer (proposal, not prototyped) | propose / cancel (re-auth) to an active, verified caregiver of this household | accept / decline **only if they are the named recipient** (own re-auth) | same | same | — | — | — |
| Members, grants, invitations | R C U D A | R (members) / leave self | R / leave self | R / leave self | — | — | — |
| Child profile (name, start, step) | R C U | R | R | — (404) | — | — | — |
| Enrollment change | C U | — | — | — | — | — | — |
| Archive / restore | U | — | — | — | — | — | — |
| Child privacy deletion | D (re-auth, typed); withdraw during 7 days (`child:deletion_cancel`, owner only) | — (404) | — (404) | — (404) | — | — | — |
| Child export | X (re-auth) | — | — | — | — | — | — |
| Learning sessions & events | R C (start, record, pause, resume, close) | R C | R | — (404) | — | — | — |
| Observations | R C (immutable; corrections are new records) | R C | R | — (404) | — | — | — |
| Child statistics | R | R | R | — (404) | — | — | — |

## 4. Account (self)

| Action | Any adult (self) | Notes |
|---|---|---|
| Read own profile, sessions, devices | R | Own sessions only |
| Change password, e-mail (`account:password_change`, `account:email_change`) | U (re-auth) | Other sessions closed by default; e-mail change verified at the new address. Staff: re-auth must include the second factor |
| Enable second factor, regenerate recovery codes (`account:mfa_enroll`, `account:recovery_codes`) | C (re-auth, code verified before enabling) | Staff: re-auth with second factor. Regeneration keeps the factor (old codes revoked, audited), so it is **allowed** for staff, unlike disable/reset |
| Disable or reset second factor (`account:mfa_disable`) | D (re-auth) | **Refused for staff** while they hold a role (`409 staff_mfa_mandatory`), whatever the route (Teka or native library); a lost staff factor goes through the controlled recovery procedure (*since 2026-11-08: the A2 replacement row below; still never a disable / reset*) |
| Replace a lost second factor with an A2 recovery code (`/api/v1/mfa/recovery` → `recovery` challenge → new factor) — **owner-approved A2 amendment, 2026-11-08** | Self (current password + one unused A2 code; new TOTP first code verified before activation; then a fresh password + new-TOTP sign-in) | **Allowed for staff (any global role) and non-staff adults with a factor.** The factor stays verified (no qualification gap). The recovery step grants **no session and no role, family, admin or editorial access**. A successful replacement rotates the code bank and revokes every session, step-up and pending proof. Privileged actions then need a fresh `password_totp` step-up. A staff account whose bank is not A2 (a **legacy** or unknown bank) is refused with 409 after the password, route-limit and challenge checks, but before any recovery-code comparison (no code burnt, no failure counted). No other administrator or operator takes part. The factor and every code lost: **no recovery** (disabled by owner decision; no operator, e-mail, password-only or database bypass). Status: source `1406527`, local Root QA PASS, exact-head CI PASS (Root-verified), canonical app refreshed; owner acceptance pending ([AUTHENTICATION_SECURITY.md §5a](AUTHENTICATION_SECURITY.md#5a-staff-mfa-recovery--owner-approved-a2-amendment-2026-11-08)) |
| Revoke sessions | D | — |
| Export own data (`account:export`) | X (re-auth) | Includes data of households the adult **owns**. Staff: re-auth with second factor |
| Delete own account (`account:self_delete`) | D (re-auth, typed, 7-day grace, cancellable) | **Refused first for any global staff role** (`409 staff_role_held`, before credentials; another administrator removes the role under the staff guard), then refused while the adult is the (single) active owner of a household whose deletion is not scheduled (`409 sole_household_owner`: transfer ownership or schedule the household's deletion first). After scheduling, withdrawal uses the restricted challenge route, not a normal session. Native library self-delete is disabled or gated by the same rule |
| Preview an invitation (`invitation:preview`) | Signed-in, active adult whose e-mail is **verified and equal** to the invited address, holding a pending, unexpired, purpose-bound token | Minimal grant preview only (preferred names + permission + expiry); no household label, no ids, no learning records. Everyone else (not signed in, unverified, other account, expired, revoked, used) sees a generic page |
| Accept an invitation (`invitation:accept`) | Same checks, re-run in the transaction | Atomically creates one caregiver membership with exactly the invited grants; same-adult replay returns the same membership; learning records only after commit |

## 5. Platform and curriculum resources

| Resource / action | Superadmin | Pedagogical admin | Editorial owner | Parents / caregivers |
|---|---|---|---|---|
| Adult accounts list/detail (operational metadata, counts) | R | — | — | — |
| Suspend / reactivate / revoke sessions | U (re-auth, reason, audit; not self; not last qualified Superadmin) | — | — | — |
| Send verification / reset link | U (re-auth for reset) | — | — | — |
| Set a user's password, impersonate | **— (never)** | — | — | — |
| Process export / deletion requests | U (re-auth; after withdrawal period) | — | — | — |
| Grant / revoke pedagogical role | A (re-auth, reason) | — | — | — |
| Revoke another Superadmin role | A (guards) | — | — | — |
| Grant Superadmin / editorial owner | **— (out-of-band provisioning only)** | — | — | — |
| Households overview (ids, owner, counts, status) | R | — | — | — |
| Cross-household child data | **— (not in MVP; consent-based design only)** | — | — | own household only |
| Aggregate analytics (suppressed cells) | R | — | — | — |
| Aggregate CSV | X (re-auth, audited) | — | — | — |
| Audit log | R (reads audited) | — | — | — |
| Platform configuration | R U (re-auth, reason, version) | — | — | — |
| Emergency hide / restore of an **already accepted** revision (`admin:content_visibility`, resource must carry the editorial owner's acceptance, else `409 revision_not_owner_accepted`) | U (re-auth with second factor, reason, audit) | — | — | — |
| Curriculum drafts, revisions, corrections | — | R C U | R (request changes) | — |
| Submit to owner | — | U | — | — |
| **Record final acceptance** (owner words, visibility) | — | — | **Approve** (fresh re-auth) | — |
| Publish locally | System, as part of the accepted decision's visibility scope | — | — | — |
| Production deployment | **Separate fresh explicit authorisation by the owner, outside the app** | — | — | — |
| Published lessons and programme | R | R | R | R (published only) |

## 6. Rules that are easy to get wrong

- **"Owner" means two different things.** *Household owner* manages a family. *Editorial owner* accepts curriculum. Neither role implies the other.
- Organisation-style roles (owner/admin/member) do **not** express per-child grants. Household authorisation is a Teka domain rule (see the evaluation in [AUTHENTICATION_SECURITY.md](AUTHENTICATION_SECURITY.md#4-plugin-evaluation)).
- The active-household value in the UI is a **display context**, never a permission.
- Admin navigation hidden in the UI protects nothing. Every `/admin` page and `/api/v1/admin/*` call is checked.
- Superadmin aggregate access never includes per-child, per-household or per-day learning data.
- Removing the last qualified Superadmin is impossible on **every** path (demote, suspend, delete, e-mail unverification, MFA disable/reset, native library hooks), all serialized by **one shared** `staff_guard` row lock and a re-count after acquiring it ([DATABASE_CONCEPTUAL_MODEL.md](DATABASE_CONCEPTUAL_MODEL.md#7-transactions-examples)).

## 7. Reference-model evidence (self-check, not backend proof)

`node tools/design2b/model_check.mjs` → `docs/design/evidence/phase2b/self/model-check.json` (**75 checks**, all passing on the frozen final candidate `7c979e81…`): cross-household isolation with same-level children, forged household hint, **mismatched parent paths**, caregiver allow-list, read-only grant, revocation, archived profile, account state gates, staff self-deletion for every staff role, **actor-inferred staff step-up assurance**, Superadmin MFA/recent-auth/self/last-qualified guards on all removal paths, future-dated proofs rejected, emergency content visibility **only for owner-accepted revisions**, editorial MFA and capability separation, **invitations** (generic before the verified invitee, minimal preview, atomic exact grant, replay, refused states), statistics including late (out-of-order) recording, **observation corrections** (effective vs history, no resurrection), the day binding on **every dated write**, idempotency, the **joint aggregate release** with its exact-subtraction gate (including Codex's 3-month opposite-side and cohort counterexamples) and CSV filters and hygiene. Codex independently ran its own adversarial reference-model probe: 18/22 on the early build (`codex-model-initial.json`), 22/22 on an intermediate build (`codex-model-intermediate.json`); Claude re-ran Codex's current 32-check script against the corrections-02 model (32/32 after fixing the default-deny "qualified Superadmin" finding it raised; scratch output, not a Codex receipt). **Codex's final independent verdict is pending.**
