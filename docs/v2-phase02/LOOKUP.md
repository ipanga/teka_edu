# V2 Phase 02 — C2: authenticated child schedule lookup

Branch `codex/v2-phase02-foundations`. Builds on C1 (`FEATURE.md`). It reads B's schema (`src/server/db/schema/v2.ts`, `teka_v2.*`) and A's contracts and calendar expander (`src/shared/contracts/v2/calendar.ts`, `src/server/v2/planning/calendar.ts`). It changes none of them.

## Files

| File | Role |
| --- | --- |
| `src/server/v2/application/lookup.ts` | `childSchedule`, `scheduleDateParam`, `v2CatalogReadable`, `v2CatalogReadiness` |
| `src/app/api/v2/foundation/children/[childId]/schedule/route.ts` | `GET /api/v2/foundation/children/{childId}/schedule?date=YYYY-MM-DD` |
| `tests/integration/v2-foundation-lookup.test.ts` | Real-route integration suite on a disposable database |
| `src/server/v2/feature.ts` | `v2FoundationProbe(catalog)` now takes the readiness value (correction, see "Probe") |
| `src/app/api/v2/foundation/route.ts` | Probe wired to `v2CatalogReadiness` (correction) |
| `tests/unit/v2-feature.test.ts` | Probe unit test with the readiness read mocked (correction) |
| `docs/v2-phase02/LOOKUP.md` | This note |

## Route

`GET /api/v2/foundation/children/{childId}/schedule?date=YYYY-MM-DD`

The checks run in this order:

1. **Gate.** `canUseV2Foundations()` is false → `404 not_found`, problem JSON, `PRIVATE_HEADERS` (no-store). This is decided before the path params, the session, `getEnv`/`getDb`, or any V2 module (dynamic imports are on the enabled branch only). No Set-Cookie. `POST/PUT/PATCH/DELETE` return the same 404. Once enabled, they return `405` with `Allow: GET, HEAD`.
2. **Identity.** `withActor` with no extra options (no body, not mutating). It handles session (sliding), the identity denial (401/403, staff refused), one request-context transaction (`ContextTx`, RLS as `teka_app`), and `loadActor`.
3. **Date.** There must be exactly one `date` param, `isIsoCivilDate` (a real day, 1970–2999). Otherwise `422 validation_failed` with `errors: [{ field: "date", code: "invalid_date" }]`. This runs after identity, so an anonymous caller gets 401.
4. **Child.** `authorizeRead` from `services/learning.ts`: the V1 `child:read` decision on current facts (active household, own active membership, unrevoked grant for a caregiver). Unknown, malformed, other-household, non-granted and revoked-grant children all get the same `404 not_found`. An archived child gets `409 child_archived`. The archive check runs after authorization, so an archived child of another household is still a 404. Refusals are `LearningRefusal`, mapped by `learningAbort`. A refusal body is the problem body only, with no schedule field.
5. **V2 reads** (below). The answer is `200` JSON, no-store, `dynamic = "force-dynamic"`.

## Response (`scheduleVersion: 1`)

```json
{
  "schedule": "v2_child_schedule",
  "scheduleVersion": 1,
  "childId": "<uuid>",
  "date": "2026-10-23",
  "status": "scheduled",
  "timeZone": "Africa/Kinshasa",
  "enrollment": {
    "source": "v2_enrollment",
    "gradeCode": "PS",
    "academicYearId": "2026-2027",
    "calendar": { "profileId": "…", "versionNo": 1, "releaseId": "…" },
    "startDate": null
  },
  "day": {
    "isoWeekday": 5, "eligible": true, "exclusionReasons": [],
    "statutoryHolidays": [], "observedHolidays": [], "vacation": null,
    "duringVacation": false, "vacationPolicy": "recommend"
  },
  "assignments": [{ "slot": 1, "lessonId": "…", "lessonVersion": 1, "titleFr": "…" }]
}
```

`status` takes one of these values:

| Status | Meaning | `enrollment` / `day` / `assignments` |
| --- | --- | --- |
| `catalog_unavailable` | The `teka_v2` schema is missing, the role lacks USAGE or table-level SELECT on a needed table, `runtime_toggle.published_read` is off or invisible, or the child's V2 calendar version is not in a published release / fails the `calendarConfig` contract / has the wrong academic year | null / null / [] |
| `no_enrollment` | No open V2 enrollment and no open V1 enrollment | null / null / [] |
| `mapping_unavailable` | No V2 enrollment. The open V1 level has no active V2 grade, or zero or several calendar profiles have a published version for that year | null / null / [] |
| `outside_calendar` | The date is outside the calendar range | set / null / [] |
| `before_start` | The date is before the V2 enrollment's `start_date` | set / set / [] |
| `not_a_learning_day` | Weekend, non-eligible weekday, statutory or observed holiday, or a vacation under `exclude` | set / set / [] |
| `no_assignment` | A learning day with no published assignment | set / set / [] |
| `scheduled` | A learning day with at least one published assignment | set / set / ≥1 |

### What is never returned

- Lesson `content` (activities, answers, media, template data). Only `content->>'titleFr'` is selected, and it is returned only if it passes the V2 plain-text rule (≤120 characters). Otherwise it is `null`.
- Any draft-release row. Calendar versions require `curriculum_release.status = 'published'`. Assignments must belong to the **current published pointer** (`published_release`) of the academic year, and their lesson version's own release must be published.
- Household id, actor id, media, reviews, sources, other households, and V1 names.

## How the enrollment, calendar and time zone are chosen

- **V2 enrollment** (`source: "v2_enrollment"`): the open `teka_v2.child_grade_enrollment` row matching the child **and** its household (explicit predicate plus RLS). The calendar is the pinned `calendar_profile_version`. If that version is not published or not visible, the status is `catalog_unavailable`. There is **no** silent fallback to V1.
- **V1 mapping** (`source: "v1_level_mapping"`): used only without a V2 enrollment, when the child has an open V1 `child_enrollment`. The grade is the active V2 grade with the V1 level code (`PS`/`GS`). The calendar is the highest published `version_no` of the **only** profile with a published version for that academic year. If there are several profiles, nothing is guessed (`mapping_unavailable`). This mapping is computed per request and never written.
- **Day:** A's `expandCalendar(config)` with the calendar's `defaultVacationPolicy`, then `calendarDayOn(date)`. No household overrides exist in the schema, so none are applied. `effective_from` is not used for selection (the pinned version is used as is).
- **`timeZone`:** the calendar's reference zone. It is `Africa/Kinshasa` (the V1 business zone) if it appears in `jurisdictionTimeZones`, otherwise the first listed zone. The date is the client's civil date, so the server never derives "today" here.

## Probe (`GET /api/v2/foundation`): database-backed (TEKA-V2-P02-CORRECT)

`lookup.ts` exports `v2CatalogReadiness(tx)`, which returns `{ version: <latest published pointer release id> | null, ready }`. In it, `ready` requires a readable catalog, `published_read`, and a published pointer.

The probe now uses it:

- **Disabled:** unchanged. `404 not_found` before anything else. Neither `@/server/http/route` nor `@/server/v2/application/lookup` is loaded, and the readiness read is never called.
- **Enabled:** both modules are imported dynamically. `withActor` (unchanged options, same auth) runs first. Inside it, `v2CatalogReadiness(ctx.tx)` runs on the request-context transaction (RLS as `teka_app`). The result goes to `v2FoundationProbe(catalog)`.
- `v2FoundationProbe(catalog = { version: null, ready: false })` copies only `version` (a string or `null`) and `ready`. It forces `ready: false` when there is no version. `feature.ts` stays pure: it does not import the lookup or any database module.
- A refusal from `withActor` (401/403) is returned unchanged, and the readiness read does not run.

The unit test (`tests/unit/v2-feature.test.ts`) mocks `@/server/v2/application/lookup`. The mocked `withActor` passes a sentinel `ctx.tx`. The tests check four things:
- the read gets exactly that `tx`;
- the not-ready and ready (`fixture-v2-r1`) bodies;
- no read on an actor refusal;
- `expectUntouched()` (disabled and 405 cases) includes "readiness not called".

## Correction: refusal helper (`refused()`)

The first version of `refused()` asserted that a refusal body has no `status` member. But every problem body (RFC 9457, `problemBody`) carries `status` as the numeric HTTP status. So all six refusal tests failed even when the route was right.

The helper now asserts all of the following:
- the HTTP status;
- no-store;
- `application/problem+json`;
- `{ status, code }` via `problemCode`;
- the body's numeric `status` equals the HTTP status, and the body's `code` matches;
- **none** of the schedule-only fields (`schedule`, `scheduleVersion`, `childId`, `date`, `timeZone`, `enrollment`, `day`, `assignments`).

No negative case was removed or relaxed: 401 anonymous, the five 404 children, the two 404 caregivers, 409 archived, 404 after revocation, and 404 cross-household with V2 data.

## Integration suite (`tests/integration/v2-foundation-lookup.test.ts`)

It uses `buildWorld("v2lookup", { seed: false })` from `helpers/learning.ts`: real Better Auth adults, real `/api/v1` routes for households and children, and a disposable `teka_test_*` database. `TEKA_V2_FOUNDATION=fixture` is set only in this file and restored afterwards.

Cases that always run:

- **Gate off:** flag absent, production with the flag, or an invalid flag. Each gives a 404 no-store problem with no Set-Cookie, with and without a valid cookie.
- **Refusals:** anonymous 401 (even with a bad date); unknown, malformed and cross-household children 404 (both directions, including the other household's archived child); caregivers without a grant 404; the owner's archived child 409 with no schedule field.
- **Validation:** date absent, empty, repeated, impossible (`2026-02-29`), short, before 1970, or with a time → 422.
- **Methods:** `DELETE` 405.
- **Owner read before any V2 publication:** `catalog_unavailable` with the exact body.

Cases that need migration 0024 are **skipped**, with a reason, when `teka_v2.child_grade_enrollment` is absent. They use a labelled superuser fixture: a fictional release `fixture-v2-c2-r1` with a calendar version (Mon–Fri, one statutory holiday, one `recommend` vacation), one PS lesson version with a hidden answer, and assignments on Fri/Sat. It is published with `teka_v2.publish_release($1)`. A later **draft** release adds slot 2 on the same day. The suite also sets `published_read = true` and creates two V2 enrollments (one with `start_date`).

- **Owner read:** exact body `scheduled`. Only the published slot 1 appears; there is no hidden answer, draft title, draft release, `content`, household id or user id.
- **Caregiver:** a granted caregiver reads the schedule. After the grant is revoked, it gets 404.
- **Calendar evaluation:** Saturday is `weekend`; the holiday is `statutory_holiday`; the vacation day is eligible with `duringVacation`; the day before the range is `outside_calendar`.
- **Start date:** `before_start`.
- **V1 mapping:** the GS V1 child maps via `v1_level_mapping`, and the enrollment row count is unchanged.
- **No enrollment:** `no_enrollment` with the exact body.
- **Cross-household:** still 404 with V2 data present.
- **Toggle off:** `published_read` off gives `catalog_unavailable` again.

**Fixture assumptions about B's 0024** (not visible when C2 was written):
- digests are `encode(sha256(convert_to(x::jsonb::text,'UTF8')),'hex')`;
- `teka_v2.publish_release(text)`;
- the superuser may insert draft rows and update `runtime_toggle`;
- `academic_year` 2026-2027 may already be seeded (`on conflict do nothing`, and the bounds are read back).

If B's SQL differs, only the fixture helpers in the test file need adjusting.

## Commands (compose `tools` service, as for every integration suite)

```sh
npm run test:unit -- tests/unit/v2-feature.test.ts
npm run test:integration -- tests/integration/v2-foundation-lookup.test.ts
npm run typecheck
npm run lint
```
