# Open human and operational gates (consolidated), 2026-12-07 (updated after Phase 06-B / November)

No agent closes any of these. Production unchanged; V2 disabled; nothing pushed, deployed, migrated or published.

| Gate | What is needed | Who | State | Where |
| --- | --- | --- | --- | --- |
| G4 Rights | Evidence gathered 2026-12-07 (Piper engine GPL-3.0, output not covered; siwis voice: CC BY 4.0 data, no clear model licence, speaker rights open; Geist OFL 1.1; OpenAI terms assign output; no third-party library in use; Oka / Phase 01 art authorship undocumented). Owner answers the 10-question questionnaire; counsel optional | Owner (+ counsel if wanted) | OPEN | `RIGHTS-EVIDENCE.md`, `OWNER-RIGHTS-QUESTIONNAIRE.md` |
| G5a Educator review | December 66 + October 66 + November 63 lessons (November flags: feelings/boundaries wording PS 09/23, MS 12, GS 16; MS syllable convention; u/U n/N; « bêê »); December pilot-start set first (priority 1) | Qualified educator | OPEN (owner accepted 19/22 PS December lessons on the page; reviewer field blank; 3 changed lessons back to unreviewed) | `relecture` page, `docs/v2-december/REVUE-HUMAINE.md` |
| G5b French listening | 900 December + 952 October + 885 November clips; first the 187 sound-sensitive clips (priority 1 on the hub); November long intros GS 11-02 (16.6 s), MS 11-16 (15.4 s) | Native French listener | OPEN (automated checks only) | `AUDIO-SOUND-CATEGORIES.md`, `audio-sound-sensitive.tsv` |
| G5c Real sounds / phonemes | Recordings for « sss », « ch », « mmm », /p/, /m/ and the onomatopoeia/real-sound items; owner chooses source (own recording, licensed library, approved local method) | Owner decision, then recording | OPEN; nothing purchased or commissioned | `AUDIO-SOUND-CATEGORIES.md` §Requests, `docs/v2-october/media/needs-sound-asset.tsv`, `docs/v2-november/media/needs-sound-asset.tsv` (27 rows: 19+ real sounds, body percussion, [b]/[p] pairs; loud/soft and high/low objectives only partly covered until recordings exist) |
| G5d Illustration review | 82 new December + 165 new October + 131 new November picture files (November flags: gs1111-3 girl not series Sara, gs1130-3 grandmother portrait most colourful, laundry rain faint at phone size, 3-panel strips on phones) | Owner / reviewer | OPEN | `relecture` page (priorities 1–3) |
| G5e Supervised child tests | ≤5 children, adult present, child preview without answers | Owner + families | OPEN | `REVIEW-HUB.md` « Aperçu enfant », `tools/child-preview.sh` |
| G5f Devices | Real phones/tablets, native Safari, screen reader | Owner | OPEN. Automated only: Chromium + Playwright WebKit (not Safari) at 1440/820/390 px, installed Firefox 161 play/resume (no layout checks), keyboard-only all 7 mechanics, emulated touch | `evidence/final-06b/LOCAL-RUN.txt` |
| G5g Owner visual acceptance of D1–D5 | Before/after screenshots | Owner | OPEN | `evidence/ui-d1d5/screenshots/` |
| G6 Monitoring 14 days | One read-only capture on/after **2026-12-12T15:40Z** (≈7.75 days on 2026-12-06); Better Stack OVHCloud export from the owner | Claude (capture), owner (export) | PARTIAL; not extrapolated | `docs/v2-december/GATES.md` §G6 |
| G9 Pilot authorization | Signed stages of `PHASE-06-AUTHORIZATION-PACKAGE.md` (≤5 households) incl. migration 0027 on production as its own signed stage | Owner | OPEN; recommendation HOLD until G4/G5/G6 | `docs/v2-december/PHASE-06-AUTHORIZATION-PACKAGE.md` |
| 05-C release rehearsal at 0027 | Re-run `scripts/v2/phase05c-rehearsal/` (base smoke + operator stages, incl. the B2 rollback to the exact V1 image on a database at 0027) on the exact release tree with `TEKA_RB_EXPECT_FINAL_TAG=0027_v2_calendar_learning_days`; the earlier PASS predates 0027 and the `--expect-final-tag` pin | Claude (local rig), owner (authorization) | NOT RUN; required before any release | `docs/v2-phase05c/ROLLBACK-REHEARSAL.md`, `README.md` |
| Owner content decisions | PS « Les couleurs du marché » title used in September and December; November 5–6 (optional break) included; MS 11-06 rank item kept as consolidation | Owner | OPEN | `docs/v2-november/STATUS.md` |
| Independent review of Phase 06 tooling | Fresh-context reviews of the review fixes | Claude (fresh session) | DONE twice (2026-12-07: first review R-01…R-14, second review R1…R7, no blocker/major); the second-review fixes were not re-reviewed | `evidence/review-fixes/RESULTS.md` |

Local-test limits recorded (not production blockers): one fixture server serves one media folder (cap 2048 assets,
security bound kept; production release store uses one approved manifest per package); a corrected file must get a
new media version (O-3, rule in `MONTHLY-PLAYBOOK.md`); the publish tool's `--correct` mode has no unit test yet.

VPS allocations unchanged; FootRDC unaffected (no operation on the VPS in Phase 06).
