#!/bin/bash
# TEST ONLY (kit-check.sh section H), run INSIDE a disposable container: builds a fake WEB layout in the container's own
# filesystem, applies one case's mutation to the drop zone, runs the real web-install-b4.sh (mounted read-only at /kit),
# and prints KEY=VALUE results.   case.sh <pilot M> <new M> <case> <web-install args...>
set -u; PM=$1; NM=$2; CASE=$3; shift 3
R=/srv/tootiye/production; INC=/home/ubuntu/teka-incoming/batch4
install -d -m 755 $R $R/media $R/media/v2-release $R/media/v2-release/$PM $R/operator-input
echo "V2_MEDIA_ROOT=$R/media/v2-release" > $R/teka-release-target.conf
mkdir -p $INC/media $INC/input && cp -R /fixture/media-new $INC/media/$NM && cp -R /fixture/input-pub-2 $INC/input/pub-2 && chown -R 1000:1000 /home/ubuntu
case "$CASE" in
  dotfile) echo x > "$INC/media/$NM/.hidden" ;;
  missing) rm "$(ls -d $INC/media/$NM/*.webp | head -1)" ;;
  flipped) f=$(ls -d $INC/media/$NM/*.wav | head -1); printf 'x' >> "$f" ;;
  renamed) f=$(ls -d $INC/media/$NM/*.webp | head -1); mv "$f" "$INC/media/$NM/$(printf '%064d' 1).webp" ;;
  nopilot) rmdir "$R/media/v2-release/$PM" ;;
  input-missing) rm "$INC/input/pub-2/approval.sig" ;;
esac
bash /kit/web-install-b4.sh "$@" > /tmp/out 2>&1; echo "RC=$?"; grep -o 'REFUSED: .*' /tmp/out | head -1 | sed 's/^/WHY=/'
if [ "$CASE" = repeat ]; then bash /kit/web-install-b4.sh "$@" > /tmp/out2 2>&1; echo "RC2=$?"; cat /tmp/out2; fi
T=$R/media/v2-release/$NM; [ "$1" = input ] && T=$R/operator-input/$2
echo "TARGET=$([ -d "$T" ] && echo yes || echo no)"
[ -d "$T" ] && echo "ENTRIES=$(find "$T" -type f | wc -l) OWNER=$(stat -c %U:%G "$T") NOT644=$(find "$T" -type f ! -perm 644 | wc -l) NOT755=$(find "$T" -type d ! -perm 755 | wc -l) NOTROOT=$(find "$T" ! -user root | wc -l)"
echo "STAGING=$(ls -A $R/media $R | grep -c staging)"
echo "ROOTLIST=$(ls -A $R/media/v2-release | tr '\n' ',')"
cat /tmp/out
