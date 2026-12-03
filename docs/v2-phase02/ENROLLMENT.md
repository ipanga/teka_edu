# V2 Phase 02 — C4: owner V2 enrollment

Branch `codex/v2-phase02-foundations`, base `17d3b785537f8e0f70661386e819fdc2bfcdbef1`. Uses B's schema (`teka_v2.*`, migration `0024_v2_foundations`), A's calendar contract (`src/shared/contracts/v2/calendar.ts`) and the C1 gate (`FEATURE.md`).

## Files

| File | Role |
| --- | --- |
| `src/app/api/v2/foundation/children/[childId]/enrollment/route.ts` | `POST /api/v2/foundation/children/{childId}/enrollment` |
| `src/server/v2/application/enrollment.ts` | `enrollChild`, `v2EnrollmentBody`, `v2EnrollmentAbort` |
| `tests/integration/v2-foundation-enrollment.test.ts` | Real-route integration suite on a disposable database |
| `docs/v2-phase02/ENROLLMENT.md` | This note |

## Route

Body (strict JSON): `{ gradeCode, academicYear, calendar: { profileId, versionNo }, startDate?, replaceEnrollmentId? }`.

1. **Gate.** `canUseV2Foundations()` false (flag absent, or `TEKA_ENV=production` whatever the flag) → `404 not_found`, no-store, no Set-Cookie, before params, session, database or any V2 module. `GET/HEAD/PUT/PATCH/DELETE/OPTIONS` give the same 404; once enabled they give `405` with `Allow: POST`. `HEAD` and `OPTIONS` are exported explicitly so Next never answers them itself (its automatic `OPTIONS` would otherwise bypass the gate); this same-origin fixture API has no CORS preflight. The two GET routes (probe, schedule) export `OPTIONS` the same way and keep `HEAD` delegated to their gated `GET`.
2. **Guards and identity.** `withActor` with `mutating: true`: exact Origin (`403 origin_required` / `origin_mismatch`), `Sec-Fetch-Site`, `application/json` (`415`), invalid JSON (`400 invalid_json`), strict bounded body (`422`) before any transaction; then 401 / identity denial and the request-context transaction as `teka_app` (RLS).
3. **Service.** Owner-only. A caregiver with a `read` or `record` grant → `403 forbidden`. Unknown, malformed, other-household, non-granted and revoked-grant children → the same `404 not_found`. Archived child → `409 child_archived`. DB toggles (`runtime_toggle.published_read`, `family_enrollment_write`) off → `404 not_found` with `errors: [{ field: "enrollment", code: "v2_enrollment_unavailable" }]`.
4. **Answers.** `201` created / replaced, `200` unchanged (identical retry, nothing written), `409 version_conflict` with `currentEnrollmentId` (an open entry exists, or `replaceEnrollmentId` is stale / unknown / not open), `422 validation_failed` / `date_outside_year` / `same_level`.

V1 data (`child_profile`, `child_enrollment` and its history) is never modified.

## Integration suite fixtures

- Adults, households and V1 children: real `/api/v1` routes.
- Caregiver memberships and grants: labelled PRIVILEGED FIXTURE (`helpers/scenario.ts`: `fixtureCaregiver`, `fixtureGrant`).
- Grant revocation: PRIVILEGED FIXTURE `update child_grant set revoked_at = now(), revoked_by_user_id = <owner A> where id = $1 and revoked_at is null`. The V1 check `child_grant_revocation_consistency` (migration 0003) requires both columns set together; this is the same paired form as `tests/integration/rls/isolation.test.ts`.
- V2 catalog and toggles: written as `teka_migrator` through `create_draft_release` / `publish_release`.
- Ground truth only through the superuser fixture handle; every authorisation assertion runs as `teka_app` through the route.

### Correction TEKA-V2-P02-CORRECT (enrollment-fix)

The caregiver test ("caregivers with a read or a record grant are 403; without grant / revoked grant 404") revoked the grant with `revoked_at` only, which the V1 check rejects, so the suite failed at that fixture line. The fixture now sets `revoked_at` and `revoked_by_user_id` together. Expectations are unchanged: before revocation `403`; after, read/record caregivers `403 forbidden` and the revoked caregiver `404 not_found`; positive control owner `201`.

## Commands (documented, not results; compose `tools` service, as for every integration suite)

```sh
npm run test:integration -- tests/integration/v2-foundation-enrollment.test.ts
npm run test:integration -- tests/integration/v2-foundation-lookup.test.ts   # includes explicit OPTIONS (3 routes) + enrollment HEAD
npm run typecheck
npm run lint
```

## Status and limits

- **Documented commands:** listed above; this note does not record their results.
- **Independent local testing:** Codex runs the suites on disposable `teka_test_*` databases (0024 applied there, below production) for the final SHA, and verifies method behaviour at the HTTP boundary independently. The author executed nothing: the enrollment-fix correction and the explicit `OPTIONS`/`HEAD` handlers were made with file tools only.
- **Production: NOT APPROVED.** The route stays a 404 in production whatever the flag; no production, deployment, dependency or Git write.
- Requires migration 0024 applied to the disposable database (the suite migrates with the reviewed SQL, 0024 included).
