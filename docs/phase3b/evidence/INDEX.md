# Phase 3B evidence index — batches 3B.1 and 3B.2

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
