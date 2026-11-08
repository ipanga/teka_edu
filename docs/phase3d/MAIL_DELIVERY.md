# Phase 3D.1 — transactional e-mail: provider architecture, delivery and outbox

> **Dated note (2026-11-08, Phase 4 Stage 4.0 A2):** the template version is now **`teka-mail-v2`** (source `1406527`). Only the `mfa_recovery_requested` notice body changed (Root M1); details and the effect on pending v1 jobs are in §15. Mailpit stays the local and CI provider; Resend is still not wired, activated or sent through. Exact-head CI of `1406527` PASSED (Root-verified run 42503725501), and the canonical local app was refreshed, app only, with an empty outbox before and after (§15).

> **Current status (end of Phase 3D, 2026-10-29):** D1 is committed as `179c191` (actual CI 40679254103 SUCCESS). The mail code is unchanged through D2, D3 and the readiness correction `62ae8947…`, whose exact corrected-source CI 40927316427 SUCCEEDED (Root verified; §14). The official Resend SDK factory code exists server-only and is mock-tested, but is **not runtime-imported, wired or activated**; `getEnv` refuses production; Mailpit runs only in local development and CI; no real send. Webhooks are **deferred** (W2): no handler, table or signature test. The domain verification and the saved key's existence are owner-reported only; the key scope, the domain state and tracking are UNVERIFIED. Not owner-accepted; not production-ready. The D1-time header below is the earlier, staged / not yet committed state, kept as dated history.
>
> **Dated history — D1-time status (2026-10-28, task `phase3d-batch1-stage-06`): SOURCE IMPLEMENTED (task `phase3d-batch1-source-01`), CORRECTED for Root's six review findings (§9), SQL apply gate passed, D stack self-checks pass (§10). Root's independent QA found two issues, both corrected (§11). Root's independent re-verification of source 412 `ef2cdd9c…` passed its non-browser checks (§12). Root's final local D1 gate: actual PASS WITH BLOCKERS (local D1 only) after its browser QA. Curated evidence is in [`evidence/codex/d1/`](evidence/codex/d1/COPY_MANIFEST.json), and the exact D1 index is staged. Root's actual-index review, the commit, push and actual exact-head CI are pending (§13).** Written by Claude Code CLI (native Claude Max subscription) under Codex (Root) orchestration, following Root's architecture gate (`codex-architecture-gate.json`: Q1–Q16 resolved). Migration `0016_mail_outbox.sql` was corrected in place while it was still unapplied, and is now **applied to the isolated D canonical database and FROZEN** (§10; forward migrations only); the D stack of `compose.phase3d.yaml` runs (app 3004, db 5436, Mailpit 8028/1028; fixture app 3005 not started). The real-PostgreSQL suites, including the correction regressions, and the Mailpit E2E suite **ran and pass** there (§10). No Resend API call, key, credential-store read or real e-mail. Not owner-accepted; Phase 3D is not complete.

## 1. What changed and what did not

| Kept exactly | Changed |
|---|---|
| The public `Mailer` type and its five methods; `SECURITY_NOTICE_KINDS` / `SecurityNoticeKind` (re-exported); the accepted French wording of every message and notice (byte-compared with `de339f7`) | `createMailer(cfg)` is now a thin composition: pure renderer → frozen payload + key → bounded delivery → best-effort ledger |
| Better Auth flows, token lifetimes (verification 24 h, reset 30 min, invitation 7 days), single-use semantics, invitation recipient binding, rate storage, MFA, step-up and role logic | The five after-commit `sendSecurityNotice` / `sendPasswordChanged` call sites (change-password, password reset, session revocation, recovery-code regeneration, recovery-code use, recovery request, MFA enrolment / replacement) now **stage** the notice in their existing transaction (`stageNotice`) and dispatch it after COMMIT; the operator command stages its notice in its authorisation transaction |
| Token-bearing mails (verification, reset, invitation) stay **in memory, after COMMIT only**; nothing about their link, token, address or body is persisted (plaintext or encrypted) | The invitation route keeps its answer (`sent` = accepted; `failed` = failed **or unconfirmed**); its awaited send now has an **8 s total** budget |
| `getEnv()` accepts only `TEKA_ENV` local / test / ci | `getEnv()` additionally refuses `MAIL_PROVIDER` ≠ `mailpit`, any `RESEND_API_KEY` / `RESEND_WEBHOOK_SECRET`, `RESEND_BASE_URL`, `RESEND_USER_AGENT`, `RESEND_DEBUG` and `MAIL_REPLY_TO` (variable names only in errors) |
| Mailpit for local development and CI | Cookie prefix `teka3d` (D stack isolation) |

## 2. Modules (`src/server/mail/`)

| Module | Role |
|---|---|
| `catalog.ts` | Closed catalogue: token-bearing kinds vs token-free kinds; `MAIL_TEMPLATE_VERSION = teka-mail-v1` (*D1-time value; `teka-mail-v2` since 2026-11-08, §15*); the accepted notice texts; invitation validity 7 days (a unit test proves it equals migration 0006's SQL interval) |
| `templates.ts` | Pure, deterministic French renderer: subject, plaintext, HTML (single column ≤ 560 px, `lang="fr"`, viewport, preheader, Direction A colours with AA contrast, descriptive link text plus the visible URL, no image, script or remote resource). **Local** mode keeps the accepted local-inbox disclaimer; **production** mode has none, adds a neutral footer (« Message automatique de Teka Edu … adressez-vous au responsable du projet Teka Edu », no invented address, no Reply-To — Root Q3/Q4) and a post-render check refusing any `localhost`, loopback, `.test`, `http://`, « développement », « boîte de test » or Mailpit text. Links must be on the configured origin, without userinfo; production origin HTTPS and non-loopback |
| `config.ts` | Pure configuration: `assertLocalMailSelection` (used by `getEnv`) and `validateProductionMailConfig` (production checklist: `TEKA_ENV=production`, `MAIL_PROVIDER=resend`, a single-token `re_…` key ≤ 256 characters, `MAIL_FROM` exactly `Teka Edu <notifications@notify.tootiye.com>`, `APP_ORIGIN` exactly `https://edu.tootiye.com`, no SMTP variables, no SDK overrides, no Reply-To). Issues name rules only; the result is frozen, branded (WeakMap) and **carries no key property**. Not called by any runtime in 3D |
| `outcome.ts` | Attempt classes and the pure decision (§3); bounded backoff; untrusted `Retry-After` parsing |
| `delivery.ts` | `freezeMail` (render once, opaque UUID dispatch id, key `teka-mail/v1/<id>`), `attemptOnce` (an `AbortController` per attempt fired at min(per-attempt 5 s, remaining budget); the transport cancels its real I/O; **no `Promise.race`**), `deliver` (≤ 3 attempts, 15 s background / 8 s awaited) |
| `transports/mailpit.ts` | SMTP to the local inbox only (`assertLocalSmtp`). The transport opens the socket itself (nodemailer `getSocket`) and destroys it on abort; classification by what is known: never connected → definite refusal; a 4xx / 5xx reply → definite refusal / rejection; anything else after connecting → uncertain. **Not idempotent**: never retried after an uncertain attempt |
| `transports/resend.ts` | Resend over an **injected** client (never imports the SDK): one frozen provider payload object per message and the same idempotency key on every attempt; the attempt's signal goes to the SDK, which passes it to `fetch`. Untrusted results: allowlisted error names cross-checked with their status codes, UUID-shaped ids, `Retry-After` only from an own string header; the vendor `message` and headers are never read beyond that, logged or stored |
| `resend-client.ts` | The only constructor of the official SDK (`resend@6.35.0`): only from a validated production configuration; approved API origin and fixed user agent passed explicitly; `RESEND_BASE_URL` / `RESEND_USER_AGENT` / `RESEND_DEBUG` refused again at construction; debug must be off; only `emails.send` exposed. **No runtime module imports it in 3D** (the production build contains no SDK code: §7) |
| `outbox.ts` | Durable token-free outbox (§4) |
| `ledger.ts` | Best-effort metadata trace of token-bearing mails (§4) |
| `codes.ts` | Closed status and outcome-code vocabularies shared with the SQL CHECKs |

## 3. Outcomes, retries and idempotency

- An **attempt** is `accepted` (validated Resend id / SMTP 250), `rejected` (definite permanent refusal), `refused_retryable` (definite temporary refusal: 429 rate limit, SMTP 4xx, connection never opened), `uncertain` (timeout, transport loss, 5xx, `concurrent_idempotent_requests`, malformed success) or `conflict` (`invalid_idempotent_request`).
- **Uncertainty is sticky** for the logical message: once an attempt may have been accepted, only a later validated acceptance of the same frozen intent settles it. A later definite refusal, the attempt cap, the budget or the window end it as `abandoned_unknown` — never as "not sent".
- Final statuses: `accepted`, `rejected`, `abandoned_not_accepted` (every attempt a definite refusal), `abandoned_unknown`, `abandoned_changed` (outbox only, §4). `accepted` is a provider **acceptance**, never delivery.
- **`accepted` with `uncertain = true` is valid and intended.** `status` is the outcome of the logical message; `uncertain` is its sticky HISTORY flag. A row `accepted` + `uncertain` means an earlier attempt may already have been accepted (timeout, lost lease…) and a later attempt of the same frozen payload under the same key was validly accepted. The message was accepted **at least once**; with Resend's 24-hour idempotency a duplicate is unlikely but **not excluded**, and nothing claims "exactly once". Only `accepted` + `uncertain = false` means a single attempt path with no doubtful attempt before it.
- At most **3 attempts**; backoff ≈ 0.5 s then ≈ 2 s with jitter; a `Retry-After` is honoured only when it fits the remaining budget (in memory at most 10 s; durable at most 10 minutes), otherwise the dispatch **stops or defers** — it never retries earlier than the provider asked. Parsing is bounded: a valid delta-seconds of any length (even far beyond a safe integer, at most 6 significant digits are ever converted) is kept and capped at one day, so a huge interval stops the dispatch instead of falling back to the short backoff; an HTTP-date is capped the same way; only malformed values (negative, fractional, exponent, non-string, unparsable) are ignored, and then the caller's own bounded backoff applies.
- **Budgets:** 15 s for background dispatches; **8 s total** for the awaited invitation (Root Q5); every attempt is cancelled for real at min(5 s, remaining).
- **Resend idempotency:** same key + same payload is de-duplicated for **24 hours only**; a different payload under the key is a 409 conflict. The payload and key are frozen once per logical message; the outbox re-renders and **byte-verifies** before every attempt (§4). Every durable attempt starts before `created_at + 23 h`, so strictly within 24 h of the first attempt. **No exactly-once delivery is claimed**: a process crash loses an in-memory key; SMTP (Mailpit) has no idempotency at all, so an uncertain SMTP attempt is never retried.
- Resend's default rate limit (10 requests / s per team) is far above Teka's local-grade volume; no client-side queue.

## 4. Durable outbox and metadata ledger (Root Q1 option C; migration 0016)

One table `mail_outbox` (no new role, no `SECURITY DEFINER`, no row-level security: it holds no child, household, address or content):

- **Outbox rows** (`password_changed`, `security_notice` only): adult id (pseudonymous, no foreign key), notice kind, template version, `recipient_digest` = HMAC-SHA256(address) and `payload_digest` = HMAC-SHA256(whole rendered payload) under a key derived (HKDF) from `BETTER_AUTH_SECRET`. The idempotency key is a generated column `teka-mail/v1/<id>`.
- **Stage** inside the business transaction (same connection, same COMMIT): rollback ⇒ no row, no dispatch, no database call after it.
- **Dispatch** after COMMIT, never inside a transaction and never holding a pool connection across a provider call. The 15 s budget is a **monotonic** deadline taken before the first pool acquisition, so pool waits and slow statements consume it. Per attempt: claim (`UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)`, attempts + 1, 60 s lease) → **pre-send check**, ONE statement and the LAST await before the provider call: this worker still owns the claim (status and claim token), the fresh remaining lease and 23-hour window on the database `clock_timestamp()`, and the **current** address. The remaining times are anchored to a local monotonic time taken BEFORE that statement, so a slow answer only shortens them. Then, synchronously: re-render with the code's template → compare both digests (any difference in recipient, sender, rendering or template ⇒ `abandoned_changed`, nothing sent) → one attempt whose real `AbortSignal` fires at min(5 s, budget left, lease left − 2 s release margin, window left − 2 s). **With less than 500 ms of that left, nothing is sent** (no forced minimum attempt). A lost claim sends nothing and reports `lease_lost`; an unreadable clock value or a short lease / budget puts the job back to pending with its uncertainty unchanged. Only a closing window ends it: `abandoned_not_accepted`, or `abandoned_unknown` if it was already uncertain. Then release by claim token. A retry waits in the row (`not_before`); while the in-process budget allows, the same process claims it again.
- **Sweep** (at most once a minute per process; bounded): an expired lease is **uncertain** (Resend: back to pending with the same key inside the window; SMTP: `abandoned_unknown`, never re-sent); a pending job past `created_at + 23 h` is abandoned (`abandoned_unknown` if uncertain, otherwise `abandoned_not_accepted`), never blindly re-sent; up to 3 stale due jobs (older than 30 s: left by a crash after COMMIT, or pending because the concurrency cap was reached) are dispatched.
- **Recovery triggers** (Root D1-OUTBOX-RECOVERY-TRIGGER):
  - once, 5 s after the server process starts (`src/instrumentation.ts` → `mail/recovery.ts`; Node.js runtime only, never during `next build`);
  - after **every** committed auth request transaction, with or without a notice of its own, never on rollback and never awaited by the response;
  - after every dispatch.

  A sweep refused for capacity does **not** consume the throttle. A sweep that runs too early for a job must not lose that job's only trigger. Examples: a job committed 1 s before a crash is 6 s old at the startup sweep; a capacity-refused job is younger than 30 s; a retry is not yet due; more than 3 jobs are stale. So the outbox keeps ONE process-wide, unref'd **wakeup slot**. It is never a queue: a later request can only move the slot earlier. It is armed only from evidence:
  - by an executed sweep that still sees pending / claimed jobs: at the moment the earliest becomes due (database clock: lease end, `max(not_before, created_at + 30 s)`, or the window end), never before the throttle opens;
  - by a dispatch whose job did not end;
  - by a sweep refused for capacity: a 5 s retry, re-armed only while every slot stays busy;
  - after a failed sweep: at most 3 consecutive times.

  With no active job nothing is armed: no polling loop, broker or new service. Worst-case latency for a recent crash-pending job is about 65 s after a restart.
- In-process concurrency is capped (8); over the cap the job simply stays pending in the database (no unbounded memory queue). Every statement touches one row or a bounded id-ordered `SKIP LOCKED` set and never waits on another worker's row. None runs while a provider call is in flight, so it is safe with a pool of one connection.
- **Database guards (every role):**
  - identity, binding and creation time are immutable; finished jobs and ledger traces never change (no resurrection); no DELETE or TRUNCATE;
  - an outbox row must carry BOTH digests: each is tested `IS NOT NULL` before its regex, because a NULL would make the CHECK UNKNOWN, which PostgreSQL accepts;
  - a claimed row has BOTH lease fields and any other row has NEITHER (`CASE` CHECK: no one-sided lease);
  - a claim counts exactly one attempt (≤ 3), only from a due pending job inside the 23-hour window, under a lease ≤ 2 minutes, with database-clock attempt times; uncertainty never goes back to false; a pending job cannot become accepted / rejected without a claim;
  - a job whose lease expired is released only as accepted or uncertain;
  - CHECKs tie `rejected` / `abandoned_not_accepted` to certainty and `abandoned_unknown` to uncertainty.

  **Fresh clock:** every time rule of the update guard uses `clock_timestamp()` read inside the BEFORE ROW trigger, i.e. after the row lock and any wait for it. `statement_timestamp()` is the statement's start and may precede that wait. A release or a claim that waited while the lease or the window ended is therefore judged at the real end of the wait. The application's claim / pre-send / release / reap / expiry statements use `clock_timestamp()` too. Runtime role: SELECT, column-level INSERT and UPDATE only.
- **Ledger rows** (`verification`, `password_reset`, `invitation`): written best-effort after the in-memory dispatch ended: kind, final status, uncertainty, attempts, provider, outcome code, Resend id if accepted. No adult id, digest, address, link or token; born final; never claimable. Bounded (64 pending writes); never awaited by a response.
- **Durability records an intent, not a receipt.** What remains (R73):
  - A crash after COMMIT and before the first claim leaves the notice pending until a server process starts again or serves a committed auth request. Its startup sweep and wakeup then send it, or the job is abandoned after 23 h; if no process ever runs again, nothing sends it.
  - A crash during an SMTP attempt leaves the notice `abandoned_unknown`.
  - Token-bearing mails keep their crash gap entirely: there is no row before the send. The user-initiated flows (new link, forgot password, revoke + re-invite) are their recovery.
- **Retention:** rows are kept; no purge job exists in 3D (R31). A reviewed purge (outbox and ledger rows older than 30 days) needs its own migration because the guards refuse DELETE for every role.

## 5. Delivery events and webhooks (Root Q2: W2, deferred)

No webhook handler, route or event table in Phase 3D. Design for the later phase that authorises a public HTTPS callback:

| Resend event | Mapping (per `provider_message_id`) |
|---|---|
| `email.sent` | accepted by Resend for delivery (still not delivered) |
| `email.delivered` | delivered to the receiving server |
| `email.delivery_delayed` | temporarily deferred (keep waiting; never re-send automatically) |
| `email.bounced` | permanent failure (address-level follow-up by the owner) |
| `email.complained` | spam complaint (stop non-essential mail to the address) |
| `email.suppressed` | not attempted by Resend (suppression list) |
| `email.failed` | failed |

Requirements: verify with the official SDK (`webhooks.verify`, Svix-style `svix-id` / `svix-timestamp` / `svix-signature`) over the **raw, unparsed request body** and a dedicated `RESEND_WEBHOOK_SECRET`; reject invalid signatures and timestamps outside the library tolerance; signature verification does not de-duplicate — record each `svix-id` once (UNIQUE) so replays are no-ops and processing is idempotent; store no address or content and never log the payload; an unverified request is never treated as an administrative action; a webhook never re-sends mail. Until then, delivery, bounces and complaints are **unknown** to the application.

## 6. Credentials (procedure only; nothing done in 3D)

- `RESEND_API_KEY` is never in Git, GitHub Actions quality jobs, `.env*` files of the local stacks, logs, reports, screenshots, client code or an admin UI; local / test / CI refuse it (§1). The owner's key was not supplied, read, located or installed; no credential store was read.
- Recommended key: **Sending access**, restricted to `notify.tootiye.com` (it cannot call domain, key or webhook endpoints, so the application never probes them). Its scope and domain restriction are **not independently verified**.
- **Open / click tracking is NOT verified off.** Our templates contain no tracking pixel, no remote image and no redirect link. That proves only what Teka renders. Resend's open and click tracking is a provider-side setting of the sending domain: when enabled, Resend itself can insert a pixel or rewrite links after acceptance. No Resend account or API call was made in 3D, so its current state is **unknown**. A later, separately authorised operator step must check in the Resend dashboard that open and click tracking are disabled for `notify.tootiye.com`, independently of the code, before any real send.
- At a later, separately authorised deployment the owner installs the key directly in the production secret store (a root-owned 0600 env file or a Docker secret on the web VPS), never through chat, CI, Codex or Claude; the deployment check prints only presence / shape booleans (`validateProductionMailConfig` issues name rules only). Rotation: create a new key, install it, verify one specifically authorised controlled send, revoke the old key. **Any real send, even to a test address, needs a specific owner authorisation.**

## 7. Verification of task `phase3d-batch1-source-01` (historical self-checks of the FIRST source, not Root's gate)

These results belong to the first source handoff (408 source files, `f3c72adc…`), before Root's corrections; the corrected source's own actual results are in §9. Run in a one-off container of the pinned C tools image (Node 24.22.1) with the new `teka-edu-phase3d-node-modules` volume, `--network none` except for the lockfile generation and the registry audit; host `test-results/`, `.next`, `tsconfig.tsbuildinfo` and `next-env.d.ts` were never written (isolated mounts):

| Check | Result |
|---|---|
| `resend@6.35.0` lock delta | +5 packages (`resend` MIT, `postal-mime` 2.7.6 MIT-0, `standardwebhooks` 1.1.1 MIT, `@stablelib/base64` 1.0.1 MIT, `fast-sha256` 1.3.0 Unlicense); no existing entry changed; `package.json` +1 line; tarball integrity equals the registry's; no install script |
| `npm audit --omit=dev --audit-level=high` (production dependencies) | exit 0 only because of the `high` threshold: no finding at or above high; none from the new packages. This is **not** zero findings: the same `--omit=dev` graph holds the 4 moderate findings of the next row (see §11) |
| `npm audit` (full tree, including dev tools) — a separate run | 4 **moderate** findings (`drizzle-kit` → `@esbuild-kit` → `esbuild`), identical to the accepted C receipt; none from the new packages. *Corrected in §11:* these are not dev-only; they also appear with `--omit=dev` |
| Typecheck, lint | pass |
| Unit (all) | 23 files, 492 tests pass (5 new mail suites: templates 30, config 5, delivery 21, Resend 12, outbox 5) |
| Integration privacy gate (both reporters) | ok; 24 + 25 checks, including the new mail-capture failure and its unsafe control |
| Production build + `test:mail-bundle` | build ok; 34 client files with **0** marker hits (SDK, credential names, mail modules); **0** of 1454 server files contain the SDK; positive control: the server mail modules are present in 22 server files |
| Real-PostgreSQL suites (`mail-outbox`, updated `database`, `migrations`, `rls/isolation`, all auth / account / MFA suites through the outbox) | **prepared, NOT run** (Root's SQL / Compose gate first) |
| E2E (Mailpit journeys, cookie prefix `teka3d`) | **not run** |

## 8. Known limits (also in `docs/RISKS.md`)

- No scheduler or broker: an orphaned outbox job is recovered only while some server process runs: at its start, after a committed auth request, after a dispatch, or by the single wakeup that a sweep left for it. If no process runs, it waits and is abandoned after 23 h. A scheduled sweep belongs to the deployment phase.
- The outbox key is derived from `BETTER_AUTH_SECRET`; rotating that secret abandons pending jobs (`abandoned_changed`), by design.
- Address changes between staging and sending abandon the notice rather than notify the new address (the exact bound payload or nothing).
- Production rendering, configuration and the SDK client are implemented and tested, but no production runtime exists (`getEnv` refuses it); wiring is a later, separately authorised step.

## 9. Root's first SQL review: six required corrections (tasks `phase3d-batch1-correct-02`, interrupted, and `phase3d-batch1-correct-resume-03`)

Root's review of the first source (`codex-d1-source-review-01.json`, `codex-d1-preliminary-findings.json`: CHANGES REQUIRED BEFORE SQL APPLY) found six defects. All are corrected in source. Migration 0016 was corrected **in place**, which is allowed only because it was never applied.

| Root finding | Correction | Regression tests (actual status) |
|---|---|---|
| D1-OUTBOX-BINDING-NULL | `mail_outbox_outbox_shape` tests each digest `IS NOT NULL` before its regex (schema, SQL and snapshot identical); the provider-id CHECK got the same treatment for its nullable `provider` | `tests/unit/mail-outbox.test.ts` static (run, pass); real-PG restricted-role negatives for each NULL / missing digest plus a bound positive in `tests/integration/mail-outbox.test.ts` (**written, NOT RUN**) |
| D1-OUTBOX-PARTIAL-LEASE | `mail_outbox_lease_pairing` is a `CASE`: claimed ⇒ both fields, otherwise neither | static (run, pass); real-PG one-sided leases on pending (restricted role), claimed and terminal rows (privileged fixture with triggers off, so the CHECK alone is tested), and a real claim / release positive (**written, NOT RUN**) |
| D1-OUTBOX-FRESH-CLOCK | Guard `now_ts := clock_timestamp()` inside the BEFORE ROW trigger; the engine's claim / pre-send / release / reap / expiry statements use `clock_timestamp()`; no `statement_timestamp()` / `now()` in `src/server/mail` | static + source inventory (run, pass); real-PG row-lock barrier tests in which the lease or the 23-hour window ends DURING the wait: the definite release is refused (`mail_outbox_lease_expired`) and then reaped as uncertain; the late claim is refused (`mail_outbox_claim`); nothing is sent (**written, NOT RUN**) |
| D1-OUTBOX-PRESEND-VALIDITY | One pre-send statement after every await (ownership, fresh lease / window, current address); monotonic budget taken before the first pool acquisition; the attempt's real abort fires at min(5 s, budget, lease − 2 s, window − 2 s); below 500 ms nothing is sent (the former forced `Math.max(500 ms, …)` attempt is gone) | `tests/unit/mail-outbox-engine.test.ts` with a scripted database: lost claim, short / unreadable lease, closing window, slow claim and lookup, real `AbortSignal` bounds (run, pass). Real-PG: reaped and re-claimed lease, short lease, closing window, slow lookup, a held one-connection pool (**written, NOT RUN**) |
| D1-OUTBOX-RECOVERY-TRIGGER | Startup sweep (`src/instrumentation.ts`), a sweep after every committed auth transaction (with or without a notice), and the single evidence-armed **wakeup slot** (§4). The wakeup closes a defect found in the first correction (the startup sweep at 5 s versus the 30 s minimum age, with an empty sweep consuming the 60 s throttle, could miss the only trigger of a RECENT crash-pending job). A capacity refusal does not consume the throttle | Engine tests on fake timers against a modelled table, with recent jobs never aged artificially: startup; a committed auth request without a notice (response not delayed, throttled commit adds nothing, rollback starts nothing); a not-yet-due retry; capacity with a single timer while saturated; a burst of 7 over the limit of 3; a failing database retried at most 3 times; nothing armed without active jobs (run, pass). **Mutation check:** with the wakeup disabled in a throw-away copy, 6 of these 7 tests fail (the 7th asserts that nothing is armed). Real-PG: auth request without a notice; startup + wakeup + capacity with real clocks (~66 s); a labelled fixture-aged burst (**written, NOT RUN**) |
| D1-TEST-NETWORK-GUARD-NORMALIZED-ARGS | `tests/support/network-guard.ts` classifies Node's normalized `[options, callback]` array and every direct form; anything unrecognised is refused (fail closed) | `tests/unit/network-guard.test.ts` (run, pass, 7 tests): pure classification; `net.createConnection` / `net.connect` / `Socket#connect` / `tls.connect` / `http(s).request` / `fetch` to non-local hosts refused before an underlying recorder; a local-server redirect to a non-local host refused; **positive** local loopback TCP and Unix-socket round trips through the real transport. Root independently probed the same guard source (`5ce15b28…`, 7 / 7 cases, `codex-d1-network-guard-probe-02.json`) |

Documentation corrections requested by Root:
- the audit row (§7) now separates the `--audit-level=high` production audit (exit 0) from the full-tree audit (4 moderate). The "dev-only" label used at that time was wrong and is corrected in §11;
- open / click tracking is explicitly **not verified** off (§6);
- accepted + sticky uncertainty is explained (§3);
- `parseRetryAfter` no longer turns a huge valid interval into an earlier retry (§3).

**Actual results of this task**, run on the corrected source in one-off containers of the pinned C tools image (Node 24.22.1), `--network none`, with the D `node_modules` volume. Each run copied the repository mounted read-only into the container, without any `.env*` except `.env.example`; the real A/B/C env files were additionally masked by an empty file. Nothing was written to the repository by a tool.

| Check | Result |
|---|---|
| Typecheck, lint | exit 0, exit 0 (after fixing two genuine first-run errors in test code: a `kind` literal widened to `string`, and a redundant type assertion flagged by lint) |
| Unit (all) | exit 0: **25 files, 529 tests** (mail + guard suites: 7 files, 110 tests). The earlier "492" belongs to the first source only |
| `drizzle-kit generate` on a throw-away copy | "No schema changes, nothing to migrate": the corrected schema equals the corrected 0016 snapshot; every snapshot CHECK appears verbatim in the SQL (unit static test) |
| Integration privacy gate | exit 0, `ok: true` |
| Production build + `test:mail-bundle` | exit 0; 34 client files with 0 marker hits; 0 of 1504 server files contain the SDK |
| Real-PostgreSQL suites, E2E, `npm audit` | **NOT RUN** in this task (no D stack is authorised yet; the audit needs the registry and the lock is unchanged since the first source) |

## 10. D stack, migration 0016 applied, real-PostgreSQL and Mailpit self-checks (task `phase3d-batch1-db-tests-03`)

After Root's SQL apply gate (`codex-d1-sql-apply-gate-03.json`), the isolated D stack was created. Every command used `docker compose -p teka-edu-phase3d --env-file .env.phase3d -f compose.yaml -f compose.phase3d.yaml …`.
- `.env.phase3d` comes from `setup-env --phase3d`: 0600, git-ignored, no Resend key.
- The D images were built from the `.dockerignore`d context; no `.env*` file is in them.
- Tests ran in the D tools service on a clean in-container copy of the repository. The A/B/C/D env files were masked by an empty file, and nothing was written to the repository by a tool.
- **Migration 0016 (sha256 `ef225768…`) is now APPLIED to the D canonical `teka_dev` and FROZEN.** Any further change needs a forward migration.
- The migrate service ran bootstrap, 0000–0016 as `teka_migrator` (17 recorded) and the accepted projection import (0 lessons).
- D canonical holds no lesson, package, owner decision, published lesson, session, staff grant, user or outbox row, and its fingerprint was identical before and after all tests.
- The canonical app runs on 3004 (staff areas closed). The fixture app on 3005 was not started.

| Check (actual, D stack) | Result |
|---|---|
| Full integration, run 1 (source `40489a41…`) | **1 failed suite** / 31 passed, 567 passed, 1 skipped (by the failed hook). The 0015 → 0016 upgrade test's own fixture inserted the audit action `test.before_0016`, which the 0000 CHECK `audit_event_action_format` (no digits) refuses. This was a test-data defect, not a migration defect, and the log is kept. Fixed to `test.before_mail_outbox`; no assertion changed |
| `migrations.test.ts` rerun; typecheck + lint (offline, `--network none`) | 22 / 22 pass; exit 0 / exit 0 |
| Full integration, run 2 (final source) | **32 files, 568 / 568 pass**; `mail-outbox.test.ts` 36 / 36, including all six Root-finding regressions and the slow real-clock recovery test (61.6 s, 120 s timeout kept). Redaction 5009 registered values, 0 artifact hits |
| Integration privacy gate | `ok: true` in both the default reporter (24 checks) and the GitHub reporter (25 checks) |
| Production build + `test:mail-bundle` | exit 0; 34 client files with 0 marker hits; 0 of 1504 server files contain the SDK |
| E2E (`test:e2e`: E2E privacy gate, then Playwright 1.64.1 / Chromium 1248 against a disposable database and the D Mailpit) | Privacy gate PASS. **80 / 80 pass** across all 10 specs (journey, invitations, MFA, account, account-a11y, security, children, learning, feedback states, visual-a11y); 0 skipped, 0 flaky; 2102 registered values, 0 artifact hits |
| A/B/C | tables, env files, containers and images identical before and after |

Not run here: unit tests (unchanged since Root's independent run on the earlier hash; the only source change is an integration test fixture) and `npm audit`. None of this is Root's acceptance or the owner's.

## 11. Root's independent D1 QA: two findings corrected (task `phase3d-batch1-qa-fix-04`)

Root's independent QA of source 412 `f5210653…` (`codex-d1-independent-qa-findings-04.json`: CHANGES REQUIRED BEFORE D1 COMMIT) passed on these checks:
- offline type, lint, unit 529, build and bundle scan;
- the physical D catalog, roles, zero content and projection;
- the real-browser mail previews (3 templates × 4 widths, 0 axe A/AA, no overflow).

Root's full real-PG run (`codex-d1-full-pg-01`) **failed 1 of 568** (567 passed; 5009 registered values, 0 artifact hits). That failed run stays failed, and its receipts are kept. Only tests and documentation changed in this task. There was no product, schema, migration or dependency change.

| Root finding | Correction | Actual results |
|---|---|---|
| D1-LEDGER-ASYNC-ORDER | Ledger traces are unawaited, best-effort inserts (§4, R73), so their commit order and `created_at` do not follow the send order. In the failed run, all three tuples were correct, but invitation / rejected and password_reset / accepted were swapped. The test previously ordered rows by `created_at`. It now does this instead: <br>- records the ids of the ledger rows that existed before the sends;<br>- takes exactly the rows written after them;<br>- requires 3 distinct message kinds;<br>- compares the exact `[kind, status, user_id, recipient_digest, payload_digest]` tuples sorted by kind.<br>Every privacy and log assertion is kept. No sleep was added, and the production ledger was not serialised or awaited | In the D tools service, each run on its own fresh `teka_test_*` database:<br>- focused ledger case **3 / 3** runs pass (1 passed, 35 skipped each; 13 registered values, 0 hits);<br>- full `mail-outbox.test.ts` **36 / 36** (real-clock recovery 61.8 s; 142 registered values, 0 hits);<br>- typecheck exit 0, lint exit 0 |
| D1-AUDIT-SCOPE-ACCURACY | The wording in §7, §9, R28 and R78 is corrected (below). No dependency was changed, and `npm audit fix` was not run | Root's actual receipts (`codex-d1-dependency-audit-final.json` and the related receipts), not re-run here |

**Dependency audit, accurate classification (Root's actual runs on lock `96a08a9f…`):**
- `npm audit --omit=dev --json` and the full `npm audit --json` each report **4 moderate, 0 high, 0 critical** and exit 1 at the default threshold. `--audit-level=high` exits 0 on the same graph. Zero production findings is **not** claimed, and the findings are **not** exclusively dev-only.
- Affected packages: `drizzle-kit` 0.31.11 (direct), `@esbuild-kit/esm-loader` 2.6.5, `@esbuild-kit/core-utils` 3.3.2 and its nested `esbuild` 0.18.20. Their lock entries are `devOptional` and stay in the `--omit=dev` graph because `better-auth` declares `drizzle-kit` as an **optional peer dependency**. The lock entries are byte-identical to accepted C, and there is no new Resend advisory.
- Advisory [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99) (CWE-346, CVSS 5.3) affects esbuild ≤ 0.24.2 and is patched in 0.25.0. It concerns esbuild's development server. No exploit or proof of concept was run.
- Root found that the exact audited `package.json` paths are absent from the local standalone D image. That alone does **not** prove that no bundled vulnerable code exists or that the finding cannot be exploited.
- npm's suggested fix is a semver-major **downgrade** to `drizzle-kit` 0.18.1. It is unreviewed and unsafe for the pinned schema tooling, so it was not applied.
- Root's status is **local PASS WITH BLOCKERS**, not a production approval. Remediation of these pre-existing moderates stays an open pre-production dependency review (R28).

## 12. Root's independent D1 re-verification (Root's actual receipts; recorded in task `phase3d-batch1-docs-05`)

These are Root's runs, not Claude's. Claude only records them; it ran no test, service or migration in this task. Source 412 `ef2cdd9c5542db4a20b42376deb2253a06f9d4c8b5bbe23239ffc25f09c9eda7` differs from the earlier `f5210653…` in one file only: `tests/integration/mail-outbox.test.ts` (`codex-d1-qa04-source-binding.json`).

| Check (Root, actual) | Result | Receipt |
|---|---|---|
| Offline typecheck, lint, production build, `test:mail-bundle` on the exact `ef2cdd9c…` snapshot (pinned tools image, `--network none`, no env files, no database) | all exit 0 | `codex-offline-d1-qa04.json` |
| Unit | **529** pass, run on `f5210653…`. It is reused because every runtime and unit input is byte-identical in `ef2cdd9c…`. **No fresh unit run on `ef2cdd9c…` is claimed** | `codex-offline-d1-selftested.json`, `codex-d1-qa04-source-binding.json` |
| Full real-PG integration, first run (`f5210653…`) | **FAILED** 1 / 568 (567 passed) on the async ledger order (§11). It stays failed | `codex-d1-full-pg-01.json` |
| Full real-PG integration, after the exact-unordered test correction | **568 / 568**, 32 files, 280.13 s; 5009 registered values, 0 artifact hits | `codex-d1-full-pg-02.json` |
| Integration privacy gate | exit 0, `ok: true` in both reporters (default 24 checks, GitHub 25 checks) | `codex-d1-integration-privacy-01.json` |
| Mail previews: the actual renderer (`templates.ts` `ade1c043…`) in real pinned Chromium 1248, `--network none` | 3 templates × 4 widths (360 / 390 / 768 / 1440) = 12 rows: 0 axe WCAG A / AA violations, 0 horizontal overflow, `lang="fr"`; production previews have no local disclaimer or local URL; the only token is a deliberately unusable fictional one | `codex-email-visual-03.json`, `codex-email-visual-review-03.json` |
| Test network guard (`tests/support/network-guard.ts` `5ce15b28…`, unchanged in `ef2cdd9c…`) | 7 / 7 non-local forms refused with 0 underlying calls; positive local controls reached | `codex-d1-network-guard-probe-03.json` |
| Physical preservation, read-only, before / after Root's QA | A / B / C stacks, the old C fixture and the D canonical database exact. D: 48 tables, 5638 rows, 17 applied migrations; 0 packages, revisions, decisions, publications, users, staff grants and outbox rows; projection exactly the accepted C one; runtime role restrictions, outbox privileges and mail functions unchanged | `codex-d1-final-physical-preservation.json` |
| Applied 0016 | SQL `ef2257687d11c1a15cc12e1333b70d7e634872def7e18a6e9eb6cc993e8bff3f` and snapshot `b5946386a338922dc5678b951cb7b8317ed6c93e30a5271bfb59ff94c065ae12` applied and frozen; never edited since | `codex-d1-applied-migration-freeze.json` |
| Dependency audit (lock `96a08a9f…`) | `--omit=dev` and full: each 4 moderate, 0 high, 0 critical, exit 1 at the default threshold (§11). Not dev-only; production findings are not zero; open pre-production review (R28). No dependency change | `codex-d1-dependency-audit-final.json` |

**What this does not show:**
- No actual Resend send and no delivery to, or rendering in, a real e-mail client (Gmail, Outlook…). The previews are Chromium HTML renderings only.
- Claude's own E2E 80 / 80 (§10) is separate self-check evidence, not Root's browser QA.
- Root's filtered browser QA, Root's curated evidence and staging allowlist, the final D1 gate, the actual-index review, the D1 commit, the push and the actual CI were all **pending** when this section was written (the browser QA, evidence, allowlist and gate have since been done; see §13).
- D2 and D3 are not started. Phase 3D is not complete and not owner-accepted.

All receipts are in Root's private directory `/private/tmp/teka-phase3d-audit/`.

## 13. Root's final local D1 gate and curated evidence (task `phase3d-batch1-stage-06`)

Root's status is `PASS_WITH_BLOCKERS_LOCAL_D1_PENDING_ACTUAL_INDEX_AND_REMOTE_CI`, on source 412 `ef2cdd9c…` (unchanged since §12). These are Root's runs; in this task Claude ran no test, service or migration.

| Check (Root, actual) | Result | Receipt (committed copy) |
|---|---|---|
| D1-relevant browser regression with Mailpit (account, invitations, journey, mfa, security specs) | **46 / 46**, 0 skipped / unexpected / flaky; privacy gate 47 PASS; 1868 registered values, 0 artifact hits; environment values redacted in the report; 72 a11y rows (60 invitations + 12 MFA), 0 axe, 0 overflow, 0 unnamed controls; no production operation or Resend send | `codex-d1-browser-review.json` |
| Rendered production `password-changed` mail at desktop 1440 and mobile 360 | readable; no child information, token, address or local disclaimer. Browser-rendered HTML only, not e-mail-client compatibility | `codex-email-desktop-review-05.json`, `codex-email-visual-review-03.json`, the two PNGs |
| Combined gate (§12 results, all 8 D1 findings fixed, 591 protected files, 32 old SQL / snapshot files, the 16-entry journal prefix and the frozen 0016 exact; projection equal to the accepted C one) | PASS WITH BLOCKERS (local D1 only) | `codex-d1-independent-review.json`, `codex-d1-projection-regression.json` |
| Dependency review of `resend@6.35.0` (+5 lock packages, none changed) | pass; registry integrity matches | `codex-d1-dependency-review.json` |

**Curated evidence:** [`evidence/codex/d1/`](evidence/codex/d1/COPY_MANIFEST.json). Claude copied the 19 files on Root's allowlist (17 sanitised JSON receipts and 2 mail images) byte for byte and verified each SHA-256. Root's receipts are not edited. No raw log, HTML, E2E report, env file, registry, cookie, verification-link image or credential is committed.

**What this does not show:**
- No actual Resend delivery and no production readiness. The dependency audit stays at 4 moderate, 0 high / critical; the findings are not dev-only and production findings are not zero (R28). The pre-production blockers remain mandatory.
- Root's 46-test browser run covers the D1-relevant specs only. Claude's earlier full E2E 80 / 80 is separate self-check provenance. Root's full Phase 3D browser regression is still required in D3.
- Unit 529 is reused from `f5210653…`; it is not a fresh run on `ef2cdd9c…`.
- **Pending:** Root's actual-index review of the staged 96 paths, then the D1 commit, push and actual exact-head CI. No CI result is claimed here. D2 and D3 are not started. Phase 3D stops only after the D2 and D3 work, the final report and the actual final-head CI. It is not complete and not owner-accepted.

## 14. End-of-Phase-3D addendum (dated, 2026-10-29)

- **Commits.** D1 `179c191` (actual CI 40679254103 SUCCESS, D1 scope). No mail module changed in D2 (`bf3fc83`), the D3 source (`e7a128e2…`) or the readiness correction (`62ae8947…`). The D3 source CI 40879029355 FAILED on two browser cases and was never rerun. Native14's matching controlled reproductions support an INFERRED pre-hydration readiness cause; the natural CI cause was not directly observed. No mail-provider failure was established.
- **Corrected-source CI** 40927316427 on `62ae8947…`: SUCCESS, all 25 job steps (Root's receipt [`evidence/codex/final/root-corrected-source-ci-success-62ae8947.json`](evidence/codex/final/root-corrected-source-ci-success-62ae8947.json)). It includes the Mailpit browser journeys (default 73 / 73) and the step « Mail provider bundle scan (client chunks) ». Despite that name, `scripts/test/mail-bundle-scan.ts` gates TWO selected-marker scans and fails unless both are zero: client chunks for SDK, credential-name and mail-module markers, and server output for two Resend SDK markers. Root parsed the actual job log (job 123636173461): `ok: true`, 41 client files with 0 marker hits, 0 of 1633 server files with SDK markers. Root's earlier private description of this step as client-only, inferred from the step name, was wrong and has been corrected from the script and the log. These zero results cover the selected markers only, not exhaustive code absence. The import review (the factory code exists, but no runtime module imports `resend-client.ts`; not wired or activated) and the local build reviews remain separate evidence.
- **Persistence scope.** Neither the mail outbox nor the metadata ledger stores a raw address, link, token or body (§4). This is not a claim about Mailpit, which retains the synthetic test messages in local / CI, or about authentication's own token storage.
- **Unchanged limits.** No Resend account, key, API call, send or secret-store lookup; no production credential in CI; delivery, bounces and complaints unknown; real e-mail clients unverified (R73–R75, R78–R80). Final report: [`../../TEKA_EDU_PHASE3D_EDITORIAL_AND_RESEND_REPORT.md`](../../TEKA_EDU_PHASE3D_EDITORIAL_AND_RESEND_REPORT.md) §4–§7.

## 15. Phase 4 Stage 4.0 A2 addendum (dated, 2026-11-08): `teka-mail-v2`

**Status:**

| Level | Status |
|---|---|
| Source | Commit `1406527` |
| Local QA | **PASS** (Codex Root) |
| Exact-head CI | **PASS** (Codex Root verified run 42503725501, all 26 steps, on exact `14065276…`) |
| Canonical local app | **Refreshed, app only** (2026-11-08 18:22 UTC, task a2-native08). The new image was built from source `14065276…`, whose code declares `teka-mail-v2`. No mail was produced on the canonical app, so v2 rendering there was not exercised at runtime; it is covered by the unit and real-PostgreSQL tests. *(Dated: before the refresh, the earlier image was expected to render `teka-mail-v1`, an inference from its provenance)* |

**Correction M1 (Root).** Under the owner-approved A2 policy, the former staff clause of `mfa_recovery_requested` was false
(« … le remplacement exige une vérification d’identité par le responsable du projet »). It promised a human verification
that does not exist. The notice now says:
- that a request for access without the authenticator was made;
- that **no access was granted** by it;
- that a request alone cannot replace the second factor;
- and, unchanged: if you did not make it, change your password.

It makes no promise of support or an operator reset, and contains no identifier, code or digest. The kind, the audit and
the token-free behaviour are unchanged. The other notices were not changed.

**Version M2.** A changed body must not be sent under an old version label, so `MAIL_TEMPLATE_VERSION` is now
`teka-mail-v2`. There is no SQL change and no new kind.

**Fail-closed effect.** The existing comparison (`outbox.ts`: the job's `template_version` against the code's) means
that **every** outbox job still active under `teka-mail-v1`, **of any kind**, becomes `abandoned_changed` /
`payload_changed` when v2 code dispatches it. It is never re-rendered, re-bound, re-signed or replayed. That is intended,
and it means a pending v1 notice would be lost, not sent.

**Before an authorised canonical app refresh,** the active canonical outbox must therefore be freshly re-checked as **0**.
**Actual result (task a2-native08, 2026-11-08):** read-only probes run by Claude Code with Root's literal SQL, plus a
by-status count, found
`mail_outbox` with **0 rows of any status** (total 0, pending or claimed 0) at every phase: before the build
(`prebuild`, 18:20 UTC), immediately before the `up` (`preup`, 18:21 UTC), after it (`post`) and after every HTTP probe
(`final`). So no v1 job of any kind existed to be abandoned, and nothing was re-bound, replayed or re-signed. Codex Root's
independent post-refresh review repeated its original read-only probes and passed. *(Dated: Root's earlier read-only
probes of 2026-11-08 16:56 UTC had already found the 48 application tables, `mail_outbox` included, empty.)*

**Test proof.**
- Unit tests assert the new text in HTML and plain text: no false operator promise, no token, and the new version.
- A real-PostgreSQL test proves the mismatch fails closed using a **synthetic v1-labelled fixture row**. It does **not**
  execute the archived v1 renderer.

**Unchanged.**
- Mailpit is the local and CI provider and proves nothing about an external mailbox.
- Resend remains a production decision only: not wired or activated, no key accessed, no real send.
