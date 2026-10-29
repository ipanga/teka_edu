# TEKA_EDU_PHASE3D_EDITORIAL_AND_RESEND_REPORT

> **Phase 3D final report, 2026-10-29.** Claude Code CLI (native Claude Max subscription) wrote it under Codex (Root) orchestration, from Root's fully reviewed private draft of Native task 19d.
>
> - **Scoped verdict (§18):** PASS WITH BLOCKERS within the verified local scope, ready for owner review.
> - **Owner acceptance: false.** Production readiness: false. Genuine owner acceptance: 0. Canonical real lessons: 0.
> - **Corrected-source CI:** run [40927316427](https://github.com/ipanga/teka_edu/actions/runs/40927316427) (job 123636173461, attempt 1) on exact `62ae8947f4ca8573f13064a930f81467f32f5919` **SUCCEEDED**, with all 25 job steps successful. Root verified it independently from the actual run, jobs, logs and artifact ([Root's receipt](docs/phase3d/evidence/codex/final/root-corrected-source-ci-success-62ae8947.json)).
> - **Final documentation head CI:** this is a required delivery gate, verified by Root OUT OF BAND before delivery. It was not known when this report was written, and this report does not claim it (§2, §15).

Written by Claude Code CLI (native Claude Max subscription) under Codex (Root) orchestration. "Root" means Codex, the independent reviewer. Evidence links point to byte-exact copies of Root's receipts committed under `docs/phase3d/evidence/codex/`:

- [`d1/`](docs/phase3d/evidence/codex/d1/COPY_MANIFEST.json): 19 copies plus a manifest;
- [`d2/`](docs/phase3d/evidence/codex/d2/COPY_MANIFEST.json): 10 copies plus a manifest;
- [`d3/`](docs/phase3d/evidence/codex/d3/README.md): 45 copies, a [manifest](docs/phase3d/evidence/codex/d3/COPY_MANIFEST.json) and a README;
- [`d3-readiness/`](docs/phase3d/evidence/codex/d3-readiness/README.md): 19 copies, a [manifest](docs/phase3d/evidence/codex/d3-readiness/COPY_MANIFEST.json) and a README, committed in `62ae8947…`;
- [`final/`](docs/phase3d/evidence/codex/final/README.md): 6 copies of Root's corrected-source CI success and review receipts, a [manifest](docs/phase3d/evidence/codex/final/COPY_MANIFEST.json) and a README, added by the commit that adds this report.

The 99 earlier proof paths (`d1/`, `d2/`, `d3/`, `d3-readiness/`) are frozen and unchanged; `final/` adds 8 new paths. Three kinds of evidence are kept apart throughout:

- **Root's original execution or review.** Root ran it or looked at it directly.
- **Claude's self-tests.** Claude ran them. Where Root inspected Claude's reports, they are "inspected by Root", never "run by Root".
- **Dated, source-bound runs.** Each result belongs to the source state it ran on and is never relabelled as a run on another source.

There are three source states (standard / extended binding digests):

| State | Standard | Extended | Commit |
|---|---|---|---|
| Broad baseline | 459 `75c2a7d3…` | 460 `058b18f5…` | never committed |
| Caption-corrected (finding 12) | 459 `4bf771db…` | 460 `5c687958…` | `e7a128e2…` (source CI FAILED) |
| **Current** readiness-corrected | 463 `1ade9a44df13d2be73864dd0082ca872c50aa24b1c04cfc80db8210e2c7fbaa6` | 464 `eab917d9bc1cf3c515202a543b6a2e3503ee3f7f95e49d2f91d10a34899268f9` | `62ae8947…` (source CI SUCCESS) |

## 1. Executive summary

Phase 3D prepares Teka Edu to receive, review, approve and locally publish monthly lesson packages. It also integrates Resend as the future production transactional e-mail provider. The owner authorised it on 2026-10-28 (« Phase 3C acceptance and Phase 3D authorization »). It was built in three batches, each reviewed by Root:

- **3D.1 (e-mail).** A provider architecture behind the unchanged `Mailer` interface: a pure French renderer (local and production modes), Mailpit for local development and CI, and a Resend transport over an injected client. Durable token-free security notices go through an outbox with guarded transitions; token-bearing mails stay in memory, observed afterwards by a best-effort metadata ledger. Webhooks are **deferred** (Root decision W2), and the design is documented.
- **3D.2 (editorial backend).** An editorial workflow over the 3C.2 publication tables, with immutable revisions and append-only editorial history:
  - 13 restricted `SECURITY DEFINER` functions that re-derive actor, role, MFA and fresh-auth in SQL;
  - four revision-bound QA gates and finding lineage;
  - presentation-bound owner decisions and local publication, safety withdrawal and restore.
- **3D.3 (editorial UI).** French `/pedagogie` pages, parents' revision-bound illustrations, A4 print, a separate editorial browser suite, and Root's full review of a fictional lifecycle.

**The first D3 source CI failed, and a readiness correction followed.** The D3 source commit `e7a128e2…` was pushed, and its first actual source CI (run 40879029355, attempt 1) **FAILED**: 2 default browser cases failed, and the editorial step was skipped. It was never passed or rerun, and it stays recorded as failed. A bounded diagnosis (Native14) inferred, without directly observing it, that controls were used before React had hydrated the page. Root then recorded two NEW source findings after the earlier 12 were closed: D3-CI-CONTROLS-BEFORE-HYDRATION (P2) and D3-NATIVE-FORM-QUERY-CREDENTIALS (P1), together tracked as R90. The correction (a shared `ClientForm` with native POST and a disabled fieldset until the client is ready) was self-tested by Claude, reviewed by Root, run in the local runtime, reviewed in Root's actual browser, and committed as `62ae8947…`. **Its exact corrected-source CI run 40927316427 SUCCEEDED** (all 25 job steps), as Root verified independently.

**What is verified** (details in §5, §12, §13, §14 and §15):

- **Root's local gates.** Root's local D3 gate was **PASS WITH BLOCKERS** with the first 12 Root source findings closed ([`root-d3-final-local-gate-01.json`](docs/phase3d/evidence/codex/d3/root-d3-final-local-gate-01.json)). Root's local readiness review then PASSED for the two new findings ([`root-readiness-local-complete-review-01.json`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-local-complete-review-01.json)).
- **The corrected-source CI (GitHub Actions; Root verified).** On `62ae8947…`: unit 620 / 27 files; real PostgreSQL 17 integration 641 / 35 files (8481 registered values, 0 hits); integration privacy 24 / 24 (default) + 25 / 25 (GitHub reporter) checks true; default browser 73 / 73 and editorial browser 2 / 2, each case passing exactly once with retry 0, and 0 skipped / unexpected / flaky; both browser privacy gates PASS (2115 and 1009 registered values, 0 hits); 240 a11y rows in 7 JSON files, all with 0 axe violations and 0 overflow at four widths ([receipt](docs/phase3d/evidence/codex/final/root-corrected-source-ci-success-62ae8947.json)). With the two findings verified corrected locally and this exact CI green, Root resolved **R90 within the verified local / Chromium scope**. That is not a production approval.
- **Root's independent execution on the broad baseline source:** unit 620, full real PostgreSQL 641 / 35 files, privacy 24 + 25, type / lint / build / bundle, audit, pedagogy 57 + 35 and the pinned 3 PDF hashes, plus its original protocol checks (6 client-wire cases, 2 actual-PG actor cases, 1 actual-PG caregiver case). These are dated baseline results.
- **Root's actual browser reviews:** the Chrome lifecycle review, the four-width recapture of the corrected receipt, and Root's actual readiness checks on the current runtime image `bee96cb2…`. Those checks covered a fresh sign-in of the existing fictional owner with the EXISTING password and actual MFA (no password was changed or newly provisioned), four widths, an empty owner form, anonymous SSR and data preservation.
- **Claude's self-tests:** Native06 (baseline), Native08 (caption-corrected source) and Native15 (current readiness source: type 0, lint 0, unit 620, one build, focused 7 / 7, full local default 85 / 85, editorial 2 / 2, 280 a11y rows at 0). Root inspected them; Root did not run them. These local counts are not CI counts (§13).

**Git.** Accepted 3C head `de339f7` → D1 `179c191` (actual CI SUCCESS) → D2 `bf3fc83` (actual CI SUCCESS) → D3 source `e7a128e` (actual CI **FAILED**) → readiness correction `62ae894` (actual CI **SUCCESS**, verified by Root). The final documentation commit is the commit that adds this report. Its hash is not recorded in it, and Root verifies its exact-head CI out of band before delivery (§2, §15).

**What is NOT done or NOT proved:**

- no real monthly lesson and no genuine owner acceptance (count 0);
- the editorial feature has only the `disabled` and `fixture` modes. A genuine canonical monthly import and its positive acceptance path were **never exercised** (§8);
- no Resend account access, API call, key access or send; the official SDK factory code exists but is not runtime-imported, wired or activated;
- no webhook handler;
- no production, VPS, DNS, TLS or Cloudflare action;
- no real e-mail-client rendering, delivery, bounce or complaint data;
- no real device, Safari, Firefox or assistive-technology testing.

No actual credential leak or production incident was OBSERVED or CLAIMED by this scoped testing. The P1 native-GET behaviour was observed only with a non-credential sentinel, aborted in the browser before any server (§14). This is a statement about the testing done here, not a guarantee about every historical, private or external system.

The open blockers are listed in §16.

**Verdict (§18):** **PASS WITH BLOCKERS within the verified local scope, ready for owner review.** Owner acceptance: **false**. Production readiness: **false**. The final documentation head CI remains a required delivery gate that Root verifies out of band. The implementation and Root's review of Phase 3D are complete within that scope; Phase 3D is not owner-accepted and not production-ready.

## 2. Git baseline and commits

| Item | Value |
|---|---|
| Accepted 3C head (start of 3D) | `de339f71f73e454d1b61b1cc5913ec5d22b6ae8c`, owner-accepted 2026-10-28 within its verified local scope. Its final exact-head CI run [40612445327](https://github.com/ipanga/teka_edu/actions/runs/40612445327) succeeded (Root's verification) |
| Branch | `codex/phase3d-editorial-resend`, created from `de339f7`; never merged into the default branch; no PR |
| D1 (3D.1) | `179c19128bd82fa501ab8fdef41e1c47f3c97aba` « Integrate transactional email providers and durable notices » (parent `de339f7`, tree `2e3375d8…`, 96 reviewed paths, 19 evidence copies). Actual CI [40679254103](https://github.com/ipanga/teka_edu/actions/runs/40679254103) (job 122785439432): **SUCCESS** |
| D2 (3D.2) | `bf3fc83a2efb040255669f0bf114c60db4742071` « Implement protected editorial workflow and local publication » (parent `179c191`, tree `581950f1…`, 57 reviewed paths, 10 evidence copies). Actual CI [40744177689](https://github.com/ipanga/teka_edu/actions/runs/40744177689) (job 123013443269): **SUCCESS** |
| D3 source (3D.3) | `e7a128e282908d15e9196e37db28b5c2d395728d` « Build protected editorial review and fictional publication UI » (parent `bf3fc83…`, tree `d956e91321fa642960bc9d29bb81c5481164dc62`; 104 paths, of which 103 are regular files and 1 is the deletion of the legacy `src/app/pedagogie/[[...path]]/page.tsx`; 45 evidence copies plus manifest and README). Actual CI [40879029355](https://github.com/ipanga/teka_edu/actions/runs/40879029355) (job 123465266619, attempt 1): **FAILED**, never passed, not rerun |
| Readiness correction | `62ae8947f4ca8573f13064a930f81467f32f5919` « Guard client forms until hydration and use native POST » (single parent `e7a128e…`, tree `20f2c6ff4ab79d489178b2a64c0a127f96198b1c`; 48 paths, 23 modified and 25 added). Actual CI [40927316427](https://github.com/ipanga/teka_edu/actions/runs/40927316427) (job 123636173461, attempt 1): **SUCCESS**, all 25 job steps successful, verified by Root ([receipt](docs/phase3d/evidence/codex/final/root-corrected-source-ci-success-62ae8947.json)) |
| Final documentation commit | The commit that adds this report, the seven living-document updates and the `final/` evidence folder. Its hash and CI run are not known when it is written and are not recorded here. Root verifies its exact-head CI out of band before delivery. |

**D1 and D2 CI provenance.** Root re-verified both runs from the actual GitHub API, jobs and logs after the private audit loss ([`root-restored-d1-d2-ci.json`](docs/phase3d/evidence/codex/d3/root-restored-d1-d2-ci.json)): 24 successful steps each. The older raw temporary archives of those receipts are lost (R89) and were not reconstructed. Neither run tests D3.

**D3 source commit (Native task 11, Claude's actual run; Root's independent review).**

- Before the commit, Claude's checks passed: the staged path set and blob map equalled Root's gate; no unstaged or untracked file; source 459 `4bf771db…` / 460 `5c687958…`; the 41 frozen migration files, the 239 accepted files, the 31 D1 / D2 proof files and the 45 copies exact; `write-tree` equal to the approved tree.
- Claude made one ordinary commit and one ordinary non-force push to the dedicated branch. Native11 exited 0 with 0 stderr bytes.
- Root's review (private receipt `root-d3-source-push-review-01.json`, not committed) confirmed all 104 paths, the 460 source files, a clean worktree and index, and the GitHub API remote head `e7a128e…`.

**Readiness correction commit (Native task 18, Claude's actual run; Root's independent review).**

- **Contents.** The 48 paths are the 27 reviewed source / doc paths and the 21 curated readiness evidence paths:
  - 20 `src/` files (the new `ClientForm.tsx` and `useClientReady.ts`, 16 form files, `HouseholdSwitcher.tsx`, `globals.css`);
  - 2 test files (the new `tests/e2e/hydration.spec.ts` and `tests/e2e/support/readiness.ts`);
  - `.github/workflows/quality.yml`, which adds the hydration spec to the CI default browser invocation;
  - 4 living documents (`PROJECT_CONTEXT.md`, `docs/PHASE_STATUS.md`, `docs/RISKS.md`, `docs/phase3d/EDITORIAL_UI.md`);
  - 19 Root originals copied byte for byte, plus `COPY_MANIFEST.json` and `README.md`, in [`d3-readiness/`](docs/phase3d/evidence/codex/d3-readiness/README.md).
- **Before the commit**, under Root's gate 18, Claude's checks passed: 48 paths, 23 M / 25 A and 48 hashes equal to the gate; no unstaged or untracked file; index equal to worktree; `write-tree` equal to the approved tree; source 463 / 464 exact and equal to the tested source map; frozen 41 / 239 / 78 exact; the 19 copies equal to the selection and the originals unchanged.
- **Commit and push.** One ordinary `git commit` with normal hooks (no `--no-verify`, no amend), then one ordinary push to the dedicated branch (no force, no lease). `git ls-remote` showed the new head. Native18's CLI exited 0 with 0 stderr bytes.
- **Root's push review** ([`root-readiness-source-push-review-18.json`](docs/phase3d/evidence/codex/final/root-readiness-source-push-review-18.json)) independently verified the 48 committed hashes against the reviewed index, the 464 source inputs against the actually tested bytes, the 78 prior proofs, a clean worktree and index, and the GitHub API remote head `62ae8947…`. Its CI status (`in_progress`, no success claimed) is a dated snapshot taken before the run completed. It is superseded by Root's later success receipt and is not altered. With this commit, all 99 earlier proof paths are frozen.
- **Root's corrected-source CI verification** ([`root-corrected-source-ci-success-62ae8947.json`](docs/phase3d/evidence/codex/final/root-corrected-source-ci-success-62ae8947.json)): run 40927316427 completed with conclusion `success`, its job too, and all 25 steps (numbers 1–21 and 40–43, including « Complete job ») are successful (§15).

**No self-referential CI claim.** A commit cannot contain its own hash, so this report does not state the final documentation commit's hash, run ID or CI result. **Root must verify that the exact-head CI of the final documentation commit is green OUT OF BAND before delivering this report to the owner.** No follow-up commit will record that result inside the report, because each such commit would need another one.

## 3. Tasks delegated to Claude Code CLI

Claude Code CLI was the exclusive implementer of application code, tests, documentation and Git. Its inference reused the existing native Claude Max OAuth login through that CLI's normal authentication: no API key, no paid SDK inference, no other provider, no subagent. Other legitimate credentials took part and are not hidden: the environment's existing GitHub authentication for normal pushes and read-only API metadata, and the fictional `.test` accounts (passwords and MFA) of disposable databases that Root used for its browser reviews. Root (Codex) planned, gated, reviewed and ran its own QA. Failed runs stay recorded as failed. The full dated ledger is [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md).

| Batch | Tasks (Claude) | Outcome |
|---|---|---|
| Plan | `baseline-plan-00` | Baseline re-verification, plan and contract review ([`IMPLEMENTATION_PLAN.md`](docs/phase3d/IMPLEMENTATION_PLAN.md), [`CONTRACT_REVIEW.md`](docs/phase3d/CONTRACT_REVIEW.md)); Root's architecture gate resolved Q1–Q16 |
| D1 | `batch1-source-01`, `batch1-correct-02` (interrupted by the user before its handoff), `batch1-correct-resume-03`, `batch1-db-tests-03`, `batch1-qa-fix-04`, `batch1-docs-05`, `batch1-stage-06` | Source, six SQL-review corrections, D stack and 0016 applied / frozen, two Root QA findings corrected, curated evidence, exact index; then the D1 commit, push and actual CI under Root's gate |
| D2 | `batch2-source-01`, `batch2-correct-02` (interrupted), `batch2-finalize-03`, `batch2-db-tests-05` (FAILED), `batch2-parser-correct-06`, `batch2-db-tests-07` (FAILED), `batch2-case-and-db-08` (FAILED 20 / 97; 0017 / 0018 frozen), `batch2-forward-and-fixtures-09`, `batch2-null-fixture-and-db-10` (FAILED 1; 0019 frozen), `batch2-replay-classification-and-fullpg-11` (full FAILED 1), `batch2-inventory-and-fullpg-12`, `batch2-canonical-apply-13`, `batch2-curate-stage-14` | Editorial backend. The two parse defects (R85) were corrected in the still-unapplied 0018 before it was frozen. Only the later runtime defect R86 (the withdrawal record-variable collision) was corrected by forward migration 0019. Then canonical D apply, curated evidence, and the D2 commit, push and actual CI under Root's gate |
| D3 | `ui-source-01` (ended on a native session limit), `batch3-resume-correct-02`, `d3-followup-review-03` (paused by Root), `d3-resume-actor-04`, task 05 (Docker recovery attempt only; no self-test claimed), `d3-resume-06`, `d3-local-runtime-07`, `d3-copy-correction-08`, `d3-local-runtime-refresh-09`, `d3-curate-stage-10`, Native11 (source commit / push), Native12 and Native13 (private report drafts, preserved) | French UI; 12 Root findings corrected; fresh self-tests after the evidence loss; local runtimes; curated evidence; source commit and push |
| D3 readiness | Native14 (bounded diagnosis of the failed source CI), `d3-readiness-correction-15` (Native15), `d3-local-runtime-refresh-16` (Native16), `d3-readiness-curate-stage-17` (Native17) and its documentation accuracy pass (Native17b), Native18 (corrected-source commit / push), Native19d (the private draft of this report, preserved unchanged), Native19 (this report, the seven living documents and the `final/` copies; staged for Root's review) | Diagnosis; two new Root findings corrected and self-tested; one local image and two app refreshes; 19 curated copies and four living documents; the `62ae8947…` commit and push; the final documentation set. Details below |

**D3 readiness tasks (2026-10-29):**

- **Native14 (diagnosis, CLI exit 0).** The two exact failed CI cases passed 2 / 2 naturally on the local baseline. A controlled JavaScript-chunk barrier and CPU slowdowns (x8, x6, x4) reproduced both CI signatures: the lost household selection with no POST (R44 case), and the lost registration e-mail followed by client validation refusing it. The natural CI cause is **INFERRED**, not observed, and whether it was element replacement or focus loss is UNKNOWN. Disclosed limitations: the first focused registration-spec hash was not recorded before its edit, and one fictitious UUID was echoed to the CLI console; it may remain in private raw CLI streams, which are not selected for Git.
- **Native15 (correction and self-tests, CLI exit 0, 0 stderr bytes).** Under Root's gate 15: one authorised non-credential probe on the old build, the `ClientForm` correction, the five hydration regressions, old-build negative runs and corrected-build positive runs (§12, §13).
- **Native16 (runtime, CLI exit 0, 0 stderr bytes).** ONE image `bee96cb2…` built in 24.6 s (`npm ci` cached) from the exact 1140-file context `1ba32945…`, source 463 / 464. Its labels name the build-time PARENT `e7a128e2…`, because the correction was then uncommitted; it is not an image of the fix commit object, but its code inputs are the bytes later committed in `62ae8947…` (Root verified source 464 equal to the tested bytes). Only the canonical D app (3004) and the D fixture app (3005) were recreated, with the same loopback ports and hardening (read-only root, non-root, tmpfs, `cap_drop: ALL`, no-new-privileges, `teka_app`-only DSNs, no admin / migrator / Resend variable, `STAFF_FUNCTIONS_AVAILABLE` false). The old image `8c4dde24…` keeps an additional `n16` tag; every earlier D2 / n07 / n09 tag is retained. All 59 review-table hashes were exact before and after; D canonical is 59 tables / 5641 rows, exact D2, with 0 accounts / content / staff / outbox; every other stack is exact. No source change, migration, database write, grant or authenticated request.
- **Native17 / 17b (curation and staging, CLI exit 0, 0 stderr bytes).** 19 Root originals (623 437 bytes: 14 JSON, 5 JPEG) copied byte for byte with a README and a manifest; four living documents updated to version 2.62; exactly 48 paths staged. Native17b made four documentation accuracy corrections without any source change: the owner form type, the distinct preliminary / final receipt hashes, the inferred old-negative cause, and the Resend SDK factory code existing but unwired. Its private checker first rejected even the corrected "not byte-identical" wording; that failed check is retained and the checker was fixed (no application defect).
- **Native18 (commit and push, CLI exit 0, 0 stderr bytes).** See §2.
- **Native19d (private draft, CLI exit 0, 0 stderr bytes).** The 18-section draft of this report and a documentation plan, kept only in Root's private audit folder. Root reviewed it fully and required five precision refinements, all applied here (fresh sign-in with the existing password; the persistence scope of the outbox and the ledger; the scope of the CI bundle scan versus the local server review, later corrected: see §14; the reviewed-form scope of the readiness guard; the "observed or claimed" scope of the no-leak statement).
- **Native19 (this documentation set).** After Root verified the corrected-source CI success, Claude wrote this report, updated the seven living documents, copied Root's six selected receipts byte for byte into [`final/`](docs/phase3d/evidence/codex/final/README.md) with a new README and manifest, and staged exactly 16 paths for Root's review. It changed no source, test, configuration, workflow, lock, dependency, migration, data, role or runtime, and made no commit or push.

**Interruptions and failed attempts.** These are dated and not hidden:

- two D1 / D2 tasks were interrupted before their handoff;
- one D3 task hit a native session limit;
- a Docker VM stopped on a full disk at 21:18 UTC on 2026-10-28;
- `/private/tmp` evidence was lost (R89);
- the first D3 source CI (40879029355) FAILED and was not rerun;
- Native15's old-build negative attempt 1 had 2 actual artifact hits (§13);
- both `restart: "no"` fixture apps (C 3003 and D 3005) had exited 143 at 15:45:57Z, before Native16. A host / Docker restart is inferred only. Native16's approved refresh restarted the D fixture app; the C fixture app was left stopped and untouched.

## 4. Final email provider architecture

Source: [`docs/phase3d/MAIL_DELIVERY.md`](docs/phase3d/MAIL_DELIVERY.md) §1–§6 and §8. The readiness correction `62ae8947…` touches no mail module.

- **Preserved exactly:**
  - the public `Mailer` type and its five methods;
  - the notice kinds;
  - the accepted French wording, byte-compared with `de339f7`;
  - the Better Auth flows;
  - the token lifetimes (verification 24 h, reset 30 min, invitation 7 days);
  - single use, invitation recipient binding, rate storage, MFA, step-up and role logic.
- **Composition:** pure renderer → frozen payload and key → bounded delivery → best-effort ledger. The French templates (`templates.ts`) are deterministic and produce subject, plaintext and HTML:
  - single column ≤ 560 px, `lang="fr"`;
  - Direction A colours with AA contrast;
  - descriptive link text plus the visible URL;
  - no image, script or remote resource.
- **Local and production modes:**
  - Local mode keeps the local-inbox disclaimer.
  - Production mode has no local disclaimer, a neutral footer and no Reply-To.
  - A post-render check refuses `localhost`, loopback, `.test`, `http://` and development or Mailpit text.
  - Links must use the configured origin and carry no userinfo.
  - Production validation requires exactly `https://edu.tootiye.com` and the sender `Teka Edu <notifications@notify.tootiye.com>`.
- **Selection** is validated on the server:
  - `getEnv()` accepts only `TEKA_ENV` local / test / ci with `MAIL_PROVIDER=mailpit`.
  - It refuses any Resend key, webhook secret or SDK override variable (errors name variables only).
  - It **refuses production**: no production runtime exists in 3D. Local development and CI use Mailpit only.
- **Resend:**
  - The official SDK `resend@6.35.0` is pinned exactly (lock +5 packages; R78).
  - The official SDK factory **code exists**: the server-only `resend-client.ts` builds a client from a validated production configuration, with an explicit API origin and debug off. It is tested with mocks only.
  - The transport `transports/resend.ts` receives an **injected** client and never imports the SDK.
  - **The factory is not runtime-imported, wired or activated.** `resend-client.ts` is the only module that imports the SDK, and no runtime module imports `resend-client.ts` (a read-only import check of `src/` at `62ae8947…` found it referenced only in comments). The CI bundle step (`scripts/test/mail-bundle-scan.ts`) gates two selected-marker scans of the production build: the client chunks for SDK, credential-name and mail-module markers, and the server output for two Resend SDK markers. Both must be zero. On `62ae8947…` it reported 41 client files with 0 marker hits and 0 of 1633 server files with SDK markers (§6). That is an absence of the selected markers, not an exhaustive proof of absent code. The import review above and the local build reviews are separate, complementary evidence. Production wiring, activation and any controlled real send are separately gated.
- **Outcomes:**
  - The outcome classes are `accepted`, `rejected`, `refused_retryable`, `uncertain` and `conflict`. Uncertainty is sticky and is never reported as "not sent".
  - At most 3 attempts, with a bounded backoff and a bounded untrusted `Retry-After`.
  - Each attempt is really aborted at min(5 s, remaining budget). Background sends have 15 s; the awaited invitation has 8 s in total.
  - `accepted` means provider acceptance, **never delivery**, and nothing is claimed exactly-once.
- **Durable token-free notices** (migration 0016, Root Q1 option C):
  - Notices are staged in the business transaction, so a rollback leaves no row.
  - After commit: bounded claim, 60 s lease, pre-send ownership / lease / window / address check, byte-verified re-render, at most 3 attempts inside `created_at + 23 h`.
  - Bounded recovery: a startup sweep, a sweep after every committed auth request and after every dispatch, and one evidence-armed wakeup slot. No broker, queue or Redis.
  - **Guarded transitions, not frozen rows.** Database guards (every role) make the identity, the binding and the creation time immutable. The operational fields (status, claim, lease, attempt count and times, uncertainty, outcome) do change, but only through the guarded transitions: a claim counts exactly one attempt from a due pending job, both lease fields or neither, uncertainty never returns to false, and an expired lease is released only as accepted or uncertain. Terminal rows never change again and are preserved: no resurrection, no DELETE or TRUNCATE.
  - An outbox row stores safe delivery metadata (notice kind, template version, status, attempts, outcome code, provider id if accepted) plus the pseudonymous adult id and two HMAC digests (recipient and rendered payload). The outbox never stores a raw address, link, token or body.
- **Token-bearing mails** (verification, reset, invitation):
  - They are dispatched **in memory, after COMMIT only**, and keep their crash gap (R73). Recovery is user-initiated (new link, forgot password, re-invite).
  - The best-effort metadata ledger only observes the dispatch afterwards. It records kind, final status, uncertainty, attempts, provider, outcome code and the Resend id if accepted. It holds no adult id and no digest.
  - **Persistence scope.** Neither this mail outbox nor this metadata ledger stores a raw token, link, address or body. That statement is about these two stores only, not an application-wide persistence claim: Mailpit naturally receives and retains the synthetic test messages in local development and CI, and authentication keeps its existing token storage semantics.
- **Webhooks are DEFERRED** (Root decision W2):
  - No handler, route, event table or synthetic signature test was implemented. The owner's brief mentioned "synthetic webhook fixtures"; under W2 none were built.
  - The future design is documented (MAIL_DELIVERY §5): official SDK verification over the raw body, a dedicated secret, timestamp tolerance, a UNIQUE `svix-id` for replay-safe idempotent processing, no address or content stored, never treated as an admin action, never re-sending.
  - Until then, delivery, bounces and complaints are **unknown**.

## 5. Mailpit regression results

Mailpit stays the working provider for local development and CI.

- **D1 (Root's original runs):**
  - D1-relevant browser run with Mailpit: 46 / 46 (account, invitations, journey, mfa, security), 0 skipped / unexpected / flaky;
  - privacy gate 47; 72 a11y rows with 0 violations; 1868 registered values, 0 hits ([`codex-d1-browser-review.json`](docs/phase3d/evidence/codex/d1/codex-d1-browser-review.json));
  - full real PG 568 / 568 after a first failed run, which stays recorded ([`codex-d1-full-pg-01.json`](docs/phase3d/evidence/codex/d1/codex-d1-full-pg-01.json), [`codex-d1-full-pg-02.json`](docs/phase3d/evidence/codex/d1/codex-d1-full-pg-02.json)).
- **D1 / D2 actual CI:** remote E2E 68 / 68 with Mailpit on both runs ([`root-restored-d1-d2-ci.json`](docs/phase3d/evidence/codex/d3/root-restored-d1-d2-ci.json)).
- **D3 baseline (dated, source-bound):**
  - Claude's Native06 local default E2E 80 / 80 (all 10 then-default specs, `visual-a11y` included), with the Mailpit journeys, inspected by Root ([`root-native06-default-report-review.json`](docs/phase3d/evidence/codex/d3/root-native06-default-report-review.json));
  - Root's own full PG 641 / 35 (outbox and auth suites included; [`root-fullpg-fresh01.json`](docs/phase3d/evidence/codex/d3/root-fullpg-fresh01.json));
  - Root's actual lifecycle review used real `.test` registrations verified through Mailpit ([`root-ui-owner-lifecycle-01.json`](docs/phase3d/evidence/codex/d3/root-ui-owner-lifecycle-01.json)).
- **First D3 source CI on `e7a128e…` (FAILED):** the default browser run reported 60 expected, 2 unexpected, 6 skipped, 0 flaky. One failure (`support.ts:217`, the `register()` helper inside `learning.spec.ts:189`) waited for the « Vérifiez votre boîte mail » heading after a registration. Native14 inferred a pre-hydration loss of the typed e-mail, not a mail-provider fault ([`root-d3-source-ci-failed-attempt1.json`](docs/phase3d/evidence/codex/d3-readiness/root-d3-source-ci-failed-attempt1.json)).
- **Current readiness source (Native15, Claude; Root inspected):** local default 85 / 85 including the Mailpit journeys, 0 skipped / unexpected / flaky ([`root-native15-complete-review.json`](docs/phase3d/evidence/codex/d3-readiness/root-native15-complete-review.json)).
- **Corrected-source CI on `62ae8947…` (GitHub Actions; Root verified):** the step « End-to-end tests (real Next server, PostgreSQL, Mailpit, Chromium) » succeeded. Its default browser report has **73 expected, 0 skipped, 0 unexpected, 0 flaky**; each of the 73 cases passed exactly once with retry 0, including the Mailpit journeys. It ran the 10 explicitly listed default specs and excludes `visual-a11y` (§13) ([receipt](docs/phase3d/evidence/codex/final/root-corrected-source-ci-success-62ae8947.json)).

## 6. Resend integration and provider tests

- **Unit tests with fake clients and fake `fetch`, under a network guard:**
  - the success mapping (a UUID-shaped id is required);
  - the allowlisted error names cross-checked with their status codes;
  - 429 / `Retry-After` and the 409 idempotency conflict;
  - concurrent idempotent requests treated as uncertain;
  - a malformed success treated as uncertain;
  - the same frozen payload and idempotency key on every attempt;
  - real `AbortSignal` cancellation;
  - the configuration checklist;
  - production rendering refusing local URLs.
- **D1 network guard:** Root's probe refused 7 non-local forms, and the positive local controls were reached ([`codex-d1-network-guard-probe-03.json`](docs/phase3d/evidence/codex/d1/codex-d1-network-guard-probe-03.json)).
- **Dependency review:** `resend` MIT plus 4 transitive packages, no install script, integrity equal to the registry's ([`codex-d1-dependency-review.json`](docs/phase3d/evidence/codex/d1/codex-d1-dependency-review.json)).
- **Bundle scan (CI, client and server).** The CI step « Mail provider bundle scan (client chunks) » runs `npm run test:mail-bundle` (`scripts/test/mail-bundle-scan.ts`) after the production build. Despite the step name, the script gates TWO scans and fails unless both are zero: any SDK, credential-name or mail-module marker in the client chunks (`.next/static`), and any server file (`.next/server`) carrying one of two Resend SDK markers. It has been a CI step since D1. It passed in the D1 / D2 actual CI, in the failed `e7a128e…` CI before its browser step, and in the corrected-source CI on `62ae8947…` (step 17, success). Root parsed that actual job log (run 40927316427, job 123636173461): `ok: true`, 41 client files, `clientMarkerHits` empty, 1633 server files, `serverFilesWithResendSdk: 0`. These are zero results for the selected markers only, not an exhaustive proof that no SDK code exists in either output.
- **Complementary local reviews.** Root's D1 offline review of the build (server build without SDK code), Claude's local runs of the same script (Native15 on the current source: pass) and the separate import review in §4 (factory code exists; not runtime-imported, wired or activated) remain independent evidence alongside the CI gate.
- **Idempotency limits** (documented, R74):
  - Resend de-duplicates the same key and payload for **24 hours only**;
  - SMTP has no idempotency, so an uncertain SMTP attempt is **never** retried blindly;
  - a process crash loses an in-memory key;
  - **no exactly-once delivery is claimed**.
- **Not done:** no Resend account access, API call, key access, test send, secret lookup or real recipient (none was authorised). CI holds no Resend key and no production credential.

## 7. Email credential and template security

- **The owner's report (dated, not independently verified):** `notify.tootiye.com` is verified, and a key exists and is saved. These two facts are owner-reported ONLY. No key value was supplied, read, located or installed. Neither agent looked up a Resend key or searched any credential store or key store for one. Claude's native CLI inference reused the existing Claude Max OAuth login (§3); that is not a Resend credential.
- **Unverified:** the key's Sending-only permission and domain scope, the domain state itself, and Resend's open / click tracking settings for the domain. A later, separately authorised operator step must check them in the Resend dashboard before any real send (MAIL_DELIVERY §6).
- **Controls:**
  - the key is never in Git, CI quality jobs, local `.env*`, logs, reports, screenshots, client code or an admin UI;
  - `getEnv` refuses it in local / test / CI, and refuses production;
  - the validated production configuration carries no key property;
  - the deployment check prints only presence / shape booleans.
  These key-exclusion controls are requirements plus the verified handling of the local application and the CI. No exhaustive search for unknown keys was done, and none is claimed.
- **Future installation:** the owner installs the key directly in the production secret store at an authorised deployment, never through chat, CI, Codex or Claude. Rotation is create → install → one authorised controlled send → revoke. **Any real send needs a specific owner authorisation.**
- **Template privacy:**
  - security notices carry no child name, household detail, MFA secret, recovery code or credential;
  - the outbox and the ledger store safe delivery metadata only. The outbox adds the pseudonymous adult id and HMAC digests of the recipient and the rendered payload; the ledger holds neither (§4). Neither of these two stores persists a raw address, link, token or body. Token-bearing mail exists only in memory after COMMIT, with its crash gap. This is not a claim about Mailpit's synthetic test inbox or about authentication's own token storage (§4);
  - privacy gates passed in D1 / D2 CI, in Root's D3 runs and in Native15's local runs (48 checks in each local invocation, Root-inspected). In the corrected-source CI both browser privacy gates reported PASS in the actual console (2115 and 1009 registered values, 0 hits). Root checked the 48-check program's source, but the nested per-check CI summaries were not in the uploaded artifact, so Root did not read those 48 CI booleans individually.
- **Mail images:** Root's 360 / 1440 production-mode mail images show no token ([`password-changed-production_360.png`](docs/phase3d/evidence/codex/d1/password-changed-production_360.png), [`…_1440.png`](docs/phase3d/evidence/codex/d1/password-changed-production_1440.png)). These are browser renderings, **not real e-mail-client checks**.

## 8. Editorial administration implementation

Sources: [`docs/phase3d/EDITORIAL_BACKEND.md`](docs/phase3d/EDITORIAL_BACKEND.md) §1–§8 and [`docs/phase3d/EDITORIAL_UI.md`](docs/phase3d/EDITORIAL_UI.md) §1–§8b.

- **No competing content store.** The 3C.2 publication tables are reused (`monthly_package`, `package_revision`, `lesson_revision`, `owner_decision`, `published_lesson`, …). They are not redefined, and their 0012 guards are retained. Not every 3C contract behaviour is unchanged: the effective-availability helper was narrowly extended (Root Q7) for the append-only visibility changes and withdrawals (§11). Migration 0017 adds 11 append-only global tables:
  - media and asset descriptors;
  - revision assets and workflow events;
  - findings and their resolutions;
  - QA gates;
  - presentations;
  - decision attestations;
  - visibility changes;
  - publication events.
- **Capabilities** (all exercised on fictional content only):
  - create a month;
  - import structured drafts, checked by the strict Zod contract, `validateLesson` and SQL re-validation;
  - PS / GS coverage computed from the sealed projection (2026-09: 22 + 22);
  - lesson review, competency traceability, required activity blocks;
  - media references with provenance and licence;
  - findings and correction requests;
  - immutable revisions;
  - QA gates and owner presentation;
  - a decision bound to the manifest;
  - local publication, safety withdrawal, restore and supersession.
- **Feature gate: disabled or fixture only** (`src/server/editorial/config.ts`). The mode is either `disabled` or `fixture`; there is no canonical mode in Phase 3D.
  - `disabled` is the default (variable absent, empty or `off`). The canonical D app runs like this, and the editorial API keeps the reserved Phase 3B staff answers.
  - `fixture` is accepted only with `TEKA_ENV` test / ci and a strictly disposable database (`teka_test_*` / `teka_e2e_*`). SQL re-checks the database on every request and answers as disabled otherwise. Any other value is a configuration error.
  - `STAFF_FUNCTIONS_AVAILABLE` stays `false`; `/admin` stays closed. SQL also refuses canonical imports in 3D.
  - **Consequence.** A genuine canonical monthly import and the positive genuine acceptance path were **never exercised**. Before any genuine lesson is authored and imported, three steps are needed: resolving the R81 consolidation policy (a pre-authoring gate), a separately reviewed canonical editorial activation, and real editorial-owner capability provisioning with proper MFA. Resolving R81 alone activates nothing. None of these is implemented or authorised by Phase 3D or by this report.
- **Readiness correction.** `DecisionForms.tsx` and `ReviewForms.tsx` now render through `ClientForm` (§12). Only imports and the form element tags changed; callbacks, strings, markup, editorial API calls and authorisation are unchanged.
- **Assets.** `sharp` 0.35.5 decodes every raster fully, after a magic-byte sniff (PNG / JPEG / WebP). Assets are served privately with fixed content types and no-store / nosniff / sandbox CSP. Residual risk: SQL checks headers, not pixels (R82).

## 9. Monthly package and revision management

- **Package and month gating:**
  - `TK-PKG-YYYY-MM[-PS|-GS]-FICTIF` in disposable databases;
  - one package per origin / year / month / level;
  - the next month opens only after a current acceptance of the previous eligible month. September 2026 is computed as the first month.
- **Imports:** `expectedLatestRevisionNo` (a stale import answers 409), ≤ 64 lessons, ≤ 8 assets, ≤ 512 KiB each, ≤ 2 MiB in total. SQL builds the canonical manifest and its hash, the `draft` event and the COMPUTED technical gate.
- **Immutable revisions:** a correction is a NEW revision, and the earlier one is superseded.
  - **Finding lineage** (Root D2-BLOCKING-FINDING-LINEAGE): a blocking finding stays open for every later revision until an explicit, attributed resolution names the correcting revision.
  - **Latest-revision rule** (Root Q8, R77 / R84): importing into a published month stops NEW starts at once, and the UI warns in French before the import. Pinned sessions keep their revision.
- **Workflow:** `draft → in_review → (changes_requested | ready_for_owner) → (owner_accepted → published_local | owner_rejected)`. Each state happens at most once per revision.
- **R81 (D2-F1).** 19 of 426 matrix rows (6 in September) are review-only consolidation sessions that the accepted contract makes impossible to author. Root's decision: the fallback applies only to fictional fixtures in strictly disposable databases, and canonical validation stays strict. The **real consolidation policy is an open PRE-AUTHORING gate**. It is not the only one: canonical activation and real owner MFA provisioning are separate gates (§8).
- **Fictional lifecycle (Root's actual review, literal disposable `teka_e2e_editorial_review` only)** ([`root-ui-pedagogical-workflow-02.json`](docs/phase3d/evidence/codex/d3/root-ui-pedagogical-workflow-02.json)):
  - R1 (manifest `8ece2b99…`, 44 lessons PS 22 / GS 22, 2 illustrations): `draft → in_review → changes_requested`, with readiness refused for missing human QA;
  - an immutable R2 (manifest `712f8fc3…`) inherited the open blocking finding;
  - readiness was refused again after all 3 « [FICTIF] » declared human QA gates (pedagogical, linguistic, media; proof ref `fixture:codex-root-ui-20261029`);
  - after the explicit resolution against R2, R2 reached `ready_for_owner`;
  - the pedagogical administrator could not record an owner decision.
  These declared gates and wordings are **test exercises, not real pedagogical validation**.

## 10. Owner acceptance and publication controls

- **Who may decide.** Only the `editorial_owner` capability may present, decide, make visible and restore. Superadmin, household owner, caregiver, parent, the pedagogical administrator, Codex QA and Claude are **never** owner approval.
- **Sensitive operations** (decide, make visible, withdraw, restore) consume, inside SQL, a fresh single-use `password_totp` step-up proof: same actor and session, at most 600 s old.
- **Binding.** A decision is bound to:
  - the presentation shown to that owner in that session;
  - the exact manifest;
  - a review-evidence digest. Anything recorded afterwards makes the presentation stale (`presentation_stale`).
- **Owner's words.** They are stored VERBATIM (1–2000 characters). The decision kind and visibility are explicit choices, never inferred from the text.
- **Publication** never precedes a valid decision. Publication, the attestation and the workflow event are written in the same transaction.
- **Actual fictional decision** (Root, human-approved fixture grant):
  - The human specifically approved the `editorial_owner` grant only for `codex.owner.20261029@exemple.test`, only in `teka_e2e_editorial_review`. It is not permission for any other provisioning, real staff or production capability.
  - A distinct fictional owner with actual MFA recorded a `fixture_authorization`, initially hidden (available 0).
  - The words, including the double space and the newline, are preserved: SHA-256 `0a6fae9b7ddf6d79408c9888756e84bf1fb13cb934a0679070c6f5cd4da03434`, bound to manifest `712f8fc3…`.
  - Then came a separate fresh-auth visibility change (available 44), a single PS 2026-09-03 safety withdrawal (43) and a fresh-auth restore (44). This 0 → 44 → 43 → 44 lifecycle is dated (task-14 time) and was not repeated.
  - There are **46 publication events** ([`root-ui-owner-lifecycle-01.json`](docs/phase3d/evidence/codex/d3/root-ui-owner-lifecycle-01.json), [`root-manual-lifecycle-withdrawn-01.json`](docs/phase3d/evidence/codex/d3/root-manual-lifecycle-withdrawn-01.json), [`root-manual-lifecycle-restored-01.json`](docs/phase3d/evidence/codex/d3/root-manual-lifecycle-restored-01.json)).
  - After the runtime refreshes, Root re-read the same state read-only ([`root-manual-lifecycle-after-runtime09-restored-01.json`](docs/phase3d/evidence/codex/d3/root-manual-lifecycle-after-runtime09-restored-01.json), and on image `bee96cb2…` [`root-readiness-lifecycle-restored-01.json`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-lifecycle-restored-01.json)): genuine `owner_acceptance` **0**; household, child and `learning_session` rows 0. The fixture sign-ins did create authentication sessions, so "0" does not apply to auth sessions.
- **Root's readiness browser review on image `bee96cb2…` (no business action).** Root made a fresh sign-in as the EXISTING fictional owner with the EXISTING password and actual MFA; no password was changed or newly provisioned. Root re-read the receipt (words `0a6fae9b…`, manifest R2 `712f8fc3…`, 44 available, 46 events), and opened the EMPTY owner safety-withdrawal form (« Retrait de sécurité » / « Raison du retrait ») for a read-only layout review only. That form is not a decision or acceptance form, and it was never filled or submitted. The review was read-only for business data: Root did not republish, withdraw or restore anything, and made no new grant and no editorial action ([`root-readiness-browser-review-01.json`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-browser-review-01.json)).
- **Canonical state.** D canonical still has 59 tables / 5641 rows, equal to D2, with 0 content, accounts, staff and outbox rows. **No actual monthly lesson exists.** The review database holds 2 fictional `.test` adults, 2 labelled fixture grants, 1 package, 2 revisions and 88 « [FICTIF] » lesson revisions, with 44 available lessons, 46 events, 0 genuine acceptance and 0 household / child / learning-session rows. The fictional wording and gates are **not** the owner's genuine approval, and Root QA is never owner acceptance.
- **Pinned sessions** keep their historical revision through publication, withdrawal and supersession. Root's full PG run and Claude's editorial E2E cover this; Root did not test it manually.

## 11. PostgreSQL constraints and authorization

- **Migrations.** 0016 (mail), 0017 (editorial tables) and 0018 (roles / functions) are frozen. The two R85 parse defects were corrected inside 0018 while it was still unapplied, before its freeze. Forward 0019 corrects only R86, the later withdraw record-variable collision. **All 41 frozen files (0000–0019 SQL and snapshots, and the 20-entry journal) are exact at `62ae8947…`**: the readiness correction added no SQL, migration, schema or role change. The D canonical apply passed Root's post-apply review ([`codex-d2-canonical-post-apply.json`](docs/phase3d/evidence/codex/d2/codex-d2-canonical-post-apply.json)).
- **`teka_editor`** is NOLOGIN, a member of no role and has no BYPASSRLS. It owns exactly 13 `SECURITY DEFINER` functions (pinned `search_path`, no PUBLIC execute, EXECUTE for `teka_app` only). It holds lock-only column privileges (R83) and no DELETE / TRUNCATE anywhere.
- **The actor is never an argument.** SQL re-derives the session, the adult, the credential version, MFA, the 8 h / 30 min lifetimes and the grant on a fresh `clock_timestamp()`.
- **One lock order:** adult `FOR NO KEY UPDATE` → session → step-up → package key → sorted media keys → fresh clock. The reviewed editorial functions all follow this order, which removes the lock-order inversions between them. There is no blind deadlock retry. This is not a guarantee that no possible database interaction can ever deadlock.
- **Replays are re-authorised in SQL** after the idempotency wait.
- **The availability helper changed narrowly (Root Q7):** it now accounts for effective visibility and withdrawal state. All 0012 guards are retained.
- **Isolation.** Root's full PG 641 includes RLS isolation (two unrelated households), the role inventory and the editorial SQL / HTTP suites. It ran on the dated baseline; the failed `e7a128e…` CI ran 641 / 35 separately (8481 registered, 0 hits). Root did not rerun full PG locally on the current form patch. **The corrected-source CI ran it again on `62ae8947…`:** step « Integration tests (real PostgreSQL 17, row-level security as teka_app) » succeeded with **641 / 35 files**, 8481 registered values and 0 artifact hits, followed by the integration privacy gate (24 / 24 default, 25 / 25 GitHub reporter).

## 12. UI/UX implementation and browser review

- **Pages** (French, Direction A, distinct ochre editorial band): `/pedagogie`, `/pedagogie/paquet/{id}`, `/pedagogie/revision/{id}` and `/pedagogie/revision/{id}/lecon/{level}/{date}`.
- **Server checks.** Every page re-validates the mode, identity and SQL roles on the server. Mutations bind the page's SQL-validated actor (`X-Teka-Editorial-Actor`), and a mismatch is refused before any write.
- **Retry behaviour.** The exact retry is bounded to 12 h in memory for the original actor only, below the server's 24 h idempotency retention, and is **not exactly-once** (R88).
- **Illustrations** are revision-bound with historical alt text, and every illustration of a place is rendered (gallery).
- **Publication counts** separate raw pointers, history and current availability.
- **A4 print** uses block flow with FICTIF stamps on every page.
- **Root's own browser review (dated, on earlier images):**
  - **Baseline runtime:** four widths 360 / 390 / 768 / 1440 with independently measured JPEGs ([`root-ui-widths-02.json`](docs/phase3d/evidence/codex/d3/root-ui-widths-02.json), `root-ui-preview-*-verified.jpg`, [`root-ui-gallery-390.jpg`](docs/phase3d/evidence/codex/d3/root-ui-gallery-390.jpg)). Root observed independent galleries, the second alt text, keyboard Enter wrap and visible focus.
  - **Finding 12.** The generic « Visibilité » caption could be read as the current state. It became « Visibilité initiale ». This is the **only** product difference between the broad baseline (`75c2a7d3…` / `058b18f5…`) and the caption-corrected source (`4bf771db…` / `5c687958…`).
  - **Caption-corrected runtime:** image `8c4dde24…`, built before the `e7a128e…` commit with the build-time parent label `bf3fc83…` and bound exactly to the `4bf` / `5c` source. Root made a fresh sign-in of the existing fictional owner (existing password and actual MFA) in actual Chrome and recaptured the receipt at four widths: 0 overflow and exact JPEG dimensions ([`root-corrected-receipt-widths-01.json`](docs/phase3d/evidence/codex/d3/root-corrected-receipt-widths-01.json), `root-ui-receipt-initial-visibility-*-verified.jpg`, [`root-ui-finding-12-closure.json`](docs/phase3d/evidence/codex/d3/root-ui-finding-12-closure.json)).
  - **Kept as dated proof:** [`root-ui-owner-published.jpg`](docs/phase3d/evidence/codex/d3/root-ui-owner-published.jpg) is **PRE-correction**, kept with the original finding.
- **A4.** Root reviewed all 8 pages of Native06's fresh PDF directly, with the four image instances and complete margins ([`root-native06-print-review.json`](docs/phase3d/evidence/codex/d3/root-native06-print-review.json), [`editorial-lesson-PS-2026-09-03-A4.pdf`](docs/phase3d/evidence/codex/d3/editorial-lesson-PS-2026-09-03-A4.pdf)). An earlier Root claim of a missing margin was a Root review error and is **WITHDRAWN**.
- **Readiness correction (current source 463 / 464, committed in `62ae8947…`; [`EDITORIAL_UI.md`](docs/phase3d/EDITORIAL_UI.md) §17–§20):**
  - `ClientForm` renders an explicit `method="post"` form whose controls sit in a native disabled fieldset (`role="none"`, `display: contents`) until `useClientReady` (built on `useSyncExternalStore`) reports that the client is ready.
  - **Scope of the guard.** Within the reviewed client mutation forms, the controls are natively disabled before hydration, so a person cannot type into or submit them before their handlers exist, and the native fallback is an explicit POST, so such a form never serialises a field into a GET query. This is a property of those reviewed forms. It is not a universal claim that nothing anywhere can be typed, submitted or maliciously altered (for example by a modified client); server-side authentication, authorisation and validation remain separate and unchanged.
  - It is adopted mechanically in 16 client mutation-form files (28 forms). Callbacks, strings and markup are preserved; only imports and the form tags changed. The household switcher `<select>` is disabled until ready. Two CSS rules flatten the fieldset and keep its minimum width.
  - Unchanged: `ui/Button.tsx`, the field components, the genuine server-side GET progression filter, the lockfile, dependencies, backend, auth, API, sessions, MFA, roles, proofs, idempotency and rate limits. Original tests, assertions, timeouts, retries and helpers are unchanged. Client buttons outside forms (outside gate 15) still act only through their own handlers.
  - `tests/e2e/hydration.spec.ts` adds 5 meaningful regressions: controlled script-chunk release, CPU x8 slowdown, and the native fallback. They use no React internals. The CI default invocation now includes it, and it passed in the corrected-source CI.
- **Root's actual readiness checks on image `bee96cb2…`** ([`d3-readiness/README.md`](docs/phase3d/evidence/codex/d3-readiness/README.md)):
  - **Live runtime** ([`root-readiness-runtime-inspection-01.json`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-runtime-inspection-01.json)): hardening, loopback ports, roles and source labels of both D apps; exact 1140-file context and source 464. The image labels name the build-time PARENT `e7a128e2…` (pre-commit), not `62ae8947…`, but its 463 / 464 code inputs equal the bytes committed in `62ae8947…`.
  - **Sign-in:** the natural initial login snapshot had disabled inputs and buttons, enabled afterwards; then a fresh sign-in of the existing fictional owner with the EXISTING password and actual MFA (no password changed or newly provisioned) ([`root-readiness-browser-review-01.json`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-browser-review-01.json)).
  - **Receipt at four widths:** `scrollWidth` = `clientWidth` at 360 / 390 / 768 / 1440 and exact JPEG sizes ([360](docs/phase3d/evidence/codex/d3-readiness/root-readiness-receipt-360.jpg), [390](docs/phase3d/evidence/codex/d3-readiness/root-readiness-receipt-390.jpg), [768](docs/phase3d/evidence/codex/d3-readiness/root-readiness-receipt-768.jpg), [1440](docs/phase3d/evidence/codex/d3-readiness/root-readiness-receipt-1440.jpg)). The pixels are identical to the earlier dated receipt captures because the receipt's content and layout did not change; the new capture is bound to the new runtime.
  - **Empty owner safety-withdrawal form at 360 px** ([`root-readiness-owner-form-360-verified.jpg`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-owner-form-360-verified.jpg)): `method="post"`, fieldset `display: contents`, no overflow; never filled or submitted. Root's first capture was taken before the viewport reflow and refocus and showed the lesson list; it is invalid and kept privately, not copied. Root's private JPEG checker needed a `Buffer` conversion fix (no product effect).
  - **Sign-out** ([`root-readiness-browser-signout-addendum-01.json`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-browser-signout-addendum-01.json)): the review's immediate `signedOut: false` was a snapshot taken before navigation settled, and the original is preserved. The addendum verified sign-out: a FRESH protected visit redirected to the login page with the French "login required" status, and SQL then showed 0 `auth_session` rows (an observed count after Root's logout, not a guarantee, and never a historical claim that no auth session existed).
  - **SSR** ([`root-readiness-ssr-01.json`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-ssr-01.json)): actual anonymous GETs of `/connexion` and `/inscription` on 3004 and 3005 returned native POST and one disabled readiness fieldset. No cookie, credential, POST or body was sent or saved.
  - **Data** ([`root-readiness-post-browser-data-01.json`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-post-browser-data-01.json), [`root-runtime16-data-review.json`](docs/phase3d/evidence/codex/d3-readiness/root-runtime16-data-review.json), [`preserved-stacks-post-runtime16.json`](docs/phase3d/evidence/codex/d3-readiness/preserved-stacks-post-runtime16.json)): all 59 review tables were exact before the browser review. Afterwards only `audit_event`, `auth_mfa_challenge`, `auth_mfa_state` and `auth_rate_limit` changed, from the normal sign-in and sign-out; the other 55 are exact, including business content, grants, credentials and the outbox. A / B / C / C fixture / D canonical data are exact.
- **Corrected-source CI accessibility (GitHub Actions; Root verified the actual JSON):** 7 a11y JSON files with **240 rows** (account 64, children 40, invitations 60, learning 32, mfa-live 12, editorial 24, editorial-family 8). Every row has an empty `axeViolations`, 0 overflow, all four widths, and 0 structure findings where those fields are recorded. The artifact holds JSON only: the regular a11y rows declare screenshot PATHS, but no image bytes were uploaded, and the live MFA and learning rows carry no media. Root therefore claims no visual inspection of CI images. Root's live JPEGs above come from Root's own local browser reviews, not from CI.
- **Root QA mistakes, not app defects (no app change):** the private MFA manual-key parser first truncated a 52-character key (a correctly rejected code); a private geometry checker made a height mistake; the private JPEG checker needed the `Buffer` fix above.
- **Not done:** real devices, Safari, Firefox, assistive technology and real e-mail clients.

## 13. Unit, integration and E2E verification

| Run | Source | Who | Result |
|---|---|---|---|
| Offline type / lint / build / bundle | baseline `75c` / `058b` | **Root executed** | pass ([`root-offline-fresh01.json`](docs/phase3d/evidence/codex/d3/root-offline-fresh01.json)) |
| Unit | baseline | **Root executed** | 620 |
| Full real PostgreSQL | baseline | **Root executed** | 641 / 641, 35 files ([`root-fullpg-fresh01.json`](docs/phase3d/evidence/codex/d3/root-fullpg-fresh01.json)) |
| Integration privacy gate | baseline | **Root executed** | 24 + 25 ([`root-privacy-fresh01.json`](docs/phase3d/evidence/codex/d3/root-privacy-fresh01.json)) |
| Original client-wire protocol | baseline | **Root executed** | 6 cases ([`root-client-fresh02.json`](docs/phase3d/evidence/codex/d3/root-client-fresh02.json)). The helper uses a FAKE actor and a 24 h server-retention cache against an actual loopback HTTP server, with the 12 h client deadline as its oracle |
| Actual-PG actor / caregiver | baseline | **Root executed** | 2 + 1 cases, separate ([`root-actor-pg-fresh01.json`](docs/phase3d/evidence/codex/d3/root-actor-pg-fresh01.json), [`root-caregiver-pg-fresh01.json`](docs/phase3d/evidence/codex/d3/root-caregiver-pg-fresh01.json)) |
| Pedagogy validators / pinned PDFs | accepted files | **Root executed** | 57 + 35 checks; the 3 pinned PDF hashes verified locally |
| Audit | lock unchanged | **Root executed** | 4 moderate, 0 high / critical, full AND production trees ([`root-audit-fresh01.json`](docs/phase3d/evidence/codex/d3/root-audit-fresh01.json)) |
| Local default E2E 80 (all 10 then-default specs, `visual-a11y` included) + editorial E2E 2 (one build), a11y 248 + 24 + 8, privacy 48 each | baseline | **Claude (Native06); Root inspected** | 80 / 80 and 2 / 2, 0 skipped / flaky; all a11y rows 0 ([`root-native06-default-report-review.json`](docs/phase3d/evidence/codex/d3/root-native06-default-report-review.json)) |
| Type / lint / unit 620 / build / bundle; editorial E2E 2 on the same build; privacy 48 (1001 registered, 0 hits); 32 axe / layout rows at 4 widths | caption-corrected `4bf` / `5c` | **Claude (Native08); Root inspected** | all pass, 0 findings ([`native08-selftests-result.json`](docs/phase3d/evidence/codex/d3/native08-selftests-result.json), [`root-native08-review-01.json`](docs/phase3d/evidence/codex/d3/root-native08-review-01.json)) |
| **First source CI** on `e7a128e…` (default = 9 listed specs, `visual-a11y` excluded) | committed `e7a128e` | **GitHub Actions; Root verified** | **FAILED**: unit 620 / 27 files and PG 641 / 35 (8481 registered, 0 hits), type, lint, build, bundle and the integration privacy gate passed; default browser 60 expected / 2 unexpected / 6 skipped / 0 flaky (browser privacy gate passed, 2003 registered, 0 hits); editorial SKIPPED ([`root-d3-source-ci-failed-attempt1.json`](docs/phase3d/evidence/codex/d3-readiness/root-d3-source-ci-failed-attempt1.json)) |
| Bounded diagnosis | `e7a128e` source, private copies | **Claude (Native14); Root inspected** | natural baseline 2 / 2 pass; controlled script delivery and CPU x4–x8 reproduced both signatures. Natural CI cause INFERRED, not observed |
| Pre-fix probe (one authorised invocation, 2 cases, workers 1, retries 0) | old `e7a128e` build | **Claude (Native15); Root read the result** | under a held JavaScript load, registration and login each started a native GET carrying the NON-CREDENTIAL sentinel in the `reg-pw` / `login-pw` query; both aborted in the browser before any server; privacy 1 registered, 0 hits |
| Old build + new tests, negative, attempt 1 | old build | **Claude (Native15)** | **FAILED as a run:** 5 / 5 expected failures, but 2 actual artifact hits in 2 `error-context.md` files. The likely cause, the then-literal sentinel inside their source excerpts, is INFERRED, not verified (the runner overwrote them before they were read). Kept as failed |
| Old build + new tests, negative, attempt 2 (random registered sentinel) | old build | **Claude (Native15); Root inspected** | 5 / 5 expected failures, 16 registered, 0 hits. Not every negative invocation passed privacy |
| Type 0 / lint 0 / unit 620 / ONE build `-qy-CKRjPJr8gIwlT-OAH` / bundle 0; on that same build: focused 7 (the 2 original CI-failed cases unchanged + 5 new), full local default 85, editorial 2 | current 463 / 464 | **Claude (Native15); Root inspected** | **7 / 7** (77 registered, 0 hits); **85 / 85** (2117 registered, 0 hits); **2 / 2** (993 registered, 0 hits); 0 skipped / unexpected / flaky; privacy gate 48 in each; 280 axe / layout rows, all 0 ([`root-native15-complete-review.json`](docs/phase3d/evidence/codex/d3-readiness/root-native15-complete-review.json), [`root-mechanical-final15.json`](docs/phase3d/evidence/codex/d3-readiness/root-mechanical-final15.json)) |
| **Corrected-source CI** on `62ae8947…` (default = 10 listed specs, `visual-a11y` excluded; editorial separate) | committed `62ae8947` | **GitHub Actions; Root verified** | **SUCCESS**, all 25 job steps: unit **620 / 27 files**; real PostgreSQL 17 integration **641 / 35 files** (8481 registered, 0 hits); integration privacy **24 / 24 + 25 / 25** checks true; default browser **73 / 73** and editorial **2 / 2**, each case exactly one pass with retry 0, 0 skipped / unexpected / flaky; browser privacy gates both PASS (2115 and 1009 registered, 0 hits); a11y **240 rows**, all 0 ([receipt](docs/phase3d/evidence/codex/final/root-corrected-source-ci-success-62ae8947.json), [artifact review](docs/phase3d/evidence/codex/final/readiness-source-62ae8947-artifact-review.json)) |

**The CI and local E2E selections differ.** `.github/workflows/quality.yml` at `62ae8947…` explicitly invokes 10 default specs: journey, security, feedback-states, children, invitations, account, mfa, account-a11y, learning and the new hydration spec. It does not run `tests/e2e/visual-a11y.spec.ts`. Claude's local Native15 run of 85 tests covered all 11 local default specs, including `visual-a11y` (12 cases and 40 a11y rows). The earlier local Native06 80 covered the then-10 default specs including `visual-a11y`. So the local 85 / 80 and the local a11y row counts are **not** CI counts: the local 280 a11y rows include 40 `visual-a11y` rows that the CI's 240 do not. Every corrected-source CI count above comes only from Root's verified receipt of the actual run, never from local runs and never by subtraction.

**How Root verified the corrected-source CI.** Root independently read the actual run and job metadata, parsed the actual primary job log in memory (no raw log printed or saved to a file), downloaded the exact artifact through the read-only GitHub API and verified its size and digest (artifact 12923032879, 19 583 bytes, SHA-256 `bb88dc22b98e307b0125c5b33ba20938b31c5df9e67507ec08c1b46b3e9e7c7e`, equal to GitHub's digest; 9 JSON files, no PNG), then read the actual JSON report cases, environment fields and every a11y row ([artifact shape](docs/phase3d/evidence/codex/final/readiness-source-62ae8947-artifact-shape.json)). Details:

- **Default report** `e2e-results.json` (SHA-256 `ba1c2cc6b6730ab2bf7191a8c9e58d5960e229d4b94f3cdf00e7d80529c5ca90`): 73 cases, each exactly one passing result with retry 0; its 11 server environment fields are all the literal `<redacted>`.
- **Editorial report** `e2e-editorial-results.json` (SHA-256 `4a1ce119e4383ca476192d06eaa1d9d6da0db0221ace1658326488f0841545f6`): 2 cases, each exactly one passing result with retry 0; its 12 environment fields are all `<redacted>`.
- **Reporter attribution.** Boxed live cases are attributed in the actual JSON to `support/live.ts`. That is reporter attribution, not a missing selected spec.
- **Browser privacy.** Both browser privacy gates reported PASS in the actual console. Root checked the 48-check privacy program's source, but the nested per-check CI summary JSON was not uploaded, so Root did not read those 48 CI booleans. Native15's 48 checks in each local run were verified separately.

**Source binding.** The Native06 and Native08 results stay dated and bound to their sources; they are not relabelled. Native15's results are bound to the current 463 / 464 source: Root verified that all 464 code inputs equal the actually tested copy, and the same production build ran before and after every positive browser run. Root did not run a fresh local full PG on the current form patch. Root's earlier 641 and the `e7a128e…` CI 641 are separate dated results; the corrected-source CI ran full PG again on `62ae8947…` (641 / 35). Failed runs stay recorded in [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md) and the batch documents.

## 14. Independent Codex QA findings and corrections

- **D1 (8 findings):**
  - six SQL-review findings: D1-OUTBOX-BINDING-NULL, D1-OUTBOX-PARTIAL-LEASE, D1-OUTBOX-FRESH-CLOCK, D1-OUTBOX-PRESEND-VALIDITY, D1-OUTBOX-RECOVERY-TRIGGER and D1-TEST-NETWORK-GUARD-NORMALIZED-ARGS, plus documentation corrections (tracking not verified off, accepted + sticky uncertainty, bounded `Retry-After`) ([`MAIL_DELIVERY.md`](docs/phase3d/MAIL_DELIVERY.md) §9);
  - two QA findings: the ledger async order (test) and the audit wording, which was not dev-only (§11).
- **D2:**
  - six source-review findings: actor FK lock order, replay fresh auth, post-asset-wait session, blocking-finding lineage, canonical consolidation scope (R81), QA-method domain;
  - parse defects R85, corrected in the still-unapplied 0018 before it was frozen;
  - runtime defect R86, found after the freeze and corrected by forward migration 0019 (the only defect 0019 corrects);
  - R87 calendar dates;
  - a stale RLS inventory test and the replay-expiry test classification ([`EDITORIAL_BACKEND.md`](docs/phase3d/EDITORIAL_BACKEND.md) §10–§19).
- **D3 (14 source findings): the first 12, all closed before the `e7a128e…` commit:**
  - D3-UNKNOWN-THEN-AUTH-REFUSAL;
  - D3-EFFECTIVE-PUBLICATION-COUNT;
  - D3-STEPUP-FLOW-LOCK-AND-LIFETIME;
  - D3-IMPORT-FILE-READ-RACE;
  - D3-DOUBLE-DECODE-ROUTE-PARAM;
  - D3-DROPPED-ILLUSTRATION-REFERENCES;
  - D3-RETRY-PAST-IDEMPOTENCY-RETENTION;
  - D3-REPLAY-AFTER-ACCOUNT-SWITCH (P2);
  - D3-EDITORIAL-PRIVATE-SOURCE-LITERALS;
  - D3-FIXTURE-PRODUCT-COPY;
  - D3-PRINT-CONTINUATION-READABILITY;
  - finding 12 (« Visibilité initiale »; [`root-ui-finding-12.json`](docs/phase3d/evidence/codex/d3/root-ui-finding-12.json), [closure](docs/phase3d/evidence/codex/d3/root-ui-finding-12-closure.json)).
- **D3, two NEW findings after the first 12 were closed** ([`root-d3-ci-readiness-findings.json`](docs/phase3d/evidence/codex/d3-readiness/root-d3-ci-readiness-findings.json); the "pending" statuses inside that file are dated):
  - **D3-CI-CONTROLS-BEFORE-HYDRATION (P2).** Server-rendered controls were enabled before React attached handlers: a household choice could be lost with no POST, and a typed registration e-mail could be lost before submit. Confirmed as an induced product defect through Native14's controlled reproductions; the natural CI cause is inferred, not observed.
  - **D3-NATIVE-FORM-QUERY-CREDENTIALS (P1).** Unhydrated registration and login forms had no explicit method, so a native submission defaulted to GET and serialised the named password field into the URL query. OBSERVED once on the old build with a NON-CREDENTIAL sentinel, intercepted and aborted in the browser before any server. The sentinel was never installed in any account. No actual credential leak or production incident was observed or claimed by this scoped testing; that is not a guarantee about every historical, private or external system.
  - Together they form **R90**. Both are corrected (§12), locally verified and reviewed by Root ([`root-readiness-local-complete-review-01.json`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-local-complete-review-01.json)), and committed in `62ae8947…`, whose exact corrected-source CI run 40927316427 SUCCEEDED ([receipt](docs/phase3d/evidence/codex/final/root-corrected-source-ci-success-62ae8947.json)). Root therefore resolved **R90 within the verified local / Chromium scope**. Real devices, Safari, Firefox and assistive technology remain pre-production scope (R29).
- **Root's own corrections and dated limits:**
  - the withdrawn A4 missing-margin claim;
  - the private MFA parser truncation, the geometry-checker height mistake and the JPEG checker `Buffer` fix (Root QA issues, no app change);
  - a clarifying superseding receipt (`root-ui-pedagogical-workflow-02.json` supersedes `-01`, kept);
  - in the failed-CI receipt, Root's first environment checker expected the wrong marker; only the private checker was corrected (no application or privacy defect);
  - the invalid first owner-form capture (excluded) and the early `signedOut: false` snapshot (kept with its addendum);
  - `root-mechanical-final15.json` keeps its old template status `PASS_PRELIMINARY_MECHANICAL_FORM_REVIEW` and scope text, but it is **not** byte-identical to the preliminary receipt (SHA-256 `dd75781a…` versus `803059d4…`); the later complete review validates the actual final source;
  - Root's third Native19d draft refinement wrongly described the CI bundle scan as client-only, inferred from the step name. Root then read `scripts/test/mail-bundle-scan.ts` and the actual corrected-source job log and corrected it privately: the script also scans and gates server SDK markers, and both scans reported zero (§6). Root's private correction receipt is kept with the original review; the six copied receipts in `final/` are unchanged;
  - the push-review receipt `root-readiness-source-push-review-18.json` records the run as `in_progress` with no success claimed; it is a dated snapshot, superseded by the success receipt and not altered.
- **Claude-side failed checks, kept:** Native15's old-negative attempt 1 (2 artifact hits); Native17b's first private checker rejection (no application defect); Native14's missing first focused-spec hash and its fictitious UUID console echo (not claimed absent from every private file).
- **Root's gates and reviews:** [`root-d3-final-local-gate-01.json`](docs/phase3d/evidence/codex/d3/root-d3-final-local-gate-01.json) (PASS WITH BLOCKERS, `all12_source_findings_closed: true`, dated before the CI failure); [`root-readiness-local-complete-review-01.json`](docs/phase3d/evidence/codex/d3-readiness/root-readiness-local-complete-review-01.json) (local readiness PASS; its "CI pending" is dated); [`root-readiness-content-review-17.json`](docs/phase3d/evidence/codex/final/root-readiness-content-review-17.json) and [`root-readiness-index-privacy-17.json`](docs/phase3d/evidence/codex/final/root-readiness-index-privacy-17.json) (Root's review of the actual 48-path readiness index: content, tree, links and a bounded 12-material scan with 0 hits); [`root-corrected-source-ci-success-62ae8947.json`](docs/phase3d/evidence/codex/final/root-corrected-source-ci-success-62ae8947.json) (corrected-source CI SUCCESS).

## 15. GitHub Actions results

| Run | Head | Result |
|---|---|---|
| 3C final [40612445327](https://github.com/ipanga/teka_edu/actions/runs/40612445327) | `de339f7` | SUCCESS (accepted 3C) |
| D1 [40679254103](https://github.com/ipanga/teka_edu/actions/runs/40679254103) | `179c191` | SUCCESS: 24 steps; unit 529; integration 568 (5009 registered, 0 hits); E2E 68 (2095 registered, 0 hits) |
| D2 [40744177689](https://github.com/ipanga/teka_edu/actions/runs/40744177689) | `bf3fc83` | SUCCESS: 24 steps; unit 571; integration 627 (7780 registered, 0 hits); E2E 68 (2092 registered, 0 hits) |
| **D3 source [40879029355](https://github.com/ipanga/teka_edu/actions/runs/40879029355)** | `e7a128e` | **FAILED** (job 123465266619, attempt 1; never passed, not rerun). Unit 620 / 27 files, PG 641 / 35 (8481 registered, 0 hits), type, lint, build, bundle and integration privacy passed. Default browser 60 expected / 2 unexpected / 6 skipped / 0 flaky, browser privacy 2003 registered / 0 hits; editorial SKIPPED. Failures: `invitations.spec.ts:441` (R44) and `support.ts:217` inside `learning.spec.ts:189`. Artifact 12901552402, 16 069 bytes, SHA-256 `c718fd3539e49c3be04a3d7539c4ea3a644a31c35af880ed9000860d87665665`, equal to GitHub's digest ([Root's receipt](docs/phase3d/evidence/codex/d3-readiness/root-d3-source-ci-failed-attempt1.json)) |
| **Corrected source [40927316427](https://github.com/ipanga/teka_edu/actions/runs/40927316427)** | `62ae8947` | **SUCCESS** (job 123636173461, attempt 1; run and job conclusion `success`). **All 25 job steps successful** (steps 1–21 and 40–43, including « Complete job »). Unit 620 / 27 files; real PostgreSQL 17 integration 641 / 35 (8481 registered, 0 hits); integration privacy 24 / 24 + 25 / 25; default browser 73 / 73, editorial 2 / 2 (one pass per case, retry 0; 0 skipped / unexpected / flaky); browser privacy PASS (2115 and 1009 registered, 0 hits); 240 a11y rows, all 0. Artifact 12923032879, 19 583 bytes, SHA-256 `bb88dc22b98e307b0125c5b33ba20938b31c5df9e67507ec08c1b46b3e9e7c7e`, equal to GitHub's digest, 9 JSON files, no PNG ([Root's receipt](docs/phase3d/evidence/codex/final/root-corrected-source-ci-success-62ae8947.json), [artifact review](docs/phase3d/evidence/codex/final/readiness-source-62ae8947-artifact-review.json), [artifact shape](docs/phase3d/evidence/codex/final/readiness-source-62ae8947-artifact-shape.json)) |
| Final documentation head | the commit that adds this report | **Hash, run ID and result not recorded here. Root verifies its exact-head CI out of band before delivery.** |

**Notes:**

- In every CI run the pinned-PDF hashes are **SKIPPED** remotely; they are verified locally only.
- The CI uses no Resend key and no production credential. The audit step fails only on high or critical findings, and 4 moderate findings remain (R28).
- Since `62ae8947…`, the CI default browser step runs 10 explicitly listed specs (the earlier 9 plus `hydration.spec.ts`) and still excludes `visual-a11y` (§13). Its counts come only from Root's receipt and are never taken from the local Native15 85 or Native06 80.
- D3 added the step « Editorial end-to-end tests (separate fixture-mode server and database) » on the same build. It was SKIPPED in the failed `e7a128e…` run; in the corrected-source run it succeeded with 2 / 2.
- The corrected-source success concerns the source commit `62ae8947…` only. It is not a claim about the final documentation head, whose CI Root verifies separately.
- Root's D1 / D2 CI re-verification is fresh API / log evidence. The raw old temporary archives are lost (R89).

## 16. Remaining production and privacy risks

Open blockers (ledger: [`docs/RISKS.md`](docs/RISKS.md)):

- **R90 (resolved within the verified local / Chromium scope).** The two readiness findings are corrected, verified locally, committed in `62ae8947…`, and its exact corrected-source CI 40927316427 SUCCEEDED. The ID and history are kept. Residual: Chromium-only evidence (R29); `display: contents` on the fieldset is not checked in Safari / Firefox; real devices and assistive technology are untested. Not a production approval.
- **R28.** 4 moderate advisories (drizzle-kit → esbuild) in the full AND production trees, 0 high / critical. Not dev-only, not a zero production audit. Do not force npm's suggested downgrade.
- **R81.** A real consolidation policy (strict canonical rules; the fixture fallback stays fixture-only; the accepted pedagogy is unchanged) is required **BEFORE any actual monthly authoring**.
- **Canonical editorial activation and owner provisioning (pre-import gate, §8).** Only the `disabled` and `fixture` modes exist. A genuine canonical import and the positive genuine acceptance path were never exercised. A separately reviewed canonical editorial activation and real editorial-owner capability provisioning with proper MFA are required before any genuine lesson is imported. Resolving R81 alone does not activate them. Nothing is changed or authorised here.
- **R88.** The bounded 12 h in-memory, original-actor-only retry against the 24 h server retention is not exactly-once. A tab kept longer leaves the outcome to the human.
- **R89.** The old raw `/private/tmp` proofs and the old 591-path baseline map are lost and were not reconstructed. The current 239 accepted category files are verified exact, but that is not the entire old 591 map. The fresh persistent proofs and the committed evidence are authoritative. This report does not claim an exhaustive historical credential registry or an exhaustive secret scan.
- **R73 / R79 / R80.** Token-bearing mails stay in memory after COMMIT and keep their crash gap; the ledger is metadata-only. Outbox recovery runs only while a process runs, and the outbox's operational fields change only under guards. No outbox retention purge exists, and outbox operations (scheduled sweep, monitoring) are pre-production work.
- **R74 / R75 / R78:**
  - provider acceptance ≠ delivery, and nothing is exactly-once;
  - the Resend 24 h idempotency window;
  - the real key's Sending-only / domain scope, and the provider tracking settings, are UNVERIFIED; the domain and the key's existence are owner-reported only;
  - delivery, bounces and complaints are unknown (webhooks deferred, W2);
  - the official SDK factory code exists but is not runtime-imported, wired or activated; no real send was made;
  - real e-mail-client rendering is unverified.
- **R82 / R83.** SQL checks raster headers, not pixels. `teka_editor` holds lock-only privileges (accepted design, pre-production review).
- **Pre-production work outside 3D:** privacy / legal review, real-device and assistive-technology testing, trusted-proxy configuration, operations (scheduled sweep, monitoring, backups) and production authorisation. Production release stays blocked.
- **Operational note (not a regression).** The C fixture app (3003) had already exited (143) before Native16 and stays stopped and untouched; the host / Docker restart behind it is inferred only. No regression is attributed to the readiness correction.
- **Private-file note.** One fictitious UUID that Native14 echoed may remain in private raw CLI streams. Those streams are not committed, and no claim is made that every private file is free of it.
- **Delivery gate for this report:** Root's actual index, content and privacy review of this documentation set, one ordinary documentation commit and push, and Root's verification that the exact final documentation head's CI is green, out of band, before delivery to the owner.

## 17. Recommended Phase 4 monthly lesson process

**PROPOSED only.** It applies only after a separate owner instruction and the owner's review of Phase 3D. Nothing here authorises Phase 4, lesson authoring, canonical editorial activation, owner provisioning, the following month, full Superadmin, Flutter or offline PWA data.

1. **Resolve R81 first.** Choose a real consolidation policy for the 19 review-only slots, reconciling the specification and the matrix, before any authoring. Canonical validation stays strict, and the fixture fallback is never used for real content.
2. **Get separate authorisation for canonical activation and owner provisioning.** Resolving R81 does not enable canonical imports. Before step 3, a separately reviewed and authorised change must activate the canonical editorial mode. Real editorial-owner capability provisioning with proper MFA (R54 / R76 procedure) is also required. Both are gates here, not instructions: this report neither implements nor authorises them.
3. **Author September 2026 only.** PS and GS, 22 daily guides each (44), from the sealed projection.
4. **Import as an immutable manifest** with asset provenance and licence for every illustration.
5. **Quality checks:**
   - the technical gate (computed);
   - **genuine** pedagogical, linguistic and media QA by named humans citing real evidence, never `[FICTIF]` declarations.
6. **Owner decision.** The owner reviews the exact revision presentation and records an ordinary-language decision through the editorial-owner account provisioned in step 2.
7. **Controlled local publication** under the accepted visibility rule. Production publication needs separate authorisation.
8. **No following month** before the current month's required acceptance (month gating enforces this).

## 18. Overall PASS / PASS WITH BLOCKERS / FAIL verdict

**PASS WITH BLOCKERS within the verified local scope, ready for owner review.**

- **Owner acceptance: false.** Production readiness: **false**. Genuine owner acceptance: **0**. Canonical real lessons: **0**.
- **Corrected-source CI: verified SUCCESS.** Root independently verified that the actual corrected-source CI run 40927316427 (job 123636173461, attempt 1) on exact `62ae8947f4ca8573f13064a930f81467f32f5919` succeeded, with all 25 job steps successful ([receipt](docs/phase3d/evidence/codex/final/root-corrected-source-ci-success-62ae8947.json)). With it, R90 is resolved within the verified local / Chromium scope.
- **The first D3 source CI on `e7a128e…` FAILED** (run 40879029355). It stays recorded as failed and is never treated as a pass or a conditional pass; the earlier Native13 verdict that was conditioned on it is void.
- **Delivery gate.** The final documentation head is the commit that adds this report. Its exact-head CI is a **required delivery gate**: it was not known when this report was written, it is not claimed here, and Root must verify it green OUT OF BAND before delivering this report to the owner.

The implementation of Phase 3D and Root's independent review of it are complete within the verified local scope, subject to that delivery gate. The blockers in §16 are mandatory before production: R28, R81 with canonical activation and real owner MFA provisioning, R88, R89, R73 and the outbox operations, and the Resend key scope, tracking, delivery and e-mail-client checks, together with legal, device / assistive-technology (including R90's Safari / Firefox / real-device residual), proxy, backup and operations work. All dated failed runs (§3, §13, §14, §15, [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md)) and the R89 limitations stay recorded. This is a scoped local technical verdict:

- **not** owner acceptance of Phase 3D, and Phase 3D is not owner-accepted;
- **not** production-ready and not a production approval;
- **not** genuine content approval (genuine owner acceptance count: 0; no actual monthly lessons; no genuine canonical import exercised);
- **not** an authorisation of Phase 4, actual monthly lessons, full Superadmin, Flutter or offline PWA data.

**STOP after Phase 3D.**
