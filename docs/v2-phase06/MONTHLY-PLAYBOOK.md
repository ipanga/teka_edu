# Monthly V2 package playbook (resume here; no need to reread project history)

Proven on October (66), November (63) and January 2027 (57), 2026-12-07. Each month needs its own owner authorization.

| Step | What | Tool / file |
| --- | --- | --- |
| 0 | Worktree `claude/v2-<month>-<year>` from the integration branch; APFS-clone `node_modules` (`cp -cR`) | `git worktree add` |
| 1 | Dates: `learningDayRefusal` on `content/v2/foundations/calendar-drc-2026-2027.json` (policy "recommend" includes vacation weekdays) | `src/server/v2/planning/calendar.ts` |
| 2 | COVERAGE.tsv + CURRICULUM-MAP.md after reading the neighbouring months' coverage; add the month config | `scripts/v2/month.ts`, `tests/unit/v2-<month>.test.ts` |
| 3 | Author lessons with the rules in `docs/v2-november/AUTHORING-GUIDE.md` | `content/v2/<month>/<date>/<G>.json` |
| 4 | Local deterministic cards; look at every contact sheet | `docs/v2-october/tools/make-local-art.py --month` |
| 5 | Two fresh-context AI pedagogical reviews (reviewer never sees the author's self-assessment) + a verification pass; disposition registers | `docs/v2-<month>/AI-REVIEW-*.md` |
| 6 | Consolidated illustration request → Codex CLI on the owner's ChatGPT login (no API key); look at every picture; if the allowance runs out: `PENDING-ILLUSTRATIONS.md`, lessons `WAITING_FOR_ILLUSTRATIONS`, no placeholders | `write-illustration-request.py`, `import-generated-art.py --month` |
| 7 | Piper, pinned voice, offline container, reuse identical clips; sound-sensitive list; real sounds/phonemes listed, never synthesized | `prep-audio.py`, `synth-<month>.py`, `needs-sound-asset.tsv` |
| 8 | Media root in `teka_edu-evidence/v2-<month>-<year>/media-root-vN` (0 missing), SHA256SUMS, inventories. Every rebuild passes the earlier roots of the month as `--prior-root` (rule O-3 enforced) and the roots already served to a database as `--carry-root` (see « Switching media roots »); the build log starts with its exact arguments | `build-october-media.py --month … --carry-root … --prior-root …`, `build-inventory.py --month` |
| 9 | Merge into the integration branch; all month validators; unit/typecheck/lint | `month.ts <m> full` |
| 10 | Disposable DB via the normal migrator (no override); publish plan → publish → verify; corrections with `--correct` (see « Corrections » below) | `docs/v2-december/tools/publish-december.mjs` (TEKA_V2_MONTH) |
| 11 | Probe: Chromium all days, WebKit/Firefox samples, 1440/820/390 px; answer-disclosure check | `probe-december-day.cjs` (TEKA_V2_PROBE_MONTH, TEKA_V2_PROBE_TABLET) |
| 12 | Review hub `--month <m>=<media root>` (past months priority 3; sound-sensitive stays 1); keep the previous build | `docs/v2-phase06/tools/build-review-hub.py` |

Rules learned: a file whose bytes change gets a new media version (`@2`), never the same id (O-3): add the clip to
`docs/<month>/media/media-versions.json`, rerun `fill-media.py`, and build the next root with `--prior-root` (it
refuses a mediaId@version whose bytes changed); clips aim under 15 s, hard ceiling 17 s (the probe's; two November
intros are 15.4 and 16.6 s); a fixture server serves one month's media folder; never publish, deploy or migrate
production from this workflow.

## Corrections (`--correct`, review 06-C)

- **Once a lesson of a batch has been corrected, every later run of that batch uses `--correct`**, including the
  plain verify (`--correct` without `--publish` = plan only: `already_current` for every row means verified). The normal
  mode refuses a lesson key with more than one version (`lesson_key_used_elsewhere_or_revised`).
- **Mixed batches:** in `--correct` mode a row whose route and lesson key have no edition at all is a first
  publication (`to_create`, version 1), so one run can publish new lessons and correct published ones. A route whose
  key has editions but none visible (withdrawn) is refused in both modes.
- **Resume policy of the superseded edition:** `closed` by default (open runs on the old version can only be ended
  as-is; their history is kept). `--resume-policy resume_allowed --old-defects none|<date>/<G>,…` is accepted only when
  no corrected row is declared defective (a correction that removes a leak or a wrong answer is a defect: keep
  `closed`; every declared slot must be a corrected row of the batch, a typo is refused), and each old edition
  resolves with the server's own rule (`pilotMediaIssues` empty: every pinned mediaId@version present with the same
  digest, kind and transcript) in `--manifest` or in one `--served-manifest` (the other roots of a multi-manifest
  fixture store). A digest that survives only under a new version does not count. Otherwise the run is refused before
  any write. The receipt records the request, the number of served manifests and each row's policy.
- **Order of writes:** all drafts are created, then every draft is re-read and checked (content, pointer, server
  checks), and only then is anything published. A refusal during publication itself (a pointer moved by someone else)
  can still leave earlier rows corrected; a rerun reconciles (`already_current` / `draft_exists`).
- **Rule O-3 in the tool:** a candidate that re-binds a mediaId@version of the *visible* edition to new bytes is
  refused. Older superseded editions are not compared; a database that already violates O-3 (the 06-B preview DB:
  November v1 and v2 editions pin different bytes under the same `@1`) is not repaired by the tool.
- **Review flag:** the API requires `review.contentReviewed: true`; for this tool it only means the automated checks
  ran. The owner words stored with each publication say « Contrôles automatiques seulement : aucune relecture humaine
  du contenu, médias non approuvés par un humain. » Fixture databases only; this tool is never a production path.
- Logic and tests: `scripts/v2/publish-correction.ts`, `tests/unit/v2-publish-correction.test.ts` (mocked API),
  `tests/integration/v2-publish-correction.test.ts` (real route, disposable DB).

## Switching media roots (review 06-C V-5)

A fixture server resolves each edition all-or-nothing from one manifest (`pilotMediaIssues`: exact mediaId@version,
same digest). Editions are never re-pinned, so **pointing a server at a new root changes nothing in the database but
can make existing editions unplayable**: every mediaId@version an existing edition pins must still be in the served
root, with the same bytes.

- Build the new root with `--carry-root <each root already served to that database>`: entries no lesson requests any
  more are kept (same id = same bytes; different ids may share bytes). November `media-root-v5` carries v4 and v3, so
  editions pinned in phases E (v3), F (v4) and F2 (v5) all resolve in v5 (`checks-f2/resolve-check.txt`, 63/63 each).
- An edition pinned to bytes that a later root re-bound under the same id (November v1 and v3 disagree on 14 `@1`
  clips, the historical N-4 defect) cannot be served by any single root that also serves the newer state: serve both
  roots with the multi-manifest fixture store, or publish to a fresh database.
- A visible edition whose media no longer resolve shows nothing until it is corrected; a superseded edition with
  `resume_allowed` loses its open runs. Check before switching: the correction tool's `resume_allowed` check, or
  `pilotMediaIssues` over the database's editions.
- Phase 07-A (`docs/v2-phase07a/MEDIA-HISTORY.md`): the check is `scripts/v2/media-history-check.ts` (every edition ever
  published, bytes verified; exit 0 required before switching). A database already holding editions pinned to an older
  root is served the append-only store `build-media-store.py <newest root> <every older root still pinned>`. Build every
  new root with **all** earlier roots of the month as `--prior-root` (v5 named only v3/v4, hence 14 conflicts with v1).

January additions (2026-12-07): the month validator rejects near-duplicates of earlier months and of earlier January
dates, unbalanced answer positions and same-position runs, and labels whose order encodes the answer; vacation weekdays
are optional revision (nothing later depends on them, no obligation wording); add the month to the sound registry
(`scripts/v2/sound-registry.ts --month <m>=<root>`), the review hub and the multi-month preview store.
