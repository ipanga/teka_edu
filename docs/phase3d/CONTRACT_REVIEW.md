# Phase 3D contract review

> **Current (2026-10-28, task `phase3d-batch2-curate-stage-14`):** the editorial part (§2–§4) is built as the D2 backend ([`EDITORIAL_BACKEND.md`](EDITORIAL_BACKEND.md)). Root's local D2 backend gate is **PASS WITH BLOCKERS, local D2 backend only**. The frozen 0017 / 0018 / 0019 are applied to the isolated local D canonical database, whose 11 editorial tables are empty. The Q6 / Q12 boundaries hold: the feature is disabled by default, canonical imports are refused, and no canonical owner acceptance was manufactured or tested. The D2 commit, push and CI and all of D3 are pending. Not owner-accepted. The update notes below are dated history; where they say "not applied", that was true when they were written.
>
> **Update (2026-10-28, tasks `phase3d-batch2-correct-02` / `phase3d-batch2-finalize-03`):** the D2 source is corrected for Root's six source-review findings (adult-first lock order, replay re-authorisation, sorted media keys, finding lineage, fixture-only consolidation handling, QA method domain). It is still NOT APPLIED and awaits Root's SQL review: [`EDITORIAL_BACKEND.md`](EDITORIAL_BACKEND.md) §10–§11.
>
> **Update (2026-10-28, task `phase3d-batch2-source-01`):** the D1 commit `179c191…` is pushed and its exact-head CI run 40679254103 succeeded per Root's receipt (D1 scope). The editorial part (§2–§4) is now implemented as **D2 SOURCE, authored and not applied**, awaiting Root's SQL review: [`EDITORIAL_BACKEND.md`](EDITORIAL_BACKEND.md) (as built, with finding D2-F1). §2–§4 below remain the design rationale.
>
> **Status (updated 2026-10-28, task `phase3d-batch1-stage-06`).** Written by Claude Code CLI under Codex (Root) orchestration. **Root's architecture gate resolved all of Q1–Q16** (`/private/tmp/teka-phase3d-audit/codex-architecture-gate.json`, status `APPROVE_D1_SOURCE_IMPLEMENTATION_WITH_REQUIRED_REFINEMENTS_D2_SQL_GATE_REMAINS`; Root decisions, not owner decisions): see §5 and §6. The e-mail part (§1) is **implemented as D1 source** ([`MAIL_DELIVERY.md`](MAIL_DELIVERY.md)) and corrected for Root's six SQL-review findings; after Root's SQL apply gate, migration 0016 is applied on the isolated D stack and frozen, and the D self-checks pass (MAIL_DELIVERY §10). Root's independent QA found two issues, both corrected (MAIL_DELIVERY §11), and Root's re-verification of source 412 `ef2cdd9c…` passed its non-browser checks (MAIL_DELIVERY §12). Root's browser QA then passed (46 / 46), and Root's final local D1 gate is PASS WITH BLOCKERS (local D1 only; MAIL_DELIVERY §13). The exact D1 index is staged, with the actual-index review, commit, push and actual CI pending. The editorial part (§2–§4) is the D2/D3 design, updated with Root's refinements; nothing editorial is implemented. Not owner-accepted. Plan: [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md).

## 1. Transactional e-mail

### 1.1 Current facts (read in the accepted source)

- `src/server/auth/mailer.ts`: one `Mailer` type with five methods; a nodemailer SMTP transport guarded by `assertLocalSmtp` (Mailpit only); one HTML/text `layout()` that always prints « Message envoyé par l’environnement local de développement… »; links must match `APP_ORIGIN`; failures log `[mail] delivery … failed (<subject>)` and throw `mail_delivery_failed`.
- Message kinds in use: verification (24 h, single use), password reset (30 min, single use), password changed, caregiver invitation (7 days, fragment token, verified addressee only), and seven security notices (`sessions_revoked`, `mfa_enrolled`, `mfa_replaced`, `recovery_code_used`, `recovery_codes_regenerated`, `mfa_recovery_requested`, `mfa_replacement_authorized`). They cover the owner's seven required types (verification, reset, password-change notice, invitation, session/security notices, staff MFA notices, recovery/security events).
- **After-commit behaviour.** Auth and account/MFA mails are pushed onto `scope.afterCommit` and run by `runAuthTransaction` **after COMMIT** as `void job().catch(log)`: never awaited, never able to change the answer. The invitation route instead returns an `AfterCommit` whose `run()` **awaits** the send and reports `emailDelivery: "sent" | "failed"` (failed = failed or unconfirmed, R46), auditing a failure with ids only.
- `getEnv()` accepts only `TEKA_ENV` local/test/ci and loopback origins; this is deliberate and stays.

### 1.2 Crash and timeout gap (honest analysis)

| Moment | Verification / reset | Security notices, password changed | Invitation |
|---|---|---|---|
| Crash before COMMIT | Nothing written, nothing sent | same | same |
| Crash after COMMIT, before the send | Mail never sent; the user can request a new link (enumeration-safe resend / forgot-password) | **Notice lost; the user cannot regenerate it** | Invitation pending, client got no answer (unknown outcome); owner sees it pending; revoke + re-invite is the recovery |
| Provider timeout (request may have been accepted) | Unknown; a retry with the **same idempotency key and payload** within 24 h is safe at Resend | same | same; answer `failed` (= unconfirmed) |
| Process restart during an in-process retry loop | Remaining attempts lost; payload (with token) intentionally gone | Lost unless persisted (§1.6 option C) | As above |

The tokenised messages are recoverable by the user and must **never** be persisted, in plaintext or encrypted (R58 lesson). *(Corrected per Root's gate: the original sentence called the token-free notices "the only real reliability gap"; that overclaimed.)* Token-free notices are the gap the user **cannot** close; token-bearing delivery keeps its own crash and uncertainty gap (recovered only by the user-initiated flows), and even the durable outbox records an intent, not a receipt (MAIL_DELIVERY §4).

### 1.3 Provider architecture (proposal)

- Keep the `Mailer` interface and every call site; no Better Auth flow is rewritten.
- `Mailer = render (pure) → deliver (transport + bounded policy)`. Transports: `mailpit` (nodemailer, loopback/`mailpit` host only) and `resend` (official SDK, **injected client**).
- Selection by validated server configuration: `MAIL_PROVIDER` ∈ {`mailpit`, `resend`}; absent ⇒ `mailpit` (compatibility with the existing A/B/C env files). In `TEKA_ENV` local/test/ci: `resend` and any `RESEND_API_KEY` are **refused** (configuration error, value never printed). So ordinary CI needs no key and cannot construct a real Resend client.
- **Production readiness without production runtime.** `validateProductionMailConfig()` is a pure function, unit-tested, that a future deployment phase wires in; it is **not** called by `getEnv()` and does not enable `TEKA_ENV=production`. It requires: `MAIL_PROVIDER=resend`; `RESEND_API_KEY` present, single line, no whitespace, plausible shape (never logged; only booleans in errors); `MAIL_FROM` exactly `Teka Edu <notifications@notify.tootiye.com>` (or, if Root prefers, display name + address with the domain fixed to `notify.tootiye.com`); `APP_ORIGIN` = `https://edu.tootiye.com` exactly; no `SMTP_*` variables; ~~optional `MAIL_REPLY_TO` on an allowed domain (Q4)~~ — **Root Q4: no Reply-To** until the owner names one; `MAIL_REPLY_TO` is refused locally and by the production validator.
- The real SDK client is created only from a validated production config by one factory; tests and local/CI use fakes. A network guard in unit/integration setup fails any request to `api.resend.com`.
- Client exposure: server-only modules; no `NEXT_PUBLIC_` variable; a build-output scan for the variable name, the `re_` key shape and the `resend` module in client chunks.

### 1.4 Outcomes (truthful states)

| Outcome | Meaning | Source |
|---|---|---|
| `accepted` | The provider accepted the request (Resend id returned / SMTP 250). **Not** delivery | transport |
| `rejected` | Permanent refusal (400 validation, 401/403 key or domain, 422, 409 `invalid_idempotent_request`): never retried automatically | transport |
| `deferred` | Retryable refusal (429, 500, 503, 409 `concurrent_idempotent_requests`) after the attempt budget ran out | delivery policy |
| `unknown` | Timeout or network failure after the request may have been sent | delivery policy |
| `delivered` / `bounced` / `complained` / `suppressed` / `failed` / `delivery_delayed` | **Only** from a verified webhook event (§1.8); never inferred from the API answer | webhook |

The invitation answer keeps its two values: `sent` = `accepted`; `failed` = anything else (failed **or unconfirmed**). No page ever says a message « was delivered » or « was sent » for fire-and-forget notices (B3-UI-NOTIFICATION-TRUTH stays).

*As implemented (D1):* attempts are classified `accepted` / `rejected` / `refused_retryable` / `uncertain` / `conflict`, and a logical message ends `accepted`, `rejected`, `abandoned_not_accepted`, `abandoned_unknown` or (outbox) `abandoned_changed`; the proposal's `deferred` became `abandoned_not_accepted` and `unknown` became `abandoned_unknown`. Uncertainty is sticky: after a possibly accepted attempt, exhaustion can never be reported as "not sent" (Root refinement).

### 1.5 Retry, backoff, idempotency (proposal)

- **Idempotency key (as implemented):** `teka-mail/v1/<uuid>` with an opaque random UUID per **logical message** (the outbox job id for staged notices, a fresh UUID for in-memory messages), reused for every retry of that same frozen payload. It reveals nothing (no kind, token, address, user id or hash of a secret). The payload is frozen once; the outbox re-renders and byte-verifies it (keyed digest) before any attempt, so Resend's same-payload rule holds or nothing is sent.
- **Attempts (as implemented, Root Q5):** at most 3 per logical message; backoff ≈ 0.5 s then ≈ 2 s with jitter; `Retry-After` honoured only when it fits the remaining budget (never an unbounded wait; malformed or huge values ignored or capped); each attempt is **really cancelled** at min(5 s, remaining budget) through an `AbortSignal` that the SDK passes to `fetch` (verified in the 6.35.0 source) and that the SMTP transport turns into a socket destroy. *(Corrected: the proposal's fallback of a `Promise.race` timeout is rejected — it would leave an uncancelled send running.)* Total budget 15 s for background dispatches and **8 s total for the awaited invitation**.
- **No exactly-once claim.** Resend de-duplicates the same key + payload for 24 hours only; a crash loses the in-memory key; SMTP (Mailpit) has no idempotency at all. After 24 hours a message is **never** re-sent blindly.
- Resend's 10 requests/s team limit is far above Teka's local-grade volumes; no client-side queue is proposed.

### 1.6 Reliability options for Root (choose one before D1 code)

| Option | What | Persistence | Pros | Cons |
|---|---|---|---|---|
| A | In-process bounded attempts only (§1.5) | None | Smallest change; no new table | Lost notice on crash; no operational trail beyond logs |
| B | A + a **non-secret delivery ledger** `mail_delivery` (id, kind, recipient **user id** (nullable for invitations), idempotency key, outcome, attempts, provider message id, timestamps). No address, URL, token, subject or body | 1 table, written after COMMIT on the pool (best effort) | Honest operational status; joins webhook events later | A crash between COMMIT and the ledger write still loses the notice; one more table to retain (R31) |
| C | B + a **token-free outbox**: the `security_notice` / `password_changed` rows are inserted **inside** the same transaction as the security change (kind + user id + key), sent after COMMIT, and a bounded sweep (next committed auth transaction and app start; ≤ 20 rows; only rows < 24 h old) retries `pending` ones with the **same** key; older than 24 h → `abandoned_unknown`, never re-sent. Tokenised kinds are **never** in the outbox (recovery stays user-initiated) | Same table with a status | Closes the only real gap without a broker, Redis or service | Address resolved at send time (an address changed in between gets the notice — acceptable for current kinds); sweep code to test; retention |

**Recommendation: C**, scoped exactly to token-free notices. **Root decision (Q1): C**, with refinements now implemented: one small table for outbox jobs **and** metadata ledger traces; a job binds its template version and keyed digests of the recipient and of the whole rendered payload (never the address), and is abandoned rather than re-sent if they no longer reproduce; one claim per attempt under a lease, multi-process safe, provider call outside any transaction; every attempt within 23 h of creation (strictly < 24 h of the first attempt); an expired lease is uncertain (Resend: retried with the same key; SMTP: `abandoned_unknown`, never re-sent). The "address resolved at send time" con above no longer holds: a changed address abandons the notice (MAIL_DELIVERY §4).

### 1.7 Templates and privacy

French subjects and bodies (existing wording kept unless corrected for accuracy), plaintext equivalent, single-column table layout ≤ 560 px, Direction A palette with AA contrast, system fonts, no remote images, no tracking pixels and no tracked links in what Teka renders (provider-side open/click tracking is a Resend domain setting that this code cannot prove off: a later authorised operator must verify it disabled for `notify.tootiye.com`, MAIL_DELIVERY.md §6), a preheader, descriptive link text plus the visible URL. Production mode: no local disclaimer, links only `https://edu.tootiye.com/…`, a support line (Q3; no invented address). No child name, household label, inviter, membership detail, MFA secret, recovery code, credential or observation in any message; invitation unchanged (no family detail). Logs and errors carry kind, opaque attempt id and outcome class only; provider error **messages** are never logged (one Resend 403 message embeds an e-mail address).

### 1.8 Webhooks (choose)

- **W1 (recommended):** a pure handler `verifyAndClassify(rawBody, headers, secret, now)` using the SDK's `webhooks.verify` over the raw string body; rejects invalid signatures and timestamps outside the library tolerance; idempotent processing keyed by `svix-id` (UNIQUE in a `mail_delivery_event` table if B/C is chosen); maps `email.*` events to §1.4 states by provider message id; stores no address or content. Tested with **synthetic** signed fixtures and a test-only secret. **No route is mounted**; mounting a public endpoint waits for a separate public-HTTPS authorisation.
- **W2:** defer webhooks entirely; document the event mapping only.

**Root decision (Q2): W2.** No handler, route or event table in this phase; the event mapping and the signed raw-body / replay requirements are documented in [`MAIL_DELIVERY.md`](MAIL_DELIVERY.md) §5. No confirmed-delivery claim is ever derived from a provider acceptance.

### 1.9 Credentials (procedure to document; nothing done now)

`RESEND_API_KEY` never in Git, GitHub Actions quality jobs, logs, reports, screenshots, client code or the admin UI. Recommended key: **Sending access** restricted to `notify.tootiye.com` (a Sending-access key cannot call non-send endpoints, so the app never probes domains or keys at startup). At a later authorised deployment the owner places the key directly into the production server's secret store (a root-owned 0600 env file or Docker secret on the Web VPS), never through chat, CI or Codex/Claude; the deployment check prints only « present: true/false, length ok: true/false ». Rotation: create a new key, install, verify one authorised controlled send, revoke the old key. Any real send — even to a test address — needs a specific owner authorisation.

## 2. Editorial contracts

### 2.1 Current facts

- Tables (0011) are immutable (0012 triggers refuse UPDATE/DELETE/TRUNCATE, except `published_lesson`, whose guard re-checks INSERT/UPDATE and allows DELETE). `package_revision.revision_no` is consecutive; the manifest is hash-bound in SQL (`teka_jsonb_sha256`); every listed lesson must exist at COMMIT with exact matrix tags; fixture content is labelled and allowed only in disposable databases.
- `owner_decision`: **one per revision** (UNIQUE), `decision_kind` paired with origin (`owner_acceptance` ⇔ canonical), `bound_manifest_sha256` must equal the revision's, verbatim `owner_words`, `visibility_scope` family_app / hidden, a free-text `recorded_by_label`, **no actor id**, and an `owner_acceptance` is refused in any disposable database.
- `teka_lesson_revision_is_publishable` requires an accepted family-visible decision on the **latest** revision of its package. Consequence: creating **any** newer revision of a published package immediately stops NEW starts of that month (pinned sessions continue). This matches MONTHLY_APPROVAL_PROTOCOL §5 (a change invalidates the acceptance) but must be explicit in the UI (Q8; Root: keep it, with a clear inline French warning before a new revision and no extra confirmation step).
- **Root Q7 correction:** an append-only `owner_visibility_change` (hidden → visible for a previously accepted revision; editorial owner with a fresh MFA step-up only) needs a **narrow forward SQL extension of the effective-visibility lookup** (a new migration; the applied 0011/0012 bytes stay unchanged). So the D2 design does **not** keep every existing availability helper behaviourally unchanged; Root reviews the exact function delta before it is applied. No visibility event can accept rejected, stale or new content; restoring after a safety withdrawal is owner-controlled.
- The runtime role has SELECT only on content tables; no runtime write path exists. `/pedagogie` and `/api/v1/editorial/*` answer only safe denial states; `roleCoversArea` already separates Superadmin from editorial work.

### 2.2 Workflow states (derived, not stored as a mutable column)

`draft → in_review → changes_requested → (new revision) … → ready_for_owner → owner_accepted → published_local`, plus `owner_rejected`, `superseded`, `withdrawn`. State of a revision = fold of its append-only `editorial_revision_event` rows, with SQL-enforced transitions:

| Transition | Who | Preconditions (re-checked in SQL after locks) |
|---|---|---|
| import → `draft` | pedagogical admin | strict schema; every lesson validates (`validateLesson`) against the projected slot tags; month gating (§2.6); assets present and hash-bound |
| `draft → in_review` | pedagogical admin | latest revision |
| `in_review → changes_requested` | pedagogical admin or editorial owner | ≥ 1 open finding |
| `in_review → ready_for_owner` | pedagogical admin | latest revision; four gates `pass` on **this** revision; no open blocking finding; full PS+GS coverage of the month's eligible dates or a recorded narrowed scope |
| `ready_for_owner → owner_accepted` (+ `published_local` if `family_app`) | **editorial owner only**, MFA session, fresh step-up | a presentation of this exact revision by this owner, still latest; decision bound to its manifest hash |
| `ready_for_owner → owner_rejected` | editorial owner, step-up | same |
| any → `superseded` | system, on a newer revision | — |
| `published_local → withdrawn` (all or listed lessons) | editorial owner or pedagogical admin (safety), step-up, reason | removes `published_lesson` pointers only |

No extra confirmation step exists between acceptance and local publication (protocol: no routine second approval).

### 2.3 Binding what the owner saw

1. Opening the decision page creates an immutable `editorial_presentation` (revision, manifest SHA-256, the editorial owner's user id, server time); the page shows a plain-language summary (month, levels, number of lessons per level, dates covered, gates, findings, assets) and the fingerprint for reference only.
2. The decision POST carries the presentation id, the owner's words and the visibility scope — **never a hash typed by the owner**.
3. In one transaction, after the package advisory lock and a fresh context: the presentation belongs to this actor, its revision is still the latest and still `ready_for_owner`, its hash equals the revision's; then `owner_decision` (existing guard re-checks the hash) + `owner_decision_attestation` (actor user id, presentation id and the step-up proof the SQL function itself validated and consumed — Root Q10) + workflow event; then, for `family_app`, the `published_lesson` pointers (existing guard re-checks publishability) and a publication event. Otherwise `409 revision_not_presented`, nothing written.
4. Words: verbatim, 1–2000 characters, not empty; an ambiguous or empty reply is refused with a clarification prompt (protocol §3). `recorded_by_label` = `editorial_owner` (role label, never a name).

### 2.4 Authorisation

- **Feature gate:** a separate `EDITORIAL_FEATURE` decision (validated server configuration accepted only in local/test/ci for 3D; production refuses it until R54 and the other prerequisites are met). **Root Q6/Q12 (narrower):** disabled by default; an explicit fixture mode only with `TEKA_ENV` test/ci **and** a strict disposable database; the canonical D app keeps it disabled. `STAFF_FUNCTIONS_AVAILABLE` stays `false` and keeps `/admin` closed.
- **Every request:** existing order (401 → account state → verified → role → `403 mfa_required` without a `password_totp` staff session → step-up `401 recent_auth_required` for decision, publication and withdrawal, actor-inferred `password_totp` proof consumed atomically).
- **Capabilities:** pedagogical admin = import, findings, gates, transitions, safety withdrawal; editorial owner = view, findings / change requests, presentation, decision, withdrawal; Superadmin, household owner, caregiver, parent and a role-less QA account = `403 forbidden` on every editorial route. In SQL the definer functions re-check the unrevoked grant **and** session assurance, so a bug in the route layer cannot let another role record a decision. **Root Q10 (required):** MFA **and** recent authentication are enforced by the authoritative SQL decision / visibility / publication functions themselves, not only by the route plus an attestation UUID: they reuse the existing step-up proof schema and semantics, validate after every lock wait that the proof belongs to the same actor, session and security epoch, is `password_totp` and is 0–600 s old, and consume it atomically in the consistent session-before-proof order. A direct `teka_app` call without a valid proof must fail. The attestation records authoritative facts read by SQL, never client-supplied fields. Root reviews this D2 SQL and its lock order before it is applied.
- **No child data:** editorial services read only global content tables; the existing RLS gives a staff role no household access; tests prove an editorial owner without membership gets 404 on child routes and that an editorial owner who is also a parent sees only their own household.

### 2.5 Concurrency and lock order

One request transaction: context → idempotency advisory lock → package advisory lock `teka.editorial.v1:<package_id>` → fresh context and role/assurance re-check (definer) → latest-revision and state checks → writes → audit (ids only) → idempotency record. Step-up consumption follows the 3B order (session row → proof), happens after the package lock and — per Root Q10 — inside the authoritative SQL function, re-validated after the waits, so the proof is not consumed by a request that then fails a state check (any refusal rolls back the consumption too). Every refusal rolls back everything. Barrier tests: decision vs new import, two decisions, decision vs withdrawal, two imports (consecutive numbers), revocation of the editorial grant while waiting.

### 2.6 Import, validation, coverage, assets

- Import is a strict JSON document (`teka-package/1`: package id, month, levels, curriculum revision, lessons with `teka-lesson/1` content, assets list), size-capped; unknown fields refused; `content_origin` decided by the server (disposable database ⇒ only `fictional_fixture` accepted in 3D; canonical import refused in 3D everywhere, Q6).
- Coverage: per level, every eligible date of the month from the sealed projection, present exactly once; the 2026-09 shape is 22 + 22 = 44 (computed from the projection, never hard-coded). Technical gate = system-computed schema/matrix/date/coverage/hash report, recorded as an event.
- Month gating: a canonical package for month M+1 is refused (`409 month_not_started`) unless month M has a current canonical acceptance; 2026-09 is the first month unless the owner decides otherwise. Tested with fixture packages and `fixture_authorization` in disposable databases.
- Assets: immutable rows keyed by SHA-256 with media type, byte size (capped), dimensions, French alt text, provenance (`codex_generated` + Root reference, or `licensed` + licence), Root-verified flag; the manifest lists asset hashes; a deferred trigger refuses a revision whose asset entries do not exist with matching hashes. Rendering serves only server-validated types with `Content-Type` fixed, `nosniff`, no SVG scripting (raster only proposed for 3D).
- Safe rendering: content is text rendered by React (no HTML injection); print view A4 from the same components.

## 3. Database and privilege proposal

- New NOLOGIN role `teka_editor` (no BYPASSRLS, no login, no membership for `teka_app`) owning only the editorial definer functions, with column-level privileges limited to what they write; pinned `search_path = pg_catalog, pg_temp`; schema-qualified relations; inventory checked by the migration itself and by catalog tests (as 0004/0012).
- `teka_app` keeps SELECT on content tables and gains EXECUTE on the editorial functions only.
- New tables follow R41: guards that read other rows are AFTER/deferred triggers; unique keys never reveal other tenants (editorial tables are global; no household id).
- Canonical `teka_dev` of the D stack must keep 0 packages, revisions, decisions and publications; Root's catalog and fingerprint checks verify it.

## 4. Owner §13 checks → planned evidence

| Owner check | Planned evidence |
|---|---|
| 3A–3C intact; projection unchanged | full unit/PG/E2E regression; curriculum re-import `unchanged`; pedagogy check |
| Canonical DB acquires no unapproved content | D canonical `teka_dev` fingerprints before/after; canonical import refused |
| Mailpit still works | existing auth/invitation/MFA integration + Mailpit E2E |
| Resend isolated; no key in CI | config tests; CI env has no key; network guard; build-output scan |
| Mocked Resend maps success/errors | `mail-resend-transport` unit suite |
| Environment-specific links; no localhost in production | `mail-templates` both modes |
| No secrets/family data in mail logs | `mail-privacy` + privacy gates both reporters + Mailpit/app log scan |
| Duplicate retries safe | same-key reuse; ledger/outbox tests (if B/C) |
| Truthful, recoverable provider errors | outcome mapping; invitation `failed` = unconfirmed |
| Roles enforced server-side; MFA and recent-auth not bypassable | integration over real route handlers and direct definer calls as `teka_app`; E2E |
| Immutable revisions | UPDATE/DELETE/TRUNCATE refused for every role |
| Acceptance bound to presented manifest; changed revision invalidates | presentation tests; new import ⇒ `409 revision_not_presented`; publishability false |
| No publication without proper acceptance | publish without decision / with rejected / with wrong kind refused |
| Parent lessons unavailable before publication | parent Today/guide show « en préparation » until publication (fixture DB) |
| Local publication exposes only accepted revisions | parent read after decision; subset scope |
| Pinned sessions keep their revision | session started on rev 1 still resumes after rev 2 publication and after withdrawal |
| Two households isolated | existing RLS suites + editorial actor without membership |
| Stale/concurrent editorial operations | barrier tests §2.5 |

## 5. Questions for Root (Claude's recommendation in bold) — all resolved by Root, see §6

| # | Question | Recommendation |
|---|---|---|
| Q1 | Reliability option (§1.6) | **C** (token-free outbox + ledger); B if minimal |
| Q2 | Webhooks | **W1**: pure handler + synthetic fixtures, no route |
| Q3 | Support wording / address in production mails | **Neutral wording without an address** until the owner names a support contact |
| Q4 | `Reply-To` | **None** until the owner decides |
| Q5 | Awaited invitation send budget | **8 s total**, then `failed` (unconfirmed) |
| Q6 | Canonical-origin content in 3D | **Refuse canonical import everywhere in 3D**; canonical negative paths tested only through SQL guards on disposable DBs (owner_acceptance refused there) |
| Q7 | Changing a `hidden` acceptance to visible later (one decision per revision) | **Append-only `owner_visibility_change`** by the editorial owner with step-up; not a new acceptance |
| Q8 | A new revision of a published package stops new starts at once (existing helper) | **Keep** (protocol §5) with an explicit French warning before import |
| Q9 | Who records the pedagogical / linguistic / media gates | **Pedagogical admin, citing Root's report by SHA-256**; technical gate system-computed |
| Q10 | Step-up checked in SQL too? | ~~App layer + SQL role/assurance re-check~~ — **superseded by Root (§6): enforced and consumed in the authoritative SQL functions** |
| Q11 | Asset storage | **`bytea` in PostgreSQL, raster only, ≤ 512 KiB each** (synthetic in 3D) |
| Q12 | Editorial feature gate name and semantics | **`TEKA_EDITORIAL_FEATURE=local`**, refused outside local/test/ci |
| Q13 | D fixture database name | **`teka_e2e_editorial_review`** |
| Q14 | Local review staff accounts | **Labelled superuser fixture grants on disposable DBs only**; `provision-staff` unchanged (no real provisioning) |
| Q15 | Ledger keyed by user id (privacy) | **Acceptable** (pseudonymous id, no address); retention under R31 |
| Q16 | Migration numbering | **`0016` = mail (if B/C), then editorial**; otherwise editorial starts at `0016` |

## 6. Root's decisions (architecture gate, 2026-10-28; Root decisions, not owner decisions)

Source: `/private/tmp/teka-phase3d-audit/codex-architecture-gate.json` (Root's private receipt, read and not modified). **No question remains open.**

| # | Root decision | Where it lands |
|---|---|---|
| Q1 | **C**: one small PostgreSQL token-free outbox + metadata ledger; only `security_notice` / `password_changed` staged inside their business transaction; token-bearing mail stays transient after COMMIT; Mailer interface, token / role / transaction / lock semantics unchanged | D1, implemented (`mail_outbox`, migration 0016 applied on D and frozen) |
| Q2 | **W2**: no webhook handler / route / event table now; document event mappings and signed raw-body / replay requirements; no confirmed-delivery claim from an acceptance | D1 docs ([`MAIL_DELIVERY.md`](MAIL_DELIVERY.md) §5) |
| Q3 | Neutral responsible-project / support wording; no invented address or contact | D1, implemented (production footer) |
| Q4 | No Reply-To until the owner names one | D1, implemented (refused) |
| Q5 | 8 s TOTAL for the awaited invitation; per-attempt timeout min(per-attempt, remaining) with a real fetch abort, never an uncancelled `Promise.race`; background ≤ 3 attempts within 15 s; no indefinite Retry-After wait | D1, implemented |
| Q6 | Canonical D stays closed and empty; the fixture editor is enabled only in test/ci with a strict disposable database and `fixture_authorization`; shared canonical-origin checks implemented for future use, but no canonical content is generated, imported or approved and no real acceptance is manufactured; the actual canonical positive acceptance is **not executed** | D2 |
| Q7 | Append-only `owner_visibility_change` for a previously accepted hidden revision, editorial owner + fresh MFA re-auth only; requires a narrow forward SQL extension of the effective-visibility lookup (old migration bytes unchanged; **not** "all helpers unchanged"); Root reviews the function delta | D2 (§2.1 note) |
| Q8 | Keep latest-revision invalidation of new starts; pinned sessions continue; clear inline French warning, no extra confirmation | D2/D3 |
| Q9 | Four QA gates: technical gate computed; the others declared by an authorised pedagogical admin with an immutable evidence hash / Root report reference and honest attribution; synthetic evidence labelled fictional; no claim that software proves linguistic or pedagogical quality | D2 |
| Q10 | MFA **and** recent authentication enforced inside the authoritative SQL decision / visibility / publication functions (same actor / session / epoch, `password_totp`, 0 ≤ age ≤ 600 s after waits, atomic session-before-proof consumption); a direct `teka_app` call without proof fails; attest authoritative facts only | D2 (§2.4, §2.5) |
| Q11 | Bounded immutable content-addressed raster assets in PostgreSQL: ≤ 512 KiB each, aggregate / import caps, hash from the actual bytes, validated decode / type / dimensions / alt / provenance; no SVG, scripts, remote fetch or traversal; reuse existing accepted original Codex images for fixture previews; authorised no-store serving | D2 |
| Q12 | Editorial feature disabled by default; explicit fixture mode only in test/ci **and** a strict disposable database; canonical D disabled; production rejected; `STAFF_FUNCTIONS_AVAILABLE` stays false and `/admin` closed | D2 |
| Q13 | `teka_e2e_editorial_review`, only in the new D database container | D stack (compose authored) |
| Q14 | Only labelled disposable fictional fixture grants; never real staff or editorial-owner provisioning | D2/D3 |
| Q15 | Pseudonymous user id and opaque logical dispatch id allowed in the outbox; no address, URL, body or token; restricted reads / writes; no user-facing global operations dashboard; explicit retention | D1, implemented (§4 of MAIL_DELIVERY) |
| Q16 | New 0016 = mail, then additive 0017 / 0018 editorial as needed; the old 32 migration / snapshot files and the 16-entry journal prefix immutable; freeze new migrations once applied | D1 (0016 authored; prefix verified) |

**Root's D2 review refinement (fresh clock).** Inside a PL/pgSQL `SECURITY DEFINER` function a new internal statement does **not** refresh `statement_timestamp()`; it stays the outer statement's start. So "after waits" in Q10 means: after every actor / session / proof / package wait, capture `clock_timestamp()` and validate role, epoch, session lifetime and proof age against that fresh value; revalidate at the decision before side effects; a deterministic real-PG test lets the expiry cross DURING a lock wait. Session-before-proof stays consistent with the existing cascade order, and the actor / package order is defined explicitly. The D1 mail guard trigger applies the same rule (`now_ts := clock_timestamp()`, Root finding D1-OUTBOX-FRESH-CLOCK, MAIL_DELIVERY.md §4).

**Root's D1 SQL review (first pass, `codex-d1-preliminary-findings.json`).** Six required corrections before 0016 is ever applied: NULL-digest binding, one-sided lease, fresh clock, pre-send validity, recovery trigger and the test network guard's normalized arguments. All six are corrected in the source, MAIL_DELIVERY.md §9; the corrected SQL is under Root's re-review.
