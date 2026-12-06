# TEKA EDU V2 — PHASE 05-C: FINAL PRODUCTION READINESS

## 1. Authorization and baseline

I authorize Phase 05-C, limited to final production readiness, closing the remaining technical blockers, gathering operational evidence and preparing the owner review package.

Start from the independently verified Phase 05-B checkpoint:

- Branch: `codex/v2-phase05b`
- Commit: `30ce3b33ba5f18be8a3f99ff126f6c3ec4e81ae6`
- Verdict: PASS WITH BLOCKERS

Create an isolated Phase 05-C worktree and branch.

V2 must remain disabled in production. This authorization does not permit production deployment, database migration, feature activation or live infrastructure changes.

## 2. Resource-efficient Codex and Claude Code workflow

Apply the approved resource-efficient orchestration policy.

Codex remains the supervisor, architect, orchestrator, independent reviewer and QA/QC authority.

Claude Code CLI, using the existing authenticated Claude Max subscription, must perform all implementations, corrections, test development, automation and implementation reports.

Codex must:

- Directly launch and manage Claude Code CLI sessions.
- Redirect verbose output to local logs.
- Avoid unnecessary continuous interpretation of intermediate output.
- Read concise implementation reports and relevant Git changes.
- Reuse existing QA/QC scripts and evidence.
- Independently verify critical acceptance criteria.
- Group related corrections into coherent work orders.
- Use economical reasoning for routine tasks.
- Avoid unnecessary parallel Codex agents and repeated full-suite executions.

Do not introduce additional paid APIs, services or credit purchases.

If the Codex allowance approaches its limit, preserve the checkpoint and exact remaining actions.

## 3. Close the release tooling blockers

Have Claude Code implement and verify the remaining integration work for the signed production operator and Compose overlay.

Prefer integrating V2 into the existing `teka-release.sh` release framework rather than creating a separate manual deployment workflow.

Verify:

- Existing deployment locking and concurrency protection.
- Immutable image and media manifest verification.
- One-shot operator execution.
- Authenticated PostgreSQL TLS connectivity using pinned trust configuration.
- Least-privilege database roles.
- Signed calendar publication.
- Signed lesson and media publication.
- Signed household invitations.
- Ordered read-only and write activation.
- Immediate revocation and emergency deactivation.
- Default-disabled behavior.
- Preservation of V1 authentication, profiles, history and functionality.
- Repeated deployment and rollback behavior.

Use disposable infrastructure and rehearsal credentials only.

Do not access or modify actual production signing secrets.

## 4. Production-shaped deployment and recovery rehearsal

Run a complete isolated rehearsal using the reviewed Linux production image, Compose configuration, PostgreSQL configuration and release tooling.

Verify the compatibility of the actual currently deployed V1 application image with the proposed migrated database.

Do not substitute the Phase 05 development image for the real production rollback target.

Rehearse:

1. Pre-deployment encrypted backup.
2. Backup integrity verification.
3. Installation of all currently unapplied migrations through the final candidate schema.
4. Deployment with V2 disabled.
5. Media store installation and integrity verification.
6. Canonical calendar and content publication with synthetic approvals.
7. Invitation of fictional households.
8. Read-only activation.
9. Write activation.
10. Progress recording and historical edition access.
11. Household revocation.
12. Emergency deactivation.
13. Application rollback.
14. Full database and media restoration.

Measure recovery time and document realistic RTO and RPO evidence.

Verify that the rollback leaves V1 operational and does not destroy learning history or approved media.

No production operations are authorized.

## 5. OVHCloud capacity and monitoring

Retain the following current production allocations:

- FootRDC: 2.50 vCPU / 1024 MiB.
- Teka Edu: 0.75 vCPU / 512 MiB.
- ActuRDC: 1.50 vCPU / 640 MiB.
- SportRDC: 1.00 vCPU / 736 MiB.

FootRDC remains the highest priority.

Teka Edu should initially support a registered population of approximately 50 users, with a controlled pilot of no more than five invited households.

Do not assume that 50 registered users means 50 simultaneously active children.

Reuse the existing Grafana, Grafana Alloy and Better Stack infrastructure. Consult the OVHCloud project records and existing monitoring configuration.

Do not install additional monitoring systems.

Using existing authorized read-only access, obtain at least 14 days of representative historical metrics where available, including actual FootRDC peak periods.

Inspect:

- CPU and memory pressure.
- Container working sets and memory peaks.
- CPU throttling and latency.
- OOM counter changes and container lifetime.
- PHP worker activity.
- PostgreSQL and MariaDB load and connections.
- FootRDC and Teka Edu availability and request latency.
- Grafana alert evaluation and Better Stack monitoring history.

If interactive authentication is required, request the minimum owner intervention necessary.

If historical data is unavailable, document the exact missing evidence and prepare an observation plan using existing collectors. Do not fabricate a peak baseline.

Investigate SportRDC's reported 54 OOM events and 17 OOM kills.

Determine whether unnecessary background workloads, excessive workers, plugins, scheduled tasks, crawler traffic or ineffective caching explain its resource consumption despite suspended publishing.

Prepare a conditional optimization recommendation. Keep SportRDC publicly accessible and operational. Do not change its production resources or configuration in this phase.

Reconcile stale capacity-audit conclusions with the optimized Phase 05-B benchmark.

Where not already covered by equivalent verified evidence, conduct production-shaped sustained load tests with multiple fictional households, realistic think time and progress writes.

Prioritize the existing Teka limits. Evaluate additional CPU or memory only if the evidence demonstrates a need.

Avoid production load testing.

## 6. Media and educational review

Do not unnecessarily regenerate illustrations, audio or already accepted content.

Preserve the original approved Phase 01 interface, Oka mascot, illustration direction and historical lesson editions.

Maintain the exact-hash media registry and existing owner decisions.

Investigate and document the actual commercial and distribution rights of the selected French TTS voice, model weights, source datasets and illustrations.

Keep provenance verification separate from legal rights clearance.

Produce a consolidated and user-friendly review interface for:

- The 22 corrected September editions.
- The six new illustrations.
- The 46 new audio recordings.
- Previously unresolved active runtime media.
- Shared mascot and tutorial assets.
- Rights status and approval evidence.

Prioritize assets actually required by the proposed pilot.

Preserve existing valid review decisions and avoid requiring the owner to repeat completed reviews.

Do not mark unreviewed media as approved.

Prepare clear French-language instructions for qualified educator review, French listening review and supervised PS, MS and GS child testing.

Human review and rights clearance must remain explicit release gates.

## 7. Academic calendar and monthly production readiness

Preserve the approved PS, MS and GS scope and the French Cycle 1 curriculum mapping.

The academic calendar remains based on eligible DRC working days, from September through the configured school-year end.

Review the implications of the current December 2026 date.

Prepare a practical strategy for:

- Current-day activities.
- Late enrollment.
- Optional catch-up.
- Revision of previously published lessons.
- Progressive monthly content publication.
- Grade changes without loss of history.

Do not force children to complete the entire September-to-November backlog before starting current-period learning.

Clearly distinguish the September pilot library from a complete current-date learning schedule.

Prepare the next monthly production work order and the proposed ordering of October, November and December packages.

Do not start bulk production of those packages under this authorization.

## 8. Final independent QA/QC

Codex must independently verify the final candidate and Claude Code's implementation report.

Reuse verified baseline evidence where the relevant component has not changed.

Run focused checks after corrections and one consolidated required regression run on the final candidate.

Close the previously failed PostgreSQL assertion with a successful consolidated test result, rather than reporting only the focused rerun.

Include security, migration, isolation, media integrity, deployment and rollback results.

Do not restart completed design or implementation phases without a justified regression.

## 9. Required deliverables

Produce:

- `docs/v2-phase05c/READINESS.md`
- `docs/v2-phase05c/QA-QC.md`
- `docs/v2-phase05c/PRODUCTION-RUNBOOK.md`
- `docs/v2-phase05c/ROLLBACK-REHEARSAL.md`
- `docs/v2-phase05c/CAPACITY-DECISION.md`
- `docs/v2-phase05c/MEDIA-AND-EDUCATOR-REVIEW.md`
- `docs/v2-phase05c/MONTHLY-CONTENT-PLAN.md`
- A concise Phase 06 deployment authorization proposal.

Update existing canonical project status and handoff documents instead of duplicating historical information.

Provide a clean Git checkpoint and evidence paths.

## 10. Final gate

Issue one of the following independent verdicts:

- PASS
- PASS WITH BLOCKERS
- FAIL

Differentiate technical blockers, owner decisions and qualified human review requirements.

Complete all autonomously resolvable work within this phase.

At completion, provide the owner with one consolidated list of remaining actions, exact local review links and a clear recommendation regarding Phase 06 authorization.

Stop before actual production deployment or activation.
