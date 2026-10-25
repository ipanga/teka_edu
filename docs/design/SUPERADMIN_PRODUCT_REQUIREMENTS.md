# Superadmin product requirements (Phase 2B, draft)

> Draft for Codex review and owner acceptance. Route `/admin`, separate layout, server-enforced authorisation. Metrics: [SUPERADMIN_DASHBOARD_AND_ANALYTICS.md](SUPERADMIN_DASHBOARD_AND_ANALYTICS.md). UX patterns: [ADMINISTRATION_UX.md](ADMINISTRATION_UX.md). Permissions: [RBAC_AND_PERMISSION_MATRIX.md](../architecture/RBAC_AND_PERMISSION_MATRIX.md). Contracts: [ADMIN_API_CONTRACTS.md](../architecture/ADMIN_API_CONTRACTS.md#7-superadmin-endpoints).

## 1. Position

The Superadmin runs the **platform**: adult accounts, platform settings, aggregate statistics, staff roles and security oversight. The Superadmin does **not** automatically see private child records: no child names, observations, notes, sessions or individual difficulties, no per-child drill-down, no impersonation. Hiding a navigation link is not security. Every `/admin` page and `/api/v1/admin/*` request is checked server-side (deny by default).

## 2. Access conditions (all required, checked on every request)

1. Authenticated adult with a valid, unrevoked session.
2. Account `active` with a verified e-mail.
3. An active `superadmin` staff role grant.
4. **Second factor satisfied in this session** (TOTP now; a user-verifying passkey is preferred once its integration is verified). Otherwise 403 `mfa_required` and a step-up screen.
5. For sensitive actions: **recent re-authentication** (password + second factor) within 10 minutes; a future-dated proof is rejected. Otherwise 401 `recent_auth_required`.
6. A written **reason** for every state-changing action, stored in the audit log.

Staff sessions: 8 h absolute and 30 min idle (proposal, enforced by Teka middleware if the library cannot vary these per role).

## 3. Provisioning and role administration

- **Public registration never grants a privileged role.** The sign-up handler accepts only e-mail and password; any other field is ignored. Role tables are not writable by any public endpoint.
- **Superadmin provisioning** is a separately controlled, out-of-band procedure: a reviewed, audited operator command run with the project owner's explicit authorisation, independently reviewed afterwards, with MFA enrolment before first use. An AI reviewer is not a second human; a two-human rule is an optional policy choice for the owner, not an existing prerequisite. It is not a UI button. The first Superadmin is created the same way.
- **Pedagogical admin role:** granted or revoked by a Superadmin in the UI, with re-auth, a reason and an audit entry. MFA becomes mandatory for that account.
- **Editorial owner capability** (final acceptance of monthly packages): assigned only to the project owner through the provisioning procedure. Neither every Superadmin nor every household owner has it.
- **Guards:** no self-promotion; no self-demotion; no self-suspension or self-deletion. Self-service account deletion from the family settings is refused while **any** global staff role is held (`409 staff_role_held`); the role is first removed by another authorised administrator. The **last qualified Superadmin** (active, verified, MFA-enrolled, each explicitly true) cannot be demoted, suspended, deleted, unverified or stripped of the second factor on any path, including native library routes. Every such path takes the same `staff_guard` lock and re-counts after acquiring it, so two concurrent actions cannot both succeed. Staff cannot disable their second factor while holding a role, and any staff step-up (admin or own account) requires the second factor.

## 4. User management (V12, V13)

| Capability | Design |
|---|---|
| List adult accounts | Paginated (20/page), newest first or oldest first |
| Search | By e-mail (substring, case-insensitive) or account id (exact or prefix) |
| Filters | Status (active, suspended, deletion requested, unverified), global role |
| Columns | Pseudonymous id + e-mail, registration date, status, e-mail verified, MFA, global role, households (count), **accessible child profiles (count only)**: owned households' children plus caregiver grants, distinct, last activity (day) |
| Detail | The same operational metadata + session count + version; security and admin events for this account; privacy notice |
| Suspend / reactivate | Revokes all sessions immediately, blocks sign-in, preserves every household, profile and history; other adults of the household keep their own access; never deletes a household |
| Revoke all sessions | Signs out every device at the next request; password unchanged |
| Resend verification | New link to the account address; previous link invalidated |
| Send a reset link | The user chooses the new password; the admin never sees the link or the password; no admin-set passwords |
| Export request | Prepared for the holder and sent to their verified address by an expiring link; the admin does not read the content |
| Deletion request | Holder-initiated; 7-day withdrawal period; execution only after it (button disabled with the reason until then); audit keeps only the pseudonymous id |
| Roles | Grant/revoke the pedagogical role; remove the Superadmin role from **another** account (guarded); never promote to Superadmin here |

Never displayed: passwords, password hashes, TOTP secrets, recovery codes, reset or verification tokens, session tokens, children's names or records.

## 5. Household overview (V14)

Columns: household id (pseudonymous), owner account (id + e-mail), creation date, authorised adults (count), child profiles (active and archived counts), status (active, owner suspended, deletion scheduled). The detail panel adds relevant administrative events. Child names, individual levels, sessions, observations, notes and difficulties are **hidden and not available**.

**Cross-household access:** not available in the proposed MVP. If ever needed, the proposed design is a support request with a reason, **explicit in-app consent by the household owner**, read-only, limited to one child and a short duration (e.g. 24 h), visible to the owner, revocable and audited. Never impersonation. The prototype explains this in a dialog instead of offering a dead control.

## 6. Platform configuration (V17)

| Setting | Notes |
|---|---|
| Active academic years | 2026-2027 active; 2027-2028 locked until its calendar is verified |
| Supported levels | PS, GS; MS locked ("future phase") |
| Registration | Open / invitation-only / closed (with a public message) |
| Public notice | Short plain-text banner |
| Feature flags | Only where justified: caregiver invitations, aggregate CSV, optional parent TOTP, passkeys (off until verified), Google/Apple sign-in (off, future) |
| E-mail templates | Subject and body with an allow-list of variables; links are inserted server-side and never shown |
| Content publication visibility | Acceptance and visibility are the editorial owner's decision. The Superadmin has one narrow operational lever (`admin:content_visibility`, refused with `409 revision_not_owner_accepted` for any revision without the owner's acceptance): **emergency hide / restore of an already editorially accepted, immutable revision** (re-auth with second factor, reason, audit), e.g. after a safety report. It cannot accept, edit or publish a revision; a correction goes through a new revision and a new owner decision. The real project currently has zero published content (Codex CONFIG-01) |
| Admin access policy | MFA required (locked on), impersonation (locked off), re-auth window (fixed proposed 10 min, shown locked; not a saved setting, Codex CONFIG-02), staff session limits |

Every save sends the starting version (`If-Match`). A concurrent save returns **409 version_conflict**: nothing is overwritten, and the draft stays visible for review. A reason and re-auth are required, and each version is kept as history. **Never** exposed: database credentials, encryption keys, API keys, SMTP credentials, infrastructure secrets. These stay in the server's secret store.

## 7. Security and audit (V16)

The audit log is append-only and Superadmin-only; reading or exporting it is itself audited. Categories: privileged access, role changes, suspensions/reactivations, session revocations, security failures (lockouts, rate limits, MFA failures, denied admin access), configuration changes (including version conflicts), content publication events, operational alerts. Each entry has a time (Africa/Kinshasa, minute), pseudonymous actor id + role, action code, pseudonymous target, outcome and reason. **Never** logged: passwords, tokens, codes, secrets, request bodies of auth/child/observation routes, child names or observations. Proposed retention: 12 months online; network address prefixes 30 days, used only for abuse limiting.

## 8. Prototype

`prototypes/phase2b/admin/` with scenarios « Superadmin 1 · MFA vérifiée », « sans second facteur », and refusal views for parents and pedagogical staff. Every action is labelled a simulation and goes through the reference-model check, re-auth, reason and audit.
