# Phase 07-B.1 — media work stream: manifest resolution (TD-2) and manifest limit (TD-4)

Written 2026-12-08 by Claude Code (media work stream), branch `claude/v2-p07b1-media` from `07dcf15`.
**Local only.** Nothing deployed, pushed, published, migrated or activated. No database migration. The owner preview
(4500/4501, `teka_test_p07a_owner`) was only read with `pg_dump` to clone it. **Self-review only**: no fresh-context
reviewer has checked this change yet (CLAUDE.md requires one for release-gate changes; see § Open).

Evidence (append-only): `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/media/`.

## 1. Problem

- **TD-2.** In the fixture store (`TEKA_V2_PILOT_MEDIA_MANIFESTS`, the local multi-month preview) every *unqualified*
  read used the first listed manifest (`loadPilotMediaIndex` default `store[0]`): the editorial draft check, the
  editorial reference pinning, the chooser / mascot / mouse-tutorial art. A correction pinned to a newer root was
  refused by the draft check until that root was listed first (07-B listed January v2 first). Lesson resolution and
  the media route tried manifests in listing order (outcome-equivalent, but the alt text / dimensions shown and the
  report order depended on the listing).
- **TD-4.** One constant, `PILOT_MEDIA_MAX_MANIFEST_CANDIDATES = 16`, was used both as the *per-request* candidate
  bound and as the *store-wide* limit: fixture list ≤ 16; release tools (`publishManifestSet`, `verifyManifestStore`,
  activation, the signed production approval's `manifestDigests`) refused a 17th approved manifest
  (`manifest_candidates_exceeded`), i.e. corrections become impossible during the first school year. The per-process
  parse cache was also 16 (LRU), so a store of more than 16 manifests would have re-parsed every manifest on every request.

## 2. Design

### Canonical store (production design) — unchanged semantics
Each edition is resolved **only** against the manifest of its own immutable `edition_approval` row (already so in
`family.ts mediaFor`, `library.ts indexOf`, `withReleaseApprovals`). Changes:
- The store-wide limit is a new constant `PILOT_MEDIA_STORE_MAX_MANIFESTS = 512`; `release-lib.ts MAX_MANIFESTS` uses
  it. The per-request bound `PILOT_MEDIA_MAX_MANIFEST_CANDIDATES = 16` stays and is documented as per request only (a
  media request needs ONE approved manifest that holds the granted ref; they all hold the same verified bytes).
- `withReleaseApprovals` sorts the candidate approvals by digest before the per-request slice (deterministic).
- The signed production approval may now list up to 512 sorted digests; its read cap rises from 16 KiB to
  `PRODUCTION_APPROVAL_MAX_BYTES = 64 KiB` (512 × 67 bytes ≈ 34 KiB + fields). Signature, key pin, exact-set equality
  with the database, expiry and every other check are unchanged; one digest over 512 is refused (`approval_invalid`).
- Every recorded digest is still verified at each publish and activation (`verifyManifestStore`, reads every manifest).
- Per-process parse cache for per-edition loads: LRU of 64 (was 16). The manifest bytes are still read and re-hashed
  on every request (only the parse of identical bytes in the same directory is reused); asset bytes are read and
  SHA-256-verified on every request.

### Fixture store (local preview) — order-independent, content-addressed
`loadPilotFixtureStore(env)` (new) loads every listed manifest with the exact earlier checks (own real subdirectory,
bytes hash to the listed digest, full manifest validation, stamp re-check of every manifest on every call, fail closed
as a whole) and returns, **in canonical order (ascending manifest SHA-256)**:
- `indexes` — the per-manifest indexes (never merged for a lesson);
- `holders` — content-addressed map digest → manifests holding it (the media route only looks there);
- `shared` — the unqualified index: every ref on which **all** listed manifests holding it agree exactly (canonical
  JSON of the entry, so key order in the file does not matter); a disputed ref (e.g. an id@version re-bound between
  November v1 and v5) is left out — fail closed, never « the first ». Each digest's file is read from a directory that
  lists it.
One store object is kept per process and rebuilt only when a manifest index changes.

Resolution rules (all order-independent):
- **Lesson** (`pilotMediaIndexFor`): all-or-nothing against ONE manifest in which every media use resolves (ref, kind,
  pinned digest, exact transcript). If several do, they pin identical ref → digest → transcript; the lowest manifest
  digest is chosen so even alt text / dimensions never depend on the listing.
- **Editorial draft check** (`checkPilotLessonMedia`, used by `checkPilotDraft`): resolved when ANY listed manifest
  resolves the whole lesson (the player's rule); otherwise the issues of the closest manifest (fewest issues, ties by
  digest) — `pilotMediaClosestIssues`. Single-root fixture: unchanged.
- **Media route**: holders of the requested digest, ascending, first one holding a PERMITTED ref of the grant
  (unchanged grant, child scope and byte verification).
- **Unqualified reads** (chooser, mascot, mouse tutorial, editorial reference pinning): the `shared` index.
- Scripts `publish-correction.ts resumeMediaIssues` and `media-history.ts` use the same order-free rules;
  `media-history-check` reports now also carry the chosen `manifestSha256`.

Unchanged: the store layout `<root>/<sha256>/{manifest.json, <sha256>.<ext>}` (append-only, immutable, MH-2 backup
compatible: `teka_media_backup.py` has no count limit and works per directory), the env variables, the child-scoped
media grant, production gating (`TEKA_ENV=production` still disables the fixture store), the canonical approval
model. The owner preview's env (January v2 listed first) keeps working unchanged; it may now be listed in any order.

### Why 512, and what it costs
A school year is ~10 monthly packages plus corrections (≈ 20–40 manifests; worst case one package per grade per month
with 3 corrections each ≈ 120). 512 covers > 4 worst-case years or > 12 typical years. Above it the tools refuse
fail-closed as before (`manifest_candidates_exceeded`); raising it further is a one-constant change whose costs are
measured below. Before reaching it (several years), per-academic-year stores are the next step.

## 3. Measurements (synthetic, this machine)

`docs/v2-phase07b1/media/scripts/bench-store.ts` (app code, fictional bytes): N manifests of 1,300 entries each (the
real roots hold 1,139–1,297 files, 419–523 KB manifests), 60 % of entries carried from the previous package. Node
v24.23.0, darwin/arm64, run concurrently with a full integration suite and a Next build (numbers are an upper bound;
the 120-manifest `verifyManifestStore` figure is visibly inflated by that load). Raw: `evidence/.../bench/bench.json`.

| manifests N | distinct digests | fixture cold load (startup) | fixture warm load / request (median, p95) | heap retained by store | media serve (median) | editorial check | release `verifyManifestStore` (all N) | canonical per-edition load (median) |
|---|---|---|---|---|---|---|---|---|
| 6 (today's preview) | 3,900 | 45 ms | 0.28 / 0.54 ms | 4.8 MiB | 0.57 ms | 0.38 ms | 43 ms | 0.45 ms |
| 16 (old cap) | 9,100 | 106 ms | 0.45 / 0.65 ms | 11.9 MiB | 0.61 ms | 0.43 ms | 94 ms | 0.40 ms |
| 40 (≈ 1 year: 10 months + 30 corrections) | 21,580 | 246 ms | 0.78 / 0.99 ms | 29.9 MiB | 0.93 ms | 0.85 ms | 206 ms | 0.40 ms |
| 120 (1 year, per-grade packages × 4 versions) | 63,180 | 803 ms | 3.3 / 5.7 ms | 86 MiB | 2.8 ms | 2.9 ms | 2,345 ms (load-inflated) | 0.98 ms |
| 240 (2 such years) | 125,580 | 3,084 ms | 4.1 / 6.4 ms | 172 MiB | 6.0 ms | 7.8 ms | 1,207 ms | 0.37 ms |
| 512 (ceiling) | 267,020 | 3,277 ms | 8.0 / 9.7 ms | 280 MiB | 9.1 ms | 8.6 ms | 2,525 ms | 0.40 ms |

Reading:
- **Memory.** Fixture store: ≈ 0.55–0.75 MiB per resident manifest of 1,300 entries (all listed manifests stay
  resident; local preview only). Canonical (production) app: NOT proportional to N — only manifests used by recent
  requests are parsed, LRU ≤ 64 indexes ≈ ≤ 45 MiB.
- **Startup.** Fixture: first request loads every listed manifest (8 in parallel): ≈ 6–7 ms per manifest. Canonical:
  no startup cost (lazy per edition).
- **Per request.** Fixture: one `lstat` + directory check per listed manifest (identity re-check, review 06-C S-2), so
  linear in N: < 1 ms at 40, ≈ 8 ms at 512. Canonical: independent of N (one manifest read + SHA-256 + cached parse,
  ≈ 0.4 ms for a 1,300-entry manifest).
- **File descriptors.** Bounded and independent of N: at most 8 concurrently open manifest files during a store load
  (`STORE_LOAD_CONCURRENCY`), one per media read; every handle is closed in `finally`.
- **Index size.** Manifest ≤ 1.5 MiB / 2,048 entries each (unchanged caps); env list ≤ 512 × 65 bytes ≈ 33 KiB.
- **Release tools.** `verifyManifestStore` reads and validates every approved manifest: ≈ 5 ms each, ≈ 2.5 s at 512.

## 4. Tests and runs

Exit codes and counts: § Results.

- `tests/unit/v2-pilot-media-order.test.ts` (new, 8 tests): seven fictional packages (SEP, OCT, DEC; NOV v1/v5 with the
  same ids re-bound — historical; JAN v1/v2 — correction with superseded v1 and corrected v2). All 120 orders of five
  packages and 42 orders of all seven give identical player maps, chosen manifests, draft checks, media-route answers
  and shared index; each edition resolves only in its own manifest(s); the draft check of the corrected lesson passes
  with January v2 listed first or last and is refused when January v2 is not listed; a 40-package store loads,
  resolves and serves; fail-closed with one missing manifest among many; constants.
- `tests/unit/v2-pilot-media-store.test.ts`: updated for the new semantics (shared unqualified index, canonical order,
  ceiling 512 instead of 16).
- `scripts/v2/release.selftest.ts`: 17 and 512 manifests accepted by `publishManifestSet`, 513 refused; a signed
  production approval listing 512 digests verifies, 513 is refused.
- App instance (port 4611, DB `teka_test_p07b1_media` = clone of the owner preview DB, the owner preview's media store
  read-only, build of this branch): see § Results.

## Results (receipts under `teka_edu-evidence/phase07b1/media/`)

| check | result | receipt |
|---|---|---|
| typecheck `tsc --noEmit -p .` | exit 0 | run in session after each change (last on `1e91fa1` + this doc) |
| lint `eslint --max-warnings=0 src scripts tests` | exit 0 | idem (docs/ is outside the lint and tsconfig scope; the bench ran with tsx) |
| unit, full (`vitest --project unit`) | exit 0, 74 files, **1672 passed** | `unit.log`, `unit.exit` |
| release selftest (`scripts/v2/release.selftest.ts`) | exit 0 (offline, production, manifest-store guards OK) | `release-selftest.txt` |
| integration, full (`npm run test:integration`, disposable `teka_ci*`) | exit 0, 51 files passed / 2 skipped, **920 passed / 28 skipped** | `integration/` (`head.txt` = `0509a5b`; `media-history.ts` report field was added during the run) |
| synthetic benchmark N = 6…512 | exit 0, every lesson resolved, every editorial check passed | `bench/bench.json`, `bench/exit` |
| app build (standalone, this branch) | exit 0 | `build.exit`, `build-head.txt` |
| every published edition of the owner-DB clone through the app resolver, 6 orders (`media-history-check`) | exit 0 ×6: **323/323 editions resolved** (Sep 69, Oct 66, Nov 63, Dec 66, Jan 59), 189 with learner rows, 6,021 files SHA-256-verified; per-edition chosen manifest **identical across the 6 orders**; MS `LSN2-MS-0103` / `LSN2-MS-0112` v1 (superseded) and v2 (corrected) all resolve, 26 files each | `history-check/summary.txt`, `compare.json` |
| HTTP on the app instance (4611, DB `teka_test_p07b1_media`, store read-only), 5 runs with 4 orders (preview, January v2 last, reversed, shuffled; preview twice) | identical in every order: Bisi's superseded `LSN2-MS-0112` v1 run history 26/26 media served and SHA-256-checked; library Amani PS 1,639/1,639 and Bisi MS 1,820/1,820 media served (Sep → day, corrected titles listed 2/2); editorial `/validate` of both corrected MS contents `available_private_evaluation`, 0 media issues, in every order (including January v2 listed LAST, the order the old `store[0]` check refused) | `http/summary.txt`, `http/*.json`, `http/orders-summary.txt` |

Not covered over HTTP: the v2 editions and the superseded `LSN2-MS-0103` v1 have no run for the probed child, so the
daily route returns no session for them (expected); they are covered by the library (v2) and by the app-resolver check
above (all four). No mutation route was called. No browser screenshot, no listening, no human gate.

## 5. Limits and open points

- Self-review only; a fresh-context review of `media.ts` (store, shared index, route) and `release-lib.ts`
  (approval size, ceiling) is required before merge (release-gate change).
- Fixture-store memory and per-request cost grow linearly with N (local preview only; documented above).
- 512 is a ceiling, not a design for unlimited years: per-academic-year stores (or retiring a year's approvals once
  no learner can reach them) are the next step, an owner decision for later.
- TD-12 (packages carry only used media) is unaffected.
- The canonical-store path was exercised by unit tests, the release selftest and the synthetic benchmark only (no
  canonical database run in this stream).

## 6. Fresh-context review findings, fixed (2026-12-08)

Evidence: `teka_edu-evidence/phase07b1/media/review-fixes/` (`receipt.txt`, `unit.log`, `fail-before-*.{log,txt}`).

- **A-1** `pilotMediaIndexFor`: when several manifests resolve a lesson, they must now agree on the FULL entry
  (canonical JSON) of every ref the lesson uses; a disagreement (same id@version and digest, other alt text /
  dimensions) is treated as an O-3 rebinding and the lesson is refused (player: no media, as any unresolved lesson;
  editor / history check: `entry_conflict:<activity>:<role>:<ref>`). Agreeing manifests still resolve (lowest digest).
- **A-2** `PilotFixtureStore.disputed` lists the refs left out of the shared index; the server warns once per store
  build (`[pilot-media] … disputed ref(s)`, ref keys only); `media-history-check` reports `disputedSharedRefs` and
  prints a WARNING line. The owner preview store has none.
- **A-3** `media-history.ts` `manifest` is documented as a position in the store as passed (ascending SHA-256 for an
  app-loaded fixture store); `manifestSha256` is the order-free identifier.
- **A-4** `readBundleFile` reads at most `min(size, max) + 1` bytes and requires exactly the fstat size.
- **A-5** signed approval files (rehearsal and production) refuse duplicate member names (`invalid_json`).
- Unit timeouts: the 120-order test took 1.3 s alone and 3.6 s in the full suite at load average ~10–12 (vitest
  default 5 s): CPU contention on hundreds of real store loads. The three heavy tests now have an explicit 120 s
  budget; every permutation is still checked.
