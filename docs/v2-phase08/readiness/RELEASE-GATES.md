# Phase 08: release gate checklist, first V2 production release (2026-12-09)

**Scope.** V2 for September 2026 to January 2027: 318 daily lessons (PS, MS and GS, 106 dates each). At most 5
invited pilot households. Every other household stays on V1.

**Basis.** Claude Code readiness stream, branch `claude/v2-p08-readiness` from `f7b27be`. This stream made no
production action and closed no human gate. AI reviews are not human approval, and AUTO_PASS is not approval.

**Paths.**
- `EV` = `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence`.
- Repository paths are relative to the worktree `/Users/Apple/.codex/worktrees/teka-v2-p08-readiness/teka_edu`.

**Status values.**
- MET (local): local technical evidence exists. That is not production evidence.
- NOT MET: work is still owed.
- PENDING-HUMAN: a person must decide or test.
- PENDING-TIME: the evidence cannot exist yet.
- PENDING-OWNER-AUTHORIZATION: a production action that needs the owner's specific authorization
  (`docs/DEVELOPMENT_WORKFLOW.md` §0.5).

**Gate ID scheme.**
- This file's IDs (R01…) are the Phase 08 scheme.
- Older IDs are kept in brackets:
  - G4 and G5a–g, G6, G9–G11: `docs/v2-phase06/OPEN-GATES.md`;
  - rollout G1–G10: `docs/v2-phase05b/rollout.md`;
  - 07-C ops G0–G3: `docs/v2-phase07c/ops/README.md`.
- "Rights G1–G5" do not exist as a scheme. Rights is G4; the human reviews are G5a–g.

## Fresh verification on this head (Phase 08)

**Run.** `docs/v2-phase07b1/qa/tools/run-integration.sh` on `f7b27be`. The application code (`src/`) is identical to
`68e0ca9`, the 07-D.1 final run.

**Files covered (17).**
- `tests/integration/rls/` (context, invitations, isolation, roles);
- households, invitations, children;
- security-admin, superadmin-console, staff-session;
- v2-release, v2-pilot-family, v2-foundation-enrollment;
- learning-sessions, production-purpose, migrations, v2-calendar-learning-day.

**Result.** **306 passed, 21 skipped, 0 failed.**
- The 21 skipped tests are the lab-only `production-purpose` cluster tests, the same as in 07-D.1.
- The disposable database list was the same before and after.
- Evidence: `EV/phase08/readiness/integration-f7b27be/` (`exit`, `tests.txt`, `head.txt`).
- A first attempt exited 127 before any test ran, because the worktree's `tools/test-runner/node_modules` was absent. It
  was cloned from the 07-D.1 worktree (identical `package-lock.json`). That record is kept as
  `integration-f7b27be-attempt1-exit127/`.

## Checklist

### A. Code, migrations, rollback

| ID | Gate | Source | Status | Evidence / reason | Next action (who) |
|---|---|---|---|---|---|
| R01 | 07-D.1 chain green: tsc/eslint 0; unit 1836; integration 960/0/28 (+21 lab, +7 media-history); V1 e2e 85/85; a11y 47/47 ×2; 318/318 | `docs/v2-phase07d1/QA-QC.md` § Consolidated | MET (local) | `EV/phase07d1/final/chain-68e0ca9.progress`, `.exit` | Rerun the full chain on the final RC commit (Claude Code) |
| R02 | Migration 0031 is additive, RLS-covered and rehearsed with the exact V1 image | 07-D.1 QA-QC § Release; TD-33 | MET (local) | `EV/phase07d1/release/rehearsal-0031-e044179-r9/` (0 FAIL; RTO 13.8 s, RPO 2.4 s, synthetic rig) | Repeat on the final RC (Claude Code) |
| R03 | The production DB tool `migrate` (not only `verify`) takes a 0023 database to 0031 with `--expect-final-tag 0031_v2_not_assessed` | 07-D.1 QA-QC § Not verified | NOT MET | Only `verify` was run on a 0031 database | Local rehearsal of `migrate` 0023→0031 with `scripts/db/production/run.ts` (Claude Code) |
| R04 | Runbooks name 0031 as the final tag, 8 migrations (0024–0031), the down chain 0031→0027, and the order "migrate before the 07-D.1 app" | `player/ROLLBACK.md` §3 against `docs/v2-phase07c/ops/README.md` §1.1 steps 3–4 and R; `docs/v2-phase05b/ops/apply-rollback.md` | NOT MET | The 07-C ops step 3 deploys before step 4 migrates, expects "applied 5", and names only `rollback-0028.sql`. ROLLBACK.md §3: "Never deploy 07-D.1 code on a database without 0031" | Correct the runbooks; fresh-context review (Claude Code) |
| R05 | Readiness detects a missing V2 schema | `src/server/health.ts:21` | NOT MET (mitigated by procedure) | `EXPECTED_SCHEMA_RELEASE` stays `0023_production_purpose` through 0031, so `/api/health/ready` cannot see a missing 0024–0031 | The rollout makes the migrator `verify` (0031 facts, `scripts/db/production/production-db.ts:194-235`) a hard precondition of the app deploy. A marker change needs coordinator review |
| R06 | Production DB tools pin 0030 and 0031 by journal hash | `scripts/db/production/production-db.ts:186-235` | MET (local) | Code pins are present. The pin *table* in the 07-C ops README lists only 0024–0028 | Re-pin the table on the final tree (Claude Code) |
| R07 | TD-32: rollback stays compatible with persisted not-assessed records | 07-D.1 DEBT TD-32; `player/ROLLBACK.md` | MET (local) | `EV/phase07d1/player/rollback/` demo exit 0; r9 preflight 0 at 0031 and 3 below it; down refusal with a record | None for production: it never ran 07-D, so no legacy rows exist. The preflight's only target is `07c`; a rollback to V1 does not need it (ROLLBACK.md:124-125) |
| R08 | TD-32a residuals: M2, M3, M5, M6, MINOR-2, MINOR-5; preflight exits 2 and 4 not run inside the rig | 07-D.1 DEBT TD-32a | PENDING-HUMAN | `player/ROLLBACK.md` §8 (mitigations) | Owner accepts the residuals, or fixes are scheduled |
| R09 | The rollback preflight has a production entry point | ROLLBACK.md; `teka-dbops.sh` | NOT MET (low priority) | The preflight needs a migrator DSN. The `teka-dbops.sh` v2-operator entry runs only `v2-release.ts` | Needed only if a 07-C target ever reaches production. Record "not applicable to V1 rollback" in the runbook (Claude Code) |
| R10 | The V1 image serves a database holding V2 learner rows (rollback after the pilot has data) | 07-C ops README:131-132; r9 scope | NOT MET | r9 ran the exact V1 image on a sealed database without learner rows. Learner preservation was proven through the app handlers only | Local rig run: V1 image on a 0031 database seeded with pilot runs (Claude Code) |
| R11 | Fresh-context AI review of 0031, RLS, guard, preflight and kit: 0 BLOCKER, 0 MAJOR | 07-D.1 QA-QC § Reviews | MET (local, AI) | `EV/phase07d1/release/` | Fresh review of the final Phase 08 diff (Claude Code, fresh session) |

### B. Security, isolation, administration, V1 continuity

| ID | Gate | Source | Status | Evidence / reason | Next action (who) |
|---|---|---|---|---|---|
| R12 | Household isolation: actor, household and grant enforced in server and SQL; negative tests; FORCE RLS on the 0031 table | QAQC Q4; rollout G4 | MET (local, refreshed) | `EV/phase08/readiness/integration-f7b27be/` (rls/isolation, households, v2-release "owning household only"); `EV/phase07d1/final/integration-68e0ca9` | Rerun on the RC build (Claude Code) |
| R13 | Administrative permissions: Superadmin console read-only and separate from editorial; MFA, step-up and audit; parent gets 403 on `/admin` | DECISIONS 2026-12-08 Administration | MET (local, refreshed) | security-admin, superadmin-console and staff-session in `integration-f7b27be`; `EV/phase07d1/preview-check` | — |
| R14 | Console residuals: refused writes not audited (TD-27); step-up not bound to an action (TD-28); slow per-publication step-up (TD-22) | 07-D.1 DEBT | PENDING-HUMAN | Owner decisions since 07-C | Owner accepts or schedules |
| R15 | V1 continuity for non-V2 households: V1 e2e; V2 closed by default; exact V1 rollback image | LEGACY_MIGRATION_PLAN; rollout G1 | MET (local) | `EV/phase07d1/final/v1-e2e-68e0ca9` (85/85); r9 V1 gate; integration "an uninvited household sees nothing and cannot enroll" (refreshed) | Owner acknowledges the V1 28 px phone calendar cells (TD-35) |
| R16 | Pilot activation is limited to ≤ 5 explicitly invited households | `src/server/db/migrations/0026_v2_release.sql`; `scripts/v2/release-lib.ts` | MET (local, refreshed) | See "Pilot activation finding" below; integration "admits exactly five of eight concurrent invitations" passed on `f7b27be` | Production invitations need signed envelopes (owner) |
| R17 | Secrets and signing key: the owner's Ed25519 key is used only at signed stages; secret scan clean | 07-C ops step 6; WORKFLOW §4 | MET (hygiene, local) / use PENDING-OWNER-AUTHORIZATION | r9 `secret-scan.json` 47/0; throw-away keys only | Owner signs each stage |
| R18 | DRC legal: art. 186 declaration, art. 187.6 transfer authorization, retention | RISKS R101 | PENDING-HUMAN | Open, "not waived" | Owner (counsel) |

### C. Content, media, rights, pedagogy, audio

| ID | Gate | Source | Status | Evidence / reason | Next action (who) |
|---|---|---|---|---|---|
| R19 | 318 lessons, 106 dates, all playable | 07-D.1 QA-QC | MET (local) | `EV/phase07d1/final/318-chromium-68e0ca9`; WebKit sample 21/21 | — |
| R20 | Edition and media reconciliation: each lesson's edition, media ids, versions and sha256, and the blockers | Phase 08 decision (§3) | MET (inventory) / dispositions PENDING-HUMAN | `EV/phase08/readiness/lessons-318.json` (sha256 `5bf1d4ed…74327`, reproducible with `tools/reconcile.py`; packages rebuilt offline at `f7b27be` in `builds/`). Proposal: 291 `include_pending_human_gate`, 11 `replace`, 16 `exclude` | Owner and educator accept the proposed exclusions and replacements |
| R21 | Media integrity: digest-pinned packages, decode and size checks, media history, backup tool tests | MEDIA_ASSET_STRATEGY; QAQC Q5 | MET (local) | `EV/phase07d1/final/media-history-68e0ca9.json`; `python-68e0ca9.log` (122 OK) | Post-publication backup with `--required-digests` (owner) |
| R22 | Publication pipeline: refusals, idempotency, edition-n builder | QAQC Q5 | MET (local) | `EV/phase07d1/content` (dry run 29/29, replay 84/84) | — |
| R23 | Edition-n (n ≥ 3) sources are not hash-pinned in code (TD-39) | 07-D.1 DEBT | PENDING-HUMAN | The owner's review of the declaration file is the gate | Owner |
| R24 | No placeholders shipped; every scored sound item has a usable sound (TD-36, G5c) | DECISIONS 2026-12-08 Audio; CLAUDE.md | NOT MET | The packages built at `f7b27be` carry no real or synthetic sound files: animal, instrument and phoneme sounds are voice imitations. 16 lessons have a scored item with no usable sound, and the owner decided on 2026-12-08 that animal sounds must be genuine (lessons-318: `exclude`) | Owner accepts the 16 exclusions, or supplies sources and rewrites |
| R25 | Rights for AI illustrations: account holder, reference images, credit [G4] | `docs/v2-phase06/RIGHTS-EVIDENCE.md` | PENDING-HUMAN | G4 OPEN, "nothing here is a clearance" | Owner answers `QUESTIONNAIRE-DROITS.md` |
| R26 | Rights for Oka and the Phase 01 interface art: authorship chain [G4] | idem | PENDING-HUMAN | Not documented | Owner |
| R27 | Rights for TTS narration: siwis checkpoint licence unclear; CC BY data credits; performer rights; Piper GPL never shipped [G4, G11] | AUDIO_STANDARD § rights; RIGHTS-EVIDENCE | PENDING-HUMAN | Same file | Owner chooses the voice path; credits |
| R28 | Rights for real animal sounds: CC0, PD and CC BY-SA attribution and share-alike; "a free licence is not clearance" [G4, G5c] | `SOURCES-AND-LICENSES-07D1.md`; DECISIONS 2026-12-09 listening | PENDING-HUMAN | 4 real sounds accepted by ear on 2026-12-09. That is acoustic acceptance, not a rights clearance | Owner or rights decision |
| R29 | Rights for other classes: font (OFL), project-authored cards; territory and commercial model | RIGHTS-EVIDENCE | PENDING-HUMAN | Partly established | Owner |
| R30 | A visible credits and attribution page | RIGHTS-EVIDENCE | NOT MET | None built | Owner approves the text; Claude Code builds |
| R31 | Qualified educator review of Sep–Jan, flags J1-22, J3-12, J2-10, J1-23 [G5a] | OPEN-GATES G5a; QAQC Q6 | PENDING-HUMAN | Only 19/22 PS December accepted by the owner | Qualified educator |
| R32 | Educator review of the assessment classification (TD-40), the 16 corrections and the 30-proposal triage | 07-D.1 DEBT TD-40 | PENDING-HUMAN | `docs/v2-phase07d1/content/README.md` | Qualified educator |
| R33 | Illustration review: new pictures and flags [G5d] | OPEN-GATES G5d | PENDING-HUMAN | No decisions recorded | Owner or reviewer |
| R34 | **Owner approval of the automated audio validation policy** (TEKA Audio QA, calibrated with a held-out set) | DECISIONS 2026-12-09 Phase 08 | PENDING-HUMAN (**results pending**: Phase 08 audio-QA stream) | `EV/phase08/audioqa/` (no results at the time of writing) | Coordinator inserts the results; owner approves or rejects the policy |
| R35 | Human listening of sensitive audio: 230 priority clips, 16 07-D.1 candidates, 7 real-sound candidates [G5b] | OPEN-GATES G5b; AUDIO_STANDARD | PENDING-HUMAN | Only the owner's listening exports of 2026-12-03 and 2026-12-09 (exact files) | Native French listener and owner. Automated QA never replaces this |
| R36 | Voice selection: B is provisional [G11] | OPEN-GATES G11 | PENDING-HUMAN | `docs/v2-phase07b/audio/FINDINGS.md` | Owner |
| R37 | Delivery format (TD-5): Opus + MP3 fallback is provisional | 07-D.1 DEBT TD-5 | PENDING-HUMAN | Real-phone listening is needed | Owner |
| R38 | TD-41: library clips affected by rules d1.1 keep d1 audio | 07-D.1 DEBT TD-41 | PENDING-OWNER-AUTHORIZATION | `docs/v2-phase07d1/audio/PRONUNCIATION-RULES-07D1.md` | Owner authorizes a targeted regeneration, then re-listening |
| R39 | Monthly content acceptance and family visibility, by the owner in the app, never by an agent | WORKFLOW §0.5 | PENDING-HUMAN | Not done for any V2 month | Owner, after R31–R35 |

### D. Human product tests

| ID | Gate | Source | Status | Evidence / reason | Next action (who) |
|---|---|---|---|---|---|
| R40 | Supervised child tests: ≤ 5 children, adult present, PS/MS/GS [G5e] | OPEN-GATES; QAQC Q6 | PENDING-HUMAN | None run | Owner and families |
| R41 | Owner acceptance and testing [G10, G5g; 07-D.1 owner gate] | OPEN-GATES | PENDING-HUMAN | `EV/phase07d1/preview-check` (preview ready) | Owner |
| R42 | Real phones and tablets, native Safari, real screen reader [G5f; Q2] | OPEN-GATES G5f | PENDING-HUMAN | Playwright WebKit only (`EV/phase07d1/final/a11y-68e0ca9-webkit`) | Owner |
| R43 | Automated cross-browser coverage: Chromium, WebKit sample, native Firefox | 07-D.1 QA-QC | MET (local) | `EV/phase07d1/final/firefox-native-68e0ca9-probefix` | The 7-column calendar fallback was never exercised (Claude Code) |
| R44 | Launch budget Q8: p75 ≤ 2 s from play to first activity, ≤ 1 MiB at 10 Mbps / 100 ms RTT | QAQC Q8 | NOT MET | No measurement under that profile found | Throttled local measurement (Claude Code) |

### E. Operations: backup, capacity, monitoring, release workflow

| ID | Gate | Source | Status | Evidence / reason | Next action (who) |
|---|---|---|---|---|---|
| R45 | Release mode: a new web image can be deployed after the first release | `docs/v2-phase05c/PRODUCTION-RUNBOOK.md:218-220`; `deploy/ovh/RUNBOOK.md:170-178` | **NOT MET (blocker)** | "Offline-signed mode: the first-release gate makes any later `deploy` impossible in that mode". `github_environment` mode "refuses until it is re-reviewed for rulesets" | Ruleset re-review of the `github_environment` path, or a new owner-approved mode decision (Claude Code proposes; owner decides) |
| R46 | RC built by the release workflow from the reviewed commit; digest recorded [07-C ops G3] | 07-C ops | PENDING-OWNER-AUTHORIZATION | Needs a push and CI, which are not authorized. Local image IDs are not release artifacts | Owner authorizes the push and the `release-candidate` / `release-approval` runs |
| R47 | Pre-migration encrypted DB snapshot; media byte check; post-publication media backup | 07-C ops steps 1, 2, 7; QAQC Q9 | PENDING-OWNER-AUTHORIZATION | Only local r9 | Owner runs them at the stage |
| R48 | Off-site backup observed on real OVH S3 (TD-25) | 07-D.1 DEBT TD-25 | NOT MET | Lab only: `EV/phase07d1/release/systemd-lab-r11-binfmt-2fa882d` (105/105) | Owner makes the OVH decisions (`docs/v2-phase07c/ops/README.md:361-381`), then the first real drill |
| R49 | DR: restore after complete loss demonstrated; RTO approved by the owner; TD-10 | DECISIONS 2026-11-20; QAQC Q9 | NOT MET | No production restore drill on record | Owner authorizes a drill into a NEW database (`deploy/ovh/RUNBOOK.md:380-386`) |
| R50 | 14-day monitoring capture [G6] | DECISIONS 2026-12-09; `docs/v2-phase06/G6-CAPTURE-PROCEDURE.md` | **PENDING-TIME** | Not before **2026-12-12T15:40Z**. Not extrapolated | Read-only capture (Claude Code) with the Grafana UI open by the owner; Better Stack export (owner) |
| R51 | Shared-host capacity review: FootRDC priority, never a donor; Teka 0.75 vCPU / 512 MiB; SportRDC 1.00→0.85 CPU-only only if G6 shows it necessary and safe | DECISIONS 2026-12-06; `docs/v2-phase07d/CAPACITY-NOTE.md:21-25` | PENDING-TIME, then PENDING-OWNER-AUTHORIZATION | SportRDC lifetime 54 oom / 17 oom_kill; "no change now" | Evaluate after R50. Any change needs its own authorization |
| R52 | Load with writes: p95 ≤ 1,000 ms, 0 5xx, cgroup ≤ 85 % | rollout G5; `docs/v2-phase05c/CAPACITY-DECISION.md` | MET (local) with a caveat | Sustained run met. Read-only home/library p95 reached 1,103 / 2,389 ms at 10 children | Owner accepts for ≤ 5 households, or a targeted fix (Claude Code) |
| R53 | Alerts deliver; Teka 5xx and latency observable; named watcher and stopper; window dates [rollout G7–G9] | `docs/v2-phase05b/rollout.md` | PENDING-OWNER-AUTHORIZATION | No Grafana or Better Stack access authorized (Phase 08 forbids changes) | Owner names the watcher and authorizes a read-only alert check |

### F. Calendar, enrollment, release and activation rules

| ID | Gate | Source | Status | Evidence / reason | Next action (who) |
|---|---|---|---|---|---|
| R54 | Real school calendar: the signed 2026-27 EDU-NC calendar (SHA `5c4572fa…`), re-checked for amendments before publication; reviewer, date and profile digest recorded | CALENDAR_SPEC lines 7, 12; RISKS R3 | PENDING-HUMAN | Agent check of 2026-12-03 only; RISKS R3 still "Open". The code serves profile `drc-preschool-2026-2027` (`src/shared/contracts/v2/pilot-transport.ts:35`, constant named `PILOT_FIXTURE_…`) | Named reviewer re-checks EDU-NC and records it; the owner signs the `calendar` stage |
| R55 | Enrollment semantics: a new class starts fresh; history kept | DECISIONS 2026-12-08 | MET (local, refreshed) | v2-foundation-enrollment and v2-pilot-family in `integration-f7b27be` | — |
| R56 | Past dates (Sep–early Dec are already past): pilot families see past lessons as optional library catch-up, never as overdue. An enrollment `startDate` hides earlier days (`src/server/v2/pilot/library.ts:108`) | Phase 08 (new) | PENDING-HUMAN | Behaviour verified in code; the rule is not decided | Owner decides: no start date (full catch-up) or start date = pilot start |
| R57 | Pilot authorization: signed stages naming households, grades, dates and stop lines; migration as its own stage [G9; rollout G10] | OPEN-GATES G9; DECISIONS 2026-12-07 | PENDING-OWNER-AUTHORIZATION | HOLD recommended until G4, G5 and G6 close | Owner |
| R58 | Production migration 0024→0031 (8 migrations) applied as a separately authorized stage | WORKFLOW §0.5; DECISIONS 2026-12-07 | PENDING-OWNER-AUTHORIZATION | Production is at 0023 (`docs/v2-phase07c/ops/README.md:56-57`), inferred from the attested V1 proof; no recorded read-only `verify` of production | Owner authorizes `verify`, then `migrate` |
| R59 | Package publication via the signed operator; one edition approval per canonical edition (0026 `publication_guard`) | `scripts/operator/v2-release.ts`; 0026 | PENDING-OWNER-AUTHORIZATION | No real key has ever been used | Owner signs `calendar`, `publish`, `invite` and `activate` envelopes |
| R60 | Activation via `switches read-only`, then `on`; `off` always available without an envelope | `scripts/v2/release-lib.ts:631-688` | MET (local) / production PENDING-OWNER-AUTHORIZATION | r9 operator/B2; integration "refuses off -> on" (refreshed) | Owner |

## Counts (60 gates)

| Status | Count | Gates |
|---|---|---|
| MET (local) | 18 | R01, R02, R06, R07, R11, R12, R13, R15, R16, R17, R19, R20, R21, R22, R43, R52, R55, R60 |
| NOT MET | 11 | R03, R04, R05, R09, R10, R24, R30, R44, **R45**, R48, R49 |
| PENDING-HUMAN | 22 | R08, R14, R18, R23, R25–R29, R31–R37, R39–R42, R54, R56 |
| PENDING-TIME | 2 | R50, R51 |
| PENDING-OWNER-AUTHORIZATION | 7 | R38, R46, R47, R53, R57, R58, R59 |

R17, R20 and R60 are counted as MET for their local part. Their production use is still pending: the signing key,
the dispositions and the switches. Every MET gate is local evidence, not production evidence.

## Pilot activation finding (R16)

**The ≤ 5-household allow-list exists and is enforced at three layers. No new code is needed.**
1. **Database** (`src/server/db/migrations/0026_v2_release.sql`):
   - The table `teka_v2_release.pilot_household` has a trigger, `household_guard`. It takes an advisory lock, writes
     the singleton row and refuses a 6th live invitation (`pilot_household_limit`). It also refuses a change of
     household.
   - Restrictive RLS policies admit only invited, non-revoked households (`household_admitted`).
   - `teka_app` has SELECT only.
   - `family_open` reads the release switches.
2. **Operator** (`scripts/v2/release-lib.ts`):
   - `inviteHousehold` refuses at 5. `MAX_HOUSEHOLDS = 5` (line 37).
   - `activateProduction` refuses unless 1–5 households are admitted, a published calendar exists, every visible
     edition is canonical and approved for its exact content, and the manifest set matches.
   - In production, every `invite` and `activate` needs its own owner-signed Ed25519 envelope (`PRODUCTION_ACTIONS`).
     `revoke` and `switches --state off` need none.
3. **Application** (`src/server/v2/feature.ts`): `canUseV2Release` requires both `TEKA_V2_RELEASE=canonical_pilot` and
   `TEKA_V2_RELEASE_CONFIRM=invited_households_only`. Admission is then decided per household. Uninvited households
   see nothing of V2 and keep V1.

**Tests passed on `f7b27be`:**
- "admits exactly five of eight concurrent invitations; revoking frees one place";
- "an uninvited household sees nothing and cannot enroll; invitation opens it; switches close it again";
- "refuses off -> on".

**Gaps (not blockers of the mechanism):**
- An invitation is an allow-list row keyed by the household UUID, typed at the operator terminal. No mail is sent. The
  household must already exist in production through V1 sign-up.
- The calendar profile id is a fixed constant (R54).
- Only the time zones `Africa/Kinshasa` and `Africa/Lubumbashi` are accepted.
