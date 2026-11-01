# Phase 3E B/C/D — Testing: what ran, what is prepared

*Status 2026-10-31 (Native10):* the exact implementation-head CI on `2e54e73…` succeeded (§1g); earlier sections keep their dated,
source-bound results.

Dated 2026-10-30. Results on this source are kept separate from earlier phases' evidence and from each other.

## 0. History of the B/C/D source checks

- **Native05 (Root gate 05)** authored B/C/D and ran pinned typecheck, lint and full unit (**30 files / 700 tests PASS**; earlier
  failed runs kept). It then **exited 1 on the Claude Max five-hour quota before writing its delivery**; no Native05 delivery or
  manifest exists. Root independently captured the partial source (`native05partial-file-manifest.json`, private) — a capture, not
  a Native delivery or completion claim.
- **Native05b (Root's SOURCE-ONLY correction gate)** corrected nine findings (closed partial-schema fallback, no automatic re-binding
  of copied seal values, bracketed-marker policy on the effective rules/2 path, stored server-hashed review documents, actual
  observation priorities in the overview, redacted operator failures and masked address entry, truthful seal dry run / no false
  "already sealed" / synthetic rehearsal participation, stale-presentation and proof tests, documentation) and completed the
  delivery. Migration 0022 was amended in place; it has **never been executed**.
- **Root's independent checks on the Native05b source (Root verification, not owner acceptance):** Root's original Node / Zod harness
  26 463 assertions PASS (426 slots, 19 legacy refusals, 1 262 eligible singles, 51 consolidation pairs; ordinary-FICTIF and
  bracketed-marker checks), its captured-source negative control failing at the intended uppercase-FICTIF assertion; Root's fake
  terminal / error checks under pinned Node 24.22.1, 20 assertions PASS (redaction, hidden entry, Ctrl+C and partial-input EOF
  cancellation). No SQL. Root accepted the scope-derived shell strip and found one concrete print defect (next item).
- **Native05c (Root's narrow SOURCE-ONLY A4 gate)**: a rehearsal lesson preview printed on the fixture's named page `ed-fictif`
  (FICTIF in the margins of every page, beside the inline ESSAI stamp). It now prints on its own `ed-essai` page (ESSAI SYNTHÉTIQUE,
  simulated decision, no genuine acceptance in both margins and the page numbering), selected from the stored revision data; the
  fixture page is byte-identical; genuine content stays on the ordinary A4 page. SQL, snapshot and journal unchanged.

- **Root's checks on the Native05c source (Root verification reported in Root gate 06, not owner acceptance; separate from the
  earlier gate-05 A proofs, which stay as recorded):** Root's original Node harness 26 463 assertions, pinned terminal / error 20
  assertions and a captured-source negative control PASS, and a NEW set of Root private deliberate-defect controls on that source
  (`root-bcd-sensitivity`, source SHA-256 `78f44f80…`, no database): **11 / 11 mutants caught**. Source checks, not PostgreSQL or
  browser evidence.

## 1. Actually run in Native05b (pinned E toolchain: Node 24.22.1 / npm 11.19.1 in the E tools container; source checks only, no SQL)

| Check | Result |
|---|---|
| `next typegen` | PASS |
| typecheck (`--incremental false`) | PASS at run 2 (run 1 FAILED: 1 overload error in the new `scripts/operator/tty.ts`, log kept; narrow fix) |
| lint (0 warnings) | PASS at run 2 (run 1 FAILED: 6 errors, all in the new test file, log kept; test-only fixes) |
| full unit | **31 files / 741 tests PASS** at run 2 (run 1: 1 failure, a test-extraction mistake in the new test, log kept; test-only fix) |
| new `tests/unit/phase3e-corrections.test.ts` | 41 / 41 (inside the full run) |
| accepted pedagogy baseline (`tools/pedagogy/pedagogy.py check`) | PASS |

Final confirmation runs after the last edit are recorded in the private Native05b delivery.

## 1b. Actually run in Native05c (same pinned E toolchain; source checks only, no SQL)

The new `tests/unit/phase3e-print.test.ts` (selection of every scope, the byte-identical fixture page, the rehearsal page's margin
boxes, the page wiring, the accessible screen notice) runs inside the full unit suite. The actual results, with every first
failure kept, are recorded in the private Native05c delivery.

## 1c. Actually run in Native06 and Native06b (2026-10-30; E stack, PostgreSQL 17.11, pinned Node 24.22.1 / npm 11.19.1)

**Native06 (Root runtime gate 06): the rolled-back compile of 0022 `4db413c6…` FAILED** at statement 37 of 68 (SQLSTATE 42601,
`scanner_yyerror`): in `teka_editorial_decision_scope_guard()` an unparenthesised `CASE … THEN … END` inside a PL/pgSQL `IF`
condition was cut at its first top-level `THEN`. ROLLBACK restored every captured catalog, row and journal fact; nothing was committed.
That sentence of §0 (« never been executed ») is superseded from this date.

**Native06b (Root gate 06b):** Root approved, BEFORE execution, exactly two added characters (parentheses around that `CASE`, SQL lines
795–796; same mapping, predicates and NULL semantics). 0022 is now `6f49244a…` (120 612 B); snapshot `6de06f23…` and journal `5ecd1707…`
unchanged. Results on this source, in order (every first failure kept in the private Native06b logs):

| Step | Result |
|---|---|
| Rolled-back compile of the exact 0022 on a new disposable database after the frozen 22-migration prefix | **PASS**: 68 / 68 statements; the exact expected catalog delta (13 functions added, 2 removed, 15 bodies replaced, 1 comment, 10 triggers, 10 columns, 10 + 2 constraints, 1 index, 2 types; roles, memberships, default privileges, `pg_control_system` ACL, schema and database ACL unchanged); after ROLLBACK all 20 fact categories byte-identical. (Run 1 failed on the private helper's own wrong expectation of the owner's EXECUTE on the two re-created editor definers; corrected and tightened to the exact ACL, first failure kept) |
| **First COMMITTED apply of 0022** | 2026-10-30 05:24:31 UTC, retained empty Root QA database `teka_test_root3e_n06b_8eae76e6`: 23 / 23 migrations, journal row 23 = `6f49244a…`; accepted sealed curriculum; sealed `canonical_rehearsal` before any account. **From then on 0000–0022 (46 SQL / snapshot files) and the 23-entry journal are FROZEN**; any later SQL change is a forward 0023+, Root-reviewed before execution |
| typecheck / lint / full unit | PASS / 0 warnings / **32 files, 748 tests PASS** (rerun after the test fixes below: see the private delivery) |
| Full real-PostgreSQL integration (`npm run test:integration`) | run 1: **695 passed, 1 failed, 2 not run** (37 files, 468 s). (a) `rls/isolation.test.ts`: the exact table inventory lacked the new `database_purpose` table: narrow test fix, the table is named explicitly and added to the runtime « never writable » check (19 / 19 on rerun). (b) `curriculum.test.ts` « test-only write hooks are refused on the canonical database »: its `beforeAll` opens the stack's canonical database (`teka_dev`), which does not exist on the E cluster and is not created in this gate; its 2 tests did not run (environment precondition, no change made; they run in CI on `teka_ci`) |
| Integration privacy sentinel gate | PASS |
| Production build; mail-bundle scan; pedagogy baseline | PASS; 0 client marker hits, 0 server files with the Resend SDK; PASS |
| `npm audit` (full and `--omit=dev`) | 4 moderate (drizzle-kit → esbuild), 0 high / critical: unchanged from R28, no forced fix |
| Default E2E (CI file list) | **73 / 73 PASS** (13.8 min), privacy gate PASS, artifact scan 0 hits |
| Fixture-editorial E2E | **2 / 2 PASS** (4.5 min), privacy gate PASS, 0 hits |
| Canonical-rehearsal E2E | **2 / 2 PASS at run 4** (1.9 min), privacy gate PASS, 0 hits. Runs 1–3 failed on three test-only defects, each fixed narrowly: the Superadmin check navigated before its MFA sign-in had completed (now waits, and also asserts the page itself is `/pedagogie` with the closed-area text; the 403 expectation is unchanged); files were written into a not-yet-created `outputDir` (now `testInfo.outputPath`); an ambiguous label locator (`Contrôle`, now exact). The multipage A4 synthetic PDF (6 pages) is kept privately for Root's page-by-page reading |
| Retained databases | the A Root database (22 migrations) and the new Root QA database: identical fingerprints before and after every suite |

These are local disposable-database results, not owner acceptance and not CI.

**Root's independent checks on the Native06b results (Root gate 07; Root verification, not owner acceptance):** a read-only
PostgreSQL review of the frozen 0022 on the retained Root QA databases, **13 159 assertions PASS** over 13 234 counted migrator SQL
reads plus actual READ ONLY application-role permission probes (426 valid slots / 19 legacy consolidation refusals; 1 278 ordinary
« FICTIF » positives / 852 bracketed-marker refusals / 426 legacy uppercase refusals; restricted role metadata, the 9-argument
2-default declarer, narrow column ACLs, 4 actual application denials; all 59 table counts unchanged, nothing written). Root also
rendered and actually viewed all six pages of the Native06b run-3 rehearsal PDF: A4, margins, complete activities / media /
provenance, ESSAI headers / footers / numbering on every page, no « FICTIF », no address, nothing outside the page, no clipping —
PASS, with ONE wording finding (next section).

## 1d. Actually run in Native07 (2026-10-30; Root gate 07; same E stack and pinned toolchain; no SQL / schema change)

**Root's finding E-DRAFT-BANNER-AUTHORIZATION** (page 1 of the run-3 PDF): a DRAFT preview, printed before any decision, carried the
shared rehearsal banner « … autorisée par une décision simulée … », i.e. it claimed an authorisation that did not exist yet. The
rehearsal branch of `src/components/learning/FixtureBanner.tsx` now says, state-neutrally, « leçon synthétique de répétition, jamais
approuvée par la personne responsable du contenu : toute décision la concernant n’est qu’une simulation » — true before and after a
simulated decision. Detection (stored origin + title), the fixture branch, genuine content (no banner) and every role / MFA /
publication / SQL behaviour are unchanged. The existing rehearsal E2E now proves, at the draft preview: the « Brouillon » state, NO
decision row, the exact new notice and no « autoris… » in it; and the same notice on the family view after the simulated decision.

| Check | Result |
|---|---|
| typecheck / lint / full unit | PASS / 0 warnings / **32 files, 748 tests PASS** |
| Canonical-rehearsal E2E, run 1 | **FAILED** (kept): the suite serves the stack's existing production build, not yet rebuilt after the edit, so the server still rendered the OLD banner — and the new draft assertion caught the old « autorisée par une décision simulée » wording (the check detects the defect) |
| Production build, then canonical-rehearsal E2E run 2 | **2 / 2 PASS** (both tests, no retry / skip, no weakened assertion), privacy gate PASS, 948 registered values / 0 artifact hits. New labelled synthetic A4 PDF (6 pages, SHA-256 `0a429d53…`) kept privately for Root's page-by-page reading |
| Mail-bundle scan of that final build | 41 client / 1 637 server files, 0 client marker hits, 0 server files with the Resend SDK |

The default (73) and fixture (2) suites were not rerun: the change touches only the rehearsal branch of the banner (fixture and
genuine branches byte-identical) and the rehearsal spec.

**Retained SYNTHETIC rehearsal browser environment (authorised by Root gate 07).** On the E cluster only:
- `teka_e2e_editorial_rehearsal` (strictly disposable; it had never existed) was created with the reviewed guarded helpers — the same
  steps as `operator:prepare-rehearsal-db` WITHOUT its `ensureRoles` (the gate forbids editing roles; the roles were only read) —
  exact frozen 23 migrations, the accepted sealed curriculum, then sealed `canonical_rehearsal` (dry run eligible → sealed →
  `already_sealed`) BEFORE any account, content, audit or learning date; the seal is bound to its name and cluster.
- The existing `rehearsal-app` service was built from this source and started ALONE (with the running E db and Mailpit) on
  `127.0.0.1:3007`; the resolved compose model was audited in memory (TEKA_ENV test, origin 127.0.0.1:3007, canonical_rehearsal
  feature, runtime role `teka_app` only, Mailpit only, read-only root, tmpfs /tmp, all capabilities dropped, no-new-privileges,
  restart no, loopback only). Anonymous `/pedagogie` → 303 to sign-in, editorial API → 401. The canonical app 3006 stays off.
- A private QA bootstrap drove the REAL flows (UI registration, Mailpit verification, sign-in, TOTP enrolment, MFA sign-in,
  household / child forms, invitation API + Mailpit link + acceptance) with fictional `.test` accounts and the reviewed provisioners:
  a pedagogical admin and an editorial owner (participation `synthetic_simulation`), a Superadmin-only adult (403 on `/pedagogie`), a
  parent with one PS and one GS child, a read-only caregiver of both children and an unrelated household adult (404 on the parent's
  household). The September package was imported as revision 1 (22 PS + 22 GS synthetic guides from the reviewed rehearsal builder),
  sent to review, given one minor finding (resolved « sans suite ») and three synthetic gate declarations with server-stored review
  documents, and marked ready: **0 presentations, 0 decisions, 0 owner acceptances, 0 published lessons**. The learning date of this
  database only is 2026-09-03. A labelled revision-2 import file (44 guides) is kept privately for Root's supersession / pinning test.
- First failures kept: the bootstrap's read-only guard compared a text column with a bigint (42883, nothing written); then the
  shared auth rate-limit bucket (5 sign-ins per minute; the MFA flow signs in through the library too) refused the Superadmin's sign-in
  after three staff accounts had been created and enrolled, whose secrets existed only in that process's memory. Nothing was wiped:
  those same three fictional accounts were recovered through the existing reviewed flows only (password-reset page and Mailpit link,
  the reviewed operator authorisation of a factor replacement, the normal replacement enrolment), with slower pacing and every secret
  written to the private handoff as soon as it existed; a last helper failed only on its own UI assertion after the finding's
  resolution had been recorded, and a narrow finishing step completed the declarations and the « ready » transition.
- Both retained Root QA databases kept identical fingerprints; roles, memberships, default privileges and the `pg_control_system`
  ACL are unchanged; the browser database's functions / triggers / constraints equal the retained Root QA database's. Credentials are
  in a private 0600 file outside Git; a scan of every Native07 log and artifact found none of them.

This is a synthetic local review fixture: not canonical enablement, not a real owner, not a genuine decision. Root's independent
four-width browser / keyboard / accessibility / media / PDF / security review of it is pending and is not claimed here.
*(Done since: see §1e.)*

## 1e. Root's rehearsal review and Native08 (2026-10-30; Root gate Native08; same E stack and pinned toolchain; no SQL / schema / application change)

**Root's independent review of the Native07 environment (Root verification, not owner acceptance; Root's private receipts
`root-rehearsal-independent-completion.json`, `root-cua-postworkflow-readonly-v2.json`):**
- All 104 Native07 paths re-checked against its manifest: 0 mismatches. All six pages of the newest synthetic PDF (`0a429d53…`)
  actually viewed: PASS; the ESSAI stamp / margin wording accepted as describing the rehearsal mode (no further change).
- Actual browser workflow on 127.0.0.1:3007, measured and viewed at 360 / 390 / 768 / 1440 CSS px: monthly overview with the 44
  guides (PS 22 / GS 22) by date and the six consolidation cards, full guides, media and provenance, the decision form in natural
  words (no hash to type), French validation with keyboard focus; no overflow, duplicate ids or unlabelled visible inputs. Fictional
  owner password + TOTP sign-in; a decision without password / code refused; a SIMULATED hidden acceptance bound to revision 1, then
  a separately authenticated publication of 44; a scoped withdrawal of two PS days (42 available; the unstarted withdrawn day offers
  no new session, the started PS session is kept, GS unaffected) and a fresh-proof restoration (44). Revision 2 imported through the
  real UI as a new draft (44 guides, computed technical gate only, no inherited declaration or decision; revision 1 historical, no
  new sessions). The PS session resumed on revision 1 (one completed activity), the GS session stays on revision 1. Read-only
  caregiver of both children without mutation controls; unrelated household 404; parent editorial page / API 403; MFA-signed-in
  Superadmin-only page / API 403.
- Read-only database review: **42 checks PASS** (69 SQL reads, read-only transaction rolled back, nothing exported): one
  `rehearsal_authorization` (accepted, hidden) with exact manifest / presentation / attestation / fresh-proof binding and one
  visibility change; publication history 44 published + 2 withdrawn + 2 restored; revision 2 draft; 88 lessons, **0 effectively
  available** after revision 2 (44 raw historical pointers intentionally kept as history); both sessions pinned to revision 1, no
  observation; 6 fictional verified adults, 3 factors, 3 staff roles; **0 genuine owner acceptances, 0 human QA attestations**.
  Root's first expectation of 0 raw pointers was its own error (kept privately; no product, SQL or test change).
- Two earlier app stops (exit 143, not OOM, cause not established) were restored in the same container without source or data
  change; one uncertain decision attempt was reconciled read-only (0 decisions) before any retry. No product defect is inferred.

**Native08 (actual):**

| Step | Result |
|---|---|
| Pre-state (read-only) | E cluster PostgreSQL 17.11, system identifier `7702221477327130662`, admin target `teka_admin@db:5432/postgres`; databases `postgres`, the two retained Root QA databases, the browser database; **`teka_dev` absent**; role digest unchanged since Native07 |
| EMPTY canonical preparation | private Root-authorised helper calling ONLY the reviewed `ensureDatabase`, `runMigrations`, `importCurriculum`, `sealDatabasePurpose` (no `ensureRoles` / `db:setup` / migrate service: role attributes read only; not the interactive seal CLI, whose TTY guard is unchanged): **23 / 23** frozen migrations (journal hashes equal the frozen SQL), curriculum `curriculum-2026-2027-6137ecf47a6c` (source manifest `6137ecf4…`, projection `c6100035…`; 305 days, 446 competencies, 426 slots, 2 110 tags), **48 / 48 non-metadata tables EMPTY before the seal**, dry run eligible / 0 blockers → `sealed` `canonical_local` → idempotent `already_sealed`; binding derived by SQL: `teka_dev`, that cluster, that curriculum, `teka_migrator`; `teka_is_disposable_database()` false; CONNECT for `teka_migrator` and `teka_app` only. 11 metadata-only tables hold rows; no account, role, password, factor, grant, approval, attestation, session, outbox, audit, test clock or lesson content |
| Full real-PostgreSQL integration (`npm run test:integration`) | **37 files / 698 tests PASS** (470 s), output redaction 10 006 registered values, artifact scan 0 hits. No test modified, skipped or retargeted |
| The two `curriculum.test.ts` canonical-database guards | RAN against the real `teka_dev` and PASSED: `testOnlyInsertUnsealedRevision` refused before any INSERT (no row inserted in the transaction), the `importCurriculum` build override refused; curriculum fingerprints unchanged. Confirmed by a verbose single-file rerun: 32 / 32, per-test status `passed` (JSON report kept privately) |
| Unit (after the `compose.phase3e.yaml` comment edits) | 32 files / **748 PASS** (`phase3e-stack` 16 / 16) |
| Post-state (read-only) | every random suite database dropped; `teka_dev`, both retained Root QA databases and the browser database: identical fingerprints before and after the suites; role digest unchanged |
| Canonical activation override `compose.phase3e.canonical.yaml` | AUTHORED, NOT STARTED; resolved three-file model audited in memory: **37 / 37 checks PASS** (booleans only; see `CANONICAL_EDITORIAL_READINESS.md` §6) |

Earlier partial result kept as history: Native06b's integration run 1 (695 passed, 1 failed, 2 not run) was never green; this
local run supersedes it for this source. The existing suite's `createTestDb` re-asserts the two login roles with the SAME passwords
from `.env.phase3e` (its unchanged `ensureRoles` call, as in every earlier run); the Native08 preparation helper itself never did.

## 1f. Root's Native08 review, the owner-notice correction and the canonical app activation (2026-10-30; Root gate Native09; same E stack and pinned toolchain; no SQL / schema / contract / auth change)

**Root's independent review of Native08 (Root verification, not owner acceptance; Root's private receipts
`root-canonical-empty-independent.json`, `root-canonical-model-independent.json`, `root-native08-postexit-review.json`):** all 105
source paths, the 46 frozen files and the 23-entry journal exact; read-only `teka_dev` review **67 checks PASS** (48 empty tables,
journal rows `1c4429d4…`, accepted source `6137ecf4…` / projection `c6100035…`, an actual `teka_app` 42501 on a restricted column,
two read-only transactions rolled back); resolved three-file model **31 checks PASS** (Root's first model omitted the inactive
rehearsal profile; its original helper and error were kept; the corrected run passed; no product change). Root's copy finding
**E-CANONICAL-OWNER-NOTICE**: the shared strip (« utilisez uniquement des adresses et des données fictives ») and the draft legal
sentence (« sert uniquement aux essais avec des données fictives ») contradicted the owner's own-account procedure; environment copy
only, not an authentication defect.

**Native09 (actual):**

| Step | Result |
|---|---|
| Correction (2 files only) | `src/components/shell/LocalStrip.tsx`: server component; the existing fail-closed `editorialPageMode()` selects « Préparation éditoriale locale · compte adulte personnel · données d’enfants fictives uniquement » in `canonical_local` only; disabled / fixture / rehearsal / invalid configuration keep the original text byte-exact. `src/components/legal/LegalContent.tsx`: only the draft notice's last sentence → « Cette version locale sert à la préparation éditoriale et aux essais familiaux ; les données d’enfants doivent rester fictives. » (draft / not-legally-validated status and every substantive line unchanged). No new parser, env name, client config, gate, SQL, role, cookie or auth change; every importer of `LocalStrip` is a server component |
| Pinned checks on the corrected source (Node 24.22.1 / npm 11.19.1) | typecheck PASS; lint PASS (`--max-warnings=0`); unit **32 files / 748 PASS**; production build PASS (`/_not-found` and every page dynamic, so the strip is rendered per request); mail-bundle 41 client / 1 639 server files, **0 client markers, 0 server files with the Resend SDK** |
| Client-bundle scan of that build | client chunks: canonical strip text, `TEKA_EDITORIAL_FEATURE`, `TEKA_EDITORIAL_CANONICAL_CONFIRM`, `local-canonical-` and `EditorialConfigError` **absent**; the corrected legal sentence present (static text of the client `LegalDialogButton`), the old one absent; server output holds both strip branches |
| Not rerun (gate: copy-only change, default / rehearsal strip byte-exact, no interaction / contract / CSS change) | full real-PG 698, default E2E 73, fixture 2, rehearsal 2: their results stay attributed to the source they ran on (§1c–§1e); the exact-head CI runs them again |
| Preconditions (read-only) | free 11.39 GiB; port 3006 free; E cluster 17.11 / `7702221477327130662`; `teka_dev` `canonical_local`, non-disposable, 48 / 48 empty, fingerprint `884e87a6…` (= Native08); no existing `app` image or container; db / Mailpit / rehearsal-app running; resolved three-file model 37 / 37 |
| Activation (exact gate commands, three files, `app` only) | `--profile app build app` → image `teka-edu-phase3e-app` `9bc2343f…` (only `app` built; rehearsal image `0bd0e742…` unchanged); `--profile app up -d --no-build --no-deps app` → container `6343cf1b…` running, **healthy**, restart count 0. Built from the dirty tree on `5522075` (A, local) + unstaged B / C / D + the two Native09 files: source fingerprint `5b1f414e…`, non-doc `e49ab20a…` — not a commit-only image |
| Runtime hardening (`docker inspect`, allow-listed fields, no env) | read-only root, tmpfs `/tmp` only, cap_drop ALL / no cap_add, no-new-privileges, not privileged, no bind / volume mount, user `node`, restart `unless-stopped`, only 127.0.0.1:3006 → 3000, compose files exactly the three (16 / 16). `--no-deps` records no depends_on label (the resolved model keeps db + Mailpit) |
| Anonymous GETs on `http://localhost:3006` (no cookie / credential / form sent) | `/connexion` 200 with CSP; `/`, `/conditions`, `/confidentialite` 200 and a 404 page all show the canonical strip and not the default one; both legal pages show the new sentence and the draft status, never the old sentence; `/pedagogie`, `/pedagogie/revision/x`, `/app/aujourdhui`, `/admin` 303 → `/connexion?etat=connexion-requise`; `/api/v1/editorial/packages`, `/api/v1/editorial/me`, `/api/v1/me` 401; no Set-Cookie anywhere; nosniff / no-referrer everywhere. The rehearsal app 127.0.0.1:3007 (its Native07 image) still serves the original strip (11 / 11) |
| Post-state (read-only) | `teka_dev` fingerprint `884e87a6…` unchanged (still EMPTY: 0 accounts / roles / factors / grants / sessions / outbox / content); retained A `59d004f4…`, B `1f267b94…`, browser `f4185c44…` unchanged; role digest `8ad554f4…` unchanged; no unexpected database; 0 client connections observed (the anonymous requests did not reach the database) |

The canonical app stays RUNNING for the owner's own steps (`OWNER_ACCESS_PROCEDURE.md` §2), which remain PENDING HUMAN
PARTICIPATION. Root's own anonymous four-width review of localhost:3006 is Root's, not claimed here.

## 1g. Restoration, implementation commit and exact implementation-head CI (2026-10-31; Root gate Native10)

**Root (before this gate; Root verification, not owner acceptance):** Native09 source / artifacts approved
(`root-native09-source-artifact-review.json`); after the overnight Docker / socket stop (all four E containers stopped 2026-10-31
00:29:05 UTC, exit 0 / 143, no OOM; the disposable E tools image and cache volumes then missing; cause UNESTABLISHED), Native09r
relaunched Docker (same app / db / Mailpit IDs, images and pgdata) and Native09s rebuilt a FRESH tools image `883446f…` and two fresh E
cache volumes from the exact lock (old caches not preserved), with the four database fingerprints and the role digest exact and the
same rehearsal container restarted. Root's fresh read-only psql of `teka_dev` (59 counts, 48 application tables EMPTY, journal 23),
its 1 206-file source / preservation / privacy check, and its actual four-width anonymous review of localhost:3006 (PNGs viewed,
keyboard, legal dialog Escape / focus, EMPTY sign-up) with a canonical / rehearsal notice comparison PASSED
(`root-phase3e-implementation-release.json`). No broad suite ran locally in Native09r / 09s.

**Native10 (actual):** pre-Git recheck PASS; normal commit `2e54e736b8eda29ac9abf211839b85a51e8487eb` of exactly the 101 pending
Root-captured paths (parent `5522075`); normal push of the new remote branch. Push-triggered CI on that exact head:

| Item | Result |
|---|---|
| Run / job | [41173792144](https://github.com/ipanga/teka_edu/actions/runs/41173792144), event push, attempt 1, job 124457050736 — **success, 26 / 26 steps** |
| Pedagogy baseline | PASS (57 / 57 self-validation; independent 34 / 35 with the pinned-PDF hashes SKIPPED by policy) |
| Toolchain / install | Node 24.22.1; `npm ci --engine-strict` exact lock (286 added / 287 audited); install summary: 16 moderate for the full tree |
| Audit (`--omit=dev --audit-level=high`) | step success; 4 moderate (GHSA-67mh-4wv8-2f99 chain), 0 high / critical — not zero vulnerabilities (R28) |
| Typecheck / lint / unit | PASS / PASS / 32 files, 748 passed |
| Migrations / curriculum | 23 applied then 0 (idempotent); imported then unchanged (426 slots, 2 110 tags, 0 lessons) |
| Real-PG integration | 37 files, **698 passed**; 10 005 registered values, 0 artifact hits |
| Build / mail bundle / integration privacy | PASS / 0 client markers, 0 server files with the Resend SDK / ok (default and GitHub modes) |
| Default E2E | 73 / 73 (0 unexpected / flaky / skipped, retry 0); privacy gate PASS; 2 113 registered, 0 hits |
| Editorial fixture E2E | 2 / 2; privacy gate PASS; 1 027 registered, 0 hits |
| Canonical-rehearsal E2E | 2 / 2; database sealed `canonical_rehearsal`; privacy gate PASS; 935 registered, 0 hits |
| A11y rows (artifact) | 260 rows in 9 files at 360 / 390 / 768 / 1440, all zero (axe, overflow, unnamed controls, images without alt, small targets) |
| Artifact | `test-results` 13033676358, digest equal to the downloaded zip, 12 JSON files, no image |

These counts belong to `2e54e73…` only. The final-docs head needs its own exact CI (Root, out of band).

## 2. Prepared in Native05b / 05c (EXECUTED since Native06b: see §1c)

- `tests/integration/editorial-canonical.test.ts`: the purpose (fresh seal; supplied / copied bindings REFUSED, also as a data-only
  replay with triggers on; server-derived binding; the dry run's complete eligibility; refusals; immutability for every role;
  privileges; present-but-invalid rows CLOSED and refused by the seal command; the application's class on partial schemas versus a
  genuine 22-migration prefix; canonical_local never sealable on a disposable database) and the canonical-shaped synthetic rehearsal
  through the real routes (labels, executionScope, stored SQL-hashed review documents with forced synthetic attribution and the
  server-derived declarer, digest-bearing bodies refused, copied « human » documents refused, teka-presentation/2, the owner overview
  with actual priorities on PS 2026-09-21 / GS 2026-09-02, simulated decision attested and verbatim, publication, supersession with
  pinned history, month gate, subsets, withdrawal / restore), the bracketed-marker policy (ordinary « FICTIF » imports, markers
  refused, rules/1 unchanged), boundaries (no owner_acceptance, no fixture content in a sealed database, closed on a mode / class
  mismatch), races (two owners, revocation while waiting) and staleness (a new finding, resolution or revision after a presentation;
  proof expiry, also during a lock wait; one-time use).
- `tests/integration/operator-provisioning.test.ts`: the editorial provisioner (synthetic rehearsal participation in the audit), a role
  added after an existing factor (epoch bump, sessions ended, the existing factor reused), non-escalation, adult-first order, and the
  corrected legacy provisioner without 40P01.
- Extended existing suites: fresh-database inventories (23 migrations, the `database_purpose` table, teka_authz's 4 purpose columns);
  `editorial-sql.test.ts` canonical control (rules/2 canonical refused by the 0022 scope guard on an unsealed database); comments of
  two lock-order tests. The A upgrade suites keep their exact 22-entry prefixes.
- `tests/e2e-rehearsal/rehearsal.spec.ts` with `playwright.rehearsal.config.ts` and `scripts/e2e/run.ts --rehearsal`; CI step
  « Canonical-rehearsal end-to-end tests » and the `codex/phase3e*` push trigger. Native05b: hash-free declarations with the readable
  stored report, the specific import refusal for the faulty lesson with all editorial counts unchanged, the specific owner-words
  error with no decision and no proof touched, the overview's priorities, the scope-derived shell strip. Native05c: the A4 print of
  the rehearsal preview (named page `ed-essai` computed and served with ESSAI SYNTHÉTIQUE margin boxes, never `ed-fictif`; inline
  stamp; chrome hidden; images loaded; no overflow at the A4 content width; a multipage A4 Chromium PDF kept as a labelled synthetic
  file in the run's private output, never uploaded by CI, for Root's separate page-by-page reading). PDF text is not parsed (no new
  dependency).

## 3. Still required before Phase 3E can be reported complete

Root's independent review of the Native06b results (source, hashes, freeze proof, read-only Root QA database, PDF); the
`curriculum.test.ts` canonical-database suite on a stack that has its canonical database (CI); the rehearsal database and app 3007; Root's independent database review and four-width browser review; the EMPTY canonical preparation;
the reviewed implementation commit, push and exact-head CI; the final 20-section report and living documents; final-head CI.

*Update 2026-10-30 (after Native07):* Root's review of the Native06b results is done (§1c) and the retained rehearsal database and app
3007 exist (§1d). Still required: Root's independent review of the Native07 source and of the newest PDF, and Root's actual four-width
browser / keyboard / accessibility / media / PDF / security review on 127.0.0.1:3007; then the EMPTY canonical preparation of
`teka_dev`, after which the FULL real-PostgreSQL integration suite (all 698 tests) runs again LOCALLY, including both canonical-name
guards of `curriculum.test.ts` (debug and build-override) that did not run in Native06b — a local rerun, not a CI-only expectation;
then the reviewed implementation commit, push and exact-head CI; the final 20-section report and living documents; final-head CI.

*Update 2026-10-30 (after Native08):* Root's Native07 / browser / PDF / database reviews are done, the EMPTY canonical preparation and
the LOCAL full 698-test run with both canonical guards are done (§1e). Still required: Root's review of the Native08 delivery and its
independent check of `teka_dev` and the three-file model; the reviewed activation of the EMPTY canonical app on localhost:3006; the
reviewed implementation commit, push and exact-head CI; the final 20-section report, living documents, docs commit / push and
final-head CI. Genuine owner identity / account / MFA / grant and every genuine declaration or decision: PENDING HUMAN PARTICIPATION.

*Update 2026-10-30 (after Native09):* Root's Native08 review is done and the EMPTY canonical app runs on localhost:3006 with the
corrected owner notice (§1f). Still required: Root's review of Native09 (source, artifacts, its own anonymous four-width browser
review); the reviewed implementation commit, push and exact-head CI (all suites again); the final 20-section report, living
documents, docs commit / push and final-head CI. Owner identity / account / MFA / grant, human QA and every genuine decision:
PENDING HUMAN PARTICIPATION.

*Update 2026-10-31 (after Native10):* Root's Native09 review, the restoration, the implementation commit / push and its exact-head CI
(all suites, §1g) are done; the final 20-section report is drafted. Still required: Root's review of the documentation draft, the
reviewed docs commit / push and its own final-head CI (Root, out of band). Owner identity / account / MFA / grant, human QA and every
genuine decision: PENDING HUMAN ACTION.
