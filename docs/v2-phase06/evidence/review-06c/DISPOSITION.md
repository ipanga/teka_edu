# Review 06-C: disposition (2026-12-07, November phase F)

Answers `REVIEW-06C-NOV-DE.md` (0 BLOCKER, 1 MAJOR, 6 MINOR, 6 NOTE). Work by the author session (Claude Code) on
branch `claude/v2-nov-06c-fixes` (worktree `/Users/Apple/.codex/worktrees/teka-v2-novfix/teka_edu`, from
`claude/v2-phase06-candidate` afe18ef), local commits only. **Self-applied: no fresh-context reviewer has checked these
fixes yet.** No human gate is closed (educator, French listening, illustration and rights review, child/device tests,
owner acceptance). Nothing was pushed, published, deployed or migrated; the owner preview database
`teka_test_p06b_final` was not touched (its corrected November editions still pin the v3 bytes under `@1`).

Commits: **77f254f** content + media versions (phase F), **8d18638** publish tool + tests + playbook, **1e4f2d6** stale
doc rows, and the commit that adds this file (STATUS phase F, SHA256SUMS).

| ID | Sev. | Status | What was done / why | Commit |
|---|---|---|---|---|
| N-1 | MAJOR | **Fixed** | `--correct` now publishes the supersession with resume policy **`closed` by default**. `resume_allowed` needs `--resume-policy resume_allowed` **and** `--old-defects none\|<date>/<G>,…`, and is refused (whole run, before any write) when a corrected row is declared defective, when any digest the superseded edition pins is not in `--manifest`, or when one of its `mediaId@version` now maps to other bytes there. The receipt records the request and each row's policy. API value names read in `src/server/v2/pilot/editorial.ts` (`resume_allowed` / `closed`). | 8d18638 |
| N-2 | MINOR | **Fixed** | Decision logic extracted to `scripts/v2/publish-correction.ts`, imported by the tool. `tests/unit/v2-publish-correction.test.ts` (13 tests, in-memory API with the server's rules): correct v1→v2 (v1 superseded, closed), rerun no-op, lost draft reused, different newer draft refused, pointer moved refused, 0 or 2 visible refused, other lesson on route / key on another date / other grade / other origin / other calendar refused with 0 writes, mixed batch, all resume refusals, resume accepted and recorded, O-3 refusal. `tests/integration/v2-publish-correction.test.ts` (5 tests, real route handler, disposable DB): v1 first-published, a run inserted on v1, resume_allowed refused when the old media are not served / row flagged, wrong grade/date/key/calendar refused with nothing written, correction to v2 closed (event `superseded`/`closed`, v2 visible, the v1 attempt row unchanged and refused to progress by `attempt_guard`), rerun no-op. | 8d18638 |
| N-3 | MINOR | **Fixed** | Both: in `--correct` mode a row with no edition on its route and key is a first publication (`to_create`, v1, no supersession), so one batch can mix first publication and correction (unit + integration tested). `MONTHLY-PLAYBOOK.md` § Corrections: once a batch has a corrected lesson, every later run of it (verify included) uses `--correct`. | 8d18638 |
| N-4 | MINOR | **Fixed** | 16 clips moved to `@2` (the 14 named plus the 2 new gs1113-1 PROMPT/POS clips) via `docs/v2-november/media/media-versions.json`, read by `fill-media.py` (absent file = `@1`, October/December unchanged). New root **`media-root-v4`**: 1324 assets (384 illustrations, 940 audio), 1241 files, missing 0; v1–v3 untouched. Mechanical enforcement: `build-october-media.py --prior-root` refuses any `mediaId@version` whose bytes differ from an earlier root (checked on v3 against v1/v2: 15 conflicts reported; v4 against v1–v3: 0); the publish tool refuses a correction re-binding an old `mediaId@version` (O-3). | 77f254f, 8d18638 |
| N-5 | MINOR | **Fixed** (educator to confirm) | gs1113-1 now uses WASH-CLOUDS / WASH-HANG / WASH-FOLD and asks for « étendre »; the intro lists no verb, so « décrocher » is no longer taught before gs1126-1, and the card set differs from gs1126-1's (2 of 3 shared, other answer). Title « Des verbes précis : étendre, débarrasser »; summary and COVERAGE updated. | 77f254f |
| N-6 | MINOR | **Fixed** (educator to confirm) | The indoor FOLD card is now a distractor, not the answer. Remaining cue: HANG is the only sunny scene (CLOUDS grey sky, FOLD indoors); the answer still needs the verb (CLOUDS also shows the line with laundry). Recorded for the educator. | 77f254f |
| N-7 | MINOR | **Fixed** | ms1106-3 distractors: the ms1106-2 **answer** row (dog 3rd) and a new local card `MED2-NOV-ART-ROW-CAT-HEN-GOAT-TURTLE-DOG-BIRD` (dog 5th, `make-local-art.py`, local-art-v7; every other card byte-identical to v6). No ms1106-3 card was shown as wrong in ms1106-2. Card viewed next to the other two: same style and sizes. No AI art. | 77f254f |
| N-8 | NOTE | **Partly** | `review.contentReviewed` must stay `true`: the API schema requires the literal (`pilotPublicationBody`); changing the server contract is out of scope. The owner words stored with every tool publication now say « Contrôles automatiques seulement : aucune relecture humaine du contenu, médias non approuvés par un humain. Pas pour la production. »; the playbook documents what the flag means for this tool. Earlier publications in fixture DBs keep their old wording. | 8d18638 |
| N-9 | NOTE | **Not fixed** | Optional and needs a server-side echo (`--expect-db-name`) or a non-batch fingerprint; out of this scope. The tool still relies on the localhost origin, the server's fixture mode and the SQL guard; cross-month non-interference stays a manual DB check. | — |
| N-10 | NOTE | **Not fixed** (educator) | Replaying the story in ps1126-2's intro would name « la chèvre a soif » in the activity that asks « Qui avait soif ? » (answer in the intro, forbidden by the guide). Options for the educator: replay the story as a separate guided step, or accept pure recall. | — |
| N-11 | NOTE | **Fixed** | `audio-sound-sensitive.tsv`: ps1126-2 help **and** retry rows removed (no onomatopoeia; 103 texts). COVERAGE GS 11-13 media column now names the laundry scenes. | 1e4f2d6, 77f254f |
| N-12 | NOTE | **Fixed** | `AI-REVIEW-3-DISPOSITION.md` phase E gives the media-root digest `395a4708…` (560388 bytes) and labels `02d93e29…` as the raw WAV of the intermediate 14.8 s attempt (measured). | 1e4f2d6 |
| N-13 | NOTE | **Fixed** | gs1125-1 intro starts « Écoute l’histoire. » (re-synthesized `@2`, 14.28 s). Playbook wording now « aim under 15 s, hard ceiling 17 s »; the two kept clips (16.6 s, 15.4 s) are unchanged. | 77f254f, 8d18638 |

## Changed lessons and media

- Lessons with changed text or pictures: **gs1113** (`2026-11-13/GS`, activity gs1113-1), **ms1106** (`2026-11-06/MS`,
  ms1106-3 cards), **gs1125** (`2026-11-25/GS`, gs1125-1 intro).
- Lessons whose only change is audio refs `@1 → @2` (bytes already changed in phases D/E): ms1105, ms1106 (ms1106-2),
  gs1111, ps1126, ms1127.
- Re-synthesized (same pinned Piper voice and settings, offline container, `audio-ws/receipt.txt` synth-5 exit=0, 6
  new clips): `MED2-NOV-V-GS-1113-1-{INTRO,PROMPT,HELP,POS,RETRY}@2`, `MED2-NOV-V-GS-1125-1-INTRO@2`.
- Version bump only (bytes = media-root-v3): `MED2-NOV-V-GS-1111-3-{INTRO,PROMPT,RETRY}@2`,
  `MED2-NOV-V-MS-1105-2-INTRO@2`, `MED2-NOV-V-MS-1106-2-{PROMPT,HELP,POS,RETRY}@2`, `MED2-NOV-V-MS-1127-2-INTRO@2`,
  `MED2-NOV-V-PS-1126-2-HELP@2`.
- New picture: `MED2-NOV-ART-ROW-CAT-HEN-GOAT-TURTLE-DOG-BIRD@1` (local card).

## Checks

Evidence `teka_edu-evidence/v2-november-2026/checks-f/` (receipt.txt): `month.ts` november / october / december full,
unit, typecheck, lint, and integration (`v2-publish-correction` + `v2-pilot-editorial`, disposable DBs created and
dropped by the helper on 127.0.0.1:45530). Results are in `docs/v2-november/STATUS.md` phase F.
