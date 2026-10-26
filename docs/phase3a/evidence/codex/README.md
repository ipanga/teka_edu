# Phase 3A Codex independent evidence (copied)

Every file in this folder except this README, [`COPY_MANIFEST.json`](COPY_MANIFEST.json) and [`SUPPLEMENTAL_COPY_MANIFEST.json`](SUPPLEMENTAL_COPY_MANIFEST.json) is a **byte-exact copy of a file from Codex's local scratch folder** `/private/tmp/teka-phase3a-audit/`, authored by Codex (one supplemental file, `final/github-run-40258019495.json`, is GitHub Actions run metadata that Codex retrieved and saved; see the supplemental section). Claude Code copied them on 2026-10-26 during the package-05 documentation/staging task (and four supplements in closure-07b) and did not edit them; the originals stay unchanged in the scratch folder. `COPY_MANIFEST.json` is **written by Claude, not by Codex**: it maps each original scratch path to its repository path with the SHA-256 and byte count, and cross-checks every screenshot against the SHA-256 in Codex's own `browser-final/manifest.json`. Paths inside the copied receipts still point at the scratch folder; use `COPY_MANIFEST.json` to find the repository copy.

Scope reviewed by Codex: frozen application source digest `93a3d98aebe53282644a0625462f7423bd75d3d3a0b7d77ef522ddfc958473c4` (rule in `browser-final/build-before.json`: SHA-256 over sorted `path NUL fileSha256 LF` for `src/`, `public/` and the listed runtime build/config files, 96 files) and runtime image `sha256:bd4cb2dd202c930e5e11e08efba2f5b2ed828b44f6d14cfb9e41bdd45ccbeb70`. Codex's local verdict ([`final/codex-local-review.json`](final/codex-local-review.json)): **PASS WITH BLOCKERS for pre-production requirements; local Phase 3A functional criteria verified.** That is not owner acceptance.

Timing note (added by Claude from the receipt timestamps and Claude's source manifests): the live HTTP, account-state, runtime-inventory and cache probes (01:08–01:17Z) ran against the running correction-03 build, before the frozen image was built at 01:24:40Z. Across the 96 files of the frozen digest, the correction-03 source differs from the frozen source in exactly one file, `src/components/forms/ResetPasswordForm.tsx` (quality-04 once-per-mount guard of the reset-link token in the client form). The browser captures (from 01:27Z), the independent suite run (01:33–01:34Z, including the real reset journey E2E), the source probes, the real sign-out 429 probe, preservation and pedagogy checks were all taken on the frozen source/image.

Not copied on purpose: `browser-initial/` (pre-correction captures; Codex excluded three mis-sized ones), the private fictional credential files and local `.env`-style probe files, `*.events.jsonl` and other raw CLI transcripts, Codex's raw verification logs, probe scripts, and the regenerated pedagogy outputs in `codex-pedagogy-final/` (equal to the accepted files).

## final/ — Codex final review of the corrected, frozen build

| File | What Codex established |
|---|---|
| `codex-local-review.json` | Overall status `APPROVED_FOR_DOCUMENTATION_CURATING_AND_STAGING`; all 8 interim findings closed; deferred boundaries; next steps at that time (staged review, commit/push, remote CI — since completed, see the supplemental section below) |
| `codex-browser-final-review.json` | Actual browser review (local desktop Chromium at the four viewport sizes): 16 core + 11 state captures, exact dimensions, no horizontal overflow, 15 manual passes; explicit `not_claimed` list |
| `codex-independent-suite.json` | Codex's own execution of the Claude-authored suites on the frozen source: typecheck, lint, unit 115/115, integration 93/93 (real PostgreSQL), build, E2E 26/26 (0 skipped, 0 flaky), `npm ls --all` no problems, `npm audit` full and `--omit=dev` each 0 critical / 0 high / 4 moderate |
| `codex-live-flows-corrected.json` | 32/32 real-HTTP + Mailpit + real PostgreSQL checks with fictional accounts (two-household isolation, parallel creation, same-key replay, changed-body conflict, staff-area denials, reset with all old sessions revoked, single-use reset token, logout) |
| `codex-account-state-corrected.json` | Suspended and deletion-requested adults: sign-in 403, no session cookie, session row count unchanged |
| `codex-core-corrections-final.json` | 19/19 no-network source probes (local DB URL guards for runtime and admin URLs, password repetition rules, 16 KiB streaming body cap cancels early with 413) |
| `codex-runtime-inventory-corrected.json` | Runtime role restricted (no superuser/createdb/createrole/bypassrls, owns no tables, cannot grant staff or rewrite audit), rate-limit id default present, no root `.env` in the app container, no tooling paths in the runtime modules. Taken at 01:08Z, i.e. on the app image running before the quality-04 rebuild (frozen image built 01:24:40Z); the database role facts do not depend on the image |
| `codex-signout-rate-real.json` | Real unauthenticated sign-out requests until a real 429 with `Retry-After: 60` (used for the real 429 logout screenshot) |
| `codex-private-cache-and-prefetch.json` | Private HTML and RSC payload `no-store`; nonce CSP without `unsafe-inline` on HTML; after logout, the prefetch replay (after following Next's 307 `_rsc` canonicalisation) returned no tested household name and stayed `no-store`. Its `redirect_signal` is `false`: this probe does **not** prove a redirect (the unauthenticated prefetch can be a partial shell). The redirect to `connexion-requise` after logout was observed separately with the normal browser Back button |
| `codex-private-cache-before-canonical-follow.json` | The same probe before following the 307 canonicalisation (kept for history) |
| `codex-preservation-final.json` | Accepted Git baseline: 271 files, 263 unchanged, 8 expected living/tooling changes, 0 unexpected; original 670-file snapshot: 660 unchanged, 10 expected; both local archive hashes match |
| `codex-pedagogy-final-receipt.json`, `codex-pedagogy-final.log` | `pedagogy.py check --require-sources` with all three cached PDFs: 19/19, 57/57, 35/35, PASS |
| `codex-interim-findings.json` | The 8 interim findings on the pre-correction build (all closed in the final review) |

## Supplemental evidence after the implementation commit (closure-07b)

Four further byte-exact copies were added to `final/` by Claude in the closure-07b documentation task (2026-10-26T02:20Z). They are listed with SHA-256 and byte counts in the separate Claude-authored [`SUPPLEMENTAL_COPY_MANIFEST.json`](SUPPLEMENTAL_COPY_MANIFEST.json); the package-05 `COPY_MANIFEST.json` is unchanged and does **not** cover them.

| File | Author | What it records |
|---|---|---|
| `final/codex-implementation-index-review.json` | Codex | Staged-index review before the implementation commit: `APPROVED_FOR_COMMIT_AND_NORMAL_BRANCH_PUSH`, index digest `fc78ac5e2f56fc72785af23557bd60bc0f504aafe6a5ac967222957d274135b7`, 225 changed paths, 0 secret findings (variable names only, no values) |
| `final/codex-packaging-copy-review.json` | Codex | The 63 package-05 copies compared with their originals: 0 mismatches, all 27 screenshots included |
| `final/github-run-40258019495.json` | GitHub Actions metadata, saved by Codex (authenticated `gh`) | Run [40258019495](https://github.com/ipanga/teka_edu/actions/runs/40258019495), job 121363978771 `quality`, head `1fea46df25eadb0d4c9ba2043a0ca656cb067cda`, 02:13:21Z–02:16:07Z, conclusion `success`, every step `success` |
| `final/codex-remote-ci-review.json` | Codex | Codex's review of that run from the job metadata and the completed logs: **PASS**; unit 115, integration 93, remote E2E 14 (journey, security, feedback-states; `visual-a11y.spec.ts` not run in CI), migrations clean + idempotent, typecheck, lint, build, audit gate; 4 moderate advisories; pedagogy check with the pinned-PDF hash check SKIPPED; remote refs; limits |

The full GitHub Actions log was read by Codex (and by Claude for the counts) but stays scratch-only and is not committed.

## test-runs/ — Codex executions of Claude-authored suites

Reporter output of the runs summarised in `final/codex-independent-suite.json`: `codex-unit-results.json` (115/115), `codex-integration-results.json` (93/93), `codex-e2e-results.json` (26/26; the web-server environment block is redacted by `scripts/e2e/run.ts`), `codex-audit-all.json` and `codex-audit-production.json` (4 moderate, 0 high, 0 critical each). The tests were written by Claude; these runs were executed by Codex.

## interim/ — Codex review of earlier states (history)

Baseline approval and staged secret review before commit `3382cca`; review questions; clean install; GitHub action SHA pins; WebP media reuse; migration hashes; runtime boundaries (taken before migration 0002 was applied); unauthenticated HTTP boundaries; the initial account-state reproduction; live-flow runs before the corrections (with Codex's own assessment); the initial browser journey on the pre-correction build. These describe superseded builds and are kept for the correction history only.

## browser-final/ — Codex's actual screenshots of the frozen build

27 JPEG captures by Codex against `http://localhost:3000` (production Next server in the Docker image above, real PostgreSQL and Mailpit, fictional accounts), plus Codex's `manifest.json` (per capture: URL, time, pixel size, focus/scroll metrics, SHA-256), `build-before.json` (per-file source hashes and container hardening before capture) and `build-after-and-capture-verification.json` (source and image unchanged after capture; hash, dimension and overflow checks for the 26 captures that existed at 01:43:00Z). The 27th capture, `logout-success-390x844.jpg`, was taken at 01:43:35Z; its hash is in Codex's manifest, Codex's final browser review (01:50Z) counts all 27 with dimensions checked and no overflow, and Claude's copy matches the manifest hash.

**Mandatory core matrix (16):** `public-*`, `login-*`, `registration-*`, `parent-*` at 360×800, 390×844, 768×1024 and 1440×900.

**States, focus, denial and logout (11, all 390×844):**

| Capture | State |
|---|---|
| `keyboard-skip-link` | First Tab shows the skip link |
| `registration-errors` | Focused error summary (`reg-sum`) with linked field errors |
| `privacy-dialog` | Draft privacy modal, focus on its title |
| `registration-success-focus` | Committed confirmation, focus on H1, scrollY 0 |
| `verification-confirmed` | Token-free confirmation after the real Mailpit link; no automatic login |
| `household-success-focus` | Household created, focus on H2 |
| `reset-request-focus` | Generic reset-request confirmation, focus on the confirmation DIV |
| `parent-denied-admin` | Ordinary parent denied `/admin` |
| `reset-invalid` | Safe invalid-reset page, focus on H1 |
| `logout-real-429` | Real 429 on sign-out: truthful French error, user stays on the account page; Codex reloaded and was still signed in |
| `logout-success` | After the retry window, normal UI logout succeeded |

Not claimed by Codex (and not by this package): real mobile devices, Safari/Firefox, assistive-technology or native-zoom testing; a manual browser password change (the actual reset was verified over real HTTP + Mailpit and by Codex's execution of the real E2E suite); MFA, RLS, child features, PWA/offline or production readiness.
