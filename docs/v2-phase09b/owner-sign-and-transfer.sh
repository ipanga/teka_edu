#!/bin/bash
# Teka Edu Phase 09-B, AUTH-SIGN: run by the OWNER on the Mac, in Terminal. The signing key and its passphrase never
# leave this Mac and are never seen by an agent. Steps: write the offline record (live read-only GitHub checks with the
# owner's gh token), sign it, verify the signature locally against the key pinned on WEB, copy the bundle to WEB's
# drop zone. It loads, migrates and deploys nothing.
set -euo pipefail
C=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09b-prod/candidate
SHA=91922b753d8dac55d56b9dba1085733b1e2eaada
KEY=$HOME/.ssh/teka_release_approval_ed25519
SSHW=(-F /dev/null -i "$HOME/.ssh/ovh_wordpress" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$HOME/.ssh/known_hosts" -o ControlMaster=no -o ControlPath=none)
cd "$C"
[ -e bundle/offline-approval.json ] && { echo "un enregistrement existe déjà dans bundle/ : arrêt (rien n'est écrasé)"; exit 3; }
[ "$(ssh-keygen -lf "$KEY.pub" | awk '{print $2}')" = "SHA256:hk1sHIVJJ4M0S7MFlisvNmACvFA9/Tu9O/dcaZfuqrY" ] || { echo "clé inattendue"; exit 3; }
echo "== 1. Écriture de l'enregistrement (contrôles GitHub en lecture seule)"
GH_TOKEN=$(gh auth token) python3 -I teka_release-91922b75.py write-offline-approval "$C/bundle" --sha "$SHA" --repo ipanga/teka_edu \
  --candidate-zip "$C/candidate.zip" --artifact-id 16558792378 \
  --artifact-digest sha256:df11b25d220c93998a42d1ea061eeab051fe1269ba63b91159c8c55e3de24c86 \
  --candidate-run-id 48852140318 --candidate-run-attempt 1 --quality-run-id 48843227196 --quality-run-attempt 1 \
  --target-hostname vps-fd370808 --web-operations load,deploy --valid-hours 24 \
  --signer-fingerprint SHA256:hk1sHIVJJ4M0S7MFlisvNmACvFA9/Tu9O/dcaZfuqrY \
  --statement "J'approuve la mise en production de 91922b753d8d remplaçant 17d3b785537f (Teka Edu V2, foyer du propriétaire, V2 désactivée au déploiement)" \
  --web-archive-sha256 f3050c7682e6851cc81f4efb43b8189db3bda007ce59ce311ed36456859c6b97 \
  --web-image-id sha256:39091bb644f3ef4cc733232ff48373e2a86bb6a0b754d334c20f9bd07e5150e1 \
  --migrator-archive-sha256 fc40a1b1e9860222df5c6d5a16271b8cab8136ca828bc0b5ab6be56b0a009fdd \
  --migrator-image-id sha256:3c8e5a0d363d535b64ad5f83218f5e7e3267d445b03312c9565f814809eb9ced \
  --ruleset-id 27648102 --release-scope subsequent-ovh-production \
  --replaces-release 17d3b785537f8e0f70661386e819fdc2bfcdbef1 \
  --replaces-image sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d \
  --expected-final-tag 0032_v2_pilot_programme | tee "$C/writer-output.json"
echo "== 2. Signature (votre phrase de passe)"
ssh-keygen -Y sign -f "$KEY" -n teka-release-approval@v1 "$C/bundle/offline-approval.json"
echo "== 3. Vérification locale de la signature"
printf 'teka-release-owner namespaces="teka-release-approval@v1" %s\n' "$(awk '{print $1, $2}' "$KEY.pub")" > "$C/allowed_signers.local"
ssh-keygen -Y verify -f "$C/allowed_signers.local" -I teka-release-owner -n teka-release-approval@v1 -s "$C/bundle/offline-approval.json.sig" < "$C/bundle/offline-approval.json"
REC=$(shasum -a 256 "$C/bundle/offline-approval.json" | cut -d' ' -f1); echo "record_sha256=$REC" | tee "$C/record-sha256.txt"
echo "== 4. Copie vers WEB (vps-fd370808)"
ssh "${SSHW[@]}" ubuntu@51.222.220.78 "test \"\$(hostname)\" = vps-fd370808 && test ! -e /home/ubuntu/teka-incoming/$SHA && mkdir -m 700 /home/ubuntu/teka-incoming/$SHA"
scp "${SSHW[@]}" -q "$C"/bundle/* ubuntu@51.222.220.78:/home/ubuntu/teka-incoming/$SHA/
ssh "${SSHW[@]}" ubuntu@51.222.220.78 "cd /home/ubuntu/teka-incoming/$SHA && sha256sum offline-approval.json && ls | wc -l"
echo "TERMINÉ : enregistrement $REC signé et copié. Rien n'est chargé ni déployé."
