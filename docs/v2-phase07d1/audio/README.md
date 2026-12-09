# Phase 07-D.1 audio stream (2026-12-09)

Branch `claude/v2-p07d1-audio` (from `v2-phase07d-candidate` 9751441). Evidence root
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/audio/` (`<EV>`). Nothing is published, released or
deployed; V2 stays disabled. **No agent listened**: no listening approval, consent or rights clearance is claimed.

| File | What |
|---|---|
| `CHECKS.md` | every check: command, result, exit receipt |
| `PRONUNCIATION-RULES-07D1.md` | contextual re-check, rule changes, citations, tests, proof that no screen changed |
| `SOURCES-AND-LICENSES-07D1.md` | new real-sound candidates (licence, source, real-vs-imitation evidence), exclusions, manual list |

## Results in one place

1. **10 previously skipped tests: all 10 ran and passed** with the historical packages mounted read-only
   (`tools/audio-prep/run-tests-historical.sh`): 07-B.1 package `<EV root>/phase07b1/audio` (4 tests,
   `PackageB1Outputs`) and 07-C package `<EV root>/phase07c/audio` (6 tests, `PackageC`). Nothing stays skipped for
   want of a package. The default suite (`run-tests.sh`) still reports them as skipped because its `/out` holds the
   current package: run both.
2. **Rules `teka-rules/2026.12.09-d1.1`** (lexicon unchanged, `teka-lexicon/2026.12.09-d1`): six gaps fixed with
   citations and tests. **No screen re-rendered**: the 70 narrated screens of the 07-D set give byte-identical synthesis
   requests under old and new rules (0 signature differences); every corrected 07-D file keeps its sha256 and decisions.
3. **7 new real-sound candidates** (5 dog, 1 goat, 1 snake rattle), originals untouched, licences and metadata evidence
   recorded; owner selections (chat-c3, poule-c1, poussin-c1, coq-c2) and refusals unchanged. Still no free snake
   **hiss**; bird keeps its 4 undecided 07-C candidates (one CC0).
4. /s/ /ʃ/ /m/ DSP stand-ins are labelled « candidat de test local » on both pages.
5. **Listening site 07-D.1**, build `31f1619535077299`: `<EV>/site/` (source `tools/audio-prep/listening/site-07d1/`,
   builder `teka_audio/package_d1.py`): the 07-D page byte for byte (202 files re-verified against the 07-D SHA256SUMS)
   + new candidates; import accepts 07-D, 07-C and 07-B.1 exports; export schema `teka-v2-listening-07d1-decisions/1`.
   Checked in WebKit 27.2 and Brave 158 at 390 px and 1280 px: 25/25 PASS each.

## Serving

- Test (audio stream): `tools/audio-prep/listening/start-listening-07d1.sh 4398` (idempotent; tested twice on 4398:
  « prêt » then « déjà en marche »; refuses 4397).
- **4397 is the coordinator's**: `tools/audio-prep/listening/start-listening-07d1-4397-COORDINATOR.sh` (copy:
  `<EV>/start-listening.sh`) — prepared, **not run**. It stops only the 07-D server identified by
  `phase07d/audio/logs/server-4397.pid` (currently pid 97054) and its command line; any other listener => no change.
  Rollback: kill the 07-D.1 pid, run `phase07d/audio/start-listening.sh`.
- `septembre/`: not created by this stream; the coordinator symlinks `<EV>/site/septembre` (the scripts only report
  when it is absent).

## Not done / not verified

- No listening: pronunciation, the unchanged screens, and every new animal candidate (bark tone, goat excerpt, rattle)
  are unverified until the owner listens. The goat excerpt (127.75–130.75 s) was chosen by an energy script, not by ear.
- Rights gate G4 open for every real sound; CC BY-SA files carry attribution + share-alike obligations.
- The 07-D export imported in the site check is the automated TEST export of the 07-D site check, not an owner export
  (none exists yet).
- No real-device playback (iPhone/iPad, Android); no format adopted; app code not changed (no typecheck/lint/e2e).
- Library not regenerated; library sentences affected by the new rules (« pas plus », « jouent », « roues ») keep their
  current clips until a regeneration is authorized.
