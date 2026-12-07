# Open human and operational gates (consolidated), 2026-12-07 (updated after Phase 06-C / January 2027)

No agent closes any of these. Production unchanged; V2 disabled; nothing pushed, deployed, migrated or published.

| Gate | What is needed | Who | State | Where |
| --- | --- | --- | --- | --- |
| G4 Rights | 06-C re-verification of 16 licence/terms sources: 3 of the 10 questions resolved by evidence (ChatGPT plan does not change image ownership; no "made with AI" mention required; writing to the voice maintainer no longer useful). 7 need the owner: reference images supplied, authorship of Oka / Phase 01 art, voice choice (siwis model licence unclear, speaker rights not licensed by CC BY), credits page, target countries, free/paid, counsel | Owner (+ counsel if wanted) | OPEN | `QUESTIONNAIRE-DROITS.md` (French, ≈15 min), `RIGHTS-EVIDENCE.md` § Phase 06-C |
| G5a Educator review | September (22 corrected) + October 66 + November 63 + December 66 + January 57 lessons. Flags to decide: January `gs0113-2` living/not-living scored under VIV.LIFE.GS.01 (J1-22), `ms0129-2` heavy/light from world knowledge (J3-12), MS differentiation (J2-10), phonology items on whole-word contrasts (J1-23); November flags as before (feelings wording, syllable convention, gs1126-1 inference vs recall) | Qualified educator | OPEN (owner accepted 19/22 PS December lessons earlier; nothing else) | review hub « Leçons », `docs/v2-january/AI-REVIEW-*-DISPOSITION.md` |
| G5b French listening | 4499 distinct clips in the sound registry; first the 230 sound-sensitive clips (priority 1 on the hub; 187 Sep–Dec + 43 January) | Native French listener | OPEN (automated checks only; nothing listened to) | `SOUND-REGISTRY.md`, hub filter « Catégorie » |
| G5c Real sounds / phonemes | 27 recording requests (18 blocking: phonemes [s:], [ʃ:], [m:], /p/, [b]/[p] word pairs, instruments for GS 12-14); January adds 17 needs (none blocks a scored January item). Owner chooses source: own recording with written consent, a CC0/public-domain library, or keep voice imitation | Owner decision, then recording | OPEN; nothing downloaded, purchased or commissioned | `DEMANDE-ENREGISTREMENTS.md` |
| G5d Illustration review | New picture files: Dec 82, Oct 165, Nov 132, Jan 126 (incl. 9 Codex scenes: bean series, egg, hen/chicks story). Flags: January bean seed/sprout small at phone size; January roof tile vs November corrugated roof; gs1113-1 sunny-only HANG card (needs a new picture to remove) | Owner / reviewer | OPEN | review hub, filter « Nouveauté » |
| G5e Supervised child tests | ≤5 children, adult present, real player without answers | Owner + families | OPEN | `REVIEW-HUB.md` « Aperçu enfant » (multi-month store on `teka_test_p06c_final`) |
| G5f Devices / accessibility | Real phones/tablets, native Safari, screen reader (incl. library card accessible names vs visible short dates, F-8) | Owner | OPEN. Automated only: Chromium + Playwright WebKit (not Safari) at 1440/820/390 px, installed Firefox play/resume, axe, keyboard all 7 mechanics, emulated touch | `evidence/final-06c/LOCAL-RUN.txt` |
| G5g Owner visual acceptance | D1–D5 (06-A) and the 06-C vacation label + library dates | Owner | OPEN | `evidence/ui-d1d5/screenshots/`, `evidence/multimonth-preview/screenshots/` |
| G6 Monitoring 14 days | One read-only capture on/after **2026-12-12T15:40Z**; not possible on 2026-12-07 (window incomplete); nothing extrapolated | Claude (capture), owner (Better Stack export) | NOT RUN (date not reached) | `G6-CAPTURE-PROCEDURE.md` |
| G9 Pilot authorization | Signed stages (≤5 households) incl. migration 0027 on production as its own signed stage | Owner | OPEN; recommendation HOLD until G4/G5/G6 | `docs/v2-december/PHASE-06-AUTHORIZATION-PACKAGE.md` |
| 05-C release rehearsal at 0027 | Local production-shaped rehearsal on the exact candidate tree | Claude (local rig), owner (authorization) | LOCAL REHEARSAL PASSED on the final tree d0d327e (72/30/67 steps, 0 failed, exact V1 image verified, 0 secret hits); production execution not authorized | `evidence/rehearsal-0027/REHEARSAL.md` |
| Owner content decisions | Recorded 2026-12-07 (vacation days optional; duplicate title kept). Open: J1-22, J3-12 (educator), sound policy (G5c) | Owner / educator | PARTLY DECIDED | `docs/DECISIONS.md` |
| Independent technical review | 06-C: nine fresh-context reviews (Nov D/E, rehearsal, media store, phase F verification, final fixes, January ×3 pedagogical) — every blocker and major fixed; the last fix set (F-1…F-4) and the January phase D corrections are self-applied and not re-reviewed | Claude (fresh sessions) | DONE with residual minors | `evidence/review-06c/` |

Local-test limits (not production blockers): the multi-month store is fixture-only (production uses the canonical
release store); editions pinned to November media-root-v1 bytes cannot be served by v5 (fresh databases are unaffected);
the rehearsal's exact V1 image runs on a sealed database without learner rows (learner preservation is proven in the run
rig through the app's own handlers).

VPS allocations unchanged; FootRDC unaffected (no operation on the VPS in Phase 06).
