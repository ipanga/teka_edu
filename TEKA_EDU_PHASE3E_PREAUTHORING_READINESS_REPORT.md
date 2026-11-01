# TEKA_EDU_PHASE3E_PREAUTHORING_READINESS_REPORT

> **Phase 3E final report, issued for owner review, 2026-10-31 UTC.** History: drafted by Claude Code CLI (task Native10, existing Claude Max subscription authentication) under Root's gate `root-native10-gate.md` for Root's full review; Root reviewed it and requested targeted documentation corrections (`root-native10-full-review.json`), applied by task Native11 under `root-native11-gate.md`. **Root completed the correction review and approved this documentation set on 2026-11-01.** The exact final documentation commit and its CI result are recorded out of band.
>
> - **Scoped verdict (§20):** PASS WITH BLOCKERS within the verified local / disposable scope, issued for owner review. Not owner-accepted.
> - **Owner acceptance of Phase 3E: false.** Production readiness: false. Genuine owner acceptances: 0. Genuine human QA attestations: 0. Genuine lessons authored or imported: 0.
> - **Exact implementation CI:** run [41173792144](https://github.com/ipanga/teka_edu/actions/runs/41173792144) (job 124457050736, attempt 1, event `push`) on exact `2e54e736b8eda29ac9abf211839b85a51e8487eb` **SUCCEEDED**, with all 26 job steps successful (§17).
> - **Final documentation head CI:** a required delivery gate. A report cannot contain its own commit hash or that commit's CI result, so neither is predicted or claimed here; Root records the exact final documentation commit and its CI result OUT OF BAND (§2, §17). This report claims no final-docs CI success and no owner acceptance.

"Root" means Codex, the independent orchestrator and reviewer. Three kinds of evidence are kept apart throughout:

- **Root's original execution or review.** Root ran it or looked at it directly. Root's receipts are private files in Root's persistent audit folder `teka-phase3e-audit-20261029/`, outside the repository. This report cites them by name and copies none of them.
- **Claude's self-tests.** Claude Code ran them (tasks Native00 → Native10; Native11 ran no tests). Where Root read Claude's raw logs, they are "inspected by Root", never "run by Root".
- **Dated, source-bound runs.** Each result belongs to the source state it ran on. It is never relabelled as a run on another source.

## 1. Executive summary and verdict

The owner authorised Phase 3E on 2026-10-29 (« Phase 3D acceptance and Phase 3E pre-authoring readiness »). It is a focused preparation phase before the first genuine monthly lesson package, with four workstreams. No monthly lesson was authored.

- **A — R81 consolidation policy.** The 19 review-only « consolidation » slots (17 PS + 2 GS, 6 of them in September 2026) could not carry any valid lesson. The fix is addendum `TK-PED-ADD-0001` v1, the rules version `teka-lesson-rules/2` in TypeScript and SQL, and the exact one-per-id multiplicity (R92). On a consolidation session, rules/2 lets the 1–2 observation priorities reference the slot's own revisited competencies. Every other rule stays strict. The accepted pedagogy files are byte-unchanged.
- **B — canonical editorial readiness.** Forward migration 0022 adds:
  - a once-sealed database purpose, bound to the database name and the PostgreSQL system identifier;
  - SQL-computed classes `fictional_fixture` / `canonical_rehearsal` / `canonical_local` / `closed`;
  - an immutable `executionScope` in every new canonical manifest, and reserved markers;
  - a distinct `rehearsal_authorization` decision. `owner_acceptance` stays impossible in every disposable database.

  An isolated local `teka_dev` was prepared **EMPTY** and sealed `canonical_local`. The canonical app runs on `http://localhost:3006`.
- **C — secure editorial-owner access.** The reviewed tooling (`operator:provision-editorial`) is TTY-only, with a masked address, a dry run and an exact participation statement. It grants a role to an EXISTING verified account that the owner created, and the existing staff MFA and fresh step-up stay mandatory. **Genuine owner registration, mailbox verification, password, MFA enrolment, offline recovery codes and the role grant are PENDING HUMAN ACTION.** No agent assumed the owner's identity, accepted consent, created a real account or granted a genuine role.
- **D — human QA and owner review.** Every new gate declaration and finding carries an attribution (`computed_system`, `ai_supervisory`, `human_self_attested`, `synthetic_simulation`, or none for legacy rows). The server builds and hashes the review document, so nobody types a hash. The owner overview shows 22 PS + 22 GS guides by date. The owner's natural-language words are bound to the exact presented revision.

**Verification:**

- Root's original Node reviews: 6 369, then 22 203, then 26 463 assertions, plus 7 / 7 and 11 / 11 deliberate private defects caught.
- Root's read-only PostgreSQL reviews: 10 502 assertions on 0020 / 0021 and 13 159 on 0022.
- Root's own four-width browser reviews of the synthetic rehearsal and of the empty canonical app.
- The exact implementation-head CI.

**Verdict:** PASS WITH BLOCKERS within the verified local scope (§20). The blockers (§18) include the pending genuine owner identity / MFA / grant (R96), the unrehearsed real lost-factor procedure (R54), dependency advisories (R28), and the separate authorisations needed for genuine authoring and Phase 4.

## 2. Git baseline and implementation commits

| Item | Value |
|---|---|
| Accepted Phase 3D baseline | `4a551fe04475e019aff8a232fe1a4cf739dcd972` on `codex/phase3d-editorial-resend`, equal to the remote. Root's receipt `root-baseline-remote-originals.json`: CI 40940123336 / job 123680981578 / attempt 1 SUCCESS, all 25 steps. That is a baseline proof, not a Phase 3E CI |
| Phase 3E branch | `codex/phase3e-preauthoring-readiness`, created from the clean `4a551fe…` (Native01) |
| Workstream A commit | `552207565fc99fd5694877a72f75df877708d272` « fix(editorial): version consolidation observation rules ». Parent `4a551fe…`, tree `6fc508820fec4bb1714510ac9448805176d14881`. Exactly the 22 Root-reviewed paths (14 modified + 8 new), committed by Native05. Root's `root-A-commit-proof.json` hash-checks every blob |
| B / C / D implementation commit | `2e54e736b8eda29ac9abf211839b85a51e8487eb` « feat(editorial): canonical readiness, owner provisioning and QA attribution ». Parent `5522075…`, tree `dc17fc0f17262becd7ec8d4ecfd9fa7e2cd04421`. 101 paths (73 modified + 28 added; 16 370 insertions, 324 deletions), committed normally by Native10 |
| Push | Native10 pushed `codex/phase3e-preauthoring-readiness` normally: a new remote branch, no force and no upstream configuration change. The push carried both `5522075…` and `2e54e73…`. Remote branch head after the push: `2e54e736b8eda29ac9abf211839b85a51e8487eb` (`git ls-remote`) |
| Final documentation commit | The reviewed commit that adds this report and the documentation changes, after Root's review. Its hash and its own exact-head CI cannot appear in this report; Root records both OUT OF BAND |

**Before staging (Native10, read-only):**

- HEAD = `5522075…`, with parent `4a551fe…`.
- The 107 Root-reviewed paths (`native09-reviewed-source/`) were byte-identical to the working tree.
- The 1 099 other accepted baseline files were unchanged. No path outside capture ∪ baseline existed and no file was deleted, for 1 206 files in total.
- The 46 frozen SQL / snapshot files (0000–0022) and the raw 23-entry journal `5ecd1707…` were exact. There were 23 SQL files and 23 snapshots, so no new migration.
- The 12 unwired mail files, the dependency declarations and `package-lock.json` were equal to `4a551fe…`.
- The index was empty and `git diff --check` was clean. `.env.phase3e` was git-ignored (0600). Its values were never read out.

**Staging:** exactly the 101 captured paths that differed from A (the other 6 captured paths already equalled A).

- Every staged blob's SHA-256 equalled Root's capture.
- `git diff --cached --check` was clean.
- Afterwards no unstaged or untracked non-ignored file remained.
- No `.env`, image, credential, test artifact or private audit file was staged.

**After the commit:** all 1 206 tree blobs were verified (107 equal to the capture, 1 099 equal to the baseline, 0 unexpected or missing). The worktree was clean.

No amend, rebase, reset, merge, hook bypass, PR or default-branch change.

## 3. Claude Code delegated tasks

Every task ran through the existing Claude Code CLI with the owner's Claude Max subscription authentication: `apiKeySource` none, no API key and no paid fallback. Phase 3E has **no Anthropic API integration and no API credential usage**. There was one writer at a time, and no subagent. Every prompt was in English. Root (Codex) wrote each gate, read each delivery and ran its own checks.

| Task | Scope (actual) | Exit |
|---|---|---|
| Native00 | Read-only discovery and architecture plan | 0 |
| Native01 | E1: addendum `TK-PED-ADD-0001`, rules/2 in `validateLesson`, migration 0020 authored, 21 unit cases | 0 |
| Native02 | A2: the import selects rules/2; 0021 authored; `compose.phase3e.yaml`, `setup-env --phase3e` | 0 |
| Native03 | Root finding E-A-MULTIPLICITY (R92): exact one-per-id multiplicity in rules/2 (Node and the never-applied 0020) | 0 |
| Native04 | Two narrow test corrections; `.env.phase3e` generated once. The Docker daemon was down, so nothing ran | 0 |
| Native04b | Docker Desktop started once (Root exception). Pinned Node 24.22.1 toolchain. The 0020 / 0021 rolled-back compile passed; first committed apply froze them; targeted real-PG 102 / 102 | 0 |
| Native05 | Committed A (`5522075`), then implemented B / C / D in source. It hit the Claude Max five-hour quota **before writing any delivery** | 1 |
| Native05b | Root's nine source findings corrected; B / C / D completed; 0022 amended in place (never executed); unit 741 | 0 |
| Native05c | A4 rehearsal print correction (`ed-essai` page) | 0 |
| Native06 | First rolled-back compile of 0022 FAILED at statement 37 (42601). Everything rolled back | 0 |
| Native06b | Root's two-character fix; compile PASS; first committed apply (2026-10-30 05:24:31 UTC) froze 0000–0022. Full real-PG 695 / 1 / 2; E2E 73 / 2 / 2 | 0 |
| Native07 | Draft-banner wording fix (Root finding); retained synthetic rehearsal database and app 127.0.0.1:3007 | 0 |
| Native07r / Native07s | Two same-container rehearsal-app restorations after SIGTERM 143 (not OOM, cause not established) | 0 / 0 |
| Native08 | EMPTY `teka_dev` prepared and sealed `canonical_local`; full real-PG 698 / 698 locally; canonical override authored | 0 |
| Native09 | Root finding E-CANONICAL-OWNER-NOTICE corrected (2 files); canonical app built and started on localhost:3006 | 0 |
| Native09r | Docker Desktop relaunched after the overnight stop. It stopped before any explicit start because the E tools image and caches were missing | 0 |
| Native09s | E tools image and two E cache volumes rebuilt; four DB fingerprints and the role digest exact; same rehearsal container restarted | 0 |
| Native10 | Pre-Git recheck, implementation commit / push, exact CI capture, the documentation draft of this report | 0 (empty stderr; verified by Root) |

Later documentation-correction and closeout tasks (from Native11, targeted documentation corrections only, no tests) are not given an exit here; Root records their actual results out of band.

## 4. R81 root cause and approved policy

**Root cause (finding D2-F1, R81).** The accepted matrix `COVERAGE_MATRIX_2026_2027.csv` has 19 of its 426 level / date slots tagged with **revisits only**: no `focus_ids` and no `observe_ids`. Their planning note says « No new focus today: consolidation session ». The accepted daily specification (§3) asks for 1–2 observation priorities chosen among the observe ids (or a focus id). On those 19 slots that set is empty, so both the TypeScript contract (`observation_not_planned`) and the frozen SQL 0018 helper refused every possible lesson. The conflict was between the contract and the plan's own intent.

**Policy (`TK-PED-ADD-0001` v1, rules version `teka-lesson-rules/2`).** This is the owner's preferred resolution from the Phase 3E instruction.

- **Consolidation session.** The trusted sealed slot tags (never the lesson's own links) are non-empty and all of kind `review`.
- **Eligibility.** On a consolidation session, the 1–2 distinct observation priorities are chosen among **that slot's review ids**. Every other slot is unchanged: observe or focus ids.
- **Same rule for every content origin.** There is no fixture-only exception in rules/2.
- **Not changed:**
  - no artificial focus and no new competency;
  - no automatic mastery: observing a revisited competency never marks it demonstrated;
  - no calendar, date, checkpoint, statistics or mapping change.

  Play-based activities and the nominal flexible 45-minute session stay as they were.
- **Tighter enforcement of already-required records (R92, not a pedagogical change).** Matrix links, readiness checks, embedded revisits and success-indicator groups are compared with the trusted tags **with multiplicity**.
- **Historical control.** Rules/1 and the frozen four-argument SQL helper keep the old behaviour as a negative control. The fixture-only fallback stays confined to fictional content in disposable databases.

**Official basis and limits.** Root read the current official consolidated cycle-1 programme on Éduscol (PDF pp. 4–6: play, repetition in varied contexts, observation, re-investment) and the EVAR document (pp. 10–11).

- Fresh official downloads match the accepted pins: curriculum `15f244ef…` (1 006 174 B) and EVAR `7090b6e2…` (243 580 B).
- The review-id predicate is a **Teka home-adaptation choice** consistent with those principles. The Ministry does not prescribe it.
- The addendum is Root-reviewed. It has no separate owner acceptance of its own: it is part of the Phase 3E work the owner reviews.

## 5. Pedagogical specifications/contracts

- **Unchanged:** every byte of `docs/pedagogy/`, including the specification, matrix, calendar, competencies, progression and protocol. The pedagogy baseline check passes, in CI too (§17).
- **Contract changes, all versioned:**
  - `validateLesson(…, { rules: "teka-lesson-rules/2" })` is selected only by the service, never by a body, caller or mode;
  - 0020 adds a five-argument SQL helper `teka_editorial_lesson_issues(c, crev, lvl, d, rules)` that accepts only rules/2;
  - 0021 stores `lessonRules` in each NEW immutable manifest and stamps the technical report and presentation with that revision's policy. Older fictional manifests keep rules/1. Unknown or ill-typed versions fail closed (23514).
- **Issue codes:**
  - `observation_count` (not 1–2), `observation_duplicate`, `observation_not_planned`;
  - `lesson_rules_version` (SQL only);
  - the multiplicity codes `matrix_links_not_exact`, `readiness_checks_not_exact`, `embedded_revision_not_one_per_review` and `success_indicators_not_one_per_focus`, each reported at most once.
- **Safeguards on the 19 slots:**
  - every revisited PS target was introduced by a focus at least 10 days earlier;
  - GS 2026-09-01 / 09-02 review ids are from-4 readiness bridges with NO first focus. They are never described as previously learned; « not yet seen » changes the plan and never marks a deficit;
  - seven PS dates include a context-limited / `SR-COLL` id. Such an observation stays home-preparatory and is never demonstrated attainment, and the frozen 0013 recording guard enforces it;
  - two dates carry `SR-EVAR` (PS 2026-09-21, PS 2027-06-09): fiction / puppets, neutral vocabulary chosen by the family, no disclosure request.

## 6. All 426 slot results

| Measure | Result |
|---|---|
| Slots | 426 = 213 PS + 213 GS (Root's original source analysis `root-slot-source-analysis.json`, independent of the Native helpers) |
| Valid synthetic contract witness under rules/2 | 426 / 426 (Root Node reviews; SQL = Node in Root's read-only PostgreSQL review) |
| Rules/1 historical control | 407 accepted, exactly the 19 consolidation slots refused |
| Eligible single observation choices, all slots | 1 262 |
| Distinct consolidation pairs | 51 (16 slots with 3 review ids → 3 pairs each; 3 slots with 2 → 1 each) |
| Multiplicity mutants | 1 873 each: duplicate, missing, wrong (all refused) and reordered (accepted). 425 repeated-service positives accepted |
| Root original Node reviews | 6 369 assertions (E1), 22 203 (A3), 26 463 (B/C/D source). Deliberate private defects caught 7 / 7 and 11 / 11 |
| Root read-only PostgreSQL | 10 502 assertions / 10 603 reads on frozen 0020 / 0021 (`root-independent-pg-review.json`); 13 159 assertions on frozen 0022 (`root-bcd-independent-pg-review.json`) |
| Claude's suites | `tests/unit/lesson-rules.test.ts` (35 cases, all 426 slots) and the real-PG `editorial-sql.test.ts` blocks. Both ran in CI (§17) |

**The 19 consolidation cases** (review ids; eligible single priorities):

| # | Slot | Review ids | Eligible |
|---|---|---|---|
| 1 | PS 2026-09-21 | VIV-COR-01 (EVAR), MTH-MOT-02, LNG-CMP-01 | 3 |
| 2 | PS 2026-09-23 | LNG-GES-01, MTH-QTY-03 | 2 |
| 3 | PS 2026-09-28 | VIV-COR-03, LNG-DIS-01 (COLL), MTH-QTY-09 | 3 |
| 4 | PS 2026-09-30 | TSP-DUR-01, LNG-PHE-01, MTH-MOT-02 | 3 |
| 5 | PS 2027-05-06 | VIV-OBJ-02, LNG-GES-03 | 2 |
| 6 | PS 2027-05-12 | ART-PRA-03 (COLL), LNG-ORE-01, MTH-FRM-02 | 3 |
| 7 | PS 2027-06-02 | LNG-VOC-02, MTH-QTY-02, TSP-TRP-03 | 3 |
| 8 | PS 2027-06-07 | LNG-PHM-02, MTH-MOT-02, TSP-EXS-05 (COLL) | 3 |
| 9 | PS 2027-06-09 | LNG-LNM-01, EVR-SOC-01 (EVAR), PHY-EQU-02 (COLL) | 3 |
| 10 | PS 2027-06-11 | LNG-PRE-02, TSP-REP-02, PHY-EXP-02 (COLL) | 3 |
| 11 | PS 2027-06-14 | TSP-CHR-05, MTH-QTY-08, LNG-PHM-01 | 3 |
| 12 | PS 2027-06-16 | LNG-DIV-01, MTH-QTY-01, PHY-DEP-02 | 3 |
| 13 | PS 2027-06-17 | LNG-GES-02, PHY-COO-01 (COLL), ART-VOX-02 (COLL) | 3 |
| 14 | PS 2027-06-18 | LNG-GES-03, ART-INS-02, ART-GRA-02 | 3 |
| 15 | PS 2027-06-23 | LNG-GES-01, MTH-FRM-01, TSP-REP-01 | 3 |
| 16 | PS 2027-06-24 | LNG-ORE-01, MTH-MOT-01, ART-PRA-02 (COLL) | 3 |
| 17 | PS 2027-07-02 | LNG-CMP-01, MTH-QTY-04, PHY-EXP-03 | 3 |
| 18 | GS 2026-09-01 | GSB-LNG-VOC-02, GSB-MTH-QTY-04 (readiness bridges) | 2 |
| 19 | GS 2026-09-02 | GSB-LNG-VOC-01, GSB-LNG-GES-03, GSB-LNG-GES-01 (readiness bridges) | 3 |

Root judged all 19 pedagogically appropriate under the safeguards of §5. These are **structural contract witnesses**: synthetic in-memory documents and their SQL equivalents. They are not authored lessons and not mastery evidence. No genuine lesson exists for any slot.

## 7. Canonical-mode implementation

- **Modes** (`src/server/editorial/config.ts`):
  - `disabled` (default);
  - `fixture` and `canonical_rehearsal` (TEKA_ENV test / ci and a strictly disposable database);
  - `canonical_local` (TEKA_ENV local, `teka_dev` and the explicit `TEKA_EDITORIAL_CANONICAL_CONFIRM=local-canonical-teka_dev`).

  **The proven guard.** `TEKA_ENV` accepts only `local`, `test` or `ci` (`src/server/config/env.ts`): a `production` or any unknown value fails closed as a configuration error. `canonical_local` additionally requires ALL of its explicit conditions together (TEKA_ENV `local`, the database `teka_dev`, the exact confirmation value) and, per request, the SQL database-purpose class `canonical_local` (below). Invalid combinations fail closed for editorial access; error handling does not expose configuration values. The parser checks configuration values only; it does **not** detect the physical deployment location. The local runtime image itself is a production build (`npm run build`, `NODE_ENV=production` in the `Dockerfile`), which is not a production deployment. No code, configuration or policy changed in this report.
- **Per-request SQL class gate.** Every editorial route and page requires the mode's class to equal `teka_database_purpose_class()`, checked before any role probe or editorial read. A demonstrably pre-0022 schema keeps the exact Phase 3D rule. A partial schema is CLOSED.
- **Provenance:**
  - `executionScope` sits in every new canonical manifest, bound by its SHA-256;
  - `rehearsal_authorization` is allowed only in `canonical_rehearsal`, and `owner_acceptance` only in a valid `canonical_local`;
  - the reserved markers `[FICTIF]` / `[ESSAI SYNTHÉTIQUE]` are allowed only in their own scope;
  - there is no promotion or export path between scopes, so `[FICTIF]` material can never be imported into canonical content as genuine lessons;
  - a fresh synthetic rehearsal builder exists, never a converted fixture.
- **Data-derived notices** come from stored provenance, never from an environment-only banner. They appear on the editorial pages, the family lesson, Today, the pinned session, the calendar, media alt texts and the A4 print (`ed-essai` page for rehearsals).
- **Cookies.** The `teka3e` namespace is used. The canonical app is `localhost:3006` and the rehearsal app `127.0.0.1:3007`: different host names, so host-only cookies are never shared.
- **Actual local state** (Root's read-only psql receipt `root-canonical-postshutdown-psql-independent-v2.json`, 2026-10-31 05:13 UTC):
  - `teka_dev` is sealed `canonical_local`, non-disposable, on PostgreSQL 17.11 with the 23 frozen migrations;
  - all 59 table counts match, and all **48 application tables are EMPTY**: 0 accounts, staff roles, factors, packages, revisions, lessons, decisions, publications, outbox, audit or test clock;
  - only the curriculum, the `staff_guard` singleton and the seal row are present.

  The canonical app (image `9bc2343f…`, container `6343cf1b…`) runs hardened on 127.0.0.1:3006: read-only root, tmpfs, cap_drop ALL, no-new-privileges, user `node`. The image was built at Native09 from the reviewed dirty B / C / D working tree on parent `5522075`. After that build only documentation and compose comments changed. **It is not an image built at `2e54e73` or at any future documentation commit.**

## 8. Database security/authorization

- **0022 is forward-only.** It was frozen by its first committed apply. Its self-check fails the migration unless every inventory fact holds: 13 editor definers kept; owners, ACLs and search_path of the new functions; ten new triggers; the runtime role has no write; `pg_control_system()` keeps its default PUBLIC EXECUTE.
- **Grants added:** EXECUTE on the class / scope helpers to `teka_app` / `teka_authz` / `teka_editor`; the marker helpers to `teka_editor` only; SELECT on four purpose columns. No new role, membership, superuser, BYPASSRLS, `pg_monitor` or default privilege.
- **The seal:**
  - it is one INSERT of `(id, purpose)` by the migrator;
  - supplied or copied bindings are refused;
  - the name and system identifier are derived by SQL, under SHARE locks and a freshness check;
  - the row is immutable for every role;
  - a present but invalid row reads CLOSED, never as the legacy fallback.
- **Accepted bound (R94).** A same-name / same-cluster logical restore or a physical cluster copy keeps a valid binding. The migrator and the cluster superuser remain trusted operators.
- **Actor helper.** It refuses a closed class AFTER every lock wait. Scope guards are BEFORE INSERT triggers on seven tables, independent of the function path.
- **Root's actual probes:** `teka_app` gets 42501 on a restricted column of `teka_dev` (`root-canonical-empty-independent.json`, 67 checks). Root's 0022 read-only review used actual application-role permission probes, and all 59 table counts were unchanged.
- **Known SQL shape gap (R93).** The SQL lesson helper does not re-check every nested Zod shape: the control `goals = []` answers `[]` in SQL, while the strict HTTP Zod contract refuses it. The only lesson writer (the import route) applies the full Zod contract first. This is NOT an HTTP bypass and NOT an arbitrary-JSON schema equivalence claim.

## 9. Owner-provisioning readiness

**Prepared and tested with fictional `.test` accounts only:**

- `npm run operator:provision-editorial` runs inside the isolated E tools container. It has an interactive-terminal (TTY) guard, refusing a non-TTY.
- It needs an exact `--role`, `--reason` and `--operator`.
- **Dry run first:** it reports the database purpose (`canonical_local` is required for `teka_dev`) and that exactly one account matched. Nothing is written.
- **Then `--execute`:** the address is re-typed MASKED (never an argument, history entry or process-list item), and the exact French participation statement is required.
- Ctrl+C cancels. Every failure prints one allow-listed code with a fixed explanation (`safe-output.ts`), never an error message, address or connection detail.
- **Effect:** one grant in state `pending_mfa_enrollment`, the security epoch bumped and every session revoked. The audit records the operator label, reason, role, purpose, counts and participation. In `canonical_local` it says « attested by the operator », a trusted operator's self-attestation. In a rehearsal it is always « synthetic simulation ». It never records the address.
- A legacy provisioner lock-order defect was fixed (adult row before `staff_guard`, no 40P01). Ordinary registration cannot escalate.

**Exact human sequence** (`docs/phase3e/OWNER_ACCESS_PROCEDURE.md` §2). **PENDING HUMAN ACTION:** nobody has performed any of it.

1. The owner, alone, in their own browser at `http://localhost:3006` (the strip must read « Préparation éditoriale locale … »), creates their own account with their own address and password. They confirm it through the private local Mailpit `http://127.0.0.1:8029`.
2. Owner and operator together run the dry run, then `--execute`, with the owner present.
3. The owner enrols their own TOTP and stores the recovery codes offline.
4. The owner opens `/pedagogie`. Every decision requires a fresh step-up.

**Limits:**

- Mailpit confirmation is **local workflow verification only, not proof of ownership of an external mailbox**. The person's identity rests on the operator's verification while they are present (R95, R96).
- No secret is ever requested in chat.
- The real lost-factor procedure is unrehearsed (R54).

## 10. MFA and privileged-action verification

- The existing staff MFA mechanisms are reused; no new authentication system exists. A staff session needs password + TOTP. Each editorial decision needs a fresh step-up: password + new code, at most 10 minutes old, single use. The proof is re-checked after lock waits, and expiry is enforced during a lock wait.
- **Superadmin is distinct from the editorial owner.** In CI's rehearsal invocation, a parent and an MFA-signed-in Superadmin-only adult get the closed area and no editorial capability. The Superadmin case was confirmed again by Root's browser review: page and API 403.
- **Tested (fictional accounts, disposable databases, CI §17):**
  - a role added after an existing factor bumps the epoch and reuses the factor;
  - non-escalation;
  - presentation staleness (a new finding, resolution or revision after a presentation);
  - one-time proof use;
  - two concurrent owners, and revocation while waiting;
  - a decision without password / code refused (French error summary, `aria-invalid`, 0 publications).
- **Audit trails** record no credential, one-time code or family data. The privacy gates found 0 hits (§17).

## 11. Genuine-versus-fictional QA separation

- **Attributions.** `computed_system` occurs in every scope. `ai_supervisory` (Codex's supervisory QA, recorded by the declaring account) and `human_self_attested` (work the authenticated declarer says they did personally) occur only in `canonical_local`, chosen explicitly. Fixture and rehearsal scopes FORCE `synthetic_simulation` before hashing. Legacy rows show « historique non attribué ».
- **The declarer** is always the authenticated adult SQL derives. No field can name another person, and a canonical declaration without attribution is refused (422).
- **The stored review document** `teka-declared-review/1` is built and SHA-256-hashed by the SQL definer: no caller digest and no typed hash. It snapshots the whole finding lineage, and any later record makes a presentation stale.
- **Trust limit (R95).** A self-attestation proves what was declared, by which account and about which revision. It does not prove identity, expertise, or that the work happened. An external reference is marked « non vérifiée ».
- **Actual counts.** The retained synthetic rehearsal database holds 1 simulated `rehearsal_authorization`, 0 genuine owner acceptances and 0 human QA attestations (Root's `root-cua-postworkflow-readonly-v2.json`, 42 checks / 69 reads, rolled back). `teka_dev` holds 0 declarations, findings, presentations or decisions.
- **No rehearsal decision, server score, automated test or AI QA is genuine human or pedagogical approval.** No AI agent claims to be an independent human reviewer. The accepted protocol needs no second human reviewer.

## 12. UI/UX

- **The owner overview** (`/pedagogie/revision/<id>`) lists PS then GS by date, 22 + 22 September guides. Each card carries:
  - the title, goals, the child's sentence, activities and minutes (~45 min);
  - the slot objectives in French, with consolidation sessions marked;
  - the **actual stored observation priorities**: on the 6 September consolidation cards these are revisited competencies;
  - illustrations, findings and availability;
  - one link to the full read-only guide (media alt text / provenance, A4 print).
- **The same page** shows provenance, lesson rules, curriculum, workflow history, the four gates with method and attribution, the finding lineage, the publication history, and whether the revision is superseded.
- **Decisions.** An explicit choice (accept / accept a subset / refuse) plus the owner's own words, stored verbatim, with no hash to type. A rehearsal prefills the visible `[ESSAI SYNTHÉTIQUE] ` label. Refusing never requires declaring an exhaustive review. Optional « Lue » boxes are unstored reading aids.
- **Environment notice.** In `canonical_local` only, the server-rendered strip reads « Préparation éditoriale locale · compte adulte personnel · données d’enfants fictives uniquement ». Every other mode keeps the original fictional-only text byte-exact. This came from Root finding E-CANONICAL-OWNER-NOTICE, which caused exactly two application edits: `LocalStrip.tsx` and the last sentence of the draft notice in `LegalContent.tsx`. It is copy, not authority, and the legal text stays a draft that is not legally validated.
- **Print.** Root's finding E-DRAFT-BANNER-AUTHORIZATION (a draft rehearsal preview claimed a simulated authorisation already existed) was corrected to state-neutral wording. Root re-rendered and viewed all six A4 pages of the newest synthetic PDF (`0a429d53…`): no clipping or overlap, ESSAI header / footer / numbering on every page, no `FICTIF`, no e-mail address.

## 13. PostgreSQL/concurrency

- **Freeze history.**
  - 0020 / 0021 were frozen by their first committed apply (2026-10-29 22:37:46 UTC, retained empty Root QA database).
  - 0022's first rolled-back compile FAILED at statement 37 (42601, an unparenthesised CASE inside a PL/pgSQL IF) and everything rolled back.
  - Root approved a two-character correction before execution (`6f49244a…`). Its compile passed, and its first committed apply (2026-10-30 05:24:31 UTC) froze 0000–0022 and the 23-entry journal.
  - Any SQL change is now a forward 0023+, reviewed by Root before execution.
- **Local runs (Claude, attributed to their source):**
  - targeted 102 / 102 (Native04b, A);
  - full 695 passed / 1 failed / 2 not run (Native06b). The failure was a stale table inventory, narrowly fixed. The 2 not run were the canonical-database guards, before `teka_dev` existed;
  - full **698 / 698** (Native08, on the E stack, including both `curriculum.test.ts` canonical-database guards against the real `teka_dev`).
- **Exact implementation CI:** 37 files / **698 / 698 passed** (10 005 registered values, 0 artifact hits). Migrations ran clean (23) and idempotent (0 new). The curriculum import ran, then was verified unchanged (426 slots, 2 110 tags, 0 lessons).
- **Concurrency covered:**
  - two owners racing to decide;
  - revocation while a decision waits;
  - proof expiry during a lock wait;
  - a stale presentation after a new finding / resolution / revision;
  - a new revision invalidates the candidate approval: the revision-2 draft carries only a fresh computed technical gate, with no inherited declaration or decision;
  - one-time proof use;
  - the adult-first lock order without 40P01;
  - pinned learning sessions keep their historical revision.

  **No exactly-once guarantee** is claimed for client retries (R88).

## 14. Browser/accessibility/responsive verification

- **Root's actual synthetic rehearsal review** on 127.0.0.1:3007 (`root-rehearsal-independent-completion.json`, `root-cua-review/`). Measured and viewed at 360 / 390 / 768 / 1440:
  - the 44 guides (PS 22 / GS 22) by date and the six consolidation summaries;
  - full guides with media, and the original six-page PDF;
  - the natural-word decision form with no hashes; French validation with keyboard focus;
  - missing password / TOTP refused;
  - an ordinary fictional owner password + TOTP sign-in;
  - a **SIMULATED** hidden acceptance bound to revision 1, then a separately authenticated publication of 44;
  - a scoped PS withdrawal of 2 lessons (42 available; the already started pinned PS session retained; GS independent; an unstarted withdrawn day offers no new session), then a fresh-proof restoration (44);
  - a revision-2 import as a new draft, with existing PS / GS sessions pinned to revision 1;
  - a read-only caregiver for both children, an unrelated household 404, and parent / MFA-signed-in Superadmin-only 403 on the editorial page and API;
  - the viewport reset and the fictional owner signed out.

  The accepted withdrawal policy is preserved: **block NEW sessions, retain an already started pinned session**. After the revision-2 import, the 44 historical revision-1 publication pointers remain, but **all 88 lesson revisions are effectively unavailable** (0 startable). Raw pointers were not deleted, and no mastery was inferred.
- **Root's fresh canonical review** on localhost:3006 (`root-canonical-live-browser-review-20261031.json`):
  - four widths actually measured, rendered and viewed (PNGs); `scrollWidth == innerWidth`; one `main` / `h1`; 0 duplicate ids; 0 unlabelled visible fields;
  - the password masked and every personal input EMPTY;
  - Tab order from e-mail to password with a visible outline;
  - the legal dialog read: Escape closes it and restores focus to the launching button.

  After restoration, Root compared the notices: the canonical notice at localhost:3006 and the default notice at 127.0.0.1:3007 (`root-cua-review/rehearsal-restored-notice-comparison-20261031.json`, `…/canonical-return-and-comparison-complete-20261031.json`). Anonymous only: no account, consent, credential or submitted form.
- **CI axe / layout:** 260 a11y rows in 9 JSON files at 360×800 / 390×844 / 768×1024 / 1440×900. **All zero** for axe violations, overflow, unnamed controls, images without alt and small targets; one `h1` and one `main` each.
- **Limits (R90):** Chromium only. Not Safari / Firefox, real devices or assistive technology.

## 15. Resend/Mailpit preservation

- **Resend 6.35.0** stays the approved future production provider, with an owner-reported verified sending domain `notify.tootiye.com`. It stays **UNWIRED and server-only**:
  - the 12 mail files are byte-equal to `4a551fe…`;
  - the CI client-chunk scan finds 0 markers, and 0 server output files contain the Resend SDK.
- No key was read, requested or stored. No real send, no webhook, no GitHub production credential, no VPS.
- The key's Sending-only / domain restriction stays **UNVERIFIED** (owner-reported domain only).
- **Mailpit only, locally and in CI.** FICTIONAL registration, verification, password-reset and MFA flows (including the rehearsal accounts) were exercised through Mailpit in disposable databases. The GENUINE owner's canonical mailbox verification through the private local Mailpit `http://127.0.0.1:8029` (§9 step 1) has **NOT** been performed: it remains **PENDING HUMAN ACTION**. When performed, it is local workflow verification, not proof of ownership of an external mailbox. No real account was created, no consent accepted and no role granted.
- The binding Resend decision and all its restrictions are unchanged. The remaining production checks belong to the later operational-readiness phase: key scope, tracking, delivery / bounces, real e-mail-client rendering, and wiring the SDK factory into a production runtime.

## 16. Independent Codex findings, corrections and verification

| Finding (Root) | Correction | Verification |
|---|---|---|
| D2-F1 / R81: 19 consolidation slots unauthorable | `TK-PED-ADD-0001`, rules/2 (Node + SQL 0020 / 0021) | Root Node and read-only PG reviews (§6) |
| N00-SQL-OBS-CARDINALITY / R91: SQL checked membership, not 1–2 cardinality | rules/2 helper | Root PG 10 502; real-PG import refusals |
| E-A-MULTIPLICITY / R92: sets accepted duplicates | multiset comparison in rules/2 | 1 873 mutants each; 11 / 11 defects caught |
| Nine Native05 source findings: partial-schema fallback, copied bindings, uppercase FICTIF, typed evidence hash, overview priorities, operator error leak, seal dry run, stale-presentation tests, mailbox / zsh docs | Native05b | Root 26 463 Node + 20 terminal assertions; Root's Drizzle characterisation |
| A4 rehearsal print on the fixture page | Native05c `ed-essai` | Root viewed the PDF pages |
| 0022 statement 37 (42601) | Root's two-character fix before execution | Rolled-back compile; Root PG 13 159 |
| E-DRAFT-BANNER-AUTHORIZATION | state-neutral rehearsal banner | Rehearsal E2E; Root viewed all 6 PDF pages |
| E-CANONICAL-OWNER-NOTICE | `LocalStrip.tsx` + one `LegalContent.tsx` sentence | Root's four-width canonical review and notice comparison |

**Root's own corrections (kept honestly):**

- a first private model omitted the inactive rehearsal profile; it was corrected (31 checks);
- a first wrong raw-pointer expectation was corrected to the 88-revision effective-availability check;
- a private helper had a syntax error and never ran;
- an earlier causal guess about background-task monitoring was withdrawn. The candidate runner was never used.

**Observed runtime facts with UNESTABLISHED cause:**

- Two earlier rehearsal-app SIGTERM 143 exits (not OOM) were restored in the same container.
- **An overnight Docker / socket stop.** All four E containers stopped within 0.4 s at 2026-10-31 00:29:05 UTC (exit 0 / 143, no OOM). Afterwards the disposable E tools image, the `node_modules` / `next_cache` volumes and the build cache were missing, and host free space had risen from 10.99 GiB to 123.48 GiB.
- **Recovery.**
  - Native09r relaunched Docker Desktop: app / db / Mailpit returned under their own restart policy, and the original runtime images, container IDs and pgdata were preserved.
  - Native09s then rebuilt a **fresh** tools image `883446f…` and created two fresh E cache volumes with `npm ci --engine-strict` from the exact lock. The old caches were **not** preserved.
  - All four database fingerprints and the role digest matched before and after, and Root's read-only empty-canonical probe matched.
- No product defect is inferred, and no broad test was rerun beyond what is listed.

**Root's independent implementation and CI verification (2026-10-31 UTC; technical only).** Root independently checked the implementation and CI while Native10 was running; its documentation review followed Native10's actual exit:

- `root-implementation-committed-tree-review.json`: all 1 206 committed blobs of exact tree `dc17fc0f…` of `2e54e73…` (parent `5522075`) equal the reviewed source: 107 from Root's capture + 1 099 baseline, 0 unexpected, missing or mismatched.
- `root-implementation-ci-primary-connector-proof.json` and `root-implementation-ci-independent-verification.json`: exact event `push`, branch, repository, head and workflow path; 26 / 26 steps success; the official artifact digest `056d840b…` equals the downloaded ZIP, which contains JSON only (never extracted or executed).
- `root-implementation-ci-json-results-independent.json`: browser results 73 + 2 + 2 expected, 0 skipped / unexpected / flaky; all 260 a11y rows pass at the four widths.
- `root-implementation-ci-raw-counts-independent-v3.json`: the actual raw CI log gives unit 32 / 748 and real-PG 37 / 698, and 16 moderate in the install summary vs 4 moderate in the production audit. The direct job-log API request failed; the supported `gh run view` log succeeded. Root's first parser missed ANSI codes rendered as a literal caret (`^[[`); it was corrected WITHOUT changing the same exact count assertions. No product failure and no source change.
- `root-canonical-restored-tools-independent-20261031.json`: the original 67 checks ALL PASS after the restoration, through the pinned tools: actual `teka_app` denied on a restricted column (42501) and with no INSERT / UPDATE / DELETE / TRUNCATE on the seal; both READ ONLY transactions rolled back; no records or roles created.

These prove technical facts only. They do not prove genuine human identity, human QA, owner acceptance or the final-docs-head CI.

**Private-file permissions.** Root's and Claude's private artifacts stay outside Git. Some non-secret generated files are 0644 inside 0700 parent directories; there is no blanket « all 0600 » claim.

## 17. Exact-HEAD CI

**Implementation head: SUCCESS.**

| Field | Value |
|---|---|
| Run | [41173792144](https://github.com/ipanga/teka_edu/actions/runs/41173792144), workflow `quality` (`.github/workflows/quality.yml`), run number 15, attempt 1 |
| Event / branch / head | `push` / `codex/phase3e-preauthoring-readiness` / `2e54e736b8eda29ac9abf211839b85a51e8487eb` (run and job head SHA equal) |
| Job | 124457050736 `quality`, 05:44:38Z → 06:24:39Z, conclusion `success` (the run's only job) |
| Steps | **26 / 26 success**: 1–22 and 42–45 |
| Artifact | `test-results` 13033676358, 24 572 B, digest `sha256:056d840b377b03d66ea370d5c29fab232cdc58ce9e0c703af90ba94ab4712b61`, equal to the downloaded zip; 12 JSON files, 0 images |

| Step | Actual result |
|---|---|
| Pedagogy baseline | PASS. Self-validation 57 / 57; independent checker 34 / 35, with `references.pinned_official_pdf_hashes` **SKIPPED by policy** (the PDFs are not in the CI cache; verified locally from source, §4) |
| Node | `setup-node` 24.22.1 (`node: v24.22.1`) |
| `npm ci --engine-strict` | exact lock: 286 packages added, 287 audited. Install summary for the **full** tree: **16 moderate** severity vulnerabilities. Two deprecation warnings (`@esbuild-kit/*`) and an install-scripts notice (3 `esbuild` postinstalls not covered by allowScripts) |
| PostgreSQL error-log privacy | applied (terse; no statement or parameter values) |
| Audit `npm audit --omit=dev --audit-level=high` | step success. **4 moderate** in the production tree: GHSA-67mh-4wv8-2f99, esbuild ≤ 0.24.2 via `@esbuild-kit/core-utils` → `esm-loader` → `drizzle-kit`. 0 high / critical. **High-threshold success is not zero vulnerabilities** |
| Typecheck / lint | success (`tsc --noEmit`; `eslint --max-warnings=0`) |
| Unit | 32 files / **748 passed** |
| Migrations | 23 applied on a clean database, then 0 new (idempotent) |
| Curriculum | imported `curriculum-2026-2027-6137ecf47a6c` (426 slots, 2 110 tags, 0 lessons), then unchanged |
| Integration (real PostgreSQL 17, RLS as `teka_app`) | 37 files / **698 passed**; redaction 10 005 registered values, 0 artifact hits |
| Production build | success; every route dynamic except `/icon.svg` |
| Mail bundle scan | ok: 41 client / 1 639 server files, client markers `{}`, 0 server files with the Resend SDK |
| Integration privacy gate | ok in both default and GitHub-annotation modes (deliberate failures redacted; non-secret positive controls detected as designed) |
| Default E2E | privacy gate PASS. 73 tests: expected 73, unexpected 0, flaky 0, skipped 0, retry 0 (14.7 min). Artifact scan 2 113 registered, 0 hits |
| Editorial fixture E2E | privacy gate PASS. 2 / 2, 0 unexpected / flaky / skipped (4.4 min). 1 027 registered, 0 hits |
| Canonical-rehearsal E2E | privacy gate PASS. Database sealed `canonical_rehearsal`. 2 / 2, 0 unexpected / flaky / skipped (2.4 min). 935 registered, 0 hits |
| Accessibility rows (artifact) | 260 rows / 9 files at four widths, all zero (§14) |

**Notes:**

- **Audit, honestly.** The production tree is unchanged at 4 moderate (R28). The full-tree count of **16 moderate** comes from CI's install summary on the unchanged lock; Phase 3D and Native06b reported 4 for the full tree. These are npm's reported vulnerability **finding counts**, not a count of distinct advisories (one GHSA chain can affect several packages): the increase in reported findings (4 → 16) is real, but the underlying advisory inventory is not characterised. It is not listed in the CI log, and no full-tree `npm audit` was run in this gate. The increase is recorded as a NEW open observation under R28 for review. Earlier local audits exited 1 with 4 moderate, and that is never called green.
- The Playwright result JSON in the artifact (7-day retention) carries the commit's metadata (hash, subject, author / committer name and address), as the commit itself does. It holds no test credential, environment value or child data.
- **The final documentation head** is the reviewed commit that adds this report. **Its own exact-head CI is required.** A report cannot record its own commit's CI, so it is not recorded or predicted here; Root records the exact commit and its CI result OUT OF BAND. No evidence-only follow-up commit is planned: no circular CI evidence.

## 18. Remaining pre-production requirements

Ledger: [`docs/RISKS.md`](docs/RISKS.md).

- **R96 — PENDING HUMAN ACTION.** The genuine editorial owner's registration, mailbox verification, password, MFA enrolment, offline recovery codes and role grant (§9). Nothing has been performed. Mailpit is local verification only.
- **R54.** The real emergency lost-factor procedure (no recovery codes) is unrehearsed. The replacement command still accepts fictional `.test` accounts only. This is an operational blocker before real staff depend on it.
- **R95.** Identity and expertise cannot be proven by software. Attribution is self-attestation.
- **R28.** The production tree has 4 moderate vulnerability findings (one GHSA chain, drizzle-kit → esbuild, affecting several packages), 0 high / critical. The full tree has **16 moderate** findings per CI's install summary (§17): an increase in reported findings whose underlying advisory inventory is not yet characterised. Do not force npm's suggested downgrade.
- **R93.** The lower SQL `goals = []` shape gap: strict HTTP rejects it, but there is no arbitrary-JSON schema equivalence.
- **R94.** The seal binds name + system identifier, not every restore scenario. Restoring publication after a backup restore is a separate reviewed procedure.
- **R88.** Retry safety is bounded: 12 h client in-memory retry for the original actor, 24 h server retention. Not exactly-once.
- **R73 / R79.** The token-free outbox records an intent, not a receipt. Token-bearing mails keep their crash gap. Orphaned-job recovery runs only while a process runs. There is no retention purge or scheduled sweep (operations work).
- **R89.** The historical `/private/tmp` proofs and the 591-path map are lost and were not reconstructed. The current persistent proofs are intact.
- **R90.** Chromium-only evidence. Non-Chromium browsers, real devices and assistive technology are untested.
- **R97.** The B / C / D runtime is now CI-proven on the implementation head. The final-docs-head CI and Root's documentation review remain.
- **Resend** (§15): key scope, tracking, delivery, bounces and client rendering are unverified, and the SDK is unwired. Legal / privacy review, trusted proxy, backups, monitoring and production authorisation remain open. **Production stays blocked.**

## 19. Readiness for the first genuine monthly pack

**Technically ready locally, not yet usable:**

- The contract accepts every one of the 426 slots, including the 19 consolidation sessions.
- The EMPTY sealed `canonical_local` database and its canonical app exist.
- The owner review, natural-language decision, publication, withdrawal and revision paths are verified end to end on synthetic data.

**Before the first genuine package:**

1. The owner completes their own §9 steps (R96). R54 is settled operationally.
2. **A separate owner authorisation** for genuine monthly authoring (September 2026 first; PS and GS, 22 guides each).
3. Genuine pedagogical, linguistic and media QA attributed to whoever actually performed it. Codex supervisory QA is recorded as `ai_supervisory`, never as human work.
4. The owner's own decision on the exact presented revision. Month gating then prevents the next month before the current one is accepted.

**Phase 4, production publication and any later month each need their own explicit authorisation.** Nothing in Phase 3E authorises them.

## 20. PASS / PASS WITH BLOCKERS / FAIL conclusion

**PASS WITH BLOCKERS within the verified local / disposable scope.**

- **Exact implementation CI: SUCCESS.** Run 41173792144 (job 124457050736, attempt 1, push) on exact `2e54e736b8eda29ac9abf211839b85a51e8487eb`, all 26 steps successful (§17).
- **Owner acceptance of Phase 3E: false.** Genuine owner acceptance: **0**. Human QA attestations: **0**. Genuine lessons: **0**. Production readiness: **false**.
- **Delivery gate:** Root completed the targeted documentation review on 2026-11-01. Closeout requires the ordinary reviewed documentation commit and push, and Root's OUT-OF-BAND verification that the exact final documentation head's CI is green.

**Local authoring versus production.**

- **Local genuine authoring** readiness is conditional on every §19 prerequisite: the owner's own §9 participation (R96: own account, own MFA, offline recovery codes, grant with the owner present), R54 settled operationally, a separate owner authorisation for genuine monthly authoring, genuinely attributed human QA, and the owner's own decision on the exact presented revision. The deferred Resend checks and production operations are **not** prerequisites to local authoring.
- **Production** remains blocked by every §18 requirement and risk: R96, R54, R95, R28 (including the increase in reported full-tree findings), R93, R94, R88, R73 / R79, R89, R90, Resend, legal, operations and a production authorisation.
- Phase 3E itself authorises neither: it STOPS here, and no genuine authoring is authorised by this report.

This is a scoped local technical verdict:

- **not** owner acceptance of Phase 3E;
- **not** a production approval;
- **not** genuine content approval, a rehearsal decision or an automated QA result standing for human pedagogical approval;
- **not** an authorisation of genuine monthly authoring, Phase 4, the Superadmin dashboard, Flutter or offline PWA data.

**STOP after Phase 3E.**
