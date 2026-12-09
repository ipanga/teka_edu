#!/bin/bash
# Runs a TEKA Audio QA step inside the existing offline audio toolbox image (teka-audio-prep:07b: espeak-ng, Piper
# voice B, ffmpeg). Network: none. Mounts read-only: /app = tools/audio-prep, /qa = tools/audio-qa, /py = pinned
# piper-tts env, /siwis = lesson voice, /ev = evidence root, /content/v2 = lesson content; /out = <out-dir> read-write (mounted last).
# Usage: run-toolbox.sh <out-dir> python -I /qa/scripts/<script>.py [args]
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
OUT="$1"; shift
mkdir -p "$OUT"
exec docker run --rm --pull never --network none \
  --mount "type=bind,src=$ROOT/tools/audio-prep,dst=/app,readonly" \
  --mount "type=bind,src=$HERE,dst=/qa,readonly" \
  --mount "type=bind,src=$EV/v2-january-2027/audio-ws/py,dst=/py,readonly" \
  --mount "type=bind,src=$EV/v2-december-2026/audio-synthesis,dst=/siwis,readonly" \
  --mount "type=bind,src=$EV/voice-comparison-07a/models/upmc-medium,dst=/upmc,readonly" \
  --mount "type=bind,src=$EV,dst=/ev,readonly" \
  --mount "type=bind,src=$ROOT/content/v2,dst=/content/v2,readonly" \
  --mount "type=bind,src=$OUT,dst=/out" \
  -e PYTHONPATH=/py:/opt/extra:/app:/qa -e PYTHONDONTWRITEBYTECODE=1 \
  -e TEKA_GIT_COMMIT="$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)$([ -z "$(git -C "$ROOT" status --porcelain -- tools/audio-prep tools/audio-qa 2>/dev/null)" ] || echo -dirty)" \
  teka-audio-prep:07b "$@"
