# Phase 3D final curated evidence (corrected-source CI SUCCESS)

These are dated evidence files for the end of Phase 3D. Codex (Root) selected them in
`finaldocs19-proof-selection.json` under its gate `root-finaldocs19-stage-gate.json`, after its
bounded privacy scan `root-finaldocs19-proof-privacy.json` (6 files, 22 635 bytes, 12 known
materials, 0 hits). On 2026-10-29, Claude Code CLI (Native task 19) copied each of the 6
originals byte for byte from Root's private audit folder `teka-phase3d-audit-20261029/`, with
exclusive create. No file was edited, re-encoded, resized or renamed. Every copy's size and
SHA-256 were checked against the selection and the privacy receipt before the copy, and the copy
and the unchanged original were checked after it. They are listed, with each file's relative
private source and provenance, in [`COPY_MANIFEST.json`](COPY_MANIFEST.json), which does not hash
itself or this README.

**Status.** The readiness correction is committed and pushed as
`62ae8947f4ca8573f13064a930f81467f32f5919` (tree `20f2c6ff4ab79d489178b2a64c0a127f96198b1c`).
Its exact corrected-source CI, run
[40927316427](https://github.com/ipanga/teka_edu/actions/runs/40927316427) (job 123636173461,
attempt 1), **SUCCEEDED**, with all 25 job steps successful. Root verified this independently.

- **What this folder proves.** It is evidence of the SOURCE commit's CI. It makes **no claim about
  the CI of the final documentation head**: that head is the commit that adds the final report and
  this folder, and its CI is verified by Root out of band before delivery.
- **What it is not.** It is not owner acceptance of Phase 3D, not a production approval and not
  production readiness. Owner acceptance is false.

The existing 99 proofs in `../d1/`, `../d2/`, `../d3/` and `../d3-readiness/`, including every
earlier `COPY_MANIFEST.json` and `README.md`, stay dated and unchanged. Nothing here replaces or
relabels them.

## Files

| File | What it records |
|---|---|
| [`root-corrected-source-ci-success-62ae8947.json`](root-corrected-source-ci-success-62ae8947.json) | Root's receipt of the actual corrected-source CI SUCCESS: run and job conclusions, the 25 steps, the source binding, unit, integration, integration privacy, both browser reports, browser privacy, a11y, the artifact, the method, the privacy limits and the preserved first failure |
| [`readiness-source-62ae8947-artifact-review.json`](readiness-source-62ae8947-artifact-review.json) | Root's review of the actual JSON browser reports and the 7 a11y files inside the artifact |
| [`readiness-source-62ae8947-artifact-shape.json`](readiness-source-62ae8947-artifact-shape.json) | Root's shape receipt of the artifact: size, digest, the 9 JSON files |
| [`root-readiness-source-push-review-18.json`](root-readiness-source-push-review-18.json) | Root's review of the actual `62ae8947…` commit and push. **Dated snapshot:** it records the CI as `in_progress` with no success claimed, because it was taken before the run completed. It is superseded by the success receipt and copied unaltered |
| [`root-readiness-content-review-17.json`](root-readiness-content-review-17.json) | Root's content, tree and link review of the actual staged 48-path readiness index, dated before the commit |
| [`root-readiness-index-privacy-17.json`](root-readiness-index-privacy-17.json) | Root's bounded known-material scan of those 48 staged blobs (12 materials, 0 hits), dated before the commit |

## Dated history

1. **First D3 source CI: FAILED.** Run 40879029355 on `e7a128e2…` (attempt 1) reported 60
   expected, 2 unexpected, 6 skipped and 0 flaky default cases, and skipped the editorial step. It
   was never passed or rerun. Its receipt stays in
   [`../d3-readiness/root-d3-source-ci-failed-attempt1.json`](../d3-readiness/root-d3-source-ci-failed-attempt1.json).
2. **Readiness correction.** Root's two findings D3-CI-CONTROLS-BEFORE-HYDRATION (P2) and
   D3-NATIVE-FORM-QUERY-CREDENTIALS (P1), tracked as R90, were corrected, self-tested by Claude
   (Native15), reviewed by Root and checked by Root on the local runtime (see `../d3-readiness/`).
3. **Index review** (`root-readiness-content-review-17.json`, `root-readiness-index-privacy-17.json`).
   Root reviewed the actual staged 48 paths before the commit.
4. **Commit and push** (`root-readiness-source-push-review-18.json`). Native18 committed and pushed
   `62ae8947…`; Root verified the committed bytes and the remote head. The CI was still running.
5. **Corrected-source CI SUCCESS** (`root-corrected-source-ci-success-62ae8947.json`,
   `readiness-source-62ae8947-artifact-review.json`, `readiness-source-62ae8947-artifact-shape.json`).
   With the local verification and this exact green CI, Root resolved R90 within the verified
   local / Chromium scope.

## Actual corrected-source CI values (Root-verified, not estimates)

- **Steps.** Run and job conclusion `success`. All 25 job steps successful: steps 1–21 and 40–43,
  including « Complete job » (43).
- **Unit.** 620 tests in 27 files.
- **Integration.** Real PostgreSQL 17, row-level security as `teka_app`: 641 tests in 35 files;
  8481 registered values, 0 artifact hits.
- **Integration privacy.** 24 / 24 checks true in the default reporter mode and 25 / 25 in the
  GitHub reporter mode.
- **Default browser report** `e2e-results.json` (SHA-256
  `ba1c2cc6b6730ab2bf7191a8c9e58d5960e229d4b94f3cdf00e7d80529c5ca90`): 73 cases, each exactly one
  passing result with retry 0; 0 skipped, unexpected or flaky; its 11 server environment fields
  are all the literal `<redacted>`.
- **Editorial browser report** `e2e-editorial-results.json` (SHA-256
  `4a1ce119e4383ca476192d06eaa1d9d6da0db0221ace1658326488f0841545f6`): 2 cases, each exactly one
  passing result with retry 0; 0 skipped, unexpected or flaky; its 12 environment fields are all
  `<redacted>`.
- **Reporter attribution.** Boxed live cases are attributed in the actual JSON to
  `support/live.ts`. That is reporter attribution, not a missing selected spec.
- **Browser privacy.** Both browser privacy gates reported PASS in the actual console: 2115
  registered values (default) and 1009 (editorial), 0 hits. Root checked the 48-check privacy
  program's source. The nested per-check CI summary JSON was not uploaded, so Root did not read
  those 48 CI booleans. Native15's 48 checks in each local run were verified separately.
- **Accessibility.** 7 a11y JSON files, 240 rows: account 64, children 40, invitations 60,
  learning 32, mfa-live 12, editorial 24, editorial-family 8. Every row has an empty
  `axeViolations`, 0 overflow and all four widths, with 0 structure findings where those fields
  are recorded.
- **Artifact.** 12923032879, 19 583 bytes, SHA-256
  `bb88dc22b98e307b0125c5b33ba20938b31c5df9e67507ec08c1b46b3e9e7c7e`, exactly equal to the GitHub
  API digest. It holds 9 JSON files only, and no PNG.

## CI selection versus local runs

The CI default browser step explicitly invokes 10 specs (the original 9 plus
`hydration.spec.ts`) and does not run `visual-a11y`; the editorial step is separate. Native15's
local default run of 85 included `visual-a11y` (12 cases and 40 a11y rows), so its local 280 a11y
rows are not the CI's 240. Local counts are never relabelled as CI counts, and CI counts are never
derived from local ones.

## Method and media

Root independently read the actual run and job metadata and parsed the actual primary job log in
memory; no raw log was printed or saved to a file. It downloaded the exact artifact through the
read-only GitHub API, verified its size and digest, and read the actual JSON report cases,
environment fields and every a11y row. No count was inferred from local runs.

The CI artifact is JSON only. The regular a11y rows declare screenshot PATHS, but no CI image
bytes exist, and the live MFA and learning rows carry no media. Root therefore claims no visual
inspection of CI images. Root's live JPEGs in `../d3/` and `../d3-readiness/` come from Root's
own local browser reviews, not from CI.

## Provenance and privacy limits

- **Bounded scan.** The privacy receipt is a bounded scan of these 6 files for 12 known Root test
  materials. It is not an exhaustive secret detector.
- **Excluded.** Raw ZIP artifacts, raw job logs, CLI events and stderr, env files, registries,
  credentials, MFA / password / recovery material, Mailpit bodies and private family media are
  not copied. Root secrets were never printed or read for this curation.
- **No leak observed.** No actual credential leak or production incident was observed or claimed
  by this scoped testing. That is not a guarantee about every historical, private or external
  system.

## Open blockers

R90 is resolved within the verified local / Chromium scope; its Safari / Firefox / real-device /
assistive-technology residual stays pre-production work. Still open: R28 (4 moderate advisories
in the full and production trees, 0 high / critical), R81 (real consolidation policy before
authoring; separate canonical activation and real owner MFA provisioning before any genuine
import), R88 (bounded 12 h original-actor retry against 24 h server retention, not exactly-once),
R89 (old raw proofs and the 591-path map lost and not reconstructed), R73 and the outbox
operations, and the Resend key scope, tracking, delivery and e-mail-client checks. The official
Resend SDK factory code exists server-side but is not runtime-imported, wired or activated;
webhooks are deferred (W2). There are no real monthly lessons, genuine owner acceptance is 0,
and production is not ready.
