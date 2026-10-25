# Teka Edu · Product design (Phase 2 package + Phase 2B extension draft)

> **Current status (2026-10-26).** The owner **accepted Phase 2 and Phase 2B, including their documented limitations**, and approved Direction A « L'Atelier clair » as the design foundation of the production application; Web + PWA confirmed. **Phase 3A** (local application foundation, database and authentication) is authorised; later Phase 3 work and production are not. The status paragraphs below are the delivery-time record and are kept as written. Evidence: all receipts are committed, images only as a curated subset; omitted images stay at their paths locally and in the archive described in [`../preservation/PHASE2_2B_ACCEPTED_BASELINE.md`](../preservation/PHASE2_2B_ACCEPTED_BASELINE.md).
>
> **Delivery-time status (2026-10-25).** The owner reviewed the Phase 2 package. Direction A « L'Atelier clair » is the **owner-preferred foundation** for the next iteration, still subject to final owner acceptance. Web/PWA is the approved delivery strategy, and **Phase 2B** (family accounts, Superadmin, multi-child tracking, PWA architecture; design and architecture only) is authorised. The Phase 2B package below is complete in scope; **Codex's final verdict is PASS WITH BLOCKERS** (blockers are production prerequisites; [report §18](../../TEKA_EDU_PHASE2B_FAMILY_AND_SUPERADMIN_REPORT.md#18-overall-verdict)); **owner acceptance pending**. Phase 3 is not authorised. Nothing here is a validated lesson, real child data or application code.

## Phase 2B: family accounts, Superadmin and PWA

The ten Phase 2 documents further down are kept **byte-for-byte as historical artifacts**. Where the owner's 2026-10-25 instruction supersedes them, the new documents say so explicitly. Main points: children are identified by `child_id`, not by level; private preferred names; any number of children; separate `/admin` and `/pedagogie` shells ([details](FAMILY_ACCOUNTS_PRODUCT_REQUIREMENTS.md#2-superseded-phase-2-assumptions-stated-not-silently-rewritten)).

| Design document | Scope |
|---|---|
| [FAMILY_ACCOUNTS_PRODUCT_REQUIREMENTS.md](FAMILY_ACCOUNTS_PRODUCT_REQUIREMENTS.md) | Owner requirements R1–R8, superseded assumptions, users and scopes, minimisation |
| [AUTHENTICATION_AND_ONBOARDING_UX.md](AUTHENTICATION_AND_ONBOARDING_UX.md) | Registration, verification, login, recovery, logout, onboarding, invitations: flows and states |
| [HOUSEHOLD_AND_CHILD_PROFILES.md](HOUSEHOLD_AND_CHILD_PROFILES.md) | Households, memberships, child profiles, enrollments, archive vs delete, caregivers and grants, same-level siblings |
| [INDIVIDUAL_PROGRESS_AND_STATISTICS.md](INDIVIDUAL_PROGRESS_AND_STATISTICS.md) | Per-child metric catalogue C1–C14 with exact rules and illustrative SQL |
| [SUPERADMIN_PRODUCT_REQUIREMENTS.md](SUPERADMIN_PRODUCT_REQUIREMENTS.md) | Superadmin scope, access conditions, provisioning, user/household management, configuration, audit |
| [SUPERADMIN_DASHBOARD_AND_ANALYTICS.md](SUPERADMIN_DASHBOARD_AND_ANALYTICS.md) | Operational and learning metrics (O1–O11, L1–L5), small-cell suppression, CSV, illustrative SQL |
| [ADMINISTRATION_UX.md](ADMINISTRATION_UX.md) | Superadmin and pedagogical shells: tables, filters, charts, confirmations, focus, responsiveness |

Architecture (8 documents): [`../architecture/README.md`](../architecture/README.md). Report (Codex final verdict PASS WITH BLOCKERS; owner acceptance pending): [`../../TEKA_EDU_PHASE2B_FAMILY_AND_SUPERADMIN_REPORT.md`](../../TEKA_EDU_PHASE2B_FAMILY_AND_SUPERADMIN_REPORT.md).

### Open the Phase 2B prototypes

```sh
python3 tools/design2b/serve.py --port 8766 --expires-in 7200   # serves prototypes/ only, stops itself
```

| What | URL |
|---|---|
| Review hub (scenario selector, 18 views, states) | http://127.0.0.1:8766/phase2b/index.html |
| Family / public | http://127.0.0.1:8766/phase2b/famille/index.html#/ |
| Superadmin (`/admin`) | http://127.0.0.1:8766/phase2b/admin/index.html#/ |
| Pedagogical administration (`/pedagogie`) | http://127.0.0.1:8766/phase2b/pedagogie/index.html#/ |
| Historical Phase 2 (unchanged) | http://127.0.0.1:8766/phase2/index.html |

Prototype rules: every view carries the « Prototype · données fictives · aucune authentification, aucun e-mail ni serveur réels » strip. All accounts, e-mails, verifications and server answers are simulations driven by the reference model `prototypes/phase2b/shared/model.js`. One `sessionStorage` key (`teka-proto-phase2b:v1`) holds fictional state; nothing else is stored, no network call is made, and no service worker is registered. The scenario selector exists only in the review hub: product pages (including the invitation states) carry at most a link back to it, never an actor or scenario switch (Codex INVITE-01 addendum; check `flow.invitation_no_inline_actor_switch`).

### Phase 2B evidence (Claude self-checks and copied Codex evidence)

| Folder / file | Content |
|---|---|
| `evidence/phase2b/self/qa-results.json` | `node tools/design2b/qa.mjs`: 57 checks on the frozen final candidate; matrix 18 views × 360×800, 390×844, 768×1024, 1440×900 (viewport-only, DPR 1, metadata per image) + flow checks |
| `evidence/phase2b/self/screens/`, `screens-full/`, `states/` | Viewport captures, separate full-page frames (390), state captures |
| `evidence/phase2b/self/model-check.json` | `node tools/design2b/model_check.mjs`: 75 reference-model consistency checks (not backend tests), incl. the joint aggregate release gate, Codex's counterexamples, the semantic activity-slot rule and the household lifecycle |
| `evidence/phase2b/codex/` | **Codex** evidence copied byte-exact with attribution unchanged ([README](evidence/phase2b/codex/README.md), [MANIFEST.json](evidence/phase2b/codex/MANIFEST.json)): findings ledger, review draft, independent case receipts (model, invitation, release, observation, activity slot), CSV comparison and rendered preview, source and package-compatibility receipts, review scripts, 81 viewport-only screenshots with Codex's image manifest |
| `evidence/phase2b/self/downloads/` | The aggregate CSV actually downloaded by Claude's Playwright self-QA (GS, October cohort, 8 weeks, release `rel-2026-S43-v1`); fictional data. Not a Codex download |
| `evidence/phase2b/RESEARCH_SOURCES.md` | Primary source URLs reviewed by Codex (NIST SP 800-63B-4, Better Auth, Next.js, Node.js, PostgreSQL, Apple/Google install help, DRC texts) copied into the repository |
| `evidence/phase2b/self/phase2-regression/` | `node tools/design2b/phase2_regression.mjs`: the Phase 2 runner's 90 checks re-run against the unchanged `/phase2/` build (old evidence in `evidence/self/` untouched) |

---

# Phase 2 product design (historical package)

> **Delivered status, kept as written:** "Phase 2 design package complete. Overall verdict PASS; owner review pending." Claude self-QA 90/90 automated checks and 49/49 token contrast pairs; Codex's independent review PASS on 20 documented review categories ([evidence](evidence/codex/README.md)). The owner has since reviewed it (see the status above).

## Open the prototypes locally

The server is local only and serves `prototypes/phase2/` (never the repository root; dot-paths and directory listings are refused):

```sh
python3 tools/design/serve.py --port 8765        # http://127.0.0.1:8765/
```

| What | URL |
|---|---|
| Review hub (both directions, 11 screens, QA states, reset) | http://127.0.0.1:8765/index.html |
| Direction A (recommended, proposed) | http://127.0.0.1:8765/a/index.html#/aujourdhui |
| Direction B (comparison) | http://127.0.0.1:8765/b/index.html#/ |

Run it from the repository root. This local HTTP server is the tested way to open the prototypes. No **external** network, CDN or web font is needed (everything is in `prototypes/phase2/`). Opening the files directly from disk (`file://`) was not tested and is not claimed to work. The server has no time limit of its own; stop it with Ctrl-C.

## Documents

| File | Contents |
|---|---|
| [PRODUCT_VISION.md](PRODUCT_VISION.md) | Promise, ranked principles, users, scope |
| [INFORMATION_ARCHITECTURE.md](INFORMATION_ARCHITECTURE.md) | Navigation model, route hierarchy, page relationships, labels |
| [USER_JOURNEYS.md](USER_JOURNEYS.md) | J1–J8 click-through journeys and seed data |
| [DESIGN_DIRECTIONS.md](DESIGN_DIRECTIONS.md) | A vs B, criteria, recommendation, trade-offs |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | Tokens with measured contrast, type, spacing, breakpoints, components, states, A4 spec |
| [PAGE_SPECIFICATIONS.md](PAGE_SPECIFICATIONS.md) | The 11 required screens |
| [ACCESSIBILITY_REQUIREMENTS.md](ACCESSIBILITY_REQUIREMENTS.md) | WCAG 2.2 AA mapping (primary W3C sources), self-check results, gaps |
| [RESPONSIVE_DESIGN.md](RESPONSIVE_DESIGN.md) | Rules, breakpoints, reflow/zoom results |
| [ILLUSTRATION_GUIDELINES.md](ILLUSTRATION_GUIDELINES.md) | Art direction, usage, **asset provenance**, audio status |
| [DESIGN_TO_IMPLEMENTATION_HANDOFF.md](DESIGN_TO_IMPLEMENTATION_HANDOFF.md) | Data contracts, safe mock data, Phase 3 boundary, open decisions |
| Report | [`../../TEKA_EDU_PHASE2_PRODUCT_DESIGN_REPORT.md`](../../TEKA_EDU_PHASE2_PRODUCT_DESIGN_REPORT.md) (final, for owner review) |
| Codex review evidence | [`evidence/codex/README.md`](evidence/codex/README.md): 20 review categories, initial and final captures, check files |

## Prototype layout

```
prototypes/phase2/
  index.html                 review hub
  a/  index.html tokens.css app.css app.js      Direction A (11 screens)
  b/  index.html tokens.css app.css app.js      Direction B (3 screens)
  shared/icons.js            SVG interface icons (UI primitives only)
  shared/data/calendar.js    generated: 305 dates, 213 eligible/level, 426 plan rows (read-only projection)
  shared/data/programme.js   generated: 446 objective records (lazy-loaded)
  shared/data/demo.js        5 fictional excerpt templates, DEMO-PS/GS seed history, library, admin simulation
  shared/data/media.js       generated from the Codex illustration receipt
  assets/source/*.png        Codex originals (byte-identical) · assets/web/*.webp derivatives · assets/manifest.json
tools/design/
  build_prototype_data.py    derive data from docs/pedagogy (read-only; --check detects staleness)
  optimize_assets.py         verify hashes, copy originals, make WebP derivatives, write manifest
  check_contrast.py          token contrast (WCAG 1.4.3 / 1.4.11)
  serve.py                   local-only static server
  qa.mjs, lib/audit.mjs, lib/browser.mjs   browser self-QA (bundled Playwright + local Chrome)
```

Two ad-hoc iteration helpers used during design-01/02 (a screenshot helper that used the old expanded-viewport capture method, and an overflow debugger) were moved out of the repository at closure. No evidence depends on them.

State: one `sessionStorage` key, `teka-proto-phase2:v1`. Nothing else is read or written (no localStorage, no network, no API).

## Screen and state inventory

Direction A screens (A01–A11): dashboard, profiles, lesson overview, active lesson, completion/observations, monthly calendar, annual programme, competency progress, resource library, admin monthly approval (simulation), A4 printable. Direction B: B01 dashboard, B02 overview, B03 active lesson. Specs: [PAGE_SPECIFICATIONS.md](PAGE_SPECIFICATIONS.md).

## Evidence index (Claude self-validation)

Re-run (not needed for documentation-only changes): `node tools/design/qa.mjs` with the server running (final design-02 run: Node v22.22.2 from nvm, the Playwright package bundled in the Codex runtime, local Google Chrome; nothing downloaded; PDF read-back uses `pypdf` and Poppler `pdftoppm` if present). Machine-readable results: [`evidence/self/qa-results.json`](evidence/self/qa-results.json): per audited capture the viewport width **and** height, DPR, URL, overflow, control bounds, fixed-bar clipping, sidebar-footer bottom, lesson-footer height, console errors, landmarks, names, contrast and targets; per image its kind (`viewport`, `fullpage`, `pdf-raster-80dpi`) and pixel size; plus `dashboard_fold` and `completion_390` measurements.

**Method (design-02).** The screen matrix uses real fixed viewports, **360×800, 390×844, 768×1024, 1440×900** at DPR 1, and captures the viewport only, so sticky bars, the tab bar and the fold appear as on a phone. The design-01 captures (viewport resized to the full document height) hid fixed-footer occlusion and fold problems and were replaced. Full-page images are separate files with `_full` in the name.

| Folder | Content |
|---|---|
| `evidence/self/screens/` | `A01…A11_{360x800,390x844,768x1024,1440x900}.png`, `B01…B03_…` (56 viewport images) |
| `evidence/self/screens-full/` | `A01…A11_390x844_full.png` (11 full-page companions, one phone width) |
| `evidence/self/states/` | S00 hub (+ full) · S01 active step · S02 observation validation · S03 summary · S04 pause after reload · S05 screen-away · S06 earlier lesson (GS) · S07 catch-up summary · S08 one-session dialog · S09 holiday 25/12, school break 23/12, Saturday holiday 16/01 · S10 GS empty progress · S11 spontaneous validation · S12 context-limited objective · S13 admin correction validation · S14 acceptance record · S15 revision invalidates acceptance · S16 revision comparison · S17/S22 long French at 360 · S18 loading · S19 error · S20/S21 empty · S23 objectives filter · S24 December break (mobile) · S25 GS dashboard · S26 future audio · S27 keyboard focus · S28 320 CSS px reflow and 640 CSS px at DPR 2 (dashboard, lesson, calendar) · S29 short completion 390×844 (+ full) · S30 GS EVAR selector · S31 GS EVAR programme · `F-dashboard-gs_*` GS dashboard at the 4 viewports |
| `evidence/self/print/` | `ps-trois-cubes.pdf`, `gs-petit-jardinier.pdf` (Chrome A4 PDFs, 1 page each, read back with pypdf), `*_pdf-raster-1.png` (the PDFs rasterised by Poppler `pdftoppm` at 80 dpi) and `*_print-media_794x1123_full.png` (print-media screen renders) |

These are Claude's **self**-validation results (90/90 automated checks over 66 audited captures; 99 viewport PNGs, 15 full-page PNGs, 2 PDFs and 2 PDF rasters). The prototype files they describe are byte-identical to the 27 files that Codex reviewed.

## Evidence index (Codex independent review)

[`evidence/codex/README.md`](evidence/codex/README.md) lists Codex's 20 review categories (all PASS) with links to the actual images and measurements:

| Folder | Content |
|---|---|
| `evidence/codex/final/` | Captures of the corrected prototype: A dashboard at 360/390/768/1440, active lesson 360, completion 390, GS earlier-lesson record, profiles, loading, long French, admin correction, B desktop and mobile, GS EVAR programme, both PDF rasters, plus fold/active/EVAR measurement files |
| `evidence/codex/initial/` | Captures and measurements from Codex's review of the design-01 draft (the defects later corrected) |
| `evidence/codex/checks/` | `codex-final-review.json` (the 20 categories), asset, projection, print and evidence-method checks |

The 20 Codex entries are documented review categories, not automated assertions, and are not added to Claude's 90 checks. The owner's acceptance is still pending.
