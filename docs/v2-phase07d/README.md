# Phase 07-D: product quality, audio consolidation and owner acceptance (2026-12-09)

**Technical verdict (Claude Code): PASS WITH BLOCKERS — stopped at the owner acceptance gate.** Local only: nothing
deployed, pushed, migrated in production, published for real or activated; V2 disabled in production; February 2027
not started; no VPS, Grafana or Better Stack change; the lesson audio library was not regenerated. Blockers are the
human gates (G4 rights, G5a–g educator/listening/devices, G6 not before 2026-12-12 15:40 UTC, G9, G10, G11) and the
owner decisions in [`GUIDE-PROPRIETAIRE-07D.md`](GUIDE-PROPRIETAIRE-07D.md).

Branch `claude/v2-phase07d-quality` in `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`, from
`v2-phase07c-candidate` (3fb7b21). QA: [`QA-QC.md`](QA-QC.md). Debt and architecture: [`DEBT-REGISTER.md`](DEBT-REGISTER.md).

## What was done (owner order §3–§11)
| Area | Result | Details |
|---|---|---|
| Owner testing environment | Preview 4500 rebuilt from the final code, data and chosen day kept; date change verified on every family screen (no restart by the owner); French restart instructions | guide §1–2 |
| UI/UX (§4) | TD-7 fixed (V2 onboarding navigation); targeted consistency fixes (44 px targets, plain-French labels, keyboard-reachable admin tables, WebKit select height, no phone overflow); axe-core + structural checks on 37 pages × 3 widths incl. the Superadmin console: 37/37 Chromium and WebKit; no redesign | `ui` evidence, before/after screenshots `…/phase07d/ui/screens/INDEX.md` |
| Narration (§5) | Versioned pipeline: lexicon + rule registry with cited sources, context-dependent « plus », numbers/enumerations, liaison/elision, pauses, letter vs phoneme vs sound markup, SSML, provenance per file; voice B; intro B kept | [`audio/PRONUNCIATION-PIPELINE.md`](audio/PRONUNCIATION-PIPELINE.md) |
| Audio validation (§6) | 14 complete corrected activities (PS 5, MS 4, GS 5), 70 screens; before/after page with decisions by hash (owner export imported, 0 mismatches); real animal sounds per owner choice; delivery format still provisional | [`audio/README.md`](audio/README.md) |
| Player (§6, §9.3–9.4) | Recovery from interrupted/stalled audio, written instruction for the adult, audio-dependent answers never assessed without the sound; browser fixture for resuming a corrected/closed edition | [`player/README.md`](player/README.md) |
| Content (§7) | 46 September corrections compared in French (16 proposed, 30 need a decision of principle); 3 edition-2 sources re-verified (0 discrepancies); ps1202-3 previous vs corrected page; 54 files kept and classified | [`content/RAPPROCHEMENT-SEPTEMBRE.md`](content/RAPPROCHEMENT-SEPTEMBRE.md) |
| Architecture (§8) | Builder cannot regress to an obsolete edition (store-anchored release history, stale/partial ledger refused); media partition note + early warning | `DEBT-REGISTER.md` |
| Technical closure (§9) | Production-shaped rehearsal to 0030 with the exact V1 linux/amd64 image, down chain, DB-tool continuity after app rollback (r5: 142/0, 30/0, 79/0); one real release-tool defect found and fixed (production DB tools refused a 0030 database); off-site and builder regression tests | `release` evidence |
| Monitoring/infra (§10) | No change; SportRDC not reducible on current evidence; re-evaluate with G6 | [`CAPACITY-NOTE.md`](CAPACITY-NOTE.md) |
| Illustrations (§11) | None needed: the 14 activities and ps1202-3 reuse accepted art; nothing delegated to Codex | — |

## Fresh-context AI reviews (not human approval)
1. Player + builder (8885a6f): no BLOCKER; MAJOR-1 (all-skipped lesson counted « terminé ») and MINOR-2/3/6/7/8 fixed
   with fail-before tests; MINOR-4 recorded as forward-only (TD-32).
2. Release tools + off-site (60bba72): 0 BLOCKER, 0 MAJOR; MINOR-1 (schema set not tied to the 0030 journal row),
   MINOR-3/4/5, NOTE-3 fixed with fail-before tests; MINOR-2 recorded (TD-33). The stricter check changed one rehearsal
   expectation (r4 failed one step by design, kit updated, r5 green).
3. TD-7 + merged app + admin edits (72be8c5): 0 BLOCKER, 0 MAJOR; MINOR (a V1 household query) fixed; admin edits
   confirmed presentational only (no authorization, step-up, audit or pagination change).
Audio and content docs/pages were self-checked only.

## Migrations
None new. 0029/0030 unchanged; still local fixture databases only (owner preview included).
