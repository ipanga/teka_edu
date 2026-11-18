#!/usr/bin/env bash
# Teka Edu release tool for the OVH WEB VPS, OWNER-OPERATED (PREPARED; rehearsed on disposable Docker only).
# Running it on the WEB VPS needs the owner's separate authorisation for each release. It touches ONLY the Teka Edu
# container `tootiye-prod-web` (Compose project `tootiye-prod`, service `web`) and files under --root. It never runs a
# database operation, never builds, pulls, prunes or removes images, and never edits Traefik, cloudflared, networks or
# other projects.
#
#   teka-release.sh --root DIR load ARCHIVE ARCHIVE_SHA256 IMAGE_ID
#   teka-release.sh --root DIR deploy IMAGE_ID RELEASE_SHA --confirm=<first 12 hex of IMAGE_ID>
#   teka-release.sh --root DIR rollback --confirm=rollback
#   teka-release.sh --root DIR status
#
# DIR (production: /srv/tootiye/production) holds teka-release-target.conf (written once by the owner), the reviewed
# compose file kit-teka/compose.production.yaml, secrets/ (root:1000 0440) and releases/ (state + audit log).
set -euo pipefail
umask 077

CONTAINER=tootiye-prod-web
PROJECT=tootiye-prod
HEALTH_TIMEOUT=${TEKA_HEALTH_TIMEOUT:-150}

die() { printf 'teka-release: %s\n' "$*" >&2; exit 1; }
log() { printf 'teka-release: %s\n' "$*"; }

ROOT=""
[ "${1:-}" = "--root" ] && [ -n "${2:-}" ] || die "usage: --root DIR <load|deploy|rollback|status> ..."
ROOT=$2; shift 2
[ -d "$ROOT" ] || die "root directory missing"
ROOT=$(cd "$ROOT" && pwd -P)
CMD=${1:-}; shift || true

# --- target identity (never `source`d: strict key=value parsing) -------------------------------------------------
conf_get() {
  local key=$1 line
  line=$(grep -E "^${key}=[A-Za-z0-9_./:-]+$" "$ROOT/teka-release-target.conf" || true)
  [ "$(printf '%s\n' "$line" | grep -c .)" = 1 ] || die "target configuration: ${key} missing or invalid"
  printf '%s' "${line#*=}"
}
[ -f "$ROOT/teka-release-target.conf" ] || die "not a Teka release root (teka-release-target.conf missing)"
[ "$(conf_get TARGET_NAME)" = "teka-edu-production" ] || die "target name mismatch"
TARGET_HOSTNAME=$(conf_get TARGET_HOSTNAME)
TARGET_ARCH=$(conf_get TARGET_ARCH)
LEGACY_COMPOSE=$(conf_get LEGACY_COMPOSE)
LEGACY_ENV=$(conf_get LEGACY_ENV)
[ "$(hostname -s 2>/dev/null || hostname)" = "$TARGET_HOSTNAME" ] || die "this host is not the recorded target"
COMPOSE_FILE="$ROOT/kit-teka/compose.production.yaml"
STATE="$ROOT/releases"
mkdir -p "$STATE"
AUDIT="$STATE/audit.log"

audit() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$AUDIT"; }

LOCK="$STATE/.lock"
mkdir "$LOCK" 2>/dev/null || die "another release operation holds $LOCK"
trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT

is_image_id() { [[ "$1" =~ ^sha256:[0-9a-f]{64}$ ]]; }
is_sha() { [[ "$1" =~ ^[0-9a-f]{40}$ ]]; }
sha256_of() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

teka_compose() { # $1 = env file
  docker compose -p "$PROJECT" --env-file "$1" -f "$COMPOSE_FILE" "${@:2}"
}

# The reviewed compose file must declare exactly one service, `web`, in project tootiye-prod.
check_compose() {
  [ -f "$COMPOSE_FILE" ] || die "reviewed compose file missing"
  local services
  services=$(TEKA_PROD_IMAGE=sha256:0000000000000000000000000000000000000000000000000000000000000000 TEKA_SECRETS_DIR="$ROOT/secrets" \
    docker compose -p "$PROJECT" -f "$COMPOSE_FILE" config --services)
  [ "$services" = "web" ] || die "compose file must define exactly the service web"
}

check_image() { # id release-sha
  local id=$1 sha=$2 meta
  docker image inspect "$id" >/dev/null 2>&1 || die "image not present locally"
  meta=$(docker image inspect -f '{{.Architecture}} {{.Os}} {{.Config.User}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "org.opencontainers.image.title"}}' "$id")
  [ "$meta" = "$TARGET_ARCH linux node $sha teka-edu-web" ] || die "image metadata does not match (arch/os/user/revision/title)"
}

current_image() { docker inspect -f '{{.Image}}' "$CONTAINER" 2>/dev/null || true; }

wait_healthy() { # expected release sha
  local sha=$1 i=0 st body
  while [ "$i" -lt "$HEALTH_TIMEOUT" ]; do
    st=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$CONTAINER" 2>/dev/null || echo missing)
    if [ "$st" = healthy ]; then
      body=$(docker exec "$CONTAINER" node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(async r=>{const j=await r.json();console.log(r.status+' '+j.status+' '+j.release)}).catch(()=>console.log('error'))" 2>/dev/null || echo error)
      [ "$body" = "200 ready $sha" ] && return 0
    fi
    sleep 3; i=$((i + 3))
  done
  return 1
}

write_env() { # image-id -> path of a new env file (non-secret values only)
  local f="$STATE/teka.env.next"
  printf 'TEKA_PROD_IMAGE=%s\nTEKA_SECRETS_DIR=%s\n' "$1" "$ROOT/secrets" > "$f"
  printf '%s' "$f"
}

check_secrets() {
  local n
  for n in teka_auth_secret teka_database_url teka_db_ca.pem teka_resend_api_key teka_edge_proof; do
    [ -f "$ROOT/secrets/$n" ] || die "secret file missing: $n"
  done
}

case "$CMD" in
  load)
    [ $# -eq 3 ] || die "usage: load ARCHIVE ARCHIVE_SHA256 IMAGE_ID"
    archive=$1 want=$2 id=$3
    [[ "$want" =~ ^[0-9a-f]{64}$ ]] && is_image_id "$id" || die "invalid digest or image ID"
    [ -f "$archive" ] || die "archive missing"
    [ "$(sha256_of "$archive")" = "$want" ] || die "archive SHA-256 mismatch"
    docker load -i "$archive" >/dev/null
    docker image inspect "$id" >/dev/null 2>&1 || die "the archive did not provide the expected image ID"
    audit "load ok image=$id archive_sha256=$want"
    log "loaded $id"
    ;;
  deploy)
    [ $# -eq 3 ] || die "usage: deploy IMAGE_ID RELEASE_SHA --confirm=<12 hex>"
    id=$1 sha=$2 confirm=${3#--confirm=}
    is_image_id "$id" && is_sha "$sha" || die "invalid image ID or release SHA"
    [ "$confirm" = "${id:7:12}" ] || die "confirmation does not match the image ID"
    check_compose; check_image "$id" "$sha"; check_secrets
    prev=$(current_image)
    printf '%s\n' "${prev:-none}" > "$STATE/previous-image"
    [ -f "$STATE/teka.env" ] && cp -p "$STATE/teka.env" "$STATE/teka.env.prev"
    next=$(write_env "$id")
    audit "deploy start image=$id release=$sha previous=${prev:-none}"
    if teka_compose "$next" up -d --no-build --no-deps web && wait_healthy "$sha"; then
      mv "$next" "$STATE/teka.env"
      audit "deploy ok image=$id release=$sha"
      log "deployed $id ($sha), healthy and ready"
      exit 0
    fi
    audit "deploy failed image=$id release=$sha: rolling back"
    log "deploy failed health/readiness: rolling back the application (database untouched)"
    rm -f "$next"
    if [ -f "$STATE/teka.env.prev" ]; then
      teka_compose "$STATE/teka.env.prev" up -d --no-build --no-deps web || true
      audit "rollback to previous Teka image (teka.env.prev)"
    else
      # First DB-backed release: return to the retained legacy release with its own compose and env files.
      docker compose -p "$PROJECT" --env-file "$LEGACY_ENV" -f "$LEGACY_COMPOSE" up -d --no-build --no-deps web || true
      audit "rollback to legacy release (legacy compose/env)"
    fi
    die "release refused; application rolled back, investigate before retrying"
    ;;
  rollback)
    [ "${1:-}" = "--confirm=rollback" ] || die "usage: rollback --confirm=rollback"
    if [ -f "$STATE/teka.env.prev" ]; then
      teka_compose "$STATE/teka.env.prev" up -d --no-build --no-deps web
      cp -p "$STATE/teka.env.prev" "$STATE/teka.env"
      audit "manual rollback to teka.env.prev"
    else
      docker compose -p "$PROJECT" --env-file "$LEGACY_ENV" -f "$LEGACY_COMPOSE" up -d --no-build --no-deps web
      audit "manual rollback to legacy release"
    fi
    log "rolled back the application only; no database change"
    ;;
  status)
    docker inspect -f '{{.Name}} {{.Image}} {{if .State.Health}}{{.State.Health.Status}}{{end}} {{.State.StartedAt}}' "$CONTAINER" || true
    tail -n 5 "$AUDIT" 2>/dev/null || true
    ;;
  *) die "unknown command" ;;
esac
