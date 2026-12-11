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
| R03 | The production DB tool `migrate` (not only `verify`) takes a 0023 database to 0031 with `--expect-final-tag 0031_v2_not_assessed` | 07-D.1 QA-QC § Not verified | MET (local, relfix 2026-12-09) | `scripts/v2/phase05c-rehearsal/upgrade.sh` r2, `EV/phase08/relfix/upgrade-909d586-r2/` (72 PASS / 0 FAIL, exact V1 image); after the fresh review, r3 with kit `ff8627d`, `EV/phase08/relfix/upgrade-909d586-r3/` (74 PASS / 0 FAIL: the 0023 readiness 503 coincides with 0 of 8 V2 objects, the refusals leave no V2 schema, and there are 8 of 8 objects after migrate). The candidate production-migrator image rebuilt production's 0023 state (journal + files 0000–0023 byte-identical to `17d3b785`), sealed it; then `migrate --backup-sha256 --expect-final-tag 0031_v2_not_assessed`: "8 pending (0024…0031)", "applied 8, 32 recorded"; replay "applied 0"; `verify` 24 → 32; journal = 0023 journal + exactly the tree's 0024–0031. Refused, journal unchanged: no backup reference (`usage`), `--fresh` on a used DB (`not_fresh`), final tag 0030 (`target_mismatch`), V1 tree with tag 0031 (`target_mismatch`). V1 kept serving through the migrate. r1 FAILED on a rig check of mine (V1 mail worker updates `mail_outbox`), kept as `upgrade-909d586-r1-FAILED-outbox-check/` | Production `verify` then `migrate` (R58, owner) |
| R04 | Runbooks name 0031 as the final tag, 8 migrations (0024–0031), the down chain 0031→0027, and the order "migrate before the 07-D.1 app" | `player/ROLLBACK.md` §3 against `docs/v2-phase07c/ops/README.md` §1.1 steps 3–4 and R; `docs/v2-phase05b/ops/apply-rollback.md` | MET (docs, self-review; fresh-context review pending) | Commit `4fc0fc7` (relfix): 07-C ops §1.1 rewritten (3a verify 24 → 3b migrate "applied 8, 32 recorded" → 4 verify 32 → 5 deploy; R: V1 rollback, preflight only for a 07-C target, down chain 0031→0030→0029→0028→0027); apply-rollback.md gates B/C/D and §2; `deploy/ovh/RUNBOOK.md` header (V1 live since 2026-11-21, no V2 step run, not a GO) and §6 step 3; ROLLBACK.md §3/§4; MEDIA-BACKUP.md repository path = 07-C units; OPEN-GATES.md points here. Expected outputs taken from `upgrade-909d586-r2` | Fresh-context review of the doc diff (coordinator) |
| R05 | Readiness detects a missing V2 schema | `src/server/health.ts:21` | MET (local; fresh-context review pending) | Commit `29d8283`: in production the probe also counts one catalog object per migration 0024–0031 (`V2_REQUIRED_OBJECTS`, pg_class/pg_proc only) and is ready only with all 8; the legacy marker check is unchanged; the exact V1 image is unaffected (its own code). Tests: unit `tests/unit/production-purpose.test.ts` 26/26; integration `tests/integration/health-v2-objects.test.ts` + database + production-purpose 18 passed / 21 lab-skipped; lab cluster production-purpose 21/21 (`EV/phase08/relfix/r05/`). Production-shaped: candidate web image at 0023 → readiness 503 (`up_candidate_not_ready_at_0023`), at 0031 → 200 (`up_candidate_ready_at_0031`), `upgrade-909d586-r2`. The migrator `verify` stays the digest gate | Coordinator fresh-context review of `src/server/health.ts` |
| R06 | Production DB tools pin 0030 and 0031 by journal hash | `scripts/db/production/production-db.ts:186-235` | MET (local) | Code pins are present. Pin table re-pinned on the final tree: `docs/v2-phase07c/ops/README.md` § 1.0 (commit `4fc0fc7`) | Re-pin again on the final RC commit (Claude Code) |
| R07 | TD-32: rollback stays compatible with persisted not-assessed records | 07-D.1 DEBT TD-32; `player/ROLLBACK.md` | MET (local) | `EV/phase07d1/player/rollback/` demo exit 0; r9 preflight 0 at 0031 and 3 below it; down refusal with a record | None for production: it never ran 07-D, so no legacy rows exist. The preflight's only target is `07c`; a rollback to V1 does not need it (ROLLBACK.md:124-125) |
| R08 | TD-32a residuals: M2, M3, M5, M6, MINOR-2, MINOR-5; preflight exits 2 and 4 not run inside the rig | 07-D.1 DEBT TD-32a | PENDING-HUMAN | `player/ROLLBACK.md` §8 (mitigations) | Owner accepts the residuals, or fixes are scheduled |
| R09 | The rollback preflight has a production entry point | ROLLBACK.md; `teka-dbops.sh` | NOT APPLICABLE to the V1 rollback (recorded) | No production entry point exists. Recorded in `docs/v2-phase07c/ops/README.md` §1.1 row R, `apply-rollback.md` §2 and `player/ROLLBACK.md` §4 (commit `4fc0fc7`): the preflight protects a 07-C application target only; production never ran 07-C or 07-D | An entry point only if a 07-C build ever becomes a production target (owner decision) |
| R10 | The V1 image serves a database holding V2 learner rows (rollback after the pilot has data) | 07-C ops README:131-132; r9 scope | MET (local, with caveat) | `upgrade-909d586-r2` section D: fictional V2 rows for a family V1 itself created (2 invitations, 2 enrollments, a completed run and an in-progress replay with events, 1 not-assessed side row), FK-consistent (47 FKs, 0 violations); the exact V1 image restarted on that 0031 DB: readiness 200 (its marker check reads `0023_production_purpose`, unchanged by 0024–0031), edge 403/401 checks, revisit, 8 family pages 200/307 incl. the child's page and progression; V2 relations and journal identical afterwards; no public row lost; logs clean. Caveat: the rows were written by the superuser in replica mode (`v2-learner-seed.sql`), not by the V2 app. V2→V1 FKs (`child_grade_enrollment`, `pilot_household`) are ON DELETE CASCADE, but `teka_app` has no DELETE on household/child/user, so V1 cannot trigger them. The run rig's `v1_rollback_exact_image` stays NOT_EXECUTED by design (non-production-shaped DB the exact V1 image refuses; `run.sh:404-406`); this rig covers it | Repeat on the final RC (Claude Code) |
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
| R34 | **Owner approval of the automated audio validation policy** (TEKA Audio QA, calibrated with a held-out set) | DECISIONS 2026-12-09 Phase 08 | PENDING-HUMAN (**results pending**: Phase 08 audio-QA stream) | `EV/phase08/audioqa/` (no results at the time of writing) | Coordinator inserts the results; owner approves or rejects the policy. **Amended 2026-12-11:** the owner directive of 2026-12-11 adopts the risk-based acceptance policy (HUMAN_ACCEPTED / AUTO_ACCEPTED / HUMAN_REVIEW_REQUIRED / REGENERATION_REQUIRED / BLOCKED); the coordinator records it in DECISIONS (see the note below the counts) |
| R35 | Human listening of sensitive audio: 230 priority clips, 16 07-D.1 candidates, 7 real-sound candidates [G5b] | OPEN-GATES G5b; AUDIO_STANDARD | PENDING-HUMAN | Only the owner's listening exports of 2026-12-03 and 2026-12-09 (exact files) | Native French listener and owner. Automated QA never replaces this. **Amended 2026-12-11:** this gate now reads as in the note below the counts (critical-only listening; ordinary audio may be AUTO_ACCEPTED) |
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
| R44 | Launch budget Q8: p75 ≤ 2 s from play to first activity, ≤ 1 MiB at 10 Mbps / 100 ms RTT | QAQC Q8 | NOT MET as written (measured locally) | `docs/v2-phase08/readiness/R44-LAUNCH-BUDGET.md`, `EV/phase08/relfix/r44/` (Chromium CDP 10 Mbps/100 ms, 3 days × 3 grades, 27 cold + 27 warm, build `4fc0fc7`). p75 click → first activity visible 416 ms, → instruction playing 769 ms; → answers usable 4811 ms cold / 4673 warm, because audio-dependent answers open only after the clip ends (by design). Bytes p75 331 KB; 1 of 9 day×grade over 1 MiB (2026-11-12 GS, 1.17 MiB: three ~335 KB WebP + WAV). Top contributors: listen-to-end rule, uncompressed WAV prompts, large pictures, media `no-store` (warm = cold) | Owner/QA: metric definition; media pipeline (Opus/AAC prompts with relistening, picture byte budget); security review before any media caching |

### E. Operations: backup, capacity, monitoring, release workflow

| ID | Gate | Source | Status | Evidence / reason | Next action (who) |
|---|---|---|---|---|---|
| R45 | Release mode: a new web image can be deployed after the first release | `docs/v2-phase05c/PRODUCTION-RUNBOOK.md:218-220`; `deploy/ovh/RUNBOOK.md` §6b | **MET (local, Phase 08.2) / installation and use PENDING-OWNER-AUTHORIZATION** | Commit `cf5757b` (branch `claude/v2-p082-readiness`): signed `release_scope` (`first-ovh-production` / `subsequent-ovh-production`), the subsequent record binds `replaces` {release_sha, web_image_id, ahead_by} and strict descent (GitHub compare), 24 h validity, single use; `scope_gate` re-checked under the lock at load and deploy against `releases/current`; rollback ungated, one level. Python 90 tests OK, shell suite 891/0, end-to-end rehearsal 38 PASS / 0 FAIL (first → subsequent → rollback preflight → rollback; stale, tampered, replayed, expired refused): `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/readiness/r45/`. Fresh-context review of `ddd2baf..e4d326a` (2026-12-10): no BLOCKER/MAJOR; fixes: `34bb448` signed `expected_final_tag` (required in the subsequent scope, optional in the first; evidence `EXPECTED_FINAL_TAG`, re-checked at deploy; `teka-dbops.sh migrate` refuses an operator-typed `--expect-final-tag` that differs), lineage non-object refused, GitHub mode refuses offline scope keys; `04413e7` scope refusal at load moves the copies to `rejected/`; `ae2c785` RUNBOOK §6b (first scope valid again after rollback to legacy, fresh signature). Python offline 37 / release 92 / workflows 19 / v2-tooling 40 / offline-qa 22 OK, shell 937/0, rehearsal 38/0 (`EV/r45/{py-34bb448,sh-34bb448,rehearsal-34bb448}`). Not verified: a real WEB host, the real GitHub API (faked), installation; the fixes themselves have not had a second fresh-context review | Fresh-context review (Claude Code); owner dated P1 amendment; owner-only installation on WEB and key use |
| R46 | RC built by the release workflow from the reviewed commit; digest recorded [07-C ops G3] | 07-C ops | PENDING-OWNER-AUTHORIZATION | Needs a push and CI, which are not authorized. Local image IDs are not release artifacts | Owner authorizes the push and the `release-candidate` / `release-approval` runs |
| R47 | Pre-migration encrypted DB snapshot; media byte check; post-publication media backup | 07-C ops steps 1, 2, 7; QAQC Q9 | PENDING-OWNER-AUTHORIZATION | Only local r9 | Owner runs them at the stage |
| R48 | Off-site backup observed on real OVH S3 (TD-25) | 07-D.1 DEBT TD-25 | NOT MET | Lab only: `EV/phase07d1/release/systemd-lab-r11-binfmt-2fa882d` (105/105) | Owner makes the OVH decisions (`docs/v2-phase07c/ops/README.md:361-381`), then the first real drill |
| R49 | DR: restore after complete loss demonstrated; RTO approved by the owner; TD-10 | DECISIONS 2026-11-20; QAQC Q9 | NOT MET | No production restore drill on record | Owner authorizes a drill into a NEW database (`deploy/ovh/RUNBOOK.md:380-386`) |
| R50 | 14-day monitoring capture [G6] | DECISIONS 2026-12-09; `docs/v2-phase06/G6-CAPTURE-PROCEDURE.md` | **PENDING-TIME** | Not before **2026-12-12T15:40Z**. Not extrapolated | Read-only capture (Claude Code) with the Grafana UI open by the owner; Better Stack export (owner) |
| R51 | Shared-host capacity review: FootRDC priority, never a donor; Teka 0.75 vCPU / 512 MiB; SportRDC 1.00→0.85 CPU-only only if G6 shows it necessary and safe | DECISIONS 2026-12-06; `docs/v2-phase07d/CAPACITY-NOTE.md:21-25` | PENDING-TIME, then PENDING-OWNER-AUTHORIZATION | SportRDC lifetime 54 oom / 17 oom_kill; "no change now" | Evaluate after R50. Any change needs its own authorization |
| R52 | Load with writes: p95 ≤ 1,000 ms, 0 5xx, cgroup ≤ 85 % | rollout G5; `docs/v2-phase05c/CAPACITY-DECISION.md` | MET (local) with a caveat | Sustained run met. Read-only home/library p95 reached 1,103 / 2,389 ms at 10 children | Owner accepts for ≤ 5 households, or a targeted fix (Claude Code) |
| R53 | Alerts deliver; Teka 5xx and latency observable; named watcher and stopper; window dates [rollout G7–G9] | `docs/v2-phase05b/rollout.md` | PENDING-OWNER-AUTHORIZATION | No Grafana or Better Stack access authorized (Phase 08 forbids changes) | Owner names the watcher and authorizes a read-only alert check |
| R61 | Backup and DB-recovery tooling accepts the V2 schema (Phase 08.2, new) | `deploy/ovh/backup/tests/run_all.py`; `deploy/ovh/backup/teka_db_recovery.py`; `RECOVERY_RUNBOOK.md` §7a | **MET (local, Phase 08.2; fresh-context review pending)** | (a) CI guard (`c111f98`): the frozen-migrations test (from `d3ac6c4`) keeps the 46b9e7d set byte-for-byte + the 46b9e7d journal prefix and allows only 0024–0031 + snapshots + journal pinned by sha256 (0030/0031 = production-db.ts pins); was 1/133 failing (`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/readiness/backup/unit-offline/`). (b) Broker V2 scope (`e418a1e`): data scope = public, drizzle + the reviewed V2 schema sets; every V2 table classified (30 kept, 3 runtime toggles; test proves = CREATE TABLEs of 0024–0031); unclassified table / unreviewed set refused in build-bundle, adopt and verify; V2 content in the signed manifest; plan `teka-recovery-reconcile/3` = `/2` byte-identical (pinned) + V2 part (no-op on V1, TR031 on unreviewed sets, all V2 switches off, TR052 + verify prove every boolean switch false); teka_superadmin definer replay grants revoked at the end; V1 archives keep every refusal. Offline suites 146 OK at `d3eb6c0` (`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/readiness/backup/unit-offline-d3eb6c0/`). (c) Two-cluster lab on the V2 tree with fictional V2 learner rows and all switches ON at the source (`d3eb6c0`): normal 168/168 PASS (32 migrations; 30 V2 tables byte-equal; switches OFF on the target; no V2 schema privilege left for the definer owners); `--rollback-0031` 169/169 PASS (rollback-0031.sql applied as teka_migrator; current tree refused `hold_release_journal_differs`; bundle from the reviewed 0030 tree `v2-phase07d-candidate`, files byte-identical to the current 0000–0030) (`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/readiness/backup/recovery-lab-d3eb6c0-{normal,rollback0031}.log`, SHA256SUMS). Fresh-context review of `ddd2baf..e4d326a` (no BLOCKER/MAJOR); fixes `8934a20`: lost-source plan bumped to `teka-recovery-lost-reset/2` (sha256 pinned; the `/1` reset fragment byte-identical), retired ids `reconcile/2` and `lost-reset/1` refused as `generation_of_retired_plan` / `authorization_of_retired_plan` (a retired generation still blocks a new adoption); TR053 refuses a switch table whose columns (name:type) differ from the reviewed shape (smoke on postgres 17.11: renamed, added text column, missing table refused); no real generation of a retired plan exists (no `consumed.json` in docs or evidence; broker only lab-run); `bda587b`: migrations guard fails when 46b9e7d is unreachable unless `TEKA_MIGRATIONS_GUARD_SHALLOW_CLONE=1` (set in CI) declares a shallow clone. Offline suites 148 OK at `ae2c785` (`unit-offline-ae2c785/`); lab rerun at `ae2c785`: normal 168/168, `--rollback-0031` 169/169 PASS (`recovery-lab-ae2c785-*.log`, `SHA256SUMS-ae2c785`). Not run: the LOST-SOURCE and total-loss labs on the V2 tree (lost-source lab node image not present locally; not pulled); no real host; the fixes have not had a second fresh-context review | Fresh-context review of `e418a1e` + `d3eb6c0` (coordinator); LOST-SOURCE / total-loss labs on V2; owner restore drill (R49) |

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

## Counts (61 gates; recounted Phase 08.2, 2026-12-10)

The previous table still listed R03, R04, R05, R09 and R10 as NOT MET although their rows had been updated by the
Phase 08 relfix (merged at `2bb9d35`). Phase 08.2 re-checked their evidence (see "Phase 08.2 re-verification" below)
and recounted every row from its Status column.

| Status | Count | Gates |
|---|---|---|
| MET (local) | 24 | R01, R02, **R03**, **R04** (docs, fresh review pending), **R05**, R06, R07, **R10** (caveat), R11, R12, R13, R15, R16, R17, R19, R20, R21, R22, R43, **R45**, R52, R55, R60, **R61** (fresh review pending) |
| NOT MET | 5 | R24, R30, R44, R48, R49 |
| NOT APPLICABLE (recorded) | 1 | **R09** (V1 rollback needs no preflight) |
| PENDING-HUMAN | 22 | R08, R14, R18, R23, R25–R29, R31–R37, R39–R42, R54, R56 |
| PENDING-TIME | 2 | R50, R51 |
| PENDING-OWNER-AUTHORIZATION | 7 | R38, R46, R47, R53, R57, R58, R59 |

### Dated note: audio gate G5b amended (2026-12-11, Phase 09-A.1)

R35 / G5b now reads: every audio file of each lesson in the release is `HUMAN_ACCEPTED` or `AUTO_ACCEPTED` in the frozen acceptance-state file `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/acceptance/acceptance-state.json` (path placeholder until the coordinator freezes it; schema `teka-v2-audio-acceptance/1`), each decision bound to the file's sha256 (changed bytes need a new verification); the critical-only human queue has no open item for the lessons released; a lesson with any `HUMAN_REVIEW_REQUIRED`, `REGENERATION_REQUIRED` or `BLOCKED` file is excluded from the release, not blocking it. The exhaustive listening of ordinary audio no longer applies (owner directive 2026-12-11). `AUTO_ACCEPTED` is publication eligibility only: not educator approval, rights clearance or deployment authorization; unplayed owner accepts are never counted as human-listened.
R34's question (approval of an automated audio policy) is answered in principle by the same directive; the coordinator
records the policy and its engine. Status cells and the counts above are left as they were (this note does not close a
gate); every other gate in this file is unchanged.

### Phase 08.2 re-verification of the relfix gates (2026-12-10, self-check, not independent)

Evidence root `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/relfix`. Commits `909d586`, `29d8283`,
`4fc0fc7`, `ff8627d` and `2bb9d35` are ancestors of this branch; `src/server/db/migrations`, `src/server/health.ts`,
`scripts/db/production` and `scripts/v2/phase05c-rehearsal` are unchanged since `ff8627d`.
- R03, R10: `upgrade-909d586-r2.receipt` and `-r3.receipt` rc 0 (candidate `909d586`); `log.txt` verdict PASS, failed
  [] and notExecutedOrBlocked []; `events.jsonl` 0 FAIL. The rows' 72 / 74 are right: they are the rig's own summary in `upgrade-909d586-r2.driver.log` / `-r3.driver.log` (72 / 74 distinct `PASS` lines, 0 FAIL / BLOCKED / NOT_EXECUTED) = every `up_*` check (71 / 73) plus `prepare_src`. `events.jsonl` has one more PASS event each (73 / 75), `setup`, which the summary does not list. Present: `up_migrate_0024_0031`, `up_journal_is_0023_plus_tree_0024_0031`, the four `up_refused_*`
  checks, `up_seed_v2_learner_rows`, `up_v1_pages_family_with_v2_rows`, `up_v1_no_public_row_lost`, `up_v1_logs_clean`.
  R10's caveat (rows seeded by the superuser, not by the V2 app) stands.
- R05: `r05/` tsc 0, eslint 0, unit 0 (production-purpose 26/26); `integration-health/exit` 18 passed / 21 skipped;
  `lab-purpose/exit` 21 passed; candidate readiness 503 at 0023 and 200 at 0031 in r2/r3. Fresh review still pending.
- R04, R06, R09: documentation rows; the 0031 final tag and the down chain 0031→0027 are present in
  `docs/v2-phase07c/ops/README.md` (row R). The 0030 / 0031 hash pins in `scripts/db/production/production-db.ts`
  equal the sha256 of the migration files (also pinned by the R61 allowlist test). R04's fresh-context review is
  still pending.

R03, R10, R17, R20, R45 and R60 are counted as MET for their local part. Their production use is still pending: the signing key,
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
