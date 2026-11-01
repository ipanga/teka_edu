# Phase 3E — Canonical editorial readiness (Workstream B): backend and security

Status (2026-10-30): authored by task Native05 under Root gate 05 (interrupted by the Claude Max five-hour quota before its
delivery; Root captured the partial source independently), then corrected and completed by task Native05b under Root's SOURCE-ONLY
correction gate, with the narrow A4 rehearsal-print correction of task Native05c (SOURCE ONLY).
**Update 2026-10-30 (Native06 / Native06b): the first rolled-back compile of 0022 (`4db413c6…`) FAILED at statement 37 (42601, an
unparenthesised CASE inside a PL/pgSQL IF condition; everything rolled back). Root approved before execution a two-character
correction (parentheses; `6f49244a…`). Its rolled-back compile PASSED with the exact expected catalog delta, and its FIRST COMMITTED
apply (2026-10-30 05:24:31 UTC, retained empty Root QA database) FROZE 0000–0022 and the 23-entry journal.** The full real-PostgreSQL,
default, fixture-editorial and canonical-rehearsal E2E suites then ran on disposable databases (results and every first failure:
[`TESTING.md`](TESTING.md) §1c). Root's independent review, the four-width browser review, the rehearsal app 3007 and the EMPTY
canonical preparation remain. Nothing here is an owner acceptance, a canonical enablement or a genuine approval. Design authority:
Root's B/C/D final design, gate 05 and the Native05b correction gate.
**Update 2026-10-30 (Root gate 07 / Native07):** Root's independent read-only PostgreSQL review of the frozen 0022 passed (13 159
assertions) and Root's six-page reading of the rehearsal PDF passed except one wording finding, now corrected (the shared rehearsal
lesson banner no longer claims a decision exists on a draft; no SQL change). The labelled synthetic rehearsal browser database
`teka_e2e_editorial_rehearsal` and the `rehearsal-app` on 127.0.0.1:3007 now exist and run for Root's own browser review, with a
synthetic September revision ready for a SIMULATED decision and zero decisions ([`TESTING.md`](TESTING.md) §1d). Root's independent
browser review, the EMPTY canonical preparation and the local rerun of the full integration suite remain.
**Update 2026-10-30 (Root gate Native08 / Native08):** Root's independent browser / PDF / read-only database review of the rehearsal
PASSED. The isolated local `teka_dev` now EXISTS on the E cluster, EMPTY and SEALED `canonical_local` (23 frozen migrations, the
accepted curriculum, zero accounts / content / decisions; prepared by the reviewed libraries without `ensureRoles`), and the full
real-PostgreSQL suite passed locally 698 / 698 including both canonical-database guards against it ([`TESTING.md`](TESTING.md) §1e).
The canonical activation override is authored (§6), not started. Still nothing here is an owner acceptance or a genuine approval.
**Update 2026-10-30 (Root gate Native09 / Native09):** Root approved Native08 after its own read-only checks of `teka_dev` (67 checks
PASS, 48 empty tables, actual `teka_app` 42501 on a restricted column) and of the resolved three-file model (31 checks PASS). Root's
copy finding E-CANONICAL-OWNER-NOTICE (the shared « adresses et données fictives » strip and draft legal sentence contradicted the
owner's own-account procedure) is corrected: the server-rendered strip shows a personal-adult-account / fictional-children's-data
notice in the validated `canonical_local` mode only (via the existing fail-closed `editorialPageMode()`), and the draft legal
notice's last sentence now names editorial preparation and family trials with fictional children's data. The canonical app was then
**built and started** on `http://localhost:3006` against the EMPTY `teka_dev` (§6). Nothing was provisioned; the owner's own steps
remain PENDING HUMAN PARTICIPATION. Still nothing here is an owner acceptance, a genuine approval or a production enablement.
**Update 2026-10-31 (Root gate Native10 / Native10):** Root approved the Native09 source and its own fresh four-width review of the
canonical app. The B / C / D implementation described here is committed as `2e54e736b8eda29ac9abf211839b85a51e8487eb` (parent A
`5522075`) and pushed; its exact implementation-head CI run 41173792144 SUCCEEDED (26 / 26 steps; real-PG 698, three browser
invocations; [`TESTING.md`](TESTING.md) §1g). After an overnight Docker stop (cause unestablished) Root's read-only probe found
`teka_dev` still sealed `canonical_local` with all 48 application tables EMPTY. The running canonical app image `9bc2343f…` was built at
Native09 from the reviewed working tree on `5522075`, not at the implementation commit (only documentation and compose comments
changed afterwards). Still nothing here is an owner acceptance, a genuine approval or a production enablement.

## 1. What changed, in one paragraph

A database now has an explicit **class**, computed by SQL on every request: `fictional_fixture` (an unsealed strictly disposable
database: the Phase 3D fixture world, unchanged), `canonical_rehearsal` / `canonical_local` (a database SEALED once for that purpose
and still bound to its name and PostgreSQL cluster), or `closed` (anything else). The application serves the editorial area only
when the configured mode and the SQL class agree; every SQL entry point, guard, availability and month gate checks the class and
the revision's stored **execution scope** independently. A rehearsal database carries canonical-shaped, explicitly SYNTHETIC
content decided by SIMULATED `rehearsal_authorization`s; only a genuine `canonical_local` database can ever hold an
`owner_acceptance`, and no test ever writes one.

## 2. Migration 0022 (`src/server/db/migrations/0022_editorial_canonical_readiness.sql`)

Forward only; 0000–0021 SQL, snapshots and the 22 journal entries are byte-identical (unit-pinned). Statement inventory (exact list
pinned by `tests/unit/phase3e-canonical.test.ts`):

| Kind | Objects |
|---|---|
| Drizzle-shaped DDL (snapshot 0022) | `editorial_qa_gate.attribution`, `editorial_finding.attribution` (nullable; NULL = legacy); `editorial_qa_gate.evidence_document` (jsonb, nullable: the stored review document of a canonical-shaped declaration, Native05b); CHECKs `editorial_qa_gate_attribution_check`, `editorial_qa_gate_attribution_method`, `editorial_qa_gate_evidence_document` (null, or a declared row's JSON object), `editorial_finding_attribution_check`; `owner_decision_kind_check` (+ `rehearsal_authorization`) and `owner_decision_origin_pairing` (fixture kind ⇔ fictional origin; equivalent to 0011 for every existing row) |
| New table (operator infrastructure, outside drizzle like `learning_test_clock`) | `database_purpose (id = 1, purpose, database_name, system_identifier, curriculum_revision_id, sealed_by, sealed_at)` |
| New invoker functions (owner: migrator) | `teka_database_purpose_seal_guard()`, `teka_database_purpose_immutable()`, `teka_database_purpose_class()`, `teka_manifest_execution_scope(jsonb)`, `teka_editorial_marker(text, boolean)`, `teka_editorial_doc_marker(jsonb, boolean)`, `teka_editorial_revision_scope_guard()`, `teka_editorial_lesson_scope_guard()`, `teka_editorial_decision_scope_guard()`, `teka_editorial_finding_scope_guard()`, `teka_editorial_text_scope_guard()` |
| Replaced invokers (owner and ACL kept) | `teka_lesson_revision_is_publishable` (provenance condition only), `teka_editorial_actor` (+ one closed-class refusal), `teka_editorial_previous_month_accepted`, `teka_editorial_technical_report` (+ `executionScope`), `teka_editorial_review_evidence` (v2, + attribution), `teka_editorial_decision_attested_at_commit` (+ rehearsal), `teka_editorial_descriptor_guard` (+ class rules; the bracketed fixture marker instead of any uppercase FICTIF), `teka_editorial_qa_gate_guard` (+ attribution, stored-document binding), `teka_editorial_visibility_guard`; Native05b, the bracketed canonical-label rule: 0012 `teka_lesson_revision_guard` (one line) and 0020's five-argument `teka_editorial_lesson_issues` rules/2 (one delta; COMMENT updated). The frozen four-argument rules/1 helper is NOT replaced |
| Definers (owner `teka_editor`, 0019 SET ROLE mechanism) | replaced: `create_package`, `import_revision`, `present` (teka-presentation/2, + `storedEvidence` per gate), `decide`; DROP + CREATE with trailing optional arguments: `declare_gate` (`p_attribution text DEFAULT NULL, p_work text DEFAULT NULL`), `record_finding` (`p_attribution text DEFAULT NULL`); every existing fixture call keeps working. **teka_editor still owns exactly 13 definers.** |
| Triggers | `database_purpose_seal_guard` / `_immutable` / `_no_truncate`; BEFORE INSERT scope guards on `package_revision`, `lesson_revision`, `owner_decision`, `editorial_finding`, `editorial_finding_resolution`, `editorial_workflow_event`, `editorial_publication_event` (each fires after the existing guard of its table) |
| Grants | EXECUTE on the class and scope helpers to `teka_app`, `teka_authz`, `teka_editor`; the marker helpers to `teka_editor` only; SELECT (id, purpose, database_name, system_identifier) on `database_purpose` to the same three roles; nothing else. No role, membership, `pg_monitor`, superuser, BYPASSRLS, default privilege or cluster change; `pg_control_system()` keeps its default PUBLIC EXECUTE (Native04b catalog fact). |

The self-check at the end fails the whole migration unless the definer inventory (declare_gate with 2 defaults, record_finding with
1), the new functions' owner / ACL / search_path, the two extra replaced invokers' owner / shape / ACL (rules/2 helper: EXECUTE for
`teka_editor` only; exactly two overloads), the `evidence_document` CHECK, the purpose table privileges, the ten new triggers,
`teka_editor`'s exact UPDATE columns, the runtime role's absence of any write and `pg_control_system`'s untouched ACL are exactly as
listed.

## 3. The database purpose (B1)

- **Sealing** is one INSERT by the trusted local operator (migrator) of `(id, purpose)` only. The BEFORE INSERT guard first
  REFUSES any supplied binding value (`database_name`, `system_identifier`, `curriculum_revision_id`, `sealed_by`, `sealed_at`:
  `database_purpose_seal_binding`; Native05b) — a dumped or copied row is never re-bound, repaired or re-sealed — then locks the key
  tables in SHARE mode, DERIVES `database_name = current_database()` and `system_identifier = pg_control_system()` (never an
  argument, GUC or copied marker), enforces the pairing (canonical_local ⇒ `teka_dev`; canonical_rehearsal ⇒ a strictly disposable
  `teka_test_*` / `teka_e2e_*` name) and freshness (a sealed accepted curriculum and the `staff_guard` singleton; zero accounts,
  sessions, grants, packages, revisions, lessons, decisions, publications, editorial rows, mail, audit or test clock). Household-zone
  tables are under FORCE RLS (invisible to the migrator); none can hold a row without an account, which is checked absent.
- The operator command's **dry run** reports the guard's COMPLETE current eligibility (`eligibleNow` and every failing precondition by
  name); it reserves nothing. An existing seal is reported as success only when the class SQL computes now is the requested purpose;
  a present seal that reads closed is refused (`sealed_but_closed`).
- **Immutable**: UPDATE / DELETE / TRUNCATE refused for every role by trigger; no runtime role has any write privilege.
- **Class** (`teka_database_purpose_class()`, invoker, re-read on every call): no row + disposable name ⇒ `fictional_fixture`; no row
  elsewhere ⇒ `closed`; a row whose name or system identifier differs, or whose purpose / name pairing fails ⇒ `closed` — **a present
  but invalid row is never the legacy fallback**.
- **Bounds, honestly** (R94): a data-only replay of a dumped row into a schema whose seal trigger is enabled is REFUSED (tested,
  prepared); a restore that creates the triggers after the data (pg_dump's default ordering) keeps the ORIGINAL binding, so under
  another name or in another cluster it reads closed (tested with trigger-off arrangements, prepared); a logical restore under the SAME
  name into the SAME cluster, and a physical copy of the whole cluster, keep name and identifier and therefore a valid class; the
  migrator (table owner, can disable triggers) and the cluster superuser (can bypass triggers with `session_replication_role =
  replica`) remain trusted, powerful operators, not a boundary this table defends against. Publication restoration after a backup
  restore is a separate, reviewed procedure.
- There is **no activation / deactivation state machine**, no runtime grant and no public endpoint: sealing is the explicit trusted
  local activation; feature-off and staff revocation remain the ways to stop editorial work.

## 4. Application gates (B5)

- `src/server/editorial/config.ts`: modes `disabled` (default), `fixture` and `canonical_rehearsal` (TEKA_ENV test / ci + strictly
  disposable DATABASE_URL), `canonical_local` (TEKA_ENV local + `teka_dev` + `TEKA_EDITORIAL_CANONICAL_CONFIRM=local-canonical-teka_dev`).
  `TEKA_ENV` has no production value (`env.ts`); every other combination is a configuration error.
- `routes.ts` / `pages/editorial.ts`: after the actor is loaded, `purposeClass(tx)` must equal the mode's class, BEFORE the role
  probe and any editorial read; otherwise the reserved staff-area answers (exactly as a disabled feature). The class becomes the
  request's execution scope (never a client field). The schema generation is read first from the catalog (no grant needed):
  the complete 0022 pair (class helper AND purpose table) → the SQL class; a DEMONSTRABLY pre-0022 schema (none of the 0022
  helpers, table or columns: the reviewed journal prefixes of the A upgrade tests) → the exact Phase 3D rule (fixture iff
  disposable), never a canonical class; anything in between (a purpose table or other 0022 object with a missing helper, or the
  reverse) → CLOSED (Native05b). No undefined function is called and no SQL error is caught.
- `service.ts`: scope-specific text pre-checks (rehearsal label, reserved markers) for readable 422s; SQL decides independently.
  `validateLesson` still always selects `teka-lesson-rules/2` (constant; never a caller, body or mode).
- The SQL actor helper refuses a closed class AFTER every lock wait (`editorial_scope_closed` → 403 `staff_functions_unavailable`),
  so the adult → session → proof → package / media → fresh-clock order and the after-wait checks are unchanged.

## 5. Provenance (B2)

- Every NEW canonical manifest states `executionScope` (bound by the manifest SHA-256), next to its `lessonRules`; fictional
  manifests carry none (legacy, honest). `teka_manifest_execution_scope` returns NULL for anything else and every guard refuses NULL.
- Decision kinds: `fixture_authorization` only in the fixture class; `rehearsal_authorization` only for canonical_rehearsal content in a
  canonical_rehearsal database (attested at commit like an owner acceptance; label `rehearsal:editorial_owner`); `owner_acceptance`
  only in a valid canonical_local database. The 0012 refusal of an owner acceptance in a disposable database is unchanged and fires
  first. Availability and the previous-month gate require the matching kind AND manifest scope AND current class.
- Reserved markers: `[FICTIF]` and `[ESSAI SYNTHÉTIQUE]` (bracketed, case-insensitive, inner spaces tolerated). Rehearsal titles,
  asset descriptions, declarations, owner words and visibility words START with `[ESSAI SYNTHÉTIQUE] ` and never contain `[FICTIF]`;
  genuine canonical_local content (every string at every depth), descriptors, declarations, findings, notes, reasons and words carry no
  reserved marker. The ordinary French word « fictif » stays allowed **in any case** (Native05b): the effective rules/2 path
  (`validateLesson` rules/2 and the replaced five-argument SQL helper), the lesson-revision guard and the descriptor guard refuse only
  the BRACKETED `[FICTIF]` marker (or a fixture notice), never an unbracketed « FICTIF ». The frozen rules/1 helper and Node rules/1
  keep their historical refusal of any uppercase FICTIF (historical controls); every fixture label rule is unchanged. Server-generated
  package ids (`TK-PKG-…-ESSAI`) are not free text. No promotion or export path exists between scopes.
- The synthetic rehearsal builder (`tests/fixtures/editorial/rehearsal.ts`) is fresh: it does not strip or convert the [FICTIF] fixture
  builder; Root's pure 426-slot witnesses remain contract checks only.
- Data-derived notices: the editorial pages (scope tag / notice, A4 print stamp « ESSAI SYNTHÉTIQUE »), the family lesson, Today and
  pinned-session banners (stored rehearsal title), the calendar label (`rehearsal` flag, absent otherwise) and the media alt texts
  (rehearsal-labelled descriptors). No environment-only banner replaces stored provenance. The lesson banner is shared by the
  draft preview and the published family / pinned views, so (Native07, Root finding E-DRAFT-BANNER-AUTHORIZATION) its rehearsal
  wording is state-neutral: a synthetic rehearsal lesson, never approved by the person responsible for the content, any decision
  about it only a simulation — it never claims that a decision already exists.
- A4 print of a lesson preview (Native05c; Root's print finding on the Native05b source: a rehearsal printed on the fixture's
  named page `ed-fictif`, whose margins say FICTIF on every page): `printPageClass` selects the named page from the STORED
  revision data — fixture content keeps `ed-fictif` byte for byte; a `canonical_rehearsal` revision prints on its own `ed-essai`
  page (top margin, footer and page numbering « ESSAI SYNTHÉTIQUE … décision simulée … aucune acceptation réelle » on every page,
  same A4 size and margins); genuine `canonical_local` content and an invalid scope keep the ordinary A4 page without stamps.
  Source and unit checks only; the multipage Chromium PDF is a PREPARED rehearsal E2E step, not run.

## 6. Cookies and apps (B4)

- Cookie namespace `teka3e` for every cookie of this build (attributes unchanged: HttpOnly, SameSite, host-only, Secure on HTTPS).
  Within Phase 3E the canonical app (`localhost:3006`) and the rehearsal app (`127.0.0.1:3007`) share these names; they are separated
  because cookies are host-only and the two HOST NAMES differ (cookies ignore the port). This host split is documented in the operator
  commands and the owner procedure and pinned by unit tests; no extra cookie configuration exists or is needed.
- `compose.phase3e.yaml`: the canonical `app` stays OFF behind the `app` profile; the labelled `rehearsal-app` (profile `rehearsal`,
  127.0.0.1:3007, TEKA_ENV test, `teka_e2e_editorial_rehearsal`, runtime role only, no migrate dependency, never `teka_dev`).
  No canonical_local service is defined; its enablement is a separate reviewed operator step after the disposable suites pass.
  The E db, Mailpit, tools image and volumes exist (gates 04 / 04b); neither app has been started.
  *Update 2026-10-30 (Native07, Root gate 07):* the `rehearsal-app` was built from the Native07 working tree (a dirty tree on HEAD
  `5522075`, not a commit-only state) and started alone on 127.0.0.1:3007 against the sealed `teka_e2e_editorial_rehearsal`; it stays
  running for Root's browser review. The canonical `app` (3006) has still never been started.
  *Update 2026-10-30 (Native08, Root gate Native08):* the two sentences above about « no canonical_local service » now apply to the
  two-file model only. `compose.phase3e.canonical.yaml` is a THIRD override (on top of `compose.yaml` + `compose.phase3e.yaml`, never
  included implicitly) for the `app` profile only: TEKA_ENV `local`, APP_ORIGIN `http://localhost:3006`, `DATABASE_URL` the runtime
  role `teka_app` on `db:5432/teka_dev`, `MAIL_PROVIDER` mailpit, `TEKA_EDITORIAL_FEATURE` canonical_local and
  `TEKA_EDITORIAL_CANONICAL_CONFIRM` local-canonical-teka_dev; no admin / migrator credential, Resend key or Reply-To; the same
  `runtime` image target and hardening (read-only root, tmpfs /tmp, all capabilities dropped, no-new-privileges), loopback
  127.0.0.1:3006 and restart `unless-stopped` of compose.yaml; `depends_on` replaced (`!override`) by the already-running db and
  Mailpit only, so the app never runs the one-shot migrate service (whose `db:bootstrap` re-asserts the role passwords). The
  resolved three-file model was audited in memory: 37 / 37 static checks PASS (target, role, database, mail, guards, hardening, port,
  cookie host isolation, the default two-file app still OFF with its migrate dependency, the rehearsal app and every other service
  identical between the two- and three-file models, no profile ⇒ no app). The exact command is in
  [`OPERATOR_COMMANDS.md`](OPERATOR_COMMANDS.md). **Authored only: the canonical app has NOT been built, started or recreated;
  activation is a separate Root gate after Root's exact source / config review.**
  *Update 2026-10-30 (Native09, Root gate Native09):* that activation gate came after Root's review: the canonical `app` was built
  (`--profile app build app`, three files) and started (`up -d --no-build --no-deps app`) ONCE. Actual runtime: image `9bc2343f…`
  (from the dirty tree on `5522075` with the unstaged B / C / D and the Native09 notice correction; not a commit-only image),
  container `6343cf1b…`, running and healthy, 127.0.0.1:3006 → 3000 only, read-only root, tmpfs `/tmp` only, cap_drop ALL, no
  cap_add, no-new-privileges, not privileged, no bind / volume mounts, user `node`, restart `unless-stopped`, compose files exactly
  the three. The rehearsal app (image `0bd0e742…`, 127.0.0.1:3007) and db / Mailpit were not recreated. The resolved model was
  re-audited (37 / 37). Anonymous GETs only: sign-in 200, public and legal pages with the canonical notice, `/pedagogie`, `/app` and
  `/admin` 303 to sign-in, the editorial and `me` API 401, no cookie set; `teka_dev` stayed EMPTY (fingerprint unchanged). No
  database connection was observed for those anonymous requests, so the app's `teka_app` path to `teka_dev` is first exercised by the
  owner's own sign-up (Root's earlier actual `teka_app` probes: 42501 on the restricted column).

## 7. What was not done, and why

**NOT EXECUTED IN THIS AUTHORING GATE (still REQUIRED in Phase 3E, after Root's exact SQL review and runtime gate):** any execution
of migration 0022 (compile, apply, integration test); the real-PostgreSQL / RLS / auth / MFA / provisioning / race suites; the
default, fixture and rehearsal browser suites; the production build; dependency audits; privacy gates; the pedagogy baseline on the
final source; the labelled rehearsal database and app 3007; Root's independent database review and four-width browser review; the
**EMPTY canonical preparation** of `teka_dev` (fresh, sealed canonical_local, no account / content / staff / outbox / approval); the
reviewed implementation commit, push and exact-head CI; the final 20-section report and living documents, and the final-head CI.
*Update 2026-10-30 (Native08):* every item of that list up to and including the EMPTY canonical preparation and the local full
integration run has since been executed ([`TESTING.md`](TESTING.md) §1c–§1e). Still required: Root's review of Native08, the reviewed
activation of the EMPTY canonical app, the reviewed implementation commit / push / exact-head CI, the final report and final-head CI.
*Update 2026-10-30 (Native09):* Root's Native08 review and the activation of the EMPTY canonical app are done. Still required: Root's
review of Native09 (source and its own anonymous four-width browser review of localhost:3006), the reviewed implementation commit /
push / exact-head CI, then the final report, living documents, docs commit / push and final-head CI.
*Update 2026-10-31 (Native10):* Root's Native09 review, the implementation commit / push (`2e54e73…`) and its exact-head CI (run
41173792144, SUCCESS) are done; the final report is drafted. Still required: Root's review of the documentation draft, the reviewed docs
commit / push and its own final-head CI (Root, out of band).

**PENDING HUMAN PARTICIPATION (not an agent task):** the owner's own account, MFA enrolment and editorial grant (R96); any genuine
QA declaration or acceptance.

**OUT OF PHASE 3E (owner instruction):** genuine September or any monthly lesson content; Phase 4; production, VPS / OVH, Cloudflare,
Traefik, DNS, TLS, legacy data; real Resend sends, keys, webhooks or provider wiring (the unwired Resend factory / transport, 12 files,
stays byte-exact); the Superadmin dashboard; Flutter; private offline PWA.

## 8. Known SQL shape gap (R93)

Root's read-only review characterised a lower-level shape control (`goals = []`) that the SQL lesson helper answers `[]` while the
HTTP Zod contract refuses it. This is NOT an HTTP bypass and NOT an arbitrary-JSON equivalence claim. The only application path that
writes lessons (the import route) applies the full strict Zod contract before SQL, and 0022 adds no new canonical write path. A broad
SQL schema / Unicode validator was deliberately not written without Root's review.
