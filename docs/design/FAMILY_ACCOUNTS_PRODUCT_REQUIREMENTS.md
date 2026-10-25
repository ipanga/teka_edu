# Family accounts: product requirements (Phase 2B, draft)

> **Status:** Phase 2B design draft, prepared 2026-10-25 by Claude Code CLI under Codex orchestration. Pending Codex review and owner acceptance. Nothing here is implemented. Prototype: `prototypes/phase2b/` ([review hub](../../prototypes/phase2b/index.html)). Index of Phase 2B documents: [README.md](README.md#phase-2b-family-accounts-superadmin-and-pwa).

## 1. What changed and why

The owner reviewed the Phase 2 package and introduced eight mandatory requirements before Phase 3. Phase 2B is limited to design and architecture (owner authorisation, 2026-10-25):

| # | Owner requirement | Where it is designed |
|---|---|---|
| R1 | Public parent registration and secure authentication | [AUTHENTICATION_AND_ONBOARDING_UX.md](AUTHENTICATION_AND_ONBOARDING_UX.md), [AUTHENTICATION_SECURITY.md](../architecture/AUTHENTICATION_SECURITY.md) |
| R2 | Private family workspaces | [HOUSEHOLD_AND_CHILD_PROFILES.md](HOUSEHOLD_AND_CHILD_PROFILES.md), [MULTI_TENANT_DATA_ISOLATION.md](../architecture/MULTI_TENANT_DATA_ISOLATION.md) |
| R3 | Several individually managed child profiles per family | [HOUSEHOLD_AND_CHILD_PROFILES.md](HOUSEHOLD_AND_CHILD_PROFILES.md) |
| R4 | Persistent child-specific history and statistics | [INDIVIDUAL_PROGRESS_AND_STATISTICS.md](INDIVIDUAL_PROGRESS_AND_STATISTICS.md) |
| R5 | Optional invitations for additional caregivers | [HOUSEHOLD_AND_CHILD_PROFILES.md](HOUSEHOLD_AND_CHILD_PROFILES.md#4-caregivers-invitations-and-child-grants) |
| R6 | Complete Superadmin interface | [SUPERADMIN_PRODUCT_REQUIREMENTS.md](SUPERADMIN_PRODUCT_REQUIREMENTS.md), [SUPERADMIN_DASHBOARD_AND_ANALYTICS.md](SUPERADMIN_DASHBOARD_AND_ANALYTICS.md) |
| R7 | Separate pedagogical administration | [ADMINISTRATION_UX.md](ADMINISTRATION_UX.md#3-pedagogical-administration-pedagogie), [RBAC_AND_PERMISSION_MATRIX.md](../architecture/RBAC_AND_PERMISSION_MATRIX.md) |
| R8 | API architecture ready for future Flutter apps | [ADMIN_API_CONTRACTS.md](../architecture/ADMIN_API_CONTRACTS.md), [API_FIRST_AND_PWA_STRATEGY.md](../architecture/API_FIRST_AND_PWA_STRATEGY.md) |

Owner decisions recorded in the same instruction:
- Web application + PWA is the approved delivery strategy (no native app now).
- Direction A « L'Atelier clair » is the owner-preferred foundation for this iteration. It remains subject to final owner acceptance.
- The initial architecture is owner-selected, subject to compatibility verification ([APPLICATION_ARCHITECTURE.md](../architecture/APPLICATION_ARCHITECTURE.md)).

## 2. Superseded Phase 2 assumptions (stated, not silently rewritten)

The ten Phase 2 design documents are kept byte-for-byte as historical artifacts. The following of their assumptions are **superseded** by the owner's 2026-10-25 instruction:

| Phase 2 assumption | Phase 2B replacement |
|---|---|
| Exactly two profiles, identified by level (DEMO-PS / DEMO-GS); a two-segment PS/GS switcher | Any reasonable number of children per household. Each child has a stable unique `child_id`; the level lives in a separate, changeable enrollment (`enrollment_id`). **A level is never a child identity.** |
| No preferred name on the profile ("no name, photo or birthdate", handoff §data contracts) | Each child has a **private preferred (usage) name or nickname**, visible only to authorised adults of the household. Still no surname, birthdate, photo, school or address |
| A single family, with access implied | Public parent registration, private households, memberships, caregiver invitations with explicit per-child grants |
| "Administration" = monthly content approval simulation inside the parent app | Two separate shells: `/admin` (Superadmin, platform) and `/pedagogie` (editorial). The old Phase 2 admin route is unchanged in its own historical prototype |

Everything else in the Phase 2 package still applies: pedagogy, design tokens, the lesson flow, calendar facets and the observation rules. One example is that completion never creates an observation.

## 3. Users and scopes

| Who | Account? | Scope |
|---|---|---|
| Parent / guardian who registers | Yes, own adult account | Owner of the household they create |
| Other caregiver (second parent, grandparent, babysitter) | Yes, own adult account, joins by invitation | Only the children explicitly granted (default: none), read or read + record |
| Child | **No account** | A profile managed by adults |
| Superadmin | Adult account provisioned out of band, MFA | Platform operations; **no** automatic access to children's records |
| Pedagogical administrator | Adult account with a granted staff role, MFA | Curriculum content; no family data |
| Project / editorial owner | A capability held by the project owner, MFA | Final acceptance of monthly packages. Distinct from any household owner |

The same adult may hold several of these at once, for example a household owner who is also a caregiver elsewhere. Every action is authorised in its own scope ([RBAC_AND_PERMISSION_MATRIX.md](../architecture/RBAC_AND_PERMISSION_MATRIX.md)).

## 4. Functional requirements (parent side)

A parent can:
1. Register with an e-mail address and a password, verify the address, sign in and out, recover a forgotten password ([AUTHENTICATION_AND_ONBOARDING_UX.md](AUTHENTICATION_AND_ONBOARDING_UX.md)).
2. Create a household during onboarding.
3. Add any reasonable number of children: preferred name, level (PS or GS), academic year, optional child-specific start date.
4. Switch between children; each child has its own today, history and statistics.
5. Review individual progress and history ([INDIVIDUAL_PROGRESS_AND_STATISTICS.md](INDIVIDUAL_PROGRESS_AND_STATISTICS.md)).
6. Edit permitted profile fields; change level or year (new enrollment, history preserved).
7. Archive (reversible) or delete (privacy deletion, irreversible after a grace period) a profile.
8. Invite another adult with their own account and choose which children they may see or record for.
9. Manage their account: password, second factor (optional for parents), sessions and devices, export, deletion.
10. Install the web app on a phone or tablet ([API_FIRST_AND_PWA_STRATEGY.md](../architecture/API_FIRST_AND_PWA_STRATEGY.md#4-pwa-strategy)).

Non-goals: child logins, social features, rankings, streaks, comparison between siblings, ads, third-party tracking.

## 5. Data minimisation rules

- Child: preferred name (≤ 40 characters, no digits sequence or "@"), level via enrollment, academic year, nullable start date, optional English-support step. Nothing else.
- Adult: e-mail, password (stored only as a library-computed hash), optional display name, sessions (coarse device label, last activity date).
- Observations and notes are private household data. The free-text note asks for no names or personal details.
- No real child data ever enters Git, prompts, logs, evidence or fixtures. The prototype uses invented names and the reserved `exemple.test` domain only.

## 6. Acceptance criteria for the design (Phase 2B)

| Criterion | Evidence |
|---|---|
| 18 required views exist with relevant states | Hub + `docs/design/evidence/phase2b/self/` |
| Two same-level siblings have distinct identities and histories | Fixtures Mila/Noé (PS); QA `flow.progress_stats_*`; model `stats.siblings_disjoint` |
| Another household is isolated even with a same-level child (Sami, PS) | QA `flow.isolation_and_grants_ui`; model `isolation.*` |
| Caregiver allow-list defaults to none | QA `flow.invitation_default_none_revoke`; model `grants.*` |
| Persistent prototype label on every view | QA `matrix.persistent_prototype_label` |

These are **design** criteria for static prototypes and a reference model. They are not tests of a backend, which does not exist yet.
