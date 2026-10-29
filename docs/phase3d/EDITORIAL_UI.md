# Phase 3D.3 — French editorial UI and parents' historical illustrations (as built)

Status: **D3 source STAGED, not committed or pushed. Root's local D3 gate is PASS WITH BLOCKERS,
with all 12 findings closed. Root's independent checks of the corrected runtime `8c4dde24…` passed
(§15–§16). The curated D3 evidence is copied, and exactly Root's 104 allowlisted paths are staged
(§16). Root's actual-index review, the source commit and its actual CI, the 18-section report, its
docs commit and the final-head CI are pending.** Not a Phase 3D pass, not owner acceptance, not a
production approval. Fictional content only; no real monthly lesson exists. Current facts only
here; dated results and failed receipts are in §9–§16.

## 1. Scope and boundaries

- French pages under `/pedagogie` for the two editorial roles (pedagogical administration and the
  person responsible for the content), on the D2 backend (strict API, authoritative SQL functions
  of 0017–0019). No new SQL, schema, migration or dependency. Migrations 0000–0019, their
  snapshots and the 20-entry journal are frozen.
- The area is CLOSED by default. It opens only in the explicit editorial fixture mode
  (`TEKA_EDITORIAL_FEATURE=fixture` with `TEKA_ENV` test / ci AND a strictly disposable
  `teka_test_*` / `teka_e2e_*` database), for an MFA staff session whose editorial role SQL
  validates. `STAFF_FUNCTIONS_AVAILABLE` stays false and `/admin` stays closed for everyone.
  The canonical D app, `teka_dev` and the A / B / C stacks are untouched.
- Everything shown or recorded is FICTIONAL (`[FICTIF]`, `fixture_authorization`). A decision
  recorded here is never the real acceptance of a month.

## 2. Authorisation of every page

1. The proxy (`src/proxy.ts`): `/pedagogie` uses `decideEditorialPage` (`src/server/authz/policy.ts`).
   Mode `disabled` = exactly the Phase 3B staff-area decision (closed). Mode `fixture` = an MFA
   staff identity with `pedagogical_admin` or `editorial_owner` passes this fast check; everyone
   else keeps the 3B refusal (parents, caregivers, Superadmin: 403; anonymous: sign-in).
2. Every page repeats it on the server (`src/server/pages/editorial.ts`): the mode (a configuration
   error closes the area), the identity, then in the page's own request transaction SQL
   re-validates the actor, `teka_is_disposable_database()` and `teka_editorial_roles()` on its
   fresh clock. Only then are editorial rows read. A closed page renders no editorial data.
3. Route identifiers are the framework's decoded values, validated INSIDE the authorised load (no
   second `decodeURIComponent`: a literal `%` was a 500, Root finding D3-DOUBLE-DECODE-ROUTE-PARAM).
   Unknown or malformed identifiers give an honest « introuvable » view to editorial staff and the
   closed state to everyone else. The legacy `/pedagogie/paquet/2026-09` stays closed by default.
4. Mutations use `/api/v1/editorial/*`, whose SQL functions re-derive actor, capability, proof and
   state on their own. Every `/pedagogie` form also names the adult its page was rendered for
   (`X-Teka-Editorial-Actor`, §5): the route refuses a request whose validated actor differs
   (`409 editorial_actor_mismatch`, malformed value `400`) inside the request transaction, after the
   role check and BEFORE the action, its idempotency record or any write. The header can only
   refuse; it never selects an actor, a role or a scope. Without it (direct API callers) nothing
   changes.

## 3. Pages

| Path | Content |
|---|---|
| `/pedagogie` | Every month of the sealed projection with its eligible slots, the package and its latest revision (state, decision, availability). One month at a time: creation is offered only for the first month without a package when the previous one is accepted (SQL decides). |
| `/pedagogie/paquet/{id}` | Package facts, revision history (newest first, with availability vs publication history), the JSON import with its pre-import warning. |
| `/pedagogie/revision/{id}` | Workflow and its history; coverage computed by the server; lessons by date; gates (computed technical vs attributed human declarations with evidence hash and reference); findings across the revision lineage with resolutions; illustrations with alt text, provenance, licence, format, dimensions and hashes; the presentation and the decision; visibility; publication, safety withdrawal and restore with their history. |
| `/pedagogie/revision/{id}/lecon/{level}/{date}` | The complete read-only lesson: guide, every activity guide, competency traceability with French objectives, slot plan, success indicators, embedded revision, observation, safety, illustrations (all of them, §6) and their provenance. A4 print. |

Shell: an ochre editorial band distinct from the family app and the future Superadmin, the
current role(s) and the account / security link, never the staff e-mail address or an account
id. One `main`, one `h1` (focused after a route change), the skip link, labelled forms, French
statuses and errors, wrapped long hashes. Neutral wording for the person responsible for the
content (no assumed gender).

## 4. Owner's words and decisions

- The decision is the explicit choice (accepted / partial with chosen lessons / refused) and the
  visibility (family app or hidden); nothing is inferred from the text, no phrase or hash copying
  is imposed. The text is sent and stored EXACTLY as typed (spaces and line breaks) and shown
  verbatim in the decision record. In fictional content the frozen SQL (0018 fixture-label
  guards) requires the `[FICTIF] ` label at the start: it is prefilled, visible and editable, and
  the form explains it in plain French as the mark of test content (Root finding
  D3-FIXTURE-PRODUCT-COPY: no database mechanics and no English « fixture » term in the product
  copy). Nothing is silently prepended or trimmed.
- The decision record labels the visibility chosen WITH the decision « Visibilité initiale »: it
  is immutable and stays as recorded (for example « masquée ») after a later, separate
  « Rendue visible » event. Current availability is shown by the publication counts (§7), not by
  that label (Root finding 12). The decision form's « Visibilité pour les familles » and the
  pending frozen-request preview keep their labels.
- A decision is bound by SQL to the presentation shown to that adult in that session and to the
  exact manifest and review evidence. A review element recorded after the presentation makes it
  stale: the page says so, and SQL refuses (`presentation_stale`).

## 5. Mutation reliability (`src/components/editorial/action.ts`)

- Every action freezes its Idempotency-Key, path and exact body on the first send (memory only).
  While the outcome is unknown (network failure, 5xx, unreadable or wrong-shaped answer) the form
  stays locked; the only offers are « Renvoyer exactement la même demande » (same key and body, no
  new identity confirmation) and « Afficher l’état actuel ».
- Root finding D3-UNKNOWN-THEN-AUTH-REFUSAL: a refusal of a REPLAY after an unknown outcome proves
  only that the replay was refused (the server checks access before it can answer the stored
  result). The outcome stays UNRESOLVED: the exact request is kept while the page lives, nothing
  new is sent, no new proof, and the copy never says the first send was not recorded. After an
  access loss it explains how to check after a new sign-in. A first-attempt refusal stays an
  ordinary refusal. Accepted learning / MFA semantics are unchanged.
- Root finding D3-RETRY-PAST-IDEMPOTENCY-RETENTION: the server keeps a key's stored result for
  24 h (`IDEMPOTENCY_TTL_MS`); after that the same key could perform a NEW operation. The page
  therefore re-sends a frozen request only within `EDITORIAL_RETRY_WINDOW_MS` = 12 h of its FIRST
  send (the longer of wall-clock and monotonic elapsed time; a clock that went back or a
  non-finite reading closes it; replays and refusals never extend it). At or past it nothing is
  sent: the request stays frozen and unresolved, no new key or proof, and the French copy sends
  the human to the current state and history. The server TTL is unchanged. Not exactly-once.
- Root finding D3-REPLAY-AFTER-ACCOUNT-SWITCH: an idempotency record is scoped to its ACTOR
  (`services/idempotency.ts`), so A's exact request replayed while another tab has signed in as B
  would be a NEW operation of B. The page receives its SQL-validated actor id (memory only, from
  `EditorialShell`, never rendered: the header shows the role only), every request freezes it with
  its key and body, and every send (first or replay) names it; the route refuses a mismatch before
  anything is written (§2.4). After an unknown outcome that refusal leaves the request unresolved
  and locked; the original account signed in again (a new session) gets the stored result within
  the window. The French assurance is qualified: no second recording only for the account that
  sent it first. The idempotency scope, TTL, SQL, auth and MFA are unchanged.
- Root finding D3-STEPUP-FLOW-LOCK-AND-LIFETIME: identity confirmation + editorial request run as
  ONE guarded attempt: a synchronous in-flight guard, the body frozen before the confirmation, the
  whole form locked with a visible progress state. A confirmation answer arriving after the page
  was hidden (pagehide / back-forward cache) or the form unmounted is ignored BEFORE any editorial
  request (the accepted MFA lifetime pattern); a request already sent is never « cancelled ».
  Password and code are cleared as soon as they are read and on hide / unmount.
- Root finding D3-IMPORT-FILE-READ-RACE: each file selection has its own generation; a stale,
  unmounted or post-send read is ignored; the import waits for the current read; a read failure
  shows a French « choose again » state; the size hint is « moins de 4 Mio » (bound ≈ 4 MiB − 1 KiB).

## 6. Illustrations (parents and editorial)

- Each lesson carries the descriptors bound to ITS OWN package revision
  (`lessonIllustrations`, `src/server/services/learning.ts`): current, pinned session and pinned
  catch-up source each show their own historical alt text; the same bytes may carry a corrected
  descriptor in a later revision. No lookup by media hash alone.
- Root finding D3-DROPPED-ILLUSTRATION-REFERENCES: the accepted contract allows several different
  images at one place. Every reference is rendered (`LessonFigures`): one image = the accepted plain
  figure; several = a manual gallery (one whole scene at a time, « Illustration précédente /
  suivante », a polite position status; buttons never disabled so focus is never lost). All of
  them are in the HTML and in the A4 print. Task first, uncropped, no creator caption on family
  screens; provenance and licence are shown in the editorial preview.
- Images come from the private, no-store endpoints only (child-scoped for families, editorial
  roles for the preview); no image optimisation, cache or public copy.

## 7. Publication counts

Root finding D3-EFFECTIVE-PUBLICATION-COUNT: three different numbers (`src/server/editorial/views.ts`).
`published_lesson` holds ONE current pointer per (year, level, date): a safety withdrawal and a
newer unaccepted revision leave it, but a LATER accepted publication of the same date REPLACES it
(0018 `teka_editorial_publish`, `ON CONFLICT UPDATE`). So:

- **raw pointers** (`publicationPointers`, the lesson row's `pointer`): what a safety withdrawal
  acts on (0019); neither history nor availability, never shown as either;
- **history** (`everPublished`, the lesson row's `published`): distinct lessons of the revision
  named by an append-only `published` event of `editorial_publication_event`;
- **availability** (`availableNow`): pointers `teka_lesson_revision_is_publishable` accepts now.

Example (real PG test): r1 published 44, then r2 accepted as a subset of 1 lesson: r1 = 43 raw
pointers, 44 ever published, 0 available; r2 = 1 / 1 / 1. The French text never presents a
withdrawn or superseded lesson as available, nor a raw pointer count as history.

## 8. Tests

- Unit (`tests/unit/editorial-ui.test.ts`): page decision per role and mode; configuration error
  closes; import file contract; offers per role / state; verbatim words; the action core over a
  real local HTTP server (unknown → same key / body; unknown then 401 / 403 / business refusal →
  unresolved, then the stored success resolves with the same key; first-attempt refusals stay
  definitive; the frozen request keeps its ORIGINAL adult when the page is re-rendered for
  another one, every send names it in the header only, a mismatch after an unknown outcome stays
  unresolved, A's stored answer resolves it); the bounded retry window with controlled wall /
  monotonic clocks (exact key / body before the deadline, ZERO further delivery at / past it,
  replays and refusals never extend it, an untrusted clock closes it); size hint; the guide
  renderer keeps every image of a place with its own alt text (single / zero image controls
  unchanged).
- Real PostgreSQL (`tests/integration/editorial-ui.test.ts`): page access and proxy per role and
  mode; read views; same bytes with a new descriptor (current vs pinned vs pinned catch-up, other
  household 404); raw pointers vs history vs availability (44 → withdraw 1 → 44 / 44 / 43 →
  withdraw all → 44 / 44 / 0 → restore → 44 / 44 / 44 → newer unaccepted revision → old pointers
  kept, 0 available; a later accepted subset of 1: r1 43 / 44 / 0, r2 1 / 1 / 1); two different
  images at one place travel complete to every reader; the expected-actor route guard through the
  REAL handler: A's ordinary finding committed with its answer lost, the exact replay with B's
  session refused 409 with nothing written (one finding, one idempotency record of A, no replay
  header, no stored data), A in a NEW real MFA session gets A's stored answer, B's own request is
  created; malformed values 400; a parent naming a staff id stays 403, no session 401; without
  the header the accepted actor-scoped idempotency is unchanged.
- Browser, SEPARATE editorial invocation (`npm run test:e2e:editorial`,
  `playwright.editorial.config.ts`, port 3101, its own disposable database, reports
  `test-results/e2e-editorial-results.json`, `editorial-a11y-results.json`,
  `editorial-family-a11y-results.json`, privacy-gate `summary-editorial.json`): the whole fictional
  lifecycle with real MFA and real TOTP time (`tests/e2e-editorial/editorial.spec.ts`). The default
  invocation (feature OFF) keeps its closed `/pedagogie` regressions, plus the malformed `%25` case.
  CI runs both invocations on one build; the artifact name is unchanged. The editorial lifecycle
  includes the account switch with an ordinary finding (A's answer lost after commit; another tab
  signs out and signs in as B; the old page's exact replay is refused, unresolved, still one
  finding; B's own finding is created from B's page; A signs in again and the same key gets A's
  stored answer; no identity confirmation, the id never displayed nor in a URL).
- Privacy gate static rule (`scripts/e2e/privacy-gate.ts`, Root finding
  D3-EDITORIAL-PRIVATE-SOURCE-LITERALS): the private editorial names
  (`tests/e2e-editorial/support/private.ts`) are refused in any live spec source like the learning
  ones; controls: the real editorial spec (which imports them) is accepted, and the same source
  with any one name written beside a live assertion (in memory only) is refused. Booleans and
  counts only.

## 8a. A4 print

As many A4 pages as the content needs; nothing is hidden or truncated. Fictional content prints on
the named page `ed-fictif`, whose margin boxes stamp every page (top: FICTIF notice; bottom: the
local-test notice and « page / pages »), plus the first-page stamp. Root finding
D3-PRINT-CONTINUATION-READABILITY: Chromium fragments CSS grid rows unreliably when an unbreakable
item moves to the next page (Native run2 PDF: text over a heading on page 5, a heading alone at a
page bottom, an empty card top). In print the editorial preview's vertical stacks are block flow
with the same spacing, cards stay whole when they fit on a page (taller ones still split), and
fills are transparent so nothing can paint over the margin stamps. Scoped to the editorial area:
family print views are unchanged. The final PDF is reviewed page by page (§11), not by a page count.

## 8b. Review database helper (authored, NOT executed)

`tests/fixtures/editorial/review-db.ts` prepares, for Root's later and separately gated local
review runtime only, the strictly disposable `teka_e2e_editorial_review` (never `teka_dev`):
`prepare` (create if absent, reviewed migrations, accepted curriculum, fixed learning date; NO
lesson, package, decision, account or grant), `migrate`, `counts` (read-only), `grant <fictional
.test e-mail> <pedagogical_admin|editorial_owner>` (a labelled fixture-only grant to an existing,
verified fictional adult of that database: never real staff provisioning, never Superadmin), and
`drop`. Counts and states only. The accepted learning helper and the ordinary E2E database-name
rules are unchanged.

## 9. History (dated)

- **ui-source-01 (2026-10-28):** the first D3 source (pages, shell, forms, parent descriptors, unit
  and real-PG suites, the separate Playwright config and runner flag). It ended on a native Max
  session limit before the browser spec, CI wiring, docs and handoff. Root's partial diagnostics
  on that source: type 0, **lint 1** (the new config was outside the typed project), unit 605,
  build 0, bundle 0, target PG 8 / 8, full PG 635 / 635. Root's review notes revision 7 then
  listed the six findings corrected in §5–§7 and §2.3. Not a D3 gate.

## 10. Task phase3d-batch3-resume-correct-02 (2026-10-28): Claude's actual self-tests

Final source: standard 457 `fb6b593c…`, extended 458 (+ `playwright.editorial.config.ts`
`2c0124e0…`) `adc5c1da…`. Protected 591 and frozen 0000–0019 SQL / snapshots and the 20-entry
journal exact; index empty; nothing staged, committed or pushed.

| Check | Result |
|---|---|
| Typecheck / lint | 0 / 0 |
| Unit | 613 / 613, 27 files |
| Real PG `editorial-ui` (targeted) | 11 / 11 |
| Full real-PG integration | 638 / 638, 35 files, 0 skipped; 8201 registered values, 0 artifact hits |
| Integration privacy gate | ok: default 24 / 24, github 25 / 25 |
| Build / client mail-bundle scan | 0 / 0 hits (one build for both browser invocations) |
| Default E2E (feature OFF, every old spec incl. visual) | 80 / 80, 0 skipped / unexpected / flaky; 2105 registered, 0 hits; privacy gate 47 / 47 |
| Editorial E2E (separate fixture-mode server and database) | 2 / 2, 0 skipped / unexpected / flaky; 978 registered, 0 hits; privacy gate 47 / 47 |
| A11y rows | old 248 + editorial 24 + family 8 (no media): 0 axe / overflow / unnamed / small target |
| A4 print of an illustrated lesson | 7 pages, FICTIF stamp on every page, all 4 images printed |
| Dependency audit | 4 moderate, 0 high / critical (`--omit=dev` and full); default threshold exit 1, `--audit-level=high` exit 0: not dev-only, production findings not zero (R28) |

Failed receipts kept: a read-only `node_modules` mount broke vitest's config loader (runner; rerun
with the reviewed mount); a typed-lint error in the new spec (fixed); an ambiguous locator in the
spec (fixed); and a **real UI defect found by the browser audit**: 93 px of horizontal overflow at
360 px on the decided revision page (a long `nowrap` tag), corrected in CSS.

Known limits: an A4 section heading can land at a page bottom (Chromium treats
`break-after: avoid` as advisory); the fictional lessons carry the accepted, hash-bound 3C
`FIXTURE_NOTICE` text « non approuvée par la propriétaire du contenu » (content constant, not
changed); the CI duration with the editorial step is not measured yet.

Pending: Root's independent source review, the separately gated local runtime (fixture 3005 /
review database, canonical app refresh), Root's browser / four-width / A4 / catalog / full QA, the
curated proofs, the reviewed commit and push, the actual source CI, then the 18-section report,
the documentation commit and the actual final-head CI. **Not a Phase 3D pass; not
owner-accepted.**

Superseded by §11: Root then found the task-02 source incomplete (review notes revisions 8–11:
retry past the 24 h retention, raw pointers called history, the print overlap and stamps, the
editorial private literals, product copy, and the account-switch replay). Root's original
client-protocol QA on the task-02 source FAILED its overnight case (1 of 3; Root's private
receipt `codex-editorial-outcome-d3-native02-outcome-pre-fix.json`, immutable).

## 11. Tasks phase3d-d3-followup-review-03 and phase3d-d3-resume-actor-04 (2026-10-28)

Task 03 (revision 10) was paused by Root with a graceful SIGINT before any self-test, to add
finding 11 (deliberate supervision, not a quota or auth failure). Task 04 continued its partial
edits (12 h window, event history) without a reset, completed them and corrected all eleven
findings of revision 11 (§2.4, §4, §5, §7, §8, §8a, §8b).

Tested source: standard 459 `75c2a7d3…`, extended 460 (+ unchanged `playwright.editorial.config.ts`
`2c0124e0…`) `058b18f5…`, all 1089 repository inputs `774bd8bb…`. Protected 591, frozen 0000–0019
SQL / snapshots and the 20-entry journal exact; no new SQL, schema or dependency; index empty.

| Check | Result |
|---|---|
| Typecheck / lint | 0 / 0 |
| Unit | 620 / 620, 27 files |
| Real PG `editorial-ui` (targeted) | 14 / 14 |
| Full real-PG integration | 641 / 641, 35 files, 417.7 s; 8481 registered values, 0 artifact hits |
| Integration privacy gate | ok: default 24 / 24, github 25 / 25 |
| Editorial E2E, preliminary (own build) | 2 / 2, 0 skipped / unexpected / flaky; 1004 registered, 0 hits; privacy gate 48 / 48; a11y 24 + 8 rows, 0 axe / overflow / unnamed / small target |
| A4 print (preliminary run's PDF, every page inspected) | 8 pages; FICTIF stamp visible at the top and bottom of all 8; no overlap (page 5: Activity 2 whole, « Ce que fait l’enfant » then « Compétences servies »); the section heading stays with Activity 1; no empty card fragment; all 4 images; full text |
| Final build + DEFAULT E2E + editorial E2E (one build) | FINAL_BROWSER_PENDING |
| Dependency audit | 4 moderate, 0 high / critical (`--omit=dev` and full); default threshold exit 1, `--audit-level=high` exit 0: not dev-only, production findings not zero (R28) |

Failed receipts kept: `lint-1` exit 1 (task 03's controlled-clock harness had an async function
without `await`; fixed); `edui-a04-1` exit 1, 13 / 14 (the new strict-header test listed a value
with a leading space as malformed, but an HTTP field value has no surrounding whitespace — the
`Headers` API strips it — so the route correctly accepted it; the test now lists a genuinely
malformed value; rerun 14 / 14).

Limits: the PDF pages were inspected through Claude's own PDF renderer; running Poppler or PDFium
directly required an approval this session could not grant, so Root's independent renders remain
the cross-check. Print fragmentation depends on Chromium (cards that fit stay whole, so a page can
end with white space). Root's original private client-protocol QA is not re-run by Claude.

Root's review correction (recorded as Root stated it): the earlier claim that the FICTIF margin
labels were missing was Root's own review mistake (quantitative ink on every page proved them
visible; withdrawn, REV12). The spacing overlap was real and is the defect fixed above. Root
independently rendered all 8 fresh pages on 2026-10-28 21:11 UTC (render set `86da58cf…`) and
passed them (4 images, gaps 15.75–16.5 pt); those raw PDF / PNG files are now lost (§12).

**Interruption (dated).** Task 04's final combined browser run (one build, default + editorial)
never finished: at 21:18 UTC on 2026-10-28 the Docker VM stopped after a log write hit "no space
left". Task 05 tried a bounded official Docker start (a no-op, the backend was already running)
and a restart (exit 255); the engine stayed down until after 03:57 UTC on 2026-10-29 and task 05
claimed no self-test. The cause of the later recovery is not known to Claude and is not claimed.

## 12. Task phase3d-d3-resume-06 (2026-10-29): fresh self-tests after the interruption

**Evidence availability.** `/private/tmp/teka-phase3d-audit` and the earlier phase audit folders
no longer exist: every private raw log, Root QA receipt, PDF and PNG of tasks 01–05 (and the
`/private/tmp/…` receipt paths cited in older rows of the living documents) is unavailable. Their
results stay dated observations in these documents, not available proof, and were not recreated.
The committed D1 / D2 evidence (31 files) is byte-identical to `bf3fc83a…`. The lost 591-path
baseline map is not available; the category check below is a different, fresh check.

**Source (no change in this task).** Root's capture `source-resume06.json` (04:07 UTC) and
Claude's own capture agree exactly: standard 459 `75c2a7d3…`, extended 460 `058b18f5…`
(+ `playwright.editorial.config.ts` `2c0124e0…`), all 1089 inputs `5286558a…`, per-file maps
equal. HEAD `bf3fc83a…`, index empty; the 41 migration files (0000–0019 SQL, snapshots, the
20-entry journal) equal HEAD; the 239 accepted pedagogy / design / prototype / media / tools files
equal the accepted 3C commit `de339f71…`. No source, SQL, schema, migration or dependency changed;
only documentation was edited afterwards.

**How it ran.** One private exact copy of the 1089 inputs (no `.env*` except `.env.example`),
one-off containers of the D tools image `67067fca…`, the D `node_modules` volume READ-ONLY (its
installed tree equals the lockfile: 0 missing, 0 different, 0 extra; 149 optional platform
packages absent) with a tmpfs only for Vite's config temp folder; `--network none` for the offline
checks, the D network for the database / browser checks (disposable `teka_test_*` / `teka_e2e_*`
databases only, each dropped by its harness), registry metadata only for the audits. The copy's
1089 inputs were re-hashed after the build and after all runs: unchanged. Host free space stayed
≥ 19.27 GiB (checked ≥ 3 GiB before each run, sampled every 10 s).

| Check | Result |
|---|---|
| Typecheck / lint | 0 / 0 |
| Unit | 620 / 620, 27 files |
| Full real-PG integration | **run 1 FAILED** (below); **run 2 641 / 641, 35 files, 0 skipped**, 396.6 s; 8481 registered values, 0 artifact hits (`editorial-ui` 14 / 14) |
| Integration privacy gate | ok: default 24 / 24, github 25 / 25 |
| Build / client mail-bundle scan | 0 / ok (41 client files, 0 marker hits, 0 server files with the Resend SDK) |
| Default E2E (feature OFF, all 10 old specs incl. visual), same build | 80 / 80, 0 skipped / unexpected / flaky, 14.3 min; privacy gate PASS 48 / 48; 2104 registered, 0 hits |
| Editorial E2E (separate fixture-mode server on 3101, own database), same build | 2 / 2, 0 skipped / unexpected / flaky, 4.5 min; privacy gate PASS 48 / 48; 1025 registered, 0 hits |
| A11y rows | old 248 (account 64, children 40, invitations 60, learning 32, MFA live 12, visual 40) + editorial 24 + family 8 (no media): 0 axe / overflow / unnamed / small target / missing alt / structure, at 360, 390, 768 and 1440 |
| A4 print (fresh PDF of this run) | 8 pages, each read through Claude's PDF reader: FICTIF top notice and bottom local-test notice with « n / 8 » on all 8; no overlap; « Les 4 activités, guide complet » stays with Activity 1; all 4 images (lesson gallery page 3, Activity 2 page 5); full text and provenance (page 8). Page 4 ends with white space (Activity 2 does not fit; the known Chromium limit) |
| Dependency audit | 4 moderate, 0 high / critical in `--omit=dev` and full; default threshold exit 1 / 1, `--audit-level=high` exit 0 / 0: not dev-only, production findings not zero (R28) |

**Failed receipt kept (full PG run 1, exit 1: 639 passed, 2 skipped, 1 file failed).** The
`curriculum.test.ts` block "test-only write hooks are refused on the canonical database"
needs `TEKA_DB_NAME` to name the stack's canonical database (`teka_dev` / `teka_ci`), which it opens
as the migrator (read and rolled-back refusals). Claude had deliberately set no `TEKA_DB_NAME`, so
the canonical D `teka_dev` could not be opened; its `beforeAll` failed and its 2 tests were
skipped. Not a product defect; no test was changed. Run 2 used a CI-shaped stand-in instead of
`teka_dev`: Claude created `teka_ci` on the D cluster with the CI steps (bootstrap, migrate twice:
20 then 0, curriculum twice: imported then unchanged, 0 lessons), ran the whole suite with
`TEKA_DB_NAME=teka_ci`, then dropped it (database list after: `postgres`, `teka_dev` only). How
earlier full-PG runs satisfied this block is not re-derived here. Every test database creation also
re-asserts the four role attributes and the two role passwords from the same D env values (the
accepted harness behaviour; no value changed or printed).

**Not touched.** Canonical D `teka_dev` (never connected by these task-06 self-tests; Root
separately connected read-only for its catalog / fingerprints and ran rolled-back no-write negative
checks, and every D hash stayed exact D2) and the D app; A / B / C and the stopped
C fixture app (same states before and after); env files and credentials (read by name only to
build the run's connection, never printed or changed); no image build, no 3005 fixture app, no
review database (`tests/fixtures/editorial/review-db.ts` stays authored only, never executed); no
Docker prune or deletion; nothing staged, committed or pushed. No Resend, production or external
request (npm audit metadata only).

**Private evidence (persistent, outside the repository).** Root's audit folder
`…/teka-phase3d-audit-20261029/`: `native06-results/` (capture, per-run results, summaries,
`native06-result.json`), `native06-logs/` (every run log, failed run included), `native06-scripts/`,
and the private copy `native06-src/` with its `test-results/` and `docs/phase3b/evidence/local/`
(the fresh PDF and the safe screenshots). Root's own scripts and copies were not edited.

Pending, unchanged: Root's independent source gate and QA, the separately gated local runtime
(review database, fixture 3005, canonical app refresh), Root's four-width / A4 / catalog /
preservation review, curated new Root proofs, the reviewed commit and push and the actual source
CI, then the 18-section report, the documentation commit and the actual final-head CI. **Not a
Phase 3D pass; not owner-accepted.**

## 13. Task phase3d-d3-local-runtime-07 (2026-10-29): local review runtime

**Gates.** Root's `root-d3-source-gate-01.json` (internal source gate: the task-06 self-tests
reviewed, Root's own fresh full PG 641, unit 620, privacy 24 + 25, client 6 / actor 2 original
cases, pedagogy and audit, plus Root's inspection of the 80 + 2 browser runs, 280 a11y rows and
all 8 fresh A4 pages) and `root-d3-local-runtime-gate-07.json` (LOCAL runtime only). Neither is
a Phase 3D pass, owner acceptance or a production approval. These are Root's results, recorded
here; the rest of this section is Claude's actual runtime work.

**Source and build.** The repository's 1089 inputs equal Root's capture `source-pre-runtime07.json`
per file (standard 459 `75c2a7d3…`, extended 460 `058b18f5…`, map `48b8db71…`), as does Root's
snapshot; HEAD `bf3fc83a…`, index empty; the 41 migration files (0000–0019 SQL, snapshots,
journal 20) equal HEAD; the reviewed helper `review-db.ts` is `c8c14624…`. A byte-identical
private copy (no `.env*` except `.env.example`, no `.next` / `test-results` / `node_modules`)
was built with the pinned Dockerfile, target `runtime` (74 s; npm registry for the pinned
lockfile only): image `sha256:dee89aa7…2d8c`, user `node`, labels carrying the two source hashes
and HEAD; no `.env*`, docs, tests or review helper inside. The same image id is tagged
`teka-edu-phase3d-app:latest` and `teka-edu-phase3d-fixture-app:latest`; the previous D app image
`45a6660d…` stays referenced as `teka-edu-phase3d-app:d2-preserved` (nothing deleted or pruned).

**Runtime.** `docker compose -p teka-edu-phase3d … up -d --no-deps --no-build --pull never` for
`app`, then for `fixture-app` (profile `fixture`); db, mailpit and migrate were not run or
recreated. Both healthy on the reviewed image:

| | Canonical D app | Fixture review app |
|---|---|---|
| Address | `localhost:3004` | `127.0.0.1:3005` (other cookie host) |
| `TEKA_ENV` / editorial feature | `local` / absent (closed) | `test` / `fixture` |
| Database (runtime role) | `teka_dev` (`teka_app`) | `teka_e2e_editorial_review` (`teka_app`) |
| Hardening | read-only root, tmpfs `/tmp`, `cap_drop: ALL`, no-new-privileges, user `node`, loopback port; no admin / migrator / Resend variable | same |

Then the stopped C fixture app was restarted with `docker start` only: same container
`44849c4f…`, image, env hash, labels and port binding (127.0.0.1:3003); healthy.

**Review database (`teka_e2e_editorial_review`).** Absent before (D cluster: `teka_dev` only).
`npx tsx tests/fixtures/editorial/review-db.ts prepare 2026-09-03` in the D tools image (private
copy, read-only `node_modules`, secrets passed by name only): created, 20 / 20 migrations, curriculum
imported, clock 2026-09-03. A separate read-only check: disposable, 59 tables, the 20 migration
hashes equal the canonical D journal, the projection equals committed D2 (1 sealed revision,
hashes verify), curriculum 446 / 426 / 2110 / 305 / 18, and 0 rows in all 21 required editorial /
user / staff / outbox tables and in households, children, enrolments, sessions, observations,
auth sessions / accounts, idempotency and audit tables. No account, grant or content was created.

**Private fictional import files (for Root's manual file-chooser review; NOT imported).**
`root-ui-import-fictif-sept-r1.json` (`97466664…`) and `root-ui-import-fictif-sept-r2.json`
(`4e4e151f…`), outside the repository. Each holds 44 lessons (22 PS + 22 GS) built by the reviewed
`syntheticLesson` from the sealed September slots / tags of the review database (read in a
read-only transaction through `disposableFixtureClient`; the E2E-only `fixtureQuery` is not used)
and the two accepted Phase 2 images (`fixtureAsset`, `secondFixtureAsset`) placed exactly as in
`tests/e2e-editorial/support/package.ts`: both at lesson level and at activity 2 of PS 2026-09-02
and 2026-09-03 (8 references, 2 assets). R2 differs from R1 only by the « (r2) » title variant and
image A's corrected alt text (same bytes). Both pass `parseImportFile`; every lesson is
`fictional_fixture` with the fixture notice and a « [FICTIF] » title.

**Checks.** Anonymous GET, no cookie: `/connexion` 200 on both apps; `/pedagogie`,
`/pedagogie/paquet/x` and `/admin` 303 to `/connexion?etat=connexion-requise` on each app's own
host; `GET /api/v1/editorial/packages` 401. No registration or other write on the canonical app.
Preservation (read-only): D canonical 59 tables, 5641 rows, 20 migrations, every table hash, the
projection and the env hash / mode equal committed D2; only the D app's container id and image
changed (db and mailpit identical). A / B / C and C fixture table data equal Root's fresh
`recovered-stacks-01.json`; A / B / C containers identical. **Failed receipt kept:** Claude's
first post-runtime check FAILED because it allowed only `status` to change for the C fixture,
while Docker's live published-ports view (empty while a container is stopped) also changed; the
re-run classifies that delta exactly (status exited → running; the live ports equal the unchanged
configured binding 127.0.0.1:3003) and passes. Host free space ≥ 18.0 GiB throughout.

**Private evidence.** Root's audit folder `…/teka-phase3d-audit-20261029/`: `native07-results/`
(per-step receipts and `native07-result.json`), `native07-logs/`, `native07-scripts/`,
`native07-imports/` (the two files), `native07-ctx/` (build context) and `native07-src/` (tools
copy). Root's files were not edited.

Pending (then): Root's actual four-width (360 / 390 / 768 / 1440) French workflow review with real
fictional registrations, Mailpit verification, MFA and the reviewed fixture-only role grants;
unknown outcomes, media, pinned views and A4; full QA and preservation; curated new proofs; the
reviewed commit, push and actual source CI; the 18-section report and the actual final-head CI.
**Not a Phase 3D pass; not owner-accepted.** (Root's review since then: §14.)

## 14. Root's browser review and task phase3d-d3-copy-correction-08 (2026-10-29)

**Root's actual review (Root's original observations, recorded here; not Claude's execution).**
On the fixture review app `127.0.0.1:3005` over `teka_e2e_editorial_review`:

- Widths: Root reviewed 360 / 390 / 768 / 1440 CSS px, measured the dimensions independently and
  saved complete JPEGs (`root-ui-widths-02.json`); earlier, higher-level clipped captures are
  harness observations only, not full-width proof. Lesson and activity galleries are independent;
  the second image's alt text, keyboard Enter wrap and the visible focus ring were observed. Root
  inspected all 8 fresh A4 pages (task 06's PDF); the earlier missing-margin-label claim stays
  withdrawn as a Root review error.
- Lifecycle: real `.test` registrations with Mailpit verification; an ordinary parent refused;
  the strict fixture pedagogical role with real MFA; R1 import (44 lessons, two images);
  corrections; the immutable R2 import with an inherited finding; readiness refused first for
  missing human QA, then (after the human declarations) for an unresolved blocking finding; the
  explicit resolution linked to R2; ready. Then a distinct, specifically approved fictional owner
  (the human approved `editorial_owner` for one `exemple.test` address in the review database
  only, after two automatic-review rejections; Root's reviewed helper then exited 0) with actual
  MFA enrolment and sign-in; the server-bound exact presentation (44 lessons, 22 + 22, four
  checks, 0 open findings, 2 images, R2 manifest `712f8fc3…`); a hidden `fixture_authorization`;
  a separate fresh-auth local visibility; a single PS 2026-09-03 safety withdrawal; a fresh-auth
  owner restore. Availability 0 → 44 → 43 → 44, 46 publication events. The original words (two
  spaces and a newline, SHA-256 `0a6fae9b7ddf6d79408c9888756e84bf1fb13cb934a0679070c6f5cd4da03434`) are preserved verbatim; both immutable
  manifests are retained. Zero genuine owner acceptance, zero household / child / session rows,
  zero canonical content, accounts or roles (`root-ui-owner-lifecycle-01.json`,
  `root-manual-lifecycle-restored-01.json`).
- Root's private manual-key parser first truncated a 52-character base32 key and the app
  correctly refused the code; Root corrected its PRIVATE parser, verified matching UTC clocks, and
  actual MFA then passed. No app or auth change. No credential or recovery material was emitted
  or saved in evidence.
- Parent pinned-session behaviour is covered by Claude's actual editorial E2E and Root's
  independently executed full PG, not by a Root manual parent-session test.
- Docker stopped while the connection was interrupted (exact cause unknown). A bounded official
  Desktop start succeeded, the existing A / B / C / D containers recovered and only the existing C
  and D fixture apps were started with `docker start`. Root's read-only source / data preservation
  passed at 10:46 UTC (`source-root-ui-recovery-02.json`). No reboot, deletion or data loss is
  claimed.

**Finding 12 (`root-ui-finding-12.json`).** After the hidden fictional approval was made visible,
the decision record still showed its immutable original scope « masquée » under a generic
« Visibilité » next to the later « Rendue visible » event and 44 available lessons, which could be
read as the CURRENT visibility. The stored history is correct. `root-ui-owner-published.jpg` is
PRE-correction evidence.

**Correction (Claude, task 08).** One JSX text change in
`src/app/pedagogie/revision/[revisionId]/page.tsx`: the decision record's `<dt>` now reads
« Visibilité initiale ». The value shown is unchanged (the stored original visibility); the
« Rendue visible » event and the publication counts are unchanged. No change to the decision form,
the pending frozen-request preview, API, contracts, DTOs, behaviour, auth, roles, MFA, tokens,
actor binding, deadlines, replay, schema, SQL, migrations, dependencies, print or lesson
components. No test mirrors the literal.

**Source.** Before the edit the repository equalled Root's `source-root-ui-recovery-02.json` per
file (HEAD `bf3fc83a…`, index empty; standard 459 `75c2a7d3…`, extended 460 `058b18f5…`, 1089
inputs `fcc92600…`). After it, exactly one path differs: that page `92f1eb06…` → `4c307202…`;
standard 459 `4bf771db…`, extended 460 `5c687958…`, 1089 inputs `8d69ee2c…` before this
documentation update. The 41 migration files equal HEAD, the 239 accepted category files equal
`de339f71…` and the 31 D1 / D2 evidence files equal HEAD (category check, not the lost 591-path
map).

**Claude's actual self-tests on the corrected source** (byte-identical private copy, D tools image
`67067fca…`, read-only `node_modules` volume; copy re-verified unchanged after the build and after
the browser run):

| Check | Result |
|---|---|
| Typecheck / lint | exit 0 / exit 0 |
| Unit | 620 / 620 (27 files) |
| Production build | exit 0, `BUILD_ID v4Q2syNh…`; the compiled SSR chunk carries « Visibilité initiale » |
| Client-bundle scan | ok (41 client / 1627 server files, 0 marker hits, 0 server files with the Resend SDK) |
| Editorial E2E (same build; server and static maps equal before and after) | 2 / 2 expected, 0 unexpected / skipped / flaky, 0 retries; 382.9 s; privacy gate 48 / 48; 1001 registered values, 0 artifact hits; 12 webServer env values all redacted |
| A11y | editorial 24 rows (6 per width), family 8 rows (2 per width), widths 360 / 390 / 768 / 1440; 0 axe, overflow, unnamed control, small target, missing alt or structure rows |
| Databases | its own disposable `teka_e2e_<random>` created and dropped by the runner; D cluster names identical before and after (`postgres`, `teka_dev`, `teka_e2e_editorial_review`); the review and canonical databases were not connected |

Not repeated for a JSX label (baseline evidence, not this source's execution): the default E2E 80,
full PG 641, Root's original client 6 / actor 2 / caregiver 1 checks. The final exact-source CI must
still run the broad regressions; no exact-head CI has run for this source. No runtime image was
updated: the reviewed local runtime still serves the pre-correction image `dee89aa7…`.

**Private evidence.** Root's audit folder `…/teka-phase3d-audit-20261029/`: `native08-tools/`,
`native08-src/`, `native08-logs/` and `native08-results/` (including `native08-result.json`).
Nothing was copied into Git.

Pending: Root's review of this delta and self-tests; a NEW runtime-only gate, the image refresh
and recapture of the corrected receipt; curation and index review; the reviewed commit, push and
actual source CI; the 18-section report and the actual final-head CI. **Not a Phase 3D pass; not
owner-accepted.** (Since then: Root's review passed and the image was refreshed, §15.)

## 15. Task phase3d-d3-local-runtime-refresh-09 (2026-10-29): corrected local runtime

**Root's gates (internal, not owner acceptance).** `root-native08-review-01.json`
(`PASS_SOURCE_COPY_FIX_AND_ACTUAL_SELFTEST_REVIEW_RUNTIME_RECAPTURE_PENDING`): Root independently
checked the source, the copy, the actual logs / receipts / report hashes, unit 620, type / lint /
build / bundle, the editorial E2E 2 / 2, the redacted environment, privacy 48 / 48 (1001
registered, 0 hits) and the 32 a11y rows. `root-d3-local-runtime-gate-09.json`: local runtime
refresh only, no source change, no database write, no Git action.

**Source binding (Claude, actual, before the build).** The repository equalled Root's
`source-pre-runtime09.json` and Root's snapshot `qa-pre-runtime09` per file: standard 459
`4bf771db…`, extended 460 `5c687958…`, 1089 inputs `db1bd8f3…`; HEAD `bf3fc83a…`, index empty;
41 migration files equal HEAD (frozen 0000–0019, snapshots, journal 20), 239 accepted category
files equal `de339f71…`, 31 D1 / D2 evidence files equal HEAD (fresh category check, not the
lost 591-path map); `STAFF_FUNCTIONS_AVAILABLE` false; line 410 reads « Visibilité initiale ». A
byte-identical private build context (1089 files, no `.env` other than `.env.example`) was
re-verified unchanged after the build.

**Runtime (Claude, actual).**

| Step | Result |
|---|---|
| Old image | `dee89aa7…` given the additional unique tag `teka-edu-phase3d-app:n09-preserved-dee89aa72b52` before `latest` moved; `d2-preserved` (`45a6660d…`) and `n07-058b18f5d6c4` unchanged; nothing deleted or pruned |
| Build | `docker build --target runtime` with the pinned Dockerfile and lock: exit 0, 22.9 s (12:16:05–12:16:28 UTC); `npm ci` layer cached, only `npm run build` ran; ONE image `8c4dde24…` labelled with standard 459 / extended 460 / 1089 and the build-time parent HEAD `bf3fc83a…` (explicitly not a D3 commit); « Visibilité initiale » present in the server bundle; path scan as in task 07 (one third-party README only). BuildKit's `SecretsUsedInArgOrEnv` lint on `BETTER_AUTH_TELEMETRY=0` is the known name-pattern false positive |
| Refresh | `docker compose … up -d --no-deps --no-build --pull never app` and `… --profile fixture … fixture-app`: exit 0 each; only those two containers were recreated; both healthy at once (bounded 180 s wait) |
| Apps | Canonical `localhost:3004`: `TEKA_ENV=local`, editorial feature absent, `teka_app` on `teka_dev`. Fixture `127.0.0.1:3005`: `test` / `fixture`, `teka_app` on `teka_e2e_editorial_review`. Both: user `node`, read-only root, `/tmp` tmpfs, `cap_drop: ALL`, no-new-privileges, loopback-only ports, no admin / migrator / Resend variable; environment value digests identical before and after (and equal to task 07) |
| Smoke (anonymous, no cookie) | `/connexion` 200; `/pedagogie`, `/pedagogie/paquet/x`, `/pedagogie/revision/x`, `/admin` 303 to `/connexion?etat=connexion-requise`; editorial API 401; identical to task 07 |
| Review database (read-only) | Before and after: 2 verified `.test` adults, 2 labelled fixture grants, 1 package, 2 revisions, 88 lessons, manifests `8ece2b99…` / `712f8fc3…`, one hidden `fixture_authorization` with words SHA-256 `0a6fae9b…`, one separate visibility change, 44 publishable, 46 publication events, 0 owner acceptance, 0 household / child / session rows; all 59 table fingerprints identical before and after |
| Preservation (read-only) | D canonical 59 tables / 5641 rows / 20 migrations, every table, projection and env equal to committed D2, 0 accounts / content / staff / outbox; D db and Mailpit unchanged. A 13 / 116, B 27 / 428, C 47 / 5799, C fixture 47 / 6293 equal Root's 12:01 UTC baseline and the fresh recovery baseline; their containers unchanged |

No prepare, migrate, drop, grant, import, seed or role change; no authenticated request; no
Resend, production or external request. Private evidence: Root's audit folder
`…/teka-phase3d-audit-20261029/`: `native09-tools/`, `native09-ctx/`, `native09-logs/` and
`native09-results/` (including `native09-result.json`). Nothing was copied into Git.

Pending: Root's review of this refresh and Root's own authenticated recapture of the corrected
receipt (not done by Claude; `root-ui-owner-published.jpg` stays pre-correction evidence); curation,
selection and index review; the reviewed commit, push and actual source CI; the 18-section report
and the actual final-head CI. **Not a Phase 3D pass; not owner-accepted.** (Since then: Root's
review and recapture passed, the evidence was curated and the index staged, §16.)

## 16. Root's local D3 gate and task phase3d-d3-curate-stage-10 (2026-10-29): curation and staging

**Root's gates (internal, not owner acceptance).**

- `root-native09-review-01.json` (`PASS_NATIVE09_RECEIPT_AND_LIVE_RUNTIME_REVIEW`). Root independently
  checked the corrected runtime `8c4dde24…`. The checks covered the live hardening and ports
  (`root-corrected-runtime-inspection-01.json`), the review data
  (`root-manual-lifecycle-after-runtime09-restored-01.json`), the preservation of every stack
  (`preserved-stacks-post-runtime09.json`) and the per-file source map (`source-post-runtime09.json`).
- **Root's actual Chrome recapture** (`root-corrected-receipt-widths-01.json`). Root signed in as
  the fictional owner with a fresh password and MFA. It reviewed the receipt « Visibilité
  initiale » at 360 / 390 / 768 / 1440 CSS px, with 0 horizontal overflow and exact JPEG
  dimensions at each width. The review is bound to the source, the images and SQL, and the
  temporary viewport override was reset. Root's first geometry checker wrongly required an integer
  layout height; Root corrected that private checker, and no app change was needed. Finding 12 is
  closed (`root-ui-finding-12-closure.json`).
- `root-d3-final-local-gate-01.json`: `PASS_WITH_BLOCKERS_LOCAL_D3_READY_FOR_SAFE_CURATION_AND_INDEX_REVIEW`,
  with all 12 Root source findings closed.
- `root-d3-curation-stage-gate-10.json`: exact curation, these four living documents and exact
  allowlisted staging only. Commit, push and the report are not permitted.

**Dated evidence (summary; details in the curated
[`README.md`](evidence/codex/d3/README.md)).** The broad baseline (standard `75c2a7d3…`, extended
`058b18f5…`) differs from the corrected source (`4bf771db…` / `5c687958…`) only by the receipt
caption.

- **Baseline, Root's runs.** Unit 620, full PG 641 / 35, and the original 6 wire, 2 actor-PG and
  1 caregiver-PG checks. Root's actor-wire helper uses a FAKE actor and a 24 h cache against an
  actual loopback HTTP server, with the 12 h oracle.
- **Baseline, Native06 browser runs.** Default 80 and editorial 2, with 0 skips. Root reviewed the
  actual reports; it did not execute this browser suite itself.
- **Corrected source, Native08.** Type, lint, unit 620, build and bundle. On the same build:
  editorial 2 / 2 (0 skips / flaky), privacy 48 (1001 registered, 0 hits) and 32 axe / layout rows
  with 0 findings at four widths.
- **A4.** Root reviewed all 8 A4 pages and four image instances directly. The earlier
  missing-margin claim is withdrawn, and the renderer is unchanged by the caption.
- **Pre-correction capture.** `root-ui-owner-published.jpg` stays as dated PRE-correction proof.

**Claude's actual curation and staging** (private helper `native10-tools/n10.py`; receipts in
`native10-results/`):

| Step | Result |
|---|---|
| Before any write | The repository equalled Root's `source-post-runtime09.json` per file: 1089 inputs `3d8da226…`, standard 459 `4bf771db…`, extended 460 `5c687958…`. HEAD was `bf3fc83a…` on `codex/phase3d-editorial-resend`, with an empty index. The 57-path worktree delta equalled the gate, and the legacy `src/app/pedagogie/[[...path]]/page.tsx` was a worktree delete. The frozen 41 migration files (0000–0019, snapshots, journal 20) equalled HEAD, the 239 accepted category files equalled `de339f71…` and the 31 D1 / D2 files equalled HEAD. The `d3/` folder was absent |
| Copy | 45 approved originals (each one's bytes and SHA-256 verified first) copied byte for byte, 2,512,055 bytes in total, into [`evidence/codex/d3/`](evidence/codex/d3/COPY_MANIFEST.json). Original filenames are kept except Root's three selected target renames. No transformation was made |
| Manifest / README | New `COPY_MANIFEST.json` lists each copy's relative private source, target, bytes and SHA-256 and labels it Root or Native provenance. It does not hash itself or the README. A new English `README.md` explains the dated evidence |
| After writes | Copies and originals are still exact. Source 459 / 460 is unchanged, as are the frozen 41 / 239 / 31 files. Compared with Root's map, only these four documents and the 47 new D3 paths changed |
| Stage | `git --literal-pathspecs add --` with the exact 104 gate paths: the 57 source / doc paths, including the deleted legacy page, plus 47 D3 evidence paths. There was no broad or glob staging |
| Actual index | The staged name-status equals the gate union. Every index blob equals the worktree, with no unstaged change or untracked file. The index map gives standard 459 `4bf771db…` and extended 460 `5c687958…`, and the D3 blobs equal the selection |

No build, test, runtime, SQL, Docker, role provisioning, migration or clean-up was run. Nothing
was committed or pushed, no Resend request was made and nothing touched production. Mailpit and
mocks were the only providers, and no key was accessed.

Pending: Root's actual-index review; a separate commit / push gate; the reviewed source commit and
its actual CI; the final 18-section report, its docs commit and the actual final-head CI.
Blockers: R28, R81, R88 and R89, plus the Resend key scope (Sending-only permission and domain
scope UNVERIFIED). **Not a Phase 3D pass; not owner-accepted.**
