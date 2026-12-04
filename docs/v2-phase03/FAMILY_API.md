# TEKA V2 Phase 03 — family pilot API

Status: **authored, not run**. Fixture-only. Production is closed (feature gate + SQL database class).

| Piece | File |
|---|---|
| Route (GET, POST; HEAD via GET) | `src/app/api/v2/pilot/children/[childId]/route.ts` |
| Service | `src/server/v2/pilot/family.ts` |
| Wire | `src/shared/contracts/v2/pilot-transport.ts` (2026-12-04: `replayFromKey`, plan `run.key`) |
| Transition semantics (reused, pure) | `src/components/v2/pilot/transitions.ts` (`applyPilotTransition`, `initialPilotSnapshot`) |
| Storage (consumed as authored) | `src/server/db/migrations/0025_v2_pilot.sql` (`teka_v2_pilot`) |
| Integration suite | `tests/integration/v2-pilot-family.test.ts` |

## Gates, in order

1. `canUseV2Foundations()` (`src/server/v2/feature.ts`): `TEKA_V2_FOUNDATION=fixture`, `TEKA_ENV` test/ci, a local
   disposable database URL. Off: every method (GET, POST, PUT, PATCH, DELETE, OPTIONS; HEAD through GET) is the
   no-store JSON `404 not_found` of an absent path, before params, identity, session, database or any V2 import.
   On: PUT / PATCH / DELETE / OPTIONS are `405 method_not_allowed` with `Allow: GET, HEAD, POST`. This follows
   the convention of the Phase 02 V2 routes.
2. `withActor`: the session, the identity denial (401 / 403), and the active, verified, non-staff adult. On POST it
   also checks the exact Origin, `Sec-Fetch-Site`, `application/json`, and a bounded strict body (`pilotAction`;
   an unknown key is `422 unknown_field`) before any transaction starts.
3. V1 decisions on current facts (`services/learning.ts`):
   - GET needs `child:read`.
   - POST needs `child:record`, with the context checked first.
   - An unknown child, another household's child, a child with no grant or a revoked grant, or a malformed id all
     get the same `404 not_found`.
   - A read-grant caregiver gets `403 forbidden` on POST.
   - An archived child gets `409 child_archived`.
4. Database gate:
   - 0025 must be present: the schema and `teka_v2_pilot.family_open(boolean)` are checked through the catalog,
     so a missing schema closes the gate and never aborts the request.
   - The Phase 02 catalog must be readable, with `teka_v2.runtime_toggle.published_read` on.
   - `teka_v2_pilot.family_open(false)` must be true for reads, and `family_open(true)` for writes. These
     functions require the toggles `family_read` / `family_progress` AND a `fictional_fixture` database.
   - When the gate is off, GET answers `enabled: false` with nothing else, and POST answers `404 not_found` with
     `errors: [{ field: "pilot", code: "v2_pilot_unavailable" }]`.

All SQL runs as `teka_app` inside the single request-context transaction, under the 0025 RLS. No role is
privileged. Every editorial read is additionally pinned to the path child's own open enrollment route, because
the 0025 family-read policies are not scoped to one child (see Mismatches).

## The pilot day and plans

- **Day.** The day is always the explicit fixture override `PILOT_FIXTURE_DAY` = `2026-09-03` from the transport
  (equal to the packaged `plannedDate` of `content/v2/pilot/*.json`). It is checked with `isIsoCivilDate`, and is
  never read from the client, the clock, or a string that fails that check.
- **Route.** The route is the child's open `teka_v2.child_grade_enrollment` row:
  - its calendar profile version must belong to a published release;
  - its `settings` must pass `calendarConfig` for the same academic year;
  - its grade must be PS, MS or GS.

  The day must be an eligible day of that config (`expandCalendar` / `calendarDayOn`) and must not fall before
  the enrollment's `start_date`.
- **Plans.** There is one plan per slot (1 to `PILOT_MAX_PLANS`):
  - if this enrollment has an in-progress run on that route on an edition that is no longer visible, the plan
    is that run's edition (continuation);
  - otherwise it is the route's visible edition (`teka_v2_pilot.visible_edition`).

  An edition is offered only if all of these hold:
  - `public.teka_jsonb_sha256(content) = content_sha256`, computed in SQL;
  - `content` parses as `pilotLesson`;
  - `activity_count` equals the number of activities;
  - it is routed to this child's calendar version, grade, day and slot.
- **Placement.** The placement source is one of:
  - `v2_enrollment`;
  - `v1_level_mapping`: shown, but it has no plans and POST answers `409 enrollment_closed` /
    `v2_enrollment_required`, because a run needs a sidecar enrollment id;
  - `none`;
  - `unavailable`.

  `placement.enrollmentId` and `enrollmentOffer` are present only when the actor may enroll: an owner, the write
  gate on, and `family_enrollment_write` on. The offer is the newest published version of the fixture calendar
  profile `drc-preschool-2026-2027` for `2026-2027`, together with the active pilot grades.

## GET `/api/v2/pilot/children/{childId}[?lessonVersionId=…]`

- Answers `pilotChildViewWire`. It is a pure read: nothing is created.
- `lessonVersionId` must be at most one value matching the transport id format. Anything else is
  `422 validation_failed` (`lessonVersionId` / `invalid_lesson_version_id`), returned after the identity checks.
- `session` is set when the query names:
  - one of `plans`, or
  - **(history read)** an edition this child already has a run on and that RLS still lets the adult read. This
    covers a withdrawn or superseded edition with an ended or completed run.

  A plan's `run` is the latest run of that edition: `{ key, stage, activityIndex }` (`key` is the
  `replayFromKey` of a replay from the plans).

  A session contains the pinned lesson, media, the snapshot of the child's latest run on that edition (a resent
  replay answers its own successor's snapshot instead), and
  `history`: every run, newest first, at most 50. A history entry holds `startedAt`, `completedAt` (completed
  runs only), stage, index and `replay`. It never includes an adult, a score or a timing.
- Read-grant caregivers see the plans, run summaries and sessions with `canWrite: false`.

## Session media (GET session and POST open)

`session.media` is compiled by `mediaFor()` in `family.ts`, which awaits
`resolvePilotMedia(lesson.content, childId)` from `src/server/v2/pilot/media.ts`. The lesson is the pinned,
re-validated edition content, and `childId` is the path child after `authorizeRead` / `recordFactsNow`. Shape:

```jsonc
{
  "illustrations": {
    "MED2-PILOT-ART-APPLE@1": { "src": "/api/v2/pilot/media/<sha256>?child=<childId>", "altFr": "…", "widthPx": 256, "heightPx": 256 }
  },
  "audio": {
    "MED2-PILOT-VOICE-PS-ECOUTE-POMME-PROMPT@1": { "src": "/api/v2/pilot/media/<sha256>?child=<childId>", "transcriptFr": "Touche la pomme." }
  }
}
```

- Keys are `mediaRefKey(ref)` (`<mediaId>@<version>`), one per distinct pinned ref in the lesson.
- `src` is exactly the authorised same-origin pilot media URL: the pinned digest and the lower-case child id. The
  transport drops any other shape. The media route authorises and verifies the bytes on every fetch; the session
  never reads them. Only the bounded fixture manifest (`$TEKA_V2_PILOT_MEDIA_ROOT/manifest.json`) is read.
- The response never contains a filesystem path, a file name, manifest internals, or issue codes.
- **Fallback (empty maps, `{ "illustrations": {}, "audio": {} }`)** applies only to an expected `PilotMediaError`:
  - `disabled`, `root_unset`, `root_invalid`, `manifest_unreadable`, `manifest_too_large`, `manifest_invalid`:
    no usable fixture manifest. This includes synthetic tests and environments without one, which is intended.
  - `unresolved`: the manifest lacks a pinned ref, or the ref has the wrong kind, wrong digest, or a transcript that
    differs from its activity text. Resolution is all-or-nothing, so a partial map is never sent.

  The player then shows the French text of each prompt. The wire carries no reason.
- Any other error is rethrown and becomes the route's generic error response, with no detail: `lesson_invalid`,
  `child_invalid` and `src_invalid` (impossible for a re-validated edition and a normalised child id), or a
  non-`PilotMediaError`.

## POST `/api/v2/pilot/children/{childId}`

### `{ type: "open", lessonVersionId }` → `{ session }` (start / resume)

- `lessonVersionId` must be one of the child's current plans. Otherwise the answer is `404 not_found`
  (`lessonVersionId` / `lesson_not_offered`), the same for every household.
- Opens are serialised by `pg_advisory_xact_lock(hashtextextended('teka.v2pilot.family:<enrollment>/<day>/<slot>'))`
  (one lock per enrollment and route; start, resume and replay share it). After the wait, the facts, gate,
  enrollment and plans are re-read.
- If a run of (enrollment, edition) exists, the latest one is returned as-is with `200`, whether in progress
  (resume) or finished. If none exists, run 1 is inserted and the answer is `201`. Any other in-progress run of
  this enrollment on the same slot (an older edition) is ended as-is first.
- Start key: `o1-<first 40 hex of teka_jsonb_sha256({op:"open", enrollment, edition, run: 1})>`. It is
  deterministic, so a double start (concurrent, or a lost race) hits `lesson_attempt_idempotency_key`
  (`UNIQUE (enrollment_id, start_key)`) and is answered with the existing run (`200`).

### `{ type: "open", lessonVersionId, replay: true, replayFromKey }` → `{ session }` (replay)

A replay is an explicit intent bound to ONE completed predecessor run P. `replayFromKey` is P's run key (= its
attempt id): the plan's `run.key` (« Recommencer » from the plans) or the snapshot key of the completed session the
client shows (« Recommencer cette leçon »). `replay: true` and `replayFromKey` come together: either alone is
`422 validation_failed` (`replayFromKey` / `replay_from_key_required`).

- **Idempotency key of the intent.** The successor's start key is
  `r<n+1>-<first 40 hex of teka_jsonb_sha256({op:"replay", enrollment, edition, from: P})>`. Because
  `lesson_attempt_idempotency_key` is `UNIQUE (enrollment_id, start_key)`, P has at most one successor S, ever.
- Order, under the route lock with fresh statements:
  1. P must be this child's run (`404 not_found` / `replayFromKey` / `run_not_found` otherwise) on the named
     edition and the current open enrollment (`409 version_conflict` / `replay_run_mismatch` otherwise).
  2. **S already exists** (a concurrent duplicate, a retry, or a request arriving late, even after S was completed
     or ended, and even once P's edition is no longer the visible one): `200` with **S's** snapshot, header
     `Idempotent-Replay: true`, nothing written. Concurrent requests queue on the lock, so exactly one inserts.
  3. Otherwise P must be `completed` (`409 version_conflict` / `replay` / `replay_requires_complete`) and still
     the latest run of (enrollment, edition) (`409` / `replayFromKey` / `replay_stale`), and the edition must
     still be offered (`404 lesson_not_offered`). S = run n+1 is **inserted as a new row** (`201`) with a fresh
     snapshot (revision 1, intro of activity 1) and `replay: true` in its summary and history.
- P is never written: its row (state `completed`, summary, `finished_at`) and its `attempt_event` history stay as
  they were. The session history lists every run, newest first.
- A further replay names the newest completed run (S), so the chain stays linear: run 1 → run 2 → run 3.
- Start / resume above is unchanged by replays: once S exists, a plain open resumes S (latest run).
- Backstop: an insert that still meets `lesson_attempt_idempotency_key` re-reads S and answers it (`200`).

### Insert failures (start and replay)

- `teka_v2_pilot_edition_not_startable` → `409 lesson_not_available`;
- `lesson_attempt_one_open_uq` → `409 version_conflict` / `route_busy`;
- `42501` / `23503` → re-diagnosed on current facts.

### `{ type: "transition", request }` → `{ outcome: { status: "applied" | "conflict", snapshot } }`

1. `request.key` is the attempt id. The attempt is locked `FOR UPDATE`, using an explicit household and child
   predicate plus RLS. An unknown key, or one from another child, is `404 not_found` / `run_not_found`. A run
   that does not belong to the current open enrollment is `409 enrollment_closed`.
2. The stored snapshot is rebuilt from the row:
   - `key` = id and `revision` = row revision;
   - `sequence`, stage, `lastResult` and `transition` come from `progress.snapshot`;
   - `activityIndex` = `cursor`, and it must agree with the row.
3. The request digest `public.teka_jsonb_sha256({op:"transition", key, revision, sequence, transition})` is
   computed in SQL, so key order does not matter. If it equals `last_mutation_sha256` and the sequence is the
   current one, the request is an identical resend: `applied` with the current snapshot, no write, header
   `Idempotent-Replay: true`. Concurrent identical requests therefore apply once: the second waits on the row
   lock and then takes this branch.
4. `applyPilotTransition(lesson, storedSnapshot, request, null)` decides the outcome. The client's revision,
   sequence, cursor and answer are never trusted: the activity key is checked against the pinned edition, and
   the answer is re-checked with `checkPilotAnswer`. A `conflict` is returned with `200` and the current
   snapshot, and nothing is written.
5. An `applied` outcome is written with compare-and-set:
   - `revision = n+1 WHERE revision = n AND state = 'in_progress'`;
   - `cursor` = `activityIndex`;
   - `state` becomes `completed` at `complete`, with a summary;
   - mutation key `t<rev>-<40 hex>`.

   The 0025 trigger appends the `attempt_event` row.
6. On a closed edition (withdrawn or superseded with `resume_policy` `closed`), the guard raises
   `teka_v2_pilot_edition_closed`. The attempt is then ended as-is (state `ended`, cursor and progress unchanged,
   an `ended` summary), and **that write is committed**. The answer is `409 lesson_not_available`
   (`key` / `edition_closed`). The page then reloads and the successor edition is offered. If the policy is
   `resume_allowed`, the run continues normally.

### Stored documents (no answers, no score, no mastery)

- `progress`: `{ schema: "teka-v2-pilot-progress/1", run, snapshot: { sequence, activityIndex, stage, lastResult, transition } }`.
- `summary`: `{ schema: "teka-v2-pilot-summary/1", outcome: "completed" | "ended", run, replay, activityCount, activitiesCompleted, objectiveIds }`.
  It is derived only from completed actions. The child's answers are never stored; only their digest is kept in
  `last_mutation_sha256` / `attempt_event.payload_sha256`.

## Mismatches / coordination (reported, not worked around in SQL)

1. **Replay storage — RESOLVED 2026-12-04.** The live Chrome check found « Recommencer » answering
   `409 replay_unavailable` because the authored 0025 had `lesson_attempt_start_key UNIQUE (enrollment_id,
   edition_id)`. That key was removed from 0025 and from the Drizzle schema (local, unaccepted migration; the
   snapshot is regenerated by Codex). Kept: `lesson_attempt_idempotency_key UNIQUE (enrollment_id, start_key)`,
   the partial `lesson_attempt_one_open_uq` (one in-progress run per enrollment and route), the immutability of
   finished rows and the `attempt_event` constraints. The replay intent is now bound to its predecessor
   (`replayFromKey`, above); the integration tests verify `201`, the single successor under concurrency and late
   resends, the untouched completed run and the history across versions.
2. **Resume policy is not family-readable.** `edition_event` has only staff read policies, so the family path
   cannot know in advance whether a superseded run may continue. It offers the run as a continuation, and the
   attempt guard decides at the next write (`edition_closed` → ended as-is, committed).
3. **The editorial family-read policies are not child-scoped.** `visible_edition_family_read` and
   `lesson_edition_family_read` match ANY open enrollment the adult can see. As a result, a sibling's route is
   readable through RLS. The service pins every editorial read to the path child's enrollment route.
4. **Bounds.**
   - SQL `slot` is 1..4, while the transport allows `PILOT_MAX_PLANS = 3`. Slot 4 is never offered.
   - SQL `activity_count` is 1..32, while the contract allows `PILOT_MAX_ACTIVITIES = 6`. Larger editions fail
     `pilotLesson` and are not offered.
5. **Transport comment vs history read.** The transport comment says a session is present only for a planned
   lesson. This API also answers a history session for an edition the child has a run on, as requested. The
   transport's `load()` accepts it.
6. **Media.** Wired 2026-12-04: `mediaFor()` awaits `resolvePilotMedia` (see "Session media"). The integration
   test runs without a manifest by default (`TEKA_V2_PILOT_MEDIA_ROOT` unset → empty media). Its "session media"
   block writes a fictional manifest, with no bytes, to a temporary directory and asserts the compiled map, plus
   the fallbacks for a missing manifest, invalid JSON, and a missing ref. Reading the small manifest happens inside
   the request transaction; no media bytes are read there.
7. **Missing docs.** `docs/v2-phase03/STORAGE.md`, `PAGES.md` and `PLAYER.md` are referenced but absent from this
   worktree. This API follows the SQL and TS sources directly.
8. **Packaged content.** The packaged `content/v2/pilot/*.json` is `"mediaPinning": "unpinned"`: its media refs
   have no `sha256`, so it does not parse as `pilotLesson` as-is. The test pins fictional digests.
9. **Server reuse of a component module.** `src/components/v2/pilot/transitions.ts` is imported server-side. It
   is pure and has only type imports besides the contract and `snapshot.ts`. Moving it to `src/shared` would
   be cleaner.

## Not in scope

Staff and editorial routes (publication and withdrawal go through a separate task; the test publishes editions
as the table owner `teka_migrator`, labelled as a fixture), V1, media and transport files, Git, and production.
