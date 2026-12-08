#!/bin/bash
# Phase 07-B.1 backup rehearsal after the third review (LOCAL ONLY; ../README.md § 8). Real preview media store (APFS
# clone, read only) + the owner-preview pg_dump: encrypted backup -> verify -> verify --deep -> restore -> diff ->
# compare -> pg_restore into a disposable DB -> media-history; then the review-3 probes (SIGTERM with a large synthetic
# dump, FIFO / /dev/zero metadata, symlinked tmp, stamps, locks, --db-out, case collision).
#   nohup docs/v2-phase07b1/ops/scripts/backup-rehearsal.sh <new run dir> > <run dir>.driver.log 2>&1 &
# steps.tsv + exit receipt as release-replay.sh. Databases: creates and drops only teka_test_p07b1_ops_bk_*.
set -uo pipefail
umask 077
RUN=${1:?usage: backup-rehearsal.sh <new run dir>}
[ ! -e "$RUN" ] || { echo "run dir exists" >&2; exit 2; }
mkdir -p "$RUN"/{logs,work,private,reports}
chmod 700 "$RUN/private"
WT=$(cd "$(dirname "$0")/../../../.." && pwd -P)
EVID=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
PREVIEW_STORE=/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/media-store
PREVIEW_DUMP=$EVID/phase07b1/ops/private/owner-preview-20261208.dump   # pg_dump of teka_test_p07a_owner (read only)
STAMP=$(date -u +%Y%m%dt%H%M%S)
export PATH="/Users/Apple/.nvm/versions/node/v24.23.0/bin:/opt/homebrew/bin:$PATH"
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1 || { echo "env failed" > "$RUN/exit"; exit 2; }; set +a
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres" TEKA_ENV=test
BASE=${DATABASE_ADMIN_URL%/*}
PSQL="psql -X -w -q -t -A -v ON_ERROR_STOP=1"
W=$RUN/work
MB="python3 -I scripts/v2/media-backup/teka_media_backup.py"
cd "$WT"
{ git rev-parse HEAD; git status --short; } > "$RUN/head.txt"
dbs() { $PSQL -d "$DATABASE_ADMIN_URL" -c "select datname from pg_database where datname like 'teka%' order by 1"; }
dbs > "$RUN/dbs-before.txt"
FAILS=0
step() { local name=$1 want=$2; shift 2; "$@" > "$RUN/logs/$name.out" 2>&1; local rc=$?; local v=PASS; [ "$rc" = "$want" ] || { v=FAIL; FAILS=$((FAILS+1)); }; printf '%s\t%s\t%s\t%s\n' "$name" "$want" "$rc" "$v" >> "$RUN/steps.tsv"; return 0; }
code_is() { python3 -I -c 'import json,sys;d=json.loads(open(sys.argv[1]).read().strip().splitlines()[-1]);print(d.get("code"));sys.exit(0 if d.get("code")==sys.argv[2] else 1)' "$RUN/logs/$1.out" "$2"; }
no_plaintext() { # no file under $1 starts with the given magic (PGDMP: pg_dump custom format; or the synthetic marker)
  python3 -I -c 'import os,sys
m=sys.argv[2].encode();bad=[]
for dp,_,fs in os.walk(sys.argv[1]):
  for f in fs:
    p=os.path.join(dp,f)
    try:
      with open(p,"rb") as fh:
        if fh.read(len(m))==m: bad.append(os.path.relpath(p,sys.argv[1]))
    except OSError: pass
print(bad);sys.exit(1 if bad else 0)' "$1" "$2"; }
newdb() { case "$1" in teka_test_p07b1_ops_bk_*) ;; *) return 9;; esac
  $PSQL -d "$DATABASE_ADMIN_URL" -c "create database $1 owner teka_migrator encoding 'UTF8' template template0" &&
  $PSQL -d "$DATABASE_ADMIN_URL" -c "revoke all on database $1 from public; grant connect, temporary on database $1 to teka_migrator; grant connect on database $1 to teka_app"; }
dropdb_bk() { case "$1" in teka_test_p07b1_ops_bk_*) $PSQL -d "$DATABASE_ADMIN_URL" -c "drop database if exists $1 with (force)";; *) return 9;; esac; }
mhcheck() { local db=$1 out=$2; shift 2; TEKA_MEDIA_CHECK_DATABASE_URL="$BASE/$db" npx tsx scripts/v2/media-history-check.ts "$@" --out "$out"; }
term_when() { # term_when <label> <predicate cmd> <command...>: SIGTERM the command once the predicate holds (max 120 s)
  local label=$1 pred=$2; shift 2
  "$@" > "$RUN/logs/$label.out" 2>&1 & local pid=$!
  for _ in $(seq 1 12000); do kill -0 $pid 2>/dev/null || break; eval "$pred" && break; sleep 0.01; done
  kill -TERM $pid 2>/dev/null; wait $pid; echo "rc=$?" >> "$RUN/logs/$label.out"; sleep 1; }
bigfile_in() { find "$1" -type f -size +8M 2>/dev/null | grep -q .; }

age-keygen -o "$RUN/private/identity.txt" 2>/dev/null; age-keygen -y "$RUN/private/identity.txt" > "$W/recipients.txt"
ID=$RUN/private/identity.txt

########## real data round trip ##########
step clone-store 0 cp -cR "$PREVIEW_STORE" "$W/src"
grep -oE '[0-9a-f]{64}' "$W/src/manifests.txt" > "$W/required.txt"
step backup 0 $MB backup --media-root "$W/src" --repo "$W/repo" --encrypt-to "$W/recipients.txt" --db-dump "$PREVIEW_DUMP" --required-digests "$W/required.txt" --label "p07b1 review-3 rehearsal"
SNAPSHA=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["snapshotSha256"])' "$RUN/logs/backup.out" 2>/dev/null || echo none)
step repo-has-no-plaintext-dump 0 no_plaintext "$W/repo" PGDMP
step check-repo 0 $MB check-repo --repo "$W/repo" --require-encrypted
step verify 0 $MB verify --repo "$W/repo" --expect-snapshot-sha256 "$SNAPSHA"
step verify-deep 0 $MB verify --repo "$W/repo" --deep --identity "$ID"
step verify-deep-wrote-nothing 0 test -z "$(ls -A "$W/repo/tmp")"
mkdir -p "$W/dbout"
step restore 0 $MB restore --repo "$W/repo" --target "$W/restore" --identity "$ID" --db-out "$W/dbout/restored.dump" --expect-snapshot-sha256 "$SNAPSHA"
step restored-dump-0600 0 test "$(stat -f %Lp "$W/dbout/restored.dump")" = 600
step restored-media-0444 0 test "$(stat -f %Lp "$W/restore/manifests.txt")" = 444
step diff-independent 0 diff -r "$W/src" "$W/restore"
step compare 0 $MB compare --repo "$W/repo" --tree "$W/restore" --expect-snapshot-sha256 "$SNAPSHA"
step dump-identical 0 cmp "$PREVIEW_DUMP" "$W/dbout/restored.dump"
step repo-still-no-plaintext 0 no_plaintext "$W/repo" PGDMP
BK=teka_test_p07b1_ops_bk_$STAMP
step newdb 0 newdb "$BK"
step pg-restore 0 pg_restore -w --exit-on-error --single-transaction -d "$BASE/$BK" "$W/dbout/restored.dump"
MANIFESTS=$(paste -sd, "$W/required.txt")
step media-history-restored 0 mhcheck "$BK" "$RUN/reports/media-history-restored.json" --fixture-root "$W/restore" --manifests "$MANIFESTS"
step drop-bk 0 dropdb_bk "$BK"
step two-deep-verifies-share-the-lock 0 bash -c "$MB verify --repo '$W/repo' --deep --identity '$ID' > '$RUN/logs/vA.json' & a=\$!; $MB verify --repo '$W/repo' --deep --identity '$ID' > '$RUN/logs/vB.json'; b=\$?; wait \$a; test \$? -eq 0 -a \$b -eq 0"
step backup-incremental 0 $MB backup --media-root "$W/src" --repo "$W/repo" --encrypt-to "$W/recipients.txt" --required-digests "$W/required.txt" --label "second run"

########## review-3 probes (synthetic data) ##########
python3 -I -c 'import os,sys;f=open(sys.argv[1],"wb");f.write(b"SYNTHETIC-CHILD-RECORD fictional\n");[f.write(os.urandom(1<<20)) for _ in range(400)];f.close()' "$W/big.dump"
chmod 600 "$W/big.dump"
mkdir -p "$W/s1" && cp -cR "$W/src/$(head -1 "$W/required.txt")" "$W/s1/"
# M-1: SIGTERM while the 400 MiB dump is encrypted / decrypted / deep-verified
term_when m1-backup-sigterm "bigfile_in '$W/r1/tmp'" $MB backup --media-root "$W/s1" --repo "$W/r1" --encrypt-to "$W/recipients.txt" --db-dump "$W/big.dump" --stamp 20261208T100000Z
step m1-backup-sigterm-no-plaintext 0 no_plaintext "$W/r1" SYNTHETIC-CHILD-RECORD
step m1-backup-sigterm-no-age-left 1 pgrep -f "$W/recipients.txt"
step m1-backup-full 0 $MB backup --media-root "$W/s1" --repo "$W/r1" --encrypt-to "$W/recipients.txt" --db-dump "$W/big.dump" --stamp 20261208T100100Z
mkdir -p "$W/dbo"
term_when m1-restore-sigterm "find '$W/dbo' -name '.partial-*' -size +8M | grep -q ." $MB restore --repo "$W/r1" --target "$W/t1" --identity "$ID" --db-out "$W/dbo/out.dump"
step m1-restore-sigterm-no-plaintext-in-repo 0 no_plaintext "$W/r1" SYNTHETIC-CHILD-RECORD
step m1-restore-sigterm-no-partial 0 test -z "$(ls -A "$W/dbo")"
step m1-restore-sigterm-no-age-left 1 pgrep -f "age --decrypt -i $ID"
term_when m1-verify-deep-sigterm "sleep 0.5; true" $MB verify --repo "$W/r1" --deep --identity "$ID"
step m1-verify-sigterm-no-plaintext 0 no_plaintext "$W/r1" SYNTHETIC-CHILD-RECORD
step m1-verify-sigterm-no-age-left 1 pgrep -f "age --decrypt -i $ID"
step m1-after-kills-verify-deep 0 $MB verify --repo "$W/r1" --deep --identity "$ID"
# M-2: FIFO index, /dev/zero snapshot (perl alarm 20 s: 142 would be a hang)
D1=$(ls "$W/s1"); cp -cR "$W/r1" "$W/r2"; chmod -R u+w "$W/r2"
mv "$W/r2/index/$D1.json" "$W/idx.bak"; mkfifo "$W/r2/index/$D1.json"
step m2-fifo-index-verify-no-hang 1 perl -e 'alarm 20; exec @ARGV' $MB verify --repo "$W/r2"
step m2-fifo-index-backup-no-hang 0 perl -e 'alarm 20; exec @ARGV' $MB backup --media-root "$W/s1" --repo "$W/r2" --encrypt-to "$W/recipients.txt" --identity "$ID" --stamp 20261208T100200Z
ln -s /dev/zero "$W/r2/snapshots/29991231T000000Z.json"
step m2-devzero-snapshot-backup-refused 3 perl -e 'alarm 20; exec @ARGV' $MB backup --media-root "$W/s1" --repo "$W/r2" --encrypt-to "$W/recipients.txt" --stamp 20261201T000000Z
step m2-devzero-snapshot-code 0 code_is m2-devzero-snapshot-backup-refused snapshot_corrupt
rm "$W/r2/snapshots/29991231T000000Z.json"
# MINOR-2 stamps, MINOR-3 symlinked tmp, MINOR-4 locks, MINOR-6 db-out, MINOR-8 case
step minor2-unicode-stamp 2 $MB backup --media-root "$W/s1" --repo "$W/r3" --plaintext --stamp "٢٠٢٦١٢٠٨T٠٠٠٠٠٠Z"
step minor2-newline-stamp 2 $MB backup --media-root "$W/s1" --repo "$W/r3" --plaintext --stamp $'20261208T000000Z\n'
step minor2-old-stamp 3 $MB backup --media-root "$W/s1" --repo "$W/r1" --encrypt-to "$W/recipients.txt" --stamp 20200101T000000Z
mkdir -p "$W/victim"; echo keep > "$W/victim/important.txt"
cp -cR "$W/r1" "$W/r4"; chmod -R u+w "$W/r4"; rmdir "$W/r4/tmp" 2>/dev/null || rm -rf "$W/r4/tmp"; ln -s "$W/victim" "$W/r4/tmp"
step minor3-symlinked-tmp-refused 3 $MB backup --media-root "$W/s1" --repo "$W/r4" --encrypt-to "$W/recipients.txt" --stamp 20261208T100300Z
step minor3-victim-intact 0 test -f "$W/victim/important.txt"
step minor4-backup-during-shared-lock 0 python3 -I -c 'import fcntl,os,subprocess,sys,json
fd=os.open(sys.argv[1]+"/.lock",os.O_RDWR);fcntl.flock(fd,fcntl.LOCK_SH)
r=subprocess.run(sys.argv[2:],capture_output=True,text=True);c=json.loads(r.stdout)["code"];print(r.returncode,c);sys.exit(0 if (r.returncode,c)==(3,"repo_locked") else 1)' "$W/r1" python3 -I scripts/v2/media-backup/teka_media_backup.py backup --media-root "$W/s1" --repo "$W/r1" --encrypt-to "$W/recipients.txt" --stamp 20261208T100400Z
step minor6-db-out-in-target 3 $MB restore --repo "$W/r1" --target "$W/t6" --identity "$ID" --db-out "$W/t6/db.dump"
step minor6-db-out-missing-dir 3 $MB restore --repo "$W/r1" --target "$W/t7" --identity "$ID" --db-out "$W/nodir/db.dump"
step minor6-nothing-created 0 test ! -e "$W/t6" -a ! -e "$W/t7"
step minor8-case-snapshot 3 python3 -I -c 'import json,sys,glob,subprocess
r=sys.argv[1];p=sorted(glob.glob(r+"/snapshots/*.json"))[-1];s=json.load(open(p))
s["rootFiles"]=[{"name":s["manifestDirs"][0]["digest"].upper(),"bytes":1,"sha256":"0"*64,"object":"file-"+"0"*64+".bin.age","objectSha256":"0"*64,"objectBytes":1}]
open(r+"/snapshots/29991231T000000Z.json","w").write(json.dumps(s))
sys.exit(subprocess.run(["python3","-I","scripts/v2/media-backup/teka_media_backup.py","restore","--repo",r,"--target",sys.argv[2],"--identity",sys.argv[3]]).returncode)' "$W/r2" "$W/t8" "$ID"
step minor8-no-partial 0 bash -c "! ls -a '$W/t8' 2>/dev/null | grep -q '^.partial-'"

########## cleanup ##########
dbs > "$RUN/dbs-after.txt"
mkdir -p "$RUN/reports/repo-metadata"; cp -R "$W/repo/config.json" "$W/repo/index" "$W/repo/snapshots" "$RUN/reports/repo-metadata/"
du -sh "$W" > "$RUN/reports/work-size.txt" 2>/dev/null
chmod -R u+w "$W"; rm -rf "$W"
echo "rehearsal exit=$FAILS failed-steps at=$(date -u +%FT%TZ) steps=$(wc -l < "$RUN/steps.tsv" | tr -d ' ')" > "$RUN/exit"
exit $(( FAILS > 0 ? 1 : 0 ))
