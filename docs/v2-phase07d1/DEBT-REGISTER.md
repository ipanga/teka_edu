# Phase 07-D.1: architecture and technical debt register (2026-12-09)

This register supersedes `docs/v2-phase07d/DEBT-REGISTER.md` for status; per-row history stays in the earlier registers.

Everything here is local: nothing was deployed, pushed, migrated in production or activated. "Resolved locally" means
code plus tests on `claude/v2-phase07d1-corrections`; production use needs the owner's authorization. AI reviews are
not human approval.

Architecture boundaries are unchanged; see the 07-D register. 07-D.1 adds one learning-history object: the side table
`teka_v2_pilot.attempt_not_assessed` (migration 0031). It is insert-only and covered by household RLS.

| Id | Debt | 07-D.1 status | Evidence |
|---|---|---|---|
| TD-1…6, 6b, 7, 8, 11, 13, 15–19, 21, 23, 24, 29, 31 | (earlier) | Resolved locally earlier; unchanged | 07-B.1 / 07-C / 07-D registers |
| TD-5 | Delivery format | Provisional (Opus + MP3 fallback); real-phone listening is needed before any choice | `docs/v2-phase07d/audio/` |
| TD-9 | Bundled Playwright Firefox does not launch here | Open; the native Firefox probe is used instead | — |
| TD-10 | A DB restored under another name reads seal `closed` | Open (fails safe) | — |
| TD-12 | Packages carry only the media they use | Note (by design) | — |
| TD-20 | 54 September files | Kept (none deleted); adoption is the owner's | `content/README.md` |
| TD-22 | Step-up per publication is slow for a whole month | Owner decision | 07-C |
| TD-25 | Off-site backup on real OVH S3 never observed | Open: first real drill after the owner's OVH decisions | 07-C `ops/README.md` |
| TD-26 | Preview store heap ≥ 256 manifests | Warning at 96 (log only); design note only | 07-D `release/MEDIA-PARTITION-NOTE.md` |
| TD-27, TD-28 | Console: refused writes not audited; step-up proofs not bound to an action | Owner decisions | 07-C |
| TD-30 | Off-site MINORs | **Resolved locally**. The 07-C systemd lab was rerun with the 07-D tool: r8 gave 78/80, from a stand-in change, with the expectation corrected. r11 (`2fa882d`) gave 105/105 with 24 new steps. The lab no longer touches the Docker VM's binfmt handlers: masked, and a step asserts it | `phase07d1/release/` |
| TD-32 | 07-D not-assessed runs make 07-C answer HTTP 500 after an application rollback | **Resolved locally for new data.** Migration 0031 adds a side table, and 07-D.1 writes progress in the exact 07-C shape. Legacy 07-D rows are never rewritten, and a rollback is refused while any exists: the enforced preflight `scripts/v2/rollback-preflight.ts` exits 2. Real-record demo: before, 07-C gave 500 on PS/MS; after, a 07-D.1 skip is read by 07-C with 200. The guarded down script refuses while records exist. The owner preview at 0031 returns "safe" (671 runs). Rehearsal r9: preflight exit 0 at 0031, exit 3 below it, down refusal with a record | `player/ROLLBACK.md`, `phase07d1/player/rollback/`, r9 |
| TD-32a (new) | Fresh-review leftovers. M2: in the DB, a skip is indistinguishable from a correct advance, and the guard does not check the class. M3: the compat predicate does not check value types. M5: a stale not-assessed list after a lock wait (display only). M6: a stale "heard" marker after a router refresh (client only). MINOR-2: a run finished under 07-C after an acknowledged rollback stays « completed » in summary views. MINOR-5: no empty-read sanity check in the counter | Recorded with mitigations (`ROLLBACK.md` §8). None allows a client to forge a correct result | `player/ROLLBACK.md` §8 |
| TD-33 | Rehearsal catalog comparison was incomplete | **Resolved locally.** Full definitions are compared, with one allow-listed CHECK rewrite (`and-left-flatten`, hardened, selftest with 8 negatives). B2 gets a full catalog compare after each down step and a seeded `media_review_event` drop that must be flagged. r9 (`e044179`, 0031 head, exact V1 image): run 158 + 1 NOT_EXECUTED, smoke 29 + 1, operator/B2 102 + 1, 0 FAIL. The 07-D production DB tools `verify` a 0031 DB | `phase07d1/release/rehearsal-0031-e044179-r9/` |
| TD-34 | Production tools verify the schema set and pinned journal rows (now 0030 and 0031), but not the full content of applied migrations beyond the digest | Recorded | — |
| TD-35 | Small-screen UI and V1 chip contrast | **Resolved locally.** Calendar ≥ 44 px (Mon–Fri on phones); collapsible Superadmin menu; audit-log cards; one class-label source; collapsed session list; Oka-only `--primary-on-tint` token (6.62:1). a11y 47/47 in Chromium and WebKit. **New, small:** V1 calendar day cells are 28 px on phones, a documented exception because V1 layout was out of scope | `phase07d1/ui/screens/INDEX.md` |
| TD-36 | Synthetic /s/ /ʃ/ /m/; no free goat or snake recording; attribution and share-alike licences | 7 new candidates (5 dog, 1 goat excerpt, 1 rattlesnake, which is not a hiss); placeholders labelled « candidat de test local ». Owner and rights decisions G4/G5 | `audio/SOURCES-AND-LICENSES-07D1.md` |
| TD-37 | Old « corrected lesson » e2e test skipped on every day | **Resolved locally**: reseeded (a closed correction is published during play on the disposable clone); it runs on any day | `player/README.md` §C |
| TD-38 (new) | The V1 e2e suite (`tests/e2e`) had not run in recent phases. Two specs had drifted from the intended 07-B/07-D onboarding links | Specs aligned; it now runs on the host (`phase07d1/final/run-v1-e2e.sh`): 85/85 | `phase07d1/final/v1-e2e-*` |
| TD-39 (new) | Edition-n (n ≥ 3) source files are not hash-pinned in code, unlike edition 2 | Recorded: the owner's review of that file is the content gate. Declarations are read only from the prior store | `PACKAGE-BUILDER.md` 0f |
| TD-40 (new) | The assessment classification (objective family `LAN.*` / `ART.SND` → audio-dependent) is a heuristic over objective ids, with an empty override list | Educator review needed | `player/README.md` §B |
| TD-41 (new) | Library clips containing sentences affected by rules d1.1 keep their d1 audio | Waiting for an authorized regeneration | `audio/PRONUNCIATION-RULES-07D1.md` |
