# Phase 05-B application: production-compatible V2 (authorization §8)

Written 2026-12-05, updated 2026-12-06. Migration 0026 (final) was applied and repeated in the lab; 20 foundations /
release tests passed, including the household cap. Exact latest focused totals are in the report. No production access
and no live execution.

## Activation (all closed by default)

Every layer must be opened separately:

1. Environment: `TEKA_V2_RELEASE=canonical_pilot` and `TEKA_V2_RELEASE_CONFIRM=invited_households_only`, both exact,
   `TEKA_V2_FOUNDATION` unset (`src/server/v2/feature.ts`).
2. Database class `canonical_production` (or `canonical_rehearsal`, disposable tests).
3. Migrator-set switches: `teka_v2_release.runtime_toggle` (`family_read`, `family_progress`) and the existing
   `teka_v2.runtime_toggle` (`published_read`, `family_enrollment_write`).
4. A current row in `teka_v2_release.pilot_household` (at most 5; revoke by setting `revoked_at`).

## Owners of new and changed code

| Piece | File |
|---|---|
| Migration: release schema, invitations, approvals, restrictive RLS, history policy | `src/server/db/migrations/0026_v2_release.sql` |
| Capability | `src/server/v2/feature.ts` |
| Clock and admission | `src/server/v2/release/clock.ts` |
| Daily view and writes | `src/server/v2/pilot/family.ts` |
| Library, catch-up, past grades | `src/server/v2/pilot/library.ts` |
| Release media store and approval binding | `src/server/v2/pilot/media.ts` |
| Enrollment admission | `src/server/v2/application/enrollment.ts` |
| Gates widened to `canUseV2` | pilot child, media, library-media, tutorial and enrollment routes; four `/app/pilote` pages |
| Focused test (unrun) | `tests/unit/v2-release.test.ts` |

No new route was added. Editorial, foundation probe and schedule routes remain fixture-only. `phase01.css` is untouched.

## Design assumptions (please confirm)

- "Today" is the civil date in the invited household's zone, `Africa/Kinshasa` or `Africa/Lubumbashi`, set at invitation.
- Calendar exclusions and the annual boundary are the published calendar version's settings. Profile id and year are
  still the 2026-2027 constants; the next school year needs a code change.
- Late signup: nothing is assigned or recorded for earlier dates. The library offers every published eligible day
  from the start of the year as revision. A `startDate` does not narrow that catch-up in canonical mode.
- Library revision is the existing client-side replay and records nothing.
- Unpublished current day: no plan, plus a French line pointing to the library.
- Writes, including resuming an earlier run, need today to be an eligible day.
- History after a grade change: completed editions stay listed; any attempted edition stays readable.
- Canonical media: `TEKA_V2_RELEASE_MEDIA_ROOT`, manifest schema `teka-v2-release-media/1`, eligibility
  `invited_household_pilot`. Bytes are served only from a manifest whose SHA-256 is recorded in an approval of a
  granting edition (layout, written 2026-12-05, unrun):
  `$TEKA_V2_RELEASE_MEDIA_ROOT/<manifestSha256>/{manifest.json, <assetSha256>.<png|webp|mp3|ogg|wav>}`, one complete
  immutable directory per approved manifest, no symlinks, parent root mounted read-only. Install and verify it before
  publishing; never edit or delete it. With no `<sha>/` entry, the root `manifest.json` serves approvals of exactly its
  bytes. The mouse tutorial still reads only the root `manifest.json`. The publisher still refuses a second digest
  (`manifest_would_orphan`); `rollout.md` has not been updated. Ref, kind and content digest must match as before.
- V1 tables and routes are not written or changed. Migration 0026 adds a foreign key to `public.household`
  (internal triggers, brief lock on a V1 table).

## Gaps (release blockers unless stated)

- `meta/0026_snapshot.json` exists; journal pins are at 27 entries.
- `tests/integration/v2-release.test.ts` covers gates, invitation eligibility, origin and exact approvals, version
  publication, the cap under concurrent inserts, revocation, dates, private media and grade-change history.
- The household cap trigger serializes through a versioned singleton row, so it does not depend on the isolation level.
- An approval is one immutable row per edition: a wrong digest cannot be corrected, only replaced by a new version.
- Operator tool `scripts/operator/v2-release.ts` (see `publishing.md`): rehearsal commands plus a production path with
  a signed, atomic `calendar` and a signed `switches on|read-only` activation. Activation requires read-only before
  on, the exact recorded manifests (read-only store), 1..5 unrevoked admissions, canonical approved visible editions
  and a published calendar. `switches off` and `revoke` need no envelope. Evidence: offline selftest and focused
  fictional integration; no live execution.
- Unresolved: pinned TLS end to end, installer / one-shot command integration (no migrator entrypoint), owner
  authorization (signed envelopes, approver pin, backup receipt) and acceptance checks (dry run, rehearsal-rig run,
  owner go-ahead). No approval is recorded or implied.
- No production media volume or Compose, environment, backup or restore change. `src/server/config` does not
  validate the new variables (the capability itself fails closed).
- `/app` links to V2 only for an admitted displayed household and open database read switches (unrun, not seen in a
  browser). Non-invited households reaching `/app/pilote` pages get a
  closed or "disabled" view rather than a 404; data and writes are refused by the server and RLS.
- Some visible copy still says "pilote" / fixture (page titles, tags, entry note on the chooser).
- Library payload and query size grow over a school year (up to 230 days); not measured.
- Release manifest limits are the fixture limits (2048 assets, 1.5 MiB).

## Second session (2026-12-05)

Static changes: the fixture capability now refuses any database that is not
`fictional_fixture` (`pilotGate` in `family.ts` and `pilotReadOpen` in `media.ts`; since 0026 `family_open` also
opens canonical ones), the `/app` link, journal pins, the storage test's rollback case and
the new canonical suite.

## Checks to run

```sh
npm run typecheck && npm run lint && npm run test:unit
npm run db:migrate && npm run db:migrate   # disposable database only
npm run test:integration
```
