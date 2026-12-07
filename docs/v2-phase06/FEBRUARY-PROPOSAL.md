# Proposal: February 2027 V2 package (for owner authorization), 2026-12-07

**Not authorized.** Nothing below has been produced. The owner authorizes each monthly content phase separately.

## Scope (computed with `expandCalendar` on calendar-drc-2026-2027 v1, policy "recommend")
- **20 eligible dates**: 1–5, 8–12, 15–19, 22–26 February 2027 → **60 assignments** (PS, MS, GS).
- No statutory holiday in February. **18–19 February are vacation weekdays** (`detente-t2`, 18–20 Feb): by the owner
  decision of 2026-12-07 they would be **optional** activities (light revision, nothing later depends on them, no
  obligation wording), like 5–8 January. Without them February has 18 regular dates (54 assignments).
- Pedagogical role: second month of term 2. It introduces the written-language strand (letters, graphic gesture,
  written messages) and life sciences/body sequences prepared in January (`docs/v2-january/CURRICULUM-MAP.md`
  § Bridge), with spiral review of September–January.

## Objectives (from `content/v2/foundations/cycle1-objectives.json`, months == 2027-02)
Non-X objectives: **PS 20, MS 23, GS 21**. New introductions:

| Grade | Introduced in February | Evidence mode → on-screen form |
| --- | --- | --- |
| PS | LAN.LET.PS.01/02, LAN.GEST.PS.01, LAN.WRITE.PS.01 | P → adult-guided practice only (never scored) |
| PS | MAT.MEAS.PS.01 compare visibly aligned lengths | O → scored (January's ribbon cards are reusable) |
| MS | LAN.LET.MS.01/02 name/match capital letters | O → scored receptive matching |
| MS | LAN.LET.MS.03, LAN.GEST.MS.01, LAN.WRITE.MS.01, VIV.LIFE.MS.02 | P → guided practice |
| MS | VIV.LIFE.MS.01 order a life sequence | O → scored (January's egg/hen and bean series reusable) |
| GS | LAN.LET.GS.02 letter–sound correspondence | O → scored; **depends on G5c phoneme recordings** |
| GS | LAN.GEST.GS.01, LAN.WRITE.GS.01, VIV.BODY.GS.02 | P → guided practice |
| GS | VIV.BODY.GS.01 body, senses and health | O → scored |

Gesture and writing objectives are physical skills: the app only shows models and adult-guided practice; it never
claims a digital activity demonstrates handwriting or cursive.

## Dependencies and risks
1. **Sound recordings (G5c).** GS letter–sound and MS early sound relationships need real phoneme recordings
   (`docs/v2-phase06/DEMANDE-ENREGISTREMENTS.md`). Without the owner's sound-source decision, those items would be
   restricted to whole-word contrasts (as January did) or kept as guided practice.
2. **Letter cards** are deterministic local renders (capitals, print forms); the Phase 01 typography stays.
3. Rights gate G4 (questionnaire `QUESTIONNAIRE-DROITS.md`) applies unchanged.

## Method (unchanged; `MONTHLY-PLAYBOOK.md`)
Worktree `claude/v2-february-2027`; plan + map; 60 lessons; validators including January's answer-position,
label-order and near-duplicate rules; two fresh-context AI review rounds + verification before audio; reuse-first media
(≈740 pictures across five months), local cards, one consolidated Codex request; Piper for speech only; media root with
O-3 enforcement (`--prior-root`); disposable 0027 database via the normal migrator; Chromium all days, WebKit/Firefox
samples, three widths; review hub `--month february=…`; multi-month child preview store extended by one manifest.

## Estimate
≈60 lessons / ≈180 activities, ≈900 Piper clips, ≈110 new local cards, ≈8–12 AI scenes.

## Decisions requested
1. Authorize February 2027 local production (same boundaries as January).
2. 18–19 February optional vacation activities: include (default, consistent with earlier decisions) or exclude.
3. Sound source for phonemes and real sounds (G5c) before February's letter–sound items.
