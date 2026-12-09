# Phase 07-D content stream (owner order §7, §8)

Written 2026-12-09 by Claude Code, branch `claude/v2-p07d-content` (from `v2-phase07c-candidate` 3fb7b21). Local only:
nothing pushed, published, adopted or approved. The owner-preview database `teka_test_p07a_owner` was only read
(READ ONLY sessions). No lesson, media file or learning record was changed or deleted. Self-review only; no human gate
is closed.

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/content/`.

| Goal | Result | Where |
|---|---|---|
| 1. 46 unadopted September wording corrections | French owner report + static listening/compare page (390 px, offline). Proposals: 16 « candidat à l’adoption (défaut documenté) », 30 « décision de principe du propriétaire d’abord » (adult-led, reason not documented). No human review exists for any of the 92 files, except one 07-A voice comparison (relative preference) on one old file. | `RAPPROCHEMENT-SEPTEMBRE.md`; page `…/phase07d/content/site/index.html` |
| 2. 2026-09-03 edition-2 sources vs the DB | Read-only export (`tools/query.sh`) + comparison (`tools/verify.mts`): 6 editions, 0 discrepancies (DB hash, 07-C dump export, committed JSON, builder pin, re-pinned source). Provenance table in the report. | `…/baseline-db-verify/run-1/` |
| 3. ps1202-3 | Previous vs corrected (non approuvée) side by side on the page (text, images, audio). Owner preview still has only edition 1 (read-only check); not published there. | page § ps1202-3; `…/ps1202-3/` |
| 4. 54 September files | Reclassified with the 07-C tool and a fresh read-only DB sha list: identical (46 + 8). All 54 present with matching hashes; nothing deleted. | `…/sept-audio-54/` |
| 5. Builder TD-31 / TD-23 | `install` writes `release-<sha256>.json` into the store; non-first-release builds need `--prior-store` and read every store release, keyed by release-manifest digest (review MINOR-6/8); ledger must hold every edition of every release: `ledger_stale`, `release_manifest_missing`, `release_manifest_unknown`, `release_history_required`; `--release-manifest` only for packages installed before 07-D; `--unpublished-release`; `ledger_partial` + `--new-key`; `baseline_edition_changed` (removes the @3 → `baseline_edition_unknown` lockout). Recorded in `inputs.history`. | `scripts/v2/package-builder/`, `docs/v2-phase07b/ops/PACKAGE-BUILDER.md` §0c–0e |
| 6. Class transition | Unchanged (decision 6 as in 07-C). | — |

Tools (`tools/`): `rapprochement-data.py` (read-only data), `render-rapprochement.py` (report + page, media copied and
re-hashed), `query.sh` / `verify.mts` (goal 2), `probe.mts` (builder before/after scenarios).

Builder fail-before / pass-after (`…/builder-probe/`): on the 07-C builder every stale, partial and baseline-changing
scenario was built (and the baseline one led to `baseline_edition_unknown` on the next build); on 07-D each is refused
with its code, and the declared variants build. CLI procedure (`…/builder-cli/run-1/`): 17/17 steps as expected.

Rehearsal scripts (`docs/v2-phase07b/ops/scripts/rehearsal.sh`, `docs/v2-phase07b1/ops/scripts/release-replay.sh`) build
corrections from the store's release files; run results: see `…/phase07d/content/rehearsals/`.

## Review fixes (fresh-context review of b425032) and rehearsal runs, 2026-12-09

- MINOR-6/8 fixed in c8e78d3: `install` writes `release-<sha256>.json` into the store; builds read every store release
  (keyed by release-manifest digest); `--prior-store` required without `--first-release` (`prior_store_required`);
  `--unpublished-release <release-manifest sha256>`. MINOR-7: `docs/v2-phase07c/content/README.md` command updated.
  NOTE-9: `synthetic-future` documented in PACKAGE-BUILDER.md known limits.
- `docs/v2-phase07b/ops/scripts/rehearsal.sh`: 84/84 steps PASS (`…/rehearsals/rehearsal-07b-20261209T065906Z/`).
- `docs/v2-phase07b1/ops/scripts/release-replay.sh`: first run 81/84 (`…/release-replay-20261209T065906Z/`): its
  prerequisite clone `teka_test_p07b1_ops_inv` did not exist (3D000). Prepared with `…/rehearsals/prepare-inv-clone.sh`
  (read-only pg_dump of the owner preview restored into that disposable DB, 323 editions; the replay drops it), rerun
  84/84 PASS (`…/release-replay-20261209T070536Z/`).
