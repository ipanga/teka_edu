# Teka Edu — Phase 4 Stage 4.0 — A2 MFA recovery implementation report

Date: 2026-11-08. Author: Claude Code CLI (native Claude Max CLI; no Anthropic API, no SDK inference, no subagents), task
a2-native09, with Root's precision corrections applied in task a2-native09b, under Codex Root supervision. Written from
the Root-corrected private draft of task a2-native07b and from Root's actual receipts.

**Authoring state.** This report was prepared before the final documentation commit, for Codex Root's full review. That
commit's exact SHA and its exact-head CI result are bound by Root out of band after the commit (§3); this report
predicts neither.

**Overall verdict: PASS WITH BLOCKERS** (§18). The source, the local QA, the source exact-head CI and the canonical local
refresh are technically verified. **Stage 4.0 is NOT READY**: the genuine human MFA, access and acceptance gates are
open. Nothing in this report is the owner's acceptance of the implementation.

---

## 1. Executive summary

**Policy.** On 2026-11-08 the owner approved the A2 MFA recovery architecture as policy. B1 is a future direction only.
All-factor-loss recovery stays DISABLED.

**Implementation.**
- Claude Code CLI implemented A2 under Codex Root supervision, in one normal commit
  `14065276ceb470e509e97251af4bfbc34fca91fb` on `codex/phase4-a2-recovery` (parent `e038205…`), pushed as a new branch.
- The commit has exactly 37 Root-reviewed source and test paths.
- Not changed: no migration, no dependency, no workflow and no infrastructure file. The 47 frozen migration files and
  the accepted masked-TTY operator CLI triple are byte-exact.

**Verified (actual results).**

| Level | Result |
|---|---|
| Local technical QA | **PASS** (Codex Root's independent review of the actual evidence): unit 810, real PostgreSQL 721, browser E2E 73 + 2 + 2, 268 a11y rows, build, mail bundle, privacy and pedagogy PASS |
| Source exact-head GitHub CI | **PASS** (Root-verified): run 42503725501, job 128801746647, all 26 steps successful on exact `14065276…` |
| Canonical local app | **Refreshed, app only** (2026-11-08 18:22 UTC); outbox 0 before and after; DB and Mailpit untouched; Root's independent read-only post-refresh review **PASS** |
| Technical readiness for the owner's personal onboarding | **PASS**: the owner may begin §17. Nothing has been performed |

**Still open.**
- The owner has **not** accepted the implementation.
- R54 is technically mitigated for the defined cases, **not** fully resolved.
- R96: the owner's personal registration, MFA enrolment and provisioning participation are pending.
- Codex's Stage 4.0 assessment comes after those human gates.
- The final documentation commit containing this report, and its exact-head CI: a mandatory delivery gate (§3).
- No genuine account, credential, grant or lesson was created.

## 2. Owner-approved A2 policy

- **Who may recover, and how.** Staff, including the Editorial Owner and Superadmin, may recover a lost TOTP with the
  current password and a valid, unused A2 code.
- **Code requirements.** At least 128 CSPRNG bits; one-way digests only; single use, with protection against replay and
  brute force.
- **What recovery grants.** Only a narrow factor-replacement capability, never an administrative session.
- **What a successful replacement does.**
  - It revokes existing sessions and the old codes.
  - The new TOTP is verified before activation.
  - A new code set is shown once.
  - The user then re-authenticates with the new factor.
  - Privileged-action MFA and recent-authentication safeguards stay in force.
- **Legacy codes.** Staff self-recovery requires the A2 format, not the legacy format of about 59.54 bits.
- **All-factor loss.** Privileged recovery stays disabled. No password-only, e-mail-only, database-superuser,
  self-attestation, role-reprovisioning or undocumented bypass is allowed.
- **B1.** Approved as a future direction, not implemented. It must not unnecessarily delay September once A2 is verified
  and the Stage 4.0 human requirements are satisfied.
- **Boundaries.** No September or October lessons in this task. No production, Resend, SSH, DNS or TLS work.

Repository record: [`docs/phase4/RECOVERY_ARCHITECTURE_PROPOSAL.md`](docs/phase4/RECOVERY_ARCHITECTURE_PROPOSAL.md) §0;
[`docs/DECISIONS.md`](docs/DECISIONS.md) (2026-11-08); [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md) §2 item 18.

## 3. Git branch and commits

| Item | Value |
|---|---|
| Branch | `codex/phase4-a2-recovery` (new, from the accepted `e038205dc262b5d2b49970f24fbfcd33dedba62c`) |
| Source commit | `14065276ceb470e509e97251af4bfbc34fca91fb`, tree `80653a871526a1b9d1b5071d832ccfff999185b7`, one parent `e038205…`, « Implement approved A2 MFA recovery » |
| Content | 37 paths (27 modified, 10 added). The blob SHA-256 values equal Root's index approval, and the diff equals the reviewed staged diff |
| Push | A normal push of the new remote branch; the remote ref equals the commit. No PR, merge, amend, force or hook bypass |
| Source exact-head CI | **PASS**: run 42503725501, attempt 1, push, job 128801746647, all 26 steps (§11) |
| Owner's external edit | `TEKA_EDU_PHASE3E_PREAUTHORING_READINESS_REPORT.md` was never staged or committed; its bytes are preserved exactly |
| Final documentation commit | The ordinary commit that adds this report and the 12 updated documents. **It does not exist yet when this report is written** |

**Final documentation commit and its CI: a mandatory delivery gate.** A file cannot contain the hash of the commit that
contains it, and this report does not fake a future SHA or run. After the documentation commit and push, Codex Root
binds that commit's exact SHA and its exact-head CI result in its out-of-band delivery receipt and final response. No
pass of that CI is claimed here, and no follow-up commit is needed merely to record it.

## 4. Claude Code implementation tasks

**Attribution.**
- **Claude Code CLI** wrote all source, tests, fixture changes and documents. It ran every delegated application test,
  build and scan, and the app-only canonical refresh (§16).
- **GitHub Actions** executed the source CI.
- **Codex Root** planned, reviewed and independently verified, in a distinct read-only QA role. It ran its own
  verification commands: source and diff reviews, read-only database probes, CI artifact and job-log review, and Git and
  provenance checks. Codex did no application coding and executed no application tests.

Each task below up to a2-native09 ended with an actual exit 0 and an empty stderr, verified by Root. The exit of
a2-native09b, which applied the last corrections to this report, is recorded by Root outside the report.

| Task | Scope | Outcome |
|---|---|---|
| a2-native00 | Discovery and plan (no edits) | Root plan review: binding decisions D1–D5 and corrections C1–C8 |
| a2-native01 | Source and tests, code only | Unit 37 / 805, typecheck and lint PASS. An earlier test-fixture failure and two lint failures were fixed in the gate and kept as failed records |
| a2-native02 | Root's corrections (M1 / M2 mail, a flaky UUID audit order, a flaky random wrong-first-code, the rendered false branch) | 38 paths; unit 37 / 810; typecheck and lint PASS |
| a2-native03 | First runtime gate, targeted real PG | 84 targeted: 83 PASS, **1 FAIL**: the expiry-fixture setup was blocked by a frozen CHECK. The run stopped for Root's SQL review, as required |
| a2-native04 | The Root-pre-approved two-string fixture correction, then the full local runtime | All 11 invocations exit 0 (§11) |
| a2-native05 | Private evidence curation (35 files) and exact 37-path staging | The first private validator wrongly required 0 hits on the unsafe positive controls; it was corrected, and the failed output is kept |
| a2-native06 | One commit and a new-branch push | CI was in progress at the read |
| a2-native07 | Living documents and a private report draft | Documentation only. Two mandatory context files (`PROJECT_CONTEXT.md`, `docs/phase3b/BETTER_AUTH_2FA_REVIEW.md`) were only partly read; this was disclosed |
| a2-native07b | Root's documentation-review corrections; complete reading of all mandatory context files | Documentation only. The reading gap was closed before any edit (every chunk of the eight files read) |
| a2-native08 | App-only canonical local refresh | Two commands, both exit 0; outbox 0 before and after; Root's independent review PASS (§16) |
| a2-native09 | This report and the final 12-document update; exact staging for Root's review | Documentation only; complete chunked reading before any edit; no test or build rerun |
| a2-native09b | Root's precision corrections to this report and the current overlays (Root findings 13–22) | Documentation only; complete chunked reading before any edit; no test or build rerun |

Permission-layer denials ran nothing; each was replaced by a reviewed equivalent and is disclosed in its delivery.

## 5. Code and database changes

**Code changes.**
- **New modules.** `src/server/mfa/recovery-codes.ts` (pure A2 generation, digest, bank parse and consumption);
  `src/shared/recovery-code-format.ts` (shape rules shared with the browser); `src/server/mfa/operator-path.ts`
  (server-derived fixture gate).
- **Changed.** `src/server/mfa/service.ts` (recovery dispatch from the stored bank; a new A2 bank on every enrolment and
  replacement); `src/server/account/service.ts` (A2 regeneration); `totp.ts`; the contracts; the route; the UI copy
  (`MfaFlow`, `OneTimeCodes`, `AccountSettings`, `fr.ts`); `mail/catalog.ts` (M1 text, `teka-mail-v2`).
- **Tests and harness.** New and adapted unit, real-PostgreSQL and E2E tests, and the privacy-gate shapes.

**Database schema: unchanged.** There is no migration and no schema change; the 47 frozen files are exact.
- `backup_codes text` already holds the A2 bank.
- The existing purposes, notice kinds and grants are sufficient.
- The challenge lifetimes remain those of the frozen trigger: 10 minutes for sign-in, 15 minutes otherwise.
- **SQL in the change set.** The new and changed service code issues application SQL queries (for example the bank read
  and the compare-and-swap in `service.ts`), and the real-PostgreSQL suites contain test SQL. None of it is a migration
  or a schema change.
- **Later fixture correction.** After the first runtime gate, the only later fixture correction was exactly two
  timestamp strings in the expiry-fixture setup, reviewed and pre-approved by Root before execution.

## 6. Recovery-code security review

| Topic | As built |
|---|---|
| Code | 25 uniform `[a-z0-9]` symbols = 129.248125 bits, from the pinned maintained CSPRNG (Web Crypto, rejection sampling). 10 distinct codes, shown once as 5 groups of 5 |
| Storage | SHA-256(`teka-edu/recovery-code/v2`, account UUID, canonical code), hex. The bank is `teka-rc2$` + 0..10 strictly valid distinct digests; an empty bank is valid but exhausted. No plaintext, no reversible encryption, no key |
| Unkeyed | No secret hashing key is used. The codes' entropy (uniform, more than 128 bits) makes offline guessing against a digest computationally infeasible. Account, domain and version binding means a transplanted digest never verifies (tested). No protection against a trusted DB writer is claimed (R94) |
| Verify | Case-insensitive normalisation; a timing-safe comparison against every digest; the verifier is chosen from the stored bank. A corrupt bank tagged A2 is a counted generic failure. A staff bank that is not A2 (legacy, unknown or absent) gets 409 before any recovery-code comparison, with no code burnt and no failure counted. A non-staff unknown or unreadable bank is a normal counted failure |
| Single use | Compare-and-swap under the per-adult lock and the row lock. Replay is refused, and concurrent redemption has one winner. An actually rolled-back redemption leaves the code unconsumed (tested). A code consumed before an abandoned or rolled-back replacement stays burnt. A lost COMMIT response is an unknown outcome, not a rollback (§9) |
| Budgets | 5 attempts per challenge; 10 account failures give a 15-minute lock, during which a valid code is refused and not consumed; route limit 10 per 5 minutes per account |
| No access | The challenge is not a session. Independently authenticated earlier sessions last until a successful replacement revokes them |
| Trust bound | A trusted DB writer can fabricate application state (R94). No cryptographic resistance to a DB superuser is claimed |

## 7. Legacy compatibility handling

- **Legacy bank.** 10 × 10 case-sensitive `[A-Za-z0-9]` codes, about 59.54 bits, stored encrypted.
  - For non-staff adults the legacy bank keeps working, through the unchanged decrypt path, and a legacy remainder stays
    legacy.
  - For staff, a bank that is not A2 (legacy or unknown) is refused with 409 after the password step, the per-account
    route limit and the challenge validation, but **before** any recovery-code comparison: no code is burnt and no
    failure or attempt is counted. Staff must regenerate an A2 set while a factor still works.
- **No conversion.** A legacy bank is never converted, and there is no hash upgrade.
- **Every new bank is A2.**
- **Operator path.** The legacy operator flows are open only on the server-derived `fictional_fixture` database class
  with `.test` addresses. They are refused on `canonical_rehearsal` (proven on real PG), on `canonical_local` and on
  `closed`.
- **Operator CLI.** The accepted masked-TTY operator CLI triple is unchanged: static allow-listed errors, no
  address-bearing arguments, no raw SQL errors. It is fixture residue, never a genuine emergency mechanism.

## 8. Authentication and MFA verification

**The 20 owner-mandated cases.** Sources: the A2 real-PG suite `tests/integration/mfa-a2-recovery.test.ts` (21 tests;
"PG" below), the default E2E `tests/e2e/mfa.spec.ts` ("E2E") and the full suites. All passed locally (a2-native04 runs
1, 2 and 6) and in the source CI. Titles are quoted from the source. *Where a title says "BEFORE any check", the check
meant is the recovery-code comparison; the password, route-limit and challenge checks run first.*

| # | Case | Named tests |
|---|---|---|
| 1 | Correct password + valid A2 code | PG, per role (`superadmin`, `editorial_owner`, `pedagogical_admin`): "correct password + valid A2 code -> a recovery challenge ONLY (no session, no bump, no privilege), audited and notified without any code"; PG "A2 bank + a valid operator authorisation row: STILL a recovery challenge (Root D4) …" |
| 2 | Invalid password | PG "wrong or stale password: no challenge, no cookie; a password reset kills a pending recovery challenge for good" |
| 3 | Invalid recovery code | PG "invalid codes (never issued, malformed, legacy-shaped on an A2 bank, another account's code) -> 401 counted; the 5th burns the challenge; accepted variants match"; PG "a corrupt A2 bank fails closed …"; PG "a bank copied to another account never verifies … (account binding)" |
| 4 | Expired challenge | PG "expired challenges: an expired sign-in challenge converts nothing (code intact); an expired recovery challenge opens nothing (the used code stays burnt)" (first proof after the approved fixture correction) |
| 5 | Reused code | PG "a used code is refused on a new challenge (replay), counted" |
| 6 | Concurrent code redemption | PG "concurrent redemption of one code on 5 and then 2 parallel challenges: exactly one conversion each time" |
| 7 | Brute-force protection | PG "brute force: 10 account-wide failures lock MFA for 15 minutes; a VALID code is then refused and NOT consumed; the route limit also applies"; E2E "codes: wrong, expired and replayed refused; 5 attempts burn a challenge; 10 failures lock the account …" |
| 8 | Legacy code rejection for staff | PG "legacy staff bank: refused BEFORE any check; regeneration while the factor works issues an A2 bank, which then self-recovers (the legacy codes die)"; PG (sealed rehearsal) "a LEGACY staff bank with a valid authorisation row is refused BEFORE any check there …" |
| 9 | Successful new TOTP enrolment | PG "full replacement (Superadmin) …"; E2E "lost factor: a staff member self-recovers with a CURRENT (A2) recovery code and no operator, replaces the factor, and signs in with the NEW one …" |
| 10 | Failed new TOTP verification | PG "a wrong first code of the new application: 401 counted, old factor intact and still signing in, used code stays burnt; 5 failures burn the recovery challenge"; E2E "staff enrolment: … wrong first code keeps it …" |
| 11 | Atomic factor replacement | PG "a failed COMMIT of the replacement keeps the old secret, bank, sessions and epoch; the already consumed code stays consumed; a retry completes" (an injected commit-time failure that PostgreSQL actually rolled back) |
| 12 | Session and step-up revocation | PG "full replacement (Superadmin): sessions of two devices and an unconsumed step-up revoked, epoch +1 …" |
| 13 | Recovery-code rotation | PG full replacement ("rotation to a new A2 bank") and the legacy→A2 regeneration test; E2E "former staff … regenerated codes invalidate the old ones …" |
| 14 | No privilege from a recovery challenge | PG per-role tests ("no session, no bump, no privilege"); PG full replacement ("a privileged action still needs a fresh step-up") |
| 15 | No account access while replacement is incomplete | PG wrong-first-code test (old factor still the only one); PG full replacement; E2E lost-factor journey |
| 16 | No MFA bypass when all factors and codes are lost | PG "all factors and codes lost (exhausted A2 bank, no authorisation): every route refuses; no bypass of any kind"; PG (sealed rehearsal) "an operator authorisation row is DENIED there (no replacement with or without a legacy code), while the A2 possession path still works; operatorPath is false" |
| 17 | Staff, parent and editorial regression | Full real PG 38 files / 721; default E2E 73, editorial E2E 2, canonical-rehearsal E2E 2 |
| 18 | Secret redaction and privacy | Runner scans 0 hits (§12); integration privacy gate; 3 Playwright privacy gates; mail bundle; 20 MFA a11y rows without media |
| 19 | Database rollback and concurrency | PG "a rolled-back /mfa/recovery leaves the code unconsumed, the challenge unconverted, no cookie and no mail …"; the failed-COMMIT replacement test; the concurrency test; PG "a recovery-code regeneration elsewhere (explicit epoch bump) kills a pending recovery challenge for good"; the full-suite lock and race files |
| 20 | Fresh sign-in with the new TOTP | PG full replacement ("fresh sign-in needs the NEXT code of the new factor"); E2E lost-factor journey ("signs in with the NEW one") |

**What was printed.** The source CI's verbose Vitest output printed all 21 A2 titles individually. Locally, Vitest's
default reporter printed 17 of them; four passed tests were counted in the 21 / 21 total but not printed by name there
(`pedagogical_admin: correct password …`, `all factors and codes lost …`, `a rolled-back /mfa/recovery …`, and the
sealed-rehearsal `a LEGACY staff bank …`). No printed log is claimed beyond that.

**Proof distinctions.**
- **U1 is UI rendering only.** In `mfa.spec.ts` ("UI-ONLY RENDERING CHECK"), a scoped synthetic 409 is supplied after the
  real server answered 401. It is not backend proof and not canonical proof.
- **The backend proof** that an operator row is denied comes from the sealed `canonical_rehearsal` real-PG test, where
  A2 also works.
- **The mail test** uses a synthetic v1-labelled fixture row. It does not execute the archived v1 renderer.

## 9. PostgreSQL and concurrency tests

- **Suites.** The A2 file passed 21 / 21. The full real-PG suite passed 38 files / 721 locally (10 983 registered
  values, 0 hits) and in CI (38 / 721).
- **Concurrency.** One code redeemed concurrently on 5 and then 2 parallel challenges: exactly one winner each time.
- **Tested rollbacks.**
  - A failure injected before COMMIT on `/mfa/recovery` rolled it back: the code stayed unconsumed, the challenge was not
    converted, and there was no cookie and no mail.
  - A commit-time failure injected on the replacement (a deferred check that fails at COMMIT) was actually rolled back by
    PostgreSQL. The server answered `500 unknown_outcome`. The test then verified that the old secret, bank, sessions
    and epoch were kept, that the already-redeemed code stayed consumed, and that a later retry completed.
- **A genuinely uncertain COMMIT outcome is a different case.** A lost or uncertain COMMIT response is answered `500
  unknown_outcome`.
  - The error response sets no new MFA or session cookie and confirms nothing.
  - That failed request does not dispatch an after-commit notice.
  - It is **not** a promise of rollback, and it does not mean the replacement did not happen. If the transaction did
    commit, its staged token-free notice intent may exist in the outbox and can be dispatched later; no claim is made
    that no notice record exists.
  - The client never re-sends automatically (the existing no-blind-retry behaviour, unchanged) and reconciles with a
    fresh read or a fresh sign-in.
  - That network-loss case was not simulated; only the server-side refusal paths above were tested.
- **Regeneration** kills a pending recovery challenge.
- **Locks.** The lock-inventory unit test was extended.
- **Data isolation.**
  - Every database newly created by the runs (disposable `teka_test_*` / `teka_e2e_*` run databases) was dropped.
  - The five pre-existing databases were preserved with unchanged fingerprints, not dropped: `teka_dev`
    (`canonical_local`), the retained synthetic rehearsal database `teka_e2e_editorial_rehearsal`, the two retained Root
    QA databases, and `postgres`.
  - `teka_dev` was not written: the canonical guard refused it, and its fingerprint is unchanged.
- **Failure history.** Native03 recorded one FAILED expiry-fixture arrangement: a single expiry shift broke the frozen
  CHECK, and the active CHECK was not bypassed. Root reviewed the dual `created_at` / `expires_at` 20-minute shift and
  pre-approved it before execution. It was applied as exactly 2 strings, with no assertion, constraint or trigger
  changed. Every later run passed.

## 10. Independent Codex QA findings

Root reviewed every gate. Its binding findings, all resolved in source before the commit:

**Plan review**
- **D1–D5.** Format, digest, no migration, A2 precedence, budgets.
- **C1.** All-factor-loss fail-closed, server-gating the operator path to fixtures.
- **C2.** UI truth in every state.
- **C3.** Exact test-secret registration.
- **C4.** Strict A2 bank validation.
- **C5.** The mandatory tests, including the sealed-rehearsal denial.
- **C6.** Root withdrew its own incorrect one-minute TTL reading.
- **C7.** The branch.
- **C8.** No premature status claims.

**Mail**
- **M1.** The `mfa_recovery_requested` notice made a false operator promise.
- **M2.** `teka-mail-v2`, with every active v1 job of any kind failing closed.
- **M3.** Full reading before change.

**Native01 review**
- A flaky UUID audit order.
- A flaky random six-digit wrong-first-code.
- Static copy alone was not enough: the false branch had to be rendered.

**Runtime**
- **Expiry fixture.** The expiry-fixture SQL correction was approved before execution.
- **Privacy evidence.** The Native04 whole-tree copies included 31 historical files, among them an old registry. That
  registry was not read and is not covered by any claim. It led to the curated 35-file bundle.

**Index.** All 37 blobs exact.

**Source CI (Root, 2026-11-08 18:04 UTC).** PASS from the actual run, job log and official artifact (§11). Root also
recorded the audit messages in order and made no zero-advisory claim.

**Canonical refresh (Root, 2026-11-08 18:33 UTC).** PASS: all 1220 expected worktree files exact; the manifest's log
hashes exact; the outbox and binding empty before the `up`; Root's original read-only probes repeated independently;
the five database role / privacy facts equal before, after and to Native04; the recorded metadata of the 27 other
containers exact and the volume inventory (names) unchanged, with no byte-level volume-content check; the app replaced and healthy with its hardening, loopback-only port 3006 and the canonical environment;
anonymous HTTP PASS; the served bundle supports the A2 source; the build digest matches the runtime image.

**Documentation review (Root, read-only; no application defect found).** Corrections applied in a2-native07b and
a2-native09, with no code, test or SQL change:
- the scoped rollback vs unknown-COMMIT-outcome statement, and its precise notice scope (§9);
- the legacy refusal ordering (before recovery-code comparison, not before the password, challenge and rate checks);
- the current AUTHENTICATION_SECURITY §6 lost-factor contract (no session, no other administrator, all-factor loss
  disabled), with the Phase 2B text kept only as dated history;
- the unkeyed-digest rationale (entropy, no secret key) and the per-bank failure accounting;
- the SQL, database-cleanup and fixed-constant statements of the draft;
- the final verified statuses in every current overlay, with history kept dated;
- the local pinned-PDF verification distinguished from the CI skip (§11).

Native07 read two mandatory context files only partly, and disclosed it; a2-native07b and a2-native09 read every
mandatory file completely before any edit. That is a correction made during Root's review, not a claim of earlier
compliance.

**Root's QA is not owner acceptance.**

## 11. Local and GitHub Actions results

**Local results (actual, a2-native04; Root-reviewed).** Every run reports retry 0 and no skipped, flaky or erroring
tests.

| Check | Result |
|---|---|
| Typecheck, lint | PASS |
| Unit | 37 files / 810 |
| Real PG | 38 files / 721 (A2 21) |
| Integration privacy gate | ok in both modes |
| Build | Next.js 16.4.3, 24 / 24 pages |
| Mail bundle | The scanner's selected markers only: 41 client files with 0 selected-marker hits, and 0 server files matching the selected Resend SDK markers. This is a marker scan, not an exhaustive proof that the SDK is absent; Resend's not-wired / not-activated status rests separately on source-import review |
| Default E2E | 73 (3201 registered values, 0 hits) |
| Editorial E2E | 2 (1156 / 0) |
| Sealed `canonical_rehearsal` E2E | 2 (1094 / 0) |
| Accessibility | 9 fresh files, 268 rows: default 216, editorial 32, rehearsal 20. All have 0 overflow and 0 axe violations; the MFA rows have no media |
| `npm audit` | Production 4 moderate, full 14 moderate, 0 high / critical. Not a zero-advisory claim (R28) |
| Pedagogy | `pedagogy.py check --require-sources`: baseline 19 / 19, manifest 18 / 18, **3 / 3 pinned official source PDFs verified**, validate 57 / 57, Codex checker 35 / 35: PASS |

**GitHub Actions on `14065276…` (actual; Root's independent verification).**

| Item | Result |
|---|---|
| Run | 42503725501 (https://github.com/ipanga/teka_edu/actions/runs/42503725501), attempt 1, event push, workflow `.github/workflows/quality.yml` |
| Binding | `head_sha` `14065276ceb470e509e97251af4bfbc34fca91fb`, branch `codex/phase4-a2-recovery`; all three Playwright reports record the same commit |
| Job | 128801746647: conclusion success, **all 26 steps successful** |
| Unit | 37 files / 810 passed |
| Real PostgreSQL | 38 files / 721 passed |
| Browser | default 73, editorial 2, canonical-rehearsal 2: each 0 skipped, 0 unexpected, 0 flaky; every actual result passed with retry 0 |
| Accessibility | 268 rows in 9 files at 360 / 390 / 768 / 1440 |
| Report environment | every `webServer.env` value redacted (11 / 12 / 12) |
| Artifact | 13627144963, ZIP 23 178 bytes, SHA-256 `76b0e890bee236e5b311a1f0e371bba4030301776085de09a213bc440ecd0524`, equal to GitHub's official digest; never extracted or executed by Root |
| Audit | install summary 14 moderate (full tree); production audit (`--omit=dev`, fails on high / critical) 4 moderate, 0 high / critical. Not zero advisories |
| Pedagogy | baseline 19 / 19 and manifest 18 / 18; validate 57 / 57; Codex checker 34 / 35 with `references.pinned_official_pdf_hashes` **SKIPPED** (the git-ignored PDFs are not downloaded in CI); result PASS with the source-hash verification skipped |

**Local versus CI pedagogy.** The three pinned official PDFs were verified **locally only**, with `--require-sources`.
CI intentionally skips the pinned-PDF hashes; its baseline and both validators do run. The local 3 / 3 result is not a
CI verification of the PDFs.

**Final documentation head CI.** Not run when this report was written; a mandatory delivery gate bound by Root out of
band (§3). No result is claimed.

## 12. Privacy and secret-exposure controls

- **Authorised code exposure.** Raw codes exist transiently in server memory, only to be generated, hashed and returned
  once (and, when one is typed for recovery, to be normalised and hashed for the comparison); only digests persist. The authorised display is the one-time no-store response and the
  owner's own page. No raw code is intentionally logged, stored, e-mailed, put in a URL, an error, an audit row or a
  notice. The scan results below keep their stated scope.
- **Audit metadata.** Format, path, remaining count and staff flag only.
- **Test secrets.** Every test-generated code, digest, bank and variant is registered before use. Only boolean
  assertions are made on live values. The MFA a11y rows have no media.
- **Privacy gates.** 3 Playwright privacy gates passed, each with 48 / 48 checks: the guarded controls had 0 hits and
  the unsafe positive controls had 12 each, as intended.
- **Scoped scan.** 0 hits for the registered values and for the 4 local `.env.phase3e` credential values across the 35
  curated evidence files; the positive control matched 4 / 4. This is **not** a claim that every historical archive is
  clean (the 31 older whole-tree files, including an old registry, were not read).
- **CI.** Every Playwright report environment value redacted; the artifact holds JSON reports only.
- **Documentation gates.** The hygiene scans of the added documentation lines are recorded in each gate's private
  delivery; this report contains no code, key, setup URI, digest of a secret, address or personal identifier.
- **Operator CLI.** Masked TTY only, no address argument, allow-listed errors.
- **Genuine owner material.** No agent handled the genuine owner's password, OTP, setup key or recovery codes.

## 13. Remaining vulnerabilities and limitations

The A2 residual limits are tracked in R98 of [`docs/RISKS.md`](docs/RISKS.md). The list below also includes test,
runtime and pre-production limitations that are tracked elsewhere (for example R28 and R90).
1. **One secret.** The password and a code kept together collapse to one secret.
2. **No out-of-band alarm.** A local Mailpit notice is not an independent alarm; Resend is inactive.
3. **Lock-out DoS.** A password holder can trigger the 15-minute lock.
4. **Format reveal.** The staff 409, answered before any recovery-code comparison (after the password, route-limit and
   challenge checks), reveals an A2 vs non-A2 bank format to a password holder (low).
5. **Burnt code.** A code is burnt before an abandoned replacement.
6. **Lost v1 notices.** v2 abandons any active v1 job of any kind; on the canonical `teka_dev` the outbox was 0 before
   and after the refresh.
7. **Unchanged CLI notice.** The unchanged CLI `mfa_replacement_authorized` notice could be staged for a `.test` account
   on a canonical-class database, while the runtime refuses the authorisation there.
8. **Trusted DB writer.** R94.
9. **Phishing.** TOTP is not phishing-resistant.
10. **Legacy staff codes.** Staff holding only legacy codes are locked out if they lose the factor.
11. **Old fixed codes (test limitation).** Some pre-existing, unrelated accepted suites still use a fixed all-zero
    six-digit constant as a "wrong" code against random secrets. If a random secret happens to make that constant valid,
    the negative test fails intermittently: a false **failure**, never a false pass. The new A2 wrong-first-code fixture
    was made deterministically invalid; the pre-existing fixtures were deliberately preserved.
12. **CI coverage.** Chromium only (R90). Production audit findings are not zero (R28).
13. **Unknown outcome.** A lost or uncertain COMMIT response is `500 unknown_outcome`. The replacement may have happened,
    and its notice intent may later be dispatched; no rollback is implied; there is no automatic re-send (§9, R98 item 11).
14. **Canonical image provenance.** The canonical image carries no source-SHA label; its binding is by exact build-input
    checks and an A2-only bundle string (§16). The previous image is no longer inspectable, so a rollback would need a
    reviewed rebuild.
15. **v2 not exercised on canonical.** No mail was produced on the canonical app; the v2 template is covered by tests.

## 14. B1 deferred scope

B1 is approved as a future direction only and was not implemented. A later implementation would need:
- a separate secondary-TOTP table or a generalised qualification;
- a forward migration 0023+ with Root's exact SQL review;
- per-factor replay counters and a shared failure budget;
- an epoch bump and revocation on add, remove and promote;
- atomic promotion tested under concurrency;
- honest "practical, not provable" independence, on separate devices with separate backups.

B2 (passkeys) still needs a dependency, assurance and SQL review. B1 must not unnecessarily delay September once A2 is
verified and the Stage 4.0 human requirements are met.

## 15. All-factor-loss lockout status

Recovery after all-factor loss is **DISABLED**, intentionally. With the password available but no valid code and no
independent authenticator, every route refuses: tested on real PG, including the sealed-rehearsal operator-row denial.

There is no password-only, e-mail or Mailpit, operator, DB-superuser, self-attestation, role-reprovisioning or
undocumented route. Containment: an audited 409 with a token-free notice; an owner-personal password reset if compromise
is suspected, which grants no MFA; editorial work stops. Nothing here claims that DB-superuser power is technically
absent (R94).

## 16. Canonical Owner Access readiness

**Technical readiness: PASS. Stage 4.0: NOT READY.**

**Canonical refresh (actual, a2-native08, by Claude Code; app only).**
- **Before.** Read-only probes run with Root's literal SQL at four phases (`pre`, `pre2`, `prebuild`, `preup`): `teka_dev`
  `canonical_local`, PostgreSQL 17.11, 59 counts as expected, 48 application tables empty, the 23-entry journal exact,
  the projection exact, and **`mail_outbox` with 0 rows of any status**.
- **Commands.** Exactly two, from the repository directory, both exit 0: the three-file `… --profile app build app`, then
  `… up -d --no-build --no-deps app`. No migrate, reset, account, session, mail or MFA action.
- **Result.** New container `f8114172349c…`, image
  `sha256:1e3471768154d0d70dff8202f488cb52a5c4c288fa1f07db1b244d390cfe873b` (created 2026-11-08 18:21:26 UTC), started
  18:22:03 UTC, healthy, restart count 0. Hardening preserved: read-only root, tmpfs `/tmp`, `cap_drop: ALL`,
  no-new-privileges, user `node`, port 127.0.0.1:3006 only. Environment: `local`, origin `http://localhost:3006`,
  Mailpit, `canonical_local`, runtime role `teka_app` on `teka_dev`, no forbidden key.
- **Preserved (as actually checked).**
  - **Containers.** 28 containers before and after. All 27 non-app container records, the DB and Mailpit included,
    match on the recorded metadata fields: id, image, status, start and finish times, exit code, restart count, health
    and port bindings.
  - **Volumes.** The volume inventory (the list of volume names) is unchanged. No byte-for-byte check of volume contents
    was performed.
  - **Database.** Read-only probes only, as listed under "Before" and "After". The recorded fingerprints of the five
    databases, the role digest and the log-privacy fact are equal before and after. These are the recorded fingerprints
    and counts, not a byte hash of the data volumes or of every retained row.
- **After.** The same counts, empty tables, journal and projection; outbox 0. Anonymous HTTP: `/connexion` and
  `/inscription` 200 with the canonical notice « Préparation éditoriale locale · compte adulte personnel · données
  d’enfants fictives uniquement » and native POST forms; `/pedagogie` 303 to sign-in; no cookie set; restrictive
  security headers.
- **Source binding, honestly scoped.** The image carries **no** source-SHA label, and none is claimed. The binding to
  `14065276…` rests on: the 37 A2 source blobs (worktree and HEAD), every other baseline file, package, lock, Dockerfile,
  `.dockerignore` and compose files byte-exact before and after the build, the only dirty files being Markdown documents
  excluded from the build context; and an A2-only copy string in the served client bundle that is absent at the parent
  commit.
- **Root's independent review (2026-11-08 18:33 UTC): PASS**, including its own repeated original read-only probes.
- **Disclosed.** The first Docker-inspect snapshot was incomplete (a missing optional key); it was corrected and the
  original kept. Image commands did run (the build, `docker image ls` and `docker image inspect`), but **no
  image-removal or prune command** ran. After the build replaced the tag, the previous image `9bc2343f…` is no longer
  inspectable, so a rollback would need a reviewed rebuild.

**Current canonical state.** 0 accounts, factors, grants and sessions in `teka_dev`. The private local inbox Mailpit is
at `http://127.0.0.1:8029`.

**Still required for Stage 4.0.** The owner's personal steps (§17); the owner's acceptance of the implementation;
Codex's Stage 4.0 assessment.

## 17. Exact next human actions

The technical gates are confirmed: source CI PASS, canonical refresh done, Root's read-only checks PASS. The owner may
begin. **No agent performs, watches or records these steps.**

> **Never share or expose secrets.** Never type, paste, photograph, screenshot or record the password, a 6-digit code,
> the setup key or QR code, or a recovery code into a chat, an e-mail, a screenshot, a recording, or a shared or
> untrusted document. **Allowed and intended:** your own private, controlled offline backup of the recovery codes
> (on paper, or in your own password manager; step 4). Nobody may ask to see the codes, and no agent observes or
> records them. There is no emergency or role-reprovisioning bypass.

1. **Owner, alone, in your own browser.** Open a fresh tab, or reload, at `http://localhost:3006`.
   - Check that the top strip reads « Préparation éditoriale locale · compte adulte personnel · données d’enfants
     fictives uniquement ». If it reads « Version locale de test … », you are on the wrong app: stop.
   - Choose « Créer un compte » and enter **your own** address and **your own** password.
2. **Owner, same computer.** Open the private local inbox `http://127.0.0.1:8029`, open « Confirmez votre adresse » and
   follow its link. This is local development verification only: it is **not** proof that you own an external mailbox.
3. **Owner present, at a terminal opened in the repository folder `/Users/Apple/Documents/AppDev/Flutter/teka_edu`.**
   This is the normal initial `editorial_owner` grant. The trusted operator who runs it may be you personally; no second
   human is required. It is not a recovery route: after all-factor loss, self-attestation or re-provisioning never
   restores access (§15).
   - Run this command, on one line, in an interactive terminal (it has no `-T`, so the masked entry works):
     ```
     docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml --profile tools run --rm tools npm run operator:provision-editorial -- --role editorial_owner --reason "<raison>" --operator "<nom de l'opérateur>"
     ```
   - **The two quoted labels are placeholders.** Replace `<raison>` and `<nom de l'opérateur>`, keeping the quotes,
     with meaningful **non-secret** labels (1 to 300 and 1 to 120 characters). They are recorded in the grant and the
     audit, so never use an e-mail address, a password or a code. Keep every other part of the command unchanged.
     A valid example, with the same command and flags:
     ```
     docker compose -p teka-edu-phase3e --env-file .env.phase3e -f compose.yaml -f compose.phase3e.yaml --profile tools run --rm tools npm run operator:provision-editorial -- --role editorial_owner --reason "Attribution initiale du rôle editorial_owner" --operator "Propriétaire du projet"
     ```
   - When asked, type your address into the **masked** prompt. Never put the address in the command line. Ctrl+C
     cancels before anything is sent to the database.
   - This first run is a **DRY RUN**. Check that it reports `canonical_local` and that exactly one account matched.
   - Then repeat the same command with `--execute` added at the end. Re-type the address (masked again). Only because
     you, the account holder, are present and chose this account, copy this participation statement exactly:
     « La personne titulaire de ce compte participe maintenant et a choisi elle-même ce compte. »
   - A refusal prints only a short code and a fixed explanation.
4. **Owner, alone.** Sign in. The site asks you to enrol an authenticator.
   - Scan the code with **your own** authenticator application and enter its first code.
   - The site shows **10 A2 recovery codes, once** (25 lowercase letters and digits in five groups of five; case does
     not matter when typed). Store them offline yourself (on paper, or in your own password manager), **away from the
     phone** that holds the authenticator. They will not be shown again.
5. **Owner, alone.** After enrolment the site signs you out. Sign in again, fresh, with your password and the **NEXT**
   code of your new authenticator, then open `/pedagogie`. Each editorial decision asks again for your password and a
   new code.
6. **Reviewer (Codex), later and only with your participation.** Verify authenticated Editorial Owner access from
   **non-secret** facts only (read-only counts and page states), never from credentials.

**Agents stop here**, before any genuine provisioning or credential entry. No September lesson is produced in this task;
genuine September work starts only after Stage 4.0 passes.

## 18. Overall verdict

**PASS WITH BLOCKERS.**

- **Passed (actual, technically verified).** The A2 implementation; local QA (Root-reviewed); the source exact-head CI
  run 42503725501 (Root-verified); the app-only canonical refresh with Root's read-only PASS; technical readiness for
  the owner to begin the personal onboarding.
- **Blockers.**
  - The final documentation commit containing this report and its exact-head CI: a mandatory delivery gate, bound by
    Codex Root out of band after the commit (not claimed here).
  - The owner's personal onboarding (R96): registration, MFA enrolment, provisioning participation.
  - The owner's acceptance of the implementation.
  - R54 full resolution (technically mitigated for the defined cases, not resolved).
  - Codex's Stage 4.0 assessment.
  - The pre-production requirements (R28, R90 and the other production gates).

| Item | Status |
|---|---|
| Owner A2 policy | APPROVED |
| Local technical QA | PASS |
| Source exact-head CI | PASS (Root-verified) |
| Canonical local refresh | DONE, Root read-only PASS |
| Technical readiness for owner onboarding | PASS |
| Implementation owner acceptance | PENDING |
| R54 | technically mitigated, not fully resolved |
| R96 | owner personal steps pending |
| All-factor loss | DISABLED |
| Stage 4.0 | NOT READY |
| B1 | deferred (future direction only) |
| Production readiness | NOT claimed |
