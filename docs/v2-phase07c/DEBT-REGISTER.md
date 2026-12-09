# Phase 07-C: technical debt register (2026-12-08)

Supersedes `docs/v2-phase07b1/DEBT-REGISTER.md` for status. Everything local: nothing deployed, pushed, migrated in
production or activated. "Resolved locally" = code + tests on `claude/v2-phase07c-final`; production use needs the
owner's authorization. AI reviews are not human approval.

| Id | Debt | 07-C status | Evidence |
|---|---|---|---|
| TD-1…6, 11, 13, 15–18 | (07-B.1) | Resolved locally in 07-B.1; unchanged | `docs/v2-phase07b1/DEBT-REGISTER.md` |
| TD-5 | Lesson audio delivered as WAV | **Evaluated in 4 engines** (Opus/MP3, slow and cut connections); provisional policy Opus 32/48/64k + MP3 fallback; app player retry not built; decision waits for the 2nd blind round and real devices | `audio/DELIVERY-EVALUATION.md` |
| TD-6b | Class change semantics | **Resolved locally (owner decision 6)**: new class starts fresh in every view, neutral uncounted « fait dans une classe précédente » marker; fail-before integration test | `content/README.md` |
| TD-7 | `/bienvenue` uses V1 navigation | Open (low) | — |
| TD-8 | Sound registry stale | **Resolved locally** (4,501 files, `--check` passes) | `audio/CHECKS.md` |
| TD-9 | Bundled Playwright Firefox does not launch here | Open; native Firefox probe used | `qa` evidence |
| TD-10 | Restored DB under another name reads seal `closed` | Open (documented, fails safe) | — |
| TD-12 | Packages carry only used media | Note (by design) | — |
| TD-14 | Gate queries per family page | Reduced in 07-B.1; the memos were found to break « fresh after lock wait » (review M1/M2, HTTP 500 reproduced) and fixed in bdb76b3: re-reads after lock waits are always fresh | `REVIEW-07B1-FIXES.md` |
| TD-19 | TOTP step-up replay test flake | **Closed: test-clock defect, not an app defect** (deterministic reproduction; app refuses every real replay); tests use a frozen clock and replay the exact code | `security/README.md` |
| TD-20 | 54 September files | **Classified** (46 unadopted 05-B wording corrections, 8 unused auditions); none deleted; adoption = owner decision | `content/sept-audio-54-classification.json` — 07-D: reclassified 2026-12-09 from a read-only owner-DB export, identical; all 54 present, hashes verified; French owner comparison `docs/v2-phase07d/content/RAPPROCHEMENT-SEPTEMBRE.md` |
| TD-21 | 2026-09-03 edition-2 sources missing from Git | **Derived sources committed** (byte-identical to the DB content); builder derives the edition from the ledger and refuses edition-1 regressions, ledger-less and wrong-month builds; adoption = owner decision | `content/README.md` — 07-D: re-verified 2026-12-09 against the live owner-preview DB (read-only): 0 discrepancies, provenance in `RAPPROCHEMENT-SEPTEMBRE.md` |
| TD-22 (new) | Step-up per publication makes month publication slow; the media-history suite clears the step-up rate counter per publication on its disposable DB | Owner decision (batch proof would weaken the gate) | `security/README.md`, `tests/integration/v2-media-history.test.ts` |
| TD-23 (new) | Builder: a derived edition-2 build whose re-pin differs emits @3, after which September builds are refused `baseline_edition_unknown` until a reviewed change records the new pin (fail-closed lockout); a ledger holding only part of a month's keys is accepted (publisher no-op or `pin_rewrite`) | **Fixed in 07-D** (b425032: `ledger_partial` + `--new-key`; `baseline_edition_changed` removes the @3 lockout) | `content/README.md` |
| TD-24 (new) | Production-shaped rehearsal covers a 0028 head only; the final head is 0030 | Open: rerun with the exact V1 image and the 0030→0029→0028 down chain before any release decision | `ops/README.md`, `REVIEW-07C-STREAMS.md` MINOR-5 |
| TD-25 (new) | Off-site copy: daily check samples 64 objects (replaced versions outside the sample are found by the weekly full check, up to one week later); behaviour on real OVH S3 (ETag = MD5, VersionId, retention read-back, listing at scale) never observed; amd64 untested | Open: first real drill after the owner's OVH decisions | `ops/README.md` |
| TD-26 (new) | Preview-style media store runs out of heap at ≥ 256 manifests (production path unaffected, measured flat at 512) | Open: partition by school year before 256 | `ops/README.md` §5 |
| TD-27 (new) | Superadmin console: refused writes not audited (transaction rollback); household ids shown are real primary keys; staff with a household get no admin link | Owner decisions / open (low) | `superadmin/README.md` |
| TD-28 (new) | Step-up proofs not bound to an action (as V1); step-up trigger bypass is role-based (invariant for future definers) | Recorded | `REVIEW-07C-STREAMS.md` |
| TD-29 (new) | App player has no stall/retry for interrupted audio downloads (Chromium/Brave needed a watchdog in the delivery probe) | Open: needed before compressed delivery | `audio/DELIVERY-EVALUATION.md` |
| TD-30 (new) | Off-site (4th review, no BLOCKER): retention read and HEAD not tied to the put's VersionId (false failure or reading another version under a concurrent re-put by the write credential); `pull --ledger` still fetches listing-only names at their current version (bounded by the snapshot pin + deep verify); push does not see a same-size replacement (check/`--full` does); leftover pending lines; dead `ident()` | Open (MINOR/NOTE); torn ledger line **fixed** (fail-before test) | `REVIEW-07C-STREAMS.md` |
| TD-31 (new) | Builder: a stale (pre-edition-2) September ledger passes the month and baseline checks; nothing cross-checks the ledger against the database (publisher refuses `pin_rewrite`, read only) | **Fixed in 07-D** (b425032: `--release-manifest` for every release-schema manifest of the prior store, `ledger_stale` / `release_manifest_missing` / `release_manifest_unknown`; DB cross-check still by `release-replay.ts ledger-check`) | `REVIEW-07C-STREAMS.md` |
