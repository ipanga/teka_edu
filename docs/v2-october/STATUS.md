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

## In progress (2026-12-07)
- Codex generation of B03-PS, B02-MS, B01-GS (evidence `illus-batch/`, receipts in `receipts.txt`).
- Piper synthesis (evidence `audio-ws/`, receipt `receipt.txt`): 990 requests, 953 distinct; 20 December WAVs reused.
- Fresh-context AI pedagogical review of the 66 lessons.

## Remaining
- Inspect/accept generated pictures, import; media inventory; media root; review page; apply AI review fixes.

## Known review doubts (for the human review)
- Silhouette of the bucket lost its handle; SIL-BALL is a plain disc. Lowercase f/t are close in shape (Geist font).
- Courtyard plan is a bird's-eye picture-map, not a strict top-down plan.
