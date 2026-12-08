#!/bin/bash
# P07A local checks (no database): typecheck, lint, full unit suite. One log per step; receipt lists exits.
R=$1
WT=$(cd "$(dirname "$0")/../../.." && pwd -P)
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
cd "$WT"
{ git rev-parse HEAD; git status --short; } > "$R/head.txt"
: > "$R/receipt.txt"
npm run -s typecheck > "$R/typecheck.log" 2>&1; echo "typecheck exit=$?" >> "$R/receipt.txt"
npm run -s lint > "$R/lint.log" 2>&1; echo "lint exit=$?" >> "$R/receipt.txt"
npm run -s test:unit > "$R/unit.log" 2>&1; echo "unit exit=$?" >> "$R/receipt.txt"
echo "done at=$(date -u +%FT%TZ)" >> "$R/receipt.txt"
