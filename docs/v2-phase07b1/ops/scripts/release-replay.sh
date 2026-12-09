#!/bin/bash
# Phase 07-B.1 ops rehearsal (LOCAL ONLY): Sep 2026 -> Jan 2027 + correction + synthetic future through the canonical
# release path, idempotent republication (in order and out of order), DB-derived ledger, release inventory and
# reconciliation with the owner-preview clone. Run with nohup; see ../README.md.
#   nohup docs/v2-phase07b1/ops/scripts/release-replay.sh <new run dir outside the repo> > <run dir>.driver.log 2>&1 &
# Every step writes logs/<step>.out and "step<TAB>expected<TAB>actual<TAB>PASS|FAIL" to steps.tsv; receipt: <run>/exit.
# Databases: creates and drops only teka_test_p07b1_ops_*; reads (read-only session) teka_test_p07b1_ops_inv, a
# pg_restore of the owner-preview pg_dump, and drops it at the end. Month media roots are read only (APFS clones).
set -uo pipefail
umask 077
RUN=${1:?usage: release-replay.sh <new run dir>}
[ ! -e "$RUN" ] || { echo "run dir exists" >&2; exit 2; }
mkdir -p "$RUN"/{logs,work,private,reports}
chmod 700 "$RUN/private"
WT=$(cd "$(dirname "$0")/../../../.." && pwd -P)
EVID=/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence
PREVIEW_STORE=/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/media-store
INV_DB=teka_test_p07b1_ops_inv            # restored clone of the owner-preview DB (pg_dump of teka_test_p07a_owner)
CONTENT_REV=07dcf15c9bb111ee7944b3e4c07dcee890642e76   # Sep-Dec + January correction content (reconciled with the preview)
JAN_HIST_REV=ed2f16798915c37928119d0fe00e48f018258f84  # January v1 content (Phase 07-A head)
STAMP=$(date -u +%Y%m%dt%H%M%S)
export PATH="/Users/Apple/.nvm/versions/node/v24.23.0/bin:/opt/homebrew/bin:$PATH"
set -a; source /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/private/cluster.env >/dev/null 2>&1 || { echo "env failed" > "$RUN/exit"; exit 2; }; set +a
export DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL%/*}/postgres" TEKA_ENV=test
BASE=${DATABASE_ADMIN_URL%/*}
PSQL="psql -X -w -q -t -A -v ON_ERROR_STOP=1"
W=$RUN/work
B="npx tsx scripts/v2/package-builder/cli.ts"
R="npx tsx scripts/v2/package-builder/release-replay.ts"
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
mhcheck() { local db=$1 out=$2; shift 2; TEKA_MEDIA_CHECK_DATABASE_URL="$BASE/$db" npx tsx scripts/v2/media-history-check.ts "$@" --out "$out"; }
jq1() { python3 -I -c 'import json,sys;d=json.load(open(sys.argv[1]))
for k in sys.argv[2].split("."): d=d[k]
print(d)' "$@"; }
# Full state of the release tables (row counts + ordered digest of ids/events/visibility/approvals): "zero changes".
STATE_SQL="select concat_ws(' ',
  (select count(*) from teka_v2_pilot.lesson_edition), (select count(*) from teka_v2_pilot.edition_event),
  (select count(*) from teka_v2_pilot.visible_edition), (select count(*) from teka_v2_release.edition_approval),
  (select md5(coalesce(string_agg(id::text||lesson_key||version_no, ',' order by id), '')) from teka_v2_pilot.lesson_edition),
  (select md5(coalesce(string_agg(id::text||kind||edition_id::text||coalesce(supersedes_edition_id::text,''), ',' order by id), '')) from teka_v2_pilot.edition_event),
  (select md5(coalesce(string_agg(edition_id::text||published_event_id::text, ',' order by edition_id), '')) from teka_v2_pilot.visible_edition),
  (select md5(coalesce(string_agg(edition_id::text||media_manifest_sha256||approval_reference, ',' order by edition_id), '')) from teka_v2_release.edition_approval))"
state() { $PSQL -d "$BASE/$1" -c "$STATE_SQL"; }

ROOT_sep=$EVID/v2-september-2026/media-root
ROOT_oct=$EVID/v2-october-2026/media-root-v1
ROOT_nov=$EVID/v2-november-2026/media-root-v5
ROOT_dec=$EVID/v2-december-2026-r3/media-root
ROOT_jan1=$EVID/v2-january-2027/media-root-v1
ROOT_jan2=$EVID/v2-january-2027/media-root-v2

########## 1. builds: every historical month twice, byte-identical ##########
build2() { # build2 <label> <month> <rev> <root>
  local l=$1 m=$2 rev=$3 root=$4
  step "build-$l-A" 0 $B build --month $m --rev $rev --media-root "$root" --out "$W/pkg-$l" --first-release
  step "build-$l-B" 0 $B build --month $m --rev $rev --media-root "$root" --out "$W/pkg-$l-B" --first-release
  step "diff-$l" 0 diff -r "$W/pkg-$l" "$W/pkg-$l-B"
  step "verify-$l" 0 $B verify --package "$W/pkg-$l"
}
build2 sep september $CONTENT_REV "$ROOT_sep"
build2 oct october $CONTENT_REV "$ROOT_oct"
build2 nov november $CONTENT_REV "$ROOT_nov"
build2 dec december $CONTENT_REV "$ROOT_dec"
build2 jan1 january $JAN_HIST_REV "$ROOT_jan1"
step sep-has-66-incl-baselines 0 python3 -I -c 'import json,sys;p=json.load(open(sys.argv[1]))["package"];k=[l["lessonKey"] for l in p["lessons"]];assert len(k)==66,len(k);assert {"pilot.ps.les-mots-du-jardin","pilot.ms.le-panier-d-oka","pilot.gs.les-coquillages-d-oka"}<=set(k);print(len(k))' "$W/pkg-sep/release-manifest.json"
mkdir -p "$W/release-store"
for l in sep oct nov dec jan1; do step "install-$l" 0 $B install --package "$W/pkg-$l" --store "$W/release-store"; done
step ledger-file-sep 0 $B ledger --package "$W/pkg-sep" --out "$W/ledger-f1.json"
step ledger-file-oct 0 $B ledger --package "$W/pkg-oct" --ledger "$W/ledger-f1.json" --out "$W/ledger-f2.json"
step ledger-file-nov 0 $B ledger --package "$W/pkg-nov" --ledger "$W/ledger-f2.json" --out "$W/ledger-f3.json"
step ledger-file-dec 0 $B ledger --package "$W/pkg-dec" --ledger "$W/ledger-f3.json" --out "$W/ledger-f4.json"
step ledger-file-jan1 0 $B ledger --package "$W/pkg-jan1" --ledger "$W/ledger-f4.json" --out "$W/ledger-f5.json"
# first-release guard (second review known limit b): September declared "first release" again against the ledger
step refuse-sep-first-release-again 1 $B build --month september --rev $CONTENT_REV --media-root "$ROOT_sep" --out "$W/pkg-refused-sep" --first-release --ledger "$W/ledger-f5.json"
step refused-wrote-nothing 0 bash -c "! ls -d '$W'/pkg-refused-sep* 2>/dev/null | grep -q ."

########## 2. publish Sep -> Jan in order on a fresh canonical_rehearsal DB ##########
DB=teka_test_p07b1_ops_rel_$STAMP
step init 0 $R init --label "rel_$STAMP" --keys "$RUN/private/approver-keys" --out "$RUN/reports/init.json"
chmod 555 "$W/release-store"
STORE=$(cd "$W/release-store" && pwd -P)
KEYS=$RUN/private/approver-keys
pub() { step "$1" 0 $R publish --db "$DB" --keys "$KEYS" --store "$STORE" --package "$2" --expect "$3" --out "$RUN/reports/$1.json"; }
pub publish-sep "$W/pkg-sep" new
pub publish-oct "$W/pkg-oct" new
pub publish-nov "$W/pkg-nov" new
pub publish-dec "$W/pkg-dec" new
pub publish-jan1 "$W/pkg-jan1" new
# review item 9: the ledger is derived from the database and checked against the operator's file
step ledger-db-1 0 $R ledger --db "$DB" --out "$W/ledger-db-1.json"
step ledger-check-file-vs-db 0 $R ledger-check --db "$DB" --ledger "$W/ledger-f5.json"
step ledger-db-equals-file 0 cmp "$W/ledger-db-1.json" "$W/ledger-f5.json"
step ledger-check-refuses-stale 1 $R ledger-check --db "$DB" --ledger "$W/ledger-f4.json"

########## 3. January correction (v2 media root, content of $CONTENT_REV), built from the DB ledger ##########
chmod 755 "$W/release-store"
# Phase 07-D (TD-31, review MINOR-6/8): the store's release-<sha256>.json files (written by install) are the release
# history; the ledger must hold every edition they appended.
step store-has-5-releases 0 bash -c "test \$(ls '$W/release-store' | grep -c '^release-[0-9a-f]\{64\}\.json\$') -eq 5"
step build-jan2-A 0 $B build --month january --rev $CONTENT_REV --media-root "$ROOT_jan2" --out "$W/pkg-jan2" --ledger "$W/ledger-db-1.json" --prior-store "$W/release-store"
step build-jan2-B 0 $B build --month january --rev $CONTENT_REV --media-root "$ROOT_jan2" --out "$W/pkg-jan2-B" --ledger "$W/ledger-db-1.json" --prior-store "$W/release-store"
step diff-jan2 0 diff -r "$W/pkg-jan2" "$W/pkg-jan2-B"
step jan2-is-2-corrections 0 python3 -I -c 'import json,sys;p=json.load(open(sys.argv[1]))["package"];c=[l for l in p["lessons"] if l.get("supersedes")];assert p["editions"]==2 and len(c)==2,(p["editions"],len(c));print([l["lessonKey"] for l in c])' "$W/pkg-jan2/release-manifest.json"
step install-jan2 0 $B install --package "$W/pkg-jan2" --store "$W/release-store"
chmod 555 "$W/release-store"
pub publish-jan2 "$W/pkg-jan2" new
step ledger-db-2 0 $R ledger --db "$DB" --out "$W/ledger-db-2.json"

########## 4. synthetic future package (fictional placeholder test fixture, NOT February content) ##########
chmod 755 "$W/release-store"
step build-future-A 0 $B synthetic-future --media-root-out "$W/future-root-A" --out "$W/pkg-future" --ledger "$W/ledger-db-2.json" --prior-store "$W/release-store"
step build-future-B 0 $B synthetic-future --media-root-out "$W/future-root-B" --out "$W/pkg-future-B" --ledger "$W/ledger-db-2.json" --prior-store "$W/release-store"
step diff-future 0 diff -r "$W/pkg-future" "$W/pkg-future-B"
step verify-future 0 $B verify --package "$W/pkg-future"
step install-future 0 $B install --package "$W/pkg-future" --store "$W/release-store"
chmod 555 "$W/release-store"
pub publish-future "$W/pkg-future" new
step ledger-db-3 0 $R ledger --db "$DB" --out "$W/ledger-db-3.json"
state "$DB" > "$RUN/reports/state-after-first-publication.txt"

########## 5. idempotence: republish everything in order, then out of order -> zero changes ##########
for l in sep oct nov dec jan1 jan2 future; do pub "republish-inorder-$l" "$W/pkg-$l" unchanged; done
state "$DB" > "$RUN/reports/state-after-republish-inorder.txt"
step state-unchanged-inorder 0 cmp "$RUN/reports/state-after-first-publication.txt" "$RUN/reports/state-after-republish-inorder.txt"
for l in jan2 future sep nov jan1 dec oct; do pub "republish-outoforder-$l" "$W/pkg-$l" unchanged; done
state "$DB" > "$RUN/reports/state-after-republish-outoforder.txt"
step state-unchanged-outoforder 0 cmp "$RUN/reports/state-after-first-publication.txt" "$RUN/reports/state-after-republish-outoforder.txt"
step ledger-db-unchanged 0 $R ledger-check --db "$DB" --ledger "$W/ledger-db-3.json"
# a republish that is NOT a no-op is detected (control): the January B build is byte-identical, so instead an
# expectation mismatch: asking --expect new for an already published package must be refused, with no change.
step control-expect-new-refused 1 $R publish --db "$DB" --keys "$KEYS" --store "$STORE" --package "$W/pkg-oct" --expect new --out "$RUN/reports/control-expect-new.json"
state "$DB" > "$RUN/reports/state-after-control.txt"
step state-unchanged-control 0 cmp "$RUN/reports/state-after-first-publication.txt" "$RUN/reports/state-after-control.txt"

########## 6. inventory (canonical + preview clone), reconciliation, media history ##########
PKGS=(); for l in sep oct nov dec jan1 jan2 future; do PKGS+=(--package "$W/pkg-$l"); done
step inventory-canonical 0 $R inventory --db "$DB" --release-root "$STORE" "${PKGS[@]}" --out "$RUN/reports/inventory-canonical.json"
MANIFESTS=$(grep -oE '[0-9a-f]{64}' "$PREVIEW_STORE/manifests.txt" | paste -sd, -)
step inventory-preview-clone 0 $R inventory --db "$INV_DB" --fixture-root "$PREVIEW_STORE" --manifests "$MANIFESTS" "${PKGS[@]}" --out "$RUN/reports/inventory-preview-clone.json"
step reconcile 0 $R reconcile --a "$RUN/reports/inventory-preview-clone.json" --b "$RUN/reports/inventory-canonical.json" --out "$RUN/reports/reconciliation.json"
step reconcile-expected 0 python3 -I -c '
import json,sys
r=json.load(open(sys.argv[1]));s=r["summary"]
diff=sorted(x["route"] for x in r["routes"] if x["verdict"]=="different_visible_content")
onlyb=sorted(x["route"] for x in r["routes"] if x["verdict"]=="only_in_b")
assert s["onlyInA"]==0, s
assert diff==["GS/2026-09-03/1","MS/2026-09-03/1","PS/2026-09-03/1"], diff
assert all(x.startswith("PS/2027-02-") for x in onlyb) and len(onlyb)==4, onlyb
unrec=[x for x in r["reconciledA"] if x["provenance"]!="reconciled-by-content-pin"]
assert sorted((x["lessonKey"],x["versionNo"]) for x in unrec)==[("pilot.gs.les-coquillages-d-oka",2),("pilot.ms.le-panier-d-oka",2),("pilot.ps.les-mots-du-jardin",2)], unrec
print(json.dumps(s), "different:", diff)' "$RUN/reports/reconciliation.json"
step media-history-canonical 0 mhcheck "$DB" "$RUN/reports/media-history-canonical.json" --release-root "$STORE"

########## cleanup ##########
step drop-rel 0 $R drop --db "$DB"
step drop-inv 0 $R drop --db "$INV_DB"
dbs > "$RUN/dbs-after.txt"
for l in sep oct nov dec jan1 jan2 future; do cp "$W/pkg-$l/release-manifest.json" "$RUN/reports/release-manifest-$l.json"; done
cp "$W"/ledger-*.json "$RUN/reports/"
du -sh "$W" > "$RUN/reports/work-size.txt" 2>/dev/null
chmod -R u+w "$W"; rm -rf "$W"
echo "rehearsal exit=$FAILS failed-steps at=$(date -u +%FT%TZ) steps=$(wc -l < "$RUN/steps.tsv" | tr -d ' ')" > "$RUN/exit"
exit $(( FAILS > 0 ? 1 : 0 ))
