# Phase 09-A.1: pilot schedule edge cases (pilot clock, migration 0032)

Status: APP stream, Claude Code, 2026-12-11. Self-review only (not independent). Local disposable databases only.
Owner directive ORDER-09A1 §10. Code: `/Users/Apple/.codex/worktrees/teka-v2-p09a-app/teka_edu/src/server/v2/release/programme.ts`,
`src/server/v2/release/clock.ts`, `src/server/v2/pilot/family.ts`, `src/server/v2/pilot/library.ts`. **No code change was needed.**

## Rule (unchanged)

- Pilot day N = number of Monday–Friday dates from the household's start through today (household time zone), at least 1.
  Start = the later of the programme's `starts_on` and the household's invitation date. Before the start: closed.
- Lesson date = the N-th eligible date of the child's calendar in the window 2026-09-01 … 2026-09-11 (9 school days on the
  real Monday–Friday calendar), clamped to the last one.
- Only the lesson of the pilot day is recorded (« open » is accepted for the day's plan only). Earlier window days are in
  the library as optional revision (playable, never recorded, never counted).
- The pilot day is per household, not per child.

## Cases

| Case | Behaviour | Proof |
|---|---|---|
| (a) household enrolled late (after `starts_on`) | Starts at day 1 on its own invitation date, then runs its own 9 school days (e.g. invited Wed 16 Dec → day 9 on Mon 28 Dec). Before its invitation date: closed. | unit `pilot schedule edge cases (09-A.1)` › late household; integration `v2-audio-correction` B(a); existing `v2-pilot-programme` « a household invited after the programme start begins at day 1 » |
| (b) weekends / non-school days | Saturday and Sunday keep Friday's day (a weekend start = day 1 until Monday's day 1). **Public holidays falling Monday–Friday are NOT skipped**: the day advances (e.g. Fri 25 Dec 2026 counts). The missed lesson stays available in the library as revision (not recorded). | unit › weekends/holidays; existing integration n4 (fixed clock Saturday→Tuesday) |
| (c) after day 9 | Calm, no error: the child view stays on the last lesson (11 Sept), marked done (« Bravo … ! Tes jeux du jour sont finis. », « Rejouer »); the parent sees « Programme pilote, jour 9 sur 9 : leçon du vendredi 11 septembre »; library and progress list all completed days; media served; reopening answers the existing finished run (no new record). Same days, weeks or months later. | integration B(c) (walks all window days, then +1 and +10 weekdays); unit › real window 9 days |
| (d) child added mid-pilot | The new child follows the household's current pilot day (not day 1): its plan is that day's lesson with its own empty record; the earlier window days are listed in its library as new, playable as revision, not recordable; the sibling's records are untouched. | integration B(d) |

## Notes for the owner (no change made)

1. (c) is honest but not explicit: after the window the parent still reads « jour 9 sur 9 » with no « programme terminé »
   wording. A one-line copy change would need the clamped/finished state on the wire (small change; owner choice).
2. (b) holidays: if the owner wants holidays skipped, the programme row cannot express it today (the clock only knows
   weekends); the operator can instead re-record `starts_on` ([AUTH-PROGRAMME]) to shift every household by the gap.
3. (d) a child added on day N only records days N…9 (earlier days are revision). To give that child all 9 recorded days the
   household would need its own start, which the model does not have (one start per household).

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/app/int-r4/` (integration, 40/40),
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/app/unit-r1.log` (unit, 39/39).
