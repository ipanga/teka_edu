# Phase 2 / 2B accepted baseline (Phase 3A, first task)

Date: 2026-10-26 · Performed by Claude Code CLI (native Claude Max authentication) under Codex orchestration · Owner decision: Phase 2 and Phase 2B **accepted with their documented limitations**, Direction A « L'Atelier clair » approved as the design foundation, Web + PWA confirmed, **Phase 3A authorised** (local application foundation, database and authentication only; Phase 3B and production not authorised).

This record does not contain its own commit hash. The commits and remote refs are reported in the Codex review artifacts and can be read with `git log`.

## 1. What is preserved

| Artifact | Treatment |
|---|---|
| Accepted Phase 1 pedagogy (19 files) and `tools/pedagogy/` | Unchanged; already committed in `d2c3d5a` |
| Phase 2 prototypes `prototypes/phase2/` (27 files, incl. the 3 Codex original illustrations and 9 WebP derivatives) | Committed in full, byte-identical to the build Codex reviewed (`reviewed_prototype_sha256` in `docs/design/evidence/codex/checks/codex-final-review.json`) |
| Phase 2B prototypes `prototypes/phase2b/` (13 files) | Committed in full; build `7c979e8170e2fb8b87d0eb9f0ec9d52ed62fc10cf5e70fc0adc3ffd7f23b9fa6` (sha256 over sorted `path\0sha256(file)\n`), the frozen candidate of Codex's final review |
| Reports, design docs (17), architecture docs (8), `tools/design/`, `tools/design2b/` | Committed in full, unchanged (only the two folder READMEs, which are living indexes, gain a current-status line) |
| Design evidence `docs/design/evidence/` (535 files, 59.4 MB) | **All** JSON/CSV/Markdown receipts and scripts committed; a curated set of 76 images committed; every file archived locally (§2) |

Historical report banners ("owner acceptance pending", "Phase 3 not authorised", "uncommitted") describe the status at delivery and are **not rewritten**. Current status: [`../PHASE_STATUS.md`](../PHASE_STATUS.md) and [`../../PROJECT_CONTEXT.md`](../../PROJECT_CONTEXT.md).

## 2. Local archive (git-ignored, never uploaded)

Location: `.local-archives/phase2-2b-2026-10-26/` in the repository root, ignored by `/.local-archives/`. It is untracked, so it stays available after branch changes. Nothing was moved or deleted: the originals stay in place.

| File | Content |
|---|---|
| `phase2-2b-design-evidence-full.tar.gz` | All 535 files of `docs/design/evidence/` (no `.DS_Store`, no nested archive, no `node_modules`/`.git`) |
| `phase1-official-source-pdf-cache.tar.gz` | The 3 official source PDFs of `tools/pedagogy/source-cache/` (third-party documents; never committed; pinned in `tools/pedagogy/fixtures/official_sources.json`) |
| `ARCHIVE_MANIFEST.json` | Per-file path, bytes, sha256 and committed flag; archive hashes; restore commands (identical to the committed copy below) |
| `SHA256SUMS-evidence.txt`, `SHA256SUMS-source-cache.txt` | `shasum -a 256 -c` lists, paths relative to the extraction root |

The committed copy of the manifest is [`phase2-2b-evidence-selection.json`](phase2-2b-evidence-selection.json) (tar and aggregate hashes, counts, per-file list). Every archive entry was re-read and compared with its original in bytes and sha256, and a separate extraction with system `tar` passed `shasum -c` for all 538 files.

Restore, from the repository root:

```sh
# verify into scratch
mkdir -p /private/tmp/teka-evidence-restore
tar -xzf .local-archives/phase2-2b-2026-10-26/phase2-2b-design-evidence-full.tar.gz -C /private/tmp/teka-evidence-restore
(cd /private/tmp/teka-evidence-restore && shasum -a 256 -c /ABSOLUTE/PATH/TO/REPO/.local-archives/phase2-2b-2026-10-26/SHA256SUMS-evidence.txt)
# restore missing files in place (-k never overwrites)
tar -xzkf .local-archives/phase2-2b-2026-10-26/phase2-2b-design-evidence-full.tar.gz -C .
tar -xzkf .local-archives/phase2-2b-2026-10-26/phase1-official-source-pdf-cache.tar.gz -C .
```

## 3. Committed image selection (76 of 474 images/PDFs)

`.gitignore` excludes only image and PDF files in named evidence folders and re-includes the selection by explicit path or size pattern; no evidence folder is ignored wholesale.

- **Phase 2 (44):** exactly the images linked from `TEKA_EDU_PHASE2_PRODUCT_DESIGN_REPORT.md`: the 28 Claude matrix captures at 390×844 and 1440×900 (A01–A11, B01–B03) and all 16 Codex `final/` captures. (The task brief estimated about 34; the actual count of linked files is 44.)
- **Phase 2B (32):** Claude captures at 390×844 and 1440×900 for V02 registration, V03 e-mail verification, V04 login/recovery, V05 onboarding, V07 siblings Today, V08 individual progress, V10 caregiver invitations, V11 Superadmin dashboard, V12 users list, V15 analytics and V18 pedagogical administration (22); the Claude denial states S04 (Parent B denied) and S09 (pedagogical admin denied `/admin`); and 8 Codex captures: the two frozen-build recaptures `admin-dashboard-1440-final.jpg` and `family-today-360-final.jpg`, and the final denial/MFA captures (`parent-admin-denied`, `pedagogue-admin-denied`, `superadmin-pedagogy-denied`, `parent-b-other-household-denied`, `superadmin-no-mfa`, `staff-family-route-mfa`).
- **Archived only (398 images/PDFs, 50.6 MB):** other viewport sizes, full-page frames, state captures, print PDFs and rasters (the Codex print rasters stay committed), the Codex design-01 `initial/` captures, the Phase 2 regression copy and the other Codex Phase 2B screenshots.

Historical manifests (`evidence/codex/manifest.json`, `evidence/phase2b/codex/MANIFEST.json`, `image-manifest-final.json`, both `qa-results.json`) and the evidence READMEs describe the **full** set and are unchanged; some files they list or link are therefore not in Git, but they exist locally at their original paths and in the archive.

## 4. Model-check receipt refresh (candid record)

`docs/design/evidence/phase2b/self/model-check.json` (75/75, `generated` 2026-10-25T22:34:25.236Z) was regenerated in place when **Codex executed** the Claude-authored checker `tools/design2b/model_check.mjs` before this task's snapshot. It is not the historical Claude-run receipt, whose earlier bytes were overwritten and are not in the archive; no earlier timestamp is asserted and no older 70-case receipt was restored. The historical receipts that recorded 75/75 (the Phase 2B report, `codex-final-authorization.json`) are unchanged. The model, fixtures and prototype bytes are unchanged. During this task Claude re-ran the checker on a scratch mirror outside the repository: 75/75, identical except the `generated` field.

## 5. Verification (outputs in `/private/tmp/teka-phase3a-audit/`, not over accepted receipts)

| Check | Result |
|---|---|
| Working tree vs Codex snapshot (670 files) | Identical before the change; afterwards only `.gitignore`, the living ledgers and new preservation files differ |
| Phase 2 build (27 files) / Phase 2B build (13 files) / illustrations (12) | Match before and after |
| `pedagogy.py check --require-sources` | PASS: 19/19, 57/57, 35/35 |
| Token contrast (`check_contrast.py`) | 49/49 |
| Reference-model checks (scratch mirror) | 75/75 |
| Local Markdown links | All resolve on disk; links into archived-only images are counted separately |

Screenshot QA was not re-run: the prototype build hashes are unchanged.
