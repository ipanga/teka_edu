# Teka V2 Phase 06: deployment authorization PROPOSAL (not an authorization)

Drafted 2026-12-06. **This is a proposal only.** No authorization exists or is implied. Recommendation today: **HOLD**
until `READINESS.md` §4 blockers are cleared and the open gates of §3 have evidence. Each stage below needs its own explicit owner approval.

## 1. Preconditions (all from `READINESS.md`)

Technical verdict recorded (Claude Code, 2026-12-06: PASS WITH BLOCKERS); blockers B1–B4 of `READINESS.md` §4 fixed and re-verified; G1 to G3 and G7 met; G2 met on the exact V1 image; G4 and G5 recorded by qualified humans; G6 with a
full 14-day series; G8 clean checkpoint.

## 2. Proposed stages, each separately approved

1. **Immutable candidate.** Build once, sign image and media manifest, record digests. No deployment.
2. **Deploy with V2 disabled.** Roll out the signed candidate with every V2 feature off. Verify V1 behaviour unchanged. Roll back if not.
3. **Migration activation, separately.** Pre-deployment encrypted backup verified first; then apply the migrations as its own approved step.
4. **Signed publication.** Calendar, lessons and media, signed, still disabled for families.
5. **Read-only pilot.** At most five invited households; read-only first.
6. **Write activation.** Only after a read-only observation window.

At every stage: revocation and emergency deactivation tested beforehand, rollback target is the exact V1 image, FootRDC has
priority, allocations unchanged unless the pre-registered triggers fire.

## 3. Explicit non-authorizations

This document does not authorize a deployment, a migration, a feature activation, a signing-key use, a live infrastructure
change or a change to SportRDC. Approval of one stage does not approve the next.

## 4. Approval record (blank)

| Stage | Owner decision | Date | Candidate digest |
| --- | --- | --- | --- |
| 1 to 6 | `[ none ]` | | |
