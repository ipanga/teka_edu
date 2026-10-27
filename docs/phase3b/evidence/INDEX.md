# Phase 3B evidence index — batches 3B.1, 3B.2 and 3B.3

> **Latest (2026-10-27, batch3-final-docs-stage-01; current note).** This note supersedes, as current status, the final-package-00 note directly below: its "current note" label and its *Pending* bullet about CI run 40471883176 are now history. That note is kept unchanged.
> - **Source-head CI: SUCCESS.** Run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) on exact `ae5fce2` completed with `success`, all 21 steps: unit 278, real-PG 388 (3420 registered, 0 hits), integration privacy gate 36 (18 + 18), build, remote E2E 60 (1922 registered, 0 hits). The CI excludes the 12 global visual cases and skips the 3 pinned-PDF hashes; Root's local full 72 / 216 a11y and pinned PDFs passed separately.
> - Root's receipt is copied byte-exact, see [§ Source-head CI](#source-head-ci-ae5fce2-run-40471883176); [`B3_RATE_STORAGE_COPY_MANIFEST.json`](B3_RATE_STORAGE_COPY_MANIFEST.json) now lists 43 files (the 42 earlier entries unchanged).
> - Failed runs 40453505332 and 40459158973 stay FAILED and not rerun. Final verdict PASS WITH BLOCKERS (local development); not owner-accepted.
> - **Still to follow:** the documentation commit and its CI, verified by Root after the push.
> - Unchanged: the 53 + 28 + 42 earlier copies, the 19 + 4 images, the curated manifest, the 3B.1/3B.2 section and `COPY_MANIFEST.json`.
>
> **Latest (2026-10-27, batch3-rate-storage-final-package-00; current note).** This note supersedes the docs-draft-00 note below, which is now history.
> - **Source committed.** `7eb0fffc…` is commit **`ae5fce2`** (parent `5173dbc`, tree `89f34270…`, exactly 7 source/test paths), staged with explicit paths, reviewed by Root on the actual index (68 known private values, 0 hits), and pushed normally; Root verified the GitHub head and an empty index. The native commit used `--no-verify`; Root found no configured hooks path and no active executable hook, so no active hook was skipped. Its message calls L0 "single-row"; L0 is the family advisory lock.
> - **Root's final local QA on `7eb0fffc…`: PASS.** Single full E2E 72 (0 skipped / flaky / unexpected; 1929 registered, 0 hits), 216 fresh a11y audits, unit 278, real-PG 388, privacy gate 36, runtime, HTTP, four widths, cleanup and preservation.
> - 17 further byte-exact copies are curated in [§ Final local QA and source commit](#final-local-qa-and-source-commit-ae5fce2), in the same [`codex/batch3-rate-storage/`](codex/batch3-rate-storage/) folder; [`B3_RATE_STORAGE_COPY_MANIFEST.json`](B3_RATE_STORAGE_COPY_MANIFEST.json) now lists 42 files (the 25 earlier entries unchanged).
> - **Pending, with no receipt copied or fabricated:** the actual result of CI run 40471883176 on `ae5fce2` (in progress at Root's last read), and the documentation commit and its CI. The "uncommitted" and "pending" wording in the docs-draft-00 note and in the first table of the rate-limit storage section is superseded as current status.
>
> *(History; superseded by the note above.)* **Latest (2026-10-27, batch3-rate-storage-docs-draft-00; current note, DRAFT).** This note supersedes the "current note" below, which is now history.
> - **CI run 40459158973 on repair head `5173dbc` FAILED** (job 122039407453). The "in progress" wording in the notes and tables below is superseded. Unit 276 passed. Integration ran 370 passed / 1 failed of 371 (3368 registered values, 0 artifact hits); the failure was the concurrent-verification case in `auth-flows.test.ts`. The production build, the integration privacy gate and E2E were **skipped**. The run is not rerun and no pass is claimed. The cause was B3-RATE-LIMIT-FIRST-INSERT-RACE (P2). The deadlock in that job's PostgreSQL log is the intentional session-cascade negative control, not the cause.
> - Three rate-limit storage findings were corrected in an **uncommitted** source, `7eb0fffc…` (298 files). Root's independent QA of that source, the isolated B publication (image `f51c6832…`, container `4bd0ded2…`) and four new safe account captures are curated in [§ Batch 3B.3 rate-limit storage](#batch-3b3-rate-limit-storage-uncommitted-source-7eb0fffc): 25 byte-exact copies in [`codex/batch3-rate-storage/`](codex/batch3-rate-storage/), mapped in [`B3_RATE_STORAGE_COPY_MANIFEST.json`](B3_RATE_STORAGE_COPY_MANIFEST.json), which is linked from `B3_COPY_MANIFEST.json`.
> - **Pending, with no receipt copied or fabricated:** Root's full 72 E2E and current 216 a11y/layout run on `7eb0fffc…`, the source-only index review, the source commit and its actual CI, and the documentation commit and its CI.
> - Unchanged: the 53 + 28 earlier copies, the 19 images and their curated manifest, the 3B.1/3B.2 section and `COPY_MANIFEST.json`. The `151ee638…` section below remains correct as history of that source; it is no longer the current source.
>
> **Later (2026-10-27, batch3-package-final-docs-02; current note).** The CI failure, the correction and Root's fresh full QA on the current source `151ee638…` are now curated. See [§ Batch 3B.3 correction](#batch-3b3-correction-current-source-151ee638). That section covers 28 byte-exact copies in [`codex/batch3-correction/`](codex/batch3-correction/), mapped in [`B3_CORRECTION_COPY_MANIFEST.json`](B3_CORRECTION_COPY_MANIFEST.json), which is linked from `B3_COPY_MANIFEST.json`.
> - Repair commit `5173dbc` is pushed. **Its CI run 40459158973 is in progress, with no result claimed and no receipt copied.**
> - The 53 earlier copies, the 19 images and the curated manifest are unchanged. The 3B.1/3B.2 section and `COPY_MANIFEST.json` are also unchanged.
>
> **Earlier (2026-10-27, batch3-docs-ci-history-00; history).** CI run 40453505332 on `e1808ea` **completed with `failure`** at the integration privacy gate (13 of 14 checks), after unit 268, integration 371 and build passed; E2E did not run. The "in progress" wording in the notes below is superseded. The cause was B3-CI-GITHUB-ANNOTATION-REDACTION (P2). The observed exposure was a NONSECRET sentinel; the gap could have affected credential-bearing failed assertions; no real credential leak was observed or claimed. It was corrected in three test-infrastructure files (source `151ee638…`). At that time no correction receipt had been copied.

> **Later (2026-10-27, batch3-package-final-docs-01):** 3B.3 evidence was added, see [§ Batch 3B.3](#batch-3b3-final-root-qa-source-2ab86882). The 3B.1/3B.2 section below, its status note and [`COPY_MANIFEST.json`](COPY_MANIFEST.json) are unchanged history. Since then, `4fa3755` (3B.1 + 3B.2) has been pushed with remote CI run 40368130811 `success`, and the 3B.3 implementation has been committed as `e1808ea` and pushed. Its CI run 40453505332 was in progress when this was written and is not claimed here (superseded: it later failed, see above). Owner acceptance: pending.

Curated, byte-exact copies of Codex's receipts and actual browser captures for the two independently verified batches. Copy mapping (scratch path → repository path, SHA-256, author, scope): [`COPY_MANIFEST.json`](COPY_MANIFEST.json). This index and the manifest are written by Claude Code CLI (batch2-package-00, 2026-10-26); every other file here is unmodified.

> **Status.** Codex verdicts `BATCH_3B1_PASS_TO_PROCEED_3B2` and `BATCH_3B2_PASS_TO_PROCEED_3B3` are **internal** review results: not owner acceptance and not Phase 3B completion. 3B.3 (pinned Better Auth source-note gate, account settings, staff MFA, comprehensive regression), the consolidated Phase 3B report, the reviewed commit, the normal push and an actual remote CI run are still required. No remote CI result exists for 3B. The CI workflow's E2E list excludes `visual-a11y.spec.ts`, so a future remote E2E count is not comparable with the 47 local tests.

## Final state verified by Codex (3B.2, source digest `aaee38d4…`, 213 files)

| Area | Result | Receipt |
|---|---|---|
| Verdict | `BATCH_3B2_PASS_TO_PROCEED_3B3`, 2026-10-26T17:05Z | [`codex/batch2/codex-batch2-final-review.json`](codex/batch2/codex-batch2-final-review.json) |
| Codex execution of the Claude-authored suites | typecheck, lint, build, `npm ls` (28 direct, 0 problems) pass; unit **222**, integration **252** on real PostgreSQL, full E2E **47**; 0 skipped, 0 flaky; `npm audit` both graphs 0 high/critical, 4 moderate (drizzle-kit/esbuild tooling, R28) | [`codex/batch2/codex-independent-suite.json`](codex/batch2/codex-independent-suite.json) |
| Accessibility / layout audits (axe-core, overflow, structure; Chromium) | **140**, 0 violations, 0 overflow: children 40, invitations 60, global visual 40 (the screenshots they name are ignored E2E outputs, not copied) | [`children`](codex/batch2/codex-children-a11y-results.json), [`invitations`](codex/batch2/codex-invitations-a11y-results.json), [`visual`](codex/batch2/codex-visual-a11y-results.json) |
| Actual HTTP (Codex's own probes, Mailpit, PostgreSQL, fictional fixtures) | core **31**, edge **36** | [`core`](codex/batch2/codex-batch2-core-http-probe.json), [`edge`](codex/batch2/codex-batch2-edge-http-probe.json) |
| Client helper over a real local HTTP transport | **9** cases pass (helper-level scope only; not an app acceptance claim) | [`codex/batch2/codex-client-protocol-fixed-probe.json`](codex/batch2/codex-client-protocol-fixed-probe.json) |
| PostgreSQL catalog | 8 FORCE RLS tables, 20 reviewed `SECURITY DEFINER` helpers (pinned `search_path`, no PUBLIC execute), 4 direct-SQL denials, 7 applied migration hashes equal to source | [`codex/batch2/codex-batch2-db-catalog-and-migrations.json`](codex/batch2/codex-batch2-db-catalog-and-migrations.json) |
| Runtime container | UID 1000, read-only root, `cap_drop: ALL`, `no-new-privileges`, no admin/migrator variables, no env files or build tools (variable names only) | [`codex/batch2/codex-batch2-runtime-hardening.json`](codex/batch2/codex-batch2-runtime-hardening.json) |
| Preservation | 367 protected and 213 frozen files unchanged; accepted 3A env, containers and 12 table fingerprints unchanged | [`codex/batch2/codex-batch2-final-preservation.json`](codex/batch2/codex-batch2-final-preservation.json) |
| Pedagogy baseline | `check --require-sources` PASS (19/19, 18/18, 3/3 PDFs, 57/57, 35/35) | [`codex/batch2/codex-batch2-pedagogy-check.json`](codex/batch2/codex-batch2-pedagogy-check.json) |
| Pool placement | rate-limited path completes with pool max 1 | [`codex/batch2/codex-wrapper-pool-probe.json`](codex/batch2/codex-wrapper-pool-probe.json) |
| Frozen source per-file hashes (Claude-generated at batch2-fix-04) | 213 files, digest `aaee38d4…`, migrations 0000–0006 + snapshots + journal | [`claude/batch2-fix-04-source-digest.json`](claude/batch2-fix-04-source-digest.json) |

Suite provenance: Codex executed tests **written by Claude**. Codex's own HTTP, transport, catalog, runtime and browser probes are listed separately.

## Findings and their proof, in order

| When (UTC) | Finding | Before | After |
|---|---|---|---|
| 06:38 → 10:13 | **B1-MUTATION-REVOCATION-01**: PATCH/archive waiting on the child lock while its session was deleted answered 200 with an invented version | [`codex/batch1/codex-mutation-revocation-probe.json`](codex/batch1/codex-mutation-revocation-probe.json) (`FINDING_REPRODUCED`) | [`codex/batch1/codex-mutation-revocation-fixed-probe.json`](codex/batch1/codex-mutation-revocation-fixed-probe.json) (401, row unchanged); 3B.1 verdict [`codex/batch1/codex-batch1-final-review.json`](codex/batch1/codex-batch1-final-review.json) with suite run [`codex/batch1/codex-independent-suite.json`](codex/batch1/codex-independent-suite.json) (190/202/33) |
| 12:26 → 16:52 | **B2-UNUSABLE-SUCCESS-BODY**: a 2xx with an empty, malformed, truncated or null body was `ok` (helper `api.ts` `3ed30268…`) | [`codex/batch2/codex-client-protocol-probe.json`](codex/batch2/codex-client-protocol-probe.json) | fixed probe above (`api.ts` `3240fa60…`) |
| 16:28 → 16:52 | **B2-SHAPED-204**: an unexpected 204 skipped an explicit shape (helper `e2f4c329…`; the app's shaped endpoints answer 201/200) | [`codex/batch2/codex-client-protocol-shape204-probe.json`](codex/batch2/codex-client-protocol-shape204-probe.json) | fixed probe above |
| 16:20 → 16:52 | **B2-DIALOG-POSITION**: modal pinned top-left at every width | grants-dialog captures below | confirmation captures + [`dialog-geometry.json`](codex/screenshots/dialog-geometry.json) |

Also closed in 3B.2 (final review): B2-UNCERTAIN-ACCEPT-UI, R44 display alignment, pool limit placement.

The edge probe records two actual **lock-stage 401 rollbacks** of an invitation acceptance whose session was revoked while waiting, first on the invitation `FOR UPDATE` before the membership insert and then on the child-grant FK after it. In both, the invitation stayed pending with 0 memberships, 0 grants and 0 success audits. Its **expiry case is a controlled fixture**: a privileged, time-only change to the timestamps of one new fictional invitation row (CHECK constraints kept; triggers bypassed for that transaction only). It does not claim a real 7-day wait.

**Private references.** The two mutation probes and the core probe cite private fixture paths (`codex-mutation-race-*credentials.json`, `codex-batch2-private/`). These files were not copied and are not published. The receipts contain only fictional local UUIDs.

## Actual browser captures (Codex, Chromium, `localhost:3001`)

All 17 images were taken on 2026-10-26 and are copied unmodified. Codex's capture manifest: [`codex/screenshots/manifest.json`](codex/screenshots/manifest.json). It lists 18 entries; `invitation-validation-390.png` was a partial capture taken before the error appeared and was not copied. Only the four confirmation captures come from the final CSS. The others are **dated evidence of the earlier fix02 source** (`2596bf66…`).

| Set | 360 | 390 | 768 | 1440 | Source / caption |
|---|---|---|---|---|---|
| Owner « Mon foyer » (16:20Z) | [png](codex/screenshots/household-owner-360.png) | [png](codex/screenshots/household-owner-390.png) | [png](codex/screenshots/household-owner-768.png) | [png](codex/screenshots/household-owner-1440.png) | fix02; members, invite form and statuses fit; long addresses wrap |
| Grants dialog (16:21Z) | [png](codex/screenshots/grants-dialog-360.png) | [png](codex/screenshots/grants-dialog-390.png) | [png](codex/screenshots/grants-dialog-768.png) | [png](codex/screenshots/grants-dialog-1440.png) | **BEFORE** fix04: dialog at x 0 / y 0 (B2-DIALOG-POSITION) |
| Invitation form error (16:22Z) | | [png](codex/screenshots/invitation-validation-field-focus-390.png) | | | fix02; visible error summary, field error and focus |
| Caregiver « Mon foyer » (16:25Z) | [png](codex/screenshots/household-caregiver-360.png) | [png](codex/screenshots/household-caregiver-390.png) | [png](codex/screenshots/household-caregiver-768.png) | [png](codex/screenshots/household-caregiver-1440.png) | fix02; independently invited caregiver: only the granted child, owner address masked, no owner controls |
| Leave confirmation (16:52Z) | [png](codex/screenshots/confirmation-centered-360.png) | [png](codex/screenshots/confirmation-centered-390.png) | [png](codex/screenshots/confirmation-centered-768.png) | [png](codex/screenshots/confirmation-centered-1440.png) | **AFTER** fix04 runtime: centred, ≥ 16 px gaps, centre error 0 / 0.004 px; Codex review at 16:58Z confirmed the final CSS hash still matches source `aaee38d4` |

Discrepancy note: [`codex/batch2/codex-batch2-browser-review.json`](codex/batch2/codex-batch2-browser-review.json) cites `browser-batch2-final/manifest.json`, but that file does not exist in the scratch area. The four final captures are the `confirmation-centered-*` entries of the copied manifest, and the folder `browser-batch2-final/` holds only `dialog-geometry.json`.

## Limits carried forward

- R51: older non-invitation forms show their usual retry message on unknown outcomes. The new account and MFA flows must report unknown outcomes honestly.
- The `record` grant is a permission foundation only; no learning-record write exists.
- 4 known moderate tooling advisories (drizzle-kit/esbuild); 0 high/critical; the runtime image contains no build tools.
- Chromium, axe-core and viewport checks only: no real device, Safari, Firefox or screen-reader pass, and no WCAG certification is claimed.

## Batch 3B.3: final Root QA (source `2ab86882…`)

Byte-exact copies of Root's (Codex's) allowlisted 3B.3 receipts, the five a11y/layout result files of Root's single full run, and the 19 eligible manual screenshots. The mapping (scratch path → repository path, SHA-256, size, author, scope) is in [`B3_COPY_MANIFEST.json`](B3_COPY_MANIFEST.json): 53 copied files. Claude wrote this section, that manifest, [`codex/batch3-screenshots/curated-manifest.json`](codex/batch3-screenshots/curated-manifest.json) and [`B3_EVIDENCE_PLAN.md`](B3_EVIDENCE_PLAN.md). Every other file is unmodified.

**Two environments.** Root's automated full E2E run uses its own Next.js server on port 3100 with a disposable database. The manual CUA review and Root's actual HTTP probes use the published isolated B dev app on `localhost:3001`.

| Area | Result | Receipt (`codex/batch3/…`) |
|---|---|---|
| Final source/UI verdict | `SOURCE_UI_PASS_TO_IMPLEMENTATION_INDEX_REVIEW`; 296 files `2ab86882…`, unchanged before/after; 7 paths changed since the `86ec` real-PG snapshot mapped, server/API/contracts/integration/unit/dependency delta empty; migrations 0007 `b4911e4f…` and 0008 `b954a50c…` | [`codex-batch3-final-source-ui-review.json`](codex/batch3/codex-batch3-final-source-ui-review.json), [`source-snapshot.json`](codex/batch3/codex-batch3-final-verification-after/source-snapshot.json) |
| Root's final runs | typecheck, lint, build PASS; unit 268 (13 files); `npm ls` 30 top-level, 0 problems; audits exit 1 with 4 moderate / 0 high / 0 critical (threshold PASS, not zero) | [`codex-batch3-final-independent-02/`](codex/batch3/codex-batch3-final-independent-02/) |
| Single full E2E | **72 expected, 0 skipped / unexpected / flaky** in one invocation; artifact scan 1929 registered values, 0 hits | [`e2e.json`](codex/batch3/codex-batch3-final-independent-02/e2e.json) |
| Real PostgreSQL integration | 371/371, 23 files, 0 skipped, 3368 registered values, 0 hits. Executed on `86ec8e7e…` and reused for `2ab86882…` by exact file-hash identity, not re-executed | [`integration.json`](codex/batch3/codex-batch3-ui-independent-db-01/integration.json), [`review`](codex/batch3/codex-batch3-ui-independent-db-review.json) |
| A11y/layout | 216 entries, all 0 violations / 0 overflow: children 40, invitations 60, visual 40, account 64, MFA live 12 (no media: counts and booleans only) | [`a11y/`](codex/batch3/a11y/) |
| Manual browser review | `PASS_WITH_STATED_LIMITS`; 19 eligible screenshots, 3 diagnostic captures excluded; Chromium virtual CSS viewports at DPR 2 | [`codex-batch3-final-manual-browser-review.json`](codex/batch3/codex-batch3-final-manual-browser-review.json) |
| Final B app runtime | container `984d31f4…`, image `d95ad370…`: UID 1000, 127.0.0.1:3001 only, runtime DB role, read-only root, `cap_drop: ALL`, `no-new-privileges`, no admin/migrator env, no env/build-tool/source files, healthy (env names only) | [`codex-batch3-final-runtime-after-mobile-fix.json`](codex/batch3/codex-batch3-final-runtime-after-mobile-fix.json) |
| Preservation | 367 protected, 14 old SQL/snapshots unchanged, journal 7 identical + 2 appended; accepted 3A env (0600, hash), 3 containers and 12 table fingerprints unchanged | [`preservation.json`](codex/batch3/codex-batch3-final-verification-after/preservation.json), [`codex-3a-preservation-final-mobile-comparison.json`](codex/batch3/codex-3a-preservation-final-mobile-comparison.json) |
| Pedagogy | `check --require-sources` PASS | [`codex-batch3-final-pedagogy.json`](codex/batch3/codex-batch3-final-pedagogy.json) |
| Cleanup | 0 disposable E2E databases, 0 run secret registries, 0 tools containers (v2; v1 used a wrong registry glob and is not copied) | [`codex-batch3-final-e2e-cleanup-v2.json`](codex/batch3/codex-batch3-final-e2e-cleanup-v2.json) |
| Backend verdict | 277 files `57c6b77c…`, unit 260, integration 371; includes Root's own receipt-path erratum | [`codex-batch3-backend-final-review.json`](codex/batch3/codex-batch3-backend-final-review.json) |
| Actual HTTP I1–I6 | matrix; I2/I3 58, I4 43, I5/I6 57 checks PASS on image `691eea5e…`; Root setup mistakes recorded as such | [`matrix`](codex/batch3/codex-batch3-independent-verification-matrix.json), [`I2/I3`](codex/batch3/codex-batch3-account-mfa-http-review.json), [`I4`](codex/batch3/codex-batch3-mfa-rotation-recovery-http-review.json), [`I5/I6`](codex/batch3/codex-batch3-epoch-expiry-http-review.json) |
| Login/reset race reconfirmation | PASS on the `40c0173f…` image (01:39Z). Root states the backend files are identical in `d95ad370…` (CSS-only delta); no probe of `d95ad370…` is claimed | [`codex-batch3-login-reset-final-runtime-probe.json`](codex/batch3/codex-batch3-login-reset-final-runtime-probe.json) |
| Security notices | 8 kinds, 13 local Mailpit messages, 46 known private values compared, 0 matches; not production deliverability | [`codex-batch3-security-notifications-review.json`](codex/batch3/codex-batch3-security-notifications-review.json) |
| Privacy gate core-03 | 31 Playwright + 11 parser checks PASS; guard limits stated in the receipt | [`preflight-03`](codex/batch3/codex-batch3-ui-privacy-preflight-03-review.json), [`parser v2`](codex/batch3/codex-batch3-ui-privacy-03-parser-probe-v2.json) |
| Implementation index and publication | Actual staged-index review (143 paths, 296 source blobs = freeze, 68 known values compared, 0 hits on changed blobs); commit `e1808ea`, parent `4fa3755`, tree `7216987b…`, normal push. **CI run 40453505332 recorded `in_progress`**, not success. The CI review receipt is not copied because Root had not supplied it | [`index review`](codex/batch3/codex-batch3-implementation-index-review-01.json), [`publication`](codex/batch3/codex-batch3-implementation-publication-review.json) |
| *Later:* actual CI result of 40453505332 | **`failure`**: integration privacy gate 13/14; E2E skipped; earlier steps passed. Corrected and re-verified; see § Batch 3B.3 correction | [`codex-batch3-implementation-ci-failed-01.json`](codex/batch3-correction/codex-batch3-implementation-ci-failed-01.json) (copied in batch3-package-final-docs-02) |

### Manual screenshots (Root, published B app, image `d95ad370…`, 2026-10-27 04:39–04:56Z)

These are copied unmodified to [`codex/batch3-screenshots/`](codex/batch3-screenshots/). [`curated-manifest.json`](codex/batch3-screenshots/curated-manifest.json) keeps Codex's 19 eligible entries unchanged (source manifest SHA-256 `7118ba22…`, 22 entries).

**Not copied:**
- the 3 `diagnostic_only` captures (`account-caregiver-768`, `account-revoke-dialog-390`, `mfa-recovery-guidance-360`);
- the unlisted `account-caregiver-768-beyond-diagnostic.png`;
- the initial DPR1 `browser-batch3/` images.

| View | 360 | 390 | 768 | 1440 |
|---|---|---|---|---|
| Caregiver account (long e-mail wraps) | [png](codex/batch3-screenshots/account-caregiver-360.png) | [png](codex/batch3-screenshots/account-caregiver-390.png) | [png](codex/batch3-screenshots/account-caregiver-768-full.png) | [png](codex/batch3-screenshots/account-caregiver-1440.png) |
| Parent without a household | [png](codex/batch3-screenshots/account-no-household-360.png) | [png](codex/batch3-screenshots/account-no-household-390.png) | [png](codex/batch3-screenshots/account-no-household-768.png) | [png](codex/batch3-screenshots/account-no-household-1440.png) |
| Staff MFA code challenge (blank) | [png](codex/batch3-screenshots/mfa-code-360.png) | [png](codex/batch3-screenshots/mfa-code-390.png) | [png](codex/batch3-screenshots/mfa-code-768.png) | [png](codex/batch3-screenshots/mfa-code-1440.png) |
| Profile validation (focus on field) | | [png](codex/batch3-screenshots/account-profile-validation-390.png) | | |
| Own sessions, row fits after fix-03 | | [png](codex/batch3-screenshots/account-devices-390.png) | | |
| Revoke dialog, top layer, nothing submitted | | [png](codex/batch3-screenshots/account-revoke-dialog-390-viewport.png) | | |
| MFA blank-code validation | [png](codex/batch3-screenshots/mfa-validation-360.png) | | | |
| Lost-factor guidance (viewport capture) | [png](codex/batch3-screenshots/mfa-recovery-guidance-360-viewport.png) | | | |
| Fictional Superadmin account | [png](codex/batch3-screenshots/account-staff-360.png) | | | |
| Staff denial (« Espace en préparation ») | | | | [png](codex/batch3-screenshots/staff-denied-1440.png) |

**Limits:**
- Chromium in Codex's in-app browser, with virtual CSS viewports at DPR 2. There was no real device, Safari, Firefox or assistive technology, and no WCAG certification.
- One-time key/QR/recovery-code screens were never captured; only the no-media audit covers them.
- No password or factor was changed through the browser review.

**Privacy scope.** Only allowlisted receipts were copied. The copied JSON was shape-scanned for OTP URIs, image data URIs, bearer/cookie values, PEM blocks, long base32 runs, token query parameters and env assignments: 0 hits. Root's index review runs the known-value scan. This is not a universal secrecy proof: there is no OCR of images, and receipts may cite private scratch paths, whose files were never copied. Never copied: passwords, QR images, MFA keys, recovery codes, session tokens, cookies, secret registries, private fixtures, native `*.events.jsonl`, CLI transcripts, raw logs, Playwright reports and `.env*`.

**3B.2 path erratum (unchanged).** All 18 Codex 3B.2 capture entries are in `browser-batch2/manifest.json`. `browser-batch2-final/` holds only `dialog-geometry.json`. The 17 committed 3B.2 images and `COPY_MANIFEST.json` are unchanged.

## Batch 3B.3 correction (current source `151ee638…`)

Byte-exact copies of Root's (Codex's) allowlisted receipts for the CI failure, the CI correction (B3-CI-GITHUB-ANNOTATION-REDACTION) and Root's fresh full QA on the current source, plus the five a11y/layout result files that run regenerated. The mapping (scratch path → repository path, SHA-256, size, author, scope) is in [`B3_CORRECTION_COPY_MANIFEST.json`](B3_CORRECTION_COPY_MANIFEST.json): 28 copied files (23 receipts, 5 a11y files). Claude wrote this section and that manifest, plus one linking key in `B3_COPY_MANIFEST.json`; every other file is unmodified. The section above and its 53 copies keep their `2ab86882…` provenance.

**Exposure wording.** The **observed** exposure involved only the NONSECRET random gate sentinel. The underlying redaction gap could have affected credential-bearing values in failed test assertions under the GitHub reporter. No real credential leak was observed or is claimed.

| Area | Result | Receipt (`codex/batch3-correction/…`) |
|---|---|---|
| Failed remote CI (history) | Run 40453505332 on `e1808ea`: `failure`; integration privacy gate 13/14; E2E skipped; earlier steps passed; not rerun | [`codex-batch3-implementation-ci-failed-01.json`](codex/batch3-correction/codex-batch3-implementation-ci-failed-01.json) |
| Root NONSECRET reproduction | `GITHUB_ACTIONS=true` gate 13/14, default 14/14; booleans and sentinel-masked NONSECRET excerpts only. The loupe-truncated sentinel prefix in it is NONSECRET evidence of the failure | [`privacy reproduction`](codex/batch3-correction/codex-batch3-ci-integration-privacy-reproduction.json), [`prefix reproduction`](codex/batch3-correction/codex-batch3-ci-integration-prefix-reproduction.json) (max visible prefix 26 / 39) |
| Post-fix controls | Dual-mode gate 36 under both outer environments; prefix 0 / 0, full sentinel absent; parser 11 | [`privacy postfix`](codex/batch3-correction/codex-batch3-ci-integration-privacy-postfix.json), [`prefix postfix`](codex/batch3-correction/codex-batch3-ci-integration-prefix-postfix.json), [`parser`](codex/batch3-correction/codex-batch3-ci-fix-parser-probe.json) |
| Core-04 review | `PASS_REVISED_CORE04_LIVE_MFA_PRECONDITION`: 21-file hash map, actual 3-file diff; no reporter or gate disabled; stated limits | [`codex-batch3-ui-privacy-preflight-04-review.json`](codex/batch3-correction/codex-batch3-ui-privacy-preflight-04-review.json) |
| Frozen source | 296 files `151ee638…`, identical before and after the fresh QA; delta from `2ab86882…` = 3 test-infrastructure files | [`before`](codex/batch3-correction/codex-batch3-ci-fix-before/source-snapshot.json), [`after`](codex/batch3-correction/codex-batch3-ci-fix-after/source-snapshot.json) |
| Fresh checks | typecheck, lint, build PASS; unit 276 (13 files); Playwright privacy gate 31 | [`codex-batch3-ci-fix-independent-01/`](codex/batch3-correction/codex-batch3-ci-fix-independent-01/) |
| Real PostgreSQL integration | 371/371, 23 files, 0 skipped; 3368 registered, 0 hits; tied to `151ee638…` by before/after hashes; the stale ignored `vitest-integration.json` was not used or copied | [`integration.json`](codex/batch3-correction/codex-batch3-ci-fix-independent-01/integration.json), [`pg review`](codex/batch3-correction/codex-batch3-ci-fix-independent-pg-review.json) |
| Single full E2E | **72 expected, 0 skipped / unexpected / flaky** in one invocation; 1922 registered values, 0 hits; runner-owned server and disposable DB | [`e2e.json`](codex/batch3-correction/codex-batch3-ci-fix-independent-01/e2e.json) |
| A11y/layout (current) | 216 entries PASS: children 40, invitations 60, visual 40, account 64, MFA live 12 (no media). Byte-identical to the earlier `2ab86882…` copies, which stay in `codex/batch3/a11y/` | [`a11y/`](codex/batch3-correction/a11y/) |
| Preservation and cleanup | 367 protected, 14 old SQL/snapshots, journal 7 + 2; 0 disposable DBs, 0 registries, 0 tools containers | [`preservation.json`](codex/batch3-correction/codex-batch3-ci-fix-after/preservation.json), [`cleanup`](codex/batch3-correction/codex-batch3-ci-fix-cleanup.json) |
| Final current-source review | PASS, `SOURCE_CORRECTION_PASS_TO_REPAIR_INDEX_REVIEW`; not owner acceptance | [`codex-batch3-ci-fix-final-review.json`](codex/batch3-correction/codex-batch3-ci-fix-final-review.json) |
| Repair index and publication | Actual staged index of 3 paths: 296 source blobs = `151ee638…`, protected/SQL exact, 68 known private values 0 hits. Commit `5173dbc`, parent `e1808ea`, tree `dd4aeb3d…`, normal push. **CI run 40459158973 recorded `in_progress`**, not success | [`index review`](codex/batch3-correction/codex-batch3-ci-fix-index-review-00.json) (path/mode/blob index only), [`publication`](codex/batch3-correction/codex-batch3-ci-fix-publication-review.json), [`remote before`](codex/batch3-correction/codex-batch3-remote-pre-correction.json) |
| *Pending:* actual CI result of 40459158973 | Not available at writing; **no receipt copied, none fabricated** | — |

**Retained, not relabelled:** the manual review and 19 images, and the runtime hardening, from the B app built from `2ab86882…` (identical runtime). Also retained: the HTTP probes I1–I6 on their named images, and `npm ls` / audits from the unchanged lockfile. All are listed in the section above.

**Not copied:**
- `codex-batch3-ci-fix-before/preservation.json` and `codex-batch3-ci-fix-after-pg/source-snapshot.json` (outside the allowlist);
- the stale `test-results/vitest-integration.json`;
- native event logs, raw logs, private fixtures, secret registries, `.env*`, keys, QR, recovery codes, diagnostic and DPR1 images.

**Privacy scope.** A shape scan of the 23 copied receipts found only:
- the word NONSECRET in Root's text;
- the NONSECRET sentinel prefix in Root's reproduction.

Both were reviewed, and neither is a credential. Root's index review runs the known-value scan. This is not a universal secrecy proof.

## Batch 3B.3 rate-limit storage (uncommitted source `7eb0fffc…`)

> **Status note (batch3-rate-storage-final-package-00):** this heading and the text below record the state at the docs-draft-00 writing. The source is now committed and pushed as `ae5fce2`, and Root's full 72 / 216 run has passed. See [§ Final local QA and source commit](#final-local-qa-and-source-commit-ae5fce2) at the end of this section.

Written by Claude Code CLI (batch3-rate-storage-docs-draft-00, 2026-10-27). **DRAFT.** This section holds byte-exact copies of Root's (Codex's) 25 allowlisted files:
- the actual failed CI of the repair head;
- the reproductions and post-fix probes of the three rate-limit storage findings;
- Root's independent QA of the **uncommitted** working-tree source `7eb0fffc3a4664527b3f9efc74cf9bd36035272163492d8ebd58b8c4f4823b0c` (298 files, on head `5173dbc`);
- the isolated B publication, and four new account viewport captures.

The mapping (scratch path → repository path, SHA-256, size, author, kind, scope) is in [`B3_RATE_STORAGE_COPY_MANIFEST.json`](B3_RATE_STORAGE_COPY_MANIFEST.json). Claude wrote this section and that manifest, plus one linking key in `B3_COPY_MANIFEST.json`; every other file is unmodified. The two sections above keep their `2ab86882…` and `151ee638…` provenance.

| Area | Result | Receipt (`codex/batch3-rate-storage/…`) |
|---|---|---|
| Failed remote CI on `5173dbc` | Run 40459158973, job 122039407453: `failure`. Unit 276 passed. Integration 370 passed / 1 failed of 371, with 22 files passed and 1 failed (3368 registered, 0 hits). The failure is `auth-flows.test.ts` « the same link used concurrently is reported as confirmed exactly once »: five HTTP 500 responses had no `Location`, after PostgreSQL duplicate-key 23505 errors on the rate-limit key. Build, integration privacy gate and E2E **skipped**. The job-log deadlock is the intentional session-cascade negative control. Not rerun | [`codex-batch3-repair-ci-failed-02.json`](codex/batch3-rate-storage/codex-batch3-repair-ci-failed-02.json) |
| B3-RATE-LIMIT-FIRST-INSERT-RACE (P2): reproduction on `151ee638…` | Six first-insert requests at a labelled INSERT barrier → 302 × 1 + 500 × 5 (25P02 after 23505). The existing-bucket control (9 of 10) → 1 allowed, 5 rate-limited, count 10, so no lost update is claimed | [`codex-batch3-rate-limit-concurrency-reproduction.json`](codex/batch3-rate-storage/codex-batch3-rate-limit-concurrency-reproduction.json) |
| Post-fix after the L0 family lock (`8b7a4558…`) | 302 × 6 (1 confirmed, 5 already used), no PostgreSQL error; control unchanged | [`codex-batch3-rate-limit-concurrency-postfix.json`](codex/batch3-rate-storage/codex-batch3-rate-limit-concurrency-postfix.json) |
| B3-NATIVE-RATE-KEY-SECRET and B3-NATIVE-RATE-CLEANUP (P2): reproduction on `8b7a4558…` | NONSECRET reset marker persisted raw in `auth_rate_limit.key`. A native window reset deleted a valid 600 s domain counter aged 500 s, reopening the quota. Two expired different-family requests → 302 / 500 with 1 deadlock | [`codex-batch3-native-rate-storage-reproduction.json`](codex/batch3-rate-storage/codex-batch3-native-rate-storage-reproduction.json) |
| Post-fix on `7eb0fffc…` | Marker not persisted; all keys opaque; expected digest found. Domain row survives and stays denied. Two expired different-family requests → 302 / 200, 0 deadlocks, no server error | [`codex-batch3-native-rate-storage-postfix.json`](codex/batch3-rate-storage/codex-batch3-native-rate-storage-postfix.json) |
| Original concurrency probe replayed on `7eb0fffc…` | First insert 302 × 6 (1 / 5), no PostgreSQL error; 9 of 10 control 1 allowed / 5 limited / count 10 | [`codex-batch3-rate-limit-storage-concurrency-postfix.json`](codex/batch3-rate-storage/codex-batch3-rate-limit-storage-concurrency-postfix.json) |
| Frozen source and preservation | 298 files `7eb0fffc…` (head `5173dbc`, index empty); 367 protected, 14 old SQL/snapshots, journal 7 + 2 | [`source-snapshot.json`](codex/batch3-rate-storage/codex-batch3-native-storage-frozen/source-snapshot.json), [`preservation.json`](codex/batch3-rate-storage/codex-batch3-native-storage-frozen/preservation.json) |
| Root independent checks on `7eb0fffc…` | typecheck, lint, build PASS; unit 278 (13 files); real-PG integration 388 (24 files; 3420 registered, 0 hits); integration privacy gate PASS in both reporter modes (36) | [`type`](codex/batch3-rate-storage/codex-batch3-native-storage-independent-01/type.json), [`lint`](codex/batch3-rate-storage/codex-batch3-native-storage-independent-01/lint.json), [`unit`](codex/batch3-rate-storage/codex-batch3-native-storage-independent-01/unit.json), [`integration`](codex/batch3-rate-storage/codex-batch3-native-storage-independent-01/integration.json), [`build`](codex/batch3-rate-storage/codex-batch3-native-storage-independent-01/build.json), [`privacy gate`](codex/batch3-rate-storage/codex-batch3-native-storage-independent-01/privacy-integration.json) |
| Backend review | `PASS_TO_PUBLISH_ISOLATED_B`: source review, both probes, 128 UI/public hashes unchanged, 99 pending docs preserved, retention and legacy disclosure reviewed | [`codex-batch3-native-storage-backend-review.json`](codex/batch3-rate-storage/codex-batch3-native-storage-backend-review.json), [`pending docs`](codex/batch3-rate-storage/codex-batch3-rate-storage-pending-docs-preservation.json) |
| Accepted 3A before publication | env hash and mode 0600, containers, 12 table fingerprints exact | [`codex-3a-preservation-native-storage-before-comparison.json`](codex/batch3-rate-storage/codex-3a-preservation-native-storage-before-comparison.json) |
| Published B app runtime | container `4bd0ded2…`, image `f51c6832…`, created 2026-10-27T07:41:50Z from `7eb0fffc…`: non-root, B project only, 127.0.0.1:3001, runtime DB role, read-only root, `cap_drop: ALL`, `no-new-privileges`, no admin/migrator env, no env/build-tool/source files, healthy (10/10) | [`codex-batch3-native-storage-runtime.json`](codex/batch3-rate-storage/codex-batch3-native-storage-runtime.json) |
| Actual HTTP on the published B app | 8/8: reset landing 302 and six verification 302, all with `Location` and 0 cookies; no raw marker; reset digest row present; one verification bucket counted 6. Read-only counts: legacy raw native rows 1, legacy raw reset rows 0 (counted, never exposed or purged) | [`codex-batch3-native-storage-published-http.json`](codex/batch3-rate-storage/codex-batch3-native-storage-published-http.json) |
| Manual account review | PASS: four widths, DPR 2, no overflow, no credential or one-time material; UI/public 128 identical to the prior manual review | [`codex-batch3-native-storage-manual-browser-review.json`](codex/batch3-rate-storage/codex-batch3-native-storage-manual-browser-review.json) |
| *Pending:* full 72 E2E and current 216 a11y on `7eb0fffc…` | Root run in progress at writing; **no result inferred, no receipt copied or fabricated** | — |
| *Pending:* source-only index review, source commit and its actual CI, documentation commit and its CI | Do not exist yet | — |

### New account viewport captures (Root, published B app, image `f51c6832…`, source `7eb0fffc…`, 2026-10-27 07:45Z)

The four new top-of-account viewport captures show an existing fictional parent without a household, with the password inputs blank. They are copied unmodified, with Root's [`manifest.json`](codex/batch3-rate-storage/browser-batch3-native-storage/manifest.json).

| View | 360 | 390 | 768 | 1440 |
|---|---|---|---|---|
| Account, top viewport (1000 px high, DPR 2) | [png](codex/batch3-rate-storage/browser-batch3-native-storage/account-360.png) | [png](codex/batch3-rate-storage/browser-batch3-native-storage/account-390.png) | [png](codex/batch3-rate-storage/browser-batch3-native-storage/account-768.png) | [png](codex/batch3-rate-storage/browser-batch3-native-storage/account-1440.png) |

These are viewport captures, not full pages, and they do not re-certify MFA, keyboard or dialog behaviour. The 19 earlier images in `codex/batch3-screenshots/` keep their `2ab86882…` / `d95ad370…` provenance and are **not relabelled**. All 128 UI/public files are identical between those sources.

**Not copied:** the writer's scratch outputs, native event logs, raw test logs, private fixtures, secret registries, `.env*`, stale `test-results/` Vitest JSON, keys, QR codes, recovery codes and secret media.

**Privacy scope.** A shape scan of the 21 copied JSON files hit only the word NONSECRET, in the scope text of the two native-storage probes. That was reviewed and is not a credential. The images were not OCR'd; Root's manifest records 0 non-empty credential fields and 0 one-time material for each of them. This is not a universal secrecy proof.

### Final local QA and source commit (`ae5fce2`)

Written by Claude Code CLI (batch3-rate-storage-final-package-00, 2026-10-27). Root's (Codex's) 17 further allowlisted files (`codex-native-storage-final-docs-allowlist-02.json`) are copied byte-exact into the same folder and appended as entries 26–42 of [`B3_RATE_STORAGE_COPY_MANIFEST.json`](B3_RATE_STORAGE_COPY_MANIFEST.json). They supersede, as current status, the two *Pending* rows of the table above, except the CI of the source commit, which is still pending.

| Area | Result | Receipt (`codex/batch3-rate-storage/…`) |
|---|---|---|
| Root final local QA review | `PASS_TO_SOURCE_ONLY_INDEX_REVIEW`: all source and backend checks, full 72, privacy gate and 0 artifacts, 216 a11y, runtime, published HTTP, four widths, accepted 3A, dependency mapping, cleanup, 367 / 14 / 7 + 2; 298 source hashes identical before and after. Also states the refusal `retryAfter` limit (no one-direction bound) | [`codex-batch3-native-storage-final-review.json`](codex/batch3-rate-storage/codex-batch3-native-storage-final-review.json) |
| Root single full E2E on `7eb0fffc…` | 72 expected, 0 skipped / unexpected / flaky, in one invocation (07:40–07:54Z, exit 0); privacy gate first; artifact scan 1929 registered, 0 hits; report environment redacted. Runner-owned Next server (port 3100) and disposable database, not the published B app on `localhost:3001` | [`e2e.json`](codex/batch3-rate-storage/codex-batch3-native-storage-independent-01/e2e.json) |
| 216 fresh a11y/layout audits | PASS: children 40, invitations 60, visual 40, account 64, MFA no-media 12; fresh from that run, expected counts, no overflow, landmarks, French, named controls, targets, image alternatives, 0 axe; MFA no-media and secret fit. Root's first scratch reader expected a boolean language field everywhere, while non-MFA files store the literal `fr`; Root corrected the reader with no product or test change and no rerun, and kept the failed first reading in its scratch (not copied) | [`codex-batch3-native-storage-a11y-review.json`](codex/batch3-rate-storage/codex-batch3-native-storage-a11y-review.json); files: [children](codex/batch3-rate-storage/a11y-current/children-a11y-results.json), [invitations](codex/batch3-rate-storage/a11y-current/invitations-a11y-results.json), [visual](codex/batch3-rate-storage/a11y-current/visual-a11y-results.json), [account](codex/batch3-rate-storage/a11y-current/account-a11y-results.json), [MFA live](codex/batch3-rate-storage/a11y-current/mfa-live-a11y-results.json) |
| Source and preservation after the QA | 298 files `7eb0fffc…`, identical to the frozen snapshot; 367 protected, 14 old SQL/snapshots, journal 7 + 2 | [`source-snapshot.json`](codex/batch3-rate-storage/codex-batch3-native-storage-after/source-snapshot.json), [`preservation.json`](codex/batch3-rate-storage/codex-batch3-native-storage-after/preservation.json) |
| Cleanup | 0 disposable E2E databases, 0 run secret registries, 0 tools containers | [`codex-batch3-native-storage-cleanup.json`](codex/batch3-rate-storage/codex-batch3-native-storage-cleanup.json) |
| Accepted 3A after publication | env hash and mode 0600, containers, 12 table fingerprints exact | [`codex-3a-preservation-native-storage-after-comparison.json`](codex/batch3-rate-storage/codex-3a-preservation-native-storage-after-comparison.json) |
| Dependencies | Not rerun: `package.json` and `package-lock.json` byte-unchanged, mapped to the earlier actual `npm ls` (30 direct, 0 problems) and audits (0 high, 0 critical, 4 moderate) | [`codex-batch3-native-storage-dependency-preservation.json`](codex/batch3-rate-storage/codex-batch3-native-storage-dependency-preservation.json) |
| GitHub before the commit | Private repository; default `codex/approved-pedagogy` `d2c3d5a`; `codex/phase3a-foundation-auth` `a6dbcf7`; `codex/phase3b-family-security` `5173dbc` | [`codex-batch3-native-storage-remote-before.json`](codex/batch3-rate-storage/codex-batch3-native-storage-remote-before.json) |
| Source-only index review | PASS on the actual index: exactly 7 staged source/test paths; the 298 source blobs match the reviewed freeze `7eb0fffc…`; 367 / 14 / 7 + 2 exact; no forbidden or unmerged path; 68 known private values, 0 hits over the changed blobs | [`codex-batch3-rate-storage-index-review-00.json`](codex/batch3-rate-storage/codex-batch3-rate-storage-index-review-00.json) |
| Commit acknowledgement | `APPROVED_NORMAL_SOURCE_COMMIT_AND_PUSH` for reviewed tree `89f34270…` on parent `5173dbc`, the 7 allowed paths; 68 known private values, 0 hits | [`codex-batch3-rate-storage-commit-ack.json`](codex/batch3-rate-storage/codex-batch3-rate-storage-commit-ack.json) |
| Publication review of `ae5fce2` | Local, remote-tracking and GitHub heads equal; single parent `5173dbc`; reviewed tree; only the 7 paths; index empty. `--no-verify` disclosed: no configured hooks path and no active executable hook, so no active hook was skipped. CI run 40471883176 on the exact head **in progress** at reading, no pass claimed | [`codex-batch3-rate-storage-publication-review.json`](codex/batch3-rate-storage/codex-batch3-rate-storage-publication-review.json) |
| *Pending:* actual result of CI run 40471883176 on `ae5fce2` | No receipt exists at this writing; **nothing inferred, copied from the in-progress state or fabricated** | — |
| *Pending:* documentation commit and its CI | Do not exist yet | — |

The 5 `a11y-current/` files are byte-identical to the earlier copies in `codex/batch3/a11y/` and `codex/batch3-correction/a11y/`; Root's new review binds them to this fresh run, and the older copies keep their own provenance. The 4 new images keep `7eb0fffc…` / `f51c6832…` provenance; the 19 older images keep `2ab86882…` / `d95ad370…`.

**Privacy scope.** The same shape scan over the 17 copied JSON files found 0 hits. Not copied: Root's failed first a11y reading, native event logs, raw test logs, private fixtures, secret registries, `.env*`, stale Vitest JSON and secret media. This is not a universal secrecy proof.

### Source-head CI (`ae5fce2`, run 40471883176)

Written by Claude Code CLI (batch3-final-docs-stage-01, 2026-10-27). Root's receipt of the actual CI result is copied byte-exact into the same folder as entry 43 of [`B3_RATE_STORAGE_COPY_MANIFEST.json`](B3_RATE_STORAGE_COPY_MANIFEST.json). It resolves, as current status, the first *Pending* row of the table above (the CI of the source commit). That table is kept unchanged as the record of its writing.

| Area | Result | Receipt (`codex/batch3-rate-storage/…`) |
|---|---|---|
| Source-head CI | `PASS_SOURCE_HEAD_CI`. Run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) (workflow `quality`, push, attempt 1), job 122080695898, exact head `ae5fce2c21c25fe48e62b2de36c5ad301b639b93`, source digest `7eb0fffc…`: completed, conclusion `success`, all 21 steps successful | [`codex-batch3-rate-storage-source-ci-review.json`](codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json) |
| Counts (remote) | Unit 278 (13 files); real-PG integration 388 (24 files; 3420 registered, 0 artifact hits); integration privacy gate 36 checks (default 18 + GitHub 18, both ok); production build; E2E 60 passed (15.2 min); browser artifact scan 1922 registered, 0 hits; Playwright privacy gate PASS | same receipt |
| Limits | The remote E2E list excludes `visual-a11y.spec.ts` (12 global visual cases), and the CI pedagogy step explicitly skips the 3 pinned-PDF hashes. Root's local full 72 / 216 a11y and the 3 pinned PDFs with both validators passed separately. Remote and local counts are not merged | same receipt |
| Earlier failed runs | 40453505332 (`e1808ea`) and 40459158973 (`5173dbc`) stay FAILED and not rerun; this success does not change them | [first](codex/batch3-correction/codex-batch3-implementation-ci-failed-01.json), [second](codex/batch3-rate-storage/codex-batch3-repair-ci-failed-02.json) |
| *Still to follow:* documentation commit and its CI | Not cited here; Root verifies them after the reviewed push | — |

**Privacy scope.** The receipt holds step conclusions, gate booleans, counts and safe summary lines only. Root read the raw job log (256551 bytes) in memory and did not save it; it is not copied. The same shape scan was run over the receipt (result in `/private/tmp/teka-phase3b-audit/batch3-final-docs-stage-01-result.json`). This is not a universal secrecy proof.
