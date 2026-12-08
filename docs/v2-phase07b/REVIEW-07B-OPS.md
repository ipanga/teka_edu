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

Merged into the integration branch at 01f3013 (ops commits bd22890, f7a11a5, 2c3a11f). M1–M4 and minors 1–4, 6–8,
10, 11 fixed, each with a regression test except minor 4 (fsync, not deterministically testable) and minor 7 (docs).
Fail-before evidence: `teka_edu-evidence/phase07b-ops/review-fixes-before/` (python 13 failing, builder 3 failing
before the fix). After: Python 30 OK, builder 16/16, unit 1663, typecheck and lint clean
(`phase07b-ops/checks-f7a11a5/exit`); rehearsal 81/81 steps, exit 0
(`phase07b-ops/rehearsal-20261208T110657Z/exit`), including the new refusals. Minors 9, 12 and the notes are
documented as known limits in `docs/v2-phase07b/ops/README.md`. Not exercised by the rehearsal: dirty-builder refusal
and M1 recovery (unit tests only). The fixes were re-checked by a second fresh-context review (below).

## Second fresh-context review (2026-12-08, read-only, own probes on synthetic stores)
Confirmed correct: M2 path-traversal guards (forged names, symlink tar members, DB object name), M1 adoption cannot
take in a wrong object, M3 mode/recipient logic and the systemd `ExecStartPre`, M4 provenance. Found:

| # | Finding | Fix (ops commit b39f7a5, merged 4ecce1f) |
|---|---|---|
| MAJOR-A | `write_exclusive` created the final name before writing: a kill left an empty index/snapshot/config and every later run failed (reproduced) | `write_atomic` (tmp + fsync + link + dir fsync); empty/invalid index orphaned and rebuilt; corrupt snapshot/config refused (`snapshot_corrupt`, `repo_config_corrupt`), never deleted |
| MINOR-D | Existing root-file / DB objects reused unchecked (zero-length object adopted) | `reusable_object` check before reuse; plaintext objects fsynced |
| MINOR-E | Forged index/snapshot without `sha256` crashed with a traceback and left `.partial-*` | full schema validation (`snapshot_invalid`, `index_invalid`); partial dir removed |
| MINOR-F | Failed root-file / DB-dump restores left at final names; `--identity` checked late | `.corrupt-<name>` placement; identity checked before creating the target; fsync |
| notes | `.partial-*` + no `--required-digests` in the unit; `--first-release` unchecked against `--ledger`; dirty check ignores gitignored files; git attribute sources | known limits in `ops/README.md`; `core.attributesFile=/dev/null` + refusal of `info/attributes` (tested) |

Fail-before: `EV/phase07b-ops/review2-fixes-before/` (11 Python + 1 builder test failing before). After: Python
43 OK, builder 17/17, unit 1664, typecheck/lint clean (`EV/phase07b-ops/checks-b39f7a5/exit`); rehearsal 84/84
(`EV/phase07b-ops/rehearsal-20261208T112044Z/exit`). **The round-2 fixes have not had a third independent review:
one is required before any production installation of the backup tool.**
