#!/bin/bash
# Phase 07-B ops rehearsal (LOCAL ONLY): B2 package builder reproducibility + disposable-DB load, then B1 media/DB
# backup -> verify -> restore -> resolve, with corruption and MH-2 refusals. Run with nohup; see ../REHEARSAL.md.
#   nohup docs/v2-phase07b/ops/scripts/rehearsal.sh <new run dir outside the repo> > <run dir>.driver.log 2>&1 &
# Every step writes logs/<step>.out and one line "step<TAB>expected<TAB>actual<TAB>PASS|FAIL" to steps.tsv; the final
# receipt is <run dir>/exit. Databases: only teka_test_p07b_* are created and dropped. Inputs are read only:
#   - teka_edu-evidence month media roots (B2 builds copy bytes with APFS clones; nothing is written there);
#   - teka_edu-owner-preview/media-store (cloned once into work/, never written);
#   - teka_test_p06c_final (pg_dump only, the source of the preview DB; the preview DB teka_test_p07a_owner is not used).
set -uo pipefail
umask 077
RUN=${1:?usage: rehearsal.sh <new run dir>}
[ ! -e "$RUN" ] || { echo "run dir exists" >&2; exit 2; }
mkdir -p "$RUN"/{logs,work,private,reports}
chmod 700 "$RUN/private"
WT=$(cd "$(dirname "$0")/../../../.." && pwd -P)
EVID=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
PREVIEW_STORE=/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/media-store
CONTENT_REV=ed2f16798915c37928119d0fe00e48f018258f84   # reviewed-content commit of Sep-Jan integration (Phase 07-A head)
HIST_REV=62aeb72                                       # the November content media-root-v1 was built from (Phase 07-A Q1)
SRC_DB=teka_test_p06c_final
STAMP=$(date -u +%Y%m%dt%H%M%S)
export PATH="/Users/Apple/.nvm/versions/node/v24.23.0/bin:/opt/homebrew/bin:$PATH"
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1 || { echo "env failed" > "$RUN/exit"; exit 2; }; set +a
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres" TEKA_ENV=test
BASE=${DATABASE_ADMIN_URL%/*}
PSQL="psql -X -w -q -t -A -v ON_ERROR_STOP=1"
W=$RUN/work
B="npx tsx scripts/v2/package-builder/cli.ts"
MB="python3 -I scripts/v2/media-backup/teka_media_backup.py"
cd "$WT"
{ git rev-parse HEAD; git status --short; } > "$RUN/head.txt"
dbs() { $PSQL -d "$DATABASE_ADMIN_URL" -c "select datname from pg_database where datname like 'teka%' order by 1"; }
dbs > "$RUN/dbs-before.txt"
FAILS=0
step() { # step <name> <expected rc> <command...>
  local name=$1 want=$2; shift 2
  "$@" > "$RUN/logs/$name.out" 2>&1
  local rc=$?
  local verdict=PASS; [ "$rc" = "$want" ] || { verdict=FAIL; FAILS=$((FAILS+1)); }
  printf '%s\t%s\t%s\t%s\n' "$name" "$want" "$rc" "$verdict" >> "$RUN/steps.tsv"
  return 0
}
counts_sql="select table_schema||'.'||table_name||'='||(xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_type='BASE TABLE' and table_schema not in ('pg_catalog','information_schema') order by 1"
newdb() { # create an empty disposable DB owned by teka_migrator (as clone-db.sh)
  case "$1" in teka_test_p07b_*) ;; *) return 9;; esac
  $PSQL -d "$DATABASE_ADMIN_URL" -c "create database $1 owner teka_migrator encoding 'UTF8' template template0" &&
  $PSQL -d "$DATABASE_ADMIN_URL" -c "revoke all on database $1 from public; grant connect, temporary on database $1 to teka_migrator; grant connect on database $1 to teka_app"
}
dropdb_p07b() { case "$1" in teka_test_p07b_*) $PSQL -d "$DATABASE_ADMIN_URL" -c "drop database if exists $1 with (force)";; *) return 9;; esac; }
mhcheck() { # mhcheck <db> <out json> <args...>
  local db=$1 out=$2; shift 2
  TEKA_MEDIA_CHECK_DATABASE_URL="$BASE/$db" npx tsx scripts/v2/media-history-check.ts "$@" --out "$out"
}
flip_byte() { python3 -I -c 'import sys;p=sys.argv[1];b=bytearray(open(p,"rb").read());b[len(b)//2]^=0x01;open(p,"wb").write(bytes(b))' "$1"; }

########## B2: builder reproducibility ##########
ROOT_oct=$EVID/v2-october-2026/media-root-v1
ROOT_nov=$EVID/v2-november-2026/media-root-v5
ROOT_dec=$EVID/v2-december-2026-r3/media-root
ROOT_jan=$EVID/v2-january-2027/media-root-v1
for m in october november december january; do
  case $m in october) R=$ROOT_oct;; november) R=$ROOT_nov;; december) R=$ROOT_dec;; january) R=$ROOT_jan;; esac
  step "b2-build-$m-A" 0 $B build --month $m --rev $CONTENT_REV --media-root "$R" --out "$W/pkg-$m-A" --first-release
  step "b2-build-$m-B" 0 $B build --month $m --rev $CONTENT_REV --media-root "$R" --out "$W/pkg-$m-B" --first-release
  step "b2-diff-$m" 0 diff -r "$W/pkg-$m-A" "$W/pkg-$m-B"
  step "b2-verify-$m" 0 $B verify --package "$W/pkg-$m-A"
  for x in A B; do printf '%s\t%s\t%s\n' "$m-$x" "$(shasum -a 256 "$W/pkg-$m-$x/release-manifest.json" | cut -d' ' -f1)" "$(python3 -I -c 'import json,sys;p=json.load(open(sys.argv[1]))["package"];print(p["packageSha256"],p["mediaManifestSha256"],p["editions"])' "$W/pkg-$m-$x/release-manifest.json")" >> "$RUN/reports/b2-hashes.tsv"; done
done
# historical November (content of $HIST_REV on media-root-v1) then the correction on v5 with ledger + prior store
mkdir -p "$W/release-store"
step b2-build-nov-hist 0 $B build --month november --rev $HIST_REV --media-root "$EVID/v2-november-2026/media-root-v1" --out "$W/pkg-nov-hist" --first-release
step b2-install-nov-hist 0 $B install --package "$W/pkg-nov-hist" --store "$W/release-store"
step b2-ledger-nov-hist 0 $B ledger --package "$W/pkg-nov-hist" --out "$W/ledger-1.json"
step b2-build-nov-correction 0 $B build --month november --rev $CONTENT_REV --media-root "$ROOT_nov" --out "$W/pkg-nov-cor" --ledger "$W/ledger-1.json" --prior-store "$W/release-store" --release-manifest "$W/pkg-nov-hist/release-manifest.json"
step b2-build-nov-correction-again 0 $B build --month november --rev $CONTENT_REV --media-root "$ROOT_nov" --out "$W/pkg-nov-cor-B" --ledger "$W/ledger-1.json" --prior-store "$W/release-store" --release-manifest "$W/pkg-nov-hist/release-manifest.json"
step b2-diff-nov-correction 0 diff -r "$W/pkg-nov-cor" "$W/pkg-nov-cor-B"
for p in october december january nov-cor; do d="$W/pkg-$p"; [ -d "$d" ] || d="$W/pkg-$p-A"; step "b2-install-$p" 0 $B install --package "$d" --store "$W/release-store"; done
step b2-install-again-unchanged 0 $B install --package "$W/pkg-january-A" --store "$W/release-store"
# refusals on real data
step b2-refuse-wrong-media-root 1 $B build --month january --rev $CONTENT_REV --media-root "$ROOT_dec" --out "$W/pkg-refused-1" --first-release
step b2-refuse-output-exists 1 $B build --month january --rev $CONTENT_REV --media-root "$ROOT_jan" --out "$W/pkg-january-A" --first-release
# review 2026-12-08: minor 10 (no prior manifests and no --first-release), minor 11 (usage exits 2), M4 (builder recorded)
step b2-refuse-no-prior 1 $B build --month january --rev $CONTENT_REV --media-root "$ROOT_jan" --out "$W/pkg-refused-2"
step b2-refuse-first-release-with-prior 1 $B build --month january --rev $CONTENT_REV --media-root "$ROOT_jan" --out "$W/pkg-refused-3" --first-release --prior-store "$W/release-store"
step b2-usage-exit-2 2 $B build --month january --bogus x
step b2-builder-recorded 0 python3 -I -c 'import json,sys;i=json.load(open(sys.argv[1]))["inputs"];b=i["builder"];assert b["commit"]==sys.argv[2] and b["dirty"] is False and i["firstRelease"] is True,b;print(b)' "$W/pkg-october-A/release-manifest.json" "$(git rev-parse HEAD)"
cp -cR "$W/pkg-january-A" "$W/pkg-tampered"
victim=$(ls "$W/pkg-tampered" | grep -E '\.wav$' | head -1); chmod u+w "$W/pkg-tampered/$victim"; flip_byte "$W/pkg-tampered/$victim"
step b2-refuse-tampered-package 1 $B verify --package "$W/pkg-tampered"
step b2-refuse-tampered-install 1 $B install --package "$W/pkg-tampered" --store "$W/release-store"
chmod 555 "$W/release-store"
STORE=$(cd "$W/release-store" && pwd -P)
PKGDB=teka_test_p07b_pkg_$STAMP
step b2-load 0 npx tsx scripts/v2/package-builder/rehearse-load.ts load --label "pkg_$STAMP" --store "$STORE" --keys "$RUN/private/approver-keys" \
  --package "$W/pkg-nov-hist" --package "$W/pkg-october-A" --package "$W/pkg-december-A" --package "$W/pkg-january-A" --package "$W/pkg-nov-cor" \
  --republish "$W/pkg-january-A" --out "$RUN/reports/b2-load.json"
step b2-media-history 0 mhcheck "$PKGDB" "$RUN/reports/b2-media-history.json" --release-root "$STORE"

########## B1-F: preview store (5 historical roots) + its source DB ##########
age-keygen -o "$RUN/private/identity.txt" 2>/dev/null
age-keygen -y "$RUN/private/identity.txt" > "$W/recipients.txt"
step b1f-clone-source 0 cp -cR "$PREVIEW_STORE" "$W/src-preview"
step b1f-dump-db 0 pg_dump -w -Fc -d "$BASE/$SRC_DB" -f "$W/src-preview.dump"
$PSQL -d "$BASE/$SRC_DB" -c "$counts_sql" > "$RUN/reports/b1f-source-counts.txt"
cp "$W/src-preview/manifests.txt" "$W/required-preview.txt"
# review 2026-12-08 M3: no implicit plaintext repository, no DB dump in a plaintext repository, no unitialised timer run
step b1-refuse-no-encryption-mode 3 $MB backup --media-root "$W/src-preview" --repo "$W/repo-nomode"
step b1-refuse-db-dump-plaintext 3 $MB backup --media-root "$W/src-preview" --repo "$W/repo-plain" --plaintext --db-dump "$W/src-preview.dump"
step b1-check-repo-uninitialised 3 $MB check-repo --repo "$W/repo-preview" --require-encrypted
step b1-no-repo-created 0 test ! -e "$W/repo-nomode" -a ! -e "$W/repo-plain"
step b1f-backup 0 $MB backup --media-root "$W/src-preview" --repo "$W/repo-preview" --encrypt-to "$W/recipients.txt" --db-dump "$W/src-preview.dump" --required-digests "$W/required-preview.txt" --label "p07b rehearsal preview store"
step b1f-verify 0 $MB verify --repo "$W/repo-preview"
step b1-check-repo-encrypted 0 $MB check-repo --repo "$W/repo-preview" --require-encrypted
SNAPSHA=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["snapshotSha256"])' "$RUN/logs/b1f-backup.out")
step b1f-verify-deep 0 $MB verify --repo "$W/repo-preview" --deep --identity "$RUN/private/identity.txt"
step b1f-restore 0 $MB restore --repo "$W/repo-preview" --target "$W/restore-preview" --identity "$RUN/private/identity.txt" --db-out "$W/restored-preview.dump" --expect-snapshot-sha256 "$SNAPSHA"
step b1f-restored-dump-mode-0600 0 test "$(stat -f %Lp "$W/restored-preview.dump")" = 600
step b1f-diff-independent 0 diff -r "$W/src-preview" "$W/restore-preview"
step b1f-compare 0 $MB compare --repo "$W/repo-preview" --tree "$W/restore-preview"
step b1f-dump-identical 0 cmp "$W/src-preview.dump" "$W/restored-preview.dump"
R1F=teka_test_p07b_r1f_$STAMP
step b1f-newdb 0 newdb "$R1F"
step b1f-pg-restore 0 pg_restore -w --exit-on-error --single-transaction -d "$BASE/$R1F" "$W/restored-preview.dump"
$PSQL -d "$BASE/$R1F" -c "$counts_sql" > "$RUN/reports/b1f-restored-counts.txt"
step b1f-counts-identical 0 cmp "$RUN/reports/b1f-source-counts.txt" "$RUN/reports/b1f-restored-counts.txt"
MANIFESTS=$(paste -sd, "$W/restore-preview/manifests.txt")
step b1f-media-history 0 mhcheck "$R1F" "$RUN/reports/b1f-media-history.json" --fixture-root "$W/restore-preview" --manifests "$MANIFESTS"
# corruption on a copy of the restored tree: one altered media file (November v5 dir), one deleted file (January dir)
cp -cR "$W/restore-preview" "$W/restore-corrupt"; chmod -R u+w "$W/restore-corrupt"
NOV=11ecd2922d8a78fce80a47ea029e717c21df1d02716cb1a8915cdd45089034b1
JAN=30f837329a29ff1554123e87b7b68a553289e472aee91508870f9e12e20ecbcc
# files a published lesson really uses: taken from the month packages built above (same content and media roots)
alt=$(comm -12 <(ls "$W/pkg-november-A" | grep -E '\.wav$') <(ls "$W/restore-corrupt/$NOV") | head -1); flip_byte "$W/restore-corrupt/$NOV/$alt"
del=$(comm -12 <(ls "$W/pkg-january-A" | grep -E '\.webp$') <(ls "$W/restore-corrupt/$JAN") | head -1); rm "$W/restore-corrupt/$JAN/$del"
printf 'altered\t%s/%s\nremoved\t%s/%s\n' "${NOV:0:12}" "$alt" "${JAN:0:12}" "$del" > "$RUN/reports/b1f-corruption-injected.tsv"
step b1f-compare-detects-corruption 1 $MB compare --repo "$W/repo-preview" --tree "$W/restore-corrupt"
step b1f-media-history-detects-corruption 1 mhcheck "$R1F" "$RUN/reports/b1f-media-history-corrupt.json" --fixture-root "$W/restore-corrupt" --manifests "$MANIFESTS"
# corruption of the backup repository itself (a copy): one altered object, one missing object
cp -cR "$W/repo-preview" "$W/repo-corrupt"; chmod -R u+w "$W/repo-corrupt"
o1=$(ls "$W/repo-corrupt/objects" | grep -E '^[0-9a-f]{64}\.tar\.age$' | sed -n 1p); o2=$(ls "$W/repo-corrupt/objects" | grep -E '^[0-9a-f]{64}\.tar\.age$' | sed -n 2p)
flip_byte "$W/repo-corrupt/objects/$o1"; rm "$W/repo-corrupt/objects/$o2"
step b1f-verify-detects-repo-corruption 1 $MB verify --repo "$W/repo-corrupt"
step b1f-restore-from-corrupt-repo-fails 1 $MB restore --repo "$W/repo-corrupt" --target "$W/restore-from-corrupt" --identity "$RUN/private/identity.txt"
# review 2026-12-08 M2: a forged snapshot (root file name ../escape) and a wrong out-of-band snapshot hash are refused
cp -cR "$W/repo-preview" "$W/repo-forged"; chmod -R u+w "$W/repo-forged"
python3 -I -c 'import json,sys,glob;p=sorted(glob.glob(sys.argv[1]+"/snapshots/*.json"))[-1];s=json.load(open(p));s["rootFiles"][0]["name"]="../escape-p07b";open(p,"w").write(json.dumps(s))' "$W/repo-forged"
step b1-refuse-forged-snapshot 3 $MB restore --repo "$W/repo-forged" --target "$W/restore-forged/inner" --identity "$RUN/private/identity.txt"
step b1-forged-wrote-nothing 0 test ! -e "$W/restore-forged/escape-p07b" -a ! -e "$W/escape-p07b"
step b1-refuse-wrong-snapshot-sha 3 $MB restore --repo "$W/repo-preview" --target "$W/restore-wrong-sha" --identity "$RUN/private/identity.txt" --expect-snapshot-sha256 0000000000000000000000000000000000000000000000000000000000000000
age-keygen -o "$RUN/private/identity-2.txt" 2>/dev/null; age-keygen -y "$RUN/private/identity-2.txt" > "$W/recipients-2.txt"
step b1-refuse-recipients-mismatch 3 $MB backup --media-root "$W/src-preview" --repo "$W/repo-preview" --encrypt-to "$W/recipients-2.txt"
# second review 2026-12-08 MAJOR-A: an empty (crash-truncated) later snapshot is reported / refused, not a crash
cp -cR "$W/repo-preview" "$W/repo-crash"; chmod -R u+w "$W/repo-crash"; : > "$W/repo-crash/snapshots/29991231T000000Z.json"
step b1-verify-all-reports-corrupt-snapshot 1 $MB verify --repo "$W/repo-crash" --snapshot all
step b1-backup-refuses-corrupt-snapshot 3 $MB backup --media-root "$W/src-preview" --repo "$W/repo-crash" --encrypt-to "$W/recipients.txt"
step b1-corrupt-snapshot-kept 0 test -e "$W/repo-crash/snapshots/29991231T000000Z.json"
step b1f-restore-refuses-nonempty-target 3 $MB restore --repo "$W/repo-preview" --target "$W/restore-preview" --identity "$RUN/private/identity.txt"
# recurring run: unchanged source -> incremental (no new directory)
step b1f-backup-incremental 0 $MB backup --media-root "$W/src-preview" --repo "$W/repo-preview" --encrypt-to "$W/recipients.txt" --required-digests "$W/required-preview.txt" --label "p07b rehearsal second run"
# MH-2 refusals: an old manifest root deleted / a root rewritten
cp -cR "$W/src-preview" "$W/src-deleted"; chmod -R u+w "$W/src-deleted"; rm -rf "$W/src-deleted/185af54c3f19ec39541db764161c8a7f74d6ba6012fc4313f1a988c94d6f2d7b"
step b1f-refuse-deleted-root 3 $MB backup --media-root "$W/src-deleted" --repo "$W/repo-preview"
cp -cR "$W/src-preview" "$W/src-rewritten"; chmod -R u+w "$W/src-rewritten"
python3 -I -c 'import hashlib,sys,os;b=b"FICTIF extra";open(os.path.join(sys.argv[1],hashlib.sha256(b).hexdigest()+".wav"),"wb").write(b)' "$W/src-rewritten/$JAN"
step b1f-refuse-rewritten-root 3 $MB backup --media-root "$W/src-rewritten" --repo "$W/repo-preview"

########## B1-C: canonical release store + DB from B2 (approvals, superseded editions) ##########
step b1c-dump-db 0 pg_dump -w -Fc -d "$BASE/$PKGDB" -f "$W/pkg.dump"
$PSQL -d "$BASE/$PKGDB" -c "select distinct media_manifest_sha256 from teka_v2_release.edition_approval order by 1" > "$W/required-canonical.txt"
$PSQL -d "$BASE/$PKGDB" -c "$counts_sql" > "$RUN/reports/b1c-source-counts.txt"
step b1c-backup 0 $MB backup --media-root "$STORE" --repo "$W/repo-canonical" --encrypt-to "$W/recipients.txt" --db-dump "$W/pkg.dump" --required-digests "$W/required-canonical.txt" --label "p07b rehearsal canonical store"
step b1c-verify-deep 0 $MB verify --repo "$W/repo-canonical" --deep --identity "$RUN/private/identity.txt"
step b1c-restore 0 $MB restore --repo "$W/repo-canonical" --target "$W/restore-canonical" --identity "$RUN/private/identity.txt" --db-out "$W/restored-pkg.dump"
step b1c-diff-independent 0 diff -r "$STORE" "$W/restore-canonical"
R1C=teka_test_p07b_r1c_$STAMP
step b1c-newdb 0 newdb "$R1C"
step b1c-pg-restore 0 pg_restore -w --exit-on-error --single-transaction -d "$BASE/$R1C" "$W/restored-pkg.dump"
$PSQL -d "$BASE/$R1C" -c "$counts_sql" > "$RUN/reports/b1c-restored-counts.txt"
step b1c-counts-identical 0 cmp "$RUN/reports/b1c-source-counts.txt" "$RUN/reports/b1c-restored-counts.txt"
{ echo "source $($PSQL -d "$BASE/$PKGDB" -c 'select public.teka_database_purpose_class()')"; echo "restored $($PSQL -d "$BASE/$R1C" -c 'select public.teka_database_purpose_class()')"; } > "$RUN/reports/b1c-purpose-class.txt" 2>&1
RESTORED_STORE=$(cd "$W/restore-canonical" && pwd -P)
step b1c-media-history 0 mhcheck "$R1C" "$RUN/reports/b1c-media-history.json" --release-root "$RESTORED_STORE"
# missing historical root after restore: the 8 superseded November editions must fail, nothing else
cp -cR "$W/restore-canonical" "$W/restore-canonical-nohist"; chmod -R u+w "$W/restore-canonical-nohist"
HIST=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["package"]["mediaManifestSha256"])' "$W/pkg-nov-hist/release-manifest.json")
rm -rf "$W/restore-canonical-nohist/$HIST"
step b1c-media-history-detects-missing-root 1 mhcheck "$R1C" "$RUN/reports/b1c-media-history-nohist.json" --release-root "$(cd "$W/restore-canonical-nohist" && pwd -P)"

########## cleanup: databases, bulk data (metadata kept) ##########
for d in "$R1F" "$R1C" "$PKGDB"; do step "drop-$d" 0 dropdb_p07b "$d"; done
dbs > "$RUN/dbs-after.txt"
mkdir -p "$RUN/reports/repo-metadata"
for r in repo-preview repo-canonical; do mkdir -p "$RUN/reports/repo-metadata/$r"; cp -R "$W/$r/config.json" "$W/$r/index" "$W/$r/snapshots" "$RUN/reports/repo-metadata/$r/"; done
for p in october november december january; do cp "$W/pkg-$p-A/release-manifest.json" "$RUN/reports/release-manifest-$p.json"; done
cp "$W/pkg-nov-hist/release-manifest.json" "$RUN/reports/release-manifest-nov-hist.json"; cp "$W/pkg-nov-cor/release-manifest.json" "$RUN/reports/release-manifest-nov-correction.json"; cp "$W/ledger-1.json" "$RUN/reports/"
du -sh "$W" > "$RUN/reports/work-size.txt" 2>/dev/null
chmod -R u+w "$W"; rm -rf "$W"
echo "rehearsal exit=$FAILS failed-steps at=$(date -u +%FT%TZ) steps=$(wc -l < "$RUN/steps.tsv" | tr -d ' ')" > "$RUN/exit"
exit $(( FAILS > 0 ? 1 : 0 ))
