# Phase 07-B.1: QA/QC and technical verdict (2026-12-08)

**Verdict (Claude Code technical verdict, not human acceptance): PASS WITH BLOCKERS — stopped at the owner
acceptance gate.** The blockers are the open human and owner gates: G4, G5a–g, G6, G9, G10, G11, the owner decisions
in [`README.md`](README.md), and every production step (0028, B1 install, release identity), none of which an agent
may close.

Final application code: **ab071d0** (branch `claude/v2-phase07b1-consolidation`); later commits are documentation.
Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/` (`final/` for this page).

## Final regression on ab071d0 (chain `final/chain-final2.sh`, receipt `final/chain-ab071d0.progress`)

| Check | Result | Evidence |
|---|---|---|
| Typecheck, lint (`src tests scripts`) | exit 0, exit 0 | `final/checks-ab071d0.log` |
| Unit | exit 0, **1713/1713** | `final/unit-ab071d0.log` |
| Integration (full) | exit 0, **925 passed, 0 failed, 28 skipped** | `final/integration-ab071d0/` |
| The 28 skipped tests | run in their own environments by the QA stream: production-purpose lab cluster **21/21**, media-history store **7/7** (on the QA branch, before merge; not rerun on ab071d0) | `qa/integration-production-purpose-lab/`, `qa/integration-media-history/` |
| e2e family regression, Chromium, day 2026-10-14 | exit 0, 14 passed, 1 skipped (no correction that day) | `final/e2e-ab071d0-chromium-2026-10-14/` |
| e2e, Chromium, day 2027-01-20 | exit 0, 14 passed, 1 skipped (precondition absent in the clone: no unfinished run on the superseded v1) | `final/e2e-ab071d0-chromium-2027-01-20/` |
| e2e, WebKit, day 2027-01-20 | exit 0, 14 passed, 1 skipped (same) | `final/e2e-ab071d0-webkit-2027-01-20/` |
| All 318 lessons played (Chromium) | **318/318 passed**, 106 dates, 0 not run (317 fresh, 1 resumed and replayed) | `final/318-chromium-ab071d0/` |
| Performance (TD-14) | exit 0 | `final/perf-ab071d0/` |
| Backup tool tests (Python) | 68/68 (on c4fa2ae; tool unchanged since) | `final/backup-py-c4fa2ae.log` |

Also on c4fa2ae (same application code except the child-class memo): WebKit sample 7 days / 21 lessons passed;
native Firefox 3 days passed (exit 0); 318/318 Chromium; integration 925/0/28. On 2fa3163 a full integration run had
1 failure in `account.test.ts` (staff step-up, replayed TOTP accepted once): authentication code untouched in this
phase; 3/3 reruns of the file passed; recorded as TD-19 (flaky under load).

Not covered on the final build: the browser-level corrected-run path (skipped, precondition absent; covered by the
integration tests and by the QA baseline on 07dcf15 and 07-B); Firefox beyond the native probe (TD-9).

### WebKit page errors (diagnosed)
WebKit raises a page error for every Next.js RSC prefetch that a navigation cancels (« Fetch API cannot load
…?_rsc=… due to access control checks »). Reproduced with full messages; Chromium does not report them; no user-visible
effect. The suite sets aside exactly that same-origin `_rsc` pattern (counted as annotations: up to 250 in one test);
every other page error still fails.

## TD-14: database statements per page (pilot-gate statements in brackets)

| Page | 07dcf15 | ab071d0 |
|---|---|---|
| V2 on · /app/pilote | 26 (8) | 22 (4) |
| V2 on · calendrier | 41 (12) | 35 (5) |
| V2 on · progression | 41 (12) | 38 (5) |
| V2 on · bibliothèque | 35 (8) | 33 (5) |
| V2 on · /app/enfants, /app | 30 (12) | 24 (5) |
| V2 off · /app | 17 | 19 |
| V2 off · /app/aujourdhui | 30 | 32 |
| V2 off · /app/calendrier | 34 | 36 |
| V2 off · /app/enfants/<id>/progression | 43 | 45 |

V2-off pages cost 0–2 more statements than before (the canonical-class check of TD-1, read once per request since
ab071d0; c4fa2ae had up to +8). Latency at 50 concurrent users, p95 of the slowest page: V2 on ≈ 650–700 ms, V2 off ≈
320–350 ms on this laptop with other jobs running: indicative only. The 150 non-200 responses at 50 users are all
`/app` → 307 (the intended redirect for V2 families).

## Defects found and fixed during consolidation

| Defect | Fix | Test |
|---|---|---|
| « J'ai fini » moved 2 px under a resting pointer: 5/318 lessons could not finish | 4481829 | CSS unit checks; 318/318 |
| Progression domain bars always full (CSP blocked an inline style; since 07-B) | c4fa2ae | unit check; 0 CSP violations in Brave |
| Oka sidebar band and line across phone pages (07-B.1 identity regression) | bfa2019 | CSS unit test (fails before) |
| Closed run on a slot with no visible edition never ended (review MINOR-1) | 0028 review fix | integration (fails before) |
| Duplicate React key in « Classes précédentes » (review MINOR-2) | same | — |
| Media: alt text depended on lowest digest; disputed refs silent (review A-1/A-2) | 3ef113c | unit (fail before) |
| Backup fixes broke off-site restore, future stamp, read-only readers (review B-1..3) | fab2cc1 | 5 tests (fail before) |
| Canonical class read up to 7 times per V1 page | ab071d0 | unit statement count |

## Reviews (fresh-context AI reviews; an AI review is not human approval)

- 0028 + enrollment/admin: no BLOCKER/MAJOR; 2 MINOR fixed, 4 NOTE recorded ([`enrollment/REVIEW-0028.md`](enrollment/REVIEW-0028.md)).
- Media TD-2/TD-4: no BLOCKER; 2 MINOR fixed, 4 NOTE handled (A-3 documented, A-4/A-5 fixed, A-6 noted).
- Backup tool, third review: no blocker ([`ops/REVIEW-3-BACKUP.md`](ops/REVIEW-3-BACKUP.md)); verification of its
  fixes: every probe fixed (M-1 plaintext dump in every path), 1 MAJOR + 2 MINOR regressions found and fixed.
- Not reviewed by a fresh context: the QA stream's application changes (4481829 CSS, acc35c4 gate memo), the
  identity/admin code beyond the 0028 review scope, and the coordinator's last fixes (bfa2019, c4fa2ae, ab071d0):
  self-review with tests only.

## Owner preview state

http://localhost:4500 (build ab071d0, `TEKA_V2_SITE_IDENTITY=oka`), day 2026-10-14, database
`teka_test_p07a_owner` with migration 0028 (backup before: `preview-db-backup/teka_test_p07a_owner-before-0028-20261208T140730Z.dump`,
sha256 `2a48250b…`); listening page http://127.0.0.1:4397/ (07-B.1). Previous builds kept:
`teka_edu-owner-preview/app.prev` (07-B build 8) and `app.prev-07b1-*`.

## Human gates (open; never closed by an agent)

G4 media rights, G5a–g educator / French listening / child-device tests, G6, G9, G10, G11, owner acceptance.
