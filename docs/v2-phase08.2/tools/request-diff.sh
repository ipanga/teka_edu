#!/bin/bash
# Request diff p08.1 -> current speech code (Phase 08.2). Reproduces every file of this directory:
#   old-p081-src = git archive ddd2baf tools/audio-prep (extracted into ../old-p081-src)
#   dump-p081.jsonl  : request_dump.py with the p08.1 package
#   dump-p082c.jsonl : request_dump.py with the worktree package (/app) at the commit in head.txt
#   summary-p082c.json: docs/v2-phase08.2/tools/compare_dumps.py
# (dump-p082.jsonl / dump-p082b.jsonl are earlier runs: p082.1 before / after the LIAISON-BEFORE-ET reordering;
#  dump-p082b was produced by the same command as dump-p082c with the code of commit 3c29c02.)
set -u
cd /Users/Apple/.codex/worktrees/teka-v2-p082-speech/teka_edu/tools/audio-prep
git -C /Users/Apple/.codex/worktrees/teka-v2-p082-speech/teka_edu/tools/audio-prep rev-parse HEAD > /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff/head-p082c.txt; git -C /Users/Apple/.codex/worktrees/teka-v2-p082-speech/teka_edu/tools/audio-prep status --porcelain -- . >> /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff/head-p082c.txt
[ -s /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff/dump-p081.jsonl ] || ./run-docker.sh /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff python -I /probe/request_dump.py /ev/phase082/speech/old-p081-src/tools/audio-prep /out/dump-p081.jsonl > /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff/dump-p081.log 2>&1
./run-docker.sh /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff python -I /probe/request_dump.py /app /out/dump-p082c.jsonl > /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff/dump-p082c.log 2>&1; a=$?
python3 -I /Users/Apple/.codex/worktrees/teka-v2-p082-speech/teka_edu/tools/audio-prep/../../docs/v2-phase08.2/tools/compare_dumps.py /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff/dump-p081.jsonl /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff/dump-p082c.jsonl /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff/summary-p082c.json > /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff/compare-p082c.log 2>&1; b=$?
echo "exit=$a,$b at=$(date -u +%FT%TZ)" > /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/speech/request-diff/exit-p082c.txt
