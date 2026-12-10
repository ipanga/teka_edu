#!/usr/bin/env bash
# R45 rehearsal (Phase 08.2): the UPGRADE path of the owner-signed offline release route, end to end, with the REAL
# WEB tool (teka-release.sh), the REAL verifier (teka_release.py verify-bundle, ssh-keygen -Y verify) and the REAL owner
# writer (write_offline_approval) on FICTIONAL fixture bundles, signed with a THROW-AWAY ed25519 key generated here.
# Only Docker is faked (tests/fake-docker.sh, plus helper.py `fakeload` for the real fixture archives) and GitHub is a
# read-only fake (the routes of tests/test_offline_approval.py). No real key, no network, no host, no production.
#
# Runs ONLY inside a disposable, offline container, as root, hostname vps-test, repository mounted read-only at /src,
# an evidence directory mounted at /evidence. The image needs python3 + ssh-keygen (python:3.12-slim + openssh-client):
#
#   docker run --rm --network none --hostname vps-test -v "$PWD:/src:ro" -v "$EVDIR:/evidence" \
#     --entrypoint bash teka-p082-r45-rehearsal:local /src/deploy/ovh/web/tests/rehearse-r45/run.sh
#
# Sequence: first release A (first scope) -> subsequent signed release B replacing A -> refusals (stale, tampered,
# first-scope after a release, expired) -> rollback dry run + rollback to A -> replay refusals -> a fresh record for the
# already loaded B -> deploy -> rollback -> one-level limit. Receipts: /evidence/receipts.txt, summary.json.
set -euo pipefail
[ -f /.dockerenv ] || { echo "refusing: not inside a disposable container" >&2; exit 2; }
[ ! -S /var/run/docker.sock ] || { echo "refusing: a Docker socket is mounted" >&2; exit 2; }
[ "$(id -u)" = 0 ] && [ "$(hostname)" = vps-test ] || { echo "refusing: run as root with --hostname vps-test" >&2; exit 2; }
[ -x /usr/bin/ssh-keygen ] && command -v python3 >/dev/null || { echo "refusing: needs python3 and /usr/bin/ssh-keygen" >&2; exit 2; }
! command -v docker >/dev/null 2>&1 || [ "$(command -v docker)" = /usr/local/bin/docker ] || { echo "refusing: a real docker exists" >&2; exit 2; }
[ -d /evidence ] && [ -w /evidence ] || { echo "refusing: mount a writable /evidence" >&2; exit 2; }

SRC=/src; H="$SRC/deploy/ovh/web/tests/rehearse-r45/helper.py"
EVD=/evidence; RCPT=$EVD/receipts.txt; : > "$RCPT"
R=/srv/tootiye/production; F=/tmp/fake-docker; T=$R/kit-teka/teka-release.sh; IN=/home/ubuntu/teka-incoming; W=/work
PASS=0; FAIL=0
note() { printf '%s\n' "$*" | tee -a "$RCPT"; }
step() { printf '\n== %s\n' "$*" | tee -a "$RCPT"; }
expect() { # code label cmd...: run, record the exit code and output, compare
  local want=$1 label=$2 got=0 out; shift 2
  out=$("$@" 2>&1) || got=$?
  printf '%s\n' "$out" | sed 's/^/    /' >> "$RCPT"
  if [ "$got" = "$want" ]; then PASS=$((PASS + 1)); note "PASS exit $got (expected $want): $label"
  else FAIL=$((FAIL + 1)); note "FAIL exit $got (expected $want): $label"; fi
  LAST=$out
}
check() { # label cmd...: a fact that must hold
  local label=$1; shift
  if "$@"; then PASS=$((PASS + 1)); note "PASS check: $label"; else FAIL=$((FAIL + 1)); note "FAIL check: $label"; fi
}
said() { printf '%s' "$LAST" | grep -qF -- "$1"; }
kv() { grep -E "^$2=" "$1" | cut -d= -f2-; }
rel() { "$T" --root "$R" "$@"; }

step "0. disposable WEB stand-in (fake Docker only), throw-away signing key, signed mode"
install -m 0755 "$SRC/deploy/ovh/web/tests/fake-sleep.sh" /usr/local/bin/sleep
install -m 0755 "$SRC/deploy/ovh/web/tests/fake-sync.sh" /usr/local/bin/sync
cat > /usr/local/bin/docker <<EOF
#!/usr/bin/env bash
# rehearsal docker: real fixture archives are registered by helper.py; every other verb is tests/fake-docker.sh
if [ "\${1:-}" = load ]; then
  printf '%s\n' "\$*" >> $F/calls.log
  [ "\${2:-}" = -i ] && [ -f "\${3:-}" ] || { echo "fake load: usage" >&2; exit 97; }
  exec python3 -I $H fakeload "\$3"
fi
exec bash $SRC/deploy/ovh/web/tests/fake-docker.sh "\$@"
EOF
chmod 0755 /usr/local/bin/docker
rm -rf "$R" "$F" /home/ubuntu "$W"
mkdir -p "$F/img" "$F/tag" "$F/behave" "$F/ctr" "$IN" "$W/keys"
install -d -m 0755 /srv /srv/tootiye "$R"; install -d -m 0700 "$R/kit-teka" "$R/kit"
install -m 0700 "$SRC/deploy/ovh/web/teka-release.sh" "$T"
install -m 0600 "$SRC/deploy/ovh/web/teka_release.py" "$R/kit-teka/teka_release.py"
printf 'name: tootiye-prod\n' > "$R/kit-teka/compose.production.yaml"; chmod 0600 "$R/kit-teka/compose.production.yaml"
install -d -m 0750 -o root -g 1000 "$R/secrets"
for n in teka_auth_secret teka_database_url teka_db_ca.pem teka_resend_api_key teka_edge_proof; do
  printf 'fixture-%s\n' "$n" > "$R/secrets/$n"; chown root:1000 "$R/secrets/$n"; chmod 0440 "$R/secrets/$n"
done
printf 'name: tootiye-prod\n' > "$R/kit/compose.production.yaml"
printf 'TOOTIYE_WEB_IMAGE=tootiye-web:81b759ff\n' > "$R/production.env"; chmod 0600 "$R/production.env"
LEGACY_ID="sha256:$(printf '%64s' '' | tr ' ' a)"
echo "amd64 linux node legacy tootiye-web" > "$F/img/${LEGACY_ID#sha256:}"; echo "$LEGACY_ID" > "$F/tag/tootiye-web_81b759ff"
echo "$LEGACY_ID" > "$F/ctr/image"; echo running > "$F/ctr/status"; echo healthy > "$F/ctr/health"
echo "tootiye-prod web" > "$F/ctr/owner"; echo legacy > "$F/ctr/release"
/usr/bin/ssh-keygen -q -t ed25519 -N '' -C fictional-rehearsal -f "$W/keys/owner"
read -r _kind B64 _c < "$W/keys/owner.pub"
printf 'teka-release-owner namespaces="teka-release-approval@v1" ssh-ed25519 %s fixture\n' "$B64" > "$R/kit-teka/allowed_signers"
chmod 0444 "$R/kit-teka/allowed_signers"
PIN=$(sha256sum "$R/kit-teka/allowed_signers" | cut -d' ' -f1)
cat > "$R/teka-release-target.conf" <<EOF
TARGET_NAME=teka-edu-production
TARGET_HOSTNAME=vps-test
TARGET_ARCH=amd64
LEGACY_COMPOSE=$R/kit/compose.production.yaml
LEGACY_ENV=$R/production.env
RELEASE_REPOSITORY=example-owner/teka_edu
HEALTH_TIMEOUT_SECONDS=30
RELEASE_APPROVAL_MODE=owner_offline_signed
ALLOWED_SIGNERS_SHA256=$PIN
EOF
chmod 0600 "$R/teka-release-target.conf"
note "fictional signer pinned (allowed_signers sha256 $PIN); key generated in this container, deleted with it"

step "1. two fictional candidate bundles (A = first release, B = later release)"
SHA_A=$(printf '%40s' '' | tr ' ' 1); SHA_B=$(printf '%40s' '' | tr ' ' 2)
for s in "$SHA_A" "$SHA_B"; do python3 -I "$H" bundle "$W/b-$s" "$s" > "$W/facts-$s.json"; done
WEB_A=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["web_config"])' "$W/facts-$SHA_A.json")
WEB_B=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["web_config"])' "$W/facts-$SHA_B.json")
note "A $SHA_A web $WEB_A"; note "B $SHA_B web $WEB_B"

record() { # name sha scope replaces-release|- replaces-image|- hours age -> drop zone $IN/name, prints the record sha256
  local name=$1 sha=$2 d="$IN/$1"
  mkdir -p "$d"; cp "$W/b-$sha"/* "$d/"
  python3 -I "$H" write "$d" "$sha" "$W/b-$sha.zip" "$R/kit-teka/allowed_signers" "$PIN" "$3" "$4" "$5" "$6" "$7" \
    > "$W/written-$name.json" 2>> "$RCPT" || return 1
  /usr/bin/ssh-keygen -q -Y sign -f "$W/keys/owner" -n teka-release-approval@v1 "$d/offline-approval.json" 2>> "$RCPT"
  sha256sum "$d/offline-approval.json" | cut -d' ' -f1
}

step "2. first release A under a first-scope record X"
HX=$(record X "$SHA_A" first-ovh-production - - 2 60); note "X = $HX"
expect 0 "load A --dry-run (X)" rel load "$IN/X" "$SHA_A" "--offline-approval-sha256=$HX" --dry-run
expect 0 "load A (X)" rel load "$IN/X" "$SHA_A" "--offline-approval-sha256=$HX"
expect 0 "deploy A (X)" rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
check "current = A" [ "$(kv "$R/releases/current" RELEASE)" = "$SHA_A" ]
check "evidence A: first scope, replaces none" [ "$(kv "$R/releases/approved/$SHA_A.env" RELEASE_SCOPE)/$(kv "$R/releases/approved/$SHA_A.env" REPLACES_RELEASE)" = "first-ovh-production/none" ]

step "3. refusal: a first-scope record for B once A is current"
HX2=$(record X2 "$SHA_B" first-ovh-production - - 2 60)
expect 1 "load B under a first-scope record (X2)" rel load "$IN/X2" "$SHA_B" "--offline-approval-sha256=$HX2"
check "message names the first-release scope" said "FIRST OVHcloud release only"
check "X2 not consumed" [ ! -e "$R/releases/consumed/$HX2.load" ]

step "4. later release B under a subsequent-scope record Y replacing A"
HY=$(record Y "$SHA_B" subsequent-ovh-production "$SHA_A" "$WEB_A" 24 60); note "Y = $HY"
check "Y record names A as replaced" python3 -I -c 'import json,sys;r=json.load(open(sys.argv[1]))["replaces"];sys.exit(0 if r["release_sha"]==sys.argv[2] and r["web_image_id"]==sys.argv[3] else 1)' "$IN/Y/offline-approval.json" "$SHA_A" "$WEB_A"
expect 0 "load B --dry-run (Y)" rel load "$IN/Y" "$SHA_B" "--offline-approval-sha256=$HY" --dry-run
expect 0 "load B (Y)" rel load "$IN/Y" "$SHA_B" "--offline-approval-sha256=$HY"
expect 0 "deploy B --dry-run (Y)" rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}" --dry-run
expect 0 "deploy B (Y)" rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"
check "current = B" [ "$(kv "$R/releases/current" RELEASE)" = "$SHA_B" ]
check "rollback target = A" [ "$(kv "$R/releases/previous" RELEASE)" = "$SHA_A" ]
expect 0 "status after the upgrade" rel status

step "5. refusals while B is current"
HS=$(record S "$SHA_B" subsequent-ovh-production "$SHA_A" "$WEB_A" 24 60)
expect 1 "a second valid record replacing A, once B is current (stale)" rel load "$IN/S" "$SHA_B" "--offline-approval-sha256=$HS"
check "stale message" said "stale or replayed"
mkdir -p "$IN/S-tampered"; cp "$IN/S"/* "$IN/S-tampered/"
sed -i 's/"release_scope": "subsequent-ovh-production"/"release_scope": "first-ovh-production"/' "$IN/S-tampered/offline-approval.json"
HT=$(sha256sum "$IN/S-tampered/offline-approval.json" | cut -d' ' -f1)
check "the tampered copy differs from the signed record" [ "$HT" != "$HS" ]
expect 1 "a re-scoped record without a new signature" rel load "$IN/S-tampered" "$SHA_B" "--offline-approval-sha256=$HT"
check "signature refusal" said "owner signature does not verify"

step "6. rollback dry run, rollback to A (application only; not gated by any approval)"
expect 0 "rollback --dry-run" rel rollback --confirm=rollback --dry-run
check "dry run names A's image" said "$WEB_A"
expect 0 "rollback" rel rollback --confirm=rollback
check "current = A again" [ "$(kv "$R/releases/current" RELEASE)" = "$SHA_A" ]
expect 1 "replay: deploy B again under Y" rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"
check "replay message" said "already consumed for deploy"
expect 1 "replay: load B again under Y" rel load "$IN/Y" "$SHA_B" "--offline-approval-sha256=$HY"

step "7. expired subsequent record (created 2 h ago, valid 1 h)"
HE=$(record E "$SHA_B" subsequent-ovh-production "$SHA_A" "$WEB_A" 1 7200)
expect 1 "load B under an expired record" rel load "$IN/E" "$SHA_B" "--offline-approval-sha256=$HE"
check "expiry message" said "approval expired"

step "8. a fresh record Z for the already loaded B, replacing A again (RELEASE-MODE-PROPOSAL §4a recovery path)"
HZ=$(record Z "$SHA_B" subsequent-ovh-production "$SHA_A" "$WEB_A" 24 60)
expect 0 "load B (Z; commit already loaded)" rel load "$IN/Z" "$SHA_B" "--offline-approval-sha256=$HZ"
expect 0 "deploy B (Z)" rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"
check "current = B" [ "$(kv "$R/releases/current" RELEASE)" = "$SHA_B" ]
expect 0 "rollback to A" rel rollback --confirm=rollback
expect 1 "second rollback: one level only (no previous)" rel rollback --confirm=rollback
check "A still current" [ "$(kv "$R/releases/current" RELEASE)" = "$SHA_A" ]

step "9. state kept"
ls "$R/releases/consumed" > "$EVD/consumed.txt"; cp "$R/releases/audit.log" "$EVD/audit.log"
check "single-use markers: X, Y, Z for load and deploy (6)" [ "$(wc -l < "$EVD/consumed.txt")" = 6 ]
check "no forbidden Docker verb" [ ! -s "$F/forbidden" ]
note "PASS $PASS FAIL $FAIL"
printf '{"pass": %d, "fail": %d, "verifier": "real teka_release.py", "web_tool": "real teka-release.sh", "docker": "fake", "github": "fake read-only", "key": "throw-away ed25519"}\n' "$PASS" "$FAIL" > "$EVD/summary.json"
[ "$FAIL" = 0 ]
