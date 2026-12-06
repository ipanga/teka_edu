# Teka Edu V2 QA/QC acceptance criteria

Phase 00 proposal · 2026-12-02.

## Evidence required at each gate

1. Give the isolated branch/worktree, base SHA, reviewed SHA, changed-file and migration inventory (including rollback compatibility), commands, versions and exit codes. Record known limitations, owner and due phase for each unresolved issue. Report which criteria are inapplicable and the phase where they are tested.
2. Run focused unit tests and applicable PostgreSQL/RLS, application or prototype tests. Run real browser checks against the reviewed commit. Provide screenshots of touched child-facing states and evidence of actual audio playback. Use fictional data and omit authentication secrets, identifiers, personal data, console payloads and live MFA media.
3. Exercise security negatives at the relevant layer, verified content references/rights, and accessibility. Record actual device/browser and input for each check. Include timing and resource observations where applicable. A green count without journey evidence leaves the gate incomplete.
4. *(Reviewer changed 2026-12-06, see below.)* Codex reads the actual diff and evidence independently and reruns representative checks. File each failure with acceptance criterion ID, observed and expected outcomes, safe reproduction, evidence and corrective action. Claude Code resubmits failing slices and impacted regressions. Owner signs decisions reserved to them.

| ID | Acceptance test | Gate |
| --- | --- | --- |
| Q1 | For two fictional children, adult reaches one clear play action after child selection, with optional library. Play through PS/GS at the standalone gate and all three integrated grade variants to feedback, completion and exit using only the application. Confirm fallback on empty plan and independence from guide, downloads, outside media and prep. | 01 fixture, 04 real play, 08 regression |
| Q2 | Mouse, touch, keyboard-only and equivalent single-pointer non-drag flows work. Verify visible focus, traversal and restoration, no traps, status announcements, contrast, high zoom, reduced motion, labeled controls and generous targets (proposed 56 CSS px child primary controls). Test 390, 768 and 1366 CSS px, 200% zoom and a screen reader smoke test. Use [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/) as the target and record manual checks as well as axe results. | 01 onward |
| Q3 | A French clip audibly starts after gesture, replays, stops on pause/exit, and handles unavailable or denied playback. Capture browser media events and verify sound by human listening. Check visual model/transcript and clip review record. | 01 fixture, 03/04 published |
| Q4 | All child and staff routes enforce actor, household/role and child grant on server and in SQL. Negative tests cover other household, revoked membership/session, read-only permissions, archived child, unauthenticated and staff separation. Verify privacy headers, no auth caching, no third-party child requests. | 01 fixture isolation, 02 onward real |
| Q5 | Invalid schema, media, lineage, refs, missing approvals and grade mismatches are refused. Two lessons publish on the same existing renderer with no deploy. Retire and republish while preserving original lesson, media and result resolution. Verify idempotency, refresh/resume, competing requests, draft access and audit trail. | 02 contracts, 03 import/player, 06 CMS |
| Q6 | A reviewer verifies skill source and age band, French and asset clarity. PS, MS and GS each have distinct progressions. The integrated pilot requires equivalent age-appropriate usability, educational and technical evidence on actual hardware for all three grades. Record anonymized task outcomes, launch time, need for help, confusions, enjoyment and voluntary exits. Fix observed blockers and retest with owner. | 01 formative design, 04 required before expansion |
| Q7 | Seed history proves deterministic child/date/policy ranking and rationale, multi-day distinct practice before a repeated-success signal, neutral pause/exit and optional plans. Parent can explain digital evidence scope after reading summary. Verify zero V1 signal leakage. Verify calendar eligibility, public holidays and separate vacation handling, both DRC time zones, plan reassignment without lesson duplication, and history pinned to actual content and schedule versions. | 05 onward |
| Q8 | On a documented browser/network/CPU sample, measure cold/warm launch, JS/media bytes, playback delay and long tasks. Proposed budget under a controlled 10 Mbps, 100 ms RTT profile is p75 ≤2 s from play click to first usable activity and ≤1 MiB transferred through first playable step, including prompt audio. Measure staging under an agreed concurrency ramp up to the 50-user planning scale, record realistic active mix, p95 server latency, 5xx, CPU/RSS/DB connections, restart/OOM and FootRDC comparison if operator authorized. | 01/03 prototype baselines, 08 capacity sign-off |
| Q9 | Prove compatible additive migration, encrypted coherent DB/media restore, verified backup receipt and elapsed RPO/RTO against owner-approved objectives. Simulate disabling V2 and restarting prior runtime, document reconciliation and cutover stop conditions. Test PWA install and private cache exclusions if implemented. | 02 rehearsal, 08 release proof, 09 approval |

**Reviewer change (2026-12-06).** Item 4's independent review is now performed by Claude Code using deterministic
reruns on the exact commit plus, for security, migration, release and phase-verdict changes, a separate
fresh-context reviewer session. Reports name each review session and what it actually verified. Self-review is
never labelled independent or Codex verification ([`docs/DEVELOPMENT_WORKFLOW.md`](docs/DEVELOPMENT_WORKFLOW.md)).
Long suites run detached with a log and exit receipt; unchanged suites are not rerun without cause, and a result is
bound to the commit it ran on.

## Verdicts

- **PASS** — all applicable required evidence is accepted. An owner decision, where required, still stands separately.
- **PASS WITH BLOCKERS** — a bounded portion is accepted and named blockers prevent affected dependent work. State authorization boundaries for any independent work.
- **FAIL** — core criterion failed or evidence is inadequate to accept the phase. Require a corrective handoff and re-review.

Any cross-household exposure, production unauthorized change, material child safety/pedagogy failure, broken core launch/playback or missing rollback proof at the production gate blocks release. Phase 00's current verdict and evidence are in the [audit](TEKA_EDU_V2_PHASE_00_AUDIT.md).

## Monthly package acceptance

Require exact grade/date coverage, educator-approved competency stages and documented digital limits, resolved immutable references, rights and French-fluent audio decisions keyed by digest, art and distractor salience checks, independent play and accessibility across the three grades, device/performance evidence, authorization checks and atomic rollback. The first September package must pass the complete set before expansion. Physical, creative, social and language-production objectives need appropriate evidence outside the app when required. [Monthly production workflow](TEKA_EDU_V2_MONTHLY_CONTENT_PRODUCTION_WORKFLOW.md)
