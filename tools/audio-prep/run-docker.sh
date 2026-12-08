#!/bin/bash
# Runs an audio-prep command inside the local toolbox image, offline (--network none).
# Usage: run-docker.sh <out-dir> python -I /app/... [args]
# Mounts (read-only unless noted): /app = tools/audio-prep, /py = pinned piper-tts 1.5.0 env,
# /siwis = lesson voice, /upmc = evaluation-only voice, /src07a = 07-A comparison kit, /content = worktree content,
# /registry = Phase 06 sound registry TSV, /media-dec = December lesson media, /owner = owner export copy,
# /prev07b = 07-B package (read-only), /owner07b = owner 07-B export, /repo-docs = docs, /ev = evidence root,
# /media-store = owner-preview media store (all read-only), /out = <out-dir> (read-write; mounted last so it wins).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
OUT="$1"; shift
mkdir -p "$OUT"
exec docker run --rm --pull never --network none \
  --mount "type=bind,src=$HERE,dst=/app,readonly" \
  --mount "type=bind,src=$HERE/probe,dst=/probe,readonly" \
  --mount "type=bind,src=$EV/v2-january-2027/audio-ws/py,dst=/py,readonly" \
  --mount "type=bind,src=$EV/v2-december-2026/audio-synthesis,dst=/siwis,readonly" \
  --mount "type=bind,src=$EV/voice-comparison-07a/models/upmc-medium,dst=/upmc,readonly" \
  --mount "type=bind,src=$EV/voice-comparison-07a,dst=/src07a,readonly" \
  --mount "type=bind,src=$ROOT/content,dst=/content,readonly" \
  --mount "type=bind,src=$ROOT/docs/v2-phase06/sound-registry,dst=/registry,readonly" \
  --mount "type=bind,src=$EV/v2-december-2026/media-root,dst=/media-dec,readonly" \
  --mount "type=bind,src=$EV/phase07b-audio/owner-export,dst=/owner,readonly" \
  --mount "type=bind,src=$EV/phase07b-audio,dst=/prev07b,readonly" \
  --mount "type=bind,src=$EV/phase07b1/owner-input,dst=/owner07b,readonly" \
  --mount "type=bind,src=$ROOT/docs,dst=/repo-docs,readonly" \
  --mount "type=bind,src=$EV,dst=/ev,readonly" \
  --mount "type=bind,src=/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/media-store,dst=/media-store,readonly" \
  --mount "type=bind,src=$OUT,dst=/out" \
  -e PYTHONPATH=/py:/opt/extra:/app -e PYTHONDONTWRITEBYTECODE=1 \
  -e TEKA_GIT_COMMIT="$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)$([ -z "$(git -C "$ROOT" status --porcelain -- tools/audio-prep 2>/dev/null)" ] || echo -dirty)" \
  teka-audio-prep:07b "$@"
