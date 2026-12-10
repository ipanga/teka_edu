#!/bin/bash
# Phase 08.3 review M1: regenerate (--out) or check (--check) scripts/v2/release-candidate/historical-ambiguous-refs.json
F=/Users/Apple/Documents/AppDev/Flutter; E=$F/teka_edu-evidence; cd "$(dirname "$0")/../../.."
python3 -I scripts/v2/release-candidate/scan_historical_refs.py --root $E --root $F/teka_edu-owner-preview --root $F/teka_edu-qa-p07b1 --root content --content content/v2 \
  --build-root $E/v2-september-2026/media-root --build-root $E/v2-october-2026/media-root-v1 --build-root $E/v2-november-2026/media-root-v5 \
  --build-root $E/phase07c/content/dec-media-root-r4 --build-root $E/v2-january-2027/media-root-v2 --lessons $E/phase08/readiness/lessons-318.json "$@"
