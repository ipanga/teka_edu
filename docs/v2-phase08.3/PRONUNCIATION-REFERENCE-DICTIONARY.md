# Phase 08.3: pronunciation reference dictionary (character names)

Status: **all entries `pending_owner`. The dictionary is not used by synthesis.** No agent has listened to any
reference render. Approval belongs to the owner only.

## What it is

- Config: `/Users/Apple/.codex/worktrees/teka-v2-p083-speech/teka_edu/tools/audio-prep/config/name-references.json`
  - schema `teka-v2-name-references/1`, version `teka-names/2026.12.10-p083.1`
- Loader and gate: `/Users/Apple/.codex/worktrees/teka-v2-p083-speech/teka_edu/tools/audio-prep/teka_audio/namerefs.py`
- Synthesis rule: `NAME-REF` in `/Users/Apple/.codex/worktrees/teka-v2-p083-speech/teka_edu/tools/audio-prep/teka_audio/rules.py`
  - registered in `pronunciation-rules.json`, version `teka-rules/2026.12.10-p083.1`
  - placed before `LEX-WORD`
- Builder (inventory + reference renders + listening page data):
  `/Users/Apple/.codex/worktrees/teka-v2-p083-speech/teka_edu/tools/audio-prep/teka_audio/names_p083.py`
- Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/speech/names/`
  - `names-inventory.json`, `names-page.json`, `name-references.draft.json`
  - `audio/<sha256>.wav`
  - `SHA256SUMS`, `build.log`, `exit.txt` (exit=0)
  - The superseded first run, `names-run1-superseded/`, did not count elided forms (« d’Oka », « qu’Oka »). Its
    reference render bytes are identical to the second run's.

## Entries (measured over the 4,726 Phase 08 batch texts)

| Name | Requested phonemes | Occurrences | Items | Notes |
|---|---|---|---|---|
| Oka | okˈa | 435 | 398 | Includes 61 « d’Oka » and 6 « qu’Oka ». Every occurrence is requested as okˈa today. |
| Sara | saʁˈa | 109 | 102 | |
| Nino | ninˈo | 64 | 54 | |
| Malia | maljˈa | 58 | 52 | A glide [lj], not [li.a]. The owner should check this. |
| Moïse | mɔˈiz | 6 | 5 | One occurrence is requested as mɔˈizː (lengthened before a pause). |
| Lisa | lizˈa | 1 | 1 | |

Each entry records:

- the IPA form and the requested phonemes;
- the siwis piper ids;
- corpus counts by grade, month, role and position;
- examples with their sha256;
- one reference render: carrier « Voici {nom}. {nom} joue au jardin. », siwis-07b-poc, a test render only.

## Gate (enforced in code, tested)

An entry is used by synthesis only when:

- `status == "approved"`, and
- its `approval` record carries:
  - `decision: accepter`;
  - `sha256` equal to the entry's `referenceRender.sha256`;
  - a non-empty owner `exportSha256` and `import` id;
  - `role: owner`.

Anything else fails closed: `NameRefError` is raised at import time, so no synthesis can run on a hand-edited
approval.

Entries with `pending_owner` or `refused` status are ignored, so `NAME-REF` is inactive today. This is why the
request diff `p082.3` → `p083.1` over the 4,726 texts shows **0 changed requests**
(`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/speech/request-diff/summary-p082d-vs-p083a.json`).

Approval is imported only by `namerefs.apply_owner_decisions(cfg, decisions, import_id, export_sha, listener, role)`
from an owner export (owner role only).

Approval never skips contextual rules, acoustic QA or listening routing. A name entry only fixes the requested
phonemes of the name word.

Tests are in `/Users/Apple/.codex/worktrees/teka-v2-p083-speech/teka_edu/tools/audio-prep/tests/test_p083.py`
(class `NameReferenceGate`). They check that:

- a pending entry is never used;
- the shipped config is all pending and `NAME_REFS` is empty;
- an approval on other bytes fails;
- a hand edit without an owner export fails;
- only the owner role can approve;
- the input config is never mutated.

## What approval changes (task 7, measured)

Source: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/speech/names433/names433.json`.
The strata were rebuilt from the current Phase 08 evidence.

- S5 (proper name only) measures **438** items. The published figure (MANUAL-REVIEW-REDUCTION §5) is **433**.
- The 5-item gap comes from the « plus » batch file: it now records 60 FAIL instead of 63, and 14 UNCERTAIN instead
  of 15. The per-stratum differences are listed in the file.

What happens to the 438 items after name approval:

- 53 have no other routing reason.
- 385 move to another stratum: S6 121, S1 101, S2 97, S4 30, S3 22, S7 14.

How often each other routing reason appears: word 219, phone 179, liaison_obligatory 115, number 101,
liaison_phone 92, liaison_forbidden 55, signal 35, pause 33, rate 22, plus 10, liaison_normative 9, glide 9.

**Caveat:** all 438 are stored library files. They were rendered without recorded phoneme ids, so the proof
« intended phonemes verified » is absent. Under MRR §4, condition 2, they stay in full listening even after name
approval, until the request is verified (re-plan + id proof) or the file is regenerated through the controlled
adapter. **Name approval alone moves 0 files to sampling.**

## Owner decisions needed

1. For each of the 6 names: listen to the reference render on the review page (data:
   `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase083/speech/names/names-page.json`) and export
   « accepter » or « refuser ».
2. Malia: should it be [maljˈa] (glide) or [maliˈa]?
3. Moïse: should the vowel stay lengthened before a pause, or not?
