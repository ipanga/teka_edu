# Teka V2 — December 2026 package (PS, MS, GS)

Owner authorization 2026-12-06: local production of December 2026; no deployment, migration, activation or publication.
Branch `claude/v2-december-2026` (from Phase 05-C checkpoint `99ceeb7`), worktree
`/Users/Apple/.codex/worktrees/teka-v2-december/teka_edu`. V2 stays disabled in production; nothing was pushed.

## Status by level (2026-12-06)

| Level | December state |
| --- | --- |
| Drafted | **66/66** lessons (22 eligible dates × PS/MS/GS), `content/v2/december/<date>/<grade>.json` |
| Technically validated | **66/66** `authored_valid` (`tsx scripts/v2/december.ts full`); unit tests `tests/unit/v2-december.test.ts`; local fixture publish 66/66 and browser probe on the reviewed content (r2, `70a86db`): Chromium **66/66** (13 808 checks, 0 axe findings), WebKit sample **21/21** — `evidence/LOCAL-RUN.txt` |
| AI-reviewed (fresh context, not human) | All 66 reviewed by a separate Claude session; 30 findings applied to 29 lessons (`47b1d2a`); TTS-notation items left for listening |
| Human-reviewed | **None.** Educator review, French listening, illustration review, supervised child tests: not done (`REVUE-HUMAINE.md`) |
| Rights | **Open** (`RIGHTS-ASSESSMENT.md`) |
| Production-approved | **None.** Nothing published; Phase 06 package `PHASE-06-AUTHORIZATION-PACKAGE.md` unsigned |

## Deliverables

| # | Deliverable | Where |
| --- | --- | --- |
| 1 | Calendar + inventory: 22 dates (1–4, 7–11, 14–18, 21–24, 28–31; 25 Dec excluded; vacation weekdays included), 66 slots | `COVERAGE.tsv`, validator `calendar` check |
| 2 | Curriculum mapping: every non-X December objective assigned (PS 22, MS 25, GS 25); P via guided practice, O via scored kinds | `COVERAGE.tsv`, `content/v2/foundations/cycle1-objectives.json` |
| 3 | Interactive package: 66 lessons, existing 7 mechanics only, audio-guided, no printing | `content/v2/december/` |
| 4 | Illustrations: reuse first (283 illustrations in the media root, mostly library); 84 new candidates `DEC-ILLUS-01` — 28 AI (OpenAI image generation via Codex, owner's ChatGPT subscription, originals and hashes kept) and 56 local cards (Pillow; shapes, towers, patterns, letters, numerals, exact-count collections). 3 rendered cards unused (NUMERAL-7, SHAPE-RECTANGLE-GREEN, PATTERN-TOWERS-GROWING); exact reconciliation in `docs/v2-phase06/DECEMBER-MEDIA-INVENTORY.md` | `content/v2/december/illustration-requests.json`, `media/generated-art.json`, `media/local-art.json`, tools `make-local-art.py`, `import-generated-art.py` |
| 5 | Audio: 980 refs, 900 distinct clips, local Piper (same pinned voice/settings as September), all **candidate** | `media/audio-inventory.tsv`, `tools/synth-december.py` |
| 6 | Review interface (French): `http://127.0.0.1:4391/december/index.html` — lessons with the answer outlined, new pictures, clips; decisions per SHA-256, JSON export | `tools/build-december-review.py`, `REVUE-HUMAINE.md` |
| 7 | Validation + browser evidence | `evidence/` (Chromium all days, WebKit sample, axe, publish receipts) |
| 8 | Gates G4/G5/G6/G9 | `GATES.md` |
| 9 | Canonical context | `PROJECT_CONTEXT.md`, `docs/DECISIONS.md`, `docs/PHASE_STATUS.md` |
| 10 | Checkpoints | branch `claude/v2-december-2026` (local) |
| 11 | Next months and Phase 06 | `NEXT-MONTHS.md`, `PHASE-06-AUTHORIZATION-PACKAGE.md` |

Large local artefacts (not in Git): media root `/private/tmp/teka-v2-december.4UZ7zd/media-v2`, sources
`/private/tmp/teka-v2-december.4UZ7zd/sources-v2`, run logs `/private/tmp/teka-v2-december.4UZ7zd/run*`.
Rebuild order: `make-local-art.py` → `import-generated-art.py` → `synth-december.py` (offline container) →
`build-december-media.py` → `build-december-review.py`; lessons are normalised by `fill-media.py`.

## Engineering findings that need an owner decision

1. **Fixture window.** The local fixture accepted only September. Two small source changes (with unit tests) let the
   test/CI fixture accept December (`src/server/v2/pilot/fixture-day.ts`, `editorial.ts`); production and V2-off paths
   unchanged. The database check `lesson_edition_pilot_window` (migration 0026) still allows September only: it was
   widened **on disposable local clones only**. Correction (2026-12-06): that CHECK limits only *fixture* editions;
   canonical editions are bounded by the academic year but not checked against the DRC calendar at all. Migration 0027
   (developed locally in Phase 06, not applied to production) makes eligibility calendar-driven for all editions.
2. **Player layout defects in the restored Phase 01 interface** (not lesson defects; details `evidence/LOCAL-RUN.txt`):
   D1 a tall sort board can overflow above the scroll area (card unreachable by mouse after « Réessayer » at
   1440×900); D2 hover lift jitter; D3 guided-practice cards clipped at 390 px; D4 WebKit 6 px overflow at 390 px.
   D5 the label « les coquillages » (GS 12-31) is wider than its 128 px sort card (overlaps a neighbour; breaks
   mid-word at 390 px) — fix by card width/hyphenation or a shorter label.
   The Phase 01 design is fixed by the owner: a fix (e.g. `justify-content: safe center`) needs design approval.
3. **Unit-test environment.** Three `v2-pilot-media` tests pass only with `TEKA_V2_FOUNDATION=fixture TEKA_ENV=test
   DATABASE_URL=<disposable>` in the environment (as in the accepted 05-C run); the tests should stub it themselves.
4. **Release tooling.** Post-closure lock fixes on `codex/v2-phase05c` (`4476507`, `162138a`, reviewed fresh-context;
   residual minor items in `docs/v2-phase05c/QA-QC.md`). The Phase 06 candidate must combine that branch and this one.

## For the human reviewers, first

Listening: GS 12-03 and 12-30 (« sss », « ch », « mmm »), MS/GS 12-14 imitated sounds (« boum », « ding », « tchic »,
« tuut »), syllable splits in MS 12-03, sentences with « … ». Pictures: the four maps (flatter style), Malia scenes,
STORY-DANCE for MS 12-22. Pedagogy: PS 12-11/12-31 story answers in the intro, GS 12-23 idioms, GS 12-29 safeguarding.
