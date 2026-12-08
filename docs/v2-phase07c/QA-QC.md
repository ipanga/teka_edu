# Phase 07-C: QA/QC record (2026-12-08)

Branch `claude/v2-phase07c-final` (local, not pushed). **Tested application revision: 20be153.** Later commits
(c95853e and the docs) change no file under `src/` (`git diff 20be153 HEAD -- src` is empty): only the off-site
backup tool, the package builder, tests and docs, which were re-checked on the final revision (below).
Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/`. Self-review is never called
independent; the fresh reviews are AI reviews (`REVIEW-07B1-FIXES.md`, `REVIEW-07C-STREAMS.md`), not human approval.

## Executed on 20be153 (final chain, `final/chain-20be153.progress`, all exit 0)
| Check | Result | Evidence |
|---|---|---|
| Typecheck, ESLint (`src tests scripts`, 0 warnings) | exit 0 | `final/checks-20be153.log` |
| Unit | **1758/1758** | `final/unit-20be153.log` |
| Integration (full, disposable DBs) | **955 passed, 0 failed, 28 skipped** | `final/integration-20be153/` |
| The 28 skipped, in their own environments | production-purpose lab cluster **21/21**; media-history store **6/6 + 1 skipped** (the evidence-file writer; **7/7** with the evidence file on the fix branch, same test code: `final/review-fixes/media-history-3/`) | `final/lab-purpose-20be153/`, `final/media-history-20be153/` |
| e2e family suite (Playwright) | Chromium 2026-10-14 **14 passed**, Chromium 2027-01-20 **14 passed**, WebKit 2027-01-20 **14 passed**; 1 legitimate skip each | `final/e2e-20be153-*` |
| WebKit filter (n1) | Everything set aside is a cancelled same-origin Next RSC prefetch (« …?_rsc=… due to access control checks »); Chromium: 0 | `final/e2e-20be153-webkit-2027-01-20/summary.txt` |
| All 318 lessons played (Chromium) | **318/318**, 106 dates, 942 activities, 0 failed | `final/318-chromium-20be153/summary.json` |
| WebKit lesson sample (7 dates) | **21/21** | `final/318-webkit-20be153/summary-webkit.json` |
| Native Firefox (3 dates) | **3/3** | `final/firefox-native-20be153/` |
| Statements per page (TD-14, day 2026-10-14) | V2 on: /app/pilote 22 (07-B.1: 26), child 23 (23), calendrier 36 (41), progression 38 (41), bibliothèque 33 (35), /app/enfants 24 (30), /app/compte 18 (18), /app 24 (30); after the fresh-read fix, no page grew | `final/perf-20be153/perf.log` |

## Executed on the final revision for the non-app changes (af6d78d, `final/af6d78d/exit.tsv`)
- Typecheck, ESLint, unit **1759/1759**; media-backup Python suite **109/109** (incl. the torn-ledger fail-before test);
  media-history store **7/7** with the evidence file (`final/af6d78d/media-history/`).
- Package builder rehearsal **14/14 steps as expected** (`content/builder-baseline-v2-m4/`); systemd lab **80/80**
  (`ops/systemd-lab-r7-review3-e1bc175/`); production-shaped 0028 rehearsal with the exact V1 image **105/0, 30/0,
  67/0** (`ops/rehearsal-0028-fed6462-r1/`; 0029/0030 head not yet rehearsed: TD-24).

## Fail-before / pass-after (real defects)
| Defect | Proof |
|---|---|
| Gate memo hid a gate closed during a lock wait → **HTTP 500** | concurrent integration test: before `[500, internal_error]`, after 404 `v2_pilot_unavailable` (bdb76b3) |
| Class memo stale after the V1 child-lock wait | unit test fails before, passes after (bdb76b3) |
| Decision 6: daily view showed an earlier class's session | integration test fails before (`content/fail-before-decision6/`) |
| TD-19 TOTP « replay » flake | deterministic reproduction: the test recomputed a fresh code across a slot boundary; the server refuses every real replay (`security/td19-repro-before/`) |
| Builder: September build without the flag re-emitted edition 1 at @3 | end-to-end test succeeds on the unfixed builder, refused after (00ac980) |
| Off-site: plain byte flip and replaced version undetected; short lock and forged adoption accepted | stand-in tests and lab r6/r7 |
| Off-site: torn ledger line swallowed the next entry | unit test fails before, passes after (c95853e) |

## Browser checks on the owner preview (Brave, phone 390 px and desktop 1440 px)
Superadmin (11 pages + the media review page via its link) and parent pages (Amani, Bisi, Kito: daily, library,
calendar, progression): **50 visits, 0 page errors, 0 overflow**; parent refused on `/admin` (403). Listening page
07-C: 0 errors; phone overflow of « Activités » found and fixed (508 → 390 px). Evidence: `preview-check/`.

## Not executed / not verified
Real devices (iPhone/iPad/Android), real Safari, mobile networks; accessibility tooling on the console; amd64 systemd;
real OVH S3; Better Stack; the app player's recovery from dropped audio downloads; any listening by a human (no agent
listens); production anything. G4, G5a–g, G6, G9, G10, G11 remain open.
