# Phase 07-D: QA/QC record (2026-12-09)

Branch `claude/v2-phase07d-quality` (local, not pushed). Evidence root:
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/`. Self-review is never called independent; the three
fresh reviews are AI reviews (see `README.md`), not human approval. "Executed" = run in this phase on the named
revision; "reused" = earlier evidence still valid because the covered code did not change.

## Consolidated run on 72be8c5 (all five streams merged) — executed, `final/chain-72be8c5.progress`, all exit 0
| Check | Result | Evidence (`final/`) |
|---|---|---|
| Typecheck, ESLint (`src tests scripts`, 0 warnings), unit | exit 0, exit 0, **1806/1806** | `72be8c5/` |
| Media-backup Python suite | **122/122** | `python-72be8c5.log` |
| Integration (disposable DBs) | **958 passed, 0 failed, 28 skipped** | `integration-72be8c5/` |
| The 28 skipped, in their environments | production-purpose **21/21**; media-history **7/7** (with evidence file) | `lab-purpose-72be8c5/`, `media-history-72be8c5/` |
| Family e2e (family-regression + resume-corrected + sound-recovery) | Chromium 2026-10-14 **19 passed**, Chromium 2027-01-20 **19**, WebKit 2027-01-20 **19**; 1 skip each (old 07-B.1 corrected-lesson test: precondition absent; covered by the new spec, TD-37) | `e2e-72be8c5-*` |
| Sound-recovery spec repeated 3× (flakiness check after the harness change) | **3/3, 3/3, 3/3** | `sound-repeat-72be8c5-*` |
| Accessibility suite (axe-core 4.14 + structure, 37 pages × 390/768/1440) | Chromium **37/37**, WebKit **37/37** | `a11y-72be8c5-*` |
| Statements per page | identical to 07-C on every V2 and V1 page | `perf-72be8c5/` |
| All 318 lessons played (Chromium) | **318/318**, 106 dates, 942 activities | `318-chromium-72be8c5/` |
| WebKit sample (7 dates) / native Firefox (3 dates) | **21/21** / **3/3** | `318-webkit-72be8c5/`, `firefox-native-72be8c5/` |

## Final revision 243202a (adds the /bienvenue V1 guard and a rehearsal-kit expectation) — executed, targeted
tsc 0, ESLint 0, unit **1806/1806**, integration households + v2-pilot-family + superadmin-console **47/47**, build 0,
family e2e Chromium 2026-10-14 **19 passed** (+1 skip; includes the V2-off V1 checks), accessibility Chromium **37/37**
(includes the V1 and V2 onboarding pages). `final/chain-243202a.progress`. A first attempt (a106026) is kept in
`final/superseded/`: its build was labelled `-dirty` because docs were written during the run, so no app started;
not an application failure. Later commits change docs only.

## Stream evidence — executed in the streams
| Area | Result |
|---|---|
| Release rehearsal to 0030, exact V1 image `sha256:f3000c6b…09ec7d` (linux/amd64) | r5 on 049ac19: run **142/0**, smoke **30/0**, operator/B2 **79/0**; secret scan 0 hits; r1/r2 (kit defects), r4 (one expectation outdated by the stricter check) kept as records — `release/rehearsal-0030-*` |
| Builder rehearsals (07-B `rehearsal.sh`, 07-B.1 `release-replay.sh`) | **84/84**, **84/84** — `content/rehearsals/` |
| Builder CLI on the real September data | **21/21** — `content/builder-cli/run-2/` |
| Audio pipeline tests (container) | **96 OK, 10 skipped** (07-B.1/07-C packages not mounted) — `audio/` |
| Listening site check | **18/18** WebKit and Brave — `audio/checks/` |
| Simulated date across screens (gateway copy, 2 switches) | 0 mismatches — `ui/logs/date-check-*` |
| Owner preview (Brave, phone + desktop, after the update) | 52 visits, 0 page errors, 0 overflow; parent refused on `/admin` (403, expected) — `preview-check/` |

## Fail-before / pass-after (real defects)
| Defect | Proof |
|---|---|
| Player sent a judged answer although the instruction sound never played; no retry; no adult text | old build: browser 2 failed / unit 7 failed — `player/fail-before/` |
| All-skipped lesson counted « terminé » | integration fails on the old code — `player/review-fixes/fail-before-major1-integration/` |
| Not-assessed marks lost on reload; retry after a network error did not reload the file | unit fails before — `player/review-fixes/` |
| Production DB tools refused a database at the 0030 head | unit 1/53 failed before — `release/unit/` |
| Schema set not tied to the 0030 journal row | unit 5/59 failed before — `release/unit/` |
| Off-site: reads not bound to the put's version; listing-only junk pulled; adoption without VersionId; concurrent re-put unreported | Python 4F+1E, then 3 failures before — `release/offsite/` |
| Builder accepted stale / partial ledgers; lockout after a changed baseline | 7/7 failed before; before/after probe — `content/checks/`, `content/builder-probe/` |
| Accessibility: hydration error, 25 px selects (WebKit), phone overflow on « Mon compte », non-focusable scroll tables | earlier suite runs failed, final green — `ui/runs/` |

## Reused (not re-executed this phase)
0029/0030 security tests and down scripts beyond the rehearsal; 07-C off-site systemd lab 80/80 (systemd units unchanged;
the off-site tool changes are covered by the Python suite only, **lab not rerun**).

## Not executed / not verified
Real devices (iPhone/iPad/Android), real Safari, mobile networks; screen reader, zoom/reflow; Firefox for the new specs
and the accessibility suite (TD-9); WebKit for the date check; real OVH S3 and amd64 systemd; any human listening (no
agent listens); educator review; production anything. G4, G5a–g, G6, G9, G10, G11 remain open.
