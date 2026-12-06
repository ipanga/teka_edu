#!/usr/bin/env bash
# FAKE `docker` for tests/test-teka-release.sh. Installed as /usr/local/bin/docker ONLY inside a disposable, offline
# test container (no Docker socket is mounted). State lives in the fixed directory /tmp/fake-docker because the tool
# under test calls docker with an EMPTY environment. Every call is logged; any verb the release tool must never use is
# recorded in $F/forbidden and fails.
#
# State:  img/<hex>       "ARCH OS USER REVISION TITLE" of a local image (local ID = sha256:<hex>)
#         tag/<tag>       local ID the tag resolves to ("/" and ":" replaced by "_")
#         behave/<hex>    optional: UP=ok|fail HEALTH=healthy|unhealthy|starting READY=200|503 RELEASE=<sha|any>
#         ctr/{image,status,health,owner,release}   the single container tootiye-prod-web
#         load-ids        optional "tag id" overrides applied by `load` (simulate a wrong archive)
#         services        optional override of `compose config --services`
#         pause.on        optional ONE-SHOT pause (concurrency tests): the first call whose arguments start with the
#                         file's content takes the token (atomic rename), touches $F/paused and waits (bounded, 30 s)
#                         for $F/resume. Lets a test run a second operation while the first is between two steps.
set -u
F=/tmp/fake-docker
mkdir -p "$F"
printf '%s\n' "$*" >> "$F/calls.log"
env | sort | grep -E '^(DOCKER_|COMPOSE_|TEKA_PROD_IMAGE|TEKA_SECRETS_DIR|TEKA_HEALTH)' >> "$F/env.log" || true

if [ -f "$F/pause.on" ]; then
  pat=$(cat "$F/pause.on" 2>/dev/null || true)
  case "$*" in
    "$pat"*)
      if [ -n "$pat" ] && mv "$F/pause.on" "$F/pause.taken" 2>/dev/null; then
        touch "$F/paused"; n=0
        while [ ! -e "$F/resume" ] && [ "$n" -lt 600 ]; do /bin/sleep 0.05; n=$((n + 1)); done
      fi ;;
  esac
fi

forbid() { printf '%s\n' "$*" >> "$F/forbidden"; echo "fake-docker: forbidden: $*" >&2; exit 97; }
# Docker reads config, contexts and plugins from $HOME/.docker: the tools must pass root's own HOME, never an inherited one.
[ "${HOME:-}" = /root ] || forbid "HOME=${HOME:-} $*"
key() { printf '%s' "$1" | tr '/:' '__'; }
resolve() { # ref -> sha256:<hex> or fail
  local ref=$1
  if [[ "$ref" =~ ^sha256:[0-9a-f]{64}$ ]]; then [ -f "$F/img/${ref#sha256:}" ] && { echo "$ref"; return 0; }; return 1; fi
  [ -f "$F/tag/$(key "$ref")" ] && { cat "$F/tag/$(key "$ref")"; return 0; }
  return 1
}
behave() { # hex field default
  local v
  v=$(tr ' ' '\n' < "$F/behave/$1" 2>/dev/null | grep -E "^$2=" | head -n1 | cut -d= -f2-)
  printf '%s' "${v:-$3}"
}

case "${1:-}" in
  context)
    [ "${2:-}" = show ] || forbid "$*"
    cat "$F/context" 2>/dev/null || echo default
    exit 0 ;;
  image)
    [ "${2:-}" = inspect ] || forbid "$*"
    if [ "${3:-}" = -f ]; then fmt=$4 ref=$5; else fmt="" ref=$3; fi
    id=$(resolve "$ref") || { echo "Error: No such image: $ref" >&2; exit 1; }
    case "$fmt" in
      "") echo "[{\"Id\":\"$id\"}]" ;;
      "{{.Id}}") echo "$id" ;;
      *Architecture*) cat "$F/img/${id#sha256:}" ;;
      *) forbid "image inspect format $fmt" ;;
    esac ;;

  container)
    [ "${2:-}" = inspect ] && [ "${3:-}" = -f ] || forbid "$*"
    fmt=$4 name=$5
    [ "$name" = tootiye-prod-web ] || forbid "inspect of another container $name"
    [ -f "$F/ctr/image" ] || { echo "Error: No such container: $name" >&2; exit 1; }
    img=$(cat "$F/ctr/image") st=$(cat "$F/ctr/status") hl=$(cat "$F/ctr/health")
    case "$fmt" in
      "{{.Image}}") echo "$img" ;;
      *State.Status*) echo "$st $hl" ;;
      *com.docker.compose.project*) cat "$F/ctr/owner" ;;
      *StartedAt*) echo "/tootiye-prod-web image=$img $st health=$hl started=2026-11-19T00:00:00Z" ;;
      # V2 overlay state (Phase 05-C): written by `compose up` below; absent files = no V2 mount / no TEKA_V2_* variable.
      *Mounts*) cat "$F/ctr/v2mount" 2>/dev/null || true ;;
      *Config.Env*) cat "$F/ctr/v2env" 2>/dev/null || true ;;
      *) forbid "container inspect format $fmt" ;;
    esac ;;

  exec)
    [ "${2:-}" = tootiye-prod-web ] && [ "${3:-}" = node ] && [ "${4:-}" = -e ] || forbid "$*"
    case "$5" in *"/api/health/ready"*) ;; *) forbid "exec of another command" ;; esac
    [ "$(cat "$F/ctr/status" 2>/dev/null)" = running ] || { echo "Error: container not running" >&2; exit 1; }
    hex=$(cut -d: -f2 < "$F/ctr/image")
    ready=$(behave "$hex" READY 200) rel=$(cat "$F/ctr/release")
    if [ "$ready" = 200 ]; then echo "200 ready $rel"; else echo "503 not_ready $rel"; fi ;;

  load)
    [ "${2:-}" = -i ] && [ -f "${3:-}" ] || forbid "$*"
    [ -f "$F/load-fail" ] && { echo "Error: load failed" >&2; exit 1; }
    # Fake archives hold lines: LOAD <tag> <sha256:id> <arch> <os> <user> <revision> <title>
    while read -r word tag id arch os user rev title; do
      [ "$word" = LOAD ] || continue
      override=$(grep -E "^$tag " "$F/load-ids" 2>/dev/null | cut -d' ' -f2)
      id=${override:-$id}
      mkdir -p "$F/img" "$F/tag"
      echo "$arch $os $user $rev $title" > "$F/img/${id#sha256:}"
      echo "$id" > "$F/tag/$(key "$tag")"
      echo "Loaded image: $tag"
    done < "$3" ;;

  compose)
    shift
    envfile="" file="" project="" nfiles=0 overlay="" envfiles="" lastenv=""
    while [ $# -gt 0 ]; do
      case "$1" in
        -p) project=$2; shift 2 ;;
        --env-file) [ -n "$envfile" ] || envfile=$2; envfiles="$envfiles $2"; lastenv=$2; shift 2 ;;
        -f) nfiles=$((nfiles + 1)); [ -n "$file" ] || file=$2; overlay=$2; shift 2 ;;
        *) break ;;
      esac
    done
    if [ "$project" = teka-prod-dbops ]; then
      # teka-dbops.sh (B1/B2): one reviewed file, no env file but /dev/null, only `config` and the one-shot `run`
      [ "$nfiles" = 1 ] && [ "$envfile" = /dev/null ] || forbid "dbops compose shape $*"
      case "$(basename "$file")" in compose.migrator.yaml) svc=migrator ;; compose.migrator-v2.yaml) svc=v2operator ;; *) forbid "dbops file $file" ;; esac
      [ -f "$file" ] || { echo "compose: file missing" >&2; exit 1; }
      case "$*" in
        "config --services") if [ -f "$F/dbops-services" ]; then cat "$F/dbops-services"; else echo "$svc"; fi ;;
        "config --images") echo "${TEKA_MIGRATOR_IMAGE:-}" ;;
        "run --rm -T migrator "*|"run --rm migrator provision-role "*|"run --rm v2operator "*)
          resolve "${TEKA_MIGRATOR_IMAGE:-none}" >/dev/null || { echo "compose: image missing (pull_policy never)" >&2; exit 1; }
          printf '%s|%s|%s|%s|%s\n' "${TEKA_MIGRATOR_IMAGE:-}" "${TEKA_V2_OPERATOR_INPUT_DIR:-}" "${TEKA_V2_MEDIA_HOST_ROOT:-}" "${TEKA_EXPECTED_SYSTEM_IDENTIFIER:-}" "$*" >> "$F/dbops-runs.log"
          exit "$(cat "$F/dbops-exit" 2>/dev/null || echo 0)" ;;
        *) forbid "dbops compose $*" ;;
      esac
      exit 0
    fi
    [ "$project" = tootiye-prod ] || forbid "compose project $project"
    [ -f "$file" ] || { echo "compose: file missing" >&2; exit 1; }
    [ "$nfiles" -le 2 ] || forbid "compose with more than two files"
    if [ "$nfiles" = 2 ]; then
      # the only overlay the tool may name is the reviewed V2 one
      [ "$(basename "$overlay")" = compose.v2-release.yaml ] && [ -f "$overlay" ] || forbid "compose overlay $overlay"
      echo "$*" >> "$F/overlay-calls.log"
    fi
    image_var=""
    for e in $envfiles; do
      [ -f "$e" ] || { echo "compose: env file missing" >&2; exit 1; }
      [ -n "$image_var" ] || image_var=$(grep -E '^[A-Z_]*IMAGE=' "$e" | head -n1 | cut -d= -f2-)
    done
    [ -n "$image_var" ] || image_var=${TEKA_PROD_IMAGE:-}
    # (the V2 env file pins no image: the tool passes TEKA_PROD_IMAGE explicitly for its `config` checks)
    # Like real Compose: an exported variable WINS over the --env-file value (the hazard the tool must neutralise).
    if [ -n "${TEKA_PROD_IMAGE:-}" ] && { [ -z "$envfile" ] || grep -q '^TEKA_PROD_IMAGE=' "$envfile"; }; then
      image_var=$TEKA_PROD_IMAGE
    fi
    case "$*" in
      "config --services") if [ -f "$F/services" ]; then cat "$F/services"; else echo web; fi ;;
      "config --images") echo "$image_var" ;;
      "up -d --no-build --no-deps --pull never web")
        id=$(resolve "$image_var") || { echo "compose: image $image_var missing (pull_policy never)" >&2; exit 1; }
        hex=${id#sha256:}
        if [ "$(behave "$hex" UP ok)" = fail ]; then
          echo exited > "$F/ctr/status"; echo none > "$F/ctr/health"; echo "compose: start failed" >&2; exit 1
        fi
        if [ "$nfiles" = 2 ] && [ -f "$F/v2-up-fail" ]; then
          echo exited > "$F/ctr/status"; echo none > "$F/ctr/health"; echo "compose: start failed (overlay)" >&2; exit 1
        fi
        mkdir -p "$F/ctr"
        # V2 state of the recreated container: only the two-file form (reviewed overlay) has the mount and the flags
        rm -f "$F/ctr/v2mount" "$F/ctr/v2env"
        if [ "$nfiles" = 2 ]; then
          root=$(grep -E '^TEKA_V2_MEDIA_HOST_ROOT=' "$lastenv" | head -n1 | cut -d= -f2-)
          rw=false; [ -f "$F/v2-rw" ] && rw=true
          echo "$root rw=$rw" > "$F/ctr/v2mount"
          {
            echo PATH=/usr/bin; echo TEKA_ENV=production
            grep -E '^TEKA_V2_RELEASE_OPT_IN=' "$lastenv" | sed 's/_OPT_IN=/=/'
            grep -E '^TEKA_V2_RELEASE_CONFIRM_OPT_IN=' "$lastenv" | sed 's/_OPT_IN=/=/'
            grep -E '^TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256_OPT_IN=' "$lastenv" | sed 's/_OPT_IN=/=/'
            echo TEKA_V2_RELEASE_MEDIA_ROOT=/srv/teka-v2-release-media
            if [ -f "$F/v2-extra-env" ]; then cat "$F/v2-extra-env"; fi
          } > "$F/ctr/v2env"
        fi
        echo "$(cat "$F/ctr/image" 2>/dev/null || echo none) -> $id" >> "$F/ups.log"   # what this `up` replaced
        echo "$id" > "$F/ctr/image"; echo running > "$F/ctr/status"
        behave "$hex" HEALTH healthy > "$F/ctr/health"
        rel=$(behave "$hex" RELEASE "")
        [ -n "$rel" ] || rel=$(cut -d' ' -f4 < "$F/img/$hex")
        echo "$rel" > "$F/ctr/release"
        echo "tootiye-prod web" > "$F/ctr/owner" ;;
      *) forbid "compose $*" ;;
    esac ;;

  *) forbid "$*" ;;
esac
exit 0
