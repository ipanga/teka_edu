# Phase 3A evidence (curated)

Two kinds of evidence live here; their authorship is kept separate.

| Folder | Author | Content |
|---|---|---|
| [`codex/`](codex/README.md) | **Codex** (byte-exact copies; mapping file by Claude) | Codex's independent final review of the frozen build: verdict receipt, 32/32 real-HTTP checks, account states, source probes, runtime inventory, cache probe, preservation, pedagogy check, Codex's own execution of the Claude-authored suites, and Codex's **27 actual browser screenshots** with Codex's manifest |
| `results/`, `screens/` | Claude Code self-checks | Claude's own test runs and a small set of self-check screenshots not covered by Codex's captures |
| `dependencies/` | Codex research + Claude re-check | Dependency selection evidence |

Per-file hashes: Claude self-check files and dependencies in [`MANIFEST.json`](MANIFEST.json); Codex copies in [`codex/COPY_MANIFEST.json`](codex/COPY_MANIFEST.json) (original scratch path, repository path, SHA-256, and a cross-check of every screenshot against Codex's own manifest); the four closure-07b supplements (remote CI review, GitHub run metadata, staged-index review, copy review) in the separate [`codex/SUPPLEMENTAL_COPY_MANIFEST.json`](codex/SUPPLEMENTAL_COPY_MANIFEST.json). Neither set is a WCAG certification.

Codex's final local verdict: **PASS WITH BLOCKERS for pre-production requirements** (`codex/final/codex-local-review.json`); not owner acceptance. Frozen application source digest `93a3d98a…` and image `sha256:bd4cb2dd…` (full values in [`codex/README.md`](codex/README.md)). The implementation was committed as `1fea46df25eadb0d4c9ba2043a0ca656cb067cda` and its first remote CI run, [40258019495](https://github.com/ipanga/teka_edu/actions/runs/40258019495), succeeded; Codex reviewed it as PASS (`codex/final/codex-remote-ci-review.json`).

## results/ (Claude runs, correction-03)
Claude's own runs of its suites on the correction-03 source. The same suites were later **executed independently by Codex** on the frozen source with the same counts and no skips or flakes (`codex/test-runs/`, `codex/final/codex-independent-suite.json`).

| File | Content |
|---|---|
| `vitest-unit.json` | 115/115 unit tests (password policy incl. repetition/context cases, local destination guards incl. pg effective-destination checks, bounded body reader, tokens 1:1, contracts, policy, origin guard, allowlist). Was 61/61 at foundation-02 |
| `vitest-integration.json` | 93/93 integration tests on real PostgreSQL 17.11 (auth flows incl. controlled-clock expiry, multi-link and concurrent verification, account-state sign-in refusal, session-creation failure, schema conformance, migrations and role permissions, household transactions/concurrency/isolation, stale staff actor, staff provisioning). Was 78/78 |
| `e2e-results.json` | 26/26 Playwright tests (real HTTP, Mailpit inbox, two-adult IDOR, staff areas, native endpoints, cookies/storage, visual/a11y, success-state focus on mobile, sign-out 500/429 handling with labelled mocks then real sign-out). `config.webServer.env` values are redacted by `scripts/e2e/run.ts`. Was 22/22. quality-04 re-ran only the journey spec (4/4); this file was not regenerated then |
| `visual-a11y-results.json` | Per page × viewport (11 pages/states × 4 viewports): overflow, structure counts, axe violations (all empty) |
| `npm-audit-all.json`, `npm-audit-prod.json` | 0 critical, 0 high, 4 moderate in **both** the full and the `--omit=dev` graphs (one drizzle-kit → esbuild tooling chain; esbuild and drizzle-kit are absent from the runtime image, see `../DEPENDENCIES.md` §4). No OS image scan was run |

## screens/ (Claude self-checks, reduced)
Captured by `tests/e2e/visual-a11y.spec.ts` against the real production Next server, a disposable PostgreSQL database and Mailpit (Chromium 1.64.1 headless, DPR 1, reduced motion, container fonts with `system-ui` mapped to Roboto, fictional `@exemple.test` accounts). Every captured page passed 0 axe-core violations (wcag2a/aa, 21a/aa, 22aa), 0 horizontal overflow, one `h1` and one `main`, `lang="fr"`, 0 unnamed controls, 0 targets under 24 px (`results/visual-a11y-results.json`).

In package-05 this folder was reduced to the six states that Codex's screenshots do not show: `onboarding_390x844`, `onboarding_1440x900` (household form before submission), `parent-household_1440x900`, `parent-account_390x844`, `forgot-loading_390x844` (loading state), `privacy-draft_390x844` (standalone draft page; Codex captured the modal). The 13 removed captures duplicated Codex's core matrix (landing, login, registration, registration errors, empty parent workspace); 12 are byte-identical in the git-ignored `local/` folder, and the 13th (`parent-children-empty_1440x900`, differing from the later local regeneration) was moved there as `parent-children-empty_1440x900.curated-correction03.png`.

`local/` (git-ignored) holds Claude's full self-check set (11 pages/states × 4 viewports and extra states), regenerated by `npm run test:e2e`.

## dependencies/
| File | Author |
|---|---|
| `codex-dependency-research.json`, `typescript-choices.json` | **Codex** (read-only primary-source and registry research, 2026-10-25T22:43Z), byte-exact copies of `/private/tmp/teka-phase3a-audit/` |
| `claude-dependency-recheck.json` | Claude: registry and Docker Hub re-check immediately before installation (dist-tags, peers, engines, image tags) |
