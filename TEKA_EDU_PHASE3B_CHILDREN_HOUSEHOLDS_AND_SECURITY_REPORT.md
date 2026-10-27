# TEKA_EDU_PHASE3B_CHILDREN_HOUSEHOLDS_AND_SECURITY_REPORT

> **Final documentation package (batch3-final-docs-stage-01, 2026-10-27; drafted by batch3-rate-storage-final-package-00), written by Claude Code CLI under Codex orchestration. Not owner-accepted. Final verdict: PASS WITH BLOCKERS (local development), see §17.**
>
> - **Source committed and pushed.** The corrected source `7eb0fffc3a4664527b3f9efc74cf9bd36035272163492d8ebd58b8c4f4823b0c` (298 files) is commit **`ae5fce2c21c25fe48e62b2de36c5ad301b639b93`** « Make authentication rate limits atomic and opaque ».
>   - Single parent `5173dbc`, tree `89f34270de0e39e491f018c8a072b55be91df719`, exactly the 7 reviewed source/test paths.
>   - Root reviewed the actual staged index first (68 known private values, 0 hits; [index review](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-index-review-00.json), [acknowledgement](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-commit-ack.json)).
>   - It was pushed normally. Root verified the local, remote-tracking and GitHub heads and an empty index ([publication review](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-publication-review.json)).
> - **Root's final local QA on `7eb0fffc…`: PASS** ([final review](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-final-review.json), `PASS_TO_SOURCE_ONLY_INDEX_REVIEW`).
>   - Unit 278 (13 files); real-PG integration 388 (24 files; 3420 registered values, 0 hits); integration privacy gate 36 in both reporter modes; type, lint and build.
>   - A single full E2E run of 72, with 0 skipped, flaky or unexpected (1929 registered values, 0 artifact hits; report environment redacted).
>   - 216 fresh a11y/layout audits, all PASS.
>   - Runtime 10/10, actual HTTP 8/8, a fresh four-width account review, cleanup, and preservation.
> - **Source CI: SUCCESS.** Run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) (workflow `quality`, push, attempt 1; job 122080695898) on exactly `ae5fce2c21c25fe48e62b2de36c5ad301b639b93` completed with conclusion **`success`**, all 21 steps successful ([Root receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json), `PASS_SOURCE_HEAD_CI`).
>   - Remote unit 278 (13 files); real-PG integration 388 (24 files; 3420 registered values, 0 artifact hits); integration privacy gate 36 checks (default 18 + GitHub 18); remote E2E 60 passed (15.2 min; 1922 registered values, 0 browser artifact hits); Playwright privacy gate PASS.
>   - Limits: the CI browser list excludes `visual-a11y.spec.ts` (12 global visual cases), and the CI pedagogy step explicitly skips the 3 pinned-PDF hashes. Root's local full 72 E2E / 216 a11y and the 3 pinned PDFs with both validators passed separately. These counts are not merged.
>   - This is the CI of the **source** head. The documentation commit carrying this report, and its own CI, come next; Root verifies them after the push. This report does not cite its own commit.
> - **Both earlier 3B.3 CI runs failed and are not rerun:** [40453505332](https://github.com/ipanga/teka_edu/actions/runs/40453505332) on `e1808ea` (privacy gate 13/14, E2E not run) and [40459158973](https://github.com/ipanga/teka_edu/actions/runs/40459158973) on `5173dbc` (integration 370 / 1 of 371; build, privacy gate and E2E not run; [receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-repair-ci-failed-02.json)). The cause of the second was B3-RATE-LIMIT-FIRST-INSERT-RACE (P2). Review of the library storage then found B3-NATIVE-RATE-KEY-SECRET and B3-NATIVE-RATE-CLEANUP (both P2). The deadlock in that job's PostgreSQL log was the intentional session-cascade negative control, not the cause (§13, §14).
> - **Owner acceptance: PENDING.** Mandatory pre-production gates (R31, R48, security, legal/privacy, device/AT, SMTP, operational) remain open. Staff functions stay disabled (`STAFF_FUNCTIONS_AVAILABLE=false`). Phase 3C and any production operation are not authorised.
>
> Earlier status (history, batch3-rate-storage-final-package-00): source CI run 40471883176 was then in progress at Root's last read, and the verdict was held PENDING its actual result. It has since succeeded, as above.
>
> Earlier status (history, batch3-rate-storage-docs-draft-00): the correction was then uncommitted on head `5173dbc`, and Root's full 72 E2E / 216 a11y run on it was still in progress. Both are now resolved, as above.
>
> Earlier status (history, batch3-package-final-docs-02):
>
> - **The 3B.3 implementation CI run FAILED (history).** The implementation is committed as `e1808ea4fb07b1bc6b6669ecf5b8fdcfdcd815e8` and pushed normally. Its GitHub Actions run [40453505332](https://github.com/ipanga/teka_edu/actions/runs/40453505332) completed with conclusion **`failure`** ([receipt](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-implementation-ci-failed-01.json)).
>   - Audit, typecheck, lint, unit 268, migrations, integration 371 and the production build all passed.
>   - The **integration privacy gate failed** with 13 of 14 checks; `guarded_emission_has_no_sentinel` was false.
>   - **E2E did not run** (step skipped).
>   - That run is not rerun, and no success is claimed for it.
> - **Cause: finding B3-CI-GITHUB-ANNOTATION-REDACTION (P2, test privacy / CI blocker).** The **observed** exposure involved only the NONSECRET random gate sentinel. The underlying redaction gap, however, could have affected credential-bearing values in **failed** test assertions under the GitHub reporter. **No leak of a real credential was observed, and none is claimed.**
> - **Correction, verified locally:** three test-infrastructure files changed, giving the then-current source `151ee6380fd9afcc834e1eaa20c6ed93b66892404bd416338a566beada3c7ac0` (296 files; superseded as current by `7eb0fffc…`, uncommitted at that time and now committed as `ae5fce2`).
>   - Root's fresh full QA on that frozen source passed: type, lint and build; unit 276; real-PG integration 371; a single full E2E run of 72; 216 a11y/layout audits; NONSECRET privacy controls; preservation and cleanup ([final review](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-final-review.json)).
>   - The repair is committed as `5173dbc9d1fe85b049e3ea428062adfb52a506ae` and pushed normally.
> - CI of the repair head was then in progress; it has since **FAILED** (see above).
> - The documentation commit carrying this report, and its own CI run, come after the source commit and its CI. This report does not cite its own commit.

Owner instruction: « TEKA EDU — PHASE 3A ACCEPTANCE AND PHASE 3B AUTHORIZATION » (2026-10-26). Codex (Root) was orchestrator, independent reviewer and QA lead. Claude Code CLI wrote every project file through the owner's Claude Max subscription (native CLI, `apiKeySource: none`; no API key, SDK or provider fallback). Receipts with a repository path are byte-exact copies in `docs/phase3b/evidence/`:
- 3B.3 up to the implementation commit: [`docs/phase3b/evidence/codex/batch3/`](docs/phase3b/evidence/codex/batch3/), mapping in [`B3_COPY_MANIFEST.json`](docs/phase3b/evidence/B3_COPY_MANIFEST.json);
- the first CI failure, the CI privacy correction and Root's `151ee638…` QA: [`docs/phase3b/evidence/codex/batch3-correction/`](docs/phase3b/evidence/codex/batch3-correction/), mapping in [`B3_CORRECTION_COPY_MANIFEST.json`](docs/phase3b/evidence/B3_CORRECTION_COPY_MANIFEST.json);
- the failed repair-head CI, the rate-limit storage findings, Root's final local QA of `7eb0fffc…` (fresh 72 E2E and 216 a11y), the B publication `f51c6832…`, four new account captures, and the source index review, commit acknowledgement and publication review of `ae5fce2`, and Root's receipt of its actual successful CI run 40471883176: [`docs/phase3b/evidence/codex/batch3-rate-storage/`](docs/phase3b/evidence/codex/batch3-rate-storage/), mapping in [`B3_RATE_STORAGE_COPY_MANIFEST.json`](docs/phase3b/evidence/B3_RATE_STORAGE_COPY_MANIFEST.json).

Other receipts named here are in `/private/tmp/teka-phase3b-audit/` and are not in Git.

**Two test environments, not to be confused.** Root's automated full E2E run starts its **own** real Next.js server on port 3100 with a **disposable** E2E database, created and dropped by the runner. Root's manual browser review (CUA) and its actual HTTP probes target the **published isolated B dev app** on `localhost:3001`. The rate-limit storage regressions and Root's storage probes run on **disposable** real-PostgreSQL databases.

## 1. Executive summary and verdict

Phase 3B was delivered in the three authorised internal batches on `codex/phase3b-family-security`, starting from the accepted 3A head `a6dbcf7`. The work ran on an isolated local stack, `teka-edu-phase3b` (127.0.0.1:3001/5434/8026/1026, `teka3b` cookies). The accepted 3A stack was not touched (Root re-checked it after every B publication).

- **3B.1 — child profiles, enrollments, composite tenant constraints, RLS.** Database-backed « Mes enfants »: add, list, switch, edit with versions, PS/GS enrollment for 2026-2027 with an optional start date, level transitions with immutable history, archive and restore. Children get stable server-generated UUIDs, and same-level siblings are separate rows. ENABLE + FORCE row-level security applies, with a transaction-local request context validated in SQL. Codex verdict `BATCH_3B1_PASS_TO_PROCEED_3B2` (unit 190, integration 202, E2E 33).
- **3B.2 — invitations and per-child caregiver grants.** Invitations are recipient-bound, hashed, expiring and single-use, with atomic, idempotent acceptance. Also delivered: members; per-child read or read + record grants (none by default); removal, leave and immediate revocation; and the multi-household display fix (R44). Codex verdict `BATCH_3B2_PASS_TO_PROCEED_3B3` (unit 222, integration 252, E2E 47, 140 a11y/layout audits, actual HTTP 31 + 36). Committed as `4fa3755` and pushed; remote CI run 40368130811 `success`.
- **3B.3 — parent account settings, staff MFA, comprehensive regression.**
  - Account features: profile, password change with current-session rotation, session list and revocation (one / others / all), recent-authentication step-up and security notifications.
  - Staff TOTP MFA: secure bootstrap, first-code activation, MFA sign-in, recovery codes, protected regeneration, guarded lost-factor replacement, a security epoch and the last-qualified-Superadmin guard.
  - Backend verdict: `BACKEND_PASS_…`, independent unit 260 and integration 371.
  - Actual HTTP probes I1–I6 on the published backend all PASS. The P2 login/reset race is closed.
  - Final source/UI verdict: `SOURCE_UI_PASS_TO_IMPLEMENTATION_INDEX_REVIEW` on the final 296-file source `2ab86882…`.
  - Root's earlier results on `2ab86882…` (historical; same product runtime as `151ee638…`, not as the current `7eb0fffc…`): a single full E2E run of 72 tests (0 skipped / flaky / failed), unit 268, 216 a11y/layout audits and a manual four-width browser review.
  - Committed as `e1808ea` and pushed. **Exact-head CI run 40453505332 FAILED** at the integration privacy gate. Every earlier step passed, including unit 268, integration 371 and the build; E2E did not run.
  - **CI correction (B3-CI-GITHUB-ANNOTATION-REDACTION):** three test-infrastructure files changed, giving the then-current source `151ee638…`. Root's fresh full QA on that frozen source (296 hashes identical before and after) passed (historical; not a result for the current `7eb0fffc…`):
    - typecheck, lint and build;
    - unit 276 (13 files);
    - real-PG integration 371 (23 files, 0 skipped; 3368 registered values, 0 hits);
    - a **single full E2E run of 72** (0 skipped / flaky / unexpected; 1922 registered values, 0 hits);
    - 216 current a11y/layout audits;
    - privacy gates: Playwright 31, parser 11, dual-mode integration gate 36, abbreviated prefix 26/39 → 0;
    - preservation 367 / 14 / 7 + 2, and cleanup.
  - Committed as **`5173dbc`** « Fix credential redaction in CI test reports » and pushed normally. **Its CI run [40459158973](https://github.com/ipanga/teka_edu/actions/runs/40459158973) FAILED** (job 122039407453).
    - Unit 276 passed.
    - Integration ran 370 passed / 1 failed of 371. The concurrent single-use verification test got five HTTP 500 responses without `Location`, after PostgreSQL duplicate-key errors on the rate-limit row.
    - Build, privacy gate and E2E were skipped.
  - **Rate-limit storage corrections.** Three P2 findings, all in the Better Auth rate-limit storage path (§10, §14):
    - **B3-RATE-LIMIT-FIRST-INSERT-RACE:** concurrent first use of a missing bucket aborted the request transaction.
    - **B3-NATIVE-RATE-KEY-SECRET:** the raw reset-token path was persisted in the rate-limit key.
    - **B3-NATIVE-RATE-CLEANUP:** a table-wide prune inside auth requests erased valid 600 s domain counters and could deadlock two expired families.

    These are fixed in the source `7eb0fffc…` (298 files, 7 changed source/test paths versus `5173dbc`). Results:
    - writer: focused 17, unit 278, integration 388;
    - Root independent: type, lint, build, unit 278 (13 files), integration 388 (24 files; 3420 registered, 0 hits), privacy gate 36, three storage and two race probe cases;
    - Root's single full E2E run: 72 passed, 0 skipped / flaky / unexpected (1929 registered values, 0 artifact hits), with 216 fresh a11y/layout audits, all PASS;
    - published B app `f51c6832…` / `4bd0ded2…`: runtime 10/10, actual HTTP 8/8 and a four-width account review;
    - cleanup (0 disposable databases, registries and tools containers) and preservation (298 source hashes identical before and after; 367 / 14 / 7 + 2; accepted 3A exact).
  - Committed as **`ae5fce2`** « Make authentication rate limits atomic and opaque » after Root's actual-index review, and pushed normally. **Its CI run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) succeeded**: all 21 steps, unit 278, integration 388, privacy gate 36, remote E2E 60 ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json); §13).

Staff functions stay disabled (`STAFF_FUNCTIONS_AVAILABLE=false`). As instructed, 3B delivers the MFA foundation only.

**Verdict (§17): PASS WITH BLOCKERS (local development).** The two earlier remote runs on 3B.3 heads failed: 40453505332 on `e1808ea` and 40459158973 on `5173dbc`. Neither is rerun, and no pass is claimed for either. The corrected source `7eb0fffc…` passed Root's full local QA, is committed and pushed as `ae5fce2`, and its exact-head CI run 40471883176 **succeeded** ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json)). All authorised 3B local features and QA are complete. The blockers are the mandatory pre-production gates: R31, R48, security, legal/privacy, device, assistive-technology and SMTP/operational. The documentation commit and its own CI come next; Root verifies them after the push. Owner acceptance is PENDING. Work stops before Phase 3C and production.

## 2. Exact Git branch, commits and preservation status

| Item | Value |
|---|---|
| Branch | `codex/phase3b-family-security` (created from `a6dbcf73582e449d1ecd43710d1b2b3b671aaf6f`) |
| 3B.1 + 3B.2 commit | `4fa37554691b5c8547be1a9cf9568e97987d8173` « Add child profiles, caregiver invitations and tenant RLS » (parent `a6dbcf7`); remote CI run [40368130811](https://github.com/ipanga/teka_edu/actions/runs/40368130811) `success`, every step successful (unit 222, integration 252, remote E2E 35; the CI list excludes `visual-a11y.spec.ts`). It does **not** contain the 3B.3 work or the login/reset fix |
| **3B.3 implementation commit** | `e1808ea4fb07b1bc6b6669ecf5b8fdcfdcd815e8` « Add account security settings and mandatory staff MFA », single parent `4fa3755`, tree `7216987bfd2f00a2ea0577ecd4162cab8df3fffb`. 143 changed paths: 139 source/test/config paths plus the four technical docs `docs/phase3b/{API,BETTER_AUTH_2FA_REVIEW,DATABASE,SECURITY}.md`; 85 added, 58 modified. Root reviewed the actual staged blobs before the commit ([`codex-batch3-implementation-index-review-01.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-implementation-index-review-01.json): the 296 source blobs match the frozen snapshot, 367 protected and 14 old SQL/snapshot files exact, no forbidden path, known-value scan of the changed blobs 0 hits) |
| Push | Normal `git push`, `4fa3755..e1808ea` on `codex/phase3b-family-security` (no force, merge or default-branch change). Root confirmed local head, parent, tree, empty index, remote-tracking ref and the GitHub branch ([`codex-batch3-implementation-publication-review.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-implementation-publication-review.json)) |
| **CI on `e1808ea`** (history) | Run [40453505332](https://github.com/ipanga/teka_edu/actions/runs/40453505332), job 122021402043, head `e1808ea…`: **completed, conclusion `failure`** ([receipt](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-implementation-ci-failed-01.json)). Steps up to and including the production build succeeded: audit, typecheck, lint, unit 268, migrations with an idempotent re-run, and integration 371 (3368 registered values, 0 artifact hits). The **integration privacy gate failed**: 13 of 14 checks passed, but `guarded_emission_has_no_sentinel` was false. The **E2E step was skipped**. The run is history: it is not rerun, and no pass is claimed |
| **Repair commit** | `5173dbc9d1fe85b049e3ea428062adfb52a506ae` « Fix credential redaction in CI test reports », single parent `e1808ea`, tree `dd4aeb3d45766f47975ca57ad9f9a42312e7b1f6`. Exactly 3 paths: `scripts/e2e/redaction.ts`, `scripts/test/integration-privacy-gate.ts`, `tests/unit/redaction.test.ts`. Root reviewed the actual staged index before the commit ([`codex-batch3-ci-fix-index-review-00.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-index-review-00.json): 296 source blobs = `151ee638…`, 367 protected and 14 old SQL/snapshot files exact, no forbidden path, 68 known private values 0 hits over the changed blobs). Normal push `e1808ea..5173dbc`, no amend or force; Root confirmed head, parent, tree, empty index and the GitHub branch ([`codex-batch3-ci-fix-publication-review.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-publication-review.json)) |
| **CI on `5173dbc`** | Run [40459158973](https://github.com/ipanga/teka_edu/actions/runs/40459158973), job 122039407453, head `5173dbc…`: **completed, conclusion `failure`** ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-repair-ci-failed-02.json)). The following steps succeeded: set-up, checkout, pedagogy baseline, Node, masked secrets, install, security audit, typecheck, lint, unit 276, and migrations with an idempotent re-run. **Integration failed** at 370 passed / 1 failed of 371 (22 files passed, 1 failed; 3368 registered values, 0 artifact hits). The production build, the integration privacy gate and E2E were **skipped**. Not rerun, no pass claimed |
| **Current source** | 298 files, digest `7eb0fffc3a4664527b3f9efc74cf9bd36035272163492d8ebd58b8c4f4823b0c`, frozen by Root ([before](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-frozen/source-snapshot.json), [after the final QA](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-after/source-snapshot.json): identical). Delta from `151ee638…` is 7 paths: `src/server/auth/auth.ts`, `src/server/auth/http.ts`, new `src/server/auth/rate-storage.ts`, `tests/integration/account.test.ts`, `tests/integration/auth-flows.test.ts`, new `tests/integration/auth-rate-limit-race.test.ts` and `tests/unit/policy-and-http.test.ts`. It changes no schema, migration, dependency, config or 3A file. The working tree, the index and the `ae5fce2` tree all give this digest |
| **Rate-storage source commit** | `ae5fce2c21c25fe48e62b2de36c5ad301b639b93` « Make authentication rate limits atomic and opaque », single parent `5173dbc`, tree `89f34270de0e39e491f018c8a072b55be91df719`, exactly the 7 paths above (805 insertions, 14 deletions). Staged by batch3-rate-storage-stage-00 with explicit paths. Root reviewed the actual index before the commit and acknowledged it ([index review](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-index-review-00.json), [acknowledgement](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-commit-ack.json): the 7 index blobs equal the frozen hashes, all 298 source blobs = `7eb0fffc…`, 68 known private values 0 hits). Normal push `5173dbc..ae5fce2`, no amend or force. Root confirmed the local, remote-tracking and GitHub heads, the parent, the tree, the 7 paths and an empty index ([publication review](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-publication-review.json)). **Hook disclosure:** the native commit was made with `git commit --no-verify`. Root's read-only inspection found no configured `core.hooksPath` and no active executable hook (only `*.sample` files), so no active hook was skipped. The documentation commit will not use `--no-verify`. **Commit-message erratum:** the message says lock acquisition is "single-row (L0)". That is wrong: L0 is the transaction-scoped **family advisory lock** on one of 9 constant route families (`pg_advisory_xact_lock`), not a row lock; the storage step itself touches only the target row. The commit is not amended |
| **CI on `ae5fce2`** | Run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) (workflow `quality`, push, attempt 1), job 122080695898, exact head `ae5fce2c21c25fe48e62b2de36c5ad301b639b93`: **completed, conclusion `success`**, all 21 steps successful ([Root receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json), `PASS_SOURCE_HEAD_CI`). Unit 278 (13 files), integration 388 (24 files; 3420 registered values, 0 artifact hits), integration privacy gate 36 (18 + 18), production build, remote E2E 60 (15.2 min; 1922 registered values, 0 browser artifact hits). The CI excludes the 12 global visual cases and skips the 3 pinned-PDF hashes (§11, §13) |
| Final documentation commit / its CI | **Next step.** Root reviews this staged documentation index, then the reviewed commit is pushed normally and Root verifies its CI. This report cannot cite its own commit |
| Other branches | `codex/phase3a-foundation-auth` = `a6dbcf7`, default `codex/approved-pedagogy` = `d2c3d5a`, both unchanged (Root GitHub read before the repair publication, [`codex-batch3-remote-pre-correction.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-remote-pre-correction.json)) |
| Committed 3B.3 source (`e1808ea`) | 296 files, digest `2ab868822c6e97baef5e23587d4b3551e4408d1896d5057ce3a998c3a2d54738`. It is identical before and after Root's final product runs ([`source-snapshot.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-final-verification-after/source-snapshot.json)) and equals the committed blobs |
| **Committed repair source** (= `5173dbc`; history, no longer current) | 296 files, digest `151ee6380fd9afcc834e1eaa20c6ed93b66892404bd416338a566beada3c7ac0`, identical before and after Root's fresh QA ([before](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-before/source-snapshot.json), [after](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-after/source-snapshot.json)). Exact delta from `2ab86882…`: **only** the three test-infrastructure files above (new SHA-256 `895b764b…`, `ba03f15a…`, `7a7d1120…`) |
| **B app (published, isolated; current)** | image `sha256:f51c6832e3ff233caa9fef8b1833e9e44bee7126c18140312cd0093a9e132df6`, container `4bd0ded2cfe2e90d1690cde187812160904241e866a88db3b630edeabab2d1dd`, created 2026-10-27T07:41:50Z, **built from the frozen source `7eb0fffc…`** (uncommitted at build time; the same bytes were later committed as `ae5fce2`), which was verified before and after the build (batch3-native-storage-publish-00). Only the app was recreated (`--no-deps --force-recreate app`). There was no migration, bootstrap, wipe, reseed or purge, and no DB/Mailpit/volume change. The 26 B tables (414 rows) have identical fingerprints before and after. Root's runtime check passed 10/10 ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-runtime.json)) |
| Previous B app (history) | image `d95ad3702612…`, container `984d31f4…`, built from `2ab86882…`. It was the published app for the `151ee638…` QA and the 19 manual images; it is replaced by `f51c6832…` |

**Runtime identity between `2ab86882…` and `151ee638…` (history).** The CI correction touches only test-output redaction, the integration privacy gate and its unit tests, none of which is part of the application build.
- No file changed under `src/` or `public/`, and no root config, lockfile, migration or workflow file changed.
- Every runtime backend, HTTP and CUA-found fix is preserved exactly as committed in `e1808ea`.

The product runtime of `151ee638…` was therefore identical to that of `2ab86882…` and of the then-published B app `d95ad370…`, so the B app was not rebuilt for it.

**The runtime of `7eb0fffc…` is different.** `src/server/auth/auth.ts`, `src/server/auth/http.ts` and the new `src/server/auth/rate-storage.ts` change server behaviour, and the B app was rebuilt as `f51c6832…`. All 128 UI/public files are byte-identical to the earlier manual review (Root comparison). Earlier evidence therefore keeps its own provenance and is **never relabelled** as `7eb0fffc…` evidence: the `151ee638…` unit 276, integration 371, E2E 72 and 216 a11y; the `2ab86882…` full run and 19 images; and the I1–I6 probes.

The paragraph below is unchanged history from the `151ee638…` draft.

The product runtime of `151ee638…` is therefore identical to that of `2ab86882…` and of the published B app `d95ad370…`, so the B app was not rebuilt. Root's fresh automated QA (unit 276, integration 371, E2E 72, 216 a11y) ran on `151ee638…` itself. Root's earlier `2ab86882…` evidence keeps its own provenance and is **never relabelled** as `151ee638…` evidence: the earlier full 72 E2E and unit 268, and the manual review with its 19 eligible images, taken on the B app built from `2ab86882…`. No migration and no dev-database write is part of the correction.

**Superseded draft values.** The earlier draft named source `54ec4e80…` as final and image `40c0173f…` / container `5f2adcd2…` as the running app. Both are superseded. Root's first full run on `54ec4e80…` led to batch3-ui-final-fix-03 (§3, §14). That fix changed only `src/app/globals.css`, the assertion at `tests/e2e/account.spec.ts:203` and the long-email fixture in `tests/e2e/account-a11y.spec.ts`. It produced `2ab86882…` and the B app `d95ad370…`, which was rebuilt for the CSS change only. No migration ran, and the database and Mailpit containers were not recreated.

**Preservation (Root, current source `7eb0fffc…` = `ae5fce2`): PASS.** Root checked the 367 protected files, the 14 old SQL/snapshot files and the 7 + 2 journal entries before ([`preservation.json`](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-frozen/preservation.json)) and after the final QA ([after](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-after/preservation.json)). The 298 source hashes were identical before and after the final QA. The accepted 3A `.env` hash and mode 0600, its 3 containers and its 12 table fingerprints were exact before the publication ([before](docs/phase3b/evidence/codex/batch3-rate-storage/codex-3a-preservation-native-storage-before-comparison.json)) and after the publication and the four-width review ([after](docs/phase3b/evidence/codex/batch3-rate-storage/codex-3a-preservation-native-storage-after-comparison.json)). Cleanup after the final QA left 0 disposable E2E databases, 0 run secret registries and 0 tools containers ([cleanup](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-cleanup.json)). The dependency checks were not rerun: `package.json` and `package-lock.json` are byte-unchanged, so Root mapped the earlier actual `npm ls` (30 direct, 0 problems) and audits (0 high / 0 critical / 4 moderate) to them ([mapping](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-dependency-preservation.json)). The pedagogy full check is historical (`2ab86882…`, below); the protected pedagogy files are unchanged. The 99 pending documentation paths stayed byte-identical through the source corrections ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-pending-docs-preservation.json)). This package re-verified the 298 source hashes (working tree, index and `HEAD`), the 367 protected files, the 14 old SQL files and the 7 + 2 journal entries before and after its edits.

**Preservation (Root, then-current source `151ee638…`; history): PASS** before and after the fresh QA. Same checks as below: 367 protected files, the 14 old SQL/snapshot files and the 7 + 2 journal entries ([`preservation.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-after/preservation.json)). Cleanup after the fresh QA left 0 disposable E2E databases, 0 run secret registries and 0 tools containers ([`codex-batch3-ci-fix-cleanup.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-cleanup.json)).

**Preservation (Root, committed source `2ab86882…`): PASS.** 367 protected accepted files are unchanged. The 14 applied SQL files and snapshots of 0000–0006 are unchanged, and the first 7 journal entries are identical with 2 appended ([`preservation.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-final-verification-after/preservation.json)). The accepted 3A `.env` hash and mode 0600, its 3 containers and its 12 table fingerprints are unchanged after the final B publication ([`codex-3a-preservation-final-mobile-comparison.json`](docs/phase3b/evidence/codex/batch3/codex-3a-preservation-final-mobile-comparison.json)). The pedagogy baseline `check --require-sources` passes (19/19, 18/18, 3 pinned PDFs, 57/57, 35/35; [`codex-batch3-final-pedagogy.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-final-pedagogy.json)). Final cleanup left 0 disposable E2E databases, 0 run secret registries and 0 tools containers ([`codex-batch3-final-e2e-cleanup-v2.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-final-e2e-cleanup-v2.json); the v1 check used a wrong registry glob and is not used).

## 3. Claude Code tasks delegated and executed

Every task ran in the native Claude Code CLI on the owner's Max subscription, with Claude as sole writer and English instructions. Outcomes come from the handoff receipts and Codex's reviews. Failed or interrupted attempts are listed as such.

| Task | Outcome |
|---|---|
| prepare-00 | Branch and plan `docs/phase3b/IMPLEMENTATION_PLAN.md`; Codex approved with refinements |
| batch1-01, batch1-fix-02 | 3B.1 built. Codex found B1-MUTATION-REVOCATION-01 (P2) and UI items, which were corrected; `BATCH_3B1_PASS_TO_PROCEED_3B2` |
| batch2-01, batch2-fix-02/03/04 | 3B.2 built. Codex findings B2-UNCERTAIN-ACCEPT-UI, B2-UNUSABLE-SUCCESS-BODY, B2-SHAPED-204 and B2-DIALOG-POSITION corrected. batch2-fix-02 was **interrupted before its handoff** (no result file); its final state was recovered in batch2-fix-03's receipt. `BATCH_3B2_PASS_TO_PROCEED_3B3` |
| batch2-package-00, batch2-commit-00 | Evidence curated; commit `4fa3755` and normal push after Codex's index review |
| batch3-source-review-00, -fix-01 | Pinned Better Auth 1.7.13 two-factor source note `docs/phase3b/BETTER_AUTH_2FA_REVIEW.md`; Codex gate `SOURCE_GATE_PASS_TO_BACKEND_IMPLEMENTATION_WITH_REQUIRED_REFINEMENTS` (R1–R4) |
| batch3-implement-00 | **Stopped by the session limit after 357 turns, no handoff.** A semantic error, not a completed task |
| batch3-implement-01 | Resumed after the reset; backend completed and Codex findings fixed; Codex backend PASS |
| batch3-backend-publish-00 | 0007 + 0008 applied forward to the isolated B dev database; backend B app published (image `691eea5e…`); Codex publication review PASS |
| batch3-ui-00 | **Aborted after 281 turns, no handoff:** Codex sent SIGINT at 23:14:20Z for a test-privacy precondition. A semantic error, not a completed task. The working tree was preserved by Codex's checkpoint |
| batch3-ui-01 | Resumed the UI: resolved 5 Codex UI findings, built the full UI and E2E, published the B app (image `c26b5e77…`). Its self-runs were never one single green 72-case invocation (§11) |
| batch3-ui-copy-02 | Two French truthfulness strings only (recovery help, unknown password outcome). It left existing E2E assertions on the removed phrase |
| batch3-final-docs-00 | Updated the assertion at `account.spec.ts:158` to the corrected phrase (source `54ec4e80…`) and wrote the first report draft and ledgers. It missed a second stale assertion, at line 203 |
| batch3-ui-final-fix-03 | After Root's first full run (71 pass / 1 fail) and manual review: stale assertion at line 203 updated; B3-UI-LONG-ACCOUNT-TEXT (P3) fixed in CSS; long-email fixture strengthened. Account + account-a11y 11/11; B app rebuilt as `d95ad370…`. Source `2ab86882…` |
| batch3-stage-implementation-00 | Staged the 143-path implementation index (139 source/test/config paths + 4 technical docs) for Root's actual-index review |
| batch3-stage-fix-01 | **Blocked:** it applied one wording correction to `docs/phase3b/API.md`, but its `git add` was refused by the session permission layer after the working directory had drifted to the scratch folder. No workaround was tried, and the edit was left unstaged |
| batch3-restage-02 | A fresh session restaged only `API.md` (tree `7216987b…`); 296 source blobs still match `2ab86882…`, 143 paths unchanged |
| batch3-commit-implementation-00 | After Root's index acknowledgement: commit `e1808ea` and normal push (CLI exit 0) |
| batch3-package-final-docs-01 | Byte-exact 3B.3 evidence curation (53 copies, 19 images, curated manifest), the report and the living ledgers, staged as 66 paths for Root's index review. It wrote while run 40453505332 was in progress and conditioned its verdict on that run, a condition that later failed. No commit or push |
| batch3-ci-privacy-fix-00 | After Root's actual CI-failure receipt: an index-only unstage of the 66 package01 paths (one explicit-path `git restore --staged`; Root confirmed all 66 byte-exact and the index empty, `codex-batch3-package-preserved-after-unstage.json`). Then the B3-CI-GITHUB-ANNOTATION-REDACTION correction in three test-infrastructure files (§13, §14). Writer checks: unit 276; dual-mode integration gate 36/36 under both outer environments, and red against the `e1808ea` redaction; Playwright gate 31; parser 11; real-PG 371. Source `151ee638…`. Not staged, committed or pushed (CLI exit 0) |
| batch3-docs-ci-history-00 | Documentation only. Corrected the run 40453505332 description in this report and the living ledgers, and recorded the CI correction with Root's QA, the repair commit and CI then pending. No source change, test, rebuild, evidence copy, or Git stage/commit/push; index empty |
| batch3-ci-fix-stage-00 | After Root's final current-source review PASS: staged exactly the 3 test-infrastructure files (review tree `dd4aeb3d…`; 296 source blobs = `151ee638…`; 66 docs/evidence paths left unstaged and byte-unchanged) for Root's actual-index review |
| batch3-ci-fix-commit-00 | After Root's index acknowledgement: repair commit `5173dbc` and normal push `e1808ea..5173dbc` (CLI exit 0); index empty afterwards, 66 docs/evidence paths still unstaged |
| batch3-package-final-docs-02 | Documentation and evidence only, while run 40459158973 was in progress. Brought this report, the living ledgers, the 3B notes and the current-status headers of the four technical docs up to date with Root's fresh QA and the repair commit. Copied 23 allowlisted Root receipts and the 5 current a11y files byte-exact into `codex/batch3-correction/`, with a new manifest linked from `B3_COPY_MANIFEST.json`. Staged 99 explicit docs/evidence paths for Root's index review (later unstaged, see below). No source change, test or rebuild; no commit or push |
| batch3-rate-limit-fix-00 | After Root's receipt that run 40459158973 FAILED and Root's reproduction: index-only unstage of the 99 package02 paths, which were kept byte-exact with the index left empty. Then B3-RATE-LIMIT-FIRST-INSERT-RACE was fixed in `src/server/auth/http.ts`: a transaction advisory lock on one of 9 constant route families is now the first statement of every wrapped auth transaction (L0). Also new `tests/integration/auth-rate-limit-race.test.ts` (8), a status-first assertion in `auth-flows.test.ts`, and +1 unit test. Writer results: unit 277, integration 379; old-red control 5 failed / 3 passed against the `5173dbc` `http.ts`. Source `8b7a4558…`. It recorded the raw reset key and the table-wide prune as **unverified observations** for Root. Not staged, committed or pushed |
| batch3-native-rate-storage-01 | After Root reproduced B3-NATIVE-RATE-KEY-SECRET and B3-NATIVE-RATE-CLEANUP on `8b7a4558…`: new `src/server/auth/rate-storage.ts`, wired as the library's documented `rateLimit.customStorage` in `auth.ts`; `http.ts` changed in comments only. The race test file grew from 8 to 17 tests, with an `account.test.ts` assertion update and +1 unit test. Writer results: focused 17, type, lint, unit 278, integration 388 (3420 registered, 0 hits). Old-auth overlay control: 4 specific failures / 13 passed. Disclosed iterations: a test-built vendor instance once printed the labelled NONSECRET fixture in a library error on a disposable DB, fixed before the final runs. Source `7eb0fffc…`. Not staged, committed or pushed |
| batch3-native-storage-publish-00 | After Root's backend review PASS: isolated B app rebuilt and recreated from the frozen `7eb0fffc…` (image `f51c6832…`, container `4bd0ded2…`). Runtime checks passed; the 26 B tables, the DB/Mailpit containers and volumes and accepted 3A were unchanged. The 2 legacy raw-key rate rows were left inert and unpurged. No project file or Git change |
| batch3-rate-storage-docs-draft-00 | Documentation and evidence only, after Root's runtime, HTTP and account review, while Root's full 72 E2E run on `7eb0fffc…` was still running. Records the actual failure of run 40459158973 and the three rate-limit findings with their proofs, and updates this report, the living ledgers, the 3B notes and the technical docs. Copies Root's 25 allowlisted files byte-exact into `codex/batch3-rate-storage/`, with a new manifest linked from `B3_COPY_MANIFEST.json`. No source, test, config or schema change, no test run, no build, no DB write; nothing staged, committed or pushed (index empty) |
| batch3-rate-storage-stage-00 | After Root's final local QA review PASS: staged exactly the 7 source/test paths with explicit paths (review tree `89f34270…`; 298 source index blobs = `7eb0fffc…`; the 125 docs/evidence paths left unstaged and byte-unchanged) for Root's actual-index review |
| batch3-rate-storage-commit-00 | After Root's index acknowledgement: source commit `ae5fce2` and normal push `5173dbc..ae5fce2` (CLI exit 0); index empty afterwards. The commit used `--no-verify`; Root found no configured hooks path and no active executable hook, so no active hook was skipped. Its message mislabels L0 as "single-row"; L0 is the family advisory lock (§2) |
| batch3-rate-storage-final-package-00 | Documentation and evidence only, while CI run 40471883176 on `ae5fce2` was in progress. Records Root's final local QA, the source commit and publication, and corrects the refusal `retryAfter` wording (§10, §14). Copies Root's 17 further allowlisted files byte-exact into `codex/batch3-rate-storage/` (manifest 25 → 42). Left unstaged because no CI receipt existed yet. No source, test, config or schema change, no test run, no build, no DB write; no commit or push |
| batch3-final-docs-stage-01 (this task) | Documentation and evidence only, after Root's receipt that run 40471883176 on `ae5fce2` succeeded. Replaces the pending source-CI wording with the actual result, sets the final verdict, clarifies stale review-status headings in the technical docs, and copies Root's CI receipt byte-exact (manifest 42 → 43). Stages the explicit docs/evidence paths for Root's actual-index review. No source, test, config or schema change, no test run, no build, no DB write; no commit or push |

## 4. Child profile and enrollment functionality

- Household owners add a child with:
  - a private preferred name: 1–40 characters, at least one letter, no `@`, no run of digits, no control or format character; duplicates are allowed;
  - a level, Petite or Grande Section;
  - the academic year 2026-2027 (2026-09-01 to 2027-07-02, from the accepted calendar);
  - an optional child-specific start date within that year.
- The rest of the feature set:
  - a list of all household children, with a child chooser on phone;
  - a profile showing active and previous enrollments;
  - editing of permitted fields with optimistic versions (`409 version_conflict`);
  - a level transition that closes the old enrollment and opens a new one, keeping history immutable;
  - archive and restore (archived = read-only, `409 child_archived`);
  - idempotent creation (Idempotency-Key replay).
- Identity uses server-generated UUIDs, never the name or level. Two siblings in the same class are separate rows (tested with the same name and level).
- Children have no login. No birthdate, photo, surname, school or address is stored. There is no learning data: the profile shows « Aucune séance enregistrée pour l'instant » and never invents progress.
- Empty, loading, success, conflict and error states are honest. Caregiver views are read-only, and an unknown profile shows « Profil introuvable » (404) without the name. Details: `docs/phase3b/API.md` and the 3B.1 record in `docs/phase3b/CURRENT_BATCH.md`.

## 5. PostgreSQL composite constraints and RLS results

- **Composite tenant keys**:
  - enrollment → (child, household);
  - grant → (membership, household, role = caregiver) and (child, household);
  - invitation inviter → owner membership of the same household;
  - accepted membership → caregiver of the same household.

  Every composite FK column is NOT NULL. Unique keys on tenant tables include the tenant column, so no cross-tenant error-order oracle exists (R41).
- **RLS**: ENABLE + FORCE on 8 household-zone tables (`household`, `household_membership`, `child_profile`, `child_enrollment`, `child_grant`, `idempotency_record`, `household_invitation`, `invitation_child_grant`). Each has a restrictive "context required" policy plus per-command permissive policies, with default deny. Codex's catalog check found 8 FORCE RLS tables and 4 direct-SQL denials. It also reviewed 20 read-only `SECURITY DEFINER` helpers owned by NOLOGIN `teka_authz`, with pinned `search_path`, no PUBLIC execute and column-level SELECT only.
- **Runtime role** `teka_app`: NOSUPERUSER, NOBYPASSRLS, NOINHERIT; owns nothing; cannot SET ROLE. It has no DDL, TRUNCATE, REFERENCES, TRIGGER or household-zone DELETE. The migrator sees no household-zone row under FORCE RLS.
- **Context**: a transaction-local `set_config` of the session id, user id and top-level transaction id, taken from the session Better Auth just validated. `teka_ctx_user()` re-validates it on every statement: live session, statement time, active and verified adult, and since 3B.3 the session's required assurance. Client-supplied household ids never authorise anything.
- Application authorisation remains the primary layer. RLS is defence in depth, not a defence against a compromised runtime (R36).
- 3B.3 adds no household-zone table; its auth tables use column-limited grants (§9).

## 6. Household permissions and invitations

- The owner invites by e-mail with a per-child grant of none (default), read, or read + record. The owner sees pending invitations and can revoke them, sees members and grants, replaces or revokes grants (with versions) and removes caregivers. Caregivers can leave. There is exactly one active owner, and no path changes a role.
- **Token**: 32 CSPRNG bytes; only the SHA-256 is stored, and the runtime role cannot read it. The link carries the token in the URL fragment. A one-shot handoff moves it into an HttpOnly cookie on the single path `/api/v1/invitations`. It never appears in a URL query, response, storage, log or Git.
- **Recipient binding**: preview and acceptance work only for the signed-in, e-mail-verified addressee; anyone else gets `403 invitation_wrong_account` with no detail. Others see a generic page, and the preview is minimal. The e-mail names no child, household or inviter.
- **Atomicity**:
  - Acceptance under the invitation row lock creates one caregiver membership (unique per invitation) with exactly the proposed grants (AFTER trigger).
  - A same-recipient replay returns the same membership and restores nothing.
  - Concurrent acceptances → one 201, the others replay.
  - Acceptance vs revocation → exactly one wins.
  - The database sets the 7-day expiry.
- **Revocation** takes effect on the next request (live reads, no cookie cache). A session revoked while a write waits gets 401 with nothing written (Codex edge probe: two lock-stage 401 rollbacks).
- **Household switching**: links carry the displayed household (`?foyer=`, re-validated; non-member = 404). Only the acknowledged switcher writes the display cookie (R44, runtime-tested).
- Audit events carry ids and counts only.

## 7. Account settings implementation

- **`/app/compte`** serves every verified adult: with or without a household, and staff without a family. It offers:
  - display name with version conflict and a read-only e-mail;
  - password change;
  - active sessions with coarse browser/OS labels (no raw UA, IP or token) and revoke one / others / all;
  - MFA enrolment shown separately from session assurance;
  - recovery-code regeneration and recovery help.

  Deferred controls (e-mail change, export, deletion, ownership transfer, parent MFA) are explained and never shown as working.
- **Password change** (wrapped native `/change-password`): every session of the adult, including the current one, is deleted and one rotated session is set. MFA-required adults need a `password_totp` step-up, and staff keep their original 8 h anchor. Only library password primitives are used, no custom cryptography.
- **Recent authentication**: `POST /api/v1/account/step-up` infers the method from the current actor. The proof lasts 10 minutes, is bound to this session and is single-use; sensitive removals require it.
- **Notifications**: security notices are sent after commit for:
  - password change and session revocation;
  - MFA enrolment and replacement;
  - recovery-code use and regeneration;
  - a recovery request and an authorised replacement.

  Root verified 8 notice kinds in local Mailpit: 13 messages scanned, 46 known private values compared, **0 matches** of password, MFA or recovery material ([`codex-batch3-security-notifications-review.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-security-notifications-review.json)). That is local Mailpit only, not production deliverability. Pages never claim an alert « was sent », because delivery is not awaited.
- **Unknown outcomes** stay unknown: a lost answer is never turned into "not used" or "nothing activated" (R51 extended to the new flows).
- **Layout** (B3-UI-LONG-ACCOUNT-TEXT, closed in fix-03): long account values such as a 60-character unbroken e-mail local part now wrap inside the card. On mobile, the session-row action spans the row. Root's manual review at 360/390/768/1440 measured document width = viewport width and 0 device-text overflow.

## 8. Staff MFA implementation and security assessment

Design and as-built record: `docs/phase3b/BETTER_AUTH_2FA_REVIEW.md` (pinned Better Auth 1.7.13 source review, §13 as built).

- **Mandatory MFA** applies to any adult with a staff grant (Superadmin, pedagogical roles). Privileged roles are never usable with a password-only session. Password sign-in of an MFA-required adult yields only a limited challenge, never a session: `teka3b.mfa`, path `/api/v1/mfa`, SameSite=Strict, 10/15 min, 5 attempts, single use.
- **Bootstrap**: a pending staff account enrols through the limited challenge. The QR and manual key are shown once, the first TOTP code is verified before activation, and the recovery codes are shown once. Enrolment and replacement create **no session**; a fresh MFA sign-in follows.
- **MFA sign-in**: library HOTP with a ±1 slot window and an account-global replay counter, kept at its maximum across a factor replacement. Ten consecutive failures lock MFA for 15 minutes. Staff sessions last 8 h absolute from the original authentication with 30 min idle, both checked before the touch. Parents keep the 14-day sliding session.
- **Recovery**:
  - A recovery code alone never opens a general session. It opens a recovery/replacement challenge, followed by a fresh MFA sign-in.
  - Codes are single-use under concurrency.
  - Regeneration requires a `password_totp` session, a `password_totp` step-up and a fresh TOTP.
  - Staff holding any global role cannot self-replace a lost factor, even with a code. That requires a project-owner-verified, audited operator authorisation (`npm run operator:authorize-mfa-replacement`). In Root's probes the owner identity verification was **SIMULATED, locally, for fictional fixtures only**; the related notices were checked in local Mailpit only.
  - Former staff with zero roles, and adults with a factor, self-replace with a code.
- **Security epoch**: password, status, verification, grant and factor changes, revoke-others/all, regeneration and operator authorisation all permanently invalidate every pending challenge, permit, step-up and authorisation of the adult, even after a flip-back. Sessions are deleted in the same transaction. Using one recovery code does not bump the epoch (own transition).
- **Stale password proofs**: the hash the library verified must still be the stored hash under the per-adult lock (the B3-LOGIN-RESET-RACE fix).
- **Locks**: one auth request = one PostgreSQL transaction. The per-adult lock comes first, and the session row is locked before its step-up proofs (B3-SESSION-CASCADE-LOCK). Clock checks run after lock waits (R2).
- **Qualification guard**: a change removing a current Superadmin qualification is refused to the runtime. Other writers lock `staff_guard` and recount (`last_superadmin`). There is no runtime role-grant write, no self-promotion and no broad staff function.
- **No native bypass**: nine native routes are wrapped. Every two-factor plugin endpoint returns 404 and is never called. A password reset never yields MFA assurance.
- **Secrets**: never in logs, URLs, analytics, storage or Git. The QR is an inert data-URI SVG (exact-pinned `uqr@0.1.3`, integrity verified by Codex). One-time material lives only in page memory, bound to a secret lifetime; late answers are never shown.
- **Rendered check** (Root manual review, published B app):
  - Staff password-only sign-in reaches only the limited MFA challenge.
  - Blank-code validation focuses the summary.
  - Lost-factor guidance requires operator identity verification.
  - The existing fictional Superadmin's TOTP sign-in reaches the account page: MFA enabled, 8 h absolute / 30 min idle, and only the count of 10 remaining codes is shown.
  - Administration displays « Espace en préparation »; the pedagogical area rejects the role; no staff function is available.
  - No password or factor was changed through the browser review.

**Assessment:** the backend controls were independently verified on real PostgreSQL and over actual HTTP (§10). The UI paths are verified by Root's single full E2E run of 72 on the current `7eb0fffc…`, earlier by the same run on `151ee638…`, and by Root's manual review of the B app built from `2ab86882…`, whose UI files are byte-identical (§2, §11, §12).

The first CI failure (40453505332) was in test-output redaction. The second (40459158973) exposed a **runtime defect in the auth rate-limit storage**, B3-RATE-LIMIT-FIRST-INSERT-RACE. Two related storage defects followed (§10, §14). None of the three is in MFA verification, sessions or password handling. All three affect the rate limiter that guards the auth routes, including the MFA-adjacent change-password route.

Current state of the `7eb0fffc…` correction (committed as `ae5fce2`):
- passed: Root's independent unit 278 / integration 388, the storage probes, the full 72 E2E with 216 fresh a11y audits, actual HTTP and the account review;
- remote: CI run 40471883176 on exact `ae5fce2` **succeeded** (all 21 steps; unit 278, integration 388, privacy gate 36, remote E2E 60; [receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json)).

Remaining limits are in §14.

## 9. Database migration results

| # | File | SHA-256 | Notes |
|---|---|---|---|
| 0003 | `0003_children_enrollments_grants.sql` | `3b6902fc…` | 3B.1, generated + reviewed |
| 0004 | `0004_rls_context_and_policies.sql` | `704c844b…` | 3B.1, hand-written |
| 0005 | `0005_invitations_and_membership_links.sql` | `e136ae38…` | 3B.2, generated |
| 0006 | `0006_invitation_rls_context_and_grants.sql` | `cb74e159…` | 3B.2, hand-written |
| 0007 | `0007_account_and_staff_mfa.sql` | `b4911e4fc2db4f75957efa014c45cd81cad1ca79af5f68963894dc5642811404` | 3B.3, generated |
| 0008 | `0008_mfa_invariants_and_grants.sql` | `b954a50cc9706d85ae0f15fe6531795a28ebdb0664c9471199d8b415f33fb7ae` | 3B.3, hand-written |

Root's final source hash manifest independently confirms **both** 0007 and 0008 (`codex-batch3-final-source-ui-review.json` `migration_sha256`; per-file in `source-snapshot.json`). The earlier draft wording "0007 writer-computed only" is superseded: it was true only before Root's final snapshot.

- Migrations are forward-only and atomic (one migrator transaction); there are no down migrations (D9). The 0000–0006 SQL files and snapshots are byte-identical (14 files). The journal is append-only: 7 original entries identical, 2 appended, 9 total.
- Tested on disposable databases: clean install, idempotent re-run, upgrades with data from 0002, 0004 and 0006 (0006 with live parent sessions that stay valid), and failure atomicity.
- Codex migration-core review: 21 real-PostgreSQL checks on 0008 PASS. They cover runtime-created security state, credential/epoch bumps, stale-epoch session refusal, permanent flip-back invalidation, forbidden role/guard/secret privileges, an observed guard wait, concurrent Superadmin removal with one winner, and combined-condition and multi-row rollbacks.
- The isolated B dev database was migrated forward in batch3-backend-publish-00. Its 18 pre-existing tables (284 rows) stayed byte-identical over their old columns, 13 security-state rows were back-filled, and a second migrate run was a no-op. The final CSS-only B app rebuild (fix-03) ran no migration. The CI correction (repair commit `5173dbc`) changes no migration, snapshot or journal and wrote nothing to the dev database. The rate-limit correction `7eb0fffc…` (commit `ae5fce2`) adds no migration and no schema change either: it reuses the existing `auth_rate_limit` table (key, count, last_request). The B app republication (`f51c6832…`) ran no migration and left all 26 B tables byte-identical. The 2 legacy raw-key rate rows were left inert and unpurged.

## 10. Authorization and tenant-isolation test evidence

- **12 mandatory RLS negatives** (owner §6) are proven as `teka_app` on real PostgreSQL and through real route handlers/HTTP (mapping: `docs/phase3b/SECURITY.md` §5). They include pooled-connection reuse, failed-transaction leakage, and fail-closed handling of expired or malformed context.
- **3B.1/3B.2 Codex probes**: B1-MUTATION-REVOCATION-01 reproduced, then fixed over HTTP (401, row unchanged); actual HTTP core 31 + edge 36; transport 9 (committed in `docs/phase3b/evidence/`).
- **3B.3 actual HTTP** against the published backend (image `691eea5e…`, source `57c6b77c…`; matrix [`codex-batch3-independent-verification-matrix.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-independent-verification-matrix.json)):
  - **I2/I3** account and staff MFA: 58 checks PASS across two honest attempts ([receipt](docs/phase3b/evidence/codex/batch3/codex-batch3-account-mfa-http-review.json)).
  - **I4** rotation, regeneration and guarded recovery: 43 PASS ([receipt](docs/phase3b/evidence/codex/batch3/codex-batch3-mfa-rotation-recovery-http-review.json)).
  - **I5/I6** epoch, role flip-back and post-wait expiry: 57 PASS. Lock waits were observed in `pg_stat_activity`, with labelled time-only fixtures on Root's own challenge ([receipt](docs/phase3b/evidence/codex/batch3/codex-batch3-epoch-expiry-http-review.json)).
  - Root's own setup mistakes are recorded as such in the receipts, not as product findings: an unsupported role choice, a non-existent API path, an over-strict 429 assertion, and a first Mailpit read limited to page one. So are Root-owned limiter fixtures.
- **Login/reset race (B3-LOGIN-RESET-RACE, P2)**:
  - Confirmed by Root on the old `4fa3755` image.
  - Closed on the rebuilt backend `691eea5e…` (I1, `codex-batch3-login-reset-closure-review.json`).
  - Reconfirmed on the `40c0173f…` image at 01:39Z ([`codex-batch3-login-reset-final-runtime-probe.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-login-reset-final-runtime-probe.json)): an actual lock wait was observed and the old in-flight login was serialised before the reset. After the reset, both old cookies returned 401 with 0 sessions; the old password then returned 401 and the new password 200.
  - Root states that the final `d95ad370…` app has identical backend files, with a CSS-only runtime delta. **No separate probe of `d95ad370…` is claimed.**
- **Session cascade**: Codex's original real-PG control produced `40P01`, and the session-before-proof order is safe in Codex's added control. The fixed function and seven real-handler races pass in the independent 371-test suite. No full socket-race claim is made.
- **Closed and verified**:
  - safe unknown-outcome reporting;
  - lost responses after commit;
  - late one-time responses cleared through the secret lifetime;
  - fresh staff sign-in after an uncertain MFA sign-in;
  - security-epoch locks;
  - the recovery-identity guard (a lost staff answer bound to the existing parent).
- Role coverage: parents (no household, owner, caregiver with read or record, no grant), staff with and without a factor, former staff, and suspended or unverified adults.
- **Provenance of these closures.** The P2 code, race and backend closures above rest on the actual HTTP probes against the images named in each receipt, using the I1–I6 fictional fixtures only. The CI correction does not touch any of those backend files, and these probes were not re-run on `151ee638…`. The fresh real-PG 371 and E2E 72 runs on `151ee638…` (§11) re-exercise the same code automatically. The `7eb0fffc…` correction changes the rate-limit wrapper and storage only. The I1–I6 probes were not re-run on it; its real-PG 388 run and Root's full E2E 72 run on it re-exercise the same flows.

### Rate-limit storage findings and proofs (source `7eb0fffc…`, commit `ae5fce2`)

Background: Better Auth 1.7.13 (exact-pinned) applies its own rate-limit rules to the 9 allowlisted native auth routes. The rules are: default 60 s / 60; sign-in and sign-up 60 / 5; send-verification and request-reset 300 / 3; reset POST 300 / 5; reset GET `/reset-password/*` 60 / 10; verify-email 60 / 10; sign-out 60 / 20; change-password 300 / 5. The library keys each bucket `<ip>|<path>`, under the fixed local client bucket `127.0.0.1` (R48). Up to `151ee638…` the library's own `database` storage kept these counters in `auth_rate_limit`, inside the wrapper's single request transaction. Teka's own domain counters (`teka:` keys, DB clock; step-up 600 s / 5, account security 600 s / 30, MFA 300 s / 10, invitation 600 s / 30) share that table. None of these limits changed.

- **B3-RATE-LIMIT-FIRST-INSERT-RACE (P2, runtime concurrency; the 40459158973 failure).**
  - **Mechanism:** when a bucket row is missing, the library storage INSERTs it. A concurrent INSERT of the same key fails with 23505. Inside the request transaction (no savepoint) that aborts the outer transaction, so the library's catch-and-reread fails with 25P02 and the wrapper answers 500.
  - **Root reproduction on `151ee638…`** ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-limit-concurrency-reproduction.json); actual handler, `teka_app`, disposable DB, labelled INSERT barrier): six concurrent first verifications → 302 × 1 + 500 × 5 (25P02), no cookies.
  - **The existing-row path was already correct:** a bucket at 9 of 10, row held, six concurrent → 1 allowed, 5 rate-limited, count 10. **No lost-update defect is claimed.**
  - **Fix part 1 (L0, `http.ts`):** the first statement of every wrapped auth transaction is now `pg_advisory_xact_lock` on one of **9 constant route families**. It runs before session resolution, the per-adult lock (L2) and step-up/proof locks, including in change-password. `/reset-password/*` covers every per-token key, so the lock label contains no bearer. The lock is transaction-scoped and released at COMMIT/ROLLBACK.
  - **Fix part 2 (storage, below):** the INSERT itself became an atomic UPSERT that cannot raise 23505.
  - **Proofs (`tests/integration/auth-rate-limit-race.test.ts`, real PostgreSQL):**
    - six first verification uses → 302 × 6, 1 « confirmé » + 5 « déjà utilisé », 0 cookies, count 6, 0 advisory locks left;
    - six first sign-ups against max 5 → 5 accepted + 1 × 429, **5 accounts**, **5 mails**, count 5, and the next attempt 429;
    - the storage alone on six pooled connections (no wrapper lock, all six at the INSERT gate) → **5 allowed, 1 refused** (retryAfter 1–60), count 5;
    - a vendor-storage negative control reproduces 302 × 1 + 500 × 5, and the 9-of-10 positive control holds;
    - coverage, lock order and release at pool max 1.

    Root's replay of the original probe on `7eb0fffc…`: 302 × 6 (1 / 5), no PostgreSQL error; control 1 / 5 / count 10 ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-limit-storage-concurrency-postfix.json)).
- **B3-NATIVE-RATE-KEY-SECRET (P2, secret at rest).**
  - **Defect:** the library key for `GET /reset-password/:token` is `127.0.0.1|/reset-password/<token>`, and the old storage persisted it in `auth_rate_limit.key`. A raw reset bearer was therefore stored, although verification identifiers are otherwise stored hashed. Root reproduced it with a NONSECRET marker on `8b7a4558…` ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-rate-storage-reproduction.json)).
  - **Fix:** `src/server/auth/rate-storage.ts` implements the pinned library's **documented** `rateLimit.customStorage.consume` contract, using the existing `auth_rate_limit` table. The stored key is `native:v1:` + hex SHA-256 of a domain-separation label and the **whole** library key. It is deterministic (one bucket in every process), distinct keys stay distinct, and it cannot collide with `teka:` keys or raw keys, which contain `|`. Only the digest is a SQL parameter. The raw key never reaches SQL, lock labels, columns or logs.
  - Rules, the path/IP grouping and the 429 with `Retry-After` stay with the library and are unchanged.
  - The digest gives column/parameter confidentiality. It is **not encryption and not password cryptography**; no custom cryptography is involved.
  - **Proofs:**
    - a **real issued reset token** (request-reset → recording mailer → GET landing 302): every key matches `^native:v1:[0-9a-f]{64}$`; the bearer appears in no column (raw, encoded, path or full key) and no console line; the landing row equals the digest of the library key; the token then resets the password (200);
    - stable keys across two independent pools, and distinct keys giving distinct rows;
    - a vendor-storage negative control shows the raw path in the key;
    - Root's postfix finds the marker not persisted, all keys opaque and the expected digest present ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-rate-storage-postfix.json));
    - Root's actual HTTP on the published B app: no raw marker, reset digest row present ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-published-http.json)).
- **B3-NATIVE-RATE-CLEANUP (P2, quota integrity and availability).**
  - **Defect:** after a window reset, the library storage ran a **table-wide** delete of rows older than its longest native window (300 s) inside the auth request. Root reproduced two effects on `8b7a4558…`:
    - a valid 600 s `teka:` domain counter aged 500 s was deleted, which **reopened that quota**;
    - two expired different-family requests each waited on the other's row → **deadlock → 302 / 500**.
  - **Fix:** one statement per hit, `INSERT … ON CONFLICT (key) DO UPDATE … WHERE (window elapsed OR count < max) RETURNING count`, on the **target row only**. There is no DELETE and no read or write of any other row. Domain rows, other native buckets and legacy rows are never touched, so no cross-row cycle exists.
  - The statement runs in the **same request transaction on the same connection**, after L0, with the library's JS clock read after L0 is granted.
  - An accepted hit increments the count or resets an elapsed window, and moves the rolling clock. A refused hit leaves the row unchanged; its `retryAfter` = max(1, ceil((last + window − now) / 1000)), from a read of that row.
  - **Proofs:**
    - the domain row survives and **stays denied**;
    - two expired different-family requests → **302 / 200**, no 40P01, no 500, `pg_stat_database.deadlocks` unchanged after 1.5 s;
    - a controlled-clock test: refused hits leave the row's count and timestamp unchanged, while `retryAfter` decreases with elapsed time (60, 50, then 1 just before the window ends). Once the window has elapsed, an accepted hit opens a fresh window (count 1). Accepted hits roll the window, and the next refusal again reports 60;
    - four real vendor-storage negative controls (first insert, raw key, domain-row deletion, deadlock).

    Root's postfix: domain row survived, quota not weakened, 302 / 200, 0 deadlocks.
- **Old-code control:** the same 17-test file run against the `5173dbc` `auth.ts` (library storage) mounted read-only gives **4 specific failures / 13 passed**. The failures are the real reset link, the domain-row survival, the cross-family deadlock and coverage (raw key). The negative and positive controls pass on both, as designed.
- **Independent QA on `7eb0fffc…`** ([backend review](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-backend-review.json), [final review](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-final-review.json)):
  - writer: focused 17, unit 278, integration 388;
  - Root: type, lint, build, unit 278, integration 388 (3420 registered, 0 hits), privacy gate 36, the three storage cases and both race cases;
  - Root's single full E2E run of 72 and 216 fresh a11y audits: PASS (§11, §12);
  - Root's actual HTTP on the published B app: 8/8.
- **Stated trade-offs** (Root-reviewed, not hidden):
  - **Retention:** there is no request-time pruning. Inactive opaque rows accumulate, including one row per distinct reset-token landing, valid or invalid, that passes the wrapper's format check. A purge outside any auth transaction is reviewed under R31: it may delete only `native:v1:` rows older than the longest configured native window (300 s). It is **not implemented**.
  - **Legacy rows:** raw-key rows written by the old storage in an existing dev database are inert. They are never read, rewritten, imported or purged, which amounts to a one-time bucket window reset on upgrade. On the published B app Root counted legacy raw native rows 1 and raw reset rows 0, **counts only**. **No old secret is claimed purged.**
  - **Refusal path:** a refused hit does one extra SELECT of its own row to compute `retryAfter`. On the singleton pool instance (direct handler calls only) that SELECT is a separate statement, so it may observe a timestamp changed by a concurrent request in between. **No one-direction bound is established:** for example, a concurrent later window reset writes a newer `last_request`, which can give a **larger** interval relative to the refused hit's own earlier clock. The value is only clamped to ≥ 1. Through the supported runtime HTTP wrapper the SELECT runs in the same transaction under L0, so this caveat does not apply there; the quotas and counters themselves are verified. (The native writer's handoff for batch3-native-rate-storage-01 said the read "can only shorten" the value; that historical receipt is kept as written, but the claim is not adopted.)
  - No 3A, schema, migration, dependency or infrastructure change. The fixed local client bucket and the trusted-proxy design before production (R48) remain.

## 11. Unit, integration and E2E results

| Run | Source | Result |
|---|---|---|
| Codex 3B.2 (verdict) | `aaee38d4…` | unit 222, integration 252, E2E 47, 0 skipped/flaky |
| Codex 3B.3 backend | `57c6b77c…` (277 files) | type, lint, build PASS; unit 260 (13 files); integration 371 (23 files, 0 skipped, artifact scan 0 hits); privacy gates 14 + 12; `npm ls` 30 clean; audits 0 high / 0 critical / 4 moderate |
| **Root real-PG integration** | `86ec8e7e…` (296 files) | **371/371, 23 files, 0 skipped**; 3368 registered values, 0 artifact hits ([receipt](docs/phase3b/evidence/codex/batch3/codex-batch3-ui-independent-db-01/integration.json), [review](docs/phase3b/evidence/codex/batch3/codex-batch3-ui-independent-db-review.json)). Executed on `86ec`, **not re-executed on `2ab86882…`**. Root reuses it because the server, API, contracts, integration, unit and dependency files have identical hashes. Only 7 UI/test/helper paths changed since that snapshot (see below) |
| Root privacy gate core-03 | final helper hashes | 31 actual Playwright checks + 11 direct NONSECRET parser/path checks PASS; integration gate 14 unchanged ([review](docs/phase3b/evidence/codex/batch3/codex-batch3-ui-privacy-preflight-03-review.json), [parser v2](docs/phase3b/evidence/codex/batch3/codex-batch3-ui-privacy-03-parser-probe-v2.json)) |
| Claude UI01 self-runs (**not one single green invocation**) | UI01 | non-live 47/47; account 8/8; MFA first run 10 pass / 4 fail (test defects), corrected reruns PASS; account a11y 3/3; one full invocation 71 pass / 1 fail; live trio **25/25** on the final core-03 helpers. Every run's artifact scan had 0 hits. The single failure was a false positive: the ordinary word « entre-temps » (from the `version_conflict` title « Modifié entre-temps ») had been over-registered as code-shaped by the guard's former whole-text scan. The earlier "Next payload collision" explanation was only a theory and was disproved |
| Root first full run (historical) | `54ec4e80…` | **71 passed, 1 failed**, 0 skipped/flaky (1918 registered values, 0 artifact hits). The failure was a stale partial-wording assertion at `account.spec.ts:203`; the real held-request regression stayed intact. Root's manual review found B3-UI-LONG-ACCOUNT-TEXT at the same time. Both were fixed in fix-03 |
| Root final checks (historical) | `2ab86882…` | typecheck, lint, production build PASS; unit 268/268 (13 files); **`npm ls` 30 top-level, 0 problems; `npm audit` and `--omit=dev` exit 1 with 4 moderate, 0 high, 0 critical** (the high/critical threshold passes; the count is not zero) — [`codex-batch3-final-independent-02/`](docs/phase3b/evidence/codex/batch3/codex-batch3-final-independent-02/). The lockfile and every dependency file are unchanged in `151ee638…`, and in `7eb0fffc…` (no dependency change), so these `npm ls` and audit results are retained. The CI run on `5173dbc` passed its fresh production audit step |
| Root single full E2E (historical) | `2ab86882…` | **72 expected / 0 skipped / 0 unexpected / 0 flaky** in one invocation (04:38–04:53Z). The privacy gate ran first; artifact scan 1929 registered values, **0 hits**; report environment redacted ([`e2e.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-final-independent-02/e2e.json)). The runner's own Next server (port 3100) and disposable database were used, **not** the published B app |
| Remote CI run 40453505332 | `e1808ea` (= `2ab86882…`) | **FAILED**: unit 268, integration 371 (3368 / 0 hits) and build passed, then the integration privacy gate failed 13/14; **E2E not run** (§13) |
| Claude ci-privacy-fix-00 (writer) | `151ee638…` | typecheck, lint PASS; unit 276/276 (13 files; +8 NONSECRET redaction tests, which fail 7 of 15 against the `e1808ea` redaction); integration privacy gate 18 + 18 = 36/36 under both outer `GITHUB_ACTIONS` settings, and failing as expected with the `e1808ea` redaction mounted; the old 14 checks pass unchanged; Playwright gate 31/31 under both settings; parser probe 11/11; real-PG 371/371 (23 files, 3368 registered, 0 hits). E2E 72 not run by the writer |
| Root independent privacy controls (history) | `151ee638…` | **Integration privacy gate 36/36 (default 18, GitHub 18) PASS under both outer environments**, with the original encoded leak gone ([postfix](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-integration-privacy-postfix.json)). **Longest visible sentinel prefix through the actual guarded runner 26 (default) / 39 (GitHub) → 0 / 0**, full sentinel absent in both modes, counts and failure locations kept, no actual secret used ([before](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-integration-prefix-reproduction.json), [after](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-integration-prefix-postfix.json)). Parser 11/11 ([probe](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-parser-probe.json)); Playwright privacy gate 31 PASS ([receipt](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-independent-01/privacy-browser.json)). Core-04 review approved the 21-file hash map and the actual 3-file diff; no reporter or gate disabled ([`codex-batch3-ui-privacy-preflight-04-review.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ui-privacy-preflight-04-review.json), `PASS_REVISED_CORE04_LIVE_MFA_PRECONDITION`) |
| Root fresh checks (history) | `151ee638…` (296 hashes identical before / after) | **typecheck, lint, production build PASS; unit 276/276 (13 files)** ([`codex-batch3-ci-fix-independent-01/`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-independent-01/)) |
| Root real-PG integration (history) | `151ee638…` | **371/371, 23 files, 0 skipped; 3368 registered values, 0 artifact hits** (05:41–05:43Z, [receipt](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-independent-01/integration.json)). Root tied it to the frozen source with before/after hashes ([`codex-batch3-ci-fix-independent-pg-review.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-independent-pg-review.json)). A stale, ignored `test-results/vitest-integration.json` from 2026-10-26 22:00Z was **not** used or copied |
| Root single full E2E (history; not a `7eb0fffc…` result) | `151ee638…` | **72 expected / 0 skipped / 0 unexpected / 0 flaky** in one invocation (05:46–06:00Z). Privacy gate first; artifact scan **1922 registered values, 0 hits**; report environment redacted ([`e2e.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-independent-01/e2e.json)). Runner-owned Next server (port 3100) and disposable database, not the published B app. The same run regenerated the 216 a11y result files (§12) |
| Final review of the then-current source (history) | `151ee638…` | **PASS**, `SOURCE_CORRECTION_PASS_TO_REPAIR_INDEX_REVIEW` ([`codex-batch3-ci-fix-final-review.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-fix-final-review.json)); not owner acceptance |
| **Remote CI run 40459158973** | `5173dbc` (= `151ee638…`) | **FAILED** (job 122039407453): unit 276 passed; **integration 370 passed / 1 failed / 371** (22 + 1 files; 3368 registered, 0 hits). Failed case: `auth-flows.test.ts:202` « the same link used concurrently is reported as confirmed exactly once », where five 500 responses had no `Location` → `TypeError: Invalid URL`, and PostgreSQL logged duplicate `auth_rate_limit` key errors (23505 → 25P02). Build, privacy gate and E2E **skipped**. Not rerun ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-repair-ci-failed-02.json)) |
| Claude rate-limit-fix-00 (writer) | `8b7a4558…` (297 files) | type, lint PASS; unit 277; integration 379 (24 files; 3410 registered, 0 hits); race file 8/8; old-red 5 failed / 3 passed against the `5173dbc` `http.ts` |
| Claude native-rate-storage-01 (writer) | `7eb0fffc…` (298 files) | type, lint PASS; focused race file **17/17**; unit **278/278** (13 files); integration **388/388** (24 files; 3420 registered, 0 hits; 0 driver-parameter or `SERVER_ERROR` lines); old-auth overlay **4 specific failures / 13 passed**. Full E2E, build and privacy gate not run by the writer |
| **Root independent checks, current source** | **`7eb0fffc…`** (298 files, frozen; = `ae5fce2`) | **typecheck, lint, production build PASS; unit 278/278 (13 files); real-PG integration 388/388 (24 files; 3420 registered, 0 artifact hits); integration privacy gate PASS in both reporter modes (36)** ([`codex-batch3-native-storage-independent-01/`](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-independent-01/)). Storage probe 3 cases and concurrency replay 2 cases PASS. Backend review `PASS_TO_PUBLISH_ISOLATED_B` ([review](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-backend-review.json)) |
| **Root single full E2E, current source** | **`7eb0fffc…`** (298 hashes identical before / after) | **72 expected / 0 skipped / 0 unexpected / 0 flaky** in one invocation (07:40–07:54Z, exit 0). Privacy gate first; artifact scan **1929 registered values, 0 hits**; report environment redacted ([`e2e.json`](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-independent-01/e2e.json)). Runner-owned Next server (port 3100) and a disposable database, **not** the published B app. The same run regenerated the 216 a11y files, all PASS (§12). Cleanup: 0 disposable databases, 0 registries, 0 tools containers ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-cleanup.json)) |
| **Root final review, current source** | `7eb0fffc…` | **PASS**, `PASS_TO_SOURCE_ONLY_INDEX_REVIEW` ([`codex-batch3-native-storage-final-review.json`](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-final-review.json)): all source and backend checks, full 72, privacy gate and 0 artifacts, 216 a11y, runtime, published HTTP, four widths, accepted 3A, dependency mapping, cleanup, and 367 / 14 / 7 + 2; not owner acceptance |
| Dependency checks, current source | `7eb0fffc…` | **Not rerun.** `package.json` and `package-lock.json` are byte-unchanged, so Root mapped them to the earlier actual `npm ls` (30 direct, 0 problems) and full / production audits (0 high, 0 critical, 4 moderate) ([mapping](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-dependency-preservation.json)) |
| **Remote CI run 40471883176** | `ae5fce2` (= `7eb0fffc…`) | **SUCCESS** (job 122080695898, all 21 steps successful): unit **278** (13 files); real-PG integration **388** (24 files; 3420 registered values, 0 artifact hits); integration privacy gate **36** (default 18 + GitHub 18); production build; remote E2E **60 passed** (15.2 min; 1922 registered values, 0 browser artifact hits; Playwright privacy gate PASS) ([Root receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json)). The remote E2E list excludes `visual-a11y.spec.ts` (the 12 global visual cases), so 60 is not comparable with the local 72; the CI pedagogy step skips the 3 pinned-PDF hashes |

**Seven paths changed since the `86ec` real-PG snapshot** (Root map in [`codex-batch3-final-source-ui-review.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-final-source-ui-review.json)):
- `src/app/globals.css`
- `src/components/account/AccountSettings.tsx`
- `src/components/account/PasswordSection.tsx`
- `tests/e2e/account-a11y.spec.ts`
- `tests/e2e/account.spec.ts`
- `tests/e2e/mfa.spec.ts`
- `tests/e2e/support/live.ts`

The protected server, API, contracts, integration, unit and dependency delta is empty.

**Three further paths changed from `2ab86882…` to `151ee638…`**, all test infrastructure: `scripts/e2e/redaction.ts`, `scripts/test/integration-privacy-gate.ts` and `tests/unit/redaction.test.ts`. `tests/unit/redaction.test.ts` is the only changed unit file, which is why unit grows from 268 to 276. The integration tests themselves are unchanged; their output is redacted by the changed shared `redaction.ts`.

**Seven paths changed from `151ee638…` to `7eb0fffc…` (commit `ae5fce2`).**
- Runtime: `src/server/auth/auth.ts` (wires `customStorage`), `src/server/auth/http.ts` (L0 family lock) and the new `src/server/auth/rate-storage.ts`.
- Tests: the new `tests/integration/auth-rate-limit-race.test.ts` (17), one key assertion in `tests/integration/account.test.ts`, a status-first tally in `tests/integration/auth-flows.test.ts`, and two unit tests in `tests/unit/policy-and-http.test.ts`.

That is why unit grows from 276 to 278 and integration from 371 to 388. No UI, public, schema, migration, dependency, root config or workflow file changed.

## 12. Accessibility and independent browser QA

**Current state (`7eb0fffc…`, commit `ae5fce2`).**
- All 128 UI/public files are byte-identical to the sources of the earlier reviews (Root comparison).
- **Root's fresh 216 automated audits on `7eb0fffc…`: all PASS** ([review](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-a11y-review.json)). They were regenerated by Root's single full E2E run of 72 on the runner's own Next server (port 3100) and a disposable database (§11): children 40, invitations 60, global visual 40, account 64 and 12 no-media MFA audits. Every file was fresh from this run, with the expected count, no overflow, landmarks, French language, named controls, target sizes, image alternatives and 0 axe violations; the MFA file also passed its no-media and secret-fit checks. The 5 files are copied byte-exact to [`codex/batch3-rate-storage/a11y-current/`](docs/phase3b/evidence/codex/batch3-rate-storage/a11y-current/).
  - The 5 files are byte-identical to the earlier `151ee638…` and `2ab86882…` copies, because the audit output is deterministic and the UI is unchanged. Root's new receipt binds them to this fresh run. The earlier copies keep their own provenance and are not relabelled.
  - **Checker correction (Root, scratch only).** Root's first scratch reader expected a boolean language field in every file. The unchanged non-MFA files store the literal `fr`, while the MFA file stores a boolean exact-`fr` check, so the first reading reported FAIL on the four non-MFA files. Root corrected the reader. There was no product or test change and no regression rerun. The original failed-reader receipt is kept as Root's scratch attempt (not copied). The corrected reading is the PASS above.
- **Root's fresh manual account review on the published B app `f51c6832…` on `localhost:3001` (built from `7eb0fffc…`; a different environment from the automated run): PASS** ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-manual-browser-review.json)).
  - An existing fictional parent without a household signed in through the UI and reached the account page.
  - Four **new top-of-account viewport captures** at 360/390/768/1440 (1000 px high, DPR 2) were copied byte-exact to [`codex/batch3-rate-storage/browser-batch3-native-storage/`](docs/phase3b/evidence/codex/batch3-rate-storage/browser-batch3-native-storage/) with Root's manifest.
  - Root measured document width = viewport width, 0 device-text overflow, 0 non-empty credential fields and 0 one-time material.
  - Signed out through the UI. No profile, password, MFA, household or permission change.
  - These are viewport captures, not full pages. They do not re-certify MFA, keyboard or dialog behaviour.
- The 19 earlier images keep their `2ab86882…` / `d95ad370…` provenance and are **never relabelled**.

**Provenance (history, `151ee638…` draft).**
- The **automated axe/layout audits were current for `151ee638…`**: Root's fresh single full run on `151ee638…` regenerated all 216, copied byte-exact to [`codex/batch3-correction/a11y/`](docs/phase3b/evidence/codex/batch3-correction/a11y/). They are byte-identical to the earlier `2ab86882…` copies in [`codex/batch3/a11y/`](docs/phase3b/evidence/codex/batch3/a11y/), because the audit output is deterministic and the runtime is identical. The earlier copies stay in place as the record of the `2ab86882…` run.
- The **manual browser review and its 19 images** come from the B app `d95ad370…` built from `2ab86882…`. They stay valid for `151ee638…` because the runtime is identical (§2), but they keep their `2ab86882…` provenance and are **never relabelled**. They were not retaken.

- **Axe/layout audits: 216 in Root's fresh full run on `151ee638…`, all PASS** (same 216 in the earlier `2ab86882…` run; 0 violations, 0 overflow, 0 small targets):
  - **140** in the earlier suites: children 40, invitations 60, global visual 40;
  - **64** safe account/MFA screen entries over 17 safe views at 360/390/768/1440, including « Activation non confirmée » and « Code de récupération non confirmé »;
  - **12** no-media audits of the actual key/QR, enrolment-codes and regenerated-codes views. These record counts, geometry booleans and axe rule ids only: no screenshot and no node HTML.

  The screenshot file names in the first four files are ignored E2E outputs and are not copied. The four required widths (360/390/768/1440) and the no-media scope of the 12 secret-screen audits were scope-verified by Root in the final review.
- **Root manual browser review of the published B app, built from `2ab86882…`** ([`codex-batch3-final-manual-browser-review.json`](docs/phase3b/evidence/codex/batch3/codex-batch3-final-manual-browser-review.json), `PASS_WITH_STATED_LIMITS`):
  - **19 eligible screenshots** at 360/390/768/1440, copied byte-exact to [`codex/batch3-screenshots/`](docs/phase3b/evidence/codex/batch3-screenshots/) with a curated manifest that keeps Codex's entries.
  - **3 diagnostic captures excluded** (a capture without `captureBeyondViewport`, a full-document clip that omitted the top-layer dialog, and a paint-geometry mismatch). Each was replaced by a correct capture. The initial DPR1 images were also excluded.
  - Verified: caregiver account and parent without a household at four widths; own two-device list; profile and MFA validation (summary focus, Tab to the error link, Enter to the field, visible outline); revoke dialog centred, with Escape returning focus and nothing submitted; staff challenge, lost-factor guidance, the Superadmin account and the staff denial states; sign-out through the UI.
  - The earlier real mobile overflow (document 395 px at 360 and 390) and its device-row structural cause are closed (fix-03).
- Capture conditions: Chromium in Codex's in-app browser, CDP virtual CSS viewports at DPR 2. **No real device, Safari, Firefox or assistive-technology test, and no WCAG certification.** One-time key/QR/recovery-code screens were never captured manually; only the no-media audit covers them.
- pagehide/pageshow regressions use **simulated PageTransitionEvents**, because Playwright's Chromium does not keep pages in the back/forward cache. A real navigation away and back is tested separately. This is not an actual BFcache certification (R53).
- 3B.2 browser captures stay as committed (17 images). The path erratum stands as written in the evidence index: all 18 Codex capture entries are in `browser-batch2/manifest.json`, `browser-batch2-final/` holds only `dialog-geometry.json`, and one partial capture was not copied.

## 13. GitHub Actions results

- `4fa3755` (3B.1 + 3B.2): run [40368130811](https://github.com/ipanga/teka_edu/actions/runs/40368130811) `success`, with unit 222, integration 252 and remote E2E 35 (excluding `visual-a11y.spec.ts`). The pinned-PDF hash check was skipped remotely because the PDF cache is git-ignored; the local `--require-sources` check passes.
- **`e1808ea` (3B.3 implementation): run [40453505332](https://github.com/ipanga/teka_edu/actions/runs/40453505332), job 122021402043, completed with conclusion `failure`.** Source: Root's actual GitHub connector reads of the run, the job and the decoded job log, of which only safe gate booleans and counts were kept ([`codex-batch3-implementation-ci-failed-01.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-implementation-ci-failed-01.json)).
  - **Succeeded:** set-up, checkout, pedagogy baseline (pinned-PDF hashes skipped as before), Node 24.22.1, masked ephemeral secrets, lockfile install, security audit, typecheck, lint, unit 268, migrations on a clean database with an idempotent re-run, integration 371 (3368 registered, 0 artifact hits) and the production build.
  - **Failed:** step 15, the integration privacy gate (non-secret sentinels, deliberate failures). It passed 13 of 14 checks; `guarded_emission_has_no_sentinel` was false and every other check true (5 failure locations kept, control leak reproduced).
  - **Skipped:** step 16, E2E, so the expected 60 remote E2E tests **did not run**.
  - batch3-package-final-docs-01 wrote while this run was in progress (Root's ≈05:08Z read) and made its verdict depend on the run succeeding. The run did not succeed, so that verdict does not stand.
  - The old commit is **not rerun**, and no success is claimed for it. The failure stays in the record.
- **Root's diagnosis** (independent NONSECRET reproductions [`codex-batch3-ci-integration-privacy-reproduction.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-integration-privacy-reproduction.json) and [`codex-batch3-ci-integration-prefix-reproduction.json`](docs/phase3b/evidence/codex/batch3-correction/codex-batch3-ci-integration-prefix-reproduction.json); booleans, counts and sentinel-masked NONSECRET excerpts only), confirmed by the writer against the installed packages:
  - **GitHub annotation encoding.** With `GITHUB_ACTIONS=true`, Vitest 5.0.5 adds its `github-actions` reporter, which writes `::error` annotations. It escapes the message (`%`→`%25`, CR→`%0D`, LF→`%0A`) and the properties (`:`→`%3A`, `,`→`%2C`). The guarded cookie value has the shape `<token>.<signature>` with URL-encoded characters in the signature, so its encoded `%2F` part appeared as `%252F`. The literal redaction matched only the token half and left the escaped signature half visible. **This is the CI failure.** Locally, without `GITHUB_ACTIONS`, the reporter is absent, which is why the earlier local gate (14 checks) passed.
  - **Scope of the exposure.** What was **observed** was the NONSECRET random gate sentinel, and only that. The mechanism itself was not specific to the sentinel: any credential-bearing value appearing in a **failed** test assertion under the GitHub reporter could have been partly emitted the same way. No leak of a real credential was observed, and none is claimed.
  - **Abbreviated prefix.** Chai 6.3.0's bundled loupe truncates strings longer than 40 characters to a prefix followed by `…`. Root measured the longest visible sentinel prefix in the guarded output through the actual guarded runner: **26 characters** in the default reporter, which the old gate did not detect because it looked for the full sentinel only, and **39** in the GitHub reporter, where the full sentinel was present. Vitest's diff truncation, which uses `...`, is the same class.
  - Not value channels: the Vitest job summary (`GITHUB_STEP_SUMMARY`, stats and flaky test names only) and Playwright, whose configs pin `list` + `json` reporters with no GitHub reporter.
- **Correction** (batch3-ci-privacy-fix-00, three test-infrastructure files; no reporter disabled, no check removed or weakened):
  - `scripts/e2e/redaction.ts` now redacts each registered value in a bounded set of **whole** forms. A value has at most 7 by construction: raw, `encodeURIComponent`, the GitHub data- and property-escaped forms of both, and JSON-escaped. The set is cached per value and never split into fragments.
  - It also redacts an abbreviated prefix of 6 or more characters of a **credential-shaped** value when the prefix ends right before a known truncation tail (`…`, `...` or an escaped `…`). The tail is kept. The longest prefix is found by binary search in the sorted forms.
  - Order: ANSI strip, then abbreviated prefixes, then all whole forms. The artifact scan uses the same matching.
  - `scripts/test/integration-privacy-gate.ts` always runs the whole gate in **both** reporter environments (default: `GITHUB_ACTIONS` removed; GitHub: `GITHUB_ACTIONS=true`), whatever its own environment. Each mode keeps the old 14 checks unchanged and adds four, for 18 per mode and **36 in total**:
    - no 8-character sentinel fragment in guarded output, with the artifact check also strengthened to 8-character fragments;
    - an unsafe control that shows the abbreviated prefix;
    - GitHub mode: exactly one annotation per failure (5), and an unsafe control showing the GitHub-escaped signature;
    - default mode: no annotation, and an unsafe control showing the unescaped encoded signature.
  - `tests/unit/redaction.test.ts`: 8 new NONSECRET regressions (15 in the file).
- **Status of the privacy correction:**
  - Root's fresh full QA on `151ee638…` passed (§11; core-04 approved; final review PASS). This is historical and not a result for `7eb0fffc…`.
  - The reviewed repair commit `5173dbc` is pushed normally.
  - Run 40459158973 skipped the integration privacy gate (below), so the fix was then not remotely proven. Root's independent privacy gate 36 on `7eb0fffc…` passed locally. **It is now remotely proven:** run 40471883176 on `ae5fce2` passed the integration privacy gate with 36 checks in both reporter modes, and its E2E artifact scan had 0 hits (below).
- **`5173dbc` (repair): run [40459158973](https://github.com/ipanga/teka_edu/actions/runs/40459158973), job 122039407453, completed with conclusion `failure`** ([`codex-batch3-repair-ci-failed-02.json`](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-repair-ci-failed-02.json); Root's GitHub reads, safe counts only).
  - **Succeeded:** set-up, containers, checkout, pedagogy baseline (pinned-PDF hashes skipped), Node 24.22.1, masked ephemeral secrets, lockfile install, security audit, typecheck, lint, unit **276**, and migrations on a clean database with an idempotent re-run.
  - **Failed:** step 13, integration, at **370 passed / 1 failed of 371** (22 files passed, 1 failed; 3368 registered values, 0 artifact hits). The failing case is `tests/integration/auth-flows.test.ts:202`, « the same link used concurrently is reported as confirmed exactly once (atomic claim) ». Five of six responses were HTTP 500 without `Location`, so the test's URL parse threw `TypeError: Invalid URL`. The PostgreSQL log shows duplicate `auth_rate_limit` key errors.
  - **Skipped:** step 14 production build, step 15 integration privacy gate and step 16 E2E. The account, MFA and account-a11y specs therefore did not run remotely in this run (they first ran remotely in 40471883176, below).
  - **Not the cause:** the deadlock in the job's PostgreSQL log is the deliberately expected session-cascade negative control.
  - **Cause:** B3-RATE-LIMIT-FIRST-INSERT-RACE (§10, §14). The test asserted the URL before the status tally, so the 500s surfaced as a URL error. The `7eb0fffc…` test asserts the status tally first.
  - The run is **not rerun** (Root: no blind retry), and no pass is claimed.
- **`ae5fce2` (rate-limit storage correction): run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) (workflow `quality`, push, attempt 1), job 122080695898, exact head `ae5fce2c21c25fe48e62b2de36c5ad301b639b93`, completed with conclusion `success`** ([`codex-batch3-rate-storage-source-ci-review.json`](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json), `PASS_SOURCE_HEAD_CI`; Root's actual GitHub connector reads of the run, the job, its steps and the decoded final job log, parsed in memory only and not saved; safe counts and summary lines only).
  - **All 21 steps succeeded:** set-up, containers, checkout, pedagogy baseline (both validators on the accepted files; pinned-PDF hashes **skipped**), Node 24.22.1, masked ephemeral secrets, lockfile install, security audit, typecheck, lint, unit **278** (13 files), migrations on a clean database with an idempotent re-run, integration **388** (24 files; 3420 registered values, 0 artifact hits), the production build, the integration privacy gate, E2E, the result-summary step and the post/clean-up steps.
  - **Integration privacy gate:** ok in both modes, 18 + 18 = **36** checks (default: 5 failure locations, 0 annotations; GitHub: 5 failure locations, 5 annotations). This is the first remote proof of the B3-CI-GITHUB-ANNOTATION-REDACTION correction.
  - **Remote E2E: 60 passed (15.2 min)**; browser artifact scan 1922 registered values, **0 hits**; Playwright privacy gate PASS. The account, MFA and account-a11y specs ran remotely for the first time.
  - **Limits, not merged with local counts:** the remote list excludes `visual-a11y.spec.ts` (the 12 global visual cases), and the pinned-PDF hashes are skipped. Root's local full 72 E2E with 216 a11y audits, and the 3 pinned PDFs with both validators, passed separately.
  - This closes the remote-CI gate of the rate-limit findings (R56–R59). It does not erase the two failed runs above, which stay **FAILED and not rerun**.
- Workflow changes in `e1808ea`, unchanged by `5173dbc`: a 50-minute timeout (real 30 s TOTP periods), an integration privacy gate step, and the account, MFA and account-a11y specs added to the E2E list (expected remote E2E: 60 tests, still excluding `visual-a11y.spec.ts`; not comparable with the 72 local tests). No deployment job or secret.
- The documentation commit carrying this report gets its own CI run. It is not part of this report: Root verifies it after the reviewed push. No documentation-head CI result is claimed here.

## 14. Corrected findings and outstanding risks

**Corrected (with proof):**

| ID | Severity | Closure |
|---|---|---|
| B1-MUTATION-REVOCATION-01 | P2 | Guarded writes with a typed abort; Codex's fixed probe gets 401 with the row unchanged |
| B2-UNCERTAIN-ACCEPT-UI, B2-UNUSABLE-SUCCESS-BODY, B2-SHAPED-204, B2-DIALOG-POSITION, R44 | P2/P3 | Codex 3B.2 verdict |
| B3-LOGIN-RESET-RACE | P2 | Confirmed by Codex on the old `4fa3755` image: an obsolete password check could mint a usable session after a completed reset. Fixed by binding the verified hash under the per-adult lock. Closed on the rebuilt backend `691eea5e…` and reconfirmed on `40c0173f…`; backend files identical in `d95ad370…`. The fix ships in `e1808ea`, not in `4fa3755` |
| B3-SESSION-CASCADE-LOCK | P2 | Original real-PG `40P01`; fixed with session-before-proof ordering; independent real-handler races PASS |
| B3-PRIVACY-ADAPTED-SPECS, B3-PW-WORKER-ANSI | — | Central registration before assertions; ANSI codes stripped before redaction; gates PASS |
| B3-LIVE-SESSION-LIST | P3 | Only effective sessions listed (staff idle/absolute limits applied) |
| R1–R4 source-gate refinements (state-row INSERT privilege, statement-time/rotation lifecycle, qualification removal, commit/error boundaries) | — | Implemented; independent tests PASS |
| B3-E2E-EARLY-SECRET-ASSERTION | P2 | Codex's **NONSECRET** control showed that an unregistered early DOM assertion could leak a sentinel into test output. Live tests now register every secret-bearing answer and its display variants **before** the browser receives it. **No actual earlier live leak is claimed** |
| B3-UI-LATE-SECRET-RESPONSE, B3-UI-INFLIGHT-RECONCILIATION (incl. the existing-parent / lost-staff-answer identity guard), B3-UI-NOTIFICATION-TRUTH, B3-UI-STAFF-RECOVERY-GUIDANCE | P2/P3 | Fixed in UI01 with browser regressions; two remaining copy items fixed in copy02 |
| Stale E2E assertions after copy02 | — | `account.spec.ts:158` (final-docs-00) and `:203` (fix-03): only the `hasText` value changed; the real held-request and lost-answer tests are unchanged |
| B3-UI-LONG-ACCOUNT-TEXT | P3 (layout, not a security defect) | The `dd` min-content width and the closed `<dialog>` as the row's last child pushed the mobile document to 395 px. Fixed in CSS only (`overflow-wrap:anywhere`, the button spans the row); the fixture now uses a 60-character local part; Root's manual review shows width = viewport at all four widths |
| **B3-CI-GITHUB-ANNOTATION-REDACTION** (R56) | **P2 (test privacy / CI blocker; not a product defect)** | Found by the actual failed run 40453505332. The GitHub-annotation-escaped signature half and the abbreviated prefix of a guarded value were left unredacted (§13). **The observed exposure involved only the NONSECRET random gate sentinel. The underlying gap could have affected credential-bearing values in failed test assertions. No leak of a real credential was observed or is claimed.** Fixed in three test-infrastructure files (`151ee638…`, committed as `5173dbc`). **Locally closed (history, `151ee638…`):** Root's independent NONSECRET controls passed (dual-mode gate 36, prefix 26/39 → 0, Playwright 31, parser 11), and so did Root's fresh full regression (unit 276, integration 371, E2E 72, 216 a11y). No reporter or gate was disabled, and the unsafe controls, failure locations and counts were kept. Root's dual-mode gate 36 also passes on `7eb0fffc…`. Run 40459158973 on `5173dbc` FAILED at integration and **skipped** the privacy gate, so it proved nothing about this fix. **Remotely closed:** run 40471883176 on `ae5fce2` passed the integration privacy gate (36 checks, 18 + 18) and E2E 60 with 0 browser artifact hits ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json)) |
| **B3-RATE-LIMIT-FIRST-INSERT-RACE** | **P2 (runtime concurrency / CI blocker)** | Found by the actual failed run 40459158973. Concurrent first use of a missing library bucket hit 23505 on INSERT, which aborted the outer request transaction (25P02) → 500. The existing-row path (9 of 10) was already correct; **no lost update is claimed**. Fixed in `7eb0fffc…` (commit `ae5fce2`) by the L0 constant 9-family transaction advisory lock as the first statement of every wrapped auth transaction (before adult/session/proof locks; no bearer in any label), plus the atomic UPSERT storage. Proofs (§10): six first verifications 302 × 6 (1 confirmed, 5 already used); six first sign-ups vs max 5 → 5 accounts, 5 mails, 1 refused; storage alone on six pooled connections → 5 allowed, 1 refused; Root's replay PASS; Root's full local QA PASS. **Remotely closed:** run 40471883176 on `ae5fce2` passed integration 388, including the concurrent verification case that failed in 40459158973 ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json)) |
| **B3-NATIVE-RATE-KEY-SECRET** | **P2 (secret at rest in the dev/test DB)** | Found by Root's review of the library storage (first noted, unverified, by rate-limit-fix-00). The old storage persisted the raw `/reset-password/<bearer>` library key in `auth_rate_limit.key`. Fixed in `7eb0fffc…` (commit `ae5fce2`): the documented `customStorage.consume` contract stores `native:v1:` + domain-separated SHA-256 of the whole library key, and the raw key never reaches SQL, locks or columns. The rules, IP/path grouping and 429 are unchanged. Proven with a real issued reset token, stable/distinct-key tests, a vendor negative control, Root's postfix and actual HTTP. Digest ≠ encryption or password cryptography. Legacy dev rows are **not purged** (R31) |
| **B3-NATIVE-RATE-CLEANUP** | **P2 (quota integrity / availability)** | Found by Root's review (first noted, unverified, by rate-limit-fix-00). The library's table-wide 300 s prune inside auth requests deleted a valid 600 s domain counter, reopening the quota. It also made two expired different-family requests deadlock (302 / 500). Fixed in `7eb0fffc…` (commit `ae5fce2`) by a target-row-only atomic UPSERT, with no DELETE and no other row touched, in the same transaction after L0. Proofs: the domain counter stays denied; two expired families → 302 / 200, no 40P01 / 500; rolling-clock and refusal semantics hold; four vendor negative controls; the old-auth overlay fails 4 specific tests. Root postfix PASS. Trade-off: inactive rows accumulate (R31) |

**Product defects found after the earlier "no remaining blocking product defect" statement.** That statement (Root's `2ab86882…` / `151ee638…` review) is **withdrawn as a current conclusion**. Run 40459158973 exposed B3-RATE-LIMIT-FIRST-INSERT-RACE, a runtime defect, and Root's follow-up review found the two native-storage defects. All three are fixed in `7eb0fffc…`, committed and pushed as `ae5fce2`, which passed Root's full local QA and its exact-head CI run 40471883176 (success). No blocking product defect is known for local development after that QA and CI. This is bounded by the tests and reviews run, not a proof of absence; the pre-production gates below remain.

**Limits of the corrected test-output guard** (Root core-04 review and the fix task's stated limits). These are bounded, documented forms, not a universal secrecy guarantee:
- **Prefixes shorter than 6 characters are not redacted**, because they cannot be told apart from coincidental text. The integration gate requires that no 8-character sentinel fragment remains.
- **Prefix redaction applies only to credential-shaped values** (token charset, optional space groups). Structured values (SVG, data URIs, URLs, `otpauth`) are matched as whole forms only, so a truncated public prefix of them is not abbreviated. Their token parts are registered separately by the harness.
- **At most 7 whole forms per value** (raw, URI-encoded, GitHub data- and property-escaped of both, JSON-escaped). There is no fragment expansion. Loupe's quote/backslash escaping is not a separate form, because credential-shaped values contain neither character.
- **Coverage is limited to known encodings and observed reporter formats** (Vitest default and `github-actions`, chai/loupe `…`, Vitest diff `...`, escaped `…`). A new reporter or encoding must be added and tested explicitly.
- **Performance:** each value has a bounded number of cached forms, and prefix matching uses binary search in the sorted forms. The only measurement is one unit regression with 3000 values and 2000 ellipses; the actual integration run registers 3368 values and completed normally. This is evidence for the observed sizes, **not an algorithmic proof**.
- The Vitest job summary still writes sentinel-run statistics (no values) to `GITHUB_STEP_SUMMARY`, as before.
- The parser probe label `NONSECRET_CORE03_BEHAVIOR` prints partly as `[secret]` with both the `e1808ea` and the new redaction. This is a pre-existing registration of an aligned 6-character QR piece, not a change.
- The existing R52 limit (an all-letter code embedded in a JSON sentence under an unexpected key) is retained unchanged.

**Gates before the 3B verdict can be finalised:**
1. ~~Root's full 72 E2E with the current 216 a11y/layout audits on `7eb0fffc…`.~~ **Done: PASS** (§11, §12).
2. ~~Root's actual-index review of a separate source-only staging of exactly the 7 source/test paths.~~ **Done: PASS** (§2).
3. ~~The reviewed source commit and its normal push.~~ **Done:** `ae5fce2` (§2).
4. ~~An **actual successful** CI run of that exact head.~~ **Done: SUCCESS**, run 40471883176, all 21 steps ([receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json); §13).
5. **Next:** Root's review of the staged documentation and evidence index.
6. **Next:** the reviewed documentation commit, its normal push and Root's verification of its CI run (not cited in this report).

Runs 40453505332 on `e1808ea` and 40459158973 on `5173dbc` FAILED. They are not rerun and are no longer gates.

**Outstanding / production gates (not resolved by 3B):**
- legal/privacy review and final legal texts (R12, R30);
- trusted-proxy rate limiting (R25, R48): the fixed local client bucket `127.0.0.1` is local-grade, and there is no production abuse-prevention claim;
- response-timing equalisation (R34);
- a maintained password blocklist (R27);
- retention/purge jobs (R31). These now include the reviewed but **unimplemented** purge of inactive `native:v1:` rate rows older than 300 s, run outside any auth transaction, and a decision on the inert, unpurged legacy raw-key dev rows;
- 4 moderate tooling advisories (R28);
- Chromium-only QA, with no real device, Safari, Firefox or assistive technology (R29);
- production SMTP deliverability (R55);
- a real-browser BFcache check (R53);
- a written operator identity-verification procedure (R54);
- the test-guard shape limit (R52): an all-letter recovery code embedded in a longer JSON sentence under an unexpected key is not shape-registered. The strict DTO always sends codes as whole values under `recoveryCodes`, and those are registered; future contract changes must extend the guard. The actual code alphabet has 62 symbols, so the 3.8 % figure in an earlier native checkpoint (36-symbol alphabet) does not apply;
- staff functions remain disabled;
- RLS is not a defence against runtime compromise (R36), and the definer helpers are a single point of trust (R37).

Ledger: `docs/RISKS.md`.

**Privacy scope of the evidence.** The repository receives only allowlisted Root receipts, the a11y result files and 23 screenshots of non-secret screens (19 earlier on `d95ad370…`, 4 new on `f51c6832…`). The checks behind that are known-value and pattern scans with stated limits:
- Root compared 68 known private values against the staged blobs of the implementation commit, the repair commit and the rate-storage source commit `ae5fce2` (0 hits each).
- Root's artifact scans covered 1929 registered values in the `2ab86882…` E2E run, 1922 in the `151ee638…` E2E run and 1929 in the `7eb0fffc…` E2E run (0 hits each). The remote CI run 40471883176 on `ae5fce2` reported 3420 registered integration values and 1922 registered browser values, 0 hits each.
- batch3-package-final-docs-01 ran a shape scan over its copied JSON (0 hits).
- batch3-package-final-docs-02 copied 23 CI-failure, CI-correction and current-source Root receipts and the 5 current a11y files into `codex/batch3-correction/` ([manifest](docs/phase3b/evidence/B3_CORRECTION_COPY_MANIFEST.json)). Its shape scan hit only the word NONSECRET in Root's text and, in Root's CI-failure reproduction, the loupe-truncated NONSECRET sentinel prefix kept as evidence of the failure. Both were reviewed; neither is a credential.
- The 53 earlier copies, the 19 images and the curated manifest are unchanged.
- batch3-rate-storage-docs-draft-00 copied Root's 25 allowlisted files into `codex/batch3-rate-storage/` ([manifest](docs/phase3b/evidence/B3_RATE_STORAGE_COPY_MANIFEST.json)): 20 receipts and probes, including the actual failed repair-head CI receipt; one capture manifest; and four new account viewport PNGs. Its shape scan of the 21 JSON files hit only the word NONSECRET in the scope text of two probes, which was reviewed and is not a credential. The 28 correction copies are unchanged.
- batch3-rate-storage-final-package-00 copied Root's 17 further allowlisted files into the same folder (manifest 25 → 42): the final local QA review, the E2E receipt, the a11y review, the after-QA source snapshot and preservation, cleanup, the 3A after-comparison, the dependency mapping, the pre-commit remote read, the source index review, the commit acknowledgement, the publication review, and the 5 current a11y files. The earlier 25 copies are unchanged.
- batch3-final-docs-stage-01 copied Root's receipt of the actual successful CI run 40471883176 on `ae5fce2` into the same folder (manifest 42 → 43), byte-exact. It holds safe counts, step conclusions, gate booleans and summary lines only; Root parsed the raw job log (256551 bytes) in memory and did not save it. The earlier 42 copies are unchanged. (The previous package, final-package-00, had no receipt to copy and left the CI state pending; nothing was fabricated.)

There is no OCR of images and no universal secrecy claim. Never copied: passwords, QR images, MFA keys, recovery codes, session tokens, cookies, secret registries, native event logs, raw test logs and private fixtures.

## 15. Explicitly deferred functionality

Not implemented in 3B, as instructed:
- daily lesson delivery and completion;
- learning-session event processing;
- individual progress statistics (the `record` grant is a stored and enforced permission only);
- global child-derived analytics;
- the full Superadmin operational dashboard and user management;
- editorial publishing and monthly lesson generation;
- native Flutter apps;
- private offline PWA data;
- parent MFA and passkeys;
- e-mail change, export, deletion and ownership transfer (pending legal policy);
- an outbox/resend for e-mail;
- production deployment, VPS, SSH, DNS, Traefik/Cloudflare and legacy data.

The API and schema stay extensible: the enrollment `UNIQUE (id, child_id, household_id)` key supports future learning-session FKs, and `teka_rls_can_record_child` exists.

## 16. Recommended Phase 3C implementation sequence

Recommendation only. Phase 3C is not authorised and nothing below has been implemented.

1. Owner review of this report; confirm the 3C scope and any legal constraints on learning data.
2. A learning-session schema keyed to `child_enrollment`, with composite tenant FKs and FORCE RLS using `teka_rls_can_record_child` / `can_read_child`. One session per child per actual day, keeping the planned date, actual date and ingestion time separate.
3. A curriculum integration read model from the accepted Phase 1 baseline, tool-generated with no hand edits.
4. Observation recording (immutable, effective vs historical) with guarded writes (the R43 rule), idempotency and truthful handling of lost answers.
5. Child-specific progress views with exact definitions; completion never implies mastery.
6. The same verification discipline: real-PG negatives as `teka_app`, actual HTTP probes, four-width browser QA, privacy gates, reviewed commits and exact-head CI. Following the 3B.3 lessons, privacy gates should also run locally under the CI reporter environment (`GITHUB_ACTIONS=true`) before a push. Third-party storage used inside a request transaction should also be reviewed for first-insert races, table-wide side effects and secrets in keys before it is relied on.

## 17. Final PASS / PASS WITH BLOCKERS / FAIL verdict

**Final verdict: PASS WITH BLOCKERS (local development).** All authorised Phase 3B local features and QA are complete. The blockers are the mandatory pre-production gates below; they block any production use, not local development. Owner acceptance is PENDING.
- The corrected source `7eb0fffc…` is committed and pushed as `ae5fce2c21c25fe48e62b2de36c5ad301b639b93`. Its run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) (job 122080695898) **completed with conclusion `success`**, all 21 steps successful ([Root receipt](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json), `PASS_SOURCE_HEAD_CI`): unit 278, real-PG integration 388 (3420 registered, 0 hits), integration privacy gate 36 (18 + 18), production build, remote E2E 60 (15.2 min; 1922 registered, 0 browser artifact hits). The remote list excludes the 12 global visual cases and the pinned-PDF hashes are skipped; Root's local full 72 / 216 a11y and 3 pinned PDFs with both validators passed separately.
- Run [40453505332](https://github.com/ipanga/teka_edu/actions/runs/40453505332) on `e1808ea` **FAILED** at the integration privacy gate (13/14; E2E not run).
- Run [40459158973](https://github.com/ipanga/teka_edu/actions/runs/40459158973) on `5173dbc9d1fe85b049e3ea428062adfb52a506ae` **FAILED** at integration (370 / 1 / 371; 23505 → 25P02; B3-RATE-LIMIT-FIRST-INSERT-RACE). Build, privacy gate and E2E were skipped.
- Neither failed run is rerun, and no pass is claimed for either. The success of 40471883176 is a new run on a new head; it does not change those results.
- This verdict rests on the source-head CI. The documentation commit carrying this report and its own CI are verified by Root after the push; no documentation-head CI result is claimed here.

**History of the third condition.** The batch3-rate-storage-final-package-00 draft held the verdict PENDING while run 40471883176 was in progress, with PASS WITH BLOCKERS prepared to apply only on Root's receipt of an actual success. That receipt now exists, so the prepared verdict applies.

**History of the second condition.** The batch3-package-final-docs-02 draft prepared "PASS WITH BLOCKERS" conditioned on run 40459158973 succeeding. That run failed, so the conditioned verdict did not stand. The failure is recorded, not hidden.

**History of the earlier condition.** The draft from batch3-package-final-docs-01 gave "PASS WITH BLOCKERS, conditioned on the actual success of run [40453505332](https://github.com/ipanga/teka_edu/actions/runs/40453505332) on `e1808ea4fb07b1bc6b6669ecf5b8fdcfdcd815e8`". That run **failed** at the integration privacy gate, with E2E not run, so the conditioned verdict did not stand. The failure was reported and fixed through a reviewed change (B3-CI-GITHUB-ANNOTATION-REDACTION, §13, §14). It is not rerun or hidden.

- **Root's final local QA on the current source `7eb0fffc…` = `ae5fce2` (local development): PASS** ([final review](docs/phase3b/evidence/codex/batch3-rate-storage/codex-batch3-native-storage-final-review.json)):
  - typecheck, lint and production build;
  - unit 278 (13 files);
  - real-PG integration 388 (24 files; 3420 registered, 0 hits);
  - integration privacy gate 36 in both reporter modes;
  - a single full E2E run of 72 (0 skipped / flaky / unexpected; 1929 registered, 0 artifact hits; report environment redacted), on the runner's own Next server (port 3100) and a disposable database;
  - 216 fresh a11y/layout audits, all PASS (children 40, invitations 60, visual 40, account 64, 12 no-media MFA), after Root's scratch-reader correction (§12);
  - the storage probe (3 cases) and the original concurrency probe replay (2 cases);
  - the isolated B app `f51c6832…` / `4bd0ded2…` on `localhost:3001`: runtime 10/10, actual HTTP 8/8, and a fresh four-width account review with 4 new safe viewport images;
  - cleanup 0 / 0 / 0; 298 source hashes identical before and after; preservation 367 / 14 / 7 + 2; 128 UI/public hashes unchanged; accepted 3A `.env`, 3 containers and 12 fingerprints exact after the publication;
  - dependencies mapped by unchanged `package.json` / `package-lock.json` hashes to the earlier `npm ls` (30 direct, 0 problems) and audits (0 high / 0 critical / 4 moderate); not rerun.
- **Source commit:** `ae5fce2`, reviewed index (68 known private values, 0 hits), normal push, GitHub verified, index empty (§2).
- **Source CI:** run 40471883176 on exact `ae5fce2`, **success**, all 21 steps (above; §13).
- **Earlier evidence, retained with its own provenance and not relabelled:**
  - all three batches are implemented;
  - **Root's fresh full QA on the then-current frozen source `151ee638…` passed (history; not a `7eb0fffc…` result and not remote success):**
    - typecheck, lint and build;
    - unit 276;
    - real-PG integration 371 (3368 registered, 0 hits);
    - a single full E2E run of 72 (0 skipped / flaky / unexpected; 1922 registered, 0 hits);
    - 216 a11y/layout audits;
    - NONSECRET privacy controls (gate 36, prefix 26/39 → 0, Playwright 31, parser 11);
    - preservation 367 / 14 / 7 + 2, and cleanup;
  - retained with their own provenance:
    - the manual four-width review with 19 images and the runtime hardening, from the B app built from `2ab86882…`;
    - the actual HTTP probes I1–I6, run on the images named in their receipts;
    - the security-notice check (local Mailpit);
    - `npm ls` / audits from the unchanged lockfile;
    - pedagogy;
  - the implementation (`e1808ea`), the repair (`5173dbc`) and the rate-storage correction (`ae5fce2`) are committed and pushed normally, each after Root's actual-index review.
- **Product defects:** three P2 rate-limit storage defects were found after the earlier "no remaining blocking product defect" statement, which is withdrawn as a current conclusion (§14). They are fixed in `7eb0fffc…` (commit `ae5fce2`), which passed Root's full local QA and its exact-head CI. No blocking product defect is known for local development; this is bounded by the tests and reviews run (§14).
- **Blockers (mandatory before any production use):** the pre-production security, legal/privacy, real-device and assistive-technology, SMTP deliverability and operational gates in §14. These include trusted-proxy rate limiting (R48) and rate-row retention with the inert, unpurged legacy rows (R31). The remote-CI gate of R56–R59 is closed by run 40471883176; their remaining pre-production items stay open in `docs/RISKS.md`.
- **Still to follow:**
  1. ~~Root's receipt for the actual result of run 40471883176 on `ae5fce2`, and this report updated with its exact counts and steps.~~ **Done** (this package).
  2. Root's review of the actual staged documentation index;
  3. the documentation commit (without `--no-verify`) and its normal push, only after Root's separate acknowledgement;
  4. Root's verification of the CI run on that documentation head, linked in Root's final handover.
- **Owner acceptance: PENDING.** Work stops here: Phase 3C and production are not authorised, and staff functions stay disabled (`STAFF_FUNCTIONS_AVAILABLE=false`).
