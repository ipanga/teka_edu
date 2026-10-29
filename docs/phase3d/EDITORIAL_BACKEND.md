# Phase 3D.2 — editorial workflow backend (as built; applied to the local D canonical database; Root's local D2 backend gate PASS WITH BLOCKERS)

> **Current status (end of Phase 3D, 2026-10-29):** D2 is committed as `bf3fc83` (actual CI 40744177689 SUCCESS). D3 and the readiness correction `62ae8947…` added no SQL, migration, schema or role change: all 41 frozen migration files (0000–0019 SQL and snapshots, journal 20) are exact. The corrected-source CI 40927316427 on `62ae8947…` SUCCEEDED (Root verified), including real PostgreSQL 17 integration 641 / 35 (§23). The editorial feature stays `disabled` / `fixture` only; a genuine canonical import and the positive genuine acceptance path were never exercised (R81 pre-authoring policy, then separate canonical activation and real owner MFA provisioning). D canonical 59 / 5641, exact D2. Not owner-accepted; not production-ready. The D2-time status below is the earlier staged / not yet committed state, kept as dated history.
>
> **Dated history — D2-time status (2026-10-28, task `phase3d-batch2-curate-stage-14`):** Root's local D2 backend gate is **PASS WITH BLOCKERS, local D2 backend only** (`codex-d2-local-backend-gate.json`). It is not a Phase 3D pass, not owner acceptance and not a production approval.
>
> - Migrations 0017 / 0018 / 0019 are frozen and applied to the isolated local D canonical `teka_dev` (20 migrations). The 11 editorial tables are empty, and there is no content, user, staff grant or outbox row. Root's post-apply catalog review passed (§21).
> - The editorial feature stays disabled by default. `STAFF_FUNCTIONS_AVAILABLE` stays `false` and `/admin` stays closed.
> - Curated Root evidence: [`evidence/codex/d2/`](evidence/codex/d2/COPY_MANIFEST.json). The exact D2 index is staged for Root's actual-index review. It is not committed or pushed, and no D2 CI has run.
> - Still open: Root's index review, the D2 commit / push and its actual CI, then all of D3 (French editorial UI, parent historical descriptor rendering, browser and A4 checks, full QA, the 18-section report and the actual final-head CI).
>
> Written by Claude Code CLI (native Claude Max subscription) under Codex (Root) orchestration. §9–§21 are dated history in task order; failed runs stay recorded as failed. The header status lines of earlier tasks are kept verbatim in §22.

Authority: the owner's Phase 3D authorization §8–§11 and §14 (3D.2); Root's architecture gate (Q6, Q7, Q9, Q10, Q11, Q12, Q14), `codex-d2-review-checklist.json`, `codex-d2-decoder-review.json`, `codex-d2-review-refinements-02.json` and the task `phase3d-batch2-source-01` (Root's private files in `/private/tmp/teka-phase3d-audit/`). Design background: [`CONTRACT_REVIEW.md`](CONTRACT_REVIEW.md) §2–§4.

## 1. What is reused, what is new

**Reused unchanged (bytes and behaviour):** the Phase 3C.2 contracts `monthly_package`, `package_revision`, `lesson_revision`, `lesson_activity`, `lesson_activity_competency`, `owner_decision`, `published_lesson` and every 0012 guard (hash binding, manifest scope, matrix exactness at commit, fixture labelling, "no owner acceptance in a disposable database", immutability). No competing content store.

**New, append-only / immutable (0017, global zone, no household id):**

| Table | Purpose |
|---|---|
| `editorial_media` | Raster bytes keyed by the SHA-256 of the stored bytes (checked), PNG / JPEG / WebP, ≤ 512 KiB, ≤ 2048 px a side, ≤ 4 194 304 px |
| `editorial_asset_descriptor` | Immutable French alt text + provenance (`codex_generated` + reference, or `licensed` + licence) bound to one media hash; its own SHA-256 is its identity. A correction is a NEW descriptor (same bytes allowed) |
| `editorial_revision_asset` | The descriptors of one revision = exactly the manifest's `assets` (checked at commit); one descriptor per media hash |
| `editorial_workflow_event` | `draft → in_review → (changes_requested | ready_for_owner) → (owner_accepted → published_local | owner_rejected)`; each state at most once per revision (UNIQUE: single winner) |
| `editorial_finding` / `editorial_finding_resolution` | Revision-bound findings (blocking / minor, optional lesson + activity scope); at most one resolution each. A finding bears on its revision **and every later revision of the package** until its explicit resolution (lineage, §5) |
| `editorial_qa_gate` | Four gates, latest row counts: `technical` COMPUTED by SQL (report + its hash), `pedagogical` / `linguistic` / `media` DECLARED by a pedagogical admin citing evidence SHA-256 + reference (a human declaration, never a software proof; `[FICTIF]` on fictional content). `method` is exactly `computed` / `declared` (CHECK `editorial_qa_gate_method_check` + the 0018 guard) |
| `editorial_presentation` | What the decision view showed: server-computed summary + hash, bound to the manifest, the owner and the SESSION |
| `owner_decision_attestation` | 1:1 with a decision written by the decision function: actor, role, session, epoch, the CONSUMED step-up proof, presentation, fresh decision time |
| `owner_visibility_change` | A hidden acceptance made family-visible (once, owner only) |
| `editorial_publication_event` | Per-lesson `published` / `withdrawn` / `restored` history |

Lesson content gains one OPTIONAL field `illustrations: [{ mediaSha256, activityIndex | null }]` (≤ 4); every existing 3C fixture stays valid.

## 2. Authority, roles and the feature gate

- **`teka_editor`** (new, `scripts/db/roles.ts`): `NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD NULL`; the migrator may `SET ROLE` to it (INHERIT FALSE, SET TRUE, ADMIN FALSE), exactly like `teka_authz`; it is a member of no role; the runtime role is never its member (bootstrap realigns; 0018 refuses otherwise). **Root reviews this bootstrap delta before it runs on any cluster.**
- It owns exactly **thirteen** `SECURITY DEFINER` functions (pinned `search_path = pg_catalog, pg_temp`, schema-qualified objects, no PUBLIC EXECUTE, EXECUTE for `teka_app` only): the role probe `teka_editorial_roles`, the replay authorisation `teka_editorial_authorize` (no write, §3) and the eleven entry points `_create_package`, `_import_revision`, `_transition`, `_record_finding`, `_resolve_finding`, `_declare_gate`, `_present`, `_decide`, `_make_visible`, `_withdraw`, `_restore`. Internal helpers are invoker functions executable by `teka_editor` only. ONE capability map, `teka_editorial_operation_roles(operation, action)`, is used by the transitions and the replay authorisation; the other entry points name the same roles literally and a unit test pins all of them equal to `src/server/authz/policy.ts` (the application's fast pre-check).
- **The actor is never an argument.** Each function reads the transaction-bound request context (same rules as `teka_ctx_user()`) and re-derives on a fresh clock: live session of that adult, active and verified adult, current credential version, `password_totp` + `staff_absolute` session with a verified factor, within 8 h of authentication and 30 min of last activity, an unrevoked `pedagogical_admin` / `editorial_owner` grant of the capability the operation needs. Superadmin, household owner, caregiver and parent → `forbidden`. The pedagogical admin never presents, decides, makes visible or restores; the editorial owner never creates a month, imports or declares a gate.
- **Sensitive operations** (`decide`, `make_visible`, `withdraw`, `restore`) also validate and CONSUME, inside SQL, the newest `password_totp` step-up proof of the same actor, session and current epoch with 0 ≤ age ≤ 600 s at the fresh clock (single use; any later refusal rolls the consumption back). A direct `teka_app` call without such a proof fails (`step_up_required`).
- **Feature gate** (`src/server/editorial/config.ts`): `TEKA_EDITORIAL_FEATURE` absent / empty / `off` = **disabled** (default; the canonical D app): `/api/v1/editorial/*` keeps the Phase 3B reserved answers. `fixture` is accepted ONLY with `TEKA_ENV` test / ci AND a `DATABASE_URL` naming a strictly disposable database, and every request re-checks `teka_is_disposable_database()` in SQL. `STAFF_FUNCTIONS_AVAILABLE` stays `false`, `/admin` and the `/pedagogie` page stay closed (the French UI is D3). `compose.phase3d.yaml`'s not-started `fixture-app` sets `TEKA_EDITORIAL_FEATURE=fixture`; the canonical `app` does not.
- **Provenance:** the server decides the origin. In a disposable database imports are `fictional_fixture` (`[FICTIF]` labels, `fixture_authorization` with `[FICTIF]` words and label `fixture:editorial_owner`); anywhere else **canonical imports and package creation are refused in Phase 3D** (`canonical_import_refused`). The shared canonical decision path (`owner_acceptance`, attested, checked at commit by a new deferred trigger) exists for a future authorised phase and is **not exercised** (no canonical content can exist; 0012 refuses an owner acceptance in a disposable database).

## 3. ONE lock order (Root's lock-order reminder)

Every function, and the HTTP layer, follow the same order; the wrapper takes no lock of its own besides the idempotency key (the adult / session locks are SQL's, in SQL's order):

1. **[HTTP only]** advisory `teka.idem.v1:<actor>:<operation>:<resource>:<key>` (same adult, same request; decides nothing); then **`teka_editorial_authorize(operation, action)`** (steps 2, 3 and 6 below for the capability of THIS operation and transition action; no proof, no key, no write) and only then the read-only stored replay;
2. the actor's **`auth_user` row `FOR NO KEY UPDATE`** — the existing 3B per-adult lock L2 of `src/server/auth/adult-lock.ts`, same mode (`teka_editorial_lock_actor`), no clock in the statement;
3. its `auth_session` row `FOR UPDATE`;
4. sensitive operations only: that session's unconsumed `auth_step_up` rows `FOR UPDATE` — **session before proof**, the existing 3B order of `consumeStepUp` and of the `ON DELETE CASCADE` of a session delete;
5. ONE editorial advisory key: `teka.editorial.v1:package:<id>` (or `:month:<YYYY-MM>` for a package creation); an import then takes `teka.editorial.v1:media:<sha256>` for each distinct asset hash in ascending byte order (`teka_editorial_lock_media`);
6. `clock_timestamp()` captured AFTER all of these waits (inside PL/pgSQL `statement_timestamp()` stays the OUTER statement's start, so it is never used for these decisions); actor, role, lifetimes and proof age judged on it; the proof consumed;
7. state checks and writes on fresh READ COMMITTED snapshots (every function is VOLATILE); then [HTTP] the idempotency record and an audit event (ids only).

**Why the adult row first (Root finding D2-EDITORIAL-ACTOR-FK-LOCK-ORDER).** The editorial rows carry immutable `actor_user_id` foreign keys to `auth_user`; each insert takes `KEY SHARE` on the adult row. Operator provisioning (`scripts/operator/provision-lib.ts`) holds the adult `FOR UPDATE` and then deletes the adult's sessions. With the former session-first order the two formed a cycle (editorial: session held, FK waits for the adult; operator: adult held, delete waits for the session) — Root reproduced PG17 40P01 on generic tables. Now the editorial transaction holds `NO KEY UPDATE` on the adult before any session: it conflicts with `FOR UPDATE` and with itself (so provisioning, the account / MFA paths of `lockAdult` and every editorial call of the same adult — even from two sessions — serialise on the adult row first), while its own later FK `KEY SHARE` needs no further wait. Deadlocks are prevented by the order, never caught and retried.

**Shared images (D2-IMPORT-POST-ASSET-WAIT-SESSION).** An import's `editorial_media` / `editorial_asset_descriptor` `ON CONFLICT` inserts used to be able to wait for another package's uncommitted import of the same bytes AFTER the actor had been judged. The sorted media keys move that wait before the fresh clock (only the import writes these tables, and it holds the keys until commit), so the session lifetime is judged after it and nothing waits later; the ascending order keeps two imports sharing several images deadlock-free.

**Replays (D2-IDEMPOTENT-REPLAY-FRESH-AUTH).** A stored answer is returned only after SQL re-validated, after the idempotency wait, the live session, MFA, lifetimes and the operation's capability; a revocation or an expiry during the wait refuses the replay with no stored data. A replay is a read: it needs no new step-up and consumes none.

No function takes an actor-level lock after a package or media key, and none holds such a key while waiting for an actor or session. **Revocations:** a staff-grant revocation, an epoch bump or a sign-out deletes the actor's sessions (0008 triggers), so it serialises on step 2 (adult-locking paths) or step 3 (session deletes). If it committed first, the function finds no session (401). If the function holds the rows first, **the revoker waits for it: the editorial operation linearises BEFORE the revocation**, which then deletes the session (prepared tests `editorial-sql.test.ts`, "LINEARISATION" and the actor-FK block). An uncommitted blocked revocation is never reported as having won. The revoker's `revoked_at` (its transaction start) can therefore precede the decision's time; commit order is the linearisation.

**Privileges this order needs** (reviewed, minimal): `SELECT … FOR UPDATE / FOR NO KEY UPDATE` requires an UPDATE privilege on one column, so `teka_editor` holds two **lock-only** privileges — `UPDATE (updated_at)` on `auth_user` (a bookkeeping timestamp: no credential, address, name, status or key) and `UPDATE (teka_last_activity_at)` on `auth_session` (the 0008 guard keeps it forward-only) — no function updates either; plus `UPDATE (consumed_at)` on `auth_step_up` (the 0008 guard keeps proofs single-use and immutable). The 0018 self-check pins the EXACT set of columns `teka_editor` may update (these three and the five `published_lesson` pointer columns) and that it inserts into no auth-zone table; `teka_editor` stays NOLOGIN, member of no role, without BYPASSRLS or any household / secret access.

## 4. The narrow availability-helper delta (Root Q7)

`teka_lesson_revision_is_publishable(uuid)` is replaced by `CREATE OR REPLACE` in 0018 (the 0012 file is unchanged; same signature, owner and ACL). Exactly two changes; every other 0012 condition is kept verbatim (pinned by a unit test):

1. the decision's visibility is effective when `owner_decision.visibility_scope = 'family_app'` **or** an `owner_visibility_change` made that exact hidden acceptance visible;
2. a lesson revision whose latest `withdrawn` / `restored` event is `withdrawn` is not available (safety withdrawal) until restored.

With no editorial event (every 3C fixture) the answers are exactly the 0012 answers (prepared upgrade test compares every existing lesson before / after). `teka_authz` gains SELECT on the six columns the helper reads; `teka_app` reads the new tables. Started sessions never depend on the helper (they pin their revision): withdrawal, restore and supersession never touch a historical session. **Latest-revision invalidation is kept (Root Q8):** importing a newer revision of a published month stops NEW starts of that month at once; the D3 UI must warn inline before an import.

## 5. Workflow and the decision

- **Create a month** (pedagogical admin): `TK-PKG-YYYY-MM[-PS|-GS]-FICTIF` in a disposable database; one package per origin, year, month and level; **month gating**: for each level, the previous month WITH eligible slots of the same sealed projection must have a current acceptance (accepted, or a subset covering that level) on its package's LATEST revision, of the same origin. 2026-09 is the first (computed, not hard-coded).
- **Import** (pedagogical admin): `expectedLatestRevisionNo` (stale import 409), ≤ 64 lessons, ≤ 8 assets, ≤ 512 KiB each, ≤ 2 MiB together, request body ≤ 4 MiB. The application applies the strict Zod contract and `validateLesson` with the real slot tags (detailed 422) and FULLY decodes each raster (§6); SQL then re-checks on the stored data: key sets, the matrix, the DAILY rules (`teka_editorial_lesson_issues`), month / level / eligible slot / year / origin, hashes, header single-frame dimensions. SQL builds the canonical manifest (lessons and assets sorted) and its hash, writes the revision, the `draft` event and the COMPUTED technical gate (coverage of every eligible slot per level from the sealed projection; for 2026-09: 22 PS + 22 GS).
- **Review:** `submit_for_review`; findings (either role); human gate declarations; `request_changes` (needs an open finding of the lineage) or `mark_ready_for_owner` (latest revision, the four gates passed on THIS manifest, **no open blocking finding in the revision's lineage**). A correction is a NEW revision; the earlier one is superseded.
- **Finding lineage (Root finding D2-BLOCKING-FINDING-LINEAGE):** the findings that bear on a revision are those of the same package recorded on it or on an EARLIER revision (`teka_editorial_lineage_findings`; read, never copied — history stays immutable and each finding keeps its own manifest binding). A finding stays open for every later revision until an explicitly attributed resolution (`resolved` / `wont_fix`) applies to it. Importing a new — even byte-identical — revision therefore never hides an earlier correction request. A `resolved` resolution of a finding whose revision is superseded must name the LATER revision carrying the correction (`resolution_revision_required` otherwise); `wont_fix` needs no revision. Relative to an older revision, a correction bound to a later one does not close the finding. The detail read (`GET /revisions/{id}`) lists the lineage (`revisionNo`, `carried`, `open`, resolution and its role). No new routine owner step.
- **Presentation** (editorial owner, ready revision): SQL computes and stores the summary (month, levels, dates per level, counts, gates, lineage finding counts including `fromEarlierRevisions`, `lineageFindings` with their resolutions, assets with alt / provenance, and `reviewEvidenceSha256`: the digest of every gate row of the revision and every lineage finding / resolution) and its hash, bound to the owner and the session.
- **Decision** (editorial owner, fresh proof): cites the presentation (same owner AND session), the still-latest `ready_for_owner` revision, the exact manifest (the client's hash is only a staleness check), nothing recorded on the revision **or in its finding lineage** since the presentation (`presentation_stale`: the review-evidence digest re-computed at the decision must equal the one shown, plus the recorded-time checks), and — for an acceptance — no open blocking lineage finding (`open_blocking_findings`; a rejection stays possible). The decision and visibility are explicit choices (no language inference); the owner's words are stored VERBATIM (1–2000 characters). Then, in the same transaction: `owner_decision` (0012 guard re-checks the hash), the attestation, the workflow event and — for `family_app` — local publication of every lesson in scope (event first, then the `published_lesson` pointer, re-checked by the 0012 guard) and `published_local`. No second routine approval.
- **Visibility change** (owner, fresh proof): a hidden acceptance of the unchanged latest revision → published; once.
- **Safety withdrawal** (pedagogical admin or owner, fresh proof, a reason): all or listed lessons currently published by the revision (superseded revisions included). **Restore** (owner only, fresh proof): withdrawn lessons of the still-latest, accepted, effectively visible revision.

## 6. Assets (Root Q11, decoder review)

`sharp` **0.35.5** is now a DIRECT exact dependency (it was already locked as an optional Next dependency; no version change). Actual npm-generated lock delta, applied: the root `dependencies` entry plus the `optional` / `devOptional` flag removed from `sharp`, its nested `semver` 7.8.5, `@img/colour` and `detect-libc` (5 hunks; platform binaries stay optional). npm's lock-only run (registry access, `--ignore-scripts`, no `node_modules` write) additionally re-recorded six `inBundle` entries of `@tailwindcss/oxide-wasm32-wasi`, unrelated to sharp; **they were NOT applied** (no unrelated churn; Root's decision: keep them out if a clean install works). A CLEAN `npm ci --engine-strict --ignore-scripts --no-audit` of exactly this lock (task `phase3d-batch2-correct-02`: only `package.json` + `package-lock.json` in a fresh private directory, private cache and ephemeral `node_modules`, registry network, no app env or key, the shared D `node_modules` volume not mounted) **succeeded** (286 packages, exit 0, sharp installed), so the six entries stay out. No version, integrity or resolved value changed. Resolved-graph audit (registry, lock-only container): `--omit=dev` and full each 4 moderate, 0 high, 0 critical, exit 1 — the same pre-existing drizzle-kit / esbuild findings (R28); none from sharp.

Import path (`src/server/editorial/assets.ts`): strict canonical base64; ≤ 512 KiB; SHA-256 of the ACTUAL bytes; magic-byte sniff (PNG / JPEG / WebP only, equal to the declared type) BEFORE any decoder (the bundled libvips also reads SVG / HEIF, which Teka never passes it); `failOn: "warning"`, explicit pixel limit, `animated: false`; metadata must agree (format, ONE page, bounds) and a FULL raw decode must succeed — metadata alone is never accepted. Dimensions are the decoder's. **Residual (Root review):** SQL cannot decode pixels; a direct SQL caller (an authenticated pedagogical admin with an MFA session) is bound by SQL's size, hash and single-frame HEADER checks only.

Reads: editorial preview `GET /api/v1/editorial/media/{sha}` (validated editorial role); household `GET /api/v1/children/{cid}/illustrations/{sha}` (child:read on current facts AND the media illustrates a lesson currently available for the child's open enrollment OR the pinned revision of one of the child's own sessions; a known hash alone → 404). Both: fixed `Content-Type`, `no-store`, `nosniff`, `no-referrer`, `CSP: default-src 'none'; sandbox`, `CORP: same-origin`. No remote fetch, no path, no filesystem. The accepted original `public/media/family-play-480.webp` (37 134 bytes) is the only fixture image (no new illustration).

## 7. Finding D2-F1 and Root's decision (D2-CONSOLIDATION-CANONICAL-SCOPE) — FICTIONAL TEST SCOPE ONLY

Generating the full fictional September from the sealed projection showed that **19 of the 426 accepted matrix rows (6 in 2026-09: PS 09-21, 09-23, 09-28, 09-30; GS 09-01, 09-02) are review-only "consolidation sessions"** (no focus, no observe id; their planning note: "revisits, observations or readiness checks only"). The accepted daily specification §3 requires 1–2 observation priorities chosen among observe ids or a focus id, so under the accepted rule no valid lesson can exist on those dates. Root independently confirmed the inconsistency between the accepted specification and the accepted matrix (19 / 426, the same 6 September dates) and decided **not** to amend the accepted pedagogy, matrix or annual tags.

As built (corrected): the review-id fallback exists **only for fictional fixture content in the strictly disposable fixture mode**:

- Node: `validateLesson(content, tags, { fixtureConsolidationFallback })` — off by default; it applies only when the option is set AND `contentOrigin = 'fictional_fixture'`. The editorial import sets the option only in fixture mode (`editorialMode() === "fixture"`); the 3C seeder and every other caller keep the strict default.
- SQL: `teka_editorial_lesson_issues` applies it only when `contentOrigin = 'fictional_fixture'` AND `teka_is_disposable_database()`.
- **Canonical validation stays STRICT exactly as accepted** (unit tests: canonical refusal on a review-only slot with and without the option; fictional refusal without the option; unchanged behaviour on every other slot; prepared real-PG test: SQL and Node give the same answers, pure function calls, no content inserted). All 591 protected references are byte-identical.

This is a fictional-test accommodation of the authorised Phase 3D only: **no owner acceptance, no canonical readiness and no general pedagogical change** is claimed or recorded. **Pre-authoring gate:** the actual consolidation policy of the 19 review-only slots must be reconciled (specification vs matrix) before any separately authorised real monthly lessons are authored.

## 8. API (`/api/v1/editorial/*`, fixture mode only)

`GET /me`, `GET|POST /packages`, `GET /packages/{id}`, `POST /packages/{id}/revisions`, `GET /revisions/{id}`, `GET /revisions/{id}/lessons/{level}/{date}`, `POST /revisions/{id}/{transitions|findings|gates|presentations|visibility|withdrawals|restorations}`, `POST /presentations/{id}/decision`, `POST /findings/{id}/resolution`, `GET /media/{sha}`. Every mutation: same-origin JSON, `Idempotency-Key` (same key + body = stored answer with `Idempotent-Replay: true`, only after SQL re-authorised the adult following the idempotency wait; other body 409), strict body (unknown field 422), no-store, problem+json; refusals map from the SQL reason (`src/server/editorial/errors.ts`; no SQL text echoed). New problem codes: `manifest_mismatch`, `revision_not_latest`, `editorial_state_conflict`, `presentation_invalid`, `presentation_stale`, `gates_not_passed`, `open_blocking_findings`, `no_open_finding`, `finding_already_resolved`, `resolution_revision_required`, `month_not_started`, `month_not_in_projection`, `package_exists`, `canonical_import_refused`, `import_invalid`, `asset_invalid`, `asset_too_large`, `fixture_label_required`, `owner_words_required`, `visibility_not_hidden`, `lesson_not_published`, `lesson_not_withdrawn`.

## 9. Verification (actual, offline; Claude's self-checks, not Root's gate)

**Corrected source (task `phase3d-batch2-correct-02`).** Same isolation (clean snapshot without `.env*`, `--network none`, D `node_modules` READ-ONLY); no migration, role bootstrap, app, fixture or database anywhere. These are the actual exit codes and outputs saved by that task's checks (all exit 0). The task itself was interrupted without a final result, so no exit of its CLI is claimed. Task `phase3d-batch2-finalize-03` re-ran none of them: it showed that the checked snapshot equals the current source byte for byte (§11).

| Check | Result |
|---|---|
| 0017 regenerated offline in a scratch copy (0016 snapshot + the corrected schema, `drizzle-kit generate`) | generated DDL = the repository's 0017 minus its header comment; generated snapshot = the repository's 0017 AND 0018 snapshots apart from their ids; the only generated difference from source-01 is the `editorial_qa_gate_method_check` line (applied in place, ids kept: no 0019) |
| `drizzle-kit generate` on the corrected repository | "No schema changes, nothing to migrate" |
| Typecheck, lint | exit 0, exit 0 |
| Unit | **26 files, 565 tests pass** (557 of source-01 + 8; `tests/unit/editorial.test.ts` 28 → 36: fixture-only consolidation incl. canonical refusal, adult-first lock order and media keys, replay re-authorisation order, one capability map, finding lineage, QA method domain, lock-only `auth_user` grant and the exact UPDATE inventory) |
| Production build + `test:mail-bundle` | exit 0; 34 client files, 0 marker hits; 0 client chunks naming sharp / libvips / editorial SQL |
| Clean `npm ci --engine-strict --ignore-scripts --no-audit` (isolated, §6) | exit 0, 286 packages |
| Real-PG suites (all corrections' regressions included: actor-FK both linearisations with the REAL provisioning, two sessions of one adult, replay revocation / absolute expiry during the idempotency wait + positive controls, shared-media wait across packages with a lifetime crossing + positive control, lineage r1 → r2, SQL/Node consolidation agreement, malformed QA method) | **prepared, NOT RUN** (Root's SQL gate first) |
| E2E | not run (D3) |

**First source (task `phase3d-batch2-source-01`, history).**

One-off containers of the pinned D tools image, a clean repository snapshot without any `.env*` (an empty file masks `.env`), `--network none`, the D `node_modules` volume mounted READ-ONLY; registry access only for the lock-only generation and the read-only audits (no `node_modules`). Nothing was written to the repository by a tool except the copied drizzle-kit outputs (0017 SQL, both snapshots, the journal), reviewed.

| Check | Result |
|---|---|
| `drizzle-kit generate` (0017) and `--custom` (0018 shell + snapshot) | exit 0; journal = the frozen 17 entries + `0017`, `0018` |
| Typecheck, lint | exit 0, exit 0 |
| Unit | **26 files, 557 tests pass** (the previous 529 unchanged + 28 new in `tests/unit/editorial.test.ts`: gate, capabilities, contracts, refusal mapping, router, real sharp decode with the accepted image and negative controls incl. truncation / SVG / animated WebP / oversize, the projection-computed 22 + 22 month, D2-F1, static lock-order / fresh-clock / ownership / grant / helper-delta / 0016-freeze checks) |
| Production build + `test:mail-bundle` | exit 0; 34 client files, 0 marker hits; no sharp / libvips / editorial SQL name in client chunks |
| `npm audit --omit=dev --json` / `npm audit --json` (resolved graph) | each 4 moderate, 0 high, 0 critical, exit 1 (pre-existing, R28) |
| Real-PG suites: `editorial.test.ts`, `editorial-sql.test.ts`, updated `migrations.test.ts` (0016 → 0018 upgrade preservation + atomicity), `database.test.ts`, `rls/roles.test.ts` (signed role / definer / column inventories) | **prepared, NOT RUN** (Root's SQL gate) |
| E2E | not run (D3) |

The 3C seeder, its fixtures and every earlier assertion are kept; the only edited earlier assertions are the inventories that must now include the reviewed D2 objects (migration count 19, the 11 new tables, `teka_editor` in the role / membership / definer / column inventories, the journal tail) and the 0015-upgrade test's applied count; each keeps its original meaning. The correction task only extended these inventories (13 definers, the `auth_user.updated_at` lock-only column, the new helpers) and strengthened tests; no assertion was weakened.

## 10. Root's source review 01 — the six findings and their corrections (task `phase3d-batch2-correct-02`)

| Finding | Correction (0017 / 0018 never applied: corrected in place) |
|---|---|
| **D2-EDITORIAL-ACTOR-FK-LOCK-ORDER** (P2) | `teka_editorial_lock_actor` takes the adult `auth_user` row `FOR NO KEY UPDATE` before the session, the proofs and any editorial key, in every entry point and in the replay authorisation; lock-only `UPDATE (updated_at)` on `auth_user` for NOLOGIN `teka_editor`; exact UPDATE-column self-check; §3 |
| **D2-IDEMPOTENT-REPLAY-FRESH-AUTH** (P2) | new definer `teka_editorial_authorize(operation, action)` called by `mutate` AFTER the idempotency wait and BEFORE the stored answer; capability of the exact operation / transition action from the one SQL map; no proof required or consumed for a replay |
| **D2-IMPORT-POST-ASSET-WAIT-SESSION** (P2) | sorted `media:<sha256>` advisory keys after the package key and before the fresh clock (`teka_editorial_lock_media`); no later dedup wait |
| **D2-BLOCKING-FINDING-LINEAGE** (P2) | package lineage of findings for readiness, change requests, the owner summary (`lineageFindings`, `reviewEvidenceSha256`), decision staleness and acceptance, and the detail read; `resolution_revision_required` for superseded findings; §5 |
| **D2-CONSOLIDATION-CANONICAL-SCOPE** (P2) | the review-id fallback only for fictional fixture content in disposable fixture mode (Node option + SQL condition); canonical validation strict; pre-authoring gate recorded; §7 |
| **D2-QA-METHOD-DOMAIN** (P3) | CHECK `editorial_qa_gate_method_check` (`method in ('computed', 'declared')`) in the schema, the regenerated 0017 and both snapshots; the 0018 guard refuses any other method. Runtime already wrote `declared` only: no HTTP exploit was observed or is claimed |

Unchanged on purpose: the effective-availability helper delta (visibility / withdrawal only), full proof / manifest binding, the default visible decision + publication in one authorised action, pinned sessions and RLS, the full sequential server raster decode (SQL header checks only: honest residual R82), the 8-asset / 512 KiB / 2 MiB / 4 MiB bounds, `STAFF_FUNCTIONS_AVAILABLE = false`, `/admin` closed, the canonical feature disabled, `editorial_owner` reused from the accepted 0000 role model (no role-model or provisioning change; provisioning stays superadmin-only).

**Remaining gates:** Root's review of the corrected SQL (before ANY migration, including disposable test databases); then, only with Root's authorisation, D-only bootstrap / migration / fixtures and Claude's real-PG self-checks; Root's independent D2 QA, exact index review, normal commit and push, actual exact-head CI; then D3 (French `/pedagogie` UI, four widths + A4, full QA, the 18-section report, the final exact-head CI). Phase 3D is not complete and is not owner-accepted.

## 11. Handoff of the corrected source (task `phase3d-batch2-finalize-03`, documentation only)

**Provenance.** Task `phase3d-batch2-correct-02` wrote every correction above, ran its offline self-checks and saved their actual exit codes and outputs. It then stopped while editing this document (§10), with **no final result, handoff or CLI exit**, so none is claimed for it. The documentation-only task `phase3d-batch2-finalize-03` changed no source, test, schema, SQL, snapshot or dependency byte. It re-ran no test, applied nothing and touched no database. It did three things:

- it compared every one of the 429 current source paths with the snapshot those self-checks ran on (taken before them): **all byte-identical, no extra path**. The saved results of §9 therefore belong to exactly the source below, with no hash distinction;
- it read the saved exit files: snapshot, typecheck, lint, unit (26 files / 565), focused `editorial.test.ts` (36), `drizzle-kit generate` ("No schema changes"), build, bundle scan and the clean `npm ci` (286 packages) — **all 0**;
- it finished the living documents.

The exit of the finalize task's own CLI is separate and is recorded by Root, not here.

| Item | SHA-256 |
|---|---|
| Source (429 files, Root's formula) | `2f8a2ed4e7b177132e86208d1adfa0dfeb4664a551a34a59556e32a0f200d292` |
| `0017_editorial_workflow.sql` (generated; NOT APPLIED) | `992cd3a340852d6aaba9de8153a84b7c4baf3db43bdc31d6f2dd9f926cd74f6e` |
| `0018_editorial_roles_and_functions.sql` (hand-written: functions, grants, self-checks; NOT APPLIED) | `30506a43d39ad40bc27c26f7b51876cbdcb685e6b0a84c42f726f7c983b4531b` |
| `meta/0017_snapshot.json` / `meta/0018_snapshot.json` | `13d679f6e816071283362f0ae375271640f9090f855d88a7208ec7286d7d0e0f` / `9b1d438da87ebdaccfcfea2c301c1db717eee295c20b5f5aa2f75bdc74b0aaeb` |
| `meta/_journal.json` (19 entries; the first 16 exact) | `d981bf7439554f493dbeaddb69c70c930d1f7f64add9b4da0f9cfb5717816881` |
| `src/server/db/schema/editorial.ts` | `768cc80e7b8f8ce27bbbe067946dc6aa715d00d2a30831f5d2e7c8ba88cb465c` |
| Role bootstrap `scripts/db/roles.ts` / `scripts/db/bootstrap.ts` (NOT RUN) | `14b5e0e3fed11e5490ae379b9555f83c6ffb1a34f6efa60a6c07e2a4e932958f` / `f4d16c45aff9afe1a098cb37c1735d3d9baed6837b01fcf989b8d34d5dd8efd5` |
| `package.json` / `package-lock.json` (5-hunk sharp 0.35.5 delta) | `a88ebc17ac0ebbd5ebab705792578deab350177238d5c720c92bb950b768c957` / `c9705f192c356dd3b012a2600c6271cd7af3fd95fb96f8bf7308a3be9b765951` |
| Frozen `0016_mail_outbox.sql` / `meta/0016_snapshot.json` (exact) | `ef2257687d11c1a15cc12e1333b70d7e634872def7e18a6e9eb6cc993e8bff3f` / `b5946386a338922dc5678b951cb7b8317ed6c93e30a5271bfb59ff94c065ae12` |

Re-verified read-only in that task: HEAD `179c191…` on `codex/phase3d-editorial-resend`, nothing staged; 591 protected files, the 32 old SQL / snapshot files (0000–0015), the frozen 0016 pair and the 16-entry journal prefix exact. The committed D1 evidence (19 copies and `COPY_MANIFEST.json`) is untouched.

**What this source does (summary of §2–§10).**

- **Locks:** ONE order — adult row `FOR NO KEY UPDATE`, session, proofs, package / month key, then sorted media keys — with a fresh clock after all waits.
- **Definers:** thirteen `SECURITY DEFINER` functions owned by the NOLOGIN `teka_editor`. Besides its existing `published_lesson` pointer columns, `teka_editor` holds only lock-only UPDATE columns: `auth_user.updated_at` and `auth_session.teka_last_activity_at`, plus `auth_step_up.consumed_at`.
- **Replays:** re-authorised in SQL after the idempotency wait; no new proof is required or consumed.
- **Findings:** inherited blocking findings stay open until an explicit, attributed resolution.
- **QA method:** constrained to `computed` / `declared`.
- **Consolidation:** the rule's exception applies only to fictional fixtures; canonical validation stays strict. The real consolidation policy remains an **open pre-authoring gate** before any separately authorised real monthly lessons.

**Dependencies.** The isolated clean `npm ci` succeeded with the 5-hunk lock, so the six unrelated Tailwind WASM `inBundle` entries stay out. The resolved-graph audits of this same lock (`--omit=dev` and full, task `phase3d-batch2-source-01`; the lock bytes are unchanged since) each report 4 pre-existing moderate, 0 high, 0 critical findings. They are not dev-only (R28).

**Prepared, NOT RUN** (before Root's SQL gate): the real-PostgreSQL suites `tests/integration/editorial.test.ts`, `editorial-sql.test.ts`, `migrations.test.ts`, `database.test.ts` and `rls/roles.test.ts` (§9 lists the regressions for all six findings), and all E2E. No PG or E2E result exists for D2.

**Next (Root):** Root executes and reviews this corrected source independently, then opens the D-only SQL gate only after that review. Every later D2 and D3 step listed above stays authorised and pending.

## 12. First real-PostgreSQL run under Root's disposable-D gate (task `phase3d-batch2-db-tests-05`) — FAILED, Root diagnostics required

**Scope.** Root's gate `APPROVE_DISPOSABLE_D_ONLY_SQL_EXECUTION_NOT_D2_QA_PASS` (source 429 `2f8a2ed4…`, the four §11 SQL / snapshot hashes) allowed one thing: 0017 / 0018 in strictly disposable `teka_test_*` / `teka_e2e_*` databases of the D cluster, plus the reviewed `teka_editor` bootstrap. The earlier launch (task 04) stopped on a full host disk while still reading; it ran no test and changed nothing, and before this run the D cluster had no `teka_editor` role and no disposable database.

**Run.** The five targeted files (`editorial.test.ts`, `editorial-sql.test.ts`, `rls/roles.test.ts`, `database.test.ts`, `migrations.test.ts`) ran through the normal redacted runner in the D tools container. The repository was copied without any `.env*` file and used the D `node_modules` volume (`npm ls`: pinned, `sharp@0.35.5`). **Actual result: exit 1; 5 / 5 files failed; tests 15 failed, 9 passed, 73 skipped (97)**. Redaction: 0 registered values, 0 artifact hits.

**Single cause.** All 19 error blocks are the same PostgreSQL `42601 syntax error at or near "FROM"`. It is raised in `0018_editorial_roles_and_functions.sql` by `CREATE FUNCTION public.teka_editorial_raster_dims`. The SQL-standard `substring(b FROM x FOR y)` syntax is only accepted for the **unqualified** keyword. The schema-qualified `pg_catalog.substring(b FROM x FOR y)` does not parse: five lines, seven call sites (lines 151, 165, 209, 212, 241), and no other migration has this form. A read-only reproduction on the D cluster's PostgreSQL 17.11 confirms it. The 0018 form fails with `42601`. The unqualified form and the functional form `pg_catalog.substring(b, x, y)` both return the same correct bytes. No offline check could catch this: drizzle-kit generates only 0017, and 0018 is hand-written and was never parsed before this run.

**Effects.**

- Four files failed in `beforeAll` (`createTestDb` → migrate), so all their tests were skipped: `editorial` 19, `editorial-sql` 27, `rls/roles` 13 and `database` 14. None of the new HTTP / SQL / role regressions of §9–§10 has executed.
- `migrations.test.ts`: 24 tests, 15 failed and 9 passed. The pass on the reviewed journal is real. The 8 atomicity tests also passed, and their assertions held: after a failed batch, the earlier state remained. Their batch failed on the real 0018 defect, though, not on the injected statement.
- The 15 failures are every upgrade path that has to apply 0018. Among them, "clean database: a failure … leaves NOTHING" passed all its assertions on the failed batch (0 tables, 0 journal rows) and then failed only at its final positive full apply.

**Journal and freeze, proven.** Drizzle applies all pending migrations in one transaction. Nothing ever applies 0017 without 0018 (the largest partial folder is 0000–0016). The disposable databases that the failed `beforeAll` hooks left behind were inspected read-only before any cleanup: each had an **empty** journal (0 rows) and 0 public tables, so nothing of 0017 / 0018 was present. **0017 / 0018 have committed nowhere. Under Root's rule they are NOT frozen**, and they may still be corrected in place, but only after Root's diagnostics and review. This task changed no SQL, snapshot, source or test byte, retried nothing, and did not run the full integration suite or the integration privacy gate, because the targeted suites did not pass.

**Cluster state after the run.** The `teka_editor` role now exists on the D cluster through the reviewed `ensureRoles` bootstrap: NOLOGIN, NOINHERIT, no superuser, BYPASSRLS, CREATEROLE or CREATEDB. `teka_migrator` may SET ROLE to it but neither inherits nor administers it, and no other membership exists. It owns no object and holds no grant, because 0018 never committed. The four leftover disposable databases were dropped by name guard, so the D cluster again holds only `postgres`, `teka_dev` and the templates.

D canonical `teka_dev` is unchanged, table by table: 48 tables / 5638 rows, 17 applied (0000–0016), no editorial object, and 0 users, staff grants, outbox rows, monthly packages, revisions, decisions and publications. A / B / C, the C fixture, their env files, containers and images are unchanged. The 591 protected files, the 32 old SQL / snapshot files, the frozen 0016 pair and the journal prefix are exact.

**Next (Root).** Diagnose and decide the 0018 correction (still editable in place, since nothing committed), review it, then re-open the disposable-D run. The full PG / privacy runs, Root's independent real-PG / HTTP / catalog review, the canonical D apply and local fixture gate, the commit / push / CI, and all of D3 stay pending. Private evidence: `/private/tmp/teka-phase3d-audit/claude-d2db05-out/` and `phase3d-batch2-db-tests-05-result.json`.

## 13. Parser correction D2-MIGRATION-QUALIFIED-SUBSTRING-SYNTAX (task `phase3d-batch2-parser-correct-06`) — AUTHORED, NOT APPLIED

**Change.** Root directed this correction (`codex-d2-parser-review.json`) and allowed it in place, because 0018 has committed nowhere. In `teka_editorial_raster_dims`, the seven calls `pg_catalog.substring(b FROM x FOR y)` now read `pg_catalog.substring(b, x, y)`. The bytea offsets, casts, lengths, schema qualification and `search_path` pinning are unchanged. Nothing else in the file changed: replaying exactly those seven rewrites on the reviewed 0018 reproduces the new file byte for byte, on the same lines (151, 165, 209, 212, 241).

| | Before (reviewed) | After |
|---|---|---|
| `0018_editorial_roles_and_functions.sql` | `30506a43…` | `124fcc9834bb0253396218de5eefbab64d2c1f724a5caf03b13900849ae2e181` |
| Source (429 files) | `2f8a2ed4…` | `1c3f30cea1d1bba50182324e08cf35a9c97a452e18871f6d6eb0d084d55f8a61` |

The only changed source path is 0018. 0017, both snapshots, the journal, the application code and the tests are exact. No textual test was added: the existing real-PG upgrade and raster suites exercise this function.

**Parser proof (read-only).** The check ran on the D cluster's PostgreSQL 17.11 in database `postgres`. Each statement ran inside `BEGIN READ ONLY`, nothing was created, and no migration ran. Each of the seven corrected expressions was taken verbatim from the file and evaluated with `b bytea` and `o bigint`, as declared in the function. Each one returned the same bytes as the unqualified standard form. The probes covered interior windows, end-truncated windows and windows past the end. Each original qualified form still fails with `42601`.

**Not done.** No migration was executed, no suite was rerun and no database was written. **There is no positive D2 test result.** D canonical, A / B / C and the C fixture were not touched. **Next (Root):** review the exact 0018 diff and hash, then authorise a new disposable-D run. Every later D2 / D3 step listed in §12 stays pending. Private evidence: `claude-d2p06-out/` and `phase3d-batch2-parser-correct-06-result.json`.

## 14. Second real-PostgreSQL run on the corrected 0018 (task `phase3d-batch2-db-tests-07`) — FAILED, Root diagnostics required

**Run.** Root's gate `APPROVE_CORRECTED_DISPOSABLE_D_ONLY_SQL_EXECUTION_NOT_D2_QA_PASS` covered source 429 `1c3f30ce…` and 0018 `124fcc98…`. The same five targeted files ran through the same redacted runner and D tools container as §12. **Actual result: exit 1; 5 / 5 files failed; tests 15 failed, 9 passed, 73 skipped (97)**. Redaction: 0 registered values, 0 artifact hits. The counts match §12 because the same `beforeAll` / upgrade paths stop at migration. The cause is different.

**Single new cause.** All 13 error blocks are identical: `42601 syntax error at end of input` (`scanner_yyerror`), position 3389 of `CREATE FUNCTION public.teka_editorial_import_revision`. That is 0018 line 1361, column 55:

```sql
IF CASE WHEN pg_catalog.jsonb_typeof(x) = 'object'
        THEN (SELECT …) IS DISTINCT FROM ARRAY[…]
        ELSE true END
   OR … THEN
```

PL/pgSQL reads an `IF` condition up to the first `THEN` at parenthesis depth 0 and does not track `CASE`. The condition is therefore cut to `CASE WHEN … = 'object'`. A read-only reproduction confirms this: on D PostgreSQL 17.11, inside `BEGIN READ ONLY`, an anonymous `DO` block of the same shape fails identically, and the parenthesised control `IF (CASE … END) OR … THEN` compiles. A static scan of every PL/pgSQL `IF` / `ELSIF` condition in 0017 / 0018 finds no other bare `CASE`.

**What did run.** 0018 has 102 statements. Statements 0–55 executed inside each rolled-back batch, including the corrected `teka_editorial_raster_dims`, which no longer failed. Statement 56 failed, and statements 57–101 have never executed, so further defects there cannot be excluded. No D2 HTTP, SQL or role regression has executed.

**Journal and freeze, proven.** A bounded separate-session witness polled every disposable database. It stopped on the runner's done flag after 21 s, well inside its 180 s limit, and saw 16 databases. No journal ever exceeded 17 committed rows (0000–0016). The four leftover databases were inspected read-only before cleanup and had empty journals and 0 tables. **0017 / 0018 are committed nowhere and NOT frozen.** No byte was changed and nothing was retried. The full integration suite and the privacy gate were not run. Candidate correction, for Root to decide (NOT applied): parenthesise the `CASE` expression on lines 1361–1364.

**Cleanup and preservation.** The four leftover databases were dropped by name guard. D canonical is exact: 48 tables / 5638 rows, 17 applied, no editorial object, and 0 users, staff grants, outbox rows and monthly content. `teka_editor` is unchanged. A / B / C, the C fixture, env files, containers and images are exact. No test container remains. Private evidence: `claude-d2db07-out/` and `phase3d-batch2-db-tests-07-result.json`.

## 15. IF/CASE correction, rolled-back compile, first commit and targeted run (task `phase3d-batch2-case-and-db-08`) — FAILED, 0017 / 0018 FROZEN

**Correction (Root's prospective gate `codex-d2-case08-prospective-gate.json`, finding D2-MIGRATION-IF-CASE-PARSER).** Exactly two parentheses were inserted on 0018 lines 1361 and 1364: `IF (CASE WHEN … ELSE true END) OR … THEN`. The boolean meaning is unchanged. The written bytes were checked against the gate's hashes before the write and confirmed after it:

| | Before | After |
|---|---|---|
| `0018_editorial_roles_and_functions.sql` | `124fcc98…` | `abf1bfee1fa4726afc775ea0e3677aea36143599569aca558e3ddcaf86d8117c` |
| Source (429 files) | `1c3f30ce…` | `9794b4dc1d93452c6c66554c772b8082d2d71375f9075f2cdd7b1a086eb01546` |

The diff equals the gate's `exact_diff` byte for byte. The other 428 source files match Root's per-file 1c3f30ce baseline. 0017, both snapshots and the journal are exact.

**Rolled-back compile (Root-approved smoke check, not a migration).** A disposable D database received the reviewed 0000–0016 through `runMigrations`. Then, in a real `teka_migrator` login session with `check_function_bodies = on`, all 37 statements of 0017 and all 102 of 0018 ran in ONE explicit transaction, through drizzle's own statement split and execute path, and the transaction ended in `ROLLBACK`. Inside the transaction the catalog held 9 editorial tables, 48 editorial functions, 9 types and 13 objects owned by `teka_editor`. After the rollback, a separate session saw the journal still at the 17 baseline hashes and none of those objects. The database was dropped, and the cluster, roles and memberships are unchanged. This check proves parsing only: PL/pgSQL resolves names in embedded SQL at run time, so a successful compile does not prove the functions run.

**Freeze.** During the targeted run, a bounded separate-session witness saw the first committed journal with 0017 `992cd3a3…` and 0018 `abf1bfee…` at 16:11:00.68 UTC. The database was `teka_test_upgrade3b3_6401edb5`, with 19 rows. **0017 / 0018 SQL and the 0017 / 0018 snapshots (`13d679f6…`, `9b1d438d…`) are frozen. Any SQL correction now requires a NEW forward migration reviewed by Root before execution.**

**Targeted run (actual).** Exit 1. Test files: 2 failed, 3 passed (5). Tests: 20 failed, 77 passed (97). 2 unhandled errors. Redaction: 545 registered values, 0 artifact hits. `migrations` (24), `rls/roles` (13) and `database` (14) passed. `editorial` had 5 of 19 fail and `editorial-sql` had 15 of 27 fail. This is the first execution of the D2 HTTP / SQL regressions.

- **Confirmed SQL runtime defect (R86).** `teka_editorial_withdraw` declares a record variable `l` (0018 line 1835). Its pre-check subquery (lines 1853–1855) also aliases `public.lesson_revision` as `l`. PL/pgSQL binds `l.…` to the unassigned variable, so the call fails with `record "l" is not assigned yet`, and the withdrawal route answers 500. A static scan of every 0017 / 0018 PL/pgSQL function finds no other alias that collides with a variable or parameter.
- **Unclassified, for Root.** In `editorial-sql`, a second MFA sign-in of the owner did not resolve to an actor ("second session expected"). Later `POST /api/v1/account/step-up` calls answered 401 in both files. Many later 409s (`month_not_started`, `revision_not_latest`) and refusal-code mismatches follow from shared-world state after the earlier failures. Two unhandled `57P01` connection terminations occurred in `editorial-sql`. It is not established whether these are product defects or cascades. No retry was made.

The full integration suite and the integration privacy gate were **not run**. No SQL, product or test byte was changed beyond the gated correction. Cleanup left no leftover databases. D canonical is still 48 tables / 5638 rows with 17 applied, 0 editorial objects, and 0 users, staff, outbox rows and content. Roles, memberships, A / B / C, the C fixture, env files, containers and images are exact. Private evidence: `claude-d2c08-out/` and `phase3d-batch2-case-and-db-08-result.json`.

## 16. Forward migration 0019, calendar dates and test isolation (task `phase3d-batch2-forward-and-fixtures-09`) — AUTHORED, NOT EXECUTED

Source authoring and offline checks only. **0019 has not been executed anywhere, not even as a rolled-back compile; Root reviews the exact SQL and gates its first execution.** No PostgreSQL test ran in this task.

**R86 → `0019_editorial_withdraw_record_variable.sql`** (`f7aeeefb5b9b1fba2de94b66ab6f385ddc043995a27b088a0fccbbad063f8064`). It replaces ONLY `public.teka_editorial_withdraw`: the frozen 0018 body with the loop record renamed `l` → `wl` (declaration, `FOR` target, four `VALUES` fields). The subquery alias `l`, locks, actor / proof checks, refusals, history rows and answer are byte-identical. Mechanism (as 0008 §9): `GRANT CREATE ON SCHEMA public TO teka_editor` → `SET LOCAL ROLE teka_editor` (the migrator's SET-only membership) → `CREATE OR REPLACE` (keeps owner and ACL) → `RESET ROLE` → `REVOKE CREATE` → self-check (owner, SECURITY DEFINER, pinned `search_path`, no PUBLIC / teka_app-only EXECUTE, one signature, the 13-definer inventory, no schema CREATE kept). The frozen 0018 body stays in history. Journal entry 19 appended (`when` 1793204840000; prefix of 19 exact). `meta/0019_snapshot.json` (`0e26bfdb…`) is the 0018 snapshot with only `id` (`820da1bd-…`) and `prevId` (= 0018's `da3c155f-…`) changed; `drizzle-kit generate`: no schema changes.

**D2-EDITORIAL-IMPOSSIBLE-CALENDAR-DATE (Root QA: finding date `2026-09-31` → 500).** Every new editorial date input now uses the accepted pure helper `isLearningDay` (unchanged) before any SQL cast: findings, decision subsets, withdrawal and restoration scopes, and each imported lesson's `date` (an import-boundary refinement; the 3C `lessonContent` contract is unchanged). Refusal: 422 `validation_failed` « Données invalides », field code `invalid_date`, no submitted value or SQL text echoed. The lesson read path answers 404 for an impossible day, as it does for a non-canonical UUID. No PostgreSQL error is mapped globally.

**Test lifecycle (Root's 08 diagnosis; no product, MFA, rate, session or proof semantics changed).**
- *Clock:* `helpers/mfa.ts` `advanceSlots` fakes `Date` from `Date.now()`; `afterEach(vi.useRealTimers)` put it back while each adult's `last_totp_counter` persists (strictly increasing). The next step-up reused a counter and was correctly refused (401), which explained "second session expected" and the 401s. The editorial suites now use a monotonic `advanceTotp` (`helpers/editorial.ts`); the shared helper and the reuse refusal are unchanged.
- *Shared state:* direct imports left `oct` stale (`revision_not_latest`) and an unaccepted September revision blocked October (`month_not_started`). Each describe block now arranges its OWN disposable world (`isolatedWorld`); the September narrative keeps one world. The two proof-age cases use their own editorial owner, because an older unconsumed proof on a shared session would also match the age arrangement. The Sept-superseding withdrawal race runs last in its block.
- *57P01:* a failed open import left its client in a transaction until the FORCE drop. Lock holders and open transactions are now tracked clients, closed after each test and before any drop; replaced app pools are ended before the drop.
- Every original assertion, negative and positive control and barrier is kept; nothing is skipped. Root's two P3 notes are applied: the owner-acceptance negative control is bound to the existing September revision and requires the 0012 guard's 42501 in an always-rolled-back transaction; the new implementation-mirroring 0019 unit assertions were removed (frozen hashes and the journal / snapshot chain kept).

**New real-PG regressions (prepared for Root's gate, not run).** Explicit-list and whole-revision withdrawals; explicit and whole restores. Refusals (impossible day, unknown level, extra field, empty list, duplicates, a lesson not published, stale manifest, wrong roles, missing or stale proof) leave every editorial row and proof unchanged. Calendar dates through the real route. A 0018 → 0019 upgrade on a database holding a real fictional history: on the frozen 0018 body an explicit list fails with 55000 and writes nothing; a broken migration after 0019 leaves the exact 0018 state; 0019 alone applies, is a no-op on re-run, keeps every row and the availability, changes ONLY the withdraw body, and an explicit list then works.

**Offline (actual, one-off D tools containers, `--network none`, read-only node_modules).** typecheck 0; lint 0; unit 26 files / 571 tests passed; `drizzle-kit generate` "No schema changes". Source 431 `b286b674226e7e0b65c946e40c91aab942d7fcdcefbe2959b770228b0ce5860a`. 0016 / 0017 / 0018 SQL and snapshots, 591 protected files, 32 old SQL + snapshots and D1 evidence are exact. Private receipt: `phase3d-batch2-forward-and-fixtures-09-result.json`.

*Correction (task 10):* the §16 statement that a NULL list skips the colliding check was wrong. PL/pgSQL binds the colliding record when it prepares the `IF` expression, before `p_lessons IS NOT NULL AND …` can short-circuit. So every 0018 withdrawal fails with 55000, NULL lists included (Root's read-only DO probes; see §17).

## 17. NULL-scope fixture correction, 0019 freeze and targeted real-PG run (task `phase3d-batch2-null-fixture-and-db-10`) — FAILED (1 test), 0019 FROZEN

**Source correction before execution.** Two paths changed against the reviewed source 09:
- the 0019 header comment, now stating that both scopes failed on 0018 and that the rename fixes both;
- the 0018 → 0019 upgrade block of `tests/integration/migrations.test.ts`.

After full-line comments and blank lines are removed, the 0019 SQL equals Root's reviewed original (`f7aeeefb…`) exactly. The upgrade block now:
- keeps the real 0018 history: September reviewed, fixture-authorised and published, plus a pinned session;
- assumes no withdrawal before the upgrade;
- requires 55000 on the 0018 body for a NULL list AND an explicit list, with every editorial row and the proof unchanged;
- after 0019, runs an explicit withdrawal (1 event), a whole-revision withdrawal through the real route (43), and owner restores (1, then 43). History ends at 44 withdrawn / 44 restored, the availability matches the pre-upgrade state, and the pinned session keeps working throughout.

Hashes: 0019 SQL `ad3fd91507fe60b8b2870649136e90195cab1cb5f540c1b8e42c712ffbfa35ec`, snapshot `0e26bfdb…` (unchanged), journal `e66b3189…`, source 431 `56157f01e325e1720095b8e075d3a1331e39bce0ffcc1367a9aa0eb9103bd4d0`. Typecheck and lint 0 before the run.

**Freeze.** A bounded witness observed 0019 committed at 2026-10-28T17:05:57Z in the disposable `teka_test_edsqlactor_9e03fab4`. Its 20-row journal equals the repository journal in order. 0019 SQL and snapshot are FROZEN; any change needs a NEW forward migration reviewed by Root.

**Targeted run (actual).** The five suites ran through the reviewed redacted runner: 105 passed / 1 failed (106); files 4 passed / 1 failed; 0 skipped; 0 unhandled errors. Redaction registered 2774 values with 0 artifact hits. migrations.test.ts 27/27 passed (both 0019 tests), editorial.test.ts 25/25, roles 13/13, database 14/14, editorial-sql.test.ts 26/27.

**The failure** is the editorial-sql replay test "the 8-hour absolute staff lifetime crossed WHILE the replay waits". It expected 401 `session_expired` and received 401 `unauthenticated`. Probable cause (from reading the code, not yet probed):
1. The replay's Node-side staff touch fires the accepted 0008 `teka_session_update_guard`.
2. That guard clamps `expires_at` to `teka_authenticated_at + 8 h`, which the test's age arrangement put about 4 s ahead.
3. After the 6 s wait, the frozen 0018 `teka_editorial_session_facts` tests `expires_at <= p_now` (→ `editorial_unauthenticated`) before the 8-hour check (→ `editorial_session_expired`).

The request is still refused (401) after the wait. The test's later "no stored data" assertion was not reached in this run. Closing this needs Root's decision: either a forward SQL change (0020) or a different expected code. Neither was made; there was no retry and no assertion change. *Root's decision (see §18):* the 401 `unauthenticated` is correct security behaviour, and only the test changes.

**Not run:** full integration and the integration privacy gate (they require every targeted test to pass), and E2E. Cleanup and preservation passed: no disposable database left; A/B/C, C fixture 47 / 6293 and D canonical 48 / 5638 / 17 applied unchanged; 0 editorial objects, content, users, staff or outbox in canonical; roles, memberships, env and containers unchanged.

## 18. Replay-expiry classification and the D2 PostgreSQL suites (task `phase3d-batch2-replay-classification-and-fullpg-11`) — targeted PASS, full integration FAILED (1 test)

**Root's classification.** The real pre-wait staff touch (`actor.ts` `evaluateSession`) goes through the accepted 0008 guard, which caps `expires_at` at `teka_authenticated_at + 8 h`. With authentication aged to 8 h − 4 s, the session therefore expires during the 6 s wait. The frozen 0018 `teka_editorial_session_facts` checks `expires_at` first, so the answer is 401 `unauthenticated`. That is correct security behaviour: no SQL, product, auth or session change.

**Test-only correction.** Only `tests/integration/editorial-sql.test.ts` changed (this one test, its title, comments and the file header). It now expects exactly 401 `unauthenticated`. It also checks the timing in SQL at three points, all while the replay is blocked by the real `waitForLockWaiters` barrier:

| When | `expires_at <= authenticated_at + 8 h` | `expires_at` still in the future |
|---|---|---|
| after the age arrangement, before the request | false | true |
| request waiting on the key | true | true |
| after 6 s, waiter re-confirmed, before the key is released | true | false |

The test also requires no `Idempotent-Replay` header, neither the stored finding id nor the body in the answer, and an unchanged editorial / idempotency / audit / proof fingerprint. The still-valid replay control, the revocation and decision replays and the direct SQL `session_expired` lifetime tests are unchanged. Source 431 `ae45cc9f5c5f629333ee820462512e7f23c9892751e829d81a10841f0335ffd5` (test `7a698944…`); every 0000–0019 SQL and snapshot and the journal `e66b3189…` are exact. Typecheck and lint 0.

**Actual runs** (same reviewed redacted D tools runner; disposable `teka_test_*` only):
- Focused (that case only): 1 passed, 26 filtered out, exit 0; 169 registered values, 0 hits.
- Targeted 5 suites: **106 / 106 passed**, 5 / 5 files, 0 skipped, 0 unhandled, exit 0; 2774 registered values, 0 hits.
- Full integration: **FAILED, exit 1: 626 passed / 1 failed (627); files 33 passed / 1 failed (34)**; 0 skipped; 7780 registered values, 0 hits.
- Integration privacy gate: ok in both reporters (default and github), exit 0.

**The full-run failure** is `tests/integration/rls/isolation.test.ts:179` (section 5, the record-permission predicate test). Its explicit inventory of non-family public tables (nothing excluded by pattern) predates D2. The database now also holds exactly the 11 tables that the frozen 0017 creates: `editorial_asset_descriptor`, `editorial_finding`, `editorial_finding_resolution`, `editorial_media`, `editorial_presentation`, `editorial_publication_event`, `editorial_qa_gate`, `editorial_revision_asset`, `editorial_workflow_event`, `owner_decision_attestation` and `owner_visibility_change`. That file is unchanged since Root's reviewed source 10. Before D2, full integration had last run without 0017. Changing this security inventory is outside this task's authorised scope, so it was not edited; it waits for Root's decision. No retry.

**Not run:** E2E. Cleanup and preservation passed: no disposable database or tools container left; A/B/C, C fixture 47 / 6293 and D canonical 48 / 5638 / 17 applied unchanged, with 0 editorial objects and 0 content / users / staff / outbox; roles, memberships, env and containers unchanged. Not D2-passed; not owner-accepted.

## 19. Global table inventory correction and the D2 PostgreSQL suites (task `phase3d-batch2-inventory-and-fullpg-12`) — full integration PASS (self-tests)

**Root's direction** (`codex-d2-global-table-inventory-review.json`, D2-STALE-RLS-TEST-GLOBAL-INVENTORY, P3 stale test inventory): the §18 failure is a test-maintenance gap, not a product or RLS defect. The full-run diff was exactly the 11 reviewed global tables of 0017, with no unexpected table or privilege.

**Test-only correction.** Only `tests/integration/rls/isolation.test.ts` changed (`935265c6…` → `002aa06c…`). A new explicit `editorial` list names the 11 tables literally. It joins the exact sorted inventory comparison, which is otherwise unchanged (same query, same other lists). It also joins the existing no-runtime-direct-write check (`teka_app` INSERT / UPDATE / DELETE / column UPDATE must be empty): 0018 §8b grants `teka_app` SELECT only on these tables, and every write goes through the `teka_editor` definers. Every other assertion is unchanged: the record predicate, private-table FORCE RLS flags and the 42501 insert. There is no pattern exclusion and no imported implementation list. Source 431 `8beea8347a65a685bd7b7277418f9205ee77c30dfb6dc6ad0805e57e23b7adc2`; every 0000–0019 SQL and snapshot and the journal `e66b3189…` exact; typecheck and lint 0.

**Actual runs** (same reviewed redacted D tools runner; disposable `teka_test_*` only):
- Focused `rls/isolation.test.ts`: 19 / 19 passed, exit 0. This includes the writable, FORCE RLS and 42501 assertions that §18's failure never reached.
- Full integration: **627 / 627 passed, 34 / 34 files**, 0 skipped, 0 unhandled, exit 0, 382 s; 7780 registered values, 0 hits.
- Integration privacy gate: ok, exit 0; default 24 / 24 checks, github 25 / 25 checks.

**Not run:** E2E, canonical migration, apps, fixture 3005. Cleanup and preservation passed: no disposable database or tools container left. A/B/C, the C fixture (47 / 6293) and D canonical (48 / 5638 / 17 applied) are byte-identical before and after, with 0 editorial objects and 0 content / users / staff / outbox. Roles, memberships, env and containers are unchanged. **These are Claude's self-tests. Root's independent full PG / privacy / source / catalog review, the separate canonical gate, the reviewed D2 commit / push / actual CI and all of D3 remain. Not D2-passed; not owner-accepted; Phase 3D not complete.**

## 20. Canonical D application of 0017 / 0018 / 0019 (task `phase3d-batch2-canonical-apply-13`)

**Gate.** Root first ran its own final D2 checks: unit 571 / 571, full integration 627 / 627 (34 files, 0 skipped, 0 unhandled), and the integration privacy gate in both reporters. Root then approved one step only (`codex-d2-canonical-apply-gate13.json`): apply the reviewed, frozen 0017 / 0018 / 0019 to the empty local D canonical `teka_dev`. That approval is not a D2 pass and not owner acceptance.

**Before.** HEAD `179c191`, nothing staged, source 431 `8beea834…`. Every 0000–0019 SQL file and snapshot is exact, and so is the journal `e66b3189…` (20 entries). D canonical matched Root's pre-apply catalog exactly: 48 tables, 5638 rows, 17 migrations applied.

**How it ran.** The existing migrator (`npm run db:migrate`, role `teka_migrator`, one transaction for all pending migrations) ran in a one-off D tools container. It used a container-local copy of Root's private reviewed source `qa-d2-full12-reviewed`, mounted read-only, with no `.env` files. The D `node_modules` volume was mounted read-only. It did not use the older built migrator image. A guard checked the redacted target (`teka_migrator@db:5432/teka_dev`) before the run. There was no role bootstrap, no curriculum import, no seeding, and no change to content, users or staff.

**Results.**
- Run 1: `applied 3 new migration(s); 20 recorded in total`, exit 0.
- Run 2 (required no-op): `applied 0 new migration(s); 20 recorded in total`, exit 0.
- The journal holds the 20 repository hashes in order. The first 17 rows are unchanged, and the new rows are `992cd3a3…`, `abf1bfee…` and `ad3fd915…`.
- 59 tables. Every older table is byte-identical to Root's pre-apply receipt, except the journal (+3 rows). The 11 new editorial tables exist and are all empty.
- Packages, revisions, lessons, activities, decisions, publications, users, staff grants and outbox: all 0. The sealed curriculum projection is unchanged and still verifies.
- 13 `teka_editor` SECURITY DEFINER functions. None is executable by PUBLIC, all are executable by `teka_app`, and all pin `search_path=pg_catalog, pg_temp`.
- `teka_editor` stays NOLOGIN, with no superuser, BYPASSRLS, CREATEDB, CREATEROLE or schema CREATE right. `teka_app` is not a member, and `teka_migrator` has SET only (no INHERIT, no ADMIN). `teka_app` has SELECT only on the new tables, with no direct write.

**Preservation.** A, B and C, the C fixture (47 / 6293), the env files, containers, images, roles and memberships are all identical before and after. No tools container is left. The apps were not rebuilt or restarted, the fixture app (3005) was not started, and no fixture database was created.

The authoring-time header comments in the frozen files (for example 0019's "AUTHORED, NOT APPLIED") are historical text. They are not edited; this section gives the current status. **Next:** Root's post-apply catalog gate, then evidence curation, the reviewed D2 commit / push / actual CI, and all of D3. Not D2-passed; not owner-accepted; Phase 3D not complete.

## 21. Root's post-apply review and local D2 backend gate; curated evidence and staging (task `phase3d-batch2-curate-stage-14`)

**Root's post-apply catalog review** (`codex-d2-canonical-post-apply.json`, 18:06:16 UTC, read-only, hashes only): PASS.

- D canonical has 59 tables and 5641 rows. The journal holds the 20 repository hashes in order.
- The 11 new editorial tables exist and are empty. All 21 required tables are empty: packages, revisions, lessons, activities, decisions, publications, users, staff grants, outbox and the 11 editorial tables.
- Every older table hash is exact, except the journal (+3 rows). The sealed annual projection, the env file (0600, no Resend configuration), the containers and images and the `teka_editor` role are exact.
- There are 13 `teka_editor` definers, each with a pinned `search_path`, no PUBLIC execute and `teka_app` execute only.

Root's preservation check after the apply also passed: source 431 `8beea834…`, the 591 protected files, the 32 old SQL files and snapshots, all frozen 0000–0019 files and the 20-entry journal are exact.

**Root's local D2 backend gate** (`codex-d2-local-backend-gate.json`): `PASS_WITH_BLOCKERS_LOCAL_D2_BACKEND_ONLY_READY_FOR_REVIEWED_COMMIT`. It allows a reviewed commit of the D2 backend. It is not a Phase 3D pass, not owner acceptance and not a production approval. It supersedes the "not D2-passed" lines in §19–§20, which were accurate when written.

**Root's independent tests and Claude's self-tests are separate evidence.**

| Evidence | Who | Source | Result |
|---|---|---|---|
| Unit, full integration, privacy (`codex-d2-independent-final12.json`) | Root | 431 `8beea834…` (final) | Unit 571 / 571 (26 files). Integration 627 / 627 (34 files, 0 skipped, 0 unhandled; 7780 registered values, 0 hits). Privacy gate default 24 and github 25, all pass |
| Seven HTTP / PostgreSQL composites (`codex-editorial-pg-d2-source10-reviewed.json`) | Root | 431 `56157f01…` | 7 / 7, exit 0. Bound to the final source by the delta review below (product code unchanged) |
| Six composites (`codex-editorial-pg-d2-case08.json`) | Root | 429 `9794b4dc…` | **FAILED**: exit 1, 1 failed / 5 passed. Kept as failed; the later source10 run is the passing one |
| Typecheck, lint, unit, build, bundle scan (`codex-d2-offline09.json`) | Root | 431 `b286b674…` | All exit 0, unit 571 |
| Source delta `b286…` → `8beea834…` (`codex-d2-final-source-delta.json`) | Root | — | Exactly 4 paths changed: the 0019 header comments and 3 integration tests. No runtime, module, schema or dependency change, so offline09 still binds the build; unit 571 was rerun on the final source in final12 |
| Self-tests (§16–§19) | Claude | various | The task-12 run gave full integration 627 / 627 and the privacy gate ok. The earlier failed runs (§12, §14, §15, §17, §18) stay recorded as failed |

**Freezes and canonical apply.** The freezes of 0017 / 0018 and of 0019 are `codex-d2-frozen-0017-0018.json` and `codex-d2-frozen-0019.json`. Root's pre-apply preservation check is `codex-d2-preservation12.json`. The required second migrator run was a verified no-op (§20).

**Findings closed within the verified local scope.** These are Root's six source-review findings (§10), R85 (0018 parse defects), R86 (withdrawal record collision, fixed by 0019) and R87 (impossible calendar dates), plus the two test-harness corrections that Root's gate counts. Root reviewed every fix, each has actual regressions, and all failed runs are kept.

**Blockers and limitations** (Root's gate):

- D3 is not implemented: the French editorial UI and the parent rendering of historical descriptors.
- No actual canonical positive `owner_acceptance` was created or tested. Fixtures use `fixture_authorization` only, and no monthly content exists.
- R81: the real consolidation policy of the 19 review-only slots must be reconciled before any real monthly lessons are authored. This is a pre-authoring gate.
- R28: the audit reports 4 moderate and 0 high / critical findings, in the `--omit=dev` graph too. They are not dev-only, and production findings are not zero.
- Real Resend key scope, domain restriction, sending, webhooks, delivery and the production release are unverified and separately gated.

**Curated evidence.** Ten Root receipts are copied byte for byte into [`evidence/codex/d2/`](evidence/codex/d2/COPY_MANIFEST.json), with a `COPY_MANIFEST.json` listing each source, destination, SHA-256 and byte count. The receipts hold numeric results and hashes only. No raw logs, private logs, env files or CI artifacts are copied. The D1 evidence directory is unchanged.

**Staging.** Exactly Root's 57 allowlisted paths are staged: the 46 D2 changed paths, the 10 copies and the manifest. Every pinned hash matches in the working tree and in the index. Nothing is committed or pushed, and no D2 CI has run. **Next:** Root's actual-index review, then the D2 commit / push and its actual CI, then all of D3. Not owner-accepted; Phase 3D not complete.

## 22. Header status lines of earlier tasks (verbatim history)

Until task 13 this file's title read "(as built; AUTHORED, NOT APPLIED)", and its header held the status lines below. They are kept as written and are superseded by the current status at the top.

> **Latest (2026-10-28, task `phase3d-batch2-canonical-apply-13`): under Root's explicit local gate, the frozen 0017 / 0018 / 0019 are applied to the isolated D canonical database `teka_dev` (20 migrations). The 11 new editorial tables are empty, and every older table is unchanged except the journal (§20).** This follows Root's independent final D2 checks (unit 571, full integration 627 / 627, privacy gate ok in both reporters). Root's post-apply catalog review is next. Not D2-passed, not owner-accepted.
>
> Previous (task 12): Root's test-only `rls/isolation.test.ts` inventory correction, then Claude's self-tests 627 / 627 (§19).
>
> Previous (task `phase3d-batch2-replay-classification-and-fullpg-11`): replay-expiry test corrected to 401 `unauthenticated`; targeted 106 / 106; full integration FAILED 626 / 627 on that stale inventory (§18; the failed run stays recorded).
>
> Previous (task `phase3d-batch2-null-fixture-and-db-10`): 0019 FROZEN (`ad3fd915…`); targeted 105 / 106, the replay-expiry mismatch (§17).
>
> **Previous (task `phase3d-batch2-forward-and-fixtures-09`):** 0019 authored, calendar-date guards, isolated test lifecycle; offline checks only (§16).
>
> **History:** first real-PostgreSQL run failed on a 0018 parse error (§12); Root-gated substring correction (§13); second run failed on a bare `CASE` in a PL/pgSQL `IF` (§14); the IF/CASE correction, a rolled-back compile, the freeze of 0017 / 0018 and a targeted run with 20 failed / 77 passed (§15). The paragraph below is the state before those runs.
>
> **Status (2026-10-28, tasks `phase3d-batch2-correct-02` and `phase3d-batch2-finalize-03`): D2 SOURCE CORRECTED for Root's source review 01 (six findings, §10), ready for Root's SQL review — not an apply authorisation.** The correction task `phase3d-batch2-correct-02` was **interrupted without a final result or handoff**; its source and its saved self-check outputs are complete, and the documentation-only task `phase3d-batch2-finalize-03` bound them to the unchanged source and finished this handoff (§11; exact hashes there). History: task `phase3d-batch2-source-01` delivered the first source (Root: CHANGES REQUIRED before any SQL apply). The never-applied 0017 / 0018 were corrected in place; 0000–0016 SQL and snapshots are byte-identical. Written by Claude Code CLI (native Claude Max subscription) under Codex (Root) orchestration. Migrations `0017_editorial_workflow.sql` (generated) and `0018_editorial_roles_and_functions.sql` (hand-written) are **authored, not applied anywhere**; the role bootstrap change (`teka_editor`) is **authored, not run**; no D2 app, container, database or fixture exists; the D canonical database is untouched (0 monthly packages, revisions, decisions, publications). Real-PostgreSQL and HTTP suites are **prepared, NOT run** (Root's D2 SQL gate first). Root's D2 gate, the D-only migrations / fixtures / self-checks, Root's QA, index review, commit, push and D3 (French UI, full QA, report, final exact-head CI) follow. **Not owner-accepted; Phase 3D not complete.** No owner acceptance exists or is claimed anywhere.

## 23. End-of-Phase-3D addendum (dated, 2026-10-29)

- **Commits.** D2 `bf3fc83` (actual CI 40744177689 SUCCESS). D3 (`e7a128e2…`, whose first source CI 40879029355 FAILED on two browser readiness cases) and the readiness correction (`62ae8947…`) added no SQL, migration, schema or role change; the 41 frozen migration files are exact.
- **Corrected-source CI** 40927316427 on `62ae8947…`: SUCCESS, all 25 job steps, with migrations on a clean database, the curriculum import, and real PostgreSQL 17 integration 641 tests / 35 files (RLS as `teka_app`; 8481 registered values, 0 hits) and the integration privacy gate (24 / 24 + 25 / 25) (Root's receipt [`evidence/codex/final/root-corrected-source-ci-success-62ae8947.json`](evidence/codex/final/root-corrected-source-ci-success-62ae8947.json)).
- **Feature state.** Still `disabled` / `fixture` only; `STAFF_FUNCTIONS_AVAILABLE` false; SQL refuses canonical imports. A genuine canonical import and the positive genuine acceptance path were never exercised. Before any genuine lesson: the R81 PRE-AUTHORING policy, a separately reviewed canonical activation and real owner MFA provisioning; none is implemented or authorised here.
- **Data.** D canonical 59 tables / 5641 rows, exact D2, with 0 accounts / content / staff / outbox. The disposable review database holds fictional data only (88 fictional lessons, 0 genuine acceptance). Final report: [`../../TEKA_EDU_PHASE3D_EDITORIAL_AND_RESEND_REPORT.md`](../../TEKA_EDU_PHASE3D_EDITORIAL_AND_RESEND_REPORT.md) §8–§11.
