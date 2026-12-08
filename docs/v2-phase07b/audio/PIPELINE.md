# Teka V2 French audio preparation pipeline (Phase 07-B proof of concept)

Code: `tools/audio-prep/` (Python 3.12, standard library + numpy/onnx/onnxruntime from the pinned environment).
Runs offline in the toolbox image `teka-audio-prep:07b` through `tools/audio-prep/run-docker.sh` (`--network none`).
**Proof of concept: it does not touch lesson audio, packages, manifests, the database or the app.**
Automated checks never replace human listening.

## Layers

```
displayed text (canonical, never changed)
  └─ text.py        tokens with offsets, quotes, elisions, sentences
  └─ numbers.py     digits -> French words (spoken plan only; > 999 refused: write the oral form by hand)
  └─ rules.py       context-aware pronunciation decisions per word (ordered; first match wins)
  └─ plan.py        narration plan: speech chunks (exact phoneme string), pauses (ms), recording slots
       ├─ config/pauses.json        pedagogical pause policy per grade + owner micro-pauses
       ├─ config/lexicon.json       whole-word phoneme fixes (e.g. chut) + multiword groups (parce que)
       └─ config/real-sounds.json   sounds synthesis must not fake (needs_recording, request ids)
  └─ providers/     replaceable engines: piper_provider.py (production candidate), espeak_provider.py (evaluation)
  └─ render.py      plan -> WAV bytes + provenance (seeded, deterministic)
  └─ store.py       append-only, content-addressed media store
  └─ owner_import.py   owner listening exports -> reconciled record
  └─ package.py     listening proof-of-concept package (site + store + manifest)
```

### How a word gets its phonemes

1. The chunk text (spoken words, internal commas, terminal punctuation) is phonemized by the provider in context
   (espeak-ng 1.52 inside Piper), so required liaisons and elisions come from the phonemizer.
2. The phonemizer's words are mapped 1:1 to the plan's word groups (elided forms such as `n’y`, `qu’il` and listed
   multiword groups such as `parce que` are one group). If the counts differ, a pairwise fallback is used and the plan
   records a warning (none in the listening package; test `test_listening_texts_map_without_fallback`).
3. The rule decision for the word is applied: replace phonemes, drop a liaison consonant that espeak added (detected
   by comparing the in-context form with the word alone), or hold a final [ɡ].
4. The chunk's phoneme string is rebuilt and sent to the engine as phonemes (equivalent to one `[[ … ]]` block).
   Every word in the plan shows `espeak` (in context) and `final`.

### Pauses

Exact silence between separately synthesized chunks; each chunk keeps its punctuation (`,` continuation, `:`, `.`,
`?`, `!`). Split points: sentence end, `:`, `;`, `…`, short quoted words (≤ 3 words), enumerations (≥ 3 items of ≤ 2
words) and counting sequences (number words only), owner micro-pauses (sentence-initial « Où », after letter names).
Ordinary commas are **not** split. A micro pause is refused if the phonemizer links the two words with a liaison.
Durations (ms) per grade are in `config/pauses.json`; heard silence = planned pause + trim margins (≈ 0.1-0.15 s).

### Recording slots

A quoted token listed in `config/real-sounds.json` (`sss`, `ch`, `mmm` …) becomes a `recording_slot` with the
request id (REQ-PHON-S …) and status `needs_recording`. `render()` refuses a plan with a slot unless
`preview_slots=True`, which inserts a silent placeholder and marks the provenance « not releasable ». No sound is
imitated.

## How to add or change a rule

1. Write the function in `teka_audio/rules.py`: `fn(ctx, i) -> Decision | None`. Use the context helpers
   (`ctx.w(i)`, `next_word`, `prev_word`, `next_onset` = vowel / consonant / h_aspire / pause, `clause_before`,
   `ctx.std(word)` for the word's standalone phonemes). Return `Decision("", "phonemes", "<espeak IPA>", note)`,
   `Decision("", "drop_liaison", None, note)` or `Decision("", "hold_stop", None, note)`.
2. Use only symbols espeak-ng emits for French (`yˈit`, not `ɥit`); the provider rejects symbols outside the voice's
   id map because Piper would drop them silently.
3. Register it in `RULES` at the right precedence with an id, a title and its sources (OQLF page, owner decision id).
4. Add a test in `tests/test_plan_rules.py` with the context that triggers it **and** the nearest context that must not.
5. A rule can be switched off for one sample (`disabledRules` in the listening spec) or a whole run
   (`Planner(..., disabled_rules=...)`); disabled rules are recorded in the plan.
6. Re-run the tests, rebuild the listening package and ask for listening. Every changed plan yields new bytes and needs
   new listening.

Whole-word fixes that do not depend on context go in `config/lexicon.json` (with the reason).

## Provider interface

`providers/base.py` + `providers/__init__.py`. A provider has `id`, `describe()` (engine, versions, model and config
sha256, phonemizer, determinism), `phonemize(text)`, `inventory()`, `synthesize(phonemes, settings)` → (float array,
sample rate, meta) and, for Piper, `reset(seed)`. `profiles.py` builds providers from `config/voice-profiles.json`.
To add an engine: implement the class, add a profile, keep the plan unchanged. The model and config sha256 are checked
before any synthesis.

Current profile `siwis-07b-poc` (provisional reference candidate only, **not approved**): siwis `cf910fb`, length
scale PS 1.28 / MS 1.15 / GS 1.10, noise 0.40 / 0.28, trim -55 dB with 30/90 ms margins and 8/25 ms fades, lead
120 ms, tail 260 ms, -20 LUFS integrated with true peak ≤ -1.5 dBTP (one static gain, no compression or EQ).

## Determinism

Piper's two `RandomNormalLike` ops are seeded in memory (the model file is never modified) and every clip uses a fresh
ONNX session. Seed = first 24 bits of sha256(planSha256 + settings + seedBase). Same plan + profile → same bytes
(test `test_deterministic_bytes`).

## Provenance format (`teka-v2-audio-provenance/1`)

One JSON per output file, `store/provenance/<sha256>.json`:

| Field | Content |
| --- | --- |
| `assetKey`, `pipelineVersion`, `gitCommit` | sample id, `teka-audio-prep/0.7.0-b1`, commit of `tools/audio-prep` (`-dirty` if uncommitted) |
| `input` | displayed text, grade, source (lessonId + mediaRef@version + content file, or « constructed ») |
| `plan` | `planSha256`, spoken text, all segments (chunk text, phoneme string, per-word espeak/final), every rule applied with its sources, warnings, `needsRecording` |
| `engine` | provider, engine/onnxruntime/onnx/numpy versions, phonemizer version + espeakbridge sha256, model and config sha256, sample rate, random ops |
| `settings` | profile, voice, length/noise scales, seed base + seed, trim, lead/tail, loudness target, applied gain |
| `output` | file name, sha256, bytes, format, duration, LUFS, sample and true peak, clipped samples, lead/tail silence, active speech |
| `timeline` | per segment start/duration; for speech also raw duration, phoneme count, ms per phoneme, end level, out-of-distribution symbols |
| `status` | listening / pedagogy « pending », rights « open: … », release « not releasable … » |
| `createdAt` | UTC time (the only field excluded from comparisons) |

`render.check_provenance()` verifies completeness and that the sha256 and size match the bytes.

## Media versioning (append-only)

- File name = sha256 of its bytes; an existing file is never rewritten (identical bytes are a no-op, a corrupt
  existing file is an error). A second, different provenance for the same bytes is added as `<sha256>.<n>.json`.
  `index.jsonl` gets one line per put. Old outputs stay: the package store currently holds outputs from three builds.
- Lesson media keep their own versions (`mediaRef@n`); a regenerated clip would be a new version, never an overwrite.
- **Approvals never transfer between different sha256.** A listening decision is recorded against exact bytes (the
  page export carries the sha256 of every sample); regenerated bytes, even from the same text and settings with a
  different engine version, need new listening.

## Owner listening import

```sh
cd tools/audio-prep
python3 -I -c "import sys; sys.path.insert(0, '.'); from teka_audio import owner_import as o; o.main()" \
  --export <export.json> --key <reveal-key.json> --out-json <reconciled.json> --out-md <table.md>
```

Copies every human field verbatim, joins samples to the key by sampleId + label + sha256, and reports mismatches.

## Commands

```sh
cd /Users/Apple/.codex/worktrees/teka-v2-phase07b-audio/teka_edu/tools/audio-prep
docker build -t teka-audio-prep:07b docker/                    # once (needs network); every run is offline
./run-tests.sh <label>                                          # unit + audio tests -> evidence/checks/tests-<label>.log + exit receipt
./run-docker.sh <EVIDENCE>/phase07b-audio python -m teka_audio.package   # listening package (store + site + manifest)
listening/start-listening.sh                                    # serve http://127.0.0.1:4397/
NODE_PATH=<node_modules> node listening/check-site.mjs --url http://127.0.0.1:4397/ --out <dir> --browser <Brave>
```

Probes that established the engine facts: `probe/piper_capabilities.py`, `probe/experiments.py`,
`probe/seed_probe.py`, `probe/tool_eval.py` (see `PIPER-CAPABILITIES.md`).
