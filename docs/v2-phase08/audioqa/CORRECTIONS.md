# Phase 08 AUDIO-QA: correction loop (2026-12-09)

Nothing here is published, bound into a lesson, or approved. Every render is a NEW candidate version (mediaId@n+1) in
the append-only store `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/audioqa/corrections/store`,
with provenance (`check_provenance` clean), voice profile siwis-07b-poc, and a new listening requirement.

- **Selection.** `scripts/corrections.py plan` selected 100 items:
  - 52 library AUTO_FAILs with correctable critical findings;
  - 48 items whose lingref suspected defect was acoustically *confirmed*. For these, lingref's expected phones are forced on that one word with `{ipa:…|word}` markup. The displayed text is unchanged and the markup strips back to it.
- **Attempt 1.** Current versioned narration plan: 94 rendered; 6 skipped and escalated (5 need a recording slot, 1 had an ambiguous word occurrence).
  - Results: AUTO_PASS 6, HUMAN_REVIEW_REQUIRED 68, AUTO_FAIL 20.
- **Attempt 2.** Same plan plus a documented prosody/seed variation (lengthScale ×1.06, seed +101), applied to the 88 that did not pass.
  - Results: AUTO_PASS 4, HUMAN_REVIEW_REQUIRED 65, AUTO_FAIL 19.
- **Best result per original item.** AUTO_PASS 10, HUMAN_REVIEW_REQUIRED 70, AUTO_FAIL 14. 84 were escalated to humans after 2 attempts.
- **lingref-targeted words after attempt 1**:
  - obligatory inversion liaison (« sent-il », « court-elle »): 9/9 no longer detected;
  - forbidden liaisons: still detected in 19 of 33.
  - Hypothesis, not verified: the liaison consonant is carried by the next word's phonemes, so the override must also cover the following word (planner-side fix needed).
- **Package-builder dry run: NOT performed.** It needs the candidates bound into lesson JSON (a reviewed content commit) plus a candidate media root. No candidate has been heard or accepted, so binding them would prejudge the owner's listening. The 07-D.1 builder dry-run chain (`phase07d1/content/builder-dryrun/run-5`, 29/29 steps) remains the reference procedure.
