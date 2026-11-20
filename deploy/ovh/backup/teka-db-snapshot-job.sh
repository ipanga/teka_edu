#!/bin/bash
# Teka Edu: 15-minute snapshot-bound encrypted backup (DR option B, owner decision 2026-11-20). PREPARED, NOT INSTALLED.
#
# DB VPS, root, via teka-db-snapshot.service (timer every 15 min). Teka-only: it never reads, edits or runs the shared
# /usr/local/sbin/ovh-db-backup.sh, its units, recipients, bucket or credentials, and touches no other database.
#   1. teka_db_recovery.py snapshot-identity: digests + pg_dump -Fc of teka_production in ONE exported snapshot,
#      signed by the source-custodian key (no fence, no outage; concurrent writes are simply not in this snapshot);
#   2. zstd, then age to the Teka recipient(s); the plaintext is removed at once (0700 work dir, deleted on exit);
#   3. upload to the EXISTING backup bucket (versioned, Object Lock) under the Teka prefix, each object with an explicit
#      COMPLIANCE retention: <prefix>/snap15/ for 2 days, the first snapshot of each UTC day <prefix>/daily/ for
#      35 days (a Teka-prefix lifecycle rule then expires them); HEAD verifies the stored size;
#   4. prints one line of codes, keys, sizes and digests. Never a credential, recipient, row or e-mail address.
# Exit 0 only when the ciphertext, the signed record and its signature are all stored and verified.
#
# Config (root 0600, KEY=VALUE, only these keys): /etc/teka-db-snapshot/snapshot.conf
#   BROKER=/usr/local/lib/teka-edu-ops/backup/teka_db_recovery.py   AGE_RECIPIENTS_FILE=/etc/db-backup/recipient.txt
#   S3_BUCKET=ovh-vps-db-backups-2026   S3_ENDPOINT=https://s3.eu-west-par.io.cloud.ovh.net   S3_PREFIX=postgresql/teka_production
#   AWS_CONFIG_FILE=/root/.aws/config   AWS_SHARED_CREDENTIALS_FILE=/root/.aws/credentials
#   AWS_PROFILE_NAME=ovh-db-backup   STATE_DIR=/var/lib/teka-db-snapshot   WORK_PARENT=/var/lib/teka-db-snapshot/work
#   RETAIN_SNAP_DAYS=2   RETAIN_DAILY_DAYS=35
# Disposable lab only: TEKA_SNAP_CONF=<conf in a TEKA_DBREC_TEST_ROOT> (the broker then enforces its own test mode).
set -euo pipefail
umask 077
export LC_ALL=C
CONF=${TEKA_SNAP_CONF:-/etc/teka-db-snapshot/snapshot.conf}
fail() { echo "TEKA_SNAPSHOT_FAILED code=$1"; exit 3; }

[ -f "$CONF" ] && [ ! -L "$CONF" ] || fail conf_missing
[ "$(stat -c %a "$CONF" 2>/dev/null || stat -f %Lp "$CONF")" = 600 ] || fail conf_not_private
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|'#'*) continue;; esac
  k=${line%%=*}; v=${line#*=}
  case "$k" in
    BROKER|AGE_RECIPIENTS_FILE|S3_BUCKET|S3_ENDPOINT|S3_PREFIX|AWS_CONFIG_FILE|AWS_SHARED_CREDENTIALS_FILE|AWS_PROFILE_NAME|STATE_DIR|WORK_PARENT|RETAIN_SNAP_DAYS|RETAIN_DAILY_DAYS) ;;
    *) fail conf_unknown_key;;
  esac
  [[ "$v" =~ ^[A-Za-z0-9_./:-]+$ ]] && [ ${#v} -le 300 ] || fail conf_value_shape  # (ERE bounds > 255 are not portable)
  printf -v "C_$k" '%s' "$v"
done < "$CONF"
for k in BROKER AGE_RECIPIENTS_FILE S3_BUCKET S3_ENDPOINT S3_PREFIX AWS_CONFIG_FILE AWS_SHARED_CREDENTIALS_FILE AWS_PROFILE_NAME STATE_DIR WORK_PARENT; do
  ref="C_$k"; [ -n "${!ref:-}" ] || fail conf_incomplete
done
[[ "${C_S3_ENDPOINT}" =~ ^https:// ]] || [ -n "${TEKA_DBREC_TEST_ROOT:-}" ] || fail endpoint_not_https
SNAP_DAYS=${C_RETAIN_SNAP_DAYS:-2}; DAILY_DAYS=${C_RETAIN_DAILY_DAYS:-35}
[[ "$SNAP_DAYS" =~ ^[0-9]{1,3}$ && "$DAILY_DAYS" =~ ^[0-9]{1,3}$ && $SNAP_DAYS -ge 1 && $DAILY_DAYS -ge $SNAP_DAYS ]] || fail retention_shape
export AWS_CONFIG_FILE=${C_AWS_CONFIG_FILE} AWS_SHARED_CREDENTIALS_FILE=${C_AWS_SHARED_CREDENTIALS_FILE}
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE
# No --only-show-errors: it is an `aws s3` option and `aws s3api` refuses it (found at the first production run).
S3=(aws --profile "${C_AWS_PROFILE_NAME}" --endpoint-url "${C_S3_ENDPOINT}" s3api)

mkdir -p "${C_STATE_DIR}" "${C_WORK_PARENT}"
WORK=$(mktemp -d "${C_WORK_PARENT}/teka-snap.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
TS=$(date -u +%Y%m%dT%H%M%SZ)
DAY=${TS%%T*}

python3 -I "${C_BROKER}" snapshot-identity --out="$WORK/snap.json" --archive-out="$WORK/teka.dump" > "$WORK/broker.out" \
  || { echo "broker: $(grep -o 'RECOVERY_REFUSED=[a-z0-9_]*' "$WORK/broker.out" | head -1)"; fail snapshot_identity; }
zstd -q -T1 -10 "$WORK/teka.dump" -o "$WORK/teka.dump.zst" || fail compress
rm -f "$WORK/teka.dump"
age -R "${C_AGE_RECIPIENTS_FILE}" -o "$WORK/teka.dump.zst.age" "$WORK/teka.dump.zst" || fail encrypt
rm -f "$WORK/teka.dump.zst"

if [ -e "${C_STATE_DIR}/daily-$DAY" ]; then KIND=snap15; DAYS=$SNAP_DAYS; else KIND=daily; DAYS=$DAILY_DAYS; fi
UNTIL=$(python3 -I -c 'import datetime,sys; print((datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=int(sys.argv[1]))).strftime("%Y-%m-%dT%H:%M:%SZ"))' "$DAYS")
BASE="${C_S3_PREFIX}/$KIND/teka_production_$TS"

put() {  # $1 local file, $2 key: put under COMPLIANCE lock, then HEAD must report the same size
  local size got
  size=$(wc -c < "$1" | tr -d ' ')
  "${S3[@]}" put-object --bucket "${C_S3_BUCKET}" --key "$2" --body "$1" \
    --object-lock-mode COMPLIANCE --object-lock-retain-until-date "$UNTIL" > /dev/null || fail upload
  got=$("${S3[@]}" head-object --bucket "${C_S3_BUCKET}" --key "$2" --query ContentLength --output text) || fail verify
  [ "$got" = "$size" ] || fail verify_size
  echo "$size"
}
# Ciphertext first, the signed record last: an object set is complete only when all three exist.
CT=$(put "$WORK/teka.dump.zst.age" "$BASE.dump.zst.age")
put "$WORK/snap.json" "$BASE.snap.json" > /dev/null
put "$WORK/snap.json.sig" "$BASE.snap.json.sig" > /dev/null
[ "$KIND" = daily ] && : > "${C_STATE_DIR}/daily-$DAY"
find "${C_STATE_DIR}" -maxdepth 1 -name 'daily-*' -mtime +3 -delete 2>/dev/null || true

CT_SHA=$(python3 -I -c 'import hashlib,sys; h=hashlib.sha256(); f=open(sys.argv[1],"rb"); [h.update(b) for b in iter(lambda: f.read(1<<20), b"")]; print(h.hexdigest())' "$WORK/teka.dump.zst.age")
CAPTURED=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["captured_at"])' "$WORK/snap.json")
echo "TEKA_SNAPSHOT_OK kind=$KIND key=$BASE.dump.zst.age ciphertext_bytes=$CT ciphertext_sha256=$CT_SHA captured_at=$CAPTURED retain_until=$UNTIL"
