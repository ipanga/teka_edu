#!/usr/bin/env bash
# Phase 07-C ops LAB ONLY (runs INSIDE the disposable systemd container started by run-lab.sh). Fictional data only.
# Every step: name, expected, actual exit, PASS/FAIL into /lab/out/steps.tsv. Lab deviations from production are listed
# in /lab/out/deviations.txt (fake aws stand-in, local stub HTTP endpoint, a ReadWritePaths drop-in for the stand-in).
set -uo pipefail
O=/lab/out; mkdir -p "$O"; : >"$O/steps.tsv"
T=/usr/local/lib/teka-edu-ops/media-backup
MEDIA=/srv/tootiye/production/media/v2-release
RPARENT=/srv/tootiye/backup/teka-media-backup; REPO=$RPARENT/teka-v2-media
U=teka-media-backup
step() { # step NAME EXPECT(0|nz) cmd...
  local n=$1 want=$2 rc=0; shift 2
  echo "=== $n: $*" >>"$O/steps.log"
  "$@" >>"$O/steps.log" 2>&1 || rc=$?
  local ok=FAIL
  if [ "$want" = 0 ] && [ $rc = 0 ]; then ok=PASS; elif [ "$want" = nz ] && [ $rc != 0 ]; then ok=PASS; fi
  printf '%s\t%s\t%s\t%s\n' "$n" "$want" "$rc" "$ok" | tee -a "$O/steps.tsv"
}
wait_inactive() { local u=$1 i; for i in $(seq 1 600); do s=$(systemctl show -p ActiveState --value "$u"); case "$s" in activating|deactivating|reloading) sleep 0.5;; *) echo "$u $s"; return 0;; esac; done; return 1; }
result_is() { [ "$(systemctl show -p Result --value "$1")" = "$2" ] && echo "$1 Result=$2"; }
stub_has() { grep -q "$1" /var/log/stub.log && echo "stub received: $1"; }

cat >"$O/deviations.txt" <<'EOF'
LAB DEVIATIONS (not production):
- The S3 destination is tests/fake_aws.py installed as /usr/local/bin/aws (a local stand-in; no OVHcloud, no network).
- The heartbeat/alert endpoint is a local stub HTTP server on 127.0.0.1:8765 (URL files point to it; notify.sh allows
  http://127.0.0.1:* only for this purpose).
- teka-v2-media-offsite.service gets a lab drop-in: ReadWritePaths=/srv/fake-s3 (the stand-in's storage) and the
  stand-in's environment. Production needs neither (HTTPS to the endpoint).
- The container runs --privileged with --network none; host kernel = Docker Desktop LinuxKit VM.
EOF

# ------------------------------------------------------------------ install (the proposed owner procedure, lab values)
install -d -m 0755 "$T" /etc/teka-edu-ops
install -m 0644 /lab/tools/teka_media_backup.py /lab/tools/teka_media_offsite.py "$T/"
install -m 0755 /lab/units/notify.sh "$T/"
cp /lab/units/*.service /lab/units/*.timer /etc/systemd/system/
id "$U" >/dev/null 2>&1 || useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$U"
install -d -o root -g root -m 0755 /srv/tootiye /srv/tootiye/backup /srv/tootiye/production /srv/tootiye/production/media
install -d -o "$U" -g "$U" -m 0700 "$RPARENT"
install -d -o root -g 1000 -m 0750 "$MEDIA"
setfacl -m "u:$U:rx" "$MEDIA"; setfacl -d -m "u:$U:rx" "$MEDIA"
# Synthetic, fictional manifest directories in the production install shape (root:1000, dirs 0750, files 0440).
python3 -I - <<'PY'
import os, sys
sys.path[:0] = ["/lab/tools", "/lab/tests"]
from test_teka_media_backup import add_manifest_dir
for i in range(4):
    add_manifest_dir("/srv/tootiye/production/media/v2-release", f"LAB{i}", media=5)
PY
fix_media() { find "$MEDIA" -mindepth 1 -type d -exec chown root:1000 {} + -exec chmod 0750 {} +; find "$MEDIA" -type f -exec chown root:1000 {} + -exec chmod 0440 {} +; }
fix_media
# age identity (stands for the owner's OFFLINE identity: in production it never lives on the VPS)
install -d -m 0700 /root/owner; age-keygen -o /root/owner/identity.txt 2>/dev/null; age-keygen -y /root/owner/identity.txt >/etc/teka-edu-ops/media-backup-recipients.txt
chmod 0644 /etc/teka-edu-ops/media-backup-recipients.txt
# stub endpoint + URL files (root 0600) + fake aws stand-in
cat >/usr/local/bin/stub-http.py <<'PY'
import http.server
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        b = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        open("/var/log/stub.log", "a").write(f"{self.path} {b}\n"); self.send_response(200); self.end_headers()
    def log_message(self, *a): pass
http.server.HTTPServer(("127.0.0.1", 8765), H).serve_forever()
PY
cat >/etc/systemd/system/lab-stub.service <<'EOF'
[Service]
ExecStart=/usr/bin/python3 -I /usr/local/bin/stub-http.py
EOF
: >/var/log/stub.log
for j in teka-v2-media-backup teka-v2-media-offsite; do
  printf 'http://127.0.0.1:8765/hb/%s\n' "$j" >/etc/teka-edu-ops/$j-heartbeat.url
  printf 'http://127.0.0.1:8765/alert/%s\n' "$j" >/etc/teka-edu-ops/$j-alert.url
done
chmod 0600 /etc/teka-edu-ops/*.url
printf '#!/bin/sh\nexec /usr/bin/python3 -I /lab/tests/fake_aws.py "$@"\n' >/usr/local/bin/aws; chmod 0755 /usr/local/bin/aws
chmod -R a+rX /lab/tests
install -d -o "$U" -g "$U" -m 0700 /srv/fake-s3
printf '[ovh-media]\naws_access_key_id = FICTIONAL\naws_secret_access_key = FICTIONAL\n' >/etc/teka-edu-ops/media-offsite-aws-credentials; chmod 0600 /etc/teka-edu-ops/media-offsite-aws-credentials
# The proposed env file with ONE lab change, the endpoint (the stand-in): profile, lock and sample args are the proposal's.
sed -e 's#https://s3.eu-west-par.io.cloud.ovh.net#http://stand-in#g' /lab/units/media-offsite.env.example | grep -v '^#' >/etc/teka-edu-ops/media-offsite.env
for u in teka-v2-media-offsite teka-v2-media-offsite-check; do
  install -d /etc/systemd/system/$u.service.d
  printf '[Service]\nReadWritePaths=/srv/fake-s3\nEnvironment=FAKE_S3_ROOT=/srv/fake-s3 TEKA_OFFSITE_TEST_ENDPOINT_OK=1\n' >/etc/systemd/system/$u.service.d/lab.conf
done
systemctl daemon-reload; systemctl start lab-stub.service; sleep 1

# ------------------------------------------------------------------ static checks
U_ALL="teka-v2-media-backup.service teka-v2-media-backup.timer teka-v2-media-offsite.service teka-v2-media-offsite-check.service teka-v2-media-offsite-check.timer teka-v2-media-heartbeat@teka-v2-media-backup.service teka-v2-media-alert@teka-v2-media-backup.service"
step systemd_analyze_verify 0 bash -c "cd /etc/systemd/system && systemd-analyze verify $U_ALL"
step env_file_names_profile_and_lock_check 0 bash -c "[ \"\$(grep -c -- '--aws-profile ovh-media' /etc/teka-edu-ops/media-offsite.env)\" = 2 ] && grep -q -- '--expect-object-lock' /etc/teka-edu-ops/media-offsite.env && grep -qx '\[ovh-media\]' /etc/teka-edu-ops/media-offsite-aws-credentials"
for u in teka-v2-media-backup.service teka-v2-media-offsite.service teka-v2-media-offsite-check.service teka-v2-media-heartbeat@teka-v2-media-backup.service teka-v2-media-alert@teka-v2-media-backup.service; do
  systemd-analyze security --no-pager "$u" >"$O/security-$u.txt" 2>&1
  step "security_exposure_$u" 0 bash -c "tail -1 '$O/security-$u.txt' | tee -a '$O/security-summary.txt'"
done
step systemd_analyze_security_offline_json 0 bash -c "systemd-analyze security --offline=true --json=short /etc/systemd/system/teka-v2-media-backup.service /etc/systemd/system/teka-v2-media-offsite.service /etc/systemd/system/teka-v2-media-offsite-check.service > '$O/security-offline.json'"

# ------------------------------------------------------------------ least privilege of the layout
step repo_parent_owner_mode 0 bash -c "stat -c '%U %a' $RPARENT | grep -qx '$U 700'"
step media_readable_by_backup_user_via_acl 0 sudo -u "$U" find "$MEDIA" -type f -name manifest.json -exec cat {} +
step media_not_writable_by_backup_user nz sudo -u "$U" touch "$MEDIA/x"
step other_user_cannot_list_repo_parent nz sudo -u nobody ls "$RPARENT"

# ------------------------------------------------------------------ owner's one-time init, then the timer path
step timer_never_inits_repo nz systemctl start teka-v2-media-backup.service
wait_inactive teka-v2-media-backup.service >/dev/null; sleep 2
step no_repo_created_by_failed_unit nz test -e "$REPO"
step alert_sent_on_failure 0 stub_has "/alert/teka-v2-media-backup/fail teka-v2-media-backup failed"
systemctl reset-failed
step owner_init_repo 0 sudo -u "$U" python3 -I "$T/teka_media_backup.py" backup --media-root "$MEDIA" --repo "$REPO" --encrypt-to /etc/teka-edu-ops/media-backup-recipients.txt --label init
sleep 2  # a snapshot stamp has 1 s resolution; a run in the same second as the init is refused (stamp_not_newer, found in lab r2)
step backup_unit_success 0 bash -c "systemctl start teka-v2-media-backup.service; systemctl show -p Result --value teka-v2-media-backup.service | grep -qx success"
sleep 1; wait_inactive teka-v2-media-offsite.service >/dev/null; sleep 2
step heartbeat_backup_with_snapshot_sha 0 bash -c "grep '^/hb/teka-v2-media-backup ' /var/log/stub.log | tail -1 | grep -q snapshotSha256"
step offsite_chained_success 0 result_is teka-v2-media-offsite.service success
step heartbeat_offsite 0 bash -c "grep '^/hb/teka-v2-media-offsite ' /var/log/stub.log | tail -1 | grep -q snapshotSha256"
step offsite_copy_set_only 0 bash -c "cd /srv/fake-s3/buckets/ovh-vps-db-backups-2026/media/teka-v2 && ls && test -f config.json && ! ls | grep -qE '^(tmp|\.lock)$'"
step offsite_compliance_retention_set 0 grep -q COMPLIANCE /srv/fake-s3/calls.log
step offsite_retention_read_back 0 grep -q get-object-retention /srv/fake-s3/calls.log
step offsite_profile_passed 0 grep -qF '"--profile", "ovh-media"' /srv/fake-s3/calls.log
# Review MAJOR-2: a push with nothing new makes exactly ONE aws call (the listing), whatever the repository size.
n0=$(wc -l </srv/fake-s3/calls.log)
step offsite_push_nothing_new 0 sudo -u "$U" env FAKE_S3_ROOT=/srv/fake-s3 TEKA_OFFSITE_TEST_ENDPOINT_OK=1 python3 -I "$T/teka_media_offsite.py" push --repo "$REPO" --ledger /var/lib/teka-v2-media-offsite/ledger.jsonl --s3-bucket ovh-vps-db-backups-2026 --s3-prefix media/teka-v2 --s3-endpoint http://stand-in --aws-profile ovh-media --retain-days 400
step offsite_push_nothing_new_one_aws_call 0 bash -c "n=\$(( \$(wc -l </srv/fake-s3/calls.log) - $n0 )); echo aws_calls=\$n; [ \$n = 1 ]"
step offsite_weekly_full_check_unit 0 bash -c "systemctl start teka-v2-media-offsite-check.service; systemctl show -p Result --value teka-v2-media-offsite-check.service | grep -qx success"
step heartbeat_snapshot_equals_backup 0 bash -c "a=\$(python3 -c 'import json;print(json.load(open(\"/var/lib/teka-v2-media-backup/last-run.json\"))[\"snapshotSha256\"])'); grep '^/hb/teka-v2-media-offsite ' /var/log/stub.log | tail -1 | grep -q \"\$a\""
step urls_never_in_journal 0 bash -c "! journalctl --no-pager -o cat | grep -q '127.0.0.1:8765'"

# ------------------------------------------------------------------ MemoryDenyWriteExecute / SystemCallFilter compatibility
# (no D-Bus in the lab container, so no systemd-run: each probe is a transient oneshot unit file started by systemctl)
SBP='User=teka-media-backup
MemoryDenyWriteExecute=yes
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources
SystemCallErrorNumber=EPERM
SystemCallArchitectures=native
NoNewPrivileges=yes
LockPersonality=yes
RestrictNamespaces=yes
ProtectSystem=strict
PrivateNetwork=yes
PrivateTmp=yes'
sb() { # sb NAME "extra unit lines" cmd...: run cmd in a oneshot unit with the backup unit's sandbox; exit = unit result
  local n=$1 extra=$2; shift 2
  local q; q=$(python3 -I -c 'import sys; print(" ".join(chr(34) + a.replace("\\", "\\\\").replace(chr(34), "\\" + chr(34)).replace("%", "%%").replace("$", "$$") + chr(34) for a in sys.argv[1:]))' "$@")
  printf '[Service]\nType=oneshot\n%s\n%s\nStandardOutput=append:/lab/out/sb-%s.out\nStandardError=append:/lab/out/sb-%s.out\nExecStart=%s\n' "$SBP" "$extra" "$n" "$n" "$q" >/etc/systemd/system/lab-sb-$n.service
  systemctl daemon-reload; systemctl start lab-sb-$n.service; local rc=$?; cat /lab/out/sb-$n.out 2>/dev/null; return $rc
}
step sandbox_positive_control 0 sb pos "" /usr/bin/python3 -I -c "print('ok')"
step mdwe_enforced_negative_control nz sb mdwe "" /usr/bin/python3 -I -c "import mmap; mmap.mmap(-1, 4096, prot=7); print('W+X mapping allowed')"
step affinity_allowed_without_filter_control 0 bash -c "sudo -u teka-media-backup python3 -I -c 'import os; os.sched_setaffinity(0, {0}); print(\"affinity ok\")'"
step syscall_filter_enforced_negative_control nz sb scf "" /usr/bin/python3 -I -c "import os; os.sched_setaffinity(0, {0}); print('sched_setaffinity (@resources) allowed')"
cp /root/owner/identity.txt /run/lab-identity; chown "$U" /run/lab-identity; chmod 0400 /run/lab-identity
step python3_and_age_decrypt_under_mdwe_filter 0 sb dec "ReadOnlyPaths=$RPARENT" /usr/bin/python3 -I "$T/teka_media_backup.py" verify --repo "$REPO" --snapshot all --deep --identity /run/lab-identity
step age_encrypt_under_mdwe_filter 0 sb enc "" /bin/sh -c "echo fictif | age -R /etc/teka-edu-ops/media-backup-recipients.txt | wc -c"
rm -f /run/lab-identity
step offsite_sandbox_cannot_write_repo nz sb wr "ReadOnlyPaths=$RPARENT" /usr/bin/touch "$REPO/x"
step offsite_sandbox_cannot_read_media nz sb md "InaccessiblePaths=-/srv/tootiye/production" /usr/bin/ls "$MEDIA"

# ------------------------------------------------------------------ failure paths -> alert
: >/var/log/stub.log
cp /etc/teka-edu-ops/media-backup-recipients.txt /root/recip.bak; age-keygen 2>/dev/null | age-keygen -y >/etc/teka-edu-ops/media-backup-recipients.txt
step recipients_drift_fails_unit nz systemctl start teka-v2-media-backup.service
wait_inactive teka-v2-media-backup.service >/dev/null; sleep 2
step recipients_drift_alert 0 stub_has "/alert/teka-v2-media-backup/fail"
step recipients_drift_no_heartbeat nz grep -q '^/hb/' /var/log/stub.log
cp /root/recip.bak /etc/teka-edu-ops/media-backup-recipients.txt; systemctl reset-failed

# interrupted write: a large new manifest directory, the backup killed (SIGKILL) mid-run
python3 -I - <<'PY'
import hashlib, json, os
root = "/srv/tootiye/production/media/v2-release"
body = os.urandom(1 << 20) * 192
n = hashlib.sha256(body).hexdigest() + ".wav"
m = json.dumps({"schema": "fictif", "tag": "BIG", "assets": [{"sha256": n[:64], "mime": "audio/wav"}]}, sort_keys=True).encode()
d = os.path.join(root, ".partial-lab"); os.mkdir(d)
open(os.path.join(d, n), "wb").write(body); open(os.path.join(d, "manifest.json"), "wb").write(m)
os.rename(d, os.path.join(root, hashlib.sha256(m).hexdigest()))
PY
fix_media
: >/var/log/stub.log
OFF_INV=$(systemctl show -p InvocationID --value teka-v2-media-offsite.service)
systemctl start --no-block teka-v2-media-backup.service
for i in $(seq 1 200); do [ -n "$(ls -A $REPO/tmp 2>/dev/null)" ] && break; sleep 0.05; done
step backup_was_writing_when_killed 0 bash -c "ls -la '$REPO/tmp'; [ -n \"\$(ls -A '$REPO/tmp')\" ] && systemctl is-active teka-v2-media-backup.service | grep -qx activating"
step backup_killed_mid_write 0 systemctl kill -s SIGKILL teka-v2-media-backup.service
wait_inactive teka-v2-media-backup.service >/dev/null; sleep 2
step killed_backup_result_signal 0 bash -c "r=\$(systemctl show -p Result --value teka-v2-media-backup.service); echo Result=\$r; echo \$r | grep -Eq 'signal|exit-code|core-dump'"
step killed_backup_alert 0 stub_has "/alert/teka-v2-media-backup/fail"
step killed_backup_no_offsite_run 0 bash -c "[ \"\$(systemctl show -p InvocationID --value teka-v2-media-offsite.service)\" = '$OFF_INV' ] && echo offsite not started"
systemctl reset-failed
step rerun_after_kill_success 0 bash -c "systemctl start teka-v2-media-backup.service; systemctl show -p Result --value teka-v2-media-backup.service | grep -qx success"
sleep 1; wait_inactive teka-v2-media-offsite.service >/dev/null; sleep 1
step offsite_after_rerun_success 0 result_is teka-v2-media-offsite.service success
# (verify as root on a repo owned by teka-media-backup is refused by design: run it on a copy owned by root)
cp -a "$REPO" /root/repo-copy; chown -R root:root /root/repo-copy
step repo_copy_deep_verify_all_after_kill 0 python3 -I "$T/teka_media_backup.py" verify --repo /root/repo-copy --snapshot all --deep --identity /root/owner/identity.txt
rm -rf /root/repo-copy

# ------------------------------------------------------------------ interrupted copies with rsync / rclone, kill -9
copyset() { (cd "$REPO" && ls -d config.json objects index snapshots orphans 2>/dev/null); }
verify_copy() { # verify_copy DIR: a root-owned copy with an empty tmp/ (as a pull would make it)
  rm -rf /root/vc; cp -a "$1" /root/vc; chown -R root:root /root/vc; mkdir -p /root/vc/tmp; chmod 700 /root/vc /root/vc/*
  # The documented restore check: the latest snapshot pinned by its out-of-band SHA-256 (an empty copy would pass an
  # unpinned `verify --snapshot all`: no snapshot = nothing to check).
  python3 -I "$T/teka_media_backup.py" verify --repo /root/vc --snapshot latest --deep --identity /root/owner/identity.txt --expect-snapshot-sha256 "$PIN"
}
kill_when_growing() { # kill_when_growing PID DIR: SIGKILL once DIR holds > 16 MiB
  local i; for i in $(seq 1 600); do [ "$(du -sm "$2" 2>/dev/null | cut -f1)" -gt 16 ] 2>/dev/null && break; sleep 0.05; done; kill -9 "$1"; wait "$1" 2>/dev/null; true
}
PIN=$(python3 -c 'import json;print(json.load(open("/var/lib/teka-v2-media-backup/last-run.json"))["snapshotSha256"])')
step unpinned_verify_of_empty_copy_passes_finding 0 bash -c "rm -rf /root/empty && mkdir -p /root/empty/objects /root/empty/index /root/empty/snapshots /root/empty/tmp && cp '$REPO/config.json' /root/empty/ && chmod -R go-rwx /root/empty && python3 -I '$T/teka_media_backup.py' verify --repo /root/empty --snapshot all"
for mode in plain partial; do
  D=/srv/rsync-$mode; rm -rf "$D"; mkdir -p "$D"
  flags=(-a --bwlimit=40000); [ $mode = partial ] && flags+=(--partial --inplace)
  (cd "$REPO" && exec rsync "${flags[@]}" $(copyset) "$D/") & pid=$!
  kill_when_growing $pid "$D"
  step "rsync_${mode}_killed_copy_fails_verify" nz verify_copy "$D"
  step "rsync_${mode}_rerun_completes" 0 bash -c "cd '$REPO' && rsync -a --checksum $(copyset | tr '\n' ' ') '$D/'"
  step "rsync_${mode}_after_rerun_verify_ok" 0 verify_copy "$D"
done
D=/srv/rclone-dest; rm -rf "$D"; mkdir -p "$D"
rclone copy --bwlimit 40M --exclude '/tmp/**' --exclude '/.lock' "$REPO" "$D" & pid=$!
kill_when_growing $pid "$D"
find "$D" -name '*.partial' >>"$O/steps.log" 2>&1
step rclone_killed_copy_fails_verify nz verify_copy "$D"
step rclone_rerun_completes 0 rclone copy --checksum --exclude '/tmp/**' --exclude '/.lock' "$REPO" "$D"
step rclone_after_rerun_no_partials nz bash -c "find '$D' -name '*.partial' | grep ."
step rclone_after_rerun_verify_ok 0 verify_copy "$D"

# ------------------------------------------------------------------ off-site restore procedure (owner side) and tampering
SNAP=$(python3 -c 'import json;print(json.load(open("/var/lib/teka-v2-media-backup/last-run.json"))["snapshotSha256"])')
S3A=(--s3-bucket ovh-vps-db-backups-2026 --s3-prefix media/teka-v2 --s3-endpoint http://stand-in)
export FAKE_S3_ROOT=/srv/fake-s3 TEKA_OFFSITE_TEST_ENDPOINT_OK=1
step offsite_pull_unpinned_refused nz python3 -I "$T/teka_media_offsite.py" pull --to /root/pulled-unpinned "${S3A[@]}"
step offsite_pull 0 python3 -I "$T/teka_media_offsite.py" pull --to /root/pulled --expect-snapshot-sha256 "$SNAP" "${S3A[@]}"
step offsite_pull_deep_verify_pinned 0 python3 -I "$T/teka_media_backup.py" verify --repo /root/pulled --snapshot latest --deep --identity /root/owner/identity.txt --expect-snapshot-sha256 "$SNAP"
step offsite_restore_pinned 0 python3 -I "$T/teka_media_backup.py" restore --repo /root/pulled --snapshot latest --target /root/restored --identity /root/owner/identity.txt --expect-snapshot-sha256 "$SNAP"
step offsite_restore_equals_live 0 diff -r "$MEDIA" /root/restored
step offsite_restore_compare 0 python3 -I "$T/teka_media_backup.py" compare --repo /root/pulled --snapshot latest --tree "$MEDIA" --expect-snapshot-sha256 "$SNAP"
B=/srv/fake-s3/buckets/ovh-vps-db-backups-2026/media/teka-v2
OBJ=$(ls "$B/objects" | grep -v '__' | head -1)
printf 'Z' | dd of="$B/objects/$OBJ" bs=1 seek=100 conv=notrunc status=none
step tampered_offsite_pull_detects nz python3 -I "$T/teka_media_offsite.py" pull --to /root/pulled2 --expect-snapshot-sha256 "$SNAP" "${S3A[@]}"
# Review M-1: the PLAIN byte flip (size and x-amz-meta-sha256 unchanged) must fail the daily unit's check by itself.
: >/var/log/stub.log
step byteflip_offsite_unit_check_fails nz systemctl start teka-v2-media-offsite.service
wait_inactive teka-v2-media-offsite.service >/dev/null; sleep 2
step byteflip_offsite_alert 0 stub_has "/alert/teka-v2-media-offsite/fail"
step byteflip_reported_as_etag_change 0 bash -c "journalctl --no-pager -o cat -u teka-v2-media-offsite.service | grep -q remote_etag_changed"
systemctl reset-failed
python3 -I - "$B/objects/$OBJ" <<'PY'
import hashlib, json, sys
p = sys.argv[1]; m = json.load(open(p + ".__meta.json"))
m["Metadata"]["sha256"] = hashlib.sha256(open(p, "rb").read()).hexdigest(); json.dump(m, open(p + ".__meta.json", "w"))
PY
: >/var/log/stub.log
step tampered_offsite_unit_check_fails nz systemctl start teka-v2-media-offsite.service
wait_inactive teka-v2-media-offsite.service >/dev/null; sleep 2
step tampered_offsite_alert 0 stub_has "/alert/teka-v2-media-offsite/fail"
systemctl reset-failed; : >/var/log/stub.log
step tampered_weekly_full_check_fails nz bash -c "systemctl start teka-v2-media-offsite-check.service; systemctl show -p Result --value teka-v2-media-offsite-check.service | grep -qx success"
wait_inactive teka-v2-media-offsite-check.service >/dev/null; sleep 2
step tampered_weekly_full_check_alert 0 stub_has "/alert/teka-v2-media-offsite/fail"
# Review M-1: a NEW VERSION under a pushed key (what a holder of the write credential can do on a versioned, locked
# bucket): same size, the ORIGINAL x-amz-meta-sha256, other bytes. The weekly full check reports remote_new_version; a
# pull given the source's ledger fetches the pushed versions and passes the pinned deep verify.
OBJ2=$(ls "$B/objects" | grep -v '__' | sed -n 2p)
SHA2=$(python3 -I -c 'import json,sys; print([e for e in map(json.loads, open(sys.argv[1])) if e["name"] == "objects/" + sys.argv[2]][-1]["sha256"])' /var/lib/teka-v2-media-offsite/ledger.jsonl "$OBJ2")
head -c "$(stat -c %s "$B/objects/$OBJ2")" /dev/zero >/root/replacement
aws --endpoint-url http://stand-in s3api put-object --bucket ovh-vps-db-backups-2026 --key "media/teka-v2/objects/$OBJ2" --body /root/replacement --metadata "sha256=$SHA2" >>"$O/steps.log" 2>&1
systemctl reset-failed; : >/var/log/stub.log
step replaced_version_full_check_fails nz bash -c "systemctl start teka-v2-media-offsite-check.service; systemctl show -p Result --value teka-v2-media-offsite-check.service | grep -qx success"
step replaced_version_reported 0 bash -c "journalctl --no-pager -o cat -u teka-v2-media-offsite-check.service | grep -q remote_new_version"
cp /var/lib/teka-v2-media-offsite/ledger.jsonl /root/offsite-ledger.jsonl
step offsite_pull_by_ledger_versions 0 python3 -I "$T/teka_media_offsite.py" pull --to /root/pulled-v --expect-snapshot-sha256 "$SNAP" --ledger /root/offsite-ledger.jsonl "${S3A[@]}"
step offsite_pull_by_ledger_versions_verify_pinned 0 bash -c "n=\$(ls /root/pulled-v/snapshots | tail -1); python3 -I '$T/teka_media_backup.py' verify --repo /root/pulled-v --snapshot \"\$n\" --deep --identity /root/owner/identity.txt --expect-snapshot-sha256 '$SNAP'"
systemctl reset-failed
rm -rf /root/pulled3
python3 -I "$T/teka_media_offsite.py" pull --to /root/pulled3 --expect-snapshot-sha256 "$SNAP" "${S3A[@]}" >>"$O/steps.log" 2>&1
step forged_metadata_caught_by_pinned_verify nz python3 -I "$T/teka_media_backup.py" verify --repo /root/pulled3 --snapshot all --expect-snapshot-sha256 "$SNAP"
mv "$B/snapshots/$(ls "$B/snapshots" | grep -v __ | tail -1)" /root/removed-snapshot
rm -rf /root/pulled4
step incomplete_offsite_pull_pin_not_found nz python3 -I "$T/teka_media_offsite.py" pull --to /root/pulled4 --expect-snapshot-sha256 "$SNAP" "${S3A[@]}"
step incomplete_offsite_latest_not_pinned_snapshot nz python3 -I "$T/teka_media_backup.py" verify --repo /root/pulled4 --snapshot latest --expect-snapshot-sha256 "$SNAP"

journalctl --no-pager -o short-iso -u 'teka-v2-media*' >"$O/journal.txt" 2>&1
cp /var/log/stub.log "$O/stub-last.log"
awk -F'\t' '$4=="FAIL"{f++} END{print "failed=" f+0 " steps=" NR}' "$O/steps.tsv" | tee "$O/summary.txt"
grep -q 'failed=0 ' "$O/summary.txt"
