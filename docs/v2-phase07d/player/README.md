# Phase 07-D, player stream: sound recovery, not-assessed rule, adult instruction

Branch `claude/v2-p07d-player` (from tag `v2-phase07c-candidate`, 3fb7b21). V2 stays disabled in production; nothing
here has been deployed. Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/player/`.

## Design

### A. Sound that stalls or does not load (`src/components/v2/pilot/audio.ts`)

- One audio channel for the player, framework-free, with a token per play and an attempt number per load, so a late
  event from an earlier clip or an earlier load never changes the current state.
- Recovery (`PILOT_AUDIO_RECOVERY`): no progress for 6 s while playing (watchdog), or no start within 15 s, or a media
  `error` / `abort` triggers a reload of the same URL (`src` reassigned and `load()`), resumed at the last position.
  At most 2 reloads (after 500 ms, then 2000 ms), then the final state `error`.
- No cache-busting: media URLs are `/api/v2/pilot/media/<sha>?child=<id>`, served `no-store`; any extra query
  parameter is a 404 by design.
- Replaying the same clip after the final `error` (or while the element still holds a `MediaError`) reloads the source
  instead of only resetting `currentTime` (review MINOR-3).
- A refused autoplay is `blocked` at once (no reload): the child taps to play.

### B. Never judge an answer whose instruction was not heard (not-assessed rule)

- In practice, for a judged kind (every kind except `guided_practice`), the answers are locked while the activity's
  instruction (prompt) clip is missing or has ended in `error`. Nothing is sent to the server.
- The adult sees « Réessayer le son » and « Passer sans évaluer ». The latter sends the transition
  `{ type: "skip", activityKey, reason: "audio_unavailable" }`: the activity is passed WITHOUT a result (never
  « correct » / « retry »); the server re-checks the stage and kind (same pure `applyPilotTransition`).
- Storage, no migration: `lesson_attempt.progress` (`teka-v2-pilot-progress/1`) gains `notAssessed: string[]` (keys in
  order); the run snapshot carries the same list (`snapshot.notAssessed`, review MINOR-2), so the « non évaluée » marks
  of the completion screen survive a reload or a resume. The summary (`teka-v2-pilot-summary/1`) stores
  `activitiesCompleted` without the skipped activities, plus `activitiesNotAssessed` and `activitiesAssessed` (judged
  activities actually answered) when anything was skipped.
- Parent views (review MAJOR-1, owner decision 3 below): `COUNTED_DONE` in `src/server/v2/pilot/library.ts`. A
  completed run with skipped activities and none assessed is not « terminé » anywhere (library, calendar, progress,
  history of earlier classes): the lesson stays « commencé » and is offered again. A lesson with at least one assessed
  activity counts as before and shows « dont N non évaluée(s) » where a completed lesson is listed.

### C. Written instruction for the accompanying adult

When the sound cannot play, the screen shows « Pour l’adulte qui accompagne » with the instruction's transcript to read
aloud, then the two buttons above.

### E. Resuming on a corrected or closed edition

`tests/e2e-pilot/family-resume-corrected.spec.ts` publishes a correction in the disposable QA clone
(`tests/e2e-pilot/support/clone-db.ts`, guarded: loopback, `teka_test_p07b1_qa`, fictional fixtures only) and checks
the `closed` and `resume_allowed` policies in the browser.

## Owner decisions (defaults chosen by the agent; the owner may change them)

1. **Mute does not trigger the rule.** A muted player is the adult's choice: answers stay open and are judged; the
   panel offers « Remettre le son ». Only a sound that could not play locks the answers.
2. **An answer tapped while the instruction is still loading is judged.** The lock applies once the clip has failed
   (final `error`) or is missing, not during a normal load, so a child who already knows the game is not slowed down.
3. **All-skipped policy (review MAJOR-1, safe default).** A run where every judged activity was skipped is stored
   `completed` (the child reached the end) but never counts as « terminé » for the parent and is offered again; a run
   with at least one assessed activity counts, with « dont N non évaluée(s) ».

## Kept as designed (review NOTE-5)

The reviewer's NOTE-5 is kept as designed, at the coordinator's request; no code change was made for it.

## Rollback: forward-only once a skip has been recorded (review MINOR-4)

The 07-C code parses every stored run strictly (`storedProgress` and `storedSnapshot` are `z.strictObject`, and its
transition enum has no `skip`). A run holding `progress.notAssessed` or `snapshot.transition = 'skip'` therefore makes
07-C answer 500 when it reads that run (open, resume, plan and history of that child's lesson). Finished runs are
immutable (0025 `teka_v2_pilot_attempt_finished`), so they cannot be rewritten for the old code.

- Before an app rollback to 07-C, count the affected runs (read-only):

  ```sql
  select a.state, count(*) as runs, count(distinct a.child_id) as children
    from teka_v2_pilot.lesson_attempt a
   where a.progress ? 'notAssessed' or a.progress->'snapshot'->>'transition' = 'skip'
   group by a.state;
  ```

- 0 rows: the rollback is safe for this feature.
- Rows `in_progress`: let them finish (or end them as-is through a `closed` correction of the edition) before the
  rollback, so no new skip is written meanwhile. Note that ending does NOT make a run readable by 07-C: its stored
  progress keeps the same fields, and 07-C reads finished runs too (history).
- Any rows left: roll forward (fix in 07-D) instead of rolling back, or accept that the listed lessons fail for those
  children under 07-C. No code is added to the old version.

The new code reads 07-C rows unchanged (both fields are optional).
