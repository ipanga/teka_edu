# Teka Edu V2: architecture, maintainability and scalability review (Phase 07-A)

**Nature of this review.** This is an AI fresh-context review by a Claude Code session. It is **not** a human audit
and not an independent security or pedagogical review. It was done by static reading only, on worktree
`/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`, branch `claude/v2-phase07a-owner-testing`, commit `5c6a4a0`,
on 2026-12-08. Nothing was built, run, migrated or published. Performance figures are either taken from the project's
own recorded measurements (cited) or are order-of-magnitude estimates from code and file sizes (labelled as estimates).
The only file written is this report.

**What I did NOT inspect** (so no claim is made about it): V1 code beyond a grep for grade literals; the internals of
`src/server/v2/application/importer.ts` (1277 lines) and `src/server/v2/pilot/authoring.ts` (1025 lines) beyond targeted
greps; test bodies (I only counted the V2 files); Playwright specs; `src/proxy.ts`/CSP; Better Auth configuration;
`deploy/ovh/web/teka_release.py` and the shell release tooling beyond the compose overlay; the Python content tools in
`docs/v2-*/tools` (only listed); the review hub; the rehearsal evidence; Sept/Oct/Nov/Dec lesson files (I sampled one
January lesson and measured sizes of all 315 date lessons). I did not check rights, pedagogy or audio quality.

Notation: `file:line` refers to this worktree unless an absolute path is given. Severity: **BLOCKER** (must be fixed
before production use with real families), **MAJOR** (should be fixed before production, or the owner accepts the risk
explicitly), **MINOR** (cheap hardening, may follow the pilot).

---

## 1. What is well implemented

1. **Layered, fail-closed access control for children's data.** Every V2 route starts with a pure env gate
   (`src/server/v2/feature.ts:26-69`; production can only ever enable the canonical track, line 58), then `withActor`
   (session, request-context transaction), then V1 child decisions on current facts, then PostgreSQL RLS as the
   authority. Example: the media route (`src/app/api/v2/pilot/media/[sha256]/route.ts:32-49`) checks Sec-Fetch-Site,
   `authorizeRead` for that child, a per-child entitlement to the digest, and only after commit reads the disk
   (`AfterCommit`, no DB connection held during I/O). RLS on all pilot tables with RESTRICTIVE context/gate policies
   (`src/server/db/migrations/0025_v2_pilot.sql:665-756`) and household-admission policies (`0026_v2_release.sql:141-185`).
   Explicit SQL predicates are added as a second filter where RLS is broader than the path's child
   (`src/server/v2/pilot/family.ts:9-14`).
2. **History-preserving publication model.** Lesson editions are immutable and digest-bound (`0025:110-152`,
   `refuse_change` triggers), publication is an event log (`edition_event`, kinds published/withdrawn/superseded,
   `0025:157-184`) with a single visible pointer per route (`visible_edition` PK, `0025:186-199`) moved by triggers under
   an advisory lock (`0025:383-465`). Attempts pin the edition (`lesson_attempt.edition_id`, `0025:204-251`), a correction
   is a new version with an explicit resume policy (`resume_allowed | closed`), and nothing is ever deleted
   (`ON DELETE RESTRICT`). This is the right foundation for correction without losing progress history.
3. **Grades and calendars are data at the database level.** `teka_v2.grade` with a code format that already admits
   `CP`, `CE1`, `CM2` (`0024_v2_foundations.sql:81-90`), every V2 table carries `grade_code` with composite FKs, the grade
   registry contract is explicitly "data, not an enum" (`src/shared/contracts/v2/grades.ts:1-5`). Academic years,
   calendar profiles and calendar profile versions are versioned tables (`0024:92-100, 255-288`), and since 0027 the DB
   itself refuses editions on non-learning days (`0027_v2_calendar_learning_days.sql:59-182`).
4. **Server-authoritative player with idempotency.** The client never sends a score; answers are rechecked by a shared
   pure function (`src/shared/contracts/v2/pilot.ts:364-463`), writes are compare-and-set on `revision` with mutation
   keys and digests (`0025:230-275`), one open attempt per route is a partial unique index (`0025:246-247`).
5. **Typed, shared contracts.** Zod strict discriminated unions for activities and answers
   (`src/shared/contracts/v2/pilot.ts:249-270, 364-395`), and exhaustive `switch` statements so that a new activity kind
   without a component is a compile error (`src/components/v2/pilot/PilotPractice.tsx:112-114`,
   `src/components/v2/pilot-editorial/Preview.tsx:8-19`).
6. **Indexes match the hot queries.** Route lookups use `visible_edition`'s PK and `lesson_edition_route_idx`
   (`0025:155, 194`); child history uses `lesson_attempt_household_child_idx` (`0025:249`); events use their PKs. At
   pilot volumes (hundreds of editions, tens of children) no missing index was found.
7. **Content-addressed, immutable media store with integrity.** One directory per approved manifest digest
   (`src/server/v2/pilot/media.ts:20-24`), symlink-safe bounded reads (`media.ts:404-436`), SHA-256 verification,
   HTTP Range support (`media.ts:480-530`), per-edition manifest approval in the DB (`0026:30-41`). Publishing a new
   month never removes the media of earlier approvals.
8. **Content changes without an application deploy** (in principle): lessons are DB rows published by a signed operator
   CLI (`scripts/operator/v2-release.ts:1-25`), media are a read-only bind mount (`deploy/ovh/compose.v2-release.yaml`),
   and date gating (the family view never lists a date after "today", `src/server/v2/pilot/library.ts:84-86`) gives a
   de-facto scheduled publication: a month can be published ahead of time.
9. **Migration and release discipline.** Hand-written, reviewed SQL with in-migration self-checks
   (`0024:955-968`), Drizzle snapshots through 0027, `migrate --expect-final-tag` and applied-digest checks, a
   rehearsed rollback (`docs/v2-phase06/README.md:19-30`), production resources pinned in compose
   (`deploy/ovh/compose.production.yaml:23-25`). 25 unit and 12 integration test files are V2-specific.

## 2. Technical debt and weaknesses

1. **The production path lives in modules and schemas named "pilot" and "fixture".** Canonical (real) lessons are
   stored in `teka_v2_pilot.lesson_edition`, served by `src/server/v2/pilot/*`, with constants named
   `PILOT_FIXTURE_CALENDAR_PROFILE_ID`/`PILOT_FIXTURE_ACADEMIC_YEAR` (`src/shared/contracts/v2/pilot-transport.ts:31-43`)
   used by the canonical library query (`library.ts:73`) and the enrollment offer (`family.ts:253-273`). Fixture and
   canonical behaviour is interleaved by `if` on `clock.mode` / `canonical` inside the same functions
   (`media.ts:736-738`, `library.ts:62, 84-86, 112-123`). This makes every change a two-mode change and every review
   harder.
2. **Two parallel content models.** Migration 0024 created a full catalogue (`lesson`, `lesson_version`,
   `lesson_media`, `daily_assignment`, `media_asset_version`, `media_review`, `progression_step`; `0024:183-406`), but
   at runtime these tables are touched only by the importer and editorial reference reads (grep: `daily_assignment`,
   `lesson_version` only in `application/importer.ts` and `pilot/editorial.ts`; `media_asset_version`, `media_review`
   only in `importer.ts`). The runtime uses `lesson_edition` plus JSON manifests on disk. Media approval is therefore
   not represented per asset in the DB at runtime (only a per-edition manifest digest, `0026:30-41`).
3. **Content-production tooling is month-named and lives under `docs/`.** `docs/v2-december/tools/publish-december.mjs`
   publishes every month via `TEKA_V2_MONTH` (header lines 1-25), `docs/v2-october/tools/build-october-media.py` builds
   every month's media root, `synth-<month>.py` per month. These scripts import server modules
   (`publish-december.mjs:31-35`) and are outside `npm` scripts. This works for one operator who knows the history, and
   is the main bus-factor risk.
4. **Two publication paths, only one of which is exercised monthly.** Monthly work (Oct–Jan) is published through the
   fixture editorial HTTP API (`MONTHLY-PLAYBOOK.md` step 10), while production uses a signed canonical package
   (`scripts/v2/release-lib.ts:206-212`). `scripts/v2/month.ts:637` emits `teka-v2-pilot-package/1`
   (`authoring.ts:35`), not `teka-v2-canonical-package/1`; the only canonical package builders are the rehearsal's
   synthetic ones (`scripts/v2/phase05c-rehearsal/operator-materials.ts:1-13`, `stages.ts:235`), and
   `docs/v2-phase05b/publishing.md:255` states "no withdrawal command, no package builder". (See BLOCKER B2.)
5. **Re-validation on every read is CPU-heavy by design.** Each daily view, library view and media request recomputes
   `public.teka_jsonb_sha256(content)` in SQL and re-parses each lesson with Zod (`media.ts:713, 621-635`,
   `library.ts:88-89, 126-129`, `family.ts:320`), although editions are immutable by trigger. The library is the worst
   case (see MAJOR M3).
6. **Silent fail-closed.** A visible edition that fails validation, or whose objective id does not match the library's
   regex, is skipped without any operator signal (`family.ts:500-504`, `library.ts:126-130`). Safe for children, but a
   publication error becomes an empty screen nobody is alerted to.
7. **Approval and operations audit is thin.** `edition_approval.approved_by` / `approval_reference` are free text
   (`0026:30-41`); invitations and switches have no history ("re-inviting overwrites invited_at / revoked_at",
   `docs/v2-phase05b/publishing.md:246-247`); human review decisions live in the file-based review hub, not the DB.
8. **Large modules.** `importer.ts` 1277, `authoring.ts` 1025, `family.ts` 938, `editorial.ts` 922, `media.ts` 879,
   `PilotFamilyChild.tsx` 804 lines. Cohesive enough today, but `media.ts` mixes manifest contract, store layout,
   entitlement SQL, HTTP and fixture multi-store logic.
9. **Design tokens are partial.** `phase01.css` defines ~20 custom properties, but hex colours are still hard-coded in
   CSS modules (`pilot.module.css` 7, `pilot-family.module.css` 5, `phase01.css` 27 occurrences), and grade styling is
   binary (`gradeCode === "GS" ? "grade-gs" : "grade-ps"`, `PilotFamilyChild.tsx:227`, `PilotLibrary.tsx:103`), so MS
   is styled as PS.
10. **V1 remains PS/GS-only.** About 110 hard-coded `"PS" | "GS"` literals in V1 schema, services and pages
    (e.g. `src/server/db/schema/children.ts:30, 118`, `src/shared/contracts/learning.ts:18`). V2 maps V1 levels at the
    boundary (`family.ts:244`), which is correct, but V1 can never represent MS or CP: V1 retirement must be planned,
    not extended.

## 3. Risks for future expansion (CP → secondary)

| # | Risk | Evidence | What it means |
| --- | --- | --- | --- |
| X1 | **School year and calendar are pinned in code on the canonical path.** | `pilot-transport.ts:34-35`; `library.ts:73, 77-78`; `family.ts:258, 273`; `release-lib.ts:210` (`profileId: z.literal(PILOT_FIXTURE_CALENDAR_PROFILE_ID)`); `publishing.md:255` ("Profile id and year are fixed to 2026-2027") | Enrolling anyone for 2027-2028 requires a code release. Must be generalised before ~July 2027. |
| X2 | **Lessons are bound to one calendar version and one date.** An edition's identity includes `calendar_profile_version_id, assignment_date, slot` (`0025:118-140`), enrollments are bound to a calendar version and immutable (`0024:620-622`). | Reusing a lesson next year, or applying a mid-year DRC calendar change (new holiday, strike), means new editions for every affected route and closing/reopening enrollments. No tooling exists ("No calendar corrections or overrides", `publishing.md:255`). The 0024 `lesson_version` + `daily_assignment` split (assignment separate from content) was the right design and is unused (§2.2). |
| X3 | **Grade list hard-coded in V2 code** despite DB-level data. | `PILOT_GRADES = ["PS","MS","GS"]` (`pilot-transport.ts:39`) used in `family.ts:185, 268`, `editorial.ts:67, 270`, `media.ts:699`, `release-lib.ts:195`; `DraftEditor.tsx:139-141`; `copy.ts:9-11`; `sound-registry.ts:50`; library objective regex `(PS|MS|GS)` (`components/v2/pilot-library/domains.ts:20`). | Adding CP is a code change in ~10 places; forgetting the library regex silently hides every CP lesson (`library.ts:130`). |
| X4 | **No subject dimension.** Routes are `(calendar, grade, date, slot 1..4)` (`0025:145`, `PILOT_MAX_PLANS = 3`, `pilot-transport.ts:43`); "domain" is parsed from the objective-id prefix against a Cycle 1 list (`domains.ts:7-31`). | Primary/secondary need subjects, per-subject schedules and more than 3–4 daily items. Requires a schema extension (subject or "track" on the route, or a separate assignment table). |
| X5 | **Activity schema has no capability versioning.** All lessons say `schema_ref` `teka-v2-pilot/1` (`release-lib.ts:41-42`). Adding an 8th kind touches ~10 files (contract, component, practice switch, preview, authoring roles, `month.ts` validators, probe, review hub; counted via `match_equal_sets` occurrences) — about 3–5 days with tests, acceptable. | Risk: an app rollback after lessons with a new kind are published silently hides those lessons (strict Zod parse fails, `family.ts:320, 504`). |
| X6 | **No item-level learning evidence.** `attempt_event` stores only `payload_sha256`; summary carries "no score, no mastery" (`0025:253-275`, `family.ts:37-38`). | Deliberate privacy choice for preschool. Primary grades will want progress, remediation and teacher/parent reports; that needs a new, privacy-reviewed evidence table. Not retrofit-able for past attempts. |
| X7 | **Pilot limits encoded as DB constraints.** Max 5 households (`0026:71`), time zones Kinshasa/Lubumbashi only (`0026:27`), months bounded by checks. | Correct for the pilot; scaling or another country needs a migration. Plan it, do not loosen ad hoc. |
| X8 | **Media manifest and store scale.** ≤2048 assets and ≤1.5 MiB per manifest (`media.ts:86-88`); ~1200–1350 assets and 190–210 MiB per monthly root (measured, see §5); ≤16 manifest candidates per grant (`media.ts:83`); no deduplication between manifest directories. | Primary/secondary with more subjects multiplies roots; ~2–2.5 GiB per school year per grade band with WAV, more with corrections (each corrected root is a full copy). |

## 4. Necessary corrections before production

Scope: before the owner-authorised production pilot (≤5 invited households, 2026-2027). Items needed only for a later
school year or grade are in §3/§5, not here.

### BLOCKER

**B1. No recurring, restore-tested backup of the V2 media root (and the DB backup inclusion is not yet applied).**
Evidence: rollout gate G "Media root included in an encrypted backup with a tested restore — Not done"
(`docs/v2-phase05b/ops/apply-rollback.md:17`); "the media root has no backup" (`docs/v2-phase05b/ops/README.md:51`);
the DB backup include tool is "PREPARED, NOT AUTHORISED" (`deploy/ovh/backup/teka_backup_include.py:4`). The 05-C
rehearsal takes a one-off pre-deployment media backup (`docs/v2-phase05c/ROLLBACK-REHEARSAL.md:112`), not a recurring
one. Why it blocks: every edition pins exact bytes (`pilotMediaIssues`, `media.ts:793+`); regenerated TTS/AI art will not
be byte-identical, so losing the store makes all published lessons unplayable and children's history unreadable.
Fix: back up `V2_MEDIA_ROOT` (write-once, so an append-only encrypted sync per new `<sha>/` directory is cheap), add it
to the same schedule and retention as `teka_production`, and run one restore test that resolves all pins. Owner
authorization required (shared DB VPS script). Effort S (1–2 days incl. restore test).

**B2. No reviewed path from monthly content to a production package.** Evidence: monthly output is
`teka-v2-pilot-package/1` (`scripts/v2/month.ts:637`, `authoring.ts:35`) and month media roots are
`isolated_evaluation_only` (`media.ts:70`), while production requires `teka-v2-canonical-package/1` with
`contentOrigin: "canonical"` (`release-lib.ts:206-212`) and release-eligible manifests (`media.ts:78`). The only
canonical builders are rehearsal synthetics (`operator-materials.ts:1-13`, `stages.ts:235`); `publishing.md:255`
confirms "no package builder". Why it blocks: real Sept–Jan lessons cannot be published to production without
hand-assembling packages, which defeats the signed-approval chain. Fix: one tested command
`month.ts <m> canonical-package --media-root … --supersedes-ledger …` that converts a validated month into the canonical
package + release manifest (re-labelled eligibility, same bytes), reusing `loadPackage` for self-verification; integration
test publishing one generated month to a `canonical_rehearsal` DB. Effort M (3–5 days).

### MAJOR

**M1. Production has no per-lesson withdrawal and no calendar correction.** Evidence: the editorial API (only place
with `/withdrawal`, `editorial.ts:856`) is fixture-only (`editorial.ts:7-9`); the operator CLI offers calendar,
publish, invite, revoke, switches (`scripts/operator/v2-release.ts:1-10`); `publishing.md:255` "no withdrawal command".
The schema already supports withdrawal (`0025:174-178, 690-694`). Today the only production remedy for a harmful or
wrong lesson is a full supersede (new content + media + signed approval) or `switches off` for all of V2. Fix: add a
signed `withdraw --lesson-key K --version N --reason … --resume-policy closed` operator action that inserts the existing
`withdrawn` event under the same guards; test on a rehearsal DB. Document that a calendar change = new calendar version
(see X2) and is out of scope for the pilot year. Effort S–M (2–3 days).

**M2. Media format and delivery are expensive for low-bandwidth families and for the 0.75 vCPU container.**
Evidence (measured on `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-january-2027/media-root-v1/manifest.json`):
all 845 audio clips are `audio/wav`, median 206 KB, p90 297 KB, max 620 KB, 170 MiB audio for 57 lessons (≈3 MiB of
audio per lesson); images are WebP, median 18.5 KB (fine). October/November/December roots are the same (190–195 MiB
WAV each). Every media response is `Cache-Control: private, no-store` (`media.ts:499`), so each replay re-downloads
everything; `If-None-Match` is not handled although an ETag is sent (no match in `src/server/v2`, `src/app/api/v2`);
every request, including each Range request, reads the whole file into memory and SHA-256s it (`media.ts:445-458`,
`readRegularFile` 404-436, slice after full read at 531); in canonical mode the manifest (~0.5 MiB, cap 1.5 MiB) is
re-read and re-hashed on every request (`media.ts:266`, the stat cache at 299-305 is fixture-only). Why now: editions
pin bytes, so the format decision must be taken **before the first production publication**; changing later means new
media versions and a correction of every lesson. Fix: (a) encode speech as mono Opus/Ogg or MP3 at ~24–32 kbit/s
(already allowed MIME types, `media.ts:97`), roughly 8–10x smaller — needs a listening check (G5b) of the encoded files;
(b) for digest-addressed URLs use `private, max-age=…, immutable` and answer `304` to a matching `If-None-Match` after
the same authorization (owner decision: no-store was chosen for privacy, but the bytes are not personal and the
browser cache is per device); (c) cache "verified" per (dev, inode, size, mtime) as the fixture store already does,
and stream ranges instead of reading whole files. Effort M (3–4 days code + re-encode pipeline; listening is human).

**M3. The library's cost grows with the school year and multiplies per cover image.** Evidence: the library loads every
visible edition of every eligible day up to today (≤920 rows, `library.ts:31-33, 95-110`), recomputes the SQL content
hash and Zod-parses each row (`library.ts:88-89, 126-129`), has no pagination, renders all covers without
`loading="lazy"` (`PilotLibrary.tsx:153`), and each cover request re-runs the whole eligibility query with a
`strpos(content::text, digest)` filter (`library.ts:57-59, 90, 217-221`) inside its own authenticated transaction. The
project's own measurement with September-only content already shows library p95 2,389 ms at 10 children with 37.6 %
CPU-throttled periods (`docs/v2-phase05c/CAPACITY-DECISION.md:41-45`); by June the eligible-day count is ~8x larger.
Estimate: N covers × N rows scanned per library open. Fix: list one month (or shelf) per request with server-side
pagination; `loading="lazy"` on covers; drop the per-request `teka_jsonb_sha256` for immutable rows (trust the insert
guard) or memoize "edition id → validated lesson" in a bounded per-process LRU keyed by `content_sha256`; grant cover
media from a precomputed cover digest per edition. Re-run the 05-C capacity probe with a full-year fixture. Effort M
(3–4 days).

### MINOR

**m1. Silent skips need a count-only signal.** Log (without ids or content) the number of visible editions skipped as
invalid or domain-less per request (`family.ts:504`, `library.ts:126-130`), and add it to monitoring. Effort S (0.5 day).

**m2. Guard app rollbacks against new content shapes.** Record a minimum player/schema capability per edition (or per
package) and make the operator CLI refuse a publish that the currently deployed image cannot parse; document "no image
rollback below the capability of published content" in the runbook. Evidence X5. Effort S (1 day).

**m3. Audit history for invitations and switches.** Append-only event table for `pilot_household` changes and runtime
toggles (`publishing.md:246-247`). Effort S (1 day, one migration with its own authorization).

**m4. Pin the Node heap.** The runtime is `node server.js` with `mem_limit: 512m` (`Dockerfile:118`,
`compose.production.yaml:23`) and no `NODE_OPTIONS`; set `--max-old-space-size` (e.g. ~320 MiB) so GC pressure appears
before the cgroup OOM, and confirm against V1's recorded 355 MiB idle / 414.5 MiB peak (`CAPACITY-DECISION.md:59`).
Effort S (0.5 day + one capacity rerun).

**m5. Deduplicate the media store on disk.** Hard-link identical `<sha>.<ext>` files across `<manifest>/` directories
(or move to one blob directory plus per-manifest manifests) in the store builder/verifier; today each monthly or
corrected root is a full ~200 MiB copy. Effort S (1–2 days, store verifier must accept hard links).

## 5. Recommended improvements for future development (not needed before the pilot)

1. **Generalise school year and calendar selection (X1, X2) before July 2027.** Resolve the household's calendar
   profile from data (`teka_v2.calendar_profile` for the current `academic_year`), remove the `PILOT_FIXTURE_*` constants
   from canonical code paths, and let the canonical package name any published calendar version.
2. **Separate "lesson content" from "assignment".** Reintroduce the 0024 idea: an immutable lesson version (content,
   media pins, grade, objectives) reusable across years, and an assignment table (calendar version, grade, subject/track,
   date, slot → lesson version) with its own pointer/event log. Calendar corrections and yearly reuse then become
   assignment changes, not content republication. Do it as an additive migration when the second year is prepared;
   keep `lesson_edition` readable for history.
3. **Grades from the registry everywhere (X3).** Replace `PILOT_GRADES` with the active rows of `teka_v2.grade`
   (cached), move labels and styling classes into the grade registry, and derive library shelves from objective
   metadata (domain stored on the objective in `cycle1-objectives.json` / `teka_v2.objective`) instead of an id regex.
4. **Subject/track dimension (X4)** in the assignment table and in the library shelves before CP.
5. **Rename and split modules once the pilot is stable**: `src/server/v2/catalog` (editions, pointers),
   `src/server/v2/player` (attempts), `src/server/v2/media` (store, entitlement, HTTP), with the fixture store isolated
   behind one interface. Rename schemas only with a reviewed migration plan; renaming is not required for correctness.
6. **Move content tooling into `scripts/content/`** with month-agnostic names, one `npm run content:<step> -- --month`
   entry point per playbook step, and unit tests in the normal runner; keep `docs/` for documents.
7. **Item-level evidence (X6)** as a separate, privacy-reviewed table when primary grades need progress reporting.
8. **Admin UI for production operations** only when the operator count grows: today the signed CLI is a sound
   choice for one owner; a web UI would need the same signed-approval chain and MFA.
9. **Offline/PWA asset caching** (target architecture already plans an allowlisted service worker) once M2(b) settles
   caching semantics; useful for intermittent DRC connectivity.

### Administration capability summary (as found)

| Capability | Web UI | CLI only | Absent |
| --- | --- | --- | --- |
| Grade / curriculum management | — | foundations import + `calendar` action (`v2-release.ts`) | grade activation UI; curriculum version switch |
| Lesson create / modify | Draft editor + preview + review panel, **fixture DB only** (`components/v2/pilot-editorial/*`, `editorial.ts:827-856`) | month tools in `docs/*/tools`, `month.ts` | production authoring UI |
| Media replacement | — | new media version + new root (`MONTHLY-PLAYBOOK.md` O-3 rules) | per-asset approval at runtime |
| Draft / review | fixture editorial API; review hub (static HTML) | — | review decisions stored in DB |
| Scheduled publication | — | publish ahead; date gating hides future days | explicit publish-at time |
| Correction | fixture API | canonical `publish` with `supersedes` + resume policy | — |
| Withdrawal | fixture API only | — | **production withdrawal (M1)** |
| Edition rollback | — | publish old content as a new version | one-step pointer rollback |
| Audit trail | — | `edition_event`, `attempt_event`, `edition_approval` | invitation/switch history (m3) |
| Users / households | V1 admin area (not reviewed here) | `invite` / `revoke` (≤5) | V2 household admin UI |

## 6. Effort and prioritisation

Rough single-developer days, including tests; human gates (listening, owner authorizations) excluded.

| Priority | Item | Severity | Size | Days | When |
| --- | --- | --- | --- | --- | --- |
| 1 | B1 Media root backup + DB backup applied + restore test | BLOCKER | S | 1–2 | before production |
| 2 | B2 Month → canonical package + release manifest builder | BLOCKER | M | 3–5 | before production |
| 3 | M2 Audio format decision (Opus/MP3) + immutable caching + no per-request rehash | MAJOR | M | 3–4 | before first production publication (bytes get pinned) |
| 4 | M1 Signed production withdrawal action | MAJOR | S–M | 2–3 | before production |
| 5 | M3 Library pagination, lazy covers, validation memoization, full-year capacity rerun | MAJOR | M | 3–4 | before production (or cap the library to the current month for the pilot) |
| 6 | m1 Skip counters in logs/monitoring | MINOR | S | 0.5 | with M3 |
| 7 | m2 Content capability guard vs image rollback | MINOR | S | 1 | before the first new activity kind |
| 8 | m4 Node heap pin + capacity check | MINOR | S | 0.5 | before production |
| 9 | m3 Invitation/switch audit table | MINOR | S | 1 | pilot period |
| 10 | m5 Media store deduplication | MINOR | S | 1–2 | pilot period |
| later | X1 school year/calendar generalisation | (expansion) | M | 3–5 | before July 2027 |
| later | §5.2 lesson/assignment split | (expansion) | L | 8–12 | with the second school year |
| later | X3/X4 grades from registry, subject dimension | (expansion) | M–L | 5–10 | before CP |
| later | §5.5–5.6 module split, tooling move | (maintainability) | M | 4–6 | after pilot |

Counts for §4: **2 BLOCKER, 3 MAJOR, 5 MINOR.** None of them requires a large refactor; the larger items in §5 are
deliberately left for the second school year and the first primary grade.
