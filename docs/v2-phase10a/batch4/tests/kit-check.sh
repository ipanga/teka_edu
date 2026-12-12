#!/bin/bash
# Teka Edu Phase 10-A, batch 4 (TD-93), LOCAL ONLY: end-to-end test of the ACTUAL owner script owner-envelope-b4.sh, with
# DISPOSABLE credentials. Never the owner's key, never ssh, never production.
#   - a throw-away Ed25519 key generated here (marked THROWAWAY-TEST-KEY), passed through the TEST-ONLY variables;
#   - the production manifest read replaced by the TEST-ONLY command, which runs the SAME query on a disposable database
#     (teka_test_p09a2_p10a_b4kit, pilot published with the 91922b75 code, as owner-kit-check.sh);
#   - the kit runs from a throw-away clone of this commit (detached; each record variant is a local test commit there);
#   - the produced envelope is run through verifyProductionApproval + publishProduction in a ROLLED-BACK transaction
#     (docs/v2-phase10a/rehearsal/tools/prod-publish-check.ts), as kit-r3 of the TD-87 rehearsal.
#   [RELEASE_SHA=<40 hex>] [PKG_DIR=<package dir>] bash docs/v2-phase10a/batch4/tests/kit-check.sh <abs new out dir>
# RELEASE_SHA: the commit whose kit and release-record.conf are tested (default: this checkout's HEAD). Every value the
# envelope must carry (package, new manifest, gate, state, counts) is read from THAT commit's record, never from here.
# PKG_DIR: the package directory named by that record (default: the Sept-rest r5 package of the 10-A freeze).
# Receipt <out>/exit; steps <out>/steps.tsv (name, expected, actual, PASS/FAIL, UTC).
set -uo pipefail; umask 077
OUT=${1:?out dir}; case "$OUT" in /*) ;; *) echo "absolute out dir" >&2; exit 2 ;; esac
[ ! -e "$OUT" ] || { echo "out dir exists" >&2; exit 2; }
NEW=$(cd "$(dirname "$0")/../../../.." && pwd -P)
[ -z "$(git -C "$NEW" status --porcelain --untracked-files=all | grep -vxF '?? node_modules')" ] || { echo "commit the kit first: the test runs the committed kit" >&2; exit 2; }
BASE=$(git -C "$NEW" rev-parse --verify "${RELEASE_SHA:-HEAD}^{commit}") || { echo "unknown RELEASE_SHA" >&2; exit 2; }
recv() { git -C "$NEW" show "$BASE:docs/v2-phase10a/batch4/release-record.conf" | grep -E "^$1=" | cut -d= -f2-; }
OLD=${OLD:-}   # a 91922b75 tree for rig.ts create; default: a throw-away clone made below
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
PILOT=$EV/phase09a1/release/pilot-package-bd220d6a/release
PGATE=$EV/phase09a1/freeze-final-11/audio-gate-pilot.json; PSTATE=$EV/phase09a1/freeze-final-11/acceptance-state.json
SEPT=${PKG_DIR:-$EV/phase10a/content-r2/release/package-sept-rest-r5/release}
SGATE=$(recv AUDIO_GATE); SSTATE=$(recv AUDIO_STATE)
PM=758206a9e8495afb3c141ad42d12e64024f5da1b64f58598a0f4ad3cf69fc8c4; NM=$(recv NEW_MANIFEST_SHA256)
SUBJ=$(recv PACKAGE_SHA256); GATESHA=$(recv AUDIO_GATE_SHA256); NED=$(recv EDITIONS); RSTATUS=$(recv STATUS)
PROD_PIN=5da1211d048d013397342d6182c1696c4aa9563e00b81d43374f7e39e5cdcb81
FB=fbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfb   # FICTIF backup receipt digest (test only)
IMG=${IMG:-teka-audio-prep:07b}   # a local Debian image with bash, coreutils, tar, python3 (run with --network none)
DB=teka_test_p09a2_p10a_b4kit; OP="FICTIF operateur 09-A.2"
NODE=/Users/Apple/.nvm/versions/node/v24.23.0/bin/node; OPENSSL=/opt/homebrew/bin/openssl
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
T09=$NEW/docs/v2-phase09a1/release/tools; TR=$NEW/docs/v2-phase10a/rehearsal/tools
mkdir -p "$OUT"; : > "$OUT/steps.tsv"
if [ -z "$OLD" ]; then
  OLD=$OUT/tree-91922b75
  git clone -q --shared --no-checkout "$NEW" "$OLD" && git -C "$OLD" checkout -q --detach 91922b753d8dac55d56b9dba1085733b1e2eaada \
    && ln -s "$(cd "$NEW/node_modules" && pwd -P)" "$OLD/node_modules" || { echo "cannot make the 91922b75 clone" >&2; exit 2; }
fi
fails=0
step() { local v=PASS; [ "$2" = "$3" ] || { v=FAIL; fails=$((fails+1)); }; printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$v" "$(date -u +%FT%TZ)" >> "$OUT/steps.tsv"; }
TSX() { "$NODE" "$NEW/node_modules/.bin/tsx" "$@"; }
J() { python3 -I -c 'import json,sys; d=json.loads(sys.stdin.read().strip().splitlines()[-1].split("] ",1)[-1]); print(eval(sys.argv[1],{},{"d":d}))' "$1"; }
CID=""
cleanup() { chmod -R u+w "$OUT/store" 2>/dev/null; [ -z "$CID" ] || docker rm -f "$CID" >/dev/null 2>&1; }
trap cleanup EXIT
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1; set +a
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres"
MIG=$("$NODE" -e 'const u=new URL(process.argv[1]);u.username="teka_migrator";u.password=process.env.TEKA_DB_MIGRATOR_PASSWORD;u.pathname="/"+process.argv[2];console.log(u.toString())' "${DATABASE_ADMIN_URL%/*}/x" $DB)

# ---- A. disposable database: 91922b75 state, pilot published (rehearsal envelope), both manifests in a read-only store
TSX "$T09/rig.ts" drop $DB > "$OUT/drop-before.json" 2>&1
(cd "$OLD" && "$NODE" node_modules/.bin/tsx docs/v2-phase09a1/release/tools/rig.ts create $DB) > "$OUT/create.json" 2>&1; step db-create 0 $?
S=$OUT/store; mkdir -p "$S"
for p in "$PILOT" "$SEPT"; do TSX "$NEW/scripts/v2/package-builder/cli.ts" install --package "$p" --store "$S" >> "$OUT/install.jsonl" 2>&1; done; chmod a-w "$S"
dry=$(cd "$NEW" && TSX scripts/operator/v2-release.ts publish --operator "$OP" --package "$PILOT" --audio-gate "$PGATE" --audio-state "$PSTATE" 2>&1)
env=$(TSX "$T09/rig.ts" envelope "$OUT/rehearsal-keys" pilot $DB publish "$(echo "$dry" | J 'd["subjectSha256"]')" "$(echo "$dry" | J 'd["mediaManifestSha256"]')" "$(echo "$dry" | J 'd["audioGateSha256"]')")
(cd "$NEW" && TEKA_ENV=test NODE_ENV=test TEKA_V2_RELEASE_EXERCISE=local_rehearsal_only DATABASE_MIGRATOR_URL="$MIG" TEKA_V2_APPROVER_KEY_SHA256="$(echo "$env" | J 'd["pin"]')" \
  python3 -I "$T09/pty-confirm.py" "publish $DB" -- "$NODE" node_modules/.bin/tsx scripts/operator/v2-release.ts publish --operator "$OP" --package "$PILOT" --audio-gate "$PGATE" --audio-state "$PSTATE" \
    --media-store "$S" --database $DB --execute --approval "$(echo "$env" | J 'd["approval"]')" --signature "$(echo "$env" | J 'd["signature"]')" --approver-key "$(echo "$env" | J 'd["key"]')") > "$OUT/op-pilot.log" 2>&1
step pilot-published 24 "$(tr -d '\r' < "$OUT/op-pilot.log" | grep '"action":"publish"' | J 'sum(r["status"]=="published" for r in d["results"])')"

# ---- B. TEST-ONLY inputs: throw-away key, mock commands
K=$OUT/throwaway-key; mkdir -p "$K"
"$OPENSSL" genpkey -algorithm ed25519 -out "$K/approver-ed25519.key.pem" 2>/dev/null && "$OPENSSL" pkey -in "$K/approver-ed25519.key.pem" -pubout -out "$K/approver-ed25519.pub.pem"; step throwaway-key 0 $?
TPIN=$("$OPENSSL" pkey -pubin -in "$K/approver-ed25519.pub.pem" -outform DER | shasum -a 256 | cut -d' ' -f1); echo "$TPIN" > "$K/pin.txt"
echo "THROW-AWAY TEST KEY generated by kit-check.sh $(date -u +%FT%TZ); never valid in production" > "$K/THROWAWAY-TEST-KEY"
# The account id file, as the owner creates it (README 1b): copied from the batch-3 production envelope pub-1 without
# printing it (the kit cross-checks the file against pub-1). Mode 600, owned by this user.
P1=$EV/phase09b-prod/batch3/input/pub-1/approval.json
( umask 077; python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["actorUserId"])' "$P1" > "$K/actor-user-id" ); chmod 600 "$K/actor-user-id"
step actor-file-mode 600 "$(stat -f %Lp "$K/actor-user-id")"
step throwaway-pin-not-production 1 "$([ "$TPIN" != "$PROD_PIN" ] && echo 1 || echo 0)"
M=$OUT/mock; mkdir -p "$M"
# The manifest read, test-only: the SAME select as production, on the disposable database (admin URL from cluster.env).
cat > "$M/db-list.sh" <<EOF
#!/bin/bash
set -euo pipefail
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1; set +a
psql -X -w -At -d "\${DATABASE_ADMIN_URL%/*}/$DB" -c 'select distinct media_manifest_sha256 from teka_v2_release.edition_approval order by 1'
EOF
printf 'cal-1\npub-1\ninv-1\nact-ro-1\nact-on-1\npub-3\nEND-OF-LIST\n' > "$M/web-names.txt"
step mock-db-list "$PM" "$(bash "$M/db-list.sh" 2>&1)"

# ---- C. throw-away clone of this commit; record variants as local test commits
C=$OUT/tree
git clone -q --shared --no-checkout "$NEW" "$C" && git -C "$C" checkout -q --detach "$BASE" && ln -s "$(cd "$NEW/node_modules" && pwd -P)" "$C/node_modules"; step clone 0 $?
F=$OUT/fixtures; mkdir -p "$F"
cp "$SGATE" "$F/gate-tampered.json"; printf ' ' >> "$F/gate-tampered.json"
REC=docs/v2-phase10a/batch4/release-record.conf
variant() { # label sed-script -> prints the SHA of a test commit on top of BASE
  git -C "$C" checkout -q --detach "$BASE" && sed -i '' -e "$2" "$C/$REC" && git -C "$C" -c user.name=kit-test -c user.email=kit-test@localhost commit -q -am "TEST ONLY: record variant $1" && git -C "$C" rev-parse HEAD
}
# The record as committed at BASE when it is frozen (the real freeze); otherwise a test commit that only freezes it.
if [ "$RSTATUS" = frozen ]; then FROZEN=$BASE; else FROZEN=$(variant frozen 's/^STATUS=.*/STATUS=frozen/'); fi
CANDIDATE=$(variant candidate 's/^STATUS=.*/STATUS=candidate/')
step record-at-base-status frozen "$RSTATUS"
# Production-mode library checks on the REAL record (no key, no network): tree, record, package and audio of FROZEN.
git -C "$C" checkout -q --detach "$FROZEN"
(cd "$C" && bash -c 'set -euo pipefail; source docs/v2-phase10a/batch4/lib-b4.sh; b4_tree "$1"; b4_record; b4_package "$2"; b4_audio; echo "LIB-OK $REC_PACKAGE_SHA256 $REC_NEW_MANIFEST $REC_MEDIA_FILES $REC_EDITIONS $REC_AUDIO_GATE_SHA256"' _ "$FROZEN" "$SEPT") > "$OUT/lib-production-checks.log" 2>&1
step lib-production-checks-real-record "LIB-OK $SUBJ $NM $(recv MEDIA_FILES) $NED $GATESHA" "$(tail -1 "$OUT/lib-production-checks.log")"
GTAMP=$(variant gate-tampered "s/^STATUS=.*/STATUS=frozen/; s#^AUDIO_GATE=.*#AUDIO_GATE=$F/gate-tampered.json#")
GPILOT=$(variant gate-pilot "s/^STATUS=.*/STATUS=frozen/; s#^AUDIO_GATE=.*#AUDIO_GATE=$PGATE#; s/^AUDIO_GATE_SHA256=.*/AUDIO_GATE_SHA256=5410343c0b24bf9af290fb3fc6e5235b9c0dc01b6a155b4fcf1fddd764d73ff5/; s#^AUDIO_STATE=.*#AUDIO_STATE=$PSTATE#; s/^AUDIO_STATE_SHA256=.*/AUDIO_STATE_SHA256=01290627f4ffd16b931ba26ad63a4bd90ed49a28833259f89cff2efeae03017e/")
GSTATE=$(variant state-other "s/^STATUS=.*/STATUS=frozen/; s#^AUDIO_STATE=.*#AUDIO_STATE=$PSTATE#; s/^AUDIO_STATE_SHA256=.*/AUDIO_STATE_SHA256=01290627f4ffd16b931ba26ad63a4bd90ed49a28833259f89cff2efeae03017e/")
TWOREQ=$(variant two-required "s/^STATUS=.*/STATUS=frozen/; s/^PUBLISHED_MANIFESTS_REQUIRED=.*/PUBLISHED_MANIFESTS_REQUIRED=0000000000000000000000000000000000000000000000000000000000000001,$PM/")
ACTREC=$(variant actor-in-record "s/^STATUS=.*/STATUS=frozen/; \$a\\
ACTOR_USER_ID=00000000-0000-4000-8000-000000000001
")
GSHA=$(variant gate-sha-wrong "s/^STATUS=.*/STATUS=frozen/; s/^AUDIO_GATE_SHA256=.*/AUDIO_GATE_SHA256=5410343c0b24bf9af290fb3fc6e5235b9c0dc01b6a155b4fcf1fddd764d73ff5/")
for v in "$FROZEN" "$CANDIDATE" "$GTAMP" "$GPILOT" "$GSTATE" "$GSHA" "$TWOREQ" "$ACTREC"; do [[ "$v" =~ ^[0-9a-f]{40}$ ]]; done; step variants-committed 0 $?
KIT=$C/docs/v2-phase10a/batch4/owner-envelope-b4.sh
KOUT=$OUT/kit-out
# run <label> <tree sha> <stdin> [VAR=value ...] -- <kit args...>: the ACTUAL owner script, test-only variables set
run() {
  local label=$1 at=$2 typed=$3; shift 3
  local envs=(TEKA_B4_TEST_ONLY_KEY_DIR="$K" TEKA_B4_TEST_ONLY_PIN="$TPIN" TEKA_B4_TEST_ONLY_MANIFEST_CMD="bash $M/db-list.sh"
              TEKA_B4_TEST_ONLY_WEB_NAMES_CMD="cat $M/web-names.txt" TEKA_B4_TEST_ONLY_OUT="$KOUT")
  while [ "$1" != -- ]; do envs+=("$1"); shift; done; shift
  git -C "$C" checkout -q --detach "$at"
  # --backup-sha256 first: a case may override it later on the line (the last value wins)
  if [ "$typed" = "<EOF>" ]; then env "${envs[@]}" bash "$KIT" --backup-sha256 "$FB" "$@" < /dev/null > "$OUT/run-$label.log" 2>&1
  else printf '%s\n' "$typed" | env "${envs[@]}" bash "$KIT" --backup-sha256 "$FB" "$@" > "$OUT/run-$label.log" 2>&1; fi
  echo $?
}
# refused <label> <expected stderr substring> <tree sha> <stdin> [VAR=value ...] -- <args>: exit 3 + reason + nothing left behind
refused() {
  local label=$1 why=$2; shift 2
  local rc; rc=$(run "$label" "$@")
  step "refuse-$label-exit" 3 "$rc"
  step "refuse-$label-reason" 1 "$(grep -qF -- "$why" "$OUT/run-$label.log" && echo 1 || echo 0)"
  step "refuse-$label-no-staging" 0 "$(find "$KOUT/input" -maxdepth 1 -name '.staging-*' 2>/dev/null | wc -l | tr -d ' ')"
}
A=(--release "$FROZEN" --package "$SEPT")

# ---- D. the good envelope (pub-2), then the production verifier
rc=$(run ok-pub2 "$FROZEN" 758206a9 -- "${A[@]}" --name pub-2); step ok-pub2-exit 0 "$rc"
E2=$KOUT/input/pub-2
step ok-pub2-files 4 "$(ls "$E2" 2>/dev/null | grep -cxE 'approval\.json|approval\.sig|approver\.pem|b4-receipt\.json')"
step ok-pub2-digests "$PM,$NM" "$(python3 -I -c 'import json,sys; print(",".join(json.load(open(sys.argv[1]))["manifestDigests"]))' "$E2/approval.json" 2>&1)"
step ok-pub2-subject "$SUBJ" "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["subjectSha256"])' "$E2/approval.json" 2>&1)"
step ok-pub2-gate "$GATESHA" "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["audioGateSha256"])' "$E2/approval.json" 2>&1)"
step ok-pub2-reference "FICTIF-TEST-P10A-B4-pub-2-$(date -u +%Y%m%d)" "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["approvalReference"])' "$E2/approval.json" 2>&1)"
step ok-pub2-approvedby "FICTIF propriétaire (clé jetable de TEST)" "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["approvedBy"])' "$E2/approval.json" 2>&1)"
step ok-pub2-receipt-release "$FROZEN" "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["release"])' "$E2/b4-receipt.json" 2>&1)"
step ok-pub2-receipt-backup "$FB" "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["backupCiphertextSha256"])' "$E2/b4-receipt.json" 2>&1)"
# operator, cluster and actor equal the batch-3 production envelope pub-1 (which production accepted), not only themselves
P1=$EV/phase09b-prod/batch3/input/pub-1/approval.json
for k in operator clusterSystemIdentifier; do
  step "ok-pub2-$k-as-pub1" "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$P1" $k)" "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$E2/approval.json" $k)"
done
step ok-pub2-actor-crosschecked 1 "$(grep -c "égal à celui de l'enveloppe pub-1" "$OUT/run-ok-pub2.log")"
# the account id is compared, never written to the evidence (steps record equal/differ only)
step ok-pub2-actor-equals-file equal "$(python3 -I -c 'import json,sys; print("equal" if json.load(open(sys.argv[1]))["actorUserId"] == open(sys.argv[2]).read().strip() else "differ")' "$E2/approval.json" "$K/actor-user-id")"
step ok-pub2-actor-equals-pub1 equal "$(python3 -I -c 'import json,sys; print("equal" if json.load(open(sys.argv[1]))["actorUserId"] == json.load(open(sys.argv[2]))["actorUserId"] else "differ")' "$E2/approval.json" "$P1")"
step record-has-no-actor 0 "$(git -C "$NEW" show "$BASE:docs/v2-phase10a/batch4/release-record.conf" | grep -c ACTOR_USER_ID)"
step ok-pub2-confirmation-answer-not-shown 0 "$(grep -c 'attendu : 758206a9' "$OUT/run-ok-pub2.log")"
step ok-pub2-ledger 1 "$(cut -f1 "$KOUT/approval-references.tsv" 2>/dev/null | grep -cxF pub-2)"
step ok-pub2-verified-by-kit 1 "$(grep -c '"verified":true' "$OUT/run-ok-pub2.log")"
step ok-pub2-signature-openssl 0 "$(base64 -D -i "$E2/approval.sig" -o "$OUT/pub2.sig.bin" && "$OPENSSL" pkeyutl -verify -pubin -inkey "$E2/approver.pem" -rawin -in "$E2/approval.json" -sigfile "$OUT/pub2.sig.bin" > /dev/null 2>&1; echo $?)"

# A list the kit accepts but production does not record (a manifest that is not in the database): signed, then refused
# by production at execute. Shows that the signed list is bound to the database state at execute, not only at signing.
printf '%s\n%s\n' 0000000000000000000000000000000000000000000000000000000000000001 "$PM" > "$M/list-extra.txt"
rc=$(run stale-list-pub4 "$FROZEN" 00000000,758206a9 TEKA_B4_TEST_ONLY_MANIFEST_CMD="cat $M/list-extra.txt" -- "${A[@]}" --name pub-4); step stale-list-pub4-signed 0 "$rc"

(cd "$NEW" && KIT_DIRS="b4-pub2=$E2,b4-stale-list-pub4=$KOUT/input/pub-4" DATABASE_MIGRATOR_URL="$MIG" TSX "$TR/prod-publish-check.ts" "$OUT/prodkeys" "$SEPT" "$SGATE" "$SSTATE" "$S") > "$OUT/prod-publish-check.log" 2>&1
step prod-b4-pub2 "published:$NED" "$(grep '"case":"kit-b4-pub2"' "$OUT/prod-publish-check.log" | J 'd["outcome"]')"
step prod-b4-stale-list-pub4 refused:approval_mismatch "$(grep '"case":"kit-b4-stale-list-pub4"' "$OUT/prod-publish-check.log" | J 'd["outcome"]')"
step prod-rehearsal-recorded-plus-new "published:$NED" "$(grep '"case":"recorded-plus-new"' "$OUT/prod-publish-check.log" | J 'd["outcome"]')"
step nothing-written 24 "$("$NODE" -e 'const pg=require(process.argv[2]);const c=new pg.Client({connectionString:process.argv[1]});c.connect().then(()=>c.query("select count(*)::int n from teka_v2_pilot.lesson_edition")).then(r=>{console.log(r.rows[0].n);return c.end()})' "${DATABASE_ADMIN_URL%/*}/$DB" "$NEW/node_modules/pg")"

# ---- E. refusals (exit 3, the stated reason, no envelope directory)
# stale release reference
PARENT=$(git -C "$C" rev-parse "$FROZEN^")
refused stale-release-parent "référence de version périmée" "$FROZEN" 758206a9 -- --release "$PARENT" --package "$SEPT" --name pub-5
refused stale-release-tree-ahead "référence de version périmée" "$CANDIDATE" 758206a9 -- "${A[@]}" --name pub-5
refused release-short-sha "SHA complet" "$FROZEN" 758206a9 -- --release "${FROZEN:0:12}" --package "$SEPT" --name pub-5
refused release-unknown "inconnu" "$FROZEN" 758206a9 -- --release 0123456789abcdef0123456789abcdef01234567 --package "$SEPT" --name pub-5
refused record-not-frozen "pas gelé" "$CANDIDATE" 758206a9 -- --release "$CANDIDATE" --package "$SEPT" --name pub-5
git -C "$C" checkout -q --detach "$FROZEN"; echo "local edit" >> "$C/README.md"
rc=$(printf '758206a9\n' | env TEKA_B4_TEST_ONLY_KEY_DIR="$K" TEKA_B4_TEST_ONLY_PIN="$TPIN" TEKA_B4_TEST_ONLY_MANIFEST_CMD="bash $M/db-list.sh" TEKA_B4_TEST_ONLY_WEB_NAMES_CMD="cat $M/web-names.txt" TEKA_B4_TEST_ONLY_OUT="$KOUT" bash "$KIT" --backup-sha256 "$FB" "${A[@]}" --name pub-5 > "$OUT/run-dirty-tracked.log" 2>&1; echo $?)
step refuse-dirty-tracked-exit 3 "$rc"; step refuse-dirty-tracked-reason 1 "$(grep -qF "n'est pas propre" "$OUT/run-dirty-tracked.log" && echo 1 || echo 0)"
git -C "$C" checkout -q -- README.md; touch "$C/docs/v2-phase10a/batch4/untracked.txt"
rc=$(printf '758206a9\n' | env TEKA_B4_TEST_ONLY_KEY_DIR="$K" TEKA_B4_TEST_ONLY_PIN="$TPIN" TEKA_B4_TEST_ONLY_MANIFEST_CMD="bash $M/db-list.sh" TEKA_B4_TEST_ONLY_WEB_NAMES_CMD="cat $M/web-names.txt" TEKA_B4_TEST_ONLY_OUT="$KOUT" bash "$KIT" --backup-sha256 "$FB" "${A[@]}" --name pub-5 > "$OUT/run-dirty-untracked.log" 2>&1; echo $?)
step refuse-dirty-untracked-exit 3 "$rc"; step refuse-dirty-untracked-reason 1 "$(grep -qF "n'est pas propre" "$OUT/run-dirty-untracked.log" && echo 1 || echo 0)"
rm -f "$C/docs/v2-phase10a/batch4/untracked.txt"
# changed package
cp -cR "$SEPT" "$F/pkg-json-changed" && printf ' ' >> "$F/pkg-json-changed/package.json"
cp -cR "$SEPT" "$F/pkg-media-changed" && f1=$(ls "$F/pkg-media-changed" | grep -E '^[0-9a-f]{64}\.webp$' | head -1) && chmod u+w "$F/pkg-media-changed/$f1" && printf 'x' >> "$F/pkg-media-changed/$f1"
cp -cR "$SEPT" "$F/pkg-extra-file" && echo x > "$F/pkg-extra-file/notes.txt"
refused package-json-changed "paquet modifié" "$FROZEN" 758206a9 -- --release "$FROZEN" --package "$F/pkg-json-changed" --name pub-5
refused package-media-changed "média modifié" "$FROZEN" 758206a9 -- --release "$FROZEN" --package "$F/pkg-media-changed" --name pub-5
refused package-extra-file "entrées inattendues" "$FROZEN" 758206a9 -- --release "$FROZEN" --package "$F/pkg-extra-file" --name pub-5
refused package-is-pilot "paquet modifié" "$FROZEN" 758206a9 -- --release "$FROZEN" --package "$PILOT" --name pub-5
# missing / wrong production manifest list
printf '%s\n' 0000000000000000000000000000000000000000000000000000000000000001 > "$M/list-no-pilot.txt"
printf '%s\n%s\n' "$PM" "$NM" > "$M/list-new-present.txt"
printf '%s\n%s\n' "$PM" 0000000000000000000000000000000000000000000000000000000000000001 > "$M/list-unsorted.txt"
printf '%s\n' "${PM:0:63}" > "$M/list-malformed.txt"
: > "$M/list-empty.txt"
refused list-lacks-second-required "manifeste manquant" "$TWOREQ" 758206a9 -- --release "$TWOREQ" --package "$SEPT" --name pub-5
refused backup-malformed "--backup-sha256" "$FROZEN" 758206a9 -- "${A[@]}" --name pub-5 --backup-sha256 1234
refused list-lacks-pilot "manifeste manquant" "$FROZEN" 00000000 TEKA_B4_TEST_ONLY_MANIFEST_CMD="cat $M/list-no-pilot.txt" -- "${A[@]}" --name pub-5
refused list-new-already-present "déjà enregistré" "$FROZEN" 758206a9,7eddf1cb TEKA_B4_TEST_ONLY_MANIFEST_CMD="cat $M/list-new-present.txt" -- "${A[@]}" --name pub-5
refused list-empty "aucun manifeste" "$FROZEN" "" TEKA_B4_TEST_ONLY_MANIFEST_CMD="cat $M/list-empty.txt" -- "${A[@]}" --name pub-5
refused list-read-fails "impossible" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_MANIFEST_CMD="exit 1" -- "${A[@]}" --name pub-5
refused list-unsorted "non triée" "$FROZEN" 758206a9,00000000 TEKA_B4_TEST_ONLY_MANIFEST_CMD="cat $M/list-unsorted.txt" -- "${A[@]}" --name pub-5
refused list-malformed "mal formée" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_MANIFEST_CMD="cat $M/list-malformed.txt" -- "${A[@]}" --name pub-5
refused list-confirmation-wrong "confirmation différente" "$FROZEN" 758206a8 -- "${A[@]}" --name pub-5
refused list-confirmation-empty "confirmation différente ()" "$FROZEN" "" -- "${A[@]}" --name pub-5
refused list-confirmation-absent "pas de confirmation" "$FROZEN" "<EOF>" -- "${A[@]}" --name pub-5
# incorrect audio gate evidence
refused audio-gate-tampered "preuve de porte audio incorrecte" "$GTAMP" 758206a9 -- --release "$GTAMP" --package "$SEPT" --name pub-5
refused audio-gate-sha-wrong "preuve de porte audio incorrecte" "$GSHA" 758206a9 -- --release "$GSHA" --package "$SEPT" --name pub-5
refused audio-state-other "ne nomme pas cet état" "$GSTATE" 758206a9 -- --release "$GSTATE" --package "$SEPT" --name pub-5
refused audio-gate-of-pilot "envelope-tool write a refusé" "$GPILOT" 758206a9 -- --release "$GPILOT" --package "$SEPT" --name pub-5
step audio-gate-of-pilot-tool-code 1 "$(grep -cE 'REFUSED: audio_' "$OUT/run-audio-gate-of-pilot.log")"
# reused approval reference
refused reuse-pub2-local "déjà utilisée" "$FROZEN" 758206a9 -- "${A[@]}" --name pub-2
printf 'pub-7\tFICTIF-TEST-earlier\t-\t-\t-\n' >> "$KOUT/approval-references.tsv"
refused reuse-ledger-only "dans le registre" "$FROZEN" 758206a9 -- "${A[@]}" --name pub-7
refused reuse-on-web "déjà utilisée sur WEB" "$FROZEN" 758206a9 -- "${A[@]}" --name pub-3
refused reuse-batch3-pub1 "déjà utilisée" "$FROZEN" 758206a9 -- "${A[@]}" --name pub-1
printf 'pub-1\n' > "$M/web-names-truncated.txt"
refused web-list-incomplete "incomplète" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_WEB_NAMES_CMD="cat $M/web-names-truncated.txt" -- "${A[@]}" --name pub-5
refused name-malformed "pub-<N>" "$FROZEN" 758206a9 -- "${A[@]}" --name pub-02
# pin mismatch
refused pin-expected-other "n'est pas la clé attendue" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_PIN=1111111111111111111111111111111111111111111111111111111111111111 -- "${A[@]}" --name pub-5
K2=$OUT/throwaway-key-badpin; cp -R "$K" "$K2"; echo 2222222222222222222222222222222222222222222222222222222222222222 > "$K2/pin.txt"
refused pin-file-differs "diffère de pin.txt" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_KEY_DIR="$K2" -- "${A[@]}" --name pub-5
refused test-pin-is-production "différente de celle de production" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_PIN=$PROD_PIN -- "${A[@]}" --name pub-5
# production mode (no test variable) with a FAKE HOME holding the throw-away key: refused on the pin, before any network
FH=$OUT/fake-home; mkdir -p "$FH/.config"; cp -R "$K" "$FH/.config/teka-v2-approver"
git -C "$C" checkout -q --detach "$FROZEN"
rc=$(printf '758206a9\n' | env -u TEKA_B4_TEST_ONLY_KEY_DIR HOME="$FH" bash "$KIT" --backup-sha256 "$FB" "${A[@]}" --name pub-5 > "$OUT/run-production-mode-throwaway-key.log" 2>&1; echo $?)
step refuse-production-mode-throwaway-key-exit 3 "$rc"
step refuse-production-mode-throwaway-key-reason 1 "$(grep -qF "n'est pas la clé attendue ($PROD_PIN)" "$OUT/run-production-mode-throwaway-key.log" && echo 1 || echo 0)"
step refuse-production-mode-no-network 0 "$(grep -cE "Référence d'approbation|Manifestes enregistrés" "$OUT/run-production-mode-throwaway-key.log")"
# test-mode guards
rc=$(printf '758206a9\n' | env TEKA_B4_TEST_ONLY_KEY_DIR="$K" HOME="$FH" bash "$KIT" --backup-sha256 "$FB" "${A[@]}" --name pub-5 > "$OUT/run-test-vars-partial.log" 2>&1; echo $?)
step refuse-test-vars-partial-exit 3 "$rc"; step refuse-test-vars-partial-reason 1 "$(grep -qF 'incomplètes' "$OUT/run-test-vars-partial.log" && echo 1 || echo 0)"
# the owner account id file (README 1b): missing, wrong mode, symlink, malformed, differing from pub-1; id in the record
ak() { local d=$OUT/throwaway-key-actor-$1; cp -R "$K" "$d"; printf '%s' "$d"; }
KA=$(ak missing); rm "$KA/actor-user-id"
refused actor-file-missing "identifiant du compte absent" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_KEY_DIR="$KA" -- "${A[@]}" --name pub-5
KA=$(ak mode644); chmod 644 "$KA/actor-user-id"
refused actor-file-mode-644 "a le mode 644" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_KEY_DIR="$KA" -- "${A[@]}" --name pub-5
KA=$(ak mode640); chmod 640 "$KA/actor-user-id"
refused actor-file-mode-640 "a le mode 640" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_KEY_DIR="$KA" -- "${A[@]}" --name pub-5
KA=$(ak symlink); mv "$KA/actor-user-id" "$KA/real-id"; ln -s real-id "$KA/actor-user-id"
refused actor-file-symlink "pas un fichier ordinaire" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_KEY_DIR="$KA" -- "${A[@]}" --name pub-5
KA=$(ak upper); tr 'a-f' 'A-F' < "$K/actor-user-id" > "$KA/actor-user-id"; chmod 600 "$KA/actor-user-id"
refused actor-file-uppercase "mal formé" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_KEY_DIR="$KA" -- "${A[@]}" --name pub-5
KA=$(ak twolines); cat "$K/actor-user-id" "$K/actor-user-id" > "$KA/actor-user-id"; chmod 600 "$KA/actor-user-id"
refused actor-file-two-lines "mal formé" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_KEY_DIR="$KA" -- "${A[@]}" --name pub-5
KA=$(ak garbage); echo "not-a-uuid" > "$KA/actor-user-id"; chmod 600 "$KA/actor-user-id"
refused actor-file-garbage "mal formé" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_KEY_DIR="$KA" -- "${A[@]}" --name pub-5
KA=$(ak differs); echo 00000000-0000-4000-8000-000000000001 > "$KA/actor-user-id"; chmod 600 "$KA/actor-user-id"
refused actor-differs-from-signed-pub1 "diffère de celui signé" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_KEY_DIR="$KA" -- "${A[@]}" --name pub-5
refused actor-in-record "ne doit pas contenir ACTOR_USER_ID" "$ACTREC" 758206a9 -- --release "$ACTREC" --package "$SEPT" --name pub-5
K3=$OUT/throwaway-key-unmarked; cp -R "$K" "$K3"; rm "$K3/THROWAWAY-TEST-KEY"
refused test-key-unmarked "THROWAWAY-TEST-KEY" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_KEY_DIR="$K3" -- "${A[@]}" --name pub-5
refused test-key-is-owner-dir "clé du propriétaire est interdit" "$FROZEN" 758206a9 HOME="$FH" TEKA_B4_TEST_ONLY_KEY_DIR="$FH/.config/teka-v2-approver" -- "${A[@]}" --name pub-5
refused test-out-in-production-evidence "sortie interdite" "$FROZEN" 758206a9 TEKA_B4_TEST_ONLY_OUT="$EV/phase10a-prod/batch4-TEST-MUST-NOT-EXIST" -- "${A[@]}" --name pub-5
step test-out-in-production-evidence-not-created 0 "$(ls -d "$EV/phase10a-prod/batch4-TEST-MUST-NOT-EXIST" 2>/dev/null | wc -l | tr -d ' ')"

# no kit log prints the account id
step actor-id-in-no-kit-log 0 "$(grep -lF -f "$K/actor-user-id" "$OUT"/run-*.log 2>/dev/null | wc -l | tr -d ' ')"

# ---- G. the two READ-ONLY remote commands (lib-b4.sh B4_DBREAD / B4_WEBREAD), run locally with stub hostname/psql/ls
RS=$OUT/remote-stubs; mkdir -p "$RS/bin"
printf '#!/bin/bash\necho "${STUB_HOST:?}"\n' > "$RS/bin/hostname"
printf '#!/bin/bash\nprintf "%%s\\n" "$@" > "%s/psql-args.txt"; echo %s\n' "$RS" "$PM" > "$RS/bin/psql"
printf '#!/bin/bash\n[ -z "${STUB_LS_FAIL:-}" ] || exit 2\nif [ "$*" = "-1A /srv/tootiye/production/operator-input" ]; then printf "cal-1\\npub-1\\n"; else /bin/ls "$@"; fi\n' > "$RS/bin/ls"
chmod +x "$RS"/bin/*
DBREAD=$(source "$C/docs/v2-phase10a/batch4/lib-b4.sh"; printf '%s' "$B4_DBREAD"); WEBREAD=$(source "$C/docs/v2-phase10a/batch4/lib-b4.sh"; printf '%s' "$B4_WEBREAD")
step remote-db-ok "$PM" "$(env PATH="$RS/bin:$PATH" STUB_HOST=vps-34a67c11 bash -c "$DBREAD" 2>&1)"
printf '%s\n' -X -w -At -d 'user=teka_preflight dbname=teka_production host=localhost' -c 'select distinct media_manifest_sha256 from teka_v2_release.edition_approval order by 1' > "$RS/psql-args.expected"
step remote-db-psql-args-exact 0 "$(cmp -s "$RS/psql-args.txt" "$RS/psql-args.expected"; echo $?)"
rm -f "$RS/psql-args.txt"
step remote-db-wrong-host-exit 9 "$(env PATH="$RS/bin:$PATH" STUB_HOST=vps-fd370808 bash -c "$DBREAD" > /dev/null 2>&1; echo $?)"
step remote-db-wrong-host-no-psql 0 "$(ls "$RS/psql-args.txt" 2>/dev/null | wc -l | tr -d ' ')"
step remote-web-ok "cal-1 pub-1 END-OF-LIST" "$(env PATH="$RS/bin:$PATH" STUB_HOST=vps-fd370808 bash -c "$WEBREAD" 2>&1 | tr '\n' ' ' | sed 's/ $//')"
step remote-web-wrong-host-exit 9 "$(env PATH="$RS/bin:$PATH" STUB_HOST=vps-34a67c11 bash -c "$WEBREAD" > /dev/null 2>&1; echo $?)"
step remote-web-ls-fails-exit 8 "$(env PATH="$RS/bin:$PATH" STUB_HOST=vps-fd370808 STUB_LS_FAIL=1 bash -c "$WEBREAD" > /dev/null 2>&1; echo $?)"

# ---- H. web-install-b4.sh, UNCHANGED, as root in a disposable Linux container (--network none, hostname vps-fd370808)
#         with a fake /srv/tootiye/production and /home/ubuntu inside the container's own filesystem; one container per case
WF=$OUT/web-fixture; mkdir -p "$WF/input-pub-2/package" "$WF/media-new"
(cd "$SEPT" && cp -c manifest.json $(ls | grep -E '^[0-9a-f]{64}\.[a-z0-9]+$') "$WF/media-new/")
cp "$E2/approval.json" "$E2/approval.sig" "$E2/approver.pem" "$WF/input-pub-2/" && cp "$SGATE" "$WF/input-pub-2/audio-gate.json" && cp "$SSTATE" "$WF/input-pub-2/acceptance-state.json" && cp -cR "$SEPT/." "$WF/input-pub-2/package/"
cp "$NEW/docs/v2-phase10a/batch4/tests/web-case.sh" "$WF/case.sh"
chmod -R a+rX "$WF"
NE=$(( $(ls "$SEPT" | grep -cE '^[0-9a-f]{64}\.[a-z0-9]+$') + 1 ))
wcase() { # label hostname case args... -> $OUT/web-<label>.out
  local label=$1 host=$2 cs=$3; shift 3
  docker run --rm --network none --hostname "$host" --user 0 --entrypoint bash -v "$C/docs/v2-phase10a/batch4:/kit:ro" -v "$WF:/fixture:ro" "$IMG" /fixture/case.sh "$PM" "$NM" "$cs" "$@" > "$OUT/web-$label.out" 2>&1
}
kv() { grep -oE "(^| )$2=[^ ]*" "$OUT/web-$1.out" | head -1 | sed -E "s/^ ?$2=//"; }
wcase media-ok vps-fd370808 none media "$NM"
step web-media-ok-exit 0 "$(kv media-ok RC)"; step web-media-ok-entries "$NE" "$(kv media-ok ENTRIES)"; step web-media-ok-owner root:root "$(kv media-ok OWNER)"
step web-media-ok-modes 0/0/0 "$(kv media-ok NOT644)/$(kv media-ok NOT755)/$(kv media-ok NOTROOT)"; step web-media-ok-no-staging 0 "$(kv media-ok STAGING)"
step web-media-ok-root-holds-both "$PM,$NM," "$(kv media-ok ROOTLIST)"
wcase media-repeat vps-fd370808 repeat media "$NM"; step web-media-repeat-refused 1 "$(kv media-repeat RC2)"; step web-media-repeat-reason 1 "$(grep -q 'exists: nothing overwritten' "$OUT/web-media-repeat.out" && echo 1 || echo 0)"
for cs in dotfile missing flipped renamed; do
  wcase "media-$cs" vps-fd370808 "$cs" media "$NM"
  step "web-media-$cs-refused" 1 "$(kv "media-$cs" RC)"; step "web-media-$cs-reason" 1 "$(grep -q 'do not match manifest' "$OUT/web-media-$cs.out" && echo 1 || echo 0)"
  step "web-media-$cs-no-target-no-staging" no/0 "$(kv "media-$cs" TARGET)/$(kv "media-$cs" STAGING)"
done
wcase media-nopilot vps-fd370808 nopilot media "$NM"; step web-media-nopilot-refused 1 "$(kv media-nopilot RC)"; step web-media-nopilot-reason 1 "$(grep -q 'published pilot media' "$OUT/web-media-nopilot.out" && echo 1 || echo 0)"
wcase media-pilot-digest vps-fd370808 none media "$PM"; step web-media-pilot-digest-refused 1 "$(kv media-pilot-digest RC)"
wcase media-not-web vps-34a67c11 none media "$NM"; step web-media-not-web-refused 1 "$(kv media-not-web RC)"; step web-media-not-web-reason 1 "$(grep -q 'not WEB' "$OUT/web-media-not-web.out" && echo 1 || echo 0)"
wcase input-ok vps-fd370808 none input pub-2
step web-input-ok-exit 0 "$(kv input-ok RC)"; step web-input-ok-files "$(( 5 + $(find "$SEPT" -type f | wc -l) ))" "$(kv input-ok ENTRIES)"
step web-input-ok-modes root:root/0/0/0 "$(kv input-ok OWNER)/$(kv input-ok NOT644)/$(kv input-ok NOT755)/$(kv input-ok NOTROOT)"
wcase input-repeat vps-fd370808 repeat input pub-2; step web-input-repeat-refused 1 "$(kv input-repeat RC2)"
wcase input-missing vps-fd370808 input-missing input pub-2; step web-input-missing-refused 1 "$(kv input-missing RC)"; step web-input-missing-no-target no "$(kv input-missing TARGET)"
wcase input-badname vps-fd370808 none input pub-02; step web-input-badname-refused 1 "$(kv input-badname RC)"

# ---- I. owner-transfer-b4.sh media, UNCHANGED, from the frozen test tree, with ssh/scp stubbed to `docker exec`/`docker cp`
#         into a running disposable container (hostname vps-fd370808, no network); then web-install-b4.sh from the drop zone
CID=$(docker run -d --network none --hostname vps-fd370808 --user 0 --entrypoint sleep "$IMG" 1800)
docker exec "$CID" bash -c "install -d -m 755 /srv/tootiye/production/media/v2-release/$PM /srv/tootiye/production/operator-input && echo V2_MEDIA_ROOT=/srv/tootiye/production/media/v2-release > /srv/tootiye/production/teka-release-target.conf && mkdir -p /home/ubuntu/teka-incoming/batch4"
SB=$OUT/transfer-stubs; mkdir -p "$SB"
sed "s/@CID@/$CID/" "$NEW/docs/v2-phase10a/batch4/tests/stub-ssh.sh" > "$SB/ssh"; sed "s/@CID@/$CID/" "$NEW/docs/v2-phase10a/batch4/tests/stub-scp.sh" > "$SB/scp"; chmod +x "$SB/ssh" "$SB/scp"
git -C "$C" checkout -q --detach "$FROZEN"
TRANSFER=$C/docs/v2-phase10a/batch4/owner-transfer-b4.sh
(PATH="$SB:$PATH" bash "$TRANSFER" media --release "$FROZEN" --package "$SEPT") > "$OUT/transfer-media.log" 2>&1; step transfer-media-exit 0 $?
step transfer-media-remote-ok "MEDIA-OK $NE" "$(grep -oE "MEDIA-OK [0-9]+" "$OUT/transfer-media.log")"
step transfer-media-prints-install-line 1 "$(grep -cF "sudo bash /home/ubuntu/teka-incoming/batch4/web-install-b4.sh media $NM" "$OUT/transfer-media.log")"
(PATH="$SB:$PATH" bash "$TRANSFER" media --release "$FROZEN" --package "$SEPT") > "$OUT/transfer-media-repeat.log" 2>&1; step transfer-media-repeat-refused 3 $?
(PATH="$SB:$PATH" bash "$TRANSFER" media --release "$FROZEN" --package "$F/pkg-json-changed") > "$OUT/transfer-media-changed.log" 2>&1; step transfer-media-changed-package-refused 3 $?
(PATH="$SB:$PATH" bash "$TRANSFER" input --release "$FROZEN" --package "$SEPT" --name pub-2) > "$OUT/transfer-input-test-envelope.log" 2>&1; step transfer-input-no-production-envelope-refused 3 $?
step transfer-web-install-is-committed-one "$(shasum -a 256 < "$C/docs/v2-phase10a/batch4/web-install-b4.sh" | cut -d' ' -f1)" "$(docker exec "$CID" bash -c 'sha256sum < /home/ubuntu/teka-incoming/batch4/web-install-b4.sh' | cut -d' ' -f1)"
docker exec "$CID" bash /home/ubuntu/teka-incoming/batch4/web-install-b4.sh media "$NM" > "$OUT/transfer-then-install.log" 2>&1; step transfer-then-install-exit 0 $?
step transfer-then-install-entries "$NE" "$(docker exec "$CID" bash -c "ls -A /srv/tootiye/production/media/v2-release/$NM | wc -l" | tr -d ' ')"
docker rm -f "$CID" > /dev/null 2>&1; CID=""

# ---- F. nothing else was written; only pub-2 and pub-4 exist
step kit-outputs "pub-2 pub-4" "$(ls "$KOUT/input" | tr '\n' ' ' | sed 's/ $//')"
step ledger-lines 3 "$(wc -l < "$KOUT/approval-references.tsv" | tr -d ' ')"
step owner-key-dir-untouched-by-test 1 "$([ "$K" != "$HOME/.config/teka-v2-approver" ] && echo 1 || echo 0)"
[ "${KEEP_DB:-0}" = 1 ] || TSX "$T09/rig.ts" drop $DB > "$OUT/drop.json" 2>&1
step actor-id-not-in-steps 0 "$(grep -cF -f "$K/actor-user-id" "$OUT/steps.tsv")"
echo "exit=$fails fails=$fails steps=$(wc -l < "$OUT/steps.tsv" | tr -d ' ') kit=$BASE harness=$(git -C "$NEW" rev-parse HEAD) package=$SEPT at=$(date -u +%FT%TZ)" > "$OUT/exit"; exit $(( fails > 0 ? 1 : 0 ))
