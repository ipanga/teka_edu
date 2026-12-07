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

## Aperçu enfant

For supervised child tests (a human gate: an adult sits with the child; nothing here closes that gate). The script
`docs/v2-phase06/tools/child-preview.sh` starts an already built candidate app (Next standalone folder) in V2
**fixture** mode against one **disposable** local database (`teka_test_*` / `teka_e2e_*` only) and one pilot media
root, on `http://localhost:<port>`, and prints the child player URL per grade of a **fictional** family account.
Local only: no deployment, no publication, V2 stays disabled in production.

```sh
docs/v2-phase06/tools/child-preview.sh --standalone /path/to/standalone --env /private/path/env.sh \
  --db teka_test_<name> --media-root /path/to/media-root --port 4397 --family /private/path/family.json \
  [--day 2026-10-09] [--check]
```

- `--env` (chmod 600, outside the repository) exports `DATABASE_URL` (its database name is replaced by `--db`),
  `BETTER_AUTH_SECRET`, `SMTP_HOST` (`127.0.0.1` or `localhost` only), `SMTP_PORT`, `MAIL_FROM`, `TEKA_ENV` (`test` or
  `ci`), optionally `MAIL_PROVIDER=mailpit`. Nothing is printed; no other variable of the file reaches the server.
- Before starting, the script checks read-only that the database is `--db` and that its purpose class is
  `fictional_fixture`; otherwise it refuses.
- `--family` (chmod 600, outside the repository): `{ email, password, children: [{ grade, id }] }` of a fictional
  family. Only the child ids are read; the adult signs in at `/connexion` with that account first.
- `--media-root` must be the month's root (one root per server: December r3 or October v1); `--day` picks the fixture
  day (a real calendar date), so the child sees that day's lesson.
- The server runs in the foreground; Ctrl-C stops it. `--check` starts it and requires `/` = 200, the unauthenticated
  child page = 303/307 to `/connexion`, and `/api/health/ready` = 200 (one database probe); any other answer exits 1.
  Then it stops the server. The server log stays in a private temporary folder outside the repository and is deleted
  at the end, except after a failure (its path is printed).

### Owner: open the child preview (fictional account only)

Phase 06-B candidate (2026-12-07). Local run folder `/private/tmp/teka-p06b-final/` (already built; nothing real).
Database `teka_test_p06b_final`: a disposable fictional copy holding September, October, November and December 2026
(272 editions, 261 lessons visible; November = phases D/E content, 8 lessons corrected to a second version,
media folder `media-root-v3`; v1 is superseded). Earlier folder `/private/tmp/teka-p06-final/` and `teka_test_p06_final` are
older (no November, previous 0027 file): do not use them.

1. Start (one command; leave the terminal open). Pick ONE month: its media folder and a day of that month.
   ```sh
   cd /Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu
   docs/v2-phase06/tools/child-preview.sh --standalone /private/tmp/teka-p06b-final/standalone \
     --env /private/tmp/teka-p06b-final/preview-env.sh --db teka_test_p06b_final \
     --media-root /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-november-2026/media-root-v3 \
     --port 4397 --family /private/tmp/teka-p06b-final/family-private.json --day 2026-11-09
   ```
   Other months (change only the two last-but-one values):
   - October: `--media-root /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-october-2026/media-root-v1 --day 2026-10-09`
   - December: `--media-root /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-december-2026-r3/media-root --day 2026-12-02`

   Port 4397 must be free. One server shows one month's pictures and sounds (one media folder per server); the
   « Bibliothèque » also lists earlier months, but their pictures and sounds only show when their month's folder is the
   one in use (see `evidence/final-06b/LOCAL-RUN.txt`).
2. Open `http://localhost:4397/connexion` in the browser.
3. Sign in with the **fictional** family account written in `/private/tmp/teka-p06b-final/family-private.json`
   (fields `email`, an `@example.test` address, and `password`; open it with a text editor; never a real address).
4. Open the child URL the script printed for the grade (`http://localhost:4397/app/pilote/<child id>`) and hand the
   device to the child, with the adult present.
5. To stop: Ctrl-C in the terminal (or close it). Nothing is published and no real data is involved.
   Check first, without leaving a server running: add `--check` to the command in step 1.
- The child player never shows the answer before the child responds: feedback classes (`is-correct`, `is-dim`,
  `is-wrong`) come only from the child's own tap and the stored result. Checked on 2026-12-07 on the first practice
  screen of 15 lessons covering all 7 activity kinds (`evidence/final/answer-check/`, one JSON file per checked day: 2026-10-02, 2026-12-02, 2026-12-10, 2026-12-15, 2026-12-22). The lesson JSON delivered
  to the browser still contains the answer keys (an adult with developer tools could read them); the child-facing
  screen does not show them.
