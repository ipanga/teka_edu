# Phase 10-A TD-87: additive gated rehearsal of the Sept-rest package

Status: **PASSED locally, 2026-12-12** (run r5, 95/95 steps). **Re-run on the FINAL candidate 036a6fe6 with the frozen
package r5: PASSED, `run-final/r4` 151/151** (section 6). Claude Code, branch `claude/v2-p10a-rehearsal`. This is a
self-review. One fresh-context reviewer session read the owner-envelope fix (section 5); nobody independent reviewed the
rehearsal as a whole.

Scope and limits:
- Local PostgreSQL 17.12 test cluster (127.0.0.1:45530), disposable database `teka_test_p09a2_p10a_add`, app on
  `localhost:4455`, Mailpit on 8029. This is the repo's local cluster, not the docker `postgres:17.11` image.
- Every envelope was signed with a test Ed25519 key generated for the run (`<run>/keys`, `<run>/prodkeys`,
  `kit-r3/throwaway-key`). No owner key and no production access (no ssh, no S3).
- Nothing was pushed.

Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/rehearsal/` (below: `EV/`).

| Run | Result | Note |
|---|---|---|
| `EV/run-r5/` | **exit=0, 95/95** | The reference run, at tree `34b7fd5e` (clean). Receipt: `EV/run-r5/exit` |
| `EV/kit-r3/` | **exit=0, 13/13** | Owner-envelope check, tree `34b7fd5e` |
| `EV/run-r1-failed-operator-name/` | stopped by hand | The rehearsal envelopes sign `FICTIF operateur 09-A.2`; the script used another name |
| `EV/run-r2-diagnostic-script-edited/` | diagnostic only | Script edited during the run (`NOTE.txt`) |
| `EV/run-r3/` | 94/95 | WebKit seed: the first lesson finished before any clip played (see section 6) |
| `EV/run-r4/` | 93/95 | Programme-day text looked for on the child screen; it is on the adult screen `?parents=1` |
| `EV/kit-r1-uncommitted-tree/`, `EV/kit-r2/` | 12/12 each | Before the review fix of section 5 |

Builds (`EV/builds/`, receipt `build-both.exit`, log `build-both.log`):
- `app-91922b75`: the production release;
- `app-1d729026`: the 10-A release. Step `build-new-src-equals-head` checks that `src`, `content`, `public`,
  `package.json` and `next.config.ts` are unchanged between 1d729026 and the run's tree.

The 91922b75 code runs from a detached worktree, `/Users/Apple/.codex/worktrees/teka-v2-p10a-rehearsal-91922b75/teka_edu`.

## 1. Commands

```
cd /Users/Apple/.codex/worktrees/teka-v2-p10a-rehearsal/teka_edu
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/rehearsal
BUILD_NEW=$E/builds/app-1d729026 KEEP_DB=1 nohup bash docs/v2-phase10a/rehearsal/rehearse-additive.sh $E/run-r5 > $E/run-r5.nohup 2>&1 &
nohup bash docs/v2-phase10a/rehearsal/owner-kit-check.sh $E/kit-r3 > $E/kit-r3.nohup 2>&1 &
```

Each run writes:
- a receipt, `<out>/exit`;
- the steps, `<out>/steps.tsv` (expected, actual, PASS/FAIL);
- database snapshots, `snap-*.json`: editions with their approval row, attempt rows as an md5 of the full row,
  programme, switches;
- browser results, `<engine>-<phase>-result.json`;
- each operator log `op-*.log` and each runner log `lp-*.log`.

Do not edit the script or its tools while a run is going: bash reads the script as it runs.

Tools (`docs/v2-phase10a/rehearsal/`):

| Tool | Role |
|---|---|
| `rehearse-additive.sh` | The scenario |
| `tools/local-prod.ts` | The production runner's code path after the connection, with the code of a chosen release: `parseCommand`, `planMigrationTarget`, `runMigrationsOnClient`, `assertMigrationHead`, `pilotProgramme`. It does not run `readMigratorSettings` (secret file, CA, TLS) or `assertDedicatedTarget` |
| `tools/prod-publish-check.ts` | `verifyProductionApproval` and `publishProduction` in one transaction that is always rolled back |
| `tools/browser/additive.spec.ts` | The family journeys |
| `tools/pty-answers.py` | Answers the hidden household-id prompt of `invite` |
| `owner-kit-check.sh` | The owner's publish envelope, end to end (section 5) |

## 2. Steps and results (run r5)

**Scenario values.**
- `starts_on` 2026-11-26.
- Four households, two per browser engine. Each was created through the real UI and invited with the real operator
  `invite` (signed). Then `invited_at` was backdated with rehearsal SQL:
  - **H1**: invited 2026-11-26, so today (Saturday 2026-12-12) is pilot day 12;
  - **H2**: invited 2026-11-30, so today is pilot day 10.
- Each household has one child in each of PS, MS and GS.

**0. Packages, offline.** All PASS.
- `cli.ts verify` of the pilot: ok.
- `cli.ts verify --ledger ledger-after-pilot.json` of Sept-rest: ok.
- media_rebind: **0**. The pilot has 457 assets and the new package 531; 50 id@version pairs are shared, all with the
  same sha256.

**1. Published state, with the 91922b75 code.** All PASS.
- `rig.ts create` from the 91922b75 tree:
  - 33 migrations recorded (head 0032);
  - curriculum imported;
  - `canonical_rehearsal` sealed;
  - calendar published.
- `pilot-programme record --starts-on 2026-11-26 --execute` with the 91922b75 programme-lib gave the row
  2026-09-01 / 2026-09-11 / 2026-11-26.
- Pilot package installed into the read-only store. 91922b75 `v2-release.ts publish --execute` (pty confirmation, gate
  `5410343c`): **published:24**; a repeat gave unchanged:24.
- Households and invitations: 4 households, 4 invitations (`invite --execute`).
- Switches: `switches --state read-only`, then `on`, both signed.
- Seed phase, on the 91922b75 app, in Chromium and WebKit:
  - every child is on 2026-09-11 (the window is exhausted) with the visible 09-11 edition;
  - H1 PS: a run played to the end, then « Recommencer »: a new run (201, from the start), also played to the end. The
    first run's row is unchanged;
  - H1 GS: played to the end;
  - H1 MS: stopped in practice (Pause, Quitter le jeu);
  - result: 8 attempt rows (4 PS completed, 2 GS completed, 2 MS in progress).

**2. Migration 0033 with the 10-A release.** All PASS.
- Precondition (PROGRAMME-EXTENSION §6 step 6): the latest visible date in 09-01..09-11 is 2026-09-11 for GS, MS and PS.
- `migrate --expect-final-tag 0032_v2_pilot_programme` with the 10-A tree: **refused `target_mismatch`**.
- `migrate --backup-sha256=<fictitious> --expect-final-tag 0033_v2_programme_school_year`: **applied 1, 34 recorded**. A
  rerun gave applied 0. `pilot-programme verify`: ok. Window rule: `<= 366`.
- The programme row and all 8 attempt rows are unchanged (`snap-1` against `snap-2`).
- The 91922b75 app on the 0033 database (`same-old`), then the 10-A app (`same-new`), in both engines:
  - every child keeps the same day (09-11), the same plan and the same run state (PS complete, GS complete, MS in
    practice, H2 none);
  - the PS 09-11 history opens, with media hash-verified;
  - garden, library, calendar and progress load without an error.
- The attempt rows are still byte-identical after those reads.

**3. Sept-rest package, published additively.** All PASS.
- `cli.ts install` of Sept-rest into the same store, then the pilot again: ok, no `store_entry_conflict`. The store holds
  exactly the 2 manifests, `758206a9…` and `7eddf1cb…`.
- Refusals, with nothing written (24 editions still):
  - without `--media-store`: **`manifest_would_orphan`**;
  - with the pilot gate: **`audio_not_eligible`**.
- Production publish core, rolled back:
  - envelope `manifestDigests=[7eddf1cb]`: **refused `approval_mismatch`**;
  - envelope `[758206a9, 7eddf1cb]`: **published:25**;
  - after the rollback, still 24 editions.
- Real rehearsal publish (`v2-release.ts publish --execute`, gate `199869f6`): **published:25**.
  - Repeat of Sept-rest: unchanged:25. Repeat of the pilot: unchanged:24.
- Ledger: `cli.ts ledger --ledger ledger-after-pilot.json` is byte-identical to `ledger-after-sept-rest.SIMULATED.json`
  (24 → 49).
- Pilot editions unchanged: id, content sha256 and the full approval row (manifest, approved_by, reference,
  recorded_at) are identical in `snap-1` and `snap-3`.

| Count | Value |
|---|---|
| Editions, approvals, visible editions | 49 |
| Approvals with manifest 758206a9 | 24 |
| Approvals with manifest 7eddf1cb | 25 |
| Calendar profile versions | 1 |
| Attempt rows | unchanged |

New dates:

| Grade | Dates |
|---|---|
| GS | 09-14, 16, 17, 22, 28 |
| MS | 09-14, 15, 16, 17, 21, 22, 23, 24, 25, 28, 30 |
| PS | 09-16, 17, 18, 21, 23, 24, 25, 28, 29 |

**4. `pilot-programme extend`, with the switches on.** All PASS. Full table: `EV/run-r5/extend-guard.tsv`.
- **The continuity guard accepts no date for this package.** Every dry run from 2026-09-14 to 2026-09-30 is refused with
  `programme_unpublished`, first missing date 2026-09-14 (PS 09-14 is excluded).
- Missing (route, date) pairs grow with the date: 1 at 09-14, then 3, 5, 6, 7, 8, 9, 10, 10, 12, and **14 at 09-30**.
  These are exactly the 14 excluded lessons of NEXT-PACKAGE §1.
- `extend --last-lesson-date 2026-09-11`: refused `programme_unchanged`.
- Dry run `--last-lesson-date 2026-09-30 --allow-unpublished` gives `dry_run`:
  - `publishedThrough` 2026-09-28 (GS's last date);
  - `switchesOn` > 0;
  - `previous` 2026-09-01 / 2026-09-11 / 2026-11-26.
- `--execute`: **extended**, row 2026-09-01 / **2026-09-30** / 2026-11-26. `verify`: ok. Attempt rows unchanged.

**5. Browsers on the 10-A app, Chromium and WebKit.** Both PASS.
- **H1, pilot day 12 → 2026-09-16, all three grades, from the new package** (approval manifest `7eddf1cb`):
  `LSN2-PS-9018@1`, `LSN2-MS-9018@1`, `LSN2-GS-9018@1`.
  - Every served audio and picture was fetched and SHA-256 verified against the URL digest and the pinned ref.
  - The adult screen shows « Programme pilote, jour 12 sur 21 / 22 / 20 : leçon du mercredi 16 septembre 2026 »
    (PS / MS / GS). M counts the route's eligible dates through its last published date (09-29 / 09-30 / 09-28).
- **GS:** played to the end; every progress write returned 2xx; media elements played (Chromium 4 / WebKit 3 playing,
  3 ended, 0 errors).
  - « Recommencer » then gave 201: a new run starting at the intro. The completed row is byte-identical.
- **MS:** started, then Pause and « Quitter le jeu », then a reload. The button reads « Jouer : Quatre places à table —
  Reprendre ».
  - Opening it resumed the same run at the same activity (practice); then played to the end.
  - The MS 09-11 run left in practice stays `in_progress`, untouched.
- **PS:** played to the end.
- **Old pilot lesson:** a replay request for the PS 09-11 run gives **404 `lesson_not_offered`** (code `not_found`), and
  both 09-11 rows are unchanged. This is the design: a replay is offered only for the day's plan (`replayPilotRun`). An
  earlier day is replayed in the library, which records nothing. The brief expected a new run here; the design does not
  provide one.
- **Library (PS):** dates 09-01, 02, 03, 04, 07, 08, 10, 11 and 16, which equals the visible PS editions up to the day.
  Playing 09-11 from the library opened the player with **0 POST** and no new attempt row.
- Garden, library, calendar and progress for H1 PS: 200, no error text. Progress shows « terminé ».
- **H2, pilot day 10 → 2026-09-14.**
  - PS has no lesson: `plans` is empty and the garden shows « Pas de jeu prévu ce jour-là. Tu peux revoir des jeux dans
    la Bibliothèque. ». Its 4 pages answer 200.
  - MS and GS are planned from the new package, with media verified. H2 MS was played to the end.
- Media statuses 200 / 206 only. No page error.
- Database after step 5: the 24 pilot editions are unchanged. The 8 seed rows are byte-identical, and 10 new rows were
  written (5 per engine).

**6. Rollback, with the 91922b75 app on the 0033 database and the window extended to 09-30.** All PASS.
- `switches --state off` (no envelope, as designed); the 10-A app stopped; the 91922b75 app started.
- `closed` phase: the view answers 200 with `enabled:false` and no plan; the garden answers 200 with no error text.
- `switches read-only`, then `on` (signed), with the 91922b75 operator.
- `rollback` phase:
  - H1: every grade is on 2026-09-16 with the new package's edition. The 91922b75 app serves the `7eddf1cb` media,
    hash-verified.
  - Runs: PS and MS complete, GS in its replay. PS 09-11 history openable; pages without error.
  - H2 PS: no plan, and the empty-day text is shown.
  - H2 GS: `LSN2-GS-9016@1` played to the end on the 91922b75 app.
- The 91922b75 migrator against the 0033 database (`migrate --expect-final-tag 0032_v2_pilot_programme`): **refused
  `target_mismatch`** ("the database records a migration this journal does not contain"); nothing changed. Its
  `pilot-programme verify`: ok. Migrations: still 34.
- Pilot editions unchanged.

Not exercised: the 91922b75 app past a route's last published date (PS 09-30 or GS 09-29/30 with the window at 09-30).
By the code it paces over calendar dates, so these are empty days with the same text. The 10-A app clamps them to the
route's last published date. In this household's real timeline these dates are pilot days 21 and 22, reached on
2027-01-11 and 2027-01-12.

## 3. Defect found and fixed: the owner's publish envelope for a second package (release-relevant)

`docs/v2-phase09b/batch3/envelope-tool.ts` wrote `manifestDigests = [the new package's manifest]` for every `publish`
envelope. That is right only for the first production publication.

`publishProduction` requires the exact sorted list of every recorded manifest plus the new one
(`assertApprovedManifestSet`). For Sept-rest that list is `[758206a9…, 7eddf1cb…]`. The owner's envelope would therefore
have been refused at execute (`approval_mismatch`). That refusal is fail-safe (nothing written) but would block the
publication.

Fix (commits `bd292a25`, `34b7fd5e`):
- `publish` now uses `--manifest-digests` as the list recorded in production. The default is the pilot manifest, which
  is the state after batch 3. The tool computes the envelope's list with `publishManifestSet`, so batch 3 behaviour is
  unchanged.
- `verify` now refuses an envelope whose list differs from the one computed for its options (fresh-review MINOR 1).

Test, `owner-kit-check.sh` (`EV/kit-r3`, 13/13). On a disposable database with the pilot published, with a throw-away
key generated by openssl and signed exactly as `owner-envelope.sh` does (`pkeyutl -sign -rawin`, base64):

| Envelope | manifestDigests | Offline `verify` | `publishProduction` (rolled back) |
|---|---|---|---|
| New tool, Sept-rest | 758206a9, 7eddf1cb | verified | **published:25** |
| Batch-3 tool (`b60556aa`), Sept-rest | 7eddf1cb | verified by the old tool; **refused** by the fixed tool | **refused `approval_mismatch`** |
| New tool, pilot | 758206a9 | verified | (batch-3 case, unchanged) |

Fresh-context review (one session; it read the code and ran nothing):
- It confirmed the list matches production for the first, second and later publications. A wrong list cannot pass,
  because production checks exact equality inside the transaction before any write. Calendar, invite and activate are
  unchanged.
- **MAJOR, open as TD-93:** `owner-envelope.sh` does not use the fix and cannot pass the list:
  - it runs the tool from the 91922b75 worktree;
  - it hardcodes the pilot package, gate and state, and the name `pub-1`;
  - its tree guard pins 91922b75, while the 10-A tree differs in `src`.
- MINOR 1: fixed (see above).
- MINOR 2: the default goes stale after this publication. The third package needs
  `--manifest-digests 758206a9…,7eddf1cb…`. Production refuses safely, and `verify` now catches it offline.
- NOTE: `loadPackage` is called without `--pins` in the tool. Production publication in batch 3 passed no `--pins`
  either.

## 4. The owner's production sequence for this package

Each step needs its own explicit authorization.

1. **10-A release (PROGRAMME-EXTENSION §6 steps 1–10).**
   - Build, sign, load; AUTH-SNAP.
   - Precondition query (latest visible date 2026-09-11 on every route).
   - `migrate --expect-final-tag 0033_v2_programme_school_year`. Expect applied 1, 34 recorded; programme row unchanged
     at 2026-09-01 / 2026-09-11 / 2026-12-12.
   - `deploy`, then `v2-enable`; AUTH-RO check.
   - The 91922b75 app works on 0033 between migrate and deploy (step 2).
2. **Batch-4 owner kit (TD-93): now `docs/v2-phase10a/batch4/` (README in French, test `tests/kit-check.sh`).** It
   reads the list live from production at signing time; it does not hardcode it. Values it implements:
   - `REPO` = a clean checkout of the 10-A release;
   - `RELEASE` = its SHA;
   - `PKG` = `…/phase10a/content/release/package-sept-rest/release`;
   - `GATE` and `STATE` = `…/phase10a/content/freeze-p10a-1/audio-gate.json` and `acceptance-state.json`;
   - `NAME` = `pub-2`;
   - `--manifest-digests 758206a9e8495afb3c141ad42d12e64024f5da1b64f58598a0f4ad3cf69fc8c4` (the production list:
     re-read it read-only first, `select distinct media_manifest_sha256 from teka_v2_release.edition_approval`).

   The envelope must say `manifestDigests: [758206a9…, 7eddf1cb…]`, subject `26ad132b…` and `audioGateSha256`
   `199869f6…`.
3. **Media.** Install the Sept-rest manifest and media into `/srv/teka-v2-release-media/7eddf1cb…` (read-only, as B3).
   The pilot directory `758206a9…` must stay in place.
4. **Publish**, outside play hours, with the 10-A migrator image: `v2-operator … -- publish --operator proprietaire-teka
   --package /v2in/package --audio-gate /v2in/audio-gate.json --audio-state /v2in/acceptance-state.json --media-store
   /srv/teka-v2-release-media`.
   - Order: dry run, then `--execute`.
   - Expect published:25, newManifest `7eddf1cb…`.
   - Refusals to stop on: `approval_mismatch`, `manifest_*`, `audio_*`.
5. **Ledger and backup.**
   - `cli.ts ledger --package <Sept-rest> --ledger <production ledger after the pilot>`. It must equal
     `ledger-after-sept-rest.SIMULATED.json` if the production ledger equals `ledger-after-pilot.json`.
   - Media backup coverage with both required digests (BACKUP-INSTALL § W10).
6. **Extend, with the switches on.** Superseded by TD-88 (PROGRAMME-EXTENSION §10.3): `--allow-unpublished` is now
   refused; the command lists the missing (grade, date) pairs derived from the FINAL package with `--allow-missing`.
   As rehearsed in r5 (before TD-88): `pilot-programme extend --last-lesson-date 2026-09-30
   --allow-unpublished --recorded-by <operateur> --reference "<décision>"`.
   - Run the dry run first; expect `previous` 2026-09-01 / 2026-09-11 / 2026-12-12 and `publishedThrough` 2026-09-28.
     Then `--execute`, then `verify`, then copy `previous` and the new row into PRODUCTION-LOG.
   - **Without `--allow-unpublished` no date is accepted.** The dry run is refused with "14 eligible date(s) … (first:
     2026-09-14)", so the owner's `--allow-unpublished` decision (PROGRAMME-EXTENSION §8) is required for this package.
   - Why 2026-09-30 and not an earlier date: it is the last date of the package (MS 09-30), and the 10-A app clamps each
     route to its own last published date (PS 09-29, GS 09-28).
   - The 14 excluded dates are empty days with the library open. In the household's timeline, starting from day 10 on
     2026-12-25 (Friday, the clock counts weekdays including holidays):
     - PS: 09-14, 09-15, 09-22, 09-30;
     - MS: 09-18, 09-29;
     - GS: 09-15, 09-18, 09-21, 09-23, 09-24, 09-25, 09-29, 09-30.
7. **Deadline (PROGRAMME-EXTENSION §4).** Steps 1 to 6 (batch-4 README steps 2 to 8) must be done before the end of **2026-12-24** (Kinshasa). From
   2026-12-25 the household is on day 10 = 09-14: GS and MS from the new package, PS an empty day.

## 5. Not verified

- **Anything in production:**
  - the real ledger, store, recorded manifest list and per-route dates;
  - the launcher `teka-dbops.sh` / `v2-operator`, `web-install.sh`, the media install on W;
  - `withProduction` (TLS, pinned DSN, cluster identity, typed `PRODUCTION.` confirmation);
  - the real owner key and `owner-envelope.sh` itself (TD-93).
- **The production runner's** `readMigratorSettings` and `assertDedicatedTarget`: `local-prod.ts` replaces the
  connection.
- **The production `publish`, as an end-to-end CLI run.** The rehearsal ran the rehearsal path of `v2-release.ts`; its
  production core was run in a rolled-back transaction.
- **The real household's timeline.** It starts on 2026-12-12; the rehearsal used `starts_on` 2026-11-26 and backdated
  invitations to reach days 10 and 12 today. Day changes at midnight and a publication or `extend` during an open
  request were not exercised.
- **Coverage gaps in the browser runs:**
  - one replay per engine;
  - library playback was opened, not played to the end;
  - a clip's « ended » is recorded, not required;
  - in WebKit, the seed's first PS lesson finished before any clip started (r3), so media play is required per phase,
    not per lesson.
- **The 91922b75 app on dates past a route's last published date** (section 2, step 6).
- **The DB rollback script** `rollback-0033.sql`; media backup coverage; `teka_db_recovery.py` on this database.
- **Human gates:** no human listened to the audio or validated the content. The educator, rights and owner-acceptance
  gates of NEXT-PACKAGE §4–5 stay open.

## 6. Final candidate re-run (036a6fe6, Sept-rest package r5, TD-88 `--allow-missing`)

Coordinator request 2026-12-12: re-run steps 1–6 on the final candidate with the frozen batch-4 record
(`docs/v2-phase10a/batch4/release-record.conf`: package `ca449e1f…`, manifest `c9d61dd5…`, gate `ea8c049f…`, 25 editions
GS 6 / MS 10 / PS 9, 09-15-GS excluded). Branch `claude/v2-p10a-rehearsal` merged 04bce6f4, then 036a6fe6 (bc73cb1a:
revision suggestion in its own savepoint; kit README). Same rules: local only, test keys only.

Evidence root `EV/run-final/` (`EV` = `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/rehearsal`).
Build: `EV/builds/app-036a6fe6` (`build-final.log`, `build-final.exit`; built from the merge `91c43bc6`, `src` equal to
036a6fe6).

| Run | Tree | Result | Note |
|---|---|---|---|
| `r1-webkit-signup-ratelimit/` | e1414e70 (app 04bce6f4) | 129/141 | Harness: 5 sign-ups per minute per address; WebKit's first registration was limited, so every WebKit step failed. Steps 2–4 and Chromium all passed |
| `r2-household-cap/` | 2c7f7335 (app 036a6fe6) | 140/151 | Harness: the pilot admits at most five households; the three single-child households could not all be admitted next to the four |
| `r3-envelope-label-case/` | febc20cf | 123/151 | Harness: envelope labels must be lower case (`rig.ts`) |
| **`r4/`** | **1dbc9de7 (app 036a6fe6)** | **exit=0, 151/151** | Reference run. Receipt `EV/run-final/r4/exit` |

Steps of `r4` (`steps.tsv`):

| Step | Result |
|---|---|
| 0 record + packages | 11/11: the release record is frozen and its package, manifest, gate and state hashes match the files on disk; both packages verify; media rebind 0 |
| 1 published state (91922b75) | 18/18 + its operator/browser steps. 4 households (2 per engine) invited and backdated; three single-child households (PS, MS, GS) invited, given one child each, then revoked through the operator CLI one at a time (cap of five); 4 admitted afterwards |
| 2 migration 0033 | 10/10, nothing changed for the households (old app, then the 10-A app) |
| 3 additive publish of r5 | 17/17: 25 published next to the pilot's 24, store holds both manifests, ledger equals `ledger-after-sept-rest-r5.SIMULATED.json`, the dates per grade are the package's, one calendar version |
| 4 extend | 45/45 (below) |
| 5 browsers on the 10-A app | 3/3 + Chromium and WebKit `new` phases passed (below) |
| 6 rollback to the 91922b75 app | 4/4 + browser phases passed |

**Step 4, the `--allow-missing` lists printed by the refusals** (an `extend --last-lesson-date 2026-09-30` without the flag;
files `allow-missing-*.txt`). Each equals the list derived from the package by
`scripts/db/production/allow-missing-from-package.ts --grades …`.

- Multi-grade (the 4 admitted households, PS + MS + GS; refusal names `grades GS,MS,PS`), 14 pairs:
  `PS:2026-09-14,PS:2026-09-15,GS:2026-09-15,MS:2026-09-18,GS:2026-09-18,PS:2026-09-22,GS:2026-09-24,GS:2026-09-25,MS:2026-09-28,GS:2026-09-28,MS:2026-09-29,GS:2026-09-29,PS:2026-09-30,GS:2026-09-30`
- Single grade (one clone of the database per grade, after step 3; in the clone only that grade's single-child household is
  admitted, by rehearsal SQL; refusal names only that grade):
  - PS (4): `PS:2026-09-14,PS:2026-09-15,PS:2026-09-22,PS:2026-09-30`
  - MS (3): `MS:2026-09-18,MS:2026-09-28,MS:2026-09-29`
  - GS (7): `GS:2026-09-15,GS:2026-09-18,GS:2026-09-24,GS:2026-09-25,GS:2026-09-28,GS:2026-09-29,GS:2026-09-30`
  In each clone the 14-pair list is refused (`programme_unpublished`, stale pairs), the grade's own list gives `dry_run`
  and then `extended`. Each clone is dropped.
- Also checked: every date 09-14 … 09-30 without the flag is refused; `--allow-unpublished` is refused (`usage`); an
  allowance dated 2026-10-01 is refused (`usage`); `--last-lesson-date 2026-10-01` is refused (`programme_unpublished`);
  the 14 pairs plus an extra published pair are refused; 13 of the 14 are refused. The accepted dry run reports
  `publishedThrough` 2026-09-23 (GS's last date) with the switches on; the execute writes 09-01 … 09-30 and keeps
  `starts_on` 2026-11-26.

**Step 5, the empty day and its revision suggestion** (H2 PS on 2026-09-14, both engines, `*-new-result.json`):
- The view's `revision` is the latest earlier PS lesson the library lists (2026-09-11, « Je commence, je m’arrête »),
  checked against the database.
- The child home shows the empty-day text and the invitation. « Rejouer » links into the library (`mois=2026-09`,
  `lecon=<id>`). The suggested card is the one marked and it has focus; nothing starts by itself. The card was then
  played.
- No non-GET request to `/api/v2/pilot/` was sent between the click and the end of the library play. The attempt count
  stayed the same for the child (0 → 0) and for the whole database (12 → 12 in Chromium, 17 → 17 in WebKit).
- The parent zone (`?parents=1`) shows the « no new lesson » text and the library link.
- The rest of step 5 is unchanged from section 2: the seed rows are kept byte for byte, and the plays add 10 attempts.

**bc73cb1a (the suggestion fails alone), on a real database.** A new test describe in
`tests/integration/v2-pilot-programme.test.ts` ("P10B MINOR-3") has two cases. Neither adds a code hook: the first mocks a
module in the test, the second wraps the transaction object in the test.
1. GET through the real route handler. `libraryDomainOf` is mocked to throw; the library's edition scope is its only
   caller, so it throws inside the suggestion's savepoint. The GET answers 200 with the plain empty day: the same view
   without `revision`. The next GET suggests again. No attempt row changes.
2. A real PostgreSQL error inside the savepoint. Within one request transaction (`withActor`), the savepoint's first
   statement runs under `SET LOCAL statement_timeout = '20ms'` and sleeps, which raises SQLSTATE 57014. The view comes
   back without `revision`. On the same `ctx.tx` afterwards:
   - `statement_timeout` is back to its previous value (the savepoint rolled the SET back);
   - `select 1` works;
   - a second suggestion succeeds;
   - the request commits with 200, and nothing is recorded.
- Mutation check: with `library.ts` of 04bce6f4 (no savepoint), both cases fail. Case 1 answers 500; in case 2 the
  suggestion ran on the outer transaction. Log: `EV/run-final/integration-mutation-pre-bc73cb1a.log`.
- Integration suites `v2-pilot-family`, `v2-pilot-library` and `v2-pilot-programme` on the local PG17 cluster:
  **68/68 passed** (`EV/run-final/integration.log`, `integration.exit`, script `integration.sh`). Earlier attempts are
  kept: `integration-r1-env-missing.*` (the script lacked the test mail settings, so every household POST answered 500)
  and `integration-r2-before-standalone-fix.*` (68/68, before the new test was made independent of the earlier cases).

Not verified in this re-run: the owner-kit check (`owner-kit-check.sh`) was not re-run against the batch-4 kit, and
everything listed in section 5 still applies. This is a self-review; no fresh-context reviewer read the final re-run.

