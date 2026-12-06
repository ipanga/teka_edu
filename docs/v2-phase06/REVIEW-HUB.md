# Unified review page « Relecture Teka V2 » (September, October, December 2026)

**Use:** <http://127.0.0.1:4391/relecture/index.html> (same origin as the two existing pages, so all decisions are shared).
Built by `tools/build-review-hub.py` (page `tools/review-hub.html`). Reviewer page: it may show the correct answer. It
approves nothing; rights, qualified educator review, French listening, supervised child tests and device tests stay
separate gates.

## What it does

- **One card per file (SHA-256)**, with all its uses in September and December. A file judged once keeps its decision in
  every month and page; the 175 library pictures reused in December are the same cards as in September.
- **Queues**: priority 1 = the pilot's first content (the 22 corrected September editions, the December lessons from
  2026-12-14, the earliest realistic pilot start after the G6 window) **plus sound-sensitive clips**; priority 2 = the
  rest of December; "hors file" = 60 files no lesson uses (not mandatory). Filters: month, grade, category (image,
  spoken instruction, phoneme, onomatopoeia, syllables, letter name — the audio categories are detected automatically
  from the text and marked "auto"), status (not reviewed, refused / to redo, accepted, previously accepted), new files,
  free text. Progress bar per filter, table per queue, 40 cards per page.
- **Lessons**: the 66 December lessons, per grade, answer outlined (adult view), decision per lesson bound to the exact
  file hash (a changed lesson returns to "non relue").
- **Human gates per file** (educator, listening, child test PS/MS/GS) in the same format as the consolidated page.
- **Import / export**: imports exports of the consolidated page, the December page and this page; a newer decision is
  never replaced. Export `teka-v2-review-hub-export/1` (assets, gates, lessons; release/rights/educational approval
  always "none").

Storage (browser, origin 127.0.0.1:4391): `teka-media-validator/1` and `teka-media-gates/1` (shared with the
consolidated page), `teka-v2-december-review/1` (shared with the December page; its picture/clip decisions are copied
into the shared store). The owner's exports of 2026-12-06 are embedded: the 22 PS lesson acceptances (all 22 match the
current lesson files) and the accepted tutorial clip with its gates.

## Counts at build (2026-12-06)

2236 files: 2176 active (315 pictures, 1861 clips; 173 shared by both months; 81 new December pictures), 60 outside
the queues; priority 1: 1802; sound-sensitive clips: 57 (35 onomatopoeia, 16 phonemes, plus syllables); 66 December
lessons; 22 September editions.

Headless Chromium check (scratch origin, not the review origin): no console error, 40 cards per page, decision
persisted across reload, 22/22 PS lessons shown accepted from the owner's export, 0 broken pictures on the first
priority-1 page, filters and export working.

## After a reboot

The review folders in /private/tmp may disappear. A durable copy of the three pages is in
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/review-site/` (`phase05c/`, `december/`, `relecture/`). Serve it
on the **same** origin so the browser finds its decisions:

```sh
python3 -I -m http.server 4391 --bind 127.0.0.1 --directory /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/review-site
```

## Rebuild

```sh
E=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
python3 -I -B docs/v2-phase06/tools/build-review-hub.py --september $E/phase05c-2026-12-06/owner-review \
  --december-media $E/v2-december-2026/media-root --out NEW_DIR --import $E/v2-december-2026/decisions/*.json
```

## October added (2026-12-07)

`--month october=$E/v2-october-2026/media-root-v1` adds the 66 October lessons (lessons tab, month switch) and their
files. Priority 3 = files used only by October (optional revision; the pilot does not need them). Counts: 3334 files,
3274 active (481 pictures, 2793 clips), 165 new October files (170 new ids: two route maps are drawn once for both
directions, and some cards are byte-identical to existing ones, so they are judged once), 129 sound-sensitive clips.
Headless check: no error, 22 October PS lessons with 266/266 pictures loaded, priority-3 queue populated; the December
checks unchanged (19/22 PS owner acceptances still match; 3 changed lessons back to « non relue »).

```sh
python3 -I -B docs/v2-phase06/tools/build-review-hub.py --september $E/phase05c-2026-12-06/owner-review \
  --december-media $E/v2-december-2026-r3/media-root --month october=$E/v2-october-2026/media-root-v1 \
  --out NEW_DIR --import $E/v2-december-2026/decisions/*.json
```
