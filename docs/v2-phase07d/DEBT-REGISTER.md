# Phase 07-D: architecture and technical debt register (2026-12-09)

Supersedes `docs/v2-phase07c/DEBT-REGISTER.md` for status (its per-row history stays there). Everything local: nothing
deployed, pushed, migrated in production or activated. "Resolved locally" = code + tests on
`claude/v2-phase07d-quality`; production use needs the owner's authorization. AI reviews are not human approval.

## Architecture boundaries (unchanged, checked this phase)
Curriculum/calendar (`src/server/v2/release/clock.ts`, calendar data) · lesson and activity definitions (published
editions, immutable) · activity rendering (`src/components/v2/pilot*`) · media and narration (`src/server/v2/pilot/media.ts`,
`tools/audio-prep`) · learning history (runs/progress, never rewritten) · households and enrollment · administrative
permissions (`src/server/admin`, 0029/0030) · publication and release tooling (`scripts/v2/package-builder`,
`scripts/db/production`, `scripts/v2/media-backup`). 07-D changes stayed inside their boundary; the not-assessed rule
is computed in one SQL condition (`COUNTED_DONE`, `library.ts`) shared by library, calendar, progression and history.

| Id | Debt | 07-D status | Evidence |
|---|---|---|---|
| TD-1…6, 6b, 8, 11, 13, 15–19, 21 | (earlier) | Resolved locally earlier; unchanged | 07-B.1 / 07-C registers |
| TD-5 | Delivery format | Provisional (Opus + MP3 fallback); owner's 2nd blind round: « aucune différence »; real-phone listening before any choice | `audio/DELIVERY-EVALUATION.md` |
| TD-7 | `/bienvenue` used V1 navigation | **Resolved locally**: V2 households see V2 navigation; V1 and V2-off unchanged with no extra query (fresh review MINOR fixed) | `ui` evidence, unit + a11y suite |
| TD-9 | Bundled Playwright Firefox does not launch here | Open; native Firefox probe used | — |
| TD-10 | Restored DB under another name reads seal `closed` | Open (fails safe) | — |
| TD-12 | Packages carry only used media | Note (by design) | — |
| TD-20 | 54 September files | Reclassified 07-D (identical: 46 + 8); none deleted; adoption = owner | `content/README.md` |
| TD-22 | Step-up per publication is slow for a month | Owner decision | 07-C |
| TD-23, TD-31 | Builder lockout; stale / partial ledger | **Resolved locally**: release history anchored on `release-<sha>.json` in the store (keyed by release digest), `--prior-store` required, `ledger_stale`, `ledger_partial` (+ explicit `--new-key`), `baseline_edition_changed` before writing; rehearsals 84/84 + 84/84 | `content/README.md`, `PACKAGE-BUILDER.md` |
| TD-24 | Rehearsal only to 0028 | **Resolved locally**: r5 to the 0030 head, exact V1 image, 0030→0029→0028 down chain, DB-tool continuity after app rollback: 142/0, 30/0, 79/0 | `release` evidence |
| TD-25 | Off-site on real OVH S3 never observed; daily check samples 64 objects | Open: first real drill after the owner's OVH decisions | 07-C `ops/README.md` |
| TD-26 | Preview store heap ≥ 256 manifests | Warning at 96 manifests (log only); partition design note; not built | `release/MEDIA-PARTITION-NOTE.md` |
| TD-27, TD-28 | Console: refused writes not audited; step-up proofs not action-bound | Owner decisions / recorded | 07-C |
| TD-29 | Player had no recovery from interrupted audio | **Resolved locally**: watchdog (6 s no progress, 15 s no start), 2 retries, adult « Réessayer le son », written instruction for the adult, `skip` `audio_unavailable` never assessed; fail-before unit + browser; stable 9/9 on repeat | `player/README.md` |
| TD-30 | Off-site MINORs | **Resolved locally** (VersionId-bound reads, `adopt_no_version_id`, `remote_new_version`, listing-only names skipped with attention, ident removed); 122 Python tests. 07-D.1: systemd lab 105/105 with 24 steps for these behaviours (r11 `2fa882d`) | `release` evidence; 07-C `ops/README.md` §3.2 |
| TD-32 (new) | Not-assessed runs are **forward-only**: 07-C code cannot parse runs containing a skip (HTTP 500 for those lessons after an app rollback) | Recorded; read-only query to check before any rollback | `player/README.md` |
| TD-33 (new) | Rehearsal catalog comparison ignores index/view definitions, defaults, sequences, CHECK expressions, default ACLs; B2 copy has no full catalog compare; non-empty `media_review_event` drop never exercised | **Resolved locally (07-D.1)**: full catalog definitions compared, with ONE allow-listed dump/restore rewrite (`and-left-flatten`, CHECK only, hardened, selftest with 4 pairs + 8 negatives). The B2 copy gets a full catalog compare against the `run` rig after every down step. Seeded `media_review_event` drop flagged as rowsLost; seeded not-assessed row: rollback-0031 refuses. **r8 on 4b17129 (head 0031, exact V1 image): run 157 PASS + 1 NOT_EXECUTED / smoke 29 + 1 / operator/B2 100 + 1, 0 FAIL**; r6 (amd64 lost) and r7 (pinned-row expectation) kept as records. Review fixes (07-D.1 MINOR-1..4): preflight absent = NOT_EXECUTED; preflight exit 3 after down_0031; tag-exact digest_mismatch on the unpinned 0029; pinned 0030 refused even when accepted; prior operator revision asserted; r9 rerun. Preflight exits 2 and 4 are proven by the player stream unit/integration tests, not by the rehearsal | `phase07d1/release` evidence |
| TD-34 (new) | Production tools verify schema set + 0030 journal row, but not the full content of applied migrations beyond the digest | Recorded (digest check covers changed files) | — |
| TD-35 (new) | V1 selected-chip contrast below AA (3 elements); V2 calendar day cells 39 px on phones; Superadmin menu not collapsible on phones; audit log table cramped on phones (dates wrap over 4 lines; a card layout would read better) | Owner decisions (proposals, not implemented) | `ui` evidence |
| TD-36 (new) | Synthetic phoneme placeholders /s/ /ʃ/ /m/; no free goat/snake recording; attribution/share-alike licences (coq-c2, chien-d3) | Owner / rights decisions (G4, G5) | `audio/SOURCES-AND-LICENSES-07D.md` |
| TD-37 (new) | Old 07-B.1 « corrected lesson » e2e test skips on every fixture day (precondition absent in the clone); covered by the new `family-resume-corrected` spec | Low: retire or re-seed the old test | e2e summaries |
