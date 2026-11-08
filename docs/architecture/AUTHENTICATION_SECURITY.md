# Authentication security (Phase 2B proposal)

> Proposal for Codex review and owner acceptance. Candidate: Better Auth **1.7.13** (stable; 1.8.0-beta.2 is a prerelease and excluded) with the separately packaged Drizzle adapter (provider `pg`). **Not installed and not integration-tested.** Only library options cited by Codex's primary-source research (`codex-research-final.json`) are named below. Anything else is described by behaviour, to be mapped to the pinned version's documented options in Phase 3. UX: [AUTHENTICATION_AND_ONBOARDING_UX.md](../design/AUTHENTICATION_AND_ONBOARDING_UX.md).

## 1. Principles

1. **No custom password or session cryptography.** Hashing, session tokens, verification/reset tokens and TOTP come from the maintained library.
2. **The library authenticates; Teka authorises.** Roles, memberships, child grants, MFA requirements, recent-auth, audit and privacy rules are Teka domain logic, checked on every request ([RBAC_AND_PERMISSION_MATRIX.md](RBAC_AND_PERMISSION_MATRIX.md)).
3. **Minimal library surface.** Enable only what is needed: e-mail + password, e-mail verification, password reset, sessions, TOTP 2FA. Any native endpoint that could bypass domain policy is disabled or gated (for example a native user-deletion endpoint, which must not skip household-ownership rules). Teka provides its own `/api/v1/account/*` endpoints for those operations.
4. **Fail closed.** Unknown actors, actions or states are denied.

## 2. Mounting and transport

- Native routes are mounted under **`basePath: /api/v1/auth`**, which Codex confirmed as supported. A Next route handler is at `app/api/v1/auth/[...all]`, with the matching client `basePath`. Set an explicit `baseURL` without an overriding path, and exact `trustedOrigins` (production origin only; local dev origin in development). Keep the library's CSRF/origin checks enabled.
- Exact native route names are taken from the pinned version's reference in Phase 3 and are **not enumerated here** to avoid inventing them. Domain endpoints live under `/api/v1/*` ([ADMIN_API_CONTRACTS.md](ADMIN_API_CONTRACTS.md)).
- Browser: session cookie only. HttpOnly, Secure, SameSite=Lax, host-only, no `Domain` attribute, so `tootiye.com` siblings never receive it. No tokens in `localStorage`.
- Domain REST for browsers: same-origin only (no CORS), JSON content type, an `Origin`/`Sec-Fetch-Site` check on state-changing requests (in addition to SameSite), and `Cache-Control: no-store`.
- Future native (Flutter) transport is evaluated in a later phase (e.g. a token-based mechanism maintained by the library). It must use separate credentials and must **never** relax cookie/CSRF protections for browsers ([API_FIRST_AND_PWA_STRATEGY.md](API_FIRST_AND_PWA_STRATEGY.md#2-future-flutter-clients)).

## 3. Sessions

| Topic | Proposal |
|---|---|
| Storage | Database sessions; opaque cookie. **Disable the optional `cookieCache`** so a revoked or suspended session cannot survive a cache lifetime (Codex research) |
| Every request | Re-read actor status, verification, staff roles, membership and grants. A suspended account fails even with a live session row, and suspension also deletes its sessions |
| Parent lifetime | 14 days, extended on use (sliding window; exact library options in Phase 3); "sign out everywhere" available |
| Staff lifetime | 8 h absolute, 30 min idle, enforced by Teka middleware if the library cannot vary this by role |
| Revocation | Delete session rows (self-service per device or all others; admin "revoke all"; password change/reset; suspension). Effective at the next request because the cookie cache is off |
| Recent authentication | Teka `auth_step_up` proof, valid only if 0 ≤ now − verified_at ≤ 10 min (a **fixed** proposed window: the admin configuration shows it locked, it is not a saved setting). Required for: password/e-mail change, 2FA changes, recovery codes, export, account/child/household deletion, all sensitive admin actions, editorial final decision. **Assurance is inferred from the current server actor, never from the caller:** for an account holding any global staff role, a proof counts only if its `method` included the second factor (`password+totp`, later a user-verifying passkey); a password-only proof is refused for that account on every route, including family/account routes. No request parameter or route (for example an `admin=false` option or a `/app/compte` URL) can lower it. Reference: `M.isRecent` / `account:*` actions, check `account.staff_stepup_requires_mfa` |
| Device list | Coarse user-agent label, last-active date, approximate place; never the token |

## 4. Plugin evaluation

| Plugin | Decision | Rationale |
|---|---|---|
| **Admin** | **Exclude from the MVP** | Its defaults are broad: user creation, role setting, password setting, impersonation, removal; `adminUserIds` and default `adminAc` grant wide powers. Its native endpoints could be called directly and **bypass Teka's MFA, recent-auth, reason, audit, last-qualified-Superadmin transaction lock and status policy**. Teka's admin needs are small: suspend/reactivate, revoke sessions, resend verification, trigger a reset, process export/deletion, grant one staff role. These are implemented as `/api/v1/admin/*` domain services with explicit checks. They rely on library-maintained primitives (stored sessions, verification and reset flows), with no custom crypto. *Reconsider only* with an explicit restricted custom access control that disables impersonation, password setting, e-mail override, user deletion and self-promotion, **and** with every plugin endpoint either disabled or wrapped by the same domain checks. That integration needs its own security tests |
| **Organization** | **Exclude** | Its generic owner/admin/member roles do not express **per-child grants**. Invitation e-mail verification is only conditional by default. The active-organization value is a UI hint, not authorisation. Teka needs verified-e-mail-bound, single-use, atomic invitations with child grants and an "≥ 1 owner" invariant. These are domain tables (`household_*`, `child_grant`) |
| **Two-factor (TOTP + backup codes)** | **Adopt** | Mandatory for every staff role and optional for parents. Enrolment must **verify a code before enabling** (do not use `skipVerificationOnEnable`). The plugin's default challenge covers credential sign-in. Because only e-mail + password is enabled, there is no passwordless path that skips the challenge. If another sign-in method is added later, Teka must enforce staff assurance on **every** method, including enrolment, disabling, reset and recovery routes. TOTP is **not** phishing-resistant |
| **Passkey** (SimpleWebAuthn-based) | **Candidate for staff, after Phase 3 tests** | Preferred phishing-resistant factor. `authenticatorSelection.userVerification` defaults to *preferred*; staff need *required*, verified server-side from the ceremony result before granting staff access. Never infer MFA from a stored passkey alone. Parents may use it later |
| Social sign-in (Google, Apple) | Not now | Optional future enhancement |
| Magic links | Not now | Not needed. Advisory GHSA-965c-763c-88jm affected OAuth database-state + Magic Link configurations before 1.7.7 (1.7.13 is beyond it). Teka uses distinct-purpose, expiring, single-use tokens and redacts URLs and codes from logs |

## 5. Multi-factor authentication

- Staff (Superadmin, pedagogical admin, editorial owner): a second factor is required for every session, and admin pages render no data before the step-up (`403 mfa_required`). Staff cannot disable or reset the factor while holding a role (`409 staff_mfa_mandatory`); they may regenerate recovery codes after a fresh proof with the second factor. Recovery codes are shown once.
- **Enrolment and session assurance are different facts.** Enrolment belongs to the adult (`auth_two_factor` row, verified); assurance belongs to the session (second factor used at sign-in) and to each step-up proof (method). The account page shows both; a staff account shows « Activée » and its disable action is refused while a role is held.
- Prefer verified user-verifying passkeys for staff once integrated; TOTP remains the fallback. The UI must not call TOTP "phishing-resistant".
- Lost factor (staff): another Superadmin cannot set a factor or password. The procedure is an identity check by the project owner, a session revoke, and re-enrolment through the provisioning procedure, all audited. *(Superseded for a staff member holding an A2 recovery code by §5a, owner amendment of 2026-11-08. The first sentence still holds. The rest is kept as the original Phase 2B text; that identity-check procedure was never available for a genuine account.)*

### 5a. Staff MFA recovery — owner-approved A2 amendment (2026-11-08)

**Status, level by level:**

| Level | Status |
|---|---|
| Owner policy | **APPROVED** (2026-11-08) |
| Source | Implemented in commit `1406527` |
| Local QA | **PASS** (Codex Root) |
| Exact-head CI | **PASS** (Codex Root verified run 42503725501, all 26 steps, on exact `14065276…`) |
| Canonical local app | **Refreshed, app only** (2026-11-08); Root's read-only post-refresh review **PASS** |
| Owner acceptance of the implementation | **Pending** |
| R54 / Stage 4.0 | R54 technically mitigated for the defined cases, not fully resolved; Stage 4.0 **NOT READY** (human gates open) |

Full record: [staff MFA recovery architecture](../phase4/RECOVERY_ARCHITECTURE_PROPOSAL.md) §0.

**Permitted**
- A staff member (any global role) or a non-staff adult with a factor may replace a lost TOTP with **the current
  password + one unused A2 recovery code → a restricted `recovery` challenge → a new TOTP whose first code is verified
  before activation → fresh password + new-TOTP sign-in**.
- After that, a fresh `password_totp` step-up is required for privileged actions.
- A valid password + an unused A2 code always opens `recovery`, whatever operator authorisation exists.

**Codes**
- 10 distinct codes of 25 uniform `[a-z0-9]` symbols, 129.248125 bits each, from the pinned library CSPRNG.
- Case-insensitive input; shown once.
- Stored only as SHA-256 digests bound to domain, version and account UUID (bank `teka-rc2$` + 0..10 digests). No
  plaintext, no reversible encryption.
- Single use: atomic compare-and-swap consumption, timing-safe comparison, replay and concurrency refused.
- Budgets: 5 attempts per challenge; 10 account failures → 15-minute MFA lock; route limit 10 per 5 minutes.

**Effects of a successful replacement**
- Factor re-keyed with `verified` kept true (no qualification gap).
- New A2 bank; epoch bump; every session deleted (step-ups by cascade); pending factors, permits and challenges deleted.
- Audit and a token-free notice.
- **Never a session from the recovery step itself.** Sessions that were independently authenticated beforehand last until
  the successful replacement.

**Not permitted**
- Staff self-recovery with a legacy code (10 case-sensitive `[A-Za-z0-9]`, about 59.54 bits, encrypted). Legacy codes
  keep working only for non-staff adults, and staff must regenerate A2 codes while a factor works. A staff bank that is
  not A2 is refused with 409 after the password step, the route limit and the challenge validation, but before any
  recovery-code comparison, with no code burnt and no failure counted. A corrupt bank tagged A2 is a counted generic
  failure.
- Disabling or resetting a staff factor (still `409 staff_mfa_mandatory`).
- Any recovery when the factor and every code are lost. That case stays **DISABLED**: no password-only, e-mail,
  database-superuser, self-attestation or re-provisioning bypass.
- The `.test` operator command for genuine accounts. It stays a fictional-fixture tool, gated server-side to
  `fictional_fixture` databases and `.test` addresses.

**Honest bounds**
- A trusted database writer can fabricate application state (R94).
- Password + an unused code stored together collapse to one secret, so keep the codes offline and separate.
- TOTP is not phishing-resistant.
- B1 (secondary TOTP) is a future direction only.

## 6. Accounts, tokens and e-mail

- Registration accepts only e-mail + password; extra fields are rejected. **Public sign-up can never set a role**: role tables are not writable from any public route.
- Password policy (proposal, aligned with UI and contracts): **15–128 characters**, because a parent account is often password-only (parent MFA is optional) and NIST SP 800-63B-4 sets 15 as the minimum when a password is the only factor; passphrases, paste and password managers welcome; no composition rules and no routine rotation (change on evidence of compromise); a **local** blocklist of common values and context words (service name, the account's e-mail local part, repeated characters) with **no third-party breach lookup**. Configure the library minimum and maximum accordingly (exact option at the pinned version). Unicode length counting and normalisation, the blocklist source and the library integration are **Phase 3 tests**. This is a design target that follows the cited requirements; it is **not** a claim of NIST conformance. Primary source: NIST SP 800-63B-4, *Authenticators* (password requirements), https://pages.nist.gov/800-63-4/sp800-63b/authenticators/ (reviewed by Codex 2026-10-25, see [`../design/evidence/phase2b/RESEARCH_SOURCES.md`](../design/evidence/phase2b/RESEARCH_SOURCES.md)).
- Step-up for staff is decided from the **current server actor**: any account holding a staff role must present its second factor, whichever screen asks. **Self-service deletion is denied while any global staff role is held** (`409 staff_role_held`): another authorised administrator first removes the role through the guarded procedure (which keeps at least one qualified Superadmin under the shared `staff_guard` lock), then the person may delete their account as a parent would.
- **Native library paths are covered, not only Teka's buttons** (Codex STAFF-ACCOUNT-01). Production contract for the pinned Better Auth version, to be mapped to its exact route names and hooks in Phase 3:
  - the library's **native self-delete** capability is disabled; if it cannot be disabled, a server-side `before` hook on it applies `account:self_delete` (409 for any staff role, ownership rule, recent proof with the actor-inferred assurance) and otherwise forwards to Teka's own `/api/v1/account/deletion` flow (7-day grace, cancellable);
  - native **2FA disable / reset** endpoints (they would remove the second factor and so the staff qualification) are gated by the same rules: 409 `staff_mfa_mandatory` while any staff role is held, actor-inferred recent proof for everyone, audit. **A lost staff factor (current contract, owner-approved A2, 2026-11-08, §5a):** the only recovery is the staff member's own A2 factor replacement. It takes the current password and one unused A2 code, opens a restricted `recovery` challenge that is **not** a session, then requires a new TOTP whose first code is verified. The factor stays verified throughout; it is never a disable / reset. **No other administrator or operator is required or involved.** The `.test` operator authorisation exists only on `fictional_fixture` databases and is never a genuine recovery path. A staff member with no usable A2 code and no other factor has **no** recovery: that path stays DISABLED (§5a). *(Original Phase 2B wording, superseded and kept only as dated design history: « a lost factor goes through the controlled recovery procedure, run by another administrator under the `staff_guard` lock ». That procedure was never built for a genuine account and is not a current or fallback path.)*
  - native **recovery-code regeneration** is different: it keeps the factor enrolled, so it is **allowed for staff** after a fresh proof that included the second factor; the old codes are revoked at once and the event is audited. This matches the active « Régénérer les codes de récupération » button of the prototype (check `flow.staff_recovery_codes_stepup`);
  - native **change e-mail / change password / set password** endpoints require the actor-inferred recent proof; an e-mail change of a staff account that would leave it unverified runs under the `staff_guard` lock (it can remove a *qualified* Superadmin);
  - **recovery** (reset link, recovery code) never grants staff assurance by itself. **Current contract (A2, §5a):** a password reset grants no MFA, and a recovery code **creates no session at all**: it only converts the `sign_in` challenge into a restricted `recovery` challenge, which gives no family, account, admin or editorial access and can only replace the factor. After the replacement the adult signs in again, fresh, with the password and the new TOTP. The admin plugin is excluded (§4), so no native admin endpoint exists. *(Original Phase 2B wording, superseded and kept only as dated design history: « a staff session opened with a recovery code must enrol a new factor before any admin data ». The built system never opens a session from a recovery code.)*;
  - integration tests call these native routes **directly** (not through the UI) and expect the same refusals.
- E-mail verification is required before any household data is created. Verification links: 24 h, single-use. Reset links: 30 min, single-use; tokens are removed from the address bar on arrival (`history.replaceState`); `Referrer-Policy: no-referrer`.
- Enumeration-safe responses for sign-up, resend and reset. Login errors are generic.
- Transactional e-mail: provider not chosen yet; credentials only in the server secret store. Templates are editable text with allow-listed variables; links are inserted server-side.
- Password change/reset closes other sessions and sends an alert e-mail; e-mail change notifies the old address.

## 7. Abuse protection

- Library rate limiting with **database storage** (no Redis). Advisory GHSA-44jh-23m7-hpcf affected DB-backed rate limiting with Drizzle/PostgreSQL in 1.6.17 to < 1.7.7 and is patched in 1.7.7; 1.7.13 is beyond it. This is not a "vulnerability-free" claim, so re-check at lock time.
- Teka domain limits: invitations per household per day, exports per account per day, admin action bursts.
- Client IP: trust forwarded headers only from the known proxy chain (Cloudflare → reverse proxy). If Cloudflare's client-IP header is used, the origin must accept traffic only from Cloudflare ranges. Otherwise use the reverse proxy's `X-Forwarded-For` from its known address.
- Temporary lockout after repeated failures, with a reset-password path; audited (`auth.rate_limit.triggered`, `auth.mfa.challenge` failures).

## 8. Privileged provisioning procedure (outline)

1. Prepared as a reviewed operator command (not a web route) and run, with the project owner's explicit authorisation, by an audited operator on the server; the command and its effect are reviewed independently afterwards. An AI reviewer (Codex or Claude) is **not** a second human and does not count as a witness. A *two-person* rule (two actual humans present) is a possible policy choice for the owner to decide; it is not assumed to be already met and is not a prerequisite introduced by this design (Codex DOC-PROVISIONING-01).
2. It creates or upgrades an account with a verified e-mail, requires 2FA enrolment at the next sign-in before any admin data is shown, and writes an audit event.
3. The editorial-owner capability uses the same procedure and is held by the project owner.
4. Removal uses the same guarded transaction as the admin UI: one shared `staff_guard` row lock taken by **every** path that can remove a qualified Superadmin (role revoke, suspension, deletion, e-mail unverification, second-factor disable/reset, native library hooks), then a re-count, so it never leaves zero qualified Superadmins.

## 9. Logging and secrets

Never log passwords, hashes, tokens, codes, cookies, secrets, or request bodies of auth, child or observation routes. Audit events store pseudonymous ids, action, outcome and reason only. Secrets live in the server's secret store, never in Git, prompts, CI logs or the admin UI.

## 10. Verification limits

Phase 2B verified nothing at runtime: there is no library installation, handler, database or e-mail delivery. The prototype simulates states only: its forms read the **fictional** values typed into password and code fields (to show validation, for example « Saisissez les 6 chiffres »), then clear the fields at once; it never authenticates anyone with them, stores them or transmits them. Phase 3 must add integration tests for: the restricted deletion-withdrawal challenge (works after session revocation, grants no other access; [DATABASE_CONCEPTUAL_MODEL.md §8a](DATABASE_CONCEPTUAL_MODEL.md#8a-withdrawing-an-account-deletion-after-sessions-are-revoked-production-proposal-not-prototyped)), basePath mounting, origin/CSRF rejection, cookie flags, revocation without cookie cache, 2FA enrolment verification, staff MFA on every route, recent-auth window and **actor-inferred staff assurance** (password-only proof refused for staff on account routes), direct calls to native routes (self-delete and qualification-removing 2FA disable/reset **refused** for staff; recovery-code regeneration **allowed** for staff only with a fresh proof that included the second factor, old codes revoked, audited; a lost staff factor follows the restricted controlled recovery procedure, never self-service; *superseded 2026-11-08 by §5a: the current contract is staff self-service A2 factor replacement with password + an unused A2 code, no other administrator, never a session from the recovery step; with no usable code and no other factor, recovery is disabled*), concurrent last-Superadmin removals through different paths (only one succeeds), rate limiting with real proxies, disabled native endpoints, enumeration-safe responses, password length in Unicode code points and normalisation, the local blocklist, and advisory re-checks on the final lockfile.
