# Better Auth 1.7.13 two-factor — pinned-source review and 3B.3 integration proposal

> **Dated note (2026-11-08, Phase 4 Stage 4.0, owner-approved A2; authoring state: prepared before the final documentation commit for Codex Root's review). Two kinds of statement in this document must not be conflated.**
>
> **(1) Facts about the pinned library.** §1, including §1.3 encryption and §1.4 backup codes, describes `better-auth` 1.7.13 / `@better-auth/utils` 0.5.1 as pinned. These remain **true statements about the library** and are not changed: its generator gives 10 × 10 case-sensitive `[A-Za-z0-9]` codes (about 59.5 bits each), and they are stored reversibly encrypted. No library version, option, keyring or format changed.
>
> **(2) Teka's application overlay.** Since source commit `1406527` (`codex/phase4-a2-recovery`), **Teka no longer uses the library's code format for any new bank**. Enrolment, replacement and regeneration write an **A2** bank:
> - 25 uniform `[a-z0-9]` symbols per code (129.248 bits), drawn by the library's `generateRandomString` CSPRNG;
> - case-insensitive input;
> - SHA-256 digests bound to domain, version and account UUID, stored as `teka-rc2$` + 0..10 digests;
> - no plaintext and no decryption.
>
> Teka's own legacy decrypt path (`src/server/mfa/totp.ts`) is kept only for existing **legacy** banks of **non-staff** adults. A staff bank that is not A2 (legacy or unknown) is refused with 409 after the password step, the route limit and the challenge validation, but before any recovery-code comparison (no code burnt, no failure counted). There is no legacy-to-A2 hash conversion. The plugin's backup-code endpoints stay 404 and are never called (§8).
>
> **(3) §6.1 is superseded for staff.** The §6.1 staff rows ("only if an operator authorisation exists") are the 3B.3 design record. For staff holding an A2 bank they are superseded by the owner's A2 amendment ([recovery architecture §0](../phase4/RECOVERY_ARCHITECTURE_PROPOSAL.md); [AUTHENTICATION_SECURITY §5a](../architecture/AUTHENTICATION_SECURITY.md)).
>
> **Status:**
>
> | Level | Status |
> |---|---|
> | Owner policy | **APPROVED** |
> | Local technical QA | **PASS** (Codex Root) |
> | Exact-head CI | **PASS** (Codex Root verified run 42503725501, all 26 steps, on exact `14065276…`) |
> | Canonical app | **Refreshed, app only** (2026-11-08); Root's read-only post-refresh review **PASS** |
> | Owner acceptance of the implementation | **Pending** |

> **Current status (2026-10-27, batch3-final-docs-stage-01):** the MFA design and as-built record below are unchanged; the review of the as-built record is complete (Codex's backend review, actual HTTP probes I1–I6, Root's final QA). The source CI run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) on exact `ae5fce2` **succeeded**, all 21 steps (unit 278, real-PG 388, privacy gate 36, remote E2E 60, in which the MFA specs ran remotely for the first time; [Root receipt](evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json)). The failed runs 40453505332 and 40459158973 stay FAILED and not rerun. Final verdict PASS WITH BLOCKERS (local development). Staff functions stay unavailable (`STAFF_FUNCTIONS_AVAILABLE=false`). Not owner-accepted.
>
> **Earlier status (2026-10-27, batch3-rate-storage-final-package-00; history):** the MFA design and as-built record below are unchanged. No two-factor, session, step-up or epoch code changed.
> - **CI.** The repair-head CI run 40459158973 on `5173dbc` **FAILED** at integration (370 / 1 / 371) because of an auth rate-limit storage race (B3-RATE-LIMIT-FIRST-INSERT-RACE), not MFA verification. Build, privacy gate and E2E were skipped. Not rerun.
> - **Pinned-source note (rate limiter).** In the pinned Better Auth 1.7.13 source, `getRateLimitStorage` returns `options.rateLimit.customStorage` first when present. Its documented contract is `consume(key, { window, max }) → { allowed, retryAfter }`; the library still resolves the key (`<ip>|<path>`), the rules, `customRules` and the 429. The bundled database wrapper prunes table-wide (`lastRequest < now − longestWindow`) and swallows prune errors.
> - **Change.** Source `7eb0fffc…`, committed and pushed as `ae5fce2` after Root's actual-index review, uses that documented hook (`src/server/auth/rate-storage.ts`) with opaque `native:v1:` keys and a target-row-only UPSERT, plus an L0 family lock in the wrapper ordered **before** L2 and the session/proof locks, including in change-password. There is no library patch, version change or env switch. Details: [`SECURITY.md`](SECURITY.md) §12.
> - **L0 as built.** L0 is now the transaction-scoped **family advisory lock** (`pg_advisory_xact_lock` on one of 9 constant route families), not a row lock. This supersedes the "one rate-limit row" label of L0 in the §5.4 lock inventory below, which is kept as the design record. The `ae5fce2` commit message's phrase "single-row (L0)" is inaccurate in the same way; only the storage step touches a single (target) row.
> - **Refusal `retryAfter`.** On the singleton pool instance (direct handler calls only), the refusal SELECT is a separate statement and may observe a changed timestamp; no one-direction bound is established, and the value is only clamped to ≥ 1. Through the supported runtime wrapper it runs in the same transaction under L0 (SECURITY.md §12).
> - **Verified:** Root's final local QA passes: unit 278, real-PG 388, privacy gate 36, probes, and a single full E2E run of 72 (including the MFA specs; 0 skipped / flaky / unexpected) with 216 fresh a11y audits, including 12 no-media MFA audits. The actual result of CI run 40471883176 on `ae5fce2` was then pending, with no pass inferred (since succeeded, see above). Staff functions stay unavailable. Not owner-accepted.
>
> **Earlier status (2026-10-27, batch3-package-final-docs-02; history):** the MFA design and as-built record below were unchanged since `2ab86882…`.
> - **Commits.** The implementation is committed as `e1808ea`. Its CI run 40453505332 **failed** at the integration privacy gate. That was a test-output redaction issue (B3-CI-GITHUB-ANNOTATION-REDACTION), not MFA behaviour. The observed exposure was a NONSECRET sentinel only; the gap could have affected credential-bearing failed assertions; no real credential leak was observed or is claimed.
> - **Repair.** The repair (three test-infrastructure files) is committed as `5173dbc`, giving source `151ee638…`.
> - **QA.** Root's fresh full QA on that source passed (history): unit 276, real-PG 371, a single full E2E run of 72, 216 a11y audits including the 12 no-media MFA audits, and the privacy controls. Operator identity verification was SIMULATED locally with fictional fixtures; notices were checked in local Mailpit only.
> - **CI.** The repair-head CI run 40459158973 was then in progress (superseded: FAILED, see above).
> - **Acceptance.** Staff functions stay unavailable. Not owner-accepted.
>
> The "Final QA" note below is earlier history: its "implementation commit, remote CI pending" wording is superseded.
>
> **Final QA (2026-10-27; history):** the 3B.3 backend and French UI passed Codex's final source/UI review (`codex-batch3-final-source-ui-review.json`) on the frozen 296-file source `2ab86882…`: one full E2E run 72/72 (0 skipped, 0 flaky), privacy gate PASS, 216 accessibility/layout checks PASS, manual browser QA complete. The real-PostgreSQL suite (371 tests, 23 files, 0 skipped) ran on the earlier snapshot `86ec8e7e…`; backend files are hash-identical since, and it was not re-run on `2ab86882…`. B3-LOGIN-RESET-RACE was reconfirmed closed on the actual HTTP path of the `40c…` image, whose backend files are identical to the final `d95ad370…` image. Staff functions stay unavailable. Source complete; implementation commit, remote CI and owner acceptance pending. The status paragraphs below are history.

> **Current status (batch3-implement-00, interrupted by the session limit, continued by batch3-implement-01, 2026-10-26): the 3B.3 account and MFA BACKEND described below is IMPLEMENTED in the working tree (uncommitted) and tested on real PostgreSQL; it awaits Codex's backend review. The as-built record, the implementation refinements R1–R4, the corrections B3-SESSION-CASCADE-LOCK, B3-PRIVACY-ADAPTED-SPECS and the R2 post-wait clock, and the complete lock inventory are in §13.** The French UI and browser E2E are the next internal task. Nothing is owner-accepted; the published Phase 3B dev app is still the reviewed 3B.2 image (no 0007+ migration applied there), so B3-LOGIN-RESET-RACE stays open on it until Codex's probe of a rebuilt app. The status paragraphs below are kept as the historical record of the source gate.

> **Status at the source gate (historical): SOURCE NOTE ONLY — nothing in this document is implemented or tested in the project.** Batch 3B.3 step 0 (plan §4.0), written 2026-10-26 by Claude Code CLI after Codex's `BATCH_3B2_PASS_TO_PROCEED_3B3` verdict (`codex-batch2-final-review.json`, 17:05 UTC), on branch `codex/phase3b-family-security` at the pushed reviewed commit `4fa37554691b5c8547be1a9cf9568e97987d8173`. No application, schema, migration, configuration, dependency or test file was changed. In the first draft, the only runtime evidence was a scratch proof run against the library's **in-memory adapter** (no database, no network, no project file). Since correction 01 there are also scratch proofs on **real PostgreSQL** (proof 02) and **pinned Playwright** (proof 03), still outside the repository (§11). Every proposal below needs Codex's independent review before any MFA or schema code is written. Nothing here is owner-accepted.

> **Correction 01 (batch3-source-review-fix-01, 2026-10-26), after Codex's `codex-batch3-source-review-00-review.json` (`SOURCE_GATE_CORRECTIONS_REQUIRED`) and the late inbox items B3-STATE-INVALIDATION, B3-LOCK-ORDER, B3-ARTIFACT-FAILURE-ORDER and B3-OWN-TRANSITION-EPOCH.** Three claims of the first draft were wrong and are withdrawn: « status, verification and grants are not versioned, re-read live » (insufficient: a flag that flips back revives an old proof); « an MFA transaction never locks sessions while holding generation » (false: enrolment/replacement delete sessions, the step-up FK locks the session; the cycle was reproduced on real PostgreSQL); and the separate hook pool as a fix (it only addresses pool capacity, not row locks). The corrected design is in **§5.4** (one request = one PostgreSQL transaction through a transaction-scoped `createAuth(tx)`, one per-adult lock taken first, a monotonic security epoch with an explicit own-transition rule) and **§10.1** (artifact privacy as the first must-pass gate). New evidence: two scratch proofs on **real PostgreSQL** (proof 02) and **pinned Playwright** (proof 03), both outside the repository, §11. Codex independently re-executed proof 02 (`codex-batch3-source-proof-review.json`, PASS, 13 checks) and proof 03 in its first and final versions (`codex-batch3-privacy-proof-review.json` and `codex-batch3-privacy-proof-v2-review.json`, PASS, 10 checks each). Earlier source facts and the proof-00/01 chronology are kept unchanged. Still **no** application, schema, migration, configuration, dependency or test change, and no MFA integration before Codex approves this source gate.

Sources: installed `better-auth@1.7.13` and `@better-auth/utils@0.5.1` in the Phase 3B dependency volume (`teka-edu-phase3b-node-modules`, read through the 3B `tools` service). The file SHA-256 values are identical to Codex's independent read (`codex-pinned-mfa-pre-review.json`), e.g. `plugins/two-factor/index.mjs` `aaee1765…0f4d`, `totp/index.mjs` `e3918c5c…f65a`, `verify-two-factor.mjs` `2145c989…de211`, `backup-codes/index.mjs` `a870d5ca…93c6`, `schema.mjs` `4687b4d9…37183`, `crypto/index.mjs` `654d2091…4cda`, `crypto/password.mjs` `757f0752…d7b`, `api/routes/sign-in.mjs` `e488e900…213f`. Also read: the accepted `docs/architecture/AUTHENTICATION_SECURITY.md` (§§3–10), `docs/design/AUTHENTICATION_AND_ONBOARDING_UX.md`, `docs/design/SUPERADMIN_PRODUCT_REQUIREMENTS.md`, plan §4/§6, the current wrapper (`src/server/auth/{auth,http}.ts`), actor (`src/server/actor/actor.ts`), context (`src/server/db/context.ts`), migrations 0001/0004, the operator library (`scripts/operator/provision-lib.ts`), Codex's checklist, pinned-MFA pre-review, table contract and the batch-3 inbox (B3-GUARD-PRIVILEGES → §6.4; B3-PURPOSE-ROLE-RACE → §§5.2–5.3; B3-LOGIN-RESET-RACE, a confirmed P2 on the reviewed commit → §5.4 and §10).

Paths below are relative to `node_modules/better-auth/dist/` unless stated otherwise; `utils/…` means `node_modules/@better-auth/utils/dist/…`.

---

## 1. Facts from the pinned source

### 1.1 Public exports and plugin options

| Item | Fact (file:line) |
|---|---|
| Plugin runtime exports | `plugins/two-factor/index.mjs:352` exports only `TWO_FACTOR_ERROR_CODES`, `twoFactor`, `twoFactorClient`. `generateBackupCodes`, `verifyBackupCode`, `getBackupCodes`, `encodeBackupCodes`, `totp2fa`, `backupCode2fa`, `otp2fa` are **type-only** exports (`index.d.mts:716`), so they are not usable at runtime |
| Options read by the source | `issuer`, `skipVerificationOnEnable` (`index.mjs:140,152`), `allowPasswordless` (`:24`), `trustDeviceMaxAge` (`:23`, default 30 days), `twoFactorCookieMaxAge` (`:293`, default 600 s), `twoFactorTable`, `schema`, `totpOptions.{digits,period,disable,allowPasswordless}` (`totp/index.mjs:24-28`), `otpOptions.sendOTP` (`index.mjs:114,327`), `backupCodeOptions.{storeBackupCodes (default "encrypted", index.mjs:25-28), amount (10), length (10), customBackupCodesGenerate}` (`backup-codes/index.mjs:14-31`), `accountLockout.{enabled (true), maxFailedAttempts (10), durationSeconds (900)}` (`verify-two-factor.mjs:117-124`) |
| Public crypto | `better-auth/crypto` (`crypto/index.d.mts:7-25`): `symmetricEncrypt`, `symmetricDecrypt`, `generateRandomString`, `hashPassword`, `verifyPassword`, `constantTimeEqual`, `SecretConfig` type |
| Public endpoint/cookie API | `better-auth/api` (`api/index.d.mts:4051`): `createAuthEndpoint` (with `.serverOnly`, `@better-auth/core/dist/api/index.mjs:72-106`), `createAuthMiddleware`, `APIError`, `sessionMiddleware`, `sensitiveSessionMiddleware`. `better-auth/cookies` (`cookies/index.d.mts:93,101`): `setSessionCookie`, `deleteSessionCookie`. `auth.$context` exposes `secretConfig` and `authCookies` |
| TOTP primitive | `@better-auth/utils/otp` (`utils/otp.mjs:63-97`): `createOTP(secret,{digits,period})` → `hotp(counter)`, `totp()`, `verify(code,{window})`, `url(issuer,account)`. It is a dependency of better-auth pinned **exactly** `0.5.1` (`better-auth/package.json:496`; `@better-auth/core` likewise `:170`); `npm ls` shows one deduplicated copy. Teka does **not** declare it today |

### 1.2 Schema (`getAuthTables()` with the plugin — `plugins/two-factor/schema.mjs:2-51`, Codex static probe identical)

| Model / field | Library definition | Pitfall → Teka rule |
|---|---|---|
| `user.twoFactorEnabled` | boolean, `required:false`, `defaultValue:false`, `input:false` | Never an assurance source. Teka keeps it equal to "has a verified factor row" (deferred constraint trigger, §7) |
| `twoFactor.secret` | string, required, `returned:false`, `index:true` | Ciphertext (§1.3). An index on ciphertext is useless; if the schema test requires it, keep it but never query by it |
| `twoFactor.backupCodes` | string, required, `returned:false` | Ciphertext of the JSON array (§1.4) |
| `twoFactor.userId` | string, required, FK user, `index:true` — **not unique** | Plugin uses `findOne({userId})` (`index.mjs:126-132`, `totp/index.mjs:129-135`, `backup-codes/index.mjs:196-202`): duplicates pick an arbitrary row → Teka adds **UNIQUE (user_id)** |
| `twoFactor.verified` | boolean, `required:false`, **`defaultValue:true`**, `input:false` | A row inserted without `verified` is *verified*; enable writes `verified:false` (`index.mjs:152`). Plugin readers use `verified !== false` (`index.mjs:133,321`), so NULL counts as verified → Teka: `verified boolean NOT NULL` **without default**, and the plugin table holds **only verified factors**: `CHECK (verified)` (pending material lives in a Teka table, §5.2) |
| `twoFactor.failedVerificationCount` / `lockedUntil` | number default 0 / date, `returned:false` | Used only on the plugin's sign-in path. Teka keeps them for format compatibility, but its own account-global counters live in `auth_mfa_state` (§5.5) |

### 1.3 Secret encryption and key derivation

- Enrolment secret: `generateRandomString(32)` (`index.mjs:135`), alphabet `a-z 0-9 A-Z - _` (`crypto/random.mjs:3`), so 32 × 6 = 192 bits. It is used as UTF-8 bytes for HMAC-SHA-1 (`utils/otp.mjs:6,63-68`). The `otpauth://` URI base32-encodes those bytes (`utils/otp.mjs:49-58`).
- Stored as `symmetricEncrypt({ key: ctx.context.secretConfig, data })` (`index.mjs:136-139`). Algorithm (`crypto/index.mjs:30-41`): **key = SHA-256(secret string)**, then **XChaCha20-Poly1305** (`@noble/ciphers`) with `managedNonce` (random 24-byte nonce prepended), hex output. There is no HKDF or purpose separation: the cipher key derives directly from the master secret.
- `secretConfig` (`context/create-context.mjs:70-82`, `context/secret-utils.mjs:43-51`). It is the plain `secret` string unless `options.secrets` **or the environment variable `BETTER_AUTH_SECRETS`** is set (`create-context.mjs:70`). In that case it is a versioned keyring and ciphertexts become `$ba$<version>$<hex>` (`crypto/index.mjs:42-59`). Teka passes `secret` only. **Pitfall:** a stray `BETTER_AUTH_SECRETS` in the environment would silently switch the format, so the env loader must refuse it (local guard). Rotating `BETTER_AUTH_SECRET` without a keyring makes every stored TOTP secret and recovery-code set undecryptable, which forces re-enrolment (operational note, no 3B change).
- Teka must obtain the key from `(await auth.$context).secretConfig`, never re-read the env, so its ciphertexts are byte-compatible with the plugin's.

### 1.4 Recovery (backup) codes

- Generated: 10 codes × 10 characters from `a-z 0-9 A-Z`, formatted `xxxxx-xxxxx` (`backup-codes/index.mjs:14-16`; ≈ 59.5 bits each). They are **case-sensitive**.
- Stored encrypted by default (`index.mjs:25-28`, `backup-codes/index.mjs:17-25`): `symmetricEncrypt(JSON.stringify(codes))`.
- Verify (`backup-codes/index.mjs:33-43`): decrypt, `codes.includes(code)` (not constant-time), filter.
- Consume: compare-and-swap on the **previous ciphertext** (`incrementOne` where `backupCodes = old`, `:222-233`). A concurrent second use gets `409 CONFLICT`.
- **No `verified` check** (`:196-205`). Proved at runtime: a code from a *pending* (`verified:false`) row is accepted on the session path (§11, `k_pending_backup_code_accepted: true`).
- `generate-backup-codes` (`:256-310`) overwrites unconditionally (no CAS, no lockout), and its password check uses `checkPassword`.
- `viewBackupCodes` is `serverOnly` (`:324-342`) and returns plaintext codes for any `userId`, so it must never be called.

### 1.5 TOTP verification, window and replay

- `createOTP(…).verify(code)` checks **slots −1, 0, +1** (default `window = 1`, `utils/otp.mjs:36-45`). It compares in fixed time per candidate (`:12-16`) and returns a boolean only, with no matched slot.
- **No replay protection**: the plugin stores no last-used counter (`totp/index.mjs:146-158`). Proved: the same code verifies twice (§11, `replay_same_code_twice: true`).
- Time source is `Date.now()` (`utils/otp.mjs:38`), so controlled-clock tests can patch the clock without sleeping (proved, §11).
- `hotp(counter)` (`utils/otp.mjs:67-72`) is the public primitive that identifies the matched slot (proved: `slot_identified_relative: [0]`).
- Inputs: `verify` rejects wrong-length and non-digit codes by comparison (proved). The plugin body schema is a bare `z.string()` (`totp/index.mjs:14-22`), so the format check is Teka's job.

### 1.6 Attempts, lockout and rate limits

| Path | Limits in the source |
|---|---|
| Plugin sign-in challenge (no session) | 5 attempts per challenge (`totp/index.mjs:139`, `backup-codes/index.mjs:205`, `verify-two-factor.mjs:70-98`); account lockout after 10 consecutive failures for 900 s (`:117-182`), reset on success (`:189-203`) |
| **Session path** (`verify-totp` / `verify-backup-code` with a session) | **No** attempt budget (`verify-two-factor.mjs:111-114`) and **no** lockout (`isSignIn` guards, `totp/index.mjs:138,156,159`). Proved: 12 wrong codes all give `INVALID_CODE`, `failedVerificationCount` stays 0, no lock (§11) |
| Router rate limit | Plugin rule `/two-factor/*` 3 per 10 s (`index.mjs:341-347`), applied only in the HTTP router `onRequest` (`api/index.mjs:173`) |
| **Direct `auth.api.*`** | **No** rate limit and **no** `disabledPaths` (`api/to-auth-endpoints.mjs:34-58`). Proved: 6 direct wrong sign-ins give `401` ×6; HTTP gives `401,401,401,429,429,429` (§11) |

So the plugin's session-path verification cannot serve as Teka's step-up. Every Teka MFA route needs its own attempt budget, account-global lockout and rate limit (§5.5).

### 1.7 Session creation by the plugin, and Teka's existing refusal

- **Credential sign-in after-hook** (`index.mjs:247-333`), matcher `/sign-in/email|username|phone-number`:
  - It runs **after** `signInEmail` created a session (`api/routes/sign-in.mjs:352`).
  - If `user.twoFactorEnabled`, it deletes that session and its cookie (`:290-292`), then creates a **uid-only** challenge: a verification row whose `value = userId`, plus a `2fa-attempts-` row (`:293-307`). The signed cookie `two_factor` lasts 600 s.
  - A valid `trust_device` cookie skips the challenge entirely (`:255-278`).
  - Proved: the status is 200 with `twoFactorRedirect`; the hook saw a session created on `/sign-in/email`, the net session delta is 0, and two challenge rows were added (§11).
- **Existing Teka refusal** (`src/server/auth/auth.ts:248-274`, `databaseHooks.session.create.before`) throws for staff grant holders. A throw from this hook aborts the endpoint, so the plugin after-hook never runs. Proved: 403 with the Teka code, no session, no challenge, no `Set-Cookie` (§11). **The plugin's own sign-in challenge is therefore unreachable for staff without relaxing that refusal, and this proposal never relaxes it.**
- Challenge completion `valid()` (`verify-two-factor.mjs:25-63`): it consumes the challenge atomically (`consumeVerificationValue`, `db/internal-adapter.mjs:786-830`), **then** `createSession(uid)`. It sets a `trust_device` cookie if the body says so (`:41-58`). The challenge carries no credential generation, status or role binding.
- Enrolment verification on the session path (`totp/index.mjs:160-179`) updates `user.twoFactorEnabled`, **creates** a session from the old one (`createSession(uid,false,activeSession)`), deletes the old one, then sets `verified:true`. These are three non-transactional writes.
- `/two-factor/enable` (`index.mjs:104-178`): password via `validatePassword`. A non-`verified:false` row → `TOTP_ALREADY_ENABLED`. It writes `verified:false` with the plaintext URI and codes returned. `method:"otp"` sets `twoFactorEnabled` at once and rotates the session (`:116-125`). `/two-factor/disable` (`:194-244`) deletes the row and rotates the session.
- `databaseHooks.session.create.before(session, context)` receives the **endpoint context** (`db/with-hooks.mjs:7-23`, `tryGetCurrentAuthEndpointContext`). It can **return `{ data }` to set fields atomically in the same INSERT** (`:17-21`), or throw. Proved hook `context.path` values (§11):
  - `/sign-in/email` (HTTP and direct);
  - `/two-factor/verify-totp` (with `context.context.session` present);
  - `/change-password`;
  - `"virtual:"` for a server-only endpoint, with its body visible.

  Returned fields (assurance, `expiresAt`) were persisted.
- `internalAdapter.createSession(userId, dontRememberMe, override, overrideAll)` (`db/internal-adapter.mjs:259-335`) spreads the overridden session's fields **before** `expiresAt/token/createdAt` and before the additional-field defaults. A rotation therefore resets `createdAt` (so `auth_session.created_at` can never anchor the staff 8 h limit) and carries over additional fields that have no default.

### 1.8 `disabledPaths`, server-only endpoints and direct dispatch

- `disabledPaths` is checked only in the router `onRequest` (`api/index.mjs:166-169`). Direct `auth.api.*` goes through `toAuthEndpoints` → `dispatchAuthEndpoint` (`api/to-auth-endpoints.mjs:34-58`, `api/dispatch.mjs:141-212`), which runs hooks but neither `disabledPaths` nor the rate limit. Proved: `/verify-password` and `/two-factor/enable` answer HTTP 404 yet succeed when called directly (§11).
- `createAuthEndpoint.serverOnly` sets `metadata.SERVER_ONLY`, and the router skips such endpoints (`better-call/dist/router.mjs:22`). Proved: a Teka server-only endpoint is HTTP 404 but callable directly, and returns `Set-Cookie` through `returnHeaders` (§11). Library server-only endpoints: `generateTOTP` (`totp/index.mjs:32-58`), `viewBackupCodes`, `setPassword` (`api/routes/update-user.mjs:194-223`).

### 1.9 Server-side password verification

| Primitive | Fact |
|---|---|
| `better-auth/crypto` `verifyPassword({hash,password})` / `hashPassword` | `crypto/password.mjs:9-12` → `@better-auth/utils/password` (Node: `node:crypto` scrypt **N=16384, r=16, p=1, dkLen=64**, applies **`password.normalize("NFKC")` itself**, `utils/password.node.mjs:4-14`) |
| `validatePassword(ctx,…)` / `checkPassword` | internal (`utils/password.mjs:47-71`); used by enable/disable/get-uri/generate-codes |
| `auth.api.verifyPassword` | `/verify-password` (`api/routes/password.mjs:167-197`, `sensitiveSessionMiddleware`): HTTP-disabled by Teka but directly callable; verifies against a hash read at call time, **without a lock** |
| `change-password` | `api/routes/update-user.mjs:160-193`: verifies `currentPassword` **before** its transaction. Then **one** `runWithTransaction` does: delete all user sessions (incl. the current one) → update hash → `createSession` (hook runs here, `:177`). A hook refusal rolls the whole transaction back (proved on the memory adapter: hash and sessions unchanged, §11; **real PostgreSQL, nested as a savepoint inside the request transaction: scratch proof 02 B1**, §11) |
| Configurable verifier | `emailAndPassword.password.{hash,verify}` replaces the primitive used as `ctx.context.password` (`context/create-context.mjs:182-185`). It is called by sign-in (`api/routes/sign-in.mjs:331`), change-password (`api/routes/update-user.mjs:169`), delete-user (`:292`, disabled) and `validatePassword`/`checkPassword` (`utils/password.mjs:52,66`). Teka can delegate to the library's own `verifyPassword` and record **which stored hash** was accepted (§5.4) |
| Unicode policy (current Teka) | `src/shared/password-policy.ts`: NFKC before policy, 15–128 code points, local blocklist. The library counts UTF-16 units (min 15, max 256 as configured) and normalises NFKC again inside scrypt (idempotent) |

### 1.10 Transactions and lock sequence of the native paths (added by correction 01)

File SHA-256 values below were read in the 3B `tools` container.

| Item | Fact (file:line) |
|---|---|
| Reset password | `api/routes/password.mjs:129-165` (`80a52d17…0e0b`) → `resetCredentialPassword` (`utils/password.mjs:31-46`, `016663ad…6cc9`). Inside **one** `runWithTransaction` it does: consume the verification row → **delete all user sessions** (when `revokeSessionsOnPasswordReset`) → **update the account password**. Row-lock sequence: verification → sessions → account. The user is known only from the token (`verification.value`) |
| Change password | `api/routes/update-user.mjs:160-193` (`29aba366…8613`). The current password is verified **before** the transaction. Then, in one `runWithTransaction`: delete all user sessions → update the account → `createSession` (hook). Row-lock sequence: sessions → account → new session |
| Library transaction nesting | `@better-auth/core/dist/context/transaction.mjs:65-115` (`30f8045e…a2fb`): `runWithTransaction` joins an active library transaction, otherwise calls `adapter.transaction`. The Drizzle adapter's `transaction` is `db.transaction(tx => …)` (`@better-auth/drizzle-adapter/dist/index.mjs:566-574`, `7b0ba86f…943d`). When `db` is itself a Drizzle transaction, `NodePgTransaction.transaction` issues `SAVEPOINT sp<n>` / `RELEASE` / `ROLLBACK TO SAVEPOINT` (`drizzle-orm/node-postgres/session.js:203-221`, `cfcc5e8c…8855`). So an adapter built on a request transaction turns every library transaction into a savepoint |
| Rate limit, database storage | `api/rate-limiter/index.mjs:79-130` (`069b00e9…ffaa`): reads and writes `rateLimit` rows through `ctx.adapter`, i.e. in the request transaction when the adapter is built on one |
| Operator provisioning (existing) | `scripts/operator/provision-lib.ts`: `staff_guard FOR UPDATE` → `auth_user FOR UPDATE` → grant INSERT → DELETE sessions → audit → `staff_guard` UPDATE |
| 3B.2 family writes (existing) | `src/server/services/households.ts:96-101`, `children.ts:241-242`: the actor's `auth_user` row `FOR UPDATE` first, then household-zone rows only (no auth-zone row is locked afterwards) |
| Runtime privileges (0001) | `teka_app` has column `UPDATE` on `auth_user` and `auth_account` (`0001:150-158`), so `SELECT … FOR NO KEY UPDATE` / `FOR SHARE` on those rows needs **no new grant** |

---

## 2. Decision on the integration shape

**Recommended (D3–D6 below): register the `twoFactor` plugin for its schema, storage format and its sign-in after-hook as a second safety net, but serve and call none of its endpoints. Teka-owned MFA routes use only the pinned public primitives listed in §1.1, and every library session is created and classified through one server-owned path.**

Why the plugin's own flows are not used:
- **Sign-in challenge:** it needs a password-only session created then deleted, and its uid-only challenge has no generation, role or status binding (§1.7).
- **Enrolment verify and disable:** they rotate sessions in non-atomic steps.
- **Session-path verification:** no attempt budget or lockout (§1.6).
- **Recovery codes:** a pending row's codes are accepted (§1.4).
- **TOTP:** there is no replay counter (§1.5).
- **Trust-device:** it is a bypass.

Every one of these would need a Teka workaround around the plugin's writes. Owning the flow keeps each state change in **one PostgreSQL transaction**.

Why still register it:
- It is the accepted architecture's choice (AUTHENTICATION_SECURITY §4 "Adopt").
- `getAuthTables()` stays the contract for the factor table.
- Ciphertexts stay plugin-compatible.
- Its sign-in after-hook gives **defence in depth**: should a Teka hook bug ever let a credential session be created for a `twoFactorEnabled` adult, the plugin deletes it (§1.7).

Neutralised plugin surface: §8 inventory.

Alternative kept open for Codex (Q1, §12): do not register the plugin and keep a Teka-owned table in the same format. This gives a smaller surface but loses the after-hook net and departs from the accepted wording.

Dependency: declare `@better-auth/utils` **exactly `0.5.1`** as a direct dependency (`createOTP().hotp()` for slot identification). It is already in `package-lock.json` as better-auth's exact-pinned dependency, so no new code is installed. It needs `npm ls` / `npm audit` (full and `--omit=dev`) before and after, and a lockfile diff showing only the root `dependencies` entry. No other dependency except the QR question (§9).

---

## 3. Decision D3 — pending-staff enrolment credential

**Chosen:** a Teka-owned, hashed, opaque, purpose-limited challenge, **not** a library session.

- **Row** `auth_mfa_challenge`:
  - `purpose` is one of `sign_in`, `enrollment`, `recovery`, `replacement`;
  - the 32-byte random token is stored only as SHA-256 hex;
  - it is bound to `user_id` and to the adult's `security_epoch` at creation (§5.4.4; correction 01 replaces the draft's `credential_version` + `session_epoch` pair), and to `operator_authorization_id` for replacement;
  - `expires_at` is set by the database: sign-in 10 min, others 15 min;
  - `attempts ≤ 5`, `consumed_at` once.
- **Cookie** `teka3b.mfa`: HttpOnly, SameSite=Strict, Secure on HTTPS, **one path `Path=/api/v1/mfa`**, Max-Age = TTL. The pages (`/connexion/second-facteur`, `/personnel/securite/activation`) carry nothing; they call `/api/v1/mfa/*` same-origin (the invitation pattern of 3B.2).
- **What the challenge authorises:** only the `/api/v1/mfa/*` routes of its purpose. `/api/v1/mfa/*` routes **never read the session cookie**, and every other route never reads `teka3b.mfa`. Family, account, admin and native routes ignore it. It is not a session, so `resolveIdentity` and `teka_ctx_user()` cannot see it.
- **Re-checks at every step** under the per-adult lock (§5.4):
  - `security_epoch` unchanged since the challenge was created. The epoch only grows, and every password write, status or verification change, grant change, factor change, operator authorisation and revoke-others/all bumps it, so a challenge issued before a suspension, revocation or reset stays invalid **even after the flag flips back** (reactivation, regrant);
  - and, in addition, the current state: account active and e-mail verified;
  - enrolment purpose: an unrevoked staff grant still exists and no verified factor exists;
  - replacement purpose: the operator authorisation is still valid (unconsumed, unexpired, same epoch).

  Any mismatch consumes the challenge and answers the same generic `410 mfa_challenge_invalid` (cookie cleared).
- **Enrolment never creates a session.** On completion all the adult's sessions are revoked, and the adult then signs in through the normal MFA sign-in (§4). The UI says to use the **next** code: the enrolment code's slot is claimed (§5.5).

## 4. Decision D4 — MFA-aware sign-in

**Chosen:** the library still runs the password step; a Teka challenge, Teka TOTP completion and one server-only issuance endpoint do the rest. The plugin's own challenge is not used.

*Corrected by correction 01: every box below runs in **one request transaction** (§5.4.2); the draft's separate hook-pool transaction and the T1/T2 split are withdrawn.*

```
browser ──POST /api/v1/auth/sign-in/email {email,password}──▶ Teka wrapper
   BEGIN request transaction (one pool connection); open the per-request store; auth = createAuth(tx)
   ──▶ library signInEmail (router: origin check, rate-limit row [first lock], dummy hash for unknown
        e-mail, password verify, e-mail-verified)
   library password.verify = Teka delegate → better-auth/crypto verifyPassword; on success records
        the EXACT stored hash it accepted in the per-request AsyncLocalStorage store (§5.4.3)
   library createSession ──▶ Teka hook session.create.before(path="/sign-in/email"), SAME transaction:
        auth_user FOR NO KEY UPDATE (per-adult lock) → current stored hash ≠ recorded verified hash
        ⇒ throw TEKA_CREDENTIAL_CHANGED (stale proof refused); read security_epoch, status,
        verification, grants, factor under that lock
        required_assurance(user) = password_totp (staff grant OR verified factor) ⇒ INSERT
        auth_mfa_challenge(purpose sign_in | enrollment, security_epoch), token → store;
        throw TEKA_MFA_REQUIRED | TEKA_STAFF_ENROLLMENT_REQUIRED
        (no session row, no cookie; plugin after-hook never runs — proved, proof 00)
   COMMIT (the challenge persists: sign-in runs no library transaction, so the hook's INSERT is not
        inside a library savepoint — asserted by a real-PG test)
   wrapper, on that refusal code ONLY (reachable only after a correct, still-current password):
        ⇒ 200 {status:"mfa_required"|"mfa_enrollment_required"} + Set-Cookie teka3b.mfa (Path=/api/v1/mfa)
browser ──POST /api/v1/mfa/totp {code}──▶ ONE request transaction (§5.4 lock order):
        read the challenge without a lock (learn user_id) → Teka rate-limit row → auth_user FOR NO KEY
        UPDATE → challenge FOR UPDATE (valid, unconsumed, unexpired, security_epoch current) →
        auth_mfa_state FOR UPDATE (lockout) → factor verified → hotp slot match → counter claim →
        consume challenge → INSERT auth_session_permit(purpose mfa_sign_in, assurance password_totp,
        lifetime by CURRENT grants, authenticated_at=now, security_epoch)
        → auth.api.tekaIssueSession({ body:{ permitId }, returnHeaders:true }) on the SAME tx-scoped
          instance — server-only, called WITHOUT the incoming Cookie header
           library createSession ──▶ hook (path "virtual:"): DELETE permit … RETURNING (id + user match,
           unexpired) → return { data: teka_* columns, expiresAt }
           ──▶ INSERT (BEFORE INSERT trigger stamps credential_version, compares security_epoch, §5.4)
   COMMIT ⇒ only then 200 {status:"signed_in"} + library Set-Cookie (session) + clear teka3b.mfa
```

- **No second scrypt:** the library's own verification is bound to the exact stored hash it accepted (recorded by the configurable verifier). The hook compares that hash with the current one **after taking the per-adult lock, in the transaction that then inserts the session and commits while still holding the lock**. A reset committed earlier makes them differ (refused); a reset arriving later waits for the lock, then deletes the new session (D, B3-LOGIN-RESET-RACE; real-PG scratch proof 02 D0–D3).
- **Failure handling:**
  - Wrong code, replay or lockout: the failure counters are written and the request transaction **commits** without a session.
  - Any unexpected error (including a `TK001` from the session trigger) rolls the whole request transaction back: challenge unconsumed, counter unclaimed, no session. Cookies are only ever sent **after** a successful COMMIT, so a failed COMMIT sends none. The UI says « Connexion non terminée, recommencez » (unknown outcome, handled honestly per R51).
  - If the hook throws, no row is created.
- **Recovery code at this step:** `POST /api/v1/mfa/recovery {code}` turns the `sign_in` challenge into a `recovery` challenge (§6.1). It never creates a session.
- **Former staff** (no grant, verified factor): same flow. The session is MFA-assured but has a **parent** lifetime (no grant at issuance) and gives no staff scope. Ordinary family access works, so there is no dead end (E).
- **Never offered:** trust-device, e-mail OTP, the plugin `two_factor` cookie, a client-chosen method.

## 5. Sessions, assurance and invalidation

### 5.1 Assurance lives on the session row, set atomically by the hook

New `auth_session` columns, declared to the library as `session.additionalFields` (`input:false`, `returned:false`, **no `defaultValue`**, so rotations cannot reset them, §1.7):

| Column | Rule |
|---|---|
| `teka_assurance` | `'password' \| 'password_totp'`, NOT NULL, no DB default |
| `teka_lifetime` | `'parent_sliding' \| 'staff_absolute'`, NOT NULL |
| `teka_authenticated_at` | NOT NULL; time of the verification that established the assurance; immutable |
| `teka_last_activity_at` | NOT NULL; touched only by the staff idle check (§5.6) |
| `teka_credential_version` | NOT NULL; **stamped by a BEFORE INSERT trigger** from `auth_security_state` (FOR SHARE) |
| `teka_proof_security_epoch` | NOT NULL, supplied by the hook: the `security_epoch` observed under the per-adult lock (password sign-in, change-password) or carried by the permit. The BEFORE INSERT trigger compares it with the current value (§5.4); a mismatch raises `TK001` and aborts the request transaction. *(Correction 01: replaces the draft's `teka_proof_credential_version` + `teka_proof_session_epoch`; no own-transaction exception any more, see §5.4.6)* |

Upgrade: existing rows are back-filled as parent sessions (`password`, `parent_sliding`, `created_at`, `updated_at`, current version and epoch). The column defaults are then **dropped**, so a later INSERT without the hook's values fails.

The plan's separate `auth_session_assurance` table is **dropped in favour of these columns**: the assurance is part of the one INSERT that creates the session, NOT NULL without default, so no session row can ever exist without it. *(The draft's second reason, "the hook writes on its own pool connection", is obsolete since correction 01: the hook now runs in the same transaction; the columns remain the simpler atomic choice.)*

### 5.2 Classification of EVERY library session creation (B3-PURPOSE-ROLE-RACE)

`session.create.before` is the single classifier. It is an allowlist; anything else throws:

| Hook `context.path` | Condition | Result |
|---|---|---|
| any password-proof path below | the wrapper store is absent, or holds no verified hash (e.g. a direct `auth.api.signInEmail` without the wrapper) | throw (fail closed) |
| `/sign-in/email` | locked compare OK (§5.4); `required_assurance(user) = password` (no unrevoked staff grant, no verified factor), active, verified | `password`, `parent_sliding`, proof epoch read under the lock |
| `/sign-in/email` | locked compare OK; MFA-required | challenge inserted, then throw `TEKA_MFA_REQUIRED` / `TEKA_STAFF_ENROLLMENT_REQUIRED` (§4) |
| `/change-password` | not MFA-required; the wrapper took the per-adult lock **before** the library's pre-transaction password check and recorded the hash read under it; the recorded verified hash equals that locked hash (§5.4.3) | `password`, `parent_sliding`, proof epoch = current value in this transaction, accepted only as **exactly one own transition** from the values recorded at lock time (§5.4.4) |
| `/change-password` | MFA-required | consume the **rotation permit** for `context.context.session.id` (created by the wrapper, in the same request transaction, after consuming a valid TOTP step-up) under the narrowly bound own-transition rule of §5.4.4. Copies `password_totp`, the lifetime and the **old** `teka_authenticated_at` (8 h never extended). No permit, or any condition failing → throw; the library savepoint rolls back (password and sessions unchanged, proof 02 B1) |
| `"virtual:"` (server-only `tekaIssueSession`) | `context.body.permitId` → `DELETE FROM auth_session_permit WHERE id=$1 AND user_id=$session.userId AND expires_at > now() RETURNING *` | values from the permit; `teka_proof_security_epoch` = permit epoch |
| any other path (`/two-factor/*`, `/sign-up/email`, `/verify-email`, `/reset-password`, unknown) | — | throw (fail closed). Teka never enables auto sign-in; these are refused even if a future option did |

**Authority at use time, not at issuance.**
- `resolveIdentity` and `teka_ctx_user()` recompute `required_assurance` from **current** grants and factors on every request and every SQL statement.
- A `password` session of an adult who has since gained a grant or a verified factor is refused. (Provisioning and enrolment also delete all sessions.)
- A staff-grant holder needs `password_totp` **and** `staff_absolute` timing (§5.6). *Correction 01:* any grant change (insert or revocation), status change or e-mail verification change **deletes all the adult's sessions** in the same transaction (DB trigger, §5.4.4), so a session can never regain staff scope after a revoke-then-regrant flip-back. After a revocation the adult simply signs in again and gets family access.
- No missing row or column can be read as "parent": the columns are NOT NULL with no default.

**Purpose confusion.**
- `/api/v1/mfa/*` resolves its user only from `teka3b.mfa`. `tekaIssueSession` is called without the request's `Cookie`. The permit is bound to the challenge's user.
- So a challenge for adult B cannot use parent A's session cookie. A's cookie cannot complete B's challenge (it is ignored), and B's challenge cookie is useless on A's routes.
- The challenge token is a bearer secret, like a session cookie. A cookie moved to another browser still works within its TTL, but it requires a fresh TOTP and is single-use (stated limit).

### 5.3 Concurrency and interruption (B3-PURPOSE-ROLE-RACE)

| Case | Outcome |
|---|---|
| Two `/mfa/totp` with the same challenge or code | Challenge row `FOR UPDATE` plus the counter claim: one permit, the other `410`/`401` |
| Role revoked during enrolment | The revocation bumps `security_epoch` (trigger), so the challenge is invalid at its next step → `410`, consumed — **and stays invalid after a regrant** (flip-back). The adult signs in again as a parent |
| Role revoked or granted during an MFA completion or a sign-in | Both take the per-adult lock first (§5.4): the issuance either commits before the change (the change's trigger then deletes the new session) or sees the bumped epoch and refuses. *(Replaces the draft's "Role revoked between T1 and T2" row: there is no T1/T2 split any more)* |
| Factor verified during a parent sign-in | Same lock; enrolment completion deletes all sessions; a later row is refused at use (factor holder needs `password_totp`) |
| Password reset or change between proof and session | §5.4 |
| Library insert fails after the hook consumed the permit | The request transaction rolls back: permit, challenge and counter claim are restored, no session; retry |
| Crash or lost connection mid-request | PostgreSQL rolls the request transaction back; no partial state. *(Replaces "Crash between T1 and T2")* |
| Concurrent `tekaIssueSession` for one permit | `DELETE … RETURNING`: exactly one consumer |

### 5.4 Request transaction, proof binding, security epoch and lock order (D, B3-LOGIN-RESET-RACE, B3-STATE-INVALIDATION, B3-LOCK-ORDER, B3-GUARD-PRIVILEGES)

**Confirmed problem (Codex B3-LOGIN-RESET-RACE, reviewed commit `4fa3755`, actual HTTP + Mailpit + PostgreSQL).** A parent sign-in that verified the **old** password, and whose session INSERT was delayed, still created a usable session after a password reset had completed. The 3A hook re-checks status, verification and roles, but not the password generation. An epoch read only **after** verification cannot fix this: it would read the new value. The fix binds the session to the stored hash the library actually verified, and serialises that check with every credential write. It applies to **all** adults, parents included.

*Correction 01 rewrites the design below. Withdrawn from the draft: the `auth_credential_generation` (version, session_epoch) pair, the separate hook pool, the change-password "plain MVCC read inside the library transaction", the `xmin` own-transaction exception of the session trigger, « status, verification and grants are not versioned », and the claim that no cycle exists. Kept: verified-hash binding through the library's own verifier, the BEFORE INSERT backstop, the safe-outcome set.*

#### 5.4.1 Principle

The bug has two halves, and both need a fix:
- the proof (the password check) must be tied to the exact credential it checked;
- the session INSERT must be ordered against every credential or security-state write, **in the same transaction that inserts and commits**.

The draft tried to do the second half across two transactions (hook pool + library). That needed an `xmin` exception and had a real lock cycle. Correction 01 removes the split: **one auth request = one PostgreSQL transaction**, and every transaction first takes **one per-adult lock**.

#### 5.4.2 One request = one transaction: transaction-scoped `createAuth(tx)`

- The wrapper opens a transaction on the runtime pool, then builds the Better Auth instance **on that transaction**: `createAuth({ ...deps, db: tx })`. Two things follow:
  - **One transaction for the library and Teka.** The Drizzle adapter, the database hooks, the `before` middleware, the verify delegate and `recordAudit` all close over `tx`. Every library `runWithTransaction` therefore becomes a **savepoint** inside it (§1.10).
  - **Scope.** It is used for **every** native route the wrapper forwards, not only the session-minting ones: `sign-up/email` (user, account, security-state row, audit), `send-verification-email`, `request-password-reset` (creates the reset-token `auth_verification` row), `verify-email`, `reset-password/:token`, `reset-password`, `sign-in/email`, `sign-out`, `change-password`. It is also used for all `/api/v1/mfa/*` routes and for account step-up, revoke-* and recovery-code routes. Only `resolveIdentity`'s `getSession`, the parent refresh and the staff idle touch keep the process-wide instance: each is a single statement holding one session row. *(As built, §13.4: the staff idle touch is now a short transaction of its own — session-row lock, then the check-and-touch in a later statement — and a deleted session also deletes its step-up proofs by cascade, so "one session row" means "one session row, then its proofs".)*
- **Commit policy.**
  - The request transaction **commits for every handled outcome**: 2xx, 3xx, 4xx, hook refusals and library `APIError`s. That keeps rate-limit increments, MFA failure counters, consumed step-ups and created challenges.
  - It **rolls back only on an unexpected exception** (generic 500).
  - Library `Set-Cookie` headers are forwarded only **after** a successful COMMIT.
  - The library's mail callbacks (`sendResetPassword`, `onPasswordReset`, `sendVerificationEmail`) push to the wrapper's existing after-commit list instead of sending. No mail is sent for a rolled-back change.
- **Connection capacity.**
  - Each auth request uses exactly **one** pool connection, held during the library's scrypt: about 86–94 ms per request in proof 02 A, scrypt included.
  - No code inside the transaction may use the pool. This is enforced two ways: a static rule (closures receive `tx` only) and a real-PG test per route family with **pool `max: 1`**. Proof 02 A's negative control shows such a test detects a nested pool use: `waiting_for_connection`, request refused.
  - Saturation therefore queues requests for a connection and cannot deadlock.
  - The draft's dedicated hook pool is withdrawn: it addressed capacity only, never row locks.
- **Cost.** Building the instance and awaiting `$context` took 0–1 ms (proof 02 A, 10 samples).
- **Limit (stated).** An unexpected error rolls back that request's rate-limit increment. Password guessing cannot select that outcome: a wrong password is a handled `401` and commits. Tests assert that every handled failure keeps its increment.
- **Library rows locked first.** The library's rate-limit row (IP + path) is a native request's first lock. Teka's own limiter takes its single `teka:*` row before the per-adult lock. No transaction takes a second rate-limit row.

#### 5.4.3 Verified-hash binding on every password-proof path (library mechanism, no custom crypto)

- **Delegate.** `emailAndPassword.password.verify` delegates to `better-auth/crypto` `verifyPassword`, unchanged. On success it records the **exact stored hash string** it accepted in the per-request `AsyncLocalStorage` store. The store is memory only for one request: never logged, persisted or emitted. Proof 01 showed the store reaching the verifier and the hook (memory adapter); proof 02 shows the same on real PostgreSQL inside the request transaction.
- **Sign-in.** The library reads the hash without a lock, then runs scrypt. The hook then:
  1. takes the per-adult lock `auth_user FOR NO KEY UPDATE`;
  2. re-reads the current hash and compares it with the recorded one;
  3. on a difference, throws `TEKA_CREDENTIAL_CHANGED` (wrapper: `401 invalid_credentials`, no `Set-Cookie`);
  4. otherwise reads `security_epoch` and the current state under the lock, classifies (§5.2) and lets the INSERT proceed.

  The transaction commits **still holding the lock**, so a reset either committed before step 1 (hashes differ: refused) or waits for this commit (and then deletes the new session).
- **Change-password.** The library checks the current password **before** its own transaction, so the wrapper protects that pre-transaction check as follows:
  1. resolves the session (`getSession`, refresh disabled) in the request transaction;
  2. takes the per-adult lock;
  3. reads the stored hash into the store (`hashAtLock`);
  4. only then forwards to the library.

  Concurrent resets and changes are therefore excluded from the library's verification through its commit. The hook, which runs inside the library savepoint, requires `recordedVerifiedHash = hashAtLock`. Inside the savepoint it sees the library's own uncommitted DELETE and UPDATE (proof 02 B: `cpHookSeesUncommittedNewHash`, `…SessionDelete`), so it does **not** compare against the current hash.
- **Reset-password.** The library learns the user only from the token. A Teka `hooks.before` middleware for `/reset-password` looks the token up through `ctx.context.internalAdapter.findVerificationValue` (read only), then takes the per-adult lock **before** the library touches verification, session or account rows. An unknown token takes no lock; the library answers `INVALID_TOKEN`.
- **Teka step-up.** Per-adult lock → read the hash → `verifyPassword` → proof (`security_epoch`).
- **Direct calls without the store** (`auth.api.signInEmail` / `changePassword` outside the wrapper) are refused by the hook (`TEKA_NO_PASSWORD_PROOF`, fail closed).

#### 5.4.4 Security-state epoch (B3-STATE-INVALIDATION)

**`auth_security_state`** (`user_id` PK FK cascade, `credential_version bigint NOT NULL ≥ 1`, `security_epoch bigint NOT NULL ≥ 1`, `changed_at`):
- one row per adult, created by an AFTER INSERT trigger on `auth_user` and back-filled;
- a BEFORE UPDATE guard allows each column only to stay or grow by exactly 1, so **neither can ever return to an earlier value**.

Bumps are **AFTER ROW triggers in the writer's own transaction**. No code path can forget them: runtime, library, operator command or migrator.

| Event (any writer) | `credential_version` | `security_epoch` | Sessions (same transaction) |
|---|---|---|---|
| `auth_account` INSERT, or UPDATE OF `password` with a different value | +1 | +1 | DELETE the adult's sessions with `teka_credential_version` < new (the library also deletes) |
| `auth_user` UPDATE OF `status` or `email_verified` (`IS DISTINCT FROM`) | — | +1 | DELETE all |
| `staff_role_grant` INSERT, or UPDATE OF `revoked_at` | — | +1 | DELETE all |
| `auth_two_factor` INSERT, UPDATE OF `secret`, DELETE | — | +1 | DELETE all |
| Recovery-code **regeneration** (Teka, explicit `UPDATE … +1` in the same locked transaction as the new code set) | — | +1 | none |
| Teka revoke-others / revoke-all (explicit `UPDATE … +1`) | — | +1 | DELETE others / all |
| Operator replacement authorisation (explicit `UPDATE … +1 RETURNING`, **before** inserting the authorisation) | — | +1 | DELETE all |

Never bumping: sign-in, challenge creation, step-up creation, session issuance, and **consuming one recovery code** (B3-OWN-TRANSITION-EPOCH). There is deliberately **no** trigger on `backup_codes`: the trigger could not tell a one-code consumption from a regeneration (both rewrite the ciphertext). `backup_codes` is written only by Teka's runtime, since the library endpoints are never served or called and no operator command touches it, so the explicit bump in the regeneration transaction cannot be bypassed by another writer. A catalog/static test asserts that the only `backup_codes` writers are the consumption and regeneration functions.

**Own transitions vs stale external proofs (B3-OWN-TRANSITION-EPOCH).** A transaction may invalidate **other** proofs by its own write, but its **own** already-validated proof must survive that write. The rule:
1. **Validate and consume before the own write.** Every proof the transaction relies on is validated against the current epoch **under the per-adult lock**, then marked consumed, **before** the transaction's own epoch-bumping write. The lock is held from that point to COMMIT, so no other transaction can bump in between. Two cases:
   - **Recovery-code use** (sign-in challenge → `recovery` / `replacement`): the code is consumed without a bump, so the converted challenge (same epoch) and, for staff, the operator authorisation (same epoch) stay valid for the next step. Other pending proofs are unaffected; a code use proves possession of the password + a code, like the challenge it converts.
   - **Enrolment / replacement completion:** validate the challenge, pending factor and authorisation (epoch *E*) → consume all three → write the factor (trigger: *E*+1, delete sessions; step-ups cascade) → COMMIT. The bump then invalidates only proofs created elsewhere, which is intended.
2. **One narrowly bound rebind: the MFA password-change rotation.** The rotation permit (epoch *E*) is created by the wrapper **after** taking the per-adult lock and consuming a valid `password_totp` step-up. It must be consumed by the session hook **after** the library's password write has bumped the epoch to *E*+1. The hook accepts it only if **all** of these hold:
   - its id equals `store.rotationPermitId`, the in-memory, request-scoped id created by this request's wrapper, never taken from a body or cookie;
   - its purpose is `password_change_rotation`;
   - `source_session_id` is the session being rotated;
   - `permit.security_epoch = store.epochAtLock`, both read under the lock that this transaction has held continuously;
   - the current values are exactly `security_epoch = store.epochAtLock + 1` and `credential_version = store.credentialVersionAtLock + 1`, i.e. exactly one transition, the password write of this very transaction.

   It deletes the permit (`DELETE … RETURNING`) and sets `teka_proof_security_epoch` to the **new** epoch, so the session trigger compares proof = current with no exception. Any other permit, any other epoch, or two bumps → refuse (the library savepoint rolls back; password unchanged). This is not a generic stale-permit path: only the request that created the permit can name it, inside the same locked transaction. A parent change-password (no permit) applies the same "exactly one own transition" check before using the new epoch.

**Every pending proof is bound to `security_epoch` at creation, and is valid only while it is equal** (in addition to expiry, single use and the current-state re-checks, which stay):

| Proof kind | Created by | Binding | Ends |
|---|---|---|---|
| Sign-in challenge | sign-in hook | epoch | TOTP success, conversion, cancel, 5 failures, expiry |
| Enrolment / recovery / replacement challenge | sign-in hook / conversion | epoch (+ authorisation id) | completion, cancel, expiry |
| Pending factor | enrolment start | challenge FK cascade + epoch | completion |
| Session permit (`mfa_sign_in`, `password_change_rotation`) | MFA completion / change-password wrapper, same transaction as issuance | epoch (rotation: the own-transition rule below) | issuance hook `DELETE … RETURNING` |
| Step-up | step-up route | epoch + session FK cascade | one-shot use or 10 min |
| Operator authorisation | operator command | epoch **after** its own bump | replacement completion, expiry |
| Session | issuance | not epoch-bound: **deleted** by the triggers above (permanent), plus the `credential_version` stamp | — |
| Library reset token | library | not epoch-bound; single use. It is a new e-mail-possession proof, not a session. A reset after reactivation sets a new password exactly like a fresh request; sign-in still re-checks the status | — |

- **Flip-back.** Because the epoch is monotonic, a proof created before a suspension, revocation, unverification, factor change, reset or revoke-all can never match again, even after reactivation or a regrant.
- **Cleanup.** Rows bound to an old epoch are dead. Each MFA route deletes the adult's expired or stale rows inside its own transaction (bounded by `user_id`). There is **no periodic job**: expiry and epoch checks are authoritative.

**Final issuance is closed against concurrent changes.** Each of the three issuance paths re-reads `security_epoch`, status, verification, grants and factor under the per-adult lock, then inserts the session while still holding it:
- the sign-in hook;
- `tekaIssueSession`;
- the change-password rotation.

The session trigger then compares `teka_proof_security_epoch` with `auth_security_state` read `FOR SHARE`, and the transaction commits while still holding the lock. Every state change takes the same lock first (§5.4.5). A path that forgot it would still have to UPDATE `auth_security_state` through its trigger, which conflicts with the issuance's `FOR SHARE`. Either way the outcome is one of two:
- the issuance commits first, and the change's trigger then deletes the new session;
- the change commits first, and the issuance sees the new epoch and refuses.

#### 5.4.5 Canonical lock order, including implicit locks (B3-LOCK-ORDER)

```
L0  one rate-limit row (library router: IP+path; or one Teka teka:* row)     — first, never a second one
L1  staff_guard FOR UPDATE                                                    — operator/migrator only
L2  auth_user row of the ONE adult concerned — the per-adult lock
      runtime and Teka operator commands: FOR NO KEY UPDATE (one mode only, no lock upgrade)
      existing provision-lib and 3B.2 family writes: FOR UPDATE (same position, stronger mode)
L3  auth_security_state (bump = UPDATE by triggers / explicit; issuance trigger FOR SHARE)
L4  auth_account, auth_verification, staff_role_grant, auth_mfa_state, auth_two_factor,
    auth_mfa_challenge, auth_mfa_pending_factor, auth_session_permit, auth_mfa_operator_authorization
L5  auth_session, auth_step_up
```

| Path | Lock sequence in its one transaction (→ = later) |
|---|---|
| Native password sign-in | L0 (library) → *reads + scrypt, no lock* → hook: L2 NKU → reads (hash, L3, grants, factor) → INSERT `auth_mfa_challenge` (implicit FK KEY SHARE on L2 row) **or** INSERT `auth_session` (trigger: L3 FOR SHARE; FK KEY SHARE on L2 row) → COMMIT |
| Native reset-password | L0 → before-middleware: token lookup (read) → L2 NKU → library savepoint: DELETE verification (L4) → DELETE sessions (L5) → UPDATE `auth_account` (L4; trigger: UPDATE L3, DELETE stale L5) → COMMIT → mails |
| Native change-password (wrapped) | L0 → `getSession` (read) → L2 NKU → read hash → [MFA-required: session row FOR UPDATE (L5) **then** UPDATE `auth_step_up.consumed_at` (L5′, *as built*), INSERT rotation permit (L4)] → verify + hash (scrypt) → savepoint: DELETE sessions (L5) → UPDATE `auth_account` (L4; trigger: L3 UPDATE, L5 DELETE) → INSERT session (hook DELETE permit L4; trigger L3 FOR SHARE) → COMMIT |
| Native verify-email | L0 → UPDATE `auth_user.email_verified` (takes the L2 row lock itself; trigger: L3 UPDATE, DELETE sessions, none expected) → COMMIT |
| Native sign-up | L0 → INSERT `auth_user` (a **new** row: nobody else can reference it before COMMIT; a concurrent same-address sign-up waits only on the unique-index entry and holds nothing that this one needs) → trigger INSERT L3 → INSERT `auth_account` (trigger L3 bump) → audit → COMMIT → verification mail |
| Native request-password-reset, send-verification-email | L0 → reads → (reset only) INSERT one new `auth_verification` token row → COMMIT → mail. Creating a token changes no security state and takes no per-adult lock; **using** it does (reset row above) |
| Native sign-out (in the request transaction), `getSession`, parent refresh, staff idle touch | one L5 session row; holds nothing else (sign-out: plus its L0 row taken first). *Corrected (B3-SESSION-CASCADE-LOCK, §13.4): a DELETE of that row then locks the session's step-up proofs through ON DELETE CASCADE (L5 → L5′), so it CAN wait after acquiring the session row; this is safe only because every proof locker takes the session row first.* |
| `/mfa/totp`, `/mfa/recovery`, `/mfa/replacement/start`, `/mfa/cancel` | read challenge (no lock) → L0 (Teka) → L2 NKU → challenge FOR UPDATE (L4) → `auth_mfa_state` FOR UPDATE (L4) → factor read → counter claim / consume → [success] INSERT permit (L4) → issuance INSERT `auth_session` (FK KEY SHARE L2; trigger L3 FOR SHARE) → COMMIT |
| `/mfa/enrollment/start`, `/verify`, replacement completion | L0 → L2 NKU → challenge, state, pending FOR UPDATE (L4) → INSERT/UPDATE `auth_two_factor` (L4; trigger: L3 UPDATE, DELETE L5; step-ups cascade) → UPDATE own `auth_user.two_factor_enabled` (already locked) → consume authorisation, delete challenges/permits (L4) → COMMIT |
| Step-up | L0 → L2 NKU → read hash + scrypt → `auth_mfa_state` FOR UPDATE (TOTP) → INSERT `auth_step_up` (implicit FK KEY SHARE on the **`auth_session` row** (L5) and the L2 row) → COMMIT |
| Revoke one / others / all | L0 → L2 NKU → current session row FOR UPDATE (L5, *as built*) → UPDATE `auth_step_up.consumed_at` (L5′) → [others/all] UPDATE L3 → DELETE challenges/permits (L4) → DELETE sessions (L5) → COMMIT |
| Recovery-code regeneration | L0 → L2 NKU → consume step-up (session row, then proof: L5 → L5′) → `auth_mfa_state` counter claim (L4) → UPDATE `auth_two_factor.backup_codes` (L4, no trigger) → explicit UPDATE L3 (+1) → COMMIT |
| Recovery-code use (`/mfa/recovery`) | read challenge → L0 → L2 NKU → challenge FOR UPDATE → `auth_mfa_state` FOR UPDATE → [staff: authorisation FOR UPDATE, validated] → UPDATE `auth_two_factor.backup_codes` (one code removed, **no bump**) → convert the challenge → COMMIT |
| 3B.2 family writes (existing, unchanged) | actor's L2 FOR UPDATE → household-zone rows only |
| Operator provisioning (existing, unchanged) | L1 → L2 FOR UPDATE → INSERT grant (trigger: L3, DELETE L5) → DELETE L5 → audit → L1 UPDATE |
| Operator replacement authorisation (new) | L2 NKU → UPDATE L3 (+1 RETURNING) → INSERT authorisation (L4) → DELETE challenges/permits (L4), sessions (L5) → audit |
| Migrator removal (tests only; backstop) | L1 → L2 NKU → UPDATE grant / status (triggers: L3, DELETE L5, recount reads) |

**Why this order cannot cycle** (an argument the tests below must confirm, not a bare "never"):
1. **Every row lock below L2 is held under L2.** Every transaction that writes or locks any L3–L5 row of adult *U*, or `auth_verification` / `auth_account` of *U*, first holds *U*'s L2 row in NO KEY UPDATE or UPDATE mode. All these modes conflict pairwise, so such transactions on *U* are serialised at L2 and cannot wait on each other below it. ~~The single-statement exceptions (sign-out, `getSession`, refresh, idle touch) hold one row lock and wait on nothing afterwards, so they cannot close a cycle.~~ **Withdrawn (B3-SESSION-CASCADE-LOCK, confirmed by Codex on real PostgreSQL):** a session DELETE without L2 also locks that session's step-up proofs through the cascade, so it waits after acquiring the session row; with proof consumption done before the session lock, revoke-all/sign-out reproduced `40P01`. As built, the exceptions are safe because of rule 7 below.
2. **Implicit locks.** The only implicit locks on `auth_user` are FK `KEY SHARE` locks taken by the INSERTs of sessions, challenges, permits, step-ups and factors. These are compatible with NO KEY UPDATE and are taken by the transaction that already holds *U*'s L2. `FOR UPDATE` holders (provisioning, family writes) conflict with it, and therefore serialise at L2. The step-up's FK `KEY SHARE` on the session row (L5) is taken under L2, like change-password's session DELETE. That is exactly the cycle Codex described: it is now impossible because both hold L2 first (proof 02 C2).
3. **One adult per transaction.** No auth transaction locks rows of two adults. The backstop recount reads the other adults without locks. `staff_guard` (L1) is taken before any L2, by operator or migrator only.
4. **No household-zone locks.** Auth transactions never lock household-zone rows, and 3B.2 transactions lock L2 before household rows. No cross-zone cycle is possible.
5. **No lock upgrades.** One acquisition mode (NKU) per transaction for the runtime. Proof 02 used `FOR SHARE` for sign-in; the plan uses NKU so that two concurrent sign-ins of one adult can never deadlock upgrading SHARE → EXCLUSIVE. The cost: same-adult sign-ins serialise for the few milliseconds after scrypt.
6. **Rate-limit rows.** L0 rows are taken first and never after L2.
7. **Session before proof (as built, §13.4).** A step-up proof row (L5′) is locked only by a transaction that already holds the row of its session (L5): `consumeStepUp` locks the session row `FOR UPDATE` first, and every session DELETE locks the session row before its cascade reaches the proofs. Two transactions can therefore only queue on the session row; the no-L2 deleters hold nothing else that an L2 holder could need.

**Enforcement.**
- One `lockAdult(tx, userId)` helper is the only way to obtain L2 in the runtime.
- A static test lists every function writing an auth-zone table and checks that it calls `lockAdult` first.
- Real-PG concurrency tests cover every pair in §10, with `deadlock_timeout` left at its default and any `40P01` failing the test.

#### 5.4.6 Session BEFORE INSERT trigger (backstop, no `xmin` exception)

The trigger runs in the inserting transaction:
1. reads `auth_security_state` `FOR SHARE`;
2. stamps `teka_credential_version`;
3. requires `teka_proof_security_epoch = security_epoch`;
4. otherwise raises `TK001`.

For change-password, the hook supplies the epoch it reads **in the same transaction after the library's password write**. It does so only after the "exactly one own transition" check of §5.4.4 (current = values recorded under the continuously held lock + 1), so the trigger itself needs no exception.

The draft's « `xmin` = current transaction » exception is **withdrawn rather than patched**. Proof 02 B measured that the account row written inside the library's savepoint has an `xmin` equal to the **subtransaction** id, not the top-level transaction id (`accountRowXminIsTopLevelXid: false`), whereas a session inserted outside any library transaction does (`true`). The exception would have refused the legitimate nested change-password, and its meaning depended on savepoint placement.

A `TK001` aborts the request transaction: rollback, generic « Connexion non terminée, réessayez » (R51), no `Set-Cookie`. With the per-adult lock it is a backstop that should never fire; a test forces it.

#### 5.4.7 Outcomes (Codex's required safe set) and their evidence

| Interleaving | Result | Evidence |
|---|---|---|
| Reset completes while the sign-in waits **after** password verification (Codex's shape) | Locked compare differs → `401`, no `Set-Cookie`, 0 sessions; fresh old password `401`, new `200` | proof 02 D1 (real PG). Positive control D0 with the 3A-like hook: stale sign-in `200`, cookie usable after the reset, 1 session — the bug reproduced in scratch |
| Sign-in holds the per-adult lock first | Reset waits (observed lock wait) → sign-in commits → reset deletes its session: cookie unusable, 0 sessions | proof 02 D2 |
| External `FOR UPDATE` on `auth_user` (Codex's exact arrangement) | Both wait; on release either "refused" or "linearised then deleted"; observed: refused; 0 sessions, no usable cookie | proof 02 D3 |
| Change-password vs reset | Serialised at L2. Reset second → deletes all. Change second → the library checks the current password against the new hash (`400`) or the session is gone (`401`) | real-PG test planned (§10) |
| Change-password vs an MFA transaction that deletes sessions | With the L2 pre-lock: serialised, no deadlock. Without it (draft design): real `40P01` | proof 02 C2 / C1 |
| Revoke-all vs issuance | Serialised at L2. Revoke-all second → deletes the session. Revoke-all first → pending proofs fail the epoch; a later fresh password sign-in is legitimate | real-PG test planned |
| Role / status / factor change vs issuance | Serialised at L2 (or by L3 for a path that forgot L2). Change second → trigger deletes the session. Change first → issuance refuses (epoch / state) | real-PG test planned |

#### 5.4.8 What is and is not proven

- **Real PostgreSQL** (scratch proof 02, disposable `teka_test_*`, migrations 0000–0006, `teka_app`, pinned libraries): one connection and transaction; capacity negative control; savepoint visibility and rollback; current-bearer rotation; the cycle and its removal; sign-in vs reset in three interleavings; subtransaction `xmin`.
- **Memory adapter only:** proofs 00/01.
- **Not proven yet:** the new triggers and table (they need the new migration); the full MFA routes; the real Teka wrapper and HTTP route; every pair in §5.4.5. They are implementation-stage real-PG and real-route tests (§10). Proof 02 is not a fix of the published app: B3-LOGIN-RESET-RACE stays **open** until the implementation passes Codex's independent fixed probe.

### 5.5 TOTP counter, attempts, lockout, input policy

- **`auth_mfa_state`** (`user_id` PK): `last_totp_counter bigint NULL`, `failed_count int ≥ 0`, `locked_until`, `updated_at`. It is **account-global** across sign-in TOTP, recovery code, enrolment/replacement verification, step-up TOTP and code regeneration. The row is created with the first challenge.
- **Verification** (inside the locked transaction):
  1. Decrypt the secret with `symmetricDecrypt({key: secretConfig})`.
  2. Compute `hotp(c)` for `c = s−1, s, s+1` (`s = floor(Date.now()/30000)`), always all three, comparing each with `constantTimeEqual`.
  3. The matched slot `m` is the highest match.
  4. Claim it: `UPDATE auth_mfa_state SET last_totp_counter = m … WHERE user_id = $u AND (last_totp_counter IS NULL OR last_totp_counter < m) RETURNING`. Zero rows is a replay, answered as an ordinary invalid code.

  No custom HMAC or TOTP code: only `hotp` and the library comparison.
- **Pending enrolment:** the claim is on the pending row's own counter. On activation, `last_totp_counter` takes the verified slot, so an immediate sign-in with the same code is refused (UI tells the user to wait for the next code).
- **Budgets:** 5 attempts per challenge (challenge burnt after). Account lock after 10 consecutive failures for 15 min (`429 mfa_locked`, generic). Success resets the count. Step-up TOTP and regeneration count too. Failure increments are **committed**, never rolled back with the refusal: a refusal is a handled outcome, so the request transaction commits (§5.4.2; correction 01 replaces the draft's "separate short transaction"). Also a request rate limit through `auth_rate_limit` (`teka:mfa:<user>` 10 per 5 min; `teka:step-up:<user>` 5 per 10 min). DoS note: someone holding the password can trigger the temporary lock; this is accepted and audited.
- **Input:** `NFKC`, remove spaces. TOTP must match `^[0-9]{6}$`. A recovery code must match `^[A-Za-z0-9]{5}-?[A-Za-z0-9]{5}$`, then the hyphen is re-inserted. Codes stay case-sensitive. Each code is compared with `constantTimeEqual` against every stored code. Passwords: existing policy (NFKC, 15–128 code points, blocklist), applied on sign-in, step-up, change (current and new) and challenge re-verification. The library normalises NFKC again inside scrypt.

### 5.6 Lifetimes and recent authentication (E)

- **Lifetime is set at issuance** from current grants: `staff_absolute` → `expiresAt = teka_authenticated_at + 8 h` (hook `data.expiresAt`, proved settable, §11); otherwise `parent_sliding` (14 days, unchanged).
- **Library refresh would extend an 8 h session to 14 days.** The `updateAge` formula is `session.mjs:180`. `resolveIdentity` therefore becomes two-phase: `getSession({disableRefresh:true})`, then, **only** for a `parent_sliding` row, the existing refreshing call (parent behaviour preserved). A BEFORE UPDATE trigger on `auth_session` clamps `expires_at ≤ teka_authenticated_at + 8 h` for `staff_absolute` rows and makes every `teka_*` column immutable except `teka_last_activity_at` (backstop).
- **Idle, checked before the touch:** for `staff_absolute` rows, one statement:

  ```sql
  UPDATE auth_session SET teka_last_activity_at = statement_timestamp()
  WHERE id = $1 AND teka_last_activity_at > statement_timestamp() - interval '30 minutes'
    AND statement_timestamp() < teka_authenticated_at + interval '8 hours'
  RETURNING
  ```

  Zero rows → delete the session and answer `401 session_expired`. Requests and step-ups never move `teka_authenticated_at` or `expires_at`.
- **`teka_ctx_user()` (CREATE OR REPLACE in a new migration; the 0004 text is untouched)** adds, after the existing checks:
  - `s.teka_credential_version = st.credential_version` (`auth_security_state st`; correction 01 renames the draft's generation table);
  - if the user has a verified factor or an unrevoked grant, `s.teka_assurance = 'password_totp'`;
  - if an unrevoked grant exists: `s.teka_lifetime = 'staff_absolute'`, `statement_timestamp() < s.teka_authenticated_at + 8 h`, `statement_timestamp() − s.teka_last_activity_at ≤ 30 min`, and a verified factor exists.

  `teka_authz` gets column-level SELECT on exactly these columns (never `secret`/`backup_codes`).
- **Step-up:** `POST /api/v1/account/step-up` with strict body `{ password, totpCode? }`. A `method`, `admin` or other extra field gives `422 unknown_field`. The required method comes from the current actor: grant or verified factor → `password_totp`, which needs a TOTP; otherwise `password`, where a TOTP is ignored-as-absent (`422` if given).
  - Password check: per-adult lock, hash read, then `verifyPassword` (§5.4.3).
  - Proof row `auth_step_up(session_id FK ON DELETE CASCADE, user_id, method, security_epoch, verified_at = statement_timestamp(), consumed_at)`.
  - Valid iff `0 ≤ statement_timestamp() − verified_at ≤ 10 min`, method ≥ current requirement, epoch current, session alive. A future-dated proof is invalid.
  - One-shot operations (code regeneration, factor replacement, password-change rotation permit) mark `consumed_at`, so exactly one concurrent winner.

## 6. Lost factor, recovery codes and qualification (F, G)

### 6.1 Reconciling the plan with the accepted contract

> **Dated note (2026-11-08, A2): the table and bullets below are the 3B.3 design record.** Current behaviour, as built in `1406527`:
> - **Staff, A2 code.** The current password + an unused A2 code **always** gives a restricted `recovery` challenge (no operator check, even if an authorisation row exists), then a new TOTP whose first code is verified, then a fresh sign-in.
> - **Staff, legacy code.** A bank that is not A2 (legacy or unknown) is refused with 409 **before** any recovery-code comparison. The password step, the route limit and the challenge validation still run first. No code is burnt and no failure is counted. A corrupt bank tagged A2 is a counted generic failure instead.
> - **Operator branch.** The operator-authorisation branch ("Staff, no recovery code", and the legacy code → `replacement`) is open **only** on a `fictional_fixture` database for a `.test` address.
> - **Genuine accounts.** A genuine account that has lost its factor and every code has **no** recovery (owner decision).
> - **What the replacement does.** The atomic-replacement mechanics below are unchanged, except that the new bank is an A2 hash-only set.
> - **The "honest limit" bullet.** It is withdrawn for staff A2 holders. It still describes the fixture-only operator path.
>
> Source: [recovery architecture §0](../phase4/RECOVERY_ARCHITECTURE_PROPOSAL.md).

Accepted text: AUTHENTICATION_SECURITY §5 ("staff cannot disable or reset the factor while holding a role"; "lost factor: identity check by the project owner, a session revoke, and re-enrolment through the provisioning procedure") and §6 ("recovery … never grants staff assurance by itself").

The plan's « it may re-enroll a factor » (§4.2) is **replaced** by:

| Case | Path | What it never does |
|---|---|---|
| **Staff (any unrevoked grant), recovery code available** | Sign-in challenge → `/mfa/recovery {code}`. Only if an **unexpired, unconsumed operator authorisation** for this adult exists: the code is verified and consumed in the same transaction that converts the challenge to `replacement`. Without an authorisation: `409 mfa_replacement_requires_authorization` **before** the code is checked (no code burnt, attempt not counted), an audited `auth.mfa.recovery_requested` and an e-mail to the account. The screen explains how to contact the project owner | No session, no family/account/admin access, no factor change without the authorisation |
| **Staff, no recovery code** | Same, from « Je n'ai plus accès à mon application » on the challenge screen. Password proof (the challenge) + operator authorisation → `replacement` challenge | Same |
| **Former staff / no grant, verified factor** | Recovery code → `recovery` challenge → self-service **replacement** (no qualification at stake), audited, e-mail, all sessions revoked | No session from the code itself; no family access until a normal MFA sign-in |
| **Regenerate codes** (staff and factor holders) | Valid `password_totp` session + valid, unconsumed `password_totp` step-up + a **fresh** TOTP in the body (counter claim) → new codes in one locked UPDATE (old ones invalid at once), shown once, audit, e-mail | Not available with a recovery-only state |

- **Atomic replacement:**
  - The new secret is pending in `auth_mfa_pending_factor` while the old verified factor stays active.
  - The first new code is verified, then one transaction: per-adult lock → validate the challenge, pending factor and (staff) authorisation against the current epoch and **consume them** → lock state and factor → `UPDATE auth_two_factor SET secret, backup_codes, failed_verification_count=0, locked_until=NULL` (`verified` stays `true`; the `secret` trigger bumps the epoch **after** the own proofs were consumed, §5.4.4) → `last_totp_counter` = verified slot → delete all sessions, step-ups and permits → audit → after commit, e-mail. *(Order corrected by correction 01, B3-OWN-TRANSITION-EPOCH.)*
  - **Qualification never drops,** so replacement needs no `staff_guard` recount.
  - An interrupted replacement leaves the old factor intact.
- **Operator authorisation** (`scripts/operator/authorize-mfa-replacement.ts`, modelled on `provision-lib.ts`):
  - local `.test` addresses only, `teka_migrator` connection only, refused in production;
  - `--reason`, `--operator`, dry run unless `--execute`, `--confirm <email>`;
  - one transaction in the canonical order (§5.4.5): per-adult lock → `security_epoch + 1` (RETURNING) → one `auth_mfa_operator_authorization(kind='factor_replacement', security_epoch = the new value, expires_at ≤ +24 h)` → revoke all sessions, challenges and permits → audit `staff.mfa.replacement_authorized` → after commit, an e-mail;
  - the authorisation is valid only while the adult's epoch still equals its own. Any later reset, suspension, grant change, factor change or second authorisation invalidates it permanently.

  It never touches grants, status, password or the factor itself. It is the project-owner identity-verification step of §5; the identity check happens outside the system and is not automated. The runtime may only `UPDATE (consumed_at)` once (trigger).
- **Honest limit:** in 3B a staff member who lost the authenticator **always** needs the operator. Recovery codes do not let a staff member bypass that; they add proof of possession. *Correction 01:* this is **already settled** by the accepted architecture (AUTHENTICATION_SECURITY §5: project-owner identity verification through the guarded operator path while a role is held). It is not an open owner-policy gate, and the draft's Q4 wording is withdrawn (§12).

### 6.2 Qualification

**Superadmin qualified ⇔** an unrevoked `superadmin` grant ∧ `status = 'active'` ∧ `email_verified` ∧ exactly one `auth_two_factor` row with `verified = true` (UNIQUE `user_id`, `CHECK (verified)`). This is an SQL function `teka_qualified_superadmin_ids()`.

**D6:** `staff_role_grant.activation` stays immutable (`'pending_mfa_enrollment'`, 0001 CHECK and guard trigger). Qualification is **derived**, never stored. The column is documented as "requires MFA enrolment before use". No migration touches it.

Editorial owner: grant role `editorial_owner`, distinct from `superadmin`. A Superadmin is not an editorial owner. Every global role (superadmin, pedagogical_admin, editorial_owner) needs MFA, and each role gets tests (§10). Privileged functions stay unavailable (`STAFF_FUNCTIONS_AVAILABLE = false`): `/admin` and `/pedagogie` show only the MFA-verified safe state.

### 6.3 Inventory of qualification-removal paths

| Path | Reachable in 3B? | Control |
|---|---|---|
| Grant revocation | No runtime path (runtime keeps SELECT only on `staff_role_grant`, 0001:173). No operator revoke command is added | DB backstop (§6.4); the epoch trigger also deletes the adult's sessions and invalidates pending proofs (§5.4.4); tests use the migrator role on disposable DBs |
| Suspension / deletion request | No route | Backstop |
| E-mail unverification | Change-e-mail disabled; no library path sets `false` | Backstop |
| Factor delete / disable | Plugin HTTP 404, never called; no Teka disable route (staff would be `409 staff_mfa_mandatory`); runtime has **no DELETE** on `auth_two_factor` | Privilege + backstop |
| Factor `verified → false` | Impossible: `CHECK (verified)` | — |
| Factor replacement | Keeps `verified = true` | No guard needed (§6.1) |
| User deletion | Disabled; grants `ON DELETE RESTRICT` | — |
| Self-promotion | Runtime cannot write `staff_role_grant` | Asserted (catalog test) |

### 6.4 `staff_guard` privileges (B3-GUARD-PRIVILEGES)

- **The runtime needs no `staff_guard` lock in 3B:**
  - it only ever **adds** qualification (enrolment completion) or keeps it (replacement, code regeneration);
  - it cannot remove it (table above);
  - so no runtime grant on `staff_guard` is added and `teka_authz` stays SELECT-only.

  Codex's candidate (runtime `SELECT (id, updated_at)` + `UPDATE (updated_at)` so `FOR UPDATE` is allowed) was evaluated. It would be the right narrow option **if** a runtime removal path is ever added, which would need its own review. It is not needed now.
- **Adding qualification races safely:** an operator recount runs under the guard in READ COMMITTED. An in-flight enrolment's new factor is not yet visible, so the count can only be **lower** than reality, which errs towards refusing.
- **DB backstop:** AFTER UPDATE/DELETE constraint triggers (`DEFERRABLE INITIALLY DEFERRED`) on `staff_role_grant(revoked_at)`, `auth_user(status, email_verified)` and `auth_two_factor` (DELETE). If the changed row's user **was** a qualified Superadmin:
  - executed as `teka_app` → raise `42501` (the runtime never removes qualification);
  - otherwise (`teka_migrator`, the operator owner) → `PERFORM … FROM staff_guard WHERE id = 1 FOR UPDATE` (the owner may lock; re-acquiring is a no-op for the operator, which already takes it first) → recount → raise `last_superadmin` if zero remain.

  Functions: `SECURITY INVOKER`, pinned `search_path = pg_catalog, pg_temp`, schema-qualified, EXECUTE revoked from PUBLIC; inventory test as in 3B.1.
- **Real-PG tests:**
  - privileges: runtime cannot lock, update, delete or truncate `staff_guard`; cannot write `staff_role_grant`; cannot DELETE `auth_two_factor`;
  - two concurrent migrator revocations of the two qualified Superadmins → exactly one succeeds;
  - revoking a still-pending (unqualified) Superadmin is not blocked;
  - replacement during an operator revocation has a deterministic outcome;
  - parent password change concurrent with an operator grant change → no deadlock (lock-order test);
  - *(correction 01)* operator provisioning (`staff_guard` → `auth_user FOR UPDATE`) concurrent with a sign-in, an MFA completion and an enrolment of the same adult → serialised at the per-adult lock, no `40P01`, and no session issued before the grant survives it.

## 7. Planned schema and migration sequence (additive only; 0000–0006 byte-exact)

**`0007_account_and_staff_mfa.sql`** is generated by `drizzle-kit generate` from Drizzle definitions that equal `getAuthTables()` field-for-field, then reviewed:
- `auth_two_factor`: `id` uuid PK default `gen_random_uuid()`; `secret` text NOT NULL; `backup_codes` text NOT NULL; `user_id` uuid NOT NULL FK `auth_user` ON DELETE CASCADE, **UNIQUE**; `verified` boolean NOT NULL (no default); `failed_verification_count` integer NOT NULL default 0; `locked_until` timestamptz.
- `auth_user`: `two_factor_enabled` boolean NOT NULL default false; `display_name` text NULL.
- `auth_session`: the six `teka_*` columns of §5.1 (correction 01: one proof column instead of two), with temporary back-fill defaults.
- Teka tables:
  - `auth_security_state` (`credential_version`, `security_epoch`; replaces the draft's `auth_credential_generation`);
  - `auth_mfa_state`;
  - `auth_mfa_challenge`;
  - `auth_mfa_pending_factor` (`challenge_id` PK/FK cascade, `user_id`, `secret_ciphertext`, `last_totp_counter`, `starts ≤ 3`);
  - `auth_session_permit` (`id`, `user_id`, `purpose ∈ {mfa_sign_in, password_change_rotation}`, `source_challenge_id` UNIQUE NULL, `source_session_id` UNIQUE NULL, `assurance`, `lifetime`, `authenticated_at`, `security_epoch`, `expires_at ≤ created_at + 60 s`);
  - `auth_step_up`;
  - `auth_mfa_operator_authorization`;
  - every pending-proof table (`auth_mfa_challenge`, `auth_session_permit`, `auth_step_up`, `auth_mfa_operator_authorization`) has `security_epoch bigint NOT NULL` (§5.4.4).

**`0008_mfa_invariants_rls_and_grants.sql`** is hand-written:
- CHECKs: `verified`, purposes, TTL bounds, hex hashes, `display_name` 1–40 code points with no control characters.
- Back-fill, then drop the temporary defaults.
- Triggers:
  - security state (correction 01, §5.4.4): row creation AFTER INSERT on `auth_user`; bumps AFTER INSERT / UPDATE OF `password` on `auth_account`, UPDATE OF `status`, `email_verified` on `auth_user`, INSERT / UPDATE OF `revoked_at` on `staff_role_grant`, INSERT / UPDATE OF `secret` / DELETE on `auth_two_factor` (deliberately **not** `backup_codes`: regeneration bumps explicitly, a one-code consumption never bumps, §5.4.4), each with the session deletions of the §5.4.4 table; BEFORE UPDATE guard (+0/+1 only). `SECURITY INVOKER`, pinned `search_path`, schema-qualified;
  - session stamp/compare on BEFORE INSERT (no `xmin` exception, §5.4.6), plus the clamp/immutability BEFORE UPDATE trigger;
  - challenge, permit and authorisation immutability and single consumption;
  - `two_factor_enabled` ⇔ verified factor (deferred);
  - qualification backstop (§6.4).
- `CREATE OR REPLACE public.teka_ctx_user()` (§5.6). Owner `teka_authz`, same ACL and search-path rules as 0004; the 0004 text is unchanged.
- Grants:
  - `teka_app`: SELECT/INSERT/UPDATE (no DELETE) on `auth_two_factor`; SELECT/INSERT/UPDATE/DELETE on the challenge, pending, permit and step-up tables; SELECT/INSERT/UPDATE on `auth_mfa_state`; SELECT + `UPDATE (consumed_at)` on authorisations; SELECT + `UPDATE (security_epoch, credential_version, changed_at)` on `auth_security_state`. The guard only lets values grow by 1, so the runtime can only **invalidate**, never revive. The runtime's existing grants already permit its `auth_user FOR NO KEY UPDATE` (§1.10). No new grant on `staff_guard` or `staff_role_grant`.
  - `teka_authz` (stays SELECT-only): column SELECT on `auth_session.teka_*`, `auth_security_state(user_id, credential_version)`, `auth_two_factor(user_id, verified)`.
  - No secret column is readable by `teka_authz`.
  - None of these tables is household-zone, so no RLS policy changes; identity tables stay out of RLS, as in 3A.

Tests: clean apply, idempotent re-run, upgrade from 0006 with 3B.2 data and live parent sessions (back-fill correct, sessions still valid), failed-migration atomicity, `drizzle-kit generate` with no drift, field-for-field comparison with `getAuthTables()` including the plugin.

## 8. Endpoint inventory

### 8.1 Native HTTP (wrapper allowlist; everything else answers 404 before the library)

| Route | 3B.3 | Notes |
|---|---|---|
| 8 existing (`sign-up/email`, `sign-in/email`, `sign-out`, `verify-email`, `send-verification-email`, `request-password-reset`, `reset-password/:token`, `reset-password`) | kept | `sign-in/email` gains the two MFA outcomes (§4). `reset-password` never yields assurance; the security-state bump revokes sessions and pending proofs. *(Correction 01)* `sign-in/email`, `reset-password` and `verify-email` run in the request transaction (§5.4.2); `reset-password` takes the per-adult lock in a `before` middleware (§5.4.3) |
| `POST /change-password` | **new, wrapped** | Strict `{currentPassword, newPassword}`. Teka policy (with e-mail context), NFKC on both, `revokeOtherSessions: true` forced, rate rule `/change-password` 5 per 300 s. MFA-required actors: valid `password_totp` step-up + rotation permit. *(Correction 01)* One request transaction: session resolution → per-adult lock → hash recorded → [step-up consumed, permit inserted] → library (savepoint) → COMMIT (§5.4.3, §5.4.5). After commit: e-mail and audit. The library deletes **all** sessions including the old current token and issues one new cookie (§1.9) |
| `DISABLED_NATIVE_PATHS` changes | — | **Add** `/two-factor/enable`, `/two-factor/disable`, `/two-factor/get-totp-uri`, `/two-factor/verify-totp`, `/two-factor/send-otp`, `/two-factor/verify-otp`, `/two-factor/verify-backup-code`, `/two-factor/generate-backup-codes`. **Remove** `/change-password`: the wrapper forwards through `auth.handler` (router: origin check and rate limit apply), and `disabledPaths` would block that forward; the wrapper allowlist plus the strict body is the gate, as for sign-in. Every other existing entry stays |

### 8.2 Server-only and direct calls (exact inventory; enforced by a static test that greps `auth.api.` and compares with `Object.keys(auth.api)`)

| Call site | Purpose |
|---|---|
| `auth.api.getSession` (`resolveIdentity`) | existing; two-phase refresh (§5.6) |
| `auth.api.tekaIssueSession` (Teka server-only plugin endpoint; `createSession` + `setSessionCookie`) | MFA completion only, with a permit, on the **transaction-scoped** instance of the same request (§5.4.2) |
| `ctx.context.internalAdapter.findVerificationValue` (inside Teka's `/reset-password` `before` middleware) | *(correction 01)* read-only token lookup to take the per-adult lock before the library's reset (§5.4.3) |
| *No other direct call.* In particular never `enableTwoFactor`, `disableTwoFactor`, `verifyTOTP`, `verifyBackupCode`, `generateBackupCodes`, `getTOTPURI`, `viewBackupCodes`, `generateTOTP`, `setPassword`, `verifyPassword`, `changeEmail`, `deleteUser`, `revokeSession(s)`, `updateUser`, `updateSession` | Integration tests call each of these **directly** and over HTTP and expect: HTTP 404; any reachable direct call creates no usable session (hook refusal for session-creating paths) |

Still excluded and absent: admin, organization, impersonation, email-OTP, trusted device (never enabled; the plugin `trust_device` cookie is never set because `verify*` is never called), passkey (later).

### 8.3 New Teka routes (problem+json, strict Zod, same-origin JSON guard, `no-store`)

| Route | Credential | Purpose / key outcomes |
|---|---|---|
| `POST /api/v1/mfa/state` `{}` | `teka3b.mfa` | `{purpose, step}`; no secret |
| `POST /api/v1/mfa/totp` `{code}` | sign_in challenge | §4 → session or `401 mfa_code_invalid` / `410` / `429 mfa_locked` |
| `POST /api/v1/mfa/recovery` `{code}` | sign_in challenge | §6.1 |
| `POST /api/v1/mfa/replacement/start` `{}` | sign_in challenge + operator authorisation (staff, no codes) | §6.1 |
| `POST /api/v1/mfa/enrollment/start` `{}` | enrollment / recovery / replacement challenge | new pending secret → `{qrSvg, manualKey}` once (≤ 3 restarts) |
| `POST /api/v1/mfa/enrollment/verify` `{code}` | same | atomic activation or replacement → `{recoveryCodes}` once; no session; all sessions revoked |
| `POST /api/v1/mfa/cancel` `{}` | any | consumes the challenge, clears the cookie |
| `GET/PATCH /api/v1/account` | session | profile: `displayName` + `expectedVersion`; e-mail read-only; deferred items labelled |
| `GET /api/v1/account/security` | session | enrolment (`verified` factor) vs this session's assurance, separately |
| `POST /api/v1/account/step-up` `{password, totpCode?}` | session | §5.6 |
| `GET /api/v1/account/sessions` | session | own rows only: id, coarse label (browser/OS family from UA), last-activity **day**, `current`; never token or IP |
| `DELETE /api/v1/account/sessions/{id}` · `POST …/revoke-others` · `POST …/revoke-all` | session + valid step-up | own ids only (others or nonexistent → identical `404`). Revoke-all includes the current session (§8.4) |
| `POST /api/v1/account/mfa/recovery-codes` `{totpCode}` | `password_totp` session + step-up | §6.1 |

### 8.4 Account transaction boundaries (H)

Session deletion and other identity-zone writes run in a plain transaction scoped by `user_id = actor` (identity tables have no RLS), **not** inside `withRequestContext`. Deleting the current session there would make the context's later checks fail and roll back the revocation itself.

Order (corrected by correction 01 to the canonical order, §5.4.5): validate identity → `BEGIN` → Teka rate-limit row → per-adult lock (`auth_user FOR NO KEY UPDATE`) → consume the step-up → (revoke-others / revoke-all) `security_epoch + 1`, so pending MFA proofs elsewhere become permanently invalid → delete the adult's challenges and permits → delete the target sessions (step-ups cascade) → audit → `COMMIT`. An in-flight sign-in of the same adult is serialised by the lock: if it commits first, its session is among those deleted; if it commits after, it is a fresh, legitimate password sign-in. After commit: clear the session cookie (names from `auth.$context.authCookies`) when the current session was included, then the Mailpit notification (existing `AfterCommit` pattern).

Password change: the library already invalidates every session including the old current bearer, and returns one new cookie. Teka re-binds assurance only through the rotation permit, a server-verified path.

Accounts without any household (former caregiver, staff without family membership) reach `/app/compte` in the existing shell with a tested no-household state; no household is forced into existence.

## 9. QR code

There is no QR encoder in the installed tree, and no external QR service will be used: the secret never leaves the server process except in the one HTTPS response to the enrolling user.

**Proposal:** server-side SVG from a small, zero-dependency, MIT-licensed encoder. Candidate: `uqr`. Before any install, the implementation task must record:
- the exact version pin, integrity, licence and dependency count;
- primary docs or source review of the SVG renderer (no network, no logging);
- `npm audit` both views before and after, and the lockfile diff.

If Codex rejects a new dependency, the fallback is manual-key-only enrolment (the UX keeps the « clé manuelle » path). That is honest but worse UX. This is Q3; nothing is installed now.

## 10. Test matrix (planned at the source gate; the as-built test inventory is in §13.7)

**Unit**
- Code and recovery-code normalisation and format; `required_assurance`; lifetime selection; step-up window boundaries (0, 10:00, 10:00.001, −1 ms future); problem codes.
- Strict bodies (`method`, `admin`, `trustDevice`, `disableSession`, `userId` → 422).
- Slot selection with `hotp` under a patched clock: T−2/T−1/T/T+1/T+2 and the highest-match rule.
- Redaction helper (§10.1).

**Real PostgreSQL (restricted roles, disposable DBs)**
- Migration: apply, upgrade, back-fill, no drift.
- `auth_two_factor`: UNIQUE `user_id` and `CHECK verified`; a NULL or default insert is refused.
- Security-state triggers (correction 01): every event in the §5.4.4 table bumps exactly once, with its session deletions; no bump on sign-in, challenge, step-up, issuance or a one-code recovery consumption; the guard refuses −1, +2 and any decrease (`teka_app` and migrator); `IS DISTINCT FROM` no-op updates do not bump.
- Session stamp/compare (`TK001` forced by a stale `teka_proof_security_epoch`: request transaction rolled back, no `Set-Cookie`), CHECK and clamp/immutability triggers; `teka_ctx_user()`, every branch: password-only staff, factor holder with a password session, stale version, 8 h at 7:59/8:00, idle 29:59/30:00 before touch, revoked grant → sessions deleted, a new sign-in gives family access.
- **State invalidation, flip-back (B3-STATE-INVALIDATION).** For **every proof kind**, every event is applied **and then reverted**: sign-in, enrolment, recovery and replacement challenges, pending factor, session permit, step-up, operator authorisation.
  - Events and their reversals: suspend → reactivate; grant revoke → regrant; e-mail unverify → re-verify (migrator, scratch DB); reset; revoke-all; factor replacement; second operator authorisation.
  - Expected after the revert: the old proof is **still refused** (`410` / `401` / issuance refused), and no session exists from it. The current-state re-checks are asserted separately (a proof is refused **while** the flag is false).
  - Sessions in the same flips: deleted by the event and not revived by the revert. A staff session issued before revoke → regrant never regains staff scope.
- **Own transitions (B3-OWN-TRANSITION-EPOCH): positive real-PG + real-route tests that must pass.**
  - Staff with an operator authorisation: sign-in challenge → recovery code (no epoch bump; converted challenge and authorisation still valid) → replacement enrolment → completion (factor still `verified`, qualification kept, authorisation and challenge consumed, sessions revoked) → a normal MFA sign-in with the new factor.
  - Former staff (no grant): recovery code → self-service replacement → MFA sign-in.
  - MFA password-change rotation: new session with `password_totp`, the original `teka_authenticated_at`, proof epoch = new epoch; old current token 401.
  - Parent change-password: proof epoch = new epoch.
- **Own-transition negative tests:**
  - a rotation permit named by another request, or whose epoch ≠ the lock-time epoch, is refused;
  - two bumps inside the window are refused (forced: an extra explicit bump injected in a test transaction) — password unchanged;
  - recovery-code **regeneration** invalidates every other pending proof, but a one-code **consumption** does not;
  - a catalog/static test shows `backup_codes` has no trigger and only the two Teka writers.
- **Lock-order matrix (B3-LOCK-ORDER)**, real routes, two concurrent requests of the **same** adult, each arrangement forced deterministically (barrier in a test-only delegate/hook wrapper, or an external lock held then released, stated per test). Default `deadlock_timeout`; any `40P01` fails the test.
  - Pairs:
    - native change-password with each of: MFA TOTP completion, enrolment completion, factor replacement, step-up, revoke-others, revoke-all, reset;
    - reset with each of: sign-in, MFA completion, step-up, revoke-all;
    - operator provisioning with each of: sign-in, MFA completion, enrolment;
    - operator authorisation with each of: replacement start, TOTP completion;
    - 3B.2 household creation (`auth_user FOR UPDATE`) with each of: change-password, revoke-all.
  - Each pair checks: no deadlock, the outcome is one of the safe outcomes, and the observed lock wait is on the per-adult row.
- **Capacity:** each route family (native sign-in, change-password, reset, MFA, account) passes with the request pool at `max: 1`. A negative control (a deliberately nested pool call) must be detected, as in proof 02 A.
- **Request-transaction semantics:** library savepoint rollback keeps the outer transaction usable; a hook refusal inside change-password leaves the hash, the sessions and the old cookie intact while the rate-limit row commits (proof 02 B1 shape); the sign-in hook's challenge INSERT persists after its refusal; mails only after COMMIT; no `Set-Cookie` when COMMIT fails (injected).
- Counter-claim race: 2 and 5 concurrent identical codes → one success.
- Lockout across sign-in, recovery, enrolment and step-up (10th failure locks; failure increments survive refusal).
- Challenge single use under concurrency; permit single use; pending-factor isolation (a pending secret or code never authenticates; plugin row never `verified = false`).
- Atomic activation and replacement with injected failure at each statement (no partial secret, enabled flag or codes; old factor intact).
- Recovery-code CAS / row lock: concurrent same code → one winner; regeneration invalidates old codes; concurrent regenerations → one winner.
- Qualification backstop: concurrent migrator removals → one; runtime refused (§6.4); privilege catalog.
- Lock-order deadlock tests: see the lock-order matrix above (corrected scope; the draft listed only two pairs).
- Pending proof with the old password → TOTP after a reset **fails** (epoch). A reset arriving while the MFA completion holds the per-adult lock waits, then deletes the new session → no surviving session. *(Corrected: the draft's T1/T2 wording no longer applies.)*
- **B3-LOGIN-RESET-RACE regression** (deterministic, real routes + real PostgreSQL; the arrangement is stated in each test, no mocked policy):
  - Codex's arrangement: a test connection holds the adult's `auth_user` row `FOR UPDATE` while a sign-in and a real reset start; the lock is released. With the per-adult lock both requests wait, so the outcome is either "stale sign-in refused" or "sign-in first, then deleted by the reset". In both cases: no usable cookie, `GET /me` with any cookie it set is 401, zero sessions remain (proof 02 D3 shape).
  - The interleaving Codex reproduced on `4fa3755` (the reset **completes** while the sign-in waits after password verification) is forced with a test-only barrier in the verify delegate wrapper (proof 02 D1 shape). Expected: `401`, no `Set-Cookie`, zero sessions.
  - The reverse order (sign-in holds the lock first, barrier after the lock): the reset waits, then deletes the new session → zero sessions (proof 02 D2 shape).
  - The same for change-password vs reset and revoke-all, and for MFA challenge creation (staff and former staff) and MFA completion vs reset.
  - Current-bearer rotation on password change: the old **current** token is 401, the new cookie works, pending MFA proofs and step-ups are invalid. For MFA-required actors the new session has `password_totp` with the **original** `teka_authenticated_at`; for parents it has `password` only.
  - Every failure path above: no `Set-Cookie` header at all.
  - Direct `auth.api.signInEmail` / `changePassword` without the wrapper store → refused.
  - Controls: a fresh old-password sign-in → 401; a new-password sign-in → 200.
- Every global role (superadmin, pedagogical_admin, editorial_owner) requires MFA; a Superadmin is not editorial owner.

**HTTP integration (real handlers and real library)**
- Every native and plugin path over HTTP → 404; every direct `auth.api` call in §8.2 → no usable session.
- Hook allowlist: unknown paths throw.
- Staff never gets a session from `/sign-in/email` (also concurrently with grant changes).
- Enrolment credential refused by family, account, admin and native routes and by `teka_ctx_user()`.
- Moved-cookie / purpose confusion: A's session + B's challenge; B's challenge on A's routes; challenge used after its purpose changed.
- Role revoked mid-enrolment; former staff with a factor logs in to family; suspended, unverified or deleted adult at every step.
- Change-password:
  - parent: all other sessions and the old current token invalid, new cookie valid;
  - staff: rotation keeps `password_totp` and the original 8 h anchor; without a step-up → refused and the password is unchanged (real-PG rollback proof);
  - MFA challenges, permits and step-ups invalid after the change.
- Session list ownership: another adult's id → 404 identical to a random id. Revoke-others / revoke-all including current (committed despite the invalid context).
- E-mails are sent after commit and contain no secret; audit rows contain no secret.
- Rate limits on new routes; step-up method flags ignored or refused; parent 14-day sliding unchanged.

**E2E (Chromium, 4 widths, axe)**
- Staff enrolment and MFA sign-in with a fictional staff adult: real 6-digit codes generated programmatically from the secret kept in memory.
- Wrong, expired and replayed codes; lockout message; recovery-code states, including staff without authorisation (« contactez … »).
- Account settings: profile, sessions on two browser contexts, revoke selected/others/all, password change. No-household account state.
- Visual QA **only** of the safe initial state (before any secret) and post-completion states (after the codes are acknowledged and the page has left the codes view). Never a QR, key or code screenshot.

### 10.1 Test-artifact privacy (J, B3-ARTIFACT-FAILURE-ORDER), from the pinned Playwright 1.64.1 behaviour

*Correction 01: rewritten after scratch proof 03 (§11). The draft relied on an outer `withSecrets` wrapper, `box: true` and a post-run scan. The proof showed that the post-run scan alone acts after emission, that `box: true` drops the failing assertion's location, and that **in-step redaction alone does not stop the page snapshot**: only `PLAYWRIGHT_NO_COPY_PROMPT` does.*

**Measured channels** (proof 03, intentional failures with a non-secret sentinel; the baseline has no safeguard):

| Channel | Baseline (no safeguard) | Safeguard that closed it (proof 03) |
|---|---|---|
| Child stdout (list reporter + test `console.log`) | sentinel present | worker-side wrapper of `console.*` and `process.stdout/stderr.write`, installed at spec-module load, redacts **before** Playwright captures the chunk: raw child stdout clean |
| JSON report `errors[]`, `error` | sentinel present (`Received: "…"`, call log `unexpected value "…"`) | redaction **inside** the named `test.step` callback: catch, rethrow a plain `Error(redact(message))` with redacted stack (matcher result, `errorContext`, `cause` dropped) |
| JSON report `steps[].error` (the named step) | sentinel present | same, so the step's recorded error is already redacted |
| JSON report `stdout[]` | sentinel present | worker-side wrapper |
| `error-context.md` "Error details" | sentinel present | in-step redaction |
| `error-context.md` "# Page snapshot" (aria snapshot of the live page at context close, `playwright/lib/index.js:663-681`) | present for a plain (non-locator) failure **with the value merely visible on the page** | **only** `PLAYWRIGHT_NO_COPY_PROMPT=1`: without the flag, even the fully redacted guarded run wrote a page snapshot containing the sentinel (`guarded_box_false_NO_flag`) |
| Failure screenshot (`screenshot: only-on-failure`) | `test-failed-1.png` written (pixels, not text-scannable) | `test.use({ screenshot: "off", trace: "off", video: "off" })`: no media file |
| Step error location | — | `box: false` keeps `errors[0].location` at the failing assertion line; `box: true` loses it (both clean). **Decision: `box: false`.** The JSON reporter keeps only `test.step` steps, so `Fill "…"` API steps are not reported either way (pinned `runner/index.js:4371`; proof 03 shows no sentinel in any step) |
| Exit status | child exit 1 | child exit 1: the intentional failure **still fails** |

**Rules for MFA specs** (no secret in URLs, logs, artifacts or raw assertions):
- **No secret in an assertion or a URL.** Secrets are never expected values in assertions: booleans only (`expect(noRegisteredSecret(text)).toBe(true)`), never `toMatchAriaSnapshot` / `toHaveScreenshot` on a page that shows a secret. Secrets never appear in a URL (codes are typed into inputs and sent in POST bodies; the `otpauth://` URI is never navigated to).
- **Inside `secretStep` only.** Every action that touches a registered secret (fill, read of the key or codes, TOTP generation) runs inside `secretStep(title, body)`.
- **Live MFA material stays in memory.** The real TOTP secret and codes live only in worker memory and in the private registry file below.

**File plan and order for the implementation** (first commit of 3B.3 integration, before any MFA material exists):
1. `tests/e2e/support/secrets.ts`:
   - per-worker registry (`registerSecret`, `redact`, `noRegisteredSecret`);
   - the worker-side output wrapper installed on import;
   - `secretStep` (`test.step` with `box: false`, redaction inside the callback; original frames kept, else the helper's own frames appended so the location survives).

   Every MFA spec imports it **first**. Registered values are also appended to `test-results/.private/mfa-secrets-<run>.jsonl` (mode 0600, git-ignored, deleted by the runner in `finally`) so that the parent can redact.
2. `scripts/e2e/run.ts`:
   - spawn Playwright with `stdio: ["ignore", "pipe", "pipe"]` instead of `inherit`, with `PLAYWRIGHT_NO_COPY_PROMPT=1` in the child environment for **every** run;
   - buffer the child output, then load the private registry and redact, and **only then print** (nothing is printed before redaction);
   - then scan `test-results/**` (text, JSON, Markdown, file names) and the captured output; on a hit: overwrite the file, report its path, and fail;
   - exit non-zero if the child failed **or** the scan hit;
   - delete the registry file in `finally`;
   - keep the existing JSON-report `webServer.env` redaction.
3. **Privacy gate, must pass first.** `tests/e2e-privacy-gate/{playwright.config.ts, baseline.spec.ts, guarded.spec.ts}` plus `scripts/e2e/privacy-gate.ts` turn proof 03 into a project test. They use a random **non-secret** sentinel, never live MFA material, and run the four variants (`baseline`, `guarded` box false with the flag, `guarded` without the flag, `guarded` box true as a location check). Asserted:
   - the baseline and the no-flag variant **do** leak (positive controls: the scan sees the channels);
   - the guarded variant leaks nowhere: raw child stdout/stderr, printed output, JSON (errors, steps, stdout), `error-context.md`, file names, no media;
   - every child exits non-zero.

   `run.ts` runs this gate **before** building or starting the app and before any spec; a gate failure aborts the run non-zero. CI runs it through the same `npm run test:e2e`.
4. Only after the gate passes in the implementation commit are the MFA specs (`tests/e2e/mfa-*.spec.ts`, each with `test.use({ screenshot: "off", trace: "off", video: "off" })`) added.

**Other channels:** server logs (`webServer` stdout ignored, stderr piped into the captured child output, so they are redacted before printing), audit rows and e-mails (asserted to contain no registered value), visual QA (explicit screenshots of safe states only, each preceded by `noRegisteredSecret(await page.content())`).

The existing 3B.2 logs were scanned clean by Codex; this section is a design requirement for the coming MFA tests, not a claim of a past leak.

## 11. Scratch runtime proofs (proofs 00/01: in-memory adapter; proof 02: real PostgreSQL; proof 03: pinned Playwright; none is project code)

`/private/tmp/teka-phase3b-audit/batch3-scratch/proof-00.mjs` (SHA-256 `a374a602681115fc1ea2ccbe858b11e4c034f2d9b8d5b7c2c0d3c9863c1fe21c`) was run in the 3B `tools` service with the scratch directory mounted read-only. It uses the library's `memoryAdapter`: no database, no network, nothing written to the repository. All secrets were random, kept in memory and never printed.

The output `proof-00.out.json` (SHA-256 `b530e65ebf959f1b182cc1ac5456f6bd4d4562a3f4bbb67db53ec1fe49456b0c`, mode 0600) contains only statuses, booleans, counts, codes and paths. The first run was partly invalid: it shared one rate-limit bucket, so later setup sign-ins were refused. That is corrected and recorded here.

Results used above:
- **P1:** `disabledPaths` gives HTTP 404, but direct calls succeed (`verify-password`, `two-factor/enable`).
- **Hook context paths:** `/sign-in/email`, `/two-factor/verify-totp` (with an existing session), `/change-password`, `virtual:` (server-only, body visible).
- **Hook fields:** returned `data` (assurance, 8 h `expiresAt`) are persisted.
- **Plugin sign-in:** creates then deletes the session and adds 2 challenge rows.
- **Hook refusal:** prevents the plugin after-hook (no row, no challenge, no cookie).
- **Server-only endpoint:** HTTP 404, direct call OK with `Set-Cookie`.
- **Rate limit:** router only.
- **Session-path TOTP:** no lockout.
- **Pending-row recovery code:** accepted on the session path; the second use of the same code is refused.
- **Change-password:** replaces all sessions including the current one; a hook refusal inside it rolls back hash and sessions (**memory adapter only — real-PG proof required**).
- **TOTP:** window ±1, same code reusable, slot identification, format rejection.

**Proof 01** (`proof-01.mjs` SHA-256 `f3f6947a4d57507a90ff2c7db569a6fa64b7712d104917827104139ce9910e0b`; output `proof-01.out.json` `281bc1f4d2fd5f06e365490fb21816d85418f5cca26d7d011aca3f76993eede7`, mode 0600). A Teka-style `emailAndPassword.password.verify` delegate (library `verifyPassword`) recorded the accepted stored hash in an `AsyncLocalStorage` store opened around `auth.handler`. The session hook saw the store with exactly one verified hash, equal to the stored hash, for HTTP `/sign-in/email` and `/change-password`. A direct `auth.api.signInEmail` showed `storePresent: false`. Hashes were compared in memory and never printed. The memory adapter's transaction visibility is not PostgreSQL's, so the change-password compare semantics need the real-PG test.

Not proven yet (implementation task, real PostgreSQL): Drizzle adapter transaction rollback on hook refusal; trigger and privilege behaviour; every lock-order claim; additional fields through the Drizzle adapter. *(Status after correction 01: the first item and part of the third are now covered on real PostgreSQL by proof 02 below; the rest remains open.)*

### 11.1 Proof 02 — real PostgreSQL, request transaction and lock order (correction 01)

**Set-up.**
- Script: `batch3-scratch/proof-02.mts`, SHA-256 `43d6995158702f921c71ad2d962bcf09cb837a45bad973e92329cac0633d038e`; identical to Codex's frozen copy.
- Run: in the 3B `tools` service (`run --rm --no-deps`, scratch mounted read-only) against the **3B PostgreSQL 17.11 server**.
- Database: one disposable `teka_test_*` database, created, migrated with the reviewed 0000–0006 and dropped by the existing helper `tests/integration/helpers/test-db.ts` (`disposableDatabaseDropped: true`).
- Roles: every request runs as `teka_app`.
- Libraries: pinned better-auth 1.7.13, drizzle-adapter 1.7.13 and drizzle-orm 0.45.4, imported read-only.
- Isolation: no DDL, no project file written, the 3B dev database and the 3A stack untouched.
- Scratch config: it mirrors only the pieces under test (e-mail verification not required, no project wrapper). The hooks are scratch stand-ins for the planned ones, not project code.
- Output: `proof-02.out.json` SHA-256 `4dd9026085519e812e4670b028536af0edda85e51a022aaf15572c5750d39e86`, mode 0600, statuses and booleans only. The stderr file holds only the compose lines.
- Run history:
  - first run: an import-path error, nothing ran;
  - second run: completed A–D2, then D3 failed in set-up because the library's built-in reset-request rate limit refused a fourth request from one scratch IP. That run's stderr also held the library router's raw driver dump with query parameters (a throwaway password hash of an already-dropped database, local file, mode 0600). The final run captures console output **before** emission (count and PostgreSQL codes only) and overwrote that file;
  - final run: `COMPLETED`.
- Independent check: Codex re-executed the same source independently (`codex-batch3-source-proof-review.json`, PASS 13/13).

| Case | Result |
|---|---|
| A — `createAuth(tx)`, pool `max: 1` | sign-in `200` + cookie; hook on the same backend PID and the same top-level xid as the wrapper; hash binding equal; session committed with the outer COMMIT; session row `xmin` = top-level xid (no library savepoint on sign-in); request 86 ms; `createAuth` + `$context` 0–1 ms. Negative control (hook uses the outer pool): `waiting_for_connection`, request `403`, no cookie |
| B1 — change-password, hook refuses inside the library savepoint | `403`, no `Set-Cookie`; the hook saw the uncommitted new hash and session deletion on the same PID; recorded verified hash = hash at lock; after the refusal the outer transaction was usable, hash = old, 1 session; after COMMIT: hash unchanged, old current cookie **valid**, the outer rate-limit row committed; account row `xmin` ≠ top-level xid (subtransaction) |
| B2 — change-password accepted | `200` + cookie; after COMMIT: hash changed, **old current cookie invalid**, new cookie valid, 1 session; account row `xmin` ≠ top-level xid |
| C1 — draft order (A: `auth_account FOR SHARE` as a stand-in for the draft's generation lock, then DELETE sessions; B: native change-password) | B blocked on a lock; **real `40P01` deadlock** (B, the change-password, was the victim → `500`) after ~1 s |
| C2 — canonical pre-lock (`auth_user FOR NO KEY UPDATE` first in both) | B waited on the per-adult row; A's DELETE succeeded immediately; no deadlock; B then `401` (its session was revoked by A: serialised, safe) |
| D0 — positive control, 3A-like hook (no hash binding), reset completes while the sign-in waits after verification | stale sign-in `200`, cookie **usable after the reset**, 1 session: Codex's bug reproduced in scratch |
| D1 — same shape with per-adult lock + hash binding | sign-in `401`, no `Set-Cookie`, 0 sessions; fresh old password `401`, new `200` |
| D2 — sign-in holds the per-adult lock first | the reset was observed waiting on the lock; sign-in `200`, then the reset `200`; the sign-in cookie is **unusable**, 0 sessions; controls `401`/`200` |
| D3 — Codex's arrangement (external `auth_user FOR UPDATE`) | both requests waited; after release: reset `200`, sign-in `401` (refused), no usable cookie, 0 sessions; controls `401`/`200` |

Scope: scratch evidence of feasibility and of the lock semantics on the current schema. It is **not** the project implementation, not a fix of the published app, and not a test of the future triggers (§5.4.8).

### 11.2 Proof 03 — pinned Playwright, artifact privacy before emission (correction 01)

**Set-up.**
- Files: `batch3-scratch/run-proof-03.mjs` (SHA-256 `b30d311bf226f6d7ba7bebecc96dc03fb0715b3a910df68e19fa0c76e18c0dd3`), `pw/pw.config.mjs` (`8ebfc41d…d4ec`), `pw/baseline.spec.mjs` (`355fe55e…90cd`), `pw/guarded.spec.mjs` (`728c954d…8336`).
- Run: in the 3B `tools` service with pinned `@playwright/test` 1.64.1 and its bundled `chromium-1248`, page content set in memory, no network, no app, no MFA material.
- Sentinel: a random, **non-secret** sentinel generated by the runner and never printed.
- Output: `proof-03.out.json` SHA-256 `1e9018a54f8233cc68773dea2653480a654799c08e38bbc40b3e870974dc47c9`, mode 0600; artifacts under `batch3-scratch/pw-out/` (sentinel only).
- Run history:
  - first run: baseline vs guarded with `box: true`;
  - second run: added `location` frames; still no location;
  - third run: `box` true/false;
  - final run: added a plain failure with the value only visible on the page, plus a guarded run **without** the flag.
- Independent check: Codex independently executed the first (`box: true`) version (`codex-batch3-privacy-proof-review.json`, PASS 10/10) and then these exact final files, with the same four hashes (`codex-batch3-privacy-proof-v2-review.json`, PASS 10/10).

| Variant | Exit | Sentinel in raw child stdout / printed / JSON / `error-context.md` | Location kept | Notes |
|---|---|---|---|---|
| `baseline` (no safeguard) | 1 | **yes** / no (runner redacted before printing) / **yes** (errors, step error, stdout) / **yes** (error details; page snapshot for the plain failure) | yes | screenshot PNG written |
| `guarded_box_true_flag` | 1 | no / no / no / no | **no** | no media |
| `guarded_box_false_flag` | 1 | no / no / no / no | **yes** (assertion line) | no media — **chosen** |
| `guarded_box_false_NO_flag` | 1 | no / no / no / **yes: "# Page snapshot"** | yes | proves the flag is required in addition to in-step redaction |

## 12. Unresolved questions (for Codex)

| Id | Question | Current recommendation |
|---|---|---|
| Q1 | Register the plugin (schema, format, after-hook net) vs Teka-only table | Register; zero plugin endpoints served or called (§2). *Codex accepted this direction in principle (`codex-batch3-source-review-00-review.json`); implementation still gated* |
| Q2 | Verified-hash binding through `emailAndPassword.password.verify` + `AsyncLocalStorage` (§5.4) vs a second locked scrypt | Binding (one scrypt, same library primitive), now compared **under the per-adult lock in the same request transaction** (§5.4.3); real-PG scratch evidence: proof 02 D0–D3. Accepted in principle by Codex **if** the implementation's real-PG tests prove it. Fallback unchanged: a locked second `verifyPassword` |
| Q3 | QR dependency (`uqr` exact pin after review) vs manual-key-only | QR + manual key preferred by Codex; exact pin, source and audit review **before** any install (implementation task); manual key always shown |
| Q4 | ~~May a staff member with a valid recovery code self-replace without the operator?~~ | **Withdrawn as a question (correction 01):** settled by the accepted AUTHENTICATION_SECURITY §5 — staff factor reset needs the project-owner-verified guarded operator authorisation (§6.1). Not a new owner-policy gate |
| Q5 | Sign-in / change-password vs reset race | **No longer residual:** Codex confirmed it on `4fa3755` (B3-LOGIN-RESET-RACE, P2). Fixed by design for every adult (§5.4), with regression tests (§10); goes into the final 3B report as a corrected finding |
| Q9 | `TK001` from the session trigger surfaces as a library 500 | *Corrected:* it aborts the request transaction, so the wrapper rolls back and sends no cookie (cookies only after COMMIT, §5.4.2); with the per-adult lock it is a backstop; a real-PG test forces it |
| Q10 | *(new)* Request-transaction trade-offs: one pool connection held during scrypt; the rate-limit increment is lost when an **unexpected** error rolls the request back | Accept (§5.4.2): handled failures (wrong password, wrong code, refusals) commit; pool `max: 1` tests prove one connection per request; the pool size is set above the expected concurrent auth requests |
| Q11 | *(new)* Per-adult lock mode: one mode, `FOR NO KEY UPDATE`, for every runtime acquisition (concurrent sign-ins of one adult serialise after scrypt) vs `FOR SHARE` for plain sign-in (proof 02 used it) with a risk of SHARE→EXCLUSIVE upgrade deadlocks | One mode (§5.4.5 point 5) |
| Q6 | `twoFactor.secret` `index: true` in the plugin schema | Follow the schema test; an index on ciphertext is harmless but useless |
| Q7 | Step-up required for revoking one's own sessions | Yes, per the instruction; an attacker holding a session could otherwise sign the owner out everywhere |
| Q8 | Device label granularity | Browser and OS family only; last activity to the day |

*(Historical, source gate:)* Nothing in this note is implemented, migrated, tested in the project or approved. **Stop here for Codex's independent review before any MFA integration or schema change.** *(Correction 01 does not change this: proofs 02/03 are scratch evidence outside the repository; B3-LOGIN-RESET-RACE stays open until the implementation passes Codex's fixed probe.)*

---

## 13. As-built record and implementation refinements (batch3-implement-00 + batch3-implement-01)

### 13.1 Status and scope

- **Implemented in the working tree** (uncommitted, branch `codex/phase3b-family-security`, base `4fa3755`): the 3B.3 account and MFA **backend** — migrations 0007/0008, the request-transaction auth wrapper, the per-adult lock, the security epoch, staff MFA enrolment/sign-in/recovery/replacement, step-up, account settings and session revocation, the guarded operator replacement authorisation, and the test-artifact privacy safeguards. batch3-implement-00 stopped on the session limit before its handoff; batch3-implement-01 continued from that exact partial tree (nothing reverted) and applied Codex's corrections below.
- **Not done here:** the French responsive account/MFA UI, browser E2E, the consolidated report, commits/push/CI (next internal task, after Codex's backend review). No migration was applied to `teka_dev`; the published B app was not rebuilt or restarted. `STAFF_FUNCTIONS_AVAILABLE` stays false.
- **Deviations from §§5–10, stated:** the per-request store is a plain scope object closed over by the request's `createAuth({ db: tx, scope })` instance (`src/server/auth/scope.ts`), not `AsyncLocalStorage` (same property: memory of one request, never logged or persisted). The planned static test "every auth-zone writer calls `lockAdult` first" is replaced by the narrower static inventory of §13.7 plus the real-PG race tests; it does not parse every writer.

### 13.2 Implementation refinements R1–R4 (as built)

| Id | As built | Evidence |
|---|---|---|
| R1 state-row privilege | `GRANT SELECT, INSERT` + `UPDATE (credential_version, security_epoch, changed_at)` on `auth_security_state` to `teka_app`; no DELETE (the row goes with its adult by cascade); TRUNCATE refused by trigger. Triggers stay SECURITY INVOKER. `teka_authz` and role/guard ACLs unchanged | `mfa-schema.test.ts` "a real registration as teka_app creates the state; verification and password reset bump it with their own privileges"; catalog privilege test |
| R2 statement time and rotation lifecycle | Database clock (`statement_timestamp()`) for every expiry; **post-wait** discipline of §13.4; the rotation permit has no FK to the session (`source_session_id` plain uuid, unique), so the native old-session DELETE cannot cascade it away; consumed by `DELETE … RETURNING` bound to the in-memory permit id, the rotated session and the epoch recorded under the lock | `account.test.ts` rotation tests; `session-cascade-lock.test.ts` R2 group |
| R3 qualification removals | BEFORE ROW guard on `staff_role_grant`, `auth_user`, `auth_two_factor` (UPDATE/DELETE) evaluates qualification **at each row change** (earlier changes of the same transaction visible): runtime → `42501`; other writers lock `staff_guard` and recount the others with a fresh snapshot (`last_superadmin`). No runtime grant/qualification-removal privilege; `teka_authz` read-only | `mfa-schema.test.ts` R3 group (one transaction removing two conditions; two adults; concurrent different paths; raw migrator; replacement keeps qualification) |
| R4 commit/error boundaries | `runAuthTransaction`: handled outcomes commit, thrown errors roll back, a failed COMMIT is `500 unknown_outcome` with no cookie and no mail; after-commit effects only after COMMIT; a refused change-password deletes only its own unconsumed permit | `account.test.ts` R4 group (TK001 forced, failed COMMIT on MFA issuance and on password change, savepoint refusal) |

### 13.3 Source-gate design IDs → as built

| Id | As built |
|---|---|
| B3-GUARD-PRIVILEGES | The runtime never removes a qualification (R3 guard, `42501`), so it never needs `staff_guard`: **no** grant on `staff_guard` or `staff_role_grant` writes to `teka_app`; operators and the migrator take L1 first |
| B3-PURPOSE-ROLE-RACE | One classifier for every library session creation (`databaseHooks.session.create.before`, allowlist of three paths, everything else `TEKA_NO_PASSWORD_PROOF`); MFA-required adults get a limited hashed-token challenge (separate table, path-scoped cookie), never a session row; assurance set in the same INSERT |
| B3-LOGIN-RESET-RACE | Verified-hash binding compared under the per-adult lock in the request transaction (`classifySignIn`), reset pre-lock in `hooks.before`, change-password lock before the library check; `login-reset-race.test.ts` (Codex's shapes, both lock arrangements, positive control). **Open on the published app** until Codex's fixed-app probe |
| B3-STATE-INVALIDATION | Monotonic `security_epoch` (guard: stay or +1), bumped by triggers and explicit own transitions; every proof epoch-bound; flip-back tests in `security-epoch.test.ts` |
| B3-ARTIFACT-FAILURE-ORDER | Playwright guard (`tests/e2e/support/secrets.ts`, `scripts/e2e/privacy-gate.ts`, Codex PASS 12/12) and, for Vitest, §13.5 |
| B3-LOCK-ORDER | §5.4.5 with the correction of §13.4; `auth-lock-order.test.ts` (pool max 1, same-adult pairs) and `session-cascade-lock.test.ts` |
| B3-OWN-TRANSITION-EPOCH | One-code consumption never bumps (no `backup_codes` trigger); regeneration bumps explicitly after the new set; completion consumes own proofs before the factor write; rotation permit rule of §5.4.4; static writer inventory §13.7 |

### 13.4 Corrections of batch3-implement-01

**B3-SESSION-CASCADE-LOCK (P2, Codex real-PG reproduction).** `auth_step_up.session_id … ON DELETE CASCADE` makes every session DELETE lock the session row and then its proofs. The pre-fix proof consumption locked a proof first (under L2) and deleted its session later; a concurrent DELETE of that session without L2 (native sign-out, the library's expired-session cleanup in `getSession`, the staff idle cleanup) took the session row and waited on the proof: `40P01`. The fix is one rule, **session row before proof**:
- `consumeStepUp` (`src/server/account/step-up.ts`) is three statements: (1) the session row `FOR UPDATE` (may wait; zero rows = the session is gone → refused); (2) the session's unconsumed proofs of the epoch `FOR UPDATE`; (3) a fresh `UPDATE … RETURNING` that checks the window, method, epoch and session expiry. It is the only locker/updater of proofs (static test); nothing deletes proofs except the cascade.
- Every no-L2 deleter deletes ONE session row by id or token and holds nothing else besides its L0 row; every multi-session deleter (revoke-others/all, change-password, reset, triggers on status/verification/grant/factor/password, operators) holds L2 first.
- Considered and rejected: a BEFORE DELETE trigger taking L2 after the session row (inverts L2/L5); serialising the library's internal deletes behind L2 (not reachable without changing library primitives).
- Outcomes: the deleter first → the consumer queues on the session row, then finds it gone → `403 step_up_required` (safe refusal, nothing consumed); the consumer first → the deleter queues, then deletes nothing. Proven in `session-cascade-lock.test.ts`: a labelled SQL control reproducing Codex's cycle (`40P01`, counted by `pg_stat_database`), the fixed function in both orders, and real handlers — revoke-all, current-session revoke and MFA password rotation (staff, and former staff with a parent lifetime) vs native sign-out; sign-out first vs revoke-all; the library's expired cleanup vs revoke-all; a staff request vs staff revoke-all — each with no 500, the expected positive outcome and no deadlock.

**R2 post-wait clock.** A statement that waits for a row lock keeps its pre-wait `statement_timestamp()` (and an UPDATE re-check after the wait reuses it). Rule: **a locking statement carries no clock; every time decision is a later statement**. As built:
- `lockAdult`: lock statement only; `AdultState.now` comes from the following state read (post-lock). Session `teka_authenticated_at` of a sign-in that waited is therefore post-wait.
- staff idle/absolute touch (`evaluateSession`): its own short transaction (savepoint inside a request transaction): session row `FOR NO KEY UPDATE`, then the check-and-touch UPDATE; a session deleted meanwhile → `unauthenticated`, an expired one → deleted, `session_expired`.
- step-up consumption: above. MFA challenge: row locked, liveness read by the next statement. Operator authorisation: candidates locked, expiry decided by the next statement. Lock-out: row locked, `locked_until` compared by the next statement.
- Statements that keep a clock in a WHERE are pinned by a static test with their reason: the two permit `DELETE … RETURNING` (permit inserted by the same uncommitted transaction: no other transaction can lock it), dead-challenge cleanup (an earlier clock only deletes fewer rows), and the two fresh statements above. Session INSERT trigger: a pre-wait clock only makes the future-time refusal stricter and the stamped activity earlier (conservative).
- Real lock-wait tests crossing each boundary with in-window controls: adult lock (authenticated time ≥ release time), idle 29:58 + 3 s wait → expired (control 29:00 → touched; labelled control: the pre-fix single UPDATE does touch the expired row), step-up 9:58 + 3 s → 403 (control 9:00 → 200), challenge expiring 2 s into a 3.5 s wait → 410 (control → signed in), authorisation likewise → 409 (control → replacement_ready).
- Factor replacement keeps `last_totp_counter = greatest(old maximum, verified slot)`: a replacement verified at slot s−1 after the old factor claimed s+1 completes; slots ≤ s+1 stay used whichever factor produced them; the new factor signs in from s+2 (test in the same file).

**B3-PRIVACY-ADAPTED-SPECS.** See §13.5.

**B3-LIVE-SESSION-LIST (P3, inbox update during batch3-implement-01).** `GET /api/v1/account/sessions` listed every unexpired row; a staff session of another device idle for more than 30 min or past its 8 h anchor (still before `expires_at`, deleted only at its own next request) was shown as active. It now lists exactly the sessions `evaluateSession` would accept: unexpired, current credential version, `password_totp` when the adult needs MFA, `staff_absolute` for a staff grant, and the 30 min / 8 h limits for `staff_absolute` rows; parent and former-staff (`parent_sliding`) rows are unchanged. No permission change. Test: `account.test.ts` (29 min listed, 31 min and 8 h 1 min not listed, current always, the row still present until its own request).

**Codex's additional session-first control** (`codex-batch3-session-first-control-review.json`, adult lock → source session FOR UPDATE → consumption → session DELETE is safe against a no-lock DELETE) matches the as-built order; the former-staff (MFA, parent lifetime) password rotation vs sign-out race is covered as well.

### 13.5 Vitest artifact privacy (integration suites)

- `tests/integration/helpers/secrets.ts` `registerResponseSecrets` registers, **before the test sees the response**, every `Set-Cookie` value (raw, URL-decoded, both halves of a signed value; a malformed header whole) and the secret JSON fields (`manualKey`, `qrSvg`, `recoveryCodes`, `backupCodes`, `totpURI`, `secret`, `token`, `permitId`). It runs inside `h.call` for every response, in `cookieJar`, in the direct route helpers of the older specs (`registeredApi`) and around direct library-handler calls; the recording mailer registers every e-mailed link. Assertions on bearer values in the adapted specs are booleans or lengths.
- `scripts/test/run-redacted.ts` pipes Vitest's output, **removes ANSI escape sequences** (a diff highlight can split a value) and redacts before printing; children run with `NO_COLOR=1` and without `FORCE_COLOR` (the colour library treats `FORCE_COLOR=0` as "force"). Registry: `test-results/.private/`, directory 0700, file 0600, deleted in `finally`. After the run, the files of `test-results/` **written by this run** are scanned (a hit is redacted in place, reported by path and fails the run). *Found during batch3-implement-01:* the first full run scanned every file, and four 6-digit substrings of timestamps in an older, unrelated gitignored report (`test-results/vitest-integration.json`) matched registered 6-digit TOTP codes: no secret was involved, but that file was rewritten in place. The scan is now run-scoped.
- `npm run test:privacy-gate:integration` (`scripts/test/integration-privacy-gate.ts`, specs `tests/privacy-sentinel/`, outside the unit/integration projects): a random NON-SECRET sentinel reaches five deliberately failing tests only through the shared registration path; the gate never registers it. Guarded run through the real runner: non-zero, no sentinel (with or without escape sequences), 5 failure locations kept, expected counts, redaction mark, registry deleted; an artifact written by a spec during the run is found and redacted, a stale artifact planted before the run is left untouched, no other file holds the sentinel; control run without the runner: non-zero and the raw output does contain the sentinel (14 checks).

### 13.6 Complete lock inventory (as built)

Levels: L0 one rate-limit row · L1 `staff_guard` (operators/migrator only) · L2 the adult's `auth_user` row · L3 `auth_security_state` · L4 account, verification, grants, MFA state, factor, challenges, pending factors, permits, authorisations · L5 `auth_session` row · L5′ that session's `auth_step_up` rows.

| Path | Order |
|---|---|
| Sign-in (password) | L0 → reads + scrypt → hook: L2 → state read (post-lock clock) → challenge INSERT or session INSERT (trigger L3 FOR SHARE) |
| Reset-password | L0 → token read → L2 → verification DELETE → sessions DELETE (L5 → L5′ cascade) → account UPDATE (trigger L3, stale L5 DELETE) |
| Change-password | L0 → getSession → L2 → [staff: L5 touch] → [MFA: L5 FOR UPDATE → L5′ → permit INSERT] → library: sessions DELETE (L5 → L5′) → account UPDATE (L3) → session INSERT |
| Verify-email | L0 → `auth_user` UPDATE (its own L2) → trigger L3 → sessions DELETE |
| Sign-up, request-reset, send-verification | L0 → new rows only (user/account/state; or one verification token row; or nothing but the JWT) |
| Sign-out; library expired cleanup | [L0] → ONE L5 row DELETE → L5′ cascade |
| Parent refresh | ONE L5 row UPDATE |
| Staff request (idle/absolute) | own short transaction: ONE L5 row lock → UPDATE or DELETE (→ L5′) |
| Account mutating routes | Teka L0 → L2 → session re-evaluation (staff: L5 touch) → route |
| Step-up | … L2 → hash + scrypt → [TOTP: L4 MFA state] → step-up INSERT (FK KEY SHARE on L5 and L2) |
| Revoke one / others / all | … L2 → L5 FOR UPDATE → L5′ → [others/all: L3 bump, L4 deletes] → L5 DELETE(s) (→ L5′) |
| Recovery-code regeneration | … L2 → L4 MFA state → L5 → L5′ → L4 factor UPDATE → L3 bump → L4 deletes |
| `/mfa/*` | challenge read → Teka L0 → L2 → challenge L4 → MFA state L4 → [authorisation L4] → factor/pending L4 → [completion: factor write → L3 trigger, sessions DELETE] → [TOTP: permit INSERT → session INSERT] |
| Operators (provision, authorise replacement) | [L1] → L2 → L3/L4 → sessions DELETE |
| 3B.2 family writes | L2 FOR UPDATE → household-zone rows |

Every L3–L5′ lock of an adult is taken under that adult's L2 except the no-L2 rows above, which hold one L5 row (plus L0) and then only that session's L5′ rows; every L5′ locker holds the L5 row first. No transaction locks two adults' auth rows; household-zone and auth zones never cross.

### 13.7 As-built tests (Phase 3B.3 additions)

Unit: `tests/unit/{mfa,account,redaction,lock-inventory}.test.ts` and the adapted native-surface expectations of `policy-and-http.test.ts` (nine wrapped routes; `/change-password` wrapped, every other dangerous native path and every two-factor endpoint disabled). Integration (real PostgreSQL 17, `teka_app`): `mfa-schema`, `mfa-flows`, `mfa-recovery`, `mfa-native-surface`, `account`, `security-epoch`, `staff-session`, `auth-lock-order`, `login-reset-race`, `session-cascade-lock`, and the 0006-upgrade / live-parent-session / failed-migration-atomicity cases of `migrations`; the pre-3B.3 specs were adapted deliberately (MFA cookie and session-revocation semantics), not weakened. Privacy gates: `test:privacy-gate` (Playwright) and `test:privacy-gate:integration` (Vitest). Counts and receipts are in the handoff (`batch3-implement-01-result.json`).
