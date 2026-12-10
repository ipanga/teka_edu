#!/usr/bin/env bash
# Teka Edu release tool for the OVH WEB VPS, OWNER-OPERATED (PREPARED; exercised only against a fake Docker adapter in a
# disposable offline container). Running it on the WEB VPS needs the owner's separate authorisation for each release.
# It touches ONLY the Teka Edu container `tootiye-prod-web` (Compose project `tootiye-prod`, service `web`) and files
# under --root. It never runs a database operation (no migration, no backup restore), never builds, pulls, pushes,
# prunes or removes images or containers, and never edits Traefik, cloudflared, networks or other projects.
#
#   teka-release.sh --root DIR status
#   teka-release.sh --root DIR load BUNDLE_DIR RELEASE_SHA --offline-approval-sha256=<64 hex> [--dry-run]   (mode owner_offline_signed)
#   teka-release.sh --root DIR load BUNDLE_DIR RELEASE_SHA --approval-record-sha256=<64 hex> [--dry-run]    (mode github_environment)
#   teka-release.sh --root DIR deploy IMAGE_ID RELEASE_SHA --confirm=<first 12 hex of IMAGE_ID> [--dry-run]
#   teka-release.sh --root DIR rollback --confirm=rollback [--dry-run]
#   teka-release.sh --root DIR v2-enable IMAGE_ID RELEASE_SHA --confirm=v2-<first 12 hex of IMAGE_ID> [--dry-run]   (Phase 05-C)
#   teka-release.sh --root DIR v2-disable --confirm=v2-disable [--recover-stale-lock] [--dry-run]
#
# V2 overlay (Phase 05-C, default DISABLED): releases/v2.env is the one opt-in record. Absent = the base compose file only,
# i.e. exactly the behaviour before V2. v2-enable binds the opt-in to the current verified image and recreates it with the
# reviewed overlay (media read-only, pinned by V2_OVERLAY_SHA256); deploy, rollback and every automatic restore use the base
# file only and ARCHIVE the record first (never inherited). Application only: the database switches are the signed operator's.
#
# Approval authority (P3 shell QA): teka-release-target.conf (root-owned, reviewed) MUST name exactly one
# RELEASE_APPROVAL_MODE for `load` and `deploy`; nothing falls through from one kind to the other:
#   owner_offline_signed  the FIRST OVHcloud release (mandated by RUNBOOK §6b). Only --offline-approval-sha256 is
#                         accepted; a GitHub approval record (JSON) is refused at load, and cached evidence that does not
#                         carry APPROVAL_KIND=owner_offline_signed is refused at deploy (no downgrade).
#   github_environment    an explicitly configured FUTURE GitHub protection mode. Only --approval-record-sha256 is
#                         accepted; offline-signed evidence or verifier output is refused. Evidence written before this
#                         change (no APPROVAL_KIND line) is accepted ONLY in this mode.
# A missing, duplicated or unknown mode refuses load/deploy. `status` and the application-only `rollback` do not depend on it.
#
# Owner-signed OFFLINE approval (P3, first OVHcloud release only; a separate approval kind, never a GitHub Environment
# approval): BUNDLE_DIR also holds offline-approval.json and offline-approval.json.sig. The record and the candidate are
# copied into separate root-only stores (releases/approvals/<record sha256>, releases/bundles/<sha>) and the signature is
# verified against $ROOT/kit-teka/allowed_signers (operator-owned, SHA-256 pinned by ALLOWED_SIGNERS_SHA256 in
# teka-release-target.conf, re-hashed here) before `docker load` AND again before `deploy`. Each approval is SINGLE USE
# per action: releases/consumed/<record sha256>.load and .deploy are created atomically before the mutation and fsynced,
# never removed (not by rollback either); a dry run never consumes. A new attempt needs a genuinely fresh signed approval
# (RUNBOOK §6b).
#
# Serialisation: a real (non-dry-run) load, deploy or rollback takes releases/.lock BEFORE it reads any authoritative
# production state (running image, current/previous records, approved evidence, legacy files, consumed markers and the
# first-release gate), so a different, genuinely approved operation can never complete between those reads and the
# change. A dry run takes no lock and changes nothing; its answer is advisory only.
#
# DIR (production: /srv/tootiye/production) holds teka-release-target.conf (written once by the owner, root 0600), the
# reviewed compose file kit-teka/compose.production.yaml, secrets/ (root:1000 0440) and releases/ (root-only state,
# verified bundle copies, approval evidence, audit log). This script and teka_release.py are installed together
# (kit-teka/, root-owned, not group/world writable).
#
# Release evidence: `load` copies the bundle into releases/bundles/<sha> (root-only) and has teka_release.py verify THAT
# copy: SHA256SUMS, manifest, both archives (every blob), SBOM/provenance binding, and the approval. Only then are the two
# images loaded and their local identity checked. `deploy` accepts only an image recorded by a verified `load` of the
# configured approval kind.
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
    COMPOSE_*|DOCKER_*|BUILDX_*|BUILDKIT_*|TEKA_*|PYTHON*|LD_*|BASH_ENV|ENV|CDPATH|GLOBIGNORE|RELEASE_*) unset "$_var" ;;
  esac
done
unset _var
export PATH=$SAFE_PATH LC_ALL=C
RUN_HOME=${HOME:-/root}
# Linux (the host): Docker reads its config, contexts and CLI plugins from $HOME/.docker, so an inherited HOME (sudo -E)
# could choose the daemon or a compose plugin. Root's own HOME only; the context is checked once the tool is trusted.
[ "$(uname -s)" != Linux ] || RUN_HOME=/root

CONTAINER=tootiye-prod-web
PROJECT=tootiye-prod
SERVICE=web
WEB_TITLE=teka-edu-web
MIGRATOR_TITLE=teka-edu-production-migrator
IMAGE_USER=node
SECRET_FILES="teka_auth_secret teka_database_url teka_db_ca.pem teka_resend_api_key teka_edge_proof"
OFFLINE_KIND=owner_offline_signed
GITHUB_KIND=github_environment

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
  # a second, malformed line for the same key is refused too (never "first valid line wins")
  [ "$(grep -cE "^${key}=" "$CONF")" = 1 ] || die "target configuration: ${key} appears more than once"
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
if [ "$OS" = Linux ]; then [ "$(dk context show 2>/dev/null || true)" = default ] || die "docker context is not 'default' (the local daemon)"; fi

# The ONE approval authority for load/deploy, from the root-owned reviewed configuration only (never an argument,
# never the environment, never inferred from which evidence happens to be present).
approval_mode() {
  local m
  m=$(conf_get RELEASE_APPROVAL_MODE) || exit 1   # conf_get's refusal ends this capture only: end the caller's too
  case "$m" in
    "$OFFLINE_KIND"|"$GITHUB_KIND") printf '%s' "$m" ;;
    *) die "RELEASE_APPROVAL_MODE must be exactly $OFFLINE_KIND or $GITHUB_KIND" ;;
  esac
}

COMPOSE_FILE="$ROOT/kit-teka/compose.production.yaml"
SECRETS="$ROOT/secrets"
STATE="$ROOT/releases"
AUDIT="$STATE/audit.log"

is_image_id() { [[ "$1" =~ ^sha256:[0-9a-f]{64}$ ]]; }
is_sha() { [[ "$1" =~ ^[0-9a-f]{40}$ ]]; }
is_hex64() { [[ "$1" =~ ^[0-9a-f]{64}$ ]]; }

# --- V2 release overlay (Phase 05-C): OPTIONAL reviewed configuration; all three keys absent = V2 unavailable ------------
V2_MEDIA_ROOT=$(conf_opt V2_MEDIA_ROOT "")
V2_OVERLAY_PIN=$(conf_opt V2_OVERLAY_SHA256 "")
V2_COMMON=$(conf_opt V2_COMMON_MANIFEST_SHA256 "")
if [ -n "$V2_MEDIA_ROOT$V2_OVERLAY_PIN$V2_COMMON" ]; then
  [ -n "$V2_MEDIA_ROOT" ] && [ -n "$V2_OVERLAY_PIN" ] || die "V2_MEDIA_ROOT and V2_OVERLAY_SHA256 must be configured together"
  [[ "$V2_MEDIA_ROOT" =~ ^/[A-Za-z0-9_./-]+$ ]] && [[ "$V2_MEDIA_ROOT" != *..* ]] && [[ "$V2_MEDIA_ROOT" != */ ]] || die "V2_MEDIA_ROOT must be a clean absolute path"
  is_hex64 "$V2_OVERLAY_PIN" || die "V2_OVERLAY_SHA256 must be 64 lowercase hex"
  [ -z "$V2_COMMON" ] || is_hex64 "$V2_COMMON" || die "V2_COMMON_MANIFEST_SHA256 must be 64 lowercase hex"
fi
V2_ENV="$STATE/v2.env"                          # the ONLY opt-in record; absent = V2 disabled
V2_OVERLAY="$ROOT/kit-teka/compose.v2-release.yaml"
V2_MOUNT=/srv/teka-v2-release-media

audit() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >> "$AUDIT"; }

# Strict key=value reader for files this tool or the verifier wrote (exactly one line per key).
kv_get() { # file key
  local lines
  lines=$(grep -E "^$2=[A-Za-z0-9:._/@-]+$" "$1" 2>/dev/null || true)
  [ -n "$lines" ] && [ "$(printf '%s\n' "$lines" | wc -l | tr -d ' ')" = 1 ] || return 1
  printf '%s' "${lines#*=}"
}
kv_has() { grep -qE "^$2=" "$1" 2>/dev/null; } # file key: the key is present at all (valid or not)
write_kv() { # file key=value... (atomic replace)
  local f=$1; shift
  printf '%s\n' "$@" > "$f.tmp"
  mv -f "$f.tmp" "$f"
}

LOCKED=0
# The lock directory carries an owner record (PID + that process's start time, so a reused PID is not mistaken for the
# holder). Only v2-disable may recover a lock, and only when it is provably stale (lock_recover_stale).
proc_start() { # pid -> a stable start stamp ("" if no such process): kernel start time on Linux, ps elsewhere
  if [ -d /proc/self ]; then
    [ -r "/proc/$1/stat" ] || return 0
    sed 's/^.*) //' "/proc/$1/stat" 2>/dev/null | cut -d' ' -f20   # field 22 counted after "pid (comm)"
  else
    ps -o lstart= -p "$1" 2>/dev/null | tr -s ' ' | sed 's/^ //; s/ $//' | tr ' ' '_'
  fi
}
release_lock() { # only a lock this process holds (a recovered or replaced lock is never removed by its former owner)
  [ "$LOCKED" = 1 ] && [ "$(kv_get "$STATE/.lock/owner" PID 2>/dev/null || true)" = "$$" ] || return 0
  rm -f "$STATE/.lock/owner"; rmdir "$STATE/.lock" 2>/dev/null || true
}
lock_owner_bytes() { # lock-dir -> its owner record's bytes ("" when absent, a symlink or unreadable)
  [ -f "$1/owner" ] && [ ! -L "$1/owner" ] || return 0
  cat "$1/owner" 2>/dev/null || true
}
# Publish ONLY a complete lock (post-closure review 2026-12-06): the owner record is written into a private temp
# directory <lock>.new.<pid>, which is then renamed onto the lock name without clobbering (mv -n -T). A lock directory
# therefore never exists without its owner record, however long a process pauses. Success = the temp is gone AND the
# lock's owner record is exactly ours (coreutils 9.1 mv -n exits 0 when it skips). A temp left by a crash blocks nothing
# (`status` reports it); a temp of this very PID can only be ours or a dead process's, so it is replaced.
lock_publish() { # lock-dir -> 0 published, held by this process | 1 held by another | 2 owner record not writable
  local tmp="$1.new.$$" rec
  rm -rf -- "$tmp" 2>/dev/null || true
  mkdir -- "$tmp" 2>/dev/null || return 2
  rec=$(printf 'PID=%s\nSTART=%s\nCMD=%s' "$$" "$(proc_start "$$")" "$CMD")
  if ! printf '%s\n' "$rec" 2>/dev/null > "$tmp/owner"; then rm -rf -- "$tmp" 2>/dev/null || true; return 2; fi
  mv -n -T -- "$tmp" "$1" 2>/dev/null || true
  if [ ! -e "$tmp" ] && [ "$(lock_owner_bytes "$1")" = "$rec" ]; then return 0; fi
  rm -rf -- "$tmp" 2>/dev/null || true
  return 1
}
take_lock() { # 0 held | 1 held by another | 2 the owner record could not be written (nothing published, nothing left)
  local rc=0
  lock_publish "$STATE/.lock" || rc=$?
  [ "$rc" = 0 ] || return "$rc"
  LOCKED=1
  trap release_lock EXIT
}
# Cross-lock order (both tools): take your OWN lock first, then check the other's. With that order, two operations that
# interleave can never both proceed: at least one sees the other's lock (teka-dbops.sh take_lock is the mirror image).
no_dbops() { # deploy/v2-enable never start during a database operation (teka-dbops.sh); rollback and v2-disable may (emergency)
  [ ! -e "$STATE/.dbops-lock" ] || die "a database operation holds releases/.dbops-lock (teka-dbops.sh status): wait for it"
}
LOCK_WRITE_FAILED="cannot write the lock owner record under releases/ (disk full or read-only?): nothing changed, no lock left"
begin_mutation() { # idempotent within one run; an interrupted run leaves the lock (fail-closed, RUNBOOK §6b)
  local rc=0
  [ "$LOCKED" = 1 ] && return 0
  if [ ! -d "$STATE" ]; then mkdir -p -m 0700 "$STATE"; fi   # -p: two first-ever runs may race here
  trusted "$STATE" || die "releases/ must be owned by the operator and not group/world writable"
  take_lock || rc=$?
  [ "$rc" != 2 ] || die "$LOCK_WRITE_FAILED"
  [ "$rc" = 0 ] || die "another release operation holds $STATE/.lock (or an interrupted one left it: see status)"
}
lock_holder_of() { # owner-record bytes -> live|dead|unknown (decided from these bytes only, never from a re-read)
  local pid start
  pid=$(kv_get <(printf '%s\n' "$1") PID) && start=$(kv_get <(printf '%s\n' "$1") START) && [[ "$pid" =~ ^[0-9]+$ ]] \
    || { echo unknown; return 0; }
  if [ -n "$(proc_start "$pid")" ] && [ "$(proc_start "$pid")" = "$start" ]; then echo live; else echo dead; fi
}
lock_holder() { lock_holder_of "$(lock_owner_bytes "$STATE/.lock")"; } # advisory only (status, dry run)
# One directory INSTANCE: device, inode, birth and modification time (ns), then the mtime in epoch seconds. The inode
# number alone is not enough (rmdir + mkdir reuses it); a rename keeps all of these.
lock_id() { stat -c '%d:%i:%w:%y:%Y' -- "$1" 2>/dev/null; }
lock_recover_stale() { # recover=0|1 dry=0|1 : v2-disable only, called when this run could not take the lock.
  # Judges the lock exactly as the real run does; the real run then moves aside EXACTLY the instance it judged stale and
  # locks; a dry run refuses in exactly the same cases and moves nothing (post-closure review 2026-12-06).
  local id bytes holder aside rc
  command -v flock >/dev/null && stat -c %i -- "$STATE" >/dev/null 2>&1 || die "lock recovery needs flock and GNU stat (the Linux host)"
  # One recovery at a time (the kernel drops the flock if this process dies); held until the new lock is taken.
  [ ! -L "$STATE/.lock-recovery" ] || die "releases/.lock-recovery is a symlink"
  if [ "$2" = 0 ]; then
    exec 8>>"$STATE/.lock-recovery"
    flock -n 8 || die "another v2-disable is recovering the lock right now: nothing changed; rerun status"
  elif [ -e "$STATE/.lock-recovery" ]; then   # dry run: a read-only probe (creates nothing)
    exec 8<"$STATE/.lock-recovery"
    flock -n 8 || die "another v2-disable is recovering the lock right now: a real run would refuse; rerun status"
  fi
  # ONE observation: the instance identity, its owner bytes, the identity again (unchanged = the bytes are that instance's)
  if ! id=$(lock_id "$STATE/.lock"); then
    # The holder released the lock after this run's take_lock failed: take it now (once) instead of refusing.
    if [ "$2" = 1 ]; then exec 8<&- 2>/dev/null || true; log "DRY RUN: the lock is free now; a real run would take it"; return 0; fi
    rc=0; take_lock || rc=$?
    exec 8>&-
    [ "$rc" != 2 ] || die "$LOCK_WRITE_FAILED"
    [ "$rc" = 0 ] || die "the lock was released and at once taken by another operation: nothing changed; rerun status"
    return 0
  fi
  [ -d "$STATE/.lock" ] && [ ! -L "$STATE/.lock" ] || die "releases/.lock is not a plain directory: nothing changed; inspect it (status) and resolve it by hand (PRODUCTION-RUNBOOK §1.3)"
  bytes=$(lock_owner_bytes "$STATE/.lock")
  [ "$(lock_id "$STATE/.lock" || true)" = "$id" ] || die "the lock changed while it was being examined: nothing changed; rerun status"
  holder=$(lock_holder_of "$bytes")
  case "$holder" in
    live) die "release operation $(kv_get <(printf '%s\n' "$bytes") CMD || echo '?') (PID $(kv_get <(printf '%s\n' "$bytes") PID || echo '?')) is running and holds the lock: wait for it, or close V2 with the database switch fallback (PRODUCTION-RUNBOOK)" ;;
    unknown) [ "$1" = 1 ] || die "the lock has no readable owner record (an older tool's interrupted run or a manual mkdir): confirm in 'status' that nothing runs, then rerun with --recover-stale-lock"
      # this tool publishes only complete locks; an older tool wrote its owner record right after mkdir: a recent
      # ownerless lock is never taken. The age is that of the OBSERVED instance (its captured mtime).
      [ "$(( $(date +%s) - ${id##*:} ))" -gt 60 ] || die "the ownerless lock is less than a minute old (an operation may be starting): retry in a minute" ;;
  esac
  if [ "$2" = 1 ]; then
    exec 8<&- 2>/dev/null || true
    log "DRY RUN: a real run would recover the stale lock ($holder holder) and keep it as releases/.lock.stale-*"
    return 0
  fi
  aside="$STATE/.lock.stale-$(date -u +%Y%m%dT%H%M%SZ).$$"
  mv -n -T -- "$STATE/.lock" "$aside" 2>/dev/null || true
  [ -e "$aside" ] || [ -L "$aside" ] || die "cannot move the stale lock aside: nothing changed"
  if [ ! -d "$aside" ] || [ -L "$aside" ] || [ "$(lock_id "$aside" || true)" != "$id" ] || [ "$(lock_owner_bytes "$aside")" != "$bytes" ]; then
    # What was moved is not the judged instance (replaced meanwhile, possibly by a non-directory): put it back exactly.
    # -n -T: never over, never inside, a lock that appeared in the meantime; if one did, the moved item stays aside.
    mv -n -T -- "$aside" "$STATE/.lock" 2>/dev/null || true
    if [ -e "$aside" ] || [ -L "$aside" ]; then
      audit "lock recovery aborted: a replaced lock was moved to ${aside##*/} and could not be put back (a new lock exists)"
      die "the lock changed while it was being recovered and a new lock appeared meanwhile: the moved item is kept as ${aside##*/} (its holder may still run): check status, then resolve it manually (PRODUCTION-RUNBOOK §1.3)"
    fi
    die "the lock changed while it was being recovered: what was moved was put back unchanged as releases/.lock; nothing changed; rerun status"
  fi
  # The judged stale lock is now aside: record it at once, whatever happens next.
  audit "stale lock moved aside by v2-disable holder=$holder moved=${aside##*/}"
  rc=0; take_lock || rc=$?
  exec 8>&-
  if [ "$rc" != 0 ]; then
    audit "lock recovery incomplete: ${aside##*/} kept, the lock was not taken (take_lock=$rc)"
    [ "$rc" != 2 ] || die "the stale lock was moved aside (kept as ${aside##*/}), but the new lock's owner record could not be written (disk full or read-only?): V2 is NOT closed; fix the disk and rerun v2-disable, or use the database switch fallback"
    die "the stale lock was moved aside (kept as ${aside##*/}), then another operation took releases/.lock before this run: V2 is NOT closed; run status, wait for that operation, then rerun v2-disable (or use the database switch fallback)"
  fi
  audit "stale lock recovered by v2-disable holder=$holder moved=${aside##*/}"
  log "recovered a stale lock ($holder holder), kept as ${aside##*/}"
}

# --- Offline owner-signed approval (P3) -----------------------------------------------------------------------------
SIGNERS="$ROOT/kit-teka/allowed_signers"
CONSUMED="$STATE/consumed"
offline_signer_ok() { # the protected signer: trusted, pinned, and the bytes on disk ARE the pinned ones (no state read)
  [ -f "$SIGNERS" ] && trusted "$SIGNERS" || die "allowed_signers missing, or not operator-owned / group- or world-writable"
  SIGNERS_PIN=$(conf_get ALLOWED_SIGNERS_SHA256)
  is_hex64 "$SIGNERS_PIN" || die "ALLOWED_SIGNERS_SHA256 must be 64 lowercase hex"
  [ "$(sha256sum < "$SIGNERS" | cut -d' ' -f1)" = "$SIGNERS_PIN" ] || die "allowed_signers does not match ALLOWED_SIGNERS_SHA256"
}
# Release scope (R45, Phase 08.2): the SIGNED record says which state it may change, the verifier reports it, and this
# gate compares it with the recorded current release. Authoritative only under the lock (a dry run reads it advisory).
#   first-ovh-production       no Teka release is current (the very first release; replaces_* must be "none")
#   subsequent-ovh-production  the recorded current release is EXACTLY replaces_release / replaces_image
# A record can therefore never be replayed onto another state: after a deploy (current changes) or a rollback to
# another release, it no longer matches. Rollback itself is never gated by this (application only, no approval).
# The signed expected_final_tag (review MINOR-1) is required in the subsequent scope ("none" allowed only in the first).
final_tag_ok() { [[ "$1" =~ ^[0-9]{4}_[a-z0-9_]{1,64}$ ]]; }
scope_gate() { # outputs-file
  local f=$1 scope rr ri tag
  scope=$(kv_get "$f" release_scope) || die "verifier output lacks the release scope"
  rr=$(kv_get "$f" replaces_release) || die "verifier output lacks replaces_release"
  ri=$(kv_get "$f" replaces_image) || die "verifier output lacks replaces_image"
  tag=$(kv_get "$f" expected_final_tag) || die "verifier output lacks expected_final_tag"
  case "$scope" in
    first-ovh-production)
      [ "$tag" = none ] || final_tag_ok "$tag" || die "expected final migration tag invalid"
      [ "$rr" = none ] && [ "$ri" = none ] || die "a first-release approval names a replaced release (ambiguous scope)"
      [ ! -e "$STATE/current" ] || die "the offline approval route is for the FIRST OVHcloud release only (a Teka release is already current): a later release needs a subsequent-ovh-production approval naming the current release" ;;
    subsequent-ovh-production)
      is_sha "$rr" && is_image_id "$ri" || die "subsequent-release approval: replaced release or image invalid"
      final_tag_ok "$tag" || die "a subsequent-release approval must sign the expected final migration tag"
      [ -f "$STATE/current" ] || die "a subsequent-release approval needs a recorded current Teka release (none is recorded)"
      [ "$(kv_get "$STATE/current" MODE || true)" = teka ] || die "current record invalid"
      [ "$(kv_get "$STATE/current" RELEASE || true)" = "$rr" ] \
        || die "the approval replaces release $rr, but the recorded current release is another (stale or replayed approval): issue a fresh approval"
      [ "$(kv_get "$STATE/current" IMAGE || true)" = "$ri" ] \
        || die "the approval replaces image $ri, but the recorded current image is another (stale or replayed approval): issue a fresh approval" ;;
    *) die "unknown release scope in the verifier output" ;;
  esac
}
consumed() { [ -e "$CONSUMED/$1.$2" ]; } # record-sha256 action (a marker without receipt still counts: crash-safe)
consume() { # record-sha256 action release: atomic single use (mkdir), durable (fsync) before the mutation
  local m="$CONSUMED/$1.$2"
  mkdir -p -m 0700 "$CONSUMED"
  mkdir -m 0700 "$m" 2>/dev/null || die "approval $1 already consumed for $2 (replay refused): issue a fresh approval"
  printf 'ACTION=%s\nRELEASE=%s\nAT=%s\n' "$2" "$3" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$m/receipt.tmp"
  mv -f "$m/receipt.tmp" "$m/receipt"
  # fsync the receipt, the marker directory and every parent entry, then a global sync; a failure stops here,
  # before any mutation (the marker stays: fail-closed)
  sync "$m/receipt" "$m" "$CONSUMED" "$STATE" || die "cannot make the consumed marker durable (marker kept; issue a fresh approval)"
  sync
  audit "approval consumed action=$2 release=$3 offline_approval_sha256=$1"
}
offline_bundle_files() { # sha: exactly the candidate files (the verifier's bundle_files; pinned by test_offline_approval.py)
  printf '%s\n' "release-manifest-$1.json" SHA256SUMS \
    "teka-web-$1.docker.tar" "teka-web-$1.sbom.spdx.json" "teka-web-$1.provenance.json" \
    "teka-migrator-$1.docker.tar" "teka-migrator-$1.sbom.spdx.json" "teka-migrator-$1.provenance.json"
}
copy_exact() { # src dst name...: copy exactly these regular files into a NEW root-only dir (via .partial + rename)
  local src=$1 dst=$2 n; shift 2
  rm -rf "$dst.partial"; mkdir -m 0700 "$dst.partial"
  for n in "$@"; do
    [ -f "$src/$n" ] && [ ! -L "$src/$n" ] || die "drop zone lacks the regular file $n"
    cp -P "$src/$n" "$dst.partial/$n"
  done
  mv "$dst.partial" "$dst"
}
offline_verify() { # bundle-dir approval-dir sha record-sha256 operation outputs-dir
  clean python3 -I "$TOOL" verify-bundle "$1" --sha "$3" --repo "$RELEASE_REPOSITORY" \
    --offline-approval-dir "$2" --offline-approval-sha256 "$4" --allowed-signers "$SIGNERS" \
    --allowed-signers-sha256 "$SIGNERS_PIN" --target-name teka-edu-production --target-hostname "$TARGET_HOSTNAME" \
    --web-operation "$5" --outputs-file "$6/outputs" > "$6/verify.json"
}
offline_outputs_ok() { # outputs-dir sha record-sha256 operation: the verifier's own statement, checked again here
  local f=$1/outputs
  [ "$(kv_get "$f" approved || true)" = true ] || die "offline approval not verified"
  [ "$(kv_get "$f" rehearsal || true)" = false ] || die "a rehearsal candidate is never deployable"
  [ "$(kv_get "$f" release_sha || true)" = "$2" ] || die "bundle is for another commit"
  [ "$(kv_get "$f" approval_kind || true)" = "$OFFLINE_KIND" ] || die "approval kind is not $OFFLINE_KIND"
  [ "$(kv_get "$f" offline_approval_sha256 || true)" = "$3" ] || die "offline approval record is not the one given"
  [ "$(kv_get "$f" web_operation || true)" = "$4" ] || die "verifier did not check the $4 operation"
  ! kv_has "$f" approval_record_sha256 || die "verifier output also names a GitHub approval record (ambiguous kind)"
}
github_outputs_ok() { # outputs-file: a GitHub-mode verification must not carry any offline-kind statement
  local k
  for k in approval_kind offline_approval_sha256 approval_id approval_expires_utc web_operation \
           release_scope replaces_release replaces_image expected_final_tag; do
    ! kv_has "$1" "$k" || die "verifier output carries offline-approval key $k in $GITHUB_KIND mode (no fall-through)"
  done
}
# Cached evidence written by `load` must be of the configured kind, explicitly (never inferred from what is present).
evidence_kind_ok() { # evidence-file mode -> prints the approval hash it carries
  local ev=$1 mode=$2 kind h
  if kv_has "$ev" APPROVAL_KIND; then kind=$(kv_get "$ev" APPROVAL_KIND) || die "evidence APPROVAL_KIND invalid"; else kind=""; fi
  case "$mode" in
    "$OFFLINE_KIND")
      [ "$kind" = "$OFFLINE_KIND" ] || die "evidence for this release is not marked $OFFLINE_KIND (configured mode): reload under a signed approval"
      ! kv_has "$ev" APPROVAL_RECORD_SHA256 || die "evidence also names a GitHub approval record (ambiguous kind)"
      h=$(kv_get "$ev" OFFLINE_APPROVAL_SHA256) && is_hex64 "$h" || die "evidence lacks the offline approval hash" ;;
    "$GITHUB_KIND")
      # pre-change evidence has no APPROVAL_KIND line: accepted ONLY in the explicitly configured GitHub mode
      [ -z "$kind" ] || [ "$kind" = "$GITHUB_KIND" ] || die "evidence for this release is $kind, not $GITHUB_KIND (configured mode)"
      ! kv_has "$ev" OFFLINE_APPROVAL_SHA256 || die "evidence also names an offline approval (ambiguous kind)"
      h=$(kv_get "$ev" APPROVAL_RECORD_SHA256) && is_hex64 "$h" || die "evidence lacks the GitHub approval record hash" ;;
  esac
  printf '%s' "$h"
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

# --- V2 opt-in helpers ----------------------------------------------------------------------------------------------
v2_configured() { [ -n "$V2_MEDIA_ROOT" ] || die "V2 is not configured in teka-release-target.conf (V2_MEDIA_ROOT, V2_OVERLAY_SHA256)"; }
v2_overlay_ok() { # the reviewed overlay: trusted, and the bytes on disk ARE the pinned ones
  [ -f "$V2_OVERLAY" ] && trusted "$V2_OVERLAY" || die "V2 overlay missing, or not operator-owned / group- or world-writable"
  [ "$(sha256sum < "$V2_OVERLAY" | cut -d' ' -f1)" = "$V2_OVERLAY_PIN" ] || die "the V2 overlay does not match V2_OVERLAY_SHA256"
}
v2_media_ok() { # validated, read-only, digest-addressed store: <root>/<sha256 of manifest.json>/...
  local root=$V2_MEDIA_ROOT d n
  [ -d "$root" ] && [ ! -L "$root" ] && trusted "$root" || die "V2 media root missing, a symlink, or not operator-owned / group- or world-writable"
  [ -z "$(find "$root" -mindepth 1 -maxdepth 1 | sed 's|.*/||' | grep -vE '^[0-9a-f]{64}$' || true)" ] \
    || die "V2 media root holds an entry that is not named by a 64-hex manifest digest"
  [ -z "$(find "$root" -mindepth 1 -maxdepth 1 \( ! -type d -o -type l \))" ] || die "V2 media root holds an entry that is not a plain directory"
  [ -z "$(find "$root" -mindepth 1 \( -type l -o ! \( -type f -o -type d \) \))" ] || die "V2 media store holds a symlink or special file"
  [ -z "$(find "$root" \( -perm -020 -o -perm -002 \))" ] || die "V2 media store has a group- or world-writable entry"
  [ -z "$(find "$root" ! -user "$EUID_NOW")" ] || die "V2 media store has an entry not owned by the operator"
  for d in "$root"/*; do
    [ -e "$d" ] || die "V2 media root holds no approved manifest directory"
    n=${d##*/}
    [ -f "$d/manifest.json" ] && [ ! -L "$d/manifest.json" ] || die "V2 media $n lacks a regular manifest.json"
    [ "$(sha256sum < "$d/manifest.json" | cut -d' ' -f1)" = "$n" ] || die "V2 media $n: manifest.json does not hash to its directory name"
  done
  [ -z "$V2_COMMON" ] || [ -f "$root/$V2_COMMON/manifest.json" ] || die "the configured common manifest $V2_COMMON is not in the V2 media root"
}
v2_lines() { # image-id release: the exact record body without the timestamp (also the idempotency comparison)
  printf '%s\n' "V2_OPTIN_IMAGE_ID=$1" "V2_OPTIN_RELEASE=$2" "TEKA_V2_MEDIA_HOST_ROOT=$V2_MEDIA_ROOT" \
    "TEKA_V2_RELEASE_OPT_IN=canonical_pilot" "TEKA_V2_RELEASE_CONFIRM_OPT_IN=invited_households_only"
  [ -z "$V2_COMMON" ] || printf '%s\n' "TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256_OPT_IN=$V2_COMMON"
}
v2_close() { # reason: archive the opt-in record (caller holds the lock; always BEFORE a base-only recreate). Returns 1 on failure.
  [ -e "$V2_ENV" ] || [ -L "$V2_ENV" ] || return 0
  local dest="$STATE/v2.closed-$(date -u +%Y%m%dT%H%M%SZ).$$"
  mv -f "$V2_ENV" "$dest" || { log "cannot archive the V2 opt-in record"; return 1; }
  audit "v2 closed reason=$1 record=${dest##*/}"
}
v2_compose() { # teka-env v2-env args...: base file plus the reviewed overlay (only v2-enable uses this)
  dk compose -p "$PROJECT" --env-file "$1" --env-file "$2" -f "$COMPOSE_FILE" -f "$V2_OVERLAY" "${@:3}"
}
check_compose_v2() { # image-id v2-env-file: base + overlay render exactly the service web on exactly the pinned image
  local out
  out=$(clean TEKA_PROD_IMAGE="$1" TEKA_SECRETS_DIR="$SECRETS" docker compose -p "$PROJECT" --env-file "$2" -f "$COMPOSE_FILE" -f "$V2_OVERLAY" config --services) \
    || die "compose configuration with the V2 overlay invalid"
  [ "$out" = "$SERVICE" ] || die "compose with the V2 overlay must define exactly the service web"
  out=$(clean TEKA_PROD_IMAGE="$1" TEKA_SECRETS_DIR="$SECRETS" docker compose -p "$PROJECT" --env-file "$2" -f "$COMPOSE_FILE" -f "$V2_OVERLAY" config --images) \
    || die "compose configuration with the V2 overlay invalid"
  [ "$out" = "$1" ] || die "compose with the V2 overlay does not run the pinned image"
}
# What the RUNNING container carries: closed (no V2 mount, no TEKA_V2_* variable) | open (exactly the recorded V2 settings,
# media mounted read-only) | other (anything else, e.g. a manual overlay) | error (cannot inspect).
ctr_v2_state() {
  local m env e want
  m=$(dk container inspect -f '{{range .Mounts}}{{if eq .Destination "/srv/teka-v2-release-media"}}{{.Source}} rw={{.RW}}{{end}}{{end}}' "$CONTAINER" 2>/dev/null) || { echo error; return 0; }
  env=$(dk container inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$CONTAINER" 2>/dev/null) || { echo error; return 0; }
  e=$(printf '%s\n' "$env" | { grep -E '^TEKA_V2_' || true; } | { grep -vxF 'TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256=' || true; } | sort)
  if [ -z "$m" ] && [ -z "$e" ]; then echo closed; return 0; fi
  want=$(printf '%s\n' "TEKA_V2_RELEASE=canonical_pilot" "TEKA_V2_RELEASE_CONFIRM=invited_households_only" "TEKA_V2_RELEASE_MEDIA_ROOT=$V2_MOUNT")
  [ -z "$V2_COMMON" ] || want=$(printf '%s\n%s\n' "$want" "TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256=$V2_COMMON")
  want=$(printf '%s\n' "$want" | sort)
  if [ -n "$V2_MEDIA_ROOT" ] && [ "$m" = "$V2_MEDIA_ROOT rw=false" ] && [ "$e" = "$want" ]; then echo open; else echo other; fi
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
  # The restore recreates from the BASE file only, so V2 is closed: the opt-in is never inherited by a rollback target.
  v2_close restore || return 1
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
    log "approval mode: $(conf_opt RELEASE_APPROVAL_MODE unset || echo invalid)"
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
    v2st=$(ctr_v2_state)
    if [ -f "$V2_ENV" ]; then
      log "v2: opt-in image=$(kv_get "$V2_ENV" V2_OPTIN_IMAGE_ID || echo invalid) release=$(kv_get "$V2_ENV" V2_OPTIN_RELEASE || echo invalid)"
      [ "$v2st" = open ] || [ "$v2st" = error ] || log "WARNING: V2 opt-in recorded but the running container is '$v2st'"
      [ "$(kv_get "$V2_ENV" V2_OPTIN_IMAGE_ID || true)" = "$(kv_get "$STATE/current" IMAGE || true)" ] || log "WARNING: the V2 opt-in names another image than the recorded current release"
    else
      log "v2: disabled (no opt-in record)"
      [ "$v2st" = closed ] || [ "$v2st" = error ] || log "WARNING: the running container carries V2 settings ('$v2st') without an opt-in record: run v2-disable"
    fi
    if [ -d "$STATE/.lock" ]; then
      log "WARNING: $STATE/.lock is held (holder: $(lock_holder)): an operation is running, or an interrupted one left it (RUNBOOK §6b)"
    fi
    for _t in "$STATE"/.lock.new.* "$STATE"/.dbops-lock.new.*; do   # unpublished lock temps: they block nothing
      [ -e "$_t" ] || [ -L "$_t" ] || continue
      _p=${_t##*.}
      if [[ "$_p" =~ ^[0-9]+$ ]] && [ -n "$(proc_start "$_p")" ]; then
        log "note: unpublished lock temp ${_t##*/} (process $_p is running: an operation is taking its lock right now)"
      else
        log "WARNING: unpublished lock temp ${_t##*/} left by a process that no longer runs: it blocks nothing; remove it by hand (PRODUCTION-RUNBOOK §1.3)"
      fi
    done
    [ ! -e "$STATE/v2.env.next" ] || log "WARNING: a residual releases/v2.env.next exists (interrupted v2-enable): v2-disable removes it"
    tail -n 5 "$AUDIT" 2>/dev/null || true
    exit 0
    ;;

  load)
    take_dry_run "$@"
    [ $# -eq $((3 + DRY_RUN)) ] || die "usage: load BUNDLE_DIR RELEASE_SHA --offline-approval-sha256=<64 hex> | --approval-record-sha256=<64 hex> [--dry-run] (the former 'load ARCHIVE SHA256 IMAGE_ID' form is refused: unauthenticated evidence)"
    src=$1 sha=$2
    is_sha "$sha" || die "invalid release SHA"
    MODE=$(approval_mode)
    case "$MODE:$3" in
      "$OFFLINE_KIND":--offline-approval-sha256=*) KIND=offline; approval=${3#--offline-approval-sha256=} ;;
      "$GITHUB_KIND":--approval-record-sha256=*)   KIND=github;  approval=${3#--approval-record-sha256=} ;;
      "$OFFLINE_KIND":--approval-record-sha256=*)
        die "RELEASE_APPROVAL_MODE=$OFFLINE_KIND: a GitHub approval record is never accepted (no downgrade); use --offline-approval-sha256" ;;
      "$GITHUB_KIND":--offline-approval-sha256=*)
        die "RELEASE_APPROVAL_MODE=$GITHUB_KIND: an offline approval is not the configured authority" ;;
      *) die "--offline-approval-sha256=<64 hex> or --approval-record-sha256=<64 hex> (per RELEASE_APPROVAL_MODE) is required" ;;
    esac
    is_hex64 "$approval" || die "the approval hash must be 64 lowercase hex"
    [ -d "$src" ] && [ ! -L "$src" ] || die "bundle directory missing"
    if [ "$KIND" = offline ]; then
        offline_signer_ok
        for f in offline-approval.json offline-approval.json.sig; do
          [ -f "$src/$f" ] && [ ! -L "$src/$f" ] || die "drop zone lacks $f"
        done
        [ ! -e "$src/approval-record.json" ] || die "drop zone also carries a GitHub approval record (ambiguous approval kind)"
        if [ "$DRY_RUN" = 1 ]; then
          # advisory (unlocked, read-only); the release scope is judged after verification (scope_gate)
          consumed "$approval" load && die "approval $approval already consumed for load (replay refused): issue a fresh approval"
          vdir=$src adir=$src; outs=$(mktemp -d); trap 'rm -rf "$outs"' EXIT
        else
          begin_mutation
          # authoritative, under the lock: single use here, the signed release scope after verification
          consumed "$approval" load && die "approval $approval already consumed for load (replay refused): issue a fresh approval"
          mkdir -p -m 0700 "$STATE/bundles" "$STATE/approvals" "$STATE/approved" "$STATE/rejected"
          vdir="$STATE/bundles/$sha" adir="$STATE/approvals/$approval"
          # separate root-only copies: the candidate files only, and this approval only (never the drop zone)
          [ -d "$vdir" ] || copy_exact "$src" "$vdir" $(offline_bundle_files "$sha")
          [ -d "$adir" ] || copy_exact "$src" "$adir" offline-approval.json offline-approval.json.sig
          outs=$(mktemp -d "$STATE/.verify.XXXXXX"); trap 'rm -rf "$outs"; release_lock' EXIT
        fi
        if ! offline_verify "$vdir" "$adir" "$sha" "$approval" load "$outs"; then
          if [ "$DRY_RUN" = 0 ]; then
            stamp=$(date -u +%Y%m%dT%H%M%SZ).$$  # pid: two refusals in one second never nest one copy inside the other
            mv "$adir" "$STATE/rejected/approval-$approval.$stamp"
            mv "$vdir" "$STATE/rejected/$sha.$stamp"
            audit "load refused release=$sha offline_approval_sha256=$approval: verification failed"
          fi
          die "offline approval or bundle verification failed (see the REFUSED line above); nothing was loaded or consumed"
        fi
        offline_outputs_ok "$outs" "$sha" "$approval" load
        if ! (scope_gate "$outs/outputs"); then
          if [ "$DRY_RUN" = 0 ]; then
            # same handling as a verification failure: the copies leave bundles/ and approvals/ for rejected/
            stamp=$(date -u +%Y%m%dT%H%M%SZ).$$  # pid: two refusals in one second never nest one copy inside the other
            mv "$adir" "$STATE/rejected/approval-$approval.$stamp"
            mv "$vdir" "$STATE/rejected/$sha.$stamp"
            audit "load refused release=$sha offline_approval_sha256=$approval: release scope does not match the recorded current release"
          fi
          die "the approval's release scope does not match this host's recorded state (see the REFUSED line above); bundle and approval moved to rejected/; nothing was loaded or consumed"
        fi
        o() { kv_get "$outs/outputs" "$1" || die "verifier output lacks $1"; }
        evidence=("RELEASE=$sha" "APPROVAL_KIND=$OFFLINE_KIND" "OFFLINE_APPROVAL_SHA256=$approval"
                  "MANIFEST_SHA256=$(o manifest_sha256)")
        # offline-only keys (scope_gate has already required them to be present and valid)
        evidence+=("RELEASE_SCOPE=$(kv_get "$outs/outputs" release_scope)"
                   "REPLACES_RELEASE=$(kv_get "$outs/outputs" replaces_release)"
                   "REPLACES_IMAGE=$(kv_get "$outs/outputs" replaces_image)"
                   "EXPECTED_FINAL_TAG=$(kv_get "$outs/outputs" expected_final_tag)")
        # tag identity pre-check for BOTH images before the approval is consumed (a clash refuses without burning it)
        for name in web migrator; do
          if [ "$name" = web ]; then title=$WEB_TITLE; else title=$MIGRATOR_TITLE; fi
          cfg=$(o "${name}_config_digest"); man=$(o "${name}_manifest_digest")
          existing=$(image_local_id "$title:$sha" || true)
          if [ -n "$existing" ] && [ "$existing" != "$cfg" ] && [ "$existing" != "$man" ]; then
            die "tag $title:$sha already exists with another identity ($existing)"
          fi
        done
        [ "$DRY_RUN" = 1 ] || consume "$approval" load "$sha"
    else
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
      outs=$(mktemp -d "$STATE/.verify.XXXXXX"); trap 'rm -rf "$outs"; release_lock' EXIT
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
    github_outputs_ok "$outs/outputs"
    [ "$(o approved)" = true ] || die "bundle is not approved"
    [ "$(o rehearsal)" = false ] || die "a rehearsal candidate is never deployable"
    [ "$(o release_sha)" = "$sha" ] || die "bundle is for another commit"
    [ "$(o approval_record_sha256)" = "$approval" ] || die "approval record is not the one given"
    evidence=("RELEASE=$sha" "APPROVAL_KIND=$GITHUB_KIND" "APPROVAL_RECORD_SHA256=$approval" "MANIFEST_SHA256=$(o manifest_sha256)")
    fi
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
    if [ "$KIND" = offline ]; then
      audit "load ok release=$sha web=$(kv_get "$STATE/approved/$sha.env" WEB_IMAGE_ID) migrator=$(kv_get "$STATE/approved/$sha.env" MIGRATOR_IMAGE_ID) approval_kind=$OFFLINE_KIND offline_approval_sha256=$approval release_scope=$(kv_get "$STATE/approved/$sha.env" RELEASE_SCOPE) replaces=$(kv_get "$STATE/approved/$sha.env" REPLACES_RELEASE)"
    else
    audit "load ok release=$sha web=$(kv_get "$STATE/approved/$sha.env" WEB_IMAGE_ID) migrator=$(kv_get "$STATE/approved/$sha.env" MIGRATOR_IMAGE_ID) approval_kind=$GITHUB_KIND approval_record_sha256=$approval"
    fi
    log "release $sha verified, approved and loaded; deploy with: deploy $(kv_get "$STATE/approved/$sha.env" WEB_IMAGE_ID) $sha --confirm=<first 12 hex>"
    ;;

  deploy)
    take_dry_run "$@"
    [ $# -eq $((3 + DRY_RUN)) ] || die "usage: deploy IMAGE_ID RELEASE_SHA --confirm=<12 hex> [--dry-run]"
    id=$1 sha=$2 confirm=${3#--confirm=}
    is_image_id "$id" && is_sha "$sha" || die "invalid image ID or release SHA"
    [ "$confirm" = "${id:7:12}" ] || die "confirmation does not match the image ID"
    MODE=$(approval_mode)
    [ "$MODE" != "$OFFLINE_KIND" ] || offline_signer_ok
    # Real run: take the lock BEFORE reading any authoritative state (evidence, running image, current/previous,
    # legacy files, consumed markers, first-release gate). A dry run reads the same facts unlocked, advisory only.
    if [ "$DRY_RUN" = 0 ]; then
      [ -d "$STATE" ] || die "release $sha was not loaded through a verified, approved bundle"
      begin_mutation
      no_dbops
    fi
    ev="$STATE/approved/$sha.env"
    [ -f "$ev" ] && trusted "$ev" || die "release $sha was not loaded through a verified, approved bundle"
    approval=$(evidence_kind_ok "$ev" "$MODE") || exit 1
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
    if [ -e "$STATE/current" ]; then
      [ "$(kv_get "$STATE/current" IMAGE || true)" = "$prev" ] || die "running image differs from the recorded current release (drift): investigate"
      prev_mode=teka; prev_rel=$(kv_get "$STATE/current" RELEASE) || die "current record invalid"
      [ "$(kv_get "$STATE/teka.env" TEKA_PROD_IMAGE || true)" = "$prev" ] || die "teka.env does not pin the running image"
    else
      prev_mode=legacy; prev_rel=legacy
      [ -f "$LEGACY_COMPOSE" ] && [ ! -L "$LEGACY_COMPOSE" ] && [ -f "$LEGACY_ENV" ] && [ ! -L "$LEGACY_ENV" ] \
        || die "legacy compose/env files missing: no rollback path"
      [ "$(legacy_compose config --services 2>/dev/null | grep -cx "$SERVICE" || true)" = 1 ] || die "legacy compose has no service web"
    fi
    if [ "$MODE" = "$OFFLINE_KIND" ]; then
      # Offline approval: verify AGAIN (bundle copy, record, pinned signer, signature, expiry, target, operation)
      # under the lock, then consume the deploy action once. Never relies on load-time evidence alone. The signed release
      # scope is judged against the recorded current release after this verification (scope_gate).
      consumed "$approval" load || die "release $sha was not loaded under offline approval $approval"
      consumed "$approval" deploy && die "approval $approval already consumed for deploy (replay refused): issue a fresh approval"
      adir="$STATE/approvals/$approval"
      [ -d "$adir" ] && trusted "$adir" || die "root-only approval copy missing"
      if [ "$DRY_RUN" = 1 ]; then
        outs=$(mktemp -d); trap 'rm -rf "$outs"' EXIT
      else
        outs=$(mktemp -d "$STATE/.verify.XXXXXX"); trap 'rm -rf "$outs"; release_lock' EXIT
      fi
      offline_verify "$STATE/bundles/$sha" "$adir" "$sha" "$approval" deploy "$outs" \
        || die "offline approval verification failed at deploy (see the REFUSED line above); nothing changed"
      offline_outputs_ok "$outs" "$sha" "$approval" deploy
      scope_gate "$outs/outputs"
      # the signed final migration tag recorded at load (evidence predating it: "none") is the one verified again now
      if kv_has "$STATE/approved/$sha.env" EXPECTED_FINAL_TAG; then
        ev_tag=$(kv_get "$STATE/approved/$sha.env" EXPECTED_FINAL_TAG) || die "evidence EXPECTED_FINAL_TAG invalid"
      else
        ev_tag=none
      fi
      [ "$(kv_get "$outs/outputs" expected_final_tag)" = "$ev_tag" ] \
        || die "the approval's expected final migration tag differs from the one recorded at load"
      web_cfg=$(kv_get "$outs/outputs" web_config_digest || true); web_man=$(kv_get "$outs/outputs" web_manifest_digest || true)
      [ "$id" = "$web_cfg" ] || [ "$id" = "$web_man" ] || die "image $id is not the web image the approval names"
      [ "$DRY_RUN" = 1 ] || consume "$approval" deploy "$sha"
    fi
    if [ "$DRY_RUN" = 1 ]; then
      log "DRY RUN: would replace $prev ($prev_mode${prev_rel:+ $prev_rel}) by $id ($sha); automatic rollback target: $prev_mode $prev"
      exit 0
    fi

    [ "$LOCKED" = 1 ] || die "internal: deploy reached the mutation without the lock"
    # V2 is never inherited by a new image: close the opt-in (record archived) before anything is recreated, even if this
    # deploy later fails. A new image needs a new explicit v2-enable.
    v2_close deploy || die "cannot close the V2 opt-in record: nothing changed"
    write_kv "$STATE/previous" "MODE=$prev_mode" "IMAGE=$prev" "RELEASE=$prev_rel"
    if [ "$prev_mode" = teka ]; then cp -p "$STATE/teka.env" "$STATE/teka.env.prev"; else rm -f "$STATE/teka.env.prev"; fi
    next="$STATE/teka.env.next"
    write_kv "$next" "TEKA_PROD_IMAGE=$id" "TEKA_SECRETS_DIR=$SECRETS"
    audit "deploy start image=$id release=$sha previous=$prev_mode:$prev approval_kind=$MODE"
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
    # Application only, independent of RELEASE_APPROVAL_MODE (no approval is consumed or re-opened by a rollback).
    take_dry_run "$@"
    [ $# -eq $((1 + DRY_RUN)) ] && [ "$1" = "--confirm=rollback" ] || die "usage: rollback --confirm=rollback [--dry-run]"
    if [ "$DRY_RUN" = 0 ]; then
      [ -d "$STATE" ] || die "no previous application state recorded"
      begin_mutation   # before reading the rollback target
    fi
    [ -f "$STATE/previous" ] || die "no previous application state recorded"
    mode=$(kv_get "$STATE/previous" MODE) && image=$(kv_get "$STATE/previous" IMAGE) || die "previous-state record invalid"
    image_local_id "$image" >/dev/null || die "previous image $image is not present locally"
    if [ "$DRY_RUN" = 1 ]; then log "DRY RUN: would restore $mode $image (application only)"; exit 0; fi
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

  v2-enable)
    # Opt the CURRENT, verified release in to the V2 release overlay (media bind + two app flags). Application only: no
    # database operation, no approval consumed. The database switches stay closed until the signed operator opens them.
    take_dry_run "$@"
    [ $# -eq $((3 + DRY_RUN)) ] || die "usage: v2-enable IMAGE_ID RELEASE_SHA --confirm=v2-<12 hex> [--dry-run]"
    id=$1 sha=$2 confirm=${3#--confirm=}
    is_image_id "$id" && is_sha "$sha" || die "invalid image ID or release SHA"
    [ "$confirm" = "v2-${id:7:12}" ] || die "confirmation does not match the image ID"
    v2_configured
    MODE=$(approval_mode)
    v2_overlay_ok
    if [ "$DRY_RUN" = 0 ]; then
      [ -d "$STATE" ] || die "no Teka release is recorded"
      begin_mutation   # before reading any authoritative state
      no_dbops
    fi
    [ -f "$STATE/current" ] || die "V2 can be enabled only on a recorded Teka release (no current release)"
    [ "$(kv_get "$STATE/current" IMAGE || true)" = "$id" ] && [ "$(kv_get "$STATE/current" RELEASE || true)" = "$sha" ] \
      || die "$id / $sha is not the recorded current release"
    ev="$STATE/approved/$sha.env"
    [ -f "$ev" ] && trusted "$ev" || die "release $sha was not loaded through a verified, approved bundle"
    evidence_kind_ok "$ev" "$MODE" >/dev/null || exit 1
    [ "$(kv_get "$ev" WEB_IMAGE_ID || true)" = "$id" ] || die "image $id is not the verified web image of $sha"
    [ "$(image_local_id "$WEB_TITLE:$sha" || true)" = "$id" ] || die "$WEB_TITLE:$sha no longer resolves to $id"
    check_image "$id" "$sha" "$WEB_TITLE"
    check_compose "$id"
    check_secrets
    v2_media_ok
    [ "$(ctr_owner)" = "$PROJECT $SERVICE" ] || die "$CONTAINER is missing or not Compose project $PROJECT / service $SERVICE"
    [ "$(ctr_state)" = "running healthy" ] && [ "$(ctr_image || true)" = "$id" ] || die "the current application is not running and healthy on $id"
    [ "$(kv_get "$STATE/teka.env" TEKA_PROD_IMAGE || true)" = "$id" ] || die "teka.env does not pin the running image"
    [ "$(ctr_ready)" = "200 ready $sha" ] || die "the current application is not ready"
    want=$(v2_lines "$id" "$sha")
    if [ -f "$V2_ENV" ]; then
      [ "$(grep -v '^V2_OPTIN_AT=' "$V2_ENV" || true)" = "$want" ] || die "a different V2 opt-in record exists: run v2-disable first"
      [ "$(ctr_v2_state)" = open ] || die "a V2 opt-in is recorded but the running container is not in the V2 state: run v2-disable"
      log "V2 is already enabled for $id ($sha); nothing changed"
      exit 0
    fi
    [ "$(ctr_v2_state)" = closed ] || die "the running container carries V2 settings without an opt-in record (no manual path): run v2-disable"
    if [ "$DRY_RUN" = 1 ]; then
      next=$(mktemp); trap 'rm -f "$next"' EXIT
    else
      next="$STATE/v2.env.next"
    fi
    { printf '%s\n' "$want"; printf 'V2_OPTIN_AT=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"; } > "$next"
    check_compose_v2 "$id" "$next"
    if [ "$DRY_RUN" = 1 ]; then
      log "DRY RUN: would recreate $id ($sha) with the V2 overlay (media $V2_MEDIA_ROOT read-only); rollback or deploy closes it"
      exit 0
    fi
    [ "$LOCKED" = 1 ] || die "internal: v2-enable reached the mutation without the lock"
    audit "v2 enable start image=$id release=$sha"
    if v2_compose "$STATE/teka.env" "$next" up -d --no-build --no-deps --pull never "$SERVICE" \
        && wait_verified "$id" "$sha" && [ "$(ctr_v2_state)" = open ]; then
      mv -f "$next" "$V2_ENV"
      audit "v2 enable ok image=$id release=$sha"
      log "V2 overlay enabled for $id ($sha): running, healthy, ready, media read-only. Database switches are NOT changed."
      exit 0
    fi
    rm -f "$next"
    audit "v2 enable failed image=$id release=$sha: restoring the base application"
    log "V2 enable failed (start/health/readiness/mount): recreating the base application"
    if teka_compose "$STATE/teka.env" up -d --no-build --no-deps --pull never "$SERVICE" \
        && wait_verified "$id" "$sha" && [ "$(ctr_v2_state)" = closed ]; then
      audit "v2 enable refused: base restored and verified image=$id"
      log "base application restored and verified; V2 not enabled"
      exit 3
    fi
    audit "ROLLBACK FAILED v2-enable image=$id: application state NOT verified"
    printf 'teka-release: ROLLBACK FAILED: the base application on %s is NOT verified. Act manually; run status.\n' "$id" >&2
    exit 4
    ;;

  v2-disable)
    # EMERGENCY close of V2 (application side): the running container ends with no V2 mount or flag, recreated from the
    # BASE file for exactly the image the records pin; the opt-in record is archived. Idempotent and fail-closed: anything
    # it cannot verify is refused with the database switch fallback named (PRODUCTION-RUNBOOK). No database change.
    take_dry_run "$@"
    RECOVER=0
    case "$#:${1:-}:${2:-}" in
      "$((1 + DRY_RUN)):--confirm=v2-disable:"*) ;;
      "$((2 + DRY_RUN)):--confirm=v2-disable:--recover-stale-lock") RECOVER=1 ;;
      *) die "usage: v2-disable --confirm=v2-disable [--recover-stale-lock] [--dry-run]" ;;
    esac
    if [ ! -d "$STATE" ]; then
      # No release state at all: nothing this tool recorded can carry V2, but the container is still checked.
      v2st=$(ctr_v2_state)
      [ "$v2st" = closed ] && { log "V2 is already disabled (no release state; container carries no V2 settings)"; exit 0; }
      die "no release state, yet the container is '$v2st': there is no recorded image to recreate; use the database switch fallback and investigate"
    fi
    trusted "$STATE" || die "releases/ must be owned by the operator and not group/world writable"
    if [ "$DRY_RUN" = 0 ]; then
      lrc=0; take_lock || lrc=$?
      [ "$lrc" != 2 ] || die "$LOCK_WRITE_FAILED; V2 is NOT closed: fix the disk and rerun, or use the database switch fallback"
      [ "$lrc" = 0 ] || lock_recover_stale "$RECOVER" 0
    elif [ -e "$STATE/.lock" ] || [ -L "$STATE/.lock" ]; then
      # the same judgement as the real run (live, unknown without the flag, ownerless < 1 min, flock/GNU stat missing,
      # recovery running: refused), without moving anything
      log "DRY RUN: the lock is held (holder: $(lock_holder))"
      lock_recover_stale "$RECOVER" 1
    fi
    if [ -e "$STATE/v2.env.next" ] || [ -L "$STATE/v2.env.next" ]; then   # residue of an interrupted v2-enable (no secrets)
      if [ "$DRY_RUN" = 0 ]; then rm -f "$STATE/v2.env.next"; audit "v2 disable removed residual v2.env.next"; else log "DRY RUN: would remove the residual v2.env.next"; fi
    fi
    v2st=$(ctr_v2_state)
    [ "$v2st" != error ] || die "cannot inspect $CONTAINER: use the database switch fallback"
    if [ "$v2st" = closed ]; then
      if [ ! -e "$V2_ENV" ] && [ ! -L "$V2_ENV" ]; then log "V2 is already disabled; nothing changed"; exit 0; fi
      # the container is already closed (e.g. an interrupted operation recreated it): archive the record, no restart
      if [ "$DRY_RUN" = 1 ]; then log "DRY RUN: would archive the V2 opt-in record (container already closed, no recreate)"; exit 0; fi
      v2_close v2-disable-record-only || { printf 'teka-release: the V2 opt-in record could not be archived. Act manually; run status.\n' >&2; exit 4; }
      log "V2 opt-in record archived; the container already carried no V2 settings (no recreate)"
      exit 0
    fi
    # The container carries V2 settings ('open' or 'other'): recreate EXACTLY the running image from its pinned base env.
    run=$(ctr_image || true)
    is_image_id "$run" || die "cannot read the running image: use the database switch fallback"
    envf="" rel=""
    if [ -f "$STATE/current" ] && [ "$(kv_get "$STATE/current" IMAGE || true)" = "$run" ] \
        && [ "$(kv_get "$STATE/teka.env" TEKA_PROD_IMAGE || true)" = "$run" ]; then
      envf="$STATE/teka.env"; rel=$(kv_get "$STATE/current" RELEASE) || die "current record invalid"
    elif [ "$(kv_get "$STATE/previous" MODE 2>/dev/null || true)" = teka ] && [ "$(kv_get "$STATE/previous" IMAGE || true)" = "$run" ] \
        && [ "$(kv_get "$STATE/teka.env.prev" TEKA_PROD_IMAGE || true)" = "$run" ]; then
      # interrupted deploy/rollback: the container still runs the recorded PREVIOUS release, pinned by teka.env.prev
      envf="$STATE/teka.env.prev"; rel=$(kv_get "$STATE/previous" RELEASE) || die "previous record invalid"
      log "the running image is the recorded previous release (interrupted operation): closing V2 on it as recorded"
    else
      die "the running image $run is neither the recorded current nor the recorded previous Teka release (drift): no verified base configuration to recreate; use the database switch fallback and investigate"
    fi
    is_sha "$rel" || die "recorded release for $run invalid"
    [ "$(image_local_id "$run" || true)" = "$run" ] || die "image $run is not present locally"
    # before the dry-run exit, so a dry run refuses exactly what the real run refuses
    [ "$(ctr_owner)" = "$PROJECT $SERVICE" ] || die "$CONTAINER is not Compose project $PROJECT / service $SERVICE: use the database switch fallback"
    if [ "$DRY_RUN" = 1 ]; then log "DRY RUN: would recreate $run ($rel) from the base file only and archive the V2 opt-in"; exit 0; fi
    [ "$LOCKED" = 1 ] || die "internal: v2-disable reached the mutation without the lock"
    audit "v2 disable start image=$run release=$rel env=${envf##*/} state=$v2st"
    if teka_compose "$envf" up -d --no-build --no-deps --pull never "$SERVICE" \
        && wait_verified "$run" "$rel" && [ "$(ctr_v2_state)" = closed ]; then
      v2_close v2-disable || { printf 'teka-release: the V2 opt-in record could not be archived. Act manually; run status.\n' >&2; exit 4; }
      audit "v2 disable ok image=$run"
      log "V2 closed for $run ($rel): base application running, healthy, ready, no V2 settings. Database switches are NOT changed."
      exit 0
    fi
    audit "ROLLBACK FAILED v2-disable image=$run: application state NOT verified (opt-in record kept)"
    printf 'teka-release: the base application on %s is NOT verified. Act manually; run status; close V2 with the database switch fallback.\n' "$run" >&2
    exit 4
    ;;

  *) die "unknown command (status | load | deploy | rollback | v2-enable | v2-disable)" ;;
esac
