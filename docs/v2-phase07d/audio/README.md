# Phase 07-D audio stream (2026-12-09)

Branch `claude/v2-p07d-audio` (from `v2-phase07c-candidate` 3fb7b21). Evidence root
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/audio/` (`<EV>`). Nothing is published, released or
deployed; V2 stays disabled. No agent listened: every « accepté » below is the owner's, bound to one file (sha256).

## Contents

| File | What |
|---|---|
| `DECISIONS-LEDGER.md`, `decisions-ledger.json` | owner 07-C export (`teka-ecoute-07c-bdbc77962ed955c3-2026-12-09T06-21-25-608Z.json`, sha256 `dd3f0020…`) imported: 10 rows (5 accepted, 5 refused), 54 pre-loaded decisions re-checked, **0 hash mismatches** (`teka_audio/ledger_d.py`) |
| `PRONUNCIATION-PIPELINE.md` | versioned lexicon + rule registry + narration markup + pure SSML; « plus » by context; sources |
| `SOURCES-AND-LICENSES-07D.md` | owner real-sound choices with licences, new candidates, manual download list + import |
| `LISTE-ENREGISTREMENTS-ET-CONSENTEMENT.md` | recording list + consent template, carried over; **no consent** |
| `DELIVERY-EVALUATION.md` | round 2 « aucune différence » ×3; provisional; no format adopted |
| `CHECKS.md` | every automated check with command, count, exit code |

## Representative set (not the library)

14 complete activities, 70 narrated screens + 5 real-sound steps (`tools/audio-prep/listening/samples-07d.json`):
PS 1202-3, 1211-1, 1214-2, 0108-1, 0108-2; MS 1202-1, 0125-2, 0112-1, 1204-3; GS 1202-1, 1202-2, 1203-3, 1230-1, 1201-2.
Build `29ccadee10ab8832`: 60 new renders, 10 screens reuse the exact file the owner already accepted (same plan
signature, so the decision stays with that hash), all 5 screens of GS 1203-3 contain labelled DSP phoneme placeholders (
« sss / ch / mmm »). One « before » lesson clip is missing from the local media roots (PS 1202-3 intro, text changed
since; the page says so).

## Review page

`<EV>/site/` (copy of `tools/audio-prep/listening/site-07d/` + `data.js` + audio, `<EV>/SITE-SHA256SUMS`, 208 files).

- `index.html`: per activity and screen, **Avant** (current lesson clip; 07-C narration when one existed) vs
  **Corrigé 07-D**, with narration markup, SSML and the phonetic plan; decide per corrected file (after one full play);
  earlier decisions (07-A/B/B.1/C) pre-loaded by sha256 and shown « Déjà décidé », not re-asked; real-sound section
  (accepted/refused shown as decided, refused folded; undecided + new candidates to decide; licence block per file;
  manual-download list); format results rounds 1–2 (provisional); export `teka-v2-listening-07d-decisions/1`; import
  of 07-D, 07-C and 07-B.1 exports (applied only to identical sha256).
- `activites.html`: each activity played in child order with pictures; « Corrigée 07-D » or « Avant »; in the corrected
  mode the owner-accepted real recording follows the voice imitation where the lesson has one.

Start (test port, audio stream): `tools/audio-prep/listening/start-listening-07d.sh 4398` (stops only the 07-C 4398
server by its pid file). **4397 is the coordinator's**: `tools/audio-prep/listening/start-listening-07d-4397-COORDINATOR.sh`
is prepared and was **not run**; rollback = kill its pid, then `<EV07C>/start-listening.sh`.

## Not done / not verified

- No listening by any agent: pronunciation, naturalness, pauses and the real sounds are unverified until the owner listens.
- Rules marked variation (`PLUS-LOCUTION-VAR`) or owner decision are choices, not facts; educator and French-listening gates
  open.
- Real sounds: rights gate G4 open (licences recorded, not cleared); coq-c2 is CC BY-SA 4.0 (attribution + share-alike).
  Goat, dog (bark), snake and bird still have no accepted recording; BigSoundBank pages need a manual browser download.
- Phonemes [s:] [ʃ:] [m:] remain synthetic placeholders; no consenting voice exists.
- No format adopted; no real-device tests (iPhone/iPad, Android).
- Library not regenerated; app code not changed (no typecheck/lint/e2e needed or run).
