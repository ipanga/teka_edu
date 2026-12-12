#!/bin/bash
# Teka Edu Phase 10-A, batch 4 (TD-93): the OWNER's production PUBLISH envelope for the next package. Run by the owner on
# the Mac, in Terminal, from a clean checkout of the final Phase 10-A release:
#
#   bash <checkout>/docs/v2-phase10a/batch4/owner-envelope-b4.sh --release <SHA 40 hex> --package <package dir> --name pub-<N> \
#        --backup-sha256 <64 hex: ciphertext sha256 of the database snapshot validated RECEIPT VALID just before signing>
#
# Replaces docs/v2-phase09b/batch3/owner-envelope.sh for every publication after the first (TD-93: that script ran the tool
# from the 91922b75 tree, hardcoded the pilot package and pub-1, could not pass the recorded manifest list, and pinned its
# tree check to 91922b75). In order, refusing at the first failure, before any signature:
#   1. this checkout is at exactly --release and clean (lib-b4.sh b4_tree); everything below runs from it;
#   2. release-record.conf of that commit is frozen (b4_record);
#   0. --backup-sha256 is well formed (the envelope attests a backup receipt: attestsBackupReceipt; the digest is recorded
#      in b4-receipt.json so the attestation names a concrete snapshot);
#   2b. the owner's account id (actorUserId) from the owner-only file <key dir>/actor-user-id (b4_actor): never in the
#      public repo, never printed;
#   3. the owner's EXISTING approver key (~/.config/teka-v2-approver, created in batch 3; never a new key): public key pin
#      = pin.txt = the production pin 5da1211d…; the private key is encrypted;
#   4. the package reproduces packageSha256, its manifest the new manifest digest, every media file its name (b4_package);
#      the audio gate and acceptance state reproduce the record (b4_audio);
#   5. the approval name pub-<N> was never used: not in this Mac's ledger or batch-3/batch-4 inputs, and not on WEB
#      (READ-ONLY listing of operator-input/ and the drop zones over ssh);
#   6. the manifest list production records, read READ-ONLY at this moment on DB as teka_preflight (never hardcoded):
#      well formed, contains every PUBLISHED_MANIFESTS_REQUIRED of the record, does NOT contain the new one; shown to the owner, who
#      confirms it by typing the 8-character prefixes;
#   7. envelope-tool.ts (of this checkout) writes approval.json with manifestDigests = that list + the new manifest; its
#      fields are re-checked; the owner signs (openssl asks for the passphrase); the production verifier
#      (verifyProductionApproval + the exact list check) verifies it.
# Output: $OUT/pub-<N>/{approval.json, approval.sig, approver.pem, b4-receipt.json}; ledger line appended. Nothing is copied
# to a server (owner-transfer-b4.sh does that) and nothing is written anywhere but on this Mac.
#
# TEST MODE (local tests ONLY, docs/v2-phase10a/batch4/tests/kit-check.sh). Enabled only when ALL five variables below are
# set; any partial set is refused. A test run signs with a THROW-AWAY key whose directory carries the marker file
# THROWAWAY-TEST-KEY, refuses the owner's key directory and the production pin, writes approvedBy "FICTIF …" and a
# "FICTIF-TEST-" reference, and writes only under TEKA_B4_TEST_ONLY_OUT. The tree, record, package, audio, name and
# list checks are the production code paths, unchanged. Production use sets none of these variables.
#   TEKA_B4_TEST_ONLY_KEY_DIR        throw-away key directory (approver-ed25519.key.pem, .pub.pem, pin.txt, marker,
#                                    actor-user-id)
#   TEKA_B4_TEST_ONLY_PIN            the throw-away key's expected pin (must differ from the production pin)
#   TEKA_B4_TEST_ONLY_MANIFEST_CMD   command printing the recorded manifest list (replaces the ssh/psql read)
#   TEKA_B4_TEST_ONLY_WEB_NAMES_CMD  command printing the input names used on WEB + END-OF-LIST (replaces the ssh read)
#   TEKA_B4_TEST_ONLY_OUT            output root (approval directories + ledger)
set -euo pipefail
umask 077
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
# shellcheck source=lib-b4.sh
source "$HERE/lib-b4.sh"

usage() { echo "usage: owner-envelope-b4.sh --release <SHA 40 hex> --package <dossier du paquet> --name pub-<N> --backup-sha256 <64 hex>" >&2; exit 2; }
RELEASE="" PKGARG="" NAME="" BACKUP=""
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] || usage
  case "$1" in --release) RELEASE=$2 ;; --package) PKGARG=$2 ;; --name) NAME=$2 ;; --backup-sha256) BACKUP=$2 ;; *) usage ;; esac
  shift 2
done
[ -n "$RELEASE" ] && [ -n "$PKGARG" ] && [ -n "$NAME" ] && [ -n "$BACKUP" ] || usage
[[ "$BACKUP" =~ ^[0-9a-f]{64}$ ]] || die "--backup-sha256 : le sha256 (64 hex) du chiffré de la sauvegarde validée RECEIPT VALID"

OPENSSL=/opt/homebrew/bin/openssl   # OpenSSL 3+/4 (macOS /usr/bin/openssl is LibreSSL: no Ed25519 pkeyutl -rawin)
NODE_BIN=/Users/Apple/.nvm/versions/node/v24.23.0/bin
PROD_PIN=5da1211d048d013397342d6182c1696c4aa9563e00b81d43374f7e39e5cdcb81   # the owner's key (batch 3), reused, never replaced
SYSID=7697312740553973564              # = DBOPS_EXPECTED_SYSTEM_IDENTIFIER on WEB (BATCH-3.md §1)
OPERATOR=proprietaire-teka              # = --operator of every v2-operator command
EV=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
OWNER_KEY_DIRS=("$HOME/.config/teka-v2-approver" /Users/Apple/.config/teka-v2-approver)
DB_SSH=ubuntu@51.222.220.79
WEB_SSH=ubuntu@51.222.220.78
SSHO=(-F /dev/null -T -i "$HOME/.ssh/ovh_wordpress" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes
      -o UserKnownHostsFile="$HOME/.ssh/known_hosts" -o ConnectTimeout=20)
export PATH=$NODE_BIN:$PATH

# ---- 0. mode
TESTVARS=(TEKA_B4_TEST_ONLY_KEY_DIR TEKA_B4_TEST_ONLY_PIN TEKA_B4_TEST_ONLY_MANIFEST_CMD TEKA_B4_TEST_ONLY_WEB_NAMES_CMD TEKA_B4_TEST_ONLY_OUT)
nset=0; for v in "${TESTVARS[@]}"; do [ -z "${!v:-}" ] || nset=$((nset + 1)); done
if [ "$nset" = 0 ]; then
  MODE=production
  DIR=$HOME/.config/teka-v2-approver
  EXPECT_PIN=$PROD_PIN
  OUTROOT=$EV/phase10a-prod/batch4
  APPROVED_BY="Propriétaire Teka Edu"
  REFPFX=P10A-B4
elif [ "$nset" = "${#TESTVARS[@]}" ]; then
  MODE=test
  echo "=================== MODE TEST : clé JETABLE, rien n'est valable en production ==================="
  DIR=$TEKA_B4_TEST_ONLY_KEY_DIR
  [ -d "$DIR" ] && [ ! -L "$DIR" ] || die "MODE TEST : dossier de clé jetable absent"
  rdir=$(cd "$DIR" && pwd -P)
  for o in "${OWNER_KEY_DIRS[@]}"; do
    [ "$rdir" != "$o" ] && { [ ! -d "$o" ] || [ "$rdir" != "$(cd "$o" && pwd -P)" ]; } || die "MODE TEST : le dossier de la clé du propriétaire est interdit"
  done
  [ -f "$DIR/THROWAWAY-TEST-KEY" ] || die "MODE TEST : le dossier de clé n'est pas marqué THROWAWAY-TEST-KEY"
  EXPECT_PIN=$TEKA_B4_TEST_ONLY_PIN
  [[ "$EXPECT_PIN" =~ $HEX64 ]] && [ "$EXPECT_PIN" != "$PROD_PIN" ] || die "MODE TEST : l'empreinte de test doit être 64 hex et différente de celle de production"
  OUTROOT=$TEKA_B4_TEST_ONLY_OUT
  case "$OUTROOT" in /*) ;; *) die "MODE TEST : TEKA_B4_TEST_ONLY_OUT doit être absolu" ;; esac
  case "$OUTROOT/" in "$EV"/phase10a-prod/*|"$EV"/phase09b-prod/*) die "MODE TEST : sortie interdite dans les preuves de production" ;; esac
  APPROVED_BY="FICTIF propriétaire (clé jetable de TEST)"
  REFPFX=FICTIF-TEST-P10A-B4
else
  die "variables TEKA_B4_TEST_ONLY_* incomplètes ($nset sur ${#TESTVARS[@]}) : mode test refusé"
fi
OUT=$OUTROOT/input
LEDGER=$OUTROOT/approval-references.tsv
KEY=$DIR/approver-ed25519.key.pem
PUB=$DIR/approver-ed25519.pub.pem

has() { [[ $'\n'"$1"$'\n' == *$'\n'"$2"$'\n'* ]]; }   # has <newline list> <exact line> (no pipeline)

# ---- 1-2. release tree and record
echo "== 1. Version $RELEASE : arbre et fiche de version"
b4_tree "$RELEASE"
b4_record
echo "   arbre $REPO = $RELEASE, propre ; fiche gelée"

# ---- 3. the owner's existing key (pin first: nothing reads the private key before the public key matches)
echo "== 2. Clé d'approbation existante ($DIR)"
[[ "$("$OPENSSL" version)" =~ ^OpenSSL\ [34]\. ]] || die "openssl 3+ attendu à $OPENSSL"
[ -f "$PUB" ] && [ -f "$DIR/pin.txt" ] && [ -f "$KEY" ] || die "clé absente dans $DIR : ce kit réutilise la clé du lot 3, il n'en crée jamais"
PIN=$("$OPENSSL" pkey -pubin -in "$PUB" -outform DER | shasum -a 256 | cut -d' ' -f1)
[ "$PIN" = "$(tr -d '[:space:]' < "$DIR/pin.txt")" ] || die "empreinte : la clé publique ($PIN) diffère de pin.txt"
[ "$PIN" = "$EXPECT_PIN" ] || die "empreinte : la clé publique ($PIN) n'est pas la clé attendue ($EXPECT_PIN)"
if [ "$MODE" = production ]; then
  head -1 "$KEY" | grep -q 'BEGIN ENCRYPTED PRIVATE KEY' || die "la clé privée n'est pas chiffrée"
fi
echo "   empreinte $PIN"
b4_actor "$DIR/actor-user-id"
echo "   identifiant du compte (actor-user-id) : présent, mode 600, bien formé, $ACTOR_CHECK"

# ---- 4. package and audio evidence
echo "== 3. Paquet et porte audio"
b4_package "$PKGARG"
b4_audio
echo "   paquet $PKG"
echo "   packageSha256 $REC_PACKAGE_SHA256 ; nouveau manifeste $REC_NEW_MANIFEST ; $REC_MEDIA_FILES médias ; $REC_EDITIONS éditions"
echo "   porte audio $REC_AUDIO_GATE_SHA256 ; état $REC_AUDIO_STATE_SHA256"

# ---- 5. a never-used approval name
echo "== 4. Référence d'approbation $NAME"
[[ "$NAME" =~ ^pub-[1-9][0-9]{0,2}$ ]] || die "nom attendu : pub-<N> (ex. pub-2)"
REFERENCE="$REFPFX-$NAME-$(date -u +%Y%m%d)"
[ ! -e "$OUT/$NAME" ] || die "référence déjà utilisée : $OUT/$NAME existe"
if [ -f "$LEDGER" ] && has "$(cut -f1 "$LEDGER")" "$NAME"; then die "référence déjà utilisée : $NAME est dans le registre $LEDGER"; fi
for d in "$EV/phase09b-prod/batch3/input" "$EV/phase10a-prod/batch4/input"; do
  [ ! -e "$d/$NAME" ] || die "référence déjà utilisée : $d/$NAME existe"
done
if [ "$MODE" = production ]; then
  used=$(ssh "${SSHO[@]}" "$WEB_SSH" "$B4_WEBREAD" < /dev/null) || die "lecture des références utilisées sur WEB impossible (ssh)"
else
  used=$(bash -c "$TEKA_B4_TEST_ONLY_WEB_NAMES_CMD") || die "lecture des références utilisées (test) impossible"
fi
[ "$(printf '%s\n' "$used" | tail -1)" = END-OF-LIST ] || die "liste des références de WEB incomplète"
if has "$used" "$NAME"; then die "référence déjà utilisée sur WEB : $NAME"; fi
echo "   $NAME jamais utilisée (registre local, entrées locales, WEB) ; référence $REFERENCE"

# ---- 6. the manifest list production records, read now, read-only
echo "== 5. Manifestes enregistrés en production (lecture seule, teka_preflight sur DB)"
if [ "$MODE" = production ]; then
  raw=$(ssh "${SSHO[@]}" "$DB_SSH" "$B4_DBREAD" < /dev/null) || die "lecture de la liste des manifestes impossible (ssh/psql)"
else
  raw=$(bash -c "$TEKA_B4_TEST_ONLY_MANIFEST_CMD") || die "lecture de la liste des manifestes (test) impossible"
fi
[ -n "$raw" ] || die "manifeste manquant : la production n'enregistre aucun manifeste"
while IFS= read -r l; do [[ "$l" =~ $HEX64 ]] || die "ligne de manifeste mal formée : $(printf '%q' "$l" | head -c 80)"; done <<< "$raw"
[ "$raw" = "$(printf '%s\n' "$raw" | LC_ALL=C sort -u)" ] || die "liste des manifestes non triée ou en double"
for d in ${REC_PUBLISHED_REQUIRED//,/ }; do
  has "$raw" "$d" || die "manifeste manquant : la production n'enregistre pas le manifeste déjà publié $d"
done
if has "$raw" "$REC_NEW_MANIFEST"; then die "le nouveau manifeste $REC_NEW_MANIFEST est déjà enregistré en production : ce paquet est déjà publié"; fi
LIST=$(printf '%s\n' "$raw" | paste -sd, -)
EXPECT_TYPED=$(printf '%s\n' "$raw" | cut -c1-8 | paste -sd, -)
n=$(printf '%s\n' "$raw" | wc -l | tr -d ' ')
echo "   $n manifeste(s) enregistré(s) aujourd'hui :"
printf '%s\n' "$raw" | while IFS= read -r l; do
  if [ "$l" = 758206a9e8495afb3c141ad42d12e64024f5da1b64f58598a0f4ad3cf69fc8c4 ]; then echo "     $l  (pilote, lot 3)"; else echo "     $l"; fi
done
echo "   L'enveloppe nommera cette liste plus le nouveau manifeste $REC_NEW_MANIFEST."
echo "   Pour confirmer, tapez les 8 premiers caractères de chaque empreinte ci-dessus, dans l'ordre, séparés par des virgules :"
printf '   > '
IFS= read -r typed || die "pas de confirmation"
[ "$typed" = "$EXPECT_TYPED" ] || die "confirmation différente ($typed) : rien n'est signé"

# ---- 7. write, check, sign, verify (in a staging directory; moved into place only when verified)
mkdir -p "$OUT"
S=$OUT/.staging-$NAME-$$
cleanup() { rm -rf "$S"; }
trap cleanup EXIT
cd "$REPO"
TOOL=(node_modules/.bin/tsx docs/v2-phase09b/batch3/envelope-tool.ts)
SUBJ=(--package "$PKG" --audio-gate "$REC_AUDIO_GATE" --audio-state "$REC_AUDIO_STATE" --manifest-digests "$LIST")
echo "== 6. Écriture de l'enveloppe publish ($NAME)"
"${TOOL[@]}" write publish "$S" --operator "$OPERATOR" --approved-by "$APPROVED_BY" --reference "$REFERENCE" \
  --system-identifier "$SYSID" --actor-user-id "$ACTOR" "${SUBJ[@]}" > /dev/null || die "envelope-tool write a refusé"
python3 -I - "$S/approval.json" "$REC_PACKAGE_SHA256" "$REC_NEW_MANIFEST" "$LIST" "$REC_AUDIO_GATE_SHA256" "$REFERENCE" "$ACTOR" "$OPERATOR" "$SYSID" <<'PY' || die "l'enveloppe écrite ne correspond pas à la fiche"
import json, sys
f, subj, new, lst, gate, ref, actor, op, sysid = sys.argv[1:]
a = json.load(open(f))
want = sorted(set(lst.split(",") + [new]))
checks = {
  "action": a["action"] == "publish", "schema": a["schema"] == "teka-v2-release-approval-production/1",
  "subjectSha256": a["subjectSha256"] == subj, "manifestDigests": a["manifestDigests"] == want,
  "audioGateSha256": a["audioGateSha256"] == gate, "approvalReference": a["approvalReference"] == ref,
  "actorUserId": a["actorUserId"] == actor, "operator": a["operator"] == op, "clusterSystemIdentifier": a["clusterSystemIdentifier"] == sysid,
  "databaseName": a["databaseName"] == "teka_production", "attests": a["attestsNoFictionalContent"] is True and a["attestsBackupReceipt"] is True,
}
bad = [k for k, ok in checks.items() if not ok]
if bad: print("champs incorrects : " + ", ".join(bad), file=sys.stderr); sys.exit(1)
PY
echo "   manifestDigests = $LIST + $REC_NEW_MANIFEST ; sujet $REC_PACKAGE_SHA256 ; porte $REC_AUDIO_GATE_SHA256"
echo "== 7. Signature (votre phrase de passe)"
"$OPENSSL" pkeyutl -sign -inkey "$KEY" -rawin -in "$S/approval.json" -out "$S/.sig.bin" || die "signature refusée (phrase de passe ?) : rien n'est écrit"
base64 -i "$S/.sig.bin" > "$S/approval.sig"; rm -f "$S/.sig.bin"
cp "$PUB" "$S/approver.pem"
echo "== 8. Vérification par le vérificateur de production"
vout=$("${TOOL[@]}" verify publish "$S" --operator "$OPERATOR" --system-identifier "$SYSID" --pin "$PIN" "${SUBJ[@]}") || die "le vérificateur de production refuse l'enveloppe"
[[ "$vout" == *'"verified":true'* ]] || die "vérification non confirmée"
ASHA=$(sha_of "$S/approval.json")
python3 -I - "$S/b4-receipt.json" "$MODE" "$RELEASE" "$NAME" "$REFERENCE" "$PKG" "$REC_PACKAGE_SHA256" "$REC_NEW_MANIFEST" "$LIST" \
  "$REC_AUDIO_GATE_SHA256" "$REC_AUDIO_STATE_SHA256" "$PIN" "$ASHA" "$BACKUP" <<'PY'
import json, sys
f, mode, rel, name, ref, pkg, subj, new, lst, gate, state, pin, asha, backup = sys.argv[1:]
json.dump({"kit": "phase10a-batch4", "mode": mode, "release": rel, "name": name, "approvalReference": ref, "package": pkg,
  "packageSha256": subj, "newManifestSha256": new, "recordedManifestsAtSigning": lst.split(","), "audioGateSha256": gate,
  "acceptanceStateSha256": state, "keyPin": pin, "approvalSha256": asha, "backupCiphertextSha256": backup}, open(f, "x"), indent=2)
PY
chmod 755 "$S"; chmod 644 "$S"/approval.json "$S"/approval.sig "$S"/approver.pem "$S"/b4-receipt.json
# Atomic claim of the name (mkdir fails if it exists), then the four files move in; never a directory moved into another.
mkdir "$OUT/$NAME" 2>/dev/null || die "$OUT/$NAME est apparu pendant l'exécution"
for f in approval.json approval.sig approver.pem b4-receipt.json; do mv "$S/$f" "$OUT/$NAME/$f"; done
chmod 755 "$OUT/$NAME"
trap - EXIT; rm -rf "$S"
printf '%s\t%s\t%s\t%s\t%s\n' "$NAME" "$REFERENCE" "$ASHA" "$RELEASE" "$(date -u +%FT%TZ)" >> "$LEDGER"
( cd "$OUT/$NAME" && shasum -a 256 approval.json approval.sig approver.pem )
echo "$vout"
echo "TERMINÉ ($MODE) : $OUT/$NAME. Valable 12 h. Rien n'est copié ni exécuté sur un serveur."
