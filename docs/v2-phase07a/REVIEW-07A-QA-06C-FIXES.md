# Review 07-A: QA of the 06-C final fixes (F-1 … F-4) and the January 2027 phase-D corrections

**This is a fresh-context AI review (Claude), not a human review and not an owner approval.** It closes no educator,
French-listening, illustration, rights, child/device or owner gate. I did not write the code or content under review.

REVIEW ONLY:
- The only file written in the repository is this report. No source, content or config file was edited.
- Nothing was committed, pushed, published or deployed.
- No Docker container, network, volume or image was created, started or removed. The rehearsal was not started.
  Docker was used only for read-only `docker context ls/show/inspect`, and for `docker context create/use/rm` inside a
  throwaway `DOCKER_CONFIG` in the scratchpad, which was deleted afterwards. No daemon was contacted.
- No database was opened.

**Target.** `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`, branch `claude/v2-phase07a-owner-testing`, HEAD
`5c6a4a0`. `git status` was clean before this report was written.

**Scope.**
- A: commit `2a48957` (F-1 … F-4), its disposition (`docs/v2-phase06/evidence/review-06c/FINAL-FIXES-DISPOSITION.md`)
  and the original findings (`REVIEW-06C-FINAL-FIXES.md`).
- B: January 2027 phase D, commit `b5f2e96` (content + disposition `docs/v2-january/AI-REVIEW-3-DISPOSITION.md`) and
  validator commit `36d1370`, as they stand at HEAD. The only later January commit, `a8e8f49`, adds media and status
  and does not change lesson text.

**Verdict.** No BLOCKER and no MAJOR. All four 06-C fixes are present and work for the scenarios they name. They leave
some smaller gaps (below). The January phase-D corrections are present and the answers are correct for all 12 J3 rows
and all 6 leftovers. The month validator passes and the unit tests pass. Phase D also introduced or left a few wording
and specification defects.

**Counts: BLOCKER 0, MAJOR 0, MINOR 7, NOTE 7.**

## Findings register

### Part A: 06-C final fixes

| ID | Sev. | File:line | Defect and failure scenario | Recommended fix |
|---|---|---|---|---|
| Q-1 | MINOR | `docs/v2-december/tools/publish-december.mjs:380` (with `:145-153`, `:416-418`, `:433-435`) | **F-1: the digest is not computed on the bytes that were validated, and computing it can lose the receipt.** `manifestSha256` re-reads each manifest with `readFileSync(m)` inside `writeReceipt`. That call runs in the `finally` after every server request. It does not reuse the bytes that `loadIndex` parsed and checked (`readJson(real)` → `buildPilotMediaIndex`). **(a) TOCTOU:** if a manifest is replaced during the run (minutes of network calls), the receipt records the new file's digest, not the digest that the `resume_allowed` decision used. **(b) Lost receipt:** if a manifest is deleted or becomes unreadable before the `finally`, `readFileSync` throws inside `writeReceipt`. Then no receipt is written at all, and the original refusal or outcome is replaced by `failed: unexpected_error` (the catch at `:440-443`). The path is also the operator's string `m`, not the `real` path that was validated. | Compute the SHA-256 once in `loadIndex`, from the same `readFileSync(real)` buffer that is parsed, and return it with the index. Store `{realpath, sha256}` in `args` or the `served` list. `writeReceipt` must not touch the file system for this. |
| Q-2 | MINOR | `publish-december.mjs:373` vs `:380` | **F-1 breaks the receipt's own privacy rule.** The doc comment says the receipt holds "no id, cookie, account, path or content", and `externalFile` says "Paths are never printed". The new field writes absolute local paths (for example `/Users/<name>/…/manifest.json`) into the receipt. Receipts of this tool are committed as evidence (`docs/v2-december/evidence/publish-receipts/`, `docs/v2-phase06/evidence/final-06b/…/publish-receipts/`). No committed receipt has the new field yet. Schema consumers: `git grep` finds no code that parses `resumeRequest` (`build-inventory.py:123` reads only `teka-v2-publish-batch/1` receipts; `archive-december-media.py` only copies them). So the new field breaks no reader. | Record the digest only, or the digest plus `path.basename(path.dirname(real))` (the store directory name, which is itself the SHA in store layout). Or update the doc comment and accept the path on purpose. |
| Q-3 | MINOR | `scripts/v2/phase05c-rehearsal/operator.sh:657-664` | **F-3 left an unguarded cleanup path.** `operator.sh all` runs `bash run.sh smoke …` as a child process. If the **child's** `docker_endpoint_guard` refuses (a non-local `DOCKER_HOST` or context), the child exits 1 before creating anything. The **parent** then takes the `rc != 0` branch and calls `smoke_down` with no guard, in the same environment, so against the same non-local daemon. That deletes `teka-p05c-rb-*` / `$TEKA_RH_SMOKE_PREFIX-*` containers (by label + name), the two networks and the three volumes there. The comment "the rig did not exist before this command, so it is ours" holds only for the local daemon. The pre-check at `:659` tests only for the DB network. The risk is bounded by names and labels, as in the original F-3. | Call `docker_endpoint_guard` at the start of `operator.sh all`, before `:659`. Better: put the guard inside `down_rig` and `smoke_down` themselves (or route them through `dk` with the guard in `dk`), so no future caller can skip it. |
| Q-4 | MINOR | `run.sh:61-69`, `candidate.sh:54-58` | **F-2 is only partly closed.** The original finding's recommendation had three parts, and only one was implemented: (1) the endpoint is now asserted to be a unix socket at one of two paths. (2) `docker info .Name == docker-desktop` is not asserted: a unix socket at an accepted path can be a forwarder (`ssh -L ~/.docker/run/docker.sock:…`, or a repointed `/var/run/docker.sock` symlink). (3) `DOCKER_HOST` is not pinned for the rest of the run: the guard runs once per entry point, so a `docker context use` by another session during a run still redirects every later bare `docker` call. Also, the accepted path is built from `$HOME` (see Q-N3). | After the endpoint check, `export DOCKER_HOST="$ep"` (and unset `DOCKER_CONTEXT`) so the whole run is pinned to the socket that was checked. Assert `docker info --format '{{.Name}}'` = `docker-desktop` (or the recorded daemon id). |

### Part B: January 2027 phase-D corrections

| ID | Sev. | File:line | Defect and failure scenario | Recommended fix |
|---|---|---|---|---|
| Q-5 | MINOR | `docs/v2-january/media/needs-sound-asset.tsv:10`; `sound-needs-MS.tsv:5`; content `2027-01-19/MS.json` `ms0119-2` | **J3-10 real-sound spec still contradicts the item's answer.** The prompt plays `ding, tchic, tchic, ding, tchic, tchic, ding, tchic`. The answer is "maracas", because one `tchic` is missing. The spec still asks for the bell and maracas "played as « ding, tchic, tchic » three times". A recording made to that spec ends on a complete unit, so the next sound would be the bell (the wrong choice). Phase D says "real-sound spec updated", but only the instruments were changed. Not yet harmful: no recording exists, and the validator does not read this file. | Spec: "played as « ding, tchic, tchic, ding, tchic, tchic, ding, tchic » (stops before the last tchic), matching the prompt". |
| Q-6 | MINOR | `content/v2/january/2027-01-20/MS.json:151-153` (`ms0120-3`) | **Phase D made the intro refer to a picture that is not shown, and the intro primes the answer.** Phase D replaced the intro picture (a number strip, which was also a distractor) with `MED2-PILOT-ART-OKA-WAVE`. But the text still says « Regarde : il est sur la case trois ». There is no strip to look at. The example position (case trois) is also the answer of the item (5 − 2 = 3, `NUMSTRIP6-OKA-3`). A child who remembers "trois" from the intro is cued to the right strip without counting backwards. | Remove « Regarde : » or show a strip that is not one of the choices. Use an example whose result is not 3 (for example « il est sur la case six ; s'il recule d'une case, il arrive sur la case cinq »). Re-synthesize the INTRO clip. |
| Q-7 | MINOR | `content/v2/january/2027-01-07/MS.json:14,116`; `docs/v2-january/COVERAGE.tsv:9` | **J3-1 / J3-9b left the title and an intro saying "animals" for object items.** `ms0107-1` now sorts pain, seau, citron, poupée (all objects). `ms0107-2` includes pain. But the title is still « Vacances : les syllabes des animaux » (lesson and COVERAGE), and the `ms0107-2` intro still says « Certains noms d'animaux sont courts… ». The parent summary was updated correctly ("noms d'objets et d'animaux"). A child hears "noms d'animaux" and then sees bread. | Title, for example « Vacances : les syllabes des mots »; intro « Certains noms sont courts, d'autres plus longs. » Re-synthesize the clip (the C2 Piper clip has the old text; transcripts match the content, 845/845). |
| Q-8 | NOTE | `content/v2/january/2027-01-12/GS.json:251,330,343,356`; `illustration-requests.json:997,1015,1024,1033`; `docs/v2-january/media/art-requests-GS.json:468-504`; plus 2 reused-art alts | **French elision error in alt text:** « le orange part de… » should be « l'orange ». It appears in 4 new ribbon-card alts, which a screen reader reads aloud through `PilotImage alt={asset.altFr}`. Generator-made, not spoken by TTS. Related: the `gs0112-2` alts state the case counts of each ribbon. That is a faithful description, but for screen-reader users it gives the result of the counting the item asks for. This is an a11y-gate question, not a defect. | Fix the alt template (`l'orange`). The a11y reviewer (G5f) should decide on alts for test items. |
| Q-9 | NOTE | `content/v2/january/2027-01-26/GS.json:204` (`gs0126-3`, not changed in phase D) | The help says « Pense à la lettre que tu as vue au début de « tomate » ou de « table » ». The child never saw these words written: the intro picture is the turtle, and `gs0126-1`'s letters were M/S. The retry has the same problem. | « Quelle lettre fait le son [t] ? » or show the T in the intro. |
| Q-10 | NOTE | `content/v2/january/2027-01-28/GS.json:155-157` (`gs0128-3`) | The intro explains « celui qui est juste avant le chat est plus près du fanion », but its picture `OCT-ART-ROW-CAT-DOG-BIRD-FISH` has the cat first, so nobody is "juste avant le chat". Not changed in phase D; the phase-D rows themselves are correct (checked against the rendered `local-art-v6` card). | Use an intro row where the cat is not first. |
| Q-11 | NOTE | `local-art-v6/MED2-JAN-ART-ROW-TURTLE-DOG-CAT-HEN-FISH.webp` (viewed) | The fish at the right end is clipped by the card edge (tail cut). Cosmetic; the order is unaffected. | Re-render with a right margin. For the human illustration review. |

### Notes on Part A (no change needed for correctness)

| ID | Sev. | File:line | Note |
|---|---|---|---|
| Q-N1 | NOTE | `candidate.sh:212-213` | **F-4 component rule.** `"src" in parts` skips a directory named `src` at **any** depth, not only `run/src` and `smoke/src` (the repository copies). I confirmed by execution that a secret under `smoke/rbsec/src/x.key` is not collected. No such directory exists in today's kit: secrets live in `certs/`, `keys/`, `rbsec/{web,mig}`, `opwork/keys`, `tools.env`. The rule is therefore safe today but brittle. A tighter rule: `parts[0] == "tree" or (len(parts) >= 2 and parts[0] in ("run", "smoke") and parts[1] == "src")`. Executed checks: a `WORK` under `…/home/src/tmp/treehouse/…` now collects secrets (fixed); a leak gives exit 3; an empty work dir gives exit 4. Exit 4 maps to `RC=21` with `QUARANTINED-SCAN-FAILED` and `chmod -R go-rwx` (`:240`). |
| Q-N2 | NOTE | `candidate.sh:224,240` | F-4's floor is "≥ 1 secret", not the floor of about 10 that was recommended. A run that collected only part of its secrets (for example the run rig's, but not the smoke rig's) still passes. Also, when both rigs fail before generating secrets, the candidate now ends in `RC=21` (scan failed) instead of `RC=30`. That fails closed, but the diagnosis is less direct. Optional: require the expected secret files per rig that actually ran. |
| Q-N3 | NOTE | `run.sh:62,68`; `candidate.sh:54,58` | The accepted socket path `unix://$HOME/.docker/run/docker.sock` follows `$HOME`. With `HOME=/x DOCKER_HOST=unix:///x/.docker/run/docker.sock`, the guard passes for an arbitrary socket (executed: PASS). This is an operator-environment issue, not a remote bypass. Optional: resolve the home directory with `getent`/`dscl`, or `realpath` the socket and compare it to the known Docker Desktop path. |

## Verification of each claimed fix

### A: 06-C final fixes

| Orig. | Claimed | My verdict |
|---|---|---|
| F-1 | Fixed | **Present, with gaps** (Q-1, Q-2). Only in `--correct` mode (inside the `args.correct ?` spread). `--served-manifest` cannot appear without `--correct` (`:78-79`). No receipt reader breaks. The "store layout" check and the server-echo check that were recommended are not implemented; the disposition says so. |
| F-2 | Fixed | **Fixed for a repointed context; residual gaps (Q-4).** Executed in a scratch `DOCKER_CONFIG`: `desktop-linux` → `tcp://10.9.9.9:2376` is refused, `desktop-linux` → `unix:///tmp/evil.sock` is refused, a remote `DOCKER_HOST` is refused, an unknown `DOCKER_CONTEXT` is refused, and the real config passes. Precedence: with `DOCKER_HOST` set, `docker context show` prints `default` even if `DOCKER_CONTEXT=desktop-linux` (executed). The CLI uses the same resolution for the real calls, so the guard checks the endpoint that is actually used. No `docker --context`, `-H` or `--host` appears in the kit (grep); `tty-drive.py` only runs `docker run`, through the operator path that is already guarded. |
| F-3 | Fixed | **Fixed for the three named commands; one path left (Q-3).** Other destructive paths: `rehearse` (guard `:294` before `trap finish` `:303` → `down_rig`), `smoke` (guard `:664` before `trap smoke_finish` `:676`), `operator_stage` (guard `:594`; `OWNED=1` only after the guard, so `operator_finish` cannot remove anything if the guard fails), `operator.sh all` failure branch (**unguarded**, Q-3). `checkpoint.sh` runs no docker command. `candidate.sh`: guard at `:54-58` before every build and run. |
| F-4 | Fixed | **Fixed** (substring fail-open closed; empty scan → exit 4 → RC 21 quarantine), with Q-N1 and Q-N2. Secret files are not newly excluded in the current kit layout. |

### B: January phase D (`AI-REVIEW-3-DISPOSITION.md`)

Every row was checked against the content at HEAD, using a script that dumps texts, choices, keys, answers and labels.

| Row | Present? | Answer / objective / wording |
|---|---|---|
| J3-1 `ms0107-1` | yes (pain, seau / citron, poupée) | Syllable counts correct (pain 1, seau 1, ci-tron 2, pou-pée 2); `ms0128-2` unchanged (œuf, chat / oi-seau, tor-tue). Title and intro stale: Q-7. |
| J3-2 `gs0112-2` | yes | Correct: answer `c` = yellow 6 from case 2 vs orange 4 from case 6 (rendered card viewed). Distractor `a` (Y4S1 / O5S4) and `b` (Y3 / O5S2). Two of the three cards are off the line, as claimed. Positive text correct. |
| J3-3 `ms0120-3` | yes | Answer correct (5 − 2 = 3). Intro: Q-6. |
| J3-4 `ms0126-1` | yes | Correct (bouche). Wording fine for MS. French listener to confirm. |
| J3-5 `ms0105-2` | yes | Correct (triangle flat; cone and cube). |
| J3-6 `gs0126-1` | yes (sifflet), spec updated (`needs-sound-asset.tsv:16`) | M: marteau, mains, mangue; S: seau, sifflet, scie. Correct. |
| J3-7 positional labels | yes, in all 5 items | No label repeats a prompt word (a scan of every listen_and_choose: 0 hits). |
| J3-8 `ps0127-1` | yes | Correct (poule). |
| J3-9 `ps0115-1`, `ms0107-2` | yes | pain/main minimal pair; `ms0107-2` answer oiseau (2 syllables) vs pain and chat (1). Correct. |
| J3-10 validator + content | rules present (`month.ts:462-580`, `:811-835`); `ms0119-2`, `ps0119-2`, `ms0125-2` changed | Answers correct (maracas; fewest = 2; 5 cups). Sound spec: Q-5. My own position count agrees with the validator. GS 3-choice: 10/11/10. MS 3-choice: 11/10/10. PS 3-choice: 8/8/9. PS 2-choice: 4/4. No two consecutive choosing items have the answer at the same position in `ps0119` or `ms0125`. |
| J3-11 `gs0120-1` | yes (« l'éclosion ») | startOrder is neither the answer order nor its reverse; the labels give no rank. |
| J3-12 `ms0129-2` | yes (pompon) | Educator question remains, as stated. |
| Leftover `gs0107-1/2/3` | yes | Routes correct: GATE-GARDEN, HENHOUSE-HOUSE; order portail → manguier → potager; startOrder is not the answer. Rendered `MAP-ROUTE-GATE-GARDEN` and `MAP-MARK-TREE` exist in `local-art-v6`. |
| Leftover `gs0128-1` | yes | Correct (TREE-GATE). |
| Leftover `gs0128-3` | yes | Correct: rendered row viewed: fanion on the left, tortue-chien-chat-poule-poisson, so the cat is just before the hen. The other two rows: cat two places before, and cat after. Intro: Q-10. |
| Leftover `ms0118-1` | yes | Correct (3 + 2 = 5, `MANGO-5`). |

## What I verified and how

**Executed:**
- `npx tsx scripts/v2/month.ts january full` (repo root): `full: OK; 57 rows; release: none`, authored_valid 57,
  invalid 0, missing 0, new illustrations referenced 128; exit 0.
- `tools/test-runner/node_modules/.bin/vitest run --project unit tests/unit/v2-january.test.ts`: 1 file, 12/12 passed.
  Run again together with `tests/unit/v2-publish-correction.test.ts`: 2 files, 33/33 passed.
- `bash -n` on `run.sh`, `candidate.sh`, `operator.sh`, `checkpoint.sh`: all OK.
- `docker_endpoint_guard`, extracted verbatim from `run.sh`, run in isolation against: the real config (PASS); a remote
  `DOCKER_HOST` (refused); `DOCKER_HOST` set to the local socket (PASS); `DOCKER_CONTEXT=default` (PASS); an unknown
  `DOCKER_CONTEXT` (refused); in a scratch `DOCKER_CONFIG`, `desktop-linux` repointed to tcp and to `/tmp/evil.sock`
  (both refused); a fake `HOME` with a matching `DOCKER_HOST` (PASS, Q-N3); `DOCKER_CONTEXT` together with
  `DOCKER_HOST` (`context show` → `default`).
- The secret-scan Python, extracted verbatim from `candidate.sh`, on synthetic work dirs: a `/src/`+`/tree` substring
  in the work path (collects, exit 0); a leak (exit 3); an empty dir (exit 4); a repository-copy fixture key (ignored,
  correct); a nested `rbsec/src` secret (ignored, Q-N1).
- Scripts over `content/v2/january/**`: a dump of every phase-D item; answer-position counts; a check that no
  listen_and_choose label repeats a word quoted in the prompt; audio-inventory transcripts vs current lesson texts
  (845 compared, 0 mismatches).
- Viewed the rendered cards `RIBBONS-YELLOW6S1-ORANGE4S5`, `RIBBONS-YELLOW4S1-ORANGE5S4` and
  `ROW-TURTLE-DOG-CAT-HEN-FISH` in `teka_edu-evidence/v2-january-2027/local-art-v6/`.

**Read:**
- `git show 2a48957`, `publish-december.mjs` (argument parsing, `externalFile`, `loadIndex`, `writeReceipt`,
  `main`), and the `run.sh` guard, `dk`, `down_rig`, `smoke_down`, `rehearse`/`smoke` entry, traps and dispatch.
- `operator.sh`: header, `operator_finish`, `operator_stage` start, dispatch. `candidate.sh:20-105`, `:195-245`.
- `git grep` for receipt consumers and for `--context`, `-H` and `docker` calls across the kit.
- `STATUS.md`, `AI-REVIEW-3-DISPOSITION.md`, `git show --stat b5f2e96`, and the phase-D diffs for `2027-01-20/MS`,
  `2027-01-28/GS` and `2027-01-07/MS`.
- `month.ts:462-580` (position, run and label-rank rules), `art-requests-GS.json` entries for the new cards,
  `needs-sound-asset.tsv`, and `COVERAGE.tsv` row 9.

## What I did not verify

- I did not run the publish tool, the rehearsal, `candidate.sh` or any Docker rig, and I ran no integration, e2e,
  typecheck or lint.
- I did not listen to the Piper clips. The French-listening, educator, illustration/rights and a11y (G5f) gates are
  open and untouched.
- I viewed only 3 of the 120 `local-art-v6` cards, and did not check the October/November/December validators.
- I did not re-check the round-1 and round-2 dispositions beyond the J3 rows and the named leftovers.
- The mid-run context switch (Q-4) and the socket forwarder are PLAUSIBLE; neither was observed.
