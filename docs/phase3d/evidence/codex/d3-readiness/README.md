# Phase 3D.3 readiness-correction curated evidence (D3 readiness)

These are dated evidence files for the frontend readiness correction (R90) that follows the
failed first source CI of the D3 commit. Codex (Root) selected them in
`readiness-curation-selection-17.json` under its gate `root-readiness-curation-stage-gate-17.json`,
after its bounded privacy scan `root-readiness-curation-privacy-17.json` (19 files, 12 known
materials, 0 hits). On 2026-10-29, Claude Code CLI (Native task 17) copied each of the 19
originals byte for byte from Root's private audit folder `teka-phase3d-audit-20261029/`. No file
was edited, re-encoded, resized or renamed. Every copy's size and SHA-256 were checked before and
after the copy. They are listed, with each file's relative private source and provenance, in
[`COPY_MANIFEST.json`](COPY_MANIFEST.json), which does not hash itself or this README.

**Status.** Root's local review of the readiness correction PASSED
(`root-readiness-local-complete-review-01.json`). It covered the source, the actual runtime,
four-width browser checks, SSR and data preservation. That review is internal local QA. It is not
owner acceptance, not a Phase 3D pass and not a production approval. When these files were copied:

- **HEAD.** HEAD was the pushed D3 source commit `e7a128e2…`.
- **First source CI.** That commit's first actual source CI (run 40879029355, attempt 1) had
  **FAILED** and was never passed or rerun.
- **Correction.** The correction was an UNCOMMITTED working-tree change. No fix commit and no new
  source CI existed yet.
- **R90.** R90 stays open until an actual new corrected-source CI succeeds.

The existing 78 D1 / D2 / D3 proofs in `../d1/`, `../d2/` and `../d3/` stay dated and unchanged.
Nothing here replaces or relabels them.

## Three source states

| State | Standard | Extended |
|---|---|---|
| Old baseline (459 / 460) | `75c2a7d32f5f583b33af35ed4d23f99cf2b1bd87fb643d8b59ba01c193ae2191` | `058b18f5d6c40b7c3883fdabd96a2d30cc40dfbd236159573a6c262b1d2b33c8` |
| Caption-corrected (459 / 460), committed as `e7a128e2…` | `4bf771dbe349898f99b1a06ce84c50ef759485492f95ebb9bf3c3682defb3736` | `5c6879586a6d791107d64d827d9b70c2e5e6e46ad443a49784226207ab271c7e` |
| **Current** readiness correction (463 / 464), uncommitted | `1ade9a44df13d2be73864dd0082ca872c50aa24b1c04cfc80db8210e2c7fbaa6` | `eab917d9bc1cf3c515202a543b6a2e3503ee3f7f95e49d2f91d10a34899268f9` |

`source-post-runtime16.json` is Root's per-file map of the current state: 1140 inputs `a595c576…`,
taken before Native task 17 edited the four living documents. The local runtime image
`bee96cb2…` was built from that source. Its labels name the build-time **PARENT** HEAD
`e7a128e2…`. It was not built from a fix commit.

## Dated history

1. **First source CI: FAILED** (`root-d3-source-ci-failed-attempt1.json`). The default browser
   run reported 60 expected, 2 unexpected, 6 skipped and 0 flaky, and the editorial step was
   skipped. Root verified the artifact digest and read the job logs. The run was never rerun.
2. **Findings** (`root-d3-ci-readiness-findings.json`). Root recorded two findings:
   D3-CI-CONTROLS-BEFORE-HYDRATION (P2) and D3-NATIVE-FORM-QUERY-CREDENTIALS (P1). The
   "pending" statuses inside the file are dated. The natural CI cause is inferred from Native14's
   controlled reproductions, not observed. Native14's first focused-spec hash was not recorded.
3. **Native15 (Claude's execution)** (`root-native15-complete-review.json`,
   `root-mechanical-final15.json`). Claude ran the corrected-build focused 7, default 85 and
   editorial 2 browser runs, plus the old-build negative runs. Root independently inspected the
   actual reports, the 280 a11y rows, the privacy gates (48 in each run), the build maps and the
   log hashes. Root did not execute these browser suites itself. Native15's CLI exited 0 with 0
   stderr bytes. `root-mechanical-final15.json` is **not** byte-identical to Root's earlier
   preliminary receipt (SHA-256 `dd75781a…` versus `803059d4…` for
   `root-mechanical-preliminary15.json`, as Root checked). Its old template status
   `PASS_PRELIMINARY_MECHANICAL_FORM_REVIEW` and its scope text remain unchanged in this selected
   original. The 16 mechanical checks stand; the later `root-native15-complete-review.json`
   verifies the actual final 464 source and its bindings.
4. **Native16 runtime (Claude's execution) and Root's checks.** Root ran its own read-only checks
   of the refreshed apps: the live inspection (`root-readiness-runtime-inspection-01.json`), all 59
   review-table fingerprints (`root-runtime16-data-review.json`), every stack's preservation
   (`preserved-stacks-post-runtime16.json`) and the fictional lifecycle
   (`root-readiness-lifecycle-restored-01.json`). Native16's CLI exited 0 with 0 stderr bytes.

## Root's actual browser, SSR and data checks on image `bee96cb2…`

- **Sign-in** (`root-readiness-browser-review-01.json`). In actual Chrome, Root signed in as the
  EXISTING fictional owner with a password and MFA. The login form then had `method="post"` and
  an enabled readiness fieldset.
- **Receipt at four widths.** Root reviewed the receipt « Visibilité initiale » at 360 / 390 /
  768 / 1440 CSS px. Every width showed `scrollWidth` = `clientWidth`, and every JPEG has the
  exact viewport size. The owner's exact words hash `0a6fae9b…` was present, with manifest R2
  `712f8fc3…`, 44 available lessons and 46 publication events.
- **Why the pixels match.** The four receipt JPEGs here are byte-identical to the earlier dated
  `../d3/root-ui-receipt-initial-visibility-*-verified.jpg` (the manifest records this
  comparison). The receipt's content and layout did not change. The new browser recapture is
  bound to the new image.
- **Owner form.** `root-readiness-owner-form-360-verified.jpg` shows the EMPTY owner
  safety-withdrawal form (« Retrait de sécurité », « Raison du retrait ») at 360 px. Root opened
  it only for read-only layout inspection and never filled or submitted it. It is not an
  owner-decision or acceptance form. It had `method="post"`, the readiness fieldset as
  `display: contents` and no overflow. Root's
  first owner-form capture was taken before the page reflowed and refocused, and it showed the
  lesson list instead. That invalid capture is kept privately and is **not** copied.
- **Sign-out** (`root-readiness-browser-signout-addendum-01.json`). The browser review's
  `signedOut: false` was an early snapshot taken right after the click. The addendum then
  verified sign-out: a fresh protected visit redirected to the login page with the French
  "login required" status. Root's natural initial login snapshot had disabled inputs and buttons,
  and the controls were enabled afterwards. Both originals are preserved.
- **SSR** (`root-readiness-ssr-01.json`). Root sent actual anonymous GETs to `/connexion` and
  `/inscription` on 3004 and 3005. The server HTML has native POST and one disabled readiness
  fieldset. No cookie, credential or POST was sent.
- **Data after the browser review** (`root-readiness-post-browser-data-01.json`). Root compared
  all 59 review tables before and after the review.
  - Only `audit_event`, `auth_mfa_challenge`, `auth_mfa_state` and `auth_rate_limit` changed,
    from the normal sign-in and sign-out.
  - The other 55 tables are exact, including business content, grants, credentials and the
    outbox.
  - `auth_session` was observed at 0 rows after logout. That is a count, not a guarantee.

## Fictional data only

The review database holds:

- 2 fictional `.test` adults and 2 labelled fixture grants;
- 1 package, 2 revisions and 88 « [FICTIF] » lessons;
- one hidden `fixture_authorization` and a separate visibility change;
- 0 genuine owner acceptance, and 0 household, child and learning-session rows.

D canonical stays at 59 tables / 5641 rows, equal to D2, with 0 accounts, content, staff and
outbox. Root's fictional QA is never genuine owner acceptance.

## Provenance and privacy limits

- **Bounded scan.** The privacy receipt is a bounded scan of these 19 files for known materials.
  It is not an exhaustive secret detector.
- **Excluded.** Raw CLI logs, events and stderr are not copied. Neither are ZIP artifacts,
  registries, env files, credentials, MFA / password / recovery material, Mailpit bodies or the
  old-negative contexts.
- **Fictitious UUID.** One fictitious UUID that Native14 echoed may remain in private raw CLI
  streams, which are not selected. No claim is made that every private file is free of it.
- **Old-negative runs.** Native15's old-negative attempt 1 failed 5 / 5 as intended but had 2
  actual artifact hits, in 2 `error-context.md` files. Their likely cause, the then-literal
  sentinel inside those files' source excerpts, is inferred, not verified: the runner overwrote
  the files before they were read. It is kept as a failed attempt.
  With the test source corrected to a random sentinel, attempt 2 failed 5 / 5 as intended with 0
  hits. No actual credential was exposed. No claim is made that every old-negative invocation
  passed privacy.
- **C fixture app.** The C fixture app had already exited (143) before Native16 and stays
  untouched. The Docker / host restart behind it is an inference only.

## Open blockers

- **R90.** Corrected and verified locally. It stays open until an actual new corrected-source CI
  succeeds. The full PG 641 suite, which Root ran on earlier code and which passed in the e7 CI,
  must run again in that CI. It is not relabelled as a current Root run.
- **R28.** 4 moderate advisories in both the full and the production trees.
- **R81.** The real consolidation policy is a PRE-AUTHORING gate. Canonical activation and real
  owner MFA provisioning come later.
- **R88.** The bounded 12 h original-actor retry against the 24 h server retention is not
  exactly-once.
- **R89.** The old raw proofs are lost and not reconstructed. The current 239 accepted files are
  not lost; the old 591-path map is.
- **Resend.** The official Resend SDK factory code exists server-side and is tested with mocks
  only. It is not runtime-imported, wired or activated; production wiring, activation and any
  controlled real send are separately gated. Mail runs through mocks and Mailpit only, webhooks
  are deferred (W2) and the key scope is UNVERIFIED. The domain and the saved key's existence are
  owner-reported only.

Still to come: Root's actual-index review, a separate commit / push gate, the fix commit, its
actual source CI, the final 18-section report and the final-head CI. There are no real monthly
lessons, and production is not ready.
