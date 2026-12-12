#!/bin/bash
# Phase 10-A TD-87 (LOCAL ONLY): the owner's production publish ENVELOPE for the NEXT package, end to end, without the owner's
# key. envelope-tool.ts (docs/v2-phase09b/batch3) writes it, openssl signs it exactly as owner-envelope.sh does but with a
# THROW-AWAY Ed25519 key generated here, envelope-tool verifies it, then publishProduction runs it inside one transaction
# that is always rolled back (tools/prod-publish-check.ts) on a disposable database where only the pilot is published.
#   new tool  (this tree): manifestDigests = recorded + new = [758206a9, 7eddf1cb] -> published:25
#   batch-3 tool (commit b60556aa, before the TD-87 fix): [7eddf1cb] only -> refused:approval_mismatch (the defect)
#   new tool, pilot package (batch-3 case): [758206a9] (unchanged behaviour)
#
#   bash docs/v2-phase10a/rehearsal/owner-kit-check.sh <abs new out dir>
# Receipt <out>/exit; steps <out>/steps.tsv.
set -uo pipefail; umask 077
OUT=${1:?out dir}; [ ! -e "$OUT" ] || { echo "out dir exists" >&2; exit 2; }
NEW=$(cd "$(dirname "$0")/../../.." && pwd); T=$NEW/docs/v2-phase10a/rehearsal/tools; T09=$NEW/docs/v2-phase09a1/release/tools
OLD=${OLD:-/Users/Apple/.codex/worktrees/teka-v2-p10a-rehearsal-91922b75/teka_edu}
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
PILOT=$EV/phase09a1/release/pilot-package-bd220d6a/release
PGATE=$EV/phase09a1/freeze-final-11/audio-gate-pilot.json; PSTATE=$EV/phase09a1/freeze-final-11/acceptance-state.json
SEPT=$EV/phase10a/content/release/package-sept-rest/release
SGATE=$EV/phase10a/content/freeze-p10a-1/audio-gate.json; SSTATE=$EV/phase10a/content/freeze-p10a-1/acceptance-state.json
DB=teka_test_p09a2_p10a_kit; OP="FICTIF operateur 09-A.2"; SYSID=7000000000000000001
NODE=/Users/Apple/.nvm/versions/node/v24.23.0/bin/node; OPENSSL=/opt/homebrew/bin/openssl
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
mkdir -p "$OUT"; : > "$OUT/steps.tsv"
OLDTOOL=$NEW/docs/v2-phase09b/batch3/envelope-tool.b60556aa-tmp.ts
cleanup() { rm -f "$OLDTOOL"; chmod -R u+w "$OUT/store" 2>/dev/null; }
trap cleanup EXIT
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1; set +a
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres"
MIG=$("$NODE" -e 'const u=new URL(process.argv[1]);u.username="teka_migrator";u.password=process.env.TEKA_DB_MIGRATOR_PASSWORD;u.pathname="/"+process.argv[2];console.log(u.toString())' "${DATABASE_ADMIN_URL%/*}/x" $DB)
fails=0
step() { local v=PASS; [ "$2" = "$3" ] || { v=FAIL; fails=$((fails+1)); }; printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$v" "$(date -u +%FT%TZ)" >> "$OUT/steps.tsv"; }
TSX() { "$NODE" "$NEW/node_modules/.bin/tsx" "$@"; }
J() { python3 -I -c 'import json,sys; d=json.loads(sys.stdin.read().strip().splitlines()[-1].split("] ",1)[-1]); print(eval(sys.argv[1],{},{"d":d}))' "$1"; }

# database: 91922b75 state, pilot published through the rehearsal operator (test envelope), both manifests in the store
TSX "$T09/rig.ts" drop $DB > "$OUT/drop-before.json" 2>&1
(cd "$OLD" && "$NODE" node_modules/.bin/tsx docs/v2-phase09a1/release/tools/rig.ts create $DB) > "$OUT/create.json" 2>&1; step db-create 0 $?
S=$OUT/store; mkdir -p "$S"
for p in "$PILOT" "$SEPT"; do TSX "$NEW/scripts/v2/package-builder/cli.ts" install --package "$p" --store "$S" >> "$OUT/install.jsonl" 2>&1; done; chmod a-w "$S"
dry=$(cd "$NEW" && TSX scripts/operator/v2-release.ts publish --operator "$OP" --package "$PILOT" --audio-gate "$PGATE" --audio-state "$PSTATE" 2>&1)
env=$(TSX "$T09/rig.ts" envelope "$OUT/keys" pilot $DB publish "$(echo "$dry" | J 'd["subjectSha256"]')" "$(echo "$dry" | J 'd["mediaManifestSha256"]')" "$(echo "$dry" | J 'd["audioGateSha256"]')")
(cd "$NEW" && TEKA_ENV=test NODE_ENV=test TEKA_V2_RELEASE_EXERCISE=local_rehearsal_only DATABASE_MIGRATOR_URL="$MIG" TEKA_V2_APPROVER_KEY_SHA256="$(echo "$env" | J 'd["pin"]')" \
  python3 -I "$T09/pty-confirm.py" "publish $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts publish --operator "$OP" --package "$PILOT" --audio-gate "$PGATE" --audio-state "$PSTATE" \
    --media-store "$S" --database $DB --execute --approval "$(echo "$env" | J 'd["approval"]')" --signature "$(echo "$env" | J 'd["signature"]')" --approver-key "$(echo "$env" | J 'd["key"]')") > "$OUT/op-pilot.log" 2>&1
step pilot-published 24 "$(tr -d '\r' < "$OUT/op-pilot.log" | grep '"action":"publish"' | J 'sum(r["status"]=="published" for r in d["results"])')"

# throw-away key, as owner-approver-key.sh makes the owner's (never the owner's key)
K=$OUT/throwaway-key; mkdir -p "$K"
"$OPENSSL" genpkey -algorithm ed25519 -out "$K/key.pem" 2>/dev/null && "$OPENSSL" pkey -in "$K/key.pem" -pubout -out "$K/pub.pem"; step throwaway-key 0 $?
PIN=$("$OPENSSL" pkey -pubin -in "$K/pub.pem" -outform DER | shasum -a 256 | cut -d' ' -f1)
git -C "$NEW" show b60556aa:docs/v2-phase09b/batch3/envelope-tool.ts > "$OLDTOOL"
# kit <name> <tool> <package> <gate> <state>: write, sign (openssl pkeyutl -rawin, base64), verify, as owner-envelope.sh
kit() {
  local name=$1 tool=$2 pkg=$3 g=$4 st=$5 d=$OUT/kit-$1
  (cd "$NEW" && TSX "$tool" write publish "$d" --operator proprietaire-teka --approved-by "FICTIF proprietaire (cle jetable)" --reference "FICTIF-TD87-$name" \
     --system-identifier $SYSID --actor-user-id 00000000-0000-4000-8000-000000000001 --package "$pkg" --audio-gate "$g" --audio-state "$st") > "$OUT/kit-$name-write.log" 2>&1
  "$OPENSSL" pkeyutl -sign -inkey "$K/key.pem" -rawin -in "$d/approval.json" -out "$d/.sig.bin" && base64 -i "$d/.sig.bin" > "$d/approval.sig" && rm -f "$d/.sig.bin" && cp "$K/pub.pem" "$d/approver.pem"
  (cd "$NEW" && TSX "$tool" verify publish "$d" --operator proprietaire-teka --system-identifier $SYSID --pin "$PIN" --package "$pkg" --audio-gate "$g" --audio-state "$st") > "$OUT/kit-$name-verify.log" 2>&1
  step "kit-$name-verified" True "$(grep '"verified"' "$OUT/kit-$name-verify.log" | J 'd["verified"]' 2>/dev/null || echo no)"
  step "kit-$name-digests" "$6" "$(python3 -I -c 'import json,sys; print(",".join(x[:8] for x in json.load(open(sys.argv[1]))["manifestDigests"]))' "$d/approval.json")"
}
kit sept-new "$NEW/docs/v2-phase09b/batch3/envelope-tool.ts" "$SEPT" "$SGATE" "$SSTATE" 758206a9,7eddf1cb
kit sept-batch3 "$OLDTOOL" "$SEPT" "$SGATE" "$SSTATE" 7eddf1cb
# the fixed tool's offline verify refuses the batch-3 list for this package (review MINOR 1)
(cd "$NEW" && TSX docs/v2-phase09b/batch3/envelope-tool.ts verify publish "$OUT/kit-sept-batch3" --operator proprietaire-teka --system-identifier $SYSID --pin "$PIN" --package "$SEPT" --audio-gate "$SGATE" --audio-state "$SSTATE") > "$OUT/kit-sept-batch3-verify-new.log" 2>&1
step kit-sept-batch3-new-verify-refuses 2 $?
kit pilot-new "$NEW/docs/v2-phase09b/batch3/envelope-tool.ts" "$PILOT" "$PGATE" "$PSTATE" 758206a9
(cd "$NEW" && KIT_DIRS="sept-new=$OUT/kit-sept-new,sept-batch3=$OUT/kit-sept-batch3" DATABASE_MIGRATOR_URL="$MIG" TSX "$T/prod-publish-check.ts" "$OUT/prodkeys" "$SEPT" "$SGATE" "$SSTATE" "$S") > "$OUT/prod-publish-check.log" 2>&1
step prod-kit-sept-new published:25 "$(grep '"case":"kit-sept-new"' "$OUT/prod-publish-check.log" | J 'd["outcome"]')"
step prod-kit-sept-batch3 refused:approval_mismatch "$(grep '"case":"kit-sept-batch3"' "$OUT/prod-publish-check.log" | J 'd["outcome"]')"
step nothing-written 24 "$("$NODE" -e 'const pg=require(process.argv[2]);const c=new pg.Client({connectionString:process.argv[1]});c.connect().then(()=>c.query("select count(*)::int n from teka_v2_pilot.lesson_edition")).then(r=>{console.log(r.rows[0].n);return c.end()})' "${DATABASE_ADMIN_URL%/*}/$DB" "$NEW/node_modules/pg")"
[ "${KEEP_DB:-0}" = 1 ] || TSX "$T09/rig.ts" drop $DB > "$OUT/drop.json" 2>&1
echo "exit=$fails fails=$fails steps=$(wc -l < "$OUT/steps.tsv" | tr -d ' ') new=$(git -C "$NEW" rev-parse HEAD) at=$(date -u +%FT%TZ)" > "$OUT/exit"; exit $(( fails > 0 ? 1 : 0 ))
