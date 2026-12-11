# Phase 09-A: staged rollout, 1 → 3 → 5 households (PREPARED, NOT AUTHORIZED)

Starts where `FIRST-RELEASE-PROCEDURE.md` stops (step 14). Each stage, and each switch inside it, is a **separate
owner authorization**. The database refuses a sixth admitted household (0026 `pilot_household_guard` trigger, error constraint `pilot_household_limit`, advisory-locked;
`MAX_HOUSEHOLDS = 5` in the operator). Pilot content: the published, fully approved lessons of 2026-09-01 … 09-11,
PS/MS/GS. Rows are never deleted by any step below.

Operator form (W, through the v2-operator entry; envelopes signed on the owner's Mac):
`sudo "$D" --root "$ROOT" v2-operator "$SHA" "<name>" --confirm="op-<12 hex>" -- <invite|revoke|switches> --operator "<name>" --database teka_production [--execute --approval … --signature … --approver-key …]`
`invite` and `switches on|read-only` need a signed envelope; `revoke` and `switches --state off` need none (the stop must
always work). Household ids are typed at the terminal, never passed as arguments.

## Stage 1: owner household only

**Entry criteria (all):**
- `FIRST-RELEASE-PROCEDURE.md` steps 1–13b done, smoke green, coverage `covered: true` (DB + media);
- [AUTH-PROGRAMME] done (FIRST-RELEASE-PROCEDURE step 13b) and checked read-only by [AUTH-RO-6] (step 13c, as
  `teka_preflight`): one row, window 2026-09-01 … 2026-09-11, the owner's `starts_on`, `switchesOn: 0`
  (`docs/v2-phase09a/PILOT-ACCESS.md`). Without the row the invited household would get the real (December) calendar,
  not the pilot lessons;
- R50 captured and reviewed (not before 2026-12-12T15:40:00Z), R51 decided;
- real restore drill done; supervised device checklist ready (APP/QA stream);
- audio gate (G5b, amended 2026-12-11; `FIRST-RELEASE-PROCEDURE.md` §0): every audio file of every lesson visible to the
  stage is `HUMAN_ACCEPTED` or `AUTO_ACCEPTED` in the frozen acceptance-state file
  (`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/acceptance/acceptance-state.json`, schema
  `teka-v2-audio-acceptance/1`, sha256-bound), the critical-only human queue is empty for those lessons, and lessons with
  open items stay unpublished (excluded, not blocking);
- the owner names the household (its V1 household UUID) and time zone.

**Steps (each [AUTH]):**
1. `invite --time-zone Africa/Kinshasa` (owner household), envelope.
2. Overlay: `sudo $T --root $ROOT v2-enable <image id> <sha> --confirm=v2-<12 hex>` sets `TEKA_V2_RELEASE=canonical_pilot`
   and `TEKA_V2_RELEASE_CONFIRM=invited_households_only` (configuration change; bound to the running image; a later
   deploy or rollback closes V2 again).
3. `switches --state read-only`, envelope. Check: the owner household sees « Qui joue aujourd'hui ? » and the pilot
   lessons; an uninvited test account sees V1 only.
4. `switches --state on`, envelope (refused from off, refused without 1–5 households, a published calendar and approved
   editions with matching manifests).
5. Observe **1 school week** (owner may extend).

**Exit criteria (to ask for stage 2):** no stop line fired; supervised child sessions on the real devices completed
without a blocking defect; progress integrity counts match the sessions played (S1/S2 below); backups and off-site
heartbeats present every day; owner review written.

**Dated note (2026-12-11, Phase 09-A.1).** The exhaustive listening of ordinary audio no longer applies (owner
directive 2026-12-11); the audio criterion above replaces it at every stage. A lesson that becomes eligible later
(its open items resolved) is published by a new [AUTH-PUBLISH] under the same gate; a corrected audio file is new bytes
and needs a new verification. All other entry criteria, stop lines and rollbacks are unchanged.

## Stage 2: up to 3 households (+2)

Entry: stage 1 exit criteria met and an owner authorization naming the two households; PS, MS and GS all represented
across the households (selection rule, not a system gate). Steps: `invite` × 2 (one envelope each). Switches stay `on`.
Observe **1–2 school weeks**. Exit: as stage 1, over all three households.

## Stage 3: up to 5 households (+2)

Entry: stage 2 exit criteria met, authorization naming the two households. Steps: `invite` × 2; a sixth invitation is
refused by the database (constraint `pilot_household_limit`, reported by the operator as `household_limit`; rehearsed: 8 concurrent invitations → exactly 5). Observe **2–3 school
weeks**, then the owner review of ROLLOUT-PLAN step 8. Any wider activation is a new phase.

## Monitoring during every stage (read-only; no dashboard, alert or allocation change)

| Signal | Source / query (`deploy/ovh/monitoring/teka_r50_capture.py queries`) | Stop line |
|---|---|---|
| App health | Better Stack `/api/health`; `teka-release.sh status` | any sustained non-200 |
| Teka memory | Q4 `ovh_container_memory_working_set_bytes{name="tootiye-prod-web"}` | > 435 MiB (85 % of 512) sustained |
| OOM on the shared host | Q2 `ovh_container_memory_oom_kill_events_total` (Teka, FootRDC, SportRDC, MariaDB) | **any** increase |
| CPU | Q3 5-min rate | Teka at its 0.75 cap sustained; any FootRDC degradation |
| V2 errors / media / 409 | LogQL L1–L3 **only if** a Loki stream for the container is confirmed (unverified today); otherwise family reports + Better Stack | any 5xx on V2 routes; any 4xx/5xx on approved media; a reported silent clip |
| Progress integrity | SQL S1 (runs by state, last write), S2 (not-assessed), S5 (events per day) | refused or lost writes; counts not matching supervised sessions |
| Access | SQL S3 (admitted ≤ 5), S4 (switches), S6 (visible editions all approved) | admitted > stage size; a visible edition without its approval |
| Backups | 15-min snapshot heartbeat; daily media backup + off-site `check` | a missed heartbeat; coverage not covered |

## Stop and rollback (escalating; any one criterion is enough)

Criteria: cross-household exposure; a child-safety or content defect; broken launch or playback; refused or lost
progress writes; any stop line above; an oom_kill on the shared host; a backup failure.

| Order | Action | Measured locally | Effect on data |
|---|---|---|---|
| 1a | one household: `revoke` (no envelope) | 0.63 s CLI (`EV/stop/run.txt`) | rows kept; reads, enrollment and progress closed for that household |
| 1b | all V2: `switches --state off` (no envelope) | 0.47 s CLI; 0.056 s SQL | rows kept; every family read/write closed |
| 2 | overlay off: `sudo $T --root $ROOT v2-disable --confirm=v2-disable` (works during a DB operation, recovers a provably stale lock) | shell scenarios (fake Docker) | none |
| 3 | application rollback: `sudo $T --root $ROOT rollback --confirm=rollback` (one level, to the V1 image) | upgrade rig: V1 on the 0031 DB with V2 rows, ready | DB stays forward; V1 ignores V2 data |
| 4 | database: never automatic; a restore goes only into a NEW database and opens with V2 off (a restored `pilot_programme` row enables nothing: both family gates read closed) | recovery lab 170/170 (`EV/chain/recovery-lab-r10b.log`) | production DB untouched |

`EV` = `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/ops/`. Measured times are local; production
adds SSH, sudo and typing.

## End of the pilot programme: [AUTH-PROGRAMME-REMOVE]

When the owner ends the programme (after the stage-3 review, or after a stop that will not be re-enabled), and only
after `switches --state off`, on W through the reviewed production DB path:
`sudo $D --root $ROOT migrator <sha> --confirm=db-<12 hex> -- pilot-programme remove` (dry run), then the same with
`--execute` (it refuses while any V2 switch is on; the switch rows are locked `FOR SHARE` in the transaction). Exact SQL:
`DELETE FROM teka_v2_release.pilot_programme;` in one transaction, then the read-back (no row). Check afterwards:
[AUTH-RO-6] (FIRST-RELEASE-PROCEDURE 13c). Effect: back to calendar behaviour; household history and progress are kept and
reappear on their calendar dates. Changing `starts_on` instead is a new [AUTH-PROGRAMME] (`record` rewrites every column),
done with the switches off; moving it later moves pilot days back (PILOT-ACCESS.md « Known behaviours »).

**Re-enabling after a stop** follows the same order as the entry (read-only, then on), each with a new envelope and
a new authorization. After any restore, the broker and the restore drill leave every V2 switch off (TD-49, kept).

## Data preservation

- No step deletes learner rows; `revoke` and switches only close access. [AUTH-PROGRAMME-REMOVE] deletes the one
  programme row only (no household or child data).
- `attempt_not_assessed` is insert-only; `lesson_attempt` advances only through the guarded compare-and-set.
- Edition history and approvals are immutable; a corrected lesson is a new edition (resume policy per publication).
- Family data and progress from V1 are untouched by V2 (the upgrade rig proves no public row lost after the migration
  and after V1 runs on the upgraded DB).
