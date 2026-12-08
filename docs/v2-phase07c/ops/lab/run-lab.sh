#!/usr/bin/env bash
# Phase 07-C ops LAB: builds the lab image, starts ONE disposable container (systemd PID 1, --network none, label
# teka.p07c.ops.lab=1), copies the proposal units and tools in, runs lab-tests.sh inside, copies results out, removes it.
#   bash docs/v2-phase07c/ops/lab/run-lab.sh <new evidence dir> [--platform linux/amd64]
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); REPO=$(cd "$HERE/../../../.." && pwd)
OUT=${1:?evidence dir}; PLAT=${3:-}
[ ! -e "$OUT" ] || [ -z "$(ls -A "$OUT")" ] || { echo "evidence dir not empty"; exit 1; }
mkdir -p "$OUT"
IMG=teka-p07c-ops-systemd-lab:local; C=teka-p07c-ops-sdlab-$$
pf=(); [ -z "$PLAT" ] || pf=(--platform "$PLAT")
docker build -q "${pf[@]}" -t "$IMG" "$HERE" >"$OUT/image.id"
docker run -d "${pf[@]}" --name "$C" --label teka.p07c.ops.lab=1 --privileged --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw \
  --tmpfs /run --tmpfs /run/lock --network none "$IMG" >/dev/null
trap 'docker rm -f "$C" >/dev/null 2>&1 || true' EXIT
for i in $(seq 1 60); do s=$(docker exec "$C" systemctl is-system-running 2>/dev/null || true); case "$s" in running|degraded) break;; esac; sleep 1; done
echo "system state: $s" >"$OUT/system-state.txt"
docker exec "$C" mkdir -p /lab/units /lab/tools /lab/tests /lab/out
docker cp "$REPO/docs/v2-phase07c/ops/systemd/." "$C:/lab/units/"
docker cp "$REPO/scripts/v2/media-backup/teka_media_backup.py" "$C:/lab/tools/"
docker cp "$REPO/scripts/v2/media-backup/teka_media_offsite.py" "$C:/lab/tools/"
docker cp "$REPO/scripts/v2/media-backup/tests/." "$C:/lab/tests/"
docker cp "$HERE/lab-tests.sh" "$C:/lab/lab-tests.sh"
rc=0; docker exec "$C" bash /lab/lab-tests.sh >"$OUT/lab-tests.log" 2>&1 || rc=$?
docker cp "$C:/lab/out/." "$OUT/"
docker exec "$C" sh -c 'uname -m; systemctl --version | head -1; python3 --version; age --version; rsync --version | head -1; rclone version | head -1' >"$OUT/versions.txt" 2>&1 || true
echo "lab exit=$rc at=$(date -u +%FT%TZ)" >"$OUT/exit"
exit $rc
