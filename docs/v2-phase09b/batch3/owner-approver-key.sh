#!/bin/bash
# Teka Edu Phase 09-B, batch 3, AUTH-V2KEY: run by the OWNER on the Mac, in Terminal. Creates the production V2 approver
# key (Ed25519, private key encrypted with the owner's passphrase, typed only at the openssl prompts) and prints the pin
# V2_APPROVER_KEY_SHA256 = sha256 of the public key's SPKI DER. The private key and the passphrase never leave this Mac and
# are never seen by an agent. Only the PUBLIC key and the pin are copied anywhere. It contacts no server.
#
# Resumable (2026-12-12):
#   bash owner-approver-key.sh             create the key; if an encrypted key already exists without its public key, only
#                                          retry the public-key extraction (3 attempts). Never overwrites a private key.
#   bash owner-approver-key.sh --nouvelle  ONLY if the passphrase of an unfinished, never-pinned key is forgotten: moves the
#                                          unfinished key into a dated backup folder, then creates a fresh key.
# The SAME passphrase is typed at creation, at its confirmation, and at the public-key extraction.
set -euo pipefail
OPENSSL=/opt/homebrew/bin/openssl   # OpenSSL 3+/4 (macOS /usr/bin/openssl is LibreSSL: no Ed25519 pkeyutl -rawin)
DIR=${TEKA_V2_APPROVER_DIR:-$HOME/.config/teka-v2-approver}   # override only for a local test with a throw-away key
KEY=$DIR/approver-ed25519.key.pem
PUB=$DIR/approver-ed25519.pub.pem
MODE=${1:-}
case "$MODE" in ""|--nouvelle) ;; *) echo "usage: owner-approver-key.sh [--nouvelle]"; exit 2 ;; esac
"$OPENSSL" version | grep -qE '^OpenSSL [34]\.' || { echo "openssl 3+ attendu à $OPENSSL"; exit 3; }
umask 077
mkdir -p "$DIR"; chmod 700 "$DIR"

if [ -e "$PUB" ] || [ -e "$DIR/pin.txt" ]; then
  echo "une clé complète existe déjà dans $DIR (clé publique présente) : arrêt, rien n'est écrasé"
  [ -f "$DIR/pin.txt" ] && echo "V2_APPROVER_KEY_SHA256=$(cat "$DIR/pin.txt")"
  exit 3
fi

if [ -e "$KEY" ] && [ "$MODE" = --nouvelle ]; then
  B="$DIR/inachevee-$(date -u +%Y%m%dT%H%M%SZ)"
  mkdir -m 700 "$B"; mv "$KEY" "$B/"
  echo "== Clé inachevée (jamais enregistrée) mise de côté dans $B"
fi

if [ ! -e "$KEY" ]; then
  echo "== Création de la clé : choisissez UNE phrase de passe et tapez-la deux fois (création, confirmation)."
  echo "   Vous la retaperez juste après pour extraire la clé publique, puis à chaque signature."
  "$OPENSSL" genpkey -algorithm ed25519 -aes-256-cbc -out "$KEY"
  chmod 600 "$KEY"
fi
head -1 "$KEY" | grep -q 'BEGIN ENCRYPTED PRIVATE KEY' || { echo "la clé $KEY n'est pas chiffrée : arrêt (elle n'est pas modifiée)"; exit 3; }

echo "== Clé publique : tapez la MÊME phrase de passe (3 essais)"
TMP="$DIR/.pub.tmp"
ok=0
for i in 1 2 3; do
  rm -f "$TMP"
  if "$OPENSSL" pkey -in "$KEY" -pubout -out "$TMP"; then ok=1; break; fi
  echo "   phrase de passe refusée (essai $i/3) ; la clé privée n'est pas touchée"
done
if [ "$ok" != 1 ]; then
  rm -f "$TMP"
  echo "Extraction impossible. Relancez la même commande pour réessayer."
  echo "Si la phrase de passe est oubliée (clé jamais enregistrée) : bash $0 --nouvelle"
  exit 4
fi
mv "$TMP" "$PUB"; chmod 644 "$PUB"
PIN=$("$OPENSSL" pkey -pubin -in "$PUB" -outform DER | shasum -a 256 | cut -d' ' -f1)
printf '%s\n' "$PIN" > "$DIR/pin.txt"
echo "V2_APPROVER_KEY_SHA256=$PIN"
echo "Clé privée : $KEY (ne quitte jamais ce Mac). Clé publique : $PUB. Empreinte : $DIR/pin.txt"
