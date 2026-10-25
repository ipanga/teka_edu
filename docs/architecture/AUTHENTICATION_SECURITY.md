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
- Lost factor (staff): another Superadmin cannot set a factor or password. The procedure is an identity check by the project owner, a session revoke, and re-enrolment through the provisioning procedure, all audited.

## 6. Accounts, tokens and e-mail

- Registration accepts only e-mail + password; extra fields are rejected. **Public sign-up can never set a role**: role tables are not writable from any public route.
- Password policy (proposal, aligned with UI and contracts): **15–128 characters**, because a parent account is often password-only (parent MFA is optional) and NIST SP 800-63B-4 sets 15 as the minimum when a password is the only factor; passphrases, paste and password managers welcome; no composition rules and no routine rotation (change on evidence of compromise); a **local** blocklist of common values and context words (service name, the account's e-mail local part, repeated characters) with **no third-party breach lookup**. Configure the library minimum and maximum accordingly (exact option at the pinned version). Unicode length counting and normalisation, the blocklist source and the library integration are **Phase 3 tests**. This is a design target that follows the cited requirements; it is **not** a claim of NIST conformance. Primary source: NIST SP 800-63B-4, *Authenticators* (password requirements), https://pages.nist.gov/800-63-4/sp800-63b/authenticators/ (reviewed by Codex 2026-10-25, see [`../design/evidence/phase2b/RESEARCH_SOURCES.md`](../design/evidence/phase2b/RESEARCH_SOURCES.md)).
- Step-up for staff is decided from the **current server actor**: any account holding a staff role must present its second factor, whichever screen asks. **Self-service deletion is denied while any global staff role is held** (`409 staff_role_held`): another authorised administrator first removes the role through the guarded procedure (which keeps at least one qualified Superadmin under the shared `staff_guard` lock), then the person may delete their account as a parent would.
- **Native library paths are covered, not only Teka's buttons** (Codex STAFF-ACCOUNT-01). Production contract for the pinned Better Auth version, to be mapped to its exact route names and hooks in Phase 3:
  - the library's **native self-delete** capability is disabled; if it cannot be disabled, a server-side `before` hook on it applies `account:self_delete` (409 for any staff role, ownership rule, recent proof with the actor-inferred assurance) and otherwise forwards to Teka's own `/api/v1/account/deletion` flow (7-day grace, cancellable);
  - native **2FA disable / reset** endpoints (they would remove the second factor and so the staff qualification) are gated by the same rules: 409 `staff_mfa_mandatory` while any staff role is held (a lost factor goes through the controlled recovery procedure, run by another administrator under the `staff_guard` lock), actor-inferred recent proof for everyone, audit;
  - native **recovery-code regeneration** is different: it keeps the factor enrolled, so it is **allowed for staff** after a fresh proof that included the second factor; the old codes are revoked at once and the event is audited. This matches the active « Régénérer les codes de récupération » button of the prototype (check `flow.staff_recovery_codes_stepup`);
  - native **change e-mail / change password / set password** endpoints require the actor-inferred recent proof; an e-mail change of a staff account that would leave it unverified runs under the `staff_guard` lock (it can remove a *qualified* Superadmin);
  - **recovery** (reset link, recovery code sign-in) never grants staff assurance by itself: a staff session opened with a recovery code must enrol a new factor before any admin data; the admin plugin is excluded (§4), so no native admin endpoint exists;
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

Phase 2B verified nothing at runtime: there is no library installation, handler, database or e-mail delivery. The prototype simulates states only: its forms read the **fictional** values typed into password and code fields (to show validation, for example « Saisissez les 6 chiffres »), then clear the fields at once; it never authenticates anyone with them, stores them or transmits them. Phase 3 must add integration tests for: the restricted deletion-withdrawal challenge (works after session revocation, grants no other access; [DATABASE_CONCEPTUAL_MODEL.md §8a](DATABASE_CONCEPTUAL_MODEL.md#8a-withdrawing-an-account-deletion-after-sessions-are-revoked-production-proposal-not-prototyped)), basePath mounting, origin/CSRF rejection, cookie flags, revocation without cookie cache, 2FA enrolment verification, staff MFA on every route, recent-auth window and **actor-inferred staff assurance** (password-only proof refused for staff on account routes), direct calls to native routes (self-delete and qualification-removing 2FA disable/reset **refused** for staff; recovery-code regeneration **allowed** for staff only with a fresh proof that included the second factor, old codes revoked, audited; a lost staff factor follows the restricted controlled recovery procedure, never self-service), concurrent last-Superadmin removals through different paths (only one succeeds), rate limiting with real proxies, disabled native endpoints, enumeration-safe responses, password length in Unicode code points and normalisation, the local blocklist, and advisory re-checks on the final lockfile.
