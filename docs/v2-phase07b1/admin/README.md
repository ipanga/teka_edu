# Phase 07-B.1 · Administration and editorial review (owner §7)

Stream: admin/identity · branch `claude/v2-p07b1-admin` · local only. Evidence below as `file:line` (repo root of the
branch). The evidence was collected by a read-only research pass and spot-checked (policy.ts:15, provision-lib.ts:107,
release-lib.ts:744/758, 0001:175, 0024:81, 0025:687, account/service.ts:38, 0000:158).

## Ground truth

`/admin` is closed **by a constant**: `STAFF_FUNCTIONS_AVAILABLE = false` (`src/server/authz/policy.ts:15`);
`decideStaffArea` never allows (`policy.ts:47-59`); `/admin` and `/api/v1/admin` only render/answer the refused or
« Espace en préparation » state (`src/app/admin/[[...path]]/page.tsx:7`, `src/app/api/v1/admin/[[...path]]/route.ts:5`).
A Superadmin has **no web function**. Every superadmin capability today is an operator CLI. Opening `/admin` would
change a security gate: **not done** (owner decision, below).

## Gap matrix

| Area | Feature | Status | Evidence | Notes |
|---|---|---|---|---|
| Households & enrollment | Parent self-service households, members, grants, invitations | exists (API + family UI) | `src/app/api/v1/households/**`; `src/server/services/invitations.ts:158,242,287,447` (audit) | owner/caregiver scope, `audit_event` |
| | V1 / V2 enrollment by the parent | exists | `src/app/api/v1/children/[childId]/enrollments/route.ts`; `src/server/v2/application/enrollment.ts:354`; RLS `0024:875-910` | |
| | V2 household admission (invite/revoke, ≤5) | CLI only | `scripts/operator/v2-release.ts`; `scripts/v2/release-lib.ts:744,758`; `0026:22` | signed approval files, no `audit_event` row |
| | Staff listing of households / members / children | **missing** | RLS restricts to own membership (`0004:431-474`, `0026:143`) | needs new SQL (SECURITY DEFINER aggregate) + `/admin` opening → owner |
| Roles & permissions | Superadmin grant | CLI only | `scripts/operator/provision-staff.ts`, `provision-lib.ts:92-118` (audit :107) | |
| | Editorial role grant | CLI only | `scripts/operator/provision-editorial.ts`, `provision-editorial-lib.ts:195-218` | |
| | Role revoke | **missing** (column only) | `staff_role_grant.revoked_at` `0000:158`; no tool | operator CLI with audit would fit; owner decision |
| | Staff MFA, recovery, MFA replacement | exists | `0007_*`; `src/app/api/v1/mfa/*`; `scripts/operator/authorize-mfa-replacement.ts` | 8 h / 30 min staff sessions |
| | Suspension / deletion | partial (enforced, no action) | `src/server/actor/actor.ts:134-136`; deletion deferred `src/server/account/service.ts:38` | |
| Academic years & grades | Grade table + activation flag | SQL (migrator) | `teka_v2.grade` `0024:81-85`, guard `0024:443-456` | |
| | Academic years, calendar profiles | SQL + CLI | `0024:92,266`; `0027:59,134,160`; `release-lib.ts:563,633` | |
| | Read-only view for staff | partial → **implemented** | dashboard had calendar months only (`src/server/v2/pilot/programme.ts:21-29`) | now grades, years, calendar versions (below) |
| | Edit UI | missing / out of scope | — | stays an audited operator operation |
| Curriculum & inventory | V1 monthly packages | exists (web + API) | `src/app/pedagogie/page.tsx`, `src/server/editorial/views.ts:79,129` | |
| | V2 lessons per month × grade vs calendar | exists (read-only, fixture DB) | `src/app/pedagogie/pilote/tableau/page.tsx`; `programme.ts:20` | |
| | V2 catalog import | CLI | `scripts/v2/*.ts`, `scripts/curriculum/import.ts` | |
| Media | Inventory and eligibility | partial (read-only) | `tableau/page.tsx` media section; `src/server/v2/pilot/media.ts` | |
| | Media review / rights records UI | **missing** | `teka_v2.media_review` `0024:322` (staff read `0024:868`) | rights approval is human gate G4 → owner |
| | Manifests, backup, history | CLI | `scripts/v2/media-history*.ts`, `scripts/v2/media-backup/` | |
| Editorial review & versioning | V1 package/revision workflow (findings, gates, decide, step-up) | exists | `src/server/editorial/routes.ts:103-175`, `service.ts:175-413`; step-up `0018:952-984` | `audit_event` + workflow events |
| | V2 pilot drafts, validation, editions, corrections | exists (fixture DB) | `src/server/v2/pilot/editorial.ts:845-884`; pages `/pedagogie/pilote`, `/pedagogie/pilote/edition/[id]` | history in `edition_event` (`0025:157`); no `recordAudit`, no step-up |
| | V2 findings / reviewer decisions | missing | V1 only (`service.ts:274,307,365`) | design decision (Phase 06 review) → owner |
| Publication & scheduling | V1 make visible / withdraw / restore | exists | `service.ts:386-413` | step-up |
| | V2 pilot publish / withdraw | exists (fixture) | `editorial.ts:745,787` | owner-only publish |
| | V2 canonical publication, switches, corrections | CLI only | `release-lib.ts:513,589,652,772`; `scripts/v2/publish-correction.ts` | signed approval |
| | Scheduling UI | out of scope | date/slot are fields of an edition | calendar is data |
| Audit & operations | `audit_event` | exists, write-only | `0000:105`; append-only `0001:100-105`; `teka_app` INSERT only `0001:175` | reading it needs a new grant → owner |
| | Cross-edition publication trail | **missing → implemented** | trail only per edition (`editorial.ts:537`) | `/pedagogie/pilote/journal` |
| | Health / ops docs | exists | `src/app/api/health/**`; `docs/v2-phase05b/ops/`, `docs/v2-phase07b/ops/` | |

## Implemented (local, read-only, no new privilege)

Both reuse the existing access of `/pedagogie/pilote`: proxy (`src/proxy.ts`, `decideEditorialPage`) →
`withEditorialPage` (MFA staff session, SQL class, `teka_editorial_roles()`) → `pilotPageState` (pilot gate,
`teka_v2_pilot.staff_roles()`). No new grant, SQL object, route handler or write; no child or household data.

1. **`/pedagogie/pilote/journal`** — publication journal across all editions (published / withdrawn / superseded,
   correction flag, resume policy, reason collapsed when long), newest first, filters by type and class, 100 rows with
   an explicit truncation notice. Other staff are shown by role only (no user id leaves the server).
   `src/server/v2/pilot/journal.ts` (`pilotJournalView`, `parsePilotJournalFilters`), `src/app/pedagogie/pilote/journal/page.tsx`;
   linked from `/pedagogie/pilote`. Data: `teka_v2_pilot.edition_event` under the existing policy `edition_event_staff_read`.
2. **Reference data on `/pedagogie/pilote/tableau`** — grades (active flag), academic years, calendar profile versions
   with release status (`pilotReferenceView`; `teka_v2.grade` / `academic_year` already SELECT-granted, calendar
   versions under their existing RLS).

Tests: `tests/integration/v2-pilot-editorial.test.ts` « 07-B.1 journal and reference views »: parent → page closed
(loader never runs) and proxy **403** on `/pedagogie/pilote/journal` and `/tableau`; Superadmin (staff without an
editorial role) → never `ok`, proxy 403/303; anonymous → sign-in; both editorial roles read; staff ids absent from the
payload; filters and truncation; reference rows. Unit: `parsePilotJournalFilters` in `tests/unit/site-identity.test.ts`.
Browser: parent → 403 « Accès réservé » on `/pedagogie/pilote/journal` (screenshots `parent-refus-journal-*`); axe
(WCAG 2.0/2.1/2.2 A/AA tags) 0 violations on journal, journal filtered, tableau, pilote, edition.

## Needs an owner decision

1. Whether to open `/admin` at all (changes `STAFF_FUNCTIONS_AVAILABLE`, a security gate) and for which first
   read-only views (household/child overview needs a new SECURITY DEFINER aggregate and a reviewed migration).
2. A role-revocation tool (operator CLI with `audit_event`, mirror of the provisioning scripts).
3. Whether staff may read `audit_event` (new grant) or whether the editorial event trails are enough.
4. V2 editorial step-up and `audit_event` for pilot publish/withdraw (V1 has both; the pilot path has neither) before
   any canonical use of the web editor.
5. Media rights/review UI — tied to human gate G4.
6. Staff-only accounts see the family navigation on « Mon compte » (identity README).
