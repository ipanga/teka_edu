# Phase 3 implementation handoff (Phase 2B proposal)

> **Phase 3 is not authorised.** This document prepares it and starts nothing. Reuse the decisions, contracts and tests, **not the prototype code** (static HTML/JS, throwaway). The Phase 2 handoff ([DESIGN_TO_IMPLEMENTATION_HANDOFF.md](../design/DESIGN_TO_IMPLEMENTATION_HANDOFF.md)) still applies, except for the superseded points listed in [FAMILY_ACCOUNTS_PRODUCT_REQUIREMENTS.md](../design/FAMILY_ACCOUNTS_PRODUCT_REQUIREMENTS.md#2-superseded-phase-2-assumptions-stated-not-silently-rewritten).

## 1. Recommended sequence (each step reviewable on its own)

| Step | Content | Exit criteria |
|---|---|---|
| 0 | Re-verify versions and advisories; create the lockfile; decide TypeScript line (7.x if Next supports it, else latest supported) | Lockfile + advisory report reviewed by Codex |
| 1 | Repository scaffold: Next.js App Router, TS, Tailwind with Direction A tokens, lint, Vitest, Playwright, axe-core, Docker Compose with local PostgreSQL, CI (typecheck, lint, unit, e2e, axe, contrast, migration dry-run) | Green CI on an empty app; no production access |
| 2 | Database foundation: Drizzle schema for identity, household and curriculum zones, composite tenant FKs, day-binding PK, append-only grants, owner trigger; RLS policies + role separation | Migration review; RLS tests incl. pooled-connection rollback (N12) |
| 3 | Authentication: library at `/api/v1/auth`, e-mail + password, verification, reset, sessions (cookie cache off), 2FA for staff, step-up proof, rate limits (DB), disabled native endpoints that bypass policy | Auth integration tests ([AUTHENTICATION_SECURITY.md](AUTHENTICATION_SECURITY.md#10-verification-limits)) |
| 4 | Actor + authorisation service: port `M.can()`, the invitation and step-up rules and the 75 reference cases (and Codex's 64 independent cases in `docs/design/evidence/phase2b/codex/scripts/`) to server tests; deny by default | Unit + negative tests N1–N22 ([MULTI_TENANT_DATA_ISOLATION.md](MULTI_TENANT_DATA_ISOLATION.md#3-negative-security-tests-planned-for-phase-3)) |
| 5 | Households, children, enrollments, invitations, grants (API + UI) | Contract tests for §4–5 of [ADMIN_API_CONTRACTS.md](ADMIN_API_CONTRACTS.md); E2E onboarding at 4 viewports |
| 6 | Learning sessions, events, observations, statistics; load accepted Phase 1 data (calendar, competencies) read-only | Statistics reproduce the fixture expectations (Mila 4/3/12/75, Noé 2/0/4/25) from seeded fictional rows |
| 7 | Account settings: sessions/devices, 2FA (parents optional), export job, deletion with grace, purge jobs; native library self-delete / 2FA / recovery routes disabled or gated | Export contains no secrets; purge and ledger tests; direct native-route calls refused for staff |
| 8 | Superadmin: users, households, actions with step-up/reason/audit/concurrency, config, audit view | Guards: self, last qualified Superadmin (concurrent test), no child data in responses |
| 9 | Aggregates: definitions, versioned release job with cutoff, suppression (k, partition, both-sided cross-grain), exact-subtraction audit gate (fail closed), joint/delta gate across versions, API + CSV from one release | Port the release cases (incl. Codex's 3-month and cohort counterexamples); property tests; CSV scan; review of the policy with real volumes |
| 10 | Editorial: packages, revisions, gates, owner decision binding (no automatic next month) | Decision bound to the presented revision; a new revision invalidates it |
| 11 | PWA: manifest, icons, allow-list service worker, update deferral, offline notice | No private response in caches (automated cache inspection) |
| 12 | Accessibility and device pass: axe-core, a screen reader (VoiceOver/TalkBack), real iPhone Safari + Android Chrome, native zoom/text scaling | Findings fixed or recorded as risks |

Real monthly lessons (Phase 4), privacy/legal prerequisites and production (Phase 6) remain separately gated.

## 2. Carry-over artefacts

| Artefact | Use |
|---|---|
| `prototypes/phase2b/shared/model.js` | Executable statement of the authorisation, statistics, idempotency and suppression rules; port the logic, keep the cases |
| `tools/design2b/model_check.mjs` | 75 cases to translate into server unit tests |
| `tools/design2b/qa.mjs` | Flow assertions to port to Playwright (fixed viewports, viewport-only captures, focus, reflow 320, reduced motion, storage hygiene) |
| `prototypes/phase2b/shared/fixtures.js` | Fictional seed scenarios (households A/B/C, Mila/Noé/Imani/Kito/Sami, platform population). **Never seed production** |
| French copy in `prototypes/phase2b/*/app.js` | Parent and admin wording; still needs the linguistic review of the monthly protocol for lesson text |

## 3. Decisions to confirm (with the owner, at Phase 3 start)

These are not Phase 2B gates; they can be answered in the owner's single review.
1. Session lifetime for parents (proposed 14 days sliding) and staff (8 h / 30 min).
2. Retention proposals (7-day grace, 35-day backups, 12-month audit, 30-day IP prefixes).
3. Suppression threshold k = 10 households (proposal) and whether the conservative column rule is kept.
4. Back-dating window for actual dates (14 days proposed).
5. Whether staff passkeys are required at launch or after the TOTP baseline.
6. The legal and regulatory prerequisites in [MULTI_TENANT_DATA_ISOLATION.md](MULTI_TENANT_DATA_ISOLATION.md#5-privacy-and-child-data-requirements-production-prerequisites) (owner + qualified adviser).

## 4. Known limitations carried forward

Chromium-only visual QA; no screen reader, real device, Safari, Firefox, native zoom or OS text scaling; no axe-core run; no backend, so every security property is designed and simulated, not tested; candidate versions only; dated infrastructure facts ([RISKS.md](../RISKS.md)).
