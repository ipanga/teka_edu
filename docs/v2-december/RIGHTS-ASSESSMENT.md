# G4 — Rights assessment for V2 media (September + December)

Prepared 2026-12-06 by Claude Code. **This is not legal advice and clears nothing.** It separates what the project
can prove about where each asset came from (technical provenance) from whether Teka may use it as intended (usage
rights), lists the exact open questions, and the practical alternatives. Sources: `docs/v2-phase05c/evidence/media-rights-verification.md`,
`TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md` § Production rights review, `docs/v2-phase05/rights-and-capacity.md`.

Intended use: rendered audio and images served to at most five invited DRC households (pilot), later to subscribers
in the DRC and possibly elsewhere; no redistribution of the engine, model or datasets.

## Summary

| Source | Technical provenance (proved) | Usage-right evidence | Status |
| --- | --- | --- | --- |
| Piper engine | `piper-tts` 1.5.0, run offline in a container; only rendered WAV ships | GPL-3.0-or-later governs the engine; rendered output is not the engine | Low risk; engine never distributed |
| Voice model `fr_FR-siwis-medium` hifi92 retrain | ONNX `b1d946fd…63ef`, config `df814aa3…fc37`, repo commit `cf910fb` | Repository metadata MIT; maintainer's commercial-use inventory lists the retrain chain; maintainer states it grants no licence over individual voice models | **Open**: grant for the checkpoint |
| Training data | SIWIS French (DOI 10.7488/ds/1705, CC BY 4.0); Hi-Fi TTS SLR109 reader 92 (CC BY 4.0) | CC BY 4.0 allows commercial use with attribution; §2(b)(1) excludes personality/publicity rights | **Open**: performer voice-likeness clearance; attribution file not yet published |
| AI illustrations (Phase 04–05-B, December `ai_generation`) | OpenAI built-in image generation via the owner's ChatGPT account (Codex), exact output bytes and original generated-file hashes kept | OpenAI Terms of Use assign output rights to the user as between the parties, subject to law | **Open**: account/terms version on record; reference-image chain; third-party elements check |
| Oka and Phase 01 interface art | Restored Phase 01 assets | Author chain not documented in the repository | **Open**: who created Oka and under what terms |
| December local geometric cards and cube towers | Drawn by `docs/v2-december/tools/make-local-art.py` (Pillow), deterministic | Project-authored; no third-party input | Low risk |
| December pattern composites | Same tool, composed only from library pictures (hashes recorded) | Inherit the rights of the composed library pictures | Same as the source pictures |
| December letter and numeral cards | Same tool with the Geist font file shipped in `next` (`Geist-Regular.ttf`) | Upstream Geist is published under SIL OFL 1.1 (rendered images are permitted); **the local copy carries no licence text** (the package LICENSE is MPL-2.0 for the code) | **Open (minor)**: archive the OFL text from the upstream release |

## Exact unresolved questions

1. **Voice checkpoint grant.** Does the publisher of the `cf910fb` retrained checkpoint grant commercial use of its
   rendered output for a children's education product? (Ask the maintainer, or obtain a written statement.)
2. **Performer voice-likeness.** Neither the SIWIS speaker nor Hi-Fi TTS reader 92 (identified upstream as Cori Samuel) has
   given a voice or likeness consent to Teka. Is consent needed in the DRC (and any later territory) for a synthetic
   voice derived from their recordings? Teka must never imply either performer's participation or endorsement.
3. **Attribution.** A credits page naming SIWIS and Hi-Fi TTS (title, authors, DOI/URL, CC BY 4.0, "modified:
   synthesized") must exist before any public release.
4. **Image outputs.** Record the ChatGPT account holder, plan and Terms of Use version in force for each generation
   batch (`DEC-ILLUS-01` ran on 2026-12-06), and confirm no reference image used carries third-party rights.
5. **Oka.** Written record of who created Oka and the Phase 01 art and the terms (assignment or licence to the owner).
6. **Geist licence text.** Archive the OFL 1.1 file from the upstream Geist release next to the rendered cards.

## Practical alternatives

| Risk | Alternative | Cost |
| --- | --- | --- |
| Voice checkpoint or performer consent unresolved | Record a French-speaking adult (DRC or francophone) with a written release, then either use the recordings directly or train/adapt a voice with that consent | Time of a volunteer or paid speaker (owner decision; nothing purchased here) |
| Voice unresolved, short term | Keep the pilot to five invited households under an explicit "evaluation" notice while the question is answered (owner/legal decision) | None technical |
| Image terms uncertain | Commission or license an illustrator for the remaining batches; keep the AI pictures as layout references only | Owner decision |
| Font | Replace Geist with another OFL font whose licence text is archived (e.g. a school-print font) — the tool takes any font file | Minutes |

## What changes nothing

Technical checks (hashes, formats, durations, validator passes) and the listening/educator reviews do **not** grant
any right. The owner (with legal advice where needed) closes G4; an agent never does.
