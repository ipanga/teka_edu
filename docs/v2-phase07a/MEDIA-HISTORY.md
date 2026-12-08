# Phase 07-A: historical media preservation

Written 2026-12-08 by Claude Code (fresh-context engineer), branch `claude/v2-media-history-07a` (from 5c6a4a0).
**Local only. Nothing deployed, pushed, published or migrated. No production, VPS or other-worktree access.**
This is a self-review: no independent reviewer has checked it yet. The integration regression is **written but NOT
RUN** (see § Test evidence, "Not executed").

Starting point: `OPEN-GATES.md` lists, as a local-test limit, « editions pinned to November media-root-v1 bytes cannot
be served by v5 (fresh databases are unaffected) ».

## Answers

### Q1. Which editions and media ids are affected? Is O-3 enforced now?

Executed offline with the app's own code (`pinPilotLesson`, `pilotMediaIssues`, `pilotMediaIndexFor`,
`readPilotMediaFile`): `scripts/affected-editions.ts` → `evidence/affected-editions.json`.

- **14 `mediaId@1` whose bytes changed between v1 and v5** (all audio; the transcript changed too, so `pilotMediaIssues`
  reports `digest_mismatch` and `transcript_mismatch` for each):
  `MED2-NOV-V-GS-1111-3-{INTRO,PROMPT,RETRY}`, `MED2-NOV-V-GS-1113-1-{HELP,INTRO,RETRY}`, `MED2-NOV-V-GS-1125-1-INTRO`,
  `MED2-NOV-V-MS-1105-2-INTRO`, `MED2-NOV-V-MS-1106-2-{HELP,POS,PROMPT,RETRY}`, `MED2-NOV-V-MS-1127-2-INTRO`,
  `MED2-NOV-V-PS-1126-2-HELP`. Thirteen were re-synthesized under `@1` in phase D (v2), `GS-1125-1-INTRO` in phase E (v3).
  v4 dropped them; **v5 brought them back with the v3 bytes** through `--carry-root v3`.
- **3 ids dropped** (in v1, absent from v2..v5): `MED2-OCT-ART-NUMSTRIP6-GAP-3@1`, `MED2-OCT-ART-NUMSTRIP6-GAP-4@1`,
  `MED2-P04-ART-CARRY@1`.
- **8 of the 63 v1-pinned editions** (content of Git 62aeb72, the tree v1 was built from) do not resolve in v5; 55 do:

  | slot | lesson key | why |
  |---|---|---|
  | 2026-11-05/MS | pilot.november.LSN2-MS-1104 | MS-1105-2-INTRO@1 |
  | 2026-11-06/MS | pilot.november.LSN2-MS-1105 | MS-1106-2 HELP/POS/PROMPT/RETRY@1 |
  | 2026-11-11/GS | pilot.november.LSN2-GS-1108 | GS-1111-3 INTRO/PROMPT/RETRY@1 |
  | 2026-11-13/GS | pilot.november.LSN2-GS-1110 | GS-1113-1 HELP/INTRO/RETRY@1, P04-ART-CARRY@1 missing |
  | 2026-11-19/MS | pilot.november.LSN2-MS-1114 | OCT-ART-NUMSTRIP6-GAP-3/4@1 missing |
  | 2026-11-25/GS | pilot.november.LSN2-GS-1118 | GS-1125-1-INTRO@1 |
  | 2026-11-26/PS | pilot.november.LSN2-PS-1119 | PS-1126-2-HELP@1 |
  | 2026-11-27/MS | pilot.november.LSN2-MS-1120 | MS-1127-2-INTRO@1 |

  (`affected-editions.json`, `v1PinnedEditionsServedBy.v5.unresolvedEditions`, is the authoritative list.) v2 already failed 7 of them, v3 and v4 the same 8. These are exactly the 8 slots whose content
  the current tree changes, so a `--correct` run supersedes all 8 (and only them).
- **O-3 is enforced only partially; it can recur.**
  - Build (`build-october-media.py --prior-root`): checked only against the roots the operator names. v5 was built with
    `--prior-root v3 --prior-root v4` (first line of `media-root-v5.log`), not v1/v2, so the 14 conflicts with v1 passed
    (`checks-f2/o3-pairwise.txt` records them). A carried root that itself violated O-3 is carried silently.
  - Publish (`publish-correction.ts o3Conflicts`): compares the candidate only with the **visible** edition, not with
    older superseded ones and not with the served root.
  - Nothing compares the served root with every published edition. That is what the new check does (§ Strategy).

### Q2. Production design: can a correction leave a learner's run pointing at media no longer served?

Reasoned from code; not executed in this phase (the 05-B release selftest and `v2-release` integration suite cover the
publish-time guards, see `docs/v2-phase05b/publishing.md`).

**By design, no.** In the canonical store:
- each edition has one `teka_v2_release.edition_approval` row naming its `media_manifest_sha256`; the row is immutable
  (`edition_approval_immutable` trigger refuses UPDATE/DELETE; FK `ON DELETE RESTRICT`);
- the server resolves an edition **only** against the manifest of its own approval (`family.ts mediaFor`,
  `library.ts indexOf`, media grant `withReleaseApprovals`), from `<TEKA_V2_RELEASE_MEDIA_ROOT>/<sha>/`, re-hashing the
  manifest and every file on each request;
- a correction is a new edition (`supersedes` + `resumePolicy` in the package) with its own approval; the superseded
  edition keeps its approval, its content pin and its attempts;
- `publishPackage` refuses a new manifest digest unless every recorded digest verifies in the supplied read-only store
  (`manifest_would_orphan`, `verifyManifestStore`); rollout §9 forbids removing a store directory.
So the fixture failure mode (one root re-bound under the same id) cannot happen: two manifests may even disagree on an
id@version without harm, because no edition is ever resolved against another edition's manifest.

**Residual ways it can still happen in production** (all outside the correction flow):
1. An operator removes or alters a store directory or file. `verifyManifestStore` reads **manifests only**, not media
   bytes of earlier packages; a missing or altered file is found only when a child requests it (404, or 500 on digest
   mismatch). → the new check verifies every pinned file (canonical mode exists in the tool, local only).
2. **16-manifest cap (capacity, not loss).** `MAX_MANIFESTS = PILOT_MEDIA_MAX_MANIFEST_CANDIDATES = 16` applies to the
   **total** distinct approved digests at publish (`publishManifestSet`, `verifyManifestStore`) and at activation. With
   one manifest per monthly batch plus one per correction package, a school year exceeds 16. Then every further publish,
   including a correction, is refused (`manifest_candidates_exceeded`). Fail-closed: no learner loses media, but
   corrections become impossible. Needs an owner decision before the 17th approved manifest (options below).
3. Daily-route history grant: `pilotMediaGrant` considers the 32 most recent attempt editions of a child
   (`PILOT_MEDIA_HISTORY_EDITIONS`). A history session (`?lessonVersionId=`) of an older edition gets its media map, but
   its files 404 on the daily route. The library uses its own route and grant, so library replay is unaffected.

**What the child / parent sees when an edition's media do not resolve** (same code in both stores):
- Player (today, history session, resume): `mediaFor` returns empty maps (all-or-nothing, never a partial map); the
  player shows the French text of every prompt, no pictures, no sound. The run history (attempts, summary) is still
  shown. Executed for the 8 v1 editions under v5 alone: `resolvePilotMedia` throws `unresolved`
  (`evidence/serve-check.json`, `v5_alone.player`).
- Media route: per file. Under v5 alone 180 of the 197 per-edition digest requests are still served (shared files) and
  17 are 404 (the 14 re-bound + 3 dropped), which the player never asks for because its map is empty.
- Library: an unresolved lesson is listed with no cover, no intro clip, and plays with empty media.
- Resume after a correction with `closed`: the in-progress run on the superseded edition is still offered on its day;
  the next write is refused `409 lesson_not_available` and the run is ended as-is (history kept). With
  `resume_allowed` (fixture tool) the old edition must resolve in a served manifest, else the correction is refused.
- Observation (reasoned, not asserted by a run): in the fixture library, a corrected lesson appears once (the new edition)
  with status « Nouveau » even when the child completed the old version (status is computed per edition id). In the
  canonical library, completed editions are also listed from `past`, so a corrected lesson the child completed may
  appear twice for the same date (old: completed, new: new). Worth an educator / owner look; not a media issue.

### Q3. Does learner progress depend on media availability?

**No; only on edition ids.** Reasoned from code (the integration test that would prove it with row fingerprints is
written but not run):
- `0025_v2_pilot.sql` and `0027_*.sql` contain no reference to media or manifests; attempts store `edition_id`,
  route, `progress` jsonb and idempotency keys; the edition's pinned content is immutable.
- In `family.ts`, the write paths (`openPilotRun`, `replayPilotRun`, `pilotTransition`, `endAsIs`) never read media;
  `mediaFor` is only called by `sessionOf` to build the response body, and a media failure there is a fallback (empty
  maps), never an error. Transition grading (`checkPilotAnswer`) uses activity params only.
- Media availability changes no row: it only changes what is displayed. Earlier evidence (06-C rig, OPEN-GATES) proved
  learner-row preservation across publications through the app's handlers, on other content.

## Strategy

### Production (canonical store): keep the design, add a check, decide the cap

1. Keep the store append-only: one immutable `<sha>/` per approved manifest, never edited or removed; a correction
   publishes a new edition + approval; old editions keep their pinned manifest (already implemented and guarded).
2. Add a read-only verification of **every approved edition against its own manifest, bytes included**, before
   activation, after each publish and periodically. `scripts/v2/media-history-check.ts --release-root` does this
   locally; it refuses any non-disposable database. A production variant needs the owner's explicit authorization
   (`DEVELOPMENT_WORKFLOW.md` §0.5) and a reviewed operator wrapper; nothing was run against any service.
3. Owner decision on the 16-manifest cap before it is reached. Options: (a) bound manifests per media request (the
   runtime already only tries the approvals of the editions granting that digest) and drop the global publish-time cap;
   (b) monthly consolidation is **not** a fix (old approvals keep their digests); (c) accept the cap and plan at most 16
   packages for the pilot year. Option (a) is an app + operator-tool change that needs its own review.

### Fixture / local preview databases

1. **Never point a server at a root that does not serve every edition ever published to its database.** Run the check
   first; exit 0 is required:
   `TEKA_MEDIA_CHECK_DATABASE_URL=<local teka_test_* URL> tsx scripts/v2/media-history-check.ts --fixture-root <store> --manifests <v_new>,<v_old>,… --out <new.json>`
2. When a database already holds editions pinned to an older root (e.g. the 06-B preview DB on November v1), serve the
   **append-only fixture store**: `build-media-store.py --out <store> <newest root> <every older root still pinned>`
   (newest first: current editions resolve there; older editions fall back to their own manifest). Roots are copied by
   APFS clone; nothing is merged or edited.
3. Builds: pass **every** earlier root of the month as `--prior-root` (not only the last two), so a carried entry can
   never re-bind an id@version. Never `--carry-root` a root that conflicts with an earlier one.
4. Corrections: `--correct` with `closed` (default); `resume_allowed` only when the old edition resolves in a served
   manifest (already enforced).

No change to `src/` was needed: the multi-manifest fixture store (06-C) already resolves each lesson against the first
manifest that serves it entirely, and the canonical store already pins per edition. Production media security is
unchanged.

## What was added (commit on this branch)

| file | role |
|---|---|
| `scripts/v2/media-history.ts` | pure core: month candidates at a Git revision pinned like the publish tool; `checkEditionMedia` (server resolution + byte check per edition; fixture or canonical) |
| `scripts/v2/media-history-check.ts` | CLI: every published edition of a LOCAL disposable DB (one READ ONLY transaction) checked against a fixture root, fixture store or canonical root; private env (TEKA_ENV=test), DB URL from env only, report without child data, exit 0/1/2 |
| `tests/unit/v2-media-history.test.ts` | 8 unit tests: re-bound id fails alone / resolves in store [new, old]; missing or altered file reported; digest-mismatched or invalid content never trusted; canonical per-approval resolution; pinning refusals; DB-URL and store guards; production-looking DB never enables the fixture loader |
| `tests/integration/v2-media-history.test.ts` | the end-to-end regression (below), **unrun** |
| `tests/integration/helpers/test-db.ts` | label sanitizer keeps `_` so the DB is named `teka_test_p07a_media_<hex>` (still guarded by `assertDisposableDatabaseName`) |
| `docs/v2-phase07a/scripts/affected-editions.ts`, `serve-check.ts` | offline evidence scripts (Q1, Q2 serving) |
| `docs/v2-phase07a/scripts/run-integration.sh`, `run-checks.sh` | runners with logs and exit receipts |

## Test evidence

Inputs (read only): `teka_edu-evidence/v2-november-2026/media-root-v1` manifest
`15de595c0af45d7f41680882d9400fc199f6f426e59db6a89713f545b97d8e54`, `media-root-v5` manifest
`11ecd2922d8a78fce80a47ea029e717c21df1d02716cb1a8915cdd45089034b1`; v1-era content Git `62aeb72`; current content HEAD
`5c6a4a0`. Store built with `build-media-store.py --out <scratch>/media-store media-root-v5 media-root-v1`: exit 0,
`entries=1343 files=1250 verified=1250` (v5), `entries=1324 files=1241 verified=1241` (v1); `manifests.txt` = v5, v1.

### Executed

1. **Q1 / affected editions** (`evidence/affected-editions.json`): the 63 v1-era lessons pin and resolve in v1 (63/63);
   v5 alone 55/63; store [v5, v1] 63/63 (55 via v5, 8 via v1), 1286 files byte-verified. After-correction edition set
   (63 v1 + 8 corrected v2 pinned to v5): v5 alone 63/71 (the 8 superseded v1 editions fail); store 71/71
   (superseded v1 → manifest 1, all visible → manifest 0), 1421 files verified.
2. **Player and media route** (`evidence/serve-check.json`), app code `resolvePilotMedia` + `pilotMediaGrantFrom` +
   `servePilotMedia` with real bytes, for the 8 superseded v1 editions:
   - v5 alone: player gets 0 media for all 8 (`unresolved`); route 180 × 200, 17 × 404.
   - store [v5, v1]: player gets the full map for all 8 (22–27 refs each), every `src` is the pinned digest; route
     197 × 200, every body's SHA-256 equals the requested digest, 0 × 404.
3. **Unit, typecheck, lint**: see the receipt below.

### Not executed

- **The integration regression `tests/integration/v2-media-history.test.ts` was not run.** The local database
  credentials come from a chain of shared `runtime-env.sh` files under `/private/tmp`; in this session the chain failed
  to load (`runtime-env: replay env failed to load`), and inspecting it or rerunning it outside the sandbox was refused
  by the permission system. I did not work around that. Consequently **no `teka_test_p07a_media_*` database was
  created**, no learner rows were written, and the before/after row fingerprints do not exist yet.
  What the test does once run (`docs/v2-phase07a/scripts/run-integration.sh <run dir> <store> <evidence.json>`):
  publish the 63 v1-era lessons pinned to v1 through the real editorial route with `planCorrect`/`publishCorrect`;
  enroll PS/MS/GS fictional children and play, through the real family route, the 8 affected editions + 2 controls
  (2 left in progress); correct the month to HEAD pinned to v5 (`closed`); on v5 alone assert exactly the 8 superseded
  editions are unresolved by `media-history-check`, their history shows no media and an old digest 404s; under the
  store assert every edition ever published resolves, each history session has every pinned media, old bytes are served
  with the right SHA-256 (and not to a sibling child without a run), the in-progress v1 run has its media on its day;
  md5 of every `lesson_attempt` and `attempt_event` row identical after progress, after the correction, on v5 and under
  the store; finally the closed-policy write (409 `lesson_not_available`). It lists `teka*` databases before/after.
- Production: nothing. The canonical-mode path of the check tool is unit-tested only (no canonical database was used).
- No browser probe, no listening, no human gate.

### Receipt (local checks)

`docs/v2-phase07a/scripts/run-checks.sh` (nohup, `evidence/checks-receipt.txt`), on the tree of this commit minus this
document: `typecheck exit=0`, `lint exit=0`, `unit exit=0` — 72 files, 1647 tests passed (8 new in
`tests/unit/v2-media-history.test.ts`). The new integration file and `media-history-check.ts` are typechecked and
linted, not executed against a database.

Evidence hashes (SHA-256): `evidence/affected-editions.json` `15ebbe8ac3808bfbfde89294199f4c96f0456440aff6a44c769744681891201f`,
`evidence/serve-check.json` `afa2921d144053396f7e2b787ee6d456ea3f0d0e48a43f17f8298877c43029cf`; store build log
`evidence/media-store-build.txt`.

## Residual risk

- The DB half (entitlement SQL, RLS, learner-row invariance) of the strategy is proven only by code reading and by
  earlier phases' rigs until the integration test runs.
- Production: store tampering is detected only per request (until a verification run exists); the 16-manifest cap will
  block corrections later in the year; daily-route history media of editions beyond the 32 most recent 404.
- Fixture: the store must list every root still pinned by a published edition, newest first; a forgotten root makes the
  check fail (that is its purpose), not the store. The store and the check are local tools; they are not a production
  path.
- O-3 at build time still depends on the operator passing every earlier root.
