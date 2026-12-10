#!/usr/bin/env bash
# Scenario tests for deploy/ovh/web/teka-release.sh against a FAKE Docker adapter. Runs ONLY inside a disposable,
# offline container (no Docker socket), as root, with the repository (or patch tree) mounted read-only at /src:
#
#   docker run --rm --network none --hostname vps-test -v "$PWD:/src:ro" --entrypoint bash \
#     postgres:17.11-bookworm /src/deploy/ovh/web/tests/test-teka-release.sh
#
# (any Debian-based image with bash + coreutils + findutils works; no Python is needed: the verifier is replaced by
# tests/fake-python3.sh, whose output contract is checked against the real verifier by test_teka_release.py).
# It installs fakes at /usr/local/bin/{docker,python3,sleep,sync} and writes /srv/tootiye/production INSIDE the container.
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
install -m 0755 "$SRC/deploy/ovh/web/tests/fake-sync.sh" /usr/local/bin/sync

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
  # GitHub-environment mode is the EXPLICIT default of these legacy scenarios; offline scenarios switch it (offline_setup)
  cat > "$R/teka-release-target.conf" <<EOF
TARGET_NAME=teka-edu-production
TARGET_HOSTNAME=vps-test
TARGET_ARCH=amd64
LEGACY_COMPOSE=$R/kit/compose.production.yaml
LEGACY_ENV=$R/production.env
RELEASE_REPOSITORY=example-owner/teka_edu
HEALTH_TIMEOUT_SECONDS=30
RELEASE_APPROVAL_MODE=github_environment
EOF
  chmod 0600 "$R/teka-release-target.conf"
  # legacy application running and healthy
  echo "amd64 linux node legacy tootiye-web" > "$F/img/${LEGACY_ID#sha256:}"
  echo "$LEGACY_ID" > "$F/tag/tootiye-web_81b759ff"
  echo "$LEGACY_ID" > "$F/ctr/image"; echo running > "$F/ctr/status"; echo healthy > "$F/ctr/health"
  echo "tootiye-prod web" > "$F/ctr/owner"; echo legacy > "$F/ctr/release"
}
set_mode() { # value | "" (remove): the root-owned approval authority
  sed -i '/^RELEASE_APPROVAL_MODE=/d' "$R/teka-release-target.conf"
  [ -z "$1" ] || echo "RELEASE_APPROVAL_MODE=$1" >> "$R/teka-release-target.conf"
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

# Concurrency helpers: start the tool in the background and hold it (fake-docker pause.on) at the first Docker call
# whose arguments start with PATTERN; the test then runs a second operation and finally releases the first.
bg_paused() { # pattern tool-args...
  rm -f "$F/paused" "$F/resume" "$F/pause.taken" /tmp/bg.rc /tmp/bg.out; printf '%s' "$1" > "$F/pause.on"; shift
  ( rc=0; "${BGT:-$T}" --root "$R" "$@" > /tmp/bg.out 2>&1 || rc=$?; echo "$rc" > /tmp/bg.rc ) &   # BGT: another tool (dbops)
  BG=$!
  local n=0
  while [ ! -e "$F/paused" ] && [ ! -e /tmp/bg.rc ] && [ "$n" -lt 400 ]; do /bin/sleep 0.05; n=$((n + 1)); done
  [ -e "$F/paused" ]
}
bg_resume() {
  touch "$F/resume"; wait "$BG" || true
  BG_RC=$(cat /tmp/bg.rc 2>/dev/null || echo none); BG_OUT=$(cat /tmp/bg.out 2>/dev/null || true)
  rm -f "$F/pause.on" "$F/resume" "$F/paused"
}
deploys_started() { grep -c 'deploy start' "$R/releases/audit.log" 2>/dev/null || true; }
# the rollback target must be exactly the image the last successful `up` replaced (fake-docker ups.log)
target_is_replaced() { local last; last=$(tail -n 1 "$F/ups.log"); [ "${last%% -> *}" = "$(kv "$R/releases/previous" IMAGE)" ]; }
current_is_running() { [ "$(kv "$R/releases/current" IMAGE)" = "$(cat "$F/ctr/image")" ]; }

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
ok "status shows the configured approval mode" has "approval mode: github_environment"
ok "status created no state directory" [ ! -e "$R/releases" ]
ok "status used inspect verbs only" bash -c "! grep -vE '^(container inspect|image inspect|context show$)' $F/calls.log"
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
ok "evidence is explicitly marked github_environment" [ "$(kv "$R/releases/approved/$SHA_A.env" APPROVAL_KIND)" = github_environment ]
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
ok "refusals released the lock" [ ! -e "$R/releases/.lock" ]
ok "no compose up during refusals so far" no_up
: > "$F/calls.log"; mkdir "$R/releases/.lock"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "held lock refused" [ "$RC" = 1 ]
ok "held lock refused before any pre-state read" bash -c "! grep -q '^container inspect' $F/calls.log"
rmdir "$R/releases/.lock"
ok "no compose up during refusals" no_up; ok "still the legacy container" ctr_is "$LEGACY_ID"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}" --dry-run
ok "deploy dry-run passes" [ "$RC" = 0 ]; ok "dry-run names the rollback target" has "rollback target: legacy $LEGACY_ID"
ok "dry-run: no compose up" no_up; ok "dry-run: no previous record" [ ! -e "$R/releases/previous" ]
end_scenario deploy-refusals

scenario "ambient overrides are ignored (TEKA_PROD_IMAGE, DOCKER_HOST, COMPOSE_FILE, TEKA_HEALTH_TIMEOUT, RELEASE_APPROVAL_MODE)"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
EVIL="sha256:$(h 0 64)"; echo "amd64 linux node $SHA_A teka-edu-web" > "$F/img/$(h 0 64)"
set +e
OUT=$(TEKA_PROD_IMAGE=$EVIL DOCKER_HOST=tcp://198.51.100.7:2375 DOCKER_CONTEXT=evil COMPOSE_FILE=/tmp/evil.yaml \
      COMPOSE_PROJECT_NAME=evil TEKA_HEALTH_TIMEOUT=1 RELEASE_APPROVAL_MODE=owner_offline_signed \
      "$T" --root "$R" deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}" 2>&1); RC=$?
set -e
ok "deploy with hostile environment ok" [ "$RC" = 0 ]
ok "the PINNED image runs, not the ambient one" ctr_is "$WEB_A"
ok "no ambient Docker/Compose variable reached docker" bash -c "! grep -qE '^(DOCKER_|COMPOSE_)' $F/env.log"
ok "ambient image never reached docker" bash -c "! grep -q $(h 0 64) $F/env.log"
ok "ambient approval mode ignored (root-owned config wins)" grep -q "deploy start .*approval_kind=github_environment" "$R/releases/audit.log"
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

# ---------------------------------------------------------------------------------------------- offline signed approval
# The fake verifier stands in for teka_release.py; the REAL signature / pin / expiry / binding checks are covered by
# tests/test_offline_approval.py with disposable fictional ed25519 keys. Here: the WEB tool's own gates, ordering,
# single use, concurrency and interruption behaviour.
OFFH=$(h 1 64); OFFH2=$(h 2 64)
offline_setup() { # signed mode + a FICTIONAL allowed_signers line (never a real key) and its pin
  set_mode owner_offline_signed
  printf 'teka-release-owner namespaces="teka-release-approval@v1" ssh-ed25519 %s fixture\n' \
    "AAAAC3NzaC1lZDI1NTE5AAAAIA$(h A 43)" > "$R/kit-teka/allowed_signers"
  chmod 0444 "$R/kit-teka/allowed_signers"
  echo "ALLOWED_SIGNERS_SHA256=$(sha256sum "$R/kit-teka/allowed_signers" | cut -d' ' -f1)" >> "$R/teka-release-target.conf"
}
obundle() { # sha web_id web_man mig_id mig_man : a drop zone with the 8 candidate files and the 2 offline files
  local sha=$1 d="$IN/$1" f
  mkdir -p "$d"
  echo "LOAD teka-edu-web:$sha $2 amd64 linux node $sha teka-edu-web" > "$d/teka-web-$sha.docker.tar"
  echo "LOAD teka-edu-production-migrator:$sha $4 amd64 linux node $sha teka-edu-production-migrator" > "$d/teka-migrator-$sha.docker.tar"
  for f in "release-manifest-$sha.json" SHA256SUMS "teka-web-$sha.sbom.spdx.json" "teka-web-$sha.provenance.json" \
           "teka-migrator-$sha.sbom.spdx.json" "teka-migrator-$sha.provenance.json" offline-approval.json \
           offline-approval.json.sig; do
    echo fixture > "$d/$f"
  done
  ooutputs "$@"
}
ooutputs() { # sha web_id web_man mig_id mig_man [approved] [rehearsal] [offline hash] [kind]
  cat > "$F/verifier.offline.outputs" <<OFFLINE
approval_expires_utc=2026-11-20T10:00:00Z
approval_id=$(h 0 32)
approval_kind=${9:-owner_offline_signed}
approved=${6:-true}
manifest_sha256=$(h 9 64)
migrator_archive_sha256=$(h 8 64)
migrator_config_digest=$4
migrator_manifest_digest=$5
offline_approval_sha256=${8:-$OFFH}
rehearsal=${7:-false}
release_scope=first-ovh-production
release_sha=$1
replaces_image=none
replaces_release=none
expected_final_tag=none
web_archive_sha256=$(h 8 64)
web_config_digest=$2
web_manifest_digest=$3
web_operation=load
OFFLINE
  rm -f "$F/verifier.exit" "$F/verifier.exit.load" "$F/verifier.exit.deploy"
}
osub() { # sha web_id web_man mig_id mig_man record-hash replaced-release replaced-image [scope] [final tag]: a subsequent-scope record
  ooutputs "$1" "$2" "$3" "$4" "$5" true false "$6"
  sed -i -e "s/^release_scope=.*/release_scope=${9:-subsequent-ovh-production}/" -e "s/^replaces_release=.*/replaces_release=$7/" \
    -e "s/^replaces_image=.*/replaces_image=$8/" -e "s/^expected_final_tag=.*/expected_final_tag=${10:-0031_v2_not_assessed}/" \
    "$F/verifier.offline.outputs"
}
oo_for() { cp "$F/verifier.offline.outputs" "$F/verifier.offline.outputs.$1"; } # pin the current outputs to record $1
oload() { rel load "$IN/$1" "$1" "--offline-approval-sha256=${2:-$OFFH}" ${3:-}; }
odeploy() { rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}" ${1:-}; }
C=/srv/tootiye/production/releases/consumed
loads() { grep -c '^load ' "$F/calls.log" 2>/dev/null || true; }

scenario "offline: refusals before any work (allowed_signers, pin, drop zone, arguments)"
reset; set_mode owner_offline_signed; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
oload "$SHA_A"; ok "no allowed_signers: refused" [ "$RC" = 1 ]; ok "signer message" has "allowed_signers"
set_mode ""; offline_setup; chmod 0666 "$R/kit-teka/allowed_signers"
oload "$SHA_A"; ok "world-writable allowed_signers refused" [ "$RC" = 1 ]
chmod 0444 "$R/kit-teka/allowed_signers"; cp "$R/teka-release-target.conf" /tmp/conf.good
sed -i '/^ALLOWED_SIGNERS_SHA256=/d' "$R/teka-release-target.conf"
oload "$SHA_A"; ok "missing allowed_signers pin refused" [ "$RC" = 1 ]
echo "ALLOWED_SIGNERS_SHA256=xyz" >> "$R/teka-release-target.conf"
oload "$SHA_A"; ok "malformed pin refused" [ "$RC" = 1 ]
cp /tmp/conf.good "$R/teka-release-target.conf"; chmod 0600 "$R/teka-release-target.conf"
rm "$IN/$SHA_A/offline-approval.json.sig"
oload "$SHA_A"; ok "missing signature refused" [ "$RC" = 1 ]
echo fixture > "$IN/$SHA_A/offline-approval.json.sig"; echo fixture > "$IN/$SHA_A/approval-record.json"
oload "$SHA_A"; ok "both approval kinds in the drop zone refused" [ "$RC" = 1 ]
rm "$IN/$SHA_A/approval-record.json"
rel load "$IN/$SHA_A" "$SHA_A" "--offline-approval-sha256=xyz"; ok "malformed offline hash refused" [ "$RC" = 1 ]
ok "verifier never ran" [ ! -s "$F/python.log" ]
ok "nothing loaded" no_load; ok "nothing consumed" [ ! -e "$C" ]
end_scenario offline-refusals

scenario "offline: load and deploy, verified before each, single use"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
oload "$SHA_A"
ok "offline load ok" [ "$RC" = 0 ]
ok "load consumed once" [ -f "$C/$OFFH.load/receipt" ]
ok "verified the root-only bundle copy" grep -q "verify-bundle $R/releases/bundles/$SHA_A " "$F/python.log"
ok "verified the root-only approval copy" grep -q -- "--offline-approval-dir $R/releases/approvals/$OFFH " "$F/python.log"
ok "pinned allowed_signers passed" grep -q -- "--allowed-signers $R/kit-teka/allowed_signers --allowed-signers-sha256 [0-9a-f]\{64\} " "$F/python.log"
ok "target host passed" grep -q -- "--target-name teka-edu-production --target-hostname vps-test " "$F/python.log"
ok "operation load verified" grep -q -- "--web-operation load" "$F/python.log"
ok "bundle copy holds exactly the 8 candidate files" bash -c "[ \$(ls $R/releases/bundles/$SHA_A | wc -l) = 8 ] && [ ! -e $R/releases/bundles/$SHA_A/offline-approval.json ]"
ok "approval copy holds exactly the 2 approval files" bash -c "[ \$(ls $R/releases/approvals/$OFFH | wc -l) = 2 ]"
ok "evidence: offline kind" [ "$(kv "$R/releases/approved/$SHA_A.env" APPROVAL_KIND)" = owner_offline_signed ]
ok "evidence: record hash" [ "$(kv "$R/releases/approved/$SHA_A.env" OFFLINE_APPROVAL_SHA256)" = "$OFFH" ]
ok "evidence: no GitHub approval claim" bash -c "! grep -q APPROVAL_RECORD_SHA256 $R/releases/approved/$SHA_A.env"
ok "load never started a container" no_up
odeploy
ok "offline deploy ok" [ "$RC" = 0 ]; ok "A runs" ctr_is "$WEB_A"
ok "deploy re-verified for the deploy operation" grep -q -- "--web-operation deploy" "$F/python.log"
ok "deploy consumed once" [ -f "$C/$OFFH.deploy/receipt" ]
ok "audit records both consumptions" bash -c "grep -q 'approval consumed action=load' $R/releases/audit.log && grep -q 'approval consumed action=deploy' $R/releases/audit.log"
end_scenario offline-ok

scenario "offline: dry runs verify but never consume"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
oload "$SHA_A" "$OFFH" --dry-run
ok "dry-run load ok" [ "$RC" = 0 ]; ok "dry-run load: no state" [ ! -e "$R/releases" ]; ok "dry-run load: nothing loaded" no_load
ok "dry-run load still verified" grep -q -- "--web-operation load" "$F/python.log"
oload "$SHA_A"; ok "real load after dry run ok" [ "$RC" = 0 ]
odeploy --dry-run
ok "dry-run deploy ok" [ "$RC" = 0 ]; ok "dry-run deploy: not consumed" [ ! -e "$C/$OFFH.deploy" ]
ok "dry-run deploy: no compose up" no_up; ok "dry-run deploy still verified" grep -q -- "--web-operation deploy" "$F/python.log"
odeploy; ok "real deploy after dry run ok" [ "$RC" = 0 ]
end_scenario offline-dry-run

scenario "offline: replay refused; rollback never resets it"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
oload "$SHA_A"; before=$(loads)
oload "$SHA_A"; ok "second load with the same approval refused" [ "$RC" = 1 ]; ok "replay message" has "already consumed"
ok "no second docker load" [ "$(loads)" = "$before" ]
odeploy; ok "deploy ok" [ "$RC" = 0 ]
rel rollback --confirm=rollback; ok "rollback ok" [ "$RC" = 0 ]; ok "legacy runs" ctr_is "$LEGACY_ID"
ok "rollback kept both markers" bash -c "[ -d $C/$OFFH.load ] && [ -d $C/$OFFH.deploy ]"
odeploy; ok "redeploy with the consumed approval refused" [ "$RC" = 1 ]; ok "deploy replay message" has "already consumed for deploy"
odeploy --dry-run; ok "dry run also refuses a consumed approval" [ "$RC" = 1 ]
ok "legacy still runs" ctr_is "$LEGACY_ID"
end_scenario offline-replay

scenario "offline: a genuinely fresh approval after rollback; history kept"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
oload "$SHA_A"; odeploy; rel rollback --confirm=rollback
echo fresh > "$IN/$SHA_A/offline-approval.json"; echo fresh > "$IN/$SHA_A/offline-approval.json.sig"
ooutputs "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN" true false "$OFFH2"
oload "$SHA_A" "$OFFH2"; ok "load with a fresh approval ok" [ "$RC" = 0 ]
odeploy; ok "deploy with the fresh approval ok" [ "$RC" = 0 ]; ok "A runs again" ctr_is "$WEB_A"
ok "four single-use markers kept" [ "$(ls "$C" | wc -l)" = 4 ]
ok "both approvals kept" bash -c "[ -d $R/releases/approvals/$OFFH ] && [ -d $R/releases/approvals/$OFFH2 ]"
ok "fresh approval copied, not overwritten" [ "$(cat "$R/releases/approvals/$OFFH/offline-approval.json")" = fixture ]
end_scenario offline-fresh

scenario "offline: first-release scope only"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; oload "$SHA_A"; odeploy
obundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"
ooutputs "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" true false "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "offline load refused once a Teka release is current" [ "$RC" = 1 ]
ok "scope message" has "FIRST OVHcloud release only"; ok "not consumed" [ ! -e "$C/$OFFH2.load" ]
end_scenario offline-scope

# ---------------------------------------------------------------------------------------------- R45 subsequent scope
# Phase 08.2: a later release by the signed route. The record names the exact release (and web image) it replaces; the
# tool admits it only while that release is the recorded current one, at load AND at deploy, under the lock.
OFFH3=$(h 3 64)
odeployb() { rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}" ${1:-}; }
cur_is() { [ "$(kv "$R/releases/current" RELEASE)" = "$1" ] && [ "$(kv "$R/releases/current" IMAGE)" = "$2" ]; }

scenario "R45: first release, then a signed subsequent release, then rollback to the first"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; oo_for "$OFFH"; oload "$SHA_A"; odeploy
ok "first release A deployed (first scope)" [ "$RC" = 0 ]; ok "current = A" cur_is "$SHA_A" "$WEB_A"
obundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$WEB_A"; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2" --dry-run; ok "subsequent dry-run load ok" [ "$RC" = 0 ]; ok "dry run consumed nothing" [ ! -e "$C/$OFFH2.load" ]
oload "$SHA_B" "$OFFH2"; ok "subsequent load of B ok while A is current" [ "$RC" = 0 ]
ok "evidence: scope" [ "$(kv "$R/releases/approved/$SHA_B.env" RELEASE_SCOPE)" = subsequent-ovh-production ]
ok "evidence: replaces A" [ "$(kv "$R/releases/approved/$SHA_B.env" REPLACES_RELEASE)" = "$SHA_A" ]
ok "evidence: replaces A's image" [ "$(kv "$R/releases/approved/$SHA_B.env" REPLACES_IMAGE)" = "$WEB_A" ]
ok "evidence of A untouched" [ "$(kv "$R/releases/approved/$SHA_A.env" RELEASE_SCOPE)" = first-ovh-production ]
ok "audit names the scope" grep -q "release_scope=subsequent-ovh-production replaces=$SHA_A" "$R/releases/audit.log"
ok "evidence: signed final migration tag" [ "$(kv "$R/releases/approved/$SHA_B.env" EXPECTED_FINAL_TAG)" = 0031_v2_not_assessed ]
ok "evidence of A: no final tag signed (none)" [ "$(kv "$R/releases/approved/$SHA_A.env" EXPECTED_FINAL_TAG)" = none ]
cp "$F/verifier.offline.outputs.$OFFH2" /tmp/oo.keep; sed -i 's/^expected_final_tag=.*/expected_final_tag=0030_v2_player/' "$F/verifier.offline.outputs.$OFFH2"
odeployb; ok "deploy-time final tag differing from the loaded evidence refused" [ "$RC" = 1 ]; ok "tag differs message" has "differs from the one recorded at load"
ok "tag refusal: deploy not consumed" [ ! -e "$C/$OFFH2.deploy" ]; cp /tmp/oo.keep "$F/verifier.offline.outputs.$OFFH2"
odeployb --dry-run; ok "subsequent dry-run deploy ok" [ "$RC" = 0 ]; ok "dry run: no deploy marker" [ ! -e "$C/$OFFH2.deploy" ]
odeployb; ok "subsequent deploy of B ok" [ "$RC" = 0 ]; ok "B runs" ctr_is "$WEB_B"; ok "current = B" cur_is "$SHA_B" "$WEB_B"
ok "deploy re-verified the deploy operation" grep -q -- "--offline-approval-sha256 $OFFH2 .*--web-operation deploy" "$F/python.log"
ok "rollback target = teka A" bash -c "[ \"\$(grep ^MODE= $R/releases/previous)\" = MODE=teka ] && grep -qx 'IMAGE=$WEB_A' $R/releases/previous"
ok "both markers of Y consumed" bash -c "[ -f $C/$OFFH2.load/receipt ] && [ -f $C/$OFFH2.deploy/receipt ]"
rel rollback --confirm=rollback; ok "rollback to A ok (not gated by the scope)" [ "$RC" = 0 ]
ok "A runs again" ctr_is "$WEB_A"; ok "current = A again" cur_is "$SHA_A" "$WEB_A"
odeployb; ok "replayed subsequent deploy refused after rollback" [ "$RC" = 1 ]; ok "replay message" has "already consumed for deploy"
oload "$SHA_B" "$OFFH2"; ok "replayed subsequent load refused" [ "$RC" = 1 ]; ok "load replay message" has "already consumed"
rel rollback --confirm=rollback; ok "second rollback refused: one level only (legacy target no longer recorded)" [ "$RC" = 1 ]
ok "A still runs" ctr_is "$WEB_A"
# a genuinely fresh record for the SAME commit B, again replacing A: an already loaded commit is accepted again
echo fresh > "$IN/$SHA_B/offline-approval.json"; echo fresh > "$IN/$SHA_B/offline-approval.json.sig"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH3" "$SHA_A" "$WEB_A"; oo_for "$OFFH3"
oload "$SHA_B" "$OFFH3"; ok "fresh subsequent record reloads the already loaded commit" [ "$RC" = 0 ]
ok "evidence now names the fresh record" [ "$(kv "$R/releases/approved/$SHA_B.env" OFFLINE_APPROVAL_SHA256)" = "$OFFH3" ]
odeployb; ok "deploy under the fresh record ok" [ "$RC" = 0 ]; ok "B runs" ctr_is "$WEB_B"
ok "six single-use markers kept" [ "$(ls "$C" | wc -l)" = 6 ]
end_scenario r45-upgrade-path

scenario "R45: subsequent-scope refusals change nothing"
reset; offline_setup
obundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$WEB_A"; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "subsequent record with no current release refused" [ "$RC" = 1 ]
ok "no-current message" has "needs a recorded current Teka release"; ok "nothing loaded" no_load; ok "not consumed" [ ! -e "$C/$OFFH2.load" ]
ok "refusal audited" grep -q "load refused release=$SHA_B offline_approval_sha256=$OFFH2: release scope" "$R/releases/audit.log"
ok "scope refusal: message names rejected/" has "bundle and approval moved to rejected/"
ok "scope refusal: bundle copy moved to rejected/" bash -c "ls $R/releases/rejected | grep -qx '$SHA_B\.[0-9TZ.]*' && [ ! -e $R/releases/bundles/$SHA_B ]"
ok "scope refusal: approval copy moved to rejected/" bash -c "ls $R/releases/rejected | grep -qx 'approval-$OFFH2\.[0-9TZ.]*' && [ ! -e $R/releases/approvals/$OFFH2 ]"
nrej=$(ls "$R/releases/rejected" | wc -l)
oload "$SHA_B" "$OFFH2" --dry-run; ok "dry run agrees" [ "$RC" = 1 ]
ok "dry run moved nothing" [ "$(ls "$R/releases/rejected" | wc -l)" = "$nrej" ]
obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; oo_for "$OFFH"; oload "$SHA_A"; odeploy; ok "A deployed" [ "$RC" = 0 ]
: > "$F/calls.log"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_C" "$WEB_A"; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "record replacing another release refused" [ "$RC" = 1 ]; ok "stale message" has "stale or replayed"
ok "stale refusal: copies moved to rejected/ again" bash -c "[ ! -e $R/releases/bundles/$SHA_B ] && [ ! -e $R/releases/approvals/$OFFH2 ] && [ \$(ls $R/releases/rejected | grep -c 'approval-$OFFH2') -ge 2 ]"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$LEGACY_ID"; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "record replacing another image refused" [ "$RC" = 1 ]; ok "image message" has "replaces image"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" none none; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "subsequent scope without replaces refused" [ "$RC" = 1 ]; ok "invalid message" has "replaced release or image invalid"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$WEB_A" first-ovh-production; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "first scope naming a replaced release refused" [ "$RC" = 1 ]; ok "ambiguous message" has "ambiguous scope"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$WEB_A" any-release; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "unknown scope refused" [ "$RC" = 1 ]; ok "unknown message" has "unknown release scope"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$WEB_A"; sed -i '/^release_scope=/d' "$F/verifier.offline.outputs"; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "output without a scope refused" [ "$RC" = 1 ]; ok "missing-scope message" has "lacks the release scope"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$WEB_A" subsequent-ovh-production none; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "subsequent record without a signed final tag refused" [ "$RC" = 1 ]; ok "final-tag message" has "expected final migration tag"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$WEB_A" subsequent-ovh-production '0031_x;rm'; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "malformed final tag refused" [ "$RC" = 1 ]
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$WEB_A"; sed -i '/^expected_final_tag=/d' "$F/verifier.offline.outputs"; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "output without a final tag refused" [ "$RC" = 1 ]; ok "missing-tag message" has "lacks expected_final_tag"
ok "no refusal loaded an image" no_load; ok "no refusal consumed" [ ! -e "$C/$OFFH2.load" ]; ok "A still runs" ctr_is "$WEB_A"
end_scenario r45-refusals

scenario "R45: the scope is judged again at deploy (current changed after load)"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; oo_for "$OFFH"; oload "$SHA_A"; odeploy
obundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$WEB_A"; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "B loaded under Y while A is current" [ "$RC" = 0 ]
rel rollback --confirm=rollback; ok "rollback to legacy" [ "$RC" = 0 ]; ok "no current" [ ! -e "$R/releases/current" ]
: > "$F/calls.log"
odeployb; ok "deploy of B under Y refused: A is no longer current" [ "$RC" = 1 ]; ok "deploy scope message" has "needs a recorded current"
ok "deploy marker not consumed" [ ! -e "$C/$OFFH2.deploy" ]; ok "no compose up" no_up; ok "legacy still runs" ctr_is "$LEGACY_ID"
end_scenario r45-deploy-recheck

scenario "R45: record expires between load and deploy; a fresh record for the same commit (RELEASE-MODE-PROPOSAL §4a)"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; oo_for "$OFFH"; oload "$SHA_A"; odeploy
obundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH2" "$SHA_A" "$WEB_A"; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "B loaded under Y" [ "$RC" = 0 ]
echo 2 > "$F/verifier.exit.deploy"   # the real verifier refuses an expired record (test_offline_approval.py)
odeployb; ok "deploy under the expired record refused" [ "$RC" = 1 ]; ok "not consumed for deploy" [ ! -e "$C/$OFFH2.deploy" ]
ok "A still runs" ctr_is "$WEB_A"; ok "current still A" cur_is "$SHA_A" "$WEB_A"
echo fresh > "$IN/$SHA_B/offline-approval.json"; echo fresh > "$IN/$SHA_B/offline-approval.json.sig"
osub "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" "$OFFH3" "$SHA_A" "$WEB_A"; oo_for "$OFFH3"
oload "$SHA_B" "$OFFH3" --dry-run; ok "dry-run reload of the loaded commit under Z ok" [ "$RC" = 0 ]
oload "$SHA_B" "$OFFH3"; ok "reload of the already loaded commit under Z ok" [ "$RC" = 0 ]
odeployb; ok "deploy under Z ok" [ "$RC" = 0 ]; ok "B runs" ctr_is "$WEB_B"
odeployb; ok "a second deploy of B refused (Z consumed, B already running)" [ "$RC" = 1 ]
end_scenario r45-expiry-recovery

scenario "offline: verifier refusals (signature, expiry, target, rehearsal...) change nothing"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
echo 2 > "$F/verifier.exit.load"; oload "$SHA_A"
ok "refused at load" [ "$RC" = 1 ]; ok "nothing loaded" no_load; ok "not consumed" [ ! -e "$C/$OFFH.load" ]
ok "refused approval copy moved aside" bash -c "ls $R/releases/rejected | grep -q approval-$OFFH"
rm -f "$F/verifier.exit.load"; oload "$SHA_A"; ok "retry after a refused verification ok" [ "$RC" = 0 ]
echo 2 > "$F/verifier.exit.deploy"; odeploy   # e.g. expired between load and deploy, or allowed_signers replaced
ok "refused at deploy" [ "$RC" = 1 ]; ok "deploy-time message" has "verification failed at deploy"
ok "no compose up" no_up; ok "legacy still runs" ctr_is "$LEGACY_ID"
ok "deploy not consumed" [ ! -e "$C/$OFFH.deploy" ]; ok "no previous record" [ ! -e "$R/releases/previous" ]
ooutputs "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN" true false "$(h 0 64)"
odeploy; ok "verifier naming another record refused" [ "$RC" = 1 ]
ooutputs "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN" true false "$OFFH" github_environment
odeploy; ok "another approval kind refused" [ "$RC" = 1 ]
ooutputs "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN" true true
odeploy; ok "rehearsal refused at deploy" [ "$RC" = 1 ]
ooutputs "$SHA_A" "$WEB_B" "$WEB_B_MAN" "$MIG_A" "$MIG_A_MAN"
odeploy; ok "approval naming another web image refused" [ "$RC" = 1 ]
ok "still nothing deployed or consumed" bash -c "[ ! -e $C/$OFFH.deploy ] && [ \"\$(cat $F/ctr/image)\" = $LEGACY_ID ]"
ooutputs "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
rm -rf "$C/$OFFH.load"; odeploy
ok "deploy without this approval's load refused" [ "$RC" = 1 ]; ok "load-binding message" has "was not loaded under offline approval"
end_scenario offline-refusals-verifier

scenario "offline: concurrent deliveries consume at most once"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
for i in 1 2; do
  ( rc=0; "$T" --root "$R" load "$IN/$SHA_A" "$SHA_A" "--offline-approval-sha256=$OFFH" > "/tmp/cl$i" 2>&1 || rc=$?; echo "$rc" > "/tmp/cl$i.rc" ) &
done
wait
ok "exactly one concurrent load succeeded" [ "$(cat /tmp/cl1.rc /tmp/cl2.rc | grep -cx 0)" = 1 ]
ok "the other was refused, not failed" [ "$(cat /tmp/cl1.rc /tmp/cl2.rc | grep -cx 1)" = 1 ]
ok "images loaded by one delivery only" [ "$(loads)" = 2 ]
for i in 1 2; do
  ( rc=0; "$T" --root "$R" deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}" > "/tmp/cd$i" 2>&1 || rc=$?; echo "$rc" > "/tmp/cd$i.rc" ) &
done
wait
ok "exactly one concurrent deploy succeeded" [ "$(cat /tmp/cd1.rc /tmp/cd2.rc | grep -cx 0)" = 1 ]
ok "one deploy recorded" [ "$(grep -c 'deploy ok' "$R/releases/audit.log")" = 1 ]; ok "A runs" ctr_is "$WEB_A"
ok "lock released" [ ! -e "$R/releases/.lock" ]
end_scenario offline-concurrency

scenario "offline: interrupted delivery never re-opens the approval"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
touch "$F/load-fail"; oload "$SHA_A"
ok "load failing after consumption refused" [ "$RC" = 1 ]; ok "approval consumed before the mutation" [ -d "$C/$OFFH.load" ]
ok "no evidence after the partial load" [ ! -e "$R/releases/approved/$SHA_A.env" ]
rm -f "$F/load-fail"; oload "$SHA_A"; ok "retry with the same approval refused" [ "$RC" = 1 ]
echo fresh > "$IN/$SHA_A/offline-approval.json"
ooutputs "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN" true false "$OFFH2"
oload "$SHA_A" "$OFFH2"; ok "fresh approval loads (identity re-checked)" [ "$RC" = 0 ]
mkdir "$R/releases/.lock"   # a run killed while holding the lock
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
ok "stale lock refuses (fail-closed)" [ "$RC" = 1 ]; ok "lock message" has "interrupted"
ok "stale lock: not consumed" [ ! -e "$C/$OFFH2.deploy" ]; ok "stale lock: no compose up" no_up
rel status; ok "status reports the held lock" has "WARNING: $R/releases/.lock is held"
rmdir "$R/releases/.lock"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "deploy after the owner cleared the stale lock" [ "$RC" = 0 ]
end_scenario offline-interrupted

# ================================================================================ P3 shell QA: approval authority
scenario "QA mode: RELEASE_APPROVAL_MODE is required, exact and single for load/deploy"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; set_mode ""
load_ok "$SHA_A"; ok "missing mode: load refused" [ "$RC" = 1 ]; ok "missing mode message" has "RELEASE_APPROVAL_MODE"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "missing mode: deploy refused" [ "$RC" = 1 ]
rel status; ok "status still works without a mode" [ "$RC" = 0 ]; ok "status says unset" has "approval mode: unset"
set_mode auto; load_ok "$SHA_A"; ok "unknown mode refused (no auto/fallback)" [ "$RC" = 1 ]
set_mode github_environment; echo "RELEASE_APPROVAL_MODE=owner_offline_signed" >> "$R/teka-release-target.conf"
load_ok "$SHA_A"; ok "two modes configured refused" [ "$RC" = 1 ]
set_mode github_environment; echo "RELEASE_APPROVAL_MODE=owner offline" >> "$R/teka-release-target.conf"
load_ok "$SHA_A"; ok "a second, malformed mode line refused (no first-valid-wins)" [ "$RC" = 1 ]
ok "verifier never ran" [ ! -s "$F/python.log" ]; ok "no state written" [ ! -e "$R/releases" ]; ok "nothing loaded" no_load
end_scenario qa-mode-required

scenario "QA mode: signed mode refuses the GitHub JSON record; GitHub mode refuses the offline kind (no fall-through)"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
outputs "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
rel load "$IN/$SHA_A" "$SHA_A" "--approval-record-sha256=$APPROVAL"
ok "signed mode: GitHub approval record refused" [ "$RC" = 1 ]; ok "no-downgrade message" has "never accepted (no downgrade)"
rel load "$IN/$SHA_A" "$SHA_A" "--approval-record-sha256=$APPROVAL" --dry-run
ok "signed mode: GitHub record refused in dry run too" [ "$RC" = 1 ]
set_mode github_environment
oload "$SHA_A"; ok "GitHub mode: offline approval refused" [ "$RC" = 1 ]; ok "authority message" has "not the configured authority"
ok "verifier never ran" [ ! -s "$F/python.log" ]; ok "nothing consumed" [ ! -e "$C" ]; ok "nothing loaded" no_load
end_scenario qa-mode-exclusive

scenario "QA mode: cached evidence must carry the configured kind (mode switched after load)"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"; ok "GitHub-mode load ok" [ "$RC" = 0 ]
offline_setup
odeploy; ok "signed mode: GitHub-loaded evidence refused at deploy" [ "$RC" = 1 ]; ok "kind message" has "not marked owner_offline_signed"
odeploy --dry-run; ok "signed mode: refused in dry run too" [ "$RC" = 1 ]
ok "nothing deployed" no_up; ok "legacy runs" ctr_is "$LEGACY_ID"
sed -i '/^APPROVAL_KIND=/d' "$R/releases/approved/$SHA_A.env"
odeploy; ok "signed mode: pre-change (unmarked) evidence refused" [ "$RC" = 1 ]
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; oload "$SHA_A"; ok "signed load ok" [ "$RC" = 0 ]
set_mode github_environment
odeploy; ok "GitHub mode: offline evidence refused at deploy" [ "$RC" = 1 ]; ok "GitHub kind message" has "not github_environment"
ok "offline deploy marker not consumed" [ ! -e "$C/$OFFH.deploy" ]
set_mode owner_offline_signed; EV="$R/releases/approved/$SHA_A.env"; cp "$EV" /tmp/ev.good
sed -i '/^APPROVAL_KIND=/d' "$EV"
odeploy; ok "signed mode: evidence whose kind line was removed refused" [ "$RC" = 1 ]
cp /tmp/ev.good "$EV"; echo "APPROVAL_KIND=github_environment" >> "$EV"
odeploy; ok "signed mode: evidence with two kind lines refused" [ "$RC" = 1 ]
cp /tmp/ev.good "$EV"; echo "APPROVAL_RECORD_SHA256=$APPROVAL" >> "$EV"
odeploy; ok "signed mode: evidence also naming a GitHub record refused" [ "$RC" = 1 ]; ok "ambiguity message" has "ambiguous"
rm -f "$EV"; odeploy; ok "signed mode: missing evidence refused" [ "$RC" = 1 ]
ok "still nothing deployed or consumed" bash -c "[ ! -e $C/$OFFH.deploy ] && ! grep -q ' up ' $F/calls.log"
ok "refusals left no lock" [ ! -e "$R/releases/.lock" ]
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
sed -i '/^APPROVAL_KIND=/d' "$R/releases/approved/$SHA_A.env"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
ok "GitHub mode (explicit): pre-change unmarked GitHub evidence still deploys" [ "$RC" = 0 ]
end_scenario qa-evidence-kind

scenario "QA mode: verifier output of the other kind is refused (no fall-through)"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
echo "approval_kind=owner_offline_signed" >> "$F/verifier.outputs"
load_ok "$SHA_A"; ok "GitHub mode: output with an offline kind refused" [ "$RC" = 1 ]; ok "fall-through message" has "no fall-through"
ok "nothing loaded" no_load
for k in release_scope replaces_release replaces_image expected_final_tag; do
  reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
  echo "$k=none" >> "$F/verifier.outputs"
  load_ok "$SHA_A"; ok "GitHub mode: output with the offline scope key $k refused" [ "$RC" = 1 ]; ok "$k: fall-through message" has "offline-approval key $k"
  ok "$k: nothing loaded" no_load
done
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
echo "approval_record_sha256=$APPROVAL" >> "$F/verifier.offline.outputs"
oload "$SHA_A"; ok "signed mode: output also naming a GitHub record refused" [ "$RC" = 1 ]
ok "nothing loaded" no_load; ok "not consumed" [ ! -e "$C/$OFFH.load" ]
end_scenario qa-output-kind

scenario "QA signer: signed mode needs the protected, pinned signer at load AND deploy"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
cp "$R/kit-teka/allowed_signers" /tmp/signers.good
printf 'attacker namespaces="teka-release-approval@v1" ssh-ed25519 %s x\n' "AAAAC3NzaC1lZDI1NTE5AAAAIA$(h B 43)" >> "$R/kit-teka/allowed_signers"
oload "$SHA_A"; ok "allowed_signers bytes differing from the pin refused" [ "$RC" = 1 ]; ok "pin message" has "does not match ALLOWED_SIGNERS_SHA256"
ok "refused before the verifier" [ ! -s "$F/python.log" ]; ok "not consumed" [ ! -e "$C" ]
cp /tmp/signers.good "$R/kit-teka/allowed_signers"
oload "$SHA_A"; ok "pinned signer: load ok" [ "$RC" = 0 ]
printf '\n' >> "$R/kit-teka/allowed_signers"
odeploy; ok "signer changed after load: deploy refused" [ "$RC" = 1 ]
ok "deploy not consumed" [ ! -e "$C/$OFFH.deploy" ]; ok "no compose up" no_up
cp /tmp/signers.good "$R/kit-teka/allowed_signers"; chown 1000 "$R/kit-teka/allowed_signers"
odeploy; ok "signer not owned by the operator refused" [ "$RC" = 1 ]
chown 0 "$R/kit-teka/allowed_signers"; odeploy; ok "restored pinned signer: deploy ok" [ "$RC" = 0 ]
end_scenario qa-signer

# ================================================================================ P3 shell QA: lock before state
scenario "QA lock: two different signed approvals, other candidates (first-release gate, rollback target)"
reset; offline_setup
obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; oo_for "$OFFH"; oload "$SHA_A" "$OFFH"; ok "A loaded under X" [ "$RC" = 0 ]
obundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"
ooutputs "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" true false "$OFFH2"; oo_for "$OFFH2"
oload "$SHA_B" "$OFFH2"; ok "B loaded under Y (both first-release loads)" [ "$RC" = 0 ]
odeploy; ok "A deployed under X" [ "$RC" = 0 ]
rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"
ok "B under Y refused: not the first release any more" [ "$RC" = 1 ]; ok "scope message" has "FIRST OVHcloud release only"
rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}" --dry-run; ok "dry run agrees" [ "$RC" = 1 ]
ok "Y not consumed for deploy" [ ! -e "$C/$OFFH2.deploy" ]; ok "A runs" ctr_is "$WEB_A"
ok "rollback target = the application A replaced" target_is_replaced
ok "rollback target is legacy" [ "$(kv "$R/releases/previous" MODE)" = legacy ]
end_scenario qa-two-approvals-sequential

scenario "QA lock: signed deploy of B held between its reads and its change; signed deploy of A attempted meanwhile"
reset; offline_setup
obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; oo_for "$OFFH"; oload "$SHA_A" "$OFFH"
obundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"
ooutputs "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" true false "$OFFH2"; oo_for "$OFFH2"; oload "$SHA_B" "$OFFH2"
: > "$F/calls.log"
ok "deploy B paused after its legacy pre-state read" bg_paused "compose -p tootiye-prod --env-file $R/production.env" \
  deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"
odeploy; P1_RC=$RC
bg_resume
ok "exactly one first-release deploy started" [ "$(deploys_started)" = 1 ]
ok "exactly one deploy marker consumed" [ "$(ls "$C" | grep -c '\.deploy$')" = 1 ]
ok "exactly one of the two deploys succeeded" [ "$(printf '%s\n%s\n' "$P1_RC" "$BG_RC" | grep -cx 0)" = 1 ]
ok "rollback target = the image the deploy actually replaced" target_is_replaced
ok "recorded current = running container" current_is_running
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "retry of the losing approval refused afterwards" [ "$RC" = 1 ]
ok "lock released" [ ! -e "$R/releases/.lock" ]
end_scenario qa-two-approvals-interleaved

scenario "QA lock: GitHub-mode deploy held between its reads and its change; another approved deploy attempted"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
bundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"; load_ok "$SHA_B"
ok "deploy B paused after its legacy pre-state read" bg_paused "compose -p tootiye-prod --env-file $R/production.env" \
  deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
ok "concurrent deploy A refused by the held lock" [ "$RC" = 1 ]; ok "lock message" has "holds $R/releases/.lock"
bg_resume
ok "deploy B completed" [ "$BG_RC" = 0 ]
ok "only one deploy started" [ "$(deploys_started)" = 1 ]
ok "rollback target = the image B actually replaced" target_is_replaced
ok "recorded current = running container" current_is_running
end_scenario qa-github-interleaved

scenario "QA lock: rollback takes the lock before reading its target"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "A deployed" [ "$RC" = 0 ]
bundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"; load_ok "$SHA_B"
ok "rollback paused after reading its target" bg_paused "image inspect -f {{.Id}} $LEGACY_ID" rollback --confirm=rollback
rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"
ok "deploy refused while the rollback holds the lock" [ "$RC" = 1 ]
bg_resume
ok "rollback completed" [ "$BG_RC" = 0 ]
ok "rollback restored exactly the target it announced" bash -c "printf '%s' \"\$0\" | grep -qF 'only to legacy $LEGACY_ID' && [ \"\$(cat $F/ctr/image)\" = $LEGACY_ID ]" "$BG_OUT"
ok "no current record after rollback to legacy" [ ! -e "$R/releases/current" ]
end_scenario qa-rollback-lock

scenario "QA lock: a second approval's load cannot interleave with a deploy holding the lock"
reset; offline_setup
obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; oo_for "$OFFH"; oload "$SHA_A" "$OFFH"
obundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"
ooutputs "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN" true false "$OFFH2"; oo_for "$OFFH2"
ok "deploy A paused" bg_paused "compose -p tootiye-prod --env-file $R/production.env" deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
oload "$SHA_B" "$OFFH2"; ok "load of B under Y refused while deploy holds the lock" [ "$RC" = 1 ]
ok "Y not consumed for load" [ ! -e "$C/$OFFH2.load" ]
bg_resume; ok "deploy A completed" [ "$BG_RC" = 0 ]
oload "$SHA_B" "$OFFH2"; ok "Y load refused afterwards (first release done)" [ "$RC" = 1 ]; ok "scope message" has "FIRST OVHcloud release only"
ok "Y still unconsumed" [ ! -e "$C/$OFFH2.load" ]
end_scenario qa-load-interleave

scenario "QA lock: dry runs stay read-only and lock-free"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
bundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"; load_ok "$SHA_B"
mkdir "$R/releases/.lock"
rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}" --dry-run; ok "deploy dry run while locked: ok (advisory)" [ "$RC" = 0 ]
rel rollback --confirm=rollback --dry-run; ok "rollback dry run while locked: ok" [ "$RC" = 0 ]
rel rollback --confirm=rollback; ok "real rollback while locked: refused" [ "$RC" = 1 ]
ok "lock left untouched by dry runs and refusals" [ -d "$R/releases/.lock" ]
rmdir "$R/releases/.lock"; ok "A still runs" ctr_is "$WEB_A"
end_scenario qa-dry-run-lock-free

scenario "QA lock: application-only rollback does not depend on the approval mode"
reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; set_mode ""
rel rollback --confirm=rollback; ok "rollback with no mode configured ok" [ "$RC" = 0 ]; ok "legacy runs" ctr_is "$LEGACY_ID"
end_scenario qa-rollback-mode-free

# ================================================================================ P3 shell QA: irreversible markers
scenario "QA durability: consumed marker is fsynced (receipt, marker, parents) before the mutation"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
oload "$SHA_A"; ok "load ok" [ "$RC" = 0 ]
ok "receipt, marker dir, consumed/ and releases/ synced" grep -qxF "$C/$OFFH.load/receipt $C/$OFFH.load $C $R/releases" "$F/sync.log"
ok "no temporary receipt left" [ ! -e "$C/$OFFH.load/receipt.tmp" ]
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
touch "$F/sync-fail"; oload "$SHA_A"
ok "fsync failure refuses before docker load" [ "$RC" = 1 ]; ok "nothing loaded" no_load
ok "marker kept (fail-closed)" [ -d "$C/$OFFH.load" ]; rm -f "$F/sync-fail"
oload "$SHA_A"; ok "same approval refused afterwards" [ "$RC" = 1 ]
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
mkdir -p -m 0700 "$R/releases/consumed/$OFFH.load"   # crash between marker creation and receipt write
oload "$SHA_A"; ok "receipt-less marker still blocks replay" [ "$RC" = 1 ]; ok "nothing loaded" no_load
end_scenario qa-durability

# ================================================================================ Phase 05-C: V2 opt-in overlay
V2M=$R/media/v2-release
v2_install() { # the reviewed overlay, a valid media store and the three reviewed conf keys
  install -m 0644 "$SRC/deploy/ovh/compose.v2-release.yaml" "$R/kit-teka/compose.v2-release.yaml"
  install -d -m 0750 "$R/media" "$V2M"
  V2D=$(printf 'fixture-manifest' | sha256sum | cut -d' ' -f1)
  install -d -m 0750 "$V2M/$V2D"; printf 'fixture-manifest' > "$V2M/$V2D/manifest.json"; chmod 0440 "$V2M/$V2D/manifest.json"
  { echo "V2_MEDIA_ROOT=$V2M"; echo "V2_OVERLAY_SHA256=$(sha256sum "$R/kit-teka/compose.v2-release.yaml" | cut -d' ' -f1)"; } >> "$R/teka-release-target.conf"
}
v2_setup() { # a deployed, healthy Teka release A (previous = legacy), V2 configured but NOT enabled
  reset; bundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"; load_ok "$SHA_A"
  rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"
  v2_install
}
v2en() { rel v2-enable "$WEB_A" "$SHA_A" "--confirm=v2-${WEB_A:7:12}" "$@"; }
overlay_ups() { local n; n=$(grep -c 'up -d' "$F/overlay-calls.log" 2>/dev/null || true); echo "${n:-0}"; }
v2_closed_records() { find "$R/releases" -maxdepth 1 -name 'v2.closed-*' | wc -l | tr -d ' '; }
no_v2_container() { [ ! -e "$F/ctr/v2mount" ] && [ ! -s "$F/ctr/v2env" ]; }
v2_mount_ro() { [ "$(cat "$F/ctr/v2mount")" = "$V2M rw=false" ]; }

scenario "V2 default: disabled for fresh installs and existing releases; configuration is validated"
v2_setup
ok "release A deployed" [ "$RC" = 0 ]
rel status; ok "status reports V2 disabled" has "v2: disabled (no opt-in record)"; ok "no V2 warning" hasnt "WARNING: the running container carries V2"
ok "no overlay file was ever passed to Compose by deploy" [ ! -e "$F/overlay-calls.log" ]
ok "deploy left no V2 record" [ ! -e "$R/releases/v2.env" ]
reset; rel status; ok "fresh install (no V2 keys) reports disabled" has "v2: disabled"
rel v2-enable "$WEB_A" "$SHA_A" "--confirm=v2-${WEB_A:7:12}"; ok "v2-enable refused when V2 is not configured" [ "$RC" = 1 ]; ok "not configured message" has "V2 is not configured"
for bad in "V2_MEDIA_ROOT=/srv/x" "V2_OVERLAY_SHA256=$(h a 64)" "V2_MEDIA_ROOT=relative/path
V2_OVERLAY_SHA256=$(h a 64)" "V2_MEDIA_ROOT=/srv/../etc
V2_OVERLAY_SHA256=$(h a 64)" "V2_MEDIA_ROOT=/srv/x
V2_OVERLAY_SHA256=NOTHEX" "V2_MEDIA_ROOT=/srv/x
V2_OVERLAY_SHA256=$(h a 64)
V2_COMMON_MANIFEST_SHA256=zz"; do
  reset; printf '%s\n' "$bad" >> "$R/teka-release-target.conf"
  rel status; ok "invalid V2 configuration refused (never defaulted): $(printf '%s' "$bad" | head -n1)" [ "$RC" = 1 ]
done
end_scenario v2-default

scenario "V2 enable: refusals change nothing"
v2_setup
rel v2-enable "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "wrong confirmation form refused" [ "$RC" = 1 ]
rel v2-enable "$WEB_A" "$SHA_B" "--confirm=v2-${WEB_A:7:12}"; ok "another release sha refused" [ "$RC" = 1 ]; ok "not the current release" has "not the recorded current release"
rel v2-enable "$WEB_B" "$SHA_A" "--confirm=v2-${WEB_B:7:12}"; ok "another image refused" [ "$RC" = 1 ]
echo "x" >> "$R/kit-teka/compose.v2-release.yaml"; v2en; ok "overlay differing from its pin refused" [ "$RC" = 1 ]; ok "pin message" has "V2_OVERLAY_SHA256"
install -m 0644 "$SRC/deploy/ovh/compose.v2-release.yaml" "$R/kit-teka/compose.v2-release.yaml"
chmod 0666 "$R/kit-teka/compose.v2-release.yaml"; v2en; ok "writable overlay refused" [ "$RC" = 1 ]; chmod 0644 "$R/kit-teka/compose.v2-release.yaml"
ln -s /etc/passwd "$V2M/$V2D/leak"; v2en; ok "symlink inside the media store refused" [ "$RC" = 1 ]; ok "symlink message" has "symlink or special file"; rm "$V2M/$V2D/leak"
printf 'x' > "$V2M/stray.txt"; v2en; ok "entry not named by a digest refused" [ "$RC" = 1 ]; rm "$V2M/stray.txt"
printf 'tampered' > "$V2M/$V2D/manifest.json"; chmod 0440 "$V2M/$V2D/manifest.json"; v2en
ok "manifest not hashing to its directory refused" [ "$RC" = 1 ]; ok "hash message" has "does not hash to its directory name"
printf 'fixture-manifest' > "$V2M/$V2D/manifest.json"; chmod 0440 "$V2M/$V2D/manifest.json"
chmod 0666 "$V2M/$V2D/manifest.json"; v2en; ok "world-writable media file refused" [ "$RC" = 1 ]; chmod 0440 "$V2M/$V2D/manifest.json"
chmod 0777 "$V2M"; v2en; ok "writable media root refused" [ "$RC" = 1 ]; chmod 0750 "$V2M"
mkdir "$R/releases/.lock"; v2en; ok "lock held: refused (concurrency protection)" [ "$RC" = 1 ]; ok "lock message" has ".lock"; rmdir "$R/releases/.lock"
ok "no refusal recreated the container with an overlay" [ "$(overlay_ups)" = 0 ]
ok "no record written" [ ! -e "$R/releases/v2.env" ] ; ok "no leftover temp record" [ ! -e "$R/releases/v2.env.next" ]
ok "application unchanged" ctr_is "$WEB_A"
v2en --dry-run; ok "dry run passes" [ "$RC" = 0 ]; ok "dry run says so" has "DRY RUN"
ok "dry run changed nothing" [ ! -e "$R/releases/v2.env" ] ; ok "dry run recreated nothing" [ "$(overlay_ups)" = 0 ]
rm -rf "$V2M/$V2D"; v2en; ok "empty media root refused" [ "$RC" = 1 ]
end_scenario v2-enable-refusals

scenario "V2 enable: recorded, read-only, idempotent; status sees it"
v2_setup; v2en
ok "enable ok" [ "$RC" = 0 ]; ok "enable message" has "V2 overlay enabled"
ok "one overlay recreate" [ "$(overlay_ups)" = 1 ]
ok "record exists" [ -f "$R/releases/v2.env" ]
ok "record bound to image and release" bash -c "grep -qx 'V2_OPTIN_IMAGE_ID=$WEB_A' $R/releases/v2.env && grep -qx 'V2_OPTIN_RELEASE=$SHA_A' $R/releases/v2.env"
ok "record carries the exact app flags" bash -c "grep -qx 'TEKA_V2_RELEASE_OPT_IN=canonical_pilot' $R/releases/v2.env && grep -qx 'TEKA_V2_RELEASE_CONFIRM_OPT_IN=invited_households_only' $R/releases/v2.env"
ok "no common manifest flag when none is configured" bash -c "! grep -q COMMON $R/releases/v2.env"
ok "record is root-only" [ "$(stat -c %a "$R/releases/v2.env")" = 600 ]
ok "media mounted read-only at the store" v2_mount_ro
ok "same image still running" ctr_is "$WEB_A"; ok "current record unchanged" current_is_running
ok "audit start and ok" bash -c "grep -q 'v2 enable start' $R/releases/audit.log && grep -q 'v2 enable ok' $R/releases/audit.log"
ok "TEKA_V2_FOUNDATION never set" bash -c "! grep -q TEKA_V2_FOUNDATION $F/ctr/v2env"
rel status; ok "status shows the opt-in" has "v2: opt-in image=$WEB_A"; ok "no drift warning" hasnt "WARNING: V2"
v2en; ok "second enable is idempotent" [ "$RC" = 0 ]; ok "already enabled" has "already enabled"; ok "no second recreate" [ "$(overlay_ups)" = 1 ]
echo "TEKA_V2_FOUNDATION=fixture" >> "$F/ctr/v2env"; v2en   # a V2 variable the record does not explain
ok "drifted container (extra V2 variable) is not accepted as enabled" [ "$RC" = 1 ]; ok "points to v2-disable" has "v2-disable"
rel status; ok "status warns about the drift" has "WARNING: V2 opt-in recorded but the running container is 'other'"
end_scenario v2-enable

scenario "V2 enable: configured common manifest"
v2_setup; echo "V2_COMMON_MANIFEST_SHA256=$(h 0 64)" >> "$R/teka-release-target.conf"
v2en; ok "common manifest absent from the store refused" [ "$RC" = 1 ]
mkdir -m 0750 "$V2M/$(h 0 64)"; printf 'x' > "$V2M/$(h 0 64)/manifest.json"; v2en
ok "common directory must also hash to its name" [ "$RC" = 1 ]
rm -rf "$V2M/$(h 0 64)"
C=$(printf 'common' | sha256sum | cut -d' ' -f1)
sed -i "s/^V2_COMMON_MANIFEST_SHA256=.*/V2_COMMON_MANIFEST_SHA256=$C/" "$R/teka-release-target.conf"
mkdir -m 0750 "$V2M/$C"; printf 'common' > "$V2M/$C/manifest.json"; chmod 0440 "$V2M/$C/manifest.json"
v2en; ok "approved common manifest accepted" [ "$RC" = 0 ]
ok "record names the common digest" grep -qx "TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256_OPT_IN=$C" "$R/releases/v2.env"
end_scenario v2-common

scenario "V2 enable failure: base application restored and verified, nothing recorded"
v2_setup; touch "$F/v2-up-fail"; v2en
ok "failed overlay start exits 3" [ "$RC" = 3 ]; ok "base restored message" has "base application restored and verified"
ok "A runs without V2" ctr_is "$WEB_A"; ok "no V2 mount or flags" no_v2_container
ok "no record" [ ! -e "$R/releases/v2.env" ]; ok "no temp record" [ ! -e "$R/releases/v2.env.next" ]
ok "lock released" [ ! -d "$R/releases/.lock" ]
rm -f "$F/v2-up-fail"; touch "$F/v2-rw"; v2en
ok "a writable media mount is refused after start (exit 3)" [ "$RC" = 3 ]; ok "closed again" no_v2_container; ok "no record" [ ! -e "$R/releases/v2.env" ]
rm -f "$F/v2-rw"; echo "READY=503" > "$F/behave/${WEB_A#sha256:}"
v2en; ok "not ready: enable refused before any change" [ "$RC" = 1 ]
end_scenario v2-enable-failure

scenario "V2 close: deploy never inherits the opt-in (success and failure)"
v2_setup; v2en; ok "enabled" [ "$RC" = 0 ]
bundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"; load_ok "$SHA_B"; ok "B loaded" [ "$RC" = 0 ]
rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"
ok "B deployed" [ "$RC" = 0 ]; ok "B runs" ctr_is "$WEB_B"
ok "B started without V2" no_v2_container; ok "opt-in archived, not deleted" [ "$(v2_closed_records)" = 1 ]; ok "no active record" [ ! -e "$R/releases/v2.env" ]
ok "deploy used the base file only (still one overlay recreate)" [ "$(overlay_ups)" = 1 ]
ok "close audited" grep -q 'v2 closed reason=deploy' "$R/releases/audit.log"
rel v2-enable "$WEB_A" "$SHA_A" "--confirm=v2-${WEB_A:7:12}"; ok "enabling the superseded release refused" [ "$RC" = 1 ]
rel status; ok "status: disabled again" has "v2: disabled"
# failed deploy while open
v2_setup; v2en; ok "enabled" [ "$RC" = 0 ]
bundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"; load_ok "$SHA_B"
echo "UP=fail" > "$F/behave/${WEB_B#sha256:}"
rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"
ok "failed deploy exits 3" [ "$RC" = 3 ]; ok "A restored" ctr_is "$WEB_A"
ok "restore is base-only: V2 closed" no_v2_container; ok "opt-in archived" [ "$(v2_closed_records)" = 1 ] ; ok "no active record" [ ! -e "$R/releases/v2.env" ]
end_scenario v2-deploy-closes

scenario "V2 close: rollback (manual) closes V2, repeated rollback refused"
v2_setup; v2en; ok "enabled" [ "$RC" = 0 ]
rel rollback --confirm=rollback --dry-run; ok "rollback dry run ok" [ "$RC" = 0 ]; ok "dry run kept V2" [ -f "$R/releases/v2.env" ]
rel rollback --confirm=rollback
ok "rollback ok" [ "$RC" = 0 ]; ok "legacy runs" ctr_is "$LEGACY_ID"; ok "legacy has no V2" no_v2_container
ok "opt-in archived" [ "$(v2_closed_records)" = 1 ]; ok "no active record" [ ! -e "$R/releases/v2.env" ]
rel rollback --confirm=rollback; ok "repeated rollback refused, nothing changed" [ "$RC" = 1 ]; ok "still legacy" ctr_is "$LEGACY_ID"
end_scenario v2-rollback-closes

scenario "V2 disable: idempotent, closes a recorded or a manual overlay"
v2_setup
rel v2-disable --confirm=v2-disable; ok "disable when already disabled" [ "$RC" = 0 ]; ok "says so" has "already disabled"
ups_before=$(grep -c ' up ' "$F/calls.log" || true)
rel v2-disable --confirm=v2-disable; ok "idempotent again" [ "$RC" = 0 ]
ok "no recreate by a no-op disable" [ "$(grep -c ' up ' "$F/calls.log" || true)" = "$ups_before" ]
v2en; ok "enabled" [ "$RC" = 0 ]
rel v2-disable --confirm=v2-disable --dry-run; ok "dry run ok" [ "$RC" = 0 ]; ok "dry run changed nothing" [ -f "$R/releases/v2.env" ]
rel v2-disable --confirm=disable; ok "wrong confirmation refused" [ "$RC" = 1 ]
rel v2-disable --confirm=v2-disable
ok "disable ok" [ "$RC" = 0 ]; ok "same image, V2 closed" ctr_is "$WEB_A"; ok "no V2 settings" no_v2_container
ok "record archived" [ "$(v2_closed_records)" = 1 ]; ok "no active record" [ ! -e "$R/releases/v2.env" ]
rel v2-disable --confirm=v2-disable; ok "second disable is a no-op" [ "$RC" = 0 ]; ok "already disabled" has "already disabled"
v2en; ok "re-enable after disable" [ "$RC" = 0 ]; ok "mount read-only again" v2_mount_ro
# a manual overlay (no record) is detected and closed, never adopted
rm -f "$R/releases/v2.env"; rel status; ok "manual overlay without a record: warned" has "carries V2 settings"
v2en; ok "enable refuses to adopt a manual overlay" [ "$RC" = 1 ]
rel v2-disable --confirm=v2-disable; ok "disable closes the manual overlay" [ "$RC" = 0 ]; ok "closed" no_v2_container
end_scenario v2-disable

scenario "V2 under offline-signed approval mode: opt-in needs offline-kind evidence, consumes nothing"
reset; offline_setup; obundle "$SHA_A" "$WEB_A" "$WEB_A_MAN" "$MIG_A" "$MIG_A_MAN"
oload "$SHA_A"; ok "offline load" [ "$RC" = 0 ]
odeploy; ok "offline deploy" [ "$RC" = 0 ]
v2_install; before=$(find "$R/releases/consumed" -mindepth 1 | wc -l)
v2en; ok "enable under offline mode" [ "$RC" = 0 ]
ok "no approval consumed by v2-enable" [ "$(find "$R/releases/consumed" -mindepth 1 | wc -l)" = "$before" ]
set_mode github_environment; rel v2-disable --confirm=v2-disable; ok "disable is independent of the approval mode" [ "$RC" = 0 ]
v2en; ok "evidence of the other approval kind refused (no fall-through)" [ "$RC" = 1 ]; ok "no overlay recreate after the mode switch" [ "$(overlay_ups)" = 1 ]
end_scenario v2-offline-mode

# ================================================================================ Phase 05-C closure: B1 / B2 / B3
D=$R/kit-teka/teka-dbops.sh
SYSID=7300000000000000001
dbops_install() { # the launcher, both reviewed compose files pinned, the dbops conf keys, migrator secrets, one input dir
  install -m 0700 "$SRC/deploy/ovh/web/teka-dbops.sh" "$D"
  install -m 0644 "$SRC/deploy/ovh/compose.migrator.yaml" "$R/kit-teka/compose.migrator.yaml"
  install -m 0644 "$SRC/deploy/ovh/compose.migrator-v2.yaml" "$R/kit-teka/compose.migrator-v2.yaml"
  printf 'fixture-migrator-url\n' > "$R/secrets/teka_migrator_database_url"; chown root:1000 "$R/secrets/teka_migrator_database_url"; chmod 0440 "$R/secrets/teka_migrator_database_url"
  {
    echo "MIGRATOR_COMPOSE_SHA256=$(sha256sum "$R/kit-teka/compose.migrator.yaml" | cut -d' ' -f1)"
    echo "V2_OPERATOR_COMPOSE_SHA256=$(sha256sum "$R/kit-teka/compose.migrator-v2.yaml" | cut -d' ' -f1)"
    echo "DBOPS_EXPECTED_SYSTEM_IDENTIFIER=$SYSID"
    echo "V2_APPROVER_KEY_SHA256=$(h a 64)"
  } >> "$R/teka-release-target.conf"
  install -d -m 0755 "$R/operator-input" "$R/operator-input/pkg1" "$R/operator-input/pkg1/package"
  printf '{}' > "$R/operator-input/pkg1/approval.json"; printf 'x' > "$R/operator-input/pkg1/package/lesson.json"
  chmod 0444 "$R/operator-input/pkg1/approval.json" "$R/operator-input/pkg1/package/lesson.json"
  rm -f "${F:?}/dbops-runs.log" "${F:?}/dbops-exit" "${F:?}/dbops-services"
}
dbo() { set +e; OUT=$("$D" --root "$R" "$@" 2>&1); RC=$?; set -e; }
mig() { dbo migrator "$SHA_A" "--confirm=db-${MIG_A:7:12}" "$@"; }
opr() { dbo v2-operator "$SHA_A" "${OPIN:-pkg1}" "--confirm=op-${MIG_A:7:12}" "$@"; }
runs() { local n; n=$( { wc -l < "$F/dbops-runs.log"; } 2>/dev/null || echo 0); echo "${n// /}"; }
dbops_setup() { v2_setup; dbops_install; }
run_field() { tail -n 1 "$F/dbops-runs.log" | cut -d'|' -f"$1"; }

scenario "B1 dbops: the migrator runs only on the verified, immutable image of an approved release"
dbops_setup
mig --dry-run -- verify; ok "dry run ok" [ "$RC" = 0 ]; ok "dry run names the pinned image" has "$MIG_A"; ok "dry run launches nothing" [ "$(runs)" = 0 ]
mig -- verify; ok "migrator run ok" [ "$RC" = 0 ]; ok "one launch" [ "$(runs)" = 1 ]
ok "launched with exactly the evidence image ID" [ "$(run_field 1)" = "$MIG_A" ]
ok "system identifier from the reviewed conf" [ "$(run_field 4)" = "$SYSID" ]
ok "non-interactive form (-T)" bash -c "tail -n1 $F/dbops-runs.log | grep -q 'run --rm -T migrator verify'"
mig -- provision-role --role editorial_owner --reason fixture --operator fixture; ok "provision-role runs" [ "$RC" = 0 ]
ok "provision-role is interactive (masked address prompt)" bash -c "tail -n1 $F/dbops-runs.log | grep -q 'run --rm migrator provision-role --role'"
ok "audited start and end" bash -c "grep -q 'dbops start kind=migrator release=$SHA_A image=$MIG_A' $R/releases/audit.log && grep -q 'dbops end kind=migrator release=$SHA_A image=$MIG_A exit=0' $R/releases/audit.log"
ok "arguments are not written to the audit (hash only)" bash -c "! grep -q ' verify' $R/releases/audit.log"
ok "dbops lock released" [ ! -d "$R/releases/.dbops-lock" ]
export TEKA_MIGRATOR_IMAGE=teka-edu-production-migrator:latest TEKA_EXPECTED_SYSTEM_IDENTIFIER=1 DOCKER_HOST=tcp://198.51.100.1:2375
mig -- verify
unset TEKA_MIGRATOR_IMAGE TEKA_EXPECTED_SYSTEM_IDENTIFIER DOCKER_HOST
ok "ambient TEKA_*/DOCKER_* variables are ignored (image)" [ "$(run_field 1)" = "$MIG_A" ]; ok "ambient variables ignored (cluster id)" [ "$(run_field 4)" = "$SYSID" ]
echo 2 > "$F/dbops-exit"; mig -- verify; ok "the container's exit code is returned" [ "$RC" = 2 ]; ok "failure audited" grep -q "exit=2" "$R/releases/audit.log"; rm -f "${F:?}/dbops-exit"
n=$(runs)
dbo migrator "$SHA_A" "--confirm=db-${WEB_A:7:12}" -- verify; ok "confirmation of another image refused" [ "$RC" = 1 ]
dbo migrator "$SHA_B" "--confirm=db-${MIG_B:7:12}" -- verify; ok "release without verified evidence refused" [ "$RC" = 1 ]; ok "evidence message" has "verified, approved bundle"
dbo migrator "$MIG_A" "--confirm=db-${MIG_A:7:12}" -- verify; ok "an image reference instead of a release SHA refused" [ "$RC" = 1 ]
mig; ok "no tool arguments refused" [ "$RC" = 1 ]
dbo migrator "$SHA_A" "db-${MIG_A:7:12}" -- verify; ok "confirmation without the literal --confirm= refused" [ "$RC" = 1 ]
cp "$R/teka-release-target.conf" /tmp/conf.keep; sed -i 's/^RELEASE_APPROVAL_MODE=.*/RELEASE_APPROVAL_MODE=bogus/' "$R/teka-release-target.conf"
mig -- verify; ok "invalid approval mode refuses the launch (review finding 1)" [ "$RC" = 1 ]
sed -i '/^RELEASE_APPROVAL_MODE=/d' "$R/teka-release-target.conf"; mig -- verify; ok "missing approval mode refuses the launch" [ "$RC" = 1 ]
cp /tmp/conf.keep "$R/teka-release-target.conf"
echo desktop-linux > "$F/context"; mig -- verify; ok "non-default docker context refused (dbops)" [ "$RC" = 1 ]; rel status; ok "non-default docker context refused (release)" [ "$RC" = 1 ]; rm -f "${F:?}/context"
mkdir -p /tmp/evil-home/.docker; HOME=/tmp/evil-home mig -- verify; ok "an inherited HOME is not passed to docker (root HOME pinned)" [ "$RC" = 0 ]
n=$(runs)   # that positive run launched one container; the refusals below must launch none
sed -i "s|^MIGRATOR_IMAGE_ID=.*|MIGRATOR_IMAGE_ID=teka-edu-production-migrator:latest|" "$R/releases/approved/$SHA_A.env"
mig -- verify; ok "a mutable tag in the evidence is refused" [ "$RC" = 1 ]; ok "immutable message" has "not an immutable image ID"
sed -i "s|^MIGRATOR_IMAGE_ID=.*|MIGRATOR_IMAGE_ID=$MIG_A|" "$R/releases/approved/$SHA_A.env"
echo "$MIG_B" > "$F/tag/teka-edu-production-migrator_$SHA_A"; echo "amd64 linux node $SHA_A teka-edu-production-migrator" > "$F/img/${MIG_B#sha256:}"
mig -- verify; ok "retagged release tag refused" [ "$RC" = 1 ]; ok "retag message" has "no longer resolves"
echo "$MIG_A" > "$F/tag/teka-edu-production-migrator_$SHA_A"
cp "$F/img/${MIG_A#sha256:}" /tmp/mig-meta; echo "amd64 linux node $SHA_B teka-edu-production-migrator" > "$F/img/${MIG_A#sha256:}"
mig -- verify; ok "image revision mismatch refused" [ "$RC" = 1 ]; cp /tmp/mig-meta "$F/img/${MIG_A#sha256:}"
chmod 0666 "$R/releases/approved/$SHA_A.env"; mig -- verify; ok "writable evidence refused" [ "$RC" = 1 ]; chmod 0600 "$R/releases/approved/$SHA_A.env"
echo "# x" >> "$R/kit-teka/compose.migrator.yaml"; mig -- verify; ok "compose file differing from its pin refused" [ "$RC" = 1 ]; ok "pin message" has "MIGRATOR_COMPOSE_SHA256"
install -m 0644 "$SRC/deploy/ovh/compose.migrator.yaml" "$R/kit-teka/compose.migrator.yaml"
printf 'migrator\nextra\n' > "$F/dbops-services"; mig -- verify; ok "rendered extra service refused" [ "$RC" = 1 ]; rm -f "${F:?}/dbops-services"
sed -i '/^DBOPS_EXPECTED_SYSTEM_IDENTIFIER=/d' "$R/teka-release-target.conf"; mig -- verify; ok "missing cluster identifier refused" [ "$RC" = 1 ]
echo "DBOPS_EXPECTED_SYSTEM_IDENTIFIER=abc" >> "$R/teka-release-target.conf"; mig -- verify; ok "non-numeric cluster identifier refused" [ "$RC" = 1 ]
sed -i "s/^DBOPS_EXPECTED_SYSTEM_IDENTIFIER=.*/DBOPS_EXPECTED_SYSTEM_IDENTIFIER=$SYSID/" "$R/teka-release-target.conf"
chmod 0444 "$R/secrets/teka_migrator_database_url"; mig -- verify; ok "world-readable migrator secret refused" [ "$RC" = 1 ]; chmod 0440 "$R/secrets/teka_migrator_database_url"
mkdir "$R/releases/.lock"; mig -- verify; ok "refused while a web release operation holds the lock" [ "$RC" = 1 ]; rmdir "$R/releases/.lock"
mkdir "$R/releases/.dbops-lock"; mig -- verify; ok "refused while another database operation runs" [ "$RC" = 1 ]; rmdir "$R/releases/.dbops-lock"
ok "no refused attempt launched a container" [ "$(runs)" = "$n" ]
end_scenario b1-migrator

scenario "R45 MINOR-1 dbops: migrate must use exactly the final migration tag the owner signed"
dbops_setup
EV=$R/releases/approved/$SHA_A.env
mig -- migrate --backup-sha256="$(h 1 64)" --expect-final-tag 0099_anything; ok "evidence without a signed tag: run.ts's own check only" [ "$RC" = 0 ]
echo "EXPECTED_FINAL_TAG=0031_v2_not_assessed" >> "$EV"; n=$(runs)
mig -- migrate --backup-sha256="$(h 1 64)" --expect-final-tag 0030_v2_player; ok "another tag than the signed one refused" [ "$RC" = 1 ]; ok "tag message" has "differs from the tag the owner signed"
mig -- migrate --backup-sha256="$(h 1 64)" --expect-final-tag=0030_v2_player; ok "= form with another tag refused" [ "$RC" = 1 ]
mig -- migrate --backup-sha256="$(h 1 64)"; ok "migrate without a tag refused" [ "$RC" = 1 ]; ok "exactly-one message" has "exactly one --expect-final-tag"
mig -- migrate --expect-final-tag 0031_v2_not_assessed --expect-final-tag 0030_v2_player; ok "two tags refused" [ "$RC" = 1 ]
mig --dry-run -- migrate --expect-final-tag 0030_v2_player; ok "dry run refuses a wrong tag too" [ "$RC" = 1 ]
ok "no refusal launched a container" [ "$(runs)" = "$n" ]
mig -- migrate --backup-sha256="$(h 1 64)" --expect-final-tag 0031_v2_not_assessed; ok "the signed tag runs" [ "$RC" = 0 ]; ok "one launch" [ "$(runs)" = $((n + 1)) ]
mig -- migrate --backup-sha256="$(h 1 64)" --expect-final-tag=0031_v2_not_assessed; ok "the signed tag (= form) runs" [ "$RC" = 0 ]
mig -- verify; ok "other run.ts commands are unaffected" [ "$RC" = 0 ]
ok "dbops lock released after the refusals" [ ! -d "$R/releases/.dbops-lock" ]
sed -i 's/^EXPECTED_FINAL_TAG=.*/EXPECTED_FINAL_TAG=..\/x/' "$EV"; n=$(runs)
mig -- migrate --expect-final-tag ../x; ok "invalid evidence tag refused" [ "$RC" = 1 ]
sed -i '/^EXPECTED_FINAL_TAG=/d' "$EV"; echo "RELEASE_SCOPE=subsequent-ovh-production" >> "$EV"
mig -- verify; ok "subsequent evidence without a signed tag refused" [ "$RC" = 1 ]; ok "lacks message" has "lacks the signed EXPECTED_FINAL_TAG"
ok "no invalid-evidence run launched" [ "$(runs)" = "$n" ]
sed -i '/^RELEASE_SCOPE=/d' "$EV"
end_scenario r45-final-tag-dbops

scenario "B1 dbops: the V2 operator gets only a verified input directory and the validated media store"
dbops_setup
opr -- calendar --operator owner --database teka_production; ok "operator run ok" [ "$RC" = 0 ]
ok "input mounted from operator-input/pkg1" [ "$(run_field 2)" = "$R/operator-input/pkg1" ]
ok "media root is the configured store" [ "$(run_field 3)" = "$V2M" ]
ok "interactive form (no -T) for the signed prompts" bash -c "tail -n1 $F/dbops-runs.log | grep -q 'run --rm v2operator calendar'"
n=$(runs)
for bad in "../pkg1" "pkg1/package" "/etc" "nope" ".hidden..x"; do OPIN=$bad opr -- calendar; ok "input name refused: $bad" [ "$RC" = 1 ]; done
ln -s "$R/operator-input/pkg1" "$R/operator-input/link"; OPIN=link opr -- calendar; ok "symlinked input directory refused" [ "$RC" = 1 ]; rm -f "${R:?}/operator-input/link"
ln -s /etc/passwd "$R/operator-input/pkg1/leak"; opr -- calendar; ok "symlink inside the input refused" [ "$RC" = 1 ]; ok "symlink message" has "symlink or special file"; rm -f "${R:?}/operator-input/pkg1/leak"
chmod 0666 "$R/operator-input/pkg1/approval.json"; opr -- calendar; ok "world-writable input file refused" [ "$RC" = 1 ]; chmod 0444 "$R/operator-input/pkg1/approval.json"
chmod 0777 "$R/operator-input/pkg1"; opr -- calendar; ok "writable input directory refused" [ "$RC" = 1 ]; chmod 0755 "$R/operator-input/pkg1"
chown 1000 "$R/operator-input/pkg1/approval.json"; opr -- calendar; ok "input file owned by another user refused" [ "$RC" = 1 ]; chown root "$R/operator-input/pkg1/approval.json"
install -d -m 0755 "$R/operator-input/empty"; OPIN=empty opr -- calendar; ok "empty input refused" [ "$RC" = 1 ]
mv "$R/operator-input" "$R/oi-real"; ln -s "$R/oi-real" "$R/operator-input"; opr -- calendar; ok "symlinked operator-input base refused" [ "$RC" = 1 ]; rm -f "${R:?}/operator-input"; mv "$R/oi-real" "$R/operator-input"
ln -s /etc/passwd "$V2M/$V2D/leak"; opr -- calendar; ok "media store with a symlink refused" [ "$RC" = 1 ]; rm -f "${V2M:?}/${V2D:?}/leak"
sed -i '/^V2_APPROVER_KEY_SHA256=/d' "$R/teka-release-target.conf"; opr -- calendar; ok "missing approver key pin refused" [ "$RC" = 1 ]; echo "V2_APPROVER_KEY_SHA256=$(h a 64)" >> "$R/teka-release-target.conf"
echo "# x" >> "$R/kit-teka/compose.migrator-v2.yaml"; opr -- calendar; ok "operator compose differing from its pin refused" [ "$RC" = 1 ]
install -m 0644 "$SRC/deploy/ovh/compose.migrator-v2.yaml" "$R/kit-teka/compose.migrator-v2.yaml"
ok "no refused attempt launched a container" [ "$(runs)" = "$n" ]
opr -- calendar; ok "valid run after the refusals" [ "$RC" = 0 ]
end_scenario b1-operator

scenario "B1/B3: database operation vs web release operations"
dbops_setup; mkdir "$R/releases/.dbops-lock"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "deploy refused while a database operation runs" [ "$RC" = 1 ]; ok "names the dbops lock" has ".dbops-lock"
v2en; ok "v2-enable refused while a database operation runs" [ "$RC" = 1 ]
rmdir "$R/releases/.dbops-lock"; v2en; ok "v2-enable after the database operation" [ "$RC" = 0 ]
mkdir "$R/releases/.dbops-lock"; rel v2-disable --confirm=v2-disable; ok "v2-disable is never blocked by a database operation" [ "$RC" = 0 ]; ok "closed during dbops" no_v2_container; rmdir "$R/releases/.dbops-lock"
v2en; ok "re-enabled" [ "$RC" = 0 ]; echo "other-project web" > "$F/ctr/owner"
rel v2-disable --confirm=v2-disable; ok "v2-disable refuses a container of another Compose project" [ "$RC" = 1 ]; ok "owner refusal names the fallback" has "database switch fallback"
echo "tootiye-prod web" > "$F/ctr/owner"; rel v2-disable --confirm=v2-disable; ok "closed with the right owner" [ "$RC" = 0 ]
end_scenario b1b3-lock-interplay

scenario "B2: after an application rollback to V1, database tooling keeps the newer verified migrator"
dbops_setup; v2en; ok "V2 enabled on A" [ "$RC" = 0 ]
rel rollback --confirm=rollback; ok "application rolled back to the previous release" [ "$RC" = 0 ]; ok "previous application runs" ctr_is "$LEGACY_ID"; ok "V2 closed by the rollback" no_v2_container
ok "A's approved evidence is kept" [ -f "$R/releases/approved/$SHA_A.env" ]
mig -- verify; ok "migrator of A still runnable after the rollback" [ "$RC" = 0 ]
ok "it used A's verified migrator image" [ "$(run_field 1)" = "$MIG_A" ]
ok "the database launch did not touch the application" ctr_is "$LEGACY_ID"
rel deploy "$WEB_A" "$SHA_A" "--confirm=${WEB_A:7:12}"; ok "forward deployment of A again after the rollback" [ "$RC" = 0 ]; ok "A runs" ctr_is "$WEB_A"; ok "V2 not re-inherited" no_v2_container
end_scenario b2-rollback-dbops

scenario "B3 v2-disable: recoverable residual states never block the emergency close"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
mkdir "$R/releases/.lock"; printf 'PID=999999\nSTART=1\nCMD=deploy\n' > "$R/releases/.lock/owner"
rel status; ok "status names the dead holder" has "holder: dead"
rel v2-disable --confirm=v2-disable; ok "stale lock (dead owner) recovered, V2 closed" [ "$RC" = 0 ]; ok "closed" no_v2_container; ok "record archived" [ "$(v2_closed_records)" = 1 ]
ok "stale lock kept as evidence" bash -c "ls -d $R/releases/.lock.stale-* >/dev/null"; ok "lock released" [ ! -d "$R/releases/.lock" ]; ok "recovery audited" grep -q "stale lock recovered by v2-disable holder=dead" "$R/releases/audit.log"
v2en; ok "re-enabled" [ "$RC" = 0 ]
/bin/sleep 30 & HOLDER=$!
mkdir "$R/releases/.lock"; printf 'PID=%s\nSTART=%s\nCMD=deploy\n' "$HOLDER" "$(sed 's/^.*) //' "/proc/$HOLDER/stat" | cut -d' ' -f20)" > "$R/releases/.lock/owner"
rel v2-disable --confirm=v2-disable; ok "a live holder is never overridden" [ "$RC" = 1 ]; ok "points at the fallback" has "database switch fallback"; ok "still open" v2_mount_ro
ok "the refused run did not remove the live holder's lock" bash -c "grep -qx 'PID=$HOLDER' $R/releases/.lock/owner"
mkdir -p "$R/releases/.lock"; printf 'PID=%s\nSTART=%s\nCMD=deploy\n' "$HOLDER" "999" > "$R/releases/.lock/owner"
rel status; ok "a reused PID with another start time is not taken for the holder" has "holder: dead"
kill "$HOLDER" 2>/dev/null || true; wait "$HOLDER" 2>/dev/null || true
rm -f "${R:?}/releases/.lock/owner"; mkdir -p "$R/releases/.lock"
rel v2-disable --confirm=v2-disable; ok "lock without owner record: refused without the explicit flag" [ "$RC" = 1 ]; ok "names the flag" has "--recover-stale-lock"
ok "the refused run left the ownerless lock in place" [ -d "$R/releases/.lock" ]
rel v2-disable --confirm=v2-disable --recover-stale-lock; ok "a fresh ownerless lock is not taken even with the flag" [ "$RC" = 1 ]; ok "says less than a minute" has "less than a minute"
touch -d '-5 minutes' "$R/releases/.lock"
rel v2-disable --confirm=v2-disable --recover-stale-lock --dry-run; ok "dry run with the flag changes nothing" [ "$RC" = 0 ]; ok "lock untouched by the dry run" [ -d "$R/releases/.lock" ]; ok "still open after dry run" v2_mount_ro
rel v2-disable --confirm=v2-disable --recover-stale-lock; ok "explicit recovery closes V2" [ "$RC" = 0 ]; ok "closed after explicit recovery" no_v2_container
rel v2-disable --confirm=v2-disable --bogus; ok "unknown option refused" [ "$RC" = 1 ]
v2en; ok "re-enabled" [ "$RC" = 0 ]; printf 'V2_OPTIN_IMAGE_ID=x\n' > "$R/releases/v2.env.next"
rel status; ok "status warns about the residual" has "residual releases/v2.env.next"
rel v2-disable --confirm=v2-disable; ok "disable with a residual v2.env.next" [ "$RC" = 0 ]; ok "residual removed" [ ! -e "$R/releases/v2.env.next" ]; ok "closed with residual" no_v2_container
v2en; ok "re-enabled" [ "$RC" = 0 ]; rm -f "${F:?}/ctr/v2mount" "${F:?}/ctr/v2env"; ups=$(grep -c ' up ' "$F/calls.log" || true)
rel v2-disable --confirm=v2-disable; ok "record-only close" [ "$RC" = 0 ]; ok "says no recreate" has "no recreate"; ok "no recreate happened" [ "$(grep -c ' up ' "$F/calls.log" || true)" = "$ups" ]; ok "record archived" [ ! -e "$R/releases/v2.env" ]
rel v2-disable --confirm=v2-disable; ok "repeated disable is a no-op" [ "$RC" = 0 ]; ok "already disabled" has "already disabled"
end_scenario b3-residual

scenario "B3 v2-disable: interrupted deployment, drift and missing state"
dbops_setup
bundle "$SHA_B" "$WEB_B" "$WEB_B_MAN" "$MIG_B" "$MIG_B_MAN"; load_ok "$SHA_B"; rel deploy "$WEB_B" "$SHA_B" "--confirm=${WEB_B:7:12}"; ok "B deployed (previous = A)" [ "$RC" = 0 ]
echo "$WEB_A" > "$F/ctr/image"; echo "$SHA_A" > "$F/ctr/release"; echo "$V2M rw=false" > "$F/ctr/v2mount"
printf 'TEKA_V2_RELEASE=canonical_pilot\nTEKA_V2_RELEASE_CONFIRM=invited_households_only\nTEKA_V2_RELEASE_MEDIA_ROOT=/srv/teka-v2-release-media\n' > "$F/ctr/v2env"
rel v2-disable --confirm=v2-disable; ok "closes V2 on the recorded previous release" [ "$RC" = 0 ]; ok "says interrupted" has "interrupted operation"
ok "recreated exactly A, not the recorded current B" ctr_is "$WEB_A"; ok "closed on previous" no_v2_container
ok "used the previous pinned env" grep -q "v2 disable start image=$WEB_A release=$SHA_A env=teka.env.prev" "$R/releases/audit.log"
echo "$WEB_B_MAN" > "$F/ctr/image"; echo "$V2M rw=false" > "$F/ctr/v2mount"; ups=$(grep -c ' up ' "$F/calls.log" || true)
rel v2-disable --confirm=v2-disable; ok "unknown running image refused (fail-closed)" [ "$RC" = 1 ]; ok "drift names the fallback" has "database switch fallback"
ok "nothing recreated on drift" [ "$(grep -c ' up ' "$F/calls.log" || true)" = "$ups" ]
mv "$R/releases" "$R/releases.gone"; rm -f "${F:?}/ctr/v2mount" "${F:?}/ctr/v2env"
rel v2-disable --confirm=v2-disable; ok "no state, container closed: no-op" [ "$RC" = 0 ]
echo "$V2M rw=false" > "$F/ctr/v2mount"; rel v2-disable --confirm=v2-disable; ok "no state but V2 settings present: refused, not 'already disabled'" [ "$RC" = 1 ]; ok "no-state names the fallback" has "database switch fallback"
end_scenario b3-drift

# ================================================================================ Post-closure review fixes (2026-12-06)
# File-system pauses (no Docker call happens where these races are): tests/fake-pause-shim.sh, installed temporarily.
shim_on() { # name glob: install the pause shim as /usr/local/bin/<name> (cat, mv, mkdir, cut, flock; once) and arm ONE pause
  [ -e "/usr/local/bin/$1" ] || install -m 0755 "$SRC/deploy/ovh/web/tests/fake-pause-shim.sh" "/usr/local/bin/$1"
  rm -f "$F/shim-$1.taken" "$F/shim-$1.paused" "$F/shim-$1.resume"; printf '%s' "$2" > "$F/shim-$1.on"
}
shim_wait() { local n=0; while [ ! -e "$F/shim-$1.paused" ] && [ "$n" -lt 400 ]; do /bin/sleep 0.05; n=$((n + 1)); done; [ -e "$F/shim-$1.paused" ]; }
shim_resume() { touch "$F/shim-$1.resume"; local n=0; while [ -e "$F/shim-$1.resume" ] && [ "$n" -lt 400 ]; do /bin/sleep 0.05; n=$((n + 1)); done; }
shims_off() { rm -f /usr/local/bin/cat /usr/local/bin/mv /usr/local/bin/mkdir /usr/local/bin/cut /usr/local/bin/flock "${F:?}"/shim-*; }
bg2() { # name cmd...: run in the background, rc/output in /tmp/<name>.{rc,out}
  local p=$1; shift; rm -f "/tmp/$p.rc" "/tmp/$p.out"
  ( rc=0; "$@" > "/tmp/$p.out" 2>&1 || rc=$?; echo "$rc" > "/tmp/$p.rc" ) &
}
bg2_done() { # name -> B_RC, B_OUT
  local n=0; while [ ! -e "/tmp/$1.rc" ] && [ "$n" -lt 800 ]; do /bin/sleep 0.05; n=$((n + 1)); done
  B_RC=$(cat "/tmp/$1.rc" 2>/dev/null || echo none); B_OUT=$(cat "/tmp/$1.out" 2>/dev/null || true)
}
b_has() { printf '%s' "$B_OUT" | grep -qF -- "$1"; }
live_owner() { printf 'PID=%s\nSTART=%s\nCMD=deploy\n' "$1" "$(sed 's/^.*) //' "/proc/$1/stat" | cut -d' ' -f20)"; }
no_stale_aside() { ! ls -d "$R"/releases/.lock.stale-* >/dev/null 2>&1; }
/bin/sleep 300 & LIVE=$!   # a live process standing for another operation's lock holder

scenario "review 1: recovery judges ONE observation (dead lock replaced by a live one before the owner read)"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
mkdir "$R/releases/.lock"; printf 'PID=999999\nSTART=1\nCMD=deploy\n' > "$R/releases/.lock/owner"
shim_on cat '*/releases/.lock/owner'
bg2 rec1 "$T" --root "$R" v2-disable --confirm=v2-disable
ok "recoverer paused at its owner-record read" shim_wait cat
rm -rf "$R/releases/.lock"; mkdir "$R/releases/.lock"; live_owner "$LIVE" > "$R/releases/.lock/owner"
shim_resume cat; bg2_done rec1
ok "the recoverer refused" [ "$B_RC" = 1 ]; ok "it names a change or a live holder" bash -c "printf '%s' \"\$0\" | grep -qE 'changed while|is running'" "$B_OUT"
ok "the live operation's lock is still in place" grep -qx "PID=$LIVE" "$R/releases/.lock/owner"
ok "nothing moved aside" no_stale_aside; ok "V2 still open (nothing recreated)" v2_mount_ro
shims_off; rm -rf "$R/releases/.lock"
end_scenario review1-one-observation

scenario "review 1: the age check applies to the instance that is moved (old ownerless lock replaced by a fresh one)"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
mkdir "$R/releases/.lock"; touch -d '-5 minutes' "$R/releases/.lock"
shim_on mv '*/releases/.lock */releases/.lock.stale-*'
bg2 rec2 "$T" --root "$R" v2-disable --confirm=v2-disable --recover-stale-lock
ok "recoverer paused before the move aside" shim_wait mv
rmdir "$R/releases/.lock"; mkdir "$R/releases/.lock"   # an operation starting right now (owner record not yet written)
shim_resume mv; bg2_done rec2
ok "the recoverer refused" [ "$B_RC" = 1 ]; ok "says it put the lock back" b_has "put back unchanged"
ok "the fresh lock is back in place" bash -c "[ -n \"\$(find $R/releases/.lock -maxdepth 0 -mmin -1)\" ]"
ok "nothing left aside" no_stale_aside; ok "V2 still open" v2_mount_ro
shims_off; rm -rf "$R/releases/.lock"
end_scenario review1-age-of-moved-instance

scenario "review 1: one lock recovery at a time"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
mkdir "$R/releases/.lock"; printf 'PID=999999\nSTART=1\nCMD=deploy\n' > "$R/releases/.lock/owner"
shim_on mv '*/releases/.lock */releases/.lock.stale-*'
bg2 rec4 "$T" --root "$R" v2-disable --confirm=v2-disable
ok "first recoverer paused before the move aside" shim_wait mv
rel v2-disable --confirm=v2-disable; ok "a second recovery is refused meanwhile" [ "$RC" = 1 ]; ok "names the running recovery" has "recovering the lock right now"
ok "the second run left the judged lock alone" grep -qx 'PID=999999' "$R/releases/.lock/owner"
shim_resume mv; bg2_done rec4
ok "the first recovery completes and closes V2" [ "$B_RC" = 0 ]; ok "closed" no_v2_container; ok "lock released" [ ! -d "$R/releases/.lock" ]
shims_off
end_scenario review1-serialised

scenario "review 10: a replaced lock is put back without nesting, never over a lock created meanwhile"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
mkdir "$R/releases/.lock"; printf 'PID=999999\nSTART=1\nCMD=deploy\n' > "$R/releases/.lock/owner"
shim_on mv '*/releases/.lock */releases/.lock.stale-*'
bg2 rec3 "$T" --root "$R" v2-disable --confirm=v2-disable
ok "recoverer paused before the move aside" shim_wait mv
rm -rf "$R/releases/.lock"; mkdir "$R/releases/.lock"; live_owner "$LIVE" > "$R/releases/.lock/owner"
printf '%s' '*/releases/.lock.stale-* */releases/.lock' > "$F/shim-mv.on"   # also pause the put-back
shim_resume mv
ok "recoverer paused before putting the replaced lock back" shim_wait mv
mkdir "$R/releases/.lock"   # a new operation takes the free lock name meanwhile
shim_resume mv; bg2_done rec3
ok "the recoverer refused" [ "$B_RC" = 1 ]; ok "tells where the moved lock is" b_has "kept as .lock.stale-"
ok "never nested inside the new lock" bash -c "[ -z \"\$(ls -A $R/releases/.lock)\" ]"
ok "the moved live lock is kept aside intact" bash -c "grep -qx 'PID=$LIVE' $R/releases/.lock.stale-*/owner"
ok "audited" grep -q "lock recovery aborted" "$R/releases/audit.log"; ok "V2 still open" v2_mount_ro
shims_off; rm -rf "$R/releases/.lock" "$R"/releases/.lock.stale-*
end_scenario review10-no-nesting

scenario "review 2: dbops takes its own lock before checking the web lock (interleaving never lets both proceed)"
dbops_setup; n=$(runs)
shim_on mv '*/releases/.dbops-lock.new.* */releases/.dbops-lock'   # just before it publishes its complete lock
bg2 db1 "$D" --root "$R" migrator "$SHA_A" "--confirm=db-${MIG_A:7:12}" -- verify
ok "database operation paused at its lock step" shim_wait mv
ok "v2-enable paused after its lock and dbops check" bg_paused "image inspect" v2-enable "$WEB_A" "$SHA_A" "--confirm=v2-${WEB_A:7:12}"
shim_resume mv; bg2_done db1
ok "the database operation is refused (web lock held)" [ "$B_RC" = 1 ]; ok "names the web lock" b_has "holds releases/.lock"
ok "no container launched" [ "$(runs)" = "$n" ]; ok "its own lock released" [ ! -e "$R/releases/.dbops-lock" ]
bg_resume; ok "v2-enable completes" [ "$BG_RC" = 0 ]; ok "V2 open" v2_mount_ro
shims_off
mkdir "$R/releases/.dbops-lock"; rel rollback --confirm=rollback; ok "rollback is never blocked by a database operation" [ "$RC" = 0 ]; rmdir "$R/releases/.dbops-lock"
end_scenario review2-acquire-then-check

scenario "review 4: a run whose lock record was replaced never removes it on exit (release and dbops)"
dbops_setup
ok "v2-enable paused while holding the web lock" bg_paused "image inspect" v2-enable "$WEB_A" "$SHA_A" "--confirm=v2-${WEB_A:7:12}"
live_owner "$LIVE" > "$R/releases/.lock/owner"   # the lock now names another operation
bg_resume; ok "v2-enable completed" [ "$BG_RC" = 0 ]
ok "release: the replaced lock survives the run's exit" grep -qx "PID=$LIVE" "$R/releases/.lock/owner"
rm -rf "$R/releases/.lock"
BGT=$D; ok "migrator paused while holding the dbops lock" bg_paused "image inspect" migrator "$SHA_A" "--confirm=db-${MIG_A:7:12}" -- verify
live_owner "$LIVE" > "$R/releases/.dbops-lock/owner"
bg_resume; unset BGT; ok "migrator completed" [ "$BG_RC" = 0 ]
ok "dbops: the replaced lock survives the run's exit" grep -qx "PID=$LIVE" "$R/releases/.dbops-lock/owner"
rm -rf "$R/releases/.dbops-lock"
end_scenario review4-pid-guard

scenario "review 9: a v2-disable dry run refuses what the real run refuses (container of another Compose project)"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]; echo "other-project web" > "$F/ctr/owner"
rel v2-disable --confirm=v2-disable --dry-run; ok "dry run refused" [ "$RC" = 1 ]; ok "names the fallback" has "database switch fallback"
echo "tootiye-prod web" > "$F/ctr/owner"; rel v2-disable --confirm=v2-disable --dry-run; ok "dry run with the right owner" [ "$RC" = 0 ]; ok "dry run changed nothing" v2_mount_ro
end_scenario review9-dry-run-owner

scenario "review 3: a malformed or duplicated V2_COMMON_MANIFEST_SHA256 is refused, never treated as unset"
dbops_setup; n=$(runs)
echo 'V2_COMMON_MANIFEST_SHA256=not-hex!' >> "$R/teka-release-target.conf"
opr -- calendar; ok "dbops: malformed value refused" [ "$RC" = 1 ]; ok "dbops names the key" has "V2_COMMON_MANIFEST_SHA256"
v2en; ok "release: malformed value refused" [ "$RC" = 1 ]
sed -i '/^V2_COMMON_MANIFEST_SHA256=/d' "$R/teka-release-target.conf"
{ echo "V2_COMMON_MANIFEST_SHA256=$V2D"; echo "V2_COMMON_MANIFEST_SHA256=$V2D"; } >> "$R/teka-release-target.conf"
opr -- calendar; ok "dbops: duplicated key refused" [ "$RC" = 1 ]
v2en; ok "release: duplicated key refused" [ "$RC" = 1 ]
ok "no refused attempt launched a container" [ "$(runs)" = "$n" ]
sed -i '/^V2_COMMON_MANIFEST_SHA256=/d' "$R/teka-release-target.conf"; echo "V2_COMMON_MANIFEST_SHA256=$V2D" >> "$R/teka-release-target.conf"
opr -- calendar; ok "dbops: one valid common manifest accepted" [ "$RC" = 0 ]
end_scenario review3-strict-captures

# ------------------------------------------------- second post-closure review (2026-12-06, after 4476507): lock publication
no_lock_temp() { ! ls -d "$R"/releases/.lock.new.* "$R"/releases/.dbops-lock.new.* >/dev/null 2>&1; }
xfsz() { # tool args...: run with a zero file-size limit (every regular-file write fails, SIGXFSZ ignored): RC, OUT
  local t=$1; shift; set +e; OUT=$( (trap '' XFSZ; ulimit -f 0; exec "$t" --root "$R" "$@") 2>&1 ); RC=$?; set -e
}

scenario "review2 1: only complete locks are published (a holder paused while writing its owner record)"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
shim_on cut '-d*-f20'   # proc_start of the first lock taker: the owner record is being written
bg2 hold1 "$T" --root "$R" v2-disable --confirm=v2-disable
ok "holder paused while writing its owner record" shim_wait cut
[ ! -d "$R/releases/.lock" ] || touch -d '-5 minutes' "$R/releases/.lock"   # the pause lasts more than a minute
ok "no lock is published before its owner record is complete" [ ! -e "$R/releases/.lock" ]
rel status; ok "status reports the unpublished temp" has "unpublished lock temp .lock.new."
ok "another v2-disable (recovery flag) takes the free lock and pauses" bg_paused "container inspect" v2-disable --confirm=v2-disable --recover-stale-lock
own=$(/usr/bin/cat "$R/releases/.lock/owner" 2>/dev/null || true)
shim_resume cut; bg2_done hold1
ok "the resumed holder is refused (the lock is held)" [ "$B_RC" = 1 ]; ok "it names the running holder" b_has "is running and holds the lock"
owner_is() { [ -n "$1" ] && [ "$(/usr/bin/cat "$R/releases/.lock/owner" 2>/dev/null)" = "$1" ]; }
ok "the running operation's owner record is untouched" owner_is "$own"
bg_resume; ok "the lock holder completes" [ "$BG_RC" = 0 ]; ok "closed exactly once" [ "$(grep -c 'v2 disable start' "$R/releases/audit.log")" = 1 ]
ok "lock released" [ ! -e "$R/releases/.lock" ]; ok "no lock temp left" no_lock_temp; ok "nothing moved aside" no_stale_aside
shims_off
v2en; ok "re-enabled" [ "$RC" = 0 ]; n=$(runs)
shim_on cut '-d*-f20'
bg2 db2 "$D" --root "$R" migrator "$SHA_A" "--confirm=db-${MIG_A:7:12}" -- verify
ok "database operation paused while writing its owner record" shim_wait cut
ok "dbops: no lock is published before its owner record is complete" [ ! -e "$R/releases/.dbops-lock" ]
dbo status; ok "dbops status reports the unpublished temp" has "unpublished lock temp .dbops-lock.new."
shim_resume cut; bg2_done db2
ok "the database operation completes" [ "$B_RC" = 0 ]; ok "one container launched" [ "$(runs)" = "$((n + 1))" ]
ok "dbops lock released" [ ! -e "$R/releases/.dbops-lock" ]; ok "dbops: no temp left" no_lock_temp
shims_off
mkdir "$R/releases/.lock.new.999999"; printf 'PID=999999\nSTART=1\nCMD=deploy\n' > "$R/releases/.lock.new.999999/owner"
rel status; ok "a crash's temp is reported as left by a gone process" has "left by a process that no longer runs"
rel v2-disable --confirm=v2-disable; ok "a crash's temp blocks nothing" [ "$RC" = 0 ]; ok "closed" no_v2_container
rm -rf "$R/releases/.lock.new.999999"
end_scenario review2-1-complete-locks

scenario "review2 2: a v2-disable dry run judges the lock exactly like the real run"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
mkdir "$R/releases/.lock"; live_owner "$LIVE" > "$R/releases/.lock/owner"
rel v2-disable --confirm=v2-disable --dry-run; ok "live holder: dry run refused" [ "$RC" = 1 ]; ok "names the running holder" has "is running and holds the lock"
rel v2-disable --confirm=v2-disable; ok "live holder: real run refused too" [ "$RC" = 1 ]
rm -f "$R/releases/.lock/owner"; touch -d '-5 minutes' "$R/releases/.lock"
rel v2-disable --confirm=v2-disable --dry-run; ok "unknown holder without the flag: dry run refused" [ "$RC" = 1 ]; ok "names the flag" has "--recover-stale-lock"
touch "$R/releases/.lock"
rel v2-disable --confirm=v2-disable --recover-stale-lock --dry-run; ok "ownerless lock under a minute old: dry run refused" [ "$RC" = 1 ]; ok "says less than a minute" has "less than a minute"
printf 'PID=999999\nSTART=1\nCMD=deploy\n' > "$R/releases/.lock/owner"
( exec 9>>"$R/releases/.lock-recovery"; /usr/bin/flock -n 9 && : > /tmp/flk.held; exec /bin/sleep 20 ) & FLK=$!
n=0; while [ ! -e /tmp/flk.held ] && [ "$n" -lt 200 ]; do /bin/sleep 0.05; n=$((n + 1)); done
rel v2-disable --confirm=v2-disable --dry-run; ok "recovery running: dry run refused" [ "$RC" = 1 ]; ok "names the running recovery" has "recovering the lock right now"
rel v2-disable --confirm=v2-disable; ok "recovery running: real run refused too" [ "$RC" = 1 ]
kill "$FLK" 2>/dev/null || true; wait "$FLK" 2>/dev/null || true; rm -f /tmp/flk.held
mv /usr/bin/flock /usr/bin/flock.off
rel v2-disable --confirm=v2-disable --dry-run; ok "flock missing: dry run refused" [ "$RC" = 1 ]; ok "names flock" has "needs flock"
rel v2-disable --confirm=v2-disable; ok "flock missing: real run refused too" [ "$RC" = 1 ]
mv /usr/bin/flock.off /usr/bin/flock
rm -f "$R/releases/.lock-recovery"
rel v2-disable --confirm=v2-disable --dry-run; ok "dead holder: dry run passes" [ "$RC" = 0 ]; ok "says a real run would recover it" has "would recover the stale lock (dead holder)"
ok "the dry run moved nothing" grep -qx 'PID=999999' "$R/releases/.lock/owner"; ok "nothing aside after the dry run" no_stale_aside
ok "the dry run created no recovery file" [ ! -e "$R/releases/.lock-recovery" ]; ok "still open after the dry run" v2_mount_ro
rel v2-disable --confirm=v2-disable; ok "the real run recovers and closes" [ "$RC" = 0 ]; ok "closed" no_v2_container
end_scenario review2-2-dry-run-lock-judgement

scenario "review2 3: a holder that releases while v2-disable examines the lock does not make it refuse"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
mkdir "$R/releases/.lock"; live_owner "$LIVE" > "$R/releases/.lock/owner"
shim_on flock '-n 8'
bg2 rel3 "$T" --root "$R" v2-disable --confirm=v2-disable
ok "v2-disable paused after its failed lock attempt" shim_wait flock
rm -rf "$R/releases/.lock"   # the live holder finishes and releases
shim_resume flock; bg2_done rel3
ok "v2-disable takes the released lock and closes V2" [ "$B_RC" = 0 ]; ok "closed" no_v2_container
ok "no recovery audited (nothing was stale)" bash -c "! grep -q 'stale lock' $R/releases/audit.log"; ok "lock released" [ ! -e "$R/releases/.lock" ]
shims_off
end_scenario review2-3-released-meanwhile

scenario "review2 4: a verified move aside is audited and named even if another operation then takes the lock"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
mkdir "$R/releases/.lock"; printf 'PID=999999\nSTART=1\nCMD=deploy\n' > "$R/releases/.lock/owner"
shim_on cat '*/releases/.lock.stale-*/owner'
bg2 rel4 "$T" --root "$R" v2-disable --confirm=v2-disable
ok "recoverer paused while verifying the moved lock" shim_wait cat
mkdir "$R/releases/.lock"; live_owner "$LIVE" > "$R/releases/.lock/owner"   # another operation takes the free name
shim_resume cat; bg2_done rel4
ok "the recoverer refused" [ "$B_RC" = 1 ]; ok "it names where the stale lock is kept" b_has "kept as .lock.stale-"
ok "it does not claim that nothing changed" bash -c "! printf '%s' \"\$0\" | grep -q 'nothing changed'" "$B_OUT"
ok "the move aside is audited" grep -q "stale lock moved aside by v2-disable holder=dead moved=.lock.stale-" "$R/releases/audit.log"
ok "the stale lock is kept aside intact" bash -c "grep -qx 'PID=999999' $R/releases/.lock.stale-*/owner"
ok "the other operation's lock is untouched" grep -qx "PID=$LIVE" "$R/releases/.lock/owner"; ok "V2 still open" v2_mount_ro
shims_off; rm -rf "$R/releases/.lock" "$R"/releases/.lock.stale-*
end_scenario review2-4-audited-move

scenario "review2 5: a failed owner-record write leaves no lock and is reported distinctly (release and dbops)"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
xfsz "$T" v2-disable --confirm=v2-disable
ok "release: refused" [ "$RC" = 1 ]; ok "release: names the owner-record write" has "cannot write the lock owner record"
ok "release: no lock left" [ ! -e "$R/releases/.lock" ]; ok "release: no temp left" no_lock_temp; ok "V2 still open" v2_mount_ro
rel v2-disable --confirm=v2-disable; ok "the next v2-disable is not blocked" [ "$RC" = 0 ]; ok "closed" no_v2_container
xfsz "$D" migrator "$SHA_A" "--confirm=db-${MIG_A:7:12}" -- verify
ok "dbops: refused" [ "$RC" = 1 ]; ok "dbops: names the owner-record write" has "cannot write the releases/.dbops-lock owner record"
ok "dbops: no lock left" [ ! -e "$R/releases/.dbops-lock" ]; ok "dbops: no temp left" no_lock_temp
mig -- verify; ok "the next database operation is not blocked" [ "$RC" = 0 ]
end_scenario review2-5-owner-write-failure

scenario "review2 7: a moved item that is not the judged lock directory is put back, and the message says so"
dbops_setup; v2en; ok "enabled" [ "$RC" = 0 ]
printf 'not a lock\n' > "$R/releases/.lock"; touch -d '-5 minutes' "$R/releases/.lock"
rel v2-disable --confirm=v2-disable --recover-stale-lock; ok "a non-directory lock is refused" [ "$RC" = 1 ]; ok "says it is not a directory" has "not a plain directory"
ok "it stays in place" [ -f "$R/releases/.lock" ]; ok "nothing aside" no_stale_aside; ok "V2 still open" v2_mount_ro
rm -f "$R/releases/.lock"
mkdir "$R/releases/.lock"; printf 'PID=999999\nSTART=1\nCMD=deploy\n' > "$R/releases/.lock/owner"
shim_on mv '*/releases/.lock */releases/.lock.stale-*'
bg2 rel7 "$T" --root "$R" v2-disable --confirm=v2-disable
ok "recoverer paused before the move aside" shim_wait mv
rm -rf "$R/releases/.lock"; printf 'not a lock\n' > "$R/releases/.lock"   # replaced by a non-directory meanwhile
shim_resume mv; bg2_done rel7
ok "the recoverer refused" [ "$B_RC" = 1 ]; ok "says what was moved was put back" b_has "put back unchanged"
ok "the replacement is back in place" bash -c "[ -f $R/releases/.lock ] && grep -qx 'not a lock' $R/releases/.lock"
ok "nothing left aside" no_stale_aside; ok "V2 still open" v2_mount_ro
shims_off; rm -f "$R/releases/.lock"
end_scenario review2-7-non-directory
kill "$LIVE" 2>/dev/null || true; wait "$LIVE" 2>/dev/null || true

scenario "static: V2 is reachable only through the tool (no manual overlay path)"
grep -vE '^[[:space:]]*#' "$SRC/deploy/ovh/web/teka-release.sh" > /tmp/tool-code.sh
ok "overlay named only through the pinned variable" bash -c "[ \"\$(grep -c 'compose.v2-release' /tmp/tool-code.sh)\" = 1 ]"
# actual compose invocations only (the file-existence guard '[ -f "$V2_OVERLAY" ]' is not one), grouped by enclosing function
overlay_compose_owners() { awk '/^[a-z_0-9]+\(\) *\{/{f=$1} /compose .*-f "\$V2_OVERLAY"/{print f}' /tmp/tool-code.sh | sort | uniq -c | sed 's/^ *//' | tr '\n' ';'; }
ok "overlay Compose call only inside v2_compose and check_compose_v2" [ "$(overlay_compose_owners)" = "2 check_compose_v2();1 v2_compose();" ]
ok "no operator command in the release tool" bash -c "! grep -nE 'v2-release\\.ts|tsx|compose.migrator' /tmp/tool-code.sh"
grep -vE '^[[:space:]]*#' "$SRC/deploy/ovh/web/teka-dbops.sh" > /tmp/dbops-code.sh
ok "dbops: docker only through the clean-environment wrapper" bash -c "! grep -nE '(^|[;&|(] *)docker ' /tmp/dbops-code.sh"
ok "dbops: no destructive, transfer or service-start docker verb" bash -c "! grep -nE '(dk|docker) (rm|rmi|pull|push|build|load|system|volume|network|stop|kill)\\b|compose[^\"]* (down|up|pull|build|stop)\\b|prune' /tmp/dbops-code.sh"
ok "dbops: the image is never taken from an argument or the environment" bash -c "! grep -nE 'TEKA_MIGRATOR_IMAGE=\\\$\\{?[0-9]' /tmp/dbops-code.sh"
end_scenario v2-static

scenario "static: the tool contains no database, removal or image-transfer verb"
grep -vE '^[[:space:]]*#' "$SRC/deploy/ovh/web/teka-release.sh" > /tmp/tool-code.sh
ok "no database command" bash -c "! grep -nE '\\b(psql|pg_restore|pg_dump|migrate|db:bootstrap|drizzle)\\b' /tmp/tool-code.sh"
ok "no destructive or transfer docker verb" bash -c "! grep -nE '(dk|docker) (rm|rmi|pull|push|build|system|volume|network|stop|kill)\\b|compose[^\"]* (down|rm|pull|build|stop)\\b|--remove-orphans|prune' /tmp/tool-code.sh"
ok "no '|| true' after compose up" bash -c "! grep -nE 'up -d[^#]*\\|\\| true' /tmp/tool-code.sh"
ok "docker only through the clean-environment wrapper" bash -c "! grep -nE '(^|[;&|(] *)docker ' /tmp/tool-code.sh"

echo
echo "teka-release.sh scenarios: $PASS passed, $FAILS failed"
[ "$FAILS" = 0 ] || { printf 'failed:%s\n' "$FAILED"; exit 1; }
