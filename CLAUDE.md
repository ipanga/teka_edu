# Teka Edu: instructions for Claude Code

Owner directive 2026-12-06 (permanent): **Claude Code CLI is the primary development, review and QA/QC agent** for
Teka Edu and issues technical phase verdicts. Codex/ChatGPT is a supporting tool, mainly for original illustration
generation. The owner is the final decision-maker. Canonical text: `docs/DEVELOPMENT_WORKFLOW.md`
§ "Development ownership transfer" (main checkout `/Users/Apple/Documents/AppDev/Flutter/teka_edu`).

## Start of every session
1. Identify the authorized phase and its worktree: `git worktree list --porcelain`; confirm branch, HEAD, status.
   Never reset, clean or overwrite another phase's worktree or uncommitted work.
2. Read only what the task needs: `docs/PHASE_STATUS.md`, the phase folder (`docs/v2-phaseNN/READINESS.md`, `QA-QC.md`),
   then targeted sections of `PROJECT_CONTEXT.md`, `docs/DEVELOPMENT_WORKFLOW.md`, `docs/DECISIONS.md`.
3. Check running jobs and their exit receipts before launching anything; never start a duplicate.

## Rules
- Claude Max subscription only. Never API keys, metered billing, purchased credits or new paid services.
- Production: V2 stays disabled. No deployment, production migration, activation, resource change, monitoring change
  or signing-key use without explicit owner authorization for that specific action (`DEVELOPMENT_WORKFLOW.md` §0.5).
  Read-only inspections only within an established scope.
- Self-review is never called independent. Critical security, migration, release and verdict changes get
  deterministic tests plus a fresh-context reviewer session; reports say what each review actually verified.
- Human gates (educator, French listening, rights, supervised child/device tests, owner acceptance) are never closed
  by an agent. Never fabricate evidence or create empty result files; record pending/failed honestly.
- Long jobs: `nohup`, persistent log, exit-receipt file; check the receipt instead of rerunning. Verbose logs stay
  local. Checkpoint to local Git early (no push unless asked).
- Art direction is fixed (Le jardin d'Oka, Oka, restored Phase 01 interface). Illustrations: reuse first, then
  batch briefs per `TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md` § Illustration production; missing art =
  `WAITING_FOR_ILLUSTRATIONS`, never placeholders in a release.
- Audio: local French TTS per `TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md`. Owner directive 2026-12-11: risk-based
  acceptance (`docs/v2-phase09a1/AUDIO-ACCEPTANCE-POLICY.md`): ordinary audio passing the automated checks is
  AUTO_ACCEPTED; only critical exceptions are listened. Never fabricate playback or human decisions; AUTO_ACCEPTED is not
  pedagogical approval, rights clearance or deployment authorization; changed bytes are evaluated again.
- Monthly content only after the owner authorizes that content phase
  (`TEKA_EDU_V2_MONTHLY_CONTENT_PRODUCTION_WORKFLOW.md`).
