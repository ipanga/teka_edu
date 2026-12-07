# Monthly V2 package playbook (resume here; no need to reread project history)

Proven on October (66) and November (63), 2026-12-07. Each month needs its own owner authorization.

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
| 8 | Media root in `teka_edu-evidence/v2-<month>-<year>/media-root-vN` (0 missing), SHA256SUMS, inventories | `build-october-media.py --month`, `build-inventory.py --month` |
| 9 | Merge into the integration branch; all month validators; unit/typecheck/lint | `month.ts <m> full` |
| 10 | Disposable DB via the normal migrator (no override); publish plan → publish → verify; corrections with `--correct` | `docs/v2-december/tools/publish-december.mjs` (TEKA_V2_MONTH) |
| 11 | Probe: Chromium all days, WebKit/Firefox samples, 1440/820/390 px; answer-disclosure check | `probe-december-day.cjs` (TEKA_V2_PROBE_MONTH, TEKA_V2_PROBE_TABLET) |
| 12 | Review hub `--month <m>=<media root>` (past months priority 3; sound-sensitive stays 1); keep the previous build | `docs/v2-phase06/tools/build-review-hub.py` |

Rules learned: a file whose bytes change gets a new media version (`@2`), never the same id (O-3); clips stay under
15 s (probe ceiling 17 s); a fixture server serves one month's media folder; never publish, deploy or migrate
production from this workflow.
