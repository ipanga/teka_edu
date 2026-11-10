# Phase 4 Stage 4.0 — Staff MFA recovery architecture (A2 owner-APPROVED 2026-11-08; original proposal of 2026-11-06 kept as dated history)

> **Update 2026-11-09 (Stage 4.0 final verification; overrides the « Owner acceptance », « R54 » and « Stage 4.0 » rows
> below).** The owner ACCEPTED the A2 implementation within the verified local scope. R54 is accepted for the implemented
> and verified A2 cases only, not fully resolved. B1 stays deferred and all-factor-loss recovery DISABLED. Stage 4.0 is GO
> for local September 2026 draft authoring only. The A2 policy and as-built record of §0 are unchanged. See the
> [final verification report](../../TEKA_EDU_STAGE4_0_FINAL_VERIFICATION_REPORT.md).

> **Status (2026-11-08; history since 2026-11-09).** Authoring state:
> written by Claude Code CLI in task a2-native07, wording corrected during Root's review in task a2-native07b, CI and
> canonical rows updated from Root's actual receipts in task a2-native09, precision corrections in task a2-native09b;
> prepared before the final documentation commit for Codex Root's review. Each level below is a separate fact. A higher level never
> implies the next one.
>
> | Level | Status |
> |---|---|
> | Owner policy decision | **A2 APPROVED by the owner on 2026-11-08**, subject to implementation and independent verification. B1 is approved as a **future direction only**; it is not authorised for implementation in this task. All-factor-loss recovery stays **DISABLED** (§0.6) |
> | Implementation | **IMPLEMENTED** in source commit `14065276ceb470e509e97251af4bfbc34fca91fb` on `codex/phase4-a2-recovery` (parent `e038205…`). It changes 37 source and test paths: no migration, dependency, workflow or infrastructure change, and the 47 frozen migration files are byte-exact |
> | Local technical QA | **PASS, by Codex Root's independent review** of the actual local execution evidence on disposable databases with fictional `.test` accounts (§0.8) |
> | Exact-head GitHub CI of `1406527` | **PASS, verified by Codex Root** from the actual run and artifact: run 42503725501 (job 128801746647), all 26 steps successful on exact `14065276ceb470e509e97251af4bfbc34fca91fb` (§0.8) |
> | Canonical local app (`http://localhost:3006`) | **REFRESHED, app only** (2026-11-08 18:22 UTC): a new image built from that unchanged source; database and Mailpit untouched; Root's independent read-only post-refresh review PASS (§0.9) |
> | Technical readiness for the owner's personal steps | **PASS.** The owner may begin the personal onboarding of the [owner access procedure](../phase3e/OWNER_ACCESS_PROCEDURE.md) §2. None of it has been performed |
> | Owner acceptance of the implementation | **PENDING.** Root's QA is not owner acceptance |
> | R54 | **Technically mitigated for the defined A2 cases, NOT fully resolved.** It still needs the owner's own acceptance. All-factor loss remains an intentional lockout |
> | Stage 4.0 | **NOT READY.** The existing human gates (owner registration, MFA enrolment, provisioning participation, Codex readiness assessment) are still open |
> | Final documentation commit and its exact-head CI | **Required delivery gate.** Root binds the commit's exact SHA and its exact-head CI out of band after the commit; no result is claimed in the repository |
>
> §0 is the **current policy and as-built record**. §§1–8 are the **2026-11-06 proposal, unchanged as dated history**.
> They include the "current behaviour" table of §1, which describes the source at `fd57f3f`, before A2, and the alternatives
> evaluated at that time. Where §§1–8 and §0 differ, §0 governs.

## 0. Owner-approved A2: current policy and as-built implementation (2026-11-08)

### 0.1 What A2 permits

A staff member may replace a lost TOTP authenticator themself. This covers any global role (Superadmin, pedagogical
administrator, editorial owner) as well as non-staff adults with a factor. Four steps:

1. Sign in with the **current password**. The existing stale-credential binding applies. The result is a `sign_in`
   challenge, which is not a session.
2. Enter **one unused A2 recovery code** at `/mfa/recovery`. It is consumed atomically and turns the challenge into a
   restricted `recovery` challenge. **A valid password plus an unused A2 code always yields `recovery`, even if an operator
   authorisation row exists for the adult** (Root D4). The operator row never changes A2 semantics.
3. Activate a **new** TOTP secret. Its **first code is verified before activation**.
4. **Sign in again** with the password and the next code of the new authenticator. A staff member then needs a fresh
   `password_totp` step-up for any privileged or editorial action, which is unchanged.

### 0.2 What A2 does not permit

- **No session from a recovery step.** Neither the code nor the `recovery` challenge creates a session or any family,
  account, admin or editorial access. `/mfa/totp` is the only session-issuing MFA route.
- **Existing sessions are not cut at redemption.** Sessions that were independently authenticated before the recovery
  stay until a *successful* replacement revokes them all. Redeeming a code alone does not end them.
- **No general staff-MFA bypass.** Staff still cannot disable or reset the factor (`409 staff_mfa_mandatory`).
- **Legacy codes do not work for staff.** A staff account whose stored bank is not A2 (a legacy bank, or an unknown
  value) is refused with 409 `mfa_replacement_requires_authorization`. The checks before it still run: the password step
  that created the `sign_in` challenge, the per-account route limit, the per-adult lock and the challenge validation. The
  refusal comes **before any recovery-code comparison** (and before the account-lockout check): no code is burnt, no
  failure or challenge attempt is counted, and it is audited with a token-free notice. The only exception is the
  fixture-only operator path (§0.5).
- **No recovery after all-factor loss** (§0.6).

### 0.3 Code generation and storage (as built: `src/server/mfa/recovery-codes.ts`, `src/shared/recovery-code-format.ts`)

| Property | As built |
|---|---|
| Per code | **25 symbols drawn uniformly from `[a-z0-9]`** (36 symbols), so 25 · log2(36) = **129.248125 bits**. Source: the pinned, maintained library CSPRNG (`generateRandomString` → Web Crypto `getRandomValues` with rejection sampling) |
| Set | **10 distinct codes.** A duplicate is redrawn, at most 32 draws per code; if generation is exhausted it fails without printing anything |
| Display | Five groups of five joined by ASCII hyphens (29 characters), shown **once**. The codes are never printed again after that first display |
| Input | **Case-insensitive.** NFKC, then whitespace and dash characters removed, then ASCII A–Z folded to a–z (no locale fold), then exactly 25 `[a-z0-9]`. Input is bounded at 64 characters |
| Stored | **Hash only.** Each code is stored as SHA-256(`teka-edu/recovery-code/v2` ‖ LF ‖ account UUID ‖ LF ‖ canonical code), in lowercase hex. The bank is `teka-rc2$` followed by **0 to 10 strictly valid, distinct digests**, comma-separated. `teka-rc2$` on its own is a valid **exhausted** bank: no code can match it. There is no reversible plaintext and no encryption key |
| Why unkeyed | **No secret hashing key is used.** The protection is the codes' entropy: each is a uniform secret of more than 128 bits, so an offline guessing search against a stored digest is computationally infeasible. Binding the digest to the domain, the version and the account means a copied digest or bank never verifies on another account. No new secret is introduced and nothing is coupled to key rotation (Root D2). This does not protect against a trusted database writer, who can replace the bank outright (R94, §0.6) |
| Verification | One digest per input, compared in constant time with **every** stored digest (no early exit). The verifier is chosen from the **stored** bank, never from the input. Failure accounting depends on the stored bank and the account: **(a)** a bank tagged A2 (`teka-rc2$` prefix) that is corrupt fails closed with no detail and is a counted, generic failure, like a wrong code; **(b)** for a **staff** account, a bank that is not A2 (legacy, unknown or absent) is refused with 409 before any code comparison, without burning a code or counting a failure (§0.2); **(c)** for a **non-staff** adult, an unknown or unreadable bank is a normal counted failure. Malformed, wrong and replayed A2 codes are counted failures |
| Consumption | Under the per-adult lock and the row lock: a **compare-and-swap on the previous stored bank**, in the same transaction that converts the challenge. Concurrent redemption has one winner and a replay is refused. If that transaction actually rolls back, the code stays unconsumed (tested with an injected failure). Once the redemption commits, the code **stays burnt** even if the later replacement is abandoned or rolled back. A lost or uncertain COMMIT response is an unknown outcome (§0.7) |
| Rotation | A successful replacement always writes a new A2 bank, and so does regeneration (a fresh `password_totp` step-up plus a fresh TOTP, an existing route). All old codes of either format die with that write |
| Not built | There is no SQL migration (Root D3: `backup_codes text` and the existing purposes, notices and grants are sufficient). There is no extra 24-hour limiter (Root D5). There is no legacy-to-A2 hash upgrade: 59.54-bit codes are never hashed into an A2 bank |

### 0.4 Legacy compatibility

- **Legacy bank:** 10 codes of 10 symbols from the case-sensitive `[A-Za-z0-9]`, about **59.54 bits**, reversibly encrypted.
  It keeps the unchanged decrypt path **for non-staff adults only** (parent compatibility). A legacy remainder stays legacy.
- **Staff with a legacy bank** must **regenerate an A2 set while a valid factor is still available**. Regeneration
  replaces the whole bank. A staff member who loses the factor while still holding only legacy codes is locked out under
  §0.6.
- **Every new bank is A2**, including enrolment, replacement and regeneration.

### 0.5 Operator path (fictional fixtures only)

- **Scope.** The legacy operator flows (a `.test` operator authorisation turning a sign-in challenge into a `replacement`
  challenge with a legacy code or with no code) are open **only** when both of these server-derived facts hold
  (`src/server/mfa/operator-path.ts`):
  - the SQL class of the database (`teka_database_purpose_class()`, 0022) is exactly **`fictional_fixture`**;
  - the adult's stored address is a fictional **`.test`** address.
- **Never open on** `canonical_rehearsal`, `canonical_local` or `closed`. A missing class helper reads `closed`.
- **No caller can choose it.** No request field, header, cookie, environment variable or role selects this path.
  `operatorPath` in `/mfa/state` is a **display-only** boolean; every operator route re-checks the condition independently.
- **The CLI is unchanged.** The accepted masked-TTY operator CLI triple (`scripts/operator/authorize-mfa-lib.ts`,
  `authorize-mfa-replacement.ts`, `tests/unit/authorize-mfa-cli.test.ts`) is byte-exact. It keeps static allow-listed
  errors, takes no address-bearing argument and shows no raw SQL error.
- **Fixture residue, not an emergency mechanism.** This legacy operational fixture path is **never** a genuine emergency
  mechanism.

### 0.6 All-factor loss: DISABLED (owner decision 2026-11-08, unchanged in substance from §5)

**The case.** The adult still has the password, but no valid recovery code and no independently enrolled authenticator.
Privileged recovery is then **disabled**, by design.

**Never a recovery method:**
- password only, e-mail or Mailpit links;
- database-superuser or migrator writes;
- self-attestation;
- role re-provisioning;
- any undocumented administrative bypass.

**Honest boundary.** A trusted database writer (superuser or migrator) can always fabricate application state (R94). The
policy forbids using that power. Nothing here claims cryptographic resistance to a database superuser. Containment stays as
in §5: an audited 409 with a token-free notice; a password reset by the human owner personally if compromise is suspected;
editorial work stops.

### 0.7 Replacement, invalidation, audit and notices (as built: `src/server/mfa/service.ts`)

- **Atomic replacement.** The new secret waits as a pending factor while the old one stays active. Then, in one
  transaction:
  - the first code is verified;
  - the challenge (and, on the fixture path only, the authorisation) is consumed **before** the factor write;
  - the factor is re-keyed with `verified` kept true, so a staff qualification gap is **never** exposed;
  - a new A2 bank is written and the slot is carried to the account-global counter;
  - pending factors, permits and challenges are deleted;
  - the factor trigger bumps the security epoch and deletes every session, and step-ups go with them by FK cascade.

  **Rollback versus unknown outcome.** Two cases must not be conflated:
  - *An actual rollback* of the replacement transaction keeps the old factor, bank, sessions and epoch. The recovery code
    redeemed earlier, in its own committed transaction, stays consumed. This is tested: a commit-time failure injected in
    the real-PostgreSQL suite left the old secret, bank, sessions and epoch in place, and a later verified retry completed.
  - *A lost or uncertain COMMIT response* is answered as `500 unknown_outcome`. That error response sets no new MFA or
    session cookie and confirms nothing, and the failed request does not dispatch an after-commit notice. It is
    **not** a promise of rollback and does not mean the replacement did not happen: it may have committed. If it did,
    the token-free notice intent staged in the same transaction may also exist in the outbox and can be dispatched
    later by the normal outbox processing; no claim is made that no notice record exists. The client never re-sends
    automatically. It reconciles with a fresh read (the existing no-blind-retry behaviour, unchanged), and the user
    signs in again, with the old or the new authenticator, to learn the result.
- **Budgets** (existing L0 limits, unchanged):
  - route: 10 requests per 5 minutes per account;
  - challenge: 5 attempts, then the challenge is burnt;
  - account: 10 consecutive failures lock MFA for 15 minutes. A **valid** code is then refused and **not** consumed.

  The challenge lifetimes are the frozen SQL trigger's: **10 minutes for `sign_in` and 15 minutes for the other purposes**.
  The trigger overrides the nominal value inserted by the TypeScript helper.
- **Audit.** Pseudonymous id, outcome, staff flag, bank format and path (`self` / `operator`), remaining count. Never a code,
  digest, address, password, secret or token.
- **Notices.** Token-free security notices (`recovery_code_used`, `mfa_replaced`, `mfa_recovery_requested`) are staged in
  the transaction and dispatched after COMMIT. The intent is recorded; delivery is not asserted.
- **Mail correction (Root M1).** The `mfa_recovery_requested` text no longer promises an identity check by the project lead.
  It states that a request was refused, that no access was granted, and that a request alone cannot replace the second
  factor. That body change is why the mail template version is now **`teka-mail-v2`**; see the
  [mail delivery record](../phase3d/MAIL_DELIVERY.md) §15 for what this means for any pending v1 job.

### 0.8 Verification (actual, local and GitHub Actions, Root-reviewed)

Runs on the exact reviewed source, on disposable PostgreSQL databases with fictional `.test` accounts. Every run below
reports retry 0 and no skipped, flaky or erroring tests. The table gives the local results; the source exact-head CI
follows it.

| Check | Result |
|---|---|
| Unit tests | 37 files / **810** passed |
| Real-PostgreSQL tests | 38 files / **721** passed, of which the A2 suite `mfa-a2-recovery.test.ts` is 21 |
| Default E2E | **73** passed |
| Editorial fixture E2E | **2** passed |
| Sealed `canonical_rehearsal` E2E | **2** passed |
| Accessibility | **268** fresh rows at four widths in 9 files. All have 0 overflow and 0 axe violations. The 20 MFA rows have no media |
| Build, mail bundle, privacy gates, pedagogy | PASS. Pedagogy ran locally with `--require-sources`: the three pinned official PDFs were verified |
| `npm audit` | Production tree 4 moderate, full tree 14 moderate, 0 high / critical. This is **not** a zero-advisory claim (R28) |

**Source exact-head CI (actual; Root's independent verification of the run, job log and official artifact).** Run
42503725501, attempt 1, push, on exact `14065276ceb470e509e97251af4bfbc34fca91fb`; job 128801746647; conclusion success,
**all 26 steps successful**. Unit 37 / 810; real PostgreSQL 38 / 721; default E2E 73, editorial 2, canonical-rehearsal 2,
each with 0 skipped, unexpected or flaky and every result retry 0; 268 a11y rows at four widths; every report
`webServer.env` value redacted; artifact 13627144963 (23 178 bytes, SHA-256 equal to GitHub's official digest). The
install summary reports 14 moderate (full tree) and the production audit 4 moderate, 0 high / critical (not zero
advisories). In CI the pedagogy baseline and both validators run, but the **pinned-PDF hashes are SKIPPED** by design
(the git-ignored sources are not downloaded); the local three-PDF verification above is not a CI result.

The 20 owner-mandated cases are mapped to named tests in Root's review and in the
[A2 implementation report](../../TEKA_EDU_STAGE4_0_A2_RECOVERY_IMPLEMENTATION_REPORT.md) §8.

**Test-proof distinctions:**
- **UI rendering only.** The genuine-looking "no operator" branch is *rendered* through a scoped UI-only synthetic 409,
  after the real server answered 401. That proves rendering only, not backend behaviour.
- **Backend proof.** The sealed `canonical_rehearsal` real-PostgreSQL test independently proves that an operator row is
  **denied** there, while A2 works.
- **Mail fixture.** The mail version-mismatch test uses a synthetic v1-labelled fixture row. It does **not** execute the
  archived v1 renderer.

**History, kept honestly.** One earlier real-PostgreSQL expiry-fixture setup **failed**: an expiry shift hit a frozen
CHECK. Root reviewed and pre-approved a correction that shifts both timestamps, applied as exactly two strings in the test.
Every later check passed. No assertion, constraint or trigger changed.

**Privacy.** A scoped scan found 0 hits for the registered values and for the 4 local environment credentials across the
35 curated evidence files. This is not a claim that every historical archive is clean.

### 0.9 What remains before owner steps

Items 1–3 are done (2026-11-08); they are recorded here as actual results.

1. **Exact-head CI: done.** Root verified the exact-head CI of `1406527` (§0.8).
2. **Canonical app refresh: done (task a2-native08, app only).** No migration, reset or account. Read-only probes run
   by Claude Code with Root's literal SQL found `mail_outbox` with **0 rows of any status** immediately before the build and before the
   `up`, and 0 again after the refresh, so no v1 job existed to fail closed, and nothing was re-bound, replayed or
   re-signed. Exactly two commands ran (the three-file `build app`, then `up -d --no-build --no-deps app`), both exit 0.
   New container `f8114172…`, image `sha256:1e3471768154d0d70dff8202f488cb52a5c4c288fa1f07db1b244d390cfe873b`, healthy,
   127.0.0.1:3006 only, with the read-only root, tmpfs, `cap_drop: ALL` and no-new-privileges hardening preserved. All
   27 non-app container records (DB and Mailpit included) match on their recorded metadata (id, image, status, times,
   exit code, restart count, health, ports); the volume inventory (names) is unchanged, with no byte-level check of
   volume contents. **Source binding, honestly scoped:**
   the image has no source-SHA label and none is claimed. Its link to `14065276…` rests on the byte-exact source,
   package, lock, Dockerfile, `.dockerignore` and compose checks before and after the build (the only dirty files were
   Markdown documents excluded from the build context) and on an A2-only copy string found in the served client bundle.
   No image-removal or prune command ran; after the build replaced the tag, the previous image is no longer
   inspectable, so a rollback would need a reviewed rebuild.
3. **Readiness checks: PASS.** Codex Root's independent post-refresh review (2026-11-08 18:33 UTC) repeated its original
   read-only probes: `teka_dev` still `canonical_local`, 59 table counts as expected, 48 application tables empty
   (0 accounts, factors, grants, sessions and outbox rows), the 23-entry journal exact, the curriculum projection exact;
   anonymous HTTP checks PASS (canonical notice, `/pedagogie` redirected to sign-in, no cookie set).
4. **Owner's personal steps: may begin now; not performed.** The owner's personal steps of the
   [owner access procedure](../phase3e/OWNER_ACCESS_PROCEDURE.md) §2.
5. **Stage 4.0 assessment.** Codex's Stage 4.0 assessment, after the genuine human gates.

*(Dated, superseded: Root's earlier read-only probes at 2026-11-08 16:56:39 UTC found the same state before the
refresh.)*

### 0.10 B1 (future direction, not implemented)

The owner approves B1, a second, independently enrolled TOTP (§3), as a **future** direction only. A later implementation
would need:
- a new forward migration 0023+, with Root's exact SQL review;
- per-factor replay counters and a shared account-wide failure budget;
- an epoch bump and session revocation on add, remove and promotion;
- atomic promotion tested under concurrency;
- honest "practical, not provable" independence.

B1 must not unnecessarily delay September authoring once A2 is verified **and** the existing Stage 4.0 human requirements
are satisfied. No September lesson is produced in this A2 task.

---

*Dated history follows (2026-11-06 proposal, unchanged).*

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
