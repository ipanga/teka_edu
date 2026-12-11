# Phase 09-A.1: release timeline as dependencies (no promised dates)

OPS stream, 2026-12-11. These are milestones, not a schedule.
- The only dates here are **hard constraints** written into the tools or into decisions.
- Everything else is « as soon as its predecessors are done ». Durations marked *estimate* were not measured.

## 1. Hard constraints

| Constraint | Value | Source |
|---|---|---|
| R50 capture | not before **2026-12-12T15:40:00Z** (the tool refuses earlier). The window is [END − 14 d, END] | `deploy/ovh/monitoring/teka_r50_capture.py` |
| Grafana retention | probably 14 days (unverified). Export right after the guard, or the earliest data ages out and the record becomes PARTIAL | CAPACITY-DECISION §6.1 |
| Offline approval record | 24 h validity, single use: AUTH-SIGN → AUTH-LOAD → AUTH-DEPLOY happen inside that window, or a new record is signed | `FIRST-RELEASE-PROCEDURE.md` §5 |
| Pre-change snapshot | never between 01:45 and 02:15 UTC | P §6 |
| Migration window | no editorial, owner or curriculum operation and no DB restart between the BEFORE and AFTER captures | P §8 |
| Stage observation | stage 1 ≥ 1 school week; stage 2: 1–2 school weeks; stage 3: 2–3 school weeks, then the owner review | `STAGED-ROLLOUT.md` |
| Pilot window | lessons 2026-09-01 … 09-11. `starts_on` is chosen by the owner after the window; school days follow the canonical DRC calendar | P §13b; PILOT-ACCESS |
| Households | ≤ 5 (database trigger) | 0026 |

## 2. Three tracks

### T: technical readiness (agents, local; no authorization needed)

| # | Milestone | Depends on | Owner of the work |
|---|---|---|---|
| T1 | Risk-based acceptance policy and engine written; acceptance state for the 27 pilot lessons (1–11 Sept, PS/MS/GS) | — | coordinator / AUDIO |
| T2 | Targeted corrections and bounded regenerations for the pilot; corrected editions of the 8 pilot lessons with content defects | T1 | AUDIO / APP |
| T3 | **Final candidate manifest frozen**; acceptance-state file frozen and sha256 recorded | T2 | coordinator |
| T4 | Critical-only human queue built from the frozen manifest | T3 | coordinator |
| T5 | Focused regression and a fresh-context review of the release-critical changes (acceptance, versioning, eligibility, gates, V1, security, backups, rollback) | T3 | REVIEW stream |
| T6 | Final candidate tag + bundle + local regression green | T5 | coordinator |

**Technical readiness = T6.** It is not deployment.

### H: human gates (never closed by an agent)

| # | Gate | Needed before | On the critical path? |
|---|---|---|---|
| H1 | Owner listening of the **critical-only queue** for the pilot lessons | publication of those lessons | Only for the lessons that have queued items. A lesson with open items is **excluded**, so H1 sets how many lessons ship, not whether the release happens |
| H2 | Qualified educator validation of the pilot lessons (G5a) and of their corrected editions | AUTH-PUBLISH | **Yes.** No lesson is published without it |
| H3 | Rights: TTS voice / narration (R27), illustrations and Oka art (R25, R26), real sounds (R28), credits page text (R30) | AUTH-PUBLISH | **Yes** |
| H4 | Owner dispositions: the 16 lessons without authentic sounds (exclude, or replace with an educator-approved alternative); R20 replacements | the frozen lesson list (T3) | Yes for the list's content, not for the release itself |
| H5 | Supervised real-device checks, ready before stage 1. Supervised child sessions completed during stage 1 | stage 1 entry / stage 2 entry | **Yes** |
| H6 | Owner review of R50 and the R51 decision | stage 1 | **Yes** |
| H7 | Owner review after each stage | the next stage | Yes |

### O: operations and deployment (each step needs a specific owner authorization; `AUTHORIZATIONS.md`)

| # | Milestone | Depends on |
|---|---|---|
| O1 | AUTH-ROLE | nothing (**possible now**) |
| O2 | AUTH-RO-1. It establishes whether the nightly includes Teka | O1 |
| O2b | (proposed if O2 says no) AUTH-BACKUP-a: Teka in the nightly | O2 |
| O3 | AUTH-DRILL: the real restore drill | a real Teka archive (O2 or O2b) |
| O4 | AUTH-RO-R50 export → record → `teka_r51_assess.py` → H6 | **≥ 2026-12-12T15:40Z** |
| O5 | Release chain: AUTH-P1 … AUTH-RO-4, AUTH-SMOKE (V2 deployed, **OFF**) | T6, O3, O4/H6, and the P §0 preconditions (see §4) |
| O6 | AUTH-BACKUP-a/c, AUTH-PUBLISH of the eligible lessons, AUTH-RO-5, AUTH-PROGRAMME, AUTH-RO-6 | O5; eligible lessons (H1–H4) |
| O7 | Stage 1: invite, overlay, read-only, on | O6, H5 ready, H6 |
| O8 | Stage 2 (+2 households) | O7 + ≥ 1 school week + H5 sessions + H7 |
| O9 | Stage 3 (+2 households) | O8 + 1–2 school weeks + H7 |
| O10 | Progressive availability of the rest of Sept–Jan under the same policy (AUTH-PUBLISH-n) | a successful pilot (O9 review) |

## 3. Earliest realistic sequence

```
now ── O1 AUTH-ROLE ── O2 AUTH-RO-1 ──(O2b)── O3 AUTH-DRILL ─────────────┐
T1 ── T2 ── T3 freeze ── T4 queue ── T5 review ── T6 candidate ──────────┤
                         └─ H1 critical listening, H2 educator, H3 rights, H4 ─┤
2026-12-12T15:40Z ── O4 R50 export ── R51 proposal ── H6 owner decision ──────┤
                                                                         └── O5 chain (V2 off) ── O6 publish + programme ── O7 stage 1
                                                                              ── ≥1 school week ── O8 stage 2 ── 1–2 weeks ── O9 stage 3 ── 2–3 weeks ── review
```

- **Earliest technical readiness (T6):** bounded by the AUDIO and APP work of T1–T2 and by the review in T5. It does
  not depend on R50.
- **Earliest deployment with V2 off (O5):** not before R50 + R51 (2026-12-12T15:40Z at the very earliest, plus the
  owner's review). Also needs T6 and the drill (O3).
  - *Estimate:* the chain itself is one or two owner sessions. AUTH-SIGN to AUTH-DEPLOY must fit in 24 h.
- **Earliest stage 1 (O7):** after O6. O6 needs at least the first eligible lessons through H2 and H3. **H2 (educator)
  and H3 (rights) are the gates most likely to set the date.** Neither is an agent task.
- **Earliest end of the pilot:** stage 1 start + about 4–6 school weeks (1 + 1–2 + 2–3), plus the owner reviews.

## 4. Separating technical readiness from deployment (owner option, not applied)

`FIRST-RELEASE-PROCEDURE.md` §0 currently requires the pilot-content gates (educator, rights, audio) **before step 1**.
These gates protect **publication** (step 13), and step 13 already enforces them.

If the owner decided to move that one row of §0 to « before step 13 »:
- steps 1–12 could run as soon as T6, O3 and R50/R51 are ready: V2 deployed and kept **off**, backups in place;
- H2 / H3 would then gate only publication and activation.

No other safeguard changes: V2 stays disabled, 0 households, every switch off. This is a proposal only. The procedure
keeps its current order unless the owner decides otherwise.

## 5. What is not on the critical path

- **Exhaustive listening of ordinary audio** no longer applies (owner directive 2026-12-11).
- The full Sept–Jan review: it is not required before the first eligible pilot lessons.
- February 2027 content: not started.
- Capacity changes: none is needed on current evidence for stage 1 (`R51-CAPACITY-ASSESSMENT.md` §3). A Teka memory
  candidate (736 MiB) may come up before stage 2 or 3. It would be its own authorization, from WEB host memory.
