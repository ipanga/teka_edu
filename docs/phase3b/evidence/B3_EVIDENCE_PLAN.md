# Phase 3B.3 evidence plan (curated 2026-10-27)

> **Latest (batch3-final-docs-stage-01, 2026-10-27): source-head CI receipt curated.** Root's receipt `PASS_SOURCE_HEAD_CI` for the actual successful CI run 40471883176 on exact `ae5fce2` (all 21 steps; unit 278, integration 388, privacy gate 36, remote E2E 60) was copied byte-exact into [`codex/batch3-rate-storage/`](codex/batch3-rate-storage/) and appended to [`B3_RATE_STORAGE_COPY_MANIFEST.json`](B3_RATE_STORAGE_COPY_MANIFEST.json) (42 → 43; the 42 earlier entries and files are unchanged). The pending items of the next note are now:
>
> | Area | State |
> |---|---|
> | Actual CI of `ae5fce2` (run 40471883176) | **copied** ([`codex-batch3-rate-storage-source-ci-review.json`](codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json); success; raw job log not copied) |
> | Documentation commit and its CI | **to follow**; verified by Root after the push, not cited in the repository |
>
> Description: [§ Source-head CI in `INDEX.md`](INDEX.md#source-head-ci-ae5fce2-run-40471883176).
>
> **Earlier (batch3-rate-storage-final-package-00, 2026-10-27; history): final local QA and source publication evidence curated.** Root's explicit 17-entry allowlist (`codex-native-storage-final-docs-allowlist-02.json`) was copied byte-exact into the same [`codex/batch3-rate-storage/`](codex/batch3-rate-storage/), relative names preserved, and appended to [`B3_RATE_STORAGE_COPY_MANIFEST.json`](B3_RATE_STORAGE_COPY_MANIFEST.json) (25 → 42; the 25 earlier entries and files are unchanged). The pending items of the next note are now:
>
> | Area | State |
> |---|---|
> | Root full 72 E2E and current 216 a11y/layout on `7eb0fffc…` | **copied** (final review, E2E receipt, a11y review, the 5 current a11y files in `a11y-current/`, after-QA snapshot and preservation, cleanup, 3A after-comparison, dependency mapping) |
> | Root source-only index review; source commit `ae5fce2` | **copied** (pre-commit remote read, index review, commit acknowledgement, publication review) |
> | Actual CI of `ae5fce2` (run 40471883176) | **PENDING** (in progress at Root's last read; no receipt exists, nothing inferred or fabricated) |
> | Documentation commit and its CI | **PENDING** |
>
> The 5 current a11y files are byte-identical to the earlier `2ab86882…` and `151ee638…` copies; Root's new review binds them to the fresh run, and the older files are not relabelled. The 4 new images keep their `7eb0fffc…` / `f51c6832…` provenance and the 19 older images keep `2ab86882…` / `d95ad370…`. Description: [§ Final local QA and source commit in `INDEX.md`](INDEX.md#final-local-qa-and-source-commit-ae5fce2).
>
> **Earlier (batch3-rate-storage-docs-draft-00, 2026-10-27; history): rate-limit storage evidence curated.** The repair-head CI run 40459158973 **FAILED** (job 122039407453: unit 276 passed; integration 370 / 1 failed / 371; build, privacy gate and E2E skipped), so the "in progress" pending item in the next note is superseded. Root's explicit 25-entry allowlist (`codex-native-storage-docs-allowlist-01.json`) was copied byte-exact to [`codex/batch3-rate-storage/`](codex/batch3-rate-storage/), relative names preserved. The set contains:
> - 20 receipts and probes: the failed CI, three rate-limit findings with reproductions and post-fix probes, Root's independent QA of the then-uncommitted source `7eb0fffc…`, the frozen source, preservation, runtime, actual HTTP and the manual review;
> - one capture manifest;
> - four new account viewport PNGs, taken on image `f51c6832…`.
>
> The mapping is in [`B3_RATE_STORAGE_COPY_MANIFEST.json`](B3_RATE_STORAGE_COPY_MANIFEST.json), linked from `B3_COPY_MANIFEST.json` by one added key; its 53 entries are unchanged. Description: [§ Batch 3B.3 rate-limit storage in `INDEX.md`](INDEX.md#batch-3b3-rate-limit-storage-uncommitted-source-7eb0fffc).
>
> | Area | State |
> |---|---|
> | Failed repair-head CI, findings, probes, independent QA, B publication, four captures | **copied** (25 files) |
> | Root full 72 E2E and current 216 a11y/layout on `7eb0fffc…` | **PENDING** (Root run in progress; not inferred) |
> | Root source-only index review; source commit and its actual CI | **PENDING** (do not exist yet) |
> | Documentation commit and its CI | **PENDING** |
>
> Root adds the pending receipts in a later update. Unchanged: the 53 + 28 earlier copies, the 19 images (still `2ab86882…` / `d95ad370…` provenance, never relabelled) and the curated manifest.
>
> **Later (batch3-package-final-docs-02, 2026-10-27): correction evidence curated.** After Root's fresh full QA on `151ee638…`, Root's explicit NEW allowlist was copied byte-exact to [`codex/batch3-correction/`](codex/batch3-correction/): 23 receipts and the 5 current a11y files (216 entries). The mapping is in [`B3_CORRECTION_COPY_MANIFEST.json`](B3_CORRECTION_COPY_MANIFEST.json), which `B3_COPY_MANIFEST.json` links to through one added key; its 53 entries are unchanged. The description is in [§ Batch 3B.3 correction of `INDEX.md`](INDEX.md#batch-3b3-correction-current-source-151ee638).
> - **States in the table below are now:**
>   - full 72 E2E and the 216 a11y results: **copied**;
>   - integration hash mapping: **confirmed** (`codex-batch3-ci-fix-independent-pg-review.json`);
>   - `codex-batch3-ci-fix-before/preservation.json`: not in the allowlist, so the after-QA `codex-batch3-ci-fix-after/preservation.json` is copied instead.
> - **Then pending (superseded):** the repair-head CI receipt. Run 40459158973 has since **FAILED**; its receipt is now copied (see the latest note above).
> - **Unchanged:** the 53 earlier copies, the 19 images and the curated manifest are byte-exact. The current a11y files are byte-identical to the earlier ones but are copied separately, so the `2ab86882…` copies keep their own record.
>
> **Earlier (batch3-docs-ci-history-00, 2026-10-27; history): plan for the CI-correction evidence; nothing new copied then.** Run 40453505332 completed with `failure` at the integration privacy gate, so the "in progress" sentence in the next note is superseded. The final curation will add byte-exact copies of the Root receipts below, with an updated `B3_COPY_MANIFEST.json`. It runs only after Root's full QA on `151ee638…` and the repair-head CI, and each receipt is re-read before it is copied.
>
> | Area | Scratch receipt (`/private/tmp/teka-phase3b-audit/`) | State |
> |---|---|---|
> | Actual failed CI | `codex-batch3-implementation-ci-failed-01.json` | exists |
> | NONSECRET reproductions | `codex-batch3-ci-integration-privacy-reproduction.json`, `codex-batch3-ci-integration-prefix-reproduction.json` | exist |
> | Source and preservation `151ee638…` | `codex-batch3-ci-fix-before/{source-snapshot,preservation}.json` | exist |
> | Post-fix controls | `codex-batch3-ci-integration-privacy-postfix.json`, `codex-batch3-ci-integration-prefix-postfix.json`, `codex-batch3-ci-fix-parser-probe.json` | exist |
> | Core-04 review | `codex-batch3-ui-privacy-preflight-04-review.json` | exists |
> | Independent runs | `codex-batch3-ci-fix-independent-01/{privacy-browser,type,lint,unit,build,integration}.json` | exist (integration hash mapping pending; since confirmed) |
> | Full 72 E2E and regenerated 216 a11y results | `codex-batch3-ci-fix-independent-01/e2e.json` and its a11y files | **PENDING** |
> | Repair-head CI review | not yet issued | **PENDING** |
>
> The existing 53 copies, the 19 images and the curated manifest stay byte-exact. Regenerated a11y files would be added with their own provenance, never written over the `2ab86882…` files without a manifest record. Root decides the final allowlist.

> **Later (batch3-package-final-docs-01, 2026-10-27): curated.** After Root's final QA, the curated set follows Root's explicit allowlist, not the candidate table below. It contains 29 receipts, the 5 a11y/layout result files of Root's single full run and the 19 eligible manual screenshots. They are byte-exact under `codex/batch3/` and `codex/batch3-screenshots/`. The mapping is in [`B3_COPY_MANIFEST.json`](B3_COPY_MANIFEST.json) and the description in the [3B.3 section of `INDEX.md`](INDEX.md#batch-3b3-final-root-qa-source-2ab86882).
>
> Candidates below that were **not** in the allowlist are not copied: the source gate, backend publication and runtime receipts, migration core, the original race/cascade receipts, early-key control and UI static review. They stay scratch receipts, cited by name in the report.
>
> The actual implementation CI review is not copied, because run 40453505332 was in progress. The plan text below is kept as written.

Written by Claude Code CLI (batch3-final-docs-00, 2026-10-27). This is a **plan only**: no 3B.3 receipt or image has been copied yet. Copies are made only after Codex signals that its final verification is complete, as byte-exact files, with a Claude-authored copy manifest (scratch path → repository path, SHA-256, author, scope), like [`COPY_MANIFEST.json`](COPY_MANIFEST.json) for 3B.1/3B.2.

The committed 3B.1/3B.2 evidence ([`INDEX.md`](INDEX.md), [`COPY_MANIFEST.json`](COPY_MANIFEST.json), `codex/`, `claude/`) stays byte-exact and is not recopied. Its path erratum is unchanged: all 18 Codex capture entries are in `browser-batch2/manifest.json`, `browser-batch2-final/` holds only `dialog-geometry.json`, and the 17 selected images are already committed.

## Candidates (sanitized Codex receipts; verify each again before copying)

| Area | Scratch receipt (`/private/tmp/teka-phase3b-audit/`) |
|---|---|
| Source gate | `codex-batch3-source-final-review.json` |
| Backend verdict / publication / runtime | `codex-batch3-backend-final-review.json`, `codex-batch3-backend-publication-review.json`, `codex-batch3-runtime-hardening.json` |
| Migration core (0008) | `codex-batch3-migration-core-review.json` |
| Login/reset race: confirmed, then closed | `codex-batch3-login-reset-race-probe.json`, `codex-batch3-login-reset-closure-review.json` |
| Session cascade: confirmed, then control | `codex-batch3-session-cascade-lock-review.json`, `codex-batch3-session-first-control-review.json` |
| Actual HTTP I2–I6 | `codex-batch3-account-mfa-http-review.json`, `codex-batch3-mfa-rotation-recovery-http-review.json`, `codex-batch3-epoch-expiry-http-review.json` |
| Security notices | `codex-batch3-security-notifications-review.json` |
| Privacy gates | `codex-batch3-ui-privacy-preflight-03-review.json`, `codex-batch3-early-key-control-review.json` |
| UI static / PG | `codex-batch3-ui-independent-static-review.json`, `codex-batch3-ui-independent-db-review.json` |
| Pedagogy | `codex-batch3-final-pedagogy.json` |
| **Final full E2E, build, browser QA, runtime, preservation** | **PENDING** (Codex's final receipts) |
| **Exact-head CI review** | **PENDING** |
| Curated safe screenshots (non-secret screens only, four widths) | **PENDING** (Codex's manual QA) |

Each candidate is re-read before copying. A receipt is copied only if it contains no raw log, CLI event stream, private registry content, fixture credential, cookie, bearer-carrying URL, MFA key, QR image, recovery code or password. Receipts that cite private fixture paths are copied with that limit noted, and the private files are never copied.

## Never committed

Raw test or CLI logs, `*.events.jsonl`, Playwright reports with live material, private registries, `codex-batch3-*-private/` folders, `.env*`, screenshots of key/QR/recovery-code screens (only the no-media audit counts exist for those views), and any URL carrying a token.
