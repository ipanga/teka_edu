#!/bin/bash
# Teka Edu Phase 09-B, batch 3: run by the OWNER on the Mac. Copies files to WEB's drop zone
# (/home/ubuntu/teka-incoming/batch3/, owned by ubuntu). It installs nothing: web-install.sh (as root on WEB) does.
#   owner-transfer.sh media          the pilot media directory <M>/ = manifest.json + the 443 media files (444 entries)
#   owner-transfer.sh input <name>   one operator input (cal-1 | pub-1 | inv-1 | act-ro-1 | act-on-1); pub-1 also carries
#                                    package/ (the whole pilot package), audio-gate-pilot.json and acceptance-state.json
# Never copies a private key: only approval.json, approval.sig, approver.pem (public) and the release inputs.
set -euo pipefail
WHAT=${1:?media | input <name>}
PKG=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/release/pilot-package-bd220d6a/release
FREEZE=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/freeze-final-11
OUT=${OUT:-/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09b-prod/batch3/input}
M=758206a9e8495afb3c141ad42d12e64024f5da1b64f58598a0f4ad3cf69fc8c4
DEST=/home/ubuntu/teka-incoming/batch3
SSHW=(-F /dev/null -i "$HOME/.ssh/ovh_wordpress" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$HOME/.ssh/known_hosts" -o ControlMaster=no -o ControlPath=none)
W=ubuntu@51.222.220.78
export COPYFILE_DISABLE=1   # no macOS ._ files in the tar stream
remote() { ssh "${SSHW[@]}" "$W" "test \"\$(hostname)\" = vps-fd370808 && $1"; }
case "$WHAT" in
  media)
    [ "$(shasum -a 256 "$PKG/manifest.json" | cut -d' ' -f1)" = "$M" ] || { echo "manifest.json ne correspond pas à $M"; exit 3; }
    n=$(cd "$PKG" && ls | grep -cE '^[0-9a-f]{64}\.[a-z0-9]+$'); [ "$n" = 443 ] || { echo "443 médias attendus, $n trouvés"; exit 3; }
    remote "test ! -e $DEST/media/$M && mkdir -p -m 700 $DEST/media/$M"
    scp "${SSHW[@]}" -q "$(dirname "$0")/web-install.sh" "$W:$DEST/web-install.sh"
    (cd "$PKG" && ls | grep -E '^([0-9a-f]{64}\.[a-z0-9]+|manifest\.json)$' | tar --no-mac-metadata -cf - -T -) \
      | ssh "${SSHW[@]}" "$W" "tar -C $DEST/media/$M --no-same-owner -xf -"
    # Remote check: 444 entries, manifest.json hashes to M, every media file hashes to its own name.
    remote "cd $DEST/media/$M && test \$(ls | wc -l) = 444 && test \"\$(sha256sum manifest.json | cut -d' ' -f1)\" = $M && for f in *.*; do [ \$f = manifest.json ] || [ \"\$(sha256sum \"\$f\" | cut -d' ' -f1)\" = \"\${f%%.*}\" ] || { echo BAD \$f; exit 1; }; done && echo MEDIA-OK 444"
    ;;
  input)
    NAME=${2:?input name}
    case "$NAME" in cal-1|pub-1|inv-1|act-ro-1|act-on-1) ;; *) echo "nom inconnu : $NAME"; exit 3 ;; esac
    S=$OUT/$NAME
    for f in approval.json approval.sig approver.pem; do [ -f "$S/$f" ] || { echo "$S/$f absent (owner-envelope.sh d'abord)"; exit 3; }; done
    remote "test ! -e $DEST/input/$NAME && mkdir -p -m 700 $DEST/input/$NAME"
    (cd "$S" && tar --no-mac-metadata -cf - approval.json approval.sig approver.pem) | ssh "${SSHW[@]}" "$W" "tar -C $DEST/input/$NAME --no-same-owner -xf -"
    if [ "$NAME" = pub-1 ]; then
      (cd "$FREEZE" && tar --no-mac-metadata -cf - audio-gate-pilot.json acceptance-state.json) | ssh "${SSHW[@]}" "$W" "tar -C $DEST/input/$NAME --no-same-owner -xf -"
      remote "mkdir -m 700 $DEST/input/$NAME/package"
      (cd "$PKG" && tar --no-mac-metadata -cf - .) | ssh "${SSHW[@]}" "$W" "tar -C $DEST/input/$NAME/package --no-same-owner -xf -"
    fi
    remote "cd $DEST/input/$NAME && sha256sum approval.json approval.sig approver.pem && find . -type f | wc -l"
    (cd "$S" && shasum -a 256 approval.json approval.sig approver.pem)
    [ "$NAME" != pub-1 ] || echo "attendu sur WEB : 3 + 2 + 446 = 451 fichiers"
    ;;
  *) echo "usage: media | input <name>"; exit 3 ;;
esac
echo "TERMINÉ ($WHAT). Rien n'est installé : web-install.sh sur WEB."
