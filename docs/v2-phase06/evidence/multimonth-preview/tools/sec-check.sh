#!/bin/bash
# Media access refusals against the LOCAL store-backed preview (fictional data). Usage: sec-check.sh PORT OUT.tsv
set -uo pipefail
umask 077
R=/private/tmp/teka-p06c-multimonth
port=$1 out=$2
[[ "$port" =~ ^441[0-9]$ ]] || exit 2
O="http://localhost:$port"
source "$R/digests.env"
jar=$(mktemp "$R/jar.XXXXXX"); trap 'rm -f "$jar"' EXIT
/usr/bin/python3 -I - "$R/family-private.json" "$jar" <<'PY'
import json, sys
c = json.load(open(sys.argv[1]))["cookie"].split("teka3e.session_token=")[-1].split(";")[0]
open(sys.argv[2], "w").write("localhost\tFALSE\t/\tFALSE\t0\tteka3e.session_token\t" + c + "\n")
PY
PS=b70efb2e-5f54-4654-a9b6-eccc333f32df MS=501db2dc-db66-4863-b8da-54ec780c46fe
OTHER_PS=ab285a68-6f27-49fb-9154-7bfdf5fc1119 OTHER_HH_GS=852c949b-9e99-4e3e-9602-31cb8e443110
UNKNOWN=9b1c2d3e-4f50-4a6b-8c7d-8e9fa0b1c2d3
MANIFESTS=(); while read -r x; do MANIFESTS+=("$x"); done < "$R/media-store/manifests.txt"
pass=0 fail=0
printf 'case\tmethod\tpath\texpected\tstatus\tbody_sha256_ok\tresult\n' > "$out"
t() { # label expected method path auth [extra curl args...]
  local label=$1 exp=$2 m=$3 p=$4 auth=$5; shift 5
  local a=(); [ "$auth" = yes ] && a=(-b "$jar")
  local body; body=$(mktemp "$R/body.XXXXXX")
  local st; st=$(curl -s --path-as-is --max-time 10 -o "$body" -w '%{http_code}' -X "$m" ${a[@]+"${a[@]}"} "$@" "$O$p")
  local dig="-"
  if [ "$st" = 200 ]; then
    local want; want=$(sed -E 's#.*/([0-9a-f]{64})\?.*#\1#' <<<"$p")
    [ "$(shasum -a 256 "$body" | cut -d' ' -f1)" = "$want" ] && dig=yes || dig=NO
  fi
  rm -f "$body"
  local ok=FAIL; [[ "$st" =~ ^($exp)$ ]] && [ "$dig" != NO ] && ok=pass
  [ $ok = pass ] && pass=$((pass+1)) || fail=$((fail+1))
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$label" "$m" "${p//$PS/<PS>}" "$exp" "$st" "$dig" "$ok" >> "$out"
}
M=/api/v2/pilot/media L=/api/v2/pilot/library-media
# Baseline (must be served).
t "own child, day media (Dec 31 PS cover)" 200 GET "$M/$D_PS_DEC31?child=$PS" yes
t "own child, library media (Sep 9 PS cover)" 200 GET "$L/$D_PS_SEP09?child=$PS" yes
# Unauthenticated.
t "unauthenticated, day media" '401|404|307|303' GET "$M/$D_PS_DEC31?child=$PS" no
t "unauthenticated, library media" '401|404|307|303' GET "$L/$D_PS_SEP09?child=$PS" no
# Another household's child (same grade route, same digest).
t "other household PS child, day media" 404 GET "$M/$D_PS_DEC31?child=$OTHER_PS" yes
t "other household PS child, library media" 404 GET "$L/$D_PS_SEP09?child=$OTHER_PS" yes
t "other household GS child, library media" 404 GET "$L/$D_PS_SEP09?child=$OTHER_HH_GS" yes
# Unknown child id.
t "unknown child id, day media" 404 GET "$M/$D_PS_DEC31?child=$UNKNOWN" yes
t "unknown child id, library media" 404 GET "$L/$D_PS_SEP09?child=$UNKNOWN" yes
# Wrong digest for this child.
t "PS child asks an MS-only digest (day)" 404 GET "$M/$D_MS_ONLY?child=$PS" yes
t "PS child asks an MS-only digest (library)" 404 GET "$L/$D_MS_ONLY?child=$PS" yes
t "sibling MS child, own digest via day route (control)" 200 GET "$M/$D_MS_ONLY?child=$MS" yes
t "PS child, library digest via DAY route (Sep, not today)" '404|200' GET "$M/$D_PS_SEP09?child=$PS" yes
t "unknown digest (day)" 404 GET "$M/$(printf 'f%.0s' {1..64})?child=$PS" yes
t "unknown digest (library)" 404 GET "$L/$(printf '0%.0s' {1..64})?child=$PS" yes
for d in "${MANIFESTS[@]}"; do
  t "manifest digest as media id (day) ${d:0:12}" 404 GET "$M/$d?child=$PS" yes
  t "manifest digest as media id (library) ${d:0:12}" 404 GET "$L/$d?child=$PS" yes
done
# Shape / traversal.
t "upper-case digest" 404 GET "$M/$(tr a-f A-F <<<"$D_PS_DEC31")?child=$PS" yes
t "digest with extension" 404 GET "$M/$D_PS_DEC31.webp?child=$PS" yes
t "extra query parameter" 404 GET "$M/$D_PS_DEC31?child=$PS&x=1" yes
t "no child parameter" 404 GET "$M/$D_PS_DEC31" yes
t "traversal ..%2Fmanifest.json" '400|404' GET "$M/..%2F${MANIFESTS[0]}%2Fmanifest.json?child=$PS" yes
t "traversal %2e%2e%2fmanifests.txt" '400|404' GET "$L/%2e%2e%2fmanifests.txt?child=$PS" yes
t "traversal raw ../../manifests.txt" '400|404|308' GET "$M/../../manifests.txt?child=$PS" yes
t "traversal digest/../manifest.json" '400|404|308' GET "$M/${MANIFESTS[3]}/../manifest.json?child=$PS" yes
t "nested path digest/manifest.json" '400|404' GET "$M/${MANIFESTS[3]}/manifest.json?child=$PS" yes
# Cross-site fetch.
t "cross-site fetch (Sec-Fetch-Site)" '403|404' GET "$M/$D_PS_DEC31?child=$PS" yes -H 'Sec-Fetch-Site: cross-site'
# Writes: no method replaces or creates media.
for m in PUT POST DELETE PATCH; do
  t "$m day media" '403|404|405' $m "$M/$D_PS_DEC31?child=$PS" yes --data-binary 'fictional replacement'
  t "$m library media" '403|404|405' $m "$L/$D_PS_SEP09?child=$PS" yes --data-binary 'fictional replacement'
done
t "after writes: same bytes still served" 200 GET "$M/$D_PS_DEC31?child=$PS" yes
echo "passed $pass, failed $fail" | tee -a "$out"
