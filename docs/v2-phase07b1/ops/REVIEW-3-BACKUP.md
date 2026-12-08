# Third fresh-context review of the backup tool (AI review, 2026-12-08)

Reviewer: separate Claude agent, read-only on the repo, synthetic data and disposable age keys only
(probes in the coordinator scratchpad `review3/`). Target `scripts/v2/media-backup/teka_media_backup.py` at 07dcf15.
Tests: 43 OK. Kill testing: kill before/after every write step, then normal re-run + verify --deep + restore + compare:
age incremental 47 kill points 0 failures; plaintext incremental 39 / 0; first run only fails in the init window
(MINOR-5). **An AI review is not human approval.**

Result: no BLOCKER, 2 MAJOR, 8 MINOR, 4 NOTE.

| # | Finding (reproduced unless noted) | Status |
|---|---|---|
| M-1 | Plaintext DB dump written to `repo/tmp` (backup copy; verify --deep / restore decrypt there), 0644 under umask 022; a kill leaves it (age child keeps writing); only backup sweeps tmp; off-site copy procedure does not exclude tmp | fix assigned (ops) |
| M-2 | FIFO or symlink-to-/dev/zero metadata hangs or exhausts the backup; unit has no `TimeoutStartSec`, no `OnFailure`, heartbeat not wired | fix assigned |
| MINOR-1 | Raw tracebacks (RecursionError, KeyError, TypeError, AttributeError) on malformed metadata | fix assigned |
| MINOR-2 | Regexes accept Unicode digits / trailing newline (`--stamp` can pin "latest" forever or hide a snapshot) | fix assigned |
| MINOR-3 | `repo/tmp` symlink → sweep empties the target directory | fix assigned |
| MINOR-4 | Backup sweep breaks a concurrent verify/restore (no shared lock); exit 4 undocumented | fix assigned |
| MINOR-5 | Kill during first-run init wedges the repository (`repo_not_empty`), no documented cleanup | fix assigned |
| MINOR-6 | `--db-out` inside the target becomes 0444; missing `--db-out` dir fails after media restore | fix assigned |
| MINOR-7 | systemd hardening thin (root user, no PrivateNetwork/ProtectHome/CapabilityBoundingSet/SystemCallFilter…) | fix assigned |
| MINOR-8 | Case collision on macOS leaves a `.partial-` in the target | fix assigned |
| N-1..N-4 | object reuse without identity (known limit e); TarError exit 4 on forged truncated tar; deleted plaintext not wiped (removed by M-1); MH-2 newest-snapshot baseline (known limits c, f) | documented |

Verified correct: crash consistency after round-2 fixes, encryption-mode refusals, forged-snapshot handling on restore,
no traversal through snapshot names, DB output O_EXCL|O_NOFOLLOW 0600, lock cannot go stale, no secrets in logs/args.
Not verified: Linux/systemd behaviour, other Python versions, off-site copy job (not written), tar bombs.
