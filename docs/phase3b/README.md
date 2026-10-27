# Phase 3B — runbook (batches 3B.1, 3B.2 and 3B.3)

> **Status (2026-10-27, batch3-final-docs-stage-01): source CI run 40471883176 on `ae5fce2` SUCCEEDED. Final verdict PASS WITH BLOCKERS (local development); not owner-accepted.**
>
> - **Source CI:** run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) (job 122080695898) on exact `ae5fce2` completed with `success`, all 21 steps: unit 278, real-PG integration 388 (3420 registered, 0 hits), integration privacy gate 36 (18 + 18), build, remote E2E 60 (1922 registered, 0 hits) ([Root receipt](evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json)). The CI E2E list excludes the 12 global visual cases and the pinned-PDF hashes are skipped; run `npm run test:e2e` locally for the full 72.
> - All authorised 3B local features and QA are complete. Mandatory pre-production gates remain; staff functions stay disabled.
> - **Next:** Root's review of the staged documentation index, the documentation commit and its CI (verified by Root), owner review. Phase 3C and production are not authorised.
>
> **Earlier status (2026-10-27, batch3-rate-storage-final-package-00; history): repair-head CI FAILED; rate-limit storage corrected, locally QA-passed, committed and pushed as `ae5fce2`. Final verdict then PENDING the actual source CI result (since succeeded, above).**
>
> - **Failed repair-head run.** Run [40459158973](https://github.com/ipanga/teka_edu/actions/runs/40459158973) on `5173dbc` (job 122039407453) completed with `failure`. Unit 276 passed. Integration ran 370 passed / 1 failed of 371: concurrent verification got five 500s after 23505 → 25P02 on `auth_rate_limit`. Build, privacy gate and E2E were skipped. Not rerun.
> - **Findings (all P2):**
>   - B3-RATE-LIMIT-FIRST-INSERT-RACE (the cause);
>   - B3-NATIVE-RATE-KEY-SECRET (raw reset bearer in the rate key);
>   - B3-NATIVE-RATE-CLEANUP (table-wide prune erased domain counters and could deadlock).
> - **Correction:** current source **`7eb0fffc…`**, 298 files. It changes `src/server/auth/{auth,http}.ts`, adds the new `src/server/auth/rate-storage.ts` and the new `tests/integration/auth-rate-limit-race.test.ts` (17), and updates `account.test.ts`, `auth-flows.test.ts` and `policy-and-http.test.ts`. There is no schema, migration, dependency or env change. **Committed as `ae5fce2`** (parent `5173dbc`, tree `89f34270…`, exactly these 7 paths) after Root's actual-index review, and pushed normally; Root verified the GitHub head and an empty index.
> - **Root's final local QA on `7eb0fffc…`: PASS:** type, lint, build, unit 278, real-PG 388, privacy gate 36, a single full E2E run of 72 (0 skipped / flaky / unexpected; 1929 registered, 0 hits), 216 fresh a11y audits, storage and race probes, cleanup and preservation.
> - **Source CI (then):** run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) on `ae5fce2` was in progress at Root's last read; no pass was inferred then (since succeeded, above).
> - **Runtime.** The published B app is now image `f51c6832…` / container `4bd0ded2…`, built from `7eb0fffc…`: app recreated only, B tables unchanged. Root's runtime check 10/10, actual HTTP 8/8 and account review PASS. The 2 legacy raw-key `auth_rate_limit` dev rows remain **inert and unpurged** (R31).
> - **Inspecting rate rows.** Native bucket keys are now opaque (`native:v1:<64 hex>`), so rows cannot be read by path in SQL. Compare against `nativeRateKey('<ip>|<path>')` from `src/server/auth/rate-storage.ts`. `teka:` domain keys are unchanged.
> - **Evidence:** [`evidence/codex/batch3-rate-storage/`](evidence/codex/batch3-rate-storage/) with [`evidence/B3_RATE_STORAGE_COPY_MANIFEST.json`](evidence/B3_RATE_STORAGE_COPY_MANIFEST.json).
> - **Pending then:**
>   1. the actual result of CI run 40471883176 on `ae5fce2` (Root's receipt; since received: success);
>   2. Root's review of the documentation index;
>   3. the documentation commit and its CI;
>   4. owner review.
>
>   **Not owner-accepted.** Phase 3C and production are not authorised.
>
> **Earlier status (2026-10-27, batch3-package-final-docs-02; history):** the 3B.3 correction passed Root's fresh full QA and was committed as `5173dbc`; its CI run was then in progress (it later FAILED, see above).
>
> - **Failed run (history).** Run [40453505332](https://github.com/ipanga/teka_edu/actions/runs/40453505332) on `e1808ea` completed with `failure`. Unit 268, integration 371 and build passed; the integration privacy gate failed 13 of 14 checks; E2E did not run. It is not rerun, and no pass is claimed.
> - **Finding** B3-CI-GITHUB-ANNOTATION-REDACTION (P2, test privacy / CI blocker). The observed exposure was a NONSECRET sentinel only; the gap could have affected credential-bearing failed assertions. No real credential leak was observed or is claimed.
> - **Correction:** `scripts/e2e/redaction.ts`, `scripts/test/integration-privacy-gate.ts` and `tests/unit/redaction.test.ts` only. Then-current source: 296 files, `151ee638…`.
> - **Root's fresh full QA on `151ee638…`: PASS (history).** Typecheck, lint and build; unit 276; real-PG 371; single full E2E 72 (0 skipped / flaky / unexpected); 216 a11y; NONSECRET privacy controls; preservation; cleanup.
> - **Repair commit** `5173dbc9d1fe85b049e3ea428062adfb52a506ae`, pushed normally. CI run 40459158973 was then in progress (superseded: FAILED).
> - **Evidence:** [`evidence/codex/batch3-correction/`](evidence/codex/batch3-correction/) with [`evidence/B3_CORRECTION_COPY_MANIFEST.json`](evidence/B3_CORRECTION_COPY_MANIFEST.json).
> - **Runtime (then).** The B app `d95ad370…` / `984d31f4…` (built from `2ab86882…`) was kept for `151ee638…`, because the runtime was identical (superseded: replaced by `f51c6832…`).
> - **Test commands.** `npm run test:privacy-gate:integration` now runs both reporter environments itself. The Playwright gate is unchanged.
>
> **Earlier status (2026-10-27, batch3-docs-ci-history-00):** run 40453505332 had failed. The correction was not yet committed, and Root's full regression, the repair commit and its CI were pending; all were later done, and the repair-head CI FAILED, as above.
>
> The status note below is earlier history; its "in progress" CI wording is superseded (that run failed).
>
> **Earlier status (2026-10-27, batch3-package-final-docs-01): Root's final source/UI QA is complete, and the local Phase 3B implementation passes it.** The 3B.3 implementation is committed as `e1808ea4fb07b1bc6b6669ecf5b8fdcfdcd815e8` (parent `4fa3755`) and pushed normally. Its exact-head CI run [40453505332](https://github.com/ipanga/teka_edu/actions/runs/40453505332) was **IN PROGRESS** when this was written; no result is claimed.
>
> - Final source: 296 files, `2ab86882…`.
> - Final B app: image `d95ad370…`, container `984d31f4…`.
> - Root's results: one full E2E run of 72 tests with 0 skipped/flaky/failed; unit 268; real-PG 371 (from the `86ec` snapshot, reused by hash identity); 216 a11y audits; manual review at four widths.
> - Evidence: the [3B.3 section of `evidence/INDEX.md`](evidence/INDEX.md#batch-3b3-final-root-qa-source-2ab86882).
>
> The documentation commit and its own CI follow, then owner review. **Not owner-accepted.** Phase 3C and production are not authorised. The status note below is earlier history.
>
> **Earlier status (2026-10-27): Phase 3B is in final verification — not complete, not owner-accepted.** 3B.1 + 3B.2 are committed as `4fa3755` and pushed (remote CI run 40368130811 `success`). 3B.3 (account settings, staff MFA; migrations 0007 + 0008) is implemented and uncommitted: Codex verified the backend and its isolated publication and ran actual HTTP probes I1–I6 (PASS); UI built; final source frozen (296 files, `54ec4e80…`). Pending: Codex's full 72-case E2E and browser QA, the reviewed commit, push and exact-head CI. Batch record: [`CURRENT_BATCH.md`](CURRENT_BATCH.md); MFA design and as-built: [`BETTER_AUTH_2FA_REVIEW.md`](BETTER_AUTH_2FA_REVIEW.md); draft report: [`../../TEKA_EDU_PHASE3B_CHILDREN_HOUSEHOLDS_AND_SECURITY_REPORT.md`](../../TEKA_EDU_PHASE3B_CHILDREN_HOUSEHOLDS_AND_SECURITY_REPORT.md). In addition to the commands below, `npm run test:privacy-gate` and `npm run test:privacy-gate:integration` run the test-artifact privacy gates (the Playwright gate also runs first inside `npm run test:e2e`).
>
> **Earlier status (2026-10-26): batches 3B.1 (`BATCH_3B1_PASS_TO_PROCEED_3B2`) and 3B.2 (`BATCH_3B2_PASS_TO_PROCEED_3B3`, source `aaee38d4…`) independently verified by Codex after corrections (batch1-fix-02, batch2-fix-02/03/04). Evidence: [`evidence/INDEX.md`](evidence/INDEX.md); batch record: [`CURRENT_BATCH.md`](CURRENT_BATCH.md).** Codex PASS is an internal review, not owner acceptance. Phase 3B is **not** complete: 3B.3 (account settings, staff MFA, comprehensive regression; it starts with the pinned Better Auth source-note gate) is pending. The change set is staged for Codex's index review; nothing is committed or pushed yet; no remote CI run exists for 3B. The consolidated Phase 3B report is written only after the three batches.

| Document | Content |
|---|---|
| [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) | Plan of the three batches (approved by Codex with refinements) and the as-built deltas of 3B.1 (§2.8) and 3B.2 (§3.4) |
| [`CURRENT_BATCH.md`](CURRENT_BATCH.md) | Batch 3B.2: what was built, verification results, findings corrected during the batch, open points for Codex; the 3B.1 record below it |
| [`DATABASE.md`](DATABASE.md) | Migrations 0003–0006, tables, composite tenant keys, invariants, roles, row-level security, request and invitation contexts |
| [`SECURITY.md`](SECURITY.md) | Threat model and trust boundary of RLS and the request context, cookies (incl. the invitation handoff), display household, invitations, test fixtures |
| [`API.md`](API.md) | `/api/v1` child, enrollment, display-household, invitation, member and grant contracts |
| [`evidence/INDEX.md`](evidence/INDEX.md) | Codex's 3B.1/3B.2 receipts and actual browser captures (byte-exact copies, dated provenance); since 2026-10-27 also the 3B.3 final Root QA receipts, a11y results and 19 manual screenshots ([`evidence/B3_COPY_MANIFEST.json`](evidence/B3_COPY_MANIFEST.json)) |
| [`BETTER_AUTH_2FA_REVIEW.md`](BETTER_AUTH_2FA_REVIEW.md) | Pinned Better Auth 1.7.13 two-factor source note, the Codex-gated 3B.3 design and its as-built record (§13) |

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
