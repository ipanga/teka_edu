#!/bin/bash
# Durable, idempotent Phase 05-C local checkpoint (replaces scratch checkpoint-progress.sh).
# Archives sanitized evidence (missing or pending items are recorded in evidence/STATUS.json,
# never fabricated), then commits only reviewed Phase 05-C paths. No push, no production access.
# Usage: bash scripts/v2/phase05c-rehearsal/checkpoint.sh "<commit message>"
set -euo pipefail
msg=${1:?commit message required}
p=$(cat /private/tmp/teka-v2-phase05c-active)
cd "$(dirname "$0")/../../.."
test "$(git branch --show-current)" = codex/v2-phase05c
git merge-base --is-ancestor 30ce3b33ba5f18be8a3f99ff126f6c3ec4e81ae6 HEAD
git diff --quiet 30ce3b33ba5f18be8a3f99ff126f6c3ec4e81ae6 -- content/v2 src/components/v2 src/app
python3 -I scripts/v2/phase05c-rehearsal/archive-evidence.py "$p" docs/v2-phase05c/evidence
paths=(Dockerfile PROJECT_CONTEXT.md AGENTS.md CLAUDE.md CODEX_KICKOFF_PROMPT.md docs deploy/ovh scripts/db/production scripts/v2
  tests/unit/production-db.test.ts tools/production-migrator
  # canonical V2 specifications and workflow (owner documents, versioned 2026-12-06 so CLAUDE.md's references resolve)
  TEKA_EDU_V2_PRODUCT_REQUIREMENTS.md TEKA_EDU_V2_TARGET_ARCHITECTURE.md TEKA_EDU_V2_CURRICULUM_MAPPING.md
  TEKA_EDU_V2_CYCLE1_ANNUAL_CURRICULUM_PLAN.md TEKA_EDU_V2_DRC_LEARNING_CALENDAR_SPEC.md TEKA_EDU_V2_IMPLEMENTATION_ROADMAP.md
  TEKA_EDU_V2_LEGACY_MIGRATION_PLAN.md TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md TEKA_EDU_V2_MONTHLY_CONTENT_PRODUCTION_WORKFLOW.md
  TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md TEKA_EDU_V2_QAQC_ACCEPTANCE_CRITERIA.md
  TEKA_EDU_V2_CODEX_CLAUDE_ORCHESTRATION_WORKFLOW.md TEKA_EDU_V2_PHASE_00_AUDIT.md)
existing=()
for x in "${paths[@]}"; do [ -e "$x" ] && existing+=("$x"); done
git add -- "${existing[@]}"
git diff --cached --check
if git diff --cached --quiet; then echo "nothing to commit"; git rev-parse HEAD; exit 0; fi
git commit -q -m "$msg"
git rev-parse HEAD | tee "$p/progress-checkpoint.sha"
git status --porcelain > "$p/progress-checkpoint-status.txt"
