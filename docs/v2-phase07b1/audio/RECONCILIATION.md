# « 4,499 files unchanged » vs the two January intro clips @2 (Phase 07-B.1, task 6)

Script: `tools/audio-prep/probe/reconcile_media.py` (standard library, read-only). Output:
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/audio/reconciliation/reconciliation.json`
(full lists of sha256). Run 2026-12-08 on worktree commit `07dcf15` content.

## What « 4,499 unchanged » means, precisely

The sound registry (`docs/v2-phase06/sound-registry/sound-registry.tsv`, built Phase 06-C) lists **4,499 distinct audio
files** (4,788 media references). « Unchanged » is true of those files: none was regenerated or overwritten (store and
media roots are content-addressed: a file name is its sha256; this script checked presence, not bytes; the files used by
the 07-B.1 previews were hashed and matched). It is **not** true that the lesson audio set is still exactly those 4,499 files: Phase 07-B re-worded two January
MS intros (review 07-A Q-6/Q-7) and synthesized them as **new versions @2**, recorded in
`docs/v2-january/media/media-versions.json`.

| Count | Value |
|---|---:|
| Registry files (unique sha256) | 4,499 |
| New versions since the registry | **2** |
| Distinct lesson audio files known (registry + new) | **4,501** |
| Audio references in the six media-root manifests of the owner-preview store (Sep, Oct, Nov v5, Dec r3, Jan v1, Jan v2) | 5,581 refs, 4,736 distinct `mediaId@version`, 4,447 unique sha256 |
| Registry files still present in at least one of these six manifests | 4,445 |
| Registry files in none of the six (all September: 46 used once, 8 unused in the registry) | 54 (listed in the JSON; not investigated further) |
| Store folders present and complete (every manifest audio file present, `.wav` or pilot `.mp3`) | 6 / 6 |

## The two @2 clips

| mediaRef | sha256 | In registry | Referenced by current lessons |
|---|---|---|---|
| MED2-JAN-V-MS-0107-2-INTRO@1 | `dee52f558151776c9395a02c58ac0c8c477c87170064b22a3d099ecff537b2bc` | yes | no (historical, kept) |
| MED2-JAN-V-MS-0107-2-INTRO@2 | `da6381cc951e8e46808b49d817eee8a6fe4f43e2343cfcb0e0274427db46b1f6` | **no (new)** | yes: LSN2-MS-0103, 2027-01-07 |
| MED2-JAN-V-MS-0120-3-INTRO@1 | `4d30e65977ed2e031fa2fab8c795a123a08c0c61282298ab654afa594f60253c` | yes | no (historical, kept) |
| MED2-JAN-V-MS-0120-3-INTRO@2 | `9e349e68faea053fdeee23e4f26d807aca8cd0ae63e0ed35e838388b0ed546d5` | **no (new)** | yes: LSN2-MS-0112, 2027-01-20 |

Both @1 files remain in the `january-v1` media root (manifest `30f83732…`) and in the registry; both @2 files are in the
`january-v2` root (manifest `02d1ef6c…`). Append-only rule respected.

## Active runtime references (current lesson files → clips)

« Editions visible now » is taken as the current `content/v2/<month>/<date>/<grade>.json` lesson files (September 2026 to
January 2027); the owner-preview database was **not** queried (read-only rule; the coordinator owns the preview).

| Count | Value |
|---|---:|
| Audio references in current lessons | 4,665 (all resolve to a manifest sha256; 0 unresolved) |
| Unique files they reference | **4,387** |
| … of which registry files | 4,385 |
| … of which new @2 files | 2 |
| Registry files not referenced by any current lesson | 114 (includes the two @1 intros; the rest not broken down here) |

## Correct wording from now on

« The 4,499 registry files were not regenerated or modified. Since the registry, two new January versions (@2) were
added; lessons now reference 4,387 distinct files (4,385 registry + 2 new); 4,501 distinct lesson audio files exist in
total. » The two @2 clips need their own listening (G5b) like any new bytes; the registry should be rebuilt to include
them before G5b planning (not done here: the registry is owned by the content stream).
