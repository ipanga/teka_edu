#!/bin/bash
# QA stream 07-B.1: standalone build of a worktree (no runtime env) into builds/<sha>[-dirty]. usage: build.sh <worktree>
set -euo pipefail; umask 077
wt=$1; Q=/Users/Apple/Documents/AppDev/Flutter/teka_edu-qa-p07b1
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH; node_bin=$(command -v node)
for f in .env .env.local .env.production .env.production.local; do [ ! -e "$wt/$f" ] || { echo "worktree has $f; refusing" >&2; exit 1; }; done
cd "$wt"; sha=$(git rev-parse --short HEAD); [ -z "$(git status --porcelain)" ] || sha="$sha-dirty"
dest=$Q/builds/$sha
env -i HOME="$HOME" PATH="$(dirname "$node_bin"):/usr/bin:/bin" TMPDIR="${TMPDIR:-/tmp}" NEXT_TELEMETRY_DISABLED=1 "$node_bin" node_modules/next/dist/bin/next build
out="$wt/.next/standalone"; [ -f "$out/server.js" ]
rm -f "$out/.env"; rm -rf "$dest"; cp -R "$out" "$dest"
rm -rf "$dest/.next/static" "$dest/public"; cp -R "$wt/.next/static" "$dest/.next/static"
[ ! -d "$wt/public" ] || cp -R "$wt/public" "$dest/public"
mkdir -p "$dest/content/v2/pilot"; cp "$wt"/content/v2/pilot/*.json "$dest/content/v2/pilot/"
echo "$dest"
