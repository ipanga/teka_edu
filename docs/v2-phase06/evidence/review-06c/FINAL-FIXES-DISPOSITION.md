# Disposition of REVIEW-06C-FINAL-FIXES.md (0 BLOCKER, 0 MAJOR, 4 MINOR, 8 NOTE), 2026-12-07

Self-applied by the coordinating Claude Code session; not re-reviewed.

| Id | Severity | Disposition |
| --- | --- | --- |
| F-1 | MINOR | Fixed: the correction receipt now records `manifestSha256` (path + SHA-256 of `--manifest` and every `--served-manifest`), so the manifests the operator asserted are auditable. The tool still cannot prove what the server serves; the playbook rule stands (pass exactly the server's roots). |
| F-2 | MINOR | Fixed: `run.sh docker_endpoint_guard` and `candidate.sh` also require the active context's endpoint to be a local unix socket (`/var/run/docker.sock` or `~/.docker/run/docker.sock`). |
| F-3 | MINOR | Fixed: `run.sh down`, `run.sh smoke-down` and `operator.sh down` call the endpoint guard first. |
| F-4 | MINOR | Fixed: the scan skips by path component below the work directory (`tree`, `src`), not by substring, and a scan that collected no secret exits 4 (quarantine as a failed scan, exit 21). |
| F-5 | NOTE | Accepted: fixture-only cache; APFS stamps verified by the reviewer; documented limit for coarse-timestamp filesystems. |
| F-6, F-7 | NOTE | Accepted (no partial output is ever used; refusal leaves an empty or hidden temp directory). |
| F-8 | NOTE | Open for the accessibility gate (G5f): visible short date vs full-date accessible name. |
| F-9 | NOTE | Resolved by the final-tree rehearsal re-run (the kit at the final commit is what is proven). |
| F-10, F-11, F-12 | NOTE | Accepted and recorded; F-12 (public base images/npm during candidate builds) is inherent to a local rebuild and recorded in REHEARSAL.md scope. |


## Phase 07-A addendum (2026-12-08)

The F-1 receipt no longer records manifest paths: since commit 5af5a0b (review 07-A Q-1/Q-2) `resumeRequest.manifestSha256`
lists `{ role, sha256 }` of the exact bytes parsed and validated. A real plan-only run against the owner preview
(2026-12-08, evidence `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07a-f1-correction-plan/`) wrote
nothing (pilot table fingerprints identical before/after) and its 5 hashes match the real manifest bytes.
