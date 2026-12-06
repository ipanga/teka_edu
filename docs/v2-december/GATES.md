# December 2026 phase — gate status (G4, G5, G6, G9)

Updated 2026-12-06 by Claude Code. No gate below is closed by an agent. Production untouched; V2 disabled.

## G4 — Rights: OPEN

Assessment written: `RIGHTS-ASSESSMENT.md` (provenance vs rights, six exact open questions, alternatives). No
clearance claimed. December adds: 27 AI pictures (OpenAI image generation through the owner's ChatGPT subscription via
Codex, 2026-12-06), 45 locally drawn cards (Pillow; 22 use the Geist font, licence text still to archive), and the
same Piper voice as September.

## G5 — Human review: OPEN

- Guide (French): `REVUE-HUMAINE.md`; priority order September corrected editions → production media → listening →
  illustrations → supervised child tests → devices → December.
- Review page `http://127.0.0.1:4391/phase05c/consolidated-review.html` checked up (HTTP 200) 2026-12-06; decisions are
  keyed by SHA-256 and carried over for unchanged files. December media are added on a separate page (see README).
- Nothing has been reviewed by a human in this phase.

## G6 — Monitoring history: PARTIAL (≈7.75 of 14 days)

- Evidence: `docs/v2-phase05c/evidence/monitoring-observed.md` — Grafana series from 2026-11-28T15:38Z; 11 164
  one-minute samples (≈7.75 days) on 2026-12-06; no OOM kill increase for FootRDC/SportRDC/Teka in the window.
- **Earliest date a full 14-day window can exist: ≈2026-12-12T15:40Z**, and only if Grafana retention keeps the
  start of the series. Nothing is extrapolated or back-filled.
- Plan: on or after 2026-12-12, one read-only capture with the same queries (sample count per container, OOM increase
  over 14 d, CPU/memory peaks, throttling alert state). Record it as a new dated file; do not edit earlier evidence.
- Better Stack: this session reaches only an empty personal team; OVHCloud team history still needs the owner's
  redacted export. No monitoring or allocation change was made.

## G9 — Pilot authorization: OPEN

Package ready: `PHASE-06-AUTHORIZATION-PACKAGE.md` (≤5 households, identities supplied separately, six separately
signed stages, blank approval record). Recommendation: HOLD.
