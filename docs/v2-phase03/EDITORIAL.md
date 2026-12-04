# TEKA V2 Phase 03 — pilot editorial workflow (fixture only)

Status: AUTHORED, NOT RUN. Codex reviews and runs it. Nothing here is approved for production; the workflow is
structurally unavailable there (see Authority).

Files:

| File | Role |
| --- | --- |
| `src/server/v2/pilot/editorial.ts` | validation, reads, writes, HTTP router, page gate |
| `src/app/api/v2/pilot/editorial/[[...path]]/route.ts` | route handler (disabled-gate 404, dynamic import) |
| `src/app/pedagogie/pilote/page.tsx` | editions list + JSON draft editor (`?depuis=<editionId>`: correction) |
| `src/app/pedagogie/pilote/edition/[editionId]/page.tsx` | facts, badges, text preview, publication / withdrawal, journal, versions |
| `src/components/v2/pilot-editorial/*` | client editor, review / withdrawal panels, badges, preview, fetch helper |
| `tests/integration/v2-pilot-editorial.test.ts` | real route, real MFA staff sessions, real 0025 policies and guards |

Storage is migration `0025_v2_pilot.sql` (`teka_v2_pilot.lesson_edition`, `edition_event`, `visible_edition`,
`runtime_toggle`), unchanged by this work. Validation uses the `teka-v2-pilot/1` contract
(`src/shared/contracts/v2/pilot.ts`), the Phase 02 rows read from the database as the staff actor, and the media
receipts of `media.ts`. `authoring.ts` is deliberately not used: it validates offline package manifests against file
foundations, and its "publish" mode requires a human-approved Phase 02 media index, whereas pilot media availability
for the private evaluation is independent of any human approval.

## Authority

Every request passes, in order:

1. `canUseV2Foundations()` (`TEKA_V2_FOUNDATION=fixture`, `TEKA_ENV` test/ci, a disposable `teka_test_*` /
   `teka_e2e_*` database, never production) **and** the editorial mode `TEKA_EDITORIAL_FEATURE=fixture`. Otherwise:
   the generic no-store 404 before any identity, session or database work (other methods: 404 disabled, 405 enabled).
2. `withActor`: Better Auth session, the existing staff MFA session rules (password_totp, 8 h absolute / 30 min idle,
   credential version), the request-context transaction as `teka_app`. Every POST additionally needs the exact
   `Origin` (= `APP_ORIGIN`), `Sec-Fetch-Site: same-origin` when present, `application/json`, and a bounded (80 KiB)
   strict body validated before the transaction.
3. SQL purpose class `fictional_fixture` (else 404), the existing `public.teka_editorial_roles()` (none: 403
   `forbidden` — parents, caregivers, Superadmin), the pilot toggle `teka_v2_pilot.runtime_toggle.staff_editorial`
   (off: 404), then `teka_v2_pilot.staff_roles()` (none: 403).
4. `X-Teka-Editorial-Actor` (sent by the pages): when present it must be the adult PostgreSQL just validated
   (409 `editorial_actor_mismatch`); it never selects an actor or a role.
5. The route's role matrix (below), then the service. Writes are column INSERTs under the 0025 RLS policies; the
   guard triggers re-check the digest, version, route, published foundations, state machine and visible pointer.

| Route | pedagogical_admin | editorial_owner |
| --- | --- | --- |
| reads, reference import, validate | yes | yes |
| create a draft / correction | yes | yes |
| publish | no (403) | yes |
| withdraw | yes | yes |

## API routes (base `/api/v2/pilot/editorial`)

| Method + path | Body | Answer |
| --- | --- | --- |
| `GET /` | — | 200 `{ editorial, mode: "fixture", contentOrigin, publicationScope, mediaEligibility, roles, editions[] }` |
| `GET /editions/{uuid}` | — | 200 `{ edition, content, events[], versions[], routeVisibleEditionId, check: { ok, issues, badges, sourceReleaseId }, nextVersionNo }`; 404 |
| `GET /reference/{PS\|MS\|GS}` | — | 200 `{ grade, suggested, content, pinning: { pinned, unpinned[], index } }` (nothing written) |
| `POST /validate` | draft body | 200 `{ ok, issues[], badges, nextVersionNo }` (nothing written) |
| `POST /editions` | draft body | 201 `{ editionId, lessonKey, versionNo, contentSha256, status: "draft", badges }`; 422 `validation_failed` + `errors[]`; 409 `version_conflict` (+ `currentVersion`) |
| `POST /editions/{uuid}/publication` | publication body | 201 `{ status: "published", eventId, supersededEditionId, resumePolicy, scope, mediaEligibility }` |
| `POST /editions/{uuid}/withdrawal` | withdrawal body | 200 `{ status: "withdrawn", eventId, resumePolicy, actorRole }` |

Draft body (strict):
`{ lessonKey, expectedVersionNo, gradeCode: PS|MS|GS, calendar: { profileId, versionNo }, assignmentDate, slot: 1-4, sourceReleaseId?, baseLessonVersionId?, content }`.

Publication body (strict):
`{ decision: "publish", reviewedSha256, expectedVisibleEditionId: uuid|null, resumePolicy: "resume_allowed"|"closed"|null, scope: "fixture_private_evaluation", review: { contentReviewed: true, mediaNotHumanApproved: true, notForProduction: true }, ownerWords }`
— `resumePolicy` is required exactly when `expectedVisibleEditionId` is not null. Any other scope or any extra field
(e.g. `public`, `production`) is 422. The stored, guarded `reason` is
`Revue explicite sha256:<reviewed digest> · portée fixture_private_evaluation · <ownerWords>`.

Withdrawal body (strict): `{ reviewedSha256, resumePolicy: "resume_allowed"|"closed", reason }`.

Refusals: 401 / 403 (`mfa_required`, `forbidden`, `origin_required`, `origin_mismatch`), 404, 409
(`version_conflict`: stale version, stale reviewed digest or moved route pointer; `editorial_state_conflict`: not a
draft any more, or a live Phase 02 assignment; `lesson_not_published`: withdrawal of a non-visible edition), 415,
422 (`validation_failed` with field codes, `unknown_field`). There is no Idempotency-Key: a replay is refused by the
SQL keys (`lesson_edition_version_key`, `edition_event_once_key`) with a 409, never applied twice.

## Workflow

1. **Draft.** The JSON editor (or `GET /reference/{grade}`, which pins the repository's fictional reference lesson on
   the media manifest) fills the content. `POST /validate` runs every check; `POST /editions` runs them again and
   creates the version only if all pass. SQL computes `content_sha256 = public.teka_jsonb_sha256(content)`.
2. **Checks** (draft creation, edition view, publication): `teka-v2-pilot/1` contract; active pilot grade; published
   calendar version whose settings parse, the date on or after its effective date, in its year, in September (the
   0025 pilot window) and an eligible learning day; slot 1–4; a published source release of the same academic year
   (default: the calendar's) with a version of **every** objective of the content for that grade; optional published
   base lesson of the grade; no live Phase 02 `daily_assignment` of another lesson on (calendar version, grade, date,
   slot); every pinned media ref present in the manifest with its digest, kind and exact transcript.
3. **Review and publication.** The edition page shows the digest, the badges and a text preview of every French text
   and activity configuration (no immersive player: pilot media are served only to an authorised child). The owner
   ticks the three explicit acknowledgements, writes their words and publishes. The request binds the reviewed digest
   and the route pointer the page showed; SQL re-checks both under the route lock.
4. **Correction.** « Corriger » prefills the editor with the next version number (`nextVersionNo`) on the same route.
   The new version is a new immutable row; publishing it with `expectedVisibleEditionId` = the visible version and a
   resume policy records `superseded` on the predecessor (by the 0025 trigger) and moves the pointer.
5. **Withdrawal.** Only the route's visible edition; reason and resume policy are recorded; the pointer is removed.

Badges: `contract`, `objectives`, `calendar`, `route`, `media` (`available_private_evaluation` = listed in the
fixture manifest, which states `isolated_evaluation_only`), `mediaEligibility`, and `humanMediaApproval: "none"`.
Media availability is independent of any human approval and is never shown as one.

## Demo fixture procedure (local, disposable database only)

1. A disposable database (`teka_test_*`) migrated through 0025 by the reviewed runner; the V1 editorial fixture
   accounts (MFA editorial staff: one `pedagogical_admin`, one `editorial_owner`).
2. Environment: `TEKA_ENV=test`, `TEKA_EDITORIAL_FEATURE=fixture`, `TEKA_V2_FOUNDATION=fixture`,
   `DATABASE_URL` = the disposable database, `TEKA_V2_PILOT_MEDIA_ROOT` = an absolute directory (outside `public/` and
   `.next/`) holding a `teka-v2-pilot-media/1` `manifest.json` that lists the pilot media of
   `content/v2/pilot/media-requests.json` (bytes are needed only to serve them, not to validate a draft).
3. Labelled privileged fixture (local superuser of that database): a draft `teka_v2.curriculum_release` of
   `2026-2027`; `teka_v2.objective` + `objective_version` rows for `LAN.VOC.PS.01` (PS), `LAN.VOC.MS.02` (MS),
   `MAT.CARD.GS.01` (GS); `calendar_profile` `drc-preschool-2026-2027` + version 1 with
   `content/v2/foundations/calendar-drc-2026-2027.json` as settings (`settings_sha256 = public.teka_jsonb_sha256(settings)`);
   `select teka_v2.publish_release(<release>)`; `teka_v2.runtime_toggle.staff_draft_read = true`;
   `update teka_v2_pilot.runtime_toggle set staff_editorial = true where id = 1`.
   `tests/integration/v2-pilot-editorial.test.ts` (`isolatedWorld` arrange) is the executable version of this step.
4. Sign in as the pedagogical admin, open `/pedagogie/pilote`, « Importer la référence PS », « Vérifier »,
   « Créer le brouillon ». Sign in as the editorial owner, open the edition, review, publish. « Corriger » to make
   version 2, publish it over version 1 with a resume policy; withdraw it with a reason.

Never on `teka_dev`, a canonical database or production: `staff_roles()` answers `{}` there and the route is 404.
