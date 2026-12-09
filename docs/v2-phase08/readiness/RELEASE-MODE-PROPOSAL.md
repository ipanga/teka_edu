# R45 release mode proposal: deploying a web image after the first release

Status: PROPOSAL by Claude Code, 2026-12-09. Nothing here is decided, applied or authorized. This is not a GO. The
owner decides (`docs/DEVELOPMENT_WORKFLOW.md` §0.5). Self-review only: no fresh-context reviewer has read this yet.

Gate: R45 in `docs/v2-phase08/readiness/RELEASE-GATES.md:119` (NOT MET, blocker).

## 1. Context

- V1 release `17d3b785` went live on 2026-11-21 through `teka-release.sh`, using `owner_offline_signed` mode with
  offline record `6c4908c5…`. After that deploy, the recorded rollback target was the legacy image `9ffa7244`.
  Source: the project memory receipt of that release. This document did not re-read the WEB host.
- So `releases/current` should already exist on WEB. The V2 release would be the **second** release made by the tool.
- Owner policy P1 (`PROJECT_CONTEXT.md:620`) scopes the offline archive route to "the first OVHcloud production
  release only (one release, not a permanent exception)". It also says: "Any later release by this route needs a new
  dated owner decision."

## 2. Precise mechanics found in the code

### 2a. Why `owner_offline_signed` mode refuses every later load and deploy

1. The mode comes only from the root-owned `teka-release-target.conf`. It is read by `approval_mode`
   (`deploy/ovh/web/teka-release.sh:145-151`). It is never taken from an argument or the environment.
2. The gate is one line, `first_release_gate` (`teka-release.sh:335-337`): it refuses when `$STATE/current` exists,
   with the message "the offline approval route is for the FIRST OVHcloud release only".
3. The gate runs in three places:
   - `load` dry run: `teka-release.sh:640`;
   - `load` real run, under `releases/.lock`: `teka-release.sh:646`;
   - `deploy` in offline mode, under the lock: `teka-release.sh:781-784`.
   A successful deploy writes `current` (`teka-release.sh:817`), so every later offline `load` or `deploy` is
   refused. The test "offline: first-release scope only" pins this behaviour (`deploy/ovh/web/tests/test-teka-release.sh:522-527`).
4. The verifier also pins the scope. `OFFLINE_RELEASE_SCOPE = "first-ovh-production"` (`deploy/ovh/web/teka_release.py:100`),
   `check_offline_record` requires it (`teka_release.py:1157`), and `write-offline-approval` always writes it
   (`teka_release.py:1575`). There is no other scope value.
5. Without a load there is no `releases/approved/<sha>.env`. Without that evidence, both of these refuse:
   - `teka-dbops.sh`, which takes the migrator image only from that file (`deploy/ovh/web/teka-dbops.sh:174-178`);
   - `v2-enable` (`teka-release.sh:877-879`).
   So in this mode R45 blocks the migrations as well as the web deploy.
6. Why it was designed this way: it is the literal enforcement of the P1 amendment's scope (point 3 of §1). It also
   bounds a stolen-key replay: one signed record cannot open further releases. Each record is also single-use per
   action (`consume`, `teka-release.sh:339-350`), lasts at most 24 h (`teka_release.py:103, 1206-1208`) and is
   bound to the host (`teka_release.py:1158-1163`).

### 2b. What "re-review for rulesets" means for `github_environment` mode

1. The WEB side works. `load` verifies `approval-record.json` with `verify-bundle --require-approval`
   (`teka-release.sh:693-706`, `teka_release.py:990-1018`). `deploy` checks that the cached evidence is of the
   configured kind (`evidence_kind_ok`, `teka-release.sh:388-405, 759`). This mode has no first-release gate.
2. The refusal is upstream, in the approval workflow. `release-approval.yml` runs `check-approval-prerequisites` and
   then `record-approval` (`.github/workflows/release-approval.yml:131, 234`). Both run `dispatch`, which does
   `need(ancestry["protected"], "release branch … is not protected")` (`teka_release.py:1836`).
   `ancestry["protected"]` is GitHub's classic branch `.protected` flag (`teka_release.py:379`).
   - The release branch is protected only by repository ruleset 27648102 (`teka_release.py:172-190`). The runbook
     records that this branch reports `protected: false` (`deploy/ovh/RUNBOOK.md:280-282`).
   - So no GitHub approval record can be produced today. The unit test asserts this exact refusal
     (`deploy/ovh/web/tests/test_teka_release.py:279-287`).
3. The re-review has to cover these facts. None is verified here.
   - **Branch proof.** Replace the `.protected` check with the ruleset proof the offline path already uses
     (`check_release_ruleset`, `teka_release.py:1313-1380`). That proof needs the quality run id and attempt; the
     candidate manifest carries both. It also needs the Actions `GITHUB_TOKEN` to be able to read
     `/rulesets?includes_parents=true`, `/rulesets/27648102` and the effective rules of the ref.
   - **Environment branch policy.** `check_environment` (`teka_release.py:445-480`) accepts either the
     "protected branches" policy or exactly one custom branch. It is unknown whether the "protected branches" policy
     counts a ruleset-only branch. The safe choice is to accept only the custom policy, exactly
     `release/ovh-production`.
   - **Plan.** The `production` environment needs a required-reviewers rule (owner only, admins cannot bypass). On a
     private repository, that rule needs a GitHub plan that offers it (`release-approval.yml:22-25`;
     `PROJECT_CONTEXT.md:620`). That limit is the reason the offline route exists. Whether the current plan offers
     required reviewers on a private repository is NOT VERIFIED.
   - **What the record proves.** The approval record is unsigned JSON. Its authority comes from two things: GitHub's
     recorded approval (`check_approvals`, `teka_release.py:483-498`), and the owner re-typing the record SHA-256
     from the run summary at `load`. The approval zip is also checked against GitHub's artifact digest by `unpack`
     (`deploy/ovh/RUNBOOK.md:182-187`). On WEB this mode has no single-use marker, no expiry and no host binding.

### 2c. Is rollback blocked by the same gate? No, as the code stands

- `rollback` never calls `approval_mode`, `first_release_gate` or `evidence_kind_ok` (`teka-release.sh:835-855`).
  The automatic restore after a failed deploy is not gated either (`teka-release.sh:820-832`). Both use
  `restore_previous` (`teka-release.sh:534-560`).
- Limits that do apply:
  - **One level only.** A deploy overwrites `previous` with the image it replaces (`teka-release.sh:810`). A
    successful restore moves `previous` aside (`teka-release.sh:559`). After a V2 deploy, the only target is V1 and
    the legacy `9ffa7244` target is no longer recorded. After one rollback, `rollback` refuses ("no previous").
  - **The V1 image must still be on WEB** (`teka-release.sh:541, 845`), and `teka.env.prev` must pin it (`:544-545`).
  - **Re-deploying any image after a rollback is a `deploy`.** That includes V2 again and any older Teka image, and
    it is gated exactly like a new release.
- The ID recorded for V1 is whatever `docker container inspect` reports for the running container. The rehearsal V1 ID
  `sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d` is the manifest digest of an imported OCI
  archive. On WEB the V1 ID may instead be the config digest (`9d6c1f2d…`), depending on the Docker image store. It
  must be read from `status` before the V2 deploy (NOT VERIFIED).
- If the mode is switched, the V1 evidence stays `APPROVAL_KIND=owner_offline_signed`, and every check of that
  evidence then refuses: `v2-enable` on V1 and `teka-dbops.sh` for V1. Rollback still works.

## 3. Options

| | Option | Who can deploy | Attacker with repo write / CI compromise | Attacker with VPS root | Audit | Owner effort | Rollback |
|---|---|---|---|---|---|---|---|
| A | Keep offline mode; add a reviewed `subsequent-ovh-production` scope bound to the release it replaces | Holder of the owner's ed25519 key + passphrase, plus a sudo session on WEB | Can push a commit that passes the required checks, or poison a CI build. Cannot approve: the owner signs exact digests after reviewing the SHA | Already owns the host (same in every option) | Signed record, consumed markers, `audit.log` | Per release: Mac record + signature (already practised once) | Unchanged; V1 rollback not gated |
| B | Switch to `github_environment` after a ruleset re-review and code fix | The required reviewer's GitHub account, plus a sudo session on WEB | Same as A for code. A stolen owner GitHub session can approve. No expiry or single use on WEB | Same | GitHub approvals API, record hash, `audit.log` | Per release: two dispatches + one approval click; one-off plan and environment setup | Unchanged; switching makes V1 offline evidence unusable for dbops/v2-enable |
| C | One-time manual owner procedure per deploy (owner runs `docker compose up` outside the tool, or edits `releases/current`) | Anyone with sudo on WEB | Not relevant | Same | Lost: no verified load, no lock, no `previous` record | High, error-prone | Breaks the tool's rollback record and drift checks |
| D | Conf-pinned one-shot allowance: the owner writes `OFFLINE_SUBSEQUENT_RELEASE=<sha>` into the root-owned conf, and the gate accepts that one SHA | Holder of the key, plus sudo on WEB | Same as A | Same | Conf edit is not signed; audit line only | Per release: signature + root conf edit | Unchanged |
| E | GHCR-by-digest route (the long-term route in `PROJECT_CONTEXT.md:620`) | To be designed | To be designed | Same | To be designed | Large build-out | Not designed |

Assessment:
- **C is not acceptable.** It bypasses the bundle and signature verification, the lock and the rollback record.
- **D is weaker than A.** The scope sits in an unsigned file rather than in the signed record.
- **E is not ready** for this phase.
- **B depends on an unverified plan capability.** It also lowers replay protection on WEB (no expiry, no single use).
- **A keeps every property that was proven on the first release.** It adds one binding: the signed record names the
  release and image it replaces, so it cannot be replayed onto another state.

## 4. Recommendation

Option A, as a reviewed code change plus a new dated owner decision extending P1. Consider Option B later, only
after the owner confirms that the plan enforces required reviewers on the private repository.

Proposed code change (NOT applied; roughly 60–90 lines of code and 100 lines of tests; not a "small" change, so it
needs a fresh-context review):
1. `deploy/ovh/web/teka_release.py`:
   - Accept `release_scope` in (`first-ovh-production`, `subsequent-ovh-production`).
   - Add a required `replaces` object `{release_sha, web_image_id}` when the scope is subsequent, and require it to
     be absent when the scope is first.
   - `write-offline-approval` takes `--release-scope`, `--replaces-release` and `--replaces-image`. The owner reads
     the last two from WEB `status`.
   - `verify_offline_approval` outputs `release_scope`, `replaces_release` and `replaces_image`.
2. `deploy/ovh/web/teka-release.sh`:
   - Replace `first_release_gate` with `scope_gate <outputs>`. Scope first: `current` must be absent (today's
     behaviour). Scope subsequent: `current` must exist, and its `RELEASE` and `IMAGE` must equal the record's
     `replaces` values.
   - Run it under the lock at `load` and `deploy`.
   - `offline_outputs_ok` checks the scope keys.
3. Tests:
   - `deploy/ovh/web/tests/test_offline_approval.py`: scope values, `replaces` required or forbidden, writer flags.
   - `deploy/ovh/web/tests/test-teka-release.sh`:
     - a subsequent record is refused with no `current`;
     - it is refused when `current` differs from `replaces`;
     - a first-scope record is still refused once `current` exists;
     - a subsequent load + deploy works, then `rollback` restores V1;
     - replay is refused after a rollback.
   - `deploy/ovh/web/tests/test_offline_qa.py`: the ruleset proof is unchanged.

### 4a. Timing constraint: one record covers about 24 h (review note, relfix 2026-12-09)

**Where the 24 h comes from.** A record lasts at most 24 h from `created_utc` (`teka_release.py:103, 1206-1208`).
The record is verified again, expiry included, at `load` and again at `deploy` (`teka-release.sh:781-798`).

**What happens in between.** The production sequence runs: `load` → backup (snapshot + `RECEIPT VALID`) → `verify` →
`migrate` → `verify` → `deploy`.
- The dbops steps (verify, migrate) take the migrator image from the load-time evidence (`teka-dbops.sh:174-182`).
  They do not re-check the expiry.
- There is no "deploy-only" operation. `deploy` requires `consumed <approval> load` for the **same** record
  (`teka-release.sh:785`).

**The constraint.** Plan the whole window so that `deploy` starts before `expires_utc`. Sign the record just before
`load`, not the day before. Avoid the 01:45–02:15 UTC snapshot window.

**Recovery if the record expires after `migrate` and before `deploy`.**
1. The database is already at 0031. The exact V1 image keeps serving it (R10), so there is no outage and no urgency.
2. The owner signs a fresh record for the same commit.
3. Dry-run `load`, then `load` again under the new record.
4. Re-run `verify` (read-only; it must say 32).
5. Then `deploy`.

Do not re-run `migrate`. A replay would be a no-op anyway ("applied 0").

Not verified: whether a second `load` of an already loaded commit under a new record is accepted as-is
(`approved/<sha>.env` already exists). This must be covered by a test in the §4 change before relying on it.

### 4b. Further review notes for the §4 design (not implemented)
- **Lineage.** The subsequent record's `replaces` must name the release that is `current` at both load and deploy
  time. Make "the candidate commit descends from `replaces.release_sha`" a recorded check, or else justify it in the
  record's statement (for example, a hotfix branch).
- **Bind the expected final migration tag.** Add `expected_final_tag` (for this release `0031_v2_not_assessed`) to the
  signed record. `teka-dbops.sh` would then refuse a `migrate --expect-final-tag` that differs. Today the tag is typed
  by the operator and is not signed.
- **Open owner decisions:**
  1. Scope form: open-ended (`subsequent-ovh-production` usable for any later release that names the current one),
     or one scope per release (the record names the release number or the target commit). Recommended: per release
     through `replaces`, which already makes each record single-generation.
  2. Key rotation: whether to rotate the owner signing key before the first subsequent release, and how
     `ALLOWED_SIGNERS_SHA256` is re-pinned (an owner-only VPS step).
  3. Who reads the WEB image ID for `replaces.web_image_id`, and in which digest form. The deploy check accepts
     either the config digest (`docker image inspect` `.Id`) or the manifest digest (`teka-release.sh:796`). The
     record must name one form explicitly, and the reader must be the owner on WEB via `status` (not an agent).

## 5. Owner decisions and actions (numbered)

1. **Decision (owner):** choose A, B or another option. If A, write a dated amendment to the P1 text in
   `PROJECT_CONTEXT.md:620` allowing the offline route for subsequent releases bound to the replaced release.
2. **Decision (owner):** authorize Claude Code to implement the code change in §4. Then a fresh-context reviewer
   session, then commit locally.
3. **[OWNER-ONLY, VPS, read-only]** Run `teka-release.sh --root /srv/tootiye/production status`. Record `current`
   (release and image ID), `previous`, and whether the V1 image is present locally.
4. **[OWNER-ONLY, VPS]** Install the reviewed kit (`teka-release.sh`, `teka_release.py`) through the owner's normal
   reviewed procedure. The conf keeps `RELEASE_APPROVAL_MODE=owner_offline_signed`. `allowed_signers` and
   `ALLOWED_SIGNERS_SHA256` are unchanged.
5. **[OWNER-ONLY, signing key]** For the V2 release, write a record with scope `subsequent-ovh-production`, with
   `replaces` set to the values from step 3. Sign it with the owner key on the Mac. No agent handles the key or the
   passphrase.
6. **[OWNER-ONLY, VPS]** Dry-run `load`, real `load`, the dbops steps and `deploy`, each separately authorized as in
   `ROLLOUT-PLAN.md`.
7. If B is chosen instead:
   - **[OWNER-ONLY, GitHub settings]** Confirm the plan supports required reviewers on the private repository.
     Configure `production` with the owner as the only reviewer, admins unable to bypass, and the custom branch
     policy `release/ovh-production`.
   - Authorize the `teka_release.py:1836` fix and test changes. Only after that, edit
     `RELEASE_APPROVAL_MODE=github_environment` on WEB (**[OWNER-ONLY, VPS]**).

## 6. Not verified

- The WEB host state: `current`, `previous`, the V1 image ID and its local presence. These come only from the release
  memory receipt.
- GitHub facts: the `.protected` value of the release branch, whether the plan supports required reviewers on a
  private repository, whether the "protected branches" policy counts rulesets, and the permissions the Actions token
  needs to read rulesets.
- No test was run for this document. The proposed change is not written, so it is not tested.
- No production, GitHub settings, key or VPS access was used.
