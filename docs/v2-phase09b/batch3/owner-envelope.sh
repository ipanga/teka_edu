#!/bin/bash
# Teka Edu Phase 09-B, batch 3, AUTH-ENVELOPE: run by the OWNER on the Mac, in Terminal, once per envelope.
#   owner-envelope.sh calendar
#   owner-envelope.sh publish  <owner account UUID (actorUserId)>
#   owner-envelope.sh invite   <owner household UUID>
#   owner-envelope.sh activate-read-only
#   owner-envelope.sh activate-on          (ONLY after the read-only check of BATCH-3.md step 14 is good)
# It writes approval.json with the exact code of release 91922b75 (envelope-tool.ts), signs its exact bytes with the
# owner's Ed25519 key (openssl asks for the passphrase), writes approval.sig (base64) and approver.pem (public key), then
# verifies the result with the production verifier (verifyProductionApproval). The private key never leaves this Mac.
# Output: $OUT/<input name>/ ; nothing is copied to a server here (owner-transfer.sh does that).
set -euo pipefail
KIND=${1:?kind: calendar | publish | invite | activate-read-only | activate-on}
REPO=${REPO:-/Users/Apple/.codex/worktrees/teka-v2-p09a-app/teka_edu}
OUT=${OUT:-/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09b-prod/batch3/input}
OPENSSL=/opt/homebrew/bin/openssl
DIR=${TEKA_V2_APPROVER_DIR:-$HOME/.config/teka-v2-approver}   # override only for a local test with a throw-away key
KEY=$DIR/approver-ed25519.key.pem
PUB=$DIR/approver-ed25519.pub.pem
RELEASE=91922b753d8dac55d56b9dba1085733b1e2eaada
SYSID=7697312740553973564              # = DBOPS_EXPECTED_SYSTEM_IDENTIFIER on WEB (BATCH-3.md §1)
OPERATOR=proprietaire-teka              # = --operator of every v2-operator command (BATCH-3.md §4)
APPROVED_BY="Propriétaire Teka Edu"
DAY=$(date -u +%Y%m%d)
PKG=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/release/pilot-package-bd220d6a/release
GATE=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/freeze-final-11/audio-gate-pilot.json
STATE=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/freeze-final-11/acceptance-state.json
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH
EXTRA=()
case "$KIND" in
  calendar) NAME=cal-1 ;;
  publish) NAME=pub-1; ACTOR=${2:?publish needs the owner account UUID}
           EXTRA=(--package "$PKG" --audio-gate "$GATE" --audio-state "$STATE") ;;
  invite) NAME=inv-1; EXTRA=(--household-id "${2:?invite needs the owner household UUID}" --time-zone Africa/Kinshasa) ;;
  activate-read-only) NAME=act-ro-1 ;;
  activate-on) NAME=act-on-1 ;;
  *) echo "type inconnu : $KIND"; exit 3 ;;
esac
[ -f "$KEY" ] && [ -f "$PUB" ] || { echo "clé absente : lancez d'abord owner-approver-key.sh"; exit 3; }
PIN=$("$OPENSSL" pkey -pubin -in "$PUB" -outform DER | shasum -a 256 | cut -d' ' -f1)
[ "$PIN" = "$(cat "$DIR/pin.txt")" ] || { echo "clé publique différente de l'empreinte enregistrée : arrêt"; exit 3; }
# The tree must carry the release's code for everything the envelope depends on.
git -C "$REPO" diff --quiet "$RELEASE" -- scripts/v2 scripts/operator src content/v2 || { echo "$REPO diffère de $RELEASE (scripts/src/content) : arrêt"; exit 3; }
D=$OUT/$NAME
[ ! -e "$D/approval.json" ] || { echo "$D/approval.json existe déjà : arrêt (rien n'est écrasé)"; exit 3; }
cd "$REPO"
T=(node_modules/.bin/tsx docs/v2-phase09b/batch3/envelope-tool.ts)
echo "== 1. Écriture de l'enveloppe $KIND ($NAME)"
W=(write "$KIND" "$D" --operator "$OPERATOR" --approved-by "$APPROVED_BY" --reference "P09B-B3-$NAME-$DAY" --system-identifier "$SYSID")
[ "$KIND" != publish ] || W+=(--actor-user-id "$ACTOR")
"${T[@]}" "${W[@]}" "${EXTRA[@]}"
echo "== 2. Signature (votre phrase de passe)"
umask 022
"$OPENSSL" pkeyutl -sign -inkey "$KEY" -rawin -in "$D/approval.json" -out "$D/.sig.bin"
base64 -i "$D/.sig.bin" > "$D/approval.sig"; rm -f "$D/.sig.bin"
cp "$PUB" "$D/approver.pem"; chmod 644 "$D"/approval.json "$D"/approval.sig "$D"/approver.pem
echo "== 3. Vérification par le vérificateur de production"
"${T[@]}" verify "$KIND" "$D" --operator "$OPERATOR" --system-identifier "$SYSID" --pin "$PIN" "${EXTRA[@]}"
( cd "$D" && shasum -a 256 approval.json approval.sig approver.pem )
echo "TERMINÉ : $D (approval.json, approval.sig, approver.pem). Rien n'est copié ni exécuté sur un serveur."
