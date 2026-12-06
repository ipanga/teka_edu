# October 2026 V2 package — status

Branch `claude/v2-october-2026` (local, never pushed). Owner authorization 2026-12-06: local production only.
Levels: drafted / technically validated / AI-checked only. **Nothing is human-reviewed, listened to, rights-cleared or
published.**

## Done
- Calendar verified: 22 eligible October dates, 66 assignments (`CURRICULUM-MAP.md`).
- `COVERAGE.tsv` (66 rows; PS 11, MS 13, GS 13 non-X objectives assigned), matrix validator OK.
- Month-parameterized validator `scripts/v2/month.ts` (December wrapper unchanged in behaviour; December tests 11/11).
- Tools in `docs/v2-october/tools/` (fill-media, art grammar, add/merge art, local renderer, AI import, Piper prep,
  media root, review page, inventory, illustration request).
- AI picture `MED2-OCT-ART-GS-COURTYARD-PLAN` generated via Codex (candidate), landmarks measured.

- 66/66 lessons drafted; `month.ts october full`: OK, 66 authored_valid, 173 new illustration requests referenced.
- Checks 2026-12-07: `npm run -s test:unit` 63 files / 1533 tests passed; `typecheck` and `lint` pass after a
  typing fix in `tests/unit/v2-october.test.ts` (October 10/10, December 11/11).
- Local deterministic art: 155 cards rendered to the evidence dir `local-art-v2/` and every contact sheet looked at
  (letters, shapes, silhouettes, collections, rows, strips, configurations, maps). Row animals now face the start flag.
- Illustration request written: `ILLUSTRATION-REQUEST.md` + `illustration-request.json`, 18 AI pictures in 3 batches
  (B01-GS 8 + plan, B02-MS 3, B03-PS 6).

- AI pictures: all 18 generated with Codex CLI (owner's ChatGPT subscription, no API): B03-PS 6, B02-MS 3,
  B01-GS 8, plus the plan. Receipts are all exit=0. Every picture was looked at and accepted as a candidate, with no
  rejects. They are imported to the evidence dir `generated-art-v2/`. Nothing is pending, so there is no
  PENDING-ILLUSTRATIONS.md.
- Fresh-context AI review: 10 blocker activities, about 20 major and about 14 minor. Fixes are in `5d4a285`. The
  GS mix was rebalanced in `b8c0eb0`, so GS listen_and_choose went from 47/66 to 40/66. See `AI-REVIEW-FINDINGS.md`.
- Piper audio: 990 refs and 952 distinct clips. 20 clips are byte-reused from December. Everything else was
  synthesized locally (receipts `synth exit=0`, `synth-2 exit=0` after the text fixes). None of it has been listened to.
- Media root `media-root-v1/`: 1368 assets (378 illustrations, 990 audio), missing 0.
- Static review page `review-v1/index.html`, not served.
- Inventory files are in `media/`.
- Re-check 2026-12-07 after all fixes:
  - validator full OK, 66 authored_valid;
  - test:unit 1533/1533 passed;
  - typecheck exit 0;
  - lint exit 0.

## Remaining (human / owner only)
- Educator review, French listening, rights, supervised child and device tests, and owner acceptance
  (`REVUE-HUMAINE.md`).
- 3 real phoneme recordings (`media/needs-sound-asset.tsv`).
- The decisions listed under « Not fixed » in `AI-REVIEW-FINDINGS.md`.
- No publication or release.

Evidence dir (durable, outside Git): `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-october-2026/`
(about 474 MB: audio-ws, illus-batch, local-art-v2, generated-art-v2, media-root-v1, review-v1, checks).

## Known review doubts (for the human review)
- The bucket silhouette lost its handle. SIL-BALL is a plain disc. Lowercase f and t are close in shape (Geist font).
- The courtyard plan is a bird's-eye picture-map, not a strict top-down plan.
- PS-BODY-HANDS: the thumbs point inwards, which is anatomically odd for palms facing the viewer.
