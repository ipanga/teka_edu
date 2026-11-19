#!/usr/bin/env bash
# Teka Edu release tool for the OVH WEB VPS, OWNER-OPERATED (PREPARED; exercised only against a fake Docker adapter in a
# disposable offline container). Running it on the WEB VPS needs the owner's separate authorisation for each release.
# It touches ONLY the Teka Edu container `tootiye-prod-web` (Compose project `tootiye-prod`, service `web`) and files
# under --root. It never runs a database operation (no migration, no backup restore), never builds, pulls, pushes,
# prunes or removes images or containers, and never edits Traefik, cloudflared, networks or other projects.
#
#   teka-release.sh --root DIR status
#   teka-release.sh --root DIR load BUNDLE_DIR RELEASE_SHA --approval-record-sha256=<64 hex> [--dry-run]
#   teka-release.sh --root DIR deploy IMAGE_ID RELEASE_SHA --confirm=<first 12 hex of IMAGE_ID> [--dry-run]
#   teka-release.sh --root DIR rollback --confirm=rollback [--dry-run]
#
# DIR (production: /srv/tootiye/production) holds teka-release-target.conf (written once by the owner, root 0600), the
# reviewed compose file kit-teka/compose.production.yaml, secrets/ (root:1000 0440) and releases/ (root-only state,
# verified bundle copies, approval evidence, audit log). This script and teka_release.py are installed together
# (kit-teka/, root-owned, not group/world writable).
#
# Release evidence: `load` copies the bundle into releases/bundles/<sha> (root-only) and has teka_release.py verify THAT
# copy: SHA256SUMS, manifest, both archives (every blob), SBOM/provenance binding, and the approval record whose SHA-256
# the owner read in the protected `release-approval` run summary (--approval-record-sha256). Only then are the two
# images loaded and their local identity checked. `deploy` accepts only an image recorded by a verified `load`.
#
# Exit codes: 0 done (or dry run passed) | 1 refused, nothing changed | 3 deploy failed, previous application restored
# AND verified (image + health + readiness) | 4 deploy or rollback failed and the restore is NOT verified: the
# application may be down, act manually (`status`). Exit 3/4 never touch the database.
set -euo pipefail
umask 077

# --- 0. Clean environment: no ambient variable may redirect Docker/Compose or override this tool ------------------
# (Compose gives exported variables precedence over --env-file, so an exported TEKA_PROD_IMAGE would otherwise replace
# the pinned image; DOCKER_HOST/DOCKER_CONTEXT would point at another daemon.)
SAFE_PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
for _var in $(compgen -e); do
  case "$_var" in
    COMPOSE_*|DOCKER_*|BUILDX_*|BUILDKIT_*|TEKA_*|PYTHON*|LD_*|BASH_ENV|ENV|CDPATH|GLOBIGNORE) unset "$_var" ;;
  esac
done
unset _var
export PATH=$SAFE_PATH LC_ALL=C
RUN_HOME=${HOME:-/root}

CONTAINER=tootiye-prod-web
PROJECT=tootiye-prod
SERVICE=web
WEB_TITLE=teka-edu-web
MIGRATOR_TITLE=teka-edu-production-migrator
IMAGE_USER=node
SECRET_FILES="teka_auth_secret teka_database_url teka_db_ca.pem teka_resend_api_key teka_edge_proof"

die() { printf 'teka-release: REFUSED: %s\n' "$*" >&2; exit 1; }
log() { printf 'teka-release: %s\n' "$*"; }

# Every external command runs with an EMPTY environment plus a fixed PATH (only explicit NAME=value pairs pass).
clean() { env -i PATH="$SAFE_PATH" HOME="$RUN_HOME" LC_ALL=C "$@"; }
dk() { clean docker "$@"; }

[ "${1:-}" = "--root" ] && [ -n "${2:-}" ] || die "usage: --root DIR <status|load|deploy|rollback> ..."
ROOT=$2; shift 2
[ -d "$ROOT" ] && [ ! -L "$ROOT" ] || die "root directory missing"
ROOT=$(cd "$ROOT" && pwd -P)
CMD=${1:-}; [ $# -gt 0 ] && shift

# --- 1. Trust: installation and configuration must belong to the operator (root on the WEB VPS) ---------------------
OS=$(uname -s)
EUID_NOW=$(id -u)
if [ "$OS" = Linux ]; then
  [ "$EUID_NOW" = 0 ] || die "run as root on the WEB host"
fi
# owned by the operator, not a symlink, not group- or world-writable
trusted() { [ -e "$1" ] && [ ! -L "$1" ] && [ -n "$(find "$1" -maxdepth 0 -user "$EUID_NOW" ! -perm -020 ! -perm -002 2>/dev/null)" ]; }
SELF_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
TOOL="$SELF_DIR/teka_release.py"
for _path in "$SELF_DIR/$(basename "${BASH_SOURCE[0]}")" "$TOOL" "$SELF_DIR" "$ROOT"; do
  trusted "$_path" || die "untrusted installation path (owner/permissions): $_path"
done
CONF="$ROOT/teka-release-target.conf"
[ -f "$CONF" ] || die "not a Teka release root (teka-release-target.conf missing)"
trusted "$CONF" || die "teka-release-target.conf must be owned by the operator and not group/world writable"

# Target identity (never `source`d: strict key=value parsing, one occurrence per key).
conf_get() {
  local key=$1 lines
  lines=$(grep -E "^${key}=[A-Za-z0-9_./:-]+$" "$CONF" || true)
  [ -n "$lines" ] && [ "$(printf '%s\n' "$lines" | wc -l | tr -d ' ')" = 1 ] || die "target configuration: ${key} missing or invalid"
  printf '%s' "${lines#*=}"
}
conf_opt() { # key default (a present but invalid value is refused, never defaulted)
  if grep -qE "^$1=" "$CONF"; then conf_get "$1"; else printf '%s' "$2"; fi
}
[ "$(conf_get TARGET_NAME)" = "teka-edu-production" ] || die "target name mismatch"
TARGET_HOSTNAME=$(conf_get TARGET_HOSTNAME)
TARGET_ARCH=$(conf_get TARGET_ARCH)
LEGACY_COMPOSE=$(conf_get LEGACY_COMPOSE)
LEGACY_ENV=$(conf_get LEGACY_ENV)
RELEASE_REPOSITORY=$(conf_get RELEASE_REPOSITORY)
HEALTH_TIMEOUT=$(conf_opt HEALTH_TIMEOUT_SECONDS 150)
[[ "$TARGET_ARCH" =~ ^(amd64|arm64)$ ]] || die "TARGET_ARCH invalid"
[[ "$RELEASE_REPOSITORY" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die "RELEASE_REPOSITORY invalid"
[[ "$HEALTH_TIMEOUT" =~ ^[0-9]{1,3}$ ]] && [ "$HEALTH_TIMEOUT" -ge 9 ] && [ "$HEALTH_TIMEOUT" -le 900 ] \
  || die "HEALTH_TIMEOUT_SECONDS must be 9..900"
[ "$(hostname -s 2>/dev/null || hostname)" = "$TARGET_HOSTNAME" ] || die "this host is not the recorded target"

COMPOSE_FILE="$ROOT/kit-teka/compose.production.yaml"
SECRETS="$ROOT/secrets"
STATE="$ROOT/releases"
AUDIT="$STATE/audit.log"

is_image_id() { [[ "$1" =~ ^sha256:[0-9a-f]{64}$ ]]; }
is_sha() { [[ "$1" =~ ^[0-9a-f]{40}$ ]]; }
is_hex64() { [[ "$1" =~ ^[0-9a-f]{64}$ ]]; }

audit() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$AUDIT"; }

# Strict key=value reader for files this tool or the verifier wrote (exactly one line per key).
kv_get() { # file key
  local lines
  lines=$(grep -E "^$2=[A-Za-z0-9:._/@-]+$" "$1" 2>/dev/null || true)
  [ -n "$lines" ] && [ "$(printf '%s\n' "$lines" | wc -l | tr -d ' ')" = 1 ] || return 1
  printf '%s' "${lines#*=}"
}
write_kv() { # file key=value... (atomic replace)
  local f=$1; shift
  printf '%s\n' "$@" > "$f.tmp"
  mv -f "$f.tmp" "$f"
}

begin_mutation() {
  if [ ! -d "$STATE" ]; then mkdir -m 0700 "$STATE"; fi
  trusted "$STATE" || die "releases/ must be owned by the operator and not group/world writable"
  mkdir "$STATE/.lock" 2>/dev/null || die "another release operation holds $STATE/.lock"
  trap 'rmdir "$STATE/.lock" 2>/dev/null || true' EXIT
}

# --- 2. Docker facts ------------------------------------------------------------------------------------------------
image_local_id() { dk image inspect -f '{{.Id}}' "$1" 2>/dev/null; }
image_meta() { dk image inspect -f '{{.Architecture}} {{.Os}} {{.Config.User}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "org.opencontainers.image.title"}}' "$1"; }
ctr_image() { dk container inspect -f '{{.Image}}' "$CONTAINER" 2>/dev/null; }
ctr_state() { dk container inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$CONTAINER" 2>/dev/null || echo "missing missing"; }
ctr_owner() { dk container inspect -f '{{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}}' "$CONTAINER" 2>/dev/null || true; }
# Private readiness from inside the container (DB-backed; never public): prints "<status> <state> <release>".
ctr_ready() {
  dk exec "$CONTAINER" node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(async r=>{const j=await r.json();console.log(r.status+' '+j.status+' '+j.release)}).catch(()=>console.log('error'))" 2>/dev/null || echo error
}

check_image() { # local-id release-sha title
  local meta
  meta=$(image_meta "$1") || die "image $1 is not present locally"
  [ "$meta" = "$TARGET_ARCH linux $IMAGE_USER $2 $3" ] || die "image metadata does not match (arch/os/user/revision/title)"
}

teka_compose() { # env-file args... (only TEKA_* values from the given file; nothing ambient)
  dk compose -p "$PROJECT" --env-file "$1" -f "$COMPOSE_FILE" "${@:2}"
}
legacy_compose() {
  dk compose -p "$PROJECT" --env-file "$LEGACY_ENV" -f "$LEGACY_COMPOSE" "$@"
}

# The reviewed compose file: exactly the service web, and its image is exactly the pinned ID.
check_compose() { # image-id
  local services images
  trusted "$COMPOSE_FILE" || die "reviewed compose file missing or not trusted"
  services=$(clean TEKA_PROD_IMAGE="$1" TEKA_SECRETS_DIR="$SECRETS" docker compose -p "$PROJECT" -f "$COMPOSE_FILE" config --services) \
    || die "compose configuration invalid"
  [ "$services" = "$SERVICE" ] || die "compose file must define exactly the service web"
  images=$(clean TEKA_PROD_IMAGE="$1" TEKA_SECRETS_DIR="$SECRETS" docker compose -p "$PROJECT" -f "$COMPOSE_FILE" config --images) \
    || die "compose configuration invalid"
  [ "$images" = "$1" ] || die "compose file does not run the pinned image"
}

check_secrets() {
  local n f
  trusted "$SECRETS" || die "secrets/ must be operator-owned and not group/world writable"
  for n in $SECRET_FILES; do
    f="$SECRETS/$n"
    [ -f "$f" ] && [ ! -L "$f" ] || die "secret file missing: $n"
    trusted "$f" || die "secret file $n must be operator-owned and not group/world writable"
    if [ "$OS" = Linux ] && [ -n "$(find "$f" -maxdepth 0 -perm -004)" ]; then
      die "secret file $n is world-readable"
    fi
  done
}

# Wait until the container runs EXACTLY the expected image, is healthy and (unless legacy) private readiness reports
# `200 ready <release>`. Fails early on `unhealthy`/`exited`.
wait_verified() { # image-id release-sha|legacy
  local want=$1 rel=$2 waited=0 img st
  while [ "$waited" -lt "$HEALTH_TIMEOUT" ]; do
    img=$(ctr_image || true); st=$(ctr_state)
    case "$st" in
      "running healthy")
        if [ "$img" = "$want" ]; then
          [ "$rel" = legacy ] && return 0
          [ "$(ctr_ready)" = "200 ready $rel" ] && return 0
        fi ;;
      "running unhealthy"|exited*|dead*|missing*) [ "$img" = "$want" ] && return 1 ;;
    esac
    sleep 3; waited=$((waited + 3))
  done
  return 1
}

# Restore the recorded previous application state and VERIFY it. Database untouched. Returns 0 only when verified.
restore_previous() {
  local mode image rel
  mode=$(kv_get "$STATE/previous" MODE) && image=$(kv_get "$STATE/previous" IMAGE) && rel=$(kv_get "$STATE/previous" RELEASE) \
    || { log "previous-state record unreadable"; return 1; }
  is_image_id "$image" || { log "previous image invalid"; return 1; }
  image_local_id "$image" >/dev/null || { log "previous image $image is no longer present locally"; return 1; }
  case "$mode" in
    teka)
      is_sha "$rel" && [ "$(kv_get "$STATE/teka.env.prev" TEKA_PROD_IMAGE || true)" = "$image" ] \
        || { log "teka.env.prev does not pin the previous image"; return 1; }
      teka_compose "$STATE/teka.env.prev" up -d --no-build --no-deps --pull never "$SERVICE" || { log "compose up of the previous release failed"; return 1; }
      wait_verified "$image" "$rel" || { log "previous release did not come back verified (image/health/readiness)"; return 1; }
      cp -p "$STATE/teka.env.prev" "$STATE/teka.env"
      write_kv "$STATE/current" "MODE=teka" "IMAGE=$image" "RELEASE=$rel"
      ;;
    legacy)
      [ "$rel" = legacy ] || { log "legacy record invalid"; return 1; }
      legacy_compose up -d --no-build --no-deps --pull never "$SERVICE" || { log "compose up of the legacy release failed"; return 1; }
      wait_verified "$image" legacy || { log "legacy release did not come back verified (image/health)"; return 1; }
      rm -f "$STATE/current" "$STATE/teka.env"
      ;;
    *) log "unknown previous mode"; return 1 ;;
  esac
  mv -f "$STATE/previous" "$STATE/previous.restored-$(date -u +%Y%m%dT%H%M%SZ)"
  return 0
}

DRY_RUN=0
take_dry_run() { # strips a trailing --dry-run from "$@" into DRY_RUN (printed args stay positional)
  local last
  for last in "$@"; do :; done
  [ "${last:-}" = "--dry-run" ] && DRY_RUN=1 || true
}

case "$CMD" in
  status)
    # Read-only: no lock, no write, no non-inspect Docker verb.
    [ $# -eq 0 ] || die "usage: status"
    log "container: $(dk container inspect -f '{{.Name}} image={{.Image}} {{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} started={{.State.StartedAt}}' "$CONTAINER" 2>/dev/null || echo "$CONTAINER missing")"
    log "compose owner: $(ctr_owner)"
    if [ -f "$STATE/current" ]; then
      cur=$(kv_get "$STATE/current" IMAGE || echo invalid)
      log "recorded current: teka image=$cur release=$(kv_get "$STATE/current" RELEASE || echo invalid)"
      [ "$cur" = "$(ctr_image || true)" ] || log "WARNING: the running container differs from the recorded current release"
    else
      log "recorded current: legacy (no Teka release recorded)"
    fi
    if [ -f "$STATE/previous" ]; then
      log "rollback target: $(kv_get "$STATE/previous" MODE || echo invalid) image=$(kv_get "$STATE/previous" IMAGE || echo invalid)"
    else
      log "rollback target: none recorded"
    fi
    tail -n 5 "$AUDIT" 2>/dev/null || true
    exit 0
    ;;

  load)
    take_dry_run "$@"
    [ $# -eq $((3 + DRY_RUN)) ] || die "usage: load BUNDLE_DIR RELEASE_SHA --approval-record-sha256=<64 hex> [--dry-run] (the former 'load ARCHIVE SHA256 IMAGE_ID' form is refused: unauthenticated evidence)"
    src=$1 sha=$2 approval=${3#--approval-record-sha256=}
    [ "$3" != "$approval" ] && is_hex64 "$approval" || die "--approval-record-sha256=<64 hex> (from the protected approval run summary) is required"
    is_sha "$sha" || die "invalid release SHA"
    [ -d "$src" ] && [ ! -L "$src" ] || die "bundle directory missing"
    if [ "$DRY_RUN" = 1 ]; then
      # Verify the bundle where it is (read-only), check the tags, change nothing.
      vdir=$src; outs=$(mktemp -d); trap 'rm -rf "$outs"' EXIT
    else
      begin_mutation
      mkdir -p -m 0700 "$STATE/bundles" "$STATE/approved" "$STATE/rejected"
      vdir="$STATE/bundles/$sha"
      if [ ! -d "$vdir" ]; then
        # verify THE ROOT-ONLY COPY, never the drop zone (no later swap can change what was verified)
        rm -rf "$vdir.partial"
        cp -RP "$src" "$vdir.partial" && mv "$vdir.partial" "$vdir"
      fi
      outs=$(mktemp -d "$STATE/.verify.XXXXXX"); trap 'rm -rf "$outs"; rmdir "$STATE/.lock" 2>/dev/null || true' EXIT
    fi
    if ! clean python3 -I "$TOOL" verify-bundle "$vdir" --sha "$sha" --repo "$RELEASE_REPOSITORY" --require-approval \
        --approval-record-sha256 "$approval" --outputs-file "$outs/outputs" > "$outs/verify.json"; then
      if [ "$DRY_RUN" = 0 ]; then
        mv "$vdir" "$STATE/rejected/$sha.$(date -u +%Y%m%dT%H%M%SZ)"
        audit "load refused release=$sha: bundle verification failed"
      fi
      die "bundle verification failed (see the REFUSED line above); nothing was loaded"
    fi
    o() { kv_get "$outs/outputs" "$1" || die "verifier output lacks $1"; }
    [ "$(o approved)" = true ] || die "bundle is not approved"
    [ "$(o rehearsal)" = false ] || die "a rehearsal candidate is never deployable"
    [ "$(o release_sha)" = "$sha" ] || die "bundle is for another commit"
    [ "$(o approval_record_sha256)" = "$approval" ] || die "approval record is not the one given"
    evidence=("RELEASE=$sha" "APPROVAL_RECORD_SHA256=$approval" "MANIFEST_SHA256=$(o manifest_sha256)")
    for name in web migrator; do
      if [ "$name" = web ]; then title=$WEB_TITLE; else title=$MIGRATOR_TITLE; fi
      cfg=$(o "${name}_config_digest"); man=$(o "${name}_manifest_digest")
      is_image_id "$cfg" && is_image_id "$man" || die "verifier digests invalid"
      tag="$title:$sha"
      existing=$(image_local_id "$tag" || true)
      if [ -n "$existing" ] && [ "$existing" != "$cfg" ] && [ "$existing" != "$man" ]; then
        die "tag $tag already exists with another identity ($existing)"
      fi
      if [ "$DRY_RUN" = 1 ]; then
        log "DRY RUN: would load $tag (config $cfg, manifest $man) from the verified bundle"
        continue
      fi
      dk load -i "$vdir/teka-$name-$sha.docker.tar" >/dev/null || die "docker load of $name failed"
      id=$(image_local_id "$tag") || die "the archive did not provide $tag"
      # classic store: image ID = config digest; containerd store: image ID = manifest digest. Nothing else.
      [ "$id" = "$cfg" ] || [ "$id" = "$man" ] || die "$tag resolves to $id, not the verified image"
      check_image "$id" "$sha" "$title"
      upper=$(printf '%s' "$name" | tr '[:lower:]' '[:upper:]')
      evidence+=("${upper}_IMAGE_ID=$id" "${upper}_CONFIG_DIGEST=$cfg" "${upper}_MANIFEST_DIGEST=$man")
      log "loaded $tag as $id (verified)"
    done
    if [ "$DRY_RUN" = 1 ]; then log "DRY RUN: bundle verified and approved for $sha; nothing loaded"; exit 0; fi
    cp "$outs/verify.json" "$STATE/approved/$sha.verify.json"
    write_kv "$STATE/approved/$sha.env" "${evidence[@]}"
    audit "load ok release=$sha web=$(kv_get "$STATE/approved/$sha.env" WEB_IMAGE_ID) migrator=$(kv_get "$STATE/approved/$sha.env" MIGRATOR_IMAGE_ID) approval_record_sha256=$approval"
    log "release $sha verified, approved and loaded; deploy with: deploy $(kv_get "$STATE/approved/$sha.env" WEB_IMAGE_ID) $sha --confirm=<first 12 hex>"
    ;;

  deploy)
    take_dry_run "$@"
    [ $# -eq $((3 + DRY_RUN)) ] || die "usage: deploy IMAGE_ID RELEASE_SHA --confirm=<12 hex> [--dry-run]"
    id=$1 sha=$2 confirm=${3#--confirm=}
    is_image_id "$id" && is_sha "$sha" || die "invalid image ID or release SHA"
    [ "$confirm" = "${id:7:12}" ] || die "confirmation does not match the image ID"
    ev="$STATE/approved/$sha.env"
    [ -f "$ev" ] && trusted "$ev" || die "release $sha was not loaded through a verified, approved bundle"
    [ "$(kv_get "$ev" WEB_IMAGE_ID || true)" = "$id" ] || die "image $id is not the verified web image of $sha"
    [ "$(image_local_id "$WEB_TITLE:$sha" || true)" = "$id" ] || die "$WEB_TITLE:$sha no longer resolves to $id"
    check_image "$id" "$sha" "$WEB_TITLE"
    check_compose "$id"
    check_secrets

    # Known-good pre-state: the Teka container of THIS project, running AND healthy (it is the rollback target).
    [ "$(ctr_owner)" = "$PROJECT $SERVICE" ] || die "$CONTAINER is missing or not Compose project $PROJECT / service $SERVICE"
    [ "$(ctr_state)" = "running healthy" ] || die "the current application is not running and healthy: no known-good rollback state"
    prev=$(ctr_image) && is_image_id "$prev" || die "cannot read the current image"
    [ "$prev" != "$id" ] || die "$id is already running"
    if [ -f "$STATE/current" ]; then
      [ "$(kv_get "$STATE/current" IMAGE || true)" = "$prev" ] || die "running image differs from the recorded current release (drift): investigate"
      prev_mode=teka; prev_rel=$(kv_get "$STATE/current" RELEASE) || die "current record invalid"
      [ "$(kv_get "$STATE/teka.env" TEKA_PROD_IMAGE || true)" = "$prev" ] || die "teka.env does not pin the running image"
    else
      prev_mode=legacy; prev_rel=legacy
      [ -f "$LEGACY_COMPOSE" ] && [ ! -L "$LEGACY_COMPOSE" ] && [ -f "$LEGACY_ENV" ] && [ ! -L "$LEGACY_ENV" ] \
        || die "legacy compose/env files missing: no rollback path"
      [ "$(legacy_compose config --services 2>/dev/null | grep -cx "$SERVICE" || true)" = 1 ] || die "legacy compose has no service web"
    fi
    if [ "$DRY_RUN" = 1 ]; then
      log "DRY RUN: would replace $prev ($prev_mode${prev_rel:+ $prev_rel}) by $id ($sha); automatic rollback target: $prev_mode $prev"
      exit 0
    fi

    begin_mutation
    write_kv "$STATE/previous" "MODE=$prev_mode" "IMAGE=$prev" "RELEASE=$prev_rel"
    if [ "$prev_mode" = teka ]; then cp -p "$STATE/teka.env" "$STATE/teka.env.prev"; else rm -f "$STATE/teka.env.prev"; fi
    next="$STATE/teka.env.next"
    write_kv "$next" "TEKA_PROD_IMAGE=$id" "TEKA_SECRETS_DIR=$SECRETS"
    audit "deploy start image=$id release=$sha previous=$prev_mode:$prev"
    if teka_compose "$next" up -d --no-build --no-deps --pull never "$SERVICE" && wait_verified "$id" "$sha"; then
      mv -f "$next" "$STATE/teka.env"
      write_kv "$STATE/current" "MODE=teka" "IMAGE=$id" "RELEASE=$sha"
      audit "deploy ok image=$id release=$sha"
      log "deployed $id ($sha): running, healthy and ready"
      exit 0
    fi
    rm -f "$next"
    audit "deploy failed image=$id release=$sha: automatic application rollback to $prev_mode:$prev"
    log "deploy failed (start/health/readiness): restoring the previous application (database untouched)"
    if restore_previous; then
      audit "rollback verified image=$prev mode=$prev_mode"
      log "previous application restored and verified ($prev_mode $prev); release $sha refused"
      exit 3
    fi
    audit "ROLLBACK FAILED target=$prev_mode:$prev: application state NOT verified"
    printf 'teka-release: ROLLBACK FAILED: the previous application (%s %s) is NOT verified. Act manually; run status.\n' "$prev_mode" "$prev" >&2
    exit 4
    ;;

  rollback)
    take_dry_run "$@"
    [ $# -eq $((1 + DRY_RUN)) ] && [ "$1" = "--confirm=rollback" ] || die "usage: rollback --confirm=rollback [--dry-run]"
    [ -f "$STATE/previous" ] || die "no previous application state recorded"
    mode=$(kv_get "$STATE/previous" MODE) && image=$(kv_get "$STATE/previous" IMAGE) || die "previous-state record invalid"
    image_local_id "$image" >/dev/null || die "previous image $image is not present locally"
    if [ "$DRY_RUN" = 1 ]; then log "DRY RUN: would restore $mode $image (application only)"; exit 0; fi
    begin_mutation
    audit "manual rollback start target=$mode:$image"
    if restore_previous; then
      audit "manual rollback verified image=$image mode=$mode"
      log "rolled back the application only to $mode $image (verified); no database change"
      exit 0
    fi
    audit "ROLLBACK FAILED target=$mode:$image: application state NOT verified"
    printf 'teka-release: ROLLBACK FAILED: %s %s is NOT verified. Act manually; run status.\n' "$mode" "$image" >&2
    exit 4
    ;;

  *) die "unknown command (status | load | deploy | rollback)" ;;
esac
