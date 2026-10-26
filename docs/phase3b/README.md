# Phase 3B — runbook (batches 3B.1 and 3B.2)

> **Status (2026-10-26): batches 3B.1 (`BATCH_3B1_PASS_TO_PROCEED_3B2`) and 3B.2 (`BATCH_3B2_PASS_TO_PROCEED_3B3`, source `aaee38d4…`) independently verified by Codex after corrections (batch1-fix-02, batch2-fix-02/03/04). Evidence: [`evidence/INDEX.md`](evidence/INDEX.md); batch record: [`CURRENT_BATCH.md`](CURRENT_BATCH.md).** Codex PASS is an internal review, not owner acceptance. Phase 3B is **not** complete: 3B.3 (account settings, staff MFA, comprehensive regression; it starts with the pinned Better Auth source-note gate) is pending. The change set is staged for Codex's index review; nothing is committed or pushed yet; no remote CI run exists for 3B. The consolidated Phase 3B report is written only after the three batches.

| Document | Content |
|---|---|
| [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) | Plan of the three batches (approved by Codex with refinements) and the as-built deltas of 3B.1 (§2.8) and 3B.2 (§3.4) |
| [`CURRENT_BATCH.md`](CURRENT_BATCH.md) | Batch 3B.2: what was built, verification results, findings corrected during the batch, open points for Codex; the 3B.1 record below it |
| [`DATABASE.md`](DATABASE.md) | Migrations 0003–0006, tables, composite tenant keys, invariants, roles, row-level security, request and invitation contexts |
| [`SECURITY.md`](SECURITY.md) | Threat model and trust boundary of RLS and the request context, cookies (incl. the invitation handoff), display household, invitations, test fixtures |
| [`API.md`](API.md) | `/api/v1` child, enrollment, display-household, invitation, member and grant contracts |
| [`evidence/INDEX.md`](evidence/INDEX.md) | Codex's 3B.1/3B.2 receipts and actual browser captures (byte-exact copies, dated provenance) |

## Isolated local stack (`teka-edu-phase3b`)

The accepted Phase 3A stack (`teka-edu-phase3a`: 127.0.0.1 ports 3000 / 5433 / 8025 / 1025, `.env`, volumes `teka-edu-phase3a-*`, its images) is **never** touched. Phase 3B runs the **same services and pinned images** through a Compose override, with its own project, env file, ports and volumes:

| | Phase 3B |
|---|---|
| App | <http://localhost:3001> (127.0.0.1 only) |
| PostgreSQL 17.11 | 127.0.0.1:5434 (separate cluster; owns the new `teka_authz` role) |
| Mailpit UI / SMTP | <http://localhost:8026> / 127.0.0.1:1026 |
| Volumes | `teka-edu-phase3b-pgdata`, `teka-edu-phase3b-node-modules` (re-declared in `compose.phase3b.yaml`: `compose.yaml` hard-codes the 3A names) |
| Env file | `.env.phase3b` (git-ignored, mode 0600, generated, refuses to overwrite) |
| Cookies | prefix `teka3b` (`teka3b.session_token`, `teka3b.display_household`, and from 3B.2 `teka3b.invitation` on the single path `/api/v1/invitations`): cookies are host-scoped, not port-scoped, so 3A (`teka.`) and 3B can never overwrite each other |

Every command names the project, the env file and both Compose files:

```sh
node scripts/setup-env.mjs --phase3b          # once; prints variable names only
docker compose -p teka-edu-phase3b --env-file .env.phase3b -f compose.yaml -f compose.phase3b.yaml up -d --build
docker compose -p teka-edu-phase3b --env-file .env.phase3b -f compose.yaml -f compose.phase3b.yaml --profile tools run --rm tools npm ci --engine-strict
```

All Node work runs in the 3B `tools` container (Node 24.22.1, dependencies in the 3B volume); the host `node_modules/` stays empty. Prefix each check below with the `docker compose … --profile tools run --rm tools` command above:

| Check | Command |
|---|---|
| Typecheck / lint | `npm run typecheck`, `npm run lint` |
| Unit | `npm run test:unit` |
| Integration (real PostgreSQL 17, RLS as `teka_app`) | `npm run test:integration` |
| Production build, then E2E (real Next server, disposable DB, Mailpit, Chromium) | `npm run build`, then `npm run test:e2e` (or `npm run test:e2e -- tests/e2e/invitations.spec.ts`) |
| Apply new migrations to the 3B dev database (additive; no reset) | `docker compose … up -d --build --no-deps migrate`, then `… up -d --build --no-deps app` |
| Dependency audit | `npm audit`, `npm audit --omit=dev` |
| Schema drift | `npx drizzle-kit generate --name drift_check` must answer "No schema changes" (and write nothing) |
| Pedagogy baseline (host Python, read-only) | `python3 tools/pedagogy/pedagogy.py check --require-sources` |

`tools/design2b/model_check.mjs` is never run inside the repository (it overwrites accepted evidence).

## Files added or changed by batch 3B.1 (overview)

- Database: `src/server/db/schema/children.ts`, `household.ts` (one new candidate key), migrations `0003_children_enrollments_grants.sql` (generated, reviewed) and `0004_rls_context_and_policies.sql` (hand-written), their snapshots, two appended journal entries; `scripts/db/roles.ts` (`teka_authz`).
- Request context and actor: `src/server/db/context.ts`, `src/server/actor/actor.ts` (identity / actor split), `src/server/http/route.ts`, `src/server/pages/{actor,family,children}.ts`, `src/proxy.ts`.
- Domain: `src/server/services/children.ts`, `src/server/authz/policy.ts` (child decisions), `src/shared/contracts/children.ts`, problem codes, French messages, cookie namespace `src/server/config/cookies.ts`.
- API: `src/app/api/v1/households/[householdId]/children/**`, `src/app/api/v1/children/[childId]/**`, `src/app/api/v1/display-household`.
- UI (Direction A, existing tokens/components): `src/app/app/page.tsx` (« Mes enfants »), `src/app/app/enfants/**`, `src/components/children/*`, `src/components/shell/{AppShell,HouseholdSwitcher,DisplayAlign}.tsx`, ported component styles in `globals.css`.
- Tests: `tests/integration/rls/{context,roles,isolation}.test.ts`, `children.test.ts`, `migrations.test.ts`, helpers `rls.ts` / `scenario.ts`; `tests/unit/children.test.ts`; `tests/e2e/children.spec.ts`, `audit.ts`; Phase 3A tests adapted for FORCE RLS with provenance comments.
- Stack and CI: `compose.phase3b.yaml`, `scripts/setup-env.mjs --phase3b`, `.github/workflows/quality.yml` (trigger `codex/phase3b*`, children E2E).
- Correction batch1-fix-02: `src/server/services/mutation.ts` (guarded writes, `MutationAborted`), `children.ts` / `households.ts` / `idempotency.ts` (every write checked), `src/server/http/{route,results}.ts` (typed refusal at the transaction boundary), `src/server/pages/{display,family}.ts` (no remembered-household fallback), child page headers and the add form's year field; tests `tests/integration/mutation-revocation.test.ts`, `tests/unit/mutation-guard.test.ts`, the HTTP race in `tests/e2e/children.spec.ts` (+ `fixtureHoldLock` in `support.ts`).

## Files added or changed by batch 3B.2 (overview)

- Database: `src/server/db/schema/invitations.ts` (new), `household.ts` (membership `invitation_id`, `version`), migrations `0005_invitations_and_membership_links.sql` (generated, reviewed) and `0006_invitation_rls_context_and_grants.sql` (hand-written), their snapshots, two appended journal entries (0000–0004 unchanged).
- Server: `src/server/services/{invitations,members,rate-limit,ids}.ts` (new), `mutation.ts` (`HouseholdRefusal`, `writeExactly`), `src/server/invitations/{token,http}.ts` (new), `src/server/db/context.ts` (`bindInvitationToken`), `src/server/http/{route,results,problem}.ts` (`AfterCommit`, per-adult `limit`, `serviceResponse`), `src/server/auth/{mailer,instance}.ts` (invitation e-mail, shared `getMailer`), `src/server/config/cookies.ts` (`teka3b.invitation`), `src/server/pages/{display,family}.ts` and `src/proxy.ts` (display hint, R44), `src/shared/{contracts/invitations,links}.ts` (new), problem codes and French copy.
- API (new): `src/app/api/v1/invitations/{handoff,handoff/clear,preview,accept}`, `src/app/api/v1/households/[householdId]/{invitations,invitations/[invitationId]/revoke,members,members/[membershipId],members/[membershipId]/grants,members/me/leave}`.
- UI: `src/app/app/foyer/page.tsx` (« Mon foyer »), `src/app/(public)/invitation/{page,ouvrir/page}.tsx`, `src/components/household/*`, `src/components/invitations/*`, `src/components/ui/ConfirmDialog.tsx`, `src/components/shell/{AppShell,HouseholdSwitcher}.tsx` (context-bearing links, acknowledged switch), `DisplayAlign.tsx` removed, family pages pass their `?foyer=` hint, sign-in/sign-up/verification return to the invitation (fixed allowlist), ported member/invitation styles in `globals.css`.
- Tests: `tests/integration/invitations.test.ts`, `tests/integration/rls/invitations.test.ts`, `tests/unit/invitations.test.ts`, `tests/e2e/invitations.spec.ts` (new); extended `migrations`, `rls/roles`, `database`, `rls/isolation`, `unit/{children,mutation-guard}`, `e2e/{children,journey,visual-a11y}` (exact inventories and URLs that now include the new tables and the display hint), helpers `auth-harness.ts`, `e2e/{support,audit}.ts`.
- CI: `.github/workflows/quality.yml` runs `tests/e2e/invitations.spec.ts` too.
