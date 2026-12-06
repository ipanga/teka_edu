# G9 — Owner authorization package for the controlled V2 pilot

Prepared 2026-12-06 by Claude Code for the owner. **Nothing here is an authorization.** It turns
`docs/v2-phase05c/PHASE-06-PROPOSAL.md` into the decisions the owner must take, one at a time, and records what is
already true and what is still missing. V2 stays disabled in production until the owner signs a stage below.

## 1. What the pilot is

- At most **five invited households**, French Cycle 1 (PS, MS, GS), on the versioned DRC calendar.
- **Household identities are not in this repository.** The owner supplies them separately, outside Git, at the
  activation stage only. No agent creates, invites or contacts a household.
- Read-only first (children play, nothing is written), then writes only after an observation window.
- Content offered: September 2026 corrected editions plus the December 2026 package, **only** after their human gates
  (educator, listening, child tests, rights) are recorded. Neither is approved today.

## 2. Status of the preconditions (2026-12-06)

| Gate | Meaning | Status today | Evidence / where |
| --- | --- | --- | --- |
| Technical candidate | Phase 05-C candidate `eeabb6d`, checkpoint `99ceeb7` | PASS WITH BLOCKERS (B1–B4 resolved); post-closure lock fixes on `codex/v2-phase05c` (`4476507` + follow-up), tests only | `docs/v2-phase05c/READINESS.md` §4, `QA-QC.md` §7 |
| G4 | Rights: voice, model, datasets, illustrations, Oka, font | **OPEN** — six exact questions | `docs/v2-december/RIGHTS-ASSESSMENT.md` |
| G5 | Educator, French listening, supervised child tests, devices | **OPEN** — guide ready, nothing reviewed | `docs/v2-december/REVUE-HUMAINE.md`, review page on 127.0.0.1:4391 |
| G6 | 14 days of monitoring history | **PARTIAL** — ≈7.75 days (series from 2026-11-28); earliest possible 14-day window ≈2026-12-12 if retention allows | `docs/v2-december/GATES.md` §G6 |
| G9 | This package; owner decisions below | **OPEN** | this file |

## 3. Decisions requested, each separately

Each stage needs its own signed line in §5. Approving one never approves the next. Before every stage: emergency
deactivation and rollback to the exact V1 image tested; FootRDC keeps priority; allocations unchanged (Teka
0.75 vCPU / 512 MiB, SportRDC not reduced); no new paid service.

| # | Stage | What the owner authorizes | What stays forbidden |
| --- | --- | --- | --- |
| 1 | Immutable candidate | Build once, sign image and media manifest with the production keys, record digests | Any deployment |
| 2 | Deploy with V2 disabled | Roll the signed candidate out with every V2 flag off; verify V1 unchanged; roll back otherwise | Migrations, activation |
| 3 | Database migration | Verified encrypted backup first, then apply the V2 migrations as their own step | Activation, publication |
| 4 | Signed publication | Publish the approved calendar version, approved lessons and media (still hidden from families) | Family access |
| 5 | Read-only pilot | Enable V2 for the ≤5 invited households named in the owner's separate list, read-only | Writes, more households |
| 6 | Write activation | Allow attempts/progress writes for those households after the observation window | Any wider audience |

## 4. What the owner must provide at each stage (not before)

- Stage 1: the signing-key ceremony (the owner or a delegate the owner names; agents never touch keys).
- Stage 2–3: a maintenance window that avoids FootRDC match peaks; confirmation that the backup was restored once.
- Stage 4: the list of content editions accepted under G5 and the G4 decision.
- Stage 5: the household list (outside Git), consent from each family, the support contact.
- Stage 6: the observation-window result and the go/no-go.

## 5. Approval record (blank — only the owner fills it)

| Stage | Decision (approve / refuse / defer) | Owner | Date | Candidate or manifest digest | Conditions |
| --- | --- | --- | --- | --- | --- |
| 1 Immutable candidate | | | | | |
| 2 Deploy V2 disabled | | | | | |
| 3 Migration | | | | | |
| 4 Signed publication | | | | | |
| 5 Read-only pilot (≤5) | | | | | |
| 6 Write activation | | | | | |

## 6. Recommendation

**HOLD** at stage 0 until G4 and G5 carry signed human records and the owner accepts or extends G6. Engineering
work needed before stage 1 is limited to re-running the release self-tests on the final checkpoint.
