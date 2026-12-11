# Phase 09-A.1: post-release audio correction path (content only)

Status: APP stream, Claude Code, 2026-12-11. Self-review only (not independent). Proven on disposable local databases
sealed `canonical_rehearsal`; **nothing was run against production**. Owner directive: ORDER-09A1 §8, §11
(`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/ORDER-09A1.md`).

## 1. What exists (no new subsystem, no migration, no code change was needed)

| Piece | Where | Role in a correction |
|---|---|---|
| Package builder | `/Users/Apple/.codex/worktrees/teka-v2-p09a-app/teka_edu/scripts/v2/package-builder/cli.ts` (`build`, `verify`, `install`, `ledger`) | A lesson whose pinned content changed (e.g. one audio ref moved to `@n+1`) becomes edition `versionNo+1` with `supersedes` = the previous version and `resumePolicy: "closed"`; unchanged lessons are skipped. `install` creates `<store>/<mediaManifestSha256>/` (exclusive, read-only, never overwrites). |
| Operator publish | `/Users/Apple/.codex/worktrees/teka-v2-p09a-app/teka_edu/scripts/operator/v2-release.ts publish` → `scripts/v2/release-lib.ts` `loadPackage` / `verifyAudioBinding` (09-A.2, TD-72) / `verifyProductionApproval` / `publishProduction` → `publishPackage` | Offline audio binding first (§1b), then one guarded transaction: inserts the new edition, its `teka_v2_release.edition_approval` row (exact content digest + manifest digest) and the `published` event; the 0025 trigger records `superseded` on the old edition and moves the visible pointer. |
| Data model | migrations 0025 (`lesson_edition`, `edition_event`, `visible_edition`, attempts), 0026 (`edition_approval`, `publication_guard`) | Editions, approvals and events are immutable; versions per lesson key are dense (n+1 only); a superseded edition can never be published again. |
| Media serving | `src/server/v2/pilot/media.ts` | Each edition is served from the manifest of ITS OWN approval; bytes are re-hashed on every read. A child keeps access to the media of editions it has a run on (history). |
| Stops | `v2-release.ts switches --state off` (no envelope), `teka-release.sh v2-disable`, household `revoke` | Global / per-household emergency stops (unchanged). |

## 1b. Audio binding (09-A.2, TD-72): enforced by the operator

Update 2026-12-11 (RELEASE stream 09-A.2). The release audio gate is a **required, hashed input** of every publication
(first release, correction, rollback; rehearsal and production paths alike):

- `v2-release.ts publish` requires `--audio-gate <gate.json>` (output of
  `scripts/v2/release-candidate/audio_acceptance_gate.py`, schema `teka-v2-audio-gate/1` with the per-lesson `audio`
  list) and `--audio-state <acceptance-state.json>` (the frozen state that gate names). `release-lib.verifyAudioBinding`
  checks, offline, before any approval or connection: state sha256 = gate `acceptanceStateSha256`; every gate verdict
  equals the state; every edition of the package is a gate lesson (by `lessonKey`) that is `audioEligible`, whose audio
  (each `mediaId@version` + sha256 the package manifest resolves) equals the gate's list exactly, each in
  `HUMAN_ACCEPTED`, `AUTO_ACCEPTED` or `OWNER_POLICY_ACCEPTED` in the CURRENT state.
- The signed envelope (rehearsal `teka-v2-release-approval/1`, production `teka-v2-release-approval-production/1`) must
  carry `audioGateSha256` = sha256 of the gate file for `action: publish` (absent or null otherwise). An envelope without
  it (every envelope written before 09-A.2) is refused: re-sign.
- `publishPackage` / `publishProduction` refuse (`audio_gate_invalid`) without a binding produced by `verifyAudioBinding`
  for that exact loaded package, and (`approval_mismatch`) when the envelope names another gate. The `published` event
  reason records `audio-gate:<sha256>`.
- Refusal codes: `audio_not_eligible` (lesson absent, not eligible, file `REGENERATION_REQUIRED` / `BLOCKED` /
  `HUMAN_REVIEW_REQUIRED` / any other non-eligible state / `UNKNOWN` = changed or never-evaluated bytes, audio differing
  from the gate), `audio_gate_mismatch` (state bytes or verdicts differ from the gate), `audio_gate_invalid` (malformed or
  pre-7e896c16 gate output, inconsistent verdict, no binding).
- **Correction** (content only or new media version): the new bytes must be in the current state and gate.
  **Rollback**: re-published earlier bytes must still be eligible in the CURRENT gate; if not, the detail says
  « a correction or rollback edition: its bytes must be eligible in the CURRENT gate ».
- Tests: `tests/unit/release-audio-binding.test.ts` (13), integration `v2-audio-correction.test.ts` A7 (real DB, nothing
  written on refusal), `scripts/v2/release.selftest.ts` (envelope cases). Gated rehearsal on the frozen candidate:
  `docs/v2-phase09a1/release/rehearse.sh` (README in `docs/v2-phase09a1/release/`).

No reviewed CLI exists for **withdrawing one edition** on a canonical database (the editorial withdrawal route is
fixture-only). See §4.

## 2. What the tests prove

Suite `/Users/Apple/.codex/worktrees/teka-v2-p09a-app/teka_edu/tests/integration/v2-audio-correction.test.ts`: the real
chain `loadPackage` → Ed25519-signed rehearsal approval (synthetic test key) → `verifyApproval` → `withRehearsal(publishPackage)`
→ per-SHA read-only store → real family route handlers as `teka_app`.

| Requirement (ORDER §8/§11) | Test | Proven |
|---|---|---|
| 1. new edition + new media version (new sha256), content only | A1-A3 | migration journal and a V2 catalog fingerprint (relations, columns, functions, triggers) identical before/after; every store file installed earlier byte-identical; only `<store>/<m2>/` added |
| 2. completed / started records kept; history resolves OLD media | A1-A3, A2 resume_allowed | completed attempt row unchanged; `?lessonVersionId=<v1>` still opens the v1 session; old digest served (200) to that child. Started run, policy `closed`: row kept, ended **as-is** (cursor unchanged, one more history row) when the child starts the correction; policy `resume_allowed`: the child finishes v1 with v1 media |
| 3. new sessions get the corrected edition | A1-A3 | fresh child: plan = v2, opening v1 = 404, old digest = 404, new digest = 200 |
| 4. withdrawal / rollback | A4 | re-publishing a superseded edition is refused (`teka_v2_pilot_event_transition`); rollback = version n+1 with the earlier content, whose package carries the **same manifest digest** (no new store entry); per-route withdrawal by SQL empties the slot without error; the next publication on the empty route must say `supersedes: null` (else `route_refused`); history of the defective edition kept |
| 5. approval binds exact hashes | A5 | changed media bytes under the same pin: `media_unresolved`; re-pinned new bytes: other package digest → `approval_mismatch`; manifest-only change: same package digest, other manifest digest → `approval_mismatch`; transcript change: `media_unresolved`; same `lessonKey@version` with other content: `pin_rewrite`; approval row immutable; bytes altered in the store after publication are not served |
| 6. pilot programme (0032) after a correction | A6 | the pilot day is unchanged; the day's plan becomes the correction; the completed old edition stays listed (completed) in the library; a household at another pilot day is unaffected |

Production envelope binding (`verifyProductionApproval`: subject, sorted manifest set, operator, cluster id, 24 h) is
covered offline by `scripts/v2/release.selftest.ts` (run, exit 0).

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/app/int-r4/` (this suite + `v2-release`,
`v2-pilot-programme`, `production-programme`: 40/40 passed), `unit-r1.log` (39/39), `release-selftest.log`.

## 3. Operator steps for a content-only audio correction release

Inputs: the defect record (lesson key, date, grade, activity, role, media id@version, sha256, symptom) in the audio
correction register (`docs/v2-phase09a/AUDIO-CORRECTIONS-09A.md` and its successors).

1. **Re-render / replace** the file as a NEW media version (`<mediaId>@<n+1>`, new bytes, new sha256). Never overwrite
   `@n`. Run the automated audio checks; manual listening only when the risk-based policy requires it.
2. **Rebind** the lesson JSON to `@n+1` in `content/v2/...` and commit (reviewed commit).
3. **Build** on the operator Mac (offline): `npx tsx scripts/v2/package-builder/cli.ts build --month <month> --rev <commit>
   --media-root <abs month root> --out <abs new dir> --ledger <abs pins.json> --prior-store <abs store copy>`. Expect
   `corrections: 1` (or the number of corrected lessons), the rest `unchanged`. Then `verify --package <dir> --ledger <pins.json>`.
4. **Gates**: human gates the policy requires for that file (critical audio only), educator acceptance when the
   pedagogical content changed. Re-freeze the acceptance state with the new bytes evaluated, run
   `audio_acceptance_gate.py` on it (input preparation, §1b), then the operator dry run with `--audio-gate`
   / `--audio-state`: it must pass. Freeze the package digest (`packageSha256`), manifest digest and `audioGateSha256`.
5. **Install media** into a copy of the store (`cli.ts install --package <dir> --store <copy>`), transfer only the new
   `<mediaManifestSha256>/` directory and `release-<sha256>.json` to `TEKA_V2_RELEASE_MEDIA_ROOT` on W (read-only).
   MEDIA-BACKUP §5 steps 1–3 before, 4–6 after (`docs/v2-phase07b/ops/MEDIA-BACKUP.md`).
6. **Sign** on the Mac: production approval `teka-v2-release-approval-production/1`, `action: publish`,
   `subjectSha256 = packageSha256`, `manifestDigests` = every recorded manifest digest plus the new one (sorted),
   `audioGateSha256` = sha256 of gate.json (required since 09-A.2), 24 h max.
7. **Publish** on W through the signed operator: `sudo "$D" --root "$ROOT" v2-operator "$SHA" "<name>" --confirm="op-<12 hex>"
   -- publish --operator "<name>" --database teka_production --media-store <abs store> --audio-gate <gate.json>
   --audio-state <acceptance-state.json>` (dry run), then with
   `--execute --approval … --signature … --approver-key …`. Expect `published` for the corrected editions only.
8. **After**: `cli.ts ledger` → next ledger; media backup `--required-digests`; `media-history-check.ts`.

No web image is built or deployed, no migration runs, no switch changes.

## 4. Rollback / withdrawal

- **Preferred rollback** (defective correction): rebind the lesson to the previous media version, build (edition n+2,
  same content as n, same manifest digest → nothing new to install), sign, publish (steps 3–8). Tested (A4).
- **Emergency, all of V2**: `switches --state off` (no envelope) or `teka-release.sh v2-disable`. Existing, tested elsewhere.
- **Emergency, one household**: `revoke`.
- **Emergency, one route** (no reviewed CLI): one SQL statement as `teka_migrator` in a transaction, run through the
  production migrator path only under its own authorization:
  `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
   select id, 'withdrawn', content_sha256, null, 'closed', '<reason>', '<owner user uuid>', 'editorial_owner'
     from teka_v2_pilot.lesson_edition where id = '<visible edition uuid>';`
  Effect (tested A4): the slot disappears from the day's plan (« Il n’y a pas de jeu aujourd’hui » if it was the only one), no error; records and history kept. The next
  publication on that route uses `supersedes: null`. Wrapping this in a reviewed `v2-release.ts withdraw` command is a
  small follow-up if the owner wants it; not done here (no new subsystem).
- Never: deleting/overwriting a store directory, editing an edition/approval/event row, down migrations.

## 5. Behaviour to know (measured, not changed)

- Statuses are per edition: a child who completed v1 sees the correction v2 as new (status `new`, « Jouer ») in the daily plan,
  library and progress, next to v1 still listed as completed (canonical history). A correction of today's lesson is
  therefore offered again; a correction of a past day appears in the library as a new optional revision. Counting a
  completion of a superseded edition for its successor would change the reviewed 07-C/07-D counting rules: owner decision.
- Versions are dense per lesson key; a refused publication writes nothing.
- The store may hold up to 512 manifest digests (`PILOT_MEDIA_STORE_MAX_MANIFESTS`); each correction package adds one.

## 6. Production authorizations a correction release needs (each its own, per `docs/DEVELOPMENT_WORKFLOW.md` §0.5)

| Tag | Action | Impact | Rollback |
|---|---|---|---|
| [AUTH-MEDIA-INSTALL] | copy the new `<sha>/` directory + `release-<sha>.json` into the W media root (read-only) | new files only; nothing served until published | remove the unpublished directory (it is referenced by no approval) |
| [AUTH-BACKUP-x] | media backup with `--required-digests` | new snapshot | none needed |
| [AUTH-SIGN] | owner signs the publish envelope on the Mac (key never leaves) | none by itself | let it expire (24 h) |
| [AUTH-PUBLISH] | signed `v2-operator … publish --execute` | one DB transaction: new edition(s) + approval + events; old edition superseded | §4 (rollback edition, switches off, route withdrawal) |
| [AUTH-WITHDRAW] (only if needed) | route withdrawal SQL as `teka_migrator` | slot empty | publish a new edition with `supersedes: null` |

Plus the AUTH-RO sessions needed to read state. No [AUTH-DEPLOY], no [AUTH-MIGRATE].
