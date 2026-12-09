# Phase 07-D.1: player and compatibility stream

Branch `claude/v2-p07d1-player`, from `v2-phase07d-candidate` (9751441). Owner order 07-D.1 §2, §3, §7.4, §7.5.

Everything here is local. Nothing was deployed. Nothing ran against production.
Self-review only: a fresh-context review is still required (migration, release and verdict change). Human gates
remain open and none was closed here: French listening, supervised child or device tests, owner acceptance.

## A. TD-32: rollback-compatible storage

See [ROLLBACK.md](ROLLBACK.md): design, migration 0031, the enforced preflight, the supported rollback target, the
real-record demonstration and the DB-tool pins.

## B. Audio-dependent assessment policy (§3)

### Rule

`src/components/v2/pilot/assessment.ts`. The rule is deterministic: it reads the activity's own data (kind and
objective id), never the device.

| Class | Rule | Behaviour |
| --- | --- | --- |
| adult_guided | `kind = guided_practice` | Never judged. Never claims mastery. Unchanged. |
| audio_dependent | Objective family (first two segments of the objective id) is `LAN.*` (vocabulary, syntax, story, discourse, phonology, letters, articulation) or `ART.SND` (sounds, music). An unparseable objective id also falls here (fail-safe). | The answers open only once the instruction clip has played TO ITS END in this session. This is the audio controller's `ended` marker: a stop, pause, error or mute never counts. |
| visual | Every other judged activity (numbers, shapes, patterns, time, space, living world, visual arts) | Never locked by sound. If the instruction clip is missing or fails, the adult gets the written instruction and the answer is still judged. A chosen mute changes nothing. |

The curated override list `PILOT_ASSESSMENT_OVERRIDES` (exact objective ids) is empty: the family rule covers all
current content.

**Why the family and not the kind.** A listen-and-choose on shapes can be read aloud by the adult without loss. A
listening objective cannot: the spoken model is what is assessed, and the written instruction may give the answer
away (« Touche la lettre E »).

**Prompts that contain « Écoute » but are not LAN.** Examples: MAT.PAT rhythm sequences, « Écoute : huit ». These
stay visual, because the adult can say them.

### Audio-dependent activity, while its answers are closed

| Situation | What the player shows |
| --- | --- |
| Instruction loading or playing | Answers wait (aria-disabled). No panel. |
| Not heard (reload, refused autoplay, another clip played) | « Écouter la consigne ». |
| Clip missing, or final playback failure after the automatic retries | The 07-D panel: written instruction for the adult, « Réessayer le son », « Passer sans évaluer ». |
| VOLUNTARY MUTE | The same adult fallback: written instruction, « Remettre le son », « Passer sans évaluer ». Nothing is judged while muted. |

**Unchanged from 07-D.** Automatic retry (TD-29), manual retry and the adult written fallback.

**Server.** `transitions.ts` accepts `skip` only for audio-dependent activities. Visual and guided skips get 409.

**Limit (fresh review MINOR-1).** The server cannot observe the device. It accepts an answer on an audio-dependent
activity whether or not the instruction was heard, and a modified client could skip an audio-dependent activity at
any moment, including after a wrong answer. Neither forges a correct result: a skipped activity never counts as
completed, and a lesson where everything was skipped is never « terminé ». The "heard" gate is a client-side
safeguard for honest use, not a security control.

**All skipped.** If every judged activity was skipped, the lesson is unfinished: never « terminé », offered again.
This behaviour is from 07-D and is kept.

### Per-kind table over the repository's lesson content

`content/v2/**`: 942 unique (lesson title, activity key) pairs, classified by the shipped function. The same scan is
in `tests/unit/v2-p07d1-assessment.test.ts`.

| Kind | adult_guided | audio_dependent | visual |
| --- | ---: | ---: | ---: |
| build_collection | 0 | 0 | 57 |
| compare_quantities | 0 | 0 | 39 |
| guided_practice | 126 | 0 | 0 |
| listen_and_choose | 0 | 280 | 247 |
| match_equal_sets | 0 | 0 | 24 |
| order_sequence | 0 | 14 | 50 |
| sort_by_group | 0 | 54 | 51 |

**Pedagogical review.** The classification is a technical rule. Educator review of the per-family choice is still
pending (human gate).

### Separate counts everywhere

When a completed run has activities that were not assessed, the assessed count and the not-assessed count are
reported separately:

| Where | Text |
| --- | --- |
| Player end screen | « Activités évaluées : N. Activités non évaluées (son non entendu) : M. » If N is 0: « Aucune activité n’a pu être évaluée : ce jeu reste à refaire. » |
| Day plan and history « Classes précédentes » | « Terminée : N évaluée(s), M non évaluée(s) » |
| Calendar, progression and library | « (N évaluée(s), M non évaluée(s)) » |

**Server side.** `library.ts` computes `assessed` from the same counted run as `notAssessed`: the fewest
not-assessed, then the most assessed. The wire field is `assessed` (`pilot-transport.ts`).

## C. TD-37: the 07-B.1 « corrected lesson » e2e test

**Before.** The test needed corrections published in the owner-preview database (2027-01-07 and 2027-01-20, MS)
AND an unfinished run on their v1 in the clone. That precondition never held, so the test skipped on every day.

**Now: reseeded, not retired.** It runs on any offered day. On the disposable clone, the PS child is IN the player,
in practice, when a closed correction is published (`publishCorrection`, the same SQL as the 07-D spec and the
integration fixture).

| Old assertion | Reseeded test | 07-D family-resume-corrected spec |
| --- | --- | --- |
| Answer on the superseded version refused (409) | yes (`correctedRunPath`) | no (garden-level only) |
| Friendly child message « Oka a préparé une nouvelle version… » | yes | no |
| No adult error wording (« Rechargez la page ») | yes | no |
| « Retour au jardin » goes back to the garden | yes | no |
| The corrected version is played, with a different edition id | yes (`playTodayFromGarden`) | yes (closed policy, « Jouer » starts v+1) |
| Closed policy: no « Reprendre » of the superseded run; old run ended as-is | no | yes |
| resume_allowed policy | no | yes |

The two specs are complementary. The reseeded test covers the in-player refusal path, which the 07-D spec does not
cover. Retiring the old test would have dropped that path. Coverage therefore increased (from always skipped to
running).

## Tests and evidence

Node: `/Users/Apple/.nvm/versions/node/v24.23.0/bin`.
Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/player/`.

| Check | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit -p .` | exit 0 (`unit/tsc.exit`) |
| Lint | `npx eslint src tests scripts --max-warnings=0` | exit 0 (`unit/eslint.exit`) |
| Unit | `npx vitest run tests/unit` | exit 0, 90 files, 1827 tests passed (`unit/unit-final.log`) |
| Integration, full | `docs/v2-phase07b1/qa/tools/run-integration.sh <out>` | exit 0: 960 passed, 28 skipped (21 lab-only production-purpose, 7 v2-media-history), 0 failed (`integration/full`) |
| Integration, family after the review edits | `run-integration.sh <out> tests/integration/v2-pilot-family.test.ts` | exit 0, 33 passed (`integration/run3`) |
| e2e, Chromium, one day (2026-11-10), build 8f6ff4d | `docs/v2-phase07d1/player/tools/run-e2e-0031.sh <build> 2026-11-10 <out> chromium` (shared lock, ports 4601/4641; 0031 applied to the fresh clone) | exit 0: 23 passed, 0 skipped. This includes the reseeded TD-37 test and the 3 new 07-D.1 sound cases (`e2e/2026-11-10-chromium`) |
| App rollback, real records | `rollback/rollback-demo.sh` | receipt `demo exit=0`. See ROLLBACK.md §6 |
| Screenshots | `docs/v2-phase07d1/player/tools/shots.cjs` | Before = 07-D 243202a, after = 07-D.1 8f6ff4d, 1280 px and 390 px (`screens/`): fallback, muted, end screen, end-screen parent panel, day plan |

**Fail before / pass after.**

| Defect | Before | After |
| --- | --- | --- |
| TD-32 | 07-C answered 500 for the lessons holding 07-D runs (demo A3) | 07-C answers 200 for runs written by 07-D.1 (A7, B5). The rollback is refused by the preflight while 07-D rows exist. |
| Voluntary mute | 07-D left the answers of an audio-dependent activity open while muted (`screens/shots.log`: `answersLocked=0`) | Answers locked (`answersLocked=1`) |
| TD-37 | The test skipped on every day | It passes |

**Not verified.**
- WebKit and Firefox.
- Other days and the 318-day run.
- Real devices.
- Listening quality.
- Educator review of the classification.
- 07-D production DB tools run on a 0031 database (analysis only).
- The 0031 down-script success path after the LOCK change.
