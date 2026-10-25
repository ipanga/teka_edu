# Phase 2B · Codex evidence (copied into the repository)

**Reviewer of everything in this folder: Codex.** Claude only copied the files byte-for-byte from the Phase 2B scratch audit folder (`/private/tmp/teka-phase2b-audit/`), checked each copy's sha256 against its source, and generated [`MANIFEST.json`](MANIFEST.json). No content or attribution was changed. Claude's own self-checks are in [`../self/`](../self/) and are **not** Codex evidence.

These files record Codex's **independent consistency review** of a static prototype and a pure reference model with fictional data. They are **not** backend security tests, and they do **not** show owner acceptance.

| Folder | Content |
|---|---|
| `receipts/` | **Final:** `codex-final-authorization.json` (verdict), `codex-final-review.json` (15 requirements), `codex-final-doc-clarifications.json`, `codex-links-final.json` (Codex's expanded rerun at 00:04 +02:00 on 2026-10-26: 142/142 local links; the final authorization recorded the earlier 135-link check), `codex-preservation-final.json` (Codex's rerun at 00:03 +02:00 on 2026-10-26: 254/254), `codex-scope-final.json`. Codex findings ledger `codex-ui-initial.json` (36 findings; the file name dates from the first round), superseded review draft `codex-review-draft.json`, independent case receipts (`codex-model-final.json`, `codex-invitation-final.json`, `codex-release-final.json`, `codex-observation-final.json`, `codex-slot-final.json`), counterexample receipts (`codex-cross-grain-3month.json`, `codex-c3-late-recording.json`), CSV comparison `codex-csv-final.json` with Codex's rendered preview `codex-csv-preview-final.csv`, baseline/preservation/old-flow checks, primary-source research `codex-research-final.json` (20 sources), `codex-package-compatibility.json` (36 declared peer/engine comparisons only: no install, lockfile, build or transitive graph) and the npm registry metadata it read (`package-metadata*.json`). Files whose role in the manifest starts with **SUPERSEDED** are earlier rounds, kept for traceability |
| `scripts/` | Codex's review scripts, unchanged. Their absolute paths point to the scratch folder and the local repository of this review |
| `screenshots/` | 81 viewport-only JPEG captures, Codex's `image-manifest-final.json` and `captures-new.json` (actual width, height, DPR, scrollWidth, URL and time per capture), plus browser text receipts |

## How to read the screenshots

- Use the **latest metadata entry per file name**: some captures were overwritten while Codex reframed them. Early captures without per-file metadata are labelled as such; their missing viewport metadata is **not** claimed as measured. Pixel sizes in the manifest are read from each JPEG header.
- Codex's stage `late_review` marks its latest review captures. `earlier_review_or_regression` images, every `*-initial` image and the old bottom-on-open privacy capture are **superseded** evidence, not final passes.
- The final candidate (`7c979e81…`) was frozen at 23:56:03 +02:00. Codex recaptured `admin-dashboard-1440-final.jpg` and `family-today-360-final.jpg` on that frozen build (the 360 Today again after a capture raced the viewport resize) and regenerated its image manifest. These two are marked `captured_after_freeze: true`. Every other capture is earlier, and the manifest claims no equivalence with the frozen build for it. All 81 copies match Codex's final image manifest (sha256 and pixel size).
- `invitation-final-browser.json` records the **inline actor controls** that Codex's INVITE-01 addendum asked Claude to remove. It is evidence for that finding, not a final pass of the corrected page.

## CSV evidence

`codex-csv-preview-final.csv` is the **complete DOM-rendered preview** that Codex read on screen (GS, October cohort, 4 weeks: 8 weekly rows for the selected cohort and 4 monthly all-cohort rows, as labelled, release `rel-2026-S43-v1`, generic masks). **It is not a download.** The actual downloaded file (8 weeks) was produced by Claude's Playwright self-QA: [`../self/downloads/`](../self/downloads/). Codex independently compared that file's canonical 4-week subset plus the unchanged monthly rows with its preview: 12/12 data rows identical (`codex-csv-final.json`). Codex's own native download stalled and returned no path.

## Final verdict

`receipts/codex-final-authorization.json` (status FINAL, issued by Codex at 23:58:06 +02:00 on 2026-10-25) records the verdict **PASS WITH BLOCKERS** for build `7c979e8170e2fb8b87d0eb9f0ec9d52ed62fc10cf5e70fc0adc3ffd7f23b9fa6`: 64/64 independent reference-model cases, Claude's 57/57 browser and 75/75 model self-checks, 254 protected files preserved, 135 local links checked. That receipt is historical and unchanged. Codex later reran preservation (254/254) and an expanded link check (142/142); those reruns are the copied `codex-preservation-final.json` and `codex-links-final.json`. The authorization's scope is the final Phase 2B review only. It is **not owner acceptance** and **not** Phase 3 or deployment authorisation. The blockers are the production prerequisites listed in that receipt.
