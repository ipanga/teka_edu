# Phase 3D.3 curated evidence (D3)

These are dated evidence files for the French editorial UI (D3). Codex (Root) selected them in
`curation-selection-03-approved.json` under its gate `root-d3-curation-stage-gate-10.json`. Claude
Code CLI (Native task 10) copied each of the 45 originals byte for byte from Root's private audit
folder `teka-phase3d-audit-20261029/`. No file was edited, re-encoded, resized or otherwise
transformed. Every copy's size and SHA-256 were checked before and after the copy and are listed,
with its relative private source, in [`COPY_MANIFEST.json`](COPY_MANIFEST.json). The manifest does
not hash itself or this README.

Three targets were renamed on Root's selection: `native08-results/native08-result.json` became
`native08-selftests-result.json`, `source-post-runtime09.json` became
`root-final-source-before-curation.json`, and the A4 PDF keeps its basename but moves out of its
`native06-src/…` path. Every other file keeps its original name.

**Status.** Root's local D3 verdict is **PASS WITH BLOCKERS** (`root-d3-final-local-gate-01.json`),
with all 12 Root source findings closed. That verdict is internal local QA. It is not owner
acceptance, not a Phase 3D pass and not a production approval. When these files were copied, the
D3 source commit and its actual source CI had not happened yet. The final 18-section report and
the actual final-head CI are also still pending. Nothing here claims Phase 3D acceptance or
production readiness.

## Two source states

The evidence covers two dated source states. Each result belongs to the source it ran on.

| State | Standard (459 files) | Extended (460 files) |
|---|---|---|
| Earlier broad baseline | `75c2a7d32f5f583b33af35ed4d23f99cf2b1bd87fb643d8b59ba01c193ae2191` | `058b18f5d6c40b7c3883fdabd96a2d30cc40dfbd236159573a6c262b1d2b33c8` |
| Corrected | `4bf771dbe349898f99b1a06ce84c50ef759485492f95ebb9bf3c3682defb3736` | `5c6879586a6d791107d64d827d9b70c2e5e6e46ad443a49784226207ab271c7e` |

The **only product difference** between them is one receipt caption, in
`src/app/pedagogie/revision/[revisionId]/page.tsx`: the decision record's `<dt>Visibilité</dt>`
became `<dt>Visibilité initiale</dt>` (Root finding 12). No form, preview, API, contract, auth,
schema, SQL, migration, dependency, print or lesson component changed. The baseline results below
were not re-run on the corrected source, and they are not relabelled as corrected-source runs.

## Baseline evidence (source 75c2a7d3… / 058b18f5…)

- **Root's own runs.** Root ran unit 620, full real PostgreSQL 641 (35 files), privacy, audit and
  offline type / lint / build / bundle (`root-offline-fresh01.json`, `root-fullpg-fresh01.json`,
  `root-privacy-fresh01.json`, `root-audit-fresh01.json`). Root also ran its original protocol
  checks: 6 client wire cases (`root-client-fresh02.json`), 2 actual-PostgreSQL actor cases
  (`root-actor-pg-fresh01.json`) and 1 actual-PostgreSQL caregiver case
  (`root-caregiver-pg-fresh01.json`).
  - Root's actor-wire helper uses a FAKE actor and a 24 h server-retention cache against an actual
    loopback HTTP server, with the 12 h client deadline as its oracle.
  - The actual-PostgreSQL actor and caregiver tests are separate cases.
- **Native06 browser runs (Claude's execution, not Root's).** On one build, Claude ran the default
  E2E 80 and the editorial E2E 2, with 0 skips. Root independently reviewed the actual reports, the
  a11y / privacy files and the print output (`root-native06-*.json`). Root did not run this browser
  suite itself.
- **A4.** `editorial-lesson-PS-2026-09-03-A4.pdf` is Native06's fresh « [FICTIF] » A4 output.
  Root directly reviewed all 8 pages and the four image instances (`root-native06-print-review.json`).
  An earlier Root claim of a missing A4 margin was a Root review error and is **WITHDRAWN**. The
  print renderer is unchanged by the caption correction.

## Corrected-source evidence (source 4bf771db… / 5c687958…)

- **Native08 self-tests (Claude's execution).** `native08-selftests-result.json` records type,
  lint, unit 620, build and bundle. On the same build, it also records the editorial E2E 2 / 2
  (0 skipped / flaky), privacy gate 48 with 1001 registered values and 0 hits, and 32 axe / layout
  rows with 0 findings at four widths. Root independently reviewed it in `root-native08-review-01.json`.
- **Corrected runtime.** Native09 refreshed the local runtime to image
  `8c4dde24b0378e128b79e4f272b014fda7a20def646f43e8cf8633a9ba44abc5`. Root independently checked it
  (`root-native09-review-01.json`, `root-corrected-runtime-inspection-01.json`,
  `root-manual-lifecycle-after-runtime09-restored-01.json`, `preserved-stacks-post-runtime09.json`).
- **Root's own Chrome review of the corrected runtime.** Root signed in as the fictional owner with
  a fresh password and MFA, then reviewed the receipt at 360 / 390 / 768 / 1440 CSS px
  (`root-corrected-receipt-widths-01.json`). Every width had 0 horizontal overflow, and each JPEG
  has the exact viewport dimensions (`root-ui-receipt-initial-visibility-*-verified.jpg`). The
  review is bound to the source, the images and SQL. Finding 12 is closed
  (`root-ui-finding-12.json`, `root-ui-finding-12-closure.json`).
- **Source binding before curation.** `root-final-source-before-curation.json` is Root's per-file
  map: 1089 inputs `3d8da226…`, frozen 41 migration files, 239 accepted category files and 31
  D1 / D2 proof files.

## Dated proof that is kept as is

- `root-ui-owner-published.jpg` is **PRE-CORRECTION**. It shows the generic « Visibilité » caption
  that finding 12 corrected, and it is kept as dated proof of that finding.
- The earlier four-width captures (`root-ui-preview-*-verified.jpg`, `root-ui-gallery-390.jpg`,
  `root-ui-widths-02.json`) and the workflow receipts belong to the baseline runtime.

## Fictional workflow (Root's actual review database)

Root ran a complete fictional workflow in a literal disposable review database
(`root-ui-pedagogical-workflow-02.json`, `root-ui-owner-lifecycle-01.json`,
`root-manual-lifecycle-withdrawn-01.json`, `root-manual-lifecycle-restored-01.json`).

- **Availability and history.** Available lessons went 0 → 44 → 43 → 44, with 46 publication
  events.
- **Decision record.** The owner's exact words were preserved, and the R2 manifest was bound to the
  decision.
- **No real approvals or data.** There were 0 genuine `owner_acceptance` decisions. Canonical
  accounts, content and staff stayed at 0.
- **Fake owner role.** The human specifically approved this fake owner role, for that literal
  disposable review database only. It carries no production authority.
- **Visibility.** The original acceptance scope stays « masquée » (hidden). The later visibility
  change is a separate event. The new caption « Visibilité initiale » makes that history clear.
- **Root's MFA parser.** Root's private manual-key parser first truncated a 52-character key. That
  was a private QA mistake, not an app bug, and Root corrected it.

## Provenance limits

- **Lost proofs.** Older raw proofs in `/private/tmp` were lost (R89). They were never
  reconstructed.
- **What stays authoritative.** The current persistent originals copied here, the immutable
  committed D1 / D2 proofs (`../d1/`, `../d2/`) and Root's actual recovered CI summaries
  (`root-restored-d1-d2-ci.json`) remain honest evidence.
- **Root's privacy scans.** `root-curation-privacy-01.json` and `root-curation-privacy-02.json`
  record Root's privacy scan of these files.
- **Excluded material.** No raw CLI logs or events, passwords, cookies, MFA or recovery material,
  account-creation media or Mailpit bodies are included.

## Open blockers

- **R28.** There are 4 moderate advisories in both the full and the production trees, and 0
  high / critical.
- **R81.** A real consolidation policy is required before any actual monthly authoring.
- **R88.** The exact retry is bounded: the client keeps it in memory for 12 h and replays it only
  for the original actor, while the server keeps idempotency results for 24 h. It is not
  exactly-once.
- **R89.** The old raw proofs are lost.
- **Resend.** Only the owner's report of a verified domain and a saved key exists. The key's
  Sending-only permission and domain scope are UNVERIFIED, and no key was accessed. Mail ran
  through Mailpit and mocks only.
