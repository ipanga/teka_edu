# Architecture (Phase 2B proposal)

> **Current status (2026-10-26):** accepted by the owner with Phase 2B (documented limitations; the blockers in the report §18 stay open until implemented and tested). **Phase 3A is authorised** and implements the local foundation, database and authentication from these documents; versions are still to be verified on a real lockfile. The "Phase 3 is not authorised" banner of [PHASE3_IMPLEMENTATION_HANDOFF.md](PHASE3_IMPLEMENTATION_HANDOFF.md) and the note below are delivery-time history, kept as written.
>
> Draft prepared 2026-10-25 for Codex review and owner acceptance. **Nothing here is implemented**; no package was installed. Product and UX side: [`../design/README.md`](../design/README.md#phase-2b-family-accounts-superadmin-and-pwa). Report: [`../../TEKA_EDU_PHASE2B_FAMILY_AND_SUPERADMIN_REPORT.md`](../../TEKA_EDU_PHASE2B_FAMILY_AND_SUPERADMIN_REPORT.md).

| Document | One-line scope |
|---|---|
| [APPLICATION_ARCHITECTURE.md](APPLICATION_ARCHITECTURE.md) | One proportionate Next.js app on the existing Web VPS + a new database on the existing DB VPS; candidate versions and their verification limits |
| [DATABASE_CONCEPTUAL_MODEL.md](DATABASE_CONCEPTUAL_MODEL.md) | Entities, composite tenant keys, constraints, indexes, transactions, deletion, RLS |
| [RBAC_AND_PERMISSION_MATRIX.md](RBAC_AND_PERMISSION_MATRIX.md) | Global vs household roles, decision order, resource × action matrix |
| [AUTHENTICATION_SECURITY.md](AUTHENTICATION_SECURITY.md) | Better Auth usage, plugin decisions (Admin/Organization excluded, 2FA adopted, passkey candidate), sessions, MFA, step-up, abuse protection |
| [MULTI_TENANT_DATA_ISOLATION.md](MULTI_TENANT_DATA_ISOLATION.md) | Isolation invariants and layers, negative tests N1–N22, privacy prerequisites, retention |
| [ADMIN_API_CONTRACTS.md](ADMIN_API_CONTRACTS.md) | `/api/v1` conventions and contracts for family, account, Superadmin and editorial workflows |
| [API_FIRST_AND_PWA_STRATEGY.md](API_FIRST_AND_PWA_STRATEGY.md) | Shared service layer for future Flutter; PWA install, cache allow-list, update and offline rules |
| [PHASE3_IMPLEMENTATION_HANDOFF.md](PHASE3_IMPLEMENTATION_HANDOFF.md) | Recommended Phase 3 sequence, carry-over artefacts, decisions to confirm (Phase 3 not authorised) |

Policies are stated once and linked elsewhere: metric definitions live in the design documents, permissions in the RBAC matrix, and suppression in the analytics document.
