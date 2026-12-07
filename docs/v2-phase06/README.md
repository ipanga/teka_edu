# Teka V2 Phase 06 integration candidate (local), 2026-12-07

Branch `claude/v2-phase06-candidate` (worktree `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`), merging
`codex/v2-phase05c` (65cb83d) and `claude/v2-december-2026` (871c25a), both preserved unchanged. Local only; not pushed.

| Component | Commits | State |
| --- | --- | --- |
| Test env fix (`v2-pilot-media` stubs its own env, no override, no production) | 989a4d3 | unit 1550/1550 with no env preparation |
| December r3 (second AI review fixes) | 2900ade … f64ec4e | validator 66/66; AI-reviewed twice; not human-reviewed |
| Migration 0027 (calendar-driven learning days) | merge e44cb26, 6ec03a1 | local rehearsals passed; fresh-context review: no blocker/major; rollback re-rehearsed (BEGIN/COMMIT) |
| October 2026 (66 lessons) | merge 73ee7a2 | validator 66/66; AI-reviewed once (10 blockers fixed); not human-reviewed |
| Review hub (Sept/Oct/Dec, per-SHA decisions) | d2c3bce, 9d559d9 | headless checks passed |
| D1–D5 layout fixes + strict probe | merge 9ed130d | Chromium/WebKit pass; owner visual acceptance open |
| Final regression + child preview | 28bb617 | see `evidence/final/LOCAL-RUN.txt` |
| Editorial list cap fix | 90fb180 | all 10 Oct/Dec batches re-verified on 201 editions |

Final regression (isolated `teka_test_p06_final`, 0027 applied by the normal migrator, no override): December
Chromium 22/22 days 66/66, October Chromium 22/22 days 66/66, WebKit 9 December + 5 October days, all at 1440 and
390 px, 0 axe findings, 0 layout defects.

**Release note (review R-02).** This candidate tree carries migration **0027** (`0027_v2_calendar_learning_days`),
which needs its **own signed stage** and owner authorization; it is not covered by any 0026 authorization. Since the
R-02 fix, `scripts/db/production/run.ts migrate` requires `--expect-final-tag <tag>` and refuses, before any change, a
tree whose journal ends at another tag (a 0026-authorized release built from this tree is refused; it does not apply
0027). The Phase 05-C release rehearsal (`docs/v2-phase05c/ROLLBACK-REHEARSAL.md`, `scripts/v2/phase05c-rehearsal/`,
now with `TEKA_RB_EXPECT_FINAL_TAG`; for this tree the value is `0027_v2_calendar_learning_days`) must be **re-run on
the exact release tree before any release**, including the B2 rollback to the exact V1 image on a database at 0027 (its
B2 step labels still say 0026); its earlier PASS predates both 0027 and this change. Since the second review (R1/R2),
`migrate` also refuses applied migrations whose recorded digest differs from the tree's file unless listed exactly in
`--accept-changed-applied=<tag,...>` (`deploy/ovh/RUNBOOK.md`); the disposable `teka_test_p06_final` (applied from
earlier 0026/0027 files) would be refused, as intended. Nothing here was run against production.

Status levels (both months): authored ✔ · technically validated ✔ · AI-reviewed ✔ (Dec ×2, Oct ×1) ·
human-reviewed ✘ (owner 19/22 PS December accepts only) · rights-cleared ✘ · production-approved ✘.

Other documents: `OPEN-GATES.md`, `NOVEMBER-PROPOSAL.md`, `DECEMBER-MEDIA-INVENTORY.md`, `AUDIO-SOUND-CATEGORIES.md`,
`MIGRATION-0027.md`, `MIGRATION-0027-REVIEW.md`, `UI-D1-D5.md`, `REVIEW-HUB.md`.

## Phase 06-B (2026-12-07): tooling QA and November 2026

Owner order "Phase 06-B": November production + integration QA, local only.

| Item | Result |
| --- | --- |
| Fresh-context tooling review (list fix, month tools, 0027, child preview, release tooling) | R-01…R-14 fixed (`e927432`, `7c040f5`); second fresh review R1…R7 fixed (`9ff361a`): `prodops migrate --expect-final-tag`, strict applied-digest check, editorial filters + exact lookups, hardened `child-preview.sh`; 0027 refuses impossible/inverted calendar dates (sha256 `234eded0…`); rollback re-rehearsed 3 ways |
| Rights evidence (G4) | `RIGHTS-EVIDENCE.md`, `OWNER-RIGHTS-QUESTIONNAIRE.md` (G4 open) |
| November 2026 | 63 lessons (21 dates × 3), two AI review rounds + verification (8+1 blockers fixed), 131 new pictures (116 local, 15 Codex/ChatGPT), 885 Piper clips; media root `teka_edu-evidence/v2-november-2026/media-root-v3` |
| Regression on `teka_test_p06b_final` (0027 via normal migrator) | Oct/Nov/Dec published (272 editions, 261 visible = 3 × 87 days); Chromium all November days + Oct/Dec samples, WebKit, tablet, installed Firefox; keyboard, touch (emulated), audio replay/failure, resume, isolation, history, calendar/library, no answer shown — `evidence/final-06b/LOCAL-RUN.txt` |
| Review hub | Sept/Oct/Nov/Dec, 4282 active files; November priority 3, sound-sensitive priority 1 |
| Next month | `JANUARY-PROPOSAL.md` (19 dates, 57 assignments; not authorized) |

Workflow for the next months: `MONTHLY-PLAYBOOK.md`. Gates: `OPEN-GATES.md`. G6 procedure: `G6-CAPTURE-PROCEDURE.md`.

## Phase 06-C (2026-12-07): January 2027, sound registry, multi-month preview, release rehearsal at 0027

Owner order "Phase 06-C": January 2027 production + integrated release readiness, local only. Owner decisions recorded
in `docs/DECISIONS.md` (January authorized; 5–6 Nov and 5–8 Jan optional vacation activities; duplicate PS title kept
and distinguished by date in the library; visual identity and VPS unchanged).

| Item | Result |
| --- | --- |
| January 2027 | 57 lessons (19 dates × 3; 5–8 Jan optional revision), PS 19 / MS 22 / GS 22 objectives; AI review round 1 (6 blockers, 17 majors), round 2 (0 blockers, 6 majors), verification (0/0, 12 minors) — all blockers/majors fixed, dispositions in `docs/v2-january/`; validator gained near-duplicate, answer-position, label-order and in-month repeat rules. Media root `teka_edu-evidence/v2-january-2027/media-root-v1` (1211 assets; 233 pictures reused, 119 local cards, 9 Codex/ChatGPT scenes accepted as candidates; 792 Piper clips, longest 14.05 s); 17 sound-asset needs |
| November follow-up | Fresh review of phase D/E + `--correct` (1 major: resume of superseded editions) → fixes F/F2 (correction mode defaults to `closed`, resume only with the server's own media check; O-3 enforced by `--prior-root`; media-root-v5 keeps old entries); verified twice by fresh reviewers |
| Correction-mode tests | `tests/unit/v2-publish-correction.test.ts` (21), `tests/integration/v2-publish-correction.test.ts` (6, incl. mixed batch); mutation checks recorded |
| Multi-month child preview | Fixture-only multi-manifest media store (`TEKA_V2_PILOT_MEDIA_MANIFESTS`, `build-media-store.py`, `child-preview.sh --media-store`); production paths unchanged (security review: 0 blockers); vacation label « Jour de vacances : activité facultative »; library dates |
| Sound registry | `SOUND-REGISTRY.md`, `sound-registry/` (v2: 4499 audio files, 230 sound-sensitive, 27 recording requests, 18 blocking), French request `DEMANDE-ENREGISTREMENTS.md` |
| Rights | `QUESTIONNAIRE-DROITS.md` (French, 6 blocks); 3 of 10 questions resolved by licence evidence, 7 need the owner (`RIGHTS-EVIDENCE.md` § Phase 06-C) |
| Release rehearsal at 0027 | `evidence/rehearsal-0027/REHEARSAL.md` (runs on 54850b8, 79dff14 with learner data, and the final tree); two fresh reviews + disposition |
| Integrated regression | `evidence/final-06c/LOCAL-RUN.txt`: `teka_test_p06c_final`, 321 editions / **318 visible** (3 × 106 days); Chromium all 57 January lessons (12228 checks, 0 failures, 0 axe findings), WebKit/tablet/Firefox samples, keyboard, touch (emulated), audio, isolation, history, calendar incl. vacation labels, 5-month library 0 missing covers; unit 1639/1639, integration 920 passed |
| Review hub | Sept 2026 → Jan 2027, 5188 active files; filters by month, grade, activity type, status, new/changed/optional; outstanding per month and per gate; previous build kept (`relecture.r6`) |
| Next month | `FEBRUARY-PROPOSAL.md` (20 dates, 60 assignments; not authorized) |
