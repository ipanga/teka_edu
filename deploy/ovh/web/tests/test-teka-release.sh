#!/usr/bin/env bash
# Scenario tests for deploy/ovh/web/teka-release.sh against a FAKE Docker adapter. Runs ONLY inside a disposable,
# offline container (no Docker socket), as root, with the repository (or patch tree) mounted read-only at /src:
#
#   docker run --rm --network none --hostname vps-test -v "$PWD:/src:ro" --entrypoint bash \
#     postgres:17.11-bookworm /src/deploy/ovh/web/tests/test-teka-release.sh
#
# (any Debian-based image with bash + coreutils + findutils works; no Python is needed: the verifier is replaced by
# tests/fake-python3.sh, whose output contract is checked against the real verifier by test_teka_release.py).
# It installs fakes at /usr/local/bin/{docker,python3,sleep} and writes /srv/tootiye/production INSIDE the container.
set -euo pipefail

[ -f /.dockerenv ] || { echo "refusing: not inside a disposable container" >&2; exit 2; }
[ ! -S /var/run/docker.sock ] || { echo "refusing: a Docker socket is mounted" >&2; exit 2; }
[ "$(id -u)" = 0 ] || { echo "refusing: run as root inside the container" >&2; exit 2; }
[ "$(hostname)" = vps-test ] || { echo "refusing: start the container with --hostname vps-test" >&2; exit 2; }
SRC=${SRC:-/src}
for tool in docker python3 sleep; do
  if command -v "$tool" >/dev/null 2>&1 && [ "$(command -v "$tool")" != "/usr/local/bin/$tool" ] && [ "$tool" != sleep ]; then
    echo "refusing: a real $tool exists in this container" >&2; exit 2
  fi
done
install -m 0755 "$SRC/deploy/ovh/web/tests/fake-docker.sh" /usr/local/bin/docker
install -m 0755 "$SRC/deploy/ovh/web/tests/fake-python3.sh" /usr/local/bin/python3
install -m 0755 "$SRC/deploy/ovh/web/tests/fake-sleep.sh" /usr/local/bin/sleep

R=/srv/tootiye/production
F=/tmp/fake-docker
T=$R/kit-teka/teka-release.sh
IN=/home/ubuntu/teka-incoming
h() { printf "%${2}s" "" | tr ' ' "$1"; }   # repeat char
LEGACY_ID="sha256:$(h a 64)"
SHA_A=$(h 1 40); SHA_B=$(h 2 40); SHA_C=$(h 3 40)
WEB_A="sha256:$(h b 64)"; WEB_A_MAN="sha256:$(h c 64)"; MIG_A="sha256:$(h d 64)"; MIG_A_MAN="sha256:$(h e 64)"
WEB_B="sha256:$(h 4 64)"; WEB_B_MAN="sha256:$(h 5 64)"; MIG_B="sha256:$(h 6 64)"; MIG_B_MAN="sha256:$(h 7 64)"
APPROVAL=$(h f 64)
PASS=0; FAILS=0; FAILED=""

reset() {
  rm -rf "$R" "$F" /home/ubuntu
  mkdir -p "$F/img" "$F/tag" "$F/behave" "$F/ctr" "$IN"
  install -d -m 0755 /srv /srv/tootiye "$R"
  install -d -m 0700 "$R/kit-teka"
  install -m 0700 "$SRC/deploy/ovh/web/teka-release.sh" "$R/kit-teka/teka-release.sh"
  install -m 0600 "$SRC/deploy/ovh/web/teka_release.py" "$R/kit-teka/teka_release.py"
  printf 'name: tootiye-prod\n' > "$R/kit-teka/compose.production.yaml"; chmod 0600 "$R/kit-teka/compose.production.yaml"
  install -d -m 0750 -o root -g 1000 "$R/secrets"
  for n in teka_auth_secret teka_database_url teka_db_ca.pem teka_resend_api_key teka_edge_proof; do
    printf 'fixture-%s\n' "$n" > "$R/secrets/$n"; chown root:1000 "$R/secrets/$n"; chmod 0440 "$R/secrets/$n"
  done
  install -d -m 0700 "$R/kit"
  printf 'name: tootiye-prod\n' > "$R/kit/compose.production.yaml"
  printf 'TOOTIYE_WEB_IMAGE=tootiye-web:81b759ff\n' > "$R/production.env"; chmod 0600 "$R/production.env"
  cat > "$R/teka-release-target.conf" <<EOF
TARGET_NAME=teka-edu-production
TARGET_HOSTNAME=vps-test
TARGET_ARCH=amd64
LEGACY_COMPOSE=$R/kit/compose.production.yaml
LEGACY_ENV=$R/production.env
RELEASE_REPOSITORY=example-owner/teka_edu
HEALTH_TIMEOUT_SECONDS=30
EOF
  chmod 0600 "$R/teka-release-target.conf"
  # legacy application running and healthy
  echo "amd64 linux node legacy tootiye-web" > "$F/img/${LEGACY_ID#sha256:}"
  echo "$LEGACY_ID" > "$F/tag/tootiye-web_81b759ff"
  echo "$LEGACY_ID" > "$F/ctr/image"; echo running > "$F/ctr/status"; echo healthy > "$F/ctr/health"
  echo "tootiye-prod web" > "$F/ctr/owner"; echo legacy > "$F/ctr/release"
}

bundle() { # sha web_id web_man mig_id mig_man [loaded-web-id]
  local sha=$1 d="$IN/$1"
  mkdir -p "$d"
  echo "LOAD teka-edu-web:$sha ${6:-$2} amd64 linux node $sha teka-edu-web" > "$d/teka-web-$sha.docker.tar"
  echo "LOAD teka-edu-production-migrator:$sha $4 amd64 linux node $sha teka-edu-production-migrator" > "$d/teka-migrator-$sha.docker.tar"
  for f in "release-manifest-$sha.json" SHA256SUMS approval-record.json; do echo fixture > "$d/$f"; done
  outputs "$@"
}
outputs() { # sha web_id web_man mig_id mig_man [_] [approved] [rehearsal] [approval]
  cat > "$F/verifier.outputs" <<EOF
approval_record_sha256=${9:-$APPROVAL}
approved=${7:-true}
manifest_sha256=$(h 9 64)
migrator_archive_sha256=$(h 8 64)
migrator_config_digest=$4
migrator_manifest_digest=$5
rehearsal=${8:-false}
release_sha=$1
web_archive_sha256=$(h 8 64)
web_config_digest=$2
web_manifest_digest=$3
EOF
  rm -f "$F/verifier.exit"
}

rel() { set +e; OUT=$("$T" --root "$R" "$@" 2>&1); RC=$?; set -e; }
ok() { # description, then a command that must succeed
  local d=$1; shift
  if "$@"; then PASS=$((PASS + 1)); else FAILS=$((FAILS + 1)); FAILED="$FAILED
  - $d"; printf 'FAIL: %s\n  rc=%s\n%s\n' "$d" "${RC:-}" "${OUT:-}" | sed 's/^/    /'; fi
}
has() { printf '%s' "$OUT" | grep -qF -- "$1"; }
hasnt() { ! printf '%s' "$OUT" | grep -qF -- "$1"; }
ctr_is() { [ "$(cat "$F/ctr/image")" = "$1" ]; }
no_forbidden() { [ ! -s "$F/forbidden" ]; }
no_up() { ! grep -q ' up ' "$F/calls.log" 2>/dev/null; }
no_load() { ! grep -q '^load ' "$F/calls.log" 2>/dev/null; }
kv() { grep -E "^$2=" "$1" | cut -d= -f2-; }
scenario() { echo "== $*"; }
end_scenario() { ok "no forbidden Docker verb in: $1" no_forbidden; }

load_ok() { # sha web mig ... -> loads through the tool
  rel load "$IN/$1" "$1" "--approval-record-sha256=$APPROVAL"
}

# ---------------------------------------------------------------------------------------------- refusals before work
scenario "usage and target identity"
reset
set +e; OUT=$("$T" status 2>&1); RC=$?; set -e
ok "missing --root refused" [ "$RC" = 1 ]
rel bogus; ok "unknown command refused" [ "$RC" = 1 ]
sed -i 's/^TARGET_HOSTNAME=.*/TARGET_HOSTNAME=another-host/' "$R/teka-release-target.conf"
rel status; ok "another host refused" [ "$RC" = 1 ]; ok "host message" has "not the recorded target"
reset; chmod 0666 "$R/teka-release-target.conf"
rel status; ok "world-writable target conf refused" [ "$RC" = 1 ]
reset; echo "HEALTH_TIMEOUT_SECONDS=5" >> "$R/teka-release-target.conf"
rel status; ok "duplicate/invalid conf key refused (never defaulted)" [ "$RC" = 1 ]
reset; sed -i 's/^HEALTH_TIMEOUT_SECONDS=.*/HEALTH_TIMEOUT_SECONDS=abc/' "$R/teka-release-target.conf"
rel status; ok "invalid optional conf value refused, not defaulted" [ "$RC" = 1 ]
reset; chmod 0777 "$R/kit-teka"
rel status; ok "world-writable tool directory refused" [ "$RC" = 1 ]
reset; chmod 0666 "$R/kit-teka/teka_release.py"
rel status; ok "writable verifier refused" [ "$RC" = 1 ]
end_scenario identity

scenario "status is read-only"
reset
rel status
ok "status ok" [ "$RC" = 0 ]; ok "status shows legacy" has "recorded current: legacy"
ok "status created no state directory" [ ! -e "$R/releases" ]
ok "status used inspect verbs only" bash -c "! grep -vE '^(container inspect|image inspect)' $F/calls.log"
end_scenario status

# ---------------------------------------------------------------------------------------------- load (evidence gate)
scenario "load refuses unauthenticated or unapproved evidence"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
rel load "$IN/$SHA_A/teka-web-$SHA_A.docker.tar" "$(h 0 64)" "$WEB_A"
ok "legacy 3-argument load (archive, hash, id) refused" [ "$RC" = 1 ]
rel load "$IN/$SHA_A" "$SHA_A"; ok "load without approval hash refused" [ "$RC" = 1 ]
rel load "$IN/$SHA_A" "$SHA_A" "--approval-record-sha256=xyz"; ok "malformed approval hash refused" [ "$RC" = 1 ]
ok "no docker load happened" no_load
echo 2 > "$F/verifier.exit"; load_ok "$SHA_A"
ok "verifier refusal stops load" [ "$RC" = 1 ]; ok "nothing loaded after verifier refusal" no_load
ok "refused copy moved aside" bash -c "ls $R/releases/rejected | grep -q $SHA_A"
ok "no evidence after refusal" [ ! -e "$R/releases/approved/$SHA_A.env" ]
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
outputs "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN" - false
load_ok "$SHA_A"; ok "unapproved bundle refused" [ "$RC" = 1 ]; ok "unapproved: nothing loaded" no_load
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
outputs "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN" - true true
load_ok "$SHA_A"; ok "rehearsal bundle refused" [ "$RC" = 1 ]; ok "rehearsal: message" has "rehearsal"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
outputs "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN" - true false "$(h 0 64)"
load_ok "$SHA_A"; ok "approval record other than the given hash refused" [ "$RC" = 1 ]
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
outputs "$SHA_B" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
load_ok "$SHA_A"; ok "bundle for another commit refused" [ "$RC" = 1 ]; ok "other commit: nothing loaded" no_load
end_scenario load-refusals

scenario "load verifies the root-only copy and the loaded identity"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
load_ok "$SHA_A"
ok "approved load ok" [ "$RC" = 0 ]
ok "verifier ran on the root-only copy, not the drop zone" grep -q " $R/releases/bundles/$SHA_A " "$F/python.log"
ok "verifier ran isolated with approval required" grep -q -- "-I $R/kit-teka/teka_release.py verify-bundle" "$F/python.log"
ok "evidence records web image" [ "$(kv "$R/releases/approved/$SHA_A.env" WEB_IMAGE_ID)" = "$WEB_A" ]
ok "evidence records migrator image" [ "$(kv "$R/releases/approved/$SHA_A.env" MIGRATOR_IMAGE_ID)" = "$MIG_A" ]
ok "evidence records approval hash" [ "$(kv "$R/releases/approved/$SHA_A.env" APPROVAL_RECORD_SHA256)" = "$APPROVAL" ]
ok "bundle copy is root-only" [ "$(stat -c %a "$R/releases/bundles")" = 700 ]
ok "load never started a container" no_up
end_scenario load-ok

scenario "load: containerd image store (local ID = manifest digest) accepted"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN" "$WEB_A_MAN"
load_ok "$SHA_A"
ok "manifest-digest identity accepted" [ "$RC" = 0 ]
ok "evidence keeps the local ID" [ "$(kv "$R/releases/approved/$SHA_A.env" WEB_IMAGE_ID)" = "$WEB_A_MAN" ]
end_scenario load-containerd

scenario "load: wrong identities refused"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN" "sha256:$(h 0 64)"
load_ok "$SHA_A"; ok "archive providing another image refused" [ "$RC" = 1 ]
ok "no evidence for a wrong image" [ ! -e "$R/releases/approved/$SHA_A.env" ]
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
echo "sha256:$(h 0 64)" > "$F/tag/teka-edu-web_$SHA_A"; echo "amd64 linux node x y" > "$F/img/$(h 0 64)"
load_ok "$SHA_A"; ok "pre-existing tag with another identity refused" [ "$RC" = 1 ]; ok "tag clash: nothing loaded" no_load
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
sed -i "s/ node $SHA_A teka-edu-web/ root $SHA_A teka-edu-web/" "$IN/$SHA_A/teka-web-$SHA_A.docker.tar"
load_ok "$SHA_A"; ok "root-user image refused" [ "$RC" = 1 ]; ok "metadata message" has "metadata"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
sed -i "s/ amd64 / arm64 /" "$IN/$SHA_A/teka-web-$SHA_A.docker.tar"
load_ok "$SHA_A"; ok "wrong architecture refused" [ "$RC" = 1 ]
end_scenario load-identity

scenario "load --dry-run changes nothing"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
rel load "$IN/$SHA_A" "$SHA_A" "--approval-record-sha256=$APPROVAL" --dry-run
ok "dry-run load ok" [ "$RC" = 0 ]; ok "dry-run: nothing loaded" no_load; ok "dry-run: no state" [ ! -e "$R/releases" ]
end_scenario load-dry-run

# ---------------------------------------------------------------------------------------------- deploy gate
scenario "deploy refusals before any change"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
ok "deploy of a never-loaded release refused" [ "$RC" = 1 ]; ok "not-loaded message" has "verified, approved bundle"
load_ok "$SHA_A"
rel deploy "$WEB_A" "$SHA_A" "--confirm=000000000000"; ok "wrong confirmation refused" [ "$RC" = 1 ]
rel deploy "$WEB_A_MAN" "$SHA_A" "--confirm=${WEB_A_MAN:7:12}"; ok "image other than the verified one refused" [ "$RC" = 1 ]
echo unhealthy > "$F/ctr/health"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "unhealthy current application refused (no known-good state)" [ "$RC" = 1 ]
echo healthy > "$F/ctr/health"; echo "other-project web" > "$F/ctr/owner"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "container of another project refused" [ "$RC" = 1 ]
echo "tootiye-prod web" > "$F/ctr/owner"; chmod 0444 "$R/secrets/teka_auth_secret"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "world-readable secret refused" [ "$RC" = 1 ]
chmod 0440 "$R/secrets/teka_auth_secret"; printf 'web\nmigrator\n' > "$F/services"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "compose with extra service refused" [ "$RC" = 1 ]
rm -f "$F/services"; mv "$R/production.env" "$R/production.env.away"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "missing legacy rollback path refused" [ "$RC" = 1 ]
mv "$R/production.env.away" "$R/production.env"
mkdir "$R/releases/.lock"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "held lock refused" [ "$RC" = 1 ]
rmdir "$R/releases/.lock"
ok "no compose up during refusals" no_up; ok "still the legacy container" ctr_is "$LEGACY_ID"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}" --dry-run
ok "deploy dry-run passes" [ "$RC" = 0 ]; ok "dry-run names the rollback target" has "rollback target: legacy $LEGACY_ID"
ok "dry-run: no compose up" no_up; ok "dry-run: no previous record" [ ! -e "$R/releases/previous" ]
end_scenario deploy-refusals

scenario "ambient overrides are ignored (TEKA_PROD_IMAGE, DOCKER_HOST, COMPOSE_FILE, TEKA_HEALTH_TIMEOUT)"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
EVIL="sha256:$(h 0 64)"; echo "amd64 linux node $SHA_A teka-edu-web" > "$F/img/$(h 0 64)"
set +e
OUT=$(TEKA_PROD_IMAGE=$EVIL DOCKER_HOST=tcp://198.51.100.7:2375 DOCKER_CONTEXT=evil COMPOSE_FILE=/tmp/evil.yaml \
      COMPOSE_PROJECT_NAME=evil TEKA_HEALTH_TIMEOUT=1 "$T" --root "$R" deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}" 2>&1); RC=$?
set -e
ok "deploy with hostile environment ok" [ "$RC" = 0 ]
ok "the PINNED image runs, not the ambient one" ctr_is "$WEB_A"
ok "no ambient Docker/Compose variable reached docker" bash -c "! grep -qE '^(DOCKER_|COMPOSE_)' $F/env.log"
ok "ambient image never reached docker" bash -c "! grep -q $(h 0 64) $F/env.log"
end_scenario ambient

# ---------------------------------------------------------------------------------------------- cutover and rollback
scenario "first cutover (legacy -> A) succeeds"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
ok "cutover ok" [ "$RC" = 0 ]; ok "A runs" ctr_is "$WEB_A"
ok "current = A" [ "$(kv "$R/releases/current" IMAGE)" = "$WEB_A" ]
ok "previous = legacy image" [ "$(kv "$R/releases/previous" MODE):$(kv "$R/releases/previous" IMAGE)" = "legacy:$LEGACY_ID" ]
ok "teka.env pins A" [ "$(kv "$R/releases/teka.env" TEKA_PROD_IMAGE)" = "$WEB_A" ]
ok "readiness was checked through the release" grep -q '^exec tootiye-prod-web node -e' "$F/calls.log"
ok "audit has deploy ok" grep -q "deploy ok image=$WEB_A" "$R/releases/audit.log"
rel status; ok "status shows A" has "recorded current: teka image=$WEB_A"
end_scenario cutover

scenario "first cutover fails readiness -> legacy restored AND verified (exit 3)"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
echo "READY=503" > "$F/behave/${WEB_A#sha256:}"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
ok "exit 3" [ "$RC" = 3 ]; ok "legacy image runs again" ctr_is "$LEGACY_ID"
ok "verified message" has "restored and verified"; ok "no current record (legacy)" [ ! -e "$R/releases/current" ]
ok "audit: rollback verified" grep -q "rollback verified image=$LEGACY_ID" "$R/releases/audit.log"
ok "the legacy compose/env were used" grep -q -- "--env-file $R/production.env -f $R/kit/compose.production.yaml up" "$F/calls.log"
end_scenario cutover-fail

scenario "new release fails to start (compose up error) -> legacy restored (exit 3)"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
echo "UP=fail" > "$F/behave/${WEB_A#sha256:}"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
ok "exit 3 after up failure" [ "$RC" = 3 ]; ok "legacy runs after up failure" ctr_is "$LEGACY_ID"
end_scenario up-fail

scenario "rollback itself fails -> exit 4, never reported as success"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
echo "HEALTH=unhealthy" > "$F/behave/${WEB_A#sha256:}"; echo "UP=fail" > "$F/behave/${LEGACY_ID#sha256:}"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
ok "exit 4 when the restore fails" [ "$RC" = 4 ]; ok "ROLLBACK FAILED shown" has "ROLLBACK FAILED"
ok "no success wording" hasnt "restored and verified"
ok "audit records the failure" grep -q "ROLLBACK FAILED" "$R/releases/audit.log"
ok "audit has no 'rollback verified'" bash -c "! grep -q 'rollback verified' $R/releases/audit.log"
ok "rollback target kept for manual action" [ -e "$R/releases/previous" ]
end_scenario rollback-fail

scenario "restored container unhealthy -> exit 4"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
echo "READY=503" > "$F/behave/${WEB_A#sha256:}"; echo "HEALTH=unhealthy" > "$F/behave/${LEGACY_ID#sha256:}"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
ok "exit 4 when the restored app is unhealthy" [ "$RC" = 4 ]
end_scenario rollback-unhealthy

scenario "restore brings up ANOTHER image (legacy tag retargeted) -> exit 4"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
echo "READY=503" > "$F/behave/${WEB_A#sha256:}"
OTHER="sha256:$(h 0 64)"; echo "amd64 linux node legacy tootiye-web" > "$F/img/$(h 0 64)"
# the deploy records the running legacy image; the legacy tag then moves (during health polling) before the restore
sed -i "s|^exit 0$|[ -f $F/retarget ] \&\& echo $OTHER > $F/tag/tootiye-web_81b759ff; exit 0|" /usr/local/bin/sleep
touch "$F/retarget"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
install -m 0755 "$SRC/deploy/ovh/web/tests/fake-sleep.sh" /usr/local/bin/sleep
ok "exit 4 when the restored image is not the recorded one" [ "$RC" = 4 ]
ok "identity failure is not called success" hasnt "restored and verified"
end_scenario rollback-identity

scenario "A -> B fails readiness for B's release -> A restored and verified (exit 3)"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "A deployed" [ "$RC" = 0 ]
bundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"; load_ok "$SHA_B"; ok "B loaded" [ "$RC" = 0 ]
echo "RELEASE=$SHA_C" > "$F/behave/${WEB_B#sha256:}"   # healthy but serving another release
rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"
ok "exit 3 (B refused)" [ "$RC" = 3 ]; ok "A runs again" ctr_is "$WEB_A"
ok "current = A" [ "$(kv "$R/releases/current" IMAGE)" = "$WEB_A" ]
ok "teka.env pins A" [ "$(kv "$R/releases/teka.env" TEKA_PROD_IMAGE)" = "$WEB_A" ]
ok "restore used teka.env.prev" grep -q -- "--env-file $R/releases/teka.env.prev" "$F/calls.log"
end_scenario a-b-fail

scenario "A -> B ok, manual rollback to A (verified), then no second rollback"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
bundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"; load_ok "$SHA_B"
rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"; ok "B deployed" [ "$RC" = 0 ]; ok "B runs" ctr_is "$WEB_B"
rel rollback --confirm=yes; ok "rollback needs --confirm=rollback" [ "$RC" = 1 ]
rel rollback --confirm=rollback --dry-run; ok "rollback dry-run ok" [ "$RC" = 0 ]; ok "dry-run left B running" ctr_is "$WEB_B"
rel rollback --confirm=rollback
ok "manual rollback ok" [ "$RC" = 0 ]; ok "A runs after manual rollback" ctr_is "$WEB_A"
ok "manual rollback verified wording" has "(verified)"
ok "current = A after rollback" [ "$(kv "$R/releases/current" IMAGE)" = "$WEB_A" ]
rel rollback --confirm=rollback; ok "second rollback refused (record consumed)" [ "$RC" = 1 ]
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "redeploy of the running image refused" [ "$RC" = 1 ]
end_scenario manual-rollback

scenario "manual rollback that fails -> exit 4"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
echo "HEALTH=unhealthy" > "$F/behave/${LEGACY_ID#sha256:}"
rel rollback --confirm=rollback
ok "manual rollback failure exit 4" [ "$RC" = 4 ]; ok "manual failure wording" has "ROLLBACK FAILED"
end_scenario manual-rollback-fail

scenario "drift: running image differs from the recorded release"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
bundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"; load_ok "$SHA_B"
echo "$LEGACY_ID" > "$F/ctr/image"
rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"; ok "drift refused" [ "$RC" = 1 ]; ok "drift message" has "drift"
rel status; ok "status flags drift" has "WARNING"
end_scenario drift

scenario "static: the tool contains no database, removal or image-transfer verb"
grep -vE '^[[:space:]]*#' "$SRC/deploy/ovh/web/teka-release.sh" > /tmp/tool-code.sh
ok "no database command" bash -c "! grep -nE '\\b(psql|pg_restore|pg_dump|migrate|db:bootstrap|drizzle)\\b' /tmp/tool-code.sh"
ok "no destructive or transfer docker verb" bash -c "! grep -nE '(dk|docker) (rm|rmi|pull|push|build|system|volume|network|stop|kill)\\b|compose[^\"]* (down|rm|pull|build|stop)\\b|--remove-orphans|prune' /tmp/tool-code.sh"
ok "no '|| true' after compose up" bash -c "! grep -nE 'up -d[^#]*\\|\\| true' /tmp/tool-code.sh"
ok "docker only through the clean-environment wrapper" bash -c "! grep -nE '(^|[;&|(] *)docker ' /tmp/tool-code.sh"

echo
echo "teka-release.sh scenarios: $PASS passed, $FAILS failed"
[ "$FAILS" = 0 ] || { printf 'failed:%s\n' "$FAILED"; exit 1; }
