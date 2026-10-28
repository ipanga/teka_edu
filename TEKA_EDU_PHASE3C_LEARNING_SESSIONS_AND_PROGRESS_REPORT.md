# TEKA_EDU_PHASE3C_LEARNING_SESSIONS_AND_PROGRESS_REPORT

> **Phase 3C final report (tasks `phase3c-batch5-draft-01` and `phase3c-batch5-finalize-02`, 2026-10-28), written by Claude Code CLI (native Claude Max subscription) under Codex (Root) orchestration, with Root's documentation-review corrections applied. Scoped local technical verdict: PASS WITH BLOCKERS (local development). Not owner-accepted; owner acceptance PENDING. Production and pre-production blockers remain. Stop after 3C.**
>
> - **Implementation commit (3C.4):** `de4fb7b3d8dceb04605feaaacfada61499fe8e3d` « Implement individual progress and parent learning flows » (parent `4081d54`, tree `7402606edf46dc75115fec8bb7b985fa550b59b5`). Pushed normally with `--set-upstream` to `origin/codex/phase3c-learning-engine` (a new remote branch; `ls-remote` = `de4fb7b`). This push also published the three earlier local 3C commits `8108b1f`, `2f31ff6` and `4081d54`.
> - **Exact-head CI of that head (run A): SUCCESS.** Run [40607242298](https://github.com/ipanga/teka_edu/actions/runs/40607242298), job `122549688089`, all 23 steps successful, verified independently by Root (§16).
> - **The documentation head's own CI (run B)** is verified only out of band by Root after this file's commit; this file claims no result for it (§16).

Evidence links point to byte-exact copies of Root's receipts in [`docs/phase3c/evidence/codex/final/`](docs/phase3c/evidence/codex/final/) ([copy manifest](docs/phase3c/evidence/codex/final/COPY_MANIFEST.json)). "Root" means Codex, the independent reviewer. Root's receipts and Root's independent oracle are kept apart from Claude's own self-checks, which are labelled as such and are not Root QA. Private receipts under `/private/tmp/teka-phase3c-audit/` are named only for traceability and are not committed.

## 1. Executive summary and verdict

Phase 3C adds the learning engine to the local application. It was built in batches 3C.1–3C.4, each reviewed by Root, and closed by 3C.5 (this report).

- **3C.1:** a deterministic, sealed and versioned PostgreSQL projection of the accepted curriculum and calendar.
- **3C.2:** publication data contracts (no editorial UI), real learning sessions with one session per child per actual day, and exactly-once activity events.
- **3C.3:** append-only multi-dimensional observations with immutable corrections and private-reference guards.
- **3C.4:** individual C1–C14 statistics, complete keyset histories, and the French parent pages Today, Calendar, Guided lesson, Session and Progress in Direction A.

**Local state, all verified by Root on the final source** (384 files, `51dbbd38e91b9bf5e75d6514d072871b3037b23993a6f29a1447501748f6282f`):

- type and lint pass;
- unit 419 (18 files);
- production build passes;
- a single full E2E run of 80, with 0 skipped, unexpected or flaky (14.1 min);
- browser privacy gate 47 / 47, with 2101 registered values and 0 artifact hits;
- 248 axe/layout audits, with 0 violations and 0 overflow.

Root's full real-PG run gave 530 / 530 (31 files; 4585 registered values, 0 hits) on the earlier 227 snapshot, whose production and PG code is byte-identical to the final source (§13, §14). All 16 known C4 findings are closed ([findings closure](docs/phase3c/evidence/codex/final/codex-c4-findings-closure.json), [final gate](docs/phase3c/evidence/codex/final/codex-c4-final-gate.json), [final local review](docs/phase3c/evidence/codex/final/codex-c5-independent-final-local-review.json): `PASS_ALL_LOCAL_PHASE3C_IMPLEMENTATION_GATES_REMOTE_CI_AND_REPORT_CLOSURE_STILL_REQUIRED`).

**Remote CI.** The actual exact-head CI of the implementation head `de4fb7b` succeeded (run 40607242298: unit 419, integration 530, privacy gates 47, E2E 68, a11y 208; §16).

**Verdict:** PASS WITH BLOCKERS (local development). It is a scoped local technical verdict, not owner acceptance; owner acceptance is PENDING. The mandatory pre-production blockers of §17 stay open. No monthly lesson package exists: the canonical database has 0 lessons, packages, publications and owner decisions, and fictional lessons exist only in isolated test databases.

## 2. Git baseline, branch, commits and source preservation

| Item | Value |
|---|---|
| Accepted 3B head (start of 3C) | `afa3cdbe74d73d2611c92bf2096393f837170354` (owner-accepted 2026-10-27; its exact-head CI run 40476860287 succeeded) |
| Branch | `codex/phase3c-learning-engine`, created from `afa3cdb` |
| 3C.1 | `8108b1f76c2c038b25efdda427e9664452bd6772` « Integrate versioned curriculum and academic calendar » |
| 3C.2 | `2f31ff61bff9c5f853f92c0a6a30aabd5037048a` « Implement publication contracts and child learning sessions » |
| 3C.3 | `4081d54c7636db868e86577f72a65af0f5e61c1f` « Implement immutable observations and private reference guards » |
| 3C.4 | `de4fb7b3d8dceb04605feaaacfada61499fe8e3d` « Implement individual progress and parent learning flows » (parent `4081d54`, tree `7402606e…`) |

**C4 commit and push sequence:**

1. Root reconstructed the staged index independently: tree `7402606e…`, 66 exact approved blobs (32 M, 34 A), source 384 = `51dbbd38…`, nothing unstaged or untracked, and no known A/B/C secret or private fictional identifier in the index ([index review](docs/phase3c/evidence/codex/final/codex-c4-index-review.json)). Root's later final gate authorised the commit and push ([final gate](docs/phase3c/evidence/codex/final/codex-c4-final-gate.json)).
2. Before committing, Claude re-verified the HEAD, the branch, the tree, every blob SHA-256 against the allowlist (66 / 66) and the name-status list, and ran a clean `git diff --cached --check`. No project file was edited before the commit.
3. A normal commit, then a normal `git push --set-upstream origin codex/phase3c-learning-engine`. There was no force, amend, rebase, merge, PR or `--no-verify`, and no other branch was pushed. After the commit the worktree and index were clean.

Before this push, GitHub had no 3C branch (Root's GitHub API read at 23:35 UTC), and the remote accepted 3B head was `afa3cdb`.

**Preservation** (Root, final):

- all 540 protected files, the 32 applied SQL/snapshot files (0000–0015) and the 16 journal entries are unchanged;
- 84 SQL functions have exact definitions, owners and ACLs in both C databases;
- 16 physical migration hashes per database equal the frozen ledger;
- the accepted A and B stacks are exact (A: 13 tables, 116 rows; B: 27 tables, 428 rows; row hashes, env hash and mode 0600, container ids, images, ports, mounts and status unchanged).

([function preservation](docs/phase3c/evidence/codex/final/codex-c5-function-preservation.json), [migration ledgers](docs/phase3c/evidence/codex/final/codex-c5-migration-ledgers.json), [accepted stacks](docs/phase3c/evidence/codex/final/codex-c5-accepted-stacks-comparison.json).)

## 3. Native Claude Max delegation, corrections, quotas and environment history

- **Subscription only.** Claude Code CLI ran only on the owner's existing Claude Max subscription (`apiKeySource: none`). There was no Anthropic API, API key, SDK inference, paid fallback or alternate provider, no authentication or credential change, and no subagent. Root (Codex) orchestrated, reviewed and wrote only private QA scratch. Claude was the only writer of project source, tests, docs and Git.
- **Task chronology (actual CLI states; private receipts `phase3c-*-result.json`).**
  - baseline-plan-00;
  - 3C.1: batch1-01, fix-02, stage-03;
  - 3C.2: privacy-fix-02, fix-04, stage-05;
  - 3C.3: resume-02, fix-03, stage-04;
  - 3C.4: the first C4 task closed at the **native quota** (CLI exit 1; not a handoff); resume-02 completed it after Root's REQUEST_CHANGES gate; then fix-03;
  - fix-04 could not launch the host browser (cache revision 1243, while Playwright 1.64.1 pins 1248). Root stopped it in a controlled way (`error_during_execution`; not a handoff, not a quota stop), and its source was preserved exactly;
  - resume-05 verified it in the pinned C tools container;
  - stage-06 ended in a semantic success with CLI exit 0;
  - 3C.5: batch5-draft-01 (draft handoff, CLI exit 0), then finalize-02 (Root's six documentation-only review corrections, two added hash-map receipts and the actual run A receipt; no source, test or schema change).

  Earlier native failed runs, artifact hits and quota stops are kept in the private receipts. They are not relabelled ([final local review](docs/phase3c/evidence/codex/final/codex-c5-independent-final-local-review.json) `failureHistory`).
- **Environment.** All Phase 3C stacks ran on 127.0.0.1 only: isolated project `teka-edu-phase3c` (canonical app 3002, fixture app 3003, PostgreSQL 5435, Mailpit 8027/1027, cookies `teka3c`). Every FINAL successful automated Node and browser check cited in this report ran in the pinned C tools container (Playwright Chromium 1248). The f04 host-side Node checks and host browser launch attempts are not final evidence. Root's manual IAB checks (§11, §15) are a separate, actual desktop Chromium-based browser on the Mac, not the C tools container. No host browser was installed and nothing was installed on the host. There was no production, VPS, SSH or `edu.tootiye.com` access.

## 4. Curriculum integration and source traceability

| Fact | Value |
|---|---|
| Curriculum revision | `curriculum-2026-2027-6137ecf47a6c` |
| Manifest SHA-256 | `6137ecf47a6c37b59c146f61fd4b998484b607496fbf148a39ecd8986bea34e3` |
| Projection SHA-256 | `c610003504dea10fdee4b36109c9e61e20fc7dea1ca6d523e50c5471955b5d1d` |

**Import.** The importer reads only the accepted `docs/pedagogy/` files with pinned SHA-256, parses them strictly and writes one sealed, immutable revision atomically. A re-import is a fully re-checked no-op, and a different manifest is refused. The runtime has SELECT only. A test-only build override is refused on any non-disposable database (C1-TEST-BUILD-OVERRIDE, closed).

**Records.**

- 446 records = 123 PS targets + 173 GS targets + 150 GS bridges.
- 623 prerequisites = 582 record ids + 41 `ENTRY:` texts.
- 18 shared rules with 1690 references.
- 2110 slot tags, including 154 GS readiness checks.
- 29 EVAR records keep a NULL printed page, which is the accepted source convention.

Root compared the projection with independent Python readers over the source files (26 / 26) ([projection comparison](docs/phase3c/evidence/codex/final/codex-c1-projection-comparison.json)). It also checked SQL refusals (9 / 9, no table changed; [SQL guards](docs/phase3c/evidence/codex/final/codex-c1-sql-guards.json)) and hook probes (4 / 4; [import hook probe](docs/phase3c/evidence/codex/final/codex-c1-import-hook-probe.json); [C1 gate](docs/phase3c/evidence/codex/final/codex-c1-final-gate.json)).

**Pedagogy.** Root re-ran `pedagogy.py check --require-sources` at C5: 19 accepted files, 18 manifest entries and 3 pinned PDFs, with Claude's validator 57 / 57 and the independent checker 35 / 35 ([pedagogy](docs/phase3c/evidence/codex/final/codex-c5-pedagogy.json)). **Planning is not content:** the projection creates no lesson, and no content was approved by this phase.

## 5. Calendar and competency mapping verification

**Calendar.** 305 calendar days (2026-09-01..2027-07-02, `Africa/Kinshasa`), of which 213 are eligible, and 426 planning slots (213 per level, none on an excluded date) are reproduced exactly. Both CSVs are rebuilt byte for byte from the database, and `competencies.json` semantically.

**Guards.** The context guard is `context_limited OR SR-COLL`, with its source trace (Root Q1). The language guard is domain LNG.

**Exposure.** Exposure is defined only through the versioned `lesson_activity_competency` links of an activity actually done. Planned tags never count (§10). An excluded scheduled date never becomes a lesson or slot. A voluntary actual activity on a weekend or holiday is allowed within the enrollment and the 14-day window (Root Q2).

Details: [`docs/phase3c/BATCH_3C1.md`](docs/phase3c/BATCH_3C1.md), [`docs/phase3c/LEARNING_CONTRACT_REVIEW.md`](docs/phase3c/LEARNING_CONTRACT_REVIEW.md) §1–§3.

## 6. Schema, constraints, migrations and RLS

**Migrations.** 0009–0015, forward-only. They are applied to canonical `teka_dev` and to Root's fixture database and are frozen (32 SQL/snapshot files, 16 journal entries).

**Tables.**

- Curriculum zone (global, SELECT-only for the runtime): 8 tables.
- Publication contracts (global): `monthly_package`, `package_revision`, `lesson_revision`, `lesson_activity`, `lesson_activity_competency`, `owner_decision`, `published_lesson`.
- Household zone, ENABLE + FORCE RLS: `learning_session`, `session_day_binding`, `activity_event`, `observation`.

**Catalog (Root, both C databases):**

- every expected table is present, with private tables ENABLE + FORCE;
- the runtime does not own any table, and global tables are SELECT-only;
- append-only tables carry no runtime UPDATE or DELETE privilege, and no runtime INSERT on `id`;
- reads without a context return 0 rows;
- `teka_authz` is NOLOGIN;
- 31 SECURITY DEFINER functions, 0 unsafe;
- no runtime membership in `teka_authz` or the migrator, no schema CREATE for `teka_authz`, and no direct runtime privilege on the test clock.

([catalog `teka_dev`](docs/phase3c/evidence/codex/final/codex-c5-learning-catalog-teka_dev.json), [catalog fixture](docs/phase3c/evidence/codex/final/codex-c5-learning-catalog-teka_e2e_fixture_review.json), [restricted roles](docs/phase3c/evidence/codex/final/codex-c5-restricted-role-final.json).)

**C3-R41 constraint-order oracle.** Reference helpers run in the INSERT policies before any key, so a refusal cannot reveal another tenant's private ids. Migration 0015 adds this to the 3C.2 tables. 3C.4 added no migration.

## 7. Real sessions

A session starts only for an available lesson. In 3C that means a fictional `[FICTIF]` revision in a disposable database, because the canonical database has none.

**Rules.**

- One session per child per actual local day (the `session_day_binding` PK). Siblings never share a binding.
- `planned_date` is never merged with the actual date: a catch-up of an earlier available lesson is a choice, never a debt.
- A started session pins its `lesson_revision` forever. A later publication only changes NEW starts.
- Completion is `completed` when every REQUIRED block is DONE, otherwise `ended_partial`. An optional skipped block never blocks completion and is never counted as done.

**Closed findings.**

- 3C.2 (R65, R67): archive versus in-flight writes, revocation while waiting, stored start after enrollment closure, pinned catch-up source, impossible lesson dates.
- 3C.4: C4-STARTED-DATES-CLAIMED-DONE, C4-OPTIONAL-COMPLETION-COPY.

Root's actual browser recorded a GS session with 3 required DONE, the optional block 4 SKIPPED and 18 minutes. It closed `completed` with 3 activities, 4 introduced competencies and 0 observations. The final copy says « activités obligatoires » ([optional completion copy](docs/phase3c/evidence/codex/final/codex-c4-optional-completion-copy-after-fix.json); screenshot `codex-c4-final-progress-gs-1440.jpg`).

## 8. Events, idempotency and concurrency

**Request order.** Every dated write runs in one request-context transaction (`src/server/services/learning.ts`, `observations.ts`):

1. the idempotency advisory lock (same adult, same operation, resource and key; it decides nothing);
2. after that wait, the request's own authentication context first, then `child:record` on current facts;
3. for caregivers, their own membership row and then their own grant row `FOR SHARE` (the order of a removal or revocation);
4. the child row `FOR SHARE` through `teka_learning_lock_child` (an owner archive or enrollment change holds it `FOR UPDATE`; R65);
5. a fresh re-read of the context and the child facts after these waits, re-decided as a new request;
6. only then the stored replay;
7. session writes only: the session row `FOR UPDATE`, then context and facts re-read again before any version check, semantic replay or answer; then the semantic slot check before any binding, and the binding, the event, the version update, the audit (ids only) and the idempotency record;
8. corrections only: the per-chain advisory lock (household, child, curriculum revision, competency), then context and facts re-read again before the target's state is read; then the insert, the audit (ids only) and the idempotency record.

A standalone (spontaneous) observation locks no session row.

**Refusals.** Every refusal rolls back all writes, including idempotency and the success audit.

**Exactly once.** A partial UNIQUE on (`session_id`, `activity_index`) WHERE `activity_done` is the backstop. An exact semantic replay answers 200 with zero mutation. A conflicting date or source answers 409.

**Browser rule.** In the browser, every learning recording is a frozen intent (same key, path and body). It is released only by a runtime-shaped success or a known 4xx problem; anything else is an unknown outcome (C4-UNSHAPED-MUTATION-SUCCESS, C4-UNKNOWN-OBSERVATION-KEY-DISCARD).

**Concurrency proofs.** Concurrency is proven by Claude's lock-based real-PG barrier tests, which are part of the 530 real-PG suite, and by Root's earlier actual-HTTP race proofs. True concurrent revocation is covered by those earlier Root proofs and the full PG suite. It is not re-proven by the C4 HTTP oracle (§13).

## 9. Append-only observations, corrections and guards

**Dimensions.** An observation has four independent dimensions:

- concept;
- comprehension;
- production;
- help.

It also has an evidence scope, a kind (lesson / spontaneous), an `observed_on` date, `recorded_at` from the database clock, and an optional private note (at most 280 Unicode code points, not UTF-16 units: an emoji outside the BMP counts one, as SQL `char_length`; never in audit, logs or problem bodies). At least one dimension must be observed.

**Dates.** `observed_on` is not in the future and at most 14 days back, inclusive. This is not the session rule: there is no enrollment-opening bound (a genuine observation from before joining Teka, inside the window, is accepted) and no seven-day or other formal spacing gate (same-day and next-day observations are ordinary).

**Guards.** French comprehension and French production are independent dimensions; neither is derived from the other. On a non-language objective, an answer in English (or a mixed answer) can still show the concept. Only a language-guarded objective (domain LNG) requires an authentic French production claim, words or a sentence, before the concept can be « demonstrated ». On a context-guarded competency, « demonstrated » needs authentic evidence. The concept is never lowered or derived from the production value.

**Corrections.** A correction is a new row that supersedes exactly one committed target of the same child, household, curriculum revision and competency (and so the same level); another child's or unknown target is 422 `correction_other_child`, another competency 422 `correction_other_competency`. There is no fork (partial UNIQUE: a target already superseded is 409, except the same adult's identical correction, a 200 replay with nothing written) and no cycle (the runtime cannot write `id`). Corrections of one chain serialise on an advisory lock. A correction keeps its target's revision and level and is not checked against the current enrollment, so an old PS observation stays correctable after the move to GS. It still requires `child:record` on current facts, an active (non-archived) child and the same date guards.

**Standalone entry.** Spontaneous observations have an entry point that does not depend on lesson availability (C4-SPONTANEOUS-OBSERVATION-ENTRY-MISSING). Root's canonical proof on the real Kinshasa date 2026-10-28, with no fixed clock: the Today page with an unpublished lesson has a disabled Start, the spontaneous form's error summary takes focus on keyboard submission, and one save gives 1 observation, 0 sessions, 0 events, 0 exposure and no mastery ([canonical standalone](docs/phase3c/evidence/codex/final/codex-c4-canonical-standalone-ui.json); screenshot `codex-c4-final-canonical-unpublished-360.jpg`).

**Pending correction kept.** A correction aborted before reaching the server is shown as an unknown outcome; « Vérifier » keeps it; another form's save does not drop it (C4-PENDING-CORRECTION-COUNT-REMOUNT). Root checked this in the actual UI and PostgreSQL: 4 rows before; nothing stored by the abort; after the other form's save and one retry, 6 rows, with exactly one correction and one independent spontaneous record ([pending correction](docs/phase3c/evidence/codex/final/codex-c4-pending-correction-remount-after-fix.json)).

## 10. Statistics C1–C14: exact meaning

All figures are per child. Each read runs after `child:read`, in one read-only snapshot, under the household predicate and FORCE RLS, with `no-store`. There is no score, percentage, mastery, streak, ranking, sibling comparison or platform aggregate.

| Id | Meaning |
|---|---|
| C1 | Distinct ACTUAL local dates with an `activity_done` in the period (« Journées d’apprentissage ») |
| C2 | Sessions closed `completed` in the period, by close date (all REQUIRED activities done) |
| C3 | Two counts: sessions CURRENTLY open (in progress or paused) whose latest actual event date is in the period, and sessions closed `ended_partial` in the period. The open count uses the current status; it is not a reconstructed historical status |
| C4 | Distinct DONE slots by done date; a skip never counts |
| C5 | Sum of optional self-reported minutes of closed sessions (NULL when none, never 0), plus how many sessions declared it |
| C6 | Monthly rows by Africa/Kinshasa month of the actual date; the current month, or a month cut by the chosen dates, is marked « partiel ». An explicitly selected month is exactly one row, a zero-activity row when it is empty. A date range starts no earlier than the child's own history or earliest enrolled academic year (whichever is first) and ends no later than the current month, so it may include empty months of that span but never pads centuries or future months. With no period and no history there is no row (C4-EMPTY-MONTH-RANGE) |
| C7 | First-EVER exposure in the period: a competency linked to an activity actually DONE (a catch-up counts through its PINNED source activity) through the versioned `lesson_activity_competency`; planned tags never count |
| C8 | Exposure in the period on a date after the first exposure |
| C9 | The distinct count of the union C7 ∪ C8 (a competency in both counts once) |
| C10–C12 | Per dimension, the latest EFFECTIVE observation as of `asOf`, with its date and the effective count |
| C13 | Effective observations in the period by `help` |
| C14 | The complete keyset history with correction labels qualified by the period end (C4-HISTORY-CURRENT-ASOF-LABEL) |

**Rules.**

- **Actual, planned and ingestion dates.** Statistics use actual local dates (`actual_local_date`, `observed_on`). `planned_date` is display only. The ingestion timestamps (`ingested_at`, `recorded_at`) are never used as dates.
- **As-of.** `asOf` is the selected `to` date, or the end of the selected month, or, with no end, the learning « today » (Africa/Kinshasa). An observation is effective as of `asOf` unless a correction **dated** on or before `asOf` supersedes it (C3-ASOF-CORRECTION-DATE). Superseded rows are removed **before** any dimension is read and before `not_observed` is skipped, so a superseded value never comes back.
- **No ghost exposure.** Only DONE activities create exposure. Observations, skips, planned tags and an unpublished day create none. Root's canonical proof: 1 observation, 0 exposure.
- **Unknown versus zero.** « non observé » is unknown, never a zero. C5 with no declaration is NULL, not 0. A zero-activity C6 row counts learning days, activities and sessions (0 is a real count for that month); it says nothing about observations or minutes, which stay unknown when absent. The default view of a child with no history has no month row at all, which is distinct from both.
- **Domain filter.** `domain` narrows C7–C14 only (`domainApplies` flags). C1–C6 describe sessions whatever the domain, and the UI says so (« Toutes les séances, quel que soit le domaine choisi »).

## 11. Parent UI, Direction A and responsive behaviour

**Pages.** Server-authorised RSC pages, all `no-store`:

- `/app/aujourdhui`;
- `/app/calendrier`;
- `/app/enfants/{id}/lecon/{level}/{date}`;
- `/app/enfants/{id}/seance/{sid}`;
- `/app/enfants/{id}/progression`.

The displayed household never authorises (R44). Each child page displays the child's own household.

**What the pages show.**

- **Today:** today's slot facets. When nothing is published: « Leçon en préparation … Rien n’est en retard ».
- **Catch-up:** offered as a choice (« jamais une dette »).
- **Guided lesson:** goals, blocks, materials, pause/resume, done/skip and the end-of-session observation form.
- **Session page:** planned date, session day, activities-done day and close day, shown separately.
- **Progress:** C1–C14 with expandable definitions, month and domain filters, histories and the standalone observation form.

Fictional lessons always carry the data-derived « [FICTIF] exercice local de test … non approuvée par la propriétaire du contenu » banner.

**Direction A.** Root compared the actual pages with the accepted Direction A tokens and prototype: the same warm ivory and forest palette, serif headings and cards. They are not pixel-identical, and they were not redesigned.

**Layout.** On mobile, a household with many long sibling names stacks them and needs vertical scrolling. No "all actions above the fold" claim is made.

**Root's actual IAB check.** 24 page-width checks, 6 views at 360 / 390 / 768 / 1440, all PASS with no horizontal overflow ([final browser widths](docs/phase3c/evidence/codex/final/codex-c4-final-browser-widths.json)).

Approved screenshots (all fictional; captions in the [copy manifest](docs/phase3c/evidence/codex/final/COPY_MANIFEST.json)):

| View | File |
|---|---|
| Canonical Today, unpublished, 360 px | [`codex-c4-final-canonical-unpublished-360.jpg`](docs/phase3c/evidence/codex/final/codex-c4-final-canonical-unpublished-360.jpg) |
| Guided lesson (fixture), 768 px | [`codex-c4-final-guide-768.jpg`](docs/phase3c/evidence/codex/final/codex-c4-final-guide-768.jpg) |
| Completed PS session (fixture), 390 px | [`codex-c4-final-ps-session-390.jpg`](docs/phase3c/evidence/codex/final/codex-c4-final-ps-session-390.jpg) |
| Progress GS « Séances » (fixture), 1440 px | [`codex-c4-final-progress-gs-1440.jpg`](docs/phase3c/evidence/codex/final/codex-c4-final-progress-gs-1440.jpg) |

The calendar 390 px capture is not curated: a sticky element beyond the viewport made it a capture artefact.

## 12. Authorisation and privacy findings

**Authorisation.**

- Every learning read and write is authorised on current facts: `child:read` for reads; `child:record` and an active (non-archived) child for every write.
- **Write eligibility.** Session writes (start, events, pause, resume, complete) and NEW observations additionally need the child's open enrollment: a new observation is about a competency of that enrollment's level, in the sealed curriculum revision of its year. CORRECTIONS are different: they keep the original target's child, household, curriculum revision, competency and level, and are not checked against the current enrollment, so an old PS observation stays correctable after the move to GS. A correction targets one committed observation, append-only, with no fork and no cycle, under the same date and permission guards (§9).
- Unreadable or other-tenant ids answer 404.
- A read-only caregiver's write answers 403.
- **Authentication session versus authorisation.** A request whose own authentication session expired or was revoked (including while it waited on a lock) answers 401 `unauthenticated`, checked first, before any domain answer or private detail. A caregiver membership removal or grant revocation is different: the facts are re-read after the wait and the request is denied on those current facts by the ordinary policy answer (403 or 404), not a blanket 401. In both cases nothing is written and no private state is returned; a write that waited never leaks a private `currentVersion` (Root's actual-HTTP revocation proofs, `codex-c2-auth-after-fix.json`, private).
- Fixture content is refused outside disposable `teka_test_*` / `teka_e2e_*` databases, both by a trigger and on the read path.
- The runtime has no content-write privilege.
- **Staff.** A staff role alone grants no access to any child's private learning data. Parent access is decided only by a legitimate explicit household membership (owner) or a current per-child grant (caregiver), whatever other role the adult holds. Separately, privileged staff functions stay disabled (`STAFF_FUNCTIONS_AVAILABLE=false`).

**Privacy findings closed in 3C.**

- C3-R41-PRIVATE-CONSTRAINT-ORDER.
- C3-CURSOR-CALENDAR-VALIDATION: impossible cursor or date values give 422/404 before SQL, never 500.
- C4-GUIDE-DATE-FORMATTER-500.
- C4-RUNTIME-INVALID-INSTANT: every learning instant is checked by `isLearningInstant` before any formatter.
- C4-SOURCE-CODEFRAME-PRIVATE (R72): Playwright copied spec source lines that contained a registered fictional name into failure code frames. Private fictional values now live in a data module, and a gate control proves the mechanism under both reporters.

**Bounded private-data checks.** These are known-value scans, not a universal proof:

- Browser artifacts: 2101 registered values, 0 hits.
- Real-PG artifacts: 4585 registered values, 0 hits.
- Logs: 131 known private values in the actual C PostgreSQL, both app and Mailpit logs, with 0 whole-value and 0 eight-character-prefix hits ([log privacy](docs/phase3c/evidence/codex/final/codex-c5-log-privacy.json)).
- Committed evidence: Root text-scanned the copied evidence for 69 known values, with 0 hits.

No raw private credential, Root identifier, note, event or cursor is written in this report or its images.

## 13. Independent PG and HTTP verification and provenance

**Root's statistics oracle.** Root compared actual HTTP C1–C14 answers, plus every paginated C14 history, field by field with its **own** plain-Python reference ([`reference-progress.py`](docs/phase3c/evidence/codex/final/reference-progress.py), Root-authored independent oracle evidence; not application or test code). The reference reads raw PostgreSQL rows for 9 fictional children × 5 actual-date periods × 3 domain choices: **3279 / 3279 field checks PASS** ([stats HTTP](docs/phase3c/evidence/codex/final/codex-c4-stats-http-after-fix.json)). The ten-table learning zone was unchanged.

**Provenance.** This oracle ran on the live C4 r2 images (`69bade…` / `fadc…`) built from the whole 382-file source `45404086…`. All 150 API, server, statistics-contract and guide-page files are byte-identical through `227fb4c1…` and the final `51dbbd38…` (Root's 150-file hash map: [backend continuity](docs/phase3c/evidence/codex/final/codex-c4-final-backend-continuity.json); see also the [final gate](docs/phase3c/evidence/codex/final/codex-c4-final-gate.json) `sourceScope`). It is therefore **not** a run on the whole `51dbbd38…` runtime.

**Read boundaries.** 45 / 45 real HTTP scope, strict-query and C6 bound checks pass ([read boundaries](docs/phase3c/evidence/codex/final/codex-c4-read-boundaries-after-fix.json)). One initial harness expectation was wrong: the historical alias `gs_revoked` currently holds an ACTIVE record grant (confirmed in SQL), so the probe expected 404 where 200 is correct. The expectation was corrected without any database change, and the failure is preserved ([harness failure](docs/phase3c/evidence/codex/final/codex-c4-read-boundaries-harness-assumption-failed.json)).

**Guide route.** 7 / 7 boundary cases pass, all `no-store` ([guide route](docs/phase3c/evidence/codex/final/codex-c4-guide-route-after-fix.json)).

**Full real PG (Root).** 530 / 530 in 31 files, 237.41 s, 4585 registered values and 0 hits ([independent PG](docs/phase3c/evidence/codex/final/codex-c5-independent-pg.json)). This ran on the whole 227 snapshot (`227fb4c1…`) before the E2E-only fixes. Production and PG code are byte-exact through the final `51dbbd38…`, and the 227 tag is kept.

**Integration privacy gate.** 47 / 47 in each outer environment (default and GitHub), with both reporter modes inside each ([integration privacy](docs/phase3c/evidence/codex/final/codex-c5-integration-privacy-summary.json), [server gates](docs/phase3c/evidence/codex/final/codex-c5-server-gates.json)).

**Runtime.** 20 / 20 hardening checks pass on both C apps: app user only, no admin or migrator env, non-root UID 1000, read-only filesystem, all capabilities dropped, no-new-privileges, loopback ports, no source bind ([runtime](docs/phase3c/evidence/codex/final/codex-c4-final-runtime.json)).

The healthy images `a3bae1e15a6e243890ec47b6b0808b81dbeef96847d62b443f3b3d25d76ceafe` (canonical) and `9834c4ea24a99483bc6e6f0244fee690c21deeaee11f2c9b663f3c3da9c0b94f` (fixture) were built from the WHOLE 227 source. Their 267 production files are unchanged in the final `51dbbd38…` (application map `798079a31b0fe21bf0d335aa84c335bad87c94e11d06fd63c176a06fad82b97f`; Root's 267-file hash map: [frozen reviewed application map](docs/phase3c/evidence/codex/final/codex-c5-frozen-reviewed-application-map.json)). They were **not** rebuilt from the whole `51dbbd38…` digest.

**Database state now (not reset, reseeded, re-clocked or deleted):**

- **Canonical `teka_dev`:** 15 fictional observations in total (including Root's canonical child, 0 → 1), 0 sessions, 0 events, 0 bindings, 0 lessons, 0 packages, 0 publications, 0 owner decisions.
- **Fixture database:** 8 sessions, 9 bindings, 35 events, 17 observations, 9 Root children, the fixture clock at 2026-10-23, 30 fictional lesson revision rows, 6 published fixture pointers (current revision 5) and 0 owner acceptances.

Claude's own tests used other disposable databases.

## 14. Unit, integration and E2E counts, failures and source tags

| Suite | Root (independent) | Source tag |
|---|---|---|
| Type, lint, production build | pass (exit 0) | whole `51dbbd38…` |
| Unit | 419 / 419 (18 files) | whole `51dbbd38…` |
| Full E2E | 80 / 80, 0 skipped / unexpected / flaky, 14.1 min; privacy gate 47 / 47; 2101 registered, 0 hits | whole `51dbbd38…` ([client final](docs/phase3c/evidence/codex/final/codex-c5-independent-client-final-sanitized.json), [snapshot provenance](docs/phase3c/evidence/codex/final/codex-c5-final-client-snapshot-provenance.json)) |
| Real PG | 530 / 530 (31 files), 4585 registered, 0 hits | whole `227fb4c1…` (production/PG unchanged to final) |
| Integration privacy gate | 47 / 47 per outer environment | `227fb4c1…` |
| `npm audit` (full and `--omit=dev`) | exit 1: 4 moderate, 0 high, 0 critical (accepted R28) | `227fb4c1…` |
| `npm ls` | 30 top-level, 0 problems | `227fb4c1…` |

**Failures kept, not called PASS.**

- **Root's first full browser run on `227fb4c1…`: FAILED,** 77 passed / 1 failed / 2 did not run of 80, with 2 scrubbed artifact hits among 2054 registered values, at `learning.spec.ts:469` ([first failure](docs/phase3c/evidence/codex/final/codex-c5-independent-browser-first-failure.json); R72).
- **Fixes were in the tests only:**
  - f04 corrected the source code frame privacy and isolated the read fault;
  - f05 put the cleanup in `finally`.

  Claude then ran, in the C tools container, learning 8 / 8 and the affected case 5 / 5 with zero retries, each with 0 hits.
- **Root's final full run: 80 / 80,** as above.
- **Earlier native self-check failures** (artifact hits, wrong test expectations, quota stop, host-browser mismatch) stay in the private receipts.

**Claude's self-checks (not Root QA)** are recorded per batch in [`docs/phase3c/BATCH_3C1.md`](docs/phase3c/BATCH_3C1.md)–[`BATCH_3C4.md`](docs/phase3c/BATCH_3C4.md). The last ones were privacy gate 47 / 47, unit 419 and learning E2E 8 / 8.

## 15. Actual browser, axe and limits

Root's full run contains 248 axe/layout audits, all with 0 axe violations and 0 overflow rows ([client final](docs/phase3c/evidence/codex/final/codex-c5-independent-client-final-sanitized.json)). That includes learning 32 (8 screens × 4 widths, no media) and MFA 12 (no media).

**Root's actual IAB checks (fixture and canonical C apps):**

- **Widths:** 24 / 24 page-width checks (§11).
- **Pending correction, aborted before the server:** 4 rows before and none stored by the abort. After « Vérifier » and another form's save (5 rows), the draft, key and UI stayed locked. One retry stored exactly one correction (6 rows). Checked in both UI and PG.
- **Synthetic month-13 row after a genuine GET 200:** a LOCAL history error, with the page and form still usable. After clearing the interception and retrying, all 6 actual rows came back ([invalid history](docs/phase3c/evidence/codex/final/codex-c4-invalid-history-browser-after-fix.json)). One first, cancelled interception setup attempt was cleared and recovered; it is not a product failure.
- **GS optional completion and canonical spontaneous entry:** as in §7 and §9.

**Limits.** Everything ran in Chromium only: Playwright Chromium 1248 and the in-app browser, at virtual viewports. There was no Safari, Firefox, real device, native zoom, OS text scaling or screen reader. Back/forward-cache behaviour is covered only by simulated page-lifecycle events plus ordinary away/back navigation where it was previously tested; actual BFcache retention is not established (R53). **No WCAG conformance or certification is claimed.**

## 16. Actual GitHub exact-head CI

**Run A (implementation head): SUCCESS.** Root independently verified the completed run through the GitHub API, the job log, the head pin and the remote branch head, and wrote the authoritative receipt ([exact-head CI](docs/phase3c/evidence/codex/final/codex-c5-implementation-exact-head-ci.json), `PASS_ACTUAL_EXACT_IMPLEMENTATION_HEAD_CI`, 2026-10-28 00:43 UTC; metadata summary only, no raw job log or artifact committed).

| Item | Actual value |
|---|---|
| Head SHA (full) | `de4fb7b3d8dceb04605feaaacfada61499fe8e3d` (local head = remote branch head = run head) |
| Branch | `codex/phase3c-learning-engine` |
| Run | [40607242298](https://github.com/ipanga/teka_edu/actions/runs/40607242298), attempt 1, workflow `quality` |
| Job | `122549688089`, conclusion `success` |
| Steps | all 23 completed with `success` (checkout, pedagogy baseline, Node 24.22.1, ephemeral secrets, lockfile install, PostgreSQL error-log privacy, security audit, typecheck, lint, unit, clean migrations + idempotent re-run, curriculum import + verified re-run, integration, production build, integration privacy gate, end-to-end, result summaries, and the setup/post/cleanup steps) |
| Unit | 419 passed, 0 failed (18 files) |
| Integration (real PostgreSQL 17, RLS as `teka_app`) | 530 passed, 0 failed (31 files); 4585 registered values, 0 artifact hits |
| Integration privacy gate | 47 / 47 (23 default + 24 GitHub) |
| End-to-end (Chromium) | 68 expected, 68 passed, 0 skipped, 0 unexpected, 0 flaky (888.5 s); 2099 registered values, 0 artifact hits |
| Browser privacy gate | 47 / 47 (actual logged gate PASS) |
| a11y/layout rows | 208: 0 axe violations, 0 overflow rows, 0 unnamed controls (account 64, children 40, invitations 60, learning 32, MFA 12) |
| Security audit step | success at the high/critical threshold: 4 moderate, 0 high, 0 critical (not a zero audit; no OS image scan; R28) |
| Pedagogy step | success; the 3 pinned-PDF hashes SKIPPED remotely (no PDF cache in CI) and verified locally, 3 / 3 (§4) |
| Summary artifact | id 12782199018, 14740 bytes, digest verified by Root; not committed |
| Source | 384 files, `51dbbd38e91b9bf5e75d6514d072871b3037b23993a6f29a1447501748f6282f` |

**Local versus remote counts.** The workflow (`.github/workflows/quality.yml`; quality only, `permissions: contents: read`, no deployment job and no VPS credential) omits the 12 global visual cases of `visual-a11y.spec.ts` and their 40 audit rows, so the remote 68 E2E and 208 a11y rows equal Root's local 80 minus 12 and 248 minus 40. The CI list includes `learning.spec.ts`. The remote counts are kept separately and are not relabelled as the local ones.

**Closure method (outside this file).** This report is committed after run A's actual success and Root's documentation review. Root then observes the actual CI of that exact final documentation head (run B) and records it out of band, in its final reply and receipt. This file cannot verify its own commit and never cites its own commit SHA or run B; it claims no result for run B.

## 17. Remaining mandatory pre-production security risks

None of these is resolved by Phase 3C, and none was worked around by unrelated changes. Ids refer to [`docs/RISKS.md`](docs/RISKS.md).

- **Legal and privacy (R12, R21, R30):** child-data law review, controller identity, hosting and transfer rules, retention of aggregates, and final legal texts with recorded consent.
- **Trusted proxy and abuse buckets (R25, R48):** the fixed local client bucket and local-grade domain limits. There is no production abuse-prevention claim.
- **Timing (R34):** enumeration-safe content is tested, but response timing is not measured or equalised.
- **Password list (R27):** a maintained, licence-checked local blocklist is still needed.
- **Retention (R31):** no purge jobs exist. Opaque rate rows and expired sessions and verifications accumulate, legacy raw-key dev rows stay unpurged, and no old secret is claimed purged.
- **Dependencies (R28):** 4 moderate tooling advisories (drizzle-kit → esbuild chain) remain in both audit graphs, and no OS image scan was performed. In the actual runtime images, all 82 package manifests were checked in each, and the 4 advisory-chain packages are ABSENT ([runtime packages](docs/phase3c/evidence/codex/final/codex-c5-actual-runtime-audit-packages.json)). That is not a production 0-audit or an OS scan.
- **Devices, browsers and AT (R9, R17, R29):** real devices, Safari, Firefox and assistive technology are still to be tested.
- **SMTP deliverability (R55):** no production provider, SPF/DKIM/DMARC or monitoring.
- **Real BFcache (R53):** simulated page-lifecycle events plus ordinary away/back navigation (not a real BFcache restore) were tested. Actual BFcache retention is not verified, and no Safari, Firefox, device or AT behaviour is claimed.
- **Manual operator identity (R54):** a written verification procedure is required before any real staff account.
- **E2E secret-guard shape limit (R52), open:** the guard registers secrets by known field and by shape only. A specific known gap remains: an all-letter recovery code embedded inside a longer JSON sentence under an unexpected key would not be shape-registered. Any future change to one-time answer contracts must extend the guard. The 3C source-code-frame fix (R72, §12) does not close R52.
- **RLS as defence in depth (R36, R37):** RLS does not defend against a compromised runtime or credentials, and the SECURITY DEFINER helpers are a single point of trust.

## 18. Deferred and out of scope

These were not built in 3C, and none is authorised:

- monthly lesson authoring or generation;
- automatic publication, an editorial or publishing UI, and owner-approval tooling;
- staff functions (`STAFF_FUNCTIONS_AVAILABLE=false`);
- the Superadmin dashboard and global child-derived analytics;
- native Flutter clients;
- private offline PWA data;
- Phase 3D / 4;
- any production deployment, VPS, legacy import or deletion.

Accepted historical reports, pedagogy files, prototypes and evidence stay frozen.

## 19. Recommended next phase (recommendation only)

This is a recommendation for the owner. It is not an authorisation and not an implementation.

The natural next step is the **first monthly lesson package** under [`docs/pedagogy/MONTHLY_APPROVAL_PROTOCOL.md`](docs/pedagogy/MONTHLY_APPROVAL_PROTOCOL.md): PS and GS together, owner acceptance bound to the manifest, and the minimal editorial publication path it needs. The learning engine could then serve real, owner-accepted content.

Separately, the pre-production blockers of §17 need their own planned workstream before any public use. Both need explicit owner decisions.

## 20. Verdict

**Scoped local technical verdict: PASS WITH BLOCKERS (local development).**

- **PASS (local):** every authorised Phase 3C local feature is implemented. Root's independent final local QA passes on the final source, as summarised in §1 and §13–§15, and all 16 known C4 findings are closed. The actual exact-head CI of the implementation head `de4fb7b` succeeded (run 40607242298, job 122549688089; §16).
- **WITH BLOCKERS:** the mandatory pre-production gates of §17 remain open. No production or pre-production use is authorised.
- **Closure outside this file:** after Root's review of this documentation, the reviewed documentation commit is pushed, and Root verifies the actual CI of that exact final documentation head (run B) out of band. This file makes no claim about run B.
- **Owner acceptance: PENDING.** This is not owner acceptance. **Stop after 3C:** no further phase starts without explicit owner approval.
