# Content candidates (16 narration files) under rules d1.1: voice-request check (2026-12-09)

Question (coordinator): the content stream rendered 16 candidate narration files with `teka-rules/2026.12.09-d1`
(`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/content/audio-render/run-2/render-manifest.json`,
git f207776; texts: `docs/v2-phase07d1/content/candidates/index.json` on `claude/v2-phase07d1-corrections`). Do the
audio-stream rules `teka-rules/2026.12.09-d1.1` change what the voice is asked to say?

Method: same signature as for the 70 screens (speech phonemes, pauses, recording slots + voice settings,
`package_d.signature`). Each file's `narrationMarkup` and grade from the render manifest, planned in the toolbox
container (offline) with the HEAD 9751441 `tools/audio-prep` (rules d1) and with this branch (rules d1.1). Read-only on
content; nothing written in the integration worktree; nothing rendered.

Result: **16/16 identical** (old = new; 0 differences in signature and in rule labels). Cross-check: for 16/16 the
d1 signature also equals the signature rebuilt from the rendered file's own provenance (plan + settings), so the
comparison is against what was actually rendered. No re-render needed; no owner go-ahead requested.

| mediaRef | grade | identical |
|---|---|---|
| MED2-PILOT-VOICE-PS-ECOUTE-POMME-INTRO@3 | PS | yes |
| MED2-PILOT-VOICE-MS-TRI-1-INTRO@3 | MS | yes |
| MED2-PILOT-VOICE-MS-TRI-2-INTRO@3 | MS | yes |
| MED2-P04-V-MS-0907-1-INTRO@3 | MS | yes |
| MED2-P04-VOICE-PS-0908-A1-INTRO@3 | PS | yes |
| MED2-P04-VOICE-PS-0908-A2-INTRO@3 | PS | yes |
| MED2-P04-VOICE-GS-0908-A1-INTRO@3 | GS | yes |
| MED2-P04-VOICE-MS-0909-1-INTRO@3 | MS | yes |
| MED2-P04-VOICE-MS-0910-1-PROMPT@3 | MS | yes |
| MED2-P04-VOICE-GS-0910-A3-PROMPT@3 | GS | yes |
| MED2-P04-VOICE-GS-0910-A3-RETRY@3 | GS | yes |
| MED2-P04-VOICE-MS-0914-1-INTRO@3 | MS | yes |
| MED2-P04-VOICE-MS-0914-2-INTRO@3 | MS | yes |
| MED2-P04-VOICE-GS-0916-A1-PROMPT@3 | GS | yes |
| MED2-P04-VOICE-GS-0916-A1-HELP@3 | GS | yes |
| MED2-P04-VOICE-GS-0916-A2-PROMPT@3 | GS | yes |

« le matin, le midi, le soir » is a lesson **title** in the index (lessons[2].title), not one of the 16 narrated
texts. Checked anyway (pure analysis, MS): pauses `enumeration` at both commas under d1 and d1.1 (unchanged). The
narrated texts with « et » / several commas (0907-1, 0909-1, 0914-1, TRI-1/2…) contain no list the d1.1 parallel-list
rule picks up, no « pas plus », no -oues/-ouent, no ordinal digits, no six/dix + mille, no « le son « s » ».

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/audio/checks/content-candidates/`
(`candidates-old.json`, `candidates-new.json`, `compare.json`, `compare-exit.txt`, script `candsig.py`). Automated
comparison only: nobody listened; the 16 files still need the owner's listening.
