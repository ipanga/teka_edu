# Phase 07-B: fresh-context review of B1 (media backup) and B2 (package builder) (AI review, 2026-12-08)

Reviewer: a separate Claude agent with no conversation context. It read the tools and docs, ran the Python tests
(16 OK) and the builder unit tests (12/12), checked the rehearsal receipt (67/67 PASS) and reproduced issues with its
own synthetic probes in a temporary folder. No database, no publication. **An AI review approves nothing.**

Overall: carefully built, rehearsal genuine; no blocker for a local tool; 4 MAJOR to fix before any production
installation or restore drill.

| # | Finding | Status |
|---|---|---|
| M1 | A backup killed between storing an object and writing its index makes every later backup refuse `object_exists` (reproduced) | Fix assigned to the ops branch — see § Fix status |
| M2 | Restore trusts snapshot file names: a forged snapshot writes outside the target and exits 0 (reproduced); age gives confidentiality, not authenticity | idem |
| M3 | First backup without `--encrypt-to` silently creates a permanent plaintext repository; `--db-dump` allowed into it; recipient mismatch ignored; systemd unit has no init check | idem |
| M4 | Builder reproducibility covers content only; builder code commit and dirty state not recorded; `core.autocrlf` not pinned | idem |
| minor 1–12 | hash/tar race, incomplete manifest accepted, "nothing written" not always true, missing fsyncs, restored dump briefly world-readable, corrupt dirs get final names, checklist order, `.partial-*` blocks backup, ledger not tied to DB, rebind check skippable, exit-code docs, package write durability | 1–8, 10, 11 assigned for fixing; 9, 12 to be documented as known limits |
| notes | rehearsal not the production publication path; daily unit binds no DB dump; MH-2 checked against newest snapshot only; rehearsal DB URLs on the command line; legacy flat store layout | to be documented |

## Fix status

(Filled in by the integrator after the ops fixes are merged.)
