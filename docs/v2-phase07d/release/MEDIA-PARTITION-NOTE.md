# TD-26: partitioning the media manifests by school year (design note, Phase 07-D)

Written 2026-12-09 by Claude Code (release stream). **Design only, plus one warning.** Nothing here changes the
production path, a database or a deployed store. Owner decision 12 (partition by school year) is the basis. Implementing
the partition is an owner decision that has not been taken.

## 1. Why

The 07-C resource bench ran under production-like limits: 0.75 vCPU, 512 MiB, V8 heap limit 259 MiB. See
`docs/v2-phase07c/ops/README.md` § 5.

| Path | Result |
|---|---|
| Canonical store (production), per edition | Flat at 512 manifests. The LRU of 64 parsed indexes bounds memory |
| Release tool `verifyManifestStore` | OK at 512 manifests (9.5 s) |
| Preview-style fixture store (`TEKA_V2_PILOT_MEDIA_MANIFESTS`) | Keeps every listed manifest resident. 120 manifests fitted (heap 147 MiB). 256 and 512 aborted with "JavaScript heap out of memory" |

So the limit is real only for the local preview store. Every store still has the same nominal ceiling:
`PILOT_MEDIA_STORE_MAX_MANIFESTS = 512`.

## 2. Proposed partition (not implemented)

1. **One release-media root per school year.** The path becomes `…/media/v2-release/<yyyy-yyyy>/<manifest sha256>/`.
   - Approvals still name one manifest per edition (unchanged).
   - An edition's school year comes from its calendar profile. It does not come from the date of publication.
   - `verifyManifestStore` and the 512 ceiling apply per year.
2. **Resolving history.** History routes resolve through the edition's own `edition_approval` row, which carries the
   manifest digest. The year is derived from the edition. No cross-year index is needed.
3. **A closed year's root.** It stays read-only. It is never pruned while any database dump or the live database can
   reach it (MH-2). It is backed up forever.
4. **Backup partitions.**
   - The media backup repository is partitioned the same way.
   - The off-site prefix follows: `media/teka-v2/<yyyy-yyyy>/`. `teka_media_offsite.py` already takes the prefix as an
     argument, so no tool change is needed.
   - Each year has its own push ledger.
5. **Preview store.** `TEKA_V2_PILOT_MEDIA_MANIFESTS` lists the current school year only.

## 3. What this phase added: a warning only

`src/server/v2/pilot/media.ts`:

- `PILOT_FIXTURE_STORE_WARN_MANIFESTS = 96`. That is 80 % of the 120 manifests that were measured to fit, and well
  below 256.
- `pilotFixtureStoreSizeWarning(count)`.
- At or above 96 listed manifests, each fixture-store **build** logs one line. It does not log per request. The line
  holds the count, the threshold and "TD-26"; it never holds a path or a digest.
- The store still loads: this is a warning, never a refusal. Lists up to 512 manifests stay valid, as before. The
  canonical store is not touched.

Tests are in `tests/unit/v2-pilot-media-order.test.ts`, block "TD-26":

- the threshold and the content of the line;
- a 96-manifest store warns once over two loads and loads fully;
- a 3-manifest store does not warn.

## 4. Steps if the owner adopts the partition (each needs its own review)

1. Map the year: derive the school year of each approval from its edition's calendar profile, in the release tool.
   Then add `<yyyy-yyyy>` to the store path used by both the publisher and the reader.
2. One-time move of the existing per-digest directories into the year directory. A directory is content-addressed and
   immutable, so the move is a rename. Re-verify each one with `verifyManifestStore`.
3. Make the backup repository and off-site prefix per year (new prefix argument). Keep the old prefix read-only.
4. Rerun the resource bench for one year's worth of manifests in the preview store.

## 5. Not verified

- The number of manifests in the owner preview store today was not read: that store is out of bounds for this stream.
- No preview was started with 96 or more manifests. The warning is checked by unit tests only.
- The partition itself was not built and not measured.
