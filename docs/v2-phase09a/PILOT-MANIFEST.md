# Phase 09-A: pilot candidate manifest (DRAFT)

Status: draft by the audio stream (Claude Code, self-review only, not an independent review). No agent listened to audio.
Nothing is published, activated or deployed. V2 stays disabled.

- Manifest: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio/pilot-manifest.json` (schema `teka-v2-p09a-pilot-manifest/1`;
  sha256 in `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio/pilot-manifest.SHA256SUMS`).
- Builder: `tools/audio-qa/scripts/pilot_manifest_09a.py`; tests `tools/audio-qa/tests/test_pilot_manifest_09a.py`.
- Window: 2026-09-01 to 2026-09-11 (9 school days), PS / MS / GS: 27 lessons.

## Rules applied

- A file counts as accepted (`heard_accepted`) only with a **played** owner accept (08.3 page: plays + passagePlays > 0;
  09-A page: coverage >= 0.95 or listened to end) and no later refuse / regenerate / uncertain / correct decision.
- An accept recorded without playback is `unplayed_decision`: still to listen, never counted, never discarded.
- Acceptance never transfers to other bytes: every row is keyed by sha256.
- Intended version per slot: GS 2026-09-03 = edition 3 (`gs_0903_edition_3`); otherwise the r5 corrected candidate
  when one exists, else the current release. The 07-D.1 content-defect edition is listed as `alternative` only.

## MEASURED totals

| Item | Value |
|---|---:|
| Lessons | 27 (9 per grade) |
| Distinct audio files (all TTS voice; 0 non-voice) | 373 |
| heard_accepted (played) | 22 |
| blocked | 0 |
| unplayed_decision | 256 |
| pending_listening | 95 |
| Remaining to listen | 351 |
| Remaining audio | 1,632.7 s |
| Lessons ready | 0 |

PROJECTED listening time for the 351: 4.97 h at 51 s / decision (measured owner pace), 2.83 h at 29 s; audio-only floor
0.45 h (one pass), 0.65 h (1.44 plays / file).

## Difference from the 27 / 373 / 351 baseline

Same totals as the 08.3 figures, but with different files behind them: the 4 COMPARE @1 originals of GS 2026-09-03
(blocked, « à regénérer ») are replaced by edition 3 files. COMPARE-1-POS@3 and COMPARE-2-RETRY@2 are heard_accepted;
COMPARE-3-INTRO@2 (`01c46a75…`) and COMPARE-3-POS@2 (`91d4a85a…`) are pending_listening. 10 superseded refs are excluded.

## 07-D.1 content-defect lessons in the window

8 slots carry a documented content defect with an unapproved corrected edition (09-03 PS/MS, 09-07 MS, 09-08 PS/GS,
09-09 MS, 09-10 MS/GS): status `content_defect_decision_pending`. If those editions are chosen, they add 11 never-heard
clips (101.3 s; 0.16 h at 51 s). 09-08 GS and 09-10 GS would need an edition combining r5 audio and the 07-D.1 text fix.

## Missing-asset lessons

None of the 16 missing-asset lessons falls in the window (see `MISSING-SOUNDS-PILOT.md`).

## Per slot

| Slot | Lesson | Intended source | Ed. | Content sha256 | Files | heard | unplayed | pending | blocked | Lesson blockers |
|---|---|---|---:|---|---:|---:|---:|---:|---:|---|
| 2026-09-01-GS | LSN2-GS-9002 | r5_corrected_candidate | 2 | `e48679673b99…` | 15 | 2 | 11 | 2 | 0 | — |
| 2026-09-01-MS | LSN2-MS-9002 | current_release | 1 | `a245db2ac8c2…` | 15 | 0 | 10 | 5 | 0 | — |
| 2026-09-01-PS | LSN2-PS-9002 | current_release | 1 | `64098b785311…` | 15 | 1 | 11 | 3 | 0 | — |
| 2026-09-02-GS | LSN2-GS-9003 | current_release | 1 | `980c1bf20a1e…` | 15 | 1 | 12 | 2 | 0 | — |
| 2026-09-02-MS | LSN2-MS-9003 | current_release | 1 | `3cda252b0fd1…` | 15 | 0 | 12 | 3 | 0 | — |
| 2026-09-02-PS | LSN2-PS-9003 | current_release | 1 | `bedc62a7bd50…` | 10 | 0 | 8 | 2 | 0 | — |
| 2026-09-03-GS | les-coquillages-d-oka | gs_0903_edition_3 | 3 | `ebee6af360b8…` | 15 | 12 | 1 | 2 | 0 | — |
| 2026-09-03-MS | le-panier-d-oka | current_release | 2 | `304077b465c4…` | 15 | 0 | 12 | 3 | 0 | content_defect_decision_pending |
| 2026-09-03-PS | les-mots-du-jardin | current_release | 2 | `495961201987…` | 15 | 0 | 10 | 5 | 0 | content_defect_decision_pending |
| 2026-09-04-GS | LSN2-GS-9004 | current_release | 1 | `0775da016e64…` | 15 | 2 | 10 | 3 | 0 | — |
| 2026-09-04-MS | LSN2-MS-9004 | current_release | 1 | `9bde1504dfd0…` | 10 | 0 | 8 | 2 | 0 | — |
| 2026-09-04-PS | LSN2-PS-9004 | current_release | 1 | `56ef61057751…` | 10 | 0 | 8 | 2 | 0 | — |
| 2026-09-07-GS | LSN2-GS-9005 | current_release | 1 | `2a399607ee0d…` | 10 | 0 | 3 | 7 | 0 | — |
| 2026-09-07-MS | LSN2-MS-9005 | current_release | 1 | `3e786fae456a…` | 15 | 0 | 9 | 6 | 0 | content_defect_decision_pending |
| 2026-09-07-PS | LSN2-PS-9005 | current_release | 1 | `c1b64e6d9228…` | 10 | 1 | 4 | 5 | 0 | — |
| 2026-09-08-GS | LSN2-GS-9012 | r5_corrected_candidate | 2 | `eaa842c945f9…` | 15 | 2 | 6 | 7 | 0 | content_defect_decision_pending |
| 2026-09-08-MS | LSN2-MS-9012 | r5_corrected_candidate | 2 | `52863ef6676d…` | 15 | 0 | 12 | 3 | 0 | — |
| 2026-09-08-PS | LSN2-PS-9012 | current_release | 1 | `c8d25f8671fd…` | 15 | 0 | 13 | 2 | 0 | content_defect_decision_pending |
| 2026-09-09-GS | LSN2-GS-9013 | current_release | 1 | `5026e11c4c7d…` | 15 | 0 | 14 | 1 | 0 | — |
| 2026-09-09-MS | LSN2-MS-9013 | current_release | 1 | `3cdbb9f79920…` | 15 | 0 | 12 | 3 | 0 | content_defect_decision_pending |
| 2026-09-09-PS | LSN2-PS-9013 | current_release | 1 | `9c0e274290c2…` | 15 | 0 | 10 | 5 | 0 | — |
| 2026-09-10-GS | LSN2-GS-9014 | r5_corrected_candidate | 2 | `3e188e5e3445…` | 15 | 1 | 10 | 4 | 0 | content_defect_decision_pending |
| 2026-09-10-MS | LSN2-MS-9014 | current_release | 1 | `3c055f35c143…` | 15 | 0 | 10 | 5 | 0 | content_defect_decision_pending |
| 2026-09-10-PS | LSN2-PS-9014 | current_release | 1 | `46fcea8f3be3…` | 15 | 0 | 12 | 3 | 0 | — |
| 2026-09-11-GS | LSN2-GS-9015 | current_release | 1 | `26b34be9d15f…` | 10 | 0 | 6 | 4 | 0 | — |
| 2026-09-11-MS | LSN2-MS-9015 | r5_corrected_candidate | 2 | `d04cbacde614…` | 15 | 0 | 14 | 1 | 0 | — |
| 2026-09-11-PS | LSN2-PS-9015 | r5_corrected_candidate | 2 | `8ecd24c33c8e…` | 15 | 1 | 9 | 5 | 0 | — |

Every slot also carries `global_human_gates_open` (educator, French listening, rights, supervised child tests, owner
acceptance): none is closed by an agent.
