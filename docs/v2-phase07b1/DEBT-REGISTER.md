# Phase 07-B.1: technical debt register, updated (2026-12-08)

Supersedes the table in `docs/v2-phase07b/ARCHITECTURE-AND-DEBT.md` §2 for status. Everything local; nothing deployed,
pushed, migrated in production or activated. "Resolved locally" means code + tests on
`claude/v2-phase07b1-consolidation`; production use still needs the owner's authorization.

| Id | Debt (07-B) | 07-B.1 status | Evidence |
|---|---|---|---|
| TD-1 | MS child stored as V1 placeholder `PS`; V1 screens could show PS | **Resolved locally.** One canonical class (`src/server/services/child-class.ts`) on every family screen incl. the invitation form (« Bisi · Moyenne Section »); V1 guard: V1 serves no lessons to a child whose V2 class differs (no wrong class). The V1 API payload still carries the V1 level (screens only). | `enrollment/README.md`, unit + integration tests |
| TD-2 | Draft check used the first listed manifest only | **Resolved locally.** Resolution independent of listing order (all 120/40 permutations identical); manifests resolving a lesson must agree on every entry (review A-1). | `media/README.md`, `tests/unit/v2-pilot-media-order.test.ts` |
| TD-3 | Closed edition offered « Reprendre » once | **Resolved locally** with migration **0028** (`edition_resumable`, prepared; applied only to local fixture DBs incl. the owner preview). A closed run on a slot with no visible edition is still offered so the guard ends it (review MINOR-1). | `enrollment/README.md`, `enrollment/REVIEW-0028.md` |
| TD-4 | 16-manifest limit | **Resolved locally.** Store ceiling 512, per-request candidates 16, signed approval up to 64 KiB; measured: 512 manifests ≈ 3.3 s first load / 8 ms per request / 280 MiB (preview store); production path ≈ 0.4 ms per lesson, ≤ 64 parsed manifests. Later: one store per school year before 512. | `media/README.md` §benchmark |
| TD-5 | Lesson audio delivered as WAV | **Evaluation only** (provisional: Opus ~32 kbps, MP3 64k fallback). Recommendation waits for the blind listening test; lossless masters kept, never overwritten. | `audio/FORMAT-EVALUATION.md` |
| TD-6 | History hidden after a class change | **Resolved locally.** Read-only « Classes précédentes » on Progression; no learning record deleted (fixture-only policy in 0028; canonical 0026 unchanged). | `enrollment/README.md`, e2e with `TEKA_QA_EXPECT_CLASS_HISTORY=1` |
| TD-7 | `/bienvenue` uses V1 navigation | Open (low). | — |
| TD-8 | Sound registry rows stale (Q-5, ms0107-2) | Open (low). | — |
| TD-9 | Bundled Playwright Firefox does not launch here | Open; native Firefox probe used (3 days). | `qa/README.md` |
| TD-10 | Restored DB under another name reads seal `closed` | Open (documented, fails safe). | — |
| TD-11 | e2e pinned to one day | **Resolved locally** for the new family suite (day is a parameter; runs on 2026-10-14 and 2027-01-20). | `qa/README.md` |
| TD-12 | Packages carry only used media | Note (by design). | — |
| TD-13 | Calendar/Progression did not catch a refusal | **Resolved** (`refusalAsNull`, 401 still propagates). | `enrollment/README.md` |
| TD-14 | Gate queries on every family page | **Reduced**: gate + entry decision read once per request transaction (up to 8 statements fewer per page). Measured before/after in `QA-QC.md` (V2 pages −4 to −6 statements; V1 pages +0 to +2 for the canonical class, read once per request since ab071d0). V1 release-mode household cost computed, not measured (would need weakening a gate). | `qa/README.md`, `perf-*` evidence |
| TD-15 | e2e lacked calendar/progress, redirects, isolation, caregiver, class change | **Resolved locally**: `tests/e2e-pilot/family-regression.spec.ts` (login/registration, V1→V2, 3 grades, dates, calendar/progress, caregiver real invitation, isolation, class change/history, interrupted and corrected lessons, V2-off). | `qa/README.md` |
| TD-16 (new) | « J'ai fini » moved 2 px under a resting pointer and was not clickable (5/318 lessons failed in the playback ledger) | **Fixed** (4481829) with CSS unit checks; playback 318/318 after the fix. | `qa/README.md` |
| TD-17 (new) | Progression domain bars always full: inline `style` width blocked by CSP (pre-existing since 07-B) | **Fixed** (c4fa2ae), width as SVG attribute; 0 CSP violations on the family pages. | this phase, Brave pass |
| TD-18 (new) | Oka sidebar tint painted a 236 px band on phones (07-B.1 identity regression) | **Fixed** (bfa2019) with a CSS regression test. | this phase, Brave pass |
| TD-19 (new) | Integration test `account.test.ts` step-up TOTP replay flaked once under machine load (auth untouched this phase) | Open (low): passed 3/3 on rerun; make the slot clock deterministic. | `final/integration-2fa3163*` |
| TD-20 (new) | 54 September registry files are referenced by no manifest | Open: not investigated. | `audio/RECONCILIATION.md` |
| TD-21 (new) | The 3 baseline lessons of 2026-09-03 (v2 in the preview) have no source in Git; canonical replay reproduces v1 | Owner decision (commit v2 sources or accept v1 history). | `ops/README.md` |
| B1 backup | Third review: no blocker; all findings + 3 regressions of the fixes resolved with tests (fail-before) | Production install, first production backup and restore drill **not done** (owner authorization). Off-site copy job not written. Linux/systemd untested. | `ops/REVIEW-3-BACKUP.md`, `ops/README.md` §8 |
