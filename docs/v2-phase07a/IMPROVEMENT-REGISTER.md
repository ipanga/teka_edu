# Phase 07-A: prioritized improvement register

Date: 2026-12-08. Consolidates the UX audit (`UX-AUDIT.md`), the fresh-context architecture review
(`ARCHITECTURE-REVIEW.md`), the QA reviews (`REVIEW-07A-QA-06C-FIXES.md`, `REVIEW-07A-FIXES.md`), the media-history
study (`MEDIA-HISTORY.md`) and the voice/sound work (`VOICE-COMPARISON.md`, `SOUND-RECONCILIATION.md`).
All in `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu/docs/v2-phase07a/`.

**Nothing below is approved.** Items marked *owner decision* need the owner's choice before work starts. Days are rough
single-developer estimates including tests; human gates are excluded. Reviews are AI reviews, not human approval.

## A. Done in Phase 07-A (verified)

| ID | What | Verification |
|---|---|---|
| UX-B1 | New child: class confirmation instead of « pas de jeu aujourd'hui » | browser before/after (Brave); typecheck, lint, unit 1639/1639; fresh AI review: no wrong routing for V2-enrolled children |
| V-3 | Level choice drawn twice in « Ajouter un enfant » | browser before/after |
| Q-1/Q-2 | Correction receipt hashes the validated bytes, no paths | **real plan-only run** against the preview: DB fingerprints identical, 5/5 hashes = real manifest bytes (`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07a-f1-correction-plan/`) |
| Q-3/Q-4 | Rehearsal kit pins the verified Docker socket; guard before `operator.sh all` cleanup | `bash -n`, guard refusal tests (tcp://, ssh://); **rehearsal not re-run** after the change (review m-4) |
| MH-1 | November media-root v1 → v5 limitation reproduced and the append-only store strategy tested | integration 7/7 passed on a disposable database (`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07a-media-history-integration/`) |
| M-1/m-1/m-2 | e2e helper aligned with UX-B1; neutral wording for read-only adults; F-1 disposition addendum | typecheck, lint; **pilot e2e suite not re-run** |

## B. Before production (ordered)

| # | ID | Item | Sev. | Days | Source |
|---|---|---|---|---|---|
| 1 | B1 | Recurring, restore-tested backup of the V2 media root; DB backup inclusion applied | BLOCKER | 1–2 | architecture |
| 2 | B2 | Reviewed path month → canonical production package + release manifest | BLOCKER | 3–5 | architecture |
| 3 | MH-2 | Media store becomes append-only in production (never delete an old manifest root; byte check `media-history-check.ts` in the release checklist); raise or remove the 16-manifest cap before it is reached | MAJOR | 1–2 | media history |
| 4 | M2 | Audio format (Opus/MP3) + immutable caching; **after** the voice choice (bytes get pinned) | MAJOR | 3–4 | architecture; *owner decision: voice* |
| 5 | M1 | Signed per-lesson withdrawal in production | MAJOR | 2–3 | architecture |
| 6 | M3 / UX-4 | Library: current month by default + month selector, lazy covers, capacity rerun | MAJOR | 3–4 | architecture + UX |
| 7 | UX-1 | One parent entry: the jardin « Qui joue aujourd'hui ? » after sign-in; V1 pages only for account/household/children | MAJOR | 3–5 | UX; *owner decision* |
| 8 | UX-2 | Parent progress shows V2 lessons (per child, month, domain; no score, no comparison) | MAJOR | 3–4 | UX; *owner decision on content* |
| 9 | UX-3 | MS in the V1 child contract, or retire the V1 level in favour of the V2 class | MAJOR | 2–3 | UX; *owner decision* |
| 10 | UX-11 | Admin scope (accounts, toggles, publication log) | MINOR→MAJOR for operations | 3–6 | UX + architecture §admin; *owner decision* |
| 11 | m1, m4 | Skip counters in logs; Node heap pin | MINOR | 1 | architecture |
| 12 | UX-5, UX-12 | Remove test wording from parent screens; public copy (PS/MS/GS, duration) | MINOR | 0.5 | UX; *owner decision on offer text* |
| 13 | m-4 | Re-run the rehearsal kit once after the Docker pin change | MINOR | 0.5 | review 07-A |

## C. Child experience and content (pilot period)

| ID | Item | Sev. | Notes |
|---|---|---|---|
| UX-6 | Shorter written feedback for PS/MS (spoken hint unchanged) | MINOR | educator decision |
| UX-7 | Phone layout for `order_sequence` / `sort_by_group` | MINOR | needs real-touch test |
| UX-8 | Centre `listen_and_choose` stage | MINOR | CSS |
| UX-9 | Gentle completion: Oka sticker per finished lesson (no score, streak or leaderboard; reduced motion) | NOTE | owner/educator approval + illustrations |
| UX-10 | Editorial form: label spacing now, form editor later | MINOR | |
| Q-5 | ms0119-2 sound spec repetition | MINOR | bundle in a later content correction (no regeneration now) |
| Q-6 | ms0120-3 intro « il est sur la case trois » hints the answer; no matching picture | MINOR | same |
| Q-7 | ms0107 says « animaux » but items are objects | MINOR | same |
| S-1 | 16 « sss »/« ch » clips say letter names: stay **blocked**; need recordings by a consenting adult French speaker | MAJOR (pedagogy) | `SOUND-RECONCILIATION.md`; *owner decision on source* |
| S-2 | Real-world sounds from licensed sources | — | *owner approval of each source* |
| S-3 | Registry provenance gap (4,431 « not found » fallback, `build.ts:299`) | MINOR | doc/registry fix |

## D. Review leftovers (minor, tracked)

m-3 (`operator.sh` inspects before the guard), m-5 (check tool trusts the DB role sees all rows), m-6 (check
verifies only the chosen manifest copy; route stops at the first corrupt copy): see `REVIEW-07A-FIXES.md`.

## E. Later (expansion, not before the second school year)

X1 school-year generalisation (before July 2027), lesson/assignment split, grades from a registry and a subject
dimension (before CP), module split: see `ARCHITECTURE-REVIEW.md` §3, §5, §6. No speculative refactor now.
