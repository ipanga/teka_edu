# V2 Phase 03 — family pilot pages and transport

Fixture only. Pages and client are in this session. The pilot API (`/api/v2/pilot/children/{childId}`) is built in a **separate backend session** against the shapes below. The single source of the shapes is `src/shared/contracts/v2/pilot-transport.ts`. Change that file, not this note, and keep both in step.

## Files

| File | Role |
| --- | --- |
| `src/app/app/pilote/page.tsx` | `/app/pilote`: active readable children of the displayed household |
| `src/app/app/pilote/[childId]/page.tsx` | `/app/pilote/{childId}`: child authorised server-side, shell, client view |
| `src/components/v2/pilot-family/PilotChildList.tsx` | Entry list (server) |
| `src/components/v2/pilot-family/PilotFamilyChild.tsx` | Child view (client): placement, plans, follow-up, player, exits |
| `src/components/v2/pilot-family/copy.ts` | French copy |
| `src/shared/contracts/v2/pilot-transport.ts` | Wire schemas, paths, fixture constants, browser client |
| `src/app/app/page.tsx` | One fixture-only link (rendered only when the gate is on and the household has an active readable child) |

The player (`src/components/v2/pilot/**`) is not modified. It is used through `PilotPlayer` props `lesson`, `snapshot`, `media`, `onTransition`, `completionActions`, `titleLevel={2}`.

## Gate and authorisation

- Both pages call `canUseV2Foundations()` first. When it is false they call `notFound()` (the static root 404) **before** awaiting params or search params, and before importing or calling `loadFamilyContext`, `listChildren` or `getChild`. The family modules are imported dynamically on the enabled branch only.
- `src/proxy.ts` still runs its usual session check on every `/app/*` path. With the gate off, `/app/pilote` therefore behaves exactly like any unknown `/app/*` path. The proxy is unchanged.
- Note for reviewers: `src/server/v2/feature.ts` says that only V2 route handlers import it. These two pages and the one-line check in `src/app/app/page.tsx` now import it too, as the task requires. The function is pure (no I/O).
- `/app/pilote` uses `loadFamilyContext` + `listChildren` on the displayed household and keeps active children only. A caregiver sees only granted children, with no count of the others.
- `/app/pilote/{childId}` uses `getChild` through `loadFamilyContext`, with the resource-household display rule. Unknown, other-household and non-granted children give the same 404. **Archived children also give a 404.**
- The page passes only the child id, its preferred name and household-carrying links to the client. Every pilot datum comes from the API.

## API: `GET /api/v2/pilot/children/{childId}[?lessonVersionId=…]`

`200` body (`pilotChildViewWire`):

```jsonc
{
  "pilot": "v2_pilot_child",
  "pilotVersion": 1,
  "childId": "<uuid, must equal the path>",
  "enabled": true,                                 // false: DB toggles / catalog off; the UI shows "not activated"
  "date": { "day": "2026-09-03", "source": "fixture" },
  "access": { "canWrite": true, "canEnroll": true }, // canWrite: owner or record grant; canEnroll: owner only (implies canWrite)
  "placement": {
    "source": "v2_enrollment" | "v1_level_mapping" | "none" | "unavailable",
    "gradeCode": "PS" | "MS" | "GS" | null,
    "academicYearId": "2026-2027" | null,
    "calendar": { "profileId": "drc-preschool-2026-2027", "versionNo": 1 } | null,
    "enrollmentId": "<open sidecar uuid>" | null    // only for source v2_enrollment AND canEnroll
  },
  "enrollmentOffer": {                              // null unless canEnroll
    "academicYear": "2026-2027",
    "calendar": { "profileId": "drc-preschool-2026-2027", "versionNo": 1 },
    "gradeCodes": ["PS", "MS", "GS"]
  } | null,
  "plans": [                                        // 0..3, derived by the server for date.day and the placement
    { "lessonVersionId": "<opaque id>", "slot": 1, "gradeCode": "PS", "date": "2026-09-03",
      "titleFr": "…", "summaryFr": "…", "activityCount": 3,
      "run": { "key": "<run key>", "stage": "intro|practice|solved|complete", "activityIndex": 0 } | null }  // latest run; key = replayFromKey
  ],
  "session": null | {                               // only when ?lessonVersionId names one of plans; a pure read
    "lessonVersionId": "<same>",
    "lesson": { "lessonId": "…", "version": 1, "content": <PilotLesson, teka-v2-pilot/1, pinned media refs> },
    "media": {
      "illustrations": { "MED2-…@1": { "src": "/…", "altFr": "…", "widthPx": 512, "heightPx": 512 } },
      "audio":         { "MED2-…@1": { "src": "/…", "transcriptFr": "…" } }
    },
    "snapshot": <PilotRunSnapshot> | null,          // the current run; null if never opened
    "history": [ { "startedAt": "<ISO>", "completedAt": "<ISO>|null", "stage": "…", "activityIndex": 0, "replay": false } ]  // newest first, ≤ 50
  }
}
```

Client-side rules (the backend may rely on them, but must not depend on them for safety):

- The client parses every response and **drops unknown keys**. An extra field is never rendered, but the API must not send adults, households, other children or names anyway. A view whose `childId` differs from the path is refused.
- Media keys must look like `MED2-…@<version>`, and `src` must be a same-origin absolute path (no scheme, no `//`, no `..`, no query, no fragment). Any other entry is dropped, and the player falls back to the French text.
- `session.snapshot` must be pinned to `session.lesson` (`lessonId`, `version`). Otherwise the whole response is unusable.
- The day is the fixed pilot day `2026-09-03`. The client never sends a date, and the server never accepts one.

## API: `POST /api/v2/pilot/children/{childId}` (strict JSON, existing mutating guards)

| Body | Meaning | Success |
| --- | --- | --- |
| `{ "type": "open", "lessonVersionId": "…" }` | Start the run, or reopen the current one (resume) | `200`/`201` `{ "session": <session, snapshot non-null> }` |
| `{ "type": "open", "lessonVersionId": "…", "replay": true, "replayFromKey": "<run key>" }` | One fresh run after the COMPLETED run named by `replayFromKey` (the plan's `run.key`, or the completed session's snapshot key). The completed run is kept unchanged. Idempotent per predecessor: a retry, a concurrent duplicate or a late resend (even after the new run finished) answers that same new run | `201` `{ "session": … }` when created, `200` (+ `Idempotent-Replay: true`) for a resend |
| `{ "type": "transition", "request": <PilotTransitionRequest> }` | One player transition (`src/components/v2/pilot/types.ts`) | `200` `{ "outcome": { "status": "applied" \| "conflict", "snapshot": … } }` |

- `lessonVersionId` must be one of the child's current `plans` (server-derived). Otherwise `404 not_found`.
- A stale or not-allowed transition is a **`200` with `status: "conflict"`** and the current snapshot. It is never a 409. An identical resend is answered "applied" with the stored snapshot, and nothing is applied twice.
- Writes require `canWrite`. A read-only caregiver gets `403 forbidden`.
- Refusals use the standard problem JSON: 401, 403, 404, 409 `child_archived`, 422, 429. The client maps the status (and `code` for 409) to a fixed French message and never shows server text. A 5xx, a network failure or an unreadable body counts as an unknown outcome. The client then re-reads the state, or lets the player offer to resend the same request. Nothing is ever re-sent automatically.

## Owner placement

The view posts the existing Phase 02 route `POST /api/v2/foundation/children/{childId}/enrollment` (unchanged). It builds the body only from `enrollmentOffer`, and only if the offer names the configured fixture calendar `drc-preschool-2026-2027` / `2026-2027`. Otherwise nothing is sent. The body is `{ gradeCode, academicYear, calendar: { profileId, versionNo }, startDate: null }`, plus `replaceEnrollmentId: placement.enrollmentId` when an open sidecar exists. The field code `v2_enrollment_unavailable` gets its own message. After any answer, the view reads the state again.

## UI states

- **Parent mode:** fixed-day notice, then a notice for read-only or record-only access, then the placement (with the owner form), an optional follow-up (lesson summary, progress, history, no score), and up to 3 plans with `Commencer` / `Reprendre` / `Recommencer`, or `Voir le suivi` when read-only.
- **Child mode:** the player plus two exits. `Arrêter pour aujourd’hui` (child exit) keeps the run and returns to the plans. `Espace parent` (parent exit) goes to `/app/enfants/{id}`. The completion screen offers back, replay and parent exit. Replay sends `replayFromKey` = the key of the run on screen (from the plans: the plan's `run.key`); the client refuses an answer that names that same run.
- **Reload / resume:** the open lesson is kept in `?lecon=` (via `history.replaceState`). A reload GETs the view with that lesson and resumes the stored snapshot without writing anything.
- **Refused:** a fixed French message, plus `Recharger` and the way back. A refusal during a transition replaces the player with that message.

## Tests

`tests/unit/v2-pilot-transport.test.ts` was prepared but **not written**: the file-write permission for `tests/` was declined in this session. It covers wire parsing, media filtering, enrollment body, client mapping and the page gates with mocked family modules. Nothing was run in this session (no shell). Codex runs `npm run typecheck`, `npm run lint` and the unit suite.
