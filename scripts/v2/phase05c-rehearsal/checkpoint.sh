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
paths=(Dockerfile PROJECT_CONTEXT.md AGENTS.md CLAUDE.md docs deploy/ovh scripts/db/production scripts/v2
  tests/unit/production-db.test.ts tools/production-migrator)
existing=()
for x in "${paths[@]}"; do [ -e "$x" ] && existing+=("$x"); done
git add -- "${existing[@]}"
git diff --cached --check
if git diff --cached --quiet; then echo "nothing to commit"; git rev-parse HEAD; exit 0; fi
git commit -q -m "$msg"
git rev-parse HEAD | tee "$p/progress-checkpoint.sha"
git status --porcelain > "$p/progress-checkpoint-status.txt"
