#!/bin/bash
# Teka Edu Phase 10-A, batch 4: run on WEB (vps-fd370808) as root:
#   sudo bash /home/ubuntu/teka-incoming/batch4/web-install-b4.sh media <M 64 hex>
#   sudo bash /home/ubuntu/teka-incoming/batch4/web-install-b4.sh input pub-<N>
# Same layouts and rules as docs/v2-phase09b/batch3/web-install.sh (teka-dbops.sh media_root_ok / v2_media_ok, input_dir):
# root-owned, directories 755, files 644, no symlink, no group/world write, the media root holding ONLY <64-hex>/ dirs.
# Differences: the drop zone is batch4/, the manifest digest and input name are arguments, the media root must ALREADY
# hold the published pilot manifest (additive install: an existing digest directory is never touched), and every check
# runs on the SEALED root-owned staging copy (not on the ubuntu-writable drop zone): manifest.json hashes to <M>, the
# entries are exactly manifest.json + one <sha256>.<ext> per distinct asset sha256 of the manifest (no dotfile, no other
# name), and every media file hashes to its name. Then ONE rename; nothing is overwritten.
set -euo pipefail
ROOT=/srv/tootiye/production
CONF=$ROOT/teka-release-target.conf
INC=/home/ubuntu/teka-incoming/batch4
PILOT=758206a9e8495afb3c141ad42d12e64024f5da1b64f58598a0f4ad3cf69fc8c4
die() { echo "web-install-b4: REFUSED: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "run as root (sudo)"
[ "$(hostname)" = vps-fd370808 ] || die "not WEB"
seal() { # dir: root-owned, 755/644, no special file or symlink
  [ -z "$(find "$1" \( -type l -o ! \( -type f -o -type d \) \))" ] || die "symlink or special file in $1"
  chown -R root:root "$1"; find "$1" -type d -exec chmod 755 {} +; find "$1" -type f -exec chmod 644 {} +
}
case "${1:-}" in
  media)
    M=${2:-}; [[ "$M" =~ ^[0-9a-f]{64}$ ]] || die "media <64-hex manifest digest>"
    [ "$M" != "$PILOT" ] || die "the pilot manifest is already installed (batch 3)"
    MR=$(grep -E '^V2_MEDIA_ROOT=' "$CONF" | cut -d= -f2-)
    [ "$MR" = "$ROOT/media/v2-release" ] || die "V2_MEDIA_ROOT in the conf is not $ROOT/media/v2-release"
    [ -d "$MR" ] && [ ! -L "$MR" ] && [ "$(stat -c %U "$MR")" = root ] && [ -z "$(find "$MR" -maxdepth 0 \( -perm -020 -o -perm -002 \))" ] \
      || die "$MR missing, a symlink, not root-owned, or group/world-writable"
    [ -d "$MR/$PILOT" ] && [ ! -L "$MR/$PILOT" ] || die "$MR/$PILOT (the published pilot media) is missing: stop"
    S=$INC/media/$M
    [ -d "$S" ] && [ ! -L "$S" ] || die "$S missing (owner-transfer-b4.sh media)"
    [ ! -e "$MR/$M" ] || die "$MR/$M exists: nothing overwritten"
    TMP=$ROOT/media/.v2-staging-$M
    [ ! -e "$TMP" ] || die "$TMP exists (an earlier interrupted run): inspect and remove it"
    cp -R "$S" "$TMP"; seal "$TMP"
    # From here on only the sealed root-owned copy is read.
    python3 -I - "$TMP" "$M" <<'PY' || { rm -rf "$TMP"; die "staged media do not match manifest $M (staging removed)"; }
import hashlib, json, os, re, sys
d, m = sys.argv[1:]
def h(p):
    s = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""): s.update(b)
    return s.hexdigest()
if h(os.path.join(d, "manifest.json")) != m: sys.exit("manifest.json does not hash to the digest")
want = {a["sha256"] for a in json.load(open(os.path.join(d, "manifest.json")))["assets"]}
names = os.listdir(d)
media = [n for n in names if n != "manifest.json"]
bad = [n for n in media if not re.fullmatch(r"[0-9a-f]{64}\.[a-z0-9]+", n)]
if bad: sys.exit(f"unexpected entries: {bad[:5]}")
got = [n.split(".")[0] for n in media]
if len(got) != len(set(got)) or set(got) != want: sys.exit(f"name set differs from the manifest: {len(set(got))} vs {len(want)}")
wrong = [n for n in media if h(os.path.join(d, n)) != n.split(".")[0]]
if wrong: sys.exit(f"files not hashing to their name: {wrong[:5]}")
print(f"staged {len(names)} entries = manifest.json + {len(want)} media, all verified")
PY
    mv -T "$TMP" "$MR/$M"
    echo "installed $MR/$M ($(ls "$MR/$M" | wc -l) entries)"
    ls -la "$MR" ;;
  input)
    NAME=${2:-}; [[ "$NAME" =~ ^pub-[1-9][0-9]{0,2}$ ]] || die "name: pub-<N>"
    S=$INC/input/$NAME
    for f in approval.json approval.sig approver.pem audio-gate.json acceptance-state.json package/package.json package/manifest.json; do
      [ -f "$S/$f" ] || die "$S/$f missing"
    done
    [ -d "$ROOT/operator-input" ] || die "$ROOT/operator-input missing (batch 3 created it)"
    [ ! -e "$ROOT/operator-input/$NAME" ] || die "operator-input/$NAME exists: nothing overwritten (use a new pub-<N>)"
    TMP=$ROOT/.operator-input-staging-$NAME
    [ ! -e "$TMP" ] || die "$TMP exists (an earlier interrupted run): inspect and remove it"
    cp -R "$S" "$TMP"; seal "$TMP"
    for f in approval.json approval.sig approver.pem audio-gate.json acceptance-state.json package/package.json package/manifest.json; do
      [ -f "$TMP/$f" ] || { rm -rf "$TMP"; die "staged $f missing (staging removed)"; }
    done
    mv -T "$TMP" "$ROOT/operator-input/$NAME"
    cd "$ROOT/operator-input/$NAME" && sha256sum approval.json approval.sig approver.pem audio-gate.json package/package.json && find . -type f | wc -l ;;
  *) die "usage: media <M> | input pub-<N>" ;;
esac
