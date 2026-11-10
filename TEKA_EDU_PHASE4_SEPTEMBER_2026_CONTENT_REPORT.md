# TEKA EDU — Phase 4: September 2026 content report (Report B)

> **DRAFT for Codex Root's review (updated in task stage41_native13, 2026-11-10; Claude Code CLI, native Claude Max).**
> Drafted for the reviewed SOURCE commit; this is not the final report and records no approval. **Still pending at
> drafting:** Root's visual review of the actual rendered evidence (IN PROGRESS), the exact-head CI of the source commit,
> a final documentation update and its own CI, the owner's import-capability decision, a genuine canonical import (so
> no genuine immutable candidate revision exists yet, and the four product QA gates — technical, pedagogical,
> linguistic, media — of a genuine revision have not run), and the owner's own review and decision. Every QA statement
> below is attributed to whoever actually produced it. Codex Root's QA is `ai_supervisory`; no human QA is recorded or
> verified; owner acceptance is **PENDING**.

## 1. Executive summary and scope

- **Scope.** September 2026 only: 22 Petite Section (PS) + 22 Grande Section (GS) daily guides on the 22 eligible dates
  of the accepted calendar (2026-09-01 … 2026-09-30, weekdays, no legal holiday). No October or later month; no
  publication; no production, OVHcloud, Resend, Flutter or Superadmin work.
- **Content.** All 44 guides exist as draft files under `content/monthly/2026-09/lessons/`; the pinned validator
  reports 44 / 44 valid (22 PS + 22 GS, 6 consolidation sessions, source pins exact, no issue or warning). Codex Root
  fully reviewed all 44 exact current versions: **44 / 44 semantic and linguistic PASS** (`ai_supervisory`; after the
  M34 one-field correction). One optional Codex illustration is integrated.
- **Media correction M35.** Root found that the asset's `codex_generated` provenance paired with a non-null licence
  text violates the frozen SQL import rule; the local spec, manifest and two content tools were corrected (licence
  null; narrow guards); no lesson, image, shared contract, SQL or baseline changed.
- **Rendered review (synthetic rehearsal only).** Four guarded render attempts ran on the sealed `canonical_rehearsal`
  database through 127.0.0.1:3007, each exactly once; the first three failed closed (preserved, §14) and the fourth
  (render4, 2026-11-10 19:21:34 → 19:29:51 UTC) passed every technical step: 180 axe rows with 0 violations, 4 372
  expected strings with 0 missing, 46 PDFs / 478 A4 pages, 180 screenshots. Root confirmed these technical results
  (20 / 20 checks). **Root's visual review of the images is IN PROGRESS**; metrics are not visual approval.
- **Not yet done.** Source commit and its exact-head CI, Root's visual completion, final documentation and CI, the
  owner's import decision, a genuine canonical import, owner review and decision.

## 2. Git branch and commits

- Branch `codex/phase4-september-2026-content`, created from `58260f33ed8acabf40be3ef7b688b7f813350f2d` (final A2
  documentation head; Root-verified CI run 42514176137, all 26 steps). That A2 CI does **not** cover any September
  content.
- **Source commit (this draft is written for it).** Exactly 65 paths, subject to Root's actual-index review: the 44
  guides, the asset folder (original, 3 WebPs, spec, manifest), the 4 content-tool files, the 3-step workflow addition
  and 10 documents. The
  owner's own pending edit of `TEKA_EDU_PHASE3E_PREAUTHORING_READINESS_REPORT.md` is deliberately excluded. A
  commit hash cannot be written inside its own commit; it is recorded in the delivery and in the final documentation
  update.

## 3. Claude Code delegated work

All by Claude Code CLI through the native Claude Max subscription (no API, SDK, key or subagent), under Codex Root's
supervision and review:
- stage40_native00 / 00b / 01: read-only Stage 4.0 verification receipts for Root's readiness decision.
- stage41_native02 / 03: the authoring plan; six pilot guides; pilot corrections.
- stage41_native04: pinned TypeScript validation; the 19 remaining PS guides; integration of Codex's Lili card (resize
  and WebP encoding).
- stage41_native05: the 19 remaining GS guides; Root findings M01–M33 and follow-ups; hardened asset utility; the
  offline upload-candidate assembler reusing the accepted `checkAsset`.
- stage41_native06: `tools/content/tsconfig.json`; three pure monthly content steps in `.github/workflows/quality.yml`;
  re-runs of the content checks; the first draft of this report.
- stage41_native07: the M34 one-field correction; private preflight / refresh / render helpers (prepared).
- stage41_native08: one Root-gated read-only rehearsal preflight (P); private helper fixes.
- stage41_native09: one Root-gated rehearsal-only app refresh (R) on the accepted A2 image; render1 (failed).
- stage41_native10: helper corrections; render2 (failed).
- stage41_native11: the M35 correction and a new offline candidate; read-only preflight P3; render3 (failed).
- stage41_native12: read-only preflight P4; an existing-revision preview mode and a CSP-compatible QA grayscale; Root's
  correction N12-01; render4 (passed).
- stage41_native13: a private genuine UI-import file (not imported); this documentation update; the 65-path staging.

## 4. September PS coverage

22 / 22 eligible PS dates authored and structurally valid: 09-01, 02, 03, 04, 07, 08, 09, 10, 11, 14, 15, 16, 17, 18,
21, 22, 23, 24, 25, 28, 29, 30. The exact focus / review tags per slot are listed in
[`docs/phase4/SEPTEMBER_2026_AUTHORING_PLAN.md`](docs/phase4/SEPTEMBER_2026_AUTHORING_PLAN.md) §3 (a human-readable copy;
the validator recomputes the trusted tags from the pinned sources). PS totals: 29 focus + 30 review tags. Shape: two
3–4 min micro-blocks, one child-led play, one short story, adult guidance 10–15 min within about 45 flexible minutes.

## 5. September GS coverage

22 / 22 eligible GS dates authored and structurally valid (same dates). GS totals: 36 focus + 22 review tags + 43
readiness checks + 3 observe tags. Shape: three blocks of 7–10 min with pauses, ritual, movement and story / closing.
GS readiness ids (GSB) are never presented as already learned; « pas encore vu » changes the support only.

## 6. Consolidation-session handling

Six consolidation-only slots under `TK-PED-ADD-0001` / `teka-lesson-rules/2`: PS 09-21, 09-23, 09-28, 09-30 and GS 09-01,
09-02. No invented focus; observation priorities are chosen among the slot's own review ids; no automatic mastery.
GS 09-28 has an observe tag and is therefore **not** a consolidation slot (normal rules apply). The validator reports
exactly these six as consolidation slots.

## 7. Pedagogical content quality assessment

- **Authoring rules applied** (plan §4): age-band number targets exactly as each record states, child-led play kept
  child-led, PS large-items-only safety, SR-EVAR safeguards with fiction and puppets only, original Teka texts only,
  printer-free variants, no purchase.
- **Codex Root's review (`ai_supervisory`).** Root fully read all 44 initial drafts, issued findings M01–M33 plus
  follow-ups (safety, scientific accuracy, truthful feedback, material stocks, hygiene sequence, life-cycle timing,
  button-battery handling, tool hardening), then reviewed all 44 final versions through the exact correction deltas.
  One narrow finding remained, M34 (PS 2026-09-28 `practice`: the note still described rubbing hands under running
  water); only that field changed, to the guide's own sequence (wet, stop the water, soap and rub while saying the
  rhyme, then rinse and dry). Root read that exact delta: **all 44 semantic PASS** on the exact current source hashes.
- The rendered previews of the synthetic rehearsal revision showed every expected string (§14), which is a fidelity
  check, not a pedagogical judgement. Structural validity is not pedagogical approval.

## 8. Linguistic review

Guides are written in French for the child-facing and parent-facing content, with optional flagged English parent
notes (opened through their control in the render; present as expected on 44 / 44). Root's French / linguistic review
is part of its `ai_supervisory` review: **44 / 44 linguistic PASS**. No human linguistic review is recorded or verified.

## 9. Illustration inventory and provenance

| Asset | Status | Facts |
|---|---|---|
| `lili-three-scenes` original PNG | Codex-generated (built-in image generation, 2026-11-09T09:26:40Z) | 1024 × 1536, 2 440 917 B, SHA-256 `3cbafbcaa2490d4ea12d0555e4eaa10736fe3b276a9886fd2af6b1813d065c62` |
| 960 px WebP | **the single import asset**, bound to PS 09-08 and PS 09-21 (story activity) | 960 × 1440, 100 400 B, `cd945a5c9f4e680dfb510887ad5c8bdd0cb63483ab8984e23ed713ab881d24c3` |
| 320 / 640 px WebP | prepared, unreferenced (not imported, not served, not selected by the current API) | `e6d363dd…` (18 072 B), `295d6212…` (51 714 B) |

- **Processing.** Proportional resize and WebP encoding only (no retouching, cropping, compositing or other edit), via
  `tools/content/prepare_monthly_asset.py`; all image bytes are unchanged since integration.
- **Licence (M35).** Provenance stays `codex_generated`; `licence` is **null by design**, because the frozen SQL import
  rule (migration 0022, `teka_editorial_import_revision`) requires null for that kind and text only for `licensed`. The
  original service-terms note (generated with Codex's native tool; the service's terms apply; not legally reviewed; no
  claim of exclusive rights) is kept as descriptive review metadata; it is not a licence, not imported, and the asset
  is not reclassified as licensed. The utility and the assembler now refuse the invalid pair before any write or output.
- **Review.** Root viewed the original and all three WebPs in colour: PASS (`ai_supervisory`). In render4 the print-image checks
  passed for 44 / 44 guides, and the product print keeps the image in colour. A **QA-only grayscale
  simulation** (an image filter on the illustration only, set through the CSS object model without any CSP change)
  produced two extra labelled PDFs, PS 09-08 (13 pages) and PS 09-21 (12 pages); it simulates the IMAGE in monochrome,
  not a whole-page or whole-print grayscale. Root's visual review of these is in progress. Claude generated no art.

## 10. Actual human QA status

**None recorded or verified.** No human pedagogical, linguistic or media QA of the September content has been recorded
anywhere this report can verify; this report makes no claim about what any person may have read privately. Only the
owner can provide human QA, about what the owner actually reviews, and only when it is recorded. (The owner's Stage 4.0
onboarding is a separate, completed access step, not content QA.)

## 11. Technical and database validation

**Offline content checks** (pinned offline Docker launcher: tools image `883446f7…`, no network, read-only repository;
Node v24.22.1, TypeScript 6.0.2, tsx 4.23.15, zod 4.6.7, sharp 0.35.5), latest run stage41_native11 run1, after M35:
- `tsc -p tools/content/tsconfig.json` (strict, `noUncheckedIndexedAccess`, no emit): exit 0, no output.
- `validate-september.ts --month 2026-09 --require-complete`: exit 0; 44 / 44 valid.
- `assemble-upload.ts --month 2026-09`: exit 0; candidate body 739 727 B, SHA-256
  `1c7ee1019ffc01c3a5546e7a14eaddc394b81db809a97a6ba52d6f682d208122`; its only difference from the previous
  candidate `2c487488…` is `assets[0].licence` → null (all 44 lessons equal). Limits: 1 / 8 assets, 100 400 / 2 097 152
  asset bytes, body under 4 194 304 bytes.
- A YAML parse of the workflow inside the same image: exit 0.
- Asset utility suite: 37 / 37 PASS (the 29 earlier cases + 8 M35 cases; a first attempt crashed in the test harness
  itself, kept). Assembler controls: 6 / 6 PASS (the exact pre-M35 manifest is refused with
  `asset_provenance_licence_pair`).
- Earlier: `python3 tools/pedagogy/pedagogy.py check --require-sources` PASS (19 / 19 baseline, 3 pinned sources).
- Root independently confirmed the candidate (14 / 14 checks), the derivative and the M35 deltas.

**Private UI-import file (stage41_native13; pure checks, no app or database).** The /pedagogie upload form strictly
refuses a body that still holds `expectedLatestRevisionNo` (it supplies the current number itself). A private file was
therefore made from `1c7ee101…` by removing only that first member: 739 698 B, SHA-256 `667e573c…`; every other byte is
identical. The accepted parser `parseImportFile` (`importFileShape`) accepts it (22 PS, 22 GS, 1 asset, 2 illustrated
lessons) and refuses the original body; with the number added back it is a valid strict `importRevisionBody`; no
reserved marker; all 44 lessons equal the repository files; the decoded image equals `cd945a5c…`. It is an input
file, **not imported** and not a revision.

**Database validation.** Nothing was imported into the genuine `canonical_local` database `teka_dev`. The application
unit / real-PostgreSQL / E2E suites run in the exact-head CI of the source commit (§15). The rehearsal-database checks
are in §12 and §14.

## 12. Editorial workflow and revision history

- **Genuine database.** No agent has imported, granted a role or created a package. The last actual read-only check of
  `teka_dev` is the Stage 4.0 verification of **2026-11-09**: the owner's account held `editorial_owner` only, and no
  monthly package or revision existed. No fresh aggregate check has been made since, so this report does not assert
  the database's current contents. No genuine immutable candidate revision exists.
- **Synthetic rehearsal database** (sealed `canonical_rehearsal`, 127.0.0.1:3007; never promoted to canonical
  content). Read-only preflights (REPEATABLE READ, read-only, rolled back, no transaction id; 23-entry migration
  journal and curriculum exact): P (2026-11-10 11:57:54 UTC) found the rehearsal package `TK-PKG-2026-09-ESSAI` with
  revision 2 as the latest draft (44 lessons, no decision) and revision 1 historical; P3 (about 13:17 UTC) still latest 2
  (render2 created no revision); P4 (about 19:07 UTC) latest **revision 3, draft, 44 lessons, no decision, 0 pointers,
  0 publication, 0 available**, next 4, all 12 stop conditions false, 9 adults all fictional `.test`.
- **Revision 3** was imported in render3 (HTTP 201) from the labelled SYNTHETIC derivative `4e46277b…` («
  [ESSAI SYNTHÉTIQUE] » titles and asset descriptions; otherwise the candidate's values). Revision 2 is now superseded
  (still draft, not latest; no row reset or deleted). render4 previewed revision 3 only and imported nothing.
- **Fictional actors.** Each of the four render attempts registered one fictional `.test` adult and gave it
  `pedagogical_admin` through the reviewed provisioner (recorded as a synthetic simulation); no owner role, decision,
  presentation, declaration, transition or publication. Their secrets lived in browser memory only.

## 13. Independent Codex review and corrections

- Content: M01–M33 and follow-ups, then M34 — all reviewed by Root through the exact deltas; 44 / 44 semantic and
  linguistic PASS (`ai_supervisory`).
- M35 (blocking, media metadata): corrected in the spec, the manifest, `prepare_monthly_asset.py` and
  `assemble-upload.ts`; Root read the full exact diffs, the 37 utility cases and 6 assembler controls: PASS.
- Render helper findings: Root's 11 runtime findings (stage41_native07), the interruption fixes, the CSP-compatible
  grayscale technique and N12-01 (a Playwright locator that had to be relative to each row; verified with a
  network-less DOM control 9 / 9) were applied in private helpers and reviewed by Root before each single gated run.
- Root independently confirmed P4 (14 / 14 checks) and render4's technical results (20 / 20 checks).

## 14. Browser and accessibility review

**Synthetic rehearsal only, never the genuine app on localhost:3006.** Each attempt ran once, under its own Root gate,
with no retry; every failure stopped the run closed and is preserved:
1. **render1** (12:29:18 → 12:31:26 UTC): failed at the second sign-in after MFA enrolment (the page stayed on
   `/connexion` for 20 s). Both apps reported unhealthy from about 12:30 to 12:33 UTC and recovered on their own; this
   overlap is a correlation, the cause is unproven. No import, no capture.
2. **render2** (12:58:16 → about 13:03 UTC): sign-ins passed; after « Importer » the page stayed on the package page
   for 120 s. The import's HTTP response was not recorded; P3 later showed that no revision was created. The input
   carried the invalid licence pair (M35), which is consistent with a refusal, but render2's actual cause stays
   unproven.
3. **render3** (13:27:15 → 13:31:18 UTC): the corrected import succeeded (201, revision 3, draft); the overview, five PS
   lessons in full and PS 09-08's screens and product PDF were captured (6 PDFs / 62 pages); it then failed at the QA-only grayscale step, because injecting an
   inline style element is refused by the app's nonce CSP. The product behaved correctly; the helper technique was
   wrong and was replaced (no CSP change or bypass).
4. **render4** (19:21:34 → 19:29:51 UTC; previews the existing revision 3, imports nothing): every step PASS.
   - 44 lessons at 360 / 390 / 768 / 1440 CSS px + the overview at 4 widths = **180 screenshots**; axe-core WCAG 2.0 /
     2.1 / 2.2 A+AA on all **180 rows (176 previews + 4 overview): 0 violations**; overflow, structure and image
     (alt / load / width) failures 0.
   - Full-text fidelity: **4 372 expected strings, 0 missing**, with the optional English help opened through its control.
   - **46 PDFs / 478 A4 pages**: 44 product PDFs with the unchanged product CSS, **453 pages, 9–13 per guide** (PS 222
     pages, 9–13; GS 231 pages, 9–12), plus the 2 labelled QA-only grayscale PDFs (25 pages). Every page rasterised
     and A4; 46 PDF contact sheets and 192 screen-column contact sheets with indices.
   - Editorial writes 0, import requests 0, foreign requests 0, soft failures 0; privacy scan 0; canonical app and
     database unchanged; the earlier attempts' evidence unchanged.
- **Scope qualification.** In the rehearsal scope the product prints on its own named page « ed-essai », which differs
  from a genuine canonical print in BOTH its stamps / margin labels AND its `@page` margins (16 mm top / 18 mm bottom
  versus 14 mm / 16 mm; 12 mm sides in both), so pagination may differ: the page counts above describe the rehearsal
  print, not a page-exact genuine print. No compact-print claim is made.
- **Known limitations.** (a) The test clicked « Se déconnecter » at its end (`signedOut` true), but no sign-out
  response was observed: server-side revocation of that fictional session is **not verified**. This is a limit of the
  test harness, not an A2 MFA regression. (b) On some contact sheets with long file names (the grayscale PDFs) the
  captions of adjacent tiles overlap; this is an artefact of the review sheets, outside the page images, not the
  product.
- **Root's visual review** of the 180 screens, 46 contact sheets and the full rasters: **IN PROGRESS**, not complete.

## 15. GitHub Actions results

The workflow has three pure monthly content steps (validator, strict tools TSC, assembler with the body discarded),
reviewed by Root (18-line additive diff). **The exact-head CI of the source commit is PENDING at drafting** and is a
mandatory gate; no earlier run covers this content. Its result will be recorded in the final documentation update.

## 16. Remaining findings and risks

- Root's visual review of the render4 evidence (in progress); any new finding would need a correction and a new review.
- The source CI; then the final documentation and its own CI.
- **Import capability.** Canonical package creation and import need `pedagogical_admin`; at the dated 2026-11-09 check
  the sole genuine account held `editorial_owner` only (accepted RBAC). The owner decides how the import happens (plan
  §6 gate 5); no agent grants a role or imports.
- The unverified sign-out of the latest fictional session (§14), not a monthly-authoring blocker by itself.
- R54 is accepted for the implemented A2 cases only and is not fully resolved; B1 deferred; all-factor-loss recovery
  stays DISABLED.
- **Mail.** Resend remains the selected future production provider and is **not activated** (binding owner decision);
  Mailpit is the only local mail service; no real send, no key; production stays closed.
- Production readiness blockers (security, legal, operational, devices) remain mandatory and out of scope.

## 17. Exact monthly candidate revision ready for owner review

**Not yet available.** There are only (a) the Root-bound offline candidate body `1c7ee101…` and its private UI-upload
form `667e573c…` (input files), and (b) the SYNTHETIC rehearsal revision 3 (derivative `4e46277b…`), which is test
evidence and never a genuine candidate. A genuine candidate revision exists only after a human canonical import
produces an immutable revision and manifest in `/pedagogie`, where the four product QA gates then apply.

## 18. Owner acceptance status

**PENDING.**

## 19. Recommendation for corrections or approval

Complete, in order: Root's visual review and any corrections; the source commit's exact-head CI; the final
documentation and its CI; then the owner's import-capability decision and a genuine import by an authorised human.
Only then can the owner review September in `/pedagogie` and decide in their own words.

## 20. Overall verdict

**Not issued (draft).** Root issues the verdict after the pending gates. Claude's factual status: offline technical
checks pass; Root's semantic and linguistic review passes 44 / 44; the synthetic rendered run render4 passes every
technical check; visual review, CI, import and owner gates are open.
