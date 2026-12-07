# Open human and operational gates (consolidated), 2026-12-07

No agent closes any of these. Production unchanged; V2 disabled; nothing pushed, deployed, migrated or published.

| Gate | What is needed | Who | State | Where |
| --- | --- | --- | --- | --- |
| G4 Rights | Answers to the six questions (AI pictures via ChatGPT subscription, Piper voice/model licence, Geist font licence text, library provenance); same questions now cover October | Owner (+ counsel if wanted) | OPEN | `docs/v2-december/RIGHTS-ASSESSMENT.md`, `GATES.md` |
| G5a Educator review | December 66 + October 66 lessons; December pilot-start set first (priority 1) | Qualified educator | OPEN (owner accepted 19/22 PS December lessons on the page; reviewer field blank; 3 changed lessons back to unreviewed) | `relecture` page, `docs/v2-december/REVUE-HUMAINE.md` |
| G5b French listening | 900 December + 952 October clips; first the 129 sound-sensitive clips | Native French listener | OPEN (automated checks only) | `AUDIO-SOUND-CATEGORIES.md`, `audio-sound-sensitive.tsv` |
| G5c Real sounds / phonemes | Recordings for « sss », « ch », « mmm », /p/, /m/ and the onomatopoeia/real-sound items; owner chooses source (own recording, licensed library, approved local method) | Owner decision, then recording | OPEN; nothing purchased or commissioned | `AUDIO-SOUND-CATEGORIES.md` §Requests, `docs/v2-october/media/needs-sound-asset.tsv` |
| G5d Illustration review | 82 new December + 165 new October picture files | Owner / reviewer | OPEN | `relecture` page (priorities 1–3) |
| G5e Supervised child tests | ≤5 children, adult present, child preview without answers | Owner + families | OPEN | `REVIEW-HUB.md` « Aperçu enfant », `tools/child-preview.sh` |
| G5f Devices | Real phones/tablets, touch, Firefox, keyboard-only | Owner | OPEN (only Playwright Chromium/WebKit covered) | `UI-D1-D5.md` |
| G5g Owner visual acceptance of D1–D5 | Before/after screenshots | Owner | OPEN | `evidence/ui-d1d5/screenshots/` |
| G6 Monitoring 14 days | One read-only capture on/after **2026-12-12T15:40Z** (≈7.75 days on 2026-12-06); Better Stack OVHCloud export from the owner | Claude (capture), owner (export) | PARTIAL; not extrapolated | `docs/v2-december/GATES.md` §G6 |
| G9 Pilot authorization | Signed stages of `PHASE-06-AUTHORIZATION-PACKAGE.md` (≤5 households) incl. migration 0027 on production as its own signed stage | Owner | OPEN; recommendation HOLD until G4/G5/G6 | `docs/v2-december/PHASE-06-AUTHORIZATION-PACKAGE.md` |
| 05-C release rehearsal at 0027 | Re-run `scripts/v2/phase05c-rehearsal/` (base smoke + operator stages, incl. the B2 rollback to the exact V1 image on a database at 0027) on the exact release tree with `TEKA_RB_EXPECT_FINAL_TAG=0027_v2_calendar_learning_days`; the earlier PASS predates 0027 and the `--expect-final-tag` pin | Claude (local rig), owner (authorization) | NOT RUN; required before any release | `docs/v2-phase05c/ROLLBACK-REHEARSAL.md`, `README.md` |
| Independent review of Phase 06 tooling | Fresh-context reviews of the review fixes | Claude (fresh session) | DONE twice (2026-12-07: first review R-01…R-14, second review R1…R7, no blocker/major); the second-review fixes were not re-reviewed | `evidence/review-fixes/RESULTS.md` |

VPS allocations unchanged; FootRDC unaffected (no operation on the VPS in Phase 06).
