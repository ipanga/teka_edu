# Phase 4 Stage 4.0 — Staff MFA recovery architecture (PROPOSAL for owner review)

Status (2026-11-06, Claude Code CLI task native02, under Codex Root supervision): **PROPOSED. Not implemented and not
accepted as policy.** Nothing here changes runtime behaviour, the database schema, a migration, a grant or the accepted
staff policy. The current staff recovery policy (§1) **stays in force** until the owner has explicitly reviewed and
accepted an amendment to it. R54 is **not resolved** by this document. Stage 4.0 is **NOT READY**; genuine September
authoring stays **BLOCKED** ([Stage 4.0 owner access readiness report](../../TEKA_EDU_STAGE4_0_OWNER_ACCESS_READINESS_REPORT.md)).

How to read this document: §1 states **current facts** of the pinned source. §§2–4 are **proposed future
implementation** (not built): the A2 and B1 implementation and their test results do not exist yet, and nothing in §§2–4
has been **independently verified**; that needs implementation, tests and Root's independent review (§7 G2). §5 is
different: it records the **current** all-factor-loss policy, **disabled and fail-closed** by the existing genuine-command
restriction, with its containment and its limits. §5 is not a future recovery capability; no recovery path is built or tested.

Authority: the owner's Phase 4 authorization and the owner's recovery steering of 2026-11-06 (no separate trusted human
verifier is available; prioritise single-use codes, a second independently enrolled authenticator, a documented
all-factor-loss procedure, strong anti-takeover controls; keep all-factor-loss recovery disabled if it cannot be made
secure without independent human verification). Earlier recovery proposals (native00, Root's native00 review D1/D2/D4,
native01's uncorrected recommendation) are superseded history, not authority.

Basis: the pinned local source at `fd57f3f` plus the two Root-accepted CLI privacy corrections (native01), `better-auth`
1.7.13 and `@better-auth/utils` 0.5.1 as locked. Line references are to those files. Rolling upstream documentation was not
used as evidence for the pinned behaviour. **This is not a claim of NIST conformance.**

Sources cited by short reference below:
- [Better Auth configuration, a single secret](../../src/server/auth/auth.ts) (refuses `BETTER_AUTH_SECRETS`, line 202);
- [MFA service](../../src/server/mfa/service.ts) (short form "service.ts");
- [TOTP and recovery-code helpers](../../src/server/mfa/totp.ts) (short form "totp.ts");
- [route rate limits](../../src/server/services/rate-limit.ts) (short form "rate-limit.ts");
- [operator authorisation library](../../scripts/operator/authorize-mfa-lib.ts) (short form "authorize-mfa-lib.ts");
- [migration 0007, accounts and staff MFA](../../src/server/db/migrations/0007_account_and_staff_mfa.sql),
  [migration 0008, MFA invariants and grants](../../src/server/db/migrations/0008_mfa_invariants_and_grants.sql),
  [migration 0016, mail outbox](../../src/server/db/migrations/0016_mail_outbox.sql),
  [migration 0018, editorial roles and functions](../../src/server/db/migrations/0018_editorial_roles_and_functions.sql)
  (short forms "0007:…" etc.);
- [accepted Phase 3B Better Auth two-factor review](../phase3b/BETTER_AUTH_2FA_REVIEW.md), §1.3 (ciphertext format);
- the pinned library file `node_modules/better-auth/dist/crypto/index.mjs` (installed from the lock, not tracked).

## 1. Current behaviour (verified)

| Topic | Current fact |
|---|---|
| Factors per adult | **At most one** stored verified TOTP factor: `auth_two_factor` has `UNIQUE (user_id)` and `CHECK (verified)` (0007:15–16). An enrolled adult has one row, an unenrolled adult none; these constraints do not force every adult to hold a factor. Staff qualification is `EXISTS` of a verified row (0008:479, 515, 545, 553, 647) |
| Recovery codes | 10 codes of 10 characters from the 62-symbol `[A-Za-z0-9]` alphabet, from the library generator (totp.ts:78–80): 10·log2(62) ≈ **59.54 bits** per code. Stored as ONE reversibly encrypted JSON array (`symmetricEncrypt`, totp.ts:90–98) in `backup_codes text NOT NULL` (0007:10). Teka passes only the plain string `BETTER_AUTH_SECRET` and refuses `BETTER_AUTH_SECRETS` (auth.ts:200–202), so the pinned `symmetricEncrypt` takes its string-key branch and returns **bare hex** (XChaCha20-Poly1305, random nonce prepended; `crypto/index.mjs:30–35, 42–43`). The `$ba$<version>$<hex>` envelope is produced **only** for a versioned keyring, which Teka does not use (Phase 3B review §1.3; the accepted [MFA unit test](../../tests/unit/mfa.test.ts) checks hex at line 103). **Not a one-way hash:** whoever holds the database and the application secret can decrypt every unused code |
| Code use | Row locked `FOR UPDATE`, constant-time comparison with every code, compare-and-swap on the previous ciphertext (`service.ts:300–310`). A code **never opens a session** |
| Budgets | 5 attempts per challenge; 10 consecutive account failures → 15-minute MFA lock (`service.ts:58–59, 171–195`); route limit 10 per 5 minutes per account (`rate-limit.ts:40`). Bounded online guessing, not a guarantee |
| Non-staff with a factor | Self-service: password → code → `recovery` challenge → new TOTP secret, first code verified → factor re-keyed, new code set (`service.ts:383–437`) → fresh sign-in |
| **Staff (any global role)** | **Operator authorisation is required even WITH a valid code.** `mfaRecovery` checks for an authorisation **before** the code and otherwise answers 409 `mfa_replacement_requires_authorization`, audited and notified (`service.ts:294–297, 322–326`); a grant holder cannot open a `recovery` challenge (`service.ts:146–148`) |
| Operator authorisation | `npm run operator:authorize-mfa-replacement` accepts fictional `.test` addresses only (`authorize-mfa-lib.ts:70`). **For a genuine staff account there is no recovery path today: any factor loss, even with intact codes, is a lockout.** There is no genuine emergency tool |
| Invalidation (precise) | A factor INSERT / DELETE / secret UPDATE fires `teka_bump_on_security_event` (0008:160–204): security epoch +1 and **physical deletion of the adult's `auth_session` rows**; `auth_step_up` rows go with them by FK cascade (0007:133). Challenges, permits and operator authorisations carry an epoch and become **invalid by epoch comparison** (`service.ts:98–103, 136`); the completion transaction **separately** consumes the authorisation and deletes pending factors, permits and challenges (`service.ts:402–425`). Consuming one recovery code deliberately does not bump (0008:200–201) |
| Assurance | Literal `password_totp` in the 0007 CHECKs, `teka_ctx_user()` and the editorial definers (0018:936, 980): every editorial decision needs a fresh `password_totp` step-up (≤ 10 min, one use) |
| Mail | Token-free security notices are staged in the transaction and sent after COMMIT (outbox, 0016). Mail also carries verification and password-reset links; these remain legitimate first-factor / workflow paths. **No e-mail alone provides MFA assurance or staff factor-replacement authority.** Locally every message goes to Mailpit, which proves nothing about an external mailbox; real alerts to the owner are not implemented (Resend is not activated) |

What password + code proves: possession of the authentication material at that moment — not that the owner personally
presented it. Fixed attestations cannot prove that either.

## 2. Recommended staff self-recovery: A2 (proposal)

**Do not simply remove the two staff operator guards while the existing 59.54-bit, reversibly encrypted code bank is in
use.** A2 replaces the staff code format first, then (only after owner acceptance) opens the existing self-recovery path to
staff holding a new-format set.

### 2.1 Flow

1. Correct **current** password (existing step, stale-credential binding kept) → `sign_in` challenge.
2. One **A2 recovery code** (§2.2), consumed atomically → a restricted `recovery` challenge only: no session, no family,
   account, admin or editorial access.
3. A **new** TOTP secret; its first code is verified before anything is bound.
4. One transaction: consume the challenge; re-key the factor (`verified` kept, so qualification never drops); **revoke the
   old code bank** (a fresh A2 set replaces it, shown once); the factor write bumps the epoch and deletes every session
   (step-ups cascade); permits, challenges and pending factors are deleted by the completion; audit + notice.
5. **Fresh sign-in** with password + the NEXT code of the new TOTP. Nothing is issued from the code itself.
6. A recovered staff member makes **no editorial decision** without a fresh `password_totp` step-up (already enforced by
   0018).

Kept: a staff member with **no** usable code and no other factor cannot self-recover (§5); the `.test`-only operator
command stays fictional-only (rehearsal / fixtures).

### 2.2 Code design

| Property | Proposal |
|---|---|
| Entropy | **≥ 128 random bits per code** (Root's choice; above the 64-bit external benchmark, §8). Existing maintained CSPRNG generator (`generateRandomString`, Web Crypto with rejection sampling); length chosen so that length·log2(alphabet) ≥ 128, e.g. 22 symbols of the current 62-symbol alphabet ≈ 131.0 bits. Exact alphabet, grouping and case rules are an implementation / UX review item (the current `xxxxx-xxxxx` contract, UI, normaliser and tests change) |
| Storage | **Hash-only**: per code a one-way digest bound to a domain label, the account id and the format version; no plaintext, no decryption, no lookup by digest (comparison only within the account's own row). Existing maintained primitives only (e.g. `createHash` / `createHMAC` of the directly-depended `@better-auth/utils` 0.5.1, or Node's built-in crypto) — no new cryptosystem, no password hashing needed for ≥ 128-bit secrets. Whether the digest is keyed is a review choice; a key must not become the only protection |
| Verification | Normalise, digest, **timing-safe** comparison with every stored digest; one-time consumption under the existing row lock + compare-and-swap; failures count into the account-wide budget |
| Budgets | Existing per-challenge, account and route limits; optionally a stricter staff recovery budget (e.g. a few attempts per 24 h) counted in the existing `auth_rate_limit` table. Lock order and the post-wait clock (R2) as today |
| Rotation / withdrawal | Regeneration after a fresh `password_totp` step-up (existing route) issues a new A2 set and kills the old one; a factor replacement always replaces the set |
| Audit / privacy | Pseudonymous id, staff flag, held roles, format version, remaining count; never a code, digest, address or secret. Notice intent is recorded; delivery is not asserted |

### 2.3 Versioned compatibility and the migration question

- `backup_codes` is `text NOT NULL`; no SQL function reads its content (only grants and a privilege check: 0008:674, 735).
  Current values are bare lowercase hex (§1). A self-describing prefix (e.g. `teka-rc2$…`) contains characters that never
  occur in hex, so it cannot collide with a current value (nor with the keyring envelope `$ba$`, which Teka does not use).
  The reader dispatches on the prefix: legacy sets keep the current decrypt path (accepted fixtures and tests unchanged);
  A2 sets are hash-only. No keyring or Better Auth format change is proposed or authorised.
- Staff self-recovery would be accepted **only for an A2 set**; a staff account still holding a legacy set keeps today's
  409 behaviour until it regenerates. Non-staff behaviour is unchanged.
- **Minimal A2 needs no SQL migration** (TypeScript format change; the existing `recovery` purpose, notices
  `recovery_code_used` / `mfa_replaced` and the `teka_app` column grant suffice).
- **A forward migration 0023 would be required** if Root wants an SQL backstop: e.g. a CHECK or trigger that a staff row
  holds only the A2 format, an SQL rule that a staff `recovery` challenge exists only after an A2 code consumption, or any
  new notice kind (the `mail_outbox` notice-kind CHECK is a closed list, 0016:76). The frozen 0000–0022 stay byte-exact.
  Root decides after reviewing the exact source.

### 2.4 Existing vs A2

| | Current staff | A2 (proposed) |
|---|---|---|
| Code entropy / storage | 59.54 bits, reversibly encrypted | ≥ 128 bits, one-way digest |
| Genuine staff with intact codes | Locked out (operator command `.test`-only) | Self-recovers with password + code + new TOTP |
| Session from the code | Never | Never |
| Lost code bank and factor | Locked out | Locked out (§5) |
| Operator step | Required | Removed for this case: a real policy change (owner decision) |

Residual risks of A2: the password and an unused code stored together collapse to one secret (store codes offline,
separately); a local notice is not an independent alarm; a trusted database / infrastructure operator stays outside every
application control (R94).

Policy text that would need a reviewed, dated amendment (none made here): AUTHENTICATION_SECURITY §5 (lost staff factor),
RBAC §4 (`account:mfa_disable` row), SECURITY §10 / §11 (recovery-code and recovery-guidance bullets), a dated note in
BETTER_AUTH_2FA_REVIEW §6.1, DECISIONS, R54.

## 3. Second independent authenticator: B1 (proposal, later)

A **secondary TOTP with a different secret**, enrolled separately:

- Enrolment: an existing strong MFA session + fresh `password_totp` step-up; a new secret; its **first code verified
  before binding**. Removal: the same proof; never the last factor.
- Separate per-factor replay counter (the current counter is account-global, `service.ts:202–207`) and a **shared**
  account-wide failure budget across all factors.
- Epoch bump + session revocation on add / remove / promotion; audit and notice; lock inventory and lock-order tests extended.
- **Preferred shape (to be weighed, not a final SQL design):** keep the plugin's `auth_two_factor` row as the primary;
  add a separate secondary table. On primary loss with the secondary surviving, sign in with the secondary, then an
  **atomic promotion** moves the secondary secret into the primary row (one secret UPDATE → the existing trigger) and
  deletes the secondary row, with a fresh code set. Qualification stays `EXISTS` on the primary row, avoiding rewrites of
  the qualification guard, `teka_ctx_user()` and `two_factor_enabled` consistency. Trade-off: the sign-in and step-up
  verifiers must accept either secret, and promotion is a privileged transition to test under concurrency. Generalising
  qualification to "any factor in either table" is the alternative, at a much larger SQL review cost.
- Needs a **new forward migration 0023+** (table, grants, epoch trigger, per-factor counter, possibly notice kinds). No
  new dependency. Assurance stays `password_totp`.
- **Independence is practical, not provable:** the server sees two secrets, not two devices. A secret scanned into two apps
  (cloned QR / manual key) is **one** factor, not independently enrolled. Two secrets on one phone, or synced to the same
  cloud account, fail together. The owner keeps them on separate devices with separate backup arrangements.

## 4. Passkey: B2 (candidate future)

- Not available: no passkey plugin in pinned `better-auth` 1.7.13 (`dist/plugins`), no `@better-auth/passkey` or
  `@simplewebauthn/*` in the lock. A dependency and architecture selection, exact pin, compatibility proof and audit come
  later; nothing is installed now.
- Would need: a new assurance value or a generalised one, so SQL changes to the 0007 CHECKs, `teka_ctx_user()`, the 0018
  editorial definers and their grants / definer ownership; server-verified user verification (`required`); RP ID and
  origin decisions; cookie-namespace review; **real-device proof** (a virtual authenticator is not one).
- [W3C Web Authentication Level 3 Recommendation](https://www.w3.org/TR/2026/REC-webauthn-3-20260825/) scopes credentials to a
  domain RP ID, with a localhost exception for development; an IP address is not a valid RP ID. So the rehearsal origin
  `127.0.0.1:3007` would need a reviewed separate host name / cookie namespace before passkey tests, and a credential made
  for `localhost` is **not** a credential for `edu.tootiye.com`. No origin, host name, cookie or production configuration
  is changed now.

## 5. All factors and all codes lost: DISABLED (owner decision)

- **Disabled and fail-closed** as authorised policy and by the existing genuine-command restriction. Not a recovery
  method: password reset, password-only, e-mail or Mailpit links, database-administrator / migrator writes, same-person
  "operator" attestation, deleting the factor, a new account provisioned into the role (privilege laundering), or a backup
  restore / rollback used as identity proof.
- **Boundary, honestly:** this is application and procedure policy. A trusted database superuser or migrator is inherently
  able to alter the database (R94); the policy forbids using that power as recovery — it does not claim the power is
  technically absent.
- **Containment through established, authorised channels only:** sign-in reaches the password step and stops at MFA; the
  "lost factor" action answers the audited 409 with a token-free notice (intent recorded, delivery not asserted); if
  compromise is suspected the **human owner personally** uses the existing password reset, which deletes sessions and
  bumps the epoch — containment that **grants no MFA**. Editorial work stops; content and history stay untouched; the
  event is recorded through the normal reviewed documentation path. No AI performs any credential or reset operation.
- **Currently DISABLED; no fallback is enabled, and the lockout continues.** Neither A2 nor B1 recovers an account with zero
  remaining possession factors. A future independent identity process, if one ever becomes available, would need its own
  separate review and owner decision. No workaround is offered.

## 6. Initial provisioning (unchanged)

The accepted architecture (AUTHENTICATION_SECURITY §8) does **not** require two humans, and this proposal adds no such
gate. The existing [owner access procedure](../phase3e/OWNER_ACCESS_PROCEDURE.md) still applies: reviewed TTY dry run then execute, the trusted operator's own
identity check, the owner's own account selection and informed, contemporaneous personal participation. No agent grants,
operates or handles credentials. Initial, explicitly authorised provisioning is distinct from substituting a new identity
after an established MFA is lost (§5).

## 7. Gates and order (nothing below is authorised by this document)

| Gate | Who | What |
|---|---|---|
| G1 | Owner | Review this proposal and accept, amend or reject the staff recovery policy amendment (A2; later B1) |
| G2 | Claude Code (implementation and test execution) → Codex Root (independent review and verification) | Exact source, real-PostgreSQL and E2E on disposable databases with fictional `.test` accounts; exact-head CI; any 0023 only after Root's exact SQL review |
| G3 | Root | Separately authorised canonical app update, if needed |
| G4 | Owner, personally | Only **after** verified recovery readiness: registration, Mailpit check, operator procedure, own TOTP, offline codes, `/pedagogie` sign-in ([owner access procedure](../phase3e/OWNER_ACCESS_PROCEDURE.md) §2). Not now |
| G5 | Codex | Stage 4.0 readiness assessment |

The owner is not asked to register now, and Stage 4.0 is not claimed ready.

## 8. External guidance (paraphrased, informative only)

[NIST SP 800-63B-4, Digital Identity Guidelines: Authentication and Authenticator Management](https://pages.nist.gov/800-63-4/sp800-63b/events/)
(§§4.1.2, 4.2.1.1, 4.2.2.2): saved recovery codes should
carry at least 64 random bits, be stored by the verifier only in hashed form, be usable once, be kept offline by the
subscriber, and be subject to attempt throttling; account-recovery events should notify the subscriber. Holding more than
one authenticator is encouraged. Teka's current 59.54-bit encrypted codes do not meet this benchmark; A2's ≥ 128-bit
hash-only codes are designed toward it. No formal conformance is claimed.
