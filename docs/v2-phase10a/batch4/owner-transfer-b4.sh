#!/bin/bash
# Teka Edu Phase 10-A, batch 4: run by the OWNER on the Mac, from the same clean release checkout as owner-envelope-b4.sh.
# Copies files to WEB's drop zone /home/ubuntu/teka-incoming/batch4/ (owned by ubuntu). It installs nothing:
# web-install-b4.sh (as root on WEB) does.
#   owner-transfer-b4.sh media --release <SHA> --package <dir>
#        the package's media directory <M>/ = manifest.json + every media file, plus web-install-b4.sh; checked on WEB
#   owner-transfer-b4.sh input --release <SHA> --package <dir> --name pub-<N>
#        the signed envelope (approval.json, approval.sig, approver.pem), the audio gate and acceptance state (as
#        audio-gate.json and acceptance-state.json) and the whole package as package/
# Same refusals as the envelope script for the tree, the record and the package (lib-b4.sh). Never copies a private key.
set -euo pipefail
umask 077
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
# shellcheck source=lib-b4.sh
source "$HERE/lib-b4.sh"
usage() { echo "usage: owner-transfer-b4.sh media|input --release <SHA> --package <dir> [--name pub-<N>]" >&2; exit 2; }
WHAT=${1:-}; shift || true
RELEASE="" PKGARG="" NAME=""
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] || usage
  case "$1" in --release) RELEASE=$2 ;; --package) PKGARG=$2 ;; --name) NAME=$2 ;; *) usage ;; esac
  shift 2
done
case "$WHAT" in media) ;; input) [ -n "$NAME" ] || usage ;; *) usage ;; esac
[ -n "$RELEASE" ] && [ -n "$PKGARG" ] || usage

OUT=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a-prod/batch4/input
DEST=/home/ubuntu/teka-incoming/batch4
W=ubuntu@51.222.220.78
SSHW=(-F /dev/null -i "$HOME/.ssh/ovh_wordpress" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$HOME/.ssh/known_hosts"
      -o ControlMaster=no -o ControlPath=none -o ServerAliveInterval=30 -o ServerAliveCountMax=3)
export COPYFILE_DISABLE=1   # no macOS ._ files in the tar stream
remote() { ssh "${SSHW[@]}" "$W" "test \"\$(hostname)\" = vps-fd370808 && $1" || die "commande refusée ou échouée sur WEB"; }
stream() { ssh "${SSHW[@]}" "$W" "test \"\$(hostname)\" = vps-fd370808 && $1" || die "copie refusée ou échouée sur WEB"; }   # stdin = tar stream
PROD_PIN=5da1211d048d013397342d6182c1696c4aa9563e00b81d43374f7e39e5cdcb81
export PATH=/Users/Apple/.nvm/versions/node/v24.23.0/bin:$PATH

b4_tree "$RELEASE"
b4_record
b4_package "$PKGARG"
M=$REC_NEW_MANIFEST
NM=$((REC_MEDIA_FILES + 1))
case "$WHAT" in
  media)
    remote "test ! -e $DEST/media/$M && mkdir -p -m 700 $DEST/media/$M"
    scp "${SSHW[@]}" -q "$HERE/web-install-b4.sh" "$W:$DEST/web-install-b4.sh"
    (cd "$PKG" && ls | grep -E '^([0-9a-f]{64}\.[a-z0-9]+|manifest\.json)$' | tar --no-mac-metadata -cf - -T -) \
      | stream "tar -C $DEST/media/$M --no-same-owner -xf -"
    # On WEB: NM entries, manifest.json hashes to M, every media file hashes to its own name.
    remote "cd $DEST/media/$M && test \$(ls -A | wc -l) = $NM && test \"\$(sha256sum manifest.json | cut -d' ' -f1)\" = $M && for f in *.*; do [ \$f = manifest.json ] || [ \"\$(sha256sum \"\$f\" | cut -d' ' -f1)\" = \"\${f%%.*}\" ] || { echo BAD \$f; exit 1; }; done && echo MEDIA-OK $NM"
    echo "Sur WEB (session ssh -t), vérifiez puis installez :"
    echo "  sha256sum $DEST/web-install-b4.sh     # attendu $(sha_of "$HERE/web-install-b4.sh")"
    echo "  sudo bash $DEST/web-install-b4.sh media $M"
    ;;
  input)
    [[ "$NAME" =~ ^pub-[1-9][0-9]{0,2}$ ]] || die "nom attendu : pub-<N>"
    b4_audio
    S=$OUT/$NAME
    b4_actor "$HOME/.config/teka-v2-approver/actor-user-id"
    for f in approval.json approval.sig approver.pem b4-receipt.json; do [ -f "$S/$f" ] || die "$S/$f absent (owner-envelope-b4.sh d'abord)"; done
    LIST=$(python3 -I - "$S/approval.json" "$S/b4-receipt.json" "$REC_PACKAGE_SHA256" "$M" "$REC_AUDIO_GATE_SHA256" "$RELEASE" "$(sha_of "$S/approval.json")" "$ACTOR" <<'PY'
import json, sys
fa, fr, subj, new, gate, rel, asha, actor = sys.argv[1:]
a, r = json.load(open(fa)), json.load(open(fr))
ok = a["action"] == "publish" and a["subjectSha256"] == subj and new in a["manifestDigests"] and a["audioGateSha256"] == gate \
     and r["release"] == rel and r["mode"] == "production" and r["newManifestSha256"] == new and r["approvalSha256"] == asha \
     and a["manifestDigests"] == sorted(set(r["recordedManifestsAtSigning"] + [new])) and a["actorUserId"] == actor
if not ok: sys.exit(1)
print(",".join(r["recordedManifestsAtSigning"]))
PY
) || die "l'enveloppe $S ne correspond pas à cette version, ce paquet ou son reçu"
    # The production verifier again (signature, pinned key, subject, audio gate, list, expiry) before anything is copied.
    (cd "$REPO" && node_modules/.bin/tsx docs/v2-phase09b/batch3/envelope-tool.ts verify publish "$S" --operator proprietaire-teka \
      --system-identifier 7697312740553973564 --pin "$PROD_PIN" --package "$PKG" --audio-gate "$REC_AUDIO_GATE" \
      --audio-state "$REC_AUDIO_STATE" --manifest-digests "$LIST") || die "l'enveloppe ne passe plus le vérificateur (expirée ?) : refaites-en une avec un nouveau nom"
    remote "test ! -e $DEST/input/$NAME && mkdir -p -m 700 $DEST/input/$NAME/package"
    (cd "$S" && tar --no-mac-metadata -cf - approval.json approval.sig approver.pem) | stream "tar -C $DEST/input/$NAME --no-same-owner -xf -"
    A=$(mktemp -d); trap 'rm -rf "$A"' EXIT
    cp "$REC_AUDIO_GATE" "$A/audio-gate.json"; cp "$REC_AUDIO_STATE" "$A/acceptance-state.json"
    (cd "$A" && tar --no-mac-metadata -cf - audio-gate.json acceptance-state.json) | stream "tar -C $DEST/input/$NAME --no-same-owner -xf -"
    (cd "$PKG" && tar --no-mac-metadata -cf - .) | stream "tar -C $DEST/input/$NAME/package --no-same-owner -xf -"
    NP=$(find "$PKG" -type f | wc -l | tr -d ' ')
    # On WEB, compared automatically: the 7 key files against the Mac's hashes, and the file count.
    CHK=$(cd "$S" && for f in approval.json approval.sig approver.pem; do printf '%s  %s\n' "$(sha_of "$f")" "$f"; done
          printf '%s  audio-gate.json\n%s  acceptance-state.json\n%s  package/package.json\n%s  package/manifest.json\n' \
            "$REC_AUDIO_GATE_SHA256" "$REC_AUDIO_STATE_SHA256" "$REC_PACKAGE_SHA256" "$M")
    remote "cd $DEST/input/$NAME && printf '%s\n' '$CHK' | sha256sum -c --quiet - && test \$(find . -type f | wc -l) = $((5 + NP)) && echo INPUT-OK $((5 + NP))"
    echo "Sur WEB (session ssh -t) : sudo bash $DEST/web-install-b4.sh input $NAME"
    ;;
esac
echo "TERMINÉ ($WHAT). Rien n'est installé : web-install-b4.sh sur WEB."
