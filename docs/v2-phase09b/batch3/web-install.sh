#!/bin/bash
# Teka Edu Phase 09-B, batch 3: run on WEB (vps-fd370808) as root: `sudo bash web-install.sh media|input <name>`.
# Installs what owner-transfer.sh dropped in /home/ubuntu/teka-incoming/batch3/ into the exact layouts teka-dbops.sh and
# teka-release.sh accept (media_root_ok / v2_media_ok, input_dir): root-owned, directories 755, files 644, no symlink,
# no group/world write, the media root holding ONLY <64-hex manifest digest>/ directories. Staging happens next to the
# target on the same filesystem, then ONE rename; an existing target is never overwritten. No database, no container.
set -euo pipefail
ROOT=/srv/tootiye/production
CONF=$ROOT/teka-release-target.conf
INC=/home/ubuntu/teka-incoming/batch3
M=758206a9e8495afb3c141ad42d12e64024f5da1b64f58598a0f4ad3cf69fc8c4
die() { echo "web-install: REFUSED: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "run as root (sudo)"
[ "$(hostname)" = vps-fd370808 ] || die "not WEB"
seal() { # dir: root-owned, 755/644, no special file or symlink
  [ -z "$(find "$1" \( -type l -o ! \( -type f -o -type d \) \))" ] || die "symlink or special file in $1"
  chown -R root:root "$1"; find "$1" -type d -exec chmod 755 {} +; find "$1" -type f -exec chmod 644 {} +
}
case "${1:-}" in
  media)
    MR=$(grep -E '^V2_MEDIA_ROOT=' "$CONF" | cut -d= -f2-)
    [ "$MR" = "$ROOT/media/v2-release" ] || die "V2_MEDIA_ROOT in the conf is not $ROOT/media/v2-release (set the conf first, BATCH-3.md §1)"
    S=$INC/media/$M
    [ -d "$S" ] || die "$S missing (owner-transfer.sh media)"
    [ "$(ls "$S" | wc -l)" = 444 ] || die "444 entries expected"
    [ "$(sha256sum < "$S/manifest.json" | cut -d' ' -f1)" = "$M" ] || die "manifest.json does not hash to $M"
    for f in "$S"/*; do n=${f##*/}; [ "$n" = manifest.json ] || [ "$(sha256sum < "$f" | cut -d' ' -f1)" = "${n%%.*}" ] || die "$n does not hash to its name"; done
    for d in "$ROOT/media" "$MR"; do [ -d "$d" ] || install -d -o root -g root -m 755 "$d"; done   # never re-modes an existing dir
    [ ! -L "$MR" ] && [ "$(stat -c %U "$MR")" = root ] && [ -z "$(find "$MR" -maxdepth 0 \( -perm -020 -o -perm -002 \))" ] || die "$MR is a symlink, not root-owned, or group/world-writable"
    [ ! -e "$MR/$M" ] || die "$MR/$M exists: nothing overwritten"
    TMP=$ROOT/media/.v2-staging-$M
    [ ! -e "$TMP" ] || die "$TMP exists (an earlier interrupted run): inspect and remove it"
    cp -R "$S" "$TMP"; seal "$TMP"
    mv -T "$TMP" "$MR/$M"
    echo "installed $MR/$M ($(ls "$MR/$M" | wc -l) entries)"
    ls -la "$MR" ;;
  input)
    NAME=${2:-}; [[ "$NAME" =~ ^(cal-1|pub-1|inv-1|act-ro-1|act-on-1)$ ]] || die "name: cal-1 | pub-1 | inv-1 | act-ro-1 | act-on-1"
    S=$INC/input/$NAME
    [ -f "$S/approval.json" ] && [ -f "$S/approval.sig" ] && [ -f "$S/approver.pem" ] || die "$S incomplete"
    [ -d "$ROOT/operator-input" ] || install -d -o root -g root -m 755 "$ROOT/operator-input"
    [ ! -e "$ROOT/operator-input/$NAME" ] || die "operator-input/$NAME exists: nothing overwritten"
    TMP=$ROOT/.operator-input-staging-$NAME
    [ ! -e "$TMP" ] || die "$TMP exists (an earlier interrupted run): inspect and remove it"
    cp -R "$S" "$TMP"; seal "$TMP"
    mv -T "$TMP" "$ROOT/operator-input/$NAME"
    cd "$ROOT/operator-input/$NAME" && sha256sum approval.json approval.sig approver.pem && find . -type f | wc -l ;;
  *) die "usage: media | input <name>" ;;
esac
